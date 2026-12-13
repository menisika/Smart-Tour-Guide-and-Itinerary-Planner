import { describe, expect, it } from 'vitest';

import { coveredBy, frame, roomAround, sameBounds, wholeInSight } from './camera';
import type { MapRoute } from './map-view.types';
import {
  halfway,
  hiddenWords,
  routeCollection,
  stopMarks,
  terminusMarks,
  wordKey,
} from './route-data';

const chosen: MapRoute = {
  id: 'first',
  emphasis: 'chosen',
  legLines: [
    [
      [2.001, 1.001],
      [2.002, 1.001],
      [2.002, 1.002],
    ],
    [
      [2.002, 1.002],
      [2.004, 1.003],
    ],
  ],
  stops: [
    { id: 'gate', order: 1, position: [2.002, 1.002], kind: 'place', label: 'The Gate' },
    { id: 'tea', order: 2, position: [2.004, 1.003], kind: 'break', label: 'Tea Room' },
  ],
};
const other: MapRoute = {
  id: 'second',
  emphasis: 'other',
  legLines: [
    [
      [2.001, 1.001],
      [2.003, 1.004],
    ],
  ],
  stops: [{ id: 'mill', order: 1, position: [2.003, 1.004], kind: 'place', label: 'The Mill' }],
};

const partsOf = (collection: ReturnType<typeof routeCollection>) =>
  collection.features.map((feature) => feature.properties.part);

describe('the edge of a city as the data of the map', () => {
  // A square turning counter-clockwise, and one turning clockwise.
  const counter: [number, number][] = [
    [2, 1],
    [2.01, 1],
    [2.01, 1.01],
    [2, 1.01],
    [2, 1],
  ];
  const clockwise = [...counter].reverse();

  it('dims the world outside the city and draws its edge, under the Routes', () => {
    const { features } = routeCollection({ routes: [chosen], area: [[counter]] });
    expect(features.map((feature) => feature.properties.part).slice(0, 2)).toEqual([
      'outside',
      'edge',
    ]);
    const outside = features[0]?.geometry;
    expect(outside?.type).toBe('Polygon');
    // The city is a hole in the world: it turns against it, whichever way its boundary was written.
    for (const ring of [counter, clockwise]) {
      const hole = routeCollection({ area: [[ring]] }).features[0]?.geometry;
      expect(hole?.type === 'Polygon' ? hole.coordinates[1] : null).toEqual(clockwise);
    }
  });

  it('draws nothing of the kind without a city', () => {
    expect(partsOf(routeCollection({ routes: [chosen], area: null }))).not.toContain('outside');
    expect(routeCollection({ area: [] }).features).toEqual([]);
  });
});

describe('a Route as the data of the map (RTE-19)', () => {
  it('draws the walking line of every leg, in the order of the legs', () => {
    const { features } = routeCollection({ routes: [chosen] });

    expect(features.map((feature) => feature.geometry)).toEqual([
      {
        type: 'LineString',
        coordinates: [
          [2.001, 1.001],
          [2.002, 1.001],
          [2.002, 1.002],
        ],
      },
      {
        type: 'LineString',
        coordinates: [
          [2.002, 1.002],
          [2.004, 1.003],
        ],
      },
    ]);
    expect(features.every((feature) => feature.properties.route === 'first')).toBe(true);
  });

  it('draws the Route being looked at in full and over an option offered beside it', () => {
    // Whatever order a screen gives them in.
    expect(partsOf(routeCollection({ routes: [chosen, other] }))).toEqual([
      'other',
      'ahead',
      'ahead',
    ]);
    expect(partsOf(routeCollection({ routes: [other, chosen] }))).toEqual([
      'other',
      'ahead',
      'ahead',
    ]);
  });

  it('leaves out a leg that has no line', () => {
    const withGap: MapRoute = { ...chosen, legLines: [[], [[2.002, 1.002]], ...chosen.legLines] };

    expect(routeCollection({ routes: [withGap] }).features).toHaveLength(2);
  });

  it('writes the walking time of each leg halfway along it, for the Route being looked at only', () => {
    const labelled: MapRoute = {
      ...chosen,
      legLabels: chosen.legLines.map((_, index) => `${index + 1} min`),
    };
    const marks = routeCollection({
      routes: [labelled, { ...other, legLabels: ['9 min'] }],
    }).features.filter((feature) => feature.properties.part === 'mark');

    expect(marks.map((feature) => feature.properties.clock)).toEqual(
      chosen.legLines.filter((line) => line.length >= 2).map((_, index) => `${index + 1} min`),
    );
    expect(marks.every((feature) => feature.properties.route === labelled.id)).toBe(true);
  });

  it('leaves out a walking time that would stand on a mark, and keeps the others', () => {
    const timed: MapRoute = { ...chosen, legLabels: ['4 min', '6 min'] };
    const second = halfway(timed.legLines[1] ?? []);
    if (second === null) throw new Error('The second leg has no middle.');
    // Close to the street: a mark at the middle of the second leg stands on its time.
    const disc = { position: second, halfWidth: 12, halfHeight: 12 };
    const onSecond = [disc];
    const hidden = hiddenWords([timed, other], 17, onSecond);
    expect([...hidden]).toEqual([wordKey('first', 1)]);
    const clocks = routeCollection({ routes: [timed], hidden }).features.flatMap((feature) =>
      feature.properties.clock === undefined ? [] : [feature.properties.clock],
    );
    expect(clocks).toEqual(['4 min']);

    // The same mark, moved far enough on the screen, leaves the time clear.
    expect(hiddenWords([timed], 17, [{ ...disc, offset: [0, 40] }]).size).toBe(0);
    // While the zoom is not known, every time is written.
    expect(hiddenWords([timed], null, onSecond).size).toBe(0);
  });

  it('finds the point halfway along a line by its length', () => {
    expect(
      halfway([
        [0, 0],
        [0.002, 0],
        [0.002, 0.002],
      ]),
    ).toEqual([0.002, 0]);
    expect(halfway([[1, 1]])).toEqual([1, 1]);
    expect(halfway([])).toBeNull();
  });

  it('draws no start or finish: they are marks standing on the map', () => {
    expect(partsOf(routeCollection({ routes: [chosen] }))).not.toContain('terminus');
  });

  it('is empty when there is nothing to draw', () => {
    expect(routeCollection({})).toEqual({ type: 'FeatureCollection', features: [] });
  });
});

