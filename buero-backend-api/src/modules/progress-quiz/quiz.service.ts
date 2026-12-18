import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  CourseMaterialType,
  PracticeBlock,
  PracticeElementKind,
  QuizMode,
  Role,
} from "src/generated/prisma/enums";
import { PrismaService } from "../../prisma/prisma.service";
import { PUBLISHED } from "../../common/content/published";

/**
 * How many past goes at a quiz are shown back to the student.
 *
 * Three is enough to see a direction and few enough to stay encouraging; a longer column
 * of one's own failures teaches nothing the last three do not.
 */
const RECENT_ATTEMPTS_SHOWN = 3;
import { askableQuestions, awaitingAudioIds } from "../../common/content/askable";
import { shuffle } from "./shuffle";
import { CourseMaterialService } from "../course-materials/course-material.service";
import {
  describeAcceptedAnswers,
  gradeAnswer,
} from "../exercises/exercise-registry";
import type { AnswerMatchQuality } from "../exercises/normalize-german";
import type { AnswerQuestionDto } from "./dto/answer-question.dto";
import type { SubmitQuizDto } from "./dto/submit-quiz.dto";
import {
  passingPoints,
  scoreAttempt,
  summariseParts,
  type PartResult,
} from "./score-attempt";

/** Materials whose questions are answered through the quiz endpoints. */
const ANSWERABLE_TYPES = new Set<CourseMaterialType>([
  CourseMaterialType.quiz,
  CourseMaterialType.practice,
]);

