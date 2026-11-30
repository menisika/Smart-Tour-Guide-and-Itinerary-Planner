import type { TextStyle } from 'react-native';

import { fontOf } from '../theme/fonts';
import { font } from '../tokens.generated';

/**
 * The text face at another weight than its role has: the design often sets a
 * role and then moves only its weight (`font: var(--type-label); font-weight: 500`).
 */
export function weight(value: number): Pick<TextStyle, 'fontFamily' | 'fontStyle'> {
  return fontOf('text', value, false, font.text.fallback);
}

/** Fills its parent: what stands over a whole stage or a whole screen. */
export const FILL = { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 } as const;
