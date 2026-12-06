import { describe, expect, it } from 'vitest';

import type { MapPosition } from './map-view.types';
import {
  arrange,
  clearWords,
  EDGE_CLEARANCE,
  LEAST_TARGET,
  nameSide,
  onScreen,
  squaresAround,
} from './spread';

/** The target of a control on the web and on an iPhone, in points. */
const TARGET = 44;
/** A zoom at which a street fills the screen. */
const ZOOM = 16;

/** A point so many metres east and north of a corner of an invented town, near the equator. */
const metres = (east: number, north: number): MapPosition => [
  2.004 + east / 111_320,
  1.003 + north / 110_574,
];

/** Where the marks stand on the screen once they are arranged, in points. */
function standing(positions: readonly MapPosition[], zoom = ZOOM) {
  const placed = arrange(positions, zoom, TARGET);
  return positions.map((position, index) => {
    const at = onScreen(position, zoom);
    const mark = placed[index];
    if (mark === undefined) throw new Error('A mark was left out.');
    return { x: at.x + mark.offset[0], y: at.y + mark.offset[1], side: mark.side };
  });
}

/** Whether two square targets, each centred on its mark, share any ground. */
const overlap = (a: { x: number; y: number; side: number }, b: typeof a) =>
  Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)) < (a.side + b.side) / 2 - 0.01;

describe('a point of the map on the screen', () => {
  it('lies east to the right and north upwards, twice as far at the next zoom', () => {
    const here = onScreen(metres(0, 0), ZOOM);
    const east = onScreen(metres(100, 0), ZOOM);
    const north = onScreen(metres(0, 100), ZOOM);

    expect(east.x).toBeGreaterThan(here.x);
    expect(east.y).toBeCloseTo(here.y, 6);
    expect(north.y).toBeLessThan(here.y);
    const closer = onScreen(metres(100, 0), ZOOM + 1).x - onScreen(metres(0, 0), ZOOM + 1).x;
    expect(closer).toBeCloseTo(2 * (east.x - here.x), 6);
  });
});

describe('marks that would overlap', () => {
  it('leaves marks with room between them where they are, each as large as any control', () => {
    const placed = arrange([metres(0, 0), metres(300, 0), metres(0, 300)], ZOOM, TARGET);

    expect(placed).toEqual([
      { offset: [0, 0], side: TARGET },
      { offset: [0, 0], side: TARGET },
      { offset: [0, 0], side: TARGET },
    ]);
  });

  it('moves two stops a few metres apart away from each other, equally, along the line between them', () => {
    const [first, second] = arrange([metres(0, 0), metres(4, 0)], ZOOM, TARGET);
    if (first === undefined || second === undefined) throw new Error('A mark was left out.');

    expect(first.offset[0]).toBeLessThan(0);
    expect(second.offset[0]).toBeCloseTo(-first.offset[0], 6);
    expect(first.offset[1]).toBeCloseTo(0, 6);
    expect(second.offset[1]).toBeCloseTo(0, 6);
  });

  it.each([
    ['side by side', [metres(0, 0), metres(4, 0)]],
    ['on a diagonal', [metres(0, 0), metres(3, 3)]],
    ['at one point', [metres(0, 0), metres(0, 0)]],
    ['three at one door', [metres(0, 0), metres(0, 0), metres(1, 0)]],
    ['a row of five', [0, 3, 6, 9, 12].map((east) => metres(east, east / 3))],
    ['a cluster beside a lone stop', [metres(0, 0), metres(2, 1), metres(1, 3), metres(400, 0)]],
  ] as const)('gives every mark a target of its own, none smaller than 24 points: %s', (_, at) => {
    const marks = standing(at);

    for (const mark of marks) {
      expect(mark.side).toBeGreaterThanOrEqual(LEAST_TARGET);
      expect(mark.side).toBeLessThanOrEqual(TARGET);
    }
    for (const [index, mark] of marks.entries()) {
      for (const other of marks.slice(index + 1)) {
        expect(overlap(mark, other), JSON.stringify([mark, other])).toBe(false);
      }
    }
  });

  it('keeps a start or a finish on its point and moves the stop beside it the whole way', () => {
    const [stop, start] = arrange([metres(0, 0), metres(4, 0)], ZOOM, TARGET, [false, true]);
    if (stop === undefined || start === undefined) throw new Error('A mark was left out.');
    const [freeStop] = arrange([metres(0, 0), metres(4, 0)], ZOOM, TARGET);
    if (freeStop === undefined) throw new Error('A mark was left out.');

    expect(start.offset).toEqual([0, 0]);
    expect(stop.offset[0]).toBeCloseTo(2 * freeStop.offset[0], 0);
    const stopAt = onScreen(metres(0, 0), ZOOM).x + stop.offset[0];
    expect(onScreen(metres(4, 0), ZOOM).x - stopAt).toBeGreaterThanOrEqual(
      LEAST_TARGET * Math.SQRT2,
    );
  });

  it('leaves two fixed marks where they are, however close', () => {
    const placed = arrange([metres(0, 0), metres(1, 0)], ZOOM, TARGET, [true, true]);

    expect(placed.map((mark) => mark.offset)).toEqual([
      [0, 0],
      [0, 0],
    ]);
  });

  it('keeps a mark as large as the room around it allows', () => {
    const [near, , far] = standing([metres(0, 0), metres(4, 0), metres(400, 0)]);

    expect(near?.side).toBe(LEAST_TARGET);
    expect(far?.side).toBe(TARGET);
  });

  it('lets them back to their places as the map comes closer', () => {
    const at = [metres(0, 0), metres(12, 0)];

    expect(arrange(at, 14, TARGET).every((mark) => mark.offset[0] !== 0)).toBe(true);
    expect(arrange(at, 19, TARGET)).toEqual([
      { offset: [0, 0], side: TARGET },
      { offset: [0, 0], side: TARGET },
    ]);
  });

  it('moves nothing while the zoom of the map is not known, and nothing when there is one mark or none', () => {
    expect(arrange([metres(0, 0), metres(1, 0)], null, TARGET)).toEqual([
      { offset: [0, 0], side: TARGET },
      { offset: [0, 0], side: TARGET },
    ]);
    expect(arrange([metres(0, 0)], ZOOM, TARGET)).toEqual([{ offset: [0, 0], side: TARGET }]);
    expect(arrange([], ZOOM, TARGET)).toEqual([]);
  });

  it('arranges the same marks the same way every time', () => {
    const at = [metres(0, 0), metres(0, 0), metres(2, 1), metres(1, 3)];

    expect(arrange(at, ZOOM, TARGET)).toEqual(arrange(at, ZOOM, TARGET));
  });
});

