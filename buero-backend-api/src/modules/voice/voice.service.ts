import { createHash } from 'crypto';
import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import Anthropic from '@anthropic-ai/sdk';
import { PracticeElementKind, Role, VoiceSubmissionStatus } from 'src/generated/prisma/enums';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { PUBLISHED } from '../../common/content/published';
import { CourseMaterialService } from '../course-materials/course-material.service';
import { allowanceFor, decideAttempt } from '../writing/attempt-policy';
import { cyrillicShare } from '../writing/screen-submission';
import { markVoice, UnreadableSpokenMarkingError } from './mark-voice';
import { VOICE_MIN_BYTES } from './multer-voice-answer.config';
import { speechToText, speechToTextConfigured, textToSpeech } from './providers';
import { TranscriptionUnavailableError, type Transcription } from './speech-to-text';
import { countSpokenWords, spokenText } from './transcript-words';
import { InvalidVoiceTaskError, parseVoiceTask, type VoiceTask } from './voice-task';
import {
  GERMAN_CODES,
  LANGUAGE_CONFIDENCE,
  VOICE_LIMITS,
  VOICE_MIN_WORDS,
  VOICE_WASTED_DAILY_LIMIT,
} from './voice-limits';

/**
 * Where a spoken task came from. Always a practice element: there is no spoken material.
 */
type VoiceSource = {
  task: VoiceTask;
  /** The author's rules for marking this one task. It goes to the checker and nowhere else. */
  checkerNote: string | null;
  materialId: string;
  elementId: string;
  title: string;
};

/**
 * The statuses that mean a transcription was paid for and led nowhere.
 *
 * They are counted together because from the budget's side they are the same event: money spent,
 * no mark produced, and nothing charged to the student.
 */
const WASTED: VoiceSubmissionStatus[] = [
  VoiceSubmissionStatus.stt_failed,
  VoiceSubmissionStatus.too_quiet,
  VoiceSubmissionStatus.too_few_words,
  VoiceSubmissionStatus.not_german,
];

/**
 * Taking a spoken answer, turning it into words, and marking it.
 *
 * The order of the checks is the design, and here it matters more than it does for a letter,
 * because there are two paid calls rather than one and the first of them is paid for before
 * anybody knows whether the student said anything at all. Transcription is billed by the second
 * of audio, silence included.
 *
 * So the order is: everything free, then the cheap guards that cost nothing because they look at
 * bytes, then the one that counts what has already been wasted today, and only then the money.
 * From the first paid call onwards a row exists, and it is updated rather than created at the end
 * - which is the one thing the writing module does not do, and the reason a paid call that later
 * failed left no trace there.
 */
@Injectable()
export class VoiceService {
  private readonly logger = new Logger(VoiceService.name);
  /** Built the first time an answer actually reaches the checker, as in the writing module. */
  private client: Anthropic | null = null;
  private readonly configured = Boolean(process.env.ANTHROPIC_API_KEY);

  constructor(
    private readonly prisma: PrismaService,
    private readonly courseMaterialService: CourseMaterialService,
  ) {}

  /**
   * Every spoken task of a practice, in one answer.
   *
   * The criteria travel with it, before the student has said a word. Being marked against a list
   * you were never shown is what makes automatic marking feel arbitrary.
   */
  async getPracticeTasks(materialId: string, userId: string, role: Role) {
    const { sources, unusable } = await this.loadPracticeElements(materialId, userId, role);
    return {
      tasks: await Promise.all(
        sources.map(async (source) => ({
          element_id: source.elementId,
          title: source.title,
          ...(await this.describe(source, userId)),
        })),
      ),
      /** Tasks that cannot be marked yet, named rather than hidden. */
      unusable,
    };
  }

