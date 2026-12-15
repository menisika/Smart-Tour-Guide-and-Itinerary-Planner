import type { SentenceSound } from './story-voice';

/** The sound of a Story's sentences on the web: the browser's own audio element. */
export function createSentenceSound(): SentenceSound {
  const audio = typeof Audio === 'undefined' ? null : new Audio();
  const ends = new Set<() => void>();
  const ended = () => {
    for (const listener of ends) listener();
  };
  audio?.addEventListener('ended', ended);
  return {
    load(url, offsetMs) {
      if (audio === null) return;
      const rate = audio.playbackRate;
      audio.src = url;
      audio.playbackRate = rate;
      audio.defaultPlaybackRate = rate;
      if (offsetMs > 0) {
        audio.addEventListener(
          'loadedmetadata',
          () => {
            audio.currentTime = offsetMs / 1000;
          },
          { once: true },
        );
      }
    },
    play: () => {
      void audio?.play().catch(() => undefined);
    },
    pause: () => {
      audio?.pause();
    },
    setRate(rate) {
      if (audio === null) return;
      audio.playbackRate = rate;
      audio.defaultPlaybackRate = rate;
    },
    position: () => Math.round((audio?.currentTime ?? 0) * 1000),
    onEnd(listener) {
      ends.add(listener);
      return () => ends.delete(listener);
    },
    release() {
      audio?.removeEventListener('ended', ended);
      audio?.pause();
      audio?.removeAttribute('src');
    },
  };
}
