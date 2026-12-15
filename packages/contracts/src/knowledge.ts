/**
 * What the guide knows of a Place, as a person reads it (`KNW-4…8`,
 * `KNW-15…17`, `KNW-20`; S1.11-01, brought forward from S1.4-03 and
 * S1.4-09): its Dossier of facts, each with the source that confirms it, and
 * its Story in each language, every factual sentence of which cites facts of
 * that Dossier.
 *
 * - A fact is atomic and keeps its source: the work or article, its revision
 *   or the day it was read, and its licence. A fact without one is not
 *   admitted (`KNW-5`), so every fact here has its `sourceId`.
 * - A Story is a list of sentences. A factual sentence names the facts it
 *   rests on (`factIds`, never empty); a connective phrase or an address to
 *   the listener names none and leads nowhere (`KNW-8`). It was written by a
 *   model from the Dossier alone, which it names (ADR-0004, point 9), and it
 *   says whether a Curator verified it (`KNW-15`).
 * - A Place with no Story — no confirmed facts, no model configured, or a
 *   Story withheld — shows its facts and photographs; nothing is missing.
 */
import { z } from 'zod';

import { localeCodeSchema } from './locale.ts';
import { photoSchema } from './photos.ts';

const identifierSchema = z.string().min(1).max(128);

/** A day, `YYYY-MM-DD`. */
const daySchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

/**
 * Where facts come from (ADR-0011): an article of Wikipedia in one language
 * (CC BY-SA 4.0) or the item of Wikidata (CC0).
 */
export const knowledgeSourceKindSchema = z.enum(['wikipedia', 'wikidata']);
export type KnowledgeSourceKind = z.infer<typeof knowledgeSourceKindSchema>;

export const knowledgeSourceSchema = z.strictObject({
  sourceId: identifierSchema,
  kind: knowledgeSourceKindSchema,
  /** The title of the article or the label of the item, as the source names it. */
  title: z.string().min(1).max(512),
  /** The language of an article; `null` for an item of Wikidata, which has every language. */
  language: localeCodeSchema.nullable(),
  /** The page a person opens: the article, or the item. */
  url: z.url(),
  /** The revision read: its number, and the day it was made. */
  revision: z.string().min(1).max(64).nullable(),
  revisedOn: daySchema.nullable(),
  /** The day it was read. */
  retrievedOn: daySchema,
  /** The short name of its licence, "CC BY-SA 4.0", and the address of its text. */
  licence: z.string().min(1).max(128),
  licenceUrl: z.url(),
});
export type KnowledgeSource = z.infer<typeof knowledgeSourceSchema>;

/** A text in one language. */
const localTextSchema = z.strictObject({
  locale: localeCodeSchema,
  text: z.string().min(1).max(1000),
});

/** One atomic fact of a Dossier, in the languages it is stated in, with its source (`KNW-4`). */
export const knowledgeFactSchema = z.strictObject({
  factId: identifierSchema,
  /** The fact as a statement: in the language of its article, or in every language for a claim of Wikidata. */
  statements: z.array(localTextSchema).min(1),
  sourceId: identifierSchema,
  /** The sentence of the article it was taken from; `null` for a claim of Wikidata. */
  quote: z.string().min(1).max(2000).nullable(),
});
export type KnowledgeFact = z.infer<typeof knowledgeFactSchema>;

/** A sentence of a Story: factual ones name their facts, others name none (`KNW-8`). */
export const storySentenceSchema = z.strictObject({
  text: z.string().min(1).max(1000),
  factIds: z.array(identifierSchema),
});
export type StorySentence = z.infer<typeof storySentenceSchema>;

/** The Story of a Place in one language (`KNW-7`, the Place Story; `KNW-20`). */
export const placeStorySchema = z.strictObject({
  language: localeCodeSchema,
  sentences: z.array(storySentenceSchema).min(1),
  /** The model that wrote it, and its version (ADR-0004, point 9). */
  model: z.string().min(1).max(128),
  modelVersion: z.string().min(1).max(128),
  writtenOn: daySchema,
  /** Whether a Curator verified it; until then it is "not verified" (`KNW-15`). */
  verified: z.boolean(),
  /**
   * The Narration of the Story (`KNW-11`; ADR-0014): the audio of each of its
   * sentences, in their order, and the voice that speaks them; `null` while
   * the Story has none.
   */
  narration: z
    .strictObject({
      voice: z.string().min(1).max(128),
      /** One per sentence of the Story, in order: its audio and how long it plays. */
      sentences: z.array(z.strictObject({ url: z.url(), durationMs: z.int().positive() })).min(1),
    })
    .nullable(),
});
export type PlaceStory = z.infer<typeof placeStorySchema>;

/** What a person reads of a Place: its name, its photograph, its facts and its Stories. */
export const placeKnowledgeSchema = z.strictObject({
  placeId: identifierSchema,
  kindId: identifierSchema,
  names: z
    .array(z.strictObject({ locale: localeCodeSchema, name: z.string().min(1).max(512) }))
    .min(1),
  /** Its photograph with its author and licence (`KNW-17`); `null` for a Place with none. */
  photo: photoSchema.nullable(),
  /** The year it was built or founded, where its Wikidata item states it. */
  since: z.int().nullable(),
  sources: z.array(knowledgeSourceSchema),
  facts: z.array(knowledgeFactSchema),
  /** Its Stories, one per language at most; empty for a Place with none yet. */
  stories: z.array(placeStorySchema),
});
export type PlaceKnowledge = z.infer<typeof placeKnowledgeSchema>;

export const knowledgeErrorCodes = [
  /** The base holds no Place with this identifier that a person may read. */
  'knowledge.place-unknown',
] as const;
export type KnowledgeErrorCode = (typeof knowledgeErrorCodes)[number];

/** The path of the screen of a Place, in the application and on the public web. */
export function placePath(placeId: string): string {
  return `/place/${placeId}`;
}
