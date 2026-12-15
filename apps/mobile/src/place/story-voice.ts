/** The Narration of a Story: one audio file per sentence, in order, with how long each plays. */
export interface SentenceAudio {
  readonly url: string;
  readonly durationMs: number;
}

/** Where the voice is: the sentence it speaks, how far into the Story, and whether it plays. */
export interface VoiceNow {
  readonly sentence: number;
  readonly playing: boolean;
  readonly ended: boolean;
  readonly elapsedMs: number;
  readonly totalMs: number;
  readonly rate: number;
}

/** The one sound a Story voice drives: a sentence's file at a time. */
export interface SentenceSound {
  load(url: string, offsetMs: number): void;
  play(): void;
  pause(): void;
  setRate(rate: number): void;
  /** How far into the loaded file, in milliseconds. */
  position(): number;
  /** Calls back when the loaded file has played to its end; returns how to stop listening. */
  onEnd(listener: () => void): () => void;
  release(): void;
}

/** The rates of speech, in turn (`OUT-7`). */
export const RATES: readonly number[] = [1, 1.25, 1.5, 0.75];
const BACK_MS = 10_000;

/**
 * The voice of a Story (`OUT-7`, `KNW-11`): plays its sentences one after
 * another, says which sentence speaks — so the text follows the audio —,
 * pauses, goes back ten seconds across sentences, and changes the rate.
 */
export class StoryVoice {
  private sentence = 0;
  private playing = false;
  private ended = false;
  private rate = 1;
  private readonly stopListening: () => void;
  private readonly listeners = new Set<(now: VoiceNow) => void>();

  constructor(
    private readonly sentences: readonly SentenceAudio[],
    private readonly sound: SentenceSound,
  ) {
    this.stopListening = sound.onEnd(() => {
      this.advance();
    });
    if (sentences[0] !== undefined) sound.load(sentences[0].url, 0);
  }

  now(): VoiceNow {
    const before = this.sentences
      .slice(0, this.sentence)
      .reduce((sum, one) => sum + one.durationMs, 0);
    const totalMs = this.sentences.reduce((sum, one) => sum + one.durationMs, 0);
    const within = this.ended
      ? 0
      : Math.min(this.sound.position(), this.sentences[this.sentence]?.durationMs ?? 0);
    return {
      sentence: this.sentence,
      playing: this.playing,
      ended: this.ended,
      elapsedMs: this.ended ? totalMs : before + within,
      totalMs,
      rate: this.rate,
    };
  }

  onChange(listener: (now: VoiceNow) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  play(): void {
    if (this.ended) this.goTo(0, 0);
    this.playing = true;
    this.sound.play();
    this.tell();
  }

  pause(): void {
    this.playing = false;
    this.sound.pause();
    this.tell();
  }

  /** Back ten seconds, into the sentence before when this one began less than ten seconds ago. */
  back(): void {
    const target = Math.max(0, this.now().elapsedMs - BACK_MS);
    let start = 0;
    for (const [index, one] of this.sentences.entries()) {
      if (target < start + one.durationMs || index === this.sentences.length - 1) {
        this.goTo(index, target - start);
        break;
      }
      start += one.durationMs;
    }
    if (this.playing) this.sound.play();
    this.tell();
  }

  /** The next rate of speech, in turn. */
  faster(): void {
    this.rate = RATES[(RATES.indexOf(this.rate) + 1) % RATES.length] ?? 1;
    this.sound.setRate(this.rate);
    this.tell();
  }

  release(): void {
    this.stopListening();
    this.listeners.clear();
    this.sound.release();
  }

  private advance(): void {
    if (this.sentence + 1 >= this.sentences.length) {
      this.playing = false;
      this.ended = true;
      this.tell();
      return;
    }
    this.goTo(this.sentence + 1, 0);
    if (this.playing) this.sound.play();
    this.tell();
  }

  private goTo(index: number, offsetMs: number): void {
    const target = this.sentences[index];
    if (target === undefined) return;
    this.sentence = index;
    this.ended = false;
    this.sound.load(target.url, Math.max(0, offsetMs));
    this.sound.setRate(this.rate);
  }

  private tell(): void {
    const now = this.now();
    for (const listener of this.listeners) listener(now);
  }
}