describe('the stops of the Routes as marks on the map', () => {
  it('stands every stop in its order, the stops of the Route being looked at over the others', () => {
    const marks = stopMarks([chosen, other]);

    expect(marks.map((mark) => [mark.routeId, mark.stop.order, mark.faint])).toEqual([
      ['second', 1, true],
      ['first', 1, false],
      ['first', 2, false],
    ]);
    expect(new Set(marks.map((mark) => mark.key)).size).toBe(marks.length);
  });

  it('has none when no Route is shown', () => {
    expect(stopMarks()).toEqual([]);
    expect(stopMarks([])).toEqual([]);
  });

  it('stands the Places that can be chosen beside the Route in full, under its stops', () => {
    const choices: MapRoute = {
      id: 'choices',
      emphasis: 'choices',
      legLines: [],
      stops: [
        {
          id: 'pond',
          order: 1,
          position: [2.005, 1.005],
          kind: 'place',
          sign: 'park',
          label: 'The Pond',
        },
      ],
    };
    const marks = stopMarks([chosen, choices, other]);

    expect(marks.map((mark) => [mark.routeId, mark.stop.id, mark.faint])).toEqual([
      ['second', 'mill', true],
      ['choices', 'pond', false],
      ['first', 'gate', false],
      ['first', 'tea', false],
    ]);
  });
});

describe('what the camera is fitted to', () => {
  it('leaves the bounds of a city or of a Route as they are', () => {
    expect(frame([2, 1.001, 2.012, 1.011])).toEqual([2, 1.001, 2.012, 1.011]);
  });

  it('gives a single point a street’s worth of ground around it', () => {
    const [west, south, east, north] = frame([2.004, 1.003, 2.004, 1.003]);

    expect(north - south).toBeCloseTo(0.002, 6);
    expect(east - west).toBeGreaterThanOrEqual(0.002);
    expect((west + east) / 2).toBeCloseTo(2.004, 9);
    expect((south + north) / 2).toBeCloseTo(1.003, 9);
  });

  it('keeps the same ground in metres far from the equator, where a degree of longitude is short', () => {
    const [west, , east] = frame([20, 60, 20, 60]);

    // At 60° a degree of longitude is half as long as a degree of latitude.
    expect(east - west).toBeCloseTo(0.004, 6);
  });
});

