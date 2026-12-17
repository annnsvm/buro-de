import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import type { Usage } from '../writing/mark-writing';
import {
  buildHeardBlock,
  buildSpokenSchema,
  buildSpokenTaskBlock,
  MAX_CORRECTIONS,
  SPRECHEN_SYSTEM_PROMPT,
  type MarkedSpeaking,
} from './sprechen-rubric';

/**
 * Marking a spoken answer the way the author specified it, plus the character's reply.
 *
 * A near-twin of `markWriting`, and knowingly so. Everything about how the model is called -
 * the effort setting instead of a temperature, the thinking headroom on a model that will not
 * turn thinking off, the one retry, the cache breakpoint between the task and the answer - was
 * settled there against measured results. Repeating those decisions here would mean two files
 * disagreeing about them later; changing them here would mean disagreeing about them now.
 *
 * The total is added up from the marks and never read out of anything the model wrote.
 */

/**
 * Opus, as for the letters, and set in the environment so it can change without a deploy.
 *
 * The author measured this choice on 53 of her own answers and 10 graded letters: Opus matched
 * her on all 265 criterion marks, Sonnet missed one. A transcript is dirtier input than typed
 * text - it carries mishearings the checker is told to read through - so the case for the better
 * judge is stronger here than it was there, not weaker.
 */
const MODEL = process.env.LLM_VOICE_MODEL ?? 'claude-opus-5-5';

/**
 * A little more than a letter gets, for the one field a letter does not have.
 *
 * Five short verdicts, three corrections, two sentences, and the character's own line in German.
 */
const answerTokens = Number(process.env.LLM_VOICE_MAX_OUTPUT_TOKENS ?? 600);

/** Judging a short answer against stated criteria is judgement, not reasoning at length. */
const EFFORT = (process.env.LLM_VOICE_EFFORT ?? 'low') as 'low' | 'medium' | 'high';

/**
 * Whether thinking can be turned off at all, which depends on the model.
 *
 * Opus 5.5 refuses `{type: 'disabled'}` with a 400 at every effort level, so on it the answer's
 * ceiling has to leave room for thinking it cannot prevent. Sonnet 5.5 allows `between_tools`.
 * The same rule as the letters, for the same reason.
 */
const thinkingFor = (model: string): Anthropic.ThinkingConfigParam | undefined =>
  model.startsWith('claude-sonnet-5-5') ? { type: 'between_tools' } : undefined;

const THINKING_HEADROOM = Number(process.env.LLM_VOICE_THINKING_HEADROOM ?? 1500);

/**
 * A reply we could not read, told apart from a reply we never got.
 *
 * `AnthropicError` is also the base of every API error, so catching it alone would report a 401
 * or a rate limit to a student as "try again in a minute".
 */
const isUnreadableReply = (error: unknown): boolean =>
  error instanceof Anthropic.AnthropicError &&
  !(error instanceof Anthropic.APIError) &&
  /Failed to parse structured output/i.test(error.message);

export type SpokenTask = {
  task: string;
  criteria: readonly string[];
  checkerNote: string | null;
  sampleAnswer: string | null;
  persona: string | null;
};

export type SpokenMarkResult = {
  score: number;
  maxScore: number;
  marked: MarkedSpeaking;
  usage: Usage;
};

/** Thrown when the model's answer could not be read twice in a row. */
export class UnreadableSpokenMarkingError extends Error {}

/**
 * The author's rules applied to what came back.
 *
 * A criterion that was awarded carries no comment: a sentence explaining a point the student
 * already has is noise. Corrections are capped again here, because a schema maximum is a promise
 * the model can still break by one - against the rubric's own number, so that raising it raises
 * both at once.
 */
const trim = (marked: MarkedSpeaking): MarkedSpeaking => ({
  criteria: marked.criteria.map((mark) => (mark.point === 1 ? { ...mark, comment: '' } : mark)),
  corrections: marked.corrections.slice(0, MAX_CORRECTIONS),
  reply: marked.reply,
  praise: marked.praise,
  summary: marked.summary,
});

export const markVoice = async (
  task: SpokenTask,
  transcript: string,
  client: Anthropic = new Anthropic(),
): Promise<SpokenMarkResult> => {
  const thinking = thinkingFor(MODEL);
  const maxTokens = thinking ? answerTokens : answerTokens + THINKING_HEADROOM;

  const ask = () =>
    client.messages.parse({
      model: MODEL,
      max_tokens: maxTokens,
      ...(thinking ? { thinking } : {}),
      output_config: {
        effort: EFFORT,
        format: zodOutputFormat(buildSpokenSchema(task.criteria.length)),
      },
      /** Stable, and first: the cache is a prefix match, so order is the whole mechanism. */
      system: [{ type: 'text' as const, text: SPRECHEN_SYSTEM_PROMPT }],
      messages: [
        {
          role: 'user' as const,
          content: [
            {
              type: 'text' as const,
              text: buildSpokenTaskBlock(task),
              /**
               * The breakpoint. The instruction and the whole task are cached together; the
               * transcript after it is not. A second take of the same task within a few minutes
               * then pays almost nothing for the task half - and second takes are the normal
               * case here, not the exception.
               */
              cache_control: { type: 'ephemeral' as const },
            },
            { type: 'text' as const, text: buildHeardBlock(transcript) },
          ],
        },
      ],
    });

  /** A reply that did not match the schema, and one cut off by the ceiling, are the same thing. */
  const unusable = (response: Awaited<ReturnType<typeof ask>>): boolean =>
    !response.parsed_output || response.stop_reason === 'max_tokens';

  const attempt = async (): Promise<{
    response: Awaited<ReturnType<typeof ask>> | null;
    truncated: boolean;
  }> => {
    try {
      const response = await ask();
      return { response: unusable(response) ? null : response, truncated: unusable(response) };
    } catch (error: unknown) {
      if (!isUnreadableReply(error)) throw error;
      return { response: null, truncated: false };
    }
  };

  let { response, truncated } = await attempt();
  if (!response) {
    ({ response, truncated } = await attempt());
  }
  if (!response) {
    throw new UnreadableSpokenMarkingError(
      truncated
        ? `Відповідь не вмістилася у ${maxTokens} токенів`
        : 'Модель двічі повернула відповідь, яку не вдалося розібрати за схемою',
    );
  }

  const marked = trim(response.parsed_output as MarkedSpeaking);

  return {
    score: marked.criteria.reduce((total, mark) => total + (mark.point === 1 ? 1 : 0), 0),
    maxScore: task.criteria.length,
    marked,
    usage: {
      model: MODEL,
      inputTokens: response.usage.input_tokens,
      outputTokens: response.usage.output_tokens,
      cacheWriteTokens: response.usage.cache_creation_input_tokens ?? 0,
      cacheReadTokens: response.usage.cache_read_input_tokens ?? 0,
    },
  };
};
