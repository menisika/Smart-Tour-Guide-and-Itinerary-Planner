import { beforeEach, describe, expect, it } from 'vitest';

import type { ComposedValue } from '../composite.ts';
import { type PopularityConfig, STARTING_POPULARITY_CONFIG } from '../popularity-config.ts';
import type { PopularityObservation } from '../popularity-source.ts';
import type { PopularityRunRecord, PopularityStore, RunSource } from '../popularity-store.ts';

/**
 * The promises of a `PopularityStore`, shown against the store in memory by
 * the unit tests and against the tables of the `places` schema by
 * `apps/api/integration/` on a database of its own.
 */
export interface PopularityStoreContext {
  /** An empty store: no configuration, no observation, no run. */
  readonly fresh: () => Promise<PopularityStore>;
  /** A city the base holds. */
  readonly cityId: string;
  /** Four Places of that city at least, in ascending order of identifier. */
  readonly placeIds: readonly string[];
  /** A snapshot the base records, which an observation may name. */
  readonly snapshotId: string;
}

const observation = (
  placeId: string,
  rest: Partial<Omit<PopularityObservation, 'placeId'>> = {},
): PopularityObservation => ({
  placeId,
  found: true,
  value: 1,
  record: `Q${placeId}`,
  match: 'link',
  matchScore: null,
  ...rest,
});

const runSource = (sourceId: string, rest: Partial<RunSource> = {}): RunSource => ({
  sourceId,
  family: 'attention',
  licence: 'open',
  state: 'fresh',
  period: '2031-01-06',
  snapshotId: null,
  found: 1,
  absent: 0,
  failure: null,
  ...rest,
});

/** A value of a run; one no Source knows has a part that was looked for and not counted. */
const composed = (placeId: string, value: number, known = true): ComposedValue => ({
  placeId,
  value,
  attention: value / 10_000,
  significance: 0,
  parts: [
    {
      sourceId: 'a-source',
      family: 'attention',
      found: known,
      counted: known,
      percentile: value / 10_000,
      weight: 1,
      level: null,
      marker: null,
    },
  ],
});

let runs = 0;
/** A run identifier of its own, as a UUID. */
function nextRunId(): string {
  runs += 1;
  return `00000000-0000-4000-8000-${String(runs).padStart(12, '0')}`;
}

