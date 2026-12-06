import { dealbreakers, themeIds } from '@promenade/contracts';
import { describe, expect, it } from 'vitest';

import { icons } from '../ui/icons.generated';
import { dealbreakerSigns, themeSigns } from './signs';

describe('the signs of the Interests and the Dealbreakers', () => {
  it('give every theme of the list a sign of the set, each a different one', () => {
    const signs = themeIds.map((themeId) => themeSigns[themeId]);
    for (const sign of signs) expect(Object.keys(icons)).toContain(sign);
    expect(new Set(signs).size).toBe(themeIds.length);
  });

  it('give every Dealbreaker a sign of the set, each a different one', () => {
    const signs = dealbreakers.map((dealbreaker) => dealbreakerSigns[dealbreaker]);
    for (const sign of signs) expect(Object.keys(icons)).toContain(sign);
    expect(new Set(signs).size).toBe(dealbreakers.length);
  });

  it('sign what a theme and the Dealbreaker that rules it out share alike', () => {
    expect(dealbreakerSigns['no-alcohol']).toBe(themeSigns.nightlife);
    expect(dealbreakerSigns['no-religious']).toBe(themeSigns.religion);
  });
});
