import { type PositionFix, syntheticTrack } from '@promenade/triggers';
import { describe, expect, it } from 'vitest';

import { createSimulatedLocationSession, type Scheduler } from './simulated-location-session';

/** A clock that moves only when told, with its timers. */
function manualScheduler() {
  let now = 50_000;
  let timers: { at: number; run: () => void }[] = [];
  const scheduler: Scheduler = {
    now: () => now,
    after: (ms, run) => {
      const timer = { at: now + ms, run };
      timers.push(timer);
      return () => {
        timers = timers.filter((item) => item !== timer);
      };
    },
  };
  const advanceTo = (time: number) => {
    for (;;) {
      const due = timers.filter((timer) => timer.at <= time).sort((a, b) => a.at - b.at)[0];
      if (due === undefined) break;
      timers = timers.filter((timer) => timer !== due);
      now = due.at;
      due.run();
    }
    now = time;
  };
  return { scheduler, advanceTo, pending: () => timers.length, start: now };
}

const track = syntheticTrack({ description: 'Ten seconds along a street.' }, [
  { kind: 'walk', to: { east: 14, north: 0 } },
]);

describe('the simulated source plays a recorded track', () => {
  it('delivers nothing before the Start', () => {
    const clock = manualScheduler();
    const session = createSimulatedLocationSession(track, { speed: 1, scheduler: clock.scheduler });
    const fixes: PositionFix[] = [];
    session.onFix((fix) => fixes.push(fix));
    clock.advanceTo(clock.start + 60_000);

    expect(fixes).toEqual([]);
  });

  it('plays the fixes from the Start, at the time each is due, with that time', async () => {
    const clock = manualScheduler();
    const session = createSimulatedLocationSession(track, { speed: 1, scheduler: clock.scheduler });
    const fixes: PositionFix[] = [];
    session.onFix((fix) => fixes.push(fix));

    await session.start();
    clock.advanceTo(clock.start + 4500);
    expect(fixes.map((fix) => fix.timestampMs - clock.start)).toEqual([0, 1000, 2000, 3000, 4000]);
    const third = track.fixes[2];
    expect(third).toBeDefined();
    expect(fixes[2]).toMatchObject({
      latitude: third?.latitude,
      longitude: third?.longitude,
      accuracyMeters: 8,
    });
  });

  it('plays faster by the speed it is given', async () => {
    const clock = manualScheduler();
    const session = createSimulatedLocationSession(track, { speed: 4, scheduler: clock.scheduler });
    const fixes: PositionFix[] = [];
    session.onFix((fix) => fixes.push(fix));

    await session.start();
    clock.advanceTo(clock.start + 1000);
    expect(fixes.map((fix) => fix.timestampMs - clock.start)).toEqual([0, 250, 500, 750, 1000]);
  });

  it('stops playing at the end of the Outing', async () => {
    const clock = manualScheduler();
    const session = createSimulatedLocationSession(track, { speed: 1, scheduler: clock.scheduler });
    const fixes: PositionFix[] = [];
    session.onFix((fix) => fixes.push(fix));

    await session.start();
    clock.advanceTo(clock.start + 2500);
    await session.stop();
    clock.advanceTo(clock.start + 60_000);
    expect(fixes).toHaveLength(3);
    expect(clock.pending()).toBe(0);
  });

  it('says when the track has ended', async () => {
    const clock = manualScheduler();
    const session = createSimulatedLocationSession(track, { speed: 1, scheduler: clock.scheduler });
    const notices: string[] = [];
    session.onNotice((notice) => notices.push(notice.detail));

    await session.start();
    clock.advanceTo(clock.start + 60_000);
    expect(notices).toEqual(['the recorded track has ended']);
  });

  it('refuses a track with no fix', async () => {
    const empty = { ...track, fixes: [] };
    expect(await createSimulatedLocationSession(empty, { speed: 1 }).start()).toEqual({
      kind: 'failed',
      reason: 'the track has no fix',
    });
  });
});
