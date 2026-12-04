import type { AccessRules, PlaceExperience, PlaceName } from '@promenade/contracts';

/**
 * What a Place of the map is, read from its tags: the rules of the city-data
 * spike (research report 06, §3: the files `kinds.ts` and `focus.ts` of the
 * spike), carried over with no city named, and the kinds of the base
 * (`PLC-5`; ADR-0031, point 22). The first rule that matches decides.
 *
 * The rules are general: they read the tags of the map as its documentation
 * defines them. What differs from city to city — the words that make a
 * street an embankment, the currency of a free entry, the languages of the
 * names — comes from the city's file (`city-file.ts`).
 */

/** The tags of an object of the map. */
export type Tags = Readonly<Record<string, string>>;

/** What the rules make of an object: its kind in the base, and the rule that decided. */
export interface Classified {
  readonly kindId: string;
  /** The rule, as a short name: `museum`, `park`, `cafe`. It sets the visit and the experience. */
  readonly rule: string;
}

const PLAQUE_MEMORIALS = new Set(['plaque', 'blue_plaque', 'stolperstein', 'plate']);
const PLAQUE_MEMORIAL_TYPES = new Set(['plaque', 'plate']);
const LODGING_TOURISM = new Set([
  'hotel',
  'hostel',
  'guest_house',
  'motel',
  'apartment',
  'chalet',
  'camp_site',
  'caravan_site',
  'wilderness_hut',
  'alpine_hut',
  'cabin',
  'glamping',
  'resort',
  'holiday_village',
]);
const VENUE_AMENITY: ReadonlyMap<string, string> = new Map([
  ['cafe', 'cafe'],
  ['restaurant', 'restaurant'],
  ['bar', 'bar'],
  ['pub', 'bar'],
  ['biergarten', 'bar'],
  ['fast_food', 'fast-food'],
  ['food_court', 'fast-food'],
  ['ice_cream', 'fast-food'],
]);
/** Runs by sessions or at night: shown near a Route, not a stop (ADR-0031, point 22). */
const BY_SESSION_AMENITY = new Set([
  'cinema',
  'theatre',
  'concert_hall',
  'nightclub',
  'casino',
  'karaoke_box',
]);
/** Visited without a session: a stop like any Place visited inside (ADR-0031, point 22). */
const ENTERTAINMENT_TOURISM = new Set(['zoo', 'theme_park', 'aquarium']);
const ENTERTAINMENT_LEISURE = new Set([
  'water_park',
  'amusement_arcade',
  'bowling_alley',
  'escape_game',
  'trampoline_park',
  'miniature_golf',
  'indoor_play',
]);
const SIGHT_TOURISM = new Set(['attraction', 'museum', 'gallery', 'artwork']);
const NATURE_LEISURE = new Set(['park', 'nature_reserve', 'beach_resort']);
const NATURE_BOUNDARY = new Set(['protected_area', 'national_park']);
const HISTORIC_NOT_A_SIGHT = new Set(['no', 'district', 'road', 'railway']);

/**
 * What a building is used for, when that use makes it no sight however
 * notable the map calls it: an office, a ministry, an embassy, an institute,
 * a school, a clinic, a shop, a station, a plant, a sports hall, a home. The
 * map gives a Wikidata item to most buildings of a capital's institutions;
 * the item says the building is known, not that it is worth a walk.
 */
const WORKING_KEYS = [
  'office',
  'government',
  'diplomatic',
  'research',
  'healthcare',
  'shop',
  'power',
];
const WORKING_AMENITIES = new Set([
  'embassy',
  'research_institute',
  'university',
  'college',
  'school',
  'kindergarten',
  'hospital',
  'clinic',
  'doctors',
  'dentist',
  'pharmacy',
  'police',
  'fire_station',
  'courthouse',
  'prison',
  'post_office',
  'bank',
  'social_facility',
]);
const WORKING_BUILDINGS = new Set([
  'office',
  'commercial',
  'retail',
  'supermarket',
  'industrial',
  'warehouse',
  'service',
  'hangar',
  'garage',
  'garages',
  'government',
  'university',
  'college',
  'school',
  'kindergarten',
  'hospital',
  'train_station',
  'transportation',
  'sports_hall',
  'sports_centre',
  'apartments',
  'residential',
  'dormitory',
  'house',
  'detached',
  'semidetached_house',
  'terrace',
]);
const WORKING_LEISURE = new Set([
  'sports_centre',
  'sports_hall',
  'stadium',
  'fitness_centre',
  'ice_rink',
  'swimming_pool',
]);
const STATIONS = new Set(['station', 'halt']);

