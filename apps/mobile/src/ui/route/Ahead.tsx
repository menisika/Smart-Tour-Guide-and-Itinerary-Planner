import { View, type ImageSourcePropType } from 'react-native';

import { Icon } from '../base/Icon';
import { Pane } from '../base/Pane';
import { Txt } from '../base/Txt';
import { useTheme } from '../theme/theme';
import { Thumb } from './Thumb';

export interface AheadProps {
  readonly order: number;
  readonly name: string;
  /** Over the name: "Next · 14:38". */
  readonly lead: string;
  readonly kind: string;
  readonly photo?: ImageSourcePropType | undefined;
  /** How far, large enough for a glance: "122 m". */
  readonly distance: string;
  /** How long, and whether one is in time, in words: "2 min · On time". */
  readonly note: string;
  /** A warning or "off the Route": the words say it, a sign and the colour repeat it. */
  readonly is?: 'warn' | 'stop';
}

/**
 * The Place ahead, for the way between two Places (OUT-2;
 * design/system/parts/route.js, `ahead`). It floats over the map at the
 * bottom; on Android it is a sheet from edge to edge.
 */
export function Ahead({ order, name, lead, kind, photo, distance, note, is }: AheadProps) {
  const theme = useTheme();
  const { color, space } = theme;
  const android = theme.system === 'android';
  const noteTone = is === 'warn' ? 'warn' : is === 'stop' ? 'stop' : 'ink2';

  return (
    <Pane
      kind="regular"
      corner="sheet"
      style={[
        {
          position: 'absolute',
          zIndex: 3,
          paddingTop: space[12],
          paddingHorizontal: space[16],
          paddingBottom: space[16],
        },
        android
          ? {
              left: 0,
              right: 0,
              bottom: 0,
              paddingBottom: space[40],
              borderBottomLeftRadius: 0,
              borderBottomRightRadius: 0,
            }
          : { left: space[12], right: space[12], bottom: 14 },
      ]}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[10] }}>
        <View
          aria-hidden
          style={{
            width: 26,
            height: 26,
            borderRadius: theme.radius.full,
            backgroundColor: color.accent,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Txt type="numeral" tone="onAccent">
            {order}
          </Txt>
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Txt type="caption" tone="ink2">
            {lead}
          </Txt>
          <Txt type="row" numberOfLines={2} role="heading" aria-level={2}>
            {name}
          </Txt>
        </View>
        <Thumb photo={photo} kind={kind} size={52} />
      </View>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'baseline',
          gap: space[12],
          marginTop: space[8],
        }}
      >
        <Txt type="clockXl" tone={is === 'stop' ? 'stop' : 'ink'} numberOfLines={1}>
          {distance}
        </Txt>
        <Txt type="body" tone={noteTone} style={{ flex: 1, minWidth: 0 }}>
          {is === undefined ? null : (
            <>
              <Icon name="warning" tone={noteTone} size={theme.size.iconS} />{' '}
            </>
          )}
          {note}
        </Txt>
      </View>
    </Pane>
  );
}
