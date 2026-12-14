import type { INestApplicationContext } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { GatheringReport, GatherRequest, PlaceReferrers } from '../modules/places/index.ts';
import {
  createPlacesGatherJob,
  GatheringNotConfiguredError,
  gatheringLines,
} from './places-gather.job.ts';

const app = {} as INestApplicationContext;
const nobody: PlaceReferrers = { referredPlaces: () => Promise.resolve(new Set()) };

const report = (applied: boolean): GatheringReport => ({
  regionId: 'region-a',
  lines: [],
  applied,
  failures: applied ? [] : ['map-a: unreachable'],
  created: 2,
  adopted: 1,
  linked: 4,
  unnamed: 1,
  queued: 1,
  doubtfulElsewhere: 0,
  changes: { unchanged: 0, confirmed: 0, applied: 1, proposed: 2, kept: 0 },
  gone: 0,
  moved: 0,
  confirmed: 0,
  disagreements: 0,
  read: 'all',
  parentsChanged: 1,
  extractSnapshotId: applied ? 'map-a/extract' : null,
  placesHeld: 3,
});

function jobWith(
  fixedTown: { gatheringFile: string | null; recordings: string | null },
  applied = true,
) {
  const gather = vi.fn((_request: GatherRequest) => Promise.resolve(report(applied)));
  const job = createPlacesGatherJob({
    fixedTownOf: () => fixedTown,
    gathererOf: () => ({ gather }),
    referrersOf: () => nobody,
  });
  return { job, gather };
}

afterEach(() => {
  process.exitCode = undefined;
});

describe('the job places-gather', () => {
  it('gathers the fixed town from its doubles when it is given no file', async () => {
    const { job, gather } = jobWith({
      gatheringFile: 'town/gathering.json',
      recordings: 'town/recordings.json',
    });

    await job.run(app, []);

    expect(gather).toHaveBeenCalledWith({
      gatheringFile: 'town/gathering.json',
      recordings: 'town/recordings.json',
      referrers: nobody,
    });
  });

  it('gathers a country from its Sources over the network when it is given its file', async () => {
    const { job, gather } = jobWith({ gatheringFile: null, recordings: null });

    await job.run(app, ['data/countries/a.json']);

    expect(gather.mock.calls[0]?.[0]).toMatchObject({
      gatheringFile: 'data/countries/a.json',
      recordings: null,
    });
  });

  it('says what is missing, and how it is used', async () => {
    await expect(
      jobWith({ gatheringFile: null, recordings: null }).job.run(app, []),
    ).rejects.toThrow(GatheringNotConfiguredError);
    await expect(
      jobWith({ gatheringFile: 'a', recordings: null }).job.run(app, ['a', 'b']),
    ).rejects.toThrow('Usage: job places-gather');
  });

  it('ends with a failure, applying nothing, when a Source failed', async () => {
    await jobWith({ gatheringFile: 'a', recordings: null }, false).job.run(app, []);

    expect(process.exitCode).toBe(1);
    expect(gatheringLines(report(false)).warnings.join(' ')).toContain(
      'nothing was matched or applied',
    );
  });

  it('prints what was made, adopted, queued and changed', () => {
    expect(gatheringLines(report(true)).lines.join('\n')).toContain(
      '2 Places made, 1 Places of a seed adopted, 4 records linked',
    );
  });
});
