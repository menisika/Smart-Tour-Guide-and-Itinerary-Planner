import type { TextStyle } from 'react-native';

import type { FontRole } from '../tokens.generated';

/**
 * The files of the three faces, by the name each is registered under. The
 * faces ship as one file per weight, which is what both phones read; a weight
 * the type scale asks for and no file has is drawn with the nearest one.
 *
 * `fontFiles` is given to `useFonts` at the root of the application. It is a
 * function so that nothing here loads a font file by being imported: a test
 * of a component has no use for them.
 */
const FACES = {
  num: { 600: 'Unbounded_600SemiBold', 700: 'Unbounded_700Bold' },
  text: {
    400: 'Onest_400Regular',
    500: 'Onest_500Medium',
    600: 'Onest_600SemiBold',
    700: 'Onest_700Bold',
  },
  serif: {
    400: 'SourceSerif4_400Regular',
    600: 'SourceSerif4_600SemiBold',
  },
  // Names on the map are drawn by the map from its own glyphs (ADR-0008).
  map: {},
} as const satisfies Record<FontRole, Record<number, string>>;

const ITALICS: Partial<Record<FontRole, Record<number, string>>> = {
  serif: { 400: 'SourceSerif4_400Regular_Italic' },
};

function nearest(files: Record<number, string>, weight: number): string | undefined {
  let best: string | undefined;
  let distance = Infinity;
  for (const [key, name] of Object.entries(files)) {
    // A weight between two files goes to the lighter one: 650 reads as 600.
    const d = Math.abs(Number(key) - weight) + (Number(key) > weight ? 1 : 0);
    if (d < distance) {
      distance = d;
      best = name;
    }
  }
  return best;
}

/**
 * The face of a text: the registered name of the file that holds this weight.
 * With one file per weight the weight is in the name, so no `fontWeight` is
 * set — Android would otherwise embolden an already bold face.
 */
export function fontOf(
  role: FontRole,
  weight: number,
  italic: boolean,
  fallback: string,
): Pick<TextStyle, 'fontFamily' | 'fontStyle'> {
  const upright = nearest(FACES[role], weight);
  const slanted = italic ? nearest(ITALICS[role] ?? {}, weight) : undefined;
  const family = slanted ?? upright;
  return {
    fontFamily: family ?? fallback,
    ...(italic && slanted === undefined ? { fontStyle: 'italic' as const } : {}),
  };
}

/** Every name `fontOf` can return, for the loader to cover. */
export const fontNames: readonly string[] = [
  ...Object.values(FACES).flatMap((files) => Object.values(files)),
  ...Object.values(ITALICS).flatMap((files) => Object.values(files)),
];
