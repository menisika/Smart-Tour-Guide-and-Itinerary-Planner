import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  WIKIDATA_INTERFACES,
  type WikidataSourceSettings,
} from '../wikidata/wikidata-connector.ts';
import { actionOf, FakeSources } from './fake-sources.ts';

/**
 * The double of the Wikidata Source for the fixed town: the recorded answers
 * of `fixtures/sources/wikidata`, served by a double of `fetch` — the query
 * service for the town's tile, and `wbgetentities` for its items.
 */
const wikidataDir = join(import.meta.dirname, '../../../../../../fixtures/sources/wikidata');

/** A recorded answer of the folder, parsed. */
export function recordedWikidata(file: 'query-answer.json' | 'entities.json'): unknown {
  return JSON.parse(readFileSync(join(wikidataDir, file), 'utf8'));
}

/** How the town's Wikidata is read: its languages, and the properties of its heritage. */
export const TOWN_WIKIDATA_SETTINGS: WikidataSourceSettings = {
  sourceId: 'wikidata',
  ...WIKIDATA_INTERFACES,
  languages: ['ru', 'en'],
  heritageProperties: ['P1435', 'P632'],
};

/** Whether a request goes to the query service. */
export function toQueryService(url: URL): boolean {
  return `${url.origin}${url.pathname}` === WIKIDATA_INTERFACES.queryService.endpoint;
}

/** The fake answering as Wikidata answers for the town. */
export function wikidataOfTown(): FakeSources {
  return new FakeSources()
    .on(toQueryService, { body: recordedWikidata('query-answer.json') })
    .on(actionOf(WIKIDATA_INTERFACES.entityHost, { action: 'wbgetentities' }), {
      body: recordedWikidata('entities.json'),
    });
}
