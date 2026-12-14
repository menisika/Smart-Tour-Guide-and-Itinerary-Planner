import { type PlaceStatus, placeStatusSchema } from '@promenade/contracts';
import { z } from 'zod';

import type { MapSignals, WikidataRecord } from '../sources/source-records.ts';

/**
 * The signals of the Sources and the statuses they propose (ADR-0031,
 * point 8), as a table kept as data (`apps/api/data/status-signals.json`):
 * the code reads the table and knows no prefix, no item and no number of
 * days. Which of the statuses proposed is applied, and which goes to a
 * Curator, is the routing table of point 11 (`changes/change-routing.ts`).
 */

const statusOrNotYetSchema = z.union([placeStatusSchema, z.literal('not-yet')]);

export const statusSignalsSchema = z.strictObject({
  about: z.string().optional(),
  map: z.strictObject({
    /** The status of an object whose kind is written only under a lifecycle prefix, by prefix. */
    lifecycle: z.record(z.string().regex(/^[a-z]+$/), statusOrNotYetSchema),
    /** The status of an object in use whose `opening_hours` say `closed` or `off`. */
    hoursClosed: placeStatusSchema,
    /**
     * A record of the map gone from the extract, while no object of the same
     * run matches its Place: `status` at once, `then` once it has been gone
     * for `afterDays`.
     */
    gone: z.strictObject({
      status: placeStatusSchema,
      afterDays: z.int().min(1).max(3650),
      then: placeStatusSchema,
    }),
  }),
  wikidata: z.strictObject({
    /** The status of an item with a day it was dissolved or demolished (`P576`); `null` for none. */
    dissolved: placeStatusSchema.nullable(),
    /** The status of an item with a day it was officially closed (`P3999`); `null` for none. */
    closed: placeStatusSchema.nullable(),
    /** The status of an item in a state of use (`P5817`), by the item of the state. */
    stateOfUse: z.record(z.string().regex(/^Q[1-9][0-9]*$/), placeStatusSchema),
  }),
});
export type StatusSignals = z.infer<typeof statusSignalsSchema>;

/** The status the signals of the map give an object; `null` for one that is no Place yet. */
export function statusOfMapSignals(table: StatusSignals, signals: MapSignals): PlaceStatus | null {
  const ofPrefix =
    signals.lifecycle === null ? 'open' : (table.map.lifecycle[signals.lifecycle] ?? 'open');
  if (ofPrefix === 'not-yet') return null;
  if (ofPrefix === 'open' && signals.hoursClosed) return table.map.hoursClosed;
  return ofPrefix;
}

/**
 * What Wikidata says of the status of an item, by its closure properties;
 * `null` when it says nothing of it. Of several, the most final is taken.
 */
export function statusOfWikidataClosure(
  table: StatusSignals,
  closure: WikidataRecord['closure'],
): PlaceStatus | null {
  const said: PlaceStatus[] = [];
  if (closure.dissolved.length > 0 && table.wikidata.dissolved !== null) {
    said.push(table.wikidata.dissolved);
  }
  if (closure.closed.length > 0 && table.wikidata.closed !== null) said.push(table.wikidata.closed);
  for (const state of closure.stateOfUse) {
    const status = table.wikidata.stateOfUse[state];
    if (status !== undefined) said.push(status);
  }
  if (said.includes('permanently-closed')) return 'permanently-closed';
  if (said.includes('temporarily-closed')) return 'temporarily-closed';
  return said[0] ?? null;
}

const MILLISECONDS_PER_DAY = 86_400_000;

/** The status of a Place whose records of the map are gone from the extract since `goneSince`. */
export function statusOfGone(table: StatusSignals, goneSince: Date, now: Date): PlaceStatus {
  const gone = table.map.gone;
  return now.getTime() - goneSince.getTime() >= gone.afterDays * MILLISECONDS_PER_DAY
    ? gone.then
    : gone.status;
}
