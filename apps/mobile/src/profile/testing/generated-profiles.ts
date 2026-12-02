import {
  dealbreakers,
  paces,
  themeIds,
  type Dealbreaker,
  type ThemeId,
} from '@promenade/contracts';

import type { Profile } from '../profile.types';

/**
 * A source of numbers that gives the same numbers for the same seed
 * (mulberry32), so that a failing Profile can be found again.
 */
function numbers(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

/** Every set of Dealbreakers there is: two to the power of their number. */
export function everySetOfDealbreakers(): Dealbreaker[][] {
  const sets: Dealbreaker[][] = [];
  for (let mask = 0; mask < 1 << dealbreakers.length; mask += 1) {
    sets.push(dealbreakers.filter((_, index) => (mask & (1 << index)) !== 0));
  }
  return sets;
}

/**
 * Profiles for a property test: `perSet` of them for every set of
 * Dealbreakers, each with themes liked, disliked or left neutral at random, a
 * pace and a language of Stories. The Dealbreakers stand in an order of
 * their own and now and then twice, as a careless caller might hand them.
 */
export function generatedProfiles(perSet: number, seed: number): Profile[] {
  const next = numbers(seed);
  const pick = <Item>(items: readonly Item[]): Item => {
    const item = items[Math.floor(next() * items.length)];
    if (item === undefined) throw new Error('Nothing to pick from.');
    return item;
  };

  const profiles: Profile[] = [];
  for (const set of everySetOfDealbreakers()) {
    for (let count = 0; count < perSet; count += 1) {
      const interests: Partial<Record<ThemeId, 'like' | 'dislike'>> = {};
      for (const themeId of themeIds) {
        const taste = pick(['like', 'dislike', 'neutral', 'neutral'] as const);
        if (taste !== 'neutral') interests[themeId] = taste;
      }
      const shuffled = [...set].sort(() => next() - next());
      const first = shuffled[0];
      const twice = first !== undefined && next() < 0.2 ? [...shuffled, first] : shuffled;
      profiles.push({
        interests,
        dealbreakers: twice,
        pace: pick(paces),
        storyLanguage: pick([null, 'ru', 'en', 'be-tarask']),
      });
    }
  }
  return profiles;
}
