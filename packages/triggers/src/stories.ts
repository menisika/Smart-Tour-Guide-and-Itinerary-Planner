import {
  type Draft,
  draftOf,
  findPlace,
  stepOf,
  type TriggerState,
  type TriggerStep,
} from './state.ts';

/**
 * T6 and T7: the Stories whose automatic start fell at an arrival play one
 * after another. The first starts when nothing plays; every other waits in the
 * queue behind what plays, and is never dropped. With automatic start switched
 * off (`OUT-5`) nothing starts and nothing waits: the Stories are there to play
 * by hand.
 */
export function startOrQueue(draft: Draft, placeIds: readonly string[], atMs: number): void {
  if (!draft.stories.autoPlay) return;

  for (const placeId of placeIds) {
    if (draft.stories.playing === placeId || draft.stories.queue.includes(placeId)) continue;
    if (draft.stories.playing === null) {
      draft.stories.playing = placeId;
      draft.events.push({ type: 'story-start', placeId, atMs });
    } else {
      draft.stories.queue.push(placeId);
      draft.events.push({ type: 'story-queued', placeId, atMs });
    }
  }
}

/**
 * T6: the Party has left a scene. A Story of it that still waits would now
 * play away from its Place, so it leaves the queue and is offered as "tell me
 * on the way". What plays is not interrupted.
 */
export function offerWhatWaits(draft: Draft, sceneIndex: number, atMs: number): void {
  const scene = draft.state.scenes[sceneIndex];
  if (scene === undefined) return;

  for (const place of scene.places) {
    const waiting = draft.stories.queue.indexOf(place.placeId);
    if (waiting === -1) continue;
    draft.stories.queue.splice(waiting, 1);
    if (!draft.stories.offered.includes(place.placeId)) draft.stories.offered.push(place.placeId);
    draft.events.push({ type: 'tell-me-on-the-way', placeId: place.placeId, atMs });
  }
}

/** The first Story that waits starts, when nothing plays and automatic start is on. */
function startNext(draft: Draft, atMs: number): void {
  if (!draft.stories.autoPlay || draft.stories.playing !== null) return;
  const next = draft.stories.queue.shift();
  if (next === undefined) return;
  draft.stories.playing = next;
  draft.events.push({ type: 'story-start', placeId: next, atMs });
}

/**
 * The Story of a Place has ended — it was heard to the end, or the person
 * moved on to the next one. The first Story waiting behind it starts. A report
 * about a Story that is not the one playing changes nothing.
 */
export function storyEnded(state: TriggerState, placeId: string, atMs: number): TriggerStep {
  if (state.stories.playing !== placeId) return { state, events: [] };

  const draft = draftOf(state);
  draft.stories.playing = null;
  startNext(draft, atMs);
  return stepOf(draft);
}

/**
 * The person started the Story of a Place by hand — a prompted Place (T10),
 * "listen anyway" (T8), "tell me on the way" (T6), or any other. It is now the
 * one playing, it no longer waits nor is offered, and its automatic start is
 * spent (T4): arriving there later does not play it again by itself.
 */
export function storyStartedByHand(state: TriggerState, placeId: string): TriggerStep {
  if (findPlace(state, placeId) === null) return { state, events: [] };

  const draft = draftOf(state);
  draft.stories.playing = placeId;
  draft.stories.queue = draft.stories.queue.filter((id) => id !== placeId);
  draft.stories.offered = draft.stories.offered.filter((id) => id !== placeId);
  if (!draft.autoStarted.includes(placeId)) draft.autoStarted.push(placeId);
  return stepOf(draft);
}

/**
 * `OUT-5`: the person switched automatic start on or off. Switching it off
 * stops nothing that plays, and what waits keeps its place without starting;
 * switching it on again starts the first that waits, if nothing plays.
 */
export function setAutoPlay(state: TriggerState, autoPlay: boolean, atMs: number): TriggerStep {
  if (state.stories.autoPlay === autoPlay) return { state, events: [] };
  const draft = draftOf(state);
  draft.stories.autoPlay = autoPlay;
  startNext(draft, atMs);
  return stepOf(draft);
}