/**
 * A building whose tags give it a use that is no sight (`WORKING_*` above).
 * Read only for a building that nothing but its Wikidata item or its
 * protection made a sight.
 */
export function isWorkingBuilding(tags: Tags): boolean {
  return (
    WORKING_KEYS.some((key) => tags[key] !== undefined) ||
    WORKING_AMENITIES.has(tags['amenity'] ?? '') ||
    WORKING_BUILDINGS.has(tags['building'] ?? '') ||
    WORKING_LEISURE.has(tags['leisure'] ?? '') ||
    STATIONS.has(tags['railway'] ?? '') ||
    STATIONS.has(tags['public_transport'] ?? '')
  );
}

/**
 * A building the map makes notable — by a Wikidata item or a protection —
 * that is no sight: it is used as `isWorkingBuilding` says, and nothing
 * protects it. A protected building stays a sight whatever is inside: it is
 * looked at from the street.
 */
export function isWorkingNotableBuilding(tags: Tags): boolean {
  const building = tags['building'];
  return (
    building !== undefined &&
    building !== 'no' &&
    tags['wikidata'] !== undefined &&
    tags['heritage'] === undefined &&
    isWorkingBuilding(tags)
  );
}

/** At least one hectare: a smaller water is no Place, a smaller ground no Territory (report 06, §3.1, §3.4). */
export const MINIMUM_AREA_SQUARE_METERS = 10_000;

/** A memorial plaque is recognised before anything else: it is a kind of its own (`PLC-5`). */
function isPlaque(tags: Tags): boolean {
  return (
    tags['historic'] === 'memorial' &&
    (PLAQUE_MEMORIALS.has(tags['memorial'] ?? '') ||
      PLAQUE_MEMORIAL_TYPES.has(tags['memorial:type'] ?? ''))
  );
}

/**
 * The kind of an object of the map, or `null` when it is no Place.
 *
 * @param areaSquareMeters the area of the object when it is one; a named water counts from a hectare.
 * @param embankmentWords words that make a named street an embankment, in lower case.
 */
export function classify(
  tags: Tags,
  areaSquareMeters: number | null,
  embankmentWords: readonly string[],
): Classified | null {
  const tourism = tags['tourism'] ?? '';
  const amenity = tags['amenity'] ?? '';
  const leisure = tags['leisure'] ?? '';
  const historic = tags['historic'];
  const name = tags['name'];

  if (isPlaque(tags)) return { kindId: 'memorial-plaque', rule: 'plaque' };
  if (LODGING_TOURISM.has(tourism) || leisure === 'resort')
    return { kindId: 'lodging', rule: 'lodging' };
  const venue = VENUE_AMENITY.get(amenity);
  if (venue !== undefined) return { kindId: 'venue', rule: venue };
  if (BY_SESSION_AMENITY.has(amenity)) return { kindId: 'entertainment-by-session', rule: amenity };
  if (amenity === 'planetarium') return { kindId: 'entertainment', rule: 'planetarium' };
  if (ENTERTAINMENT_TOURISM.has(tourism)) return { kindId: 'entertainment', rule: 'grounds' };
  if (ENTERTAINMENT_LEISURE.has(leisure)) return { kindId: 'entertainment', rule: 'amusement' };
  if (amenity === 'marketplace') return { kindId: 'market', rule: 'market' };
  if (SIGHT_TOURISM.has(tourism)) return { kindId: 'sight', rule: tourism };
  if (amenity === 'place_of_worship') return { kindId: 'sight', rule: 'place-of-worship' };
  if (amenity === 'fountain') return { kindId: 'sight', rule: 'fountain' };
  if (amenity === 'arts_centre') return { kindId: 'sight', rule: 'arts-centre' };
  if (tourism === 'viewpoint') return { kindId: 'nature', rule: 'viewpoint' };
  if (NATURE_LEISURE.has(leisure) || NATURE_BOUNDARY.has(tags['boundary'] ?? '')) {
    return { kindId: 'nature', rule: leisure === 'park' ? 'park' : 'reserve' };
  }
  if (
    leisure === 'garden' &&
    (name !== undefined || ['botanical', 'arboretum'].includes(tags['garden:type'] ?? ''))
  ) {
    return { kindId: 'nature', rule: 'garden' };
  }
  if (tags['natural'] === 'beach') return { kindId: 'nature', rule: 'beach' };
  if (
    tags['natural'] === 'water' &&
    name !== undefined &&
    areaSquareMeters !== null &&
    areaSquareMeters >= MINIMUM_AREA_SQUARE_METERS
  ) {
    return { kindId: 'nature', rule: 'water' };
  }
  if (tags['highway'] !== undefined && isEmbankment(tags, embankmentWords)) {
    return { kindId: 'nature', rule: 'embankment' };
  }
  if (historic !== undefined && !HISTORIC_NOT_A_SIGHT.has(historic)) {
    return { kindId: 'sight', rule: historic === 'memorial' ? 'memorial' : 'historic' };
  }
  const building = tags['building'];
  if (
    building !== undefined &&
    building !== 'no' &&
    (tags['wikidata'] !== undefined || tags['heritage'] !== undefined) &&
    !isWorkingNotableBuilding(tags)
  ) {
    return { kindId: 'sight', rule: 'notable-building' };
  }
  return null;
}

