import type { GeoPoint } from '@promenade/contracts';

import { wikidataItemOf } from '../../popularity/popularity-source.ts';
import type { ExtractRow } from '../extract-database.ts';
import { isTerritory, keptTags, namesOf, type Tags } from '../extract-rules.ts';
import { boundaryOf, compareObjects, keyOf, numberOf, pointOf, tagsOf } from '../extract-seed.ts';
import {
  classifyWithLifecycle,
  type ClassifiedWithLifecycle,
  hoursSayClosed,
} from '../lifecycle.ts';
import type { RetrievalReference, SourceLicence } from '../source-connector.ts';
import type { MapRecord } from '../source-records.ts';

/** How the records of one reading are written. */
export interface MapRecordsOptions {
  readonly sourceId: string;
  readonly licence: SourceLicence;
  /** The languages names are read in, the local one first. */
  readonly languages: readonly string[];
  /** The words that make a named street an embankment, in lower case. */
  readonly embankmentWords: readonly string[];
  /** Where every record of the reading was read: the dated extract and its full copy. */
  readonly retrieval: RetrievalReference;
}

/**
 * The records of the map from the objects of an area as the reader of
 * extracts gives them (`objectsInArea`): every object of a kind the base
 * keeps, memorial plaques among them as their own kind, named or not — a
 * Place is made only of a named record, and that is matching's to decide
 * (ADR-0030, point 1). An object whose kind is written only under a
 * lifecycle prefix is a record of that kind with the prefix as its signal,
 * and hours that say "closed" or "off" are a signal too (ADR-0031, point 16).
 *
 * An embankment is one street drawn as many ways: one record per name, the
 * longest way, as the seed reader keeps one Place. Records are in the order of
 * the map's identifiers, and their identifiers are the map's: `node/5021`.
 */
export function mapRecordsOf(
  read: { readonly candidates: readonly ExtractRow[]; readonly gates: readonly ExtractRow[] },
  options: MapRecordsOptions,
): MapRecord[] {
  const embankments = new Map<string, { readonly row: ExtractRow; readonly length: number }>();
  const kept: {
    readonly row: ExtractRow;
    readonly tags: Tags;
    readonly kind: ClassifiedWithLifecycle;
  }[] = [];
  for (const row of read.candidates) {
    const tags = tagsOf(row['tags'] ?? null);
    const kind = classifyWithLifecycle(
      tags,
      numberOf(row['area_m2'] ?? null),
      options.embankmentWords,
    );
    if (kind === null) continue;
    if (kind.rule === 'embankment') {
      const name = tags['name'] ?? '';
      const length = numberOf(row['length_m'] ?? null) ?? 0;
      const longest = embankments.get(name);
      if (longest === undefined || length > longest.length) embankments.set(name, { row, length });
      continue;
    }
    kept.push({ row, tags, kind });
  }
  for (const { row } of embankments.values()) {
    kept.push({
      row,
      tags: tagsOf(row['tags'] ?? null),
      kind: { kindId: 'nature', rule: 'embankment', lifecycle: null },
    });
  }
  kept.sort((a, b) => compareObjects(a.row, b.row));

  const gatesOf = new Map<string, GeoPoint[]>();
  const seen = new Set<string>();
  for (const gate of read.gates) {
    const key = keyOf(gate);
    const location = pointOf(gate);
    const spot = `${key} ${String(location.latitude)} ${String(location.longitude)}`;
    if (seen.has(spot)) continue;
    seen.add(spot);
    gatesOf.set(key, [...(gatesOf.get(key) ?? []), location]);
  }

  return kept.map(({ row, tags, kind }): MapRecord => {
    const key = keyOf(row);
    const boundary = isTerritory(tags, numberOf(row['area_m2'] ?? null))
      ? boundaryOf(row['boundary'] ?? null)
      : null;
    return {
      type: 'map-object',
      sourceId: options.sourceId,
      recordId: key.replace('-', '/'),
      licence: options.licence,
      retrieval: options.retrieval,
      kindId: kind.kindId,
      rule: kind.rule,
      names: namesOf(tags, options.languages).names,
      location: pointOf(row),
      boundary,
      entrances: boundary === null ? [] : (gatesOf.get(key) ?? []),
      tags: keptTags(tags),
      wikidataItem: wikidataItemOf(tags),
      signals: { lifecycle: kind.lifecycle, hoursClosed: hoursSayClosed(tags) },
    };
  });
}
