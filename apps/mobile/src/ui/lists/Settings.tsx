import { View, type ViewStyle } from 'react-native';

import { Icon } from '../base/Icon';
import { Touch } from '../base/Touch';
import { Txt } from '../base/Txt';
import type { IconName } from '../icons.generated';
import { useTheme, type Theme } from '../theme/theme';
import { ListTitle, ruleAbove } from './ListTitle';

export interface SettingRowProps {
  readonly icon?: IconName;
  readonly label: string;
  /** A line under the label. */
  readonly note?: string;
  /** The value now set, at the end of the row. */
  readonly value?: string;
  /**
   * Why the row cannot be used now — it needs a network there is none of. It
   * is shown, never hidden (OUT-15).
   */
  readonly off?: string;
  /** A row without it only says what is set: it is not a control, and has no chevron. */
  readonly onPress?: () => void;
  /**
   * Where a press leads: into something more of this application (`more`, the
   * chevron of iOS and the web), or out of it — a link opened in another
   * application, a file handed on — which the external sign says on every
   * system (`out`), or nowhere: the press does what the row says at once —
   * copies a link — and no sign follows its words (`here`).
   */
  readonly leads?: 'more' | 'out' | 'here';
}

/** Android's list item is 56 high, whatever the least target of the system. */
const MATERIAL_ROW = 56;

/**
 * The sides and the rule of a row of a list, for anything that stands as one
 * — a row of settings, a switch among them. On iOS and the web the rows stand
 * in a card and keep its padding. On Android they stand on the page itself
 * and keep room enough for the ring of keyboard focus, which is drawn inside
 * the edge of the row (`ui/base/Touch`), to pass clear of its first and last
 * letters.
 */
export function listRow(theme: Theme, first: boolean): ViewStyle {
  const android = theme.system === 'android';
  return {
    paddingVertical: theme.space[8],
    paddingHorizontal: android ? theme.space[8] : theme.space[16],
    ...(android ? {} : ruleAbove(theme, first)),
  };
}

/** A row of settings (design/system/parts/lists.js, `item`): a full target high. */
export function SettingRow({
  icon,
  label,
  note,
  value,
  off,
  onPress,
  leads = 'more',
  first = false,
}: SettingRowProps & { readonly first?: boolean }) {
  const theme = useTheme();
  const { space } = theme;
  const android = theme.system === 'android';
  const unavailable = off !== undefined;
  // A row that opens nothing is said, not pressed; one that cannot be used now is still a control.
  const control = onPress !== undefined || unavailable;
  const Row = control ? Touch : View;

  return (
    <Row
      {...(control ? { 'aria-disabled': unavailable } : {})}
      {...(onPress === undefined || unavailable ? {} : { onPress })}
      style={[
        {
          flexDirection: 'row',
          alignItems: 'center',
          gap: space[12],
          minHeight: android ? MATERIAL_ROW : theme.size.control,
        },
        listRow(theme, first),
      ]}
    >
      {icon === undefined ? null : <Icon name={icon} tone="ink2" size={22} />}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Txt type="body" tone={unavailable ? 'ink2' : 'ink'}>
          {label}
        </Txt>
        {note === undefined ? null : (
          <Txt type="caption" tone="ink2">
            {note}
          </Txt>
        )}
      </View>
      {unavailable ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[4] }}>
          <Icon name="noNetwork" tone="ink2" size={14} />
          <Txt type="caption" tone="ink2">
            {off}
          </Txt>
        </View>
      ) : (
        <>
          {value === undefined ? null : (
            <Txt type="body" tone="ink2" numberOfLines={1} style={{ maxWidth: '46%' }}>
              {value}
            </Txt>
          )}
          {!control || leads === 'here' ? null : leads === 'out' ? (
            <Icon name="external" tone="ink2" size={16} />
          ) : android ? null : (
            <Icon name="chevronRight" tone="ink3" size={16} />
          )}
        </>
      )}
    </Row>
  );
}

/**
 * A group of rows under a title (design/system/parts/lists.js, `list`): a
 * card on iOS, rows on the page itself on Android.
 */
export function SettingList({
  title,
  rows,
}: {
  readonly title: string;
  readonly rows: readonly SettingRowProps[];
}) {
  const theme = useTheme();
  const android = theme.system === 'android';
  return (
    <View>
      <ListTitle>{title}</ListTitle>
      <View
        style={
          android
            ? {}
            : {
                borderRadius: theme.radius.card,
                backgroundColor: theme.color.surface2,
                overflow: 'hidden',
                ...(theme.scheme === 'sun'
                  ? { boxShadow: `inset 0 0 0 1.5px ${theme.color.ink}` }
                  : {}),
              }
        }
      >
        {rows.map((row, i) => (
          <SettingRow key={row.label} {...row} first={i === 0} />
        ))}
      </View>
    </View>
  );
}