/** An artwork by its type, as a person sees it: something painted on a wall, or something that stands. */
const ARTWORK_CATEGORY: ReadonlyMap<string, string> = new Map([
  ['mural', 'mural'],
  ['graffiti', 'mural'],
  ['street_art', 'mural'],
  ['painting', 'mural'],
  ['mosaic', 'mural'],
  ['sculpture', 'sculpture'],
  ['statue', 'sculpture'],
  ['bust', 'sculpture'],
  ['installation', 'sculpture'],
  ['relief', 'sculpture'],
  ['stone', 'sculpture'],
  ['land_art', 'sculpture'],
  ['fountain', 'fountain'],
]);
const WORSHIP_BUILDINGS = new Set([
  'church',
  'cathedral',
  'chapel',
  'mosque',
  'synagogue',
  'temple',
  'shrine',
  'monastery',
]);
const WORSHIP_HISTORIC = new Set([
  'church',
  'chapel',
  'monastery',
  'wayside_cross',
  'wayside_shrine',
]);
const MEMORIAL_HISTORIC = new Set(['memorial', 'monument', 'tomb']);
const RUINS_HISTORIC = new Set(['archaeological_site', 'ruins']);
const BUILDING_HISTORIC = new Set([
  'building',
  'house',
  'castle',
  'manor',
  'palace',
  'fort',
  'city_gate',
]);
const GREEN_LEISURE = new Set(['park', 'garden', 'nature_reserve']);
const WATER_NATURAL = new Set(['water', 'beach']);

/**
 * What a person sees a Place as — a museum, a church, a mural, a park — read
 * from its tags (ADR-0006, point 3, as amended on 4 December 2026). Monotony
 * is counted over it: two murals in a row are more of the same, a mural and a
 * church are not, though both are of the kind `sight`. The kind is left as it
 * is.
 *
 * `null` where the tags say no more than the kind does — an attraction the map
 * describes no further — and where they make a kind of its own before any
 * sight, as `classify` reads them: a plaque, a hotel, a café, a cinema, a zoo,
 * a market, wherever it stands. The kind stands for the category then. The
 * first rule that matches decides, in the order the kinds are read in: an
 * artwork that is also a memorial is an artwork, as its kind was decided by
 * it. A category is an open identifier, and none of them is the identifier of
 * a kind.
 *
 * The rules are general: they read the tags of the map as its documentation
 * defines them, and name no city.
 *
 * - `museum` — a museum or a gallery; `arts-centre` — an arts centre;
 * - `mural`, `sculpture`, `fountain` — an artwork by its type; `artwork` — one
 *   whose type the map does not say;
 * - `worship` — a place of worship, a church building, a wayside cross;
 * - `memorial` — a memorial, a monument or a tomb that is no plaque;
 * - `fountain`, `viewpoint`, `garden` (a park, a garden, a reserve), `water`
 *   (a lake, a beach), `ruins`, `tower`, `bridge`, `square`;
 * - `building` — a building the map makes notable by a Wikidata item, a
 *   protection or a historic mark, a historic building, a town hall;
 * - `embankment` — a street that is a Place, which only an embankment is.
 */
