import { View } from 'react-native';

import { Icon } from '../base/Icon';
import { Txt } from '../base/Txt';
import type { IconName } from '../icons.generated';
import { fontOf } from '../theme/fonts';
import { useTheme } from '../theme/theme';
import type { ColorRole } from '../tokens.generated';

const ICON_SIDE = 20;

export type BannerTone = 'warn' | 'stop' | 'ok';

const GROUND: Record<BannerTone, ColorRole> = { warn: 'warnTint', stop: 'stopTint', ok: 'okTint' };
const SIGN: Record<BannerTone, ColorRole> = { warn: 'warn', stop: 'stop', ok: 'accentInk' };
/** The weight of the band's second line (design/system/css/states.css, `.tt-banner`). */
const REST = fontOf('text', 500, false, 'System');

export interface BannerProps {
  readonly icon: IconName;
  /** What is so, in a word or two. */
  readonly lead: string;
  /** What it means for the person. */
  readonly rest: string;
  /** `warn`: no network, the battery will not last; `stop`: worse; `ok`: something has gone through. */
  readonly tone: BannerTone;
}

/**
 * A band that stays while something is so (design/system/parts/states.js,
 * `banner`). Its colour only repeats what the icon and the words say.
 */
export function Banner({ icon, lead, rest, tone }: BannerProps) {
  const theme = useTheme();
  const { color, space } = theme;
  return (
    <View
      role="status"
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: space[10],
        minHeight: theme.size.control,
        paddingVertical: space[8],
        paddingHorizontal: space[16],
        borderRadius: theme.radius.m,
        backgroundColor: color[GROUND[tone]],
        ...(theme.scheme === 'sun' ? { boxShadow: `inset 0 0 0 1.5px ${color.ink}` } : {}),
      }}
    >
      <Icon name={icon} tone={SIGN[tone]} size={ICON_SIDE} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Txt type="labelStrong">{lead}</Txt>
        {/* What it means is set lighter than what is so, as the band of the design system sets it. */}
        <Txt type="label" style={REST}>
          {rest}
        </Txt>
      </View>
    </View>
  );
}
