import type { ReactNode } from 'react';
import { View } from 'react-native';
import Svg, { Polygon } from 'react-native-svg';

import { Icon } from '../base/Icon';
import { Txt } from '../base/Txt';
import type { IconName } from '../icons.generated';
import { weight } from '../layout/face';
import { useTheme } from '../theme/theme';

const FACT_GAP = 14;
const FACT_ICON = 16;
const FACT_ICON_GAP = 5;
const ARROW = { line: 3, head: 9, side: 12, rise: 5, overlap: 1 } as const;

/** One end of the Outing: what it is ("Leave") and its clock time. */
export interface RouteEnd {
  readonly label: string;
  readonly time: string;
}

/**
 * The head of a Route (design/system/parts/route.js, `head`): what was asked
 * for, the two times that frame the Outing with its length between them, the
 * verdict of the check, and its measures.
 */
export function RouteHead({
  title,
  out,
  back,
  span,
  verdict,
  facts,
  wide = false,
}: {
  readonly title: string;
  readonly out: RouteEnd;
  readonly back: RouteEnd;
  /** The length of the Outing: "2 h 45 min". */
  readonly span: string;
  readonly verdict: ReactNode;
  readonly facts: readonly { readonly icon: IconName; readonly label: string }[];
  /** On a wide page of the web the title and the two times are set a size larger. */
  readonly wide?: boolean;
}) {
  const theme = useTheme();
  const { space } = theme;
  return (
    <View>
      <Txt
        type={wide ? 'titleL' : 'title'}
        role="heading"
        aria-level={1}
        style={{ marginTop: space[2] }}
      >
        {title}
      </Txt>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'flex-end',
          gap: space[10],
          marginTop: space[12],
        }}
      >
        <End end={out} wide={wide} />
        <View style={{ flex: 1, alignItems: 'center', paddingBottom: space[12] }}>
          <Txt type="label" numberOfLines={1}>
            {span}
          </Txt>
          <View
            aria-hidden
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              alignSelf: 'stretch',
              marginTop: ARROW.rise,
            }}
          >
            <View
              style={{
                flex: 1,
                height: ARROW.line,
                borderRadius: 2,
                backgroundColor: theme.color.ink,
              }}
            />
            <Svg width={ARROW.head} height={ARROW.side} style={{ marginLeft: -ARROW.overlap }}>
              <Polygon
                points={`0,0 ${ARROW.head},${ARROW.side / 2} 0,${ARROW.side}`}
                fill={theme.color.ink}
              />
            </Svg>
          </View>
        </View>
        <End end={back} wide={wide} last />
      </View>
      <View style={{ marginTop: space[12] }}>{verdict}</View>
      <View
        style={{
          flexDirection: 'row',
          flexWrap: 'wrap',
          rowGap: space[2],
          columnGap: FACT_GAP,
          marginTop: space[10],
        }}
      >
        {facts.map((fact) => (
          <View
            key={fact.label}
            style={{ flexDirection: 'row', alignItems: 'center', gap: FACT_ICON_GAP }}
          >
            <Icon name={fact.icon} size={FACT_ICON} tone="ink2" />
            <Txt type="label" tone="ink2" style={weight(500)}>
              {fact.label}
            </Txt>
          </View>
        ))}
      </View>
    </View>
  );
}

function End({
  end,
  wide,
  last = false,
}: {
  readonly end: RouteEnd;
  readonly wide: boolean;
  readonly last?: boolean;
}) {
  return (
    <View style={{ alignItems: last ? 'flex-end' : 'flex-start' }}>
      <Txt type="caption" tone="ink2">
        {end.label}
      </Txt>
      <Txt type={wide ? 'clockXl' : 'clockL'}>{end.time}</Txt>
    </View>
  );
}
