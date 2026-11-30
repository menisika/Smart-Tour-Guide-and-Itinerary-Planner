import type { TextStyle } from 'react-native';

import type { Theme } from '../theme/theme';
import type { TypeRole } from '../tokens.generated';

/**
 * A role of the type scale set in the face of another role's weight: the
 * design sets some roles a step heavier or lighter than the scale has them
 * (`font: var(--type-body); font-weight: 650`). One file holds one weight, so
 * the weight is taken as the face of the role that has it.
 */
export function weighted(theme: Theme, role: TypeRole, weightOf: TypeRole): TextStyle {
  const face = theme.text(weightOf);
  return {
    ...theme.text(role),
    ...(face.fontFamily === undefined ? {} : { fontFamily: face.fontFamily }),
  };
}
