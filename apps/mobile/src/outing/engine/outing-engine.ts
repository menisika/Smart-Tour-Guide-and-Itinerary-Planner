import {
  advance,
  confirmArrival,
  defaultTriggerConfig,
  markVisited,
  type Point,
  type PositionFix,
  setAutoPlay,
  startOuting,
  storyEnded,
  storyHeard,
  storyStartedByHand,
  type TriggerEvent,
  type TriggerPlace,
  type TriggerState,
  type TriggerStep,
} from '@promenade/triggers';

import { listeners } from '../listeners';
import {
  type Narration,
  type NowPlaying,
  type OtherAudio,
  type PlaybackEngine,
  type PlaybackEvent,
  type PlaybackNow,
  REWIND_MS,
} from '../audio/playback-engine';
import { createFixWatch } from '../location/fix-watch';
import type { LocationSession } from '../location/location-session';

/**
 * The engine of an Outing: fixes from the location session go to the trigger
 * rules, and what the rules decide goes to the player — a Story started by
 * itself, one that waits, one offered — while what the player reports goes
 * back to the rules (how much was heard, what ended). Every step is written to
 * a record, which in the check build is the log of the device check.
 *
 * It holds nothing of a screen and runs on in the background as long as the
 * session delivers fixes: no timer drives it, so the stopped timers of a
 * locked Android phone do not stop it.
 */
export type RecordKind =
  | 'check'
  | 'session'
  | 'app'
  | 'fix-gap'
  | 'fix-minute'
  | 'trigger'
  | 'auto-start'
  | 'audio'
  | 'focus'
  | 'battery'
  | 'person';

export type RecordDetail = Readonly<
  Record<string, string | number | boolean | null | readonly string[] | readonly number[]>
>;

export interface OutingEngineDeps {
  readonly session: LocationSession;
  readonly playback: PlaybackEngine;
  /**
   * The Places of the Route, in its order — or what lays them round the first
   * fix, for a test area that goes wherever the person starts.
   */
  readonly route:
    | { readonly kind: 'fixed'; readonly places: readonly TriggerPlace[] }
    | { readonly kind: 'at-first-fix'; readonly lay: (at: Point) => readonly TriggerPlace[] };
  readonly narration: (placeId: string) => Narration | null;
  readonly autoPlay: boolean;
  readonly otherAudio: OtherAudio;
  /** What the lock screen shows from the Start, before the first Story. */
  readonly nowPlaying?: NowPlaying;
  /** Where every step is written. Never throws. */
  readonly record: (kind: RecordKind, detail: RecordDetail, atMs: number) => void;
  /** Whether the application is in front: `active`, `background`… */
  readonly appState: () => string;
  readonly now: () => number;
  /** The charge of the battery, from 0 to 1, or `null` when it cannot be read. */
  readonly battery?: () => Promise<number | null>;
  /** A silence between fixes longer than this is a gap, in milliseconds. */
  readonly gapMs?: number;
}

export type OutingPhase = 'ready' | 'starting' | 'running' | 'refused' | 'failed' | 'ended';

/** What a screen shows of the Outing. */
export interface OutingSnapshot {
  readonly phase: OutingPhase;
  /** Why it failed, or why the fixes come only while the application is in front. */
  readonly reason: string | null;
  /** The session keeps the fixes coming with the screen locked. */
  readonly locked: boolean | null;
  readonly places: readonly TriggerPlace[];
  /** Where the person is: the last fix, for the dot on the map. It stays on the device. */
  readonly me: Point | null;
  readonly fixes: number;
  /** The longest silence between two fixes so far, in seconds. */
  readonly longestGapSeconds: number | null;
  readonly present: readonly string[];
  readonly visited: readonly string[];
  readonly passed: readonly string[];
  readonly offered: readonly string[];
  readonly prompted: readonly string[];
  /** The scene "are you at …?" asks about. */
  readonly asking: string | null;
  readonly replanningOffered: boolean;
  readonly playing: PlaybackNow | null;
  readonly autoPlay: boolean;
}

