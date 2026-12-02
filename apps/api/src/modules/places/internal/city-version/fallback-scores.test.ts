import { placeKinds, placeThemeScoreSchema, themeIds } from '@promenade/contracts';
import { describe, expect, it } from 'vitest';

import { currentFallbackRules, type FallbackRules, fallbackRules1 } from './fallback-rules.ts';
import { fallbackThemeScores, tagFlags, themeScoresOf } from './fallback-scores.ts';

const rules: FallbackRules = {
  id: 'rules-of-a-test',
  kinds: {
    tower: { themes: { views: 300, architecture: 200 } },
    tomb: { flags: ['cemeteryOrMemorial'] },
  },
  tags: [
    { key: 'height', themes: { views: 600 } },
    { key: 'style', values: ['gothic', 'baroque'], themes: { architecture: 900, history: 500 } },
    { key: 'style', values: ['plain'], themes: { architecture: 100 } },
    { key: 'serves', values: ['wine'], flags: ['alcohol'] },
    { key: 'faith', flags: ['religious'] },
  ],
};

describe('the fallback score of a Place on each theme (ADR-0015, point 1)', () => {
  it('comes from the kind alone when the Place has no tag', () => {
    expect(fallbackThemeScores(rules, 'tower', {})).toEqual([
      { themeId: 'architecture', score: 200 },
      { themeId: 'views', score: 300 },
    ]);
  });

  it('takes the highest score any rule that holds gives a theme', () => {
    expect(fallbackThemeScores(rules, 'tower', { height: '40', style: 'gothic' })).toEqual([
      { themeId: 'architecture', score: 900 },
      { themeId: 'history', score: 500 },
      { themeId: 'views', score: 600 },
    ]);
  });

  it('never lowers what the kind says: a tag with a lower score changes nothing', () => {
    expect(fallbackThemeScores(rules, 'tower', { style: 'plain' })).toEqual(
      fallbackThemeScores(rules, 'tower', {}),
    );
  });

  it('a rule for some values holds for those and no other', () => {
    expect(fallbackThemeScores(rules, 'other', { style: 'modern' })).toEqual([]);
    expect(fallbackThemeScores(rules, 'other', { style: 'baroque' })).toHaveLength(2);
  });

  it('a rule for a key holds for any value but "no"', () => {
    expect(fallbackThemeScores(rules, 'other', { height: 'yes' })).toEqual([
      { themeId: 'views', score: 600 },
    ]);
    expect(fallbackThemeScores(rules, 'other', { height: 'no' })).toEqual([]);
  });

  it('scores nothing for a kind and tags the table does not know', () => {
    expect(fallbackThemeScores(rules, 'a-kind-added-as-data', { anything: 'at all' })).toEqual([]);
  });

  it('reads a tag as data: a key that is a property of every object names nothing', () => {
    expect(
      fallbackThemeScores(rules, 'constructor', { toString: 'x', hasOwnProperty: 'y' }),
    ).toEqual([]);
    expect(tagFlags(rules, 'toString', { constructor: 'x' })).toEqual({
      alcohol: false,
      stairs: false,
      religious: false,
      cemeteryOrMemorial: false,
    });
  });

  it('does not depend on the order the tags were written in', () => {
    const one = fallbackThemeScores(rules, 'tower', { height: '40', style: 'gothic' });
    const other = fallbackThemeScores(rules, 'tower', { style: 'gothic', height: '40' });

    expect(other).toEqual(one);
  });

  it('refuses a table whose score is not a whole number of the scale', () => {
    const broken: FallbackRules = {
      id: 'broken',
      kinds: { tower: { themes: { views: 0.5 } } },
      tags: [],
    };

    expect(() => fallbackThemeScores(broken, 'tower', {})).toThrow(RangeError);
  });
});