export function categoryOf(tags: Tags): string | null {
  const tourism = tags['tourism'] ?? '';
  const amenity = tags['amenity'] ?? '';
  const leisure = tags['leisure'] ?? '';
  const historic = tags['historic'] ?? '';
  const building = tags['building'] ?? 'no';
  // What `classify` gives a kind of its own before any sight: the kind is all a person sees.
  if (
    isPlaque(tags) ||
    LODGING_TOURISM.has(tourism) ||
    leisure === 'resort' ||
    VENUE_AMENITY.has(amenity) ||
    BY_SESSION_AMENITY.has(amenity) ||
    amenity === 'planetarium' ||
    ENTERTAINMENT_TOURISM.has(tourism) ||
    ENTERTAINMENT_LEISURE.has(leisure) ||
    amenity === 'marketplace'
  ) {
    return null;
  }

  if (tourism === 'museum' || tourism === 'gallery') return 'museum';
  if (tourism === 'artwork') return ARTWORK_CATEGORY.get(tags['artwork_type'] ?? '') ?? 'artwork';
  if (
    amenity === 'place_of_worship' ||
    WORSHIP_BUILDINGS.has(building) ||
    WORSHIP_HISTORIC.has(historic)
  ) {
    return 'worship';
  }
  if (amenity === 'fountain') return 'fountain';
  if (amenity === 'arts_centre') return 'arts-centre';
  if (MEMORIAL_HISTORIC.has(historic)) return 'memorial';
  if (tourism === 'viewpoint') return 'viewpoint';
  if (GREEN_LEISURE.has(leisure) || NATURE_BOUNDARY.has(tags['boundary'] ?? '')) {
    return 'garden';
  }
  if (WATER_NATURAL.has(tags['natural'] ?? '') || leisure === 'beach_resort') {
    return 'water';
  }
  if (RUINS_HISTORIC.has(historic)) return 'ruins';
  if (tags['man_made'] === 'tower' || historic === 'tower') return 'tower';
  if (
    tags['man_made'] === 'bridge' ||
    historic === 'bridge' ||
    (tags['bridge'] !== undefined && tags['bridge'] !== 'no')
  ) {
    return 'bridge';
  }
  if (tags['place'] === 'square') return 'square';
  if (
    BUILDING_HISTORIC.has(historic) ||
    amenity === 'townhall' ||
    (building !== 'no' &&
      (tags['wikidata'] !== undefined ||
        tags['heritage'] !== undefined ||
        (historic !== '' && historic !== 'no')))
  ) {
    return 'building';
  }
  if (tags['highway'] !== undefined) return 'embankment';
  return null;
}

/** A street whose name, in any of the tags that name it, holds one of the words. */
export function isEmbankment(tags: Tags, words: readonly string[]): boolean {
  if (words.length === 0) return false;
  const names = Object.entries(tags)
    .filter(([key]) => key === 'name' || key.startsWith('name:'))
    .map(([, value]) => value.toLowerCase());
  return names.some((name) => words.some((word) => name.includes(word)));
}

/**
 * Visited inside against the default of its kind: a museum or a gallery is a
 * sight one goes into. Everything else is as its kind says.
 */
export function experienceOf(rule: string): PlaceExperience | undefined {
  return rule === 'museum' || rule === 'gallery' ? 'inside' : undefined;
}

/**
 * How long a visit usually takes at normal pace, in seconds, by rule. No
 * Source says it (report 06, §11): these are starting values, which a Curator
 * changes per Place.
 */
const TYPICAL_VISIT_SECONDS: Readonly<Record<string, number>> = {
  plaque: 120,
  lodging: 0,
  cafe: 2700,
  restaurant: 3600,
  bar: 3600,
  'fast-food': 1200,
  cinema: 7200,
  theatre: 9000,
  concert_hall: 7200,
  nightclub: 10_800,
  casino: 7200,
  karaoke_box: 7200,
  planetarium: 3600,
  grounds: 7200,
  amusement: 3600,
  market: 1800,
  attraction: 1200,
  museum: 3600,
  gallery: 2700,
  artwork: 300,
  'place-of-worship': 900,
  fountain: 300,
  'arts-centre': 1800,
  viewpoint: 600,
  park: 2700,
  reserve: 3600,
  garden: 2700,
  beach: 3600,
  water: 1200,
  embankment: 1800,
  memorial: 600,
  historic: 600,
  'notable-building': 600,
};

/** Ten minutes for a rule the table does not name. */
const DEFAULT_TYPICAL_VISIT_SECONDS = 600;

export function typicalVisitSecondsOf(rule: string): number {
  return TYPICAL_VISIT_SECONDS[rule] ?? DEFAULT_TYPICAL_VISIT_SECONDS;
}

/**
 * Whether an object that is a Place is also a Territory — a named ground of
 * at least a hectare that people enter and that can hold other Places (report
 * 06, §3.4): a park, a garden, a reserve, a zoo or an amusement park, the
 * grounds of a museum or of a historic site. A building is no Territory, and
 * neither is ground the public may not enter.
 */
