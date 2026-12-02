/**
 * Which ways of the map a person can walk (ADR-0009, point 2, and its
 * consequence: these rules are ours to maintain). They are the rules of the
 * city-data spike (`walkable.ts` there; research report 06, §6.1), written
 * over the tags of a way instead of in SQL.
 *
 * A way is walked when it is a path, a footway, steps, a pedestrian street or
 * a carriageway on which walking is not forbidden. A motorway never is. A
 * trunk road is walked only when it says so. A carriageway whose footway is
 * drawn as a way of its own (`foot=use_sidepath`) is left out, and the footway
 * is walked instead — which is also how a wide road is crossed: along the
 * crossing drawn over it, and nowhere else.
 */

/** The tags of a way, as the map writes them. */
export type WayTags = Readonly<Record<string, string>>;

/** What the graph keeps of a way that is walked. */
export interface FootAccess {
  /** True for a stairway: the "no stairs" Dealbreaker leaves it out (`PRF-3`). */
  readonly stairs: boolean;
}

const WALKED_HIGHWAYS: ReadonlySet<string> = new Set([
  // Made for people on foot, or shared with them.
  'footway',
  'path',
  'pedestrian',
  'steps',
  'corridor',
  'platform',
  'bridleway',
  'cycleway',
  // Calm carriageways.
  'living_street',
  'residential',
  'service',
  'track',
  'unclassified',
  'road',
  // Carriageways with more traffic.
  'tertiary',
  'tertiary_link',
  'secondary',
  'secondary_link',
  'primary',
  'primary_link',
  'trunk',
  'trunk_link',
]);

const FOOT_FORBIDDEN: ReadonlySet<string> = new Set([
  'no',
  'private',
  'use_sidepath',
  'discouraged',
]);
const FOOT_ALLOWED: ReadonlySet<string> = new Set(['yes', 'designated', 'permissive']);
const ACCESS_CLOSED: ReadonlySet<string> = new Set(['no', 'private']);
const TRUNKS: ReadonlySet<string> = new Set(['trunk', 'trunk_link']);
const FOOT_STATED_ON_A_TRUNK: ReadonlySet<string> = new Set(['yes', 'designated']);
const SIDEWALK_PRESENT: ReadonlySet<string> = new Set(['both', 'left', 'right', 'yes']);

/**
 * Whether a way is walked, and as what; `null` for a way that is not.
 *
 * A tag that is absent counts as an empty value, as in the spike.
 */
export function footAccess(tags: WayTags): FootAccess | null {
  const highway = tags['highway'] ?? '';
  const foot = tags['foot'] ?? '';

  if (!WALKED_HIGHWAYS.has(highway)) return null;
  if (FOOT_FORBIDDEN.has(foot)) return null;
  if (ACCESS_CLOSED.has(tags['access'] ?? '') && !FOOT_ALLOWED.has(foot)) return null;
  if (tags['motorroad'] === 'yes') return null;
  if (
    TRUNKS.has(highway) &&
    !FOOT_STATED_ON_A_TRUNK.has(foot) &&
    !SIDEWALK_PRESENT.has(tags['sidewalk'] ?? '')
  ) {
    return null;
  }
  // A cycleway that names no second user is for bicycles alone.
  if (highway === 'cycleway' && !FOOT_ALLOWED.has(foot) && (tags['segregated'] ?? '') === '') {
    return null;
  }

  return { stairs: highway === 'steps' };
}
