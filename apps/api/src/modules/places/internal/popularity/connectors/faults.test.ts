import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { SourceClient } from '../../sources/source-client.ts';
import { type FakeMode, ManualClock, sourceClientOf } from '../../sources/testing/fake-sources.ts';
import { InMemorySourceSnapshots } from '../../sources/testing/in-memory-source-snapshots.ts';
import { type PopularitySource, SourceUnavailableError } from '../popularity-source.ts';
import { townRequest, townSources } from '../testing/invented-town.ts';
import { ArticleLanguagesConnector } from './article-languages.connector.ts';
import { HeritageConnector } from './heritage.connector.ts';
import { DuckDbQRankReader } from './qrank-file.ts';
import { QRankConnector } from './qrank.connector.ts';
import { WikimediaClient } from './wikimedia-client.ts';
import { WikivoyageConnector } from './wikivoyage.connector.ts';

/**
 * Every connector of popularity against its double in the modes of ADR-0027,
 * point 6: a Source that fails or never answers is unavailable, and the run
 * keeps its last reading (`popularity.service.ts`); one that answers slowly is
 * waited for. The requests go through the client of every Source, which keeps
 * the stated limit of the interfaces of Wikimedia for all of them at once.
 */
let cache: string;
beforeEach(async () => {
  cache = await mkdtemp(join(tmpdir(), 'popularity-faults-'));
});
afterEach(async () => {
  await rm(cache, { recursive: true, force: true });
});

function connectorsOf(client: SourceClient): PopularitySource[] {
  const wikimedia = new WikimediaClient(client);
  const snapshots = new InMemorySourceSnapshots(cache).throughNetwork((address, init) =>
    client.send(init.sourceId, address, { headers: init.headers }),
  );
  return [
    new QRankConnector(wikimedia, snapshots, new DuckDbQRankReader()),
    new HeritageConnector(wikimedia, snapshots),
    new ArticleLanguagesConnector(wikimedia, snapshots),
    new WikivoyageConnector(wikimedia, snapshots),
  ];
}

describe('the connectors of popularity against their doubles', () => {
  const modes: [string, FakeMode][] = [
    ['fails', { kind: 'fail' }],
    ['never answers', { kind: 'time-out' }],
  ];

  describe.each(modes)('when the Source %s', (_, mode) => {
    it.each(['qrank', 'wikidata-heritage', 'wikidata-languages', 'wikivoyage-listings'])(
      '%s is unavailable',
      async (sourceId) => {
        const client = sourceClientOf(townSources().behave(mode), { timeoutMs: 20 });
        const connector = connectorsOf(client).find((one) => one.sourceId === sourceId);
        const observing = connector?.observe(townRequest(sourceId));
        await expect(observing).rejects.toBeInstanceOf(
          sourceId === 'qrank' ? Error : SourceUnavailableError,
        );
        expect(client.tally(sourceId).failed).toBeGreaterThan(0);
      },
    );
  });

  it.each(['qrank', 'wikidata-heritage', 'wikidata-languages', 'wikivoyage-listings'])(
    '%s waits for a Source that answers slowly',
    async (sourceId) => {
      const client = sourceClientOf(townSources().behave({ kind: 'slow', delayMs: 15 }), {
        timeoutMs: 2000,
      });
      const connector = connectorsOf(client).find((one) => one.sourceId === sourceId);
      const reading = await connector?.observe(townRequest(sourceId));
      expect(reading?.observations.length).toBeGreaterThan(0);
    },
  );

  it('ask the interfaces of Wikimedia within one stated limit, whichever of them asks', async () => {
    const clock = new ManualClock();
    const client = sourceClientOf(townSources(), {}, clock);
    for (const connector of connectorsOf(client).filter((one) => one.sourceId !== 'qrank')) {
      await connector.observe(townRequest(connector.sourceId));
    }
    // Every request after the first waited for the spacing of the group: 600 ms at 100 a minute.
    const spacing = Math.ceil(60_000 / client.limitOf('wikidata-heritage').requestsPerMinute);
    for (const sourceId of ['wikidata', 'wikidata-languages', 'wikivoyage-listings']) {
      expect(client.limitOf(sourceId).group).toBe(client.limitOf('wikidata-heritage').group);
    }
    expect(clock.waits.length).toBeGreaterThan(0);
    expect(clock.waits.every((wait) => wait === spacing)).toBe(true);
  });
});