export function isTerritory(tags: Tags, areaSquareMeters: number | null): boolean {
  if (areaSquareMeters === null || areaSquareMeters < MINIMUM_AREA_SQUARE_METERS) return false;
  if (tags['building'] !== undefined) return false;
  if (['private', 'no'].includes(tags['access'] ?? '')) return false;
  const leisure = tags['leisure'] ?? '';
  const tourism = tags['tourism'] ?? '';
  const historic = tags['historic'] ?? '';
  return (
    ['park', 'garden', 'nature_reserve'].includes(leisure) ||
    ['zoo', 'theme_park', 'museum', 'attraction', 'aquarium'].includes(tourism) ||
    NATURE_BOUNDARY.has(tags['boundary'] ?? '') ||
    ['castle', 'manor', 'memorial', 'archaeological_site', 'monument', 'fort', 'ruins'].includes(
      historic,
    )
  );
}

/** A node that marks a way into a ground: an entrance, or a gate in its fence. */
export const ENTRANCE_BARRIERS = [
  'gate',
  'entrance',
  'turnstile',
  'kissing_gate',
  'swing_gate',
  'lift_gate',
  'stile',
  'full-height_turnstile',
] as const;

/** How far from the boundary of a Territory a marked entrance may stand, in metres (report 06, §3.4). */
export const ENTRANCE_DISTANCE_METERS = 15;

/** The longest value of a name the base keeps. */
const NAME_LIMIT = 512;

/**
 * The names of a Place in the languages of the city (`NFR-26`):
 *
 * - a language's name is the tag `name:<language>`;
 * - the name as it is written where the Place stands — the tag `name` — is
 *   the local one, and is always kept: it marks the language whose name it
 *   equals, or else becomes the name of the first language of the city that
 *   has none of its own;
 * - a language with no name of its own has none: nothing is transliterated
 *   or translated here.
 *
 * The local name is lost only when it differs from the names of every
 * language and every language has one; that Place is counted, not guessed.
 */
export function namesOf(
  tags: Tags,
  languages: readonly string[],
): { readonly names: PlaceName[]; readonly localNameLost: boolean } {
  const own = new Map<string, string>();
  for (const language of languages) {
    const name = clean(tags[`name:${language}`]);
    if (name !== null) own.set(language, name);
  }
  const local = clean(tags['name']);

  let localLanguage: string | null = null;
  let localNameLost = false;
  if (local !== null) {
    localLanguage = languages.find((language) => own.get(language) === local) ?? null;
    if (localLanguage === null) {
      localLanguage = languages.find((language) => !own.has(language)) ?? null;
      if (localLanguage === null) localNameLost = true;
      else own.set(localLanguage, local);
    }
  }

  const names = languages.flatMap((locale): PlaceName[] => {
    const name = own.get(locale);
    return name === undefined
      ? []
      : [{ locale, name, origin: 'source', local: locale === localLanguage }];
  });
  return { names, localNameLost };
}

/** The same rule for a city or an area, whose names carry no mark of the local one. */
export function localizedNamesOf(
  tags: Tags,
  languages: readonly string[],
): { readonly locale: string; readonly name: string }[] {
  return namesOf(tags, languages).names.map(({ locale, name }) => ({ locale, name }));
}

function clean(value: string | undefined): string | null {
  const trimmed = value?.trim().replace(/\s+/g, ' ') ?? '';
  return trimmed === '' ? null : trimmed.slice(0, NAME_LIMIT);
}

/**
 * The Access Rules the tags state (`PLC-3`), or `null` when they state
 * none. Hours are what the map writes; whether the parser can read them is
 * decided when they are resolved, and unreadable hours stay unknown there.
 * `fee=no` is a known free entry, written as zero in the city's currency;
 * `fee=yes` says a ticket is needed and not what it costs.
 */
export function accessRulesOf(tags: Tags, currency: string): AccessRules | null {
  const hours = tags['opening_hours']?.trim() ?? '';
  const fee = tags['fee'];
  const openingHours = hours === '' || hours.length > 2048 ? null : hours;
  if (openingHours === null && fee !== 'yes' && fee !== 'no') return null;

  return {
    openingHours,
    hoursConfidence: openingHours === null ? 'unknown' : 'known',
    price: fee === 'no' ? { amountMinor: 0, currency } : null,
    ticketRequired: fee === 'yes' ? true : fee === 'no' ? false : null,
  };
}

/** The tags of a Place as the base keeps them: what the map writes, within the limits of the base. */
export function keptTags(tags: Tags): Record<string, string> {
  const kept: Record<string, string> = {};
  for (const [key, value] of Object.entries(tags).sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (key.length >= 1 && key.length <= 255 && value.length <= 1024) kept[key] = value;
  }
  return kept;
}
