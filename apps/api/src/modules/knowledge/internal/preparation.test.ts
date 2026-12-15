import { describe, expect, it } from 'vitest';
import type { z } from 'zod';

import {
  type LanguageModel,
  type LanguageModelRequest,
  type LanguageModelResponse,
  LanguageModelUnavailableError,
} from '../../../ports/language-model/language-model.port.ts';
import { FaultyLanguageModel } from '../../../ports/language-model/testing/faulty-language-model.ts';
import type { PlaceCard, PlaceCardsApi, WikimediaReading } from '../../places/index.ts';
import { claimFacts, timeText } from './dossier/claim-facts.ts';
import { comparable, EXTRACTION_TASK } from './dossier/extraction.ts';
import { KnowledgePreparation } from './preparation.ts';
import { PlaceKnowledgeReader } from './read-side/place-knowledge.ts';
import { leadOf } from './sources/encyclopedia.ts';
import { STORY_TASK, writeStory } from './stories/story-writing.ts';
import { InMemoryKnowledgeStore } from './testing/in-memory-knowledge-store.ts';

// An invented town: two Places with items, one of them with articles, and the item of its architect.
const LEAD_RU =
  'Старая ратуша — здание на рыночной площади. Построена в 1720 году по проекту архитектора Ивана Мастера. В 1890 году к ней пристроили часовую башню.';
const LEAD_EN =
  'The Old Town Hall is a building on the market square. It was built in 1720 to a design by the architect Ivan Master.';

const entities: Record<string, unknown> = {
  Q900001: {
    id: 'Q900001',
    lastrevid: 555,
    modified: '2026-11-30T10:00:00Z',
    labels: { ru: { value: 'Старая ратуша' }, en: { value: 'Old Town Hall' } },
    sitelinks: {
      ruwiki: { title: 'Старая ратуша (Аркелия)' },
      enwiki: { title: 'Old Town Hall (Arkelia)' },
    },
    claims: {
      P571: [
        { mainsnak: { datavalue: { value: { time: '+1720-00-00T00:00:00Z', precision: 9 } } } },
      ],
      P84: [{ mainsnak: { datavalue: { value: { id: 'Q900009' } } } }],
    },
  },
  Q900002: {
    id: 'Q900002',
    lastrevid: 777,
    labels: { en: { value: 'Old Bridge' } },
    claims: {},
  },
  Q900009: {
    id: 'Q900009',
    labels: { ru: { value: 'Иван Мастер' }, en: { value: 'Ivan Master' } },
  },
};

function articleAnswer(host: string, titles: string): unknown {
  const ru = host.startsWith('ru.');
  return {
    query: {
      pages: titles.split('|').map((title) => ({
        title,
        extract: ru ? LEAD_RU : LEAD_EN,
        revisions: [{ revid: ru ? 1001 : 2002, timestamp: '2026-12-01T08:00:00Z' }],
      })),
    },
  };
}

function wikimedia(failing = false): WikimediaReading & { asked: string[] } {
  const asked: string[] = [];
  return {
    asked,
    action: <Answer>(
      _sourceId: string,
      host: string,
      parameters: Readonly<Record<string, string>>,
      schema: z.ZodType<Answer>,
    ): Promise<Answer> => {
      asked.push(
        `${host} ${parameters['action'] ?? ''} ${parameters['ids'] ?? parameters['titles'] ?? ''}`,
      );
      if (failing) {
        const error = new Error('Wikimedia did not answer');
        error.name = 'SourceUnavailableError';
        return Promise.reject(error);
      }
      const answer =
        parameters['action'] === 'wbgetentities'
          ? {
              entities: Object.fromEntries(
                (parameters['ids'] ?? '')
                  .split('|')
                  .map((id) => [id, entities[id] ?? { missing: '' }]),
              ),
            }
          : articleAnswer(host, parameters['titles'] ?? '');
      return Promise.resolve(schema.parse(answer));
    },
    requests: () => ({ wikidata: { sent: asked.length, throttled: 0, failed: 0 } }),
  };
}

