import { advance, startOuting } from '../advance.ts';
import { defaultTriggerConfig } from '../config.ts';
import type {
  PositionFix,
  TriggerEvent,
  TriggerPlace,
  TriggerState,
  TriggerStep,
} from '../state.ts';
import { storyEnded } from '../stories.ts';
import { storyHeard } from '../visits.ts';

/** An input other than a fix — what the player reports, or the person's word — at a time. */
export type Input = (state: TriggerState, atMs: number) => TriggerStep;

/** An input given right after the fix at `afterFix` (from 0), at that fix's time. */
export interface Cue {
  readonly afterFix: number;
  readonly input: Input;
}

/** Walks an Outing of these Places along the fixes, giving each cued input in turn. */
export function runScript(
  places: readonly TriggerPlace[],
  fixes: readonly PositionFix[],
  cues: readonly Cue[] = [],
  start: TriggerState = startOuting({ travelMode: 'foot', config: defaultTriggerConfig, places }),
): { readonly state: TriggerState; readonly events: readonly TriggerEvent[] } {
  let state = start;
  const events: TriggerEvent[] = [];
  fixes.forEach((fix, index) => {
    const step = advance(state, fix);
    state = step.state;
    events.push(...step.events);
    for (const cue of cues) {
      if (cue.afterFix !== index) continue;
      const given = cue.input(state, fix.timestampMs);
      state = given.state;
      events.push(...given.events);
    }
  });
  return { state, events };
}

/** The player reports this much more of the Story of a Place heard. */
export const heard =
  (placeId: string, heardMs: number, durationMs: number): Input =>
  (state, atMs) =>
    storyHeard(state, { placeId, heardMs, durationMs, atMs });

/** The Story of a Place ended. */
export const ended =
  (placeId: string): Input =>
  (state, atMs) =>
    storyEnded(state, placeId, atMs);

/**
 * The index of the fix at which the first event of this type about this scene
 * or Place falls, when the fixes are walked with no other input.
 */
export function fixOfEvent(
  places: readonly TriggerPlace[],
  fixes: readonly PositionFix[],
  type: TriggerEvent['type'],
  id: string,
): number {
  const event = runScript(places, fixes).events.find(
    (item) =>
      item.type === type &&
      (('sceneId' in item && item.sceneId === id) || ('placeId' in item && item.placeId === id)),
  );
  if (event === undefined || !('atMs' in event)) throw new Error(`No ${type} of ${id}.`);
  const index = fixes.findIndex((fix) => fix.timestampMs === event.atMs);
  if (index === -1) throw new Error(`No fix at the ${type} of ${id}.`);
  return index;
}