describe('the side of the name of a start or a finish', () => {
  const name = { gap: 14, width: 100, height: 20 };

  it('is the right where nothing stands there', () => {
    expect(nameSide([], name)).toBe('right');
    expect(nameSide([{ x: -60, y: 0, half: 12 }], name)).toBe('right');
  });

  it('is the left where a stop stands under the name on the right and the left is clear', () => {
    expect(nameSide([{ x: 50, y: 4, half: 12 }], name)).toBe('left');
  });

  it('goes above the sign where stops stand on both sides of it, and below where one stands above too', () => {
    const flanked = [
      { x: 50, y: 0, half: 12 },
      { x: -50, y: 0, half: 12 },
    ];
    expect(nameSide(flanked, name)).toBe('above');
    expect(nameSide([...flanked, { x: 0, y: -30, half: 12 }], name)).toBe('below');
  });

  it('is not written where a stop stands under it on every side: the sign stands alone', () => {
    expect(
      nameSide(
        [
          { x: 50, y: 0, half: 12 },
          { x: -50, y: 0, half: 12 },
          { x: 0, y: -30, half: 12 },
          { x: 0, y: 30, half: 12 },
        ],
        name,
      ),
    ).toBe('none');
  });

  it('keeps inside the part of the map in sight: no edge cuts the name and no control covers it', () => {
    const wide = { top: 200, right: 200, bottom: 200, left: 200 };
    // Near the right edge the name goes left, past the control at the left it goes right.
    expect(nameSide([], name, { ...wide, right: 60 })).toBe('left');
    expect(nameSide([{ x: 50, y: 0, half: 12 }], name, { ...wide, left: 60 })).toBe('above');
    // Under the top edge as well: below.
    expect(nameSide([{ x: 50, y: 0, half: 12 }], name, { ...wide, left: 60, top: 20 })).toBe(
      'below',
    );
    // A name that would end on the edge reads as cut: it keeps a little way from it.
    expect(nameSide([], name, { ...wide, right: 114 })).toBe('left');
    expect(nameSide([], name, { ...wide, right: 114 + EDGE_CLEARANCE })).toBe('right');
    // A sign in a corner with no room anywhere stands alone.
    expect(nameSide([], name, { top: 10, right: 10, bottom: 10, left: 10 })).toBe('none');
  });

  it('is not moved by a stop above or below the line of the name', () => {
    expect(nameSide([{ x: 50, y: 40, half: 12 }], name)).toBe('right');
  });
});

describe('the squares of the stops around a point', () => {
  it('stand where the stops are drawn, moved by their offsets, in points from the point', () => {
    const center: MapPosition = [2, 1];
    const [square] = squaresAround(
      center,
      [{ position: [2, 1], arranged: { offset: [30, -4], side: 44 } }],
      15,
    );
    expect(square).toEqual({ x: 30, y: -4, half: 22 });
  });

  it('are none while the zoom is not known', () => {
    expect(squaresAround([2, 1], [{ position: [2, 1], arranged: undefined }], null)).toEqual([]);
  });
});

describe('the words written on a line', () => {
  const word = (x: number, y: number) => ({ x, y, halfWidth: 20, halfHeight: 8 });
  const mark = (x: number, y: number) => ({ x, y, halfWidth: 12, halfHeight: 12 });

  it('are kept where they stand clear of every mark and of one another', () => {
    expect(clearWords([word(0, 0), word(100, 0)], [mark(0, 40)])).toEqual([true, true]);
  });

  it('leave out a word a mark stands on, and the later of two words on one another', () => {
    expect(clearWords([word(0, 0), word(100, 0), word(110, 6)], [mark(25, 5)])).toEqual([
      false,
      true,
      false,
    ]);
  });

  it('keep a word that only touches a mark', () => {
    expect(clearWords([word(0, 0)], [mark(32, 0)])).toEqual([true]);
  });
});
