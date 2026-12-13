import { Logger } from '@nestjs/common';
import { z } from 'zod';

import { batchesOf, type WikimediaClient } from '../../popularity/connectors/wikimedia-client.ts';
import { SourceUnavailableError } from '../source-client.ts';
import {
  type ConnectorFetch,
  type FetchContext,
  PUBLIC_DOMAIN_DEDICATION,
  type SourceArea,
  type SourceConnector,
  type SourceLicence,
} from '../source-connector.ts';
import type { WikidataRecord } from '../source-records.ts';
import { itemOrder, itemsInArea, type QueryServiceSettings } from './query-service.ts';

/** What the Wikidata Source is read with, as data. */
export interface WikidataSourceSettings {
  /** As the ledger and the records name it. */
  readonly sourceId: string;
  /** The host of the Action API the items are fetched from, fifty a request. */
  readonly entityHost: string;
  readonly queryService: QueryServiceSettings;
  /** The languages of the labels, the local one first. */
  readonly languages: readonly string[];
  /**
   * The properties of heritage kept on a record: the designation (`P1435`)
   * and the codes of the registers the area's country keeps — data, since a
   * register is a country's.
   */
  readonly heritageProperties: readonly string[];
}

/**
 * The interfaces of Wikidata, as its documentation of 13 December 2026 names
 * them. The endpoint of the query service is configuration
 * (`WIKIDATA_QUERY_ENDPOINT`, `wikidataInterfacesOf`): this is its default.
 */
export const WIKIDATA_INTERFACES = {
  entityHost: 'www.wikidata.org',
  queryService: {
    endpoint: 'https://query-next.wikidata.org/sparql',
    tileDegrees: 1,
    tileCap: 20_000,
    deepestSplit: 6,
  },
} as const;

/** The interfaces of Wikidata with the query service at the endpoint the configuration names. */
export type WikidataInterfaces = Pick<WikidataSourceSettings, 'entityHost' | 'queryService'>;

export const WIKIDATA_SOURCE_INTERFACES = Symbol('WikidataSourceInterfaces');

export function wikidataInterfacesOf(queryEndpoint: string): WikidataInterfaces {
  return {
    entityHost: WIKIDATA_INTERFACES.entityHost,
    queryService: { ...WIKIDATA_INTERFACES.queryService, endpoint: queryEndpoint },
  };
}

/** Instance of (`P31`), coordinates (`P625`), and what says an item is closed. */
const CLASS = 'P31';
const COORDINATES = 'P625';
const DISSOLVED = 'P576';
const CLOSED = 'P3999';
const STATE_OF_USE = 'P5817';

const snakSchema = z.looseObject({
  snaktype: z.string().optional(),
  datavalue: z.looseObject({ value: z.unknown() }).optional(),
});
const statementSchema = z.looseObject({ rank: z.string().optional(), mainsnak: snakSchema });
const entitySchema = z.looseObject({
  id: z.string().optional(),
  missing: z.unknown().optional(),
  lastrevid: z.number().optional(),
  labels: z.record(z.string(), z.looseObject({ value: z.string() })).optional(),
  claims: z.record(z.string(), z.array(statementSchema)).optional(),
  sitelinks: z.record(z.string(), z.looseObject({ title: z.string() })).optional(),
});
const answerSchema = z.looseObject({
  entities: z.record(z.string(), entitySchema).optional(),
  error: z.looseObject({ code: z.string(), id: z.string().optional() }).optional(),
});
type Entity = z.infer<typeof entitySchema>;
type Statement = z.infer<typeof statementSchema>;

/** The statements of a property that say something, the preferred first, deprecated ones left out. */
function statementsOf(entity: Entity, property: string): Statement[] {
  const all = (entity.claims?.[property] ?? []).filter(
    (one) => one.rank !== 'deprecated' && (one.mainsnak.snaktype ?? 'value') === 'value',
  );
  return [
    ...all.filter((one) => one.rank === 'preferred'),
    ...all.filter((one) => one.rank !== 'preferred'),
  ];
}

/** The value of a statement as text: an item's identifier, a time, a string. */
function textOf(statement: Statement): string | null {
  const value = statement.mainsnak.datavalue?.value;
  if (typeof value === 'string') return value;
  if (typeof value === 'object' && value !== null) {
    if ('id' in value && typeof value.id === 'string') return value.id;
    if ('time' in value && typeof value.time === 'string') return value.time;
  }
  return null;
}

function valuesOf(entity: Entity, property: string): string[] {
  return statementsOf(entity, property)
    .map(textOf)
    .filter((one): one is string => one !== null);
}

/** The first coordinates of an item on Earth, the preferred first. */
function locationOf(entity: Entity): { latitude: number; longitude: number } | null {
  for (const statement of statementsOf(entity, COORDINATES)) {
    const value = statement.mainsnak.datavalue?.value as
      { latitude?: unknown; longitude?: unknown; globe?: unknown } | undefined;
    if (
      typeof value?.latitude === 'number' &&
      typeof value.longitude === 'number' &&
      (value.globe === undefined || value.globe === 'http://www.wikidata.org/entity/Q2')
    ) {
      return { latitude: value.latitude, longitude: value.longitude };
    }
  }
  return null;
}

/**
 * The language editions of Wikipedia among the sites of an item: a site whose
 * name ends in `wiki`, except the wikis of the movement that are not an
 * encyclopedia in one language.
 */
const NOT_A_WIKIPEDIA = new Set([
  'commonswiki',
  'foundationwiki',
  'incubatorwiki',
  'mediawikiwiki',
  'metawiki',
  'outreachwiki',
  'sourceswiki',
  'specieswiki',
  'testwiki',
  'testwikidatawiki',
  'wikidatawiki',
  'wikifunctionswiki',
  'wikimaniawiki',
]);

