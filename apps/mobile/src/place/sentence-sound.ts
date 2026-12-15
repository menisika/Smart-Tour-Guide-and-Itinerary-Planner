import { createAudioPlayer } from 'expo-audio';

import type { SentenceSound } from './story-voice';

/** The sound of a Story's sentences on the phone: expo-audio (ADR-0005). */
export function createSentenceSound(): SentenceSound {
  const player = createAudioPlayer(null, { updateInterval: 250 });
  const ends = new Set<() => void>();
  const subscription = player.addListener('playbackStatusUpdate', (status) => {
    if (status.didJustFinish) for (const listener of ends) listener();
  });
  return {
    load(url, offsetMs) {
      player.replace({ uri: url });
      if (offsetMs > 0) void player.seekTo(offsetMs / 1000);
    },
    play: () => {
      player.play();
    },
    pause: () => {
      player.pause();
    },
    setRate(rate) {
      player.setPlaybackRate(rate);
    },
    position: () => Math.round(player.currentTime * 1000),
    onEnd(listener) {
      ends.add(listener);
      return () => ends.delete(listener);
    },
    release() {
      subscription.remove();
      player.remove();
    },
  };
}