@Injectable()
export class QuizService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly courseMaterialService: CourseMaterialService,
  ) {}

  async startAttempt(
    userId: string,
    role: Role,
    courseMaterialId: string,
    block?: PracticeBlock,
  ) {
    const material = await this.prisma.courseMaterial.findUnique({
      where: { id: courseMaterialId },
      include: { module: true },
    });
    if (!material) {
      throw new NotFoundException(
        `Матеріал з id ${courseMaterialId} не знайдено`
      );
    }
    /**
     * A lesson's practice is answered through the same endpoints as a quiz: the questions, the
     * attempts and the progress are the same shape. Only where it sits in the lesson list
     * differs, which is not this service's concern.
     */
    if (!ANSWERABLE_TYPES.has(material.type)) {
      throw new BadRequestException(
        "Матеріал не містить питань (потрібен quiz або practice)"
      );
    }
    const courseId = material.module?.courseId;
    if (courseId) {
      await this.courseMaterialService.assertCanAccessCourse(
        userId,
        role,
        courseId,
      );
    }

    /**
     * A sitting belongs to the block it was opened from.
     *
     * Without this, a practice of four blocks had one shared attempt measured against every
     * question in the material: answering all eight Grammatik questions never finished it,
     * because three Lesen questions it had never shown were still counted as unanswered.
     */
    const attempt = await this.prisma.quizAttempt.create({
      data: {
        userId,
        courseMaterialId,
        block: block ?? null,
      },
    });

    return this.toAttemptResponse(attempt);
  }

  /**
   * The questions of a quiz, in the shape a student may see them.
   *
   * Never includes acceptedAnswers or the explanation: the answer key stays on the
   * server, and the explanation is revealed by the submit response once the student
   * has actually answered.
   */
  /**
   * `block` narrows a practice to one of its parts. A quiz has no blocks to speak of, so
   * leaving it out returns everything, which is what the module test and every existing quiz
   * continue to do.
   */
  async getQuestions(
    materialId: string,
    userId: string,
    role: Role,
    block?: PracticeBlock,
  ) {
    const material = await this.assertCanAccessQuiz(materialId, userId, role);

    const [questions, elements] = await Promise.all([
      this.prisma.question.findMany({
        where: { materialId, ...PUBLISHED, ...(block && { block }) },
        orderBy: { orderIndex: "asc" },
      }),
      /**
       * The texts and audio the questions are about. Fetched alongside rather than from their
       * own endpoint: a reading task is one thing on screen, and two requests could show the
       * questions before the text they refer to.
       *
       * Loaded for a whole material as well as for one block. A module test has no block of
       * its own, so asking for one returned nothing - and a test with a Lesen part showed its
       * questions with no text above them and a Hören part with nothing to play. Anything
       * without a question of its own is ignored downstream, so a plain quiz is unaffected.
       */
      this.prisma.practiceElement.findMany({
        where: { materialId, ...PUBLISHED, ...(block && { block }) },
        orderBy: { orderIndex: "asc" },
      }),
    ]);

    /**
     * A recording the author has described but not uploaded yet.
     *
     * The row and the file arrive separately: the CSV names the mp3, and the mp3 is uploaded
     * afterwards. Between the two the element exists with nothing to play, and the questions
     * about it cannot honestly be asked - a student answering them is guessing about a
     * recording they could not hear, and the wrong answers would go into their record.
     *
     * So they are held back rather than shown. The element itself is still sent, because the
     * student is told the task is not ready instead of being shown an empty frame.
     */
    const awaitingAudio = awaitingAudioIds(elements);
    /** Everything that can actually be answered right now; see `askable.ts`. */
    const askable = askableQuestions(questions, awaitingAudio);

    /**
     * Which recordings the student has earned the transcript to.
     *
     * A transcript handed over before the questions are answered turns listening into
     * reading - the task stops testing the ear the moment the words are on screen. It opens
     * once every question about that recording has an answer, whichever sitting each came
     * from, so leaving and coming back does not close it again.
     */
    const transcriptOpen = await this.elementsWithEveryQuestionAnswered(
      askable,
      userId,
    );

    /**
     * The mode travels with the questions because the player has to know, before the
     * first answer, whether to mark answers one at a time or hold everything back
     * until the whole test is submitted.
     */
    const mode = material.quizMode ?? QuizMode.practice;
    /**
     * A test says up front what it is worth and what it takes to pass - that is part of
     * the task, not a result. A practice quiz has no such scale, so it reports none.
     */
    const totalPoints =
      mode === QuizMode.test
        ? askable.reduce((sum, q) => sum + Math.max(1, q.points), 0)
        : null;

    return {
      mode,
      passing_score: material.passingScore,
      total_points: totalPoints,
      passing_points: passingPoints(material.passingScore, totalPoints),
      /** Empty unless a block was asked for; a quiz has nothing to read. */
      elements: elements.map((element) => ({
        id: element.id,
        kind: element.kind,
        title: element.title,
        body: element.body,
        audio_url: element.audioUrl,
        /**
         * Described by the author, not uploaded yet. The screen says so in words; without it
         * the student saw a heading over an empty frame and no reason for it.
         */
        awaiting_audio: awaitingAudio.has(element.id),
        /**
         * So the player can promise a transcript before it is open - but only a promise it
         * can keep. A recording still awaiting its file has its questions held back, so
         * "opens once you have answered every question about it" would be a lock with no
         * key: there is nothing to answer, and the student waits for something that cannot
         * arrive. Those say only that the task is not ready yet.
         */
        has_transcript: Boolean(element.transcript) && !awaitingAudio.has(element.id),
        /** Held back until every question about it has been answered. */
        transcript: transcriptOpen.has(element.id) ? element.transcript : null,
      })),
      questions: askable.map((question) => {
      const payload = (question.payload ?? {}) as {
        options?: Array<{ id: string; text: string }>;
        tokens?: string[];
      };
      return {
        id: question.id,
        type: question.type,
        prompt: question.prompt,
        points: question.points,
        /** Which text or audio this question is about, if any. */
        element_id: question.elementId,
        /**
         * Which skill it belongs to. A module test is taken part by part, and the parts
         * are the skills - so the screen has to be able to tell one question's part from
         * another's without asking the server again.
         */
        block: question.block,
        order_index: question.orderIndex,
        ...(Array.isArray(payload.options) && {
          options: payload.options.map((option) => ({
            id: option.id,
            text: option.text,
          })),
        }),
        /**
         * Shuffled, because the authored order of the words is usually the answer.
         */
        ...(Array.isArray(payload.tokens) && {
          tokens: shuffle(payload.tokens),
        }),
      };
      }),
    };
  }

  /**
   * The elements whose every question this student has already answered.
   *
   * Questions with no element are ignored: nothing is unlocked by them.
   */
  private async elementsWithEveryQuestionAnswered(
    questions: ReadonlyArray<{ id: string; elementId: string | null }>,
    userId: string,
  ): Promise<Set<string>> {
    const bound = questions.filter((question) => question.elementId);
    if (bound.length === 0) return new Set();

    const answered = await this.prisma.questionAttempt.findMany({
      where: { userId, questionId: { in: bound.map((q) => q.id) } },
      select: { questionId: true },
      distinct: ["questionId"],
    });
    const answeredIds = new Set(answered.map((a) => a.questionId));

    const open = new Set<string>();
    for (const elementId of new Set(bound.map((q) => q.elementId as string))) {
      const its = bound.filter((question) => question.elementId === elementId);
      if (its.every((question) => answeredIds.has(question.id))) {
        open.add(elementId);
      }
    }
    return open;
  }

  /**
   * The student's last finished attempt at this quiz, or null if there is none.
   *
   * Without this, leaving a lesson and coming back showed an empty quiz: the work was
   * recorded but never shown again, so the answers and explanations were effectively
   * lost the moment the student navigated away.
   */
  async getLastAttempt(
    materialId: string,
    userId: string,
    role: Role,
    block?: PracticeBlock,
  ) {
    const material = await this.assertCanAccessQuiz(materialId, userId, role);

    /**
     * The best attempt, not the most recent one: however many times a student tries,
     * what they see when they come back is the best they have managed. A later, worse
     * attempt must not replace it.
     */
    const { best: attempt, hasOutdated, history } = await this.bestCurrentAttempt(
      materialId,
      userId,
      block,
    );
    if (!attempt) {
      /**
       * Nothing to replay, but say whether that is because the quiz changed - the
       * student should know their earlier result no longer applies rather than find
       * an empty quiz where a score used to be.
       */
      return hasOutdated ? { outdated: true } : null;
    }

    const [answers, questions] = await Promise.all([
      this.prisma.questionAttempt.findMany({
        where: { quizAttemptId: attempt.id },
      }),
      /** The set the student was shown, not everything published; see `askableOf`. */
      this.askableOf(materialId, block),
    ]);
    const questionsById = new Map(questions.map((q) => [q.id, q]));

    const score = attempt.score != null ? Number(attempt.score) : 0;
    const reveal = this.mayRevealAnswers(material, score);

    const attemptCount = await this.prisma.quizAttempt.count({
      where: {
        userId,
        courseMaterialId: materialId,
        completedAt: { not: null },
        ...(block ? { block } : {}),
      },
    });

    /**
     * Points are recomputed from the answers rather than stored on the attempt. The
     * stored percentage is what decides pass or fail; the points are how that number
     * is shown back to the student, and deriving them keeps the two from drifting
     * apart when a question's weight is later corrected.
     */
    const mode = material.quizMode ?? QuizMode.practice;
    const correctById = new Map(
      answers.map((answer) => [answer.questionId, answer.isCorrect]),
    );
    const gradedQuestions = questions.map((question) => ({
      points: question.points,
      correct: correctById.get(question.id) ?? false,
      partTitle: question.partTitle,
      reviewLesson: question.reviewLesson,
      /** The skill, where the author named one: a test is read by skill, not by lesson. */
      block: question.block,
    }));
    const scored = scoreAttempt(mode, gradedQuestions);

    return {
      attempt_id: attempt.id,
      completed_at: attempt.completedAt?.toISOString() ?? null,
      /**
       * What was typed and not yet sent, for a sitting still in progress. Empty for a
       * finished one, whose answers come back graded in `answers` below.
       */
      draft_answers: attempt.completedAt
        ? []
        : Object.values(
            (attempt.answersSnapshot as Record<
              string,
              { question_id: string; answer: string | string[] }
            > | null) ?? {},
          ),
      score,
      total: questions.length,
      correct: answers.filter((answer) => answer.isCorrect).length,
      earned_points: scored.earnedPoints,
      total_points: scored.totalPoints,
      attempts: attemptCount,
      mode,
      passing_score: material.passingScore,
      passing_points: passingPoints(material.passingScore, scored.totalPoints),
      passed: material.passingScore == null ? null : score >= material.passingScore,
      reveal_answers: reveal,
      /** The last few goes, newest first, so the student can see a direction. */
      recent_attempts: history,
      parts: toPartsResponse(summariseParts(mode, gradedQuestions)),
      answers: answers.flatMap((answer) => {
        const question = questionsById.get(answer.questionId);
        if (!question) return [];
        /**
         * Re-graded rather than stored: the quality of a near miss is derived from the
         * answer, so keeping it in two places would let the two disagree.
         */
        const graded = gradeAnswer(
          question,
          answer.rawAnswer as string | string[],
        );
        return [
          {
            question_id: answer.questionId,
            correct: answer.isCorrect,
            quality: graded.quality,
            /** Waits for the pass, with the key: in practice it names the answer. */
            explanation: reveal ? question.explanation : null,
            /**
             * Which lesson this one question came from.
             *
             * It was reported for the part only, which is the right size for a test broken
             * down by lesson and the wrong one for a test broken down by skill: a student
             * looking at a Hören mistake needs the lesson that taught it, not the lesson
             * that happened to be first in the part.
             */
            review_lesson: question.reviewLesson,
            accepted_answers: reveal ? describeAcceptedAnswers(question) : [],
            raw_answer: answer.rawAnswer as string | string[],
          },
        ];
      }),
    };
  }

  /**
   * The student's best attempt at the quiz **as it stands today**.
   *
   * A score only means something against the set of questions it was earned on. When
   * the author adds or removes a question, an older attempt answered a different quiz:
   * showing 100% from before a ninth question was added would overstate what the
   * student has actually done. Such attempts are passed over, and the next attempt
   * sets the result again.
   */
  /**
   * The questions of this material that a student can actually be asked right now.
   *
   * The published set and the askable set are not the same thing, and the difference is
   * what kept going wrong. A recording still waiting for its file takes its questions off
   * the screen; every place that compares, counts or marks a set of questions has to use
   * the same set the student was shown, or it decides about work that never happened - a
   * test marked out of eighteen points when thirteen were offered, a finished sitting
   * declared stale because it held thirteen answers to eighteen questions, and a practice
   * that could never be completed.
   *
   * One method, so the next place to ask this question gets the same answer.
   */
  private async askableOf(materialId: string, block?: PracticeBlock) {
    const [questions, elements] = await Promise.all([
      this.prisma.question.findMany({
        where: { materialId, ...PUBLISHED, ...(block ? { block } : {}) },
        orderBy: { orderIndex: "asc" },
      }),
      this.prisma.practiceElement.findMany({
        where: { materialId, ...PUBLISHED },
        select: { id: true, kind: true, audioUrl: true },
      }),
    ]);
    return askableQuestions(questions, awaitingAudioIds(elements));
  }

  private async bestCurrentAttempt(
    materialId: string,
    userId: string,
    block?: PracticeBlock,
  ) {
    /**
     * Compared against what could be asked, not against what exists.
     *
     * A sitting is this quiz's if it answered exactly this quiz's questions. Measured
     * against every published question, a test with a recording still missing its file
     * could never match - thirteen answers against eighteen questions - so a student who
     * had just passed was told the quiz had changed and sent to take it again, and the
     * result they had earned disappeared.
     */
    const questions = await this.askableOf(materialId, block);
    const currentIds = new Set(questions.map((question) => question.id));

    /**
     * Only sittings of the same block are comparable. Measuring a Grammatik sitting against
     * the whole practice made it read as an attempt at an older set of questions the moment
     * a text was added to Lesen, and the student was told their quiz had changed.
     */
    const sittings = await this.prisma.quizAttempt.findMany({
      where: {
        userId,
        courseMaterialId: materialId,
        /**
         * This block's sittings, and the ones recorded before a sitting knew its block.
         *
         * An older sitting is claimed by a block only if the questions it answered are
         * exactly that block's - the check below decides that, and it is the same check
         * that already told a current sitting from a stale one. So work done before blocks
         * existed keeps being shown, and nothing had to be written to say so.
         */
        ...(block ? { OR: [{ block }, { block: null }] } : {}),
      },
      include: { questionAttempts: { select: { questionId: true } } },
      /** Best first among the finished; newest first among those still in progress. */
      orderBy: [{ score: "desc" }, { completedAt: "desc" }, { createdAt: "desc" }],
    });

    /**
     * Unfinished sittings are read in the same query rather than a second one: they are the
     * same rows, told apart by a column, and the two were only ever separated because
     * nothing used to look at the unfinished ones.
     */
    const attempts = sittings.filter((sitting) => sitting.completedAt !== null);

    const answeredIds = (attempt: (typeof attempts)[number]) =>
      new Set(attempt.questionAttempts.map((answer) => answer.questionId));

    const current = attempts.filter((attempt) => {
      const answered = answeredIds(attempt);
      return (
        answered.size === currentIds.size &&
        [...answered].every((id) => currentIds.has(id))
      );
    });

    /**
     * Which sittings are this block's at all.
     *
     * A sitting that says which block it is speaks for itself. One recorded before blocks
     * existed is this block's only if everything it answered is in this block - otherwise it
     * is another block's work, and must not make this one announce that the quiz has changed.
     * Opening Lesen for the first time and being told to redo it is exactly what that
     * confusion looked like.
     */
    const ofThisBlock = attempts.filter(
      (attempt) =>
        attempt.block === (block ?? null) ||
        (attempt.block === null &&
          [...answeredIds(attempt)].every((id) => currentIds.has(id))),
    );

    /**
     * A sitting the student walked away from, picked up where they left it.
     *
     * Only finished sittings were ever replayed, so answering three questions of eight and
     * closing the tab lost all three - the student came back to a blank block with no sign
     * that they had started it. Nothing was broken; the work simply had nowhere to be read
     * back from.
     *
     * The most recent one, not the best: an unfinished sitting has no score to be best at,
     * and the student means to continue the one they were in. It is only offered when every
     * question it answered is still in the block, which is the same test a finished sitting
     * has to pass.
     */
    /**
     * A sitting holds work in one of two shapes, and either counts.
     *
     * A practice records each answer as it is marked, so its work is in `question_attempts`.
     * A test marks nothing until it is handed in, so its work is the draft in
     * `answers_snapshot` - and requiring the first of those locked every test draft out of
     * being resumed, which is exactly the loss the draft was written to prevent.
     */
    const hasWork = (sitting: (typeof sittings)[number]): boolean =>
      sitting.questionAttempts.length > 0 ||
      Object.keys(
        (sitting.answersSnapshot as Record<string, unknown> | null) ?? {},
      ).length > 0;

    const resumable =
      current.length > 0
        ? null
        : (sittings.find(
            (sitting) =>
              sitting.completedAt === null &&
              hasWork(sitting) &&
              [...answeredIds(sitting)].every((id) => currentIds.has(id)),
          ) ?? null);

    /**
     * The last three goes at this quiz, newest first.
     *
     * Three because a list is for seeing a direction - 40, 55, 72 says the work is paying
     * off, and that is the whole value of it. Ten rows say nothing three do not, and a
     * student on their tenth attempt is the last person who needs a column of their own
     * failures. Only the percentage is kept: the answers of an old sitting belong to that
     * sitting, and the result on screen is always the best one.
     *
     * Ordered by when they were finished, which is not how `sittings` is sorted - that is
     * best-first, because the result shown is the best. A history in score order would
     * read as progress that never happened.
     */
    const history = current
      .flatMap((attempt) =>
        /** Narrowed rather than asserted: a row with no date simply has no history to show. */
        attempt.completedAt
          ? [{ at: attempt.completedAt, score: Number(attempt.score ?? 0) }]
          : [],
      )
      .sort((a, b) => b.at.getTime() - a.at.getTime())
      .slice(0, RECENT_ATTEMPTS_SHOWN)
      .map((entry) => ({
        score: entry.score,
        completed_at: entry.at.toISOString(),
      }));

    return {
      best: current[0] ?? resumable ?? null,
      history,
      questionCount: currentIds.size,
      /**
       * True when the student has a finished attempt at this block, but at an older set.
       * A sitting still in progress is not an older set - it is this one, half done.
       */
      hasOutdated:
        current.length === 0 && resumable === null && ofThisBlock.length > 0,
    };
  }

  /** Shared access check for the quiz endpoints that work from a material id. */
  private async assertCanAccessQuiz(
    materialId: string,
    userId: string,
    role: Role,
  ) {
    const material = await this.prisma.courseMaterial.findUnique({
      where: { id: materialId },
      include: { module: true },
    });
    if (!material) {
      throw new NotFoundException(`Матеріал з id ${materialId} не знайдено`);
    }
    /**
     * A lesson's practice is answered through the same endpoints as a quiz: the questions, the
     * attempts and the progress are the same shape. Only where it sits in the lesson list
     * differs, which is not this service's concern.
     */
    if (!ANSWERABLE_TYPES.has(material.type)) {
      throw new BadRequestException("Матеріал не містить питань (потрібен quiz або practice)");
    }
    if (material.module?.courseId) {
      await this.courseMaterialService.assertCanAccessModule(
        userId,
        role,
        material.module.courseId,
        material.moduleId,
        material.id,
      );
    }
    return material;
  }

  /**
   * Keeps what the student has typed so far, without marking any of it.
   *
   * A module test is answered as a whole: nothing reaches the server until the student
   * presses finish, so a closed tab used to take twenty answers with it. The sitting now
   * carries them in `answers_snapshot` - the column the schema already set aside for
   * resuming - and they are written back on the next visit.
   *
   * Deliberately not graded and not turned into `question_attempts`: the answers are a
   * draft. Grading them here would leak the result mid-test, and recording them as real
   * answers would have them counted twice when the test is finally submitted.
   */
  async saveDraft(
    attemptId: string,
    userId: string,
    answers: ReadonlyArray<{ question_id: string; answer: string | string[] }>,
  ) {
    const attempt = await this.prisma.quizAttempt.findUnique({
      where: { id: attemptId },
      select: { id: true, userId: true, completedAt: true },
    });
    if (!attempt || attempt.userId !== userId) {
      throw new NotFoundException(`Спробу з id ${attemptId} не знайдено`);
    }
    /**
     * A finished sitting is a record, not a draft. Writing over it would let a student
     * change the answers behind a mark they already have.
     */
    if (attempt.completedAt) {
      throw new BadRequestException(
        "Спробу вже завершено, відповіді не приймаються",
      );
    }

    const snapshot: Record<string, { question_id: string; answer: string | string[] }> =
      {};
    for (const item of answers) {
      snapshot[`question_${item.question_id}`] = {
        question_id: item.question_id,
        answer: item.answer,
      };
    }

    await this.prisma.quizAttempt.update({
      where: { id: attemptId },
      data: { answersSnapshot: snapshot as object },
    });

    return { attempt_id: attemptId, saved: answers.length };
  }

  async getAttempt(attemptId: string, userId: string) {
    const attempt = await this.prisma.quizAttempt.findUnique({
      where: { id: attemptId },
    });
    if (!attempt) {
      throw new NotFoundException(`Спробу з id ${attemptId} не знайдено`);
    }
    if (attempt.userId !== userId) {
      throw new NotFoundException(`Спробу з id ${attemptId} не знайдено`);
    }
    return this.toAttemptResponse(attempt);
  }

  /**
   * Відправити всі відповіді квізу за раз: валідація по content, збереження snapshot,
   * підрахунок score, завершення спроби, оновлення course_progress.
   */
  /**
   * Grades one answer as soon as it is given.
   *
   * Immediate feedback is what makes a practice quiz teach rather than test: the
   * student sees at once whether they were right and reads the explanation while the
   * question is still in mind. A question can only be answered once per attempt -
   * otherwise the feedback would just hand over the answer to enter next.
   *
   * The attempt finishes itself once every question has been answered, so no separate
   * submit is needed in this mode. Quizzes meant as assessment keep using submitQuiz,
   * which reveals nothing until everything has been sent.
   */
  async answerQuestion(
    attemptId: string,
    userId: string,
    body: AnswerQuestionDto,
  ) {
    const attempt = await this.loadOwnAttempt(attemptId, userId);
    if (attempt.completedAt) {
      throw new BadRequestException(
        "Спробу вже завершено, відповіді не приймаються",
      );
    }

    const material = await this.prisma.courseMaterial.findUnique({
      where: { id: attempt.courseMaterialId },
      select: { quizMode: true },
    });
    if (material?.quizMode === QuizMode.test) {
      throw new BadRequestException(
        "Тест перевіряється цілком: надішліть усі відповіді разом",
      );
    }

    const question = await this.prisma.question.findFirst({
      where: {
        id: body.question_id,
        materialId: attempt.courseMaterialId,
        ...PUBLISHED,
      },
    });
    if (!question) {
      throw new NotFoundException(
        `Питання з id "${body.question_id}" не знайдено в цьому квізі`,
      );
    }

    const already = await this.prisma.questionAttempt.findFirst({
      where: { quizAttemptId: attemptId, questionId: question.id },
    });
    if (already) {
      throw new BadRequestException("На це питання вже відповіли");
    }

    const graded = gradeAnswer(question, body.answer);
    await this.prisma.questionAttempt.create({
      data: {
        userId,
        questionId: question.id,
        quizAttemptId: attemptId,
        isCorrect: graded.correct,
        rawAnswer: body.answer as object,
      },
    });

    const [questionCount, answers] = await Promise.all([
      /** Only what this sitting actually asks: its own block, or the whole quiz. */
      this.prisma.question.count({
        where: {
          materialId: attempt.courseMaterialId,
          ...PUBLISHED,
          ...(attempt.block ? { block: attempt.block } : {}),
        },
      }),
      this.prisma.questionAttempt.findMany({
        where: { quizAttemptId: attemptId },
        select: { isCorrect: true },
      }),
    ]);

    const finished = answers.length >= questionCount;
    const summary = finished
      ? await this.finishAttempt(attempt, userId, answers, questionCount)
      : null;

    return {
      question_id: question.id,
      correct: graded.correct,
      quality: graded.quality,
      explanation: question.explanation,
      /**
       * Revealed only for the question just answered. Without it a wrong answer tells
       * the student nothing about what the right one was.
       */
      accepted_answers: describeAcceptedAnswers(question),
      answered: answers.length,
      total: questionCount,
      summary,
    };
  }

  /**
   * Scores the attempt, marks it complete and records progress on the material.
   *
   * Only ever reached from `answerQuestion`, which a test is not allowed to use, so
   * this is the practice path: scored on questions, with the authored point weights
   * deliberately left out of it.
   */
  private async finishAttempt(
    attempt: { id: string; courseMaterialId: string; block?: PracticeBlock | null },
    userId: string,
    answers: Array<{ isCorrect: boolean }>,
    questionCount: number,
  ) {
    /** Padded to the full quiz, so a question left unanswered counts as a wrong one. */
    const graded = answers.map((answer) => ({
      points: 1,
      correct: answer.isCorrect,
    }));
    while (graded.length < questionCount) {
      graded.push({ points: 1, correct: false });
    }
    const { score, correct: correctCount } = scoreAttempt(
      QuizMode.practice,
      graded,
    );
    const completedAt = new Date();

    await this.prisma.quizAttempt.update({
      where: { id: attempt.id },
      data: { score, completedAt },
    });
    const bestScore = await this.recordMaterialProgress(
      attempt.courseMaterialId,
      userId,
      score,
      completedAt,
      attempt.block ?? undefined,
    );

    /**
     * Both numbers travel together so the interface never has to guess which it is
     * showing: a student who does worse on a retry saw their score drop on the page
     * and then rise again after a reload, with nothing to explain either.
     */
    return { score, best_score: bestScore, total: questionCount, correct: correctCount };
  }

  private async loadOwnAttempt(attemptId: string, userId: string) {
    const attempt = await this.prisma.quizAttempt.findUnique({
      where: { id: attemptId },
    });
    // Someone else's attempt reads as missing rather than as forbidden.
    if (!attempt || attempt.userId !== userId) {
      throw new NotFoundException(`Спробу з id ${attemptId} не знайдено`);
    }
    return attempt;
  }

  /**
   * Whether this attempt may see the answer key - the wording that would have counted.
   *
   * Practice always may; that is the whole point of it. A test only after it has been
   * passed: its questions are a fixed set rather than drawn from a pool, so handing
   * over the key after a failure would turn the retake into copying it out.
   *
   * It gates the explanation with it, and that is a correction of an earlier reading.
   * The explanation was meant to teach the rule rather than give the answer - "після weil
   * дієслово стоїть у самому кінці" is the lesson, not the solution. In the author's own
   * material it rarely divides that cleanly: "Жіночий рід у Dativ — der" is the answer,
   * printed under the question. Keeping the key back while printing that beside it was a
   * rule that could not hold.
   *
   * A student who failed is not left with nothing. They are told which parts were weak
   * and which lessons to go back over - that is what the result screen is for. What waits
   * for the pass is the question-by-question account.
   */
  private mayRevealAnswers(
    material: { quizMode: QuizMode | null; passingScore: number | null },
    score: number,
  ): boolean {
    return this.hasPassed(material, score);
  }

  /**
   * Whether this score counts as having got through the material.
   *
   * A practice quiz has nothing to fail - it is taken as many times as it takes - so any
   * score is a pass. A test passes at its threshold, and a test with no threshold set
   * cannot be failed either.
   *
   * Kept apart from `mayRevealAnswers` although the two agree today: one decides what a
   * student is shown, the other whether the material is done. Changing when the answer
   * key appears must not quietly change what counts as finished.
   */
  private hasPassed(
    material: { quizMode: QuizMode | null; passingScore: number | null },
    score: number,
  ): boolean {
    if (material.quizMode !== QuizMode.test) return true;
    if (material.passingScore == null) return true;
    return score >= material.passingScore;
  }

  /** True when no question of this practice is left without an answer from this student. */
  private async everyBlockAnswered(
    courseMaterialId: string,
    userId: string,
  ): Promise<boolean> {
    /** Only what could be asked: a silent recording must not make a practice unfinishable. */
    const questions = await this.askableOf(courseMaterialId);
    if (questions.length === 0) return false;

    const answered = await this.prisma.questionAttempt.findMany({
      where: { userId, questionId: { in: questions.map((q) => q.id) } },
      select: { questionId: true },
      distinct: ['questionId'],
    });
    return answered.length === questions.length;
  }

  private async recordMaterialProgress(
    courseMaterialId: string,
    userId: string,
    score: number,
    completedAt: Date,
    block?: PracticeBlock,
  ): Promise<number> {
    const material = await this.prisma.courseMaterial.findUnique({
      where: { id: courseMaterialId },
      include: { module: true },
    });
    const courseId = material?.module?.courseId;
    if (!courseId) return score;

    /**
     * The best attempt is what counts, however many there were: a student who retries
     * and does worse should not lose the result they already earned. `completedAt` is
     * always refreshed, so the material still reads as recently worked on.
     */
    const { best } = await this.bestCurrentAttempt(courseMaterialId, userId, block);
    const previousBest = best?.score != null ? Number(best.score) : null;
    const bestScore =
      previousBest != null ? Math.max(previousBest, score) : score;

    /**
     * A test below its threshold is not finished, so nothing is written: no tick in the
     * lesson list and no share of the course counted. Marking it done anyway told the
     * student two opposite things at once - "не зараховано" beside a tick - and let a
     * course reach 100% on tests that were never passed.
     *
     * The judgement is on the best attempt rather than this one, which is the same rule
     * the score itself follows: having passed once, a worse retry cannot take it away.
     */
    if (!this.hasPassed(material, bestScore)) {
      return bestScore;
    }

    /**
     * One block finished is not the practice finished.
     *
     * A practice is ticked in the lesson list only once every question in it has been
     * answered, whichever sitting each answer came from - the same rule the practice hub
     * uses to say four of four. Ticking it after Grammatik alone told the student the
     * lesson was behind them while three blocks were still untouched.
     */
    if (block && !(await this.everyBlockAnswered(courseMaterialId, userId))) {
      return bestScore;
    }

    await this.prisma.courseProgress.upsert({
      where: {
        userId_courseId_courseMaterialId: { userId, courseId, courseMaterialId },
      },
      create: { userId, courseId, courseMaterialId, completedAt, score: bestScore },
      update: { completedAt, score: bestScore },
    });

    return bestScore;
  }

  async submitQuiz(
    attemptId: string,
    userId: string,
    body: SubmitQuizDto,
  ) {
    const attempt = await this.prisma.quizAttempt.findUnique({
      where: { id: attemptId },
      include: { courseMaterial: true },
    });
    if (!attempt) {
      throw new NotFoundException(`Спробу з id ${attemptId} не знайдено`);
    }
    if (attempt.userId !== userId) {
      throw new NotFoundException(`Спробу з id ${attemptId} не знайдено`);
    }
    if (attempt.completedAt) {
      throw new BadRequestException(
        "Спробу вже завершено, відповіді не приймаються",
      );
    }

    /**
     * Questions come from the table, not from the material's JSON. That is what makes
     * a per-question record possible, and it is also why the score is now out of the
     * number of questions in the quiz rather than the number of answers the browser
     * happened to send - previously one correct answer out of ten scored 100%.
     */
    const [allQuestions, elements] = await Promise.all([
      this.prisma.question.findMany({
        where: { materialId: attempt.courseMaterialId, ...PUBLISHED },
        orderBy: { orderIndex: "asc" },
      }),
      this.prisma.practiceElement.findMany({
        where: { materialId: attempt.courseMaterialId, ...PUBLISHED },
        select: { id: true, kind: true, audioUrl: true },
      }),
    ]);
    /**
     * Marked against what was asked, not against what exists.
     *
     * A recording still waiting for its file takes its questions off the screen, and they
     * have to come off the mark sheet with them - otherwise the test is scored out of
     * points the student was never offered, and five silent questions turn a pass into a
     * fail. The same rule decides both; see `askable.ts`.
     */
    const questions = askableQuestions(allQuestions, awaitingAudioIds(elements));
    if (questions.length === 0) {
      throw new BadRequestException(
        "Квіз не містить питань",
      );
    }
    const questionsById = new Map(questions.map((q) => [q.id, q]));

    const snapshot: Record<string, { question_id: string; answer: string | string[] }> = {};
    const results: Array<{
      question_id: string;
      correct: boolean;
      quality: AnswerMatchQuality;
      explanation: string | null;
      /** The lesson that taught this one question, for the result's list of mistakes. */
      review_lesson: string | null;
    }> = [];
    const answeredIds = new Set<string>();
    let correctCount = 0;

    for (const a of body.answers) {
      const question = questionsById.get(a.question_id);
      if (!question) {
        throw new BadRequestException(
          `Питання з id "${a.question_id}" не знайдено в квізі`,
        );
      }
      if (answeredIds.has(a.question_id)) {
        throw new BadRequestException(
          `Питання з id "${a.question_id}" надіслано двічі`,
        );
      }
      answeredIds.add(a.question_id);

      snapshot[`question_${a.question_id}`] = {
        question_id: a.question_id,
        answer: a.answer,
      };

      const graded = gradeAnswer(question, a.answer);
      results.push({
        question_id: a.question_id,
        correct: graded.correct,
        quality: graded.quality,
        // Authored alongside the question; shown only now that it has been answered.
        explanation: question.explanation,
        review_lesson: question.reviewLesson,
      });
      if (graded.correct) correctCount += 1;
    }

    // An unanswered question is a wrong one, so it still appears in the breakdown.
    for (const question of questions) {
      if (answeredIds.has(question.id)) continue;
      results.push({
        question_id: question.id,
        correct: false,
        quality: "none",
        explanation: question.explanation,
        review_lesson: question.reviewLesson,
      });
    }

    const orderById = new Map(questions.map((q, index) => [q.id, index]));
    results.sort(
      (a, b) =>
        (orderById.get(a.question_id) ?? 0) - (orderById.get(b.question_id) ?? 0),
    );

    /**
     * A test is scored on its points, a practice quiz on its questions. Which one this
     * is has to be settled here rather than in the interface: the number that decides
     * whether the student passed is the one the server stores.
     */
    const mode = attempt.courseMaterial.quizMode ?? QuizMode.practice;
    const correctById = new Map(
      results.map((result) => [result.question_id, result.correct]),
    );
    const graded = questions.map((question) => ({
      points: question.points,
      correct: correctById.get(question.id) ?? false,
      partTitle: question.partTitle,
      reviewLesson: question.reviewLesson,
      /** The skill, where the author named one: a test is read by skill, not by lesson. */
      block: question.block,
    }));
    const scored = scoreAttempt(mode, graded);
    const parts = summariseParts(mode, graded);
    const { score, total } = scored;
    const completedAt = new Date();

    const updated = await this.prisma.quizAttempt.update({
      where: { id: attemptId },
      data: {
        answersSnapshot: snapshot as object,
        score,
        completedAt,
      },
    });

    /**
     * One row per answered question. This is the record every later feature needs -
     * reviewing mistakes, repeating what was failed, a breakdown by topic - none of
     * which a single quiz score can answer.
     */
    await this.prisma.questionAttempt.createMany({
      data: body.answers.map((a) => ({
        userId,
        questionId: a.question_id,
        quizAttemptId: attemptId,
        isCorrect:
          results.find((r) => r.question_id === a.question_id)?.correct ?? false,
        rawAnswer: a.answer as object,
      })),
    });

    const bestScore = await this.recordMaterialProgress(
      attempt.courseMaterialId,
      userId,
      score,
      completedAt,
    );

    const { passingScore } = attempt.courseMaterial;
    const reveal = this.mayRevealAnswers(attempt.courseMaterial, score);

    /**
     * Read back after the write, so the sitting just handed in is in it.
     *
     * The student's own attempt has to be the first row of its own history, and the one
     * before it the second - that is the whole point of showing three. Reusing the lookup
     * also means the history is filtered the same way the result is: sittings of this
     * quiz, not of an older set of questions.
     */
    const { history } = await this.bestCurrentAttempt(
      attempt.courseMaterialId,
      userId,
      attempt.block ?? undefined,
    );

    return {
      attempt: this.toAttemptResponse(updated),
      /** The last few goes, newest first, this one included. */
      recent_attempts: history,
      score,
      best_score: bestScore,
      total,
      correct: correctCount,
      /**
       * Null on a practice quiz: showing "8 of 8 points" where the author never set a
       * weight would invent a scale the lesson does not have.
       */
      earned_points: scored.earnedPoints,
      total_points: scored.totalPoints,
      mode,
      passing_score: passingScore,
      passing_points: passingPoints(passingScore, scored.totalPoints),
      passed: passingScore == null ? null : score >= passingScore,
      reveal_answers: reveal,
      parts: toPartsResponse(parts),
      /**
       * The question-by-question account waits for the pass, explanation included. A
       * failed test comes back as parts and lessons, which is what tells the student
       * where to go without telling them what to type.
       */
      results: results.map((result) => ({
        ...result,
        explanation: reveal ? result.explanation : null,
        accepted_answers: reveal
          ? describeAcceptedAnswers(questionsById.get(result.question_id)!)
          : [],
      })),
    };
  }

  private toAttemptResponse(attempt: {
    id: string;
    courseMaterialId: string;
    answersSnapshot: unknown;
    score: unknown;
    completedAt: Date | null;
    createdAt: Date;
  }) {
    return {
      id: attempt.id,
      course_material_id: attempt.courseMaterialId,
      status: attempt.completedAt
        ? ("completed" as const)
        : ("in_progress" as const),
      answers_snapshot: attempt.answersSnapshot as Record<
        string,
        unknown
      > | null,
      score: attempt.score != null ? Number(attempt.score) : null,
      completed_at: attempt.completedAt?.toISOString() ?? null,
      created_at: attempt.createdAt.toISOString(),
    };
  }

}

/**
 * The part breakdown in the shape the API speaks. Empty for a practice quiz, and for a
 * test whose questions were imported before parts were recorded.
 */
const toPartsResponse = (parts: readonly PartResult[]) =>
  parts.map((part) => ({
    title: part.title,
    review_lesson: part.reviewLesson,
    earned_points: part.earnedPoints,
    total_points: part.totalPoints,
    correct: part.correct,
    total: part.total,
    weak: part.weak,
  }));