  /** The state of one task: the rubric, the goes left, and every attempt so far. */
  private async describe(source: VoiceSource, userId: string) {
    const { task } = source;
    const submissions = await this.prisma.voiceSubmission.findMany({
      where: { ...this.whereTask(userId, source), status: VoiceSubmissionStatus.checked },
      orderBy: { createdAt: 'desc' },
    });

    const counts = await this.countAttempts(userId, source);
    const decision = decideAttempt(counts, new Date(), VOICE_LIMITS);
    const best = submissions.reduce<(typeof submissions)[number] | null>(
      (found, row) => (found === null || (row.score ?? 0) > (found.score ?? 0) ? row : found),
      null,
    );
    const spent = !decision.allowed && decision.reason !== 'cooldown';

    return {
      task: task.task,
      persona: task.persona ?? null,
      criteria: task.criteria,
      max_score: task.criteria.length,
      attempts_used: submissions.length,
      attempts_per_window: counts.allowedForTask,
      can_submit: decision.allowed,
      /** A fact about the allowance, not about whether this second is a good one to send in. */
      attempts_left: Math.max(0, counts.allowedForTask - submissions.length),
      blocked_reason: decision.allowed ? null : decision.reason,
      retry_at: decision.allowed ? null : (decision.retryAt?.toISOString() ?? null),
      self_check: !decision.allowed && decision.reason === 'budget',
      /**
       * Opened only when there is nothing else to offer, so it is never a hint. Waiting out the
       * thirty-second pause does not count as having nothing else to offer.
       */
      sample_answer: spent ? task.sampleAnswer : null,
      best: best ? this.asAttempt(best) : null,
      /**
       * Every attempt, newest first. The allowance does not refill, so when it is spent this is
       * what the student has left to work from.
       */
      attempts: submissions.map((row) => this.asAttempt(row)),
    };
  }

  private asAttempt(row: {
    score: number | null;
    maxScore: number | null;
    assessment: Prisma.JsonValue;
    transcript: string | null;
    replyText: string | null;
    createdAt: Date;
  }) {
    return {
      score: row.score,
      max_score: row.maxScore,
      assessment: row.assessment,
      /** Seeing what the machine heard is half the feedback. */
      transcript: row.transcript,
      reply_text: row.replyText,
      submitted_at: row.createdAt.toISOString(),
    };
  }

