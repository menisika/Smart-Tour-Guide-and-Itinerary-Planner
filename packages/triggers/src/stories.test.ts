import { describe, expect, it } from 'vitest';

import { advanceAll, startOuting } from './advance.ts';
import { defaultTriggerConfig } from './config.ts';
import type { TriggerEvent } from './state.ts';
import { setAutoPlay, storyEnded, storyStartedByHand } from './stories.ts';
import { fixtures, nth } from './testing/fixtures.ts';
import { ended, fixOfEvent, runScript } from './testing/script.ts';

const STORY = new Set<TriggerEvent['type']>(['story-start', 'story-queued', 'tell-me-on-the-way']);
const stories = (events: readonly TriggerEvent[]) =>
  events.flatMap((event) =>
    STORY.has(event.type) && 'placeId' in event ? [`${event.type} ${event.placeId}`] : [],
  );

const begin = (places: Parameters<typeof startOuting>[0]['places'], autoPlay?: boolean) =>
  startOuting({
    travelMode: 'foot',
    config: defaultTriggerConfig,
    places,
    ...(autoPlay === undefined ? {} : { autoPlay }),
  });

describe('T6 — a Story that fires while another plays waits, and is never dropped', () => {
  it('onToTheNextPlace: the second Story waits behind the first', () => {
    const { places, track } = fixtures.onToTheNextPlace;

    expect(stories(runScript(places, track.fixes).events)).toEqual([
      'story-start place-a',
      'story-queued place-b',
    ]);
  });

  it('onToTheNextPlace: the waiting Story starts when the first ends', () => {
    const { places, track } = fixtures.onToTheNextPlace;
    const atB = fixOfEvent(places, track.fixes, 'arrived', 'place-b');
    const { events, state } = runScript(places, track.fixes, [
      { afterFix: atB + 2, input: ended('place-a') },
    ]);

    expect(stories(events)).toEqual([
      'story-start place-a',
      'story-queued place-b',
      'story-start place-b',
    ]);
    expect(state.stories).toMatchObject({ playing: 'place-b', queue: [], offered: [] });
  });

  it('onToTheNextPlace: nothing waits when the first Story ended before the arrival', () => {
    const { places, track } = fixtures.onToTheNextPlace;
    const atA = fixOfEvent(places, track.fixes, 'arrived', 'place-a');
    const { events } = runScript(places, track.fixes, [
      { afterFix: atA + 2, input: ended('place-a') },
    ]);

    expect(stories(events)).toEqual(['story-start place-a', 'story-start place-b']);
  });

  it('pastTheNextPlace: walking on offers the waiting Story as "tell me on the way"', () => {
    const { places, track } = fixtures.pastTheNextPlace;
    const { events, state } = runScript(places, track.fixes);

    expect(stories(events)).toEqual([
      'story-start place-a',
      'story-queued place-b',
      'tell-me-on-the-way place-b',
    ]);
    // The offer follows the leaving of the scene; what plays is not interrupted.
    const left = events.findIndex((event) => event.type === 'left' && event.sceneId === 'place-b');
    const offered = events.findIndex((event) => event.type === 'tell-me-on-the-way');
    expect(offered).toBe(left + 1);
    expect(state.stories).toMatchObject({ playing: 'place-a', queue: [], offered: ['place-b'] });
  });

  it('pastTheNextPlace: the offered Story does not start by itself when the first ends', () => {
    const { places, track } = fixtures.pastTheNextPlace;
    const { state } = runScript(places, track.fixes);
    const after = storyEnded(state, 'place-a', nth(track.fixes, -1).timestampMs + 1000);

    expect(after.events).toEqual([]);
    expect(after.state.stories).toMatchObject({ playing: null, offered: ['place-b'] });
  });

  it('twoPlacesCloseTogether: the Stories of a scene play one after another (T7)', () => {
    const { places, track } = fixtures.twoPlacesCloseTogether;
    const events = advanceAll(begin(places), track.fixes).events;

    expect(stories(events).slice(0, 2)).toEqual(['story-start place-a', 'story-queued place-b']);
  });

  it('manualPlace: a manual Place neither starts nor waits (T10)', () => {
    const { places, track } = fixtures.manualPlace;

    expect(stories(advanceAll(begin(places), track.fixes).events)).toEqual([]);
  });

  it('ignores the end of a Story that is not the one playing', () => {
    const { places, track } = fixtures.onToTheNextPlace;
    const { state } = runScript(places, track.fixes);

    expect(storyEnded(state, 'place-b', 1)).toEqual({ state, events: [] });
  });
});

describe('OUT-5 — automatic start can be switched off', () => {
  it('starts and queues nothing while it is off', () => {
    const { places, track } = fixtures.onToTheNextPlace;
    const { events, state } = runScript(places, track.fixes, [], begin(places, false));

    expect(stories(events)).toEqual([]);
    // The automatic start of each Place was spent at its arrival (T4).
    expect(state.autoStarted).toEqual(['place-a', 'place-b']);
  });

  it('keeps what waits when switched off, and starts it when switched on again', () => {
    const { places, track } = fixtures.onToTheNextPlace;
    const { state } = runScript(places, track.fixes);
    const off = setAutoPlay(state, false, 1).state;
    const afterEnd = storyEnded(off, 'place-a', 2);

    expect(afterEnd.events).toEqual([]);
    expect(afterEnd.state.stories).toMatchObject({ playing: null, queue: ['place-b'] });
    expect(setAutoPlay(afterEnd.state, true, 3).events).toEqual([
      { type: 'story-start', placeId: 'place-b', atMs: 3 },
    ]);
  });
});

describe('a Story started by hand', () => {
  it('plays, leaves the queue and the offers, and spends its automatic start', () => {
    const { places, track } = fixtures.pastTheNextPlace;
    const { state } = runScript(places, track.fixes);
    const byHand = storyStartedByHand(state, 'place-b').state;

    expect(byHand.stories).toMatchObject({ playing: 'place-b', queue: [], offered: [] });
    expect(byHand.autoStarted).toContain('place-b');
  });

  it('is not started again by itself on arrival', () => {
    const { places, track } = fixtures.onToTheNextPlace;
    const byHand = storyStartedByHand(begin(places), 'place-b').state;
    const { events } = runScript(places, track.fixes, [], byHand);

    // The Story of the first Place waits behind it, and is offered when the
    // Party walks on; the second Place's own Story is not started again.
    expect(stories(events)).toEqual(['story-queued place-a', 'tell-me-on-the-way place-a']);
  });

  it('changes nothing for a Place the Route does not have', () => {
    const state = begin(fixtures.onToTheNextPlace.places);
    expect(storyStartedByHand(state, 'place-unknown')).toEqual({ state, events: [] });
  });
});
