import { z } from 'zod';

import {
  type LanguageModel,
  LanguageModelAnswerError,
  type LanguageModelRequest,
  type LanguageModelResponse,
  LanguageModelUnavailableError,
} from './language-model.port.ts';

/** The model of one task and its parameters (`AppConfig.languageModelHost.tasks`). */
export interface HostTaskModel {
  readonly model: string;
  readonly temperature?: number | undefined;
  readonly reasoningEffort?: 'low' | 'medium' | 'high' | undefined;
}

/** The part of `fetch` the adapter calls: the platform's, or recorded exchanges in tests. */
export type ModelFetch = (
  url: string,
  init: {
    readonly method: 'POST';
    readonly headers: Readonly<Record<string, string>>;
    readonly body: string;
    readonly signal?: AbortSignal;
  },
) => Promise<Response>;

/** The clock the adapter waits by. */
export interface ModelClock {
  sleep(milliseconds: number): Promise<void>;
}

export interface OpenAiCompatibleSettings {
  /** The address of the host's API, `https://api.groq.com/openai/v1`, without a trailing slash. */
  readonly baseUrl: string;
  /** The key; `null` when none is configured, and every call answers that no model is reachable. */
  readonly apiKey: string | null;
  /** The model of each task; the row `*` serves a task the table does not name. */
  readonly tasks: Readonly<Record<string, HostTaskModel>>;
  readonly fetch?: ModelFetch;
  readonly clock?: ModelClock;
  /** How many times a call is sent while the host asks to wait or fails, before it gives up. */
  readonly attempts?: number;
  /** The longest wait the adapter waits; a longer one is the caller's to wait, by `retryAfterSeconds`. */
  readonly longestWaitSeconds?: number;
  /** How long an answer may take, in milliseconds. */
  readonly timeoutMs?: number;
}

const answerSchema = z.looseObject({
  model: z.string().min(1),
  system_fingerprint: z.string().min(1).nullish(),
  choices: z
    .array(
      z.looseObject({
        finish_reason: z.string().nullish(),
        message: z.looseObject({ content: z.string().nullish() }),
      }),
    )
    .min(1),
  usage: z
    .looseObject({
      prompt_tokens: z.number().int().nonnegative(),
      completion_tokens: z.number().int().nonnegative(),
    })
    .optional(),
});

const systemClock: ModelClock = {
  sleep: (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)),
};

/** The wait an answer asks for, in seconds: its `retry-after`, or `null` when it names none. */
export function retryAfterSeconds(answer: Response): number | null {
  const header = answer.headers.get('retry-after');
  if (header === null) return null;
  const seconds = Number(header);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.ceil(seconds);
  const at = Date.parse(header);
  return Number.isNaN(at) ? null : Math.max(0, Math.ceil((at - Date.now()) / 1000));
}

/** A name for the schema of a task, as the protocol asks one: letters, digits, `_` and `-`. */
function schemaName(task: string): string {
  return task.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 64) || 'answer';
}

/**
 * The `LanguageModel` port over a host of the OpenAI protocol (ADR-0004,
 * point 2): chat completions whose output is held to the task's JSON Schema
 * by the host's strict structured output (`response_format` of type
 * `json_schema`, `strict: true`). Which host, which key and which model does
 * which task is configuration (point 13): Groq is a base address, OpenRouter
 * another.
 *
 * It is made for free tiers (point 14): calls go one at a time; an answer of
 * 429 or 5xx is sent again after its `retry-after`, or after a wait that
 * doubles, a few times at most; a host that asks for a longer wait than the
 * adapter waits — a daily limit spent — fails the call at once with that wait
 * (`LanguageModelUnavailableError`), so that the caller stops and resumes
 * later. With no key configured, every call answers that no model is
 * reachable, and nothing is sent.
 *
 * Every answer names the model and its version as the host states them —
 * the model, and its `system_fingerprint` — for the artefact it makes
 * (point 9). A request carries only what the task gives it (point 10).
 */
export class OpenAiCompatibleLanguageModel implements LanguageModel {
  private queue: Promise<unknown> = Promise.resolve();
  private readonly fetch: ModelFetch;
  private readonly clock: ModelClock;
  private readonly attempts: number;
  private readonly longestWaitSeconds: number;
  private readonly timeoutMs: number;

  constructor(private readonly settings: OpenAiCompatibleSettings) {
    this.fetch = settings.fetch ?? ((url, init) => fetch(url, init));
    this.clock = settings.clock ?? systemClock;
    this.attempts = settings.attempts ?? 6;
    this.longestWaitSeconds = settings.longestWaitSeconds ?? 90;
    this.timeoutMs = settings.timeoutMs ?? 180_000;
  }

