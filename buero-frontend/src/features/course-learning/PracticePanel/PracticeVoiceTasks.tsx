import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  fetchPracticeVoiceTasks,
  submitVoiceAnswer,
  type SpokenAssessment,
  type VoiceSubmitResponse,
  type VoiceTask,
  type VoiceTasksResponse,
} from '@/api/voiceApi';
import { getErrorMessage } from '@/helpers/getErrorMessage';
import { useAppSelector } from '@/redux/hooks';
import { selectCurrentUser } from '@/redux/slices/user/userSelectors';
import { readMarks } from '@/features/course-learning/WritingPanel/marks';
import Folder from './ui/Folder';
import { EYEBROW, SECTION_TITLE } from './ui/headings';
import QuestionCard from './ui/QuestionCard';
import Segments from './ui/Segments';
import { PRIMARY_BUTTON } from './ui/buttons';
import { asClock } from './useRecorder';
import { MAX_SECONDS, MIN_SECONDS, useVoiceRecorder } from './useVoiceRecorder';
import { blobOf, MAX_TAKES, taskKeyFor, type VoiceTake } from './voiceDraftStore';

export type PracticeVoiceTasksProps = {
  courseMaterialId: string;
  /** Continues the numbering of the recorded tasks above, so one screen counts once. */
  startAt?: number;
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
 * The spoken tasks of a practice that get checked.
 *
 * They live inside the Sprechen block rather than beside it, and that is the whole reason this
 * is a list and not a block of its own. Two blocks would draw two headers and two ways back, and
 * - the part that matters - would put the two promises about recordings on two different screens.
 * A student has to read them together: the task above keeps your recording so you can listen to
 * yourself later, this one deletes it the moment the words are out of it.
 *
 * Nothing is drawn at all when a lesson has no such task, which is most of them today.
 */
const PracticeVoiceTasks: React.FC<PracticeVoiceTasksProps> = ({
  courseMaterialId,
  startAt = 1,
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
    <section className="mt-12">
      <h3 className={SECTION_TITLE}>{t('practice.voice.heading')}</h3>
      {/**
       * The promise, directly above the tasks it is about and in the student's own terms. The
       * recorded tasks above make the opposite promise, a few centimetres up the same page.
       */}
      <p className="mt-2 text-sm leading-[1.6] text-[var(--color-lesson-muted)]">
        {t('practice.voice.intro')}
      </p>

      <ol className="mt-6 flex flex-col gap-8">
        {data.tasks.map((task, index) => (
          <li key={task.element_id}>
            <VoiceTaskCard task={task} position={startAt + index} onChecked={load} />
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

/** One spoken task: the rubric, the takes, the one that was sent, and what came back. */
const VoiceTaskCard: React.FC<{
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

  const tooShort = selected ? recorder.tooShort(selected) : false;
  const marked = result?.status === 'checked' ? result : null;

  /**
   * The freshest mark there is: the one just received, or the best the server remembers.
   *
   * Flattened into one shape rather than passed as a union, because the two differ in exactly one
   * way and it is the one that matters - a mark from this moment may carry the reply as sound,
   * and a remembered one never can. Nothing is stored, so there is nothing to play tomorrow.
   */
  const shown = marked
    ? {
        score: marked.score,
        maxScore: marked.max_score ?? task.max_score,
        assessment: marked.assessment,
        transcript: marked.transcript,
        reply: marked.reply,
        repeated: marked.repeated,
      }
    : task.best
      ? {
          score: task.best.score,
          maxScore: task.best.max_score ?? task.max_score,
          assessment: task.best.assessment,
          transcript: task.best.transcript,
          reply: { text: task.best.reply_text, audio_base64: null, mime_type: null },
          repeated: false,
        }
      : null;

  return (
    <QuestionCard
      position={position}
      prompt={<span className="whitespace-pre-line">{task.task}</span>}
      aside={
        task.persona ? (
          <span className="inline-flex items-center rounded-full bg-[var(--color-neutral-white)] px-3 py-1 text-xs font-semibold text-[var(--color-lesson-muted)]">
            {t('practice.voice.persona', { name: task.persona })}
          </span>
        ) : null
      }
    >
      {/**
       * The criteria, before a word is said. Being marked against a list you were never shown is
       * what makes automatic marking feel arbitrary - the same reason they are sent early.
       */}
      <Folder tab={t('writing.criteriaTitle', { count: task.max_score })}>
        <ol className="space-y-2 text-sm leading-[1.55] text-[var(--color-lesson-body)]">
          {task.criteria.map((criterion, index) => (
            <li key={criterion} className="flex gap-2">
              <span className="text-[var(--color-lesson-muted)] tabular-nums">{index + 1}.</span>
              <span>{criterion}</span>
            </li>
          ))}
        </ol>
      </Folder>

      <div className="mt-5">
        <AttemptLine task={task} />
      </div>

      {recorder.state === 'unsupported' ? (
        <p className="mt-4 text-sm text-[var(--color-lesson-muted)]">
          {t('practice.speaking.unsupported')}
        </p>
      ) : (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          {recorder.state === 'recording' ? (
            <>
              <button
                type="button"
                onClick={recorder.stop}
                className="inline-flex min-h-11 items-center gap-2 rounded-full bg-[var(--color-error)] px-6 py-2.5 text-sm font-semibold text-white"
              >
                <span className="size-2.5 rounded-sm bg-white" aria-hidden />
                {t('practice.speaking.stop')}
              </button>
              {/* The clock is the only sign anything is being captured. */}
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
            <button
              type="button"
              onClick={() => void recorder.start()}
              disabled={sending}
              className={PRIMARY_BUTTON}
            >
              <span className="size-2.5 rounded-full bg-current" aria-hidden />
              {recorder.takes.length > 0
                ? t('practice.speaking.again')
                : t('practice.speaking.record')}
            </button>
          )}
        </div>
      )}

      {recorder.state === 'denied' ? (
        <p className="mt-4 text-sm text-[var(--color-lesson-body)]">
          {t('practice.speaking.denied')}
        </p>
      ) : null}

      {/**
       * Said only when it happened, and not as a failure: the take is kept and can be sent. A
       * student whose recording ended on its own is owed the reason in the same breath.
       */}
      {recorder.capped && recorder.state !== 'recording' ? (
        <p className="mt-3 text-sm text-[var(--color-lesson-body)]">
          {t('practice.voice.capped', { time: asClock(MAX_SECONDS) })}
        </p>
      ) : null}

      {recorder.takes.length > 0 ? (
        <Takes recorder={recorder} sending={sending} />
      ) : null}

      {/**
       * Said once, under the takes, and never as a warning: a browser that keeps nothing is not
       * an error, and a student in a private window should read one plain sentence about it.
       */}
      <p className="mt-3 text-xs leading-[1.55] text-[var(--color-lesson-muted)]">
        {recorder.mode === 'persisted'
          ? t('practice.voice.draftsKept', { max: MAX_TAKES })
          : t('practice.voice.draftsNotKept')}
      </p>

      {selected && task.can_submit ? (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => void send()}
            disabled={sending || tooShort}
            className={`${PRIMARY_BUTTON} disabled:opacity-50`}
          >
            {sending ? t('writing.checking') : t('practice.voice.send')}
          </button>
          {tooShort ? (
            <span className="text-sm text-[var(--color-lesson-body)]">
              {t('practice.voice.tooShort', { seconds: MIN_SECONDS })}
            </span>
          ) : null}
        </div>
      ) : null}

      {error ? (
        <p className="mt-4 text-sm text-[var(--color-error)]" role="alert">
          {error}
        </p>
      ) : null}

      {result && result.status !== 'checked' ? <Refusal result={result} /> : null}

      {shown ? <Marked {...shown} criteriaText={task.criteria} /> : null}

      {/**
       * The sample, opened only when there is nothing else to offer. It arrives null otherwise,
       * so this is the server's decision rather than this screen's.
       */}
      {task.sample_answer ? (
        <Folder className="mt-5" tab={t('practice.speaking.modelAnswer')}>
          <p className="text-[1.05rem] leading-[1.65] whitespace-pre-line text-[var(--color-lesson-body)]">
            {task.sample_answer}
          </p>
          <p className="mt-4 border-t border-dashed border-[var(--color-surface-section)] pt-3 text-sm text-[var(--color-lesson-muted)]">
            {t('practice.speaking.compareHint')}
          </p>
        </Folder>
      ) : null}
    </QuestionCard>
  );
};

/**
 * The takes, oldest first, with the chosen one marked.
 *
 * Radio buttons rather than a row of play buttons: exactly one take is sent, and that is what a
 * radio group means. The browser's own player is kept for the same reason the recorded task
 * keeps it - a few seconds of your own voice is what it already does well.
 */
const Takes: React.FC<{
  recorder: ReturnType<typeof useVoiceRecorder>;
  sending: boolean;
}> = ({ recorder, sending }) => {
  const { t } = useTranslation();

  return (
    <div className="mt-5">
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

      <ul className="mt-2.5 space-y-2.5">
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
  );
};

const TakeRow: React.FC<{
  take: VoiceTake;
  number: number;
  recorder: ReturnType<typeof useVoiceRecorder>;
  sending: boolean;
}> = ({ take, number, recorder, sending }) => {
  const { t } = useTranslation();
  const chosen = recorder.selectedId === take.id;

  return (
    <li className="rounded-2xl border-[1.5px] border-[var(--color-surface-section)] bg-[var(--color-neutral-white)] p-3">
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
    return (
      <p className="text-xs text-[var(--color-lesson-muted)]">{t('writing.selfCheckHint')}</p>
    );
  }
  if (task.blocked_reason === 'used_up') {
    return (
      <p className="text-sm text-[var(--color-lesson-muted)]">{t('writing.allChecksUsed')}</p>
    );
  }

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
      {!task.can_submit && task.blocked_reason === 'cooldown' && retry ? (
        <span className="text-[var(--color-lesson-body)]">
          {t('writing.waitASecond', {
            time: retry.toLocaleTimeString('uk-UA', {
              hour: '2-digit',
              minute: '2-digit',
              second: '2-digit',
            }),
          })}
        </span>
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
      <div className="mt-4 rounded-xl bg-[var(--color-surface-section)] px-4 py-3 text-sm">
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
      <div className="mt-4 rounded-xl bg-[var(--color-surface-section)] px-4 py-3 text-sm">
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
    <div className="mt-4 rounded-xl bg-[var(--color-surface-section)] px-4 py-3 text-sm">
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

/**
 * The mark, the character's reply, and what the machine heard.
 *
 * The transcript is shown on purpose and is not an aside: the checker read those words and not
 * the recording, so a student looking at a lost point can see whether they said it wrong or the
 * machine heard it wrong. Without it, an unfair-looking mark has no explanation at all.
 */
const Marked: React.FC<{
  score: number | null;
  maxScore: number;
  assessment: SpokenAssessment | null;
  transcript: string | null;
  reply: { text: string | null; audio_base64: string | null; mime_type: string | null };
  repeated: boolean;
  criteriaText: string[];
}> = ({ score, maxScore, assessment, transcript, reply, repeated, criteriaText }) => {
  const { t } = useTranslation();
  const marks = readMarks(assessment);
  const lost = marks.filter((mark) => !mark.earned);
  const corrections = assessment?.corrections ?? [];

  return (
    <div className="mt-5 space-y-5">
      {repeated ? (
        <p className="text-xs text-[var(--color-lesson-muted)]">{t('practice.voice.repeated')}</p>
      ) : null}

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <span className="font-[family-name:var(--font-heading)] text-2xl leading-none font-bold tracking-[-0.03em] text-[var(--color-lesson-accent)] tabular-nums">
          {t('writing.pointsOf', { score: score ?? 0, total: maxScore })}
        </span>
        <Segments filled={score ?? 0} total={maxScore} size="sm" />
        {assessment?.praise ? (
          <span className="text-sm text-[var(--color-lesson-body)]">{assessment.praise}</span>
        ) : null}
      </div>

      {/** The character answers. This is the point of the task, so it comes before the marking. */}
      {reply.text ? (
        <Folder tab={t('practice.voice.replyTitle')}>
          <p className="text-[1.05rem] leading-[1.65] whitespace-pre-line text-[var(--color-lesson-body)]">
            {reply.text}
          </p>
          {reply.audio_base64 ? (
            <audio
              /**
               * Inline and kept nowhere. Coming back tomorrow, the reply is read rather than
               * heard, which is the cost of not storing a single recording anywhere.
               */
              src={`data:${reply.mime_type ?? 'audio/mpeg'};base64,${reply.audio_base64}`}
              controls
              className="mt-3 w-full rounded-full"
            />
          ) : (
            <p className="mt-3 text-xs text-[var(--color-lesson-muted)]">
              {t('practice.voice.replyTextOnly')}
            </p>
          )}
        </Folder>
      ) : null}

      {lost.length > 0 ? (
        <div>
          <p className={EYEBROW}>
            {t('writing.notEarned')}
          </p>
          <ul className="mt-2 space-y-2">
            {lost.map((mark) => (
              <li
                key={mark.n}
                className="rounded-xl bg-[var(--color-surface-section)] px-4 py-3 text-sm"
              >
                <p className="font-semibold text-[var(--color-lesson-body)]">
                  {criteriaText[mark.n - 1] ?? ''}
                </p>
                {mark.comment ? (
                  <p className="mt-1 text-[var(--color-lesson-muted)]">{mark.comment}</p>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {corrections.length > 0 ? (
        <div>
          <p className={EYEBROW}>
            {t('writing.whatToFix')}
          </p>
          <ul className="mt-2 space-y-2 text-sm">
            {corrections.map((fix) => (
              <li key={`${fix.wrong}->${fix.right}`} className="leading-[1.6]">
                <span className="line-through text-[var(--color-lesson-muted)]">{fix.wrong}</span>
                <span className="mx-2 text-[var(--color-lesson-muted)]">&rarr;</span>
                <span className="font-semibold text-[var(--color-lesson-body)]">{fix.right}</span>
                {fix.why ? (
                  <span className="mt-0.5 block text-[var(--color-lesson-muted)]">{fix.why}</span>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {transcript ? (
        <Folder tab={t('practice.voice.transcript')}>
          <p className="text-[1.05rem] leading-[1.65] whitespace-pre-line text-[var(--color-lesson-body)]">
            {transcript}
          </p>
          <p className="mt-4 border-t border-dashed border-[var(--color-surface-section)] pt-3 text-sm text-[var(--color-lesson-muted)]">
            {t('practice.voice.transcriptHint')}
          </p>
        </Folder>
      ) : null}

      {assessment?.summary ? (
        <p className="text-sm leading-[1.6] text-[var(--color-lesson-muted)]">
          {assessment.summary}
        </p>
      ) : null}
    </div>
  );
};

export default PracticeVoiceTasks;