describe('the scores a version holds for a Place', () => {
  it('are its own where it has one, and the fallback on every other theme', () => {
    expect(
      themeScoresOf(
        [
          { themeId: 'views', score: 100 },
          { themeId: 'art', score: 0 },
        ],
        [
          { themeId: 'art', score: 800 },
          { themeId: 'history', score: 400 },
          { themeId: 'views', score: 900 },
        ],
      ),
    ).toEqual([
      { themeId: 'art', score: 0 },
      { themeId: 'history', score: 400 },
      { themeId: 'views', score: 100 },
    ]);
  });
});

describe('the flags the kind and the tags of a Place raise', () => {
  it('are raised by the kind and by every rule that holds', () => {
    expect(tagFlags(rules, 'tomb', { serves: 'wine', faith: 'any' })).toEqual({
      alcohol: true,
      stairs: false,
      religious: true,
      cemeteryOrMemorial: true,
    });
  });

  it('are all down for a Place nothing is known of', () => {
    expect(tagFlags(rules, 'tower', {})).toEqual({
      alcohol: false,
      stairs: false,
      religious: false,
      cemeteryOrMemorial: false,
    });
  });
});

describe('the table versions are built with today', () => {
  it('is the first one, under its own name', () => {
    expect(currentFallbackRules).toBe(fallbackRules1);
    expect(fallbackRules1.id).toBe('fallback-themes-1');
  });

  it('speaks of every kind the base keeps', () => {
    expect(Object.keys(fallbackRules1.kinds).sort()).toEqual(
      placeKinds.map((kind) => kind.kindId).sort(),
    );
  });

  it('scores only themes of the list, each as a whole number of the scale', () => {
    const scored = [...Object.values(fallbackRules1.kinds), ...fallbackRules1.tags].flatMap(
      (rule) => Object.entries(rule.themes ?? {}),
    );

    expect(scored.length).toBeGreaterThan(0);
    for (const [themeId, score] of scored) {
      expect(themeIds).toContain(themeId);
      expect(placeThemeScoreSchema.safeParse({ themeId, score }).success).toBe(true);
    }
  });

  it('gives every kind that is a stop by itself at least one theme', () => {
    for (const kind of placeKinds) {
      if (kind.role !== 'stop' || kind.kindId === 'entertainment') continue;

      expect(fallbackThemeScores(fallbackRules1, kind.kindId, {}), kind.kindId).not.toEqual([]);
    }
  });

  it('is deterministic: the same kind and tags give the same scores, call after call', () => {
    const tags = { historic: 'castle', tourism: 'museum', museum: 'history' };
    const first = fallbackThemeScores(fallbackRules1, 'sight', tags);

    for (let run = 0; run < 10; run += 1) {
      expect(fallbackThemeScores(fallbackRules1, 'sight', tags)).toEqual(first);
    }
    expect(first).toEqual([
      { themeId: 'architecture', score: 700 },
      { themeId: 'history', score: 900 },
      { themeId: 'legends', score: 500 },
    ]);
  });

  it('raises the flag of the cemeteries and memorials for a plaque by its kind alone', () => {
    expect(tagFlags(fallbackRules1, 'memorial-plaque', {}).cemeteryOrMemorial).toBe(true);
  });

  it('tells a bar from a restaurant, a church from a town hall, a flight of steps from a street', () => {
    expect(tagFlags(fallbackRules1, 'venue', { amenity: 'bar' }).alcohol).toBe(true);
    expect(tagFlags(fallbackRules1, 'venue', { amenity: 'restaurant' }).alcohol).toBe(false);
    expect(tagFlags(fallbackRules1, 'sight', { amenity: 'place_of_worship' }).religious).toBe(true);
    expect(tagFlags(fallbackRules1, 'sight', { amenity: 'townhall' }).religious).toBe(false);
    expect(tagFlags(fallbackRules1, 'sight', { highway: 'steps' }).stairs).toBe(true);
    expect(tagFlags(fallbackRules1, 'sight', { highway: 'pedestrian' }).stairs).toBe(false);
  });
});
