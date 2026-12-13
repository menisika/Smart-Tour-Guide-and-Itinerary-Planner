import { describe, expect, it, vi } from 'vitest';

import {
  defaultSourceClientSettings,
  SourceAskedToWaitError,
  SourceClient,
  type SourceClientSettings,
  SourceUnavailableError,
} from './source-client.ts';
import { SourceRuns } from './source-runs.ts';
import {
  FakeSources,
  ManualClock,
  sourceClientOf,
  TEST_USER_AGENT,
} from './testing/fake-sources.ts';
import { InMemorySourceLedger } from './testing/in-memory-source-ledger.ts';
import { InMemorySourceSnapshots } from './testing/in-memory-source-snapshots.ts';

/** A client of the fake that notes when, by the clock, each request starts. */
function timedClientOf(
  fake: FakeSources,
  clock: ManualClock,
  settings: Partial<SourceClientSettings>,
): { readonly client: SourceClient; readonly starts: number[] } {
  const starts: number[] = [];
  const client = new SourceClient(
    (url, init) => {
      starts.push(clock.now());
      return fake.fetch(url, init);
    },
    { ...defaultSourceClientSettings, ...settings, userAgent: TEST_USER_AGENT },
    clock,
  );
  return { client, starts };
}

describe('the client of every Source (ADR-0030, point 6; ADR-0011, point 11)', () => {
  it('names the client by its configuration alone, whatever a caller says', async () => {
    const fake = new FakeSources().on(() => true, { body: 'ok' });
    const client = sourceClientOf(fake);
    await client.send('a-source', 'https://source.invalid/a', {
      headers: { 'user-agent': 'someone@example.test', Accept: 'text/plain' },
    });
    expect(fake.requests[0]?.userAgent).toBe(TEST_USER_AGENT);
  });

  it('keeps the stated limit of a Source: requests are spaced by a minute over that number', async () => {
    const fake = new FakeSources().on(() => true, { body: 'ok' });
    const clock = new ManualClock();
    const { client, starts } = timedClientOf(fake, clock, {
      limits: { slow: { requestsPerMinute: 6 } },
      defaultLimit: { requestsPerMinute: 600 },
    });

    for (let index = 0; index < 4; index += 1) {
      await client.send('slow', `https://source.invalid/${String(index)}`);
    }
    // Six a minute: ten seconds between the starts of two requests.
    expect(starts).toEqual([0, 10_000, 20_000, 30_000]);

    // A request that took long already used up its spacing: nothing more is waited.
    clock.pass(25_000);
    await client.send('slow', 'https://source.invalid/later');
    expect(starts.at(-1)).toBe(55_000);
    expect(clock.waits).toEqual([10_000, 10_000, 10_000]);
  });

  it('spaces the Sources of one group as one, and every other Source on its own', async () => {
    const fake = new FakeSources().on(() => true, { body: 'ok' });
    const clock = new ManualClock();
    const client = sourceClientOf(
      fake,
      {
        limits: {
          one: { requestsPerMinute: 60, group: 'shared' },
          two: { requestsPerMinute: 60, group: 'shared' },
          own: { requestsPerMinute: 60 },
        },
      },
      clock,
    );
    await client.send('one', 'https://source.invalid/1');
    await client.send('two', 'https://source.invalid/2');
    await client.send('own', 'https://source.invalid/3');
    // The second of the group waits a second after the first; the Source of its own waits nothing.
    expect(clock.waits).toEqual([1000]);
  });

  it('waits as long as "retry after" says — in seconds or as a date — then asks again', async () => {
    const clock = new ManualClock();
    const fake = new FakeSources().on(
      () => true,
      { status: 429, headers: { 'Retry-After': '7' } },
      { status: 503, headers: { 'Retry-After': new Date(clock.now() + 30_000).toUTCString() } },
      { status: 503 },
      { body: 'ok' },
    );
    const client = sourceClientOf(fake, { defaultLimit: { requestsPerMinute: 6000 } }, clock);
    const answer = await client.send('a-source', 'https://source.invalid/a');
    expect(await answer.text()).toBe('ok');
    // 7 s; the date 30 s after the first request, 7 s of which had passed; the default of 5 s.
    expect(clock.waits).toEqual([7000, 23_000, 5000]);
    expect(client.tally('a-source')).toEqual({ sent: 4, throttled: 3, failed: 0 });
  });

  it('does not ask again within the run a Source that asks for a wait longer than a run waits', async () => {
    const clock = new ManualClock();
    const fake = new FakeSources().on(
      () => true,
      { status: 429, headers: { 'Retry-After': '3600' } },
      { body: 'ok' },
    );
    const client = sourceClientOf(
      fake,
      {
        longestRetrySeconds: 120,
        limits: {
          one: { requestsPerMinute: 600, group: 'shared' },
          two: { requestsPerMinute: 600, group: 'shared' },
        },
      },
      clock,
    );

    const asked = client.send('one', 'https://source.invalid/a');
    await expect(asked).rejects.toBeInstanceOf(SourceAskedToWaitError);
    await expect(asked).rejects.toThrow('asked to wait 3600 s, longer than the 120 s a run waits');
    // Not waited for, and not asked again: by this Source or another of its limit.
    expect(clock.waits).toEqual([]);
    await expect(client.send('two', 'https://source.invalid/b')).rejects.toThrow(
      'nothing was sent',
    );
    expect(fake.requests).toHaveLength(1);
    expect(client.tally('one')).toEqual({ sent: 1, throttled: 1, failed: 1 });

    // An hour later the Source is asked again.
    clock.pass(3_600_000);
    expect(await (await client.send('one', 'https://source.invalid/a')).text()).toBe('ok');
  });

  it('treats a date in "retry after" beyond the longest wait the same way', async () => {
    const clock = new ManualClock();
    const fake = new FakeSources().on(() => true, {
      status: 503,
      headers: { 'Retry-After': new Date(clock.now() + 86_400_000).toUTCString() },
    });
    const client = sourceClientOf(fake, {}, clock);
    await expect(client.send('a-source', 'https://source.invalid/a')).rejects.toThrow(
      'asked to wait 86400 s',
    );
    expect(clock.waits).toEqual([]);
  });

  it('asks again a success that its caller reads as "wait"', async () => {
    const fake = new FakeSources().on(
      () => true,
      { headers: { 'Retry-After': '3' }, body: 'later' },
      { body: 'now' },
    );
    const clock = new ManualClock();
    const client = sourceClientOf(fake, {}, clock);
    const answer = await client.send('a-source', 'https://source.invalid/a', {
      asksToWait: async (one) => (await one.clone().text()) === 'later',
    });
    expect(await answer.text()).toBe('now');
    expect(clock.waits).toContain(3000);
  });

  it('counts an unreachable Source, an error and a request that never answers as failed', async () => {
    const fake = new FakeSources().on(() => true, { status: 500 });
    const client = sourceClientOf(fake, { timeoutMs: 20 });

    await expect(client.send('a-source', 'https://source.invalid/a')).rejects.toThrow(
      'answered 500',
    );
    fake.behave({ kind: 'fail' });
    await expect(client.send('a-source', 'https://source.invalid/a')).rejects.toThrow(
      'could not be reached',
    );
    fake.behave({ kind: 'time-out' });
    const timedOut = client.send('a-source', 'https://source.invalid/a');
    await expect(timedOut).rejects.toBeInstanceOf(SourceUnavailableError);
    await expect(timedOut).rejects.toThrow('did not answer within 20 ms');
    expect(client.tally('a-source')).toEqual({ sent: 3, throttled: 0, failed: 3 });
  });

  it('gives a slow Source the time it is allowed', async () => {
    const fake = new FakeSources()
      .on(() => true, { body: 'late' })
      .behave({
        kind: 'slow',
        delayMs: 30,
      });
    const client = sourceClientOf(fake, { timeoutMs: 1000 });
    const answer = await client.send('a-source', 'https://source.invalid/a');
    expect(await answer.text()).toBe('late');
  });

  it('limits the wait for an answer to begin, not the time its body takes', async () => {
    const client = new SourceClient(
      () => {
        const body = new ReadableStream<Uint8Array>({
          async start(controller) {
            await new Promise((resolve) => setTimeout(resolve, 60));
            controller.enqueue(new TextEncoder().encode('a large file'));
            controller.close();
          },
        });
        return Promise.resolve(new Response(body));
      },
      { ...defaultSourceClientSettings, timeoutMs: 20, userAgent: TEST_USER_AGENT },
      new ManualClock(),
    );
    const answer = await client.send('a-source', 'https://source.invalid/file');
    expect(await answer.text()).toBe('a large file');
  });

  it('sends one request at a time, even when asked for many at once', async () => {
    const fake = new FakeSources().on(() => true, { body: 'ok' });
    const client = sourceClientOf(fake);
    await Promise.all(
      Array.from({ length: 6 }, (_, index) =>
        client.send(index % 2 === 0 ? 'one' : 'two', `https://source.invalid/${String(index)}`),
      ),
    );
    expect(fake.mostAtOnce).toBe(1);
    expect(fake.requests.map((one) => one.url.pathname)).toEqual([
      '/0',
      '/1',
      '/2',
      '/3',
      '/4',
      '/5',
    ]);
  });

  it('starts no timer when it is built, nor do the runs: the API, which builds them too, holds none', () => {
    vi.useFakeTimers();
    try {
      const client = new SourceClient(new FakeSources().fetch, {
        ...defaultSourceClientSettings,
        userAgent: TEST_USER_AGENT,
      });
      new SourceRuns({
        snapshots: new InMemorySourceSnapshots('/nonexistent/cache'),
        ledger: new InMemorySourceLedger(),
        tally: (sourceId) => client.tally(sourceId),
      });
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('refuses a limit that would never let a request through', () => {
    expect(() =>
      sourceClientOf(new FakeSources(), { limits: { none: { requestsPerMinute: 0 } } }),
    ).toThrow('above zero');
  });
});
