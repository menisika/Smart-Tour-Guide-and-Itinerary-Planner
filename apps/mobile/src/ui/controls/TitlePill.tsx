import { Pane } from '../base/Pane';
import { Txt } from '../base/Txt';
import { useTheme } from '../theme/theme';

/**
 * A pill of words among the round controls: where one is
 * (design/system/parts/controls.js, `titlePill`). It takes the room left
 * between them, and each line ends in an ellipsis rather than wrapping.
 */
export function TitlePill({ lead, rest }: { readonly lead: string; readonly rest: string }) {
  const theme = useTheme();
  return (
    <Pane
      kind="clear"
      corner="full"
      style={{
        flex: 1,
        minWidth: 0,
        justifyContent: 'center',
        minHeight: theme.size.control,
        paddingVertical: theme.space[4],
        paddingHorizontal: theme.space[16],
      }}
    >
      <Txt type="labelStrong" numberOfLines={1}>
        {lead}
      </Txt>
      <Txt type="caption" tone="ink2" numberOfLines={1}>
        {rest}
      </Txt>
    </Pane>
  );
}