export function describePopularityStore(context: () => PopularityStoreContext): void {
  describe('the store of popularity', () => {
    let store: PopularityStore;
    let given: PopularityStoreContext;
    let places: readonly string[];

    beforeEach(async () => {
      given = context();
      places = given.placeIds;
      store = await given.fresh();
    });

    describe('the configuration as versioned rows', () => {
      it('writes the starting row once and keeps it in force', async () => {
        expect(await store.configInForce()).toBeNull();

        const first = await store.ensureConfig(STARTING_POPULARITY_CONFIG);
        expect(first).toEqual(STARTING_POPULARITY_CONFIG);

        const other: PopularityConfig = {
          ...STARTING_POPULARITY_CONFIG,
          configId: 'another-start',
        };
        expect((await store.ensureConfig(other)).configId).toBe(
          STARTING_POPULARITY_CONFIG.configId,
        );
        expect(await store.configInForce()).toEqual(STARTING_POPULARITY_CONFIG);
      });

      it('puts one row in force when runs start together', async () => {
        const starts = Array.from({ length: 6 }, (_, index) => ({
          ...STARTING_POPULARITY_CONFIG,
          configId: `start-${String(index)}`,
        }));
        const inForce = await Promise.all(starts.map((one) => store.ensureConfig(one)));
        expect(new Set(inForce.map((one) => one.configId)).size).toBe(1);
        expect((await store.configInForce())?.configId).toBe(inForce[0]?.configId);
      });

      it('adopts a new row in place of the one in force, and never changes a row', async () => {
        await store.ensureConfig(STARTING_POPULARITY_CONFIG);
        const calibrated: PopularityConfig = {
          configId: 'calibrated-1',
          note: 'after a calibration',
          settings: { ...STARTING_POPULARITY_CONFIG.settings, prior: 0.2, k: 0.5 },
        };

        await store.adoptConfig(calibrated);

        expect(await store.configInForce()).toEqual(calibrated);
        await expect(store.adoptConfig({ ...calibrated, note: 'changed' })).rejects.toThrow();
        expect(await store.configInForce()).toEqual(calibrated);
      });
    });

    describe('the observations', () => {
      it('keeps what a Source observed in a period, in place of what it observed before', async () => {
        const [a = '', b = '', c = ''] = places;
        const batch = {
          cityId: given.cityId,
          sourceId: 'a-source',
          licence: 'open' as const,
          period: '2031-01-06',
          snapshotId: given.snapshotId,
        };

        await store.saveObservations({
          ...batch,
          observations: [
            observation(c, { found: false, value: null }),
            observation(a, { value: 52_000 }),
            observation(b, { match: 'name', matchScore: 0.5, record: 'en:A page#A listing' }),
          ],
        });
        expect(await store.observationsOf(given.cityId, 'a-source', 'open', '2031-01-06')).toEqual([
          observation(a, { value: 52_000 }),
          observation(b, { match: 'name', matchScore: 0.5, record: 'en:A page#A listing' }),
          observation(c, { found: false, value: null }),
        ]);

        await store.saveObservations({
          ...batch,
          snapshotId: null,
          observations: [observation(b, { value: 3 })],
        });
        expect(await store.observationsOf(given.cityId, 'a-source', 'open', '2031-01-06')).toEqual([
          observation(b, { value: 3 }),
        ]);
      });

      it('keeps the periods of a Source and the Sources apart', async () => {
        const [a = ''] = places;
        const save = (sourceId: string, period: string, value: number) =>
          store.saveObservations({
            cityId: given.cityId,
            sourceId,
            licence: 'open',
            period,
            snapshotId: null,
            observations: [observation(a, { value })],
          });
        await save('a-source', '2031-01-06', 1);
        await save('a-source', '2031-02-03', 2);
        await save('b-source', '2031-01-06', 3);

        const valueOf = async (sourceId: string, period: string) =>
          (await store.observationsOf(given.cityId, sourceId, 'open', period))[0]?.value;
        expect(await valueOf('a-source', '2031-01-06')).toBe(1);
        expect(await valueOf('a-source', '2031-02-03')).toBe(2);
        expect(await valueOf('b-source', '2031-01-06')).toBe(3);
        expect(
          await store.observationsOf('no-such-city', 'a-source', 'open', '2031-01-06'),
        ).toEqual([]);
      });

      it("keeps a restricted Source's observations apart, and removes them Source by Source", async () => {
        const [a = '', b = ''] = places;
        const save = (sourceId: string, licence: 'open' | 'restricted') =>
          store.saveObservations({
            cityId: given.cityId,
            sourceId,
            licence,
            period: '2031-01-06',
            snapshotId: null,
            observations: [observation(a), observation(b)],
          });
        await save('reviews', 'restricted');
        await save('other-reviews', 'restricted');
        await save('reviews', 'open');

        expect(
          await store.observationsOf(given.cityId, 'reviews', 'restricted', '2031-01-06'),
        ).toHaveLength(2);
        expect(await store.removeRestrictedSource('reviews')).toBe(2);

        expect(
          await store.observationsOf(given.cityId, 'reviews', 'restricted', '2031-01-06'),
        ).toEqual([]);
        expect(
          await store.observationsOf(given.cityId, 'other-reviews', 'restricted', '2031-01-06'),
        ).toHaveLength(2);
        expect(
          await store.observationsOf(given.cityId, 'reviews', 'open', '2031-01-06'),
        ).toHaveLength(2);
        expect(await store.removeRestrictedSource('reviews')).toBe(0);
      });
    });

    describe('the runs', () => {
      it('keeps a run with its Sources and the value of every Place, and answers the last one', async () => {
        const config = await store.ensureConfig(STARTING_POPULARITY_CONFIG);
        const [a = '', b = '', c = ''] = places;
        const earlier: PopularityRunRecord = {
          runId: nextRunId(),
          cityId: given.cityId,
          configId: config.configId,
          sources: [runSource('a-source')],
          restricted: false,
          startedAt: new Date('2031-01-06T03:00:00.000Z'),
          finishedAt: new Date('2031-01-06T03:00:01.250Z'),
        };
        const later: PopularityRunRecord = {
          ...earlier,
          runId: nextRunId(),
          sources: [
            runSource('a-source', {
              state: 'kept',
              failure: 'unavailable',
              snapshotId: given.snapshotId,
            }),
            runSource('reviews', { licence: 'restricted', state: 'off', period: null, found: 0 }),
          ],
          restricted: true,
          startedAt: new Date('2031-01-07T03:00:00.000Z'),
          finishedAt: new Date('2031-01-07T03:00:02.000Z'),
        };

        expect(await store.lastRun(given.cityId)).toBeNull();
        await store.saveRun(later, [
          composed(c, 2_500, false),
          composed(a, 10_000),
          composed(b, 4_321),
        ]);
        await store.saveRun(earlier, [composed(a, 1)]);

        expect(await store.lastRun(given.cityId)).toEqual(later);
        expect(await store.valuesOfRun(later.runId)).toEqual([
          { placeId: a, value: 10_000, known: true },
          { placeId: b, value: 4_321, known: true },
          { placeId: c, value: 2_500, known: false },
        ]);
        expect(await store.valuesOfRun(earlier.runId)).toEqual([
          { placeId: a, value: 1, known: true },
        ]);
        expect(await store.valuesOfRun(nextRunId())).toEqual([]);
        expect(await store.lastRun('no-such-city')).toBeNull();
      });

      it('refuses a run it holds already', async () => {
        const config = await store.ensureConfig(STARTING_POPULARITY_CONFIG);
        const run: PopularityRunRecord = {
          runId: nextRunId(),
          cityId: given.cityId,
          configId: config.configId,
          sources: [],
          restricted: false,
          startedAt: new Date('2031-01-06T03:00:00.000Z'),
          finishedAt: new Date('2031-01-06T03:00:01.000Z'),
        };
        await store.saveRun(run, []);
        await expect(store.saveRun(run, [])).rejects.toThrow();
      });
    });
  });
}
