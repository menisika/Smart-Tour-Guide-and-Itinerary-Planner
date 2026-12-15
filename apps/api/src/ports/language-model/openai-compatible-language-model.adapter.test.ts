import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import {
  type LanguageModelRequest,
  LanguageModelAnswerError,
  LanguageModelUnavailableError,
} from './language-model.port.ts';
import {
  type ModelFetch,
  OpenAiCompatibleLanguageModel,
} from './openai-compatible-language-model.adapter.ts';

/** An exchange recorded with a real host (`testing/exchanges`): the body sent, the answer received. */
interface Exchange {
  readonly request: { readonly url: string; readonly body: Record<string, unknown> };
  readonly response: {
    readonly status: number;
    readonly headers: Record<string, string>;
    readonly body: unknown;
  };
}

const exchange = (name: string): Exchange =>
  JSON.parse(
    readFileSync(new URL(`./testing/exchanges/${name}.json`, import.meta.url), 'utf8'),
  ) as Exchange;

/** The request of the port that the recorded body was made from. */
function requestOf(recorded: Exchange, task: string): LanguageModelRequest {
  const body = recorded.request.body as {
    messages: LanguageModelRequest['messages'];
    response_format: { json_schema: { schema: Record<string, unknown> } };
    max_completion_tokens: number;
  };
  return {
    task,
    messages: body.messages,
    outputSchema: body.response_format.json_schema.schema,
    maxOutputTokens: body.max_completion_tokens,
  };
}

const answer = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });

/** A host that answers from a script, one answer a call, and keeps what it was sent. */
function scriptedHost(answers: (() => Response)[]): {
  readonly fetch: ModelFetch;
  readonly sent: { url: string; headers: Record<string, string>; body: unknown }[];
} {
  const sent: { url: string; headers: Record<string, string>; body: unknown }[] = [];
  return {
    sent,
    fetch: (url, init) => {
      sent.push({ url, headers: { ...init.headers }, body: JSON.parse(init.body) as unknown });
      const next = answers.shift();
      if (next === undefined) return Promise.reject(new Error('no more answers'));
      return Promise.resolve(next());
    },
  };
}

const tasks = {
  'fact-extraction': { model: 'openai/gpt-oss-20b', reasoningEffort: 'low' as const },
  'story-writing': { model: 'openai/gpt-oss-120b', reasoningEffort: 'low' as const },
};

function adapter(fetch: ModelFetch, waits: number[] = [], apiKey: string | null = 'test-key') {
  return new OpenAiCompatibleLanguageModel({
    baseUrl: 'https://api.groq.com/openai/v1',
    apiKey,
    tasks,
    fetch,
    clock: {
      sleep: (milliseconds) => {
        waits.push(milliseconds);
        return Promise.resolve();
      },
    },
  });
}

