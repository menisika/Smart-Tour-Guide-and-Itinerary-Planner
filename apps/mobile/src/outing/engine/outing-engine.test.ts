import {
  loopPoints,
  loopWalk,
  planPlace,
  type PositionFix,
  syntheticTrack,
} from '@promenade/triggers';
import { describe, expect, it } from 'vitest';

import { listeners } from '../listeners';
import type {
  Narration,
  PlaybackEngine,
  PlaybackEvent,
  PlaybackNow,
} from '../audio/playback-engine';
import type { LocationSession, SessionStart } from '../location/location-session';
import { createOutingEngine, type RecordDetail, type RecordKind } from './outing-engine';

/** A location session a test feeds by hand. */
function sessionDouble(answer: SessionStart = { kind: 'started', locked: true }) {
  const fixes = listeners<PositionFix>();
  const calls: string[] = [];
  const session: LocationSession = {
    start: () => {
      calls.push('start');
      return Promise.resolve(answer);
    },
    stop: () => {
      calls.push('stop');
      return Promise.resolve();
    },
    onFix: (listener) => fixes.add(listener),
    onNotice: () => () => undefined,
  };
  return {
    session,
    calls,
    feed: (fix: PositionFix) => {
      fixes.emit(fix);
    },
  };
}

/** A player that records what it is asked and reports what a test tells it to. */
function playerDouble() {
  const events = listeners<PlaybackEvent>();
  const calls: string[] = [];
  let now: PlaybackNow | null = null;
  const engine: PlaybackEngine = {
    configure: (otherAudio) => {
      calls.push(`configure ${otherAudio}`);
      return Promise.resolve();
    },
    load: (narration: Narration) => {
      calls.push(`load ${narration.id}`);
      now = { id: narration.id, playing: false, positionMs: 0, durationMs: 40_000, rate: 1 };
    },
    play: () => {
      calls.push('play');
      if (now !== null) now = { ...now, playing: true };
    },
    pause: () => {
      calls.push('pause');
      if (now !== null) now = { ...now, playing: false };
    },
    seek: (positionMs) => {
      calls.push(`seek ${positionMs}`);
    },
    setSpeed: (rate) => {
      calls.push(`speed ${rate}`);
    },
    cue: (narration) => {
      calls.push(`cue ${narration.id}`);
    },
    uncue: (id) => {
      calls.push(`uncue ${id}`);
    },
    next: () => {
      calls.push('next');
    },
    now: () => now,
    onEvent: (listener) => events.add(listener),
    release: () => {
      calls.push('release');
    },
  };
  return {
    engine,
    calls,
    report: (event: PlaybackEvent) => {
      events.emit(event);
    },
  };
}

const narration = (id: string): Narration => ({
  id,
  source: `file:///${id}.wav`,
  title: id,
  album: 'test',
});

/** Two Places 120 m apart on a street, and a walk past both that stays at each. */
const PLACE_B = planPlace('place-b', { east: 220, north: 0 });
const places = [planPlace('place-a', { east: 100, north: 0 }), PLACE_B];
const walk = syntheticTrack({ description: 'Along the street, a stay at each Place.' }, [
  { kind: 'walk', to: { east: 100, north: 0 } },
  { kind: 'stand', seconds: 70 },
  { kind: 'walk', to: { east: 220, north: 0 } },
  { kind: 'stand', seconds: 10 },
  { kind: 'walk', to: { east: 400, north: 0 } },
]);

function setUp(
  options: {
    appState?: string;
    answer?: SessionStart;
    battery?: () => Promise<number | null>;
  } = {},
) {
  const location = sessionDouble(options.answer);
  const player = playerDouble();
  const log: { kind: RecordKind; detail: RecordDetail }[] = [];
  let clock = 1_795_000_000_000;
  const engine = createOutingEngine({
    session: location.session,
    playback: player.engine,
    route: { kind: 'fixed', places },
    narration: (placeId) => narration(placeId),
    autoPlay: true,
    otherAudio: 'lower',
    record: (kind, detail) => log.push({ kind, detail }),
    appState: () => options.appState ?? 'background',
    now: () => clock,
    gapMs: 15_000,
    ...(options.battery === undefined ? {} : { battery: options.battery }),
  });
  const walkAll = (fixes: readonly PositionFix[]) => {
    for (const fix of fixes) {
      clock = fix.timestampMs;
      location.feed(fix);
    }
  };
  return { engine, location, player, log, walkAll };
}

