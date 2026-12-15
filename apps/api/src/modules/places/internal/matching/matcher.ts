import type { Boundary, GeoPoint } from '@promenade/contracts';

import { repeatsOf } from '../sources/repeats.ts';
import type { MapRecord, WikidataRecord } from '../sources/source-records.ts';
import { bestNameSimilarity, metresFrom } from './similarity.ts';

/**
 * Matching the records of the Sources to Places of our own (ADR-0030,
 * points 1, 7; `PLC-11`). A pure function of its input: the same records,
 * Places, links and settings give the same plan, in whatever order they come.
 */

/** The thresholds and distances of matching, and what fits what: settings, set on the labelled set. */
export interface MatchSettings {
  /** A pair at or above this score is matched without a person, per mille. */
  readonly strictScore: number;
  /** A pair at or above this score and below the strict one is doubtful, per mille. */
  readonly doubtfulScore: number;
  /** Within this distance position counts in full. */
  readonly nearMeters: number;
  /** Beyond this distance a pair is no pair; between the two, position counts down to a half. */
  readonly farMeters: number;
  /** An explicit link to an item none of whose classes is known is plausible within this distance. */
  readonly explicitLinkMeters: number;
  /** The kinds of Place each class of Wikidata fits, by class: data. */
  readonly classKinds: Readonly<Record<string, readonly string[]>>;
  /** The classes whose items are no Place of any kind — streets, stops, companies: never matched. */
  readonly notPlaceClasses: readonly string[];
}

/** A Place of our own, as matching sees it. */
export interface PlaceCandidate {
  readonly placeId: string;
  readonly kindId: string;
  readonly location: GeoPoint;
  readonly boundary: Boundary | null;
  /** Its names in every language. */
  readonly names: readonly string[];
}

/** Where a record is linked to: a Place of the base, or a Place this plan makes. */
export type LinkTarget =
  | { readonly placeId: string }
  /** The position of the Place among {@link MatchPlan.newPlaces}. */
  | { readonly newPlace: number };

/** How a link was made (the `linked_by` of `places.source_link`). */
export type LinkedBy = 'created' | 'explicit' | 'position-and-name' | 'repeat';

export interface PlannedLink {
  readonly sourceId: string;
  readonly recordId: string;
  readonly target: LinkTarget;
  readonly linkedBy: LinkedBy;
  /** The score of a match, per mille; `null` for a link that is not a match by score. */
  readonly score: number | null;
}

/** What a Curator decides a doubtful pair on. */
export interface PairEvidence {
  readonly recordNames: readonly string[];
  readonly placeNames: readonly string[];
  readonly metres: number;
  readonly nameScore: number;
  readonly kindId: string;
  readonly classes: readonly string[];
  /**
   * Where the record stands, so that the console draws the two on a map
   * (S1.3-08); absent from a pair queued before it was kept.
   */
  readonly recordLocation?: { readonly latitude: number; readonly longitude: number };
}

export interface DoubtfulPair {
  readonly sourceId: string;
  readonly recordId: string;
  readonly target: LinkTarget;
  readonly score: number;
  readonly evidence: PairEvidence;
}

export interface MatchPlan {
  /** The links the plan adds, in the order of Source and record. */
  readonly links: readonly PlannedLink[];
  /** The map record each new Place is made of, in the order of their identifiers. */
  readonly newPlaces: readonly MapRecord[];
  /** Pairs between the two thresholds: the Curator's where an area is opened to one, unmatched elsewhere. */
  readonly doubtful: readonly DoubtfulPair[];
  /** By Source: how many records are linked to a Place after the plan, and how many are not. */
  readonly counts: ReadonlyMap<string, { readonly matched: number; readonly unmatched: number }>;
}

