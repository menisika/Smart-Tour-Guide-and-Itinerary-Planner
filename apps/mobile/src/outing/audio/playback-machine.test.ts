import { describe, expect, it } from 'vitest';

import type { PlaybackEvent } from './playback-engine';
import {
  command,
  type Command,
  type Effect,
  initialMachine,
  type MachineState,
  observe,
  type PlayerStatus,
} from './playback-machine';

/** Runs commands and reports in turn, gathering what follows. */
function drive(steps: readonly (Command | Partial<PlayerStatus>)[], from = initialMachine) {
  let state: MachineState = from;
  const events: PlaybackEvent[] = [];
  const effects: Effect[] = [];
  let last: PlayerStatus = {
    index: -1,
    playing: false,
    positionMs: 0,
    durationMs: 0,
    volume: 1,
    didJustFinish: false,
  };
  for (const step of steps) {
    if ('kind' in step) {
      const next = command(state, step);
      state = next.state;
      events.push(...next.events);
      effects.push(...next.effects);
    } else {
      last = { ...last, didJustFinish: false, ...step };
      const next = observe(state, last);
      state = next.state;
      events.push(...next.events);
      effects.push(...next.effects);
    }
  }
  return { state, events, effects };
}

const STORY = 60_000;
/** A Story loaded and playing for a second. */
const playing = [
  { kind: 'load', id: 'place-a' },
  { kind: 'play' },
  { index: 0, playing: true, positionMs: 500, durationMs: STORY },
  { positionMs: 1000 },
] as const;

describe('loading and playing', () => {
  it('adds the Narration to the line, moves to it, shows it on the lock screen and plays', () => {
    const { effects, events } = drive(playing);

    expect(effects).toEqual([
      { op: 'add', id: 'place-a' },
      { op: 'skipTo', index: 0 },
      { op: 'metadata', id: 'place-a' },
      { op: 'play' },
    ]);
    expect(events.filter((event) => event.type !== 'progress')).toEqual([
      { type: 'playing', id: 'place-a', positionMs: 500 },
    ]);
  });

  it('loading the current Narration again goes back to its start', () => {
    const { effects } = drive([...playing, { kind: 'load', id: 'place-a' }]);
    expect(effects.at(-1)).toEqual({ op: 'seek', positionMs: 0 });
  });

  it('passes over what the player says of the Narration before, until the move is made', () => {
    const { events, state } = drive([
      ...playing,
      { kind: 'load', id: 'place-b' },
      // Still the first Narration: a report sent before the move took effect.
      { index: 0, playing: true, positionMs: 1500 },
      { index: 1, playing: true, positionMs: 200, durationMs: STORY },
    ]);

    expect(events.filter((event) => event.type === 'skipped' || event.type === 'finished')).toEqual(
      [],
    );
    expect(state.index).toBe(1);
  });

  it('plays nothing before a Narration is loaded', () => {
    expect(drive([{ kind: 'play' }]).effects).toEqual([]);
  });
});

describe('listening, at every speed (OUT-7)', () => {
  it('counts what the position moved on by while it played', () => {
    const { events } = drive([...playing, { positionMs: 1500 }, { positionMs: 2000 }]);
    const heard = events.flatMap((event) => (event.type === 'progress' ? [event.heardMs] : []));

    expect(heard).toEqual([500, 500, 500]);
  });

  it('does not count a jump of the position as heard', () => {
    const { events } = drive([
      ...playing,
      { kind: 'seek', positionMs: 40_000 },
      { positionMs: 40_500 },
    ]);
    const heard = events.flatMap((event) => (event.type === 'progress' ? [event.heardMs] : []));

    expect(heard).toEqual([500, 500]);
  });

  it('sets the rate of speech, and counts what is heard faster', () => {
    const { effects, events, state } = drive([
      ...playing,
      { kind: 'speed', rate: 1.5 },
      { positionMs: 1750 },
    ]);

    expect(effects.at(-1)).toEqual({ op: 'rate', rate: 1.5 });
    expect(state.rate).toBe(1.5);
    expect(events.at(-1)).toMatchObject({ type: 'progress', heardMs: 750 });
  });

  it('rewinds by seeking back, slower, and counts nothing of it as heard', () => {
    const { events, effects } = drive([
      ...playing,
      { kind: 'speed', rate: 0.75 },
      { kind: 'seek', positionMs: -9000 },
      { positionMs: 375 },
    ]);

    expect(effects.filter((effect) => effect.op === 'seek')).toEqual([
      { op: 'seek', positionMs: 0 },
    ]);
    expect(events.at(-1)).toMatchObject({ type: 'progress', heardMs: 375 });
  });
});

