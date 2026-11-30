import type { ReactNode } from 'react';
import { Image, View, type ImageSourcePropType } from 'react-native';

import mapDark from '../../../assets/specimens/map.dark.jpg';
import mapLight from '../../../assets/specimens/map.light.jpg';
import mapSun from '../../../assets/specimens/map.sun.jpg';
import photograph from '../../../assets/specimens/photo-02.jpg';
import { useTheme } from '../theme/theme';
import type { Scheme } from '../tokens.generated';
import type { Specimen } from './specimen';

/** The map of the mockups as a picture, drawn by design/tools/export-specimen-assets.mjs. */
const MAP: Record<Scheme, ImageSourcePropType> = { light: mapLight, dark: mapDark, sun: mapSun };

/** A photograph of a Place; its author and licence are in the sample data, and shown where the design shows them. */
export const PHOTOGRAPH: ImageSourcePropType = photograph;

/** The width of the phone the mockups are drawn on. */
export const STAGE_WIDTH = 390;

/**
 * The piece of a screen a specimen stands on, at the width of a phone: over
 * the map, over a photograph, or on the solid page.
 */
export function Stage({
  backdrop,
  height,
  width = STAGE_WIDTH,
  children,
}: {
  readonly backdrop: Specimen['backdrop'];
  /** The least height of the stage; it grows with what stands on it. */
  readonly height: number;
  readonly width?: number;
  readonly children: ReactNode;
}) {
  const theme = useTheme();
  const picture = backdrop === 'map' ? MAP[theme.scheme] : backdrop === 'photo' ? PHOTOGRAPH : null;

  return (
    <View
      style={{
        width,
        maxWidth: '100%',
        minHeight: theme.scaled(height, 'body'),
        overflow: 'hidden',
        borderRadius: theme.radius.m,
        backgroundColor: backdrop === 'page' ? theme.color.surface : theme.color.mGround,
        justifyContent: backdrop === 'page' ? 'flex-start' : 'flex-end',
        padding: backdrop === 'page' ? theme.space[20] : 0,
      }}
    >
      {picture === null ? null : (
        <Image
          source={picture}
          resizeMode="cover"
          aria-hidden
          alt=""
          style={{
            position: 'absolute',
            top: 0,
            right: 0,
            bottom: 0,
            left: 0,
            width: '100%',
            height: '100%',
          }}
        />
      )}
      {children}
    </View>
  );
}
