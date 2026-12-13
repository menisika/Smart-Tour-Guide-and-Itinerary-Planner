import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { Boundary } from '@promenade/contracts';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { readSeed } from '../../seed/seed-files.ts';
import type { ExtractDatabaseSettings } from '../extract-database.ts';
import type { SourceArea } from '../source-connector.ts';
import type { MapRecord } from '../source-records.ts';
import { SourceRuns, type SucceededRun } from '../source-runs.ts';
import {
  expectedFixedTownSeed,
  fixedTownCityFile,
  fixedTownExtract,
  type FixedTownVariant,
  fixedTownVariantElements,
  testExtractDatabaseSettings,
} from '../testing/fixed-town-extract.ts';
import { InMemorySourceLedger } from '../testing/in-memory-source-ledger.ts';
import { InMemorySourceSnapshots } from '../testing/in-memory-source-snapshots.ts';
import { MapConnector, mapSourceOfCity } from './map-connector.ts';

/**
 * Every test here opens DuckDB, which loads its spatial extension, and reads
 * the small extract of the fixed town: about half a second of one core on a
 * quiet machine, and 2.9 s to 4.2 s — a variant reads twice — measured on
 * 13 December 2026 at a load average of 33 to 44 on 14 cores, while the
 * default five seconds failed on a machine busier still. The time is CPU
 * time, a property of the test's set-up and not of the connector; the budget
 * is about seven times the slowest measured run, and a hang still fails.
 */
vi.setConfig({ testTimeout: 30_000 });

/**
 * The connector of the map over the small extract of the fixed town
 * (`fixtures/sources/fixed-town-extract`), run as every Source is run: its
 * double serves the extract at the address the town's file names, and the
 * run keeps the records, writes one line of the ledger and leaves the
 * snapshot in force. The variants of the extract are the changes the status
 * rules and the map Freshness Check of S1.3-07 decide on.
 */
const city = fixedTownCityFile();
const townDir = join(import.meta.dirname, '../../../../../../fixtures/small-fixed-city');
const [seededCity] = (await readSeed(join(townDir, 'seed'))).cities;
if (seededCity === undefined) throw new Error('The seed holds no city.');
const boundary: Boundary = seededCity.boundary;
const area: SourceArea = { areaId: city.cityId, boundary };

/** The keys of the seed the reader makes of the same extract, as the map names objects. */
const seededRecords = (expectedFixedTownSeed() as { 'places.json': { key: string }[] })[
  'places.json'
].map((place) => place.key.replace('-', '/'));