export interface MatchInput {
  /** The Source whose records make Places: the map. */
  readonly mapSourceId: string;
  readonly map: readonly MapRecord[];
  readonly wikidataSourceId: string;
  readonly wikidata: readonly WikidataRecord[];
  readonly places: readonly PlaceCandidate[];
  /** The links kept between runs, by `<Source> <record>`, to a Place. */
  readonly links: ReadonlyMap<string, string>;
  /** The pairs a Curator rejected, as `<Source> <record> <Place>`: never matched, never queued again. */
  readonly rejected: ReadonlySet<string>;
  readonly settings: MatchSettings;
}

export const linkKey = (sourceId: string, recordId: string): string => `${sourceId} ${recordId}`;
const pairKey = (sourceId: string, recordId: string, placeId: string): string =>
  `${sourceId} ${recordId} ${placeId}`;

const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** As the base issues identifiers: whole numbers, compared as numbers. */
const byNumber = (a: string, b: string): number => a.length - b.length || byText(a, b);

/** A record's names, as matching compares them. */
function namesOfMap(record: MapRecord): string[] {
  return record.names.map((name) => name.name);
}

/**
 * Whether an item of Wikidata may be a Place of the kind: one of its classes
 * fits the kind; or none of them is known at all and the item is near.
 * `false` too for an item of a class that is no Place.
 */
export function classFits(
  classes: readonly string[],
  kindId: string,
  metres: number,
  settings: MatchSettings,
): boolean {
  if (classes.some((one) => settings.notPlaceClasses.includes(one))) return false;
  const known = classes.filter((one) => settings.classKinds[one] !== undefined);
  if (known.some((one) => settings.classKinds[one]?.includes(kindId) === true)) return true;
  return known.length === 0 && metres <= settings.explicitLinkMeters;
}

/** What is left of a score when a record of the map is of another kind than the Place: the two read one object two ways. */
const OTHER_KIND_SHARE = 900;

/**
 * The score of a pair, per mille: the similarity of their names, times what
 * their distance leaves of it — all within {@link MatchSettings.nearMeters},
 * down to a half at {@link MatchSettings.farMeters} — halved again when the
 * classes of an item are known and none fits the kind of the Place, and
 * lowered a little when a record of the map has another kind than the Place:
 * the same name on the same spot is the same Place however its kind was
 * read, a name that is only alike is then a Curator's to decide. `null` for
 * no pair: too far, or an item of a class that is no Place.
 */
export function pairScore(
  record: {
    readonly names: readonly string[];
    readonly location: GeoPoint;
    /** The classes of an item of Wikidata; `null` for a record of the map. */
    readonly classes: readonly string[] | null;
    /** The kind of a record of the map. */
    readonly kindId?: string;
  },
  place: PlaceCandidate,
  settings: MatchSettings,
): { readonly score: number; readonly metres: number; readonly nameScore: number } | null {
  const metres = metresFrom(record.location, place);
  if (metres > settings.farMeters) return null;
  if (record.classes?.some((one) => settings.notPlaceClasses.includes(one)) === true) return null;
  const nameScore = bestNameSimilarity(record.names, place.names);
  const span = Math.max(1, settings.farMeters - settings.nearMeters);
  const distanceShare =
    metres <= settings.nearMeters
      ? 1000
      : 1000 - Math.floor((500 * (metres - settings.nearMeters)) / span);
  const known = (record.classes ?? []).filter((one) => settings.classKinds[one] !== undefined);
  const kindShare =
    known.length > 0 && !known.some((one) => settings.classKinds[one]?.includes(place.kindId))
      ? 500
      : record.kindId !== undefined && record.kindId !== place.kindId
        ? OTHER_KIND_SHARE
        : 1000;
  return {
    score: Math.floor((Math.floor((nameScore * distanceShare) / 1000) * kindShare) / 1000),
    metres,
    nameScore,
  };
}

interface Scored {
  readonly sourceId: string;
  readonly recordId: string;
  readonly target: LinkTarget;
  readonly targetKey: string;
  readonly score: number;
  readonly evidence: PairEvidence;
}