describe('fixes → trigger rules → automatic playback', () => {
  it('starts the Story of a Place by itself at the arrival, and logs whether the application was in front', async () => {
    const { engine, player, log, walkAll } = setUp({ appState: 'background' });
    await engine.start();
    walkAll(walk.fixes.slice(0, 80));

    expect(player.calls).toEqual(['configure lower', 'load place-a', 'play']);
    expect(log.find((line) => line.kind === 'auto-start')?.detail).toEqual({
      place: 'place-a',
      app: 'background',
      alreadyPlaying: false,
    });
  });

  it('cues the next Story while one plays, and offers it when the Party walks on', async () => {
    const { engine, player, walkAll } = setUp();
    await engine.start();
    walkAll(walk.fixes);

    expect(player.calls).toEqual([
      'configure lower',
      'load place-a',
      'play',
      'cue place-b',
      'uncue place-b',
    ]);
    expect(engine.snapshot().offered).toEqual(['place-b']);
  });

  it('plays the Story that waits when the one before ends', async () => {
    const { engine, player, walkAll } = setUp();
    await engine.start();
    const atB = walk.fixes.findIndex((fix) => fix.longitude > PLACE_B.longitude - 0.0001);
    walkAll(walk.fixes.slice(0, atB + 3));
    player.report({ type: 'finished', id: 'place-a' });

    expect(player.calls.slice(-3)).toEqual(['cue place-b', 'load place-b', 'play']);
  });

  it('gives the rules what was heard, and logs the Visit it makes, with no position', async () => {
    const { engine, player, log, walkAll } = setUp();
    await engine.start();
    walkAll(walk.fixes.slice(0, 60));
    player.report({
      type: 'progress',
      id: 'place-a',
      positionMs: 25_000,
      durationMs: 40_000,
      heardMs: 25_000,
    });

    const visit = log.find((line) => line.kind === 'trigger' && line.detail.type === 'visit');
    expect(visit?.detail).toMatchObject({ place: 'place-a', method: 'story', heardPercent: 62 });
    expect(JSON.stringify(log)).not.toMatch(/latitude|longitude/);
    expect(engine.snapshot().visited).toEqual(['place-a']);
  });

  it('logs every change of the audio from outside', async () => {
    const { engine, player, log } = setUp();
    await engine.start();
    for (const change of ['lowered', 'restored', 'paused', 'resumed', 'taken'] as const) {
      player.report({ type: 'focus', id: 'place-a', change });
    }

    expect(log.filter((line) => line.kind === 'focus').map((line) => line.detail.change)).toEqual([
      'lowered',
      'restored',
      'paused',
      'resumed',
      'taken',
    ]);
  });

  it('logs a gap between fixes, and a line a minute', async () => {
    const { engine, log, walkAll } = setUp();
    await engine.start();
    const fixes = walk.fixes.slice(0, 20);
    walkAll([
      ...fixes.slice(0, 10),
      ...fixes.slice(10).map((fix) => ({ ...fix, timestampMs: fix.timestampMs + 60_000 })),
    ]);

    expect(
      log.filter((line) => line.kind === 'fix-gap').map((line) => line.detail.seconds),
    ).toEqual([61]);
    expect(log.some((line) => line.kind === 'fix-minute')).toBe(true);
  });
});

describe('the battery, in the log', () => {
  it('is written at the first fix and once in five minutes of fixes after, with the state of the application', async () => {
    const levels: (number | null)[] = [0.76, null];
    const { engine, log, walkAll } = setUp({
      battery: () => Promise.resolve(levels.length > 0 ? (levels.shift() ?? null) : 0.5),
    });
    await engine.start();
    const first = walk.fixes[0];
    if (first === undefined) throw new Error('The walk has no fix.');
    walkAll([
      first,
      { ...first, timestampMs: first.timestampMs + 60_000 },
      { ...first, timestampMs: first.timestampMs + 5 * 60_000 },
    ]);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(log.filter((line) => line.kind === 'battery').map((line) => line.detail)).toEqual([
      { percent: 76, app: 'background' },
      { percent: null, app: 'background' },
    ]);
  });

  it('says why when it cannot be read, and goes on', async () => {
    const { engine, log, walkAll } = setUp({
      battery: () => Promise.reject(new Error('no battery service')),
    });
    await engine.start();
    walkAll(walk.fixes.slice(0, 2));
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(log.find((line) => line.kind === 'battery')?.detail).toEqual({
      error: 'no battery service',
    });
  });
});

