/**
 * The playback engine of an Outing (ADR-0005, points 6 and 7; `OUT-5`,
 * `OUT-7`, `NFR-25`): it plays the Narrations of the Stories from files on
 * the device, with the lock screen and a headset in control, at a speed the
 * person chooses, and says what happens to the audio.
 *
 * This interface is all the rest of the application knows of it, so that a
 * native module can take its place if the device check (S1.3-11) finds
 * `expo-audio` wanting (ADR-0005, point 7).
 */
export interface PlaybackEngine {
  /**
   * How the engine treats the audio of other applications while a Story
   * plays; and, when it is given what the lock screen shows before the first
   * Story, the lock screen and its controls are taken at once — at the Start,
   * with the application in front — rather than at the first Story, which may
   * start behind a locked screen.
   */
  configure(otherAudio: OtherAudio, nowPlaying?: NowPlaying): Promise<void>;
  /** Makes this Narration the current one, at its start, without playing it. */
  load(narration: Narration): void;
  /** Plays the current Narration from where it stands. */
  play(): void;
  pause(): void;
  /** Moves to a moment of the current Narration, in milliseconds. */
  seek(positionMs: number): void;
  /** The rate of speech: 1 is as recorded, below is slower, above is faster (`OUT-7`). */
  setSpeed(rate: number): void;
  /**
   * Puts a Narration after the current one: where its end leads, and where
   * "next" on the lock screen or a headset goes.
   */
  cue(narration: Narration): void;
  /** Takes a Narration that waits out of the line. */
  uncue(id: string): void;
  /** Goes on to the first Narration that waits, if one does. */
  next(): void;
  /** What plays now, for the screen. */
  now(): PlaybackNow | null;
  /** Every event of the engine, in the order they happen. Returns what stops the listening. */
  onEvent(listener: (event: PlaybackEvent) => void): () => void;
  /** Ends playing and lets go of the lock screen. */
  release(): void;
}

/** What the lock screen shows of the Outing before a Story plays. */
export interface NowPlaying {
  readonly title: string;
  readonly album: string;
}

/** The audio of a Story: what the engine plays. */
export interface Narration {
  /** The Place the Story is about. */
  readonly id: string;
  /** A file shipped with the application (the number `require` gives) or the address of a file on the device. */
  readonly source: number | string;
  /** What the lock screen shows: the name of the Place… */
  readonly title: string;
  /** …and what it belongs to. */
  readonly album: string;
}

/**
 * What happens to other audio — music, another application's voice — while a
 * Story plays (§4.7: "lowered"). Which one holds on each phone is what the
 * device check finds; the answer is this setting, not a change of code.
 *
 * - `lower` — the other audio goes on, quieter;
 * - `pause` — the other audio stops until the Story ends. Lock-screen
 *   controls may need this one (ADR-0005, point 6).
 */
export type OtherAudio = 'lower' | 'pause';

export const OTHER_AUDIO: readonly OtherAudio[] = ['lower', 'pause'];

/** The step of rewinding, in milliseconds: what the key "back 10 s" and the lock screen do. */
export const REWIND_MS = 10_000;

/** The rates of speech the person steps through, slowest first; 1 is as recorded. */
export const SPEEDS: readonly number[] = [0.75, 1, 1.25, 1.5];

export interface PlaybackNow {
  readonly id: string;
  readonly playing: boolean;
  readonly positionMs: number;
  readonly durationMs: number;
  readonly rate: number;
}

/**
 * A change of the audio that the application did not ask for:
 *
 * - `lowered` — another application or the system made the Story quieter;
 * - `restored` — it is as loud again;
 * - `paused` — the Story stopped: a call, another application taking the
 *   audio, headphones coming out — or the person, on the lock screen or a
 *   headset, which `expo-audio` does not tell apart;
 * - `resumed` — it went on again, after a call or by the person's hand;
 * - `taken` — another application took the audio for good. `expo-audio`
 *   cannot tell this from `paused`; a native module would.
 */
export type AudioFocusChange = 'lowered' | 'restored' | 'paused' | 'resumed' | 'taken';

export type PlaybackEvent =
  /** The current Narration plays, as the application asked. */
  | { readonly type: 'playing'; readonly id: string; readonly positionMs: number }
  /** The current Narration stopped, as the application asked. */
  | { readonly type: 'paused'; readonly id: string; readonly positionMs: number }
  /** More of the Narration was heard: `heardMs` since the last progress, not counting a jump. */
  | {
      readonly type: 'progress';
      readonly id: string;
      readonly positionMs: number;
      readonly durationMs: number;
      readonly heardMs: number;
    }
  /** The Narration played to its end. */
  | { readonly type: 'finished'; readonly id: string }
  /** "Next" from the lock screen or a headset: the Narration that waited plays instead. */
  | { readonly type: 'skipped'; readonly from: string; readonly to: string }
  /** The audio changed from outside the application. */
  | { readonly type: 'focus'; readonly id: string; readonly change: AudioFocusChange }
  /** The platform refused something, or a Narration could not be read. */
  | { readonly type: 'error'; readonly message: string };