export interface OutingEngine {
  /** The Start tap: the session starts, and the rules with it. */
  start(): Promise<void>;
  /** The end of the Outing: the session stops and the player lets go. */
  stop(): Promise<void>;
  playPause(): void;
  /** Back ten seconds (`OUT-7`). */
  rewind(): void;
  /** The current Story again, from its start (`OUT-5`). */
  replay(): void;
  /** The next Story: the one that waits, if any; otherwise the current one stops (`OUT-5`). */
  next(): void;
  setSpeed(rate: number): void;
  setAutoPlay(on: boolean): void;
  /** The person plays a Story by hand: a prompted, passed or offered Place. */
  listen(placeId: string): void;
  /** "Yes, I am there" (`OUT-4`). */
  confirm(sceneId: string): void;
  /** A Visit marked by hand (`OUT-8`). */
  markVisited(placeId: string): void;
  snapshot(): OutingSnapshot;
  subscribe(listener: (snapshot: OutingSnapshot) => void): () => void;
}

/** The charge is written down once in this long, as fixes come, in milliseconds. */
const BATTERY_EVERY_MS = 5 * 60_000;
const DEFAULT_GAP_MS = 15_000;

function triggerDetail(event: TriggerEvent): RecordDetail {
  switch (event.type) {
    case 'arrived':
      return {
        type: event.type,
        scene: event.sceneId,
        places: event.placeIds,
        autoStart: event.autoStart,
        prompt: event.prompt,
      };
    case 'ask':
      return { type: event.type, scene: event.sceneId, places: event.placeIds };
    case 'left':
      return { type: event.type, scene: event.sceneId };
    case 'passed':
      return { type: event.type, scene: event.sceneId, places: event.placeIds };
    case 'replanning-offered':
      return { type: event.type, scene: event.sceneId, skipped: event.skipped };
    case 'visit':
      return {
        type: event.type,
        place: event.placeId,
        roundedAt: new Date(event.roundedAtMs).toISOString(),
        method: event.method,
        heardPercent: event.heardPercent,
      };
    case 'story-start':
    case 'story-queued':
    case 'tell-me-on-the-way':
      return { type: event.type, place: event.placeId };
  }
}

function playbackDetail(event: PlaybackEvent): RecordDetail {
  switch (event.type) {
    case 'playing':
    case 'paused':
      return { type: event.type, place: event.id, positionMs: event.positionMs };
    case 'finished':
      return { type: event.type, place: event.id };
    case 'skipped':
      return { type: event.type, from: event.from, to: event.to };
    case 'focus':
      return { change: event.change, place: event.id };
    case 'error':
      return { type: event.type, message: event.message };
    case 'progress':
      return { type: event.type, place: event.id, positionMs: event.positionMs };
  }
}

