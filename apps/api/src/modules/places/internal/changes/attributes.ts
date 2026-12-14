import type {
  AttributeValue,
  ChangeOrigin,
  GeoPoint,
  KeyPlaceValue,
  Place,
  PlaceNameOrigin,
} from '@promenade/contracts';

import { canonicalJson } from '../city-version/canonical-json.ts';

/**
 * The attributes of a Place as change records see them (ADR-0031, points 1
 * and 4): one value per attribute, as JSON, `null` for "none".
 *
 * | Attribute                 | Value                                                   |
 * | ------------------------- | ------------------------------------------------------- |
 * | `kindId`, `experience`, `status` | the text                                         |
 * | `typicalVisitSeconds`, `triggerRadiusMeters` | the number, or `null`                |
 * | `manual`, `hidden`, `curatorSelected` | `true` or `false`                           |
 * | `parentTerritoryId`       | the identifier of the parent, or `null`                 |
 * | `location`                | `{ latitude, longitude }`                               |
 * | `boundary`                | the GeoJSON `MultiPolygon`, or `null`                   |
 * | `entrances`               | the points of the Entrances of a Territory, or `null`   |
 * | `tags`                    | the tags, key to value                                  |
 * | `openingHours`            | `{ openingHours, hoursConfidence }`, or `null` for none |
 * | `price`                   | `{ amountMinor, currency }`, or `null`                  |
 * | `ticketRequired`          | `true`, `false` or `null`                               |
 * | `name:<language>`         | `{ name, origin, local }`, or `null`                    |
 * | `theme:<theme>`           | the score in fixed point, or `null`                     |
 * | `parking:<Travel Mode>`   | `{ latitude, longitude }`, or `null`                    |
 * | `keyPlace`                | `{ how }` — `views`, `heritage`, `curator` —, or `null` |
 *
 * The mark of a name — from a Source, transliterated, generated, set by a
 * Curator — is part of its value (ADR-0030, point 4).
 */
export type PlaceState = Readonly<Record<string, AttributeValue>>;

/** A name as its attribute holds it. */
export interface NameValue {
  readonly name: string;
  readonly origin: PlaceNameOrigin;
  readonly local: boolean;
}

/** The attributes that change what a Place is or where it is: a change of them is a Curator's where ADR-0031, point 11 says so. */
export const STRUCTURAL_ATTRIBUTES: ReadonlySet<string> = new Set([
  'kindId',
  'status',
  'location',
  'boundary',
]);

/** Whether two values of an attribute say the same: compared as canonical JSON. */
export function sameValue(a: AttributeValue | undefined, b: AttributeValue | undefined): boolean {
  return canonicalJson(normalised(a ?? null)) === canonicalJson(normalised(b ?? null));
}

/** The value written the one way: a key that holds `undefined` is left out. */
function normalised(value: AttributeValue): AttributeValue {
  return JSON.parse(JSON.stringify(value)) as AttributeValue;
}

/** The value as canonical JSON, for a key or a message. */
export function writtenValue(value: AttributeValue): string {
  return canonicalJson(normalised(value));
}

/** A point as an attribute holds it: latitude and longitude only. */
function pointValue(point: GeoPoint): AttributeValue {
  return { latitude: point.latitude, longitude: point.longitude };
}

/** The hours of a Place as the attribute holds them: none when no hours are written. */
export function hoursValue(
  rules: Pick<NonNullable<Place['accessRules']>, 'openingHours' | 'hoursConfidence'> | null,
): AttributeValue {
  if (rules?.openingHours == null) return null;
  return { openingHours: rules.openingHours, hoursConfidence: rules.hoursConfidence };
}

/**
 * The state of a Place as change records see it: every attribute it holds,
 * from the Place as the base reads it, the Entrances of a Territory and its
 * place on the list of Key Places. Attributes of a family — names, themes,
 * parking — appear for the members the Place has; a member that is absent
 * holds `null`, and so does `keyPlace` for a Place that is not on the list.
 */
export function stateOfPlace(
  place: Place,
  entrances: readonly GeoPoint[],
  keyPlace: KeyPlaceValue = null,
): PlaceState {
  const state: Record<string, AttributeValue> = {
    kindId: place.kindId,
    experience: place.experience,
    typicalVisitSeconds: place.typicalVisitSeconds,
    status: place.status,
    parentTerritoryId: place.parentTerritoryId,
    manual: place.manual,
    triggerRadiusMeters: place.triggerRadiusMeters,
    hidden: place.hidden,
    curatorSelected: place.curatorSelected,
    location: pointValue(place.location),
    boundary: place.boundary === null ? null : normalised(place.boundary),
    entrances: entrances.length === 0 ? null : entrances.map(pointValue),
    tags: { ...place.tags },
    openingHours: hoursValue(place.accessRules),
    price:
      place.accessRules?.price === null || place.accessRules === null
        ? null
        : {
            amountMinor: place.accessRules.price.amountMinor,
            currency: place.accessRules.price.currency,
          },
    ticketRequired: place.accessRules?.ticketRequired ?? null,
  };
  for (const name of place.names) {
    state[`name:${name.locale}`] = { name: name.name, origin: name.origin, local: name.local };
  }
  for (const score of place.themeScores) state[`theme:${score.themeId}`] = score.score;
  for (const point of place.parking) {
    state[`parking:${point.travelMode}`] = pointValue(point.location);
  }
  if (keyPlace !== null) state['keyPlace'] = { how: keyPlace.how };
  return state;
}

/** The value of an attribute in a state: `null` for one it does not hold. */
export function valueIn(state: PlaceState, attribute: string): AttributeValue {
  return state[attribute] ?? null;
}

/** Two states say the same: every attribute of either holds the same value in both. */
export function sameState(a: PlaceState, b: PlaceState): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].every((key) => sameValue(valueIn(a, key), valueIn(b, key)));
}

/** The attributes on which two states differ, in ascending order. */
export function differingAttributes(a: PlaceState, b: PlaceState): string[] {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].filter((key) => !sameValue(valueIn(a, key), valueIn(b, key))).sort();
}

/**
 * An origin as one text (`origin_key` of the table): `source:<Source>`,
 * `freshness-check:<check>`, `derived:<rule>`, and `correction`, `curator`,
 * `preparation`. Every Curator is one origin.
 */
export function originKeyOf(origin: ChangeOrigin): string {
  switch (origin.kind) {
    case 'source':
      return `source:${origin.sourceId}`;
    case 'freshness-check':
      return `freshness-check:${origin.checkId}`;
    case 'derived':
      return `derived:${origin.rule}`;
    case 'correction':
    case 'curator':
    case 'preparation':
      return origin.kind;
  }
}