  complete(request: LanguageModelRequest): Promise<LanguageModelResponse> {
    const turn = this.queue.then(() => this.send(request));
    this.queue = turn.catch(() => undefined);
    return turn;
  }

  /** The body of the request of a task, as the host receives it. */
  body(request: LanguageModelRequest, task: HostTaskModel): Record<string, unknown> {
    return {
      model: task.model,
      messages: request.messages.map((message) => ({
        role: message.role,
        content: message.content,
      })),
      response_format: {
        type: 'json_schema',
        json_schema: { name: schemaName(request.task), strict: true, schema: request.outputSchema },
      },
      max_completion_tokens: request.maxOutputTokens,
      ...(task.temperature === undefined ? {} : { temperature: task.temperature }),
      ...(task.reasoningEffort === undefined ? {} : { reasoning_effort: task.reasoningEffort }),
    };
  }

  private async send(request: LanguageModelRequest): Promise<LanguageModelResponse> {
    const { settings } = this;
    const task = settings.tasks[request.task] ?? settings.tasks['*'];
    if (task === undefined) {
      throw new LanguageModelUnavailableError(
        `no model is configured for the task ${request.task}`,
      );
    }
    if (settings.apiKey === null) {
      throw new LanguageModelUnavailableError('no key is configured for the model host');
    }
    const body = JSON.stringify(this.body(request, task));
    let lastProblem = 'nothing was sent';
    for (let attempt = 1; attempt <= this.attempts; attempt += 1) {
      let answer: Response;
      try {
        answer = await this.fetch(`${settings.baseUrl}/chat/completions`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${settings.apiKey}`,
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body,
          signal: AbortSignal.timeout(this.timeoutMs),
        });
      } catch (error) {
        lastProblem = `the host was not reached (${error instanceof Error ? error.message : String(error)})`;
        await this.wait(2 ** attempt);
        continue;
      }
      if (answer.status === 429 || answer.status >= 500) {
        const asked = retryAfterSeconds(answer);
        await answer.body?.cancel();
        const seconds = asked ?? 2 ** attempt;
        lastProblem = `the host answered ${String(answer.status)}`;
        if (seconds > this.longestWaitSeconds) {
          throw new LanguageModelUnavailableError(
            `the host asked to wait ${String(seconds)} s (${String(answer.status)})`,
            seconds,
          );
        }
        await this.wait(seconds);
        continue;
      }
      const text = await answer.text();
      if (!answer.ok) {
        throw new LanguageModelAnswerError(
          `the host refused the request with ${String(answer.status)}: ${errorMessageOf(text)}`,
        );
      }
      return this.responseOf(text);
    }
    throw new LanguageModelUnavailableError(`${lastProblem}, ${String(this.attempts)} times`);
  }

  private async wait(seconds: number): Promise<void> {
    await this.clock.sleep(seconds * 1000);
  }

  private responseOf(text: string): LanguageModelResponse {
    let parsed: z.infer<typeof answerSchema>;
    try {
      parsed = answerSchema.parse(JSON.parse(text));
    } catch (error) {
      throw new LanguageModelAnswerError('the host answered something that is not a completion', {
        cause: error,
      });
    }
    const choice = parsed.choices[0];
    const content = choice?.message.content ?? null;
    if (choice?.finish_reason === 'length') {
      throw new LanguageModelAnswerError('the answer was cut at its length limit');
    }
    if (content === null || content.trim() === '') {
      throw new LanguageModelAnswerError('the answer is empty');
    }
    let output: unknown;
    try {
      output = JSON.parse(content);
    } catch (error) {
      throw new LanguageModelAnswerError('the answer is not JSON', { cause: error });
    }
    return {
      output,
      model: parsed.model,
      modelVersion: parsed.system_fingerprint ?? parsed.model,
      usage: {
        inputTokens: parsed.usage?.prompt_tokens ?? 0,
        outputTokens: parsed.usage?.completion_tokens ?? 0,
      },
    };
  }
}

/** The message of an error answer of the protocol, short, or the start of its text. */
function errorMessageOf(text: string): string {
  try {
    const parsed = JSON.parse(text) as { error?: { message?: unknown } };
    if (typeof parsed.error?.message === 'string') return parsed.error.message.slice(0, 300);
  } catch {
    // Not JSON: its first characters say enough.
  }
  return text.slice(0, 300);
}