describe('a phone call: paused, and resumed after it (§4.7)', () => {
  const call = [
    ...playing,
    { playing: false, positionMs: 1200 },
    { playing: true, positionMs: 1200 },
  ];

  it('reports the pause and the resumption as changes of the audio from outside', () => {
    const { events } = drive(call);
    const focus = events.filter((event) => event.type === 'focus');

    expect(focus).toEqual([
      { type: 'focus', id: 'place-a', change: 'paused' },
      { type: 'focus', id: 'place-a', change: 'resumed' },
    ]);
  });

  it('asks the player for nothing: the platform pauses and resumes it', () => {
    const before = drive(playing).effects.length;
    expect(drive(call).effects).toHaveLength(before);
  });

  it('counts nothing of the call as heard', () => {
    const { events } = drive([...call, { positionMs: 1700 }]);
    const heard = events.flatMap((event) => (event.type === 'progress' ? [event.heardMs] : []));
    expect(heard).toEqual([500, 500]);
  });
});

describe('headphones come out: paused, never on the loudspeaker', () => {
  const unplugged = [...playing, { playing: false, positionMs: 1200 }, { positionMs: 1200 }];

  it('reports the pause, and plays nothing by itself afterwards', () => {
    const { events, effects } = drive([...unplugged, { volume: 1 }, { volume: 1 }]);

    expect(events.filter((event) => event.type === 'focus')).toEqual([
      { type: 'focus', id: 'place-a', change: 'paused' },
    ]);
    expect(effects.filter((effect) => effect.op === 'play')).toHaveLength(1);
  });

  it('plays again only when the person asks, and then by the application', () => {
    const { events } = drive([...unplugged, { kind: 'play' }, { playing: true, positionMs: 1300 }]);
    expect(events.at(-1)).toEqual({ type: 'playing', id: 'place-a', positionMs: 1300 });
  });
});

describe('the audio of other applications', () => {
  it('reports the Story lowered by another application, and restored', () => {
    const { events } = drive([...playing, { volume: 0.5 }, { volume: 0.5 }, { volume: 1 }]);

    expect(events.filter((event) => event.type === 'focus')).toEqual([
      { type: 'focus', id: 'place-a', change: 'lowered' },
      { type: 'focus', id: 'place-a', change: 'restored' },
    ]);
  });

  it('tells the pause the application asked for from one from outside', () => {
    const { events } = drive([...playing, { kind: 'pause' }, { playing: false, positionMs: 1100 }]);
    expect(events.at(-1)).toEqual({ type: 'paused', id: 'place-a', positionMs: 1100 });
  });

  it('reports a play from the lock screen after the application paused as from outside', () => {
    const { events } = drive([
      ...playing,
      { kind: 'pause' },
      { playing: false, positionMs: 1100 },
      { playing: true, positionMs: 1100 },
    ]);
    expect(events.at(-1)).toEqual({ type: 'focus', id: 'place-a', change: 'resumed' });
  });
});

describe('the end of a Story, and the next one', () => {
  const nearEnd = [
    ...playing,
    { kind: 'cue', id: 'place-b' },
    { positionMs: STORY - 600 },
  ] as const;

  it('reports the end once when the line ends there', () => {
    const { events } = drive([
      ...playing,
      { positionMs: STORY - 600 },
      { playing: false, positionMs: STORY, didJustFinish: true },
      { playing: false, positionMs: STORY },
    ]);
    expect(events.filter((event) => event.type === 'finished')).toEqual([
      { type: 'finished', id: 'place-a' },
    ]);
  });

  it('moves on by itself to the Narration that waits, and shows it on the lock screen', () => {
    const { events, effects, state } = drive([
      ...nearEnd,
      { index: 1, playing: true, positionMs: 300, durationMs: STORY },
    ]);

    expect(events.filter((event) => event.type === 'finished' || event.type === 'skipped')).toEqual(
      [{ type: 'finished', id: 'place-a' }],
    );
    expect(effects.at(-1)).toEqual({ op: 'metadata', id: 'place-b' });
    expect(state.index).toBe(1);
  });

  it('reports "next" from the lock screen or a headset as a skip', () => {
    const { events } = drive([
      ...playing,
      { kind: 'cue', id: 'place-b' },
      { index: 1, playing: true, positionMs: 100, durationMs: STORY },
    ]);
    expect(events.filter((event) => event.type === 'skipped')).toEqual([
      { type: 'skipped', from: 'place-a', to: 'place-b' },
    ]);
  });

  it('goes on to what waits when the application asks', () => {
    const { effects, state } = drive([
      ...playing,
      { kind: 'cue', id: 'place-b' },
      { kind: 'next' },
    ]);

    expect(effects.slice(-2)).toEqual([
      { op: 'skipTo', index: 1 },
      { op: 'metadata', id: 'place-b' },
    ]);
    expect(state.index).toBe(1);
  });

  it('cues a Narration once, takes back only one that waits, and goes nowhere when nothing waits', () => {
    const { effects } = drive([
      ...playing,
      { kind: 'cue', id: 'place-b' },
      { kind: 'cue', id: 'place-b' },
      { kind: 'cue', id: 'place-a' },
      { kind: 'uncue', id: 'place-a' },
      { kind: 'uncue', id: 'place-b' },
      { kind: 'next' },
    ]);

    expect(effects.slice(4)).toEqual([
      { op: 'add', id: 'place-b' },
      { op: 'remove', index: 1 },
    ]);
  });
});