describe('the OpenAI-compatible adapter, on exchanges recorded with Groq', () => {
  for (const [name, task] of [
    ['groq-fact-extraction', 'fact-extraction'],
    ['groq-story-writing', 'story-writing'],
  ] as const) {
    it(`sends the recorded request of ${task} and reads its answer`, async () => {
      const recorded = exchange(name);
      const host = scriptedHost([() => answer(recorded.response.status, recorded.response.body)]);
      const response = await adapter(host.fetch).complete(requestOf(recorded, task));

      expect(host.sent).toHaveLength(1);
      expect(host.sent[0]?.url).toBe(recorded.request.url);
      expect(host.sent[0]?.body).toEqual(recorded.request.body);
      expect(host.sent[0]?.headers['Authorization']).toBe('Bearer test-key');
      const body = recorded.response.body as {
        model: string;
        system_fingerprint: string;
        usage: { prompt_tokens: number; completion_tokens: number };
        choices: { message: { content: string } }[];
      };
      expect(response.model).toBe(body.model);
      expect(response.modelVersion).toBe(body.system_fingerprint);
      expect(response.usage).toEqual({
        inputTokens: body.usage.prompt_tokens,
        outputTokens: body.usage.completion_tokens,
      });
      expect(response.output).toEqual(JSON.parse(body.choices[0]?.message.content ?? 'null'));
    });
  }

  it('asks for strict structured output with the schema of the task, and the model configured for it', () => {
    const recorded = exchange('groq-story-writing');
    const body = recorded.request.body as {
      model: string;
      reasoning_effort: string;
      response_format: { type: string; json_schema: { strict: boolean } };
    };
    expect(body.model).toBe('openai/gpt-oss-120b');
    expect(body.reasoning_effort).toBe('low');
    expect(body.response_format.type).toBe('json_schema');
    expect(body.response_format.json_schema.strict).toBe(true);
  });

  it('waits as long as a 429 says, then sends the same request again', async () => {
    const recorded = exchange('groq-fact-extraction');
    const host = scriptedHost([
      () => answer(429, { error: { message: 'Rate limit reached' } }, { 'retry-after': '7' }),
      () => answer(503, { error: { message: 'over capacity' } }),
      () => answer(200, recorded.response.body),
    ]);
    const waits: number[] = [];
    const response = await adapter(host.fetch, waits).complete(
      requestOf(recorded, 'fact-extraction'),
    );
    expect(waits).toEqual([7000, 4000]);
    expect(host.sent).toHaveLength(3);
    expect(host.sent[2]?.body).toEqual(host.sent[0]?.body);
    expect(response.model).toBe('openai/gpt-oss-20b');
  });

  it('fails at once with the wait when the host asks for longer than it waits, as a spent daily limit does', async () => {
    const recorded = exchange('groq-fact-extraction');
    const host = scriptedHost([
      () => answer(429, { error: { message: 'tokens per day' } }, { 'retry-after': '1800' }),
    ]);
    const waits: number[] = [];
    const failure = await adapter(host.fetch, waits)
      .complete(requestOf(recorded, 'fact-extraction'))
      .catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(LanguageModelUnavailableError);
    expect((failure as LanguageModelUnavailableError).retryAfterSeconds).toBe(1800);
    expect(waits).toEqual([]);
  });

  it('sends nothing with no key, or for a task no row names', async () => {
    const recorded = exchange('groq-fact-extraction');
    const host = scriptedHost([]);
    await expect(
      adapter(host.fetch, [], null).complete(requestOf(recorded, 'fact-extraction')),
    ).rejects.toThrow(LanguageModelUnavailableError);
    await expect(
      adapter(host.fetch).complete(requestOf(recorded, 'wish-interpretation')),
    ).rejects.toThrow(/no model is configured for the task wish-interpretation/);
    expect(host.sent).toHaveLength(0);
  });

  it('refuses an answer cut at its length, and a refused request, without sending again', async () => {
    const recorded = exchange('groq-story-writing');
    const cut = structuredClone(recorded.response.body) as {
      choices: { finish_reason: string }[];
    };
    if (cut.choices[0] !== undefined) cut.choices[0].finish_reason = 'length';
    const host = scriptedHost([
      () => answer(200, cut),
      () => answer(400, { error: { message: 'json_validate_failed' } }),
    ]);
    const model = adapter(host.fetch);
    await expect(model.complete(requestOf(recorded, 'story-writing'))).rejects.toThrow(
      LanguageModelAnswerError,
    );
    await expect(model.complete(requestOf(recorded, 'story-writing'))).rejects.toThrow(
      /refused the request with 400: json_validate_failed/,
    );
    expect(host.sent).toHaveLength(2);
  });

  it('sends one call at a time', async () => {
    const recorded = exchange('groq-fact-extraction');
    let open = 0;
    let most = 0;
    const fetch: ModelFetch = async () => {
      open += 1;
      most = Math.max(most, open);
      await new Promise((resolve) => setTimeout(resolve, 5));
      open -= 1;
      return answer(200, recorded.response.body);
    };
    const model = adapter(fetch);
    await Promise.all([1, 2, 3].map(() => model.complete(requestOf(recorded, 'fact-extraction'))));
    expect(most).toBe(1);
  });
});
