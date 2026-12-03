import { describe, expect, it } from 'vitest';

import {
  type CompositePlace,
  type CompositeSource,
  composePopularity,
  POPULARITY_SCALE,
} from './composite.ts';
import {
  type PopularitySettings,
  popularitySettingsSchema,
  STARTING_POPULARITY_CONFIG,
} from './popularity-config.ts';
import type { PopularityObservation } from './popularity-source.ts';
import { Generated, generatedCase, type GeneratedCase } from './testing/generated.ts';

const CASES = 400;

function found(placeId: string, value: number): PopularityObservation {
  return { placeId, found: true, value, record: null, match: 'link', matchScore: null };
}

function notFound(placeId: string): PopularityObservation {
  return { placeId, found: false, value: null, record: null, match: 'link', matchScore: null };
}

function valuesOf(input: GeneratedCase): Map<string, number> {
  return new Map(composePopularity(input).map((one) => [one.placeId, one.value]));
}

/** Each generated case, with its number for the message of a failure. */
function eachCase(seed: number, check: (input: GeneratedCase, generated: Generated) => void) {
  const generated = new Generated(seed);
  for (let index = 0; index < CASES; index += 1) {
    const input = generatedCase(generated);
    try {
      check(input, generated);
    } catch (error) {
      throw new Error(
        `case ${index} of seed ${seed}: ${error instanceof Error ? error.message : String(error)}`,
        {
          cause: error,
        },
      );
    }
  }
}

const settings = (overrides: Partial<PopularitySettings> = {}): PopularitySettings =>
  popularitySettingsSchema.parse({
    formatVersion: 1,
    prior: 0.1,
    k: 0.25,
    s: 0.75,
    kindGroups: {},
    sources: {
      views: { on: true, weight: 1, covers: null, markers: [], options: {} },
      listed: {
        on: true,
        weight: 0,
        covers: null,
        markers: [
          { atLeast: 2, value: 0.8 },
          { atLeast: 1, value: 0.4 },
        ],
        options: {},
      },
    },
    ...overrides,
  });

const sight = (placeId: string): CompositePlace => ({ placeId, kindId: 'sight', areaIds: [] });

