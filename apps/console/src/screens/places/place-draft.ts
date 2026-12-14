import {
  attributeOfEdit,
  type AttributeValue,
  type Boundary,
  type ConsolePlace,
  type CuratorEdit,
  type GeoPoint,
} from '@promenade/contracts';

/**
 * The edits of a Place not saved yet, by the attribute each changes: a page
 * keeps them while the Curator works and sends them together with "Save" —
 * one transaction, a change record each, one entry of the audit log.
 */
export type Draft = ReadonlyMap<string, CuratorEdit>;

export const emptyDraft: Draft = new Map();

/** The draft with one more edit; an edit back to the value the Place holds leaves the draft. */
export function withEdit(draft: Draft, place: ConsolePlace, edit: CuratorEdit): Draft {
  const attribute = attributeOfEdit(edit);
  const next = new Map(draft);
  if (
    same(
      heldValue(edit, place.attributes[attribute]?.value ?? null),
      place.attributes[attribute]?.value ?? null,
    )
  ) {
    next.delete(attribute);
  } else {
    next.set(attribute, edit);
  }
  return next;
}

const same = (a: AttributeValue, b: AttributeValue) => JSON.stringify(a) === JSON.stringify(b);

/** What an attribute will hold once an edit is saved, as the base writes it. */
export function heldValue(edit: CuratorEdit, current: AttributeValue): AttributeValue {
  switch (edit.attribute) {
    case 'name': {
      if (edit.value === null) return null;
      const local =
        typeof current === 'object' &&
        current !== null &&
        !Array.isArray(current) &&
        current['local'] === true;
      const before =
        typeof current === 'object' && current !== null && !Array.isArray(current) ? current : null;
      // The same text keeps its mark: it is no change.
      if (before !== null && before['name'] === edit.value) return current;
      return { name: edit.value, origin: 'curator', local };
    }
    case 'keyPlace':
      return edit.value ? (current ?? { how: 'curator' }) : null;
    case 'location':
    case 'parking':
      return edit.value === null
        ? null
        : { latitude: edit.value.latitude, longitude: edit.value.longitude };
    case 'entrances':
      return edit.value.length === 0
        ? null
        : edit.value.map((point) => ({ latitude: point.latitude, longitude: point.longitude }));
    default:
      return JSON.parse(JSON.stringify(edit.value)) as AttributeValue;
  }
}

/** What an attribute holds as the page shows it: the draft's value, else the Place's. */
export function valueNow(place: ConsolePlace, draft: Draft, attribute: string): AttributeValue {
  const edit = draft.get(attribute);
  const current = place.attributes[attribute]?.value ?? null;
  return edit === undefined ? current : heldValue(edit, current);
}

export const pointOf = (value: AttributeValue): GeoPoint | null => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const { latitude, longitude } = value;
  return typeof latitude === 'number' && typeof longitude === 'number'
    ? { latitude, longitude }
    : null;
};

export const pointsOf = (value: AttributeValue): GeoPoint[] =>
  Array.isArray(value) ? value.flatMap((one) => pointOf(one) ?? []) : [];

export const boundaryOf = (value: AttributeValue): Boundary | null =>
  typeof value === 'object' &&
  value !== null &&
  !Array.isArray(value) &&
  value['type'] === 'MultiPolygon'
    ? (value as unknown as Boundary)
    : null;

/** The points that shape a boundary, its closing point left out. */
export const boundaryPoints = (boundary: Boundary | null): number =>
  boundary === null
    ? 0
    : boundary.coordinates.reduce(
        (sum, polygon) => sum + Math.max(0, (polygon[0]?.length ?? 1) - 1),
        0,
      );
