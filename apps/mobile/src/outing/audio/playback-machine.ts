import type { PlaybackEvent } from './playback-engine';

/**
 * The state machine of the playback engine, as a pure function: what the
 * application asks (commands), what the platform's player reports (status),
 * and what follows — the engine's events and the calls to make on the player
 * (effects).
 *
 * The player is a line of Narrations: those heard, the current one, and those
 * that wait after it. The lock screen's "next" and the end of a Narration move
 * along it by themselves, which is why a Story can follow another with the
 * application asleep. Whatever the player does that the application did not
 * ask for is a change from outside — a call, another application, headphones,
 * the person on the lock screen — and is reported as such; the engine never
 * answers it by playing on its own, so a Story paused by headphones coming out
 * never moves to the loudspeaker.
 */
export interface MachineState {
  /** The Narrations of the player's line, by identifier, in its order. */
  readonly items: readonly string[];
  /** The current one, by its place in `items`; −1 before the first. */
  readonly index: number;
  /** What the application asked last: to play, or not. */
  readonly wanted: boolean;
  /** What the player said last. */
  readonly playing: boolean;
  readonly positionMs: number;
  readonly durationMs: number;
  readonly volume: number;
  readonly rate: number;
  /** The player stopped without being asked, and has not played since. */
  readonly stoppedOutside: boolean;
  /** Another application or the system lowered the volume. */
  readonly lowered: boolean;
  /** A move along the line the application asked for and the player has not reported yet. */
  readonly movingTo: number | null;
  /** Reports of the player since that move was asked; past a few, it is taken as done. */
  readonly movingFor: number;
  /** The current Narration was reported finished. */
  readonly finished: boolean;
}

export const initialMachine: MachineState = {
  items: [],
  index: -1,
  wanted: false,
  playing: false,
  positionMs: 0,
  durationMs: 0,
  volume: 1,
  rate: 1,
  stoppedOutside: false,
  lowered: false,
  movingTo: null,
  movingFor: 0,
  finished: false,
};

export type Command =
  | { readonly kind: 'load'; readonly id: string }
  | { readonly kind: 'play' }
  | { readonly kind: 'pause' }
  | { readonly kind: 'seek'; readonly positionMs: number }
  | { readonly kind: 'speed'; readonly rate: number }
  | { readonly kind: 'cue'; readonly id: string }
  | { readonly kind: 'uncue'; readonly id: string }
  | { readonly kind: 'next' };

/** What the platform's player reports, about every half second and at every change. */
export interface PlayerStatus {
  readonly index: number;
  readonly playing: boolean;
  readonly positionMs: number;
  readonly durationMs: number;
  readonly volume: number;
  readonly didJustFinish: boolean;
}

/** A call to make on the platform's player. */
export type Effect =
  | { readonly op: 'add'; readonly id: string }
  | { readonly op: 'remove'; readonly index: number }
  | { readonly op: 'skipTo'; readonly index: number }
  | { readonly op: 'play' }
  | { readonly op: 'pause' }
  | { readonly op: 'seek'; readonly positionMs: number }
  | { readonly op: 'rate'; readonly rate: number }
  /** What the lock screen shows is now this Narration. */
  | { readonly op: 'metadata'; readonly id: string };

export interface Transition {
  readonly state: MachineState;
  readonly events: readonly PlaybackEvent[];
  readonly effects: readonly Effect[];
}

/** A Narration within this much of its end has played to its end, in milliseconds. */
export const END_SLACK_MS = 1500;
/** A step of the position longer than this is a jump, not listening, in milliseconds. */
export const MAX_HEARD_STEP_MS = 5000;
/** A volume this much under full is the system lowering it. */
const LOWERED_BELOW = 0.95;
/** Reports of the player a move along the line may take before it counts as done. */
const MOVE_REPORTS = 6;

const current = (state: MachineState): string | null => state.items[state.index] ?? null;

