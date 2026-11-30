import { Text, type TextProps } from 'react-native';

import { useTheme } from '../theme/theme';
import type { ColorRole, TypeRole } from '../tokens.generated';

export interface TxtProps extends TextProps {
  /** The role of the type scale this text is set in. */
  readonly type?: TypeRole;
  /** The colour of the text, by role. */
  readonly tone?: ColorRole;
  /** Centred, as on a state that fills its pane. */
  readonly centred?: boolean;
  /** The language of the text, where it is not the language of the interface (WCAG 3.1.2). */
  readonly lang?: string;
}

/**
 * Text in a role of the type scale and a colour of the theme. It grows with
 * the text size of the system as far as its role allows.
 */
export function Txt({
  type = 'body',
  tone = 'ink',
  centred = false,
  lang,
  style,
  ...rest
}: TxtProps) {
  const theme = useTheme();
  // The web reads `lang` on any element; the phones' screen readers take it as `accessibilityLanguage`.
  const language = lang === undefined ? {} : { lang, accessibilityLanguage: lang };
  return (
    <Text
      maxFontSizeMultiplier={theme.largest(type)}
      {...rest}
      {...language}
      style={[
        theme.text(type),
        { color: theme.color[tone] },
        centred ? { textAlign: 'center' } : null,
        style,
      ]}
    />
  );
}
