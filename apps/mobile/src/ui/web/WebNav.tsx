import { View } from 'react-native';

import { Pane } from '../base/Pane';
import { Touch } from '../base/Touch';
import { Txt } from '../base/Txt';
import { weighted } from '../player/type';
import { useTheme } from '../theme/theme';
import { Brand } from './Sign';

const BAR_HEIGHT = 56;
const SIGN = 20;

export interface WebNavProps {
  /** The name of the product. */
  readonly name: string;
  /**
   * The language of the page and the other one, as the bar writes them:
   * "Рус", "Eng". The words name the control: a name of its own that left
   * them out would not be the one a person sees and says (WCAG 2.5.3).
   */
  readonly languages: { readonly current: string; readonly other: string };
  /** The way into the application. */
  readonly action: string;
  readonly onLanguage?: () => void;
  readonly onAction?: () => void;
}

/**
 * The bar of the web (parts/web.js, `webNav`): the name of the product, the
 * two languages, and the way into the application. A capsule of glass at the
 * top right of the window.
 */
export function WebNav({ name, languages, action, onLanguage, onAction }: WebNavProps) {
  const theme = useTheme();
  const { space } = theme;
  return (
    <Pane
      kind="regular"
      corner="full"
      role="navigation"
      style={{
        flexDirection: 'row',
        // At large text on a phone the way into the application takes a line of its own,
        // rather than push the name of the product out of the window.
        flexWrap: 'wrap',
        alignItems: 'center',
        columnGap: space[10],
        rowGap: space[4],
        minHeight: BAR_HEIGHT,
        paddingVertical: (BAR_HEIGHT - theme.size.target) / 2,
        // Tight enough for the longest of both languages on a phone 375 wide.
        paddingLeft: space[12],
        paddingRight: space[6],
      }}
    >
      <Brand name={name} sign={SIGN} />
      <Touch
        {...(onLanguage === undefined ? {} : { onPress: onLanguage })}
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: space[10],
          paddingHorizontal: space[4],
          borderRadius: theme.radius.s,
        }}
      >
        <Txt type="labelStrong">{languages.current}</Txt>
        <Txt type="label" tone="ink2" style={weighted(theme, 'label', 'body')}>
          {languages.other}
        </Txt>
      </Touch>
      <Touch
        {...(onAction === undefined ? {} : { onPress: onAction })}
        style={{ borderRadius: theme.radius.full }}
      >
        <Pane
          kind="tint"
          corner="full"
          style={{
            minHeight: theme.size.target,
            paddingHorizontal: space[12],
            justifyContent: 'center',
          }}
        >
          <Txt type="labelStrong" tone="onAccent">
            {action}
          </Txt>
        </Pane>
      </Touch>
    </Pane>
  );
}

/** "© OpenStreetMap": whose map it is, at the foot of the window. */
export function MapCredit({ text }: { readonly text: string }) {
  const theme = useTheme();
  const sun = theme.scheme === 'sun';
  return (
    <View
      style={{
        paddingVertical: theme.space[2],
        paddingHorizontal: theme.space[6],
        borderRadius: theme.radius.xs,
        backgroundColor: sun ? theme.color.surface : theme.color.lgFill,
      }}
    >
      <Txt type="micro" tone={sun ? 'ink' : 'ink2'}>
        {text}
      </Txt>
    </View>
  );
}