describe('the connector of the map (ADR-0011, point 1; ADR-0031, point 16)', () => {
  let settings: ExtractDatabaseSettings;
  let snapshots: InMemorySourceSnapshots;
  let ledger: InMemorySourceLedger;
  let runs: SourceRuns;
  let connector: MapConnector;

  beforeAll(async () => {
    settings = await testExtractDatabaseSettings();
  });

  beforeEach(async () => {
    snapshots = new InMemorySourceSnapshots(await mkdtemp(join(tmpdir(), 'promenade-map-')));
    snapshots.serve(city.extract.address, fixedTownExtract());
    ledger = new InMemorySourceLedger();
    runs = new SourceRuns({ snapshots, ledger });
    connector = new MapConnector(mapSourceOfCity(city), snapshots, () => Promise.resolve(settings));
  });

  async function run(): Promise<SucceededRun<MapRecord>> {
    const outcome = await runs.run(connector, area);
    if (outcome.state !== 'succeeded') throw new Error(outcome.failure);
    return outcome;
  }

  it('writes a snapshot and one ledger line whose counts match the fixture', async () => {
    const outcome = await run();

    // Every Place the seed reader keeps, the unnamed artwork it leaves out, and the
    // memorial it takes for a repeat of another: matching decides on those.
    const expected = [...seededRecords, 'node/5115', 'node/5162'].sort();
    expect(outcome.records.map((one) => one.recordId)).toEqual(expected);
    const [line] = await ledger.lines();
    expect(line).toMatchObject({
      sourceId: city.extract.sourceId,
      areaId: city.cityId,
      licence: { name: 'ODbL-1.0', class: 'open' },
      state: 'succeeded',
      records: { fetched: expected.length, added: expected.length, altered: 0, removed: 0 },
      snapshotId: outcome.snapshot.snapshotId,
    });
    // The extract is kept whole: it cannot be fetched again once its Source takes it down.
    const [extract] = outcome.fullCopies;
    expect(line?.fullCopies).toEqual([extract?.snapshotId]);
    expect(extract?.upstreamDate).toBe(city.extract.upstreamDate);
    expect(snapshots.downloads).toEqual([city.extract.address]);
  });

  it('gives every record its Source, the Open Database License and the dated extract it was read from', async () => {
    const outcome = await run();
    const [extract] = outcome.fullCopies;
    for (const record of outcome.records) {
      expect(record.sourceId).toBe(city.extract.sourceId);
      expect(record.licence).toEqual({ name: 'ODbL-1.0', class: 'open' });
      expect(record.retrieval).toMatchObject({
        address: city.extract.address,
        snapshotId: extract?.snapshotId,
        upstreamDate: city.extract.upstreamDate,
        revision: null,
      });
      expect(record.retrieval.retrievedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });

  it('reads memorial plaques as their own kind, Territories with their Entrances, and the unnamed as unnamed', async () => {
    const { records } = await run();
    const byId = new Map(records.map((one) => [one.recordId, one]));
    expect(byId.get('node/5113')).toMatchObject({ kindId: 'memorial-plaque', rule: 'plaque' });
    expect(byId.get('node/5115')).toMatchObject({ kindId: 'sight', names: [] });
    const garden = byId.get('way/6041');
    expect(garden?.boundary?.type).toBe('MultiPolygon');
    expect(garden?.entrances.length).toBeGreaterThan(0);
    expect(byId.get('node/5091')?.boundary).toBeNull();
    expect(byId.get('node/5091')?.entrances).toEqual([]);
    // A café out of town is not of the area.
    expect(byId.has('node/5151')).toBe(false);
    for (const record of records) {
      expect(record.signals).toEqual({ lifecycle: null, hoursClosed: false });
    }
  });

  const variants: {
    readonly variant: FixedTownVariant;
    readonly changes: SucceededRun<MapRecord>['changes'];
    readonly check: (record: MapRecord | undefined) => void;
  }[] = [
    {
      variant: 'lifecycle-prefix',
      changes: { added: [], altered: ['node/5117'], removed: [] },
      check: (record) => {
        expect(record).toMatchObject({
          kindId: 'venue',
          signals: { lifecycle: 'disused', hoursClosed: false },
        });
      },
    },
    {
      variant: 'closed-hours',
      changes: { added: [], altered: ['node/5122'], removed: [] },
      check: (record) => {
        expect(record?.signals).toEqual({ lifecycle: null, hoursClosed: true });
      },
    },
    {
      variant: 'deleted-object',
      changes: { added: [], altered: [], removed: ['node/5116'] },
      check: (record) => {
        expect(record).toBeUndefined();
      },
    },
    {
      variant: 'other-hours',
      changes: { added: [], altered: ['node/5091'], removed: [] },
      check: (record) => {
        expect(record?.tags['opening_hours']).toBe('Mo-Fr 08:00-20:00; Sa-Su 10:00-18:00');
      },
    },
  ];

  it.each(variants)(
    'sees the variant "$variant" of the extract as exactly that change',
    async ({ variant, changes, check }) => {
      await run();
      const dated = { ...city.extract, address: `${city.extract.address}?variant=${variant}` };
      snapshots.serve(dated.address, fixedTownExtract(fixedTownVariantElements(variant)));
      const next = new MapConnector(
        {
          ...mapSourceOfCity(city),
          extract: { ...mapSourceOfCity(city).extract, address: dated.address },
        },
        snapshots,
        () => Promise.resolve(settings),
      );
      const outcome = await runs.run(next, area);
      if (outcome.state !== 'succeeded') throw new Error(outcome.failure);
      expect(outcome.changes).toEqual(changes);
      const changed = [...changes.altered, ...changes.removed][0] ?? '';
      check(outcome.records.find((one) => one.recordId === changed));
      expect(outcome.line.records?.fetched).toBe(seededRecords.length + 2 - changes.removed.length);
    },
  );

  it('leaves the extract in force when the Source does not give it', async () => {
    const first = await run();
    const missing = new MapConnector(
      {
        ...mapSourceOfCity(city),
        extract: {
          ...mapSourceOfCity(city).extract,
          address: 'https://extracts.example.test/gone',
        },
      },
      snapshots,
      () => Promise.resolve(settings),
    );
    const outcome = await runs.run(missing, area);
    expect(outcome.state).toBe('failed');
    expect(outcome.line.failure).toMatch(/Nothing is served/);
    const inForce = await runs.inForce<MapRecord>(city.extract.sourceId, area.areaId);
    expect(inForce?.snapshot.snapshotId).toBe(first.snapshot.snapshotId);
  });
});
