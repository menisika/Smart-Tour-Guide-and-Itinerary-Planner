import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { defaultSourceClientSettings, SourceClient } from '../../sources/source-client.ts';
import { ManualClock, sourceClientOf } from '../../sources/testing/fake-sources.ts';
import { SourceUnavailableError } from '../popularity-source.ts';
import { actionOf, FakeWikimedia } from '../testing/fake-wikimedia.ts';
import { batchesOf, WikimediaClient } from './wikimedia-client.ts';

const USER_AGENT = 'PromenadeTest/0.0 (client of a test)';
const answerSchema = z.object({ ok: z.literal(true) });

/** A client of the fake whose clock keeps every wait in `waits`. */
function clientOf(fake: FakeWikimedia, waits: number[]): WikimediaClient {
  const clock = new ManualClock();
  return new WikimediaClient(
    sourceClientOf(
      fake,
      {},
      {
        now: () => clock.now(),
        sleep: (milliseconds) => {
          waits.push(milliseconds);
          return clock.sleep(milliseconds);
        },
      },
    ),
  );
}

describe('the interfaces of Wikimedia through the client of the Sources (ADR-0030, point 6)', () => {
  it('names the client and asks the Action API to wait when its replicas lag', async () => {
    const fake = new FakeWikimedia().on(actionOf('wiki.invalid', { action: 'query' }), {
      body: { ok: true },
    });
    const client = clientOf(fake, []);

    await expect(
      client.action('a-source', 'wiki.invalid', { action: 'query' }, answerSchema),
    ).resolves.toEqual({ ok: true });

    const [request] = fake.requests;
    expect(request?.userAgent).toBe(USER_AGENT);
    expect(request?.method).toBe('GET');
    expect(Object.fromEntries(request?.url.searchParams ?? [])).toEqual({
      action: 'query',
      format: 'json',
      formatversion: '2',
      maxlag: '5',
    });
  });

  it('waits as long as an answer asks, then asks again: for 429, 503 and maxlag', async () => {
    const fake = new FakeWikimedia().on(
      actionOf('wiki.invalid', { action: 'query' }),
      { status: 429, headers: { 'Retry-After': '7' } },
      { status: 503, headers: { 'Retry-After': '2' } },
      {
        status: 200,
        headers: { 'Retry-After': '5' },
        body: { error: { code: 'maxlag', info: 'Waiting for a replica: 6 seconds lagged.' } },
      },
      { status: 503 },
      { body: { ok: true } },
    );
    const waits: number[] = [];
    const client = clientOf(fake, waits);

    await expect(
      client.action('a-source', 'wiki.invalid', { action: 'query' }, answerSchema),
    ).resolves.toEqual({ ok: true });
    // A wait it is not told is the default one; a wait beyond the longest is cut to it.
    expect(waits).toEqual([7000, 2000, 5000, 5000]);
    expect(fake.requests).toHaveLength(5);
  });

  it('gives up at once on a wait longer than a run waits, and asks nothing before it is over', async () => {
    const fake = new FakeWikimedia().on(
      actionOf('wiki.invalid', {}),
      { status: 429, headers: { 'Retry-After': '86400' } },
      { body: { ok: true } },
    );
    const waits: number[] = [];
    const client = clientOf(fake, waits);
    await expect(client.action('a-source', 'wiki.invalid', {}, answerSchema)).rejects.toThrow(
      'asked to wait 86400 s',
    );
    await expect(client.action('a-source', 'wiki.invalid', {}, answerSchema)).rejects.toThrow(
      'nothing was sent',
    );
    expect(waits).toEqual([]);
    expect(fake.requests).toHaveLength(1);
  });

  it('gives up after a few attempts, and the Source is unavailable', async () => {
    const fake = new FakeWikimedia().on(actionOf('wiki.invalid', {}), {
      status: 429,
      headers: { 'Retry-After': '1' },
    });
    const waits: number[] = [];
    const asked = clientOf(fake, waits).action('a-source', 'wiki.invalid', {}, answerSchema);

    await expect(asked).rejects.toBeInstanceOf(SourceUnavailableError);
    await expect(asked).rejects.toThrow('"a-source"');
    expect(fake.requests).toHaveLength(defaultSourceClientSettings.attempts);
    expect(waits).toHaveLength(defaultSourceClientSettings.attempts - 1);
  });

  it('treats an error, an unreachable host and an answer it cannot read as an unavailable Source', async () => {
    const fake = new FakeWikimedia()
      .on(actionOf('wiki.invalid', { action: 'broken' }), { status: 500, body: 'oops' })
      .on(actionOf('wiki.invalid', { action: 'odd' }), { body: { something: 'else' } });
    const client = clientOf(fake, []);

    await expect(
      client.action('a-source', 'wiki.invalid', { action: 'broken' }, answerSchema),
    ).rejects.toThrow('answered 500');
    await expect(
      client.action('a-source', 'wiki.invalid', { action: 'odd' }, answerSchema),
    ).rejects.toThrow('does not read');

    const unreachable = new WikimediaClient(
      new SourceClient(
        () => Promise.reject(new Error('getaddrinfo ENOTFOUND')),
        { ...defaultSourceClientSettings, userAgent: USER_AGENT },
        new ManualClock(),
      ),
    );
    await expect(unreachable.action('a-source', 'wiki.invalid', {}, answerSchema)).rejects.toThrow(
      'could not be reached',
    );
  });

  it('sends one request at a time, even when asked for many at once', async () => {
    const fake = new FakeWikimedia().on(actionOf('wiki.invalid', {}), { body: { ok: true } });
    const client = clientOf(fake, []);
    await Promise.all(
      Array.from({ length: 8 }, (_, index) =>
        client.action('a-source', 'wiki.invalid', { n: String(index) }, answerSchema),
      ),
    );
    expect(fake.requests).toHaveLength(8);
    expect(fake.mostAtOnce).toBe(1);
    // In the order they were asked for.
    expect(fake.requests.map((one) => one.url.searchParams.get('n'))).toEqual([
      '0',
      '1',
      '2',
      '3',
      '4',
      '5',
      '6',
      '7',
    ]);
  });

  it('reads the day a file was last changed from its headers, by HEAD', async () => {
    const fake = new FakeWikimedia()
      .on((url, method) => url.pathname === '/dated' && method === 'HEAD', {
        headers: { 'Last-Modified': 'Tue, 01 Dec 2026 04:12:00 GMT' },
      })
      .on((url) => url.pathname === '/undated', {});
    const client = clientOf(fake, []);
    await expect(client.lastModified('a-source', 'https://files.invalid/dated')).resolves.toBe(
      '2026-12-01',
    );
    await expect(
      client.lastModified('a-source', 'https://files.invalid/undated'),
    ).resolves.toBeNull();
    expect(fake.requests.every((one) => one.userAgent === USER_AGENT)).toBe(true);
  });

  it('splits a list into batches of fifty', () => {
    const items = Array.from({ length: 120 }, (_, index) => `Q${index + 1}`);
    expect(batchesOf(items).map((batch) => batch.length)).toEqual([50, 50, 20]);
    expect(batchesOf([])).toEqual([]);
  });
});
