import type { StopReason } from '@promenade/contracts';
import { describe, expect, it } from 'vitest';

import { sharedTheme, type ShownStop } from './offered';

/** A stop led to the Route by these reasons. */
function stop(order: number, why: readonly StopReason[], type: ShownStop['type'] = 'place') {
  return {
    id: `stop-${String(order)}`,
    order,
    type,
    place: null,
    name: `Stop ${String(order)}`,
    lang: 'en',
    arriveAt: 0,
    visitSeconds: 600,
    why,
    warnings: [],
  } satisfies ShownStop;
}

const theme = (themeId: string) => [{ feature: 'theme', themeId }] as unknown as StopReason[];
const popular = [{ feature: 'popular' }] as unknown as StopReason[];

describe('the interest the stops of an option share', () => {
  it('is the theme that leads most stops, where more than one', () => {
    expect(
      sharedTheme([
        stop(1, theme('history')),
        stop(2, popular),
        stop(3, theme('history')),
        stop(4, theme('nature')),
        stop(5, theme('history')),
        stop(6, theme('nature')),
      ]),
    ).toEqual({ themeId: 'history', count: 3 });
  });

  it('is none where each theme leads one stop, or none does, and a Break counts for nothing', () => {
    expect(sharedTheme([stop(1, theme('history')), stop(2, theme('nature'))])).toBeNull();
    expect(sharedTheme([stop(1, popular), stop(2, popular)])).toBeNull();
    expect(sharedTheme([stop(1, theme('history')), stop(2, [], 'break')])).toBeNull();
  });
});