describe('the room the camera leaves around what it shows', () => {
  const PHONE = { width: 390, height: 640 };

  it('is the room a mark needs at every edge, in a frame that nothing covers', () => {
    expect(roomAround(coveredBy(undefined), PHONE)).toEqual({
      top: 48,
      right: 48,
      bottom: 48,
      left: 48,
    });
  });

  it('adds what a screen says covers the frame, edge by edge, and takes nothing for a nonsense value', () => {
    expect(roomAround(coveredBy({ bottom: 220, top: 56 }), PHONE)).toEqual({
      top: 104,
      right: 48,
      bottom: 268,
      left: 48,
    });
    expect(coveredBy({ bottom: -20, left: Number.NaN, right: 8 })).toEqual({
      top: 0,
      right: 8,
      bottom: 0,
      left: 0,
    });
  });

  it('spares a small frame the full room of a mark: an eighth of the side at each edge', () => {
    // The strip of map over a form on a phone.
    const strip = roomAround(coveredBy(undefined), { width: 390, height: 150 });
    expect(strip).toEqual({ top: 18.75, right: 48, bottom: 18.75, left: 48 });
    // What it is asked to show has three quarters of the strip.
    expect(150 - strip.top - strip.bottom).toBe(112.5);

    // The same map once it has taken the screen.
    expect(roomAround(coveredBy(undefined), { width: 390, height: 560 })).toEqual({
      top: 48,
      right: 48,
      bottom: 48,
      left: 48,
    });
  });

  it('gives way in proportion where what covers the frame leaves too little, and always leaves a quarter to show the Route in', () => {
    // A sheet over most of the map.
    const underSheet = roomAround(coveredBy({ bottom: 560 }), PHONE);
    expect(underSheet.top + underSheet.bottom).toBeCloseTo(480, 6);
    expect(underSheet.bottom).toBeGreaterThan(underSheet.top);

    // A bar over a strip.
    const underBar = roomAround(coveredBy({ top: 120 }), { width: 390, height: 150 });
    expect(underBar.top + underBar.bottom).toBeCloseTo(112.5, 6);
  });

  it('does not cut the room down for a frame whose size is not known yet', () => {
    expect(
      roomAround(coveredBy({ bottom: 220 }), { width: Infinity, height: Infinity }).bottom,
    ).toBe(268);
  });

  it('tells bounds apart by their numbers, not by the array they come in', () => {
    expect(sameBounds([2, 1, 2.01, 1.01], [2, 1, 2.01, 1.01])).toBe(true);
    expect(sameBounds([2, 1, 2.01, 1.01], [2, 1, 2.01, 1.011])).toBe(false);
  });
});

describe('whether the whole of a mark is in sight', () => {
  const PHONE = { width: 390, height: 295 };
  const TARGET = { width: 44, height: 44 };
  const nothing = coveredBy(undefined);

  it('is so for a mark inside the frame, up to its very edge', () => {
    expect(wholeInSight({ x: 195, y: 150 }, TARGET, PHONE, nothing)).toBe(true);
    expect(wholeInSight({ x: 22, y: 22 }, TARGET, PHONE, nothing)).toBe(true);
    expect(wholeInSight({ x: 368, y: 273 }, TARGET, PHONE, nothing)).toBe(true);
    // Drawn a fraction of a point past the edge, it is still whole.
    expect(wholeInSight({ x: 368.3, y: 273.4 }, TARGET, PHONE, nothing)).toBe(true);
  });

  it('is not so for a mark the edge of the frame cuts, at any edge, or that stands beyond it', () => {
    // The mark of an option offered beside the chosen one, half under the sheet below the map.
    expect(wholeInSight({ x: 169, y: 299 }, { width: 42, height: 42 }, PHONE, nothing)).toBe(false);
    expect(wholeInSight({ x: 10, y: 150 }, TARGET, PHONE, nothing)).toBe(false);
    expect(wholeInSight({ x: 380, y: 150 }, TARGET, PHONE, nothing)).toBe(false);
    expect(wholeInSight({ x: 195, y: 10 }, TARGET, PHONE, nothing)).toBe(false);
    expect(wholeInSight({ x: 195, y: -400 }, TARGET, PHONE, nothing)).toBe(false);
  });

  it('is not so for a mark that what covers the frame stands over', () => {
    const sheet = coveredBy({ bottom: 120, top: 56 });

    expect(wholeInSight({ x: 195, y: 120 }, TARGET, PHONE, sheet)).toBe(true);
    expect(wholeInSight({ x: 195, y: 170 }, TARGET, PHONE, sheet)).toBe(false);
    expect(wholeInSight({ x: 195, y: 70 }, TARGET, PHONE, sheet)).toBe(false);
  });
});

describe('the start and the finish as marks on the map', () => {
  it('stands one mark for each end, and one where they are one point', () => {
    const start = [2.001, 1.001] as const;
    const finish = [2.004, 1.003] as const;

    expect(terminusMarks(start, finish)).toEqual([
      { end: 'start', position: start },
      { end: 'finish', position: finish },
    ]);
    expect(terminusMarks(start, [2.001, 1.001])).toEqual([{ end: 'both', position: start }]);
    expect(terminusMarks(null, finish)).toEqual([{ end: 'finish', position: finish }]);
    expect(terminusMarks(undefined, null)).toEqual([]);
  });
});