describe('the Start and the end', () => {
  it('asks the session to start only at the Start, and stops it with the player at the end', async () => {
    const { engine, location, player } = setUp();
    expect(location.calls).toEqual([]);

    await engine.start();
    await engine.stop();
    expect(location.calls).toEqual(['start', 'stop']);
    expect(player.calls.at(-1)).toBe('release');
    expect(engine.snapshot()).toMatchObject({ phase: 'ended', playing: null });
  });

  it('says so when the person refused the location, and plays nothing', async () => {
    const { engine, player, log } = setUp({ answer: { kind: 'refused' } });
    await engine.start();

    expect(engine.snapshot().phase).toBe('refused');
    expect(player.calls).toEqual(['configure lower']);
    expect(log.at(-1)).toEqual({ kind: 'session', detail: { started: false, refused: true } });
  });

  it('keeps why the fixes come only with the application in front', async () => {
    const { engine } = setUp({
      answer: { kind: 'started', locked: false, reason: 'no task manager' },
    });
    await engine.start();

    expect(engine.snapshot()).toMatchObject({
      phase: 'running',
      locked: false,
      reason: 'no task manager',
    });
  });

  it('lays a test area round the first fix when the Route goes where the person starts', async () => {
    const location = sessionDouble();
    const player = playerDouble();
    const laid: unknown[] = [];
    const engine = createOutingEngine({
      session: location.session,
      playback: player.engine,
      route: {
        kind: 'at-first-fix',
        lay: (at) => {
          laid.push(at);
          return [planPlace('test-1', { east: 50, north: 0 }, { origin: at })];
        },
      },
      narration,
      autoPlay: true,
      otherAudio: 'pause',
      record: () => undefined,
      appState: () => 'active',
      now: () => 0,
    });
    await engine.start();
    location.feed({ timestampMs: 1, latitude: 10, longitude: -30, accuracyMeters: 5 });
    location.feed({ timestampMs: 2, latitude: 10, longitude: -30, accuracyMeters: 5 });

    expect(laid).toEqual([{ timestampMs: 1, latitude: 10, longitude: -30, accuracyMeters: 5 }]);
    expect(engine.snapshot().places.map((place) => place.placeId)).toEqual(['test-1']);
  });
});

describe('the person in control (OUT-5, OUT-7)', () => {
  async function playingA() {
    const set = setUp();
    await set.engine.start();
    set.walkAll(walk.fixes.slice(0, 80));
    return set;
  }

  it('pauses and plays, rewinds ten seconds, replays from the start and sets the speed', async () => {
    const { engine, player } = await playingA();
    engine.playPause();
    engine.playPause();
    engine.rewind();
    engine.replay();
    engine.setSpeed(1.25);

    expect(player.calls.slice(3)).toEqual([
      'pause',
      'play',
      'seek 0',
      'seek 0',
      'play',
      'speed 1.25',
    ]);
  });

  it('"next" with nothing waiting stops the Story', async () => {
    const { engine, player } = await playingA();
    engine.next();
    expect(player.calls.at(-1)).toBe('pause');
  });

  it('a lock-screen "next" to the Story that waited tells the rules the first ended', async () => {
    const { engine, player, walkAll } = setUp();
    await engine.start();
    const atB = walk.fixes.findIndex((fix) => fix.longitude > PLACE_B.longitude - 0.0001);
    walkAll(walk.fixes.slice(0, atB + 3));
    player.report({ type: 'skipped', from: 'place-a', to: 'place-b' });

    // The player went on by itself; the rules now know place-b plays.
    expect(player.calls.slice(-2)).toEqual(['load place-b', 'play']);
  });

  it('switching automatic start off takes what waits off the player', async () => {
    const { engine, player, walkAll } = setUp();
    await engine.start();
    const atB = walk.fixes.findIndex((fix) => fix.longitude > PLACE_B.longitude - 0.0001);
    walkAll(walk.fixes.slice(0, atB + 3));
    engine.setAutoPlay(false);

    expect(player.calls.at(-1)).toBe('uncue place-b');
    expect(engine.snapshot().autoPlay).toBe(false);
  });

  it('plays a Story by hand', async () => {
    const { engine, player } = await playingA();
    engine.listen('place-b');
    expect(player.calls.slice(-2)).toEqual(['load place-b', 'play']);
  });
});

describe('a Route walked by the loop of the check', () => {
  it('every Place of a loop starts its Story once, in order', async () => {
    const loop = { count: 4, radiusMeters: 150 };
    const location = sessionDouble();
    const player = playerDouble();
    const engine = createOutingEngine({
      session: location.session,
      playback: player.engine,
      route: {
        kind: 'fixed',
        places: loopPoints(loop).map((at, index) => planPlace(`test-${index + 1}`, at)),
      },
      narration,
      autoPlay: true,
      otherAudio: 'lower',
      record: () => undefined,
      appState: () => 'background',
      now: () => 0,
    });
    await engine.start();
    const track = syntheticTrack(
      { description: 'The loop.' },
      loopWalk(loop, { standSeconds: 75 }),
    );
    for (const fix of track.fixes) {
      location.feed(fix);
      const now = player.engine.now();
      // Each Story ends before the Party leaves its Place.
      if (now?.playing === true && engine.snapshot().present.length === 0) {
        player.report({ type: 'finished', id: now.id });
        player.engine.pause();
      }
    }

    expect(player.calls.filter((call) => call.startsWith('load'))).toEqual([
      'load test-1',
      'load test-2',
      'load test-3',
      'load test-4',
    ]);
  });
});