function places(reading: WikimediaReading): PlaceCardsApi {
  const cards: Record<string, PlaceCard> = {
    '11': {
      placeId: '11',
      cityId: 'arkelia',
      kindId: 'town-hall',
      names: [
        { locale: 'ru', name: 'Старая ратуша' },
        { locale: 'en', name: 'Old Town Hall' },
      ],
      photo: null,
      item: 'Q900001',
    },
    '12': {
      placeId: '12',
      cityId: 'arkelia',
      kindId: 'bridge',
      names: [{ locale: 'en', name: 'Old Bridge' }],
      photo: null,
      item: 'Q900002',
    },
  };
  return {
    placeCard: (placeId) => Promise.resolve(cards[placeId] ?? null),
    placesWithItems: (_cityId, items) =>
      Promise.resolve(
        Object.values(cards)
          .filter((card) => card.item !== null && (items === null || items.includes(card.item)))
          .map((card) => ({ placeId: card.placeId, item: card.item ?? '' })),
      ),
    wikimedia: () => Promise.resolve(reading),
  };
}

/** A model that splits a lead into its sentences, and writes a Story citing the facts it was given. */
class ScriptedModel implements LanguageModel {
  readonly calls: LanguageModelRequest[] = [];
  story: (labels: string[]) => unknown = (labels) => ({
    sentences: [
      { text: 'Look at the clock.', factual: false, facts: [] },
      ...labels
        .slice(0, 4)
        .map((label) => ({ text: `Fact ${label}.`, factual: true, facts: [label] })),
      { text: 'An invented date.', factual: true, facts: [] },
      { text: 'A fact from nowhere.', factual: true, facts: ['F99'] },
    ],
  });

  complete(request: LanguageModelRequest): Promise<LanguageModelResponse> {
    this.calls.push(request);
    const text = request.messages.at(-1)?.content ?? '';
    let output: unknown;
    if (request.task === EXTRACTION_TASK) {
      const lead = text.split('\n\n').slice(1).join('\n\n');
      output = {
        facts: [
          ...lead.split(/(?<=\.)\s+/).map((sentence) => ({ statement: sentence, sentence })),
          { statement: 'Made up.', sentence: 'A sentence the article does not have.' },
        ],
      };
    } else {
      const labels = [...text.matchAll(/^(F\d+):/gm)].map((match) => match[1] ?? '');
      output = this.story(labels);
    }
    return Promise.resolve({
      output,
      model: request.task === STORY_TASK ? 'writer-large' : 'reader-small',
      modelVersion: 'fp_test',
      usage: { inputTokens: 100, outputTokens: 50 },
    });
  }
}

const now = new Date('2026-12-15T06:00:00Z');
const request = {
  cityId: 'arkelia',
  items: ['Q900001', 'Q900002', 'Q900404'],
  recordings: null,
  now,
};

describe('the facts of a claim', () => {
  it('says a time at its precision, and nothing before the common era', () => {
    expect(timeText('+1720-00-00T00:00:00Z', 9, 'en')).toBe('1720');
    expect(timeText('+1720-00-00T00:00:00Z', 8, 'ru')).toBe('1720-е годы');
    expect(timeText('+1720-00-00T00:00:00Z', 7, 'en')).toBe('the 18th century');
    expect(timeText('+1720-00-00T00:00:00Z', 7, 'ru')).toBe('XVIII век');
    expect(timeText('-0300-00-00T00:00:00Z', 9, 'en')).toBeNull();
  });

  it('states a claim in each language whose label it has, and none it has no word for', () => {
    const labels = new Map([
      [
        'Q900009',
        {
          item: 'Q900009',
          revision: null,
          revisedOn: null,
          labels: { en: 'Ivan Master' },
          articles: {},
          claims: {},
        },
      ],
    ]);
    const facts = claimFacts(
      {
        item: 'Q900001',
        revision: '1',
        revisedOn: null,
        labels: {},
        articles: {},
        claims: { P84: [{ type: 'item', id: 'Q900009' }], P9999: [{ type: 'item', id: 'Q1' }] },
      },
      labels,
      ['ru', 'en'],
    );
    expect(facts).toEqual([{ property: 'P84', statements: { en: 'Architect: Ivan Master.' } }]);
  });
});

describe('a lead', () => {
  it('is cut at the end of a sentence', () => {
    const lead = leadOf(`${'Aaaa bbbb. '.repeat(30)}\n\n\nCccc.`, 100);
    expect(lead.endsWith('.')).toBe(true);
    expect(lead.length).toBeLessThanOrEqual(100);
  });

  it('is compared without stress marks and with one kind of quote', () => {
    expect(comparable('Ра́туша «Новая»')).toBe(comparable('Ратуша "Новая"'));
  });
});

