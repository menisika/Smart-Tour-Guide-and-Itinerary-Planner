import type { PlaceStory } from '@promenade/contracts';
import { useEffect, useMemo, useState } from 'react';

import { useTranslator } from '../i18n/LocaleProvider';
import { Player } from '../ui/player/Player';
import { createSentenceSound } from './sentence-sound';
import { type SentenceSound, StoryVoice, type VoiceNow } from './story-voice';

const clock = (ms: number): string => {
  const seconds = Math.round(ms / 1000);
  return `${String(Math.floor(seconds / 60))}:${String(seconds % 60).padStart(2, '0')}`;
};

export interface StoryPlayerProps {
  readonly narration: NonNullable<PlaceStory['narration']>;
  /** Told which sentence speaks, so that the text follows the audio; `null` once it is over. */
  readonly onSentence: (sentence: number | null) => void;
  /** The sound of a test; the platform's by default. */
  readonly sound?: () => SentenceSound;
}

/**
 * The voice of a Place's Story on its page (S1.11-01; `OUT-7`, `OUT-20`,
 * `KNW-11`): play and pause, back ten seconds, the rate; the sentence that
 * speaks is marked in the text.
 */
export function StoryPlayer({ narration, onSentence, sound }: StoryPlayerProps) {
  const { t } = useTranslator();
  const voice = useMemo(
    () => new StoryVoice(narration.sentences, (sound ?? createSentenceSound)()),
    [narration, sound],
  );
  const [now, setNow] = useState<VoiceNow>(() => voice.now());

  useEffect(() => {
    const stop = voice.onChange((changed) => {
      setNow(changed);
      onSentence(
        changed.ended || (!changed.playing && changed.elapsedMs === 0) ? null : changed.sentence,
      );
    });
    // The bars move while the voice speaks.
    const tick = setInterval(() => {
      const current = voice.now();
      if (current.playing) setNow(current);
    }, 250);
    return () => {
      clearInterval(tick);
      stop();
      voice.release();
      onSentence(null);
    };
  }, [voice, onSentence]);

  const state = now.playing ? 'playing' : now.ended ? 'ended' : 'paused';
  return (
    <Player
      bare
      state={state}
      voice={{
        elapsed: now.elapsedMs / 1000,
        total: now.totalMs / 1000,
        elapsedText: clock(now.elapsedMs),
        totalText: clock(now.totalMs),
        label: t('place.player.voice'),
      }}
      speed={t('place.player.rate', { rate: String(now.rate) })}
      labels={{
        speed: t('place.player.speed', { rate: String(now.rate) }),
        back10: t('place.player.back10'),
        play: now.ended ? t('place.player.again') : t('place.player.play'),
        pause: t('place.player.pause'),
        nextStory: t('place.player.again'),
        text: t('place.story'),
      }}
      onPlay={() => {
        voice.play();
      }}
      onPause={() => {
        voice.pause();
      }}
      onBack10={() => {
        voice.back();
      }}
      onSpeed={() => {
        voice.faster();
      }}
    />
  );
}
