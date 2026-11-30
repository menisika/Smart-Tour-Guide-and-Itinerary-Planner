import { View } from 'react-native';

import { Txt } from '../base/Txt';
import { useTheme } from '../theme/theme';
import type { TypeRole } from '../tokens.generated';

/** The rule beside the sentence being spoken, and the room it takes. */
const RULE = { width: 3, inset: 14, nudge: 4 } as const;

export interface Sentence {
  readonly text: string;
  /** When the voice reaches it, in seconds. */
  readonly startsAt: number;
}

export interface StoryTextProps {
  readonly sentences: readonly Sentence[];
  /** The sentence being spoken; -1 when nothing is spoken yet. */
  readonly current: number;
  /** Where the voice is, in seconds. */
  readonly elapsed: number;
  readonly total: number;
  /** The first sentence shown: what was spoken before it has scrolled away. */
  readonly from: number;
  /** The page is open in full: the Story is set a size larger. */
  readonly large?: boolean;
  /** The mark of the footnote that names the source. */
  readonly mark: string;
}

/**
 * The text of a Story as the guide's page has it (design/system/parts/story.js,
 * `storyText`): prose, the sentence being spoken marked by a rule, and inside
 * it the words already said in full ink. A sentence not being spoken keeps
 * the contrast of text: it is still read by those who cannot hear it.
 */
export function StoryText({
  sentences,
  current,
  elapsed,
  total,
  from,
  large = false,
  mark,
}: StoryTextProps) {
  const theme = useTheme();
  const type: TypeRole = large ? 'guideBodyL' : 'guideBody';
  const said = sentences.slice(from, Math.max(from, current)).map((s) => s.text);
  const after = current < 0 ? [] : sentences.slice(current + 1).map((s) => s.text);
  const spoken = sentences[current];

  // The rule cannot follow a sentence through the lines of a paragraph on
  // every system, so the sentence being spoken stands as a paragraph of its own.
  let now = null;
  if (spoken !== undefined) {
    const end = sentences[current + 1]?.startsAt ?? total;
    const share = Math.min(1, Math.max(0, (elapsed - spoken.startsAt) / (end - spoken.startsAt)));
    const words = spoken.text.split(' ');
    const count = Math.round(words.length * share);
    const rest = words.slice(count).join(' ');
    now = (
      <View style={{ paddingLeft: RULE.inset }}>
        <View
          aria-hidden
          style={{
            position: 'absolute',
            left: 0,
            top: RULE.nudge,
            bottom: RULE.nudge,
            width: RULE.width,
            borderRadius: 2,
            backgroundColor: theme.color.line,
          }}
        />
        <Txt type={type} tone="ink2">
          <Txt type={type}>{words.slice(0, count).join(' ')}</Txt>
          {count > 0 && rest !== '' ? ' ' : ''}
          {rest}
          <Txt type="caption" tone="accentInk">
            {mark}
          </Txt>
        </Txt>
      </View>
    );
  }

  const paragraph = (texts: readonly string[]) =>
    texts.length === 0 ? null : (
      <Txt type={type} tone="ink2" style={{ paddingLeft: RULE.inset }}>
        {texts.join(' ')}
      </Txt>
    );

  return (
    <View>
      {paragraph(current < 0 ? sentences.slice(from).map((s) => s.text) : said)}
      {now}
      {paragraph(after)}
    </View>
  );
}
