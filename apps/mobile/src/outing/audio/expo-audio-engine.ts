import { createAudioPlaylist, setAudioModeAsync } from 'expo-audio';

import type { PlaybackEngine } from './playback-engine';
import { createPlaylistEngine } from './playlist-engine';

/** How often the playlist reports where it stands while it plays, in milliseconds. */
const REPORT_EVERY_MS = 500;

/** The playback engine of the application: a playlist of `expo-audio` (ADR-0005). */
export function createExpoAudioEngine(): PlaybackEngine {
  const playlist = createAudioPlaylist({ updateInterval: REPORT_EVERY_MS, loop: 'none' });
  return createPlaylistEngine(playlist, (mode) => setAudioModeAsync(mode));
}
