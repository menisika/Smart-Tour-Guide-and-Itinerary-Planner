import type { ReactNode } from 'react';
import { View } from 'react-native';

import { Icon } from '../base/Icon';
import { Touch } from '../base/Touch';
import { Txt } from '../base/Txt';
import { RoundControl } from '../controls/RoundControl';
import type { IconName } from '../icons.generated';
import { useTheme, type Theme } from '../theme/theme';

/** Where the bar stands from the top of the screen, under the system's own bar. */
const TOP = { ios: 58, android: 48 } as const;
const SIDE_IOS = 14;

/**
 * How far from the start edge of the screen the control at the start of the
 * bar reaches, in points: what a map under the bar has covered there.
 */
export function leadReach(theme: Theme): number {
  return (theme.system === 'android' ? theme.space[4] : SIDE_IOS) + theme.size.control;
}

/** How far down the screen the bar reaches, in points: what a map under it keeps clear of a sheet. */
export function barReach(theme: Theme): number {
  return (theme.system === 'android' ? TOP.android : TOP.ios) + theme.size.control + theme.space[8];
}

export interface BarProps {
  /** Where one is; empty over a photograph, whose head says it. */
  readonly title?: string;
  /** The way out of the page: back, close, or none. */
  readonly lead?: 'back' | 'close' | 'none';
  /** What the control at the start says. */
  readonly leadLabel?: string;
  readonly onLead?: () => void;
  /** At most two controls at the end. */
  readonly trailing?: ReactNode;
  /** The page opens with a photograph: the controls are regular glass, the title is the head's. */
  readonly overPhoto?: boolean;
  /**
   * The title is the page's heading; `false` where it only says where one is
   * in a flow — "Step 2 of 2" — and the page has a heading of its own, so
   * that a page has one main heading.
   */
  readonly titleIsHeading?: boolean;
}

/**
 * The bar at the top of a page (design/system/parts/layout.js, `bar`). On iOS
 * the title stands in the middle between round controls of glass; on Android
 * it is the top app bar of Material, the title at the start and the controls
 * plain icons.
 */
export function Bar({
  title = '',
  lead = 'back',
  leadLabel = '',
  onLead,
  trailing,
  overPhoto = false,
  titleIsHeading = true,
}: BarProps) {
  const theme = useTheme();
  const { space } = theme;
  const android = theme.system === 'android';
  const icon: IconName = lead === 'close' ? 'close' : android ? 'backAndroid' : 'backIos';

  const first =
    lead === 'none' ? null : android && !overPhoto ? (
      <Touch
        accessibilityLabel={leadLabel}
        {...(onLead === undefined ? {} : { onPress: onLead })}
        style={{
          width: theme.size.control,
          height: theme.size.control,
          borderRadius: theme.radius.full,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Icon name={icon} />
      </Touch>
    ) : (
      <RoundControl
        icon={icon}
        label={leadLabel}
        glass={overPhoto ? 'regular' : 'clear'}
        {...(onLead === undefined ? {} : { onPress: onLead })}
      />
    );

  return (
    <View
      // The bar floats over the page: only its controls take a press, and
      // what stands under the rest of it — a stop on the map — is reached.
      pointerEvents="box-none"
      style={{
        position: 'absolute',
        top: android ? TOP.android : TOP.ios,
        left: android ? space[4] : SIDE_IOS,
        right: android ? space[8] : SIDE_IOS,
        zIndex: 3,
        flexDirection: 'row',
        alignItems: 'center',
        gap: space[8],
        minHeight: theme.size.control,
      }}
    >
      {first}
      <View pointerEvents="box-none" style={{ flex: 1, minWidth: 0 }}>
        {overPhoto || title === '' ? null : (
          <Txt
            type={android ? 'title' : 'bodyStrong'}
            centred={!android}
            numberOfLines={1}
            {...(titleIsHeading ? { role: 'heading', 'aria-level': 1 } : {})}
          >
            {title}
          </Txt>
        )}
      </View>
      {trailing ?? <View pointerEvents="none" style={{ width: theme.size.control }} />}
    </View>
  );
}
