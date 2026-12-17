import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Mic, Send, Square } from 'lucide-react';
import {
  fetchPracticeVoiceTasks,
  submitVoiceAnswer,
  type SpokenAssessment,
  type VoiceAttempt,
  type VoiceSubmitResponse,
  type VoiceTask,
  type VoiceTasksResponse,
} from '@/api/voiceApi';
import { BaseDialog } from '@/components/modal';
import { getErrorMessage } from '@/helpers/getErrorMessage';
import { useAppSelector } from '@/redux/hooks';
import { selectCurrentUser } from '@/redux/slices/user/userSelectors';
import { readMarks } from '@/features/course-learning/WritingPanel/marks';
import Folder from './ui/Folder';
import { CARD_TITLE, EYEBROW, SECTION_TITLE } from './ui/headings';
import Segments from './ui/Segments';
import { placeCorrections } from './placeCorrections';
import { asClock } from './useRecorder';
import { MAX_SECONDS, MIN_SECONDS, useVoiceRecorder } from './useVoiceRecorder';
import { blobOf, MAX_TAKES, taskKeyFor, type VoiceTake } from './voiceDraftStore';

export type PracticeVoiceTasksProps = {
  courseMaterialId: string;
  /** Continues the numbering of the recorded tasks above, so one screen counts once. */
  startAt?: number;
  /**
   * Whether these are the only spoken tasks in the block.
   *
   * It decides who says the promise about the recording. With recorded tasks above, there are two
   * opposite promises on one screen and each needs its own heading to be told apart. Alone, there
   * is only one promise, the block has already made it at the top, and repeating it under a second
   * heading says the same thing twice and puts a divider through a block that has one half.
   */
  alone?: boolean;
  /**
   * How many checked tasks there turned out to be, reported once they are known.
   *
   * The block above this one calls itself ungraded in its header and in its intro, and with a
   * checked task on the page both of those are untrue. It cannot know without being told, and
   * this is the telling. Held in a ref rather than listed as a dependency: a parent that passes
   * an inline arrow would otherwise rebuild the loader on every render and fetch in a loop,
   * which this repository has been bitten by before - see `editorLoadsOnce.test.tsx`.
   */
  onCount?: (count: number) => void;
};

/**
 * The spoken tasks of a practice that get checked, each one drawn as a conversation.
 *
 * A spoken task is a turn in a conversation - somebody says something to you, you answer, they
 * answer back - and a form with a rubric above it and a result below it is not the shape of that.
 * As a thread it is: the character asks, you speak, your words appear as your own message with
 * the mistakes marked in them, and the character replies underneath.
 *
 * One thread per task rather than one for the lesson, because each task has its own character and
 * its own allowance. Threading them together would put Max's reply above Lena's question and make
 * two conversations look like one that does not follow.
 *
 * They live inside the Sprechen block rather than beside it, so that the two promises about
 * recordings are read together: the task above keeps your recording so you can listen to yourself
 * later, this one deletes it the moment the words are out of it.
 *
 * Nothing is drawn at all when a lesson has no such task, which is most of them today.
 */
