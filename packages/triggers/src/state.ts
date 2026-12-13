import type { TravelMode, TriggerConfig, TriggerRules } from './config.ts';

/** One reading of the device's position. */
export interface PositionFix {
  /** Time of the reading, in milliseconds since the Unix epoch. */
  readonly timestampMs: number;
  readonly latitude: number;
  readonly longitude: number;
  /** Radius of uncertainty reported by the platform, in metres. */
  readonly accuracyMeters: number;
}

/** A Place of the Route, as far as the trigger rules are concerned. */
export interface TriggerPlace {
  readonly placeId: string;
  readonly latitude: number;
  readonly longitude: number;
  /** T2: a radius a Curator set for this Place; it wins over the adaptive one. */
  readonly radiusOverrideMeters: number | null;
  /** T10: the Place never starts its Story by itself. */
  readonly manual: boolean;
  /** The visit the Route plans at this Place, in seconds: the Visit rule takes a share of it. */
  readonly plannedVisitSeconds: number;
}

/**
 * T7: Places standing closer than two radii form a scene with one arrival.
 * A Place that stands alone is a scene of one.
 */
export interface TriggerScene {
  /** The identifier of the first Place of the scene in the order of the Route. */
  readonly sceneId: string;
  /** The Places of the scene, in the order of the Route. */
  readonly places: readonly TriggerPlace[];
}

/** Where the rules stand for one scene. */
export interface SceneProgress {
  /** True from a confirmed arrival until the Party has left (T4). */
  readonly present: boolean;
  /** Fixes in a row inside the radius, whatever their accuracy. */
  readonly nearFixes: number;
  /** Fixes in a row inside the radius with accuracy within the limit. */
  readonly sureFixes: number;
  /** Time of the first fix of the current run inside the radius. */
  readonly nearSinceMs: number | null;
  /** True once "are you at …?" was asked, until the Party has left. */
  readonly asked: boolean;
  /** Time of the arrival the present stay began with; the Visit rule counts the stay from it. */
  readonly arrivedAtMs: number | null;
}

/** Where the Party stands on the Route: what T8 and T9 decide from. */
export interface RouteProgress {
  /** The furthest scene arrived at, by its place in `scenes`; −1 before the first arrival. */
  readonly furthest: number;
  /** The scenes arrived at, at least once. */
  readonly reached: readonly string[];
  /** T8: the scenes passed without an arrival. */
  readonly passed: readonly string[];
  /** T8: the scene the Party heads for and has come near without arriving, until it goes away again. */
  readonly nearing: string | null;
}

/** The Stories of the Outing: what plays, what waits, what is offered (T6, `OUT-5`). */
export interface StoryProgress {
  /** `OUT-5`: whether a Story starts by itself; the person can switch it off. */
  readonly autoPlay: boolean;
  /** The Place whose Story plays now. */
  readonly playing: string | null;
  /** T6: the Places whose Stories wait, in order, behind the one playing. Never dropped. */
  readonly queue: readonly string[];
  /** T6: the Places whose Stories the Party walked on from before they played: "tell me on the way". */
  readonly offered: readonly string[];
}

/** How much of the Story of a Place has been heard, for the Visit rule. */
export interface Listening {
  readonly placeId: string;
  /** The length of the Story, as last reported. */
  readonly durationMs: number;
  /** Heard in all. */
  readonly heardMs: number;
  /** Heard within two radii of the Place. */
  readonly heardNearMs: number;
}

/**
 * Everything the rules remember between two inputs. It is plain data, so that
 * the app can store it and resume an Outing after a restart (`OUT-13`). It
 * holds positions — the Places and the last fix — and stays on the device.
 *
 * Nothing in it is ever reset by where the Party goes: straying from the Route,
 * however far, loses no Visit, no automatic start and nothing heard (`OUT-12`).
 */
export interface TriggerState {
  readonly rules: TriggerRules;
  readonly scenes: readonly TriggerScene[];
  /** One entry per scene, in the order of `scenes`. */
  readonly progress: readonly SceneProgress[];
  /** T4: Places whose automatic start was already used in this Outing. */
  readonly autoStarted: readonly string[];
  /** T10: manual Places the app was already told to prompt for. */
  readonly prompted: readonly string[];
  readonly lastFixTimestampMs: number | null;
  /** The last fix applied: what "within two radii" of the Visit rule is measured from. */
  readonly lastFix: PositionFix | null;
  readonly route: RouteProgress;
  readonly stories: StoryProgress;
  /** One entry per Place whose Story was heard, in the order they were first heard. */
  readonly listening: readonly Listening[];
  /** The Places with a Visit; each has one at most (`OUT-8`). */
  readonly visited: readonly string[];
}

/** How a Visit was decided (`OUT-8`). */
export type VisitMethod = 'stay' | 'story' | 'manual';

