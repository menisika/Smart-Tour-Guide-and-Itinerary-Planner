import {
  type Database,
  sql,
  type Transaction,
  type UnitOfWork,
} from '../../../platform/database/index.ts';
import type { StoryLanguage } from './sources/encyclopedia.ts';
import type { StoryWriting, WrittenSentence } from './stories/story-writing.ts';

/** A source to keep with the facts it confirms (`KNW-4`). */
export interface SourceToKeep {
  readonly kind: 'wikidata' | 'wikipedia';
  /** The language of an article; `''` for the item of Wikidata. */
  readonly language: string;
  readonly title: string;
  readonly url: string;
  readonly revision: string | null;
  readonly revisedOn: string | null;
  readonly retrievedOn: string;
  readonly licence: string;
  readonly licenceUrl: string;
  readonly contentSha256: string;
  readonly facts: readonly FactToKeep[];
}

export interface FactToKeep {
  readonly statements: Readonly<Partial<Record<StoryLanguage, string>>>;
  readonly quote: string | null;
  readonly property: string | null;
  readonly model: string | null;
  readonly modelVersion: string | null;
}

export interface StoredSource {
  readonly sourceId: string;
  readonly kind: 'wikidata' | 'wikipedia';
  readonly language: string;
  readonly title: string;
  readonly url: string;
  readonly revision: string | null;
  readonly revisedOn: string | null;
  readonly retrievedOn: string;
  readonly licence: string;
  readonly licenceUrl: string;
}

export interface StoredFact {
  readonly factId: string;
  readonly sourceId: string;
  readonly statements: Readonly<Partial<Record<string, string>>>;
  readonly quote: string | null;
  readonly property: string | null;
}

export interface StoredStory {
  readonly language: string;
  readonly sentences: readonly WrittenSentence[];
  readonly model: string;
  readonly modelVersion: string;
  readonly writtenOn: string;
  readonly verified: boolean;
}

export interface DossierState {
  readonly extraction: 'done' | 'waiting-for-model';
  readonly since: number | null;
  readonly verified: boolean;
}

/** The tables of the knowledge module (`knowledge.*`). */
export interface KnowledgeStore {
  dossiers(placeIds: readonly string[]): Promise<ReadonlyMap<string, DossierState>>;
  /** The languages each Place has a Story in, written or withheld. */
  storyLanguages(placeIds: readonly string[]): Promise<ReadonlyMap<string, ReadonlySet<string>>>;
  /**
   * Keeps a Dossier's sources and their facts, in one unit of work. A source
   * the Place has already — the item, kept when a model was not there — is
   * left as it is, with its facts.
   */
  saveDossier(
    placeId: string,
    sources: readonly SourceToKeep[],
    extraction: DossierState['extraction'],
    since: number | null,
    now: Date,
  ): Promise<void>;
  sources(placeId: string): Promise<readonly StoredSource[]>;
  facts(placeId: string): Promise<readonly StoredFact[]>;
  saveStory(placeId: string, language: string, writing: StoryWriting, now: Date): Promise<void>;
  stories(placeId: string): Promise<readonly StoredStory[]>;
  /** Moves the Dossier and the Stories of one Place to another that has none. */
  relink(tx: Transaction, fromPlaceId: string, toPlaceId: string): Promise<boolean>;
}

function ofTheBase(placeIds: readonly string[]): string[] {
  return [...new Set(placeIds)].filter((id) => /^[1-9][0-9]{0,18}$/.test(id));
}

const day = (value: Date | string | null): string | null =>
  value === null
    ? null
    : value instanceof Date
      ? value.toISOString().slice(0, 10)
      : value.slice(0, 10);

export class SqlKnowledgeStore implements KnowledgeStore {
  constructor(
    private readonly database: Database,
    private readonly unitOfWork: UnitOfWork,
  ) {}

  async dossiers(placeIds: readonly string[]): Promise<ReadonlyMap<string, DossierState>> {
    const ids = ofTheBase(placeIds);
    if (ids.length === 0) return new Map();
    const found = await this.database.query<{
      place_id: string;
      extraction: 'done' | 'waiting-for-model';
      since: number | null;
      state: string;
    }>(sql`
      select place_id::text as place_id, extraction, since, state
        from knowledge.dossier where place_id = any(${ids}::bigint[])
    `);
    return new Map(
      found.rows.map((row) => [
        row.place_id,
        { extraction: row.extraction, since: row.since, verified: row.state === 'verified' },
      ]),
    );
  }

  async storyLanguages(
    placeIds: readonly string[],
  ): Promise<ReadonlyMap<string, ReadonlySet<string>>> {
    const ids = ofTheBase(placeIds);
    const languages = new Map<string, Set<string>>();
    if (ids.length === 0) return languages;
    const found = await this.database.query<{ place_id: string; language: string }>(sql`
      select place_id::text as place_id, language
        from knowledge.story where place_id = any(${ids}::bigint[]) and form = 'place'
    `);
    for (const row of found.rows) {
      const set = languages.get(row.place_id) ?? new Set<string>();
      set.add(row.language);
      languages.set(row.place_id, set);
    }
    return languages;
  }

