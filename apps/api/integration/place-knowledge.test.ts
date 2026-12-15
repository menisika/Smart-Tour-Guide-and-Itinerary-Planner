import { placeKnowledgeSchema } from '@promenade/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  KNOWLEDGE_PREPARATION_API,
  type KnowledgePreparationApi,
} from '../src/modules/knowledge/index.ts';
import { EXTRACTION_TASK } from '../src/modules/knowledge/internal/dossier/extraction.ts';
import { SqlKnowledgeStore } from '../src/modules/knowledge/internal/knowledge-store.ts';
import { KnowledgePreparation } from '../src/modules/knowledge/internal/preparation.ts';
import {
  PLACE_CARDS_API,
  type PlaceCardsApi,
  type PlaceReferrers,
  PLACES_GATHERING_API,
  type PlacesGatheringApi,
} from '../src/modules/places/index.ts';
import {
  townGatheringFile,
  townRecordings,
} from '../src/modules/places/internal/gathering/testing/town-sources.ts';
import { ROUTE_PLACE_REFERENCES } from '../src/modules/planning/index.ts';
import { Database, UnitOfWork } from '../src/platform/database/index.ts';
import type {
  LanguageModel,
  LanguageModelRequest,
} from '../src/ports/language-model/language-model.port.ts';
import { type FixedTown, publishFixedTown, type RunningPlanning } from './planning-fixed-town.ts';

/**
 * What the guide knows of the Places of the fixed town (S1.11-01; `KNW-4…8`,
 * `KNW-15…17`), against the Postgres of the compose environment: Dossiers
 * compiled from the answers recorded for Wikidata and Wikipedia, Stories held
 * to them, read over HTTP by anyone, and a second run that changes nothing.
 */
const CLIENT = { 'x-promenade-client': 'web/1.0.0' };

/** A model that splits a lead into its sentences, and writes a Story citing the facts it was given. */
const model: LanguageModel & { calls: LanguageModelRequest[] } = {
  calls: [],
  complete(request) {
    model.calls.push(request);
    const text = request.messages.at(-1)?.content ?? '';
    const output =
      request.task === EXTRACTION_TASK
        ? {
            facts: text
              .split('\n\n')
              .slice(1)
              .join(' ')
              .split(/(?<=\.)\s+/)
              .map((sentence) => ({ statement: sentence, sentence })),
          }
        : {
            sentences: [
              { text: 'Stand by the door.', factual: false, facts: [] },
              ...[...text.matchAll(/^(F\d+):/gm)].slice(0, 4).map((match, index) => ({
                text: `Sentence ${String(index + 1)}.`,
                factual: true,
                facts: [match[1] ?? ''],
              })),
            ],
          };
    return Promise.resolve({
      output,
      model: 'synthetic-writer',
      modelVersion: 'fp_town',
      usage: { inputTokens: 1, outputTokens: 1 },
    });
  },
};

