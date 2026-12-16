import { apiInstance } from '@/api/apiInstance';
import { API_ENDPOINTS } from '@/api/apiEndpoints';
import { stripJsonContentType } from '@/api/multipart';
import type { Correction, CriterionMark } from '@/api/writingApi';

/**
 * A spoken task that gets checked, and what comes back from sending one.
 *
 * The marks and the corrections are imported from the writing side rather than restated: a point
 * must not mean one thing in a letter and another out loud, and the server builds both from the
 * same schema.
 *
 * What is different is in `SpokenAssessment.reply` and in `transcript`. The checker reads a
 * machine's guess at what was said, so the student is shown that guess - seeing what was heard is
 * half the feedback, and it is the only way to tell a misheard word from a wrong one.
 */
export type SpokenAssessment = {
  criteria: CriterionMark[];
  /** At most two, where a letter allows five. A spoken answer is not a proofreading exercise. */
  corrections?: Correction[];
  /** The character's own line, in German. An answer, not feedback. */
  reply?: string;
  praise?: string;
  summary?: string;
};

/** One attempt, with what the checker said and what it heard. */
export type VoiceAttempt = {
  score: number | null;
  max_score: number | null;
  assessment: SpokenAssessment | null;
  transcript: string | null;
  reply_text: string | null;
  submitted_at: string;
};

/**
 * One spoken task as the student meets it.
 *
 * `sample_answer` is null until there is nothing else to offer - the allowance spent, or the
 * monthly breaker tripped. Waiting out the thirty-second pause does not count as nothing else to
 * offer, so it stays closed then.
 */
export type VoiceTask = {
  element_id: string;
  title: string | null;
  task: string;
  /** Who answers, in the author's words. Null when the author named nobody. */
  persona: string | null;
  criteria: string[];
  max_score: number;
  attempts_used: number;
  attempts_per_window: number;
  can_submit: boolean;
  attempts_left: number;
  blocked_reason: 'cooldown' | 'daily' | 'used_up' | 'budget' | 'wasted' | null;
  retry_at: string | null;
  self_check: boolean;
  sample_answer: string | null;
  best: VoiceAttempt | null;
  /** Newest first. The allowance does not refill, so this is what is left to work from. */
  attempts: VoiceAttempt[];
};

export type VoiceTasksResponse = {
  tasks: VoiceTask[];
  /**
   * Tasks that cannot be marked yet - no criteria, or no sample to fall back on. Named rather
   * than hidden: one unfinished task must not take the block down, and it must not vanish.
   */
  unusable: Array<{ element_id: string; title: string; reason: string }>;
};

/**
 * The four answers a submission can give.
 *
 * Only `checked` spends one of the student's goes. `needs_more` means the recording was silent,
 * too short or not German - all settled before the checker was called - and `unavailable` means
 * something on our side broke. Neither costs an attempt, and both say so on screen, because a
 * student who believes a go was taken will stop trying.
 */
export type VoiceSubmitResponse =
  | {
      status: 'checked';
      /** The same recording sent twice: the stored result, free and without spending a go. */
      repeated: boolean;
      score: number | null;
      max_score: number | null;
      assessment: SpokenAssessment | null;
      transcript: string | null;
      reply: {
        text: string | null;
        /**
         * The character's voice, inline and stored nowhere.
         *
         * Null whenever the reply was not voiced - the feature is off, no voice is chosen, or the
         * third call simply failed. The check is never lost over it: the reply is read instead of
         * heard, and `text` always carries it.
         */
        audio_base64: string | null;
        mime_type: string | null;
      };
      attempts_left: number;
    }
  | {
      status: 'needs_more';
      reason: 'too_short_file' | 'too_quiet' | 'too_few_words' | 'not_german';
      words: number;
      min_words: number;
      /** Unchanged by any of the reasons above, and shown so the student can see that. */
      attempts_left: number;
    }
  | {
      status: 'blocked';
      /**
       * `wasted` is the one with no counterpart in writing: too many silent or wordless
       * recordings in a day. It shuts the microphone until tomorrow and leaves every real
       * attempt untouched.
       */
      reason: 'cooldown' | 'daily' | 'used_up' | 'budget' | 'wasted';
      retry_at: string | null;
      self_check: boolean;
      sample_answer: string | null;
    }
  | {
      status: 'unavailable';
      /** Which of the two paid calls fell over. Ours to fix, so it costs the student nothing. */
      stage: 'stt' | 'check';
      attempts_left: number;
    };

export const fetchPracticeVoiceTasks = async (
  materialId: string,
): Promise<VoiceTasksResponse> => {
  const { data } = await apiInstance.get<VoiceTasksResponse>(
    API_ENDPOINTS.practice.voice(materialId),
  );
  return data;
};

/**
 * Sends one take, the one the student chose.
 *
 * `stripJsonContentType` is what makes this work at all: the shared client puts
 * `Content-Type: application/json` on every request, which destroys the multipart boundary the
 * browser has to write, and the upload then arrives looking empty.
 */
export const submitVoiceAnswer = async (
  elementId: string,
  recording: Blob,
): Promise<VoiceSubmitResponse> => {
  const form = new FormData();
  /** A name with an extension, so the server sees what this is. */
  form.append('file', recording, 'answer.webm');

  const { data } = await apiInstance.post<VoiceSubmitResponse>(
    API_ENDPOINTS.practice.voiceSubmit(elementId),
    form,
    { transformRequest: stripJsonContentType },
  );
  return data;
};
