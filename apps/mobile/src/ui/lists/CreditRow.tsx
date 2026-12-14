import { Linking, View, type ImageSourcePropType } from 'react-native';

import { Icon } from '../base/Icon';
import { Touch } from '../base/Touch';
import { Txt } from '../base/Txt';
import { Thumb } from '../route/Thumb';
import { useTheme } from '../theme/theme';

/** The side of a photograph in a list of credits, as in a row of Places (`PlaceRow`). */
const THUMB = 44;

/** Whom one photograph is to be credited to (`NFR-19`). */
export interface Credit {
  /** The photograph itself. */
  readonly photo: ImageSourcePropType;
  /** The kind of what it shows, whose sign stands until the photograph is drawn. */
  readonly kind: string;
  /** What it shows, and the language its name is in. */
  readonly name: string;
  readonly lang?: string | undefined;
  readonly author: string;
  readonly licence: string;
  /** The page the photograph was taken from, which holds the licence itself. */
  readonly page: string;
}

/**
 * Whom one photograph is to be credited to: the photograph itself, what it
 * shows, its author and its licence. The row leads to the page the
 * photograph was taken from, which holds the licence itself.
 */
export function CreditRow({ credit, first }: { readonly credit: Credit; readonly first: boolean }) {
  const theme = useTheme();
  const { space } = theme;
  return (
    <Touch
      accessibilityRole="link"
      onPress={() => {
        // A device with nothing to open a page with keeps the credit in sight all the same.
        Linking.openURL(credit.page).catch(() => undefined);
      }}
      style={[
        {
          flexDirection: 'row',
          alignItems: 'center',
          gap: space[12],
          minHeight: theme.size.control,
          paddingVertical: space[8],
        },
        first ? null : { boxShadow: `inset 0 0.5px 0 ${theme.color.rule}` },
      ]}
    >
      <Thumb photo={credit.photo} kind={credit.kind} size={THUMB} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Txt type="body" {...(credit.lang === undefined ? {} : { lang: credit.lang })}>
          {credit.name}
        </Txt>
        <Txt type="caption" tone="ink2">
          {`${credit.author} · ${credit.licence}`}
        </Txt>
      </View>
      <Icon name="external" tone="ink3" size={theme.size.iconS} />
    </Touch>
  );
}
