import { listeners } from '../listeners';
import { audioModeFor, type AudioModeChoice } from './audio-mode';
import {
  type Narration,
  type NowPlaying,
  type OtherAudio,
  type PlaybackEngine,
  type PlaybackEvent,
  type PlaybackNow,
} from './playback-engine';
import {
  command,
  type Command,
  type Effect,
  initialMachine,
  type MachineState,
  observe,
  type Transition,
} from './playback-machine';

/** What the playlist of `expo-audio` reports: the part of `AudioPlaylistStatus` the engine reads. */
export interface PlaylistStatus {
  readonly currentIndex: number;
  readonly playing: boolean;
  /** Seconds. */
  readonly currentTime: number;
  /** Seconds. */
  readonly duration: number;
  readonly volume: number;
  readonly didJustFinish: boolean;
}

/** The part of the playlist of `expo-audio` the engine drives. */
export interface PlaylistLike {
  add(source: { readonly uri: string } | number): void;
  remove(index: number): void;
  skipTo(index: number): void;
  play(): void;
  pause(): void;
  seekTo(seconds: number): Promise<void>;
  playbackRate: number;
  setActiveForLockScreen(
    active: boolean,
    metadata?: { title?: string; albumTitle?: string },
    options?: {
      showSeekBackward?: boolean;
      showNextTrack?: boolean;
      showSeekForward?: boolean;
      seekBackwardIntervalSeconds?: number;
    },
  ): void;
  updateLockScreenMetadata(metadata: { title?: string; albumTitle?: string }): void;
  clearLockScreenControls(): void;
  addListener(
    event: 'playlistStatusUpdate',
    listener: (status: PlaylistStatus) => void,
  ): { remove(): void };
  destroy(): void;
}

/** The lock screen and a headset: play and pause, back ten seconds, and the next Story (`OUT-5`, `OUT-7`). */
export const LOCK_SCREEN_CONTROLS = {
  showSeekBackward: true,
  showNextTrack: true,
  seekBackwardIntervalSeconds: 10,
} as const;

/**
 * The playback engine over a playlist of `expo-audio`: the line of the
 * player is the Narrations heard, the current one, and those that wait; the
 * state machine (`playback-machine.ts`) decides, and this file only carries
 * its effects to the playlist and the playlist's reports back to it.
 */
export function createPlaylistEngine(
  playlist: PlaylistLike,
  setAudioMode: (mode: AudioModeChoice) => Promise<void>,
): PlaybackEngine {
  const events = listeners<PlaybackEvent>();
  const narrations = new Map<string, Narration>();
  let state: MachineState = initialMachine;
  let onLockScreen = false;
  let released = false;

  const fail = (error: unknown) => {
    events.emit({ type: 'error', message: error instanceof Error ? error.message : String(error) });
  };

  const lockScreenMetadata = (id: string) => {
    const narration = narrations.get(id);
    return { title: narration?.title ?? id, albumTitle: narration?.album ?? '' };
  };

  const apply = (effect: Effect) => {
    switch (effect.op) {
      case 'add': {
        const narration = narrations.get(effect.id);
        if (narration === undefined) throw new Error(`No Narration ${effect.id}.`);
        playlist.add(
          typeof narration.source === 'string' ? { uri: narration.source } : narration.source,
        );
        return;
      }
      case 'remove':
        playlist.remove(effect.index);
        return;
      case 'skipTo':
        playlist.skipTo(effect.index);
        return;
      case 'play':
        playlist.play();
        return;
      case 'pause':
        playlist.pause();
        return;
      case 'seek':
        playlist.seekTo(effect.positionMs / 1000).catch(fail);
        return;
      case 'rate':
        playlist.playbackRate = effect.rate;
        return;
      case 'metadata':
        if (onLockScreen) {
          playlist.updateLockScreenMetadata(lockScreenMetadata(effect.id));
        } else {
          playlist.setActiveForLockScreen(
            true,
            lockScreenMetadata(effect.id),
            LOCK_SCREEN_CONTROLS,
          );
          onLockScreen = true;
        }
        return;
    }
  };

  const run = (transition: Transition) => {
    state = transition.state;
    for (const effect of transition.effects) {
      try {
        apply(effect);
      } catch (error) {
        fail(error);
      }
    }
    for (const event of transition.events) events.emit(event);
  };

  const ask = (asked: Command) => {
    if (!released) run(command(state, asked));
  };

  const subscription = playlist.addListener('playlistStatusUpdate', (status) => {
    if (released) return;
    run(
      observe(state, {
        index: status.currentIndex,
        playing: status.playing,
        positionMs: Math.round(status.currentTime * 1000),
        durationMs: Math.round(status.duration * 1000),
        volume: status.volume,
        didJustFinish: status.didJustFinish,
      }),
    );
  });

  return {
    configure: async (otherAudio: OtherAudio, nowPlaying?: NowPlaying) => {
      try {
        await setAudioMode(audioModeFor(otherAudio));
      } catch (error) {
        fail(error);
      }
      if (nowPlaying === undefined || onLockScreen || released) return;
      try {
        playlist.setActiveForLockScreen(
          true,
          { title: nowPlaying.title, albumTitle: nowPlaying.album },
          LOCK_SCREEN_CONTROLS,
        );
        onLockScreen = true;
      } catch (error) {
        fail(error);
      }
    },
    load: (narration) => {
      narrations.set(narration.id, narration);
      ask({ kind: 'load', id: narration.id });
    },
    play: () => {
      ask({ kind: 'play' });
    },
    pause: () => {
      ask({ kind: 'pause' });
    },
    seek: (positionMs) => {
      ask({ kind: 'seek', positionMs });
    },
    setSpeed: (rate) => {
      ask({ kind: 'speed', rate });
    },
    cue: (narration) => {
      narrations.set(narration.id, narration);
      ask({ kind: 'cue', id: narration.id });
    },
    uncue: (id) => {
      ask({ kind: 'uncue', id });
    },
    next: () => {
      ask({ kind: 'next' });
    },
    now: (): PlaybackNow | null => {
      const id = state.items[state.index];
      if (id === undefined) return null;
      return {
        id,
        playing: state.playing,
        positionMs: state.positionMs,
        durationMs: state.durationMs,
        rate: state.rate,
      };
    },
    onEvent: (listener) => events.add(listener),
    release: () => {
      if (released) return;
      released = true;
      subscription.remove();
      try {
        if (onLockScreen) playlist.clearLockScreenControls();
        playlist.pause();
        playlist.destroy();
      } catch (error) {
        fail(error);
      }
    },
  };
}
