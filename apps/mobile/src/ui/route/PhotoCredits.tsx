import { useState } from 'react';
import { View } from 'react-native';

import { Icon } from '../base/Icon';
import { Touch } from '../base/Touch';
import { Txt } from '../base/Txt';
import { type Credit, CreditRow } from '../lists/CreditRow';
import { useTheme } from '../theme/theme';

/**
 * Whom the photographs of a list of Places are to be credited to (`NFR-19`;
 * `docs/ui-rules.md`, rule 1.2): one tap away, behind the camera — the sign
 * the platforms give photographs — with its words beside it, once under the
 * list, so that no row carries the same sign (rule 1.4). Opened, it lists
 * each photograph with what it shows, its author and its licence, and each
 * row leads to the page the photograph was taken from.
 *
 * Nothing is drawn for a list with no photograph.
 */
export function PhotoCredits({
  label,
  credits,
}: {
  /** "Photo credits", in the words of the interface: the name of the control and of the list. */
  readonly label: string;
  readonly credits: readonly Credit[];
}) {
  const theme = useTheme();
  const { space } = theme;
  const [open, setOpen] = useState(false);
  if (credits.length === 0) return null;

  return (
    <View>
      <Touch
        accessibilityRole="button"
        aria-expanded={open}
        onPress={() => {
          setOpen((was) => !was);
        }}
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: space[8],
          minHeight: theme.size.control,
          paddingVertical: space[8],
        }}
      >
        <Icon name="camera" tone="ink2" size={theme.size.iconS} />
        <Txt type="caption" tone="ink2" style={{ flex: 1 }}>
          {label}
        </Txt>
        <Icon name={open ? 'chevronUp' : 'chevronDown'} tone="ink3" size={theme.size.iconS} />
      </Touch>
      {open ? (
        <View role="list" aria-label={label}>
          {credits.map((credit, index) => (
            <View key={`${credit.page}|${credit.name}`} role="listitem">
              <CreditRow credit={credit} first={index === 0} />
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

/** The credits of photographs, each once: a photograph shown twice is credited once. */
export function creditsOnce(credits: readonly Credit[]): Credit[] {
  const seen = new Set<string>();
  return credits.filter((credit) => {
    const key = `${credit.page}|${credit.name}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