/**
 * The connector of Wikidata (S1.3-03; ADR-0011, point 2; ADR-0030, point 14):
 * the items with coordinates in an area, each with its labels in the
 * configured languages, its classes, its heritage identifiers, its articles
 * in the Wikipedias and what says it is closed (`P576`, `P3999`, `P5817`),
 * under CC0.
 *
 * Which items lie in the area, and at which revision, is asked of the query
 * service, tile by tile (`query-service.ts`). The items themselves are
 * fetched fifty a request through the Action API, and only those whose
 * revision is not the one of the snapshot in force: a record carries its
 * revision, by which it is fetched again as it was, so nothing is kept of the
 * answers but the records, and an unchanged item is not asked again.
 */
export class WikidataConnector implements SourceConnector<WikidataRecord> {
  readonly sourceId: string;
  readonly licence: SourceLicence = PUBLIC_DOMAIN_DEDICATION;
  private readonly logger = new Logger('wikidata');

  constructor(
    private readonly settings: WikidataSourceSettings,
    private readonly client: WikimediaClient,
  ) {
    this.sourceId = settings.sourceId;
  }

  async fetch(
    area: SourceArea,
    context: FetchContext<WikidataRecord>,
  ): Promise<ConnectorFetch<WikidataRecord>> {
    const listed = await itemsInArea(
      this.client.sources,
      this.sourceId,
      this.settings.queryService,
      area.boundary,
      context.signal,
    );
    const previous = new Map((context.previous ?? []).map((one) => [one.recordId, one]));
    const kept: WikidataRecord[] = [];
    const asked: string[] = [];
    // The query service gives the revision of every item (`query-next-answer.json`). An item
    // listed without one cannot be told unchanged, so it is fetched again: say how many.
    const unrevised = listed.filter((one) => one.revision === '').length;
    if (unrevised > 0) {
      this.logger.warn(
        `wikidata.no-revision count=${String(unrevised)}: the query service gave no revision; those items are fetched again`,
      );
    }
    for (const one of listed) {
      const known = previous.get(one.item);
      if (known !== undefined && one.revision !== '' && known.retrieval.revision === one.revision) {
        kept.push(known);
      } else {
        asked.push(one.item);
      }
    }

    const day = context.now.toISOString().slice(0, 10);
    const fetched: WikidataRecord[] = [];
    for (const batch of batchesOf(asked)) {
      context.signal.throwIfAborted();
      for (const [id, entity] of Object.entries(await this.entitiesOf(batch))) {
        const record = this.recordOf(id, entity, day);
        if (record !== null && batch.includes(record.recordId)) fetched.push(record);
      }
    }

    return {
      records: [...kept, ...fetched].sort((a, b) => itemOrder(a.recordId, b.recordId)),
      fullCopies: [],
      address: this.settings.queryService.endpoint,
      upstreamDate: null,
    };
  }

  /**
   * The entities of one batch. Wikidata answers a batch that names an id it
   * has never had with an error alone, which names that id: the batch is
   * asked again without it.
   */
  private async entitiesOf(batch: readonly string[]): Promise<Readonly<Record<string, Entity>>> {
    let asked = [...batch];
    while (asked.length > 0) {
      const answer = await this.client.action(
        this.sourceId,
        this.settings.entityHost,
        {
          action: 'wbgetentities',
          ids: asked.join('|'),
          props: 'info|labels|claims|sitelinks',
          languages: this.settings.languages.join('|'),
        },
        answerSchema,
      );
      if (answer.entities !== undefined) return answer.entities;
      const unknown = answer.error?.code === 'no-such-entity' ? answer.error.id : undefined;
      if (unknown === undefined || !asked.includes(unknown)) {
        throw new SourceUnavailableError(
          this.sourceId,
          `${this.settings.entityHost} answered the error "${answer.error?.code ?? 'none'}" and no entity`,
        );
      }
      asked = asked.filter((id) => id !== unknown);
    }
    return {};
  }

  private recordOf(key: string, entity: Entity, day: string): WikidataRecord | null {
    if (entity.missing !== undefined) return null;
    const item = entity.id ?? key;
    const location = locationOf(entity);
    if (location === null) return null;
    const revision = entity.lastrevid === undefined ? null : String(entity.lastrevid);
    const heritage: Record<string, string[]> = {};
    for (const property of this.settings.heritageProperties) {
      const values = valuesOf(entity, property);
      if (values.length > 0) heritage[property] = values;
    }
    return {
      type: 'wikidata-item',
      sourceId: this.sourceId,
      recordId: item,
      licence: this.licence,
      retrieval: {
        address:
          revision === null
            ? `https://${this.settings.entityHost}/wiki/Special:EntityData/${item}.json`
            : `https://${this.settings.entityHost}/wiki/Special:EntityData/${item}.json?revision=${revision}`,
        snapshotId: null,
        upstreamDate: null,
        revision,
        retrievedOn: day,
      },
      location,
      labels: this.settings.languages.flatMap((locale) => {
        const name = entity.labels?.[locale]?.value.trim();
        return name === undefined || name === '' ? [] : [{ locale, name }];
      }),
      classes: valuesOf(entity, CLASS),
      heritage,
      articles: Object.entries(entity.sitelinks ?? {})
        .filter(([site]) => site.endsWith('wiki') && !NOT_A_WIKIPEDIA.has(site))
        .map(([site, link]) => ({ site, title: link.title }))
        .sort((a, b) => (a.site < b.site ? -1 : a.site > b.site ? 1 : 0)),
      closure: {
        dissolved: valuesOf(entity, DISSOLVED),
        closed: valuesOf(entity, CLOSED),
        stateOfUse: valuesOf(entity, STATE_OF_USE),
      },
    };
  }
}
