import { Txt } from '../ui/base/Txt';
import { useTheme } from '../ui/theme/theme';

/**
 * The name of a group of controls that stand on the page itself
 * (design/system/parts/layout.js, `label`): the type and the colour of the
 * title of a list of settings (`ui/lists/ListTitle`), so that a group is
 * named alike in the set-up and in the Profile, and flush with the rows
 * under it, which stand in no card.
 */
export function GroupName({ children }: { readonly children: string }) {
  const theme = useTheme();
  return (
    <Txt
      type="label"
      tone={theme.system === 'android' ? 'accentInk' : 'ink2'}
      role="heading"
      aria-level={2}
      style={{ marginBottom: theme.space[6] }}
    >
      {children}
    </Txt>
  );
}
