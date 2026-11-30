import { View, type ViewProps } from 'react-native';

import { Pane } from '../base/Pane';
import type { Theme } from '../theme/theme';
import { useTheme } from '../theme/theme';
import type { LiftRole, RadiusRole } from '../tokens.generated';

export interface RaisedProps extends ViewProps {
  /** The corner on iOS and the web, where the pane is glass. */
  readonly corner: RadiusRole;
  /** The corner on Android, where it is a Material surface. */
  readonly cornerAndroid?: RadiusRole;
  /** The Material level of the surface on Android. */
  readonly level?: Extract<LiftRole, 'md1' | 'md2' | 'md3'>;
}

/**
 * What rises over the content: a pane of glass on iOS and the web, the raised
 * surface of Material on Android (design/system/css/sheets.css, `[data-os='android']`).
 */
export function Raised({
  corner,
  cornerAndroid = corner,
  level = 'md2',
  style,
  children,
  ...rest
}: RaisedProps) {
  const theme = useTheme();
  if (theme.system === 'android') {
    return (
      <View {...rest} style={[raisedAndroid(theme, cornerAndroid, level), style]}>
        {children}
      </View>
    );
  }
  return (
    <Pane {...rest} kind="regular" corner={corner} style={style}>
      {children}
    </Pane>
  );
}

function raisedAndroid(theme: Theme, corner: RadiusRole, level: LiftRole) {
  return {
    borderRadius: theme.radius[corner],
    backgroundColor: theme.color.mdSurfaceHigh,
    boxShadow: theme.lift[level],
  };
}
