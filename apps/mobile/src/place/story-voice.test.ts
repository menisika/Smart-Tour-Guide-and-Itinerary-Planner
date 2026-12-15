import { describe, expect, it, vi } from 'vitest';

import { type SentenceSound, StoryVoice } from './story-voice';

function fakeSound() {
  let end: (() => void) | null = null;
  const loaded: { url: string; offsetMs: number }[] = [];
  let at = 0;
  const setRate = vi.fn<(rate: number) => void>();
  const sound: SentenceSound & { finish(): void; loaded: typeof loaded; at(ms: number): void } = {
    loaded,
    load(url, offsetMs) {
      loaded.push({ url, offsetMs });
      at = offsetMs;
    },
    play: vi.fn(),
    pause: vi.fn(),
    setRate,
    position: () => at,
    onEnd(listener) {
      end = listener;
      return () => {
        end = null;
      };
    },
    release: vi.fn(),
    finish() {
      end?.();
    },
    at(ms) {
      at = ms;
    },
  };
  return { sound, setRate };
}

const sentences = [
  { url: 'https://a/1.m4a', durationMs: 4000 },
  { url: 'https://a/2.m4a', durationMs: 6000 },
  { url: 'https://a/3.m4a', durationMs: 5000 },
];

describe('the voice of a Story: its text follows the audio (OUT-7, KNW-11)', () => {
  it('speaks the sentences in turn and says which one speaks, then ends', () => {
    const { sound } = fakeSound();
    const voice = new StoryVoice(sentences, sound);
    const heard: number[] = [];
    voice.onChange((now) => heard.push(now.sentence));
    voice.play();
    sound.finish();
    sound.finish();
    expect(voice.now()).toMatchObject({ sentence: 2, playing: true, totalMs: 15000 });
    sound.finish();
    expect(voice.now()).toMatchObject({ playing: false, ended: true, elapsedMs: 15000 });
    expect(heard).toEqual([0, 1, 2, 2]);
    expect(sound.loaded.map((one) => one.url)).toEqual([
      'https://a/1.m4a',
      'https://a/2.m4a',
      'https://a/3.m4a',
    ]);
  });

  it('goes back ten seconds across sentences, and plays again from the start once ended', () => {
    const { sound, setRate } = fakeSound();
    const voice = new StoryVoice(sentences, sound);
    voice.play();
    sound.finish();
    sound.finish();
    sound.at(3000);
    expect(voice.now().elapsedMs).toBe(13000);
    voice.back();
    expect(voice.now()).toMatchObject({ sentence: 0, elapsedMs: 3000 });
    expect(sound.loaded.at(-1)).toEqual({ url: 'https://a/1.m4a', offsetMs: 3000 });
    voice.faster();
    expect(voice.now().rate).toBe(1.25);
    expect(setRate).toHaveBeenLastCalledWith(1.25);
  });
});