  /**
   * One spoken answer, from the bytes to the mark.
   *
   * Read the gates in order. Everything above `voiceSubmission.create` is free; everything below
   * it has been paid for and is written down whether it worked or not.
   */
  async submit(
    elementId: string,
    userId: string,
    role: Role,
    file: { buffer: Buffer; mimetype: string; size: number },
  ) {
    const source = await this.loadElementTask(elementId, userId, role);

    /** Below this there is nothing to transcribe, and nothing is spent finding that out. */
    if (file.size < VOICE_MIN_BYTES) {
      return {
        status: 'needs_more' as const,
        reason: 'too_short_file' as const,
        words: 0,
        min_words: VOICE_MIN_WORDS,
        attempts_left: await this.attemptsLeft(userId, source),
      };
    }

    /**
     * The same recording twice returns the stored result, free and without spending an attempt.
     *
     * A hash of the bytes rather than of the words: it is exact, it is free, and it runs before
     * the transcription instead of after it. A re-encode changes the bytes, so what this catches
     * is the literal resend - the double click and the retry after a dropped connection, which
     * are the cases that actually happen.
     */
    const audioHash = createHash('sha256').update(file.buffer).digest('hex');
    const already = await this.prisma.voiceSubmission.findFirst({
      where: { ...this.whereTask(userId, source), audioHash },
      orderBy: { createdAt: 'desc' },
    });
    if (already && already.status === VoiceSubmissionStatus.checked) {
      return {
        status: 'checked' as const,
        repeated: true,
        score: already.score,
        max_score: already.maxScore,
        assessment: already.assessment,
        transcript: already.transcript,
        reply: { text: already.replyText, audio_base64: null, mime_type: null },
        attempts_left: await this.attemptsLeft(userId, source),
      };
    }

    const decision = decideAttempt(
      await this.countAttempts(userId, source),
      new Date(),
      VOICE_LIMITS,
    );
    if (!decision.allowed) {
      return this.blocked(decision.reason, decision.retryAt, source);
    }

    /**
     * What has already been wasted today, and the only answer to humming into the microphone.
     *
     * Every status in `WASTED` cost money and cost the student nothing, which is correct one at a
     * time and ruinous in a loop. Five honest tries against a bad microphone, and then the
     * microphone closes for the day with all three real attempts still untouched.
     */
    const wastedToday = await this.prisma.voiceSubmission.count({
      where: {
        userId,
        status: { in: WASTED },
        createdAt: { gte: new Date(Date.now() - 24 * 60 * 60 * 1000) },
      },
    });
    if (wastedToday >= VOICE_WASTED_DAILY_LIMIT) {
      return this.blocked('wasted', null, source);
    }

    /** A missing key disables one feature, never the application. Same as the letters. */
    if (!speechToTextConfigured()) {
      this.logger.error('ELEVENLABS_API_KEY is not set - spoken checks cannot run');
      return this.blocked('budget', null, source);
    }
    if (!this.configured) {
      this.logger.error('ANTHROPIC_API_KEY is not set - spoken checks cannot run');
      return this.blocked('budget', null, source);
    }

    /* ---- from here on a row exists, because from here on money is being spent ---- */

    const row = await this.prisma.voiceSubmission.create({
      data: {
        userId,
        courseMaterialId: source.materialId,
        practiceElementId: source.elementId,
        status: VoiceSubmissionStatus.transcribing,
        audioBytes: file.size,
        audioHash,
      },
    });

    let heard: Transcription;
    try {
      heard = await speechToText()(file.buffer, file.mimetype);
    } catch (error: unknown) {
      if (!(error instanceof TranscriptionUnavailableError)) throw error;
      /** The seconds are not known: the provider never told us what it billed for. */
      await this.finish(row.id, VoiceSubmissionStatus.stt_failed, {
        failureReason: error.message,
      });
      this.logger.error(`Transcription failed for ${source.elementId}: ${error.message}`);
      return {
        status: 'unavailable' as const,
        stage: 'stt' as const,
        attempts_left: await this.attemptsLeft(userId, source),
      };
    }

    /**
     * What the student said, out of what the provider wrote down.
     *
     * Worked out once and used everywhere after this line - stored, screened, counted, marked and
     * handed back - so that the text the student reads is the same text the checker read. The
     * provider's labels and every `äh` come out of it here: nobody says a hesitation on purpose,
     * and marking one, counting one towards the barrier or showing one back would each be the
     * same mistake made in a different place.
     */
    const said = spokenText(heard.text);

    /** Recorded before anything else is decided: it was billed either way. */
    const spent = {
      transcript: said,
      audioSeconds: heard.seconds,
      sttProvider: heard.provider,
      sttModel: heard.model,
    };

    const wordCount = countSpokenWords(heard.text);
    const refusal = this.screenTranscript(heard, wordCount);
    if (refusal) {
      await this.finish(row.id, refusal, spent);
      return {
        status: 'needs_more' as const,
        reason: refusal,
        words: wordCount,
        min_words: VOICE_MIN_WORDS,
        /** Unchanged: none of these spends one of the student's goes. */
        attempts_left: await this.attemptsLeft(userId, source),
      };
    }

    await this.finish(row.id, VoiceSubmissionStatus.checking, spent);

    this.client ??= new Anthropic();
    let result: Awaited<ReturnType<typeof markVoice>>;
    try {
      result = await markVoice(
        {
          task: source.task.task,
          criteria: source.task.criteria,
          checkerNote: source.checkerNote,
          sampleAnswer: source.task.sampleAnswer,
          persona: source.task.persona ?? null,
        },
        said,
        this.client,
      );
    } catch (error: unknown) {
      if (!(error instanceof UnreadableSpokenMarkingError)) throw error;
      /** Our fault, so the student keeps the attempt - and the seconds stay on the row. */
      await this.finish(row.id, VoiceSubmissionStatus.check_failed, {
        failureReason: error.message,
      });
      this.logger.error(`Spoken check unreadable for ${source.elementId}: ${error.message}`);
      return {
        status: 'unavailable' as const,
        stage: 'check' as const,
        attempts_left: await this.attemptsLeft(userId, source),
      };
    }

    /** The only status that spends an attempt. */
    await this.finish(row.id, VoiceSubmissionStatus.checked, {
      score: result.score,
      maxScore: result.maxScore,
      assessment: result.marked as unknown as Prisma.InputJsonObject,
      replyText: result.marked.reply,
      model: result.usage.model,
      inputTokens: result.usage.inputTokens,
      outputTokens: result.usage.outputTokens,
      cacheWriteTokens: result.usage.cacheWriteTokens,
      cacheReadTokens: result.usage.cacheReadTokens,
    });

    /**
     * The character's voice, last and optional.
     *
     * The mark is already made and already stored. A failure here costs the player and nothing
     * else: the reply is in the answer as text either way, and no check is ever lost to it.
     */
    let spoken: Awaited<ReturnType<ReturnType<typeof textToSpeech>>> = null;
    try {
      spoken = await textToSpeech()(result.marked.reply);
      if (spoken) {
        await this.prisma.voiceSubmission.update({
          where: { id: row.id },
          data: { replyTtsChars: spoken.characters },
        });
      }
    } catch (error: unknown) {
      /**
       * Belt and braces, and worth the room.
       *
       * The provider promises never to throw, and this is the one place in the request where
       * relying on that promise would be paid for by a student: the mark is already made, already
       * stored and already charged for, so an exception escaping here would hand them a 500 after
       * a check that worked. The promise is kept twice rather than once.
       */
      this.logger.warn(
        `Reply voice failed for ${source.elementId}: ` +
          `${error instanceof Error ? error.message : 'невідома помилка'}`,
      );
      spoken = null;
    }

    this.logger.log(
      `Spoken answer checked: task=${source.elementId} ` +
        `score=${result.score}/${result.maxScore} seconds=${heard.seconds} ` +
        `tokens=${result.usage.inputTokens}/${result.usage.outputTokens}`,
    );

    return {
      status: 'checked' as const,
      repeated: false,
      score: result.score,
      max_score: result.maxScore,
      assessment: result.marked,
      transcript: said,
      reply: {
        text: result.marked.reply,
        /** Inline and stored nowhere: see the module's note on what is kept. */
        audio_base64: spoken ? spoken.audio.toString('base64') : null,
        mime_type: spoken ? spoken.mimeType : null,
      },
      attempts_left: decision.attemptsLeft,
    };
  }