export type TriggerEvent =
  /**
   * T3: the Party has arrived at a scene. `autoStart` lists the Places whose
   * automatic start falls now, in order — each Place appears there at most
   * once per Outing (T4). `prompt` lists the manual Places to offer by hand
   * (T10). Whether a Story plays now or waits is said by the events that
   * follow: `story-start` and `story-queued`.
   */
  | {
      readonly type: 'arrived';
      readonly sceneId: string;
      readonly atMs: number;
      readonly placeIds: readonly string[];
      readonly autoStart: readonly string[];
      readonly prompt: readonly string[];
    }
  /** T3, `OUT-4`: the position is too uncertain to start; ask "are you at …?". */
  | {
      readonly type: 'ask';
      readonly sceneId: string;
      readonly atMs: number;
      readonly placeIds: readonly string[];
    }
  /** T4: the Party has gone beyond the leaving distance of the scene. */
  | { readonly type: 'left'; readonly sceneId: string; readonly atMs: number }
  /** T6, T7: play the Story of this Place now, by itself. */
  | { readonly type: 'story-start'; readonly placeId: string; readonly atMs: number }
  /** T6: a trigger fired while a Story plays: this Story waits behind it, never dropped. */
  | { readonly type: 'story-queued'; readonly placeId: string; readonly atMs: number }
  /** T6: the Party walked on before this waiting Story could play: offer "tell me on the way". */
  | { readonly type: 'tell-me-on-the-way'; readonly placeId: string; readonly atMs: number }
  /** T8: the Party passed the scene it was heading for: "skipped — listen anyway?". Nothing playing stops. */
  | {
      readonly type: 'passed';
      readonly sceneId: string;
      readonly placeIds: readonly string[];
      readonly atMs: number;
    }
  /**
   * T9: the Party arrived out of order, past scenes it has neither reached
   * nor passed. The arrival stands; replanning is offered, not imposed.
   */
  | {
      readonly type: 'replanning-offered';
      readonly sceneId: string;
      /** The Places of the scenes left behind, in the order of the Route. */
      readonly skipped: readonly string[];
      readonly atMs: number;
    }
  /**
   * `OUT-8`: a Visit, as the server may receive it — the Place, the time
   * rounded to five minutes, how it was decided and the share of its Story
   * heard, in per cent. Never a position.
   */
  | {
      readonly type: 'visit';
      readonly placeId: string;
      readonly roundedAtMs: number;
      readonly method: VisitMethod;
      readonly heardPercent: number;
    };

export interface TriggerStep {
  readonly state: TriggerState;
  readonly events: readonly TriggerEvent[];
}

export interface OutingSetup {
  readonly travelMode: TravelMode;
  readonly config: TriggerConfig;
  /** The Places of the Route, in its order. */
  readonly places: readonly TriggerPlace[];
  /** `OUT-5`: whether Stories start by themselves. On unless the person switched it off. */
  readonly autoPlay?: boolean;
}

/** The progress of a scene the Party is away from. */
export const AWAY: SceneProgress = {
  present: false,
  nearFixes: 0,
  sureFixes: 0,
  nearSinceMs: null,
  asked: false,
  arrivedAtMs: null,
};

/**
 * A working copy of the state that one input changes in place before it is
 * frozen into the next state. The given state itself is never touched.
 */
export interface Draft {
  readonly state: TriggerState;
  progress: SceneProgress[];
  autoStarted: string[];
  prompted: string[];
  route: {
    furthest: number;
    reached: string[];
    passed: string[];
    nearing: string | null;
  };
  stories: {
    autoPlay: boolean;
    playing: string | null;
    queue: string[];
    offered: string[];
  };
  listening: Listening[];
  visited: string[];
  events: TriggerEvent[];
}

export function draftOf(state: TriggerState): Draft {
  return {
    state,
    progress: [...state.progress],
    autoStarted: [...state.autoStarted],
    prompted: [...state.prompted],
    route: {
      furthest: state.route.furthest,
      reached: [...state.route.reached],
      passed: [...state.route.passed],
      nearing: state.route.nearing,
    },
    stories: {
      autoPlay: state.stories.autoPlay,
      playing: state.stories.playing,
      queue: [...state.stories.queue],
      offered: [...state.stories.offered],
    },
    listening: [...state.listening],
    visited: [...state.visited],
    events: [],
  };
}

/** Freezes a draft into the next state, with what else the input changed. */
export function stepOf(
  draft: Draft,
  changed: Partial<Pick<TriggerState, 'lastFix' | 'lastFixTimestampMs'>> = {},
): TriggerStep {
  return {
    state: {
      ...draft.state,
      ...changed,
      progress: draft.progress,
      autoStarted: draft.autoStarted,
      prompted: draft.prompted,
      route: { ...draft.route },
      stories: { ...draft.stories },
      listening: draft.listening,
      visited: draft.visited,
    },
    events: draft.events,
  };
}

/** The Place with this identifier, and the index of its scene; `null` when the Route has none. */
export function findPlace(
  state: TriggerState,
  placeId: string,
): { readonly place: TriggerPlace; readonly sceneIndex: number } | null {
  for (let sceneIndex = 0; sceneIndex < state.scenes.length; sceneIndex += 1) {
    const place = state.scenes[sceneIndex]?.places.find((item) => item.placeId === placeId);
    if (place !== undefined) return { place, sceneIndex };
  }
  return null;
}
