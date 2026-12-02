import type { Provider } from '@nestjs/common';

import { CITY_MAP_CUTTER } from '../city-build.api.ts';
import { PmtilesCityMapCutter } from './city-map-cutter.ts';
import { MAP_EXTRACTOR } from './map-extractor.ts';
import { PmtilesExtractor } from './pmtiles-extractor.ts';

/**
 * What the cut of a city's map adds to the places module, for
 * `places.module.ts` to spread into its providers: the cutter behind
 * `CITY_MAP_CUTTER`, which the build of a city version calls, and the tool it
 * cuts with.
 *
 * One binding is not here, because it reads the configuration of the
 * application: `CITY_MAP_SETTINGS` (`map-settings.ts`) — the source of the
 * map, and where the tool is. The object store is global.
 */
export const cityMapProviders: Provider[] = [
  PmtilesExtractor,
  { provide: MAP_EXTRACTOR, useExisting: PmtilesExtractor },
  PmtilesCityMapCutter,
  { provide: CITY_MAP_CUTTER, useExisting: PmtilesCityMapCutter },
];
