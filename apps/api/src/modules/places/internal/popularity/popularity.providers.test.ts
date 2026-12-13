import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';

import { APP_CONFIG, type AppConfig } from '../../../../platform/config/app-config.ts';
import { Database, UnitOfWork } from '../../../../platform/database/index.ts';
import { SOURCE_CLIENT } from '../sources/source-client.ts';
import { SOURCE_SNAPSHOTS } from '../sources/source-snapshots.ts';
import { FakeSources, sourceClientOf } from '../sources/testing/fake-sources.ts';
import { InMemorySourceSnapshots } from '../sources/testing/in-memory-source-snapshots.ts';
import { WIKIMEDIA_CLIENT, WikimediaClient } from './connectors/wikimedia-client.ts';
import { STARTING_POPULARITY_CONFIG } from './popularity-config.ts';
import { POPULARITY_SOURCES, type PopularitySource } from './popularity-source.ts';
import { POPULARITY_API } from './popularity.api.ts';
import { popularityExports, popularityProviders } from './popularity.providers.ts';
import { PopularityService } from './popularity.service.ts';
import { OPEN_BASE } from './testing/source-doubles.ts';

/** The part of the configuration popularity reads. */
const config = {
  cityData: { sourcesUserAgent: 'PromenadeTest/0.0 (client of a test)' },
} as unknown as AppConfig;

/**
 * Popularity as `places.module.ts` binds it: its own providers, the database
 * and the configuration that are global, and the snapshots of Sources the
 * part of the module that keeps them binds. Nothing is asked of the database
 * or of a Source — the test is that the framework finds everything each class
 * needs.
 */
describe('the bindings of popularity', () => {
  it('give the run, the store, the Places and every connector of the open base what they ask for', async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [
        { provide: Database, useValue: {} },
        { provide: UnitOfWork, useValue: {} },
        { provide: APP_CONFIG, useValue: config },
        { provide: SOURCE_SNAPSHOTS, useValue: new InMemorySourceSnapshots('/nonexistent/cache') },
        { provide: SOURCE_CLIENT, useValue: sourceClientOf(new FakeSources()) },
        ...popularityProviders,
      ],
    }).compile();

    expect(popularityExports).toEqual([POPULARITY_API]);
    expect(moduleRef.get(POPULARITY_API)).toBe(moduleRef.get(PopularityService));
    expect(moduleRef.get(WIKIMEDIA_CLIENT)).toBeInstanceOf(WikimediaClient);

    const sources = moduleRef.get<PopularitySource[]>(POPULARITY_SOURCES);
    // Every connector is one the starting configuration names, and the reverse.
    expect(sources.map((one) => one.sourceId).sort()).toEqual(
      Object.keys(STARTING_POPULARITY_CONFIG.settings.sources).sort(),
    );
    // Each double stands for its connector as the connector declares itself.
    const declared = (source: PopularitySource) => ({
      sourceId: source.sourceId,
      family: source.family,
      reach: source.reach,
      missing: source.missing,
      licence: source.licence,
      licenceName: source.licenceName,
    });
    expect(sources.map(declared).sort((a, b) => (a.sourceId < b.sourceId ? -1 : 1))).toEqual(
      Object.values(OPEN_BASE).sort((a, b) => (a.sourceId < b.sourceId ? -1 : 1)),
    );

    await moduleRef.close();
  });
});
