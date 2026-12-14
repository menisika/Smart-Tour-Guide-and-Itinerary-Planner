import type { AccessRules, Place, TravelMode } from '@promenade/contracts';

/**
 * Where the attributes of a Place came from (`PLC-1`; ADR-0031, point 4).
 *
 * Each attribute has two references to change records: the record that set
 * its value — its provenance and licence — and the record that last confirmed
 * it — its last-checked date. In the tables they are the columns
 * `<attribute>_set_by` and `<attribute>_confirmed_by` beside the value, and
 * `set_by` and `confirmed_by` on a row that is one attribute: a name, a
 * parking point, the score of a theme, an Entrance. They are empty until
 * change records fill them.
 */
export interface AttributeReferences {
  /** The change record that set the value, or `null` when none did. */
  readonly setBy: string | null;
  /** The change record that last confirmed the value, or `null` when none did. */
  readonly confirmedBy: string | null;
}

/**
 * The attributes kept on the row of the Place itself, by their names in
 * `Place` — and its Entrances, which are rows of their own that one change
 * record sets together.
 */
export const placeAttributes = [
  'kindId',
  'experience',
  'typicalVisitSeconds',
  'status',
  'parentTerritoryId',
  'manual',
  'triggerRadiusMeters',
  'hidden',
  'curatorSelected',
  'location',
  'boundary',
  'tags',
] as const satisfies readonly (keyof Place)[];

/**
 * What the references of a Place hold for its own row: its attributes, its
 * place on the list of Key Places, and its Entrances.
 */
export type PlaceAttribute = (typeof placeAttributes)[number] | 'keyPlace' | 'entrances';

/** The Access Rules that are referred to one by one; the confidence belongs to the hours. */
export const accessRuleAttributes = [
  'openingHours',
  'price',
  'ticketRequired',
] as const satisfies readonly (keyof AccessRules)[];
export type AccessRuleAttribute = (typeof accessRuleAttributes)[number];

/** The references of everything one Place holds. */
export interface PlaceReferences {
  readonly attributes: Readonly<Record<PlaceAttribute, AttributeReferences>>;
  /** `null` when the Place has no Access Rules of its own. */
  readonly accessRules: Readonly<Record<AccessRuleAttribute, AttributeReferences>> | null;
  /** By the code of the language. */
  readonly names: Readonly<Record<string, AttributeReferences>>;
  readonly parking: Readonly<Partial<Record<TravelMode, AttributeReferences>>>;
  /** By the identifier of the theme. */
  readonly themeScores: Readonly<Record<string, AttributeReferences>>;
}