describe('what the guide knows of the gathered town', () => {
  let fixed: FixedTown;
  let running: RunningPlanning;
  let places: PlaceCardsApi;
  let cityId: string;
  let items: string[];

  beforeAll(async () => {
    fixed = await publishFixedTown();
    running = await fixed.start({ whole: true });
    cityId = fixed.town.manifest.cityId;
    await running.app.get<PlacesGatheringApi>(PLACES_GATHERING_API, { strict: false }).gather({
      gatheringFile: townGatheringFile,
      recordings: townRecordings,
      referrers: running.app.get<PlaceReferrers>(ROUTE_PLACE_REFERENCES, { strict: false }),
    });
    places = running.app.get<PlaceCardsApi>(PLACE_CARDS_API, { strict: false });
    items = (await places.placesWithItems(cityId, null)).map((place) => place.item);
  }, 120_000);

  afterAll(async () => {
    await fixed.close();
  });

  it('with no model keeps the Dossier waiting and writes no Story', async () => {
    // The API's own model is the replay adapter, with no recording of these requests.
    const report = await running.app
      .get<KnowledgePreparationApi>(KNOWLEDGE_PREPARATION_API, { strict: false })
      .prepare({
        cityId,
        items,
        recordings: townRecordings,
        now: new Date('2026-12-15T06:00:00Z'),
      });
    expect(report.stopped).toBeNull();
    expect(report.modelGone).toMatch(/replay adapter has no recording/);
    expect(report.stories.written).toBe(0);
    const waiting = await fixed.database.query<{ count: string }>(
      `select count(*)::text as count from knowledge.dossier where extraction = 'waiting-for-model'`,
    );
    expect(Number(waiting.rows[0]?.count)).toBeGreaterThan(0);
  });

  it('compiles sourced facts and Stories held to them, and changes nothing the second time', async () => {
    const database = running.app.get(Database, { strict: false });
    const store = new SqlKnowledgeStore(database, running.app.get(UnitOfWork, { strict: false }));
    const preparation = new KnowledgePreparation({ places, store, model });
    const now = new Date('2026-12-15T07:00:00Z');
    const first = await preparation.prepare({ cityId, items, recordings: townRecordings, now });
    expect(first.stopped).toBeNull();
    expect(first.stories.written).toBeGreaterThan(0);

    // Every fact has its source, with its revision or day and its licence (KNW-4, KNW-5).
    const orphans = await fixed.database.query(
      `select fact_id from knowledge.fact fact
         left join knowledge.source source on source.source_id = fact.source_id
        where source.source_id is null or source.licence = '' or source.retrieved_on is null`,
    );
    expect(orphans.rows).toEqual([]);
    const articles = await fixed.database.query<{ language: string; revision: string }>(
      `select language, revision from knowledge.source where kind = 'wikipedia' order by language desc, revision`,
    );
    expect(articles.rows).toContainEqual({ language: 'ru', revision: '4100011' });

    // Every factual sentence cites facts of its own Dossier (KNW-8).
    const stray = await fixed.database.query(
      `select story.place_id
         from knowledge.story story,
              jsonb_array_elements(story.sentences) sentence,
              jsonb_array_elements_text(sentence -> 'factIds') cited
        where story.outcome = 'written'
          and not exists (
            select 1 from knowledge.fact fact
             where fact.fact_id = cited::bigint and fact.place_id = story.place_id)`,
    );
    expect(stray.rows).toEqual([]);

    // A second run reads no Source, calls no model and writes nothing.
    const calls = model.calls.length;
    const counts = async () =>
      (
        await fixed.database.query<{ facts: string; stories: string; sources: string }>(
          `select (select count(*) from knowledge.fact)::text as facts,
                  (select count(*) from knowledge.story)::text as stories,
                  (select count(*) from knowledge.source)::text as sources`,
        )
      ).rows[0];
    const before = await counts();
    const second = await preparation.prepare({ cityId, items, recordings: townRecordings, now });
    expect(model.calls).toHaveLength(calls);
    expect(await counts()).toEqual(before);
    expect(second.dossiers.compiled).toBe(0);
    expect(Object.values(second.requests).every((tally) => tally.sent === 0)).toBe(true);
  });

  it('gives what it knows of a Place to anyone, with every sentence resolving to a source', async () => {
    const told = await fixed.database.query<{ place_id: string }>(
      `select place_id::text as place_id from knowledge.story where outcome = 'written' limit 1`,
    );
    const placeId = told.rows[0]?.place_id ?? '';
    const response = await fetch(`${running.baseUrl}/api/places/${placeId}/knowledge`, {
      headers: CLIENT,
    });
    expect(response.status).toBe(200);
    const read = placeKnowledgeSchema.parse(await response.json());
    expect(read.stories.map((story) => story.language).sort()).toEqual(['en', 'ru']);
    const facts = new Map(read.facts.map((fact) => [fact.factId, fact]));
    const sources = new Set(read.sources.map((source) => source.sourceId));
    for (const story of read.stories) {
      expect(story.verified).toBe(false);
      expect(story.model).toBe('synthetic-writer');
      for (const sentence of story.sentences) {
        for (const factId of sentence.factIds) {
          expect(sources.has(facts.get(factId)?.sourceId ?? '')).toBe(true);
        }
      }
    }

    const unknown = await fetch(`${running.baseUrl}/api/places/999999999/knowledge`, {
      headers: CLIENT,
    });
    expect(unknown.status).toBe(404);
    expect(((await unknown.json()) as { error: { code: string } }).error.code).toBe(
      'knowledge.place-unknown',
    );
  });
});