  /**
   * What the transcript itself settles, free, before the checker is called.
   *
   * All three feed the wasted counter above, and that is what makes the counter self-limiting:
   * the cheap refusals are exactly the ones that cost money to discover.
   */
  private screenTranscript(
    heard: Transcription,
    wordCount: number,
  ): VoiceSubmissionStatus | null {
    /**
     * Nothing said, rather than not enough said.
     *
     * A take holding only the provider's labels - `[laughs]` for a noisy room, and nothing else -
     * has no speech in it at all, so the student is told their voice could not be heard instead
     * of being told to say more. Both refusals cost the same, which is nothing; the difference is
     * only which of them is true.
     */
    if (!spokenText(heard.text)) return VoiceSubmissionStatus.too_quiet;
    if (wordCount < VOICE_MIN_WORDS) return VoiceSubmissionStatus.too_few_words;

    /**
     * The language the provider detected, acted on only when it was sure.
     *
     * This is why the provider is not told which language to expect. Forced to German, a
     * Ukrainian answer comes back as mangled German in Latin letters and every later check is
     * blind to it. Detected, it is a plain fact - and an unsure detection is let through to the
     * checker rather than turned away, because an accent is not a wrong language.
     */
    const detected = heard.languageCode?.toLowerCase() ?? null;
    const sure = (heard.languageProbability ?? 0) >= LANGUAGE_CONFIDENCE;
    if (detected && sure && !GERMAN_CODES.has(detected)) {
      return VoiceSubmissionStatus.not_german;
    }
    /** The second net, for a provider that named no language at all. */
    if (cyrillicShare(heard.text) > 0.3) return VoiceSubmissionStatus.not_german;

    return null;
  }

  private blocked(
    reason: 'cooldown' | 'daily' | 'used_up' | 'budget' | 'wasted',
    retryAt: Date | null,
    source: VoiceSource,
  ) {
    return {
      status: 'blocked' as const,
      reason,
      retry_at: retryAt?.toISOString() ?? null,
      /** A spent budget turns the task into a self-check rather than a wall. */
      self_check: reason === 'budget',
      sample_answer: reason === 'budget' || reason === 'used_up' ? source.task.sampleAnswer : null,
    };
  }

  /** One place to move a row on, so no path can forget to write down what it spent. */
  private async finish(
    id: string,
    status: VoiceSubmissionStatus,
    data: Prisma.VoiceSubmissionUpdateInput = {},
  ) {
    await this.prisma.voiceSubmission.update({ where: { id }, data: { status, ...data } });
  }

  private async loadElementTask(
    elementId: string,
    userId: string,
    role: Role,
  ): Promise<VoiceSource> {
    /** A task still in draft is not found: a student cannot be marked against it. */
    const element = await this.prisma.practiceElement.findFirst({
      where: { id: elementId, ...PUBLISHED },
      include: { material: { include: { module: true } } },
    });
    if (!element) {
      throw new NotFoundException(`Завдання з id ${elementId} не знайдено`);
    }
    if (element.kind !== PracticeElementKind.voice) {
      throw new BadRequestException('Завдання не є усним');
    }
    if (element.material.module?.courseId) {
      await this.courseMaterialService.assertCanAccessModule(
        userId,
        role,
        element.material.module.courseId,
        element.material.moduleId,
      );
    }
    try {
      return this.sourceFromElement(element);
    } catch (error: unknown) {
      if (error instanceof InvalidVoiceTaskError) {
        throw new BadRequestException(error.message);
      }
      throw error;
    }
  }