describe('preparing the Dossiers and Stories of a demo area', () => {
  it('admits only facts with a source, and writes Stories whose every factual sentence cites them', async () => {
    const store = new InMemoryKnowledgeStore();
    const reading = wikimedia();
    const model = new ScriptedModel();
    const report = await new KnowledgePreparation({
      places: places(reading),
      store,
      model,
    }).prepare(request);

    expect(report.unknownItems).toEqual(['Q900404']);
    // Every fact keeps its source, with its revision, its day and its licence (KNW-4, KNW-5).
    expect(store.factRows.length).toBeGreaterThan(0);
    for (const fact of store.factRows) {
      const source = store.sourceRows.find((one) => one.sourceId === fact.sourceId);
      expect(source?.licence).toMatch(/^CC/);
      expect(source?.retrievedOn).toBe('2026-12-15');
    }
    const quotes = store.factRows.flatMap((fact) => (fact.quote === null ? [] : [fact.quote]));
    expect(quotes).not.toContain('A sentence the article does not have.');
    expect(report.dossiers.factsRejected).toBe(2);
    expect(
      store.sourceRows
        .filter((one) => one.placeId === '11')
        .map((one) => `${one.kind}:${one.language}:${one.revision ?? ''}`),
    ).toEqual(['wikidata::555', 'wikipedia:ru:1001', 'wikipedia:en:2002']);
    expect(store.factRows.find((one) => one.property === 'P84')?.statements).toEqual({
      ru: 'Архитектор: Иван Мастер.',
      en: 'Architect: Ivan Master.',
    });
    expect(store.dossierRows.get('11')?.since).toBe(1720);

    // A Story per language; the sentence with no fact and the one citing none of the Dossier are gone (KNW-8).
    expect(report.stories.written).toBe(2);
    expect(report.stories.sentencesRejected).toBe(4);
    const ownFacts = new Set(
      store.factRows.filter((one) => one.placeId === '11').map((one) => one.factId),
    );
    for (const story of await store.stories('11')) {
      expect(story.model).toBe('writer-large');
      const factual = story.sentences.filter((sentence) => sentence.factIds.length > 0);
      expect(factual.length).toBeGreaterThanOrEqual(3);
      for (const sentence of factual)
        for (const id of sentence.factIds) expect(ownFacts.has(id)).toBe(true);
      expect(story.sentences.map((one) => one.text)).not.toContain('An invented date.');
      expect(story.sentences.map((one) => one.text)).not.toContain('A fact from nowhere.');
    }

    // A Place with no fact gets no Story, and no model is asked for one (KNW-6).
    expect(store.factRows.filter((one) => one.placeId === '12')).toEqual([]);
    expect(await store.stories('12')).toEqual([]);
    expect(report.stories.noFacts).toBe(1);
    const storyCalls = model.calls.filter((call) => call.task === STORY_TASK);
    expect(storyCalls).toHaveLength(2);
    // The writer is given the Dossier alone: the Place's name and its facts (ADR-0004, point 10).
    expect(storyCalls[0]?.messages.at(-1)?.content).toMatch(
      /^Place: Старая ратуша\n\nFacts:\nF1: /,
    );
  });

  it('changes nothing and asks nothing the second time', async () => {
    const store = new InMemoryKnowledgeStore();
    const model = new ScriptedModel();
    await new KnowledgePreparation({ places: places(wikimedia()), store, model }).prepare(request);
    const facts = store.factRows.length;
    const stories = [...store.storyRows.values()];
    const calls = model.calls.length;

    const again = wikimedia();
    const report = await new KnowledgePreparation({ places: places(again), store, model }).prepare(
      request,
    );
    expect(again.asked).toEqual([]);
    expect(model.calls).toHaveLength(calls);
    expect(store.factRows).toHaveLength(facts);
    expect([...store.storyRows.values()]).toEqual(stories);
    expect(report.dossiers.compiled).toBe(0);
    expect(report.stories.written).toBe(0);
  });

  it('withholds a Story with too few factual sentences left, and keeps why', async () => {
    const store = new InMemoryKnowledgeStore();
    const model = new ScriptedModel();
    model.story = (labels) => ({
      sentences: [
        { text: 'Welcome.', factual: false, facts: [] },
        { text: `Fact ${labels[0] ?? ''}.`, factual: true, facts: [labels[0]] },
        { text: 'Unsupported.', factual: true, facts: [] },
      ],
    });
    const report = await new KnowledgePreparation({
      places: places(wikimedia()),
      store,
      model,
    }).prepare(request);
    expect(report.stories.withheld).toBe(2);
    expect(await store.stories('11')).toEqual([]);
    const withheld = store.storyRows.get('11|ru');
    expect(withheld?.outcome).toBe('withheld');
    expect(withheld?.outcome === 'withheld' ? withheld.because : '').toMatch(/fewer than 3/);
  });

  it('with no model keeps the facts of the claims, writes no Story, and finishes on the next run', async () => {
    const store = new InMemoryKnowledgeStore();
    const model = new FaultyLanguageModel(new ScriptedModel());
    model.inject({ kind: 'fail' }, Infinity);
    const first = await new KnowledgePreparation({
      places: places(wikimedia()),
      store,
      model,
    }).prepare(request);
    expect(first.modelGone).toMatch(/No language model answers/);
    expect(first.dossiers.waitingForModel).toBe(1);
    expect(store.factRows.every((fact) => fact.property !== null)).toBe(true);
    expect(store.storyRows.size).toBe(0);
    // One call only: once no model answers, nothing else asks one.
    expect(model.calls).toHaveLength(1);

    // The facts and the photographs are what a person reads, with no Story (S1.11-01).
    const read = await new PlaceKnowledgeReader(places(wikimedia()), store).read('11');
    expect(read.facts.length).toBeGreaterThan(0);
    expect(read.stories).toEqual([]);

    model.clear();
    const second = await new KnowledgePreparation({
      places: places(wikimedia()),
      store,
      model,
    }).prepare(request);
    expect(second.modelGone).toBeNull();
    expect(second.stories.written).toBe(2);
    expect(store.sourceRows.filter((one) => one.placeId === '11')).toHaveLength(3);
    expect(store.factRows.filter((one) => one.property === 'P84')).toHaveLength(1);
  });

  it('stops when a Source does not answer, keeping what it did', async () => {
    const store = new InMemoryKnowledgeStore();
    const report = await new KnowledgePreparation({
      places: places(wikimedia(true)),
      store,
      model: new ScriptedModel(),
    }).prepare(request);
    expect(report.stopped).toMatch(/Wikimedia did not answer/);
    expect(store.dossierRows.size).toBe(0);
  });
});

