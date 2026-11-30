import { View } from 'react-native';

import { Icon } from '../base/Icon';
import { Touch } from '../base/Touch';
import { Txt } from '../base/Txt';
import type { IconName } from '../icons.generated';
import { useTheme } from '../theme/theme';
import { ruleAbove } from './ListTitle';

export interface ReadingRow {
  readonly icon: IconName;
  /** The constraint or weight, in words. */
  readonly label: string;
  /** The words it was read from. */
  readonly from: string;
  /** `hard`: a condition the Route may not break; `unsure`: read with doubt. */
  readonly is?: 'hard' | 'unsure';
  /** Not read from the Wish, so it cannot be taken out here. */
  readonly fixed?: boolean;
}

/**
 * How a Wish was understood (RTE-2; design/system/parts/lists.js,
 * `reading`): each row is one constraint or weight beside the words it was
 * read from, and each can be taken out before the Route is calculated.
 */
export function Reading({
  rows,
  remove,
  onRemove,
}: {
  readonly rows: readonly ReadingRow[];
  /** The word of the key that takes a row out; the key names its row. */
  readonly remove: string;
  readonly onRemove?: (row: ReadingRow) => void;
}) {
  const theme = useTheme();
  const { space } = theme;
  return (
    <View role="list">
      {rows.map((row, i) => (
        <View
          key={row.label}
          role="listitem"
          style={[
            {
              flexDirection: 'row',
              alignItems: 'center',
              gap: space[12],
              minHeight: theme.size.action,
              paddingVertical: space[6],
            },
            ruleAbove(theme, i === 0),
          ]}
        >
          <Icon
            name={row.icon}
            tone={row.is === 'hard' ? 'stop' : row.is === 'unsure' ? 'warn' : 'accentInk'}
            size={22}
          />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Txt type="row">{row.label}</Txt>
            <Txt type="caption" tone="ink2">
              {row.from}
            </Txt>
          </View>
          {row.fixed === true ? null : (
            <Touch
              accessibilityLabel={`${remove}: ${row.label}`}
              {...(onRemove === undefined
                ? {}
                : {
                    onPress: () => {
                      onRemove(row);
                    },
                  })}
              style={{
                width: theme.size.target,
                height: theme.size.target,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Icon name="close" tone="ink2" size={18} />
            </Touch>
          )}
        </View>
      ))}
    </View>
  );
}