  async saveDossier(
    placeId: string,
    sources: readonly SourceToKeep[],
    extraction: DossierState['extraction'],
    since: number | null,
    now: Date,
  ): Promise<void> {
    await this.unitOfWork.run(async (tx) => {
      for (const source of sources) {
        const kept = await tx.query<{ source_id: string }>(sql`
          insert into knowledge.source (
            place_id, kind, language, title, url, revision, revised_on, retrieved_on,
            licence, licence_url, content_sha256
          ) values (
            ${placeId}::bigint, ${source.kind}, ${source.language}, ${source.title}, ${source.url},
            ${source.revision}, ${source.revisedOn}::date, ${source.retrievedOn}::date,
            ${source.licence}, ${source.licenceUrl}, ${source.contentSha256}
          )
          on conflict (place_id, kind, language) do nothing
          returning source_id::text as source_id
        `);
        const sourceId = kept.rows[0]?.source_id;
        if (sourceId === undefined) continue;
        for (const fact of source.facts) {
          await tx.query(sql`
            insert into knowledge.fact (
              place_id, source_id, statements, quote, property, model, model_version, created_at
            ) values (
              ${placeId}::bigint, ${sourceId}::bigint, ${JSON.stringify(fact.statements)}::jsonb,
              ${fact.quote}, ${fact.property}, ${fact.model}, ${fact.modelVersion}, ${now}
            )
          `);
        }
      }
      await tx.query(sql`
        insert into knowledge.dossier (place_id, extraction, since, compiled_at)
        values (${placeId}::bigint, ${extraction}, ${since}, ${now})
        on conflict (place_id) do update
           set extraction = excluded.extraction, since = excluded.since,
               compiled_at = excluded.compiled_at
      `);
    });
  }

  async sources(placeId: string): Promise<readonly StoredSource[]> {
    if (ofTheBase([placeId]).length === 0) return [];
    const found = await this.database.query<{
      source_id: string;
      kind: 'wikidata' | 'wikipedia';
      language: string;
      title: string;
      url: string;
      revision: string | null;
      revised_on: Date | string | null;
      retrieved_on: Date | string;
      licence: string;
      licence_url: string;
    }>(sql`
      select source_id::text as source_id, kind, language, title, url, revision,
             revised_on::text as revised_on, retrieved_on::text as retrieved_on,
             licence, licence_url
        from knowledge.source where place_id = ${placeId}::bigint
       order by kind = 'wikipedia' desc, language desc, source_id
    `);
    return found.rows.map((row) => ({
      sourceId: row.source_id,
      kind: row.kind,
      language: row.language,
      title: row.title,
      url: row.url,
      revision: row.revision,
      revisedOn: day(row.revised_on),
      retrievedOn: day(row.retrieved_on) ?? '',
      licence: row.licence,
      licenceUrl: row.licence_url,
    }));
  }

  async facts(placeId: string): Promise<readonly StoredFact[]> {
    if (ofTheBase([placeId]).length === 0) return [];
    const found = await this.database.query<{
      fact_id: string;
      source_id: string;
      statements: Record<string, string>;
      quote: string | null;
      property: string | null;
    }>(sql`
      select fact.fact_id::text as fact_id, fact.source_id::text as source_id,
             fact.statements, fact.quote, fact.property
        from knowledge.fact fact
        join knowledge.source source on source.source_id = fact.source_id
       where fact.place_id = ${placeId}::bigint
       order by source.kind = 'wikidata' desc, fact.fact_id
    `);
    return found.rows.map((row) => ({
      factId: row.fact_id,
      sourceId: row.source_id,
      statements: row.statements,
      quote: row.quote,
      property: row.property,
    }));
  }

  async saveStory(
    placeId: string,
    language: string,
    writing: StoryWriting,
    now: Date,
  ): Promise<void> {
    const written = writing.outcome === 'written';
    await this.database.query(sql`
      insert into knowledge.story (
        place_id, form, language, outcome, sentences, rejected, withheld_because,
        model, model_version, written_at
      ) values (
        ${placeId}::bigint, 'place', ${language}, ${writing.outcome},
        ${written ? JSON.stringify(writing.sentences) : null}::jsonb, ${writing.rejected},
        ${written ? null : writing.because}, ${writing.model}, ${writing.modelVersion}, ${now}
      )
      on conflict (place_id, form, language) do nothing
    `);
  }

  async stories(placeId: string): Promise<readonly StoredStory[]> {
    if (ofTheBase([placeId]).length === 0) return [];
    const found = await this.database.query<{
      language: string;
      sentences: WrittenSentence[];
      model: string;
      model_version: string;
      written_at: Date;
      state: string;
    }>(sql`
      select language, sentences, model, model_version, written_at, state
        from knowledge.story
       where place_id = ${placeId}::bigint and form = 'place' and outcome = 'written'
       order by language
    `);
    return found.rows.map((row) => ({
      language: row.language,
      sentences: row.sentences,
      model: row.model,
      modelVersion: row.model_version,
      writtenOn: day(row.written_at) ?? '',
      verified: row.state === 'verified',
    }));
  }

  async relink(tx: Transaction, fromPlaceId: string, toPlaceId: string): Promise<boolean> {
    if (ofTheBase([fromPlaceId, toPlaceId]).length < 2) return false;
    const target = await tx.query(sql`
      select 1 from knowledge.dossier where place_id = ${toPlaceId}::bigint
    `);
    if (target.rows.length > 0) return false;
    const moved = await tx.query(sql`
      update knowledge.dossier set place_id = ${toPlaceId}::bigint
       where place_id = ${fromPlaceId}::bigint
    `);
    if (moved.rowCount === 0) return false;
    await tx.query(sql`
      update knowledge.source set place_id = ${toPlaceId}::bigint where place_id = ${fromPlaceId}::bigint
    `);
    await tx.query(sql`
      update knowledge.fact set place_id = ${toPlaceId}::bigint where place_id = ${fromPlaceId}::bigint
    `);
    await tx.query(sql`
      delete from knowledge.story where place_id = ${toPlaceId}::bigint
    `);
    await tx.query(sql`
      update knowledge.story set place_id = ${toPlaceId}::bigint where place_id = ${fromPlaceId}::bigint
    `);
    return true;
  }
}

export const KNOWLEDGE_STORE = Symbol('KnowledgeStore');