describe('the composite of popularity (ADR-0015, point 7)', () => {
  it('gives a Place no Source knows the prior', () => {
    const [value] = composePopularity({ places: [sight('1')], sources: [], settings: settings() });
    expect(value).toMatchObject({
      placeId: '1',
      value: 1000,
      attention: 0.1,
      significance: 0,
      parts: [],
    });
  });

  it('makes a count a percentile among the Places of the same kind group', () => {
    const places = [
      sight('1'),
      sight('2'),
      sight('3'),
      { placeId: '4', kindId: 'venue', areaIds: [] },
    ];
    const views: CompositeSource = {
      sourceId: 'views',
      family: 'attention',
      observations: [found('1', 10), found('2', 20), found('3', 20), found('4', 1)],
    };
    const composed = composePopularity({ places, sources: [views], settings: settings() });
    const percentiles = composed.map((one) => one.parts[0]?.percentile);
    // Among the three sights: 10 is below both others; the two 20s share the top.
    expect(percentiles).toEqual([1 / 6, 4 / 6, 4 / 6, 0.5]);

    const grouped = composePopularity({
      places,
      sources: [views],
      settings: settings({ kindGroups: { sight: 'all', venue: 'all' } }),
    });
    // In one group the venue's single view is the lowest of four.
    expect(grouped.map((one) => one.parts[0]?.percentile)).toEqual([3 / 8, 6 / 8, 6 / 8, 1 / 8]);
  });

  it('draws attention towards the prior and joins significance so that neither lowers', () => {
    const [value] = composePopularity({
      places: [sight('1'), sight('2')],
      sources: [
        { sourceId: 'views', family: 'attention', observations: [found('1', 5), found('2', 9)] },
        { sourceId: 'listed', family: 'significance', observations: [found('2', 2)] },
      ],
      settings: settings(),
    }).slice(1);
    // Attention: (1 × 0.75 + 0.25 × 0.1) / 1.25 = 0.62; significance 0.8, times s = 0.6.
    expect(value?.attention).toBeCloseTo(0.62, 10);
    expect(value?.significance).toBe(0.8);
    expect(value?.value).toBe(Math.round((1 - (1 - 0.62) * (1 - 0.6)) * POPULARITY_SCALE));
  });

  it('with the starting values, the strongest marker alone stays under the top of attention', () => {
    const starting = STARTING_POPULARITY_CONFIG.settings;
    const top = 1;
    const attentionAtTop = (top + starting.k * starting.prior) / (1 + starting.k);
    const strongestMarker = Math.max(
      ...Object.values(starting.sources).flatMap((source) => [
        ...source.markers.map((one) => one.value),
        source.percentileScale ?? 0,
      ]),
    );
    const markerAlone = 1 - (1 - starting.prior) * (1 - starting.s * strongestMarker);
    expect(markerAlone).toBeLessThan(attentionAtTop);
    expect(popularitySettingsSchema.parse(starting)).toEqual(starting);
  });

  it('with the starting values, gives the examples the owner approved on 3 December 2026', () => {
    // Twenty-five sights found in QRank, so that the percentiles come out as the examples state.
    const counts: [string, number][] = [
      ['cathedral', 1000],
      ['above-the-park', 950],
      ['park', 900],
      ['monument', 5],
      ['twin-of-the-monument', 5],
      ...[1, 2, 3, 4].map((count): [string, number] => [`low-${count}`, count]),
      ...Array.from({ length: 16 }, (_, index): [string, number] => [
        `middle-${index}`,
        10 + index,
      ]),
    ];
    const places = [
      ...counts.map(([placeId]) => sight(placeId)),
      sight('nowhere'),
      sight('item-without-a-row'),
    ];
    const sources: CompositeSource[] = [
      {
        sourceId: 'qrank',
        family: 'attention',
        observations: [
          ...counts.map(([placeId, count]) => found(placeId, count)),
          notFound('item-without-a-row'),
        ],
      },
      // The world list for the cathedral, the international category for the monument.
      {
        sourceId: 'wikidata-heritage',
        family: 'significance',
        observations: [found('cathedral', 5), found('monument', 4)],
      },
    ];

    const values = new Map(
      composePopularity({ places, sources, settings: STARTING_POPULARITY_CONFIG.settings }).map(
        (one) => [one.placeId, one.value],
      ),
    );

    expect(values.get('cathedral')).toBe(9336);
    expect(values.get('park')).toBe(7700);
    expect(values.get('monument')).toBe(6840);
    expect(values.get('nowhere')).toBe(2500);
    expect(values.get('item-without-a-row')).toBe(500);
  });

  it('reads a significance Source with a scale as the percentile of its count, and a count of 0 as nothing', () => {
    const places = ['1', '2', '3', '4', '5'].map(sight);
    const languages: CompositeSource = {
      sourceId: 'languages',
      family: 'significance',
      observations: [found('1', 0), found('2', 1), found('3', 1), found('4', 10)],
    };
    const scaled = settings({
      sources: {
        languages: {
          on: true,
          weight: 0,
          covers: null,
          markers: [],
          percentileScale: 0.8,
          options: {},
        },
      },
    });

    const values = composePopularity({ places, sources: [languages], settings: scaled });
    const byPlace = new Map(values.map((one) => [one.placeId, one]));

    // Among the three counts above 0: the two equal ones at a third, the highest at five sixths.
    expect(byPlace.get('1')?.significance).toBe(0);
    expect(byPlace.get('2')?.significance).toBeCloseTo((1 / 3) * 0.8, 12);
    expect(byPlace.get('3')?.significance).toBeCloseTo((1 / 3) * 0.8, 12);
    expect(byPlace.get('4')?.significance).toBeCloseTo((5 / 6) * 0.8, 12);
    expect(byPlace.get('5')?.significance).toBe(0);
    expect(byPlace.get('4')?.parts).toEqual([
      {
        sourceId: 'languages',
        family: 'significance',
        found: true,
        counted: true,
        percentile: 5 / 6,
        weight: null,
        level: 10,
        marker: (5 / 6) * 0.8,
      },
    ]);
  });

  describe('property: the same observations under the same configuration give the same values (NFR-2)', () => {
    it('whatever order the Places, the Sources and the observations come in', () => {
      eachCase(20261203, (input, generated) => {
        const again = composePopularity(input);
        const shuffled = composePopularity({
          places: generated.shuffled(input.places),
          sources: generated.shuffled(input.sources).map((source) => ({
            ...source,
            observations: generated.shuffled(source.observations),
          })),
          settings: input.settings,
        });
        expect(again).toEqual(composePopularity(input));
        expect(shuffled).toEqual(again);
      });
    });
  });

  describe('property: an added observation never lowers a value', () => {
    it('a marker added to a Place, or raised, lowers no value of the city', () => {
      eachCase(7, (input, generated) => {
        const markers = input.sources.filter((source) => source.family === 'significance');
        if (markers.length === 0) return;
        const before = valuesOf(input);
        const source = generated.pick(markers);
        const place = generated.pick(input.places);
        const known = source.observations.find((one) => one.placeId === place.placeId);
        const level = Math.max(known?.value ?? 0, generated.int(0, 3));
        const after = valuesOf({
          ...input,
          sources: input.sources.map((one) =>
            one === source
              ? {
                  ...one,
                  observations: [
                    ...one.observations.filter((other) => other.placeId !== place.placeId),
                    found(place.placeId, level),
                  ],
                }
              : one,
          ),
        });
        for (const [placeId, value] of before) {
          expect(after.get(placeId)).toBeGreaterThanOrEqual(value);
        }
      });
    });

    it('a higher count of a Place in a Source never lowers its value', () => {
      eachCase(11, (input, generated) => {
        const attention = input.sources.filter((source) =>
          source.observations.some((one) => one.found && source.family === 'attention'),
        );
        if (attention.length === 0) return;
        const source = generated.pick(attention);
        const observation = generated.pick(source.observations.filter((one) => one.found));
        const before = valuesOf(input).get(observation.placeId) ?? 0;
        const raised = found(
          observation.placeId,
          (observation.value ?? 0) + generated.int(1, 5000),
        );
        const after = valuesOf({
          ...input,
          sources: input.sources.map((one) =>
            one === source
              ? {
                  ...one,
                  observations: one.observations.map((other) =>
                    other === observation ? raised : other,
                  ),
                }
              : one,
          ),
        });
        expect(after.get(observation.placeId)).toBeGreaterThanOrEqual(before);
      });
    });

    it('neither family lowers a Place: the value is at least what either gives alone', () => {
      eachCase(13, (input) => {
        for (const one of composePopularity(input)) {
          // The integer is rounded: half a unit, and the error of a float, below the exact value.
          const half = 0.5 + 1e-9;
          expect(one.value + half).toBeGreaterThanOrEqual(one.attention * POPULARITY_SCALE);
          expect(one.value + half).toBeGreaterThanOrEqual(
            input.settings.s * one.significance * POPULARITY_SCALE,
          );
          expect(one.value).toBeGreaterThanOrEqual(0);
          expect(one.value).toBeLessThanOrEqual(POPULARITY_SCALE);
          expect(Number.isInteger(one.value)).toBe(true);
        }
      });
    });
  });

  describe('property: a Place a Source does not know and a Place it lacks within its coverage are told apart', () => {
    it('lacking counts as the least popular inside the coverage and as unknown outside it', () => {
      eachCase(17, (input, generated) => {
        const attention = input.sources.filter((source) => source.family === 'attention');
        const source = generated.pick(attention);
        const place = generated.pick(input.places);
        const withObservation = (observation: PopularityObservation | null) => ({
          ...input,
          sources: input.sources.map((one) =>
            one === source
              ? {
                  ...one,
                  observations: [
                    ...one.observations.filter((other) => other.placeId !== place.placeId),
                    ...(observation === null ? [] : [observation]),
                  ],
                }
              : one,
          ),
        });
        const coveredBy = (covered: boolean) => ({
          ...input.settings,
          sources: {
            ...input.settings.sources,
            [source.sourceId]: {
              ...(input.settings.sources[source.sourceId] ?? {
                on: true,
                weight: 1,
                markers: [],
                options: {},
              }),
              weight: 1,
              covers: covered ? { kinds: [place.kindId], areas: null } : { kinds: [], areas: null },
            },
          },
        });

        for (const covered of [true, false]) {
          const unknown = composePopularity({
            ...withObservation(null),
            settings: coveredBy(covered),
          });
          const lacking = composePopularity({
            ...withObservation(notFound(place.placeId)),
            settings: coveredBy(covered),
          });
          const unknownValue = unknown.find((one) => one.placeId === place.placeId);
          const lackingValue = lacking.find((one) => one.placeId === place.placeId);
          const part = lackingValue?.parts.find((one) => one.sourceId === source.sourceId);

          expect(unknownValue?.parts.some((one) => one.sourceId === source.sourceId)).toBe(false);
          expect(part).toMatchObject({ found: false, counted: covered, percentile: 0, weight: 1 });
          if (covered) {
            expect(lackingValue?.attention).toBeLessThanOrEqual(
              (unknownValue?.attention ?? 0) + 1e-12,
            );
            expect(lackingValue?.value).toBeLessThanOrEqual(unknownValue?.value ?? 0);
          } else {
            expect(lackingValue?.value).toBe(unknownValue?.value);
            expect(lackingValue?.attention).toBe(unknownValue?.attention);
          }
        }
      });
    });

    it('a Place lacking where it is covered is below one that is unknown, all else equal', () => {
      const places = [sight('1'), sight('2'), sight('3')];
      const views: CompositeSource = {
        sourceId: 'views',
        family: 'attention',
        observations: [found('1', 40), notFound('2')],
      };
      const covered = settings({
        sources: {
          views: {
            on: true,
            weight: 1,
            covers: { kinds: ['sight'], areas: null },
            markers: [],
            options: {},
          },
        },
      });
      const [first, lacking, unknown] = composePopularity({
        places,
        sources: [views],
        settings: covered,
      });
      expect(lacking?.attention).toBeCloseTo((0 + 0.25 * 0.1) / 1.25, 12);
      expect(unknown?.attention).toBe(0.1);
      expect((lacking?.value ?? 0) < (unknown?.value ?? 0)).toBe(true);
      expect((unknown?.value ?? 0) < (first?.value ?? 0)).toBe(true);
    });
  });
});
