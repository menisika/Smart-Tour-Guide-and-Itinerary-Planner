/**
 * The fixture archives of `apps/api/fixtures/map-archives`, as what each is
 * drawn with. `fixture-archives.test.ts` draws them again from the streets of
 * the fixed town and compares the bytes, so an archive cannot drift from the
 * streets; the README of that folder says what each is there for.
 */
import type { DrawnMapRequest } from './drawn-map.ts';

export interface FixtureArchive {
  /** The name of the file in the folder of fixture archives. */
  readonly fileName: string;
  /** Everything but the streets, which are the fixed town's. */
  readonly drawing: Omit<DrawnMapRequest, 'streets'>;
}

/** Nobody's data: the streets are invented, and the archive says so. */
const DRAWN_BY_HAND = 'Drawn by hand: the streets of an invented town';

/** About two kilometres of countryside on every side, which a cut to the town leaves behind. */
const COUNTRYSIDE_DEGREES = 0.02;

/** The map of the fixed town, as deep as a published build goes. */
export const TOWN_ARCHIVE: FixtureArchive = {
  fileName: 'small-fixed-city.pmtiles',
  drawing: {
    name: 'The small fixed city',
    description: 'The invented streets of the small fixed city, drawn as a base map for tests.',
    attribution: DRAWN_BY_HAND,
    maxZoom: 15,
    countrysideDegrees: COUNTRYSIDE_DEGREES,
  },
};

/** The same town from another source: a build that stops one zoom earlier. */
export const SHALLOWER_TOWN_ARCHIVE: FixtureArchive = {
  fileName: 'small-fixed-city.zoom-14.pmtiles',
  drawing: {
    name: 'The small fixed city, to zoom 14',
    description:
      'The invented streets of the small fixed city, drawn one zoom less deep: another source of the same map.',
    attribution: DRAWN_BY_HAND,
    maxZoom: 14,
    countrysideDegrees: COUNTRYSIDE_DEGREES,
  },
};

export const FIXTURE_ARCHIVES: readonly FixtureArchive[] = [TOWN_ARCHIVE, SHALLOWER_TOWN_ARCHIVE];
