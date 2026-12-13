import { describe, expect, it, vi } from 'vitest';

import type { PlaybackEvent } from './playback-engine';
import {
  createPlaylistEngine,
  LOCK_SCREEN_CONTROLS,
  type PlaylistLike,
  type PlaylistStatus,
} from './playlist-engine';

function fakePlaylist() {
  const calls: unknown[][] = [];
  let report: ((status: PlaylistStatus) => void) | null = null;
  const record =
    (name: string) =>
    (...args: unknown[]) => {
      calls.push([name, ...args]);
    };
  const playlist: PlaylistLike = {
    add: record('add'),
    remove: record('remove'),
    skipTo: record('skipTo'),
    play: record('play'),
    pause: record('pause'),
    seekTo: (seconds) => {
      calls.push(['seekTo', seconds]);
      return Promise.resolve();
    },
    set playbackRate(rate: number) {
      calls.push(['playbackRate', rate]);
    },
    get playbackRate() {
      return 1;
    },
    setActiveForLockScreen: record('setActiveForLockScreen'),
    updateLockScreenMetadata: record('updateLockScreenMetadata'),
    clearLockScreenControls: record('clearLockScreenControls'),
    addListener: (_event, listener) => {
      report = listener;
      return { remove: () => calls.push(['unsubscribed']) };
    },
    destroy: record('destroy'),
  };
  const status = (value: Partial<PlaylistStatus>) =>
    report?.({
      currentIndex: 0,
      playing: false,
      currentTime: 0,
      duration: 60,
      volume: 1,
      didJustFinish: false,
      ...value,
    });
  return { playlist, calls, status };
}

const narration = (id: string) => ({
  id,
  source: `file:///outing-check/${id}.wav`,
  title: `Story of ${id}`,
  album: 'Test outing',
});

describe('the engine over a playlist of expo-audio', () => {
  it('sets the audio mode of the choice about other audio', async () => {
    const { playlist } = fakePlaylist();
    const setMode = vi.fn((_mode: unknown) => Promise.resolve());
    const engine = createPlaylistEngine(playlist, setMode);

    await engine.configure('lower');
    await engine.configure('pause');
    expect(setMode.mock.calls.map(([mode]) => mode)).toEqual([
      { playsInSilentMode: true, shouldPlayInBackground: true, interruptionMode: 'duckOthers' },
      { playsInSilentMode: true, shouldPlayInBackground: true, interruptionMode: 'doNotMix' },
    ]);
  });

  it('takes the lock screen at the Start when told what it shows, once', async () => {
    const { playlist, calls } = fakePlaylist();
    const engine = createPlaylistEngine(playlist, () => Promise.resolve());

    await engine.configure('pause', { title: 'The outing is under way', album: 'Device check' });
    engine.load(narration('place-a'));

    expect(calls).toEqual([
      [
        'setActiveForLockScreen',
        true,
        { title: 'The outing is under way', albumTitle: 'Device check' },
        LOCK_SCREEN_CONTROLS,
      ],
      ['add', { uri: 'file:///outing-check/place-a.wav' }],
      ['skipTo', 0],
      ['updateLockScreenMetadata', { title: 'Story of place-a', albumTitle: 'Test outing' }],
    ]);
  });

  it('plays a Narration from its file, and gives the lock screen its controls once', () => {
    const { playlist, calls } = fakePlaylist();
    const engine = createPlaylistEngine(playlist, () => Promise.resolve());

    engine.load(narration('place-a'));
    engine.play();
    engine.cue(narration('place-b'));
    engine.next();

    expect(calls).toEqual([
      ['add', { uri: 'file:///outing-check/place-a.wav' }],
      ['skipTo', 0],
      [
        'setActiveForLockScreen',
        true,
        { title: 'Story of place-a', albumTitle: 'Test outing' },
        LOCK_SCREEN_CONTROLS,
      ],
      ['play'],
      ['add', { uri: 'file:///outing-check/place-b.wav' }],
      ['skipTo', 1],
      ['updateLockScreenMetadata', { title: 'Story of place-b', albumTitle: 'Test outing' }],
    ]);
  });

  it('reads the reports of the playlist in seconds as milliseconds', () => {
    const { playlist, status } = fakePlaylist();
    const engine = createPlaylistEngine(playlist, () => Promise.resolve());
    const events: PlaybackEvent[] = [];
    engine.onEvent((event) => events.push(event));

    engine.load(narration('place-a'));
    engine.play();
    status({ playing: true, currentTime: 0.5 });
    status({ playing: true, currentTime: 1.25, volume: 0.5 });

    expect(events).toEqual([
      { type: 'playing', id: 'place-a', positionMs: 500 },
      { type: 'progress', id: 'place-a', positionMs: 1250, durationMs: 60_000, heardMs: 750 },
      { type: 'focus', id: 'place-a', change: 'lowered' },
    ]);
    expect(engine.now()).toEqual({
      id: 'place-a',
      playing: true,
      positionMs: 1250,
      durationMs: 60_000,
      rate: 1,
    });
  });

  it('reports what the platform refuses, and goes on', () => {
    const { playlist } = fakePlaylist();
    playlist.play = () => {
      throw new Error('cannotInterruptOthers');
    };
    const engine = createPlaylistEngine(playlist, () => Promise.resolve());
    const events: PlaybackEvent[] = [];
    engine.onEvent((event) => events.push(event));

    engine.load(narration('place-a'));
    engine.play();
    expect(events).toEqual([{ type: 'error', message: 'cannotInterruptOthers' }]);
  });

  it('lets go of the lock screen and the playlist when released, and hears no more', () => {
    const { playlist, calls, status } = fakePlaylist();
    const engine = createPlaylistEngine(playlist, () => Promise.resolve());
    const events: PlaybackEvent[] = [];
    engine.onEvent((event) => events.push(event));

    engine.load(narration('place-a'));
    engine.release();
    status({ playing: true, currentTime: 1 });
    engine.play();

    expect(calls.slice(-4)).toEqual([
      ['unsubscribed'],
      ['clearLockScreenControls'],
      ['pause'],
      ['destroy'],
    ]);
    expect(events).toEqual([]);
  });
});
