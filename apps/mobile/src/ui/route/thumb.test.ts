// @vitest-environment jsdom
import { placeKinds } from '@promenade/contracts';
import { describe, expect, it } from 'vitest';

import { icons } from '../icons.generated';
import { kindIcon } from './Thumb';

describe('the sign of a kind of Place', () => {
  it('gives every kind of the base a sign of the set, and a broad kind the sign of what most of its Places are', () => {
    for (const { kindId } of placeKinds) {
      expect(icons, kindId).toHaveProperty(kindIcon(kindId));
    }
    expect(kindIcon('nature')).toBe('park');
    expect(kindIcon('venue')).toBe('cup');
    expect(kindIcon('memorial-plaque')).toBe('monument');
    expect(kindIcon('church')).toBe('church');
    expect(kindIcon('a-kind-of-no-sign')).toBe('building');
  });
});