  /** Every spoken task of one practice, in the author's order. */
  private async loadPracticeElements(
    materialId: string,
    userId: string,
    role: Role,
  ): Promise<{
    sources: VoiceSource[];
    unusable: Array<{ element_id: string; title: string; reason: string }>;
  }> {
    const material = await this.prisma.courseMaterial.findUnique({
      where: { id: materialId },
      include: { module: true },
    });
    if (!material) {
      throw new NotFoundException(`Матеріал з id ${materialId} не знайдено`);
    }
    if (material.module?.courseId) {
      await this.courseMaterialService.assertCanAccessModule(
        userId,
        role,
        material.module.courseId,
        material.moduleId,
      );
    }
    const elements = await this.prisma.practiceElement.findMany({
      where: { materialId, kind: PracticeElementKind.voice, ...PUBLISHED },
      orderBy: { orderIndex: 'asc' },
    });

    const sources: VoiceSource[] = [];
    const unusable: Array<{ element_id: string; title: string; reason: string }> = [];
    for (const element of elements) {
      try {
        sources.push(this.sourceFromElement(element));
      } catch (error: unknown) {
        if (!(error instanceof InvalidVoiceTaskError)) throw error;
        this.logger.warn(
          `Spoken task ${element.id} of practice ${materialId} cannot be marked: ${error.message}`,
        );
        unusable.push({
          element_id: element.id,
          title: element.title,
          reason: error.message,
        });
      }
    }
    return { sources, unusable };
  }

  private sourceFromElement(element: {
    id: string;
    materialId: string;
    title: string;
    body: string | null;
    criteria: string[];
    sampleAnswer: string | null;
    checkerNote: string | null;
    voicePersona: string | null;
  }): VoiceSource {
    return {
      task: parseVoiceTask({
        /** The long form if the author wrote one, otherwise the heading is the whole task. */
        task: element.body?.trim() ? element.body : element.title,
        criteria: element.criteria,
        sampleAnswer: element.sampleAnswer,
        persona: element.voicePersona,
      }),
      checkerNote: element.checkerNote,
      materialId: element.materialId,
      elementId: element.id,
      title: element.title,
    };
  }

  /** A practice may hold several spoken tasks, so attempts belong to the task, not the practice. */
  private whereTask(userId: string, source: VoiceSource) {
    return { userId, practiceElementId: source.elementId };
  }

  /**
   * What the allowance is measured against.
   *
   * Only rows that were actually marked are counted, which is the whole point of the status
   * column: a transcription that led nowhere cost money but did not cost the student a go, and a
   * counter that confused the two would charge them for our failures.
   */
  private async countAttempts(userId: string, source: VoiceSource) {
    const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const monthAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const checked = VoiceSubmissionStatus.checked;

    const [taskRows, todayAcrossTasks, monthAcrossEveryone, grants, course] = await Promise.all([
      this.prisma.voiceSubmission.findMany({
        where: { ...this.whereTask(userId, source), status: checked },
        select: { createdAt: true },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.voiceSubmission.count({
        where: { userId, status: checked, createdAt: { gte: dayAgo } },
      }),
      this.prisma.voiceSubmission.count({
        where: { status: checked, createdAt: { gte: monthAgo } },
      }),
      this.prisma.voiceCheckGrant.aggregate({
        where: this.whereTask(userId, source),
        _sum: { extra: true },
      }),
      this.prisma.courseMaterial.findUnique({
        where: { id: source.materialId },
        select: { module: { select: { course: { select: { voiceChecksPerTask: true } } } } },
      }),
    ]);

    return {
      taskAttempts: taskRows.map((row) => row.createdAt),
      allowedForTask: allowanceFor(
        course?.module?.course?.voiceChecksPerTask,
        grants._sum.extra ?? 0,
      ),
      todayAcrossTasks,
      monthAcrossEveryone,
    };
  }

  private async attemptsLeft(userId: string, source: VoiceSource): Promise<number> {
    const counts = await this.countAttempts(userId, source);
    return Math.max(0, counts.allowedForTask - counts.taskAttempts.length);
  }
}
