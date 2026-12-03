import { describe, expect, it } from 'vitest';

import { offerOf, shownOptions } from '../request/offered';
import { classicRoute, otherRoute, response } from '../request/testing/answers';
import { comparableRuns, mapRoutesOfPanels } from './shown-run';
import { earlierRun, latestRun, otherRun, runList } from './testing/runs';

const optionsOf = (routes: Parameters<typeof offerOf>[1]) =>
  shownOptions(offerOf(response({ outcome: 'options', routes: [...routes] }), routes), 'en');

const drawn = (routes: ReturnType<typeof mapRoutesOfPanels>) =>
  routes.map((route) => ({
    id: route.id,
    emphasis: route.emphasis,
    stops: route.stops.map((stop) => `${stop.order}/${stop.id}`),
    legs: route.legLines.length,
  }));

describe('the Routes of two runs on one map', () => {
  it('draws two equal Routes as one: the line behind stays, its marks are not drawn twice', () => {
    const same = optionsOf([classicRoute(0)]);

    expect(
      drawn(mapRoutesOfPanels({ options: same, chosen: 0 }, { options: same, chosen: 0 })),
    ).toEqual([
      { id: 'behind-option-0', emphasis: 'other', stops: [], legs: 5 },
      {
        id: 'option-0',
        emphasis: 'chosen',
        stops: ['1/place-1', '2/place-2', '3/break-1', '4/place-3'],
        legs: 5,
      },
    ]);
  });

  it('marks the stops of the run behind where the two part', () => {
    const front = optionsOf([classicRoute(0)]);
    const behind = optionsOf([otherRoute(0, 'unusual')]);

    expect(
      drawn(mapRoutesOfPanels({ options: front, chosen: 0 }, { options: behind, chosen: 0 })),
    ).toEqual([
      { id: 'behind-option-0', emphasis: 'other', stops: ['1/place-2', '2/place-1'], legs: 3 },
      {
        id: 'option-0',
        emphasis: 'chosen',
        stops: ['1/place-1', '2/place-2', '3/break-1', '4/place-3'],
        legs: 5,
      },
    ]);
  });

  it('draws the options of one run as the request screen does when nothing is compared', () => {
    const options = optionsOf([classicRoute(0), otherRoute(1, 'unusual')]);

    expect(drawn(mapRoutesOfPanels({ options, chosen: 1 }, null)).map((route) => route.id)).toEqual(
      ['option-0', 'option-1'],
    );
  });
});

describe('the runs a run is compared with', () => {
  it('are the others of its name: the same requests', () => {
    expect(comparableRuns(runList.runs, latestRun).map((run) => run.runId)).toEqual([
      earlierRun.runId,
    ]);
    expect(comparableRuns(runList.runs, otherRun)).toEqual([]);
  });
});
