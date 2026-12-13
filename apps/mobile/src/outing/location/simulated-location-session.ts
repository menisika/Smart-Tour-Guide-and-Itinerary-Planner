import type { PositionFix, RecordedTrack } from '@promenade/triggers';

import { listeners } from '../listeners';
import type { LocationSession, SessionNotice, SessionStart } from './location-session';

/** The clock and the timers a simulated session runs on; a test hands in its own. */
export interface Scheduler {
  now(): number;
  after(ms: number, run: () => void): () => void;
}

export const realScheduler: Scheduler = {
  now: () => Date.now(),
  after: (ms, run) => {
    const timer = setTimeout(run, ms);
    return () => {
      clearTimeout(timer);
    };
  },
};

/**
 * A location session that plays a recorded track (`@promenade/triggers`,
 * `RecordedTrack`) instead of reading the platform: for the tests, and for an
 * emulator, which has no fused location to read.
 *
 * The track is played from the moment of the Start, `speed` times faster than
 * it was recorded, and each fix carries the time it is played at, so that the
 * trigger rules see the stays and the gaps of the track, shortened by `speed`.
 *
 * It runs on the timers of JavaScript. On Android those stand still while the
 * application is behind a locked screen, so the fixes due then come when it is
 * in front again, each with the time it was due: the track does not judge the
 * locked screen. A track played into the emulator's own location
 * (`scripts/outing-check/play-track.mjs`) does, through the session of the
 * platform.
 */
export function createSimulatedLocationSession(
  track: RecordedTrack,
  options: { readonly speed: number; readonly scheduler?: Scheduler },
): LocationSession {
  const scheduler = options.scheduler ?? realScheduler;
  const speed = Math.max(1, options.speed);
  const fixes = listeners<PositionFix>();
  const notices = listeners<SessionNotice>();
  let cancel: (() => void) | null = null;
  let running = false;

  const first = track.fixes[0]?.timestampMs ?? 0;

  const playFrom = (index: number, startedAt: number) => {
    const fix = track.fixes[index];
    if (fix === undefined || !running) {
      if (running) notices.emit({ kind: 'background', detail: 'the recorded track has ended' });
      return;
    }
    const due = startedAt + Math.round((fix.timestampMs - first) / speed);
    cancel = scheduler.after(Math.max(0, due - scheduler.now()), () => {
      if (!running) return;
      fixes.emit({ ...fix, timestampMs: due });
      playFrom(index + 1, startedAt);
    });
  };

  return {
    start: (): Promise<SessionStart> => {
      if (track.fixes.length === 0) {
        return Promise.resolve({ kind: 'failed', reason: 'the track has no fix' });
      }
      if (!running) {
        running = true;
        playFrom(0, scheduler.now());
      }
      return Promise.resolve({ kind: 'started', locked: false, reason: 'a recorded track' });
    },
    stop: () => {
      running = false;
      cancel?.();
      cancel = null;
      return Promise.resolve();
    },
    onFix: (listener) => fixes.add(listener),
    onNotice: (listener) => notices.add(listener),
  };
}
