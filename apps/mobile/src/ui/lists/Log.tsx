import type { ReactNode } from 'react';
import { View } from 'react-native';

import { Icon } from '../base/Icon';
import { Touch } from '../base/Touch';
import { Txt } from '../base/Txt';
import type { IconName } from '../icons.generated';
import { useTheme } from '../theme/theme';
import { ruleAbove } from './ListTitle';

export interface LogEntry {
  /** The clock time it happened. */
  readonly at: string;
  /** What it was. */
  readonly label: string;
  /** What became of it. */
  readonly note?: string;
  /** A sign before the note. */
  readonly icon?: IconName;
  /** A picture of what the line is about: the photograph of a Place. */
  readonly media?: ReactNode;
  readonly is?: 'now' | 'ok' | 'warn' | 'off';
  readonly onPress?: () => void;
}

/**
 * What happened, by time (design/system/parts/lists.js, `log`): the
 * versions of a Route (EDT-8), the outcomes of Corrections, notifications.
 */
export function Log({ entries }: { readonly entries: readonly LogEntry[] }) {
  const theme = useTheme();
  const { space } = theme;
  return (
    <View role="list">
      {entries.map((entry, i) => {
        const noteTone = entry.is === 'ok' ? 'accentInk' : entry.is === 'warn' ? 'warn' : 'ink2';
        return (
          <View
            key={`${entry.at}-${entry.label}`}
            role="listitem"
            style={ruleAbove(theme, i === 0)}
          >
            <Touch
              {...(entry.onPress === undefined ? {} : { onPress: entry.onPress })}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: space[12],
                minHeight: theme.size.action,
                paddingVertical: space[8],
              }}
            >
              {entry.media}
              <Txt
                type="labelStrong"
                tone={entry.is === 'now' ? 'accentInk' : 'ink2'}
                style={{ minWidth: 46 }}
              >
                {entry.at}
              </Txt>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Txt type="body" tone={entry.is === 'off' ? 'ink2' : 'ink'}>
                  {entry.label}
                </Txt>
                {entry.note === undefined ? null : (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[4] }}>
                    {entry.icon === undefined ? null : (
                      <Icon name={entry.icon} tone={noteTone} size={14} />
                    )}
                    <Txt type="caption" tone={noteTone}>
                      {entry.note}
                    </Txt>
                  </View>
                )}
              </View>
              <Icon name="chevronRight" tone="ink3" size={18} />
            </Touch>
          </View>
        );
      })}
    </View>
  );
}
