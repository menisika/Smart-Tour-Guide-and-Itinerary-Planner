/**
 * Generated cases for the property tests of popularity: cities of invented
 * Places with observations of invented Sources, the same for the same seed.
 * A small generator of its own, so that the API needs no other dependency.
 */
import type { PopularitySettings, SourceSettings } from '../popularity-config.ts';
import type { CompositePlace, CompositeSource } from '../composite.ts';
import type { PopularityFamily, PopularityObservation } from '../popularity-source.ts';

/** A generator of numbers from a seed (mulberry32): the same seed, the same numbers. */
export class Generated {
  private state: number;

  constructor(seed: number) {
    this.state = seed >>> 0;
  }

  /** From 0 inclusive to 1 exclusive. */
  next(): number {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let t = this.state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** A whole number from `low` to `high`, both included. */
  int(low: number, high: number): number {
    return low + Math.floor(this.next() * (high - low + 1));
  }

  chance(probability: number): boolean {
    return this.next() < probability;
  }

  pick<Item>(items: readonly Item[]): Item {
    const item = items[this.int(0, items.length - 1)];
    if (item === undefined) throw new Error('Nothing to pick from.');
    return item;
  }

  /** The items in an order of the generator's choosing. */
  shuffled<Item>(items: readonly Item[]): Item[] {
    const copy = [...items];
    for (let index = copy.length - 1; index > 0; index -= 1) {
      const other = this.int(0, index);
      const held = copy[index] as Item;
      copy[index] = copy[other] as Item;
      copy[other] = held;
    }
    return copy;
  }
}

const KINDS = ['kind-a', 'kind-b', 'kind-c'];
const AREAS = ['area-1', 'area-2'];

/** One generated case: a city, its Sources and a configuration. */
export interface GeneratedCase {
  readonly places: readonly CompositePlace[];
  readonly sources: readonly CompositeSource[];
  readonly settings: PopularitySettings;
}

function sourceSettings(generated: Generated, family: PopularityFamily): SourceSettings {
  return {
    on: true,
    weight: family === 'attention' ? generated.int(1, 4) / 2 : 0,
    covers: generated.chance(0.5)
      ? {
          kinds: generated.chance(0.5) ? null : [generated.pick(KINDS)],
          areas: generated.chance(0.5) ? null : [generated.pick(AREAS)],
        }
      : null,
    markers:
      family === 'significance'
        ? [
            { atLeast: 3, value: generated.int(60, 100) / 100 },
            { atLeast: 2, value: generated.int(30, 60) / 100 },
            { atLeast: 1, value: generated.int(5, 30) / 100 },
          ]
        : [],
    options: {},
  };
}

/** A city of up to forty Places with up to three attention and three significance Sources. */
export function generatedCase(generated: Generated): GeneratedCase {
  const places: CompositePlace[] = [];
  const count = generated.int(1, 40);
  for (let index = 1; index <= count; index += 1) {
    places.push({
      placeId: String(index),
      kindId: generated.pick(KINDS),
      areaIds: AREAS.filter(() => generated.chance(0.5)),
    });
  }

  const sources: CompositeSource[] = [];
  const settings: Record<string, SourceSettings> = {};
  const attentionSources = generated.int(1, 3);
  const significanceSources = generated.int(0, 3);
  const families: PopularityFamily[] = [
    ...Array.from({ length: attentionSources }, (): PopularityFamily => 'attention'),
    ...Array.from({ length: significanceSources }, (): PopularityFamily => 'significance'),
  ];
  families.forEach((family, index) => {
    const sourceId = `${family}-${index}`;
    settings[sourceId] = sourceSettings(generated, family);
    const observations: PopularityObservation[] = [];
    for (const place of places) {
      if (!generated.chance(0.6)) continue;
      const found = family === 'significance' || generated.chance(0.8);
      observations.push({
        placeId: place.placeId,
        found,
        value: found
          ? family === 'attention'
            ? generated.int(0, 50) * generated.int(1, 1000)
            : generated.int(0, 3)
          : null,
        record: null,
        match: 'link',
        matchScore: null,
      });
    }
    sources.push({ sourceId, family, observations });
  });

  return {
    places,
    sources,
    settings: {
      formatVersion: 1,
      sources: settings,
      kindGroups: generated.chance(0.5) ? { 'kind-a': 'group-ab', 'kind-b': 'group-ab' } : {},
      prior: generated.int(0, 30) / 100,
      k: generated.int(0, 8) / 4,
      s: generated.int(0, 100) / 100,
    },
  };
}
