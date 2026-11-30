import { Image, View, type ImageSourcePropType } from 'react-native';

import { Txt } from '../base/Txt';
import { Figures } from '../route/Figures';
import { useTheme } from '../theme/theme';
import { Brand } from '../web/Sign';

const MAP_HEIGHT = 300;

export interface Figure {
  readonly label: string;
  readonly value: string;
}

export interface RecapProps {
  /** The walked line on the map, as a picture. */
  readonly map: ImageSourcePropType;
  /** The name of the product. */
  readonly brand: string;
  readonly kicker: string;
  /** What was asked for. */
  readonly title: string;
  readonly figures: readonly Figure[];
}

/** The Recap of a finished Outing (OUT-21): one card made to be saved or posted. */
export function Recap({ map, brand, kicker, title, figures }: RecapProps) {
  const theme = useTheme();
  const { space } = theme;
  return (
    <View
      style={{
        borderRadius: theme.radius.card,
        overflow: 'hidden',
        backgroundColor: theme.color.surface2,
        boxShadow: theme.lift.page,
      }}
    >
      <Image
        source={map}
        aria-hidden
        alt=""
        resizeMode="cover"
        style={{ width: '100%', height: MAP_HEIGHT }}
      />
      <View
        style={{
          gap: space[4],
          paddingTop: space[16],
          paddingHorizontal: space[20],
          paddingBottom: space[20],
        }}
      >
        <View style={{ marginBottom: space[8] }}>
          <Brand name={brand} />
        </View>
        <Txt type="label" tone="ink2">
          {kicker}
        </Txt>
        <Txt type="title" style={{ marginBottom: space[12] }}>
          {title}
        </Txt>
        <Figures items={figures} />
      </View>
    </View>
  );
}
