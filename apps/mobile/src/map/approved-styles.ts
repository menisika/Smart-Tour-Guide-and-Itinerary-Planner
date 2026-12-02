import dark from '../../../../design/system/map/style.dark.json';
import light from '../../../../design/system/map/style.light.json';
import sun from '../../../../design/system/map/style.sun.json';
import type { Scheme } from '../ui/tokens.generated';
import type { MapStyle } from './map-style';

/**
 * The styles of the map, as the approved design has them: one per theme,
 * generated from the tokens by `design/tools/build-system.mjs` and kept
 * current by `pnpm lint:design`. The application draws no map of its own
 * invention — it reads these and says where the tiles and the glyphs are and
 * which language the names are in (`map-style.ts`).
 *
 * They are read from the design system where they lie. The other generated
 * files of the design reach the application as copies under `src/ui`; these
 * three wait for the same treatment by `design/tools/build-code.mjs`.
 */
export const approvedStyles: Readonly<Record<Scheme, MapStyle>> = {
  light: light as unknown as MapStyle,
  dark: dark as unknown as MapStyle,
  sun: sun as unknown as MapStyle,
};
