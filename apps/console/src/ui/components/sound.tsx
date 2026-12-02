import type { ReactNode } from 'react';

import { Icon } from '../Icon.tsx';

/** The combining acute accent that marks the stressed vowel of a word. */
const ACUTE = '\u0301';
// eslint-disable-next-line promenade/no-literal-text -- the vowels a stress mark stands on: letters to look for, not a text to read
const VOWELS = 'аеёиоуыэюяАЕЁИОУЫЭЮЯ';

/**
 * The letters of a word as one sees them, each with whether it carries the
 * stress: a vowel and its accent are one letter.
 */
const lettersOf = (word: string) =>
  Array.from(new Intl.Segmenter().segment(word.normalize('NFC')), ({ segment }) => ({
    letter: segment.replace(ACUTE, ''),
    stressed: segment.includes(ACUTE),
  }));

/** How many bars stand for the voice. */
const BARS = 56;

const clock = (seconds: number) =>
  `${String(Math.floor(seconds / 60))}:${String(Math.round(seconds) % 60).padStart(2, '0')}`;

/**
 * A recording that can be played: a key, a name, the voice as bars with the
 * played part in the colour of the line, and its length.
 */
export function Audio({
  title,
  note,
  seconds,
  played = 0,
  playing = false,
  say,
  seed = 0,
  tags,
  tools,
}: {
  readonly title: string;
  readonly note?: string;
  /** The length of the recording. */
  readonly seconds: number;
  /** How much is played, from 0 to 1. */
  readonly played?: number;
  readonly playing?: boolean;
  /** The name of the key: "play" or "pause". */
  readonly say: string;
  /** Which outline the voice takes. */
  readonly seed?: number;
  /** What a check of the recording found. */
  readonly tags?: ReactNode;
  /** What can be done to the recording. */
  readonly tools?: ReactNode;
}) {
  const done = Math.round(played * BARS);
  return (
    <div className={`cs-audio${playing ? ' is-playing' : ''}`}>
      <button type="button" className="cs-audio-key" aria-label={`${say}: ${title}`}>
        <Icon name={playing ? 'pause' : 'play'} size="small" />
      </button>
      <div className="cs-audio-words">
        <b>{title}</b>
        {note === undefined ? null : <small>{note}</small>}
        {tags}
      </div>
      <div className="cs-audio-wave" aria-hidden="true">
        {Array.from({ length: BARS }, (_, i) => {
          // A fixed, uneven outline: speech, not a pattern drawn anew on every load.
          const level =
            0.24 + 0.76 * Math.abs(Math.sin((i + seed) * 1.7) * Math.cos(i * 0.61 + seed));
          return (
            <i
              key={i}
              className={i < done ? 'is-played' : undefined}
              style={{ height: `${String(Math.round(level * 100))}%` }}
            />
          );
        })}
      </div>
      <span className="cs-audio-time">
        {clock(seconds * played)} / {clock(seconds)}
      </span>
      {tools}
    </div>
  );
}

/**
 * A word as it is said: the stressed vowel carries a stroke and a line under
 * it, drawn here and not left to a combining accent, which few faces place
 * well.
 */
export function Accented({
  word,
}: {
  /** The stress as a combining acute accent after the vowel. */
  readonly word: string;
}) {
  return (
    <span className="cs-word">
      {lettersOf(word).map(({ letter, stressed }, i) =>
        stressed ? <u key={i}>{letter}</u> : letter,
      )}
    </span>
  );
}

/** Each letter of a word, and for a vowel its number, counted from the start. */
function boardOf(word: string) {
  const board: { letter: string; stressed: boolean; vowel?: number }[] = [];
  let vowels = 0;
  for (const key of lettersOf(word)) {
    if (VOWELS.includes(key.letter)) {
      vowels += 1;
      board.push({ ...key, vowel: vowels });
    } else board.push(key);
  }
  return board;
}

/**
 * A word with its stress, on a board of letters: every vowel is a key, the
 * stressed one is filled and carries the stroke.
 */
export function Stress({
  name,
  word,
  say,
  onChoose,
}: {
  readonly name: string;
  /** The stress as a combining acute accent after the vowel, or none. */
  readonly word: string;
  /** The name of the key of a vowel: the letter, and which vowel of the word it is. */
  readonly say: (letter: string, n: number) => string;
  readonly onChoose?: (n: number) => void;
}) {
  const board = boardOf(word);
  return (
    <div className="cs-stress" role="radiogroup" aria-label={name}>
      {board.map(({ letter, stressed, vowel }, i) =>
        vowel === undefined ? (
          <span key={i}>{letter}</span>
        ) : (
          <button
            key={i}
            type="button"
            role="radio"
            aria-checked={stressed}
            aria-label={say(letter, vowel)}
            onClick={
              onChoose &&
              (() => {
                onChoose(vowel);
              })
            }
          >
            {letter}
          </button>
        ),
      )}
    </div>
  );
}