const PracticeVoiceTasks: React.FC<PracticeVoiceTasksProps> = ({
  courseMaterialId,
  startAt = 1,
  alone = false,
  onCount,
}) => {
  const { t } = useTranslation();

  const [data, setData] = useState<VoiceTasksResponse | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const report = useRef(onCount);
  useEffect(() => {
    report.current = onCount;
  }, [onCount]);

  const load = useCallback(async () => {
    try {
      const answer = await fetchPracticeVoiceTasks(courseMaterialId);
      setData(answer);
      /** Cleared on the way out rather than on the way in: nothing is set before the answer. */
      setFailed(null);
      report.current?.(answer.tasks.length);
    } catch (err: unknown) {
      setFailed(getErrorMessage(err, t('practice.voice.loadFailed')));
      /** A block that could not ask keeps its own promises: as far as it knows, none exist. */
      report.current?.(0);
    }
  }, [courseMaterialId, t]);

  /**
   * Asked for once, on the way in.
   *
   * The request is made inside an async closure rather than as a bare `void load()`, which is
   * the shape the hooks rule accepts: nothing about this component's state is touched until the
   * server has answered, and written this way that is plain to the linter as well as to a reader.
   */
  useEffect(() => {
    void (async () => {
      await load();
    })();
  }, [load]);

  /**
   * A failure here is a line, not a screen.
   *
   * The recorded tasks above it loaded and work; taking the block down because the checked ones
   * did not load would take away something that is fine.
   */
  if (failed) {
    return (
      <p className="mt-8 text-sm text-[var(--color-lesson-muted)]" role="status">
        {failed}
      </p>
    );
  }

  if (!data || (data.tasks.length === 0 && data.unusable.length === 0)) return null;

  return (
    <section className={alone ? '' : 'mt-12'}>
      {/**
       * The heading and the promise, said here only when there is something to tell these tasks
       * apart from. The recorded tasks above make the opposite promise about the recording, a few
       * centimetres up the same page, and that is what the heading is for. When they are not
       * there the block's own intro carries this promise instead.
       */}
      {alone ? null : (
        <>
          <h3 className={SECTION_TITLE}>{t('practice.voice.heading')}</h3>
          <p className="mt-2 text-sm leading-[1.6] text-[var(--color-lesson-muted)]">
            {t('practice.voice.intro')}
          </p>
        </>
      )}

      <ol className={`${alone ? '' : 'mt-6'} flex flex-col gap-8`}>
        {data.tasks.map((task, index) => (
          <li key={task.element_id}>
            <VoiceThread task={task} position={startAt + index} onChecked={load} />
          </li>
        ))}
      </ol>

      {/**
       * A task whose author has not finished it is named rather than hidden. Saying "not ready
       * yet" costs a shrug; leaving it out silently costs work the student was set and never saw.
       */}
      {data.unusable.length > 0 ? (
        <ul className="mt-8 space-y-2">
          {data.unusable.map((entry) => (
            <li
              key={entry.element_id}
              className="rounded-xl bg-[var(--color-surface-section)] px-4 py-3 text-sm text-[var(--color-lesson-muted)]"
            >
              <span className="font-semibold text-[var(--color-lesson-body)]">{entry.title}</span>
              <span className="mt-0.5 block">{t('practice.voice.notReady')}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
};

/** One spoken task as a conversation: the character asks, the student answers, the mark is in it. */
const VoiceThread: React.FC<{
  task: VoiceTask;
  position: number;
  onChecked: () => Promise<void>;
}> = ({ task, position, onChecked }) => {
  const { t } = useTranslation();
  /** In the draft key, so two people sharing a browser never inherit each other's voice. */
  const user = useAppSelector(selectCurrentUser);
  const recorder = useVoiceRecorder(taskKeyFor(user?.id, task.element_id));

  const [result, setResult] = useState<VoiceSubmitResponse | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const { selected, clearAll } = recorder;

  const send = useCallback(async () => {
    if (!selected || sending) return;
    setSending(true);
    setError(null);
    try {
      const answer = await submitVoiceAnswer(task.element_id, blobOf(selected));
      setResult(answer);
      /**
       * The takes are let go only once the answer is marked. `needs_more` and `unavailable` are
       * exactly the moments the other takes are wanted: nothing was spent, and one of them is
       * probably the one to send.
       */
      if (answer.status === 'checked') {
        await clearAll();
        await onChecked();
      }
    } catch (err: unknown) {
      /**
       * A refusal by size comes from multer, in English, and is the one server message a student
       * can act on. The recorder stops itself well before the ceiling, so reaching it means a
       * browser that ignored the bitrate hint - said in Ukrainian, with the length to aim for.
       */
      const status = (err as { response?: { status?: number } } | null)?.response?.status;
      setError(
        status === 413
          ? t('practice.voice.tooLarge', { time: asClock(MAX_SECONDS) })
          : getErrorMessage(err, t('practice.voice.sendFailed')),
      );
    } finally {
      setSending(false);
    }
  }, [clearAll, onChecked, selected, sending, t, task.element_id]);

  const marked = result?.status === 'checked' ? result : null;

  /**
   * Asks again by itself once the pause is over.
   *
   * `can_submit` is a fact about the moment the server answered, and after a check it is false
   * for thirty seconds. Nothing used to ask a second time, so the send button went away and never
   * came back: the student could record as much as they liked and had no way to send any of it
   * short of reloading the page, with two goes still unspent. The server already says when it
   * will say yes - `retry_at` - so this waits exactly that long and asks then.
   *
   * Only for the two reasons that end on their own. A spent allowance and a tripped budget do not
   * expire, and polling for them would be asking a question whose answer cannot change.
   */
  const waitingOut =
    !task.can_submit &&
    (task.blocked_reason === 'cooldown' ||
      task.blocked_reason === 'daily' ||
      task.blocked_reason === 'wasted')
      ? task.retry_at
      : null;

  useEffect(() => {
    if (!waitingOut) return;
    const waitMs = new Date(waitingOut).getTime() - Date.now();
    /** A second of slack: asking on the stroke of the deadline can still land a moment early. */
    const timer = window.setTimeout(
      () => {
        void onChecked();
      },
      Math.max(0, waitMs) + 1000,
    );
    return () => window.clearTimeout(timer);
  }, [waitingOut, onChecked]);

  /**
   * The conversation so far, oldest first.
   *
   * The server keeps the attempts and the screen reads them from there rather than from what it
   * happens to remember, so the thread is the same after a reload as it was before one. The one
   * thing the server cannot hand back is the character's voice - nothing is stored - so the reply
   * that has just arrived carries its audio into the turn it belongs to, matched on the exact
   * transcript. A mismatch simply means no audio, never a wrong one attached to the wrong turn.
   */
  /**
   * The conversation so far, oldest first.
   *
   * The server keeps the attempts and the screen reads them from there, so the thread is the same
   * after a reload as it was before one. The answer that has just come back is shown too, and not
   * only trusted to the refetch: a student who spent a go must see what it bought even if the
   * second request is slow, stale or refused outright.
   *
   * The two are reconciled on the transcript, exactly. A fresh answer whose words already sit in
   * the list is the same submission arriving twice, so it is not drawn again - it only lends its
   * audio to the turn it belongs to, because the character's voice is the one thing the server
   * cannot hand back. Nothing is matched approximately, so a mismatch means no audio, never a
   * voice attached to somebody else's turn.
   */
  const kept =
    task.attempts.length > 0
      ? task.attempts.slice().reverse()
      : /**
         * The best attempt alone, when that is all there is. The server builds both lists from
         * the same rows, so this never runs today; it is here because the alternative, if that
         * stops being true, is a thread showing no answer at all for a task the student answered.
         */
        task.best
        ? [task.best]
        : [];

  const fresh: VoiceAttempt | null = marked
    ? {
        score: marked.score,
        max_score: marked.max_score,
        assessment: marked.assessment,
        transcript: marked.transcript,
        reply_text: marked.reply.text,
        submitted_at: 'fresh',
      }
    : null;

  const alreadyKept = fresh ? kept.some((turn) => turn.transcript === fresh.transcript) : false;
  const turns = fresh && !alreadyKept ? [...kept, fresh] : kept;
  const freshReply = marked?.transcript
    ? { transcript: marked.transcript, reply: marked.reply }
    : null;

  /**
   * Who is writing, and the letter that stands for them.
   *
   * A task without a character is answered by the school itself, so the fallback is a name and
   * not an empty circle. `charAt` rather than an index, because an empty persona string would
   * otherwise put `undefined` in the circle.
   */
  const speaker = task.persona ?? t('practice.voice.fromBuero');
  const initial = speaker.trim().charAt(0).toUpperCase();

  return (
    <article className="overflow-hidden rounded-3xl border-[1.5px] border-[var(--color-lesson-border)] bg-[var(--color-neutral-white)]">
      {/**
       * The head of a chat, read the way every messenger has trained people to read one: a round
       * initial, who it is, and what they are doing. The task number moves to the right, where it
       * is still there for anyone counting their way through the practice but is no longer the
       * first thing said about a person.
       *
       * The circle is `aria-hidden`: a letter cut out of a name is decoration, and the name
       * itself is already in the line beside it.
       */}
      <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 border-b border-[var(--color-surface-section)] px-4 py-3">
        <div className="flex items-center gap-3">
          <span
            aria-hidden
            className="inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-[var(--color-lesson-accent)] text-base font-semibold text-white"
          >
            {initial}
          </span>
          <div>
            <p className="text-sm font-semibold text-[var(--color-lesson-body)]">{speaker}</p>
            <p className="mt-0.5 text-xs text-[var(--color-lesson-muted)]">
              {t('practice.voice.writesToYou')}
            </p>
          </div>
        </div>

        <div className="ml-auto text-right">
          <p className={EYEBROW}>{t('practice.voice.taskNumber', { number: position })}</p>
          <div className="mt-0.5">
            <AttemptLine task={task} />
          </div>
        </div>
      </header>

      <div className="flex flex-col gap-4 px-4 py-5">
        <TaskBubble task={task} />

        {turns.map((turn, index) => (
          <Turn
            key={`${turn.submitted_at}-${index}`}
            attempt={turn}
            maxScore={task.max_score}
            criteriaText={task.criteria}
            audio={
              freshReply && freshReply.transcript === turn.transcript ? freshReply.reply : null
            }
          />
        ))}

        {/**
         * Three dots while the check runs, in a left bubble where the character's reply will
         * appear. The wait is ten to twenty seconds - long enough that a screen which shows
         * nothing reads as a screen that lost the recording - and the dots say who is busy.
         *
         * `aria-label` carries the same thing in words, because three animated dots are nothing
         * at all to a screen reader.
         */}
        {sending ? (
          <Bubble side="left">
            <span
              className="flex items-center gap-1.5 py-1"
              aria-label={t('practice.voice.checking')}
              role="status"
            >
              <span className="buero-typing-dot size-2 rounded-full bg-[var(--color-lesson-muted)]" />
              <span
                className="buero-typing-dot size-2 rounded-full bg-[var(--color-lesson-muted)]"
                style={{ animationDelay: '150ms' }}
              />
              <span
                className="buero-typing-dot size-2 rounded-full bg-[var(--color-lesson-muted)]"
                style={{ animationDelay: '300ms' }}
              />
            </span>
          </Bubble>
        ) : null}

        {marked?.repeated ? <SystemNote>{t('practice.voice.repeated')}</SystemNote> : null}

        {result && result.status !== 'checked' ? <Refusal result={result} /> : null}

        {/**
         * The sample, opened only when there is nothing else to offer. It arrives null otherwise,
         * so this is the server's decision rather than this screen's.
         */}
        {task.sample_answer ? (
          <Folder tab={t('practice.speaking.modelAnswer')}>
            <p className="text-[1.05rem] leading-[1.65] whitespace-pre-line text-[var(--color-lesson-body)]">
              {task.sample_answer}
            </p>
            <p className="mt-4 border-t border-dashed border-[var(--color-surface-section)] pt-3 text-sm text-[var(--color-lesson-muted)]">
              {t('practice.speaking.compareHint')}
            </p>
          </Folder>
        ) : null}

        {error ? (
          <p className="text-sm text-[var(--color-error)]" role="alert">
            {error}
          </p>
        ) : null}
      </div>

      <Composer recorder={recorder} task={task} sending={sending} onSend={send} />
    </article>
  );
};

/** What the character said to start, and the list the answer will be marked against. */
const TaskBubble: React.FC<{ task: VoiceTask }> = ({ task }) => (
  <Bubble side="left">
    <p className="text-[1.05rem] leading-[1.6] whitespace-pre-line text-[var(--color-lesson-body)]">
      {task.task}
    </p>

    {/**
     * The criteria, before a word is said, and in the same breath as the task rather than folded
     * away under it. Being marked against a list you were never shown is what makes automatic
     * marking feel arbitrary - the same reason the server sends them early.
     */}
    {task.criteria.length > 0 ? (
      <ul className="mt-3 space-y-1.5 border-t border-dashed border-[var(--color-lesson-border)] pt-3 text-sm leading-[1.5] text-[var(--color-lesson-muted)]">
        {task.criteria.map((criterion) => (
          <li key={criterion} className="flex gap-2">
            <span aria-hidden>&bull;</span>
            <span>{criterion}</span>
          </li>
        ))}
      </ul>
    ) : null}
  </Bubble>
);

/** One exchange: what the student said, marked, and what the character said back. */
const Turn: React.FC<{
  attempt: VoiceAttempt;
  maxScore: number;
  criteriaText: string[];
  audio: { audio_base64: string | null; mime_type: string | null } | null;
}> = ({ attempt, maxScore, criteriaText, audio }) => (
  <>
    <AnswerBubble
      transcript={attempt.transcript}
      assessment={attempt.assessment}
      score={attempt.score}
      maxScore={attempt.max_score ?? maxScore}
      criteriaText={criteriaText}
    />
    {attempt.reply_text ? <ReplyBubble text={attempt.reply_text} audio={audio} /> : null}
  </>
);

/**
 * The student's own words, as the machine heard them, with the mistakes marked in place.
 *
 * The transcript is the message rather than an aside beneath one. The checker read those words
 * and not the recording, so a student looking at a lost point can see whether they said it wrong
 * or the machine heard it wrong - and without it an unfair-looking mark has no explanation at all.
 */
const AnswerBubble: React.FC<{
  transcript: string | null;
  assessment: SpokenAssessment | null;
  score: number | null;
  maxScore: number;
  criteriaText: string[];
}> = ({ transcript, assessment, score, maxScore, criteriaText }) => {
  const { t } = useTranslation();
  const marks = readMarks(assessment);
  const corrections = assessment?.corrections ?? [];
  const placed = placeCorrections(transcript ?? '', corrections);

  return (
    <Bubble side="right">
      <p className="text-[1.05rem] leading-[1.7] whitespace-pre-line text-[var(--color-lesson-body)]">
        {placed.segments.map((segment, index) =>
          segment.kind === 'text' ? (
            <React.Fragment key={index}>{segment.text}</React.Fragment>
          ) : (
            <React.Fragment key={index}>
              <span className="text-[var(--color-lesson-muted)] line-through decoration-[var(--color-error)]">
                {segment.wrong}
              </span>{' '}
              <span
                className="font-semibold text-[var(--color-lesson-accent)]"
                title={segment.why || undefined}
              >
                {segment.right}
              </span>
            </React.Fragment>
          ),
        )}
      </p>

      {/**
       * Why, under the sentence rather than inside it.
       *
       * The marking in the line says where and what; this says why, which is the part that
       * teaches and the part that does not fit between two words. A correction whose words were
       * not in the transcript word for word is shown here in full instead - nothing in these
       * exercises matches approximately, so a correction with no exact home is given as a pair
       * rather than hung on a word that merely resembles it.
       */}
      {corrections.length > 0 ? (
        <ul className="mt-3 space-y-1 text-sm">
          {corrections.map((fix) => {
            const unplaced = placed.missed.includes(fix);
            if (!unplaced && !fix.why) return null;
            return (
              <li
                key={`${fix.wrong}->${fix.right}`}
                className="leading-[1.55] text-[var(--color-lesson-muted)]"
              >
                {unplaced ? (
                  <>
                    <span className="line-through">{fix.wrong}</span>
                    <span className="mx-2">&rarr;</span>
                  </>
                ) : null}
                <span className="font-semibold text-[var(--color-lesson-body)]">{fix.right}</span>
                {fix.why ? <span> {fix.why}</span> : null}
              </li>
            );
          })}
        </ul>
      ) : null}

      {marks.length > 0 ? (
        <ul className="mt-3 space-y-1.5 border-t border-dashed border-[var(--color-lesson-border)] pt-3 text-sm leading-[1.5]">
          {marks.map((mark) => (
            <li key={mark.n} className="flex gap-2">
              <span
                aria-hidden
                className={
                  mark.earned
                    ? 'text-[var(--color-lesson-accent)]'
                    : 'text-[var(--color-lesson-muted)]'
                }
              >
                {mark.earned ? '✓' : '✗'}
              </span>
              <span
                className={
                  mark.earned
                    ? 'text-[var(--color-lesson-muted)]'
                    : 'text-[var(--color-lesson-body)]'
                }
              >
                {criteriaText[mark.n - 1] ?? ''}
                {!mark.earned && mark.comment ? (
                  <span className="mt-0.5 block text-[var(--color-lesson-muted)]">
                    {mark.comment}
                  </span>
                ) : null}
              </span>
            </li>
          ))}
        </ul>
      ) : null}

      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <span className="font-[family-name:var(--font-heading)] text-[1.35rem] leading-none font-bold tracking-[-0.03em] text-[var(--color-lesson-accent)] tabular-nums">
          {t('writing.pointsOf', { score: score ?? 0, total: maxScore })}
        </span>
        <Segments filled={score ?? 0} total={maxScore} size="sm" />
        {assessment?.praise ? (
          <span className="text-sm text-[var(--color-lesson-body)]">{assessment.praise}</span>
        ) : null}
      </div>

      {assessment?.summary ? (
        <p className="mt-2 text-sm leading-[1.55] text-[var(--color-lesson-muted)]">
          {assessment.summary}
        </p>
      ) : null}

      <p className="mt-2 text-xs text-[var(--color-lesson-muted)]">
        {t('practice.voice.transcriptHint')}
      </p>
    </Bubble>
  );
};

/** The character's own line. The point of the task, so it is a message and not a verdict. */
const ReplyBubble: React.FC<{
  text: string;
  audio: { audio_base64: string | null; mime_type: string | null } | null;
}> = ({ text, audio }) => {
  const { t } = useTranslation();

  return (
    <Bubble side="left">
      <p className="text-[1.05rem] leading-[1.65] whitespace-pre-line text-[var(--color-lesson-body)]">
        {text}
      </p>
      {audio?.audio_base64 ? (
        <audio
          /**
           * Inline and kept nowhere. Coming back tomorrow, the reply is read rather than heard,
           * which is the cost of not storing a single recording anywhere.
           */
          src={`data:${audio.mime_type ?? 'audio/mpeg'};base64,${audio.audio_base64}`}
          controls
          className="mt-3 w-full rounded-full"
        />
      ) : (
        <p className="mt-2 text-xs text-[var(--color-lesson-muted)]">
          {t('practice.voice.replyTextOnly')}
        </p>
      )}
    </Bubble>
  );
};

/** A message, from them on the left or from the student on the right. */
const Bubble: React.FC<{ side: 'left' | 'right'; children: React.ReactNode }> = ({
  side,
  children,
}) => (
  <div className={`buero-bubble-in flex ${side === 'right' ? 'justify-end' : 'justify-start'}`}>
    <div
      className={`max-w-[88%] px-4 py-3 ${
        side === 'right'
          ? 'rounded-[1.25rem] rounded-br-md bg-[var(--color-lesson-tint)]'
          : 'rounded-[1.25rem] rounded-bl-md bg-[var(--color-surface-section)]'
      }`}
    >
      {children}
    </div>
  </div>
);

/** Something the thread says about itself rather than something anybody said. */
const SystemNote: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <p className="text-center text-xs text-[var(--color-lesson-muted)]">{children}</p>
);

/**
 * The bar along the bottom, where a messenger puts the keyboard.
 *
 * There is nothing to type, so the field says what the one button does and the button is a
 * microphone. The takes sit directly above it, because choosing between them is the last thing
 * that happens before sending and the only thing that field would otherwise be for.
 */
const Composer: React.FC<{
  recorder: ReturnType<typeof useVoiceRecorder>;
  task: VoiceTask;
  sending: boolean;
  onSend: () => Promise<void>;
}> = ({ recorder, task, sending, onSend }) => {
  const { t } = useTranslation();
  const { selected } = recorder;
  const tooShort = selected ? recorder.tooShort(selected) : false;
  const recording = recorder.state === 'recording';
  /**
   * The last check is asked about before it is spent.
   *
   * The allowance does not refill, so sending the third one is the moment the marking ends for
   * this task - and until now that moment looked exactly like the first two. One question, asked
   * once, at the only point where the answer changes anything.
   */
  const [confirming, setConfirming] = useState(false);
  const lastOne = task.attempts_left === 1;

  const unsupported = recorder.state === 'unsupported';

  return (
    <div className="border-t border-[var(--color-surface-section)] bg-[var(--color-surface-section)] px-4 py-3">
      {/**
       * A browser that cannot record is told so where the button would have been, and the rest of
       * the bar stays: the line about where takes are kept is a promise about the student's voice,
       * and a promise is not something to drop because this particular browser cannot take you up
       * on it.
       */}
      {unsupported ? (
        <p className="text-sm text-[var(--color-lesson-muted)]">
          {t('practice.speaking.unsupported')}
        </p>
      ) : null}

      {recorder.takes.length > 0 ? (
        <div className="mb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className={EYEBROW}>
              {t('practice.voice.takes', { used: recorder.takes.length, max: MAX_TAKES })}
            </p>
            <button
              type="button"
              onClick={() => void recorder.clearAll()}
              disabled={sending}
              className="text-xs font-semibold text-[var(--color-lesson-muted)] underline underline-offset-2 disabled:opacity-50"
            >
              {t('practice.voice.clearAll')}
            </button>
          </div>
          <ul className="mt-2 space-y-2">
            {recorder.takes.map((take, index) => (
              <TakeRow
                key={take.id}
                take={take}
                number={index + 1}
                recorder={recorder}
                sending={sending}
              />
            ))}
          </ul>
        </div>
      ) : null}

      {recorder.state === 'denied' ? (
        <p className="mb-3 text-sm text-[var(--color-lesson-body)]">
          {t('practice.speaking.denied')}
        </p>
      ) : null}

      {/**
       * The one question worth stopping for, in the dialog the rest of the application uses.
       *
       * `openCloseAnimation` is what makes it arrive rather than appear: the overlay fades and the
       * panel eases up into place, and the project's own stylesheet already turns both off for
       * anybody who has asked for less movement.
       */}
      <BaseDialog
        isOpen={confirming}
        handleOpenChange={(open) => setConfirming(open)}
        openCloseAnimation
        /**
         * The close button belongs to the dialog, and its default place is set for the big panels
         * with four centimetres of padding. On a box this size it landed a line and a half below
         * the title, floating in the middle of the right edge. The child selector puts it back in
         * the corner: it outranks the dialog's own classes on specificity rather than on order,
         * which is the only way to win that argument reliably.
         */
        contentClassName="buero-dialog-panel-max relative z-[1] flex w-[calc(100%-2rem)] max-w-[440px] flex-col overflow-hidden rounded-2xl bg-[var(--color-neutral-white)] px-6 pt-5 pb-6 focus:outline-none sm:px-8 sm:pb-8 [&>button]:top-3 [&>button]:right-3"
      >
        {/* `pr-12` keeps the first line clear of the close button in its corner. */}
        <p className={`${CARD_TITLE} pr-12 font-semibold text-[var(--color-lesson-heading)]`}>
          {t('practice.voice.lastCheckTitle')}
        </p>
        <p className="mt-2 text-sm leading-[1.6] text-[var(--color-lesson-muted)]">
          {t('practice.voice.lastCheckHint')}
        </p>
        <div className="mt-5 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => {
              setConfirming(false);
              void onSend();
            }}
            disabled={sending}
            className="min-h-11 rounded-full bg-[var(--color-lesson-accent)] px-5 text-sm font-semibold text-white transition-transform duration-150 hover:scale-[1.02] disabled:opacity-50"
          >
            {t('practice.voice.lastCheckSend')}
          </button>
          <button
            type="button"
            onClick={() => setConfirming(false)}
            disabled={sending}
            className="min-h-11 rounded-full px-5 text-sm font-semibold text-[var(--color-lesson-muted)] underline underline-offset-2 disabled:opacity-50"
          >
            {t('practice.voice.lastCheckCancel')}
          </button>
        </div>
      </BaseDialog>

      {/**
       * Said only when it happened, and not as a failure: the take is kept and can be sent. A
       * student whose recording ended on its own is owed the reason in the same breath.
       */}
      {recorder.capped && !recording ? (
        <p className="mb-3 text-sm text-[var(--color-lesson-body)]">
          {t('practice.voice.capped', { time: asClock(MAX_SECONDS) })}
        </p>
      ) : null}

      {unsupported ? null : (
        <div className="flex items-center gap-2">
          <div className="flex min-h-11 flex-1 items-center gap-3 rounded-full bg-[var(--color-neutral-white)] px-4">
            {recording ? (
              <>
                <span
                  className="size-2.5 shrink-0 animate-pulse rounded-full bg-[var(--color-error)]"
                  aria-hidden
                />
                <span
                  className="text-sm font-semibold text-[var(--color-lesson-body)] tabular-nums"
                  role="timer"
                  aria-live="off"
                >
                  {asClock(recorder.seconds)}
                </span>
                {/* The ceiling, stated while it still matters: the recording stops itself there. */}
                <span className="text-xs text-[var(--color-lesson-muted)] tabular-nums">
                  {t('practice.voice.limit', { time: asClock(MAX_SECONDS) })}
                </span>
              </>
            ) : (
              <span className="truncate text-sm text-[var(--color-lesson-muted)]">
                {tooShort
                  ? t('practice.voice.tooShort', { seconds: MIN_SECONDS })
                  : selected && task.can_submit
                    ? t('practice.voice.readyToSend')
                    : /**
                       * A chosen take with nowhere to go yet. The header says how long and why;
                       * the field must not meanwhile say it is ready to send, which is the one
                       * thing it is not.
                       */
                      selected
                      ? t('practice.voice.waitToSend')
                      : t('practice.voice.placeholder')}
              </span>
            )}
          </div>

          {recording ? (
            <button
              type="button"
              onClick={recorder.stop}
              aria-label={t('practice.speaking.stop')}
              className="buero-mic-ring inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-[var(--color-error)] text-white [--buero-ring-color:var(--color-error)]"
            >
              <Square className="size-4 fill-current" aria-hidden />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void recorder.start()}
              disabled={sending || recorder.full}
              aria-label={
                recorder.takes.length > 0
                  ? t('practice.speaking.again')
                  : t('practice.speaking.record')
              }
              className="inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-[var(--color-lesson-accent)] text-white transition-transform duration-150 active:scale-90 disabled:opacity-40 disabled:active:scale-100"
            >
              <Mic className="size-5" aria-hidden />
            </button>
          )}

          {selected && task.can_submit && !recording ? (
            <button
              type="button"
              onClick={() => (lastOne ? setConfirming(true) : void onSend())}
              disabled={sending || tooShort}
              aria-label={t('practice.voice.send')}
              className="inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-[var(--color-lesson-accent)] text-white transition-transform duration-150 active:scale-90 disabled:opacity-40 disabled:active:scale-100"
            >
              <Send className="size-5" aria-hidden />
            </button>
          ) : null}
        </div>
      )}

      {/**
       * Spent checks end the marking, not the task.
       *
       * The server opens the sample the moment the allowance is gone, so what is left is exactly
       * what the recorded task beside this one has always been: record, listen, compare. Saying
       * so matters - a screen that only announces what you have run out of reads as a door shut,
       * and this one is not shut.
       */}
      {!task.can_submit && task.blocked_reason === 'used_up' ? (
        <p className="mt-2 text-sm leading-[1.55] text-[var(--color-lesson-body)]">
          {t('practice.voice.usedUpStillPractise')}
        </p>
      ) : null}

      {/**
       * Said once, under the composer, and never as a warning: a browser that keeps nothing is
       * not an error, and a student in a private window should read one plain sentence about it.
       */}
      <p className="mt-2 text-xs leading-[1.5] text-[var(--color-lesson-muted)]">
        {recorder.mode === 'persisted'
          ? t('practice.voice.draftsKept', { max: MAX_TAKES })
          : t('practice.voice.draftsNotKept')}
      </p>
    </div>
  );
};

/**
 * One take, listened to and chosen.
 *
 * Radio buttons rather than a row of play buttons: exactly one take is sent, and that is what a
 * radio group means. The browser's own player is kept for the same reason the recorded task
 * keeps it - a few seconds of your own voice is what it already does well.
 */
const TakeRow: React.FC<{
  take: VoiceTake;
  number: number;
  recorder: ReturnType<typeof useVoiceRecorder>;
  sending: boolean;
}> = ({ take, number, recorder, sending }) => {
  const { t } = useTranslation();
  const chosen = recorder.selectedId === take.id;

  return (
    <li
      className={`rounded-2xl bg-[var(--color-neutral-white)] p-3 ${
        chosen ? 'ring-[1.5px] ring-[var(--color-lesson-accent)]' : ''
      }`}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <label className="flex items-center gap-2 text-sm font-semibold text-[var(--color-lesson-body)]">
          <input
            type="radio"
            name={`take-${take.taskKey}`}
            checked={chosen}
            onChange={() => recorder.select(take.id)}
            disabled={sending}
            className="size-4 accent-[var(--color-lesson-accent)]"
          />
          {t('practice.voice.take', { number, time: asClock(take.seconds) })}
        </label>
        <button
          type="button"
          onClick={() => void recorder.remove(take.id)}
          disabled={sending}
          className="ml-auto text-xs font-semibold text-[var(--color-lesson-muted)] underline underline-offset-2 disabled:opacity-50"
        >
          {t('practice.voice.delete')}
        </button>
      </div>

      <audio src={recorder.urlFor(take)} controls className="mt-2 w-full rounded-full" />

      {recorder.tooShort(take) ? (
        <p className="mt-2 text-xs text-[var(--color-lesson-body)]">
          {t('practice.voice.tooShort', { seconds: MIN_SECONDS })}
        </p>
      ) : null}
      {/**
       * A hint, never a refusal: the analyser cannot tell whether a person spoke, only whether
       * something reached the microphone, and a quiet speaker is not a silent one.
       */}
      {!recorder.tooShort(take) && recorder.tooQuiet(take) ? (
        <p className="mt-2 text-xs text-[var(--color-lesson-body)]">
          {t('practice.voice.tooQuiet')}
        </p>
      ) : null}
    </li>
  );
};

/**
 * How many checks are left, out of how many there were.
 *
 * Both numbers, because the allowance does not refill. The same line the letters use, down to
 * the dots, so "how many of these have I used" reads the same way in both places.
 */
const AttemptLine: React.FC<{ task: VoiceTask }> = ({ task }) => {
  const { t } = useTranslation();

  if (task.blocked_reason === 'budget') {
    return <p className="text-xs text-[var(--color-lesson-muted)]">{t('writing.selfCheckHint')}</p>;
  }
  if (task.blocked_reason === 'used_up') {
    return <p className="text-sm text-[var(--color-lesson-muted)]">{t('writing.allChecksUsed')}</p>;
  }

  /**
   * The last one said in words, not as a figure to subtract.
   *
   * "Залишилось перевірок: 1 з 3" holds two numbers and the wrong one is the easy one to read -
   * which happened the first time anybody looked at this screen. The moment it matters is the
   * moment to stop counting and say it.
   */
  if (task.can_submit && task.attempts_left === 1) {
    return (
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-[var(--color-lesson-body)]">
        <Segments
          filled={Math.max(0, task.attempts_per_window - 1)}
          total={task.attempts_per_window}
          size="sm"
        />
        {t('practice.voice.lastCheckLeft')}
      </p>
    );
  }

  /**
   * The clock, for the wait that is worth a clock.
   *
   * The pause after a check is thirty seconds and the screen asks again by itself when it is
   * over, so by the time the student has read the reply the microphone is back. A line naming the
   * second it lifts turned that into something to watch, which is the opposite of what a pause
   * that short deserves. The daily limit is a different thing - it lasts until tomorrow, and a
   * student who is not told the hour has no way to work it out.
   */
  const retry = task.retry_at ? new Date(task.retry_at) : null;

  return (
    <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-[var(--color-lesson-muted)]">
      <Segments
        filled={Math.max(0, task.attempts_per_window - task.attempts_left)}
        total={task.attempts_per_window}
        size="sm"
      />
      {t('writing.checksLeft', {
        left: task.attempts_left,
        total: task.attempts_per_window,
      })}
      {!task.can_submit && task.blocked_reason === 'wasted' ? (
        <span className="text-[var(--color-lesson-body)]">{t('practice.voice.wasted')}</span>
      ) : null}
      {!task.can_submit && task.blocked_reason === 'daily' && retry ? (
        <span className="text-[var(--color-lesson-body)]">
          {t('writing.comeBackAt', {
            time: retry.toLocaleTimeString('uk-UA', { hour: '2-digit', minute: '2-digit' }),
          })}
        </span>
      ) : null}
    </p>
  );
};

/**
 * An answer that was not marked.
 *
 * Never drawn as an error, and every one of them says the attempt is still there. A student who
 * believes a go was taken stops trying, and none of these took one: all three `needs_more`
 * reasons are settled before the checker is called, and `unavailable` is ours to fix.
 */
const Refusal: React.FC<{
  result: Exclude<VoiceSubmitResponse, { status: 'checked' }>;
}> = ({ result }) => {
  const { t } = useTranslation();

  if (result.status === 'unavailable') {
    return (
      <div className="rounded-xl bg-[var(--color-surface-section)] px-4 py-3 text-sm">
        <p className="font-semibold text-[var(--color-lesson-body)]">
          {t(`practice.voice.unavailable.${result.stage}`)}
        </p>
        <p className="mt-1 text-xs text-[var(--color-lesson-muted)]">
          {t('writing.checkNotSpent')}
        </p>
      </div>
    );
  }

  if (result.status === 'needs_more') {
    return (
      <div className="rounded-xl bg-[var(--color-surface-section)] px-4 py-3 text-sm">
        <p className="font-semibold text-[var(--color-lesson-body)]">
          {t(`practice.voice.needsMore.${result.reason}`, {
            words: result.words,
            min: result.min_words,
            seconds: MIN_SECONDS,
          })}
        </p>
        <p className="mt-1 text-xs text-[var(--color-lesson-muted)]">
          {t('writing.checkNotSpent')}
        </p>
      </div>
    );
  }

  return (
    <div className="rounded-xl bg-[var(--color-surface-section)] px-4 py-3 text-sm">
      <p className="font-semibold text-[var(--color-lesson-body)]">
        {result.self_check
          ? t('writing.selfCheckTitle')
          : t(`practice.voice.blocked.${result.reason}`)}
      </p>
      {result.sample_answer ? (
        <>
          <p className="mt-1 text-xs text-[var(--color-lesson-muted)]">
            {t('writing.selfCheckHint')}
          </p>
          <p className="mt-3 rounded-lg bg-[var(--color-neutral-white)] p-3 text-sm leading-[1.6] whitespace-pre-line text-[var(--color-lesson-body)]">
            {result.sample_answer}
          </p>
        </>
      ) : null}
    </div>
  );
};

export default PracticeVoiceTasks;
