/**
 * Photographs of Places (`KNW-17`, `NFR-19`; ADR-0011, point 4): the file of
 * Wikimedia Commons that a Place's Wikidata item names as its image, kept in
 * the public bucket at two widths, with who made it, under which licence and
 * the page it was taken from. Only a file whose licence allows reuse is kept
 * — public domain, CC0, CC BY, CC BY-SA.
 *
 * A Route names its Places with their photograph (`routePlaceSchema`), so
 * that a stop of an offered Route, of a saved one and of its edits shows it
 * where it stands, and a saved Route keeps it with no network (`ACC-2`). A
 * Route Page lists the photographs of its Places as they are when it is read
 * (`placePhotoSchema` of `route-pages.ts`).
 */
import { z } from 'zod';

/**
 * A photograph with its provenance. `url` is the photograph at the width of
 * a stop's square, `largeUrl` at the width of the head of a page; both are
 * addresses of the public bucket, whose objects never change (ADR-0010,
 * point 5).
 */
export const photoSchema = z.strictObject({
  url: z.url(),
  /** The same photograph, wide enough for the head of a page. */
  largeUrl: z.url(),
  /** Who made it, as plain text. */
  author: z.string().min(1).max(256),
  /** The short name of the licence: "CC BY-SA 4.0", "Public domain". */
  licence: z.string().min(1).max(128),
  /** The text of the licence, where it has an address. */
  licenceUrl: z.url().nullable(),
  /** The page the photograph was taken from: its file page on Wikimedia Commons. */
  sourcePage: z.url(),
});
export type Photo = z.infer<typeof photoSchema>;
