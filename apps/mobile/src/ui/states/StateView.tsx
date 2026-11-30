import type { ReactNode } from 'react';
import { View } from 'react-native';

import { Icon } from '../base/Icon';
import { Txt } from '../base/Txt';
import type { IconName } from '../icons.generated';
import { useTheme } from '../theme/theme';

/** The tile of the icon (design/system/css/states.css). */
const TILE = 52;
const ICON_SIDE = 26;
/** A line of the text is not longer than this, in ems of its face. */
const MEASURE_EMS = 34;

export interface StateViewProps {
  readonly icon: IconName;
  readonly title: string;
  readonly text?: string;
  /** `error`: something went wrong, said in red as well as in words; `off`: a thing cannot be used now. */
  readonly tone?: 'error' | 'off';
  /** What stands under the text: the steps of something being made, the shape of what will come. */
  readonly children?: ReactNode;
  /**
   * The ways on, under everything else, one under another: the prominent
   * action across the width, a quiet one at the start of its own line.
   */
  readonly actions?: ReactNode;
}

/**
 * A state that takes the place of content (design/system/parts/states.js,
 * `state`): it says what is happening and what can be done about it.
 */
export function StateView({ icon, title, text, tone, children, actions }: StateViewProps) {
  const theme = useTheme();
  const { color, space } = theme;
  const error = tone === 'error';
  const body = theme.text('body');

  return (
    <View
      {...(error ? { role: 'alert' as const } : {})}
      style={{
        alignItems: 'flex-start',
        paddingVertical: space[24],
        paddingHorizontal: space[20],
      }}
    >
      <View
        style={{
          width: TILE,
          height: TILE,
          marginBottom: space[16],
          borderRadius: theme.radius.m,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: error ? color.stopTint : color.surface2,
        }}
      >
        <Icon
          name={icon}
          tone={error ? 'stop' : tone === 'off' ? 'ink2' : 'ink'}
          size={ICON_SIDE}
        />
      </View>
      <Txt type="title" role="heading" aria-level={2}>
        {title}
      </Txt>
      {text === undefined ? null : (
        <Txt
          type="body"
          tone="ink2"
          style={{ marginTop: space[6], maxWidth: (body.fontSize ?? 0) * MEASURE_EMS }}
        >
          {text}
        </Txt>
      )}
      {children}
      {actions === undefined ? null : (
        <View
          style={{
            alignSelf: 'stretch',
            gap: space[8],
            marginTop: space[20],
          }}
        >
          {actions}
        </View>
      )}
    </View>
  );
}
