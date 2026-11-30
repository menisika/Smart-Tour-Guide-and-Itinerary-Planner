import type { ReactNode } from 'react';
import { View } from 'react-native';

import { Icon } from '../base/Icon';
import { Txt } from '../base/Txt';
import { weighted } from '../player/type';
import { useTheme } from '../theme/theme';
import { Brand } from './Sign';

const FACE = 36;

export interface LetterProps {
  /** Who it is from, as the mail application names the sender. */
  readonly from: string;
  readonly address: string;
  readonly subject: string;
  /** The name of the product, at the head of the letter itself. */
  readonly brand: string;
  /** The letter: what the product says. */
  readonly children: ReactNode;
}

/**
 * A letter the product sends, as a mail application shows it (parts/web.js,
 * `letter`): who it is from, its subject, and the letter itself. The frame is
 * the mail application's and is plain; the letter is ours, in the product's faces.
 */
export function Letter({ from, address, subject, brand, children }: LetterProps) {
  const theme = useTheme();
  const { space, color } = theme;
  return (
    <View
      style={{
        position: 'absolute',
        top: 0,
        right: 0,
        bottom: 0,
        left: 0,
        paddingTop: space[16],
        paddingHorizontal: space[20],
        paddingBottom: space[24],
        backgroundColor: color.surface,
      }}
    >
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: space[10],
          paddingBottom: space[12],
          borderBottomWidth: 0.5,
          borderBottomColor: color.rule,
        }}
      >
        <View
          style={{
            width: FACE,
            height: FACE,
            borderRadius: theme.radius.full,
            backgroundColor: color.surface2,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Icon name="mail" tone="ink2" />
        </View>
        <View>
          <Txt type="labelStrong">{from}</Txt>
          <Txt type="labelStrong" tone="ink2" style={weighted(theme, 'labelStrong', 'body')}>
            {address}
          </Txt>
        </View>
      </View>
      <Txt type="title" role="heading" aria-level={1} style={{ marginVertical: space[16] }}>
        {subject}
      </Txt>
      <View
        style={{
          paddingVertical: space[24],
          paddingHorizontal: space[20],
          borderRadius: theme.radius.card,
          backgroundColor: color.surface2,
        }}
      >
        <View style={{ marginBottom: space[20] }}>
          <Brand name={brand} />
        </View>
        {children}
      </View>
    </View>
  );
}