export function createOutingEngine(deps: OutingEngineDeps): OutingEngine {
  const changes = listeners<OutingSnapshot>();
  const watch = createFixWatch({ gapMs: deps.gapMs ?? DEFAULT_GAP_MS });
  let rules: TriggerState | null = null;
  let phase: OutingPhase = 'ready';
  let reason: string | null = null;
  let locked: boolean | null = null;
  let me: Point | null = null;
  let fixes = 0;
  let longestGapSeconds: number | null = null;
  let asking: string | null = null;
  let replanningOffered = false;
  let lastBatteryAt: number | null = null;
  let stops: (() => void)[] = [];

  const record = (kind: RecordKind, detail: RecordDetail) => {
    deps.record(kind, detail, deps.now());
  };

  const snapshot = (): OutingSnapshot => ({
    phase,
    reason,
    locked,
    places: rules?.scenes.flatMap((scene) => scene.places) ?? [],
    me,
    fixes,
    longestGapSeconds,
    present:
      rules?.scenes.flatMap((scene, index) =>
        rules?.progress[index]?.present === true ? scene.places.map((place) => place.placeId) : [],
      ) ?? [],
    visited: rules?.visited ?? [],
    passed:
      rules?.scenes.flatMap((scene) =>
        rules?.route.passed.includes(scene.sceneId) === true
          ? scene.places.map((place) => place.placeId)
          : [],
      ) ?? [],
    offered: rules?.stories.offered ?? [],
    prompted: rules?.prompted ?? [],
    asking,
    replanningOffered,
    // A player let go of at the end still remembers its last Story.
    playing: phase === 'ended' ? null : deps.playback.now(),
    autoPlay: rules?.stories.autoPlay ?? deps.autoPlay,
  });
  const changed = () => {
    changes.emit(snapshot());
  };

  /** Starts the Story of a Place on the player, unless it is already the one playing. */
  const play = (placeId: string, by: 'rules' | 'person') => {
    const narration = deps.narration(placeId);
    if (narration === null) {
      record('audio', { type: 'error', message: `no Narration for ${placeId}` });
      return;
    }
    const now = deps.playback.now();
    // The rules may name the Story the player has already moved on to by
    // itself; a Story the person asks for plays from its start.
    if (now?.id !== placeId || by === 'person') deps.playback.load(narration);
    if (now?.id !== placeId || !now.playing || by === 'person') deps.playback.play();
    if (by === 'rules') {
      record('auto-start', {
        place: placeId,
        app: deps.appState(),
        alreadyPlaying: now?.id === placeId && now.playing,
      });
    }
  };

  const handle = (step: TriggerStep) => {
    rules = step.state;
    for (const event of step.events) {
      record('trigger', { ...triggerDetail(event), app: deps.appState() });
      switch (event.type) {
        case 'story-start':
          play(event.placeId, 'rules');
          break;
        case 'story-queued': {
          const narration = deps.narration(event.placeId);
          if (narration !== null) deps.playback.cue(narration);
          break;
        }
        case 'tell-me-on-the-way':
          deps.playback.uncue(event.placeId);
          break;
        case 'ask':
          asking = event.sceneId;
          break;
        case 'arrived':
          if (asking === event.sceneId) asking = null;
          break;
        case 'replanning-offered':
          replanningOffered = true;
          break;
        default:
          break;
      }
    }
  };

  const onFix = (fix: PositionFix) => {
    if (phase !== 'running') return;
    fixes += 1;
    me = { latitude: fix.latitude, longitude: fix.longitude };

    const reading = watch.observe(fix);
    if (reading.gap !== null) {
      longestGapSeconds = Math.max(longestGapSeconds ?? 0, reading.gap.seconds);
      record('fix-gap', {
        from: new Date(reading.gap.fromMs).toISOString(),
        seconds: reading.gap.seconds,
        app: deps.appState(),
      });
    }
    if (reading.minute !== null) {
      record('fix-minute', {
        minute: new Date(reading.minute.startMs).toISOString(),
        fixes: reading.minute.fixes,
        bestAccuracy: reading.minute.bestAccuracyMeters,
        worstAccuracy: reading.minute.worstAccuracyMeters,
        app: deps.appState(),
      });
    }

    if (rules === null) {
      const places = deps.route.kind === 'fixed' ? deps.route.places : deps.route.lay({ ...fix });
      rules = startOuting({
        travelMode: 'foot',
        config: defaultTriggerConfig,
        places,
        autoPlay: deps.autoPlay,
      });
      record('session', { laid: places.length, at: 'first fix' });
    }
    handle(advance(rules, fix));

    const nowMs = deps.now();
    if (
      deps.battery !== undefined &&
      (lastBatteryAt === null || nowMs - lastBatteryAt >= BATTERY_EVERY_MS)
    ) {
      lastBatteryAt = nowMs;
      void deps.battery().then(
        (level) => {
          record('battery', {
            percent: level === null ? null : Math.round(level * 100),
            app: deps.appState(),
          });
        },
        (error: unknown) => {
          record('battery', { error: error instanceof Error ? error.message : String(error) });
        },
      );
    }
    changed();
  };

  const onPlayback = (event: PlaybackEvent) => {
    if (event.type !== 'progress') {
      record(event.type === 'focus' ? 'focus' : 'audio', {
        ...playbackDetail(event),
        app: deps.appState(),
      });
    }
    if (rules !== null) {
      const atMs = deps.now();
      switch (event.type) {
        case 'progress':
          handle(
            storyHeard(rules, {
              placeId: event.id,
              heardMs: event.heardMs,
              durationMs: event.durationMs,
              atMs,
            }),
          );
          break;
        case 'finished':
          handle(storyEnded(rules, event.id, atMs));
          break;
        case 'skipped':
          handle(storyEnded(rules, event.from, atMs));
          break;
        default:
          break;
      }
    }
    changed();
  };

  const person = (action: string, detail: RecordDetail = {}) => {
    record('person', { action, ...detail });
  };

  return {
    start: async () => {
      if (phase === 'starting' || phase === 'running') return;
      phase = 'starting';
      changed();
      stops = [
        deps.session.onFix(onFix),
        deps.session.onNotice((notice) => {
          record('session', { notice: notice.kind, detail: notice.detail });
        }),
        deps.playback.onEvent(onPlayback),
      ];
      await deps.playback.configure(deps.otherAudio, deps.nowPlaying);
      if (deps.route.kind === 'fixed') {
        rules = startOuting({
          travelMode: 'foot',
          config: defaultTriggerConfig,
          places: deps.route.places,
          autoPlay: deps.autoPlay,
        });
      }

      // Running before the session starts: the first fix may come at once.
      phase = 'running';
      const started = await deps.session.start();
      switch (started.kind) {
        case 'started':
          locked = started.locked;
          reason = started.locked ? null : started.reason;
          record('session', {
            started: true,
            locked: started.locked,
            reason,
            app: deps.appState(),
          });
          break;
        case 'refused':
          phase = 'refused';
          record('session', { started: false, refused: true });
          break;
        case 'failed':
          phase = 'failed';
          reason = started.reason;
          record('session', { started: false, reason: started.reason });
          break;
      }
      changed();
    },

    stop: async () => {
      if (phase !== 'running') return;
      phase = 'ended';
      await deps.session.stop();
      for (const stop of stops) stop();
      stops = [];
      deps.playback.release();
      record('session', { stopped: true, fixes, visits: rules?.visited.length ?? 0 });
      changed();
    },

    playPause: () => {
      const now = deps.playback.now();
      if (now === null) return;
      person(now.playing ? 'pause' : 'play', { place: now.id });
      if (now.playing) deps.playback.pause();
      else deps.playback.play();
    },
    rewind: () => {
      const now = deps.playback.now();
      if (now === null) return;
      person('rewind', { place: now.id });
      deps.playback.seek(Math.max(0, now.positionMs - REWIND_MS));
    },
    replay: () => {
      const now = deps.playback.now();
      if (now === null) return;
      person('replay', { place: now.id });
      deps.playback.seek(0);
      deps.playback.play();
    },
    next: () => {
      const now = deps.playback.now();
      if (now === null || rules === null) return;
      person('next', { place: now.id });
      const step = storyEnded(rules, now.id, deps.now());
      if (!step.events.some((event) => event.type === 'story-start')) deps.playback.pause();
      handle(step);
      changed();
    },
    setSpeed: (rate) => {
      person('speed', { rate });
      deps.playback.setSpeed(rate);
      changed();
    },
    setAutoPlay: (on) => {
      person('auto-start', { on });
      if (rules !== null) {
        // What waits must not play on by itself from the player's own line.
        if (!on) for (const placeId of rules.stories.queue) deps.playback.uncue(placeId);
        handle(setAutoPlay(rules, on, deps.now()));
      }
      changed();
    },
    listen: (placeId) => {
      if (rules === null) return;
      person('listen', { place: placeId });
      handle(storyStartedByHand(rules, placeId));
      play(placeId, 'person');
      changed();
    },
    confirm: (sceneId) => {
      if (rules === null) return;
      person('confirm', { scene: sceneId });
      asking = null;
      handle(confirmArrival(rules, sceneId, deps.now()));
      changed();
    },
    markVisited: (placeId) => {
      if (rules === null) return;
      person('visited', { place: placeId });
      handle(markVisited(rules, placeId, deps.now()));
      changed();
    },
    snapshot,
    subscribe: (listener) => changes.add(listener),
  };
}