/** Pairs best first; between equals, by record and then by Place, so the order of input does not matter. */
function bestFirst(a: Scored, b: Scored): number {
  return b.score - a.score || byText(a.recordId, b.recordId) || byText(a.targetKey, b.targetKey);
}

/**
 * Matches the records of the map and Wikidata to Places, in three steps
 * (ADR-0030, point 7), and says which records make new Places (point 1).
 *
 * 1. **The map.** A record linked before keeps its Place, whatever it is
 *    called or wherever it stands now: identifiers stay put. A record that
 *    repeats another of its kind — the same item within 250 m, a name in
 *    common within 30 m (`repeats.ts`) — is linked to that one's Place. A
 *    record linked to nothing is matched by position and name to a Place of
 *    its kind that no record of the map is linked to — a Place loaded from a
 *    seed, or one whose record was deleted and drawn again. Above the strict
 *    threshold it is linked; between the thresholds the pair is doubtful
 *    and the record stays unmatched; below, a record named in a Source makes
 *    a new Place.
 * 2. **Explicit links.** An item of Wikidata that a record of the map names
 *    is linked to that record's Place when its class fits the Place's kind.
 * 3. **Position and name** for every other item, against every Place, linked
 *    above the strict threshold; doubtful between the thresholds.
 *
 * A record is linked to one Place; a Place may hold several records — the
 * map's repeats, and Wikidata's two items for one thing. A pair a Curator
 * rejected is no pair.
 */
