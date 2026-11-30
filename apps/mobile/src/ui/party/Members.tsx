import type { ReactNode } from 'react';
import { View } from 'react-native';

import { Icon } from '../base/Icon';
import { Txt } from '../base/Txt';
import type { IconName } from '../icons.generated';
import { weighted } from '../player/type';
import { useTheme } from '../theme/theme';
import { Face } from './Face';

const MARK_ICON = 14;

export interface MemberRowProps {
  readonly name: string;
  /** What is known of the member now. */
  readonly note: string;
  /** A mark that is always a word, with an icon before it: "sent", "next". */
  readonly mark?: { readonly icon: IconName; readonly word: string };
  /** `ok` — done; `wait` — on the way; `off` — not with the Party now. */
  readonly is?: 'ok' | 'wait' | 'off';
  /** The first row of a list has no rule above it. */
  readonly first?: boolean;
}

/** A member of a Party in a list (parts/party.js, `memberRow`). */
export function MemberRow({ name, note, mark, is, first = false }: MemberRowProps) {
  const theme = useTheme();
  const { space, color } = theme;
  const ok = is === 'ok';
  return (
    <View
      role="listitem"
      style={[
        {
          flexDirection: 'row',
          alignItems: 'center',
          gap: space[12],
          minHeight: theme.size.action,
          paddingVertical: space[6],
        },
        first ? null : { borderTopWidth: 0.5, borderTopColor: color.rule },
      ]}
    >
      <Face name={name} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Txt type="row" tone={is === 'off' ? 'ink2' : 'ink'}>
          {name}
        </Txt>
        <Txt type="caption" tone="ink2" style={weighted(theme, 'caption', 'body')}>
          {note}
        </Txt>
      </View>
      {mark === undefined ? null : (
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: space[4],
            paddingVertical: space[4],
            paddingHorizontal: space[10],
            borderRadius: theme.radius.full,
            backgroundColor: ok ? color.okTint : color.surface2,
          }}
        >
          <Icon name={mark.icon} size={MARK_ICON} tone={ok ? 'accentInk' : 'ink2'} />
          <Txt type="caption" tone={ok ? 'accentInk' : 'ink2'}>
            {mark.word}
          </Txt>
        </View>
      )}
    </View>
  );
}

/** The members of a Party as a list; `label` names it. */
export function Members({
  label,
  children,
}: {
  readonly label: string;
  readonly children: ReactNode;
}) {
  return (
    <View role="list" aria-label={label}>
      {children}
    </View>
  );
}