/** Applies what the application asks. */
export function command(state: MachineState, asked: Command): Transition {
  switch (asked.kind) {
    case 'load': {
      if (current(state) === asked.id) {
        return {
          state: { ...state, positionMs: 0 },
          events: [],
          effects: [{ op: 'seek', positionMs: 0 }],
        };
      }
      const effects: Effect[] = [];
      let items = state.items;
      let at = items.indexOf(asked.id, state.index + 1);
      if (at === -1) {
        items = [...items, asked.id];
        at = items.length - 1;
        effects.push({ op: 'add', id: asked.id });
      }
      effects.push({ op: 'skipTo', index: at }, { op: 'metadata', id: asked.id });
      return {
        state: {
          ...state,
          items,
          index: at,
          movingTo: at,
          movingFor: 0,
          positionMs: 0,
          durationMs: 0,
          finished: false,
        },
        events: [],
        effects,
      };
    }
    case 'play':
      if (state.index === -1) return { state, events: [], effects: [] };
      return {
        state: { ...state, wanted: true, stoppedOutside: false },
        events: [],
        effects: [{ op: 'play' }],
      };
    case 'pause':
      return { state: { ...state, wanted: false }, events: [], effects: [{ op: 'pause' }] };
    case 'seek': {
      const positionMs = Math.max(0, asked.positionMs);
      return { state: { ...state, positionMs }, events: [], effects: [{ op: 'seek', positionMs }] };
    }
    case 'speed':
      return {
        state: { ...state, rate: asked.rate },
        events: [],
        effects: [{ op: 'rate', rate: asked.rate }],
      };
    case 'cue': {
      if (current(state) === asked.id || state.items.includes(asked.id, state.index + 1)) {
        return { state, events: [], effects: [] };
      }
      return {
        state: { ...state, items: [...state.items, asked.id] },
        events: [],
        effects: [{ op: 'add', id: asked.id }],
      };
    }
    case 'uncue': {
      const at = state.items.indexOf(asked.id, state.index + 1);
      if (at === -1) return { state, events: [], effects: [] };
      return {
        state: { ...state, items: state.items.filter((_, index) => index !== at) },
        events: [],
        effects: [{ op: 'remove', index: at }],
      };
    }
    case 'next': {
      const to = state.index + 1;
      const id = state.items[to];
      if (id === undefined) return { state, events: [], effects: [] };
      return {
        state: {
          ...state,
          index: to,
          movingTo: to,
          movingFor: 0,
          positionMs: 0,
          durationMs: 0,
          finished: false,
        },
        events: [],
        effects: [
          { op: 'skipTo', index: to },
          { op: 'metadata', id },
        ],
      };
    }
  }
}

/** Applies what the player reports. */
export function observe(state: MachineState, status: PlayerStatus): Transition {
  const events: PlaybackEvent[] = [];
  const effects: Effect[] = [];
  let next: MachineState = state;

  // A move the application asked for: until the player reports it, what it
  // says is about the Narration before, and is passed over.
  if (state.movingTo !== null) {
    if (status.index !== state.movingTo && state.movingFor < MOVE_REPORTS) {
      return { state: { ...state, movingFor: state.movingFor + 1 }, events, effects };
    }
    next = { ...next, movingTo: null, movingFor: 0 };
  }

  // A move along the line from outside: the end of a Narration, or "next".
  if (status.index !== next.index && status.index >= 0 && status.index < next.items.length) {
    const from = current(next);
    const to = next.items[status.index] ?? '';
    if (from !== null) {
      const atEnd =
        next.finished || (next.durationMs > 0 && next.positionMs >= next.durationMs - END_SLACK_MS);
      if (atEnd) {
        if (!next.finished) events.push({ type: 'finished', id: from });
      } else {
        events.push({ type: 'skipped', from, to });
      }
      effects.push({ op: 'metadata', id: to });
    }
    next = { ...next, index: status.index, positionMs: 0, durationMs: 0, finished: false };
  }

  const id = current(next);
  if (id === null) return { state: { ...next, playing: status.playing }, events, effects };

  // Listening: what the position moved on by while it played, not a jump.
  const step = status.positionMs - next.positionMs;
  if (
    next.playing &&
    status.playing &&
    step > 0 &&
    step <= MAX_HEARD_STEP_MS * Math.max(1, next.rate)
  ) {
    events.push({
      type: 'progress',
      id,
      positionMs: status.positionMs,
      durationMs: status.durationMs,
      heardMs: step,
    });
  }

  // The end of the Narration.
  const ended =
    status.didJustFinish ||
    (!status.playing &&
      status.durationMs > 0 &&
      status.positionMs >= status.durationMs - END_SLACK_MS);
  if (ended && !next.finished && (next.playing || status.didJustFinish)) {
    events.push({ type: 'finished', id });
    next = { ...next, finished: true };
  } else if (status.playing !== next.playing && !ended) {
    if (status.playing) {
      if (next.wanted && !next.stoppedOutside) {
        events.push({ type: 'playing', id, positionMs: status.positionMs });
      } else {
        events.push({ type: 'focus', id, change: 'resumed' });
        next = { ...next, stoppedOutside: false };
      }
    } else if (next.wanted) {
      events.push({ type: 'focus', id, change: 'paused' });
      next = { ...next, stoppedOutside: true };
    } else {
      events.push({ type: 'paused', id, positionMs: status.positionMs });
    }
  }

  // The volume, which only another application or the system changes.
  if (!next.lowered && status.volume < LOWERED_BELOW) {
    events.push({ type: 'focus', id, change: 'lowered' });
    next = { ...next, lowered: true };
  } else if (next.lowered && status.volume >= LOWERED_BELOW) {
    events.push({ type: 'focus', id, change: 'restored' });
    next = { ...next, lowered: false };
  }

  return {
    state: {
      ...next,
      playing: status.playing,
      positionMs: status.positionMs,
      durationMs: status.durationMs > 0 ? status.durationMs : next.durationMs,
      volume: status.volume,
    },
    events,
    effects,
  };
}
