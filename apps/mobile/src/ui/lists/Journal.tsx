import { View } from 'react-native';

import { Icon } from '../base/Icon';
import { Txt } from '../base/Txt';
import { useTheme } from '../theme/theme';
import { ruleAbove } from './ListTitle';

export interface JournalEntry {
  /** The clock time it was done. */
  readonly at: string;
  readonly label: string;
  readonly sent: boolean;
}

/**
 * The journal (OUT-16; design/system/parts/lists.js, `journal`): what was
 * done without a network, and whether it has been delivered. The state is a
 * word with a sign; the colour only repeats it.
 */
export function Journal({
  label,
  sent,
  waiting,
  entries,
}: {
  /** The name of the list, for a screen reader. */
  readonly label: string;
  /** The words of the two states. */
  readonly sent: string;
  readonly waiting: string;
  readonly entries: readonly JournalEntry[];
}) {
  const theme = useTheme();
  const { space } = theme;
  return (
    <View role="list" aria-label={label}>
      {entries.map((entry, i) => (
        <View
          key={`${entry.at}-${entry.label}`}
          role="listitem"
          style={[
            {
              flexDirection: 'row',
              alignItems: 'center',
              gap: space[10],
              minHeight: 40,
              paddingVertical: space[6],
            },
            ruleAbove(theme, i === 0),
          ]}
        >
          <Txt type="labelStrong">{entry.at}</Txt>
          <Txt type="label" style={{ flex: 1, minWidth: 0 }}>
            {entry.label}
          </Txt>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[4] }}>
            <Icon
              name={entry.sent ? 'check' : 'sync'}
              tone={entry.sent ? 'accentInk' : 'ink2'}
              size={16}
            />
            <Txt type="caption" tone={entry.sent ? 'accentInk' : 'ink2'}>
              {entry.sent ? sent : waiting}
            </Txt>
          </View>
        </View>
      ))}
    </View>
  );
}