describe('a Story held to its Dossier', () => {
  it('rejects a factual sentence without a fact, or citing one the Dossier does not have', async () => {
    const model: LanguageModel = {
      complete: () =>
        Promise.resolve({
          output: {
            sentences: [
              { text: 'One.', factual: true, facts: ['F1'] },
              { text: 'Two.', factual: true, facts: ['F2', 'f1'] },
              { text: 'Three.', factual: true, facts: ['F3'] },
              { text: 'Nothing behind it.', factual: true, facts: [] },
              { text: 'Not in the Dossier.', factual: true, facts: ['F4'] },
              { text: 'Shall we go on?', factual: false, facts: ['F1'] },
            ],
          },
          model: 'm',
          modelVersion: 'v',
          usage: { inputTokens: 0, outputTokens: 0 },
        }),
    };
    const writing = await writeStory(model, 'A Place', 'en', [
      { factId: '101', statement: 'a' },
      { factId: '102', statement: 'b' },
      { factId: '103', statement: 'c' },
    ]);
    expect(writing.outcome).toBe('written');
    if (writing.outcome !== 'written') return;
    expect(writing.rejected).toBe(2);
    expect(writing.sentences).toEqual([
      { text: 'One.', factIds: ['101'] },
      { text: 'Two.', factIds: ['102', '101'] },
      { text: 'Three.', factIds: ['103'] },
      { text: 'Shall we go on?', factIds: [] },
    ]);
  });

  it('is not written from nothing: an unreachable model is the caller’s to wait for', async () => {
    const model: LanguageModel = {
      complete: () => Promise.reject(new LanguageModelUnavailableError('no key')),
    };
    await expect(
      writeStory(model, 'A Place', 'ru', [{ factId: '1', statement: 'a' }]),
    ).rejects.toThrow(LanguageModelUnavailableError);
  });
});