export function matchRecords(input: MatchInput): MatchPlan {
  const { settings } = input;
  const map = [...input.map].sort((a, b) => byText(a.recordId, b.recordId));
  const items = [...input.wikidata].sort((a, b) => byText(a.recordId, b.recordId));
  const places = [...input.places].sort((a, b) => byNumber(a.placeId, b.placeId));
  const placeById = new Map(places.map((place) => [place.placeId, place]));
  const itemById = new Map(items.map((item) => [item.recordId, item]));

  const links: PlannedLink[] = [];
  const doubtful: DoubtfulPair[] = [];
  const newPlaces: MapRecord[] = [];
  /** Where each record of the map is, once decided. */
  const mapTarget = new Map<string, LinkTarget>();
  const keyOfTarget = (target: LinkTarget): string =>
    'placeId' in target ? target.placeId : `new ${String(target.newPlace)}`;
  const targetKind = (target: LinkTarget): string | undefined =>
    'placeId' in target
      ? placeById.get(target.placeId)?.kindId
      : newPlaces[target.newPlace]?.kindId;

  for (const record of map) {
    const linked = input.links.get(linkKey(input.mapSourceId, record.recordId));
    if (linked !== undefined) mapTarget.set(record.recordId, { placeId: linked });
  }

  // 1. The map. Repeats of a record go where it goes.
  const repeats = repeatsOf(
    map
      .filter((record) => record.names.length > 0)
      .map((record) => ({
        key: record.recordId,
        kindId: record.kindId,
        wikidata: record.wikidataItem ?? undefined,
        names: namesOfMap(record),
        location: record.location,
        territory: record.boundary !== null,
      })),
  );
  const representativeOf = (recordId: string): string => repeats.get(recordId) ?? recordId;
  const members = new Map<string, string[]>();
  for (const record of map) {
    const representative = representativeOf(record.recordId);
    members.set(representative, [...(members.get(representative) ?? []), record.recordId]);
  }

  const unlinked: MapRecord[] = [];
  for (const record of map) {
    if (representativeOf(record.recordId) !== record.recordId) continue;
    if (mapTarget.has(record.recordId)) continue;
    const linkedMember = (members.get(record.recordId) ?? []).find((one) => mapTarget.has(one));
    const target = linkedMember === undefined ? undefined : mapTarget.get(linkedMember);
    if (target !== undefined) {
      mapTarget.set(record.recordId, target);
      links.push({
        sourceId: input.mapSourceId,
        recordId: record.recordId,
        target,
        linkedBy: 'repeat',
        score: null,
      });
      continue;
    }
    unlinked.push(record);
  }

  // Places no record of the map is linked to: those a record may be matched to by position and name.
  const heldByMap = new Set(
    [...mapTarget.values()].flatMap((target) => ('placeId' in target ? [target.placeId] : [])),
  );
  const orphans = places.filter((place) => !heldByMap.has(place.placeId));
  const scored: Scored[] = [];
  for (const record of unlinked) {
    for (const place of orphans) {
      if (input.rejected.has(pairKey(input.mapSourceId, record.recordId, place.placeId))) continue;
      const pair = pairScore(
        {
          names: namesOfMap(record),
          location: record.location,
          classes: null,
          kindId: record.kindId,
        },
        place,
        settings,
      );
      if (pair === null || pair.score < settings.doubtfulScore) continue;
      scored.push({
        sourceId: input.mapSourceId,
        recordId: record.recordId,
        target: { placeId: place.placeId },
        targetKey: place.placeId,
        score: pair.score,
        evidence: {
          recordNames: namesOfMap(record),
          placeNames: place.names,
          metres: pair.metres,
          nameScore: pair.nameScore,
          kindId: place.kindId,
          classes: [],
          recordLocation: {
            latitude: record.location.latitude,
            longitude: record.location.longitude,
          },
        },
      });
    }
  }
  const matchedRecords = new Set<string>();
  const matchedPlaces = new Set<string>();
  const doubtfulRecords = new Set<string>();
  for (const pair of scored.sort(bestFirst)) {
    if (matchedRecords.has(pair.recordId) || matchedPlaces.has(pair.targetKey)) continue;
    if (pair.score >= settings.strictScore) {
      matchedRecords.add(pair.recordId);
      matchedPlaces.add(pair.targetKey);
      mapTarget.set(pair.recordId, pair.target);
      links.push({
        sourceId: pair.sourceId,
        recordId: pair.recordId,
        target: pair.target,
        linkedBy: 'position-and-name',
        score: pair.score,
      });
    } else if (!doubtfulRecords.has(pair.recordId)) {
      doubtfulRecords.add(pair.recordId);
      doubtful.push({
        sourceId: pair.sourceId,
        recordId: pair.recordId,
        target: pair.target,
        score: pair.score,
        evidence: pair.evidence,
      });
    }
  }

  // A record matched to nothing and named in a Source makes a Place.
  for (const record of unlinked) {
    if (mapTarget.has(record.recordId) || doubtfulRecords.has(record.recordId)) continue;
    const item = record.wikidataItem === null ? undefined : itemById.get(record.wikidataItem);
    const namedByItem =
      item !== undefined &&
      item.labels.length > 0 &&
      classFits(item.classes, record.kindId, metresFrom(item.location, record), settings);
    if (record.names.length === 0 && !namedByItem) continue;
    const target: LinkTarget = { newPlace: newPlaces.length };
    newPlaces.push(record);
    mapTarget.set(record.recordId, target);
    links.push({
      sourceId: input.mapSourceId,
      recordId: record.recordId,
      target,
      linkedBy: 'created',
      score: null,
    });
  }

  // The repeats of a record follow it.
  for (const record of map) {
    const representative = representativeOf(record.recordId);
    if (representative === record.recordId || mapTarget.has(record.recordId)) continue;
    const target = mapTarget.get(representative);
    if (target === undefined) continue;
    mapTarget.set(record.recordId, target);
    links.push({
      sourceId: input.mapSourceId,
      recordId: record.recordId,
      target,
      linkedBy: 'repeat',
      score: null,
    });
  }

  // 2. Explicit links of the map to Wikidata, when the item's class fits.
  const itemTarget = new Map<string, LinkTarget>();
  for (const item of items) {
    const linked = input.links.get(linkKey(input.wikidataSourceId, item.recordId));
    if (linked !== undefined) itemTarget.set(item.recordId, { placeId: linked });
  }
  for (const item of items) {
    if (itemTarget.has(item.recordId)) continue;
    const naming = map
      .filter((record) => record.wikidataItem === item.recordId && mapTarget.has(record.recordId))
      .map((record) => ({ record, metres: metresFrom(item.location, record) }))
      .sort((a, b) => a.metres - b.metres || byText(a.record.recordId, b.record.recordId));
    const plausible = naming.find(({ record, metres }) =>
      classFits(item.classes, record.kindId, metres, settings),
    );
    const target = plausible === undefined ? undefined : mapTarget.get(plausible.record.recordId);
    if (target === undefined) continue;
    itemTarget.set(item.recordId, target);
    links.push({
      sourceId: input.wikidataSourceId,
      recordId: item.recordId,
      target,
      linkedBy: 'explicit',
      score: null,
    });
  }

  // 3. Position and name for the other items, against every Place.
  const everyPlace: { readonly target: LinkTarget; readonly candidate: PlaceCandidate }[] = [
    ...places.map((place) => ({
      target: { placeId: place.placeId },
      candidate: place,
    })),
    ...newPlaces.map((record, index) => ({
      target: { newPlace: index },
      candidate: {
        placeId: `new ${String(index)}`,
        kindId: record.kindId,
        location: record.location,
        boundary: record.boundary,
        names: namesOfMap(record),
      },
    })),
  ];
  const itemPairs: Scored[] = [];
  for (const item of items) {
    if (itemTarget.has(item.recordId)) continue;
    const names = item.labels.map((label) => label.name);
    if (names.length === 0) continue;
    for (const { target, candidate } of everyPlace) {
      const placeKey = keyOfTarget(target);
      if (input.rejected.has(pairKey(input.wikidataSourceId, item.recordId, placeKey))) continue;
      const pair = pairScore(
        { names, location: item.location, classes: item.classes },
        candidate,
        settings,
      );
      if (pair === null || pair.score < settings.doubtfulScore) continue;
      itemPairs.push({
        sourceId: input.wikidataSourceId,
        recordId: item.recordId,
        target,
        targetKey: placeKey,
        score: pair.score,
        evidence: {
          recordNames: names,
          placeNames: candidate.names,
          metres: pair.metres,
          nameScore: pair.nameScore,
          kindId: targetKind(target) ?? candidate.kindId,
          classes: item.classes,
          recordLocation: { latitude: item.location.latitude, longitude: item.location.longitude },
        },
      });
    }
  }
  const decidedItems = new Set<string>();
  for (const pair of itemPairs.sort(bestFirst)) {
    if (decidedItems.has(pair.recordId)) continue;
    decidedItems.add(pair.recordId);
    if (pair.score >= settings.strictScore) {
      itemTarget.set(pair.recordId, pair.target);
      links.push({
        sourceId: pair.sourceId,
        recordId: pair.recordId,
        target: pair.target,
        linkedBy: 'position-and-name',
        score: pair.score,
      });
    } else {
      doubtful.push({
        sourceId: pair.sourceId,
        recordId: pair.recordId,
        target: pair.target,
        score: pair.score,
        evidence: pair.evidence,
      });
    }
  }

  const counts = new Map([
    [input.mapSourceId, { matched: mapTarget.size, unmatched: map.length - mapTarget.size }],
    [
      input.wikidataSourceId,
      { matched: itemTarget.size, unmatched: items.length - itemTarget.size },
    ],
  ]);
  return {
    links: links.sort((a, b) => byText(a.sourceId, b.sourceId) || byText(a.recordId, b.recordId)),
    newPlaces,
    doubtful: doubtful.sort(
      (a, b) => byText(a.sourceId, b.sourceId) || byText(a.recordId, b.recordId),
    ),
    counts,
  };
}
