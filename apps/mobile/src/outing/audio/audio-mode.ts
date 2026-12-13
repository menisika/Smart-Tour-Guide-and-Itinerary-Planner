import type { OtherAudio } from './playback-engine';

/** The parts of the audio mode of `expo-audio` the engine sets. */
export interface AudioModeChoice {
  readonly playsInSilentMode: true;
  readonly shouldPlayInBackground: true;
  readonly interruptionMode: 'duckOthers' | 'doNotMix';
}

/**
 * The audio mode for a choice about other audio: a Story is heard with the
 * ringer silenced and with the screen locked (`NFR-25`); other audio is
 * lowered (`duckOthers`) or stopped until the Story ends (`doNotMix`), which
 * is what `expo-audio` asks for its lock-screen controls.
 */
export function audioModeFor(otherAudio: OtherAudio): AudioModeChoice {
  return {
    playsInSilentMode: true,
    shouldPlayInBackground: true,
    interruptionMode: otherAudio === 'lower' ? 'duckOthers' : 'doNotMix',
  };
}

/**
 * What §4.7 asks of other audio — lowered while a Story plays. The device
 * check (S1.3-11) answers whether that holds with lock-screen controls on
 * each phone; its answer changes this value, not the code.
 */
export const DEFAULT_OTHER_AUDIO: OtherAudio = 'lower';
