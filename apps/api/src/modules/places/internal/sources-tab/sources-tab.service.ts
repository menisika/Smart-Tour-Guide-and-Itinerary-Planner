import type {
  CheckFinding,
  ConsoleCheckRuns,
  ConsoleFreshnessCheck,
  ConsoleFreshnessChecks,
  ConsoleSource,
  ConsoleSources,
  CoverageLine,
  DoubtfulPair,
  LocalizedName,
  Region,
} from '@promenade/contracts';

import type { Transaction } from '../../../../platform/database/index.ts';
import {
  type CheckChanged,
  type CuratorRef,
  CuratorRefusalError,
  type FreshnessCheck,
  type SourcesApi,
} from '../../places.api.ts';
import type { PlacesBase } from '../base/places-base.ts';
import type { FreshnessCheckStore } from '../freshness/freshness-check-store.ts';
import type { ReadGathering } from '../gathering/gathering-files.ts';
import type { DoubtfulMatch, SqlGatheringStore } from '../gathering/sql-gathering-store.ts';
import type { SourcesTabReads } from './sources-tab-reads.ts';

/** How far back "what a check found" looks. */
export const FOUND_WITHIN_DAYS = 30;

/** How many runs of a check its ledger shows. */
export const RUNS_SHOWN = 26;

const DAY_MS = 86_400_000;

/** What the tab asks of the rest of the module. */
export interface SourcesTabParts {
  readonly reads: SourcesTabReads;
  readonly base: Pick<PlacesBase, 'findCity' | 'listRegions' | 'namesOfCity' | 'placesWithIds'>;
  readonly store: Pick<SqlGatheringStore, 'doubtful' | 'decide'>;
  readonly checks: Pick<FreshnessCheckStore, 'all' | 'change'>;
  /** The gathering files of the countries the configuration names, read. */
  readonly countries: () => Promise<readonly ReadGathering[]>;
  /** The name of the licence of each Source of popularity, by Source. */
  readonly popularityLicences: ReadonlyMap<string, string>;
}

function perMille(part: number, whole: number): number {
  return whole <= 0 ? 0 : Math.min(1000, Math.floor((part * 1000) / whole));
}

/** A region and the regions above it, up to its country, the region itself first. */
export function regionChain(
  regionId: string,
  regions: ReadonlyMap<string, Region>,
): readonly Region[] {
  const chain: Region[] = [];
  const seen = new Set<string>();
  let at: string | null = regionId;
  while (at !== null && !seen.has(at)) {
    const region = regions.get(at);
    if (region === undefined) break;
    chain.push(region);
    seen.add(at);
    at = region.parentRegionId;
  }
  return chain;
}

/** A region and every region below it. */
export function regionTree(regionId: string, regions: readonly Region[]): readonly string[] {
  const tree = [regionId];
  // The array's own iterator reaches the regions appended while it walks: breadth first.
  for (const parent of tree) {
    for (const region of regions) {
      if (region.parentRegionId === parent && !tree.includes(region.regionId)) {
        tree.push(region.regionId);
      }
    }
  }
  return tree;
}

function namesOf(names: readonly LocalizedName[] | undefined): LocalizedName[] {
  return (names ?? []).map(({ locale, name }) => ({ locale, name }));
}

/**
 * The Sources tab of the console (S1.3-08; ADR-0030, points 7, 10, 11, 15;
 * ADR-0031, points 15 and 21).
 *
 * - **The Sources** of a city are read from the ledger of runs over its
 *   country, its regions and itself: the map and Wikidata, which the
 *   gathering file of its country names; the Sources of popularity, from its
 *   last composition; and the Places' own websites, from the last reading
 *   the website check made of them. Each has the Freshness Check that reads
 *   it again, its licence, its last run, its records and how its records
 *   meet the Places: the map is the base, Wikidata is matched — the share
 *   matched of its last run that succeeded —, popularity is linked by the
 *   identifiers of the map and Wikidata, a website is read at its Place.
 * - **Coverage** counts the Places of the country, of the city's region and
 *   of the city, and how many no Curator decided anything of — shown as
 *   exactly that (ADR-0030, point 11).
 * - **Doubtful pairs** are the open ones of the city's areas, with where the
 *   record stands when its pair kept it.
 * - **Freshness Checks**: what each found in the last thirty days, and its
 *   runs — those of its Sources' ledger, held runs marked.
 */
export class SourcesTab implements SourcesApi {
  constructor(private readonly parts: SourcesTabParts) {}

  async sources(cityId: string): Promise<ConsoleSources | null> {
    const { base, reads } = this.parts;
    const city = await base.findCity(cityId);
    if (city === null) return null;
    const regions = await base.listRegions();
    const regionsById = new Map(regions.map((region) => [region.regionId, region]));
    const chain = regionChain(city.regionId, regionsById);
    const country = chain.at(-1) ?? null;
    const countryId = country?.regionId ?? city.regionId;
    const gathering =
      (await this.parts.countries()).find((one) => one.file.regionId === countryId) ?? null;
    const mapId = gathering?.file.extract.sourceId ?? null;
    const wikidataId = gathering?.file.wikidata.sourceId ?? null;
    const areaIds = [...chain.map((region) => region.regionId), cityId];
    const { last, lastSucceeded } = await reads.lastLines(
      [mapId, wikidataId].filter((id): id is string => id !== null),
      areaIds,
    );
    const scopeOf = (areaId: string | undefined): ConsoleSource['scope'] =>
      areaId === undefined || areaId === countryId
        ? 'country'
        : areaId === cityId
          ? 'city'
          : 'region';

    const sources: ConsoleSource[] = [];
    for (const [sourceId, role] of [
      [mapId, 'map'],
      [wikidataId, 'wikidata'],
    ] as const) {
      if (sourceId === null) continue;
      const line = last.get(sourceId);
      const succeeded = lastSucceeded.get(sourceId);
      sources.push({
        sourceId,
        role,
        checkId: role,
        licence: line?.licence ?? null,
        scope: scopeOf(line?.areaId),
        lastRun:
          line === undefined
            ? null
            : {
                at: line.finishedAt.toISOString(),
                state: line.state,
                records: line.fetched,
                unanswered: line.unanswered,
              },
        matching:
          role === 'map'
            ? { kind: 'base' }
            : {
                kind: 'share',
                perMille: perMille(succeeded?.matched ?? 0, succeeded?.fetched ?? 0),
              },
      });
    }

    const popularity = await reads.lastPopularityRun(cityId);
    for (const source of popularity?.sources ?? []) {
      if (popularity === null || source.state === 'off') continue;
      sources.push({
        sourceId: source.sourceId,
        role: 'popularity',
        checkId: 'popularity',
        licence: this.parts.popularityLicences.get(source.sourceId) ?? null,
        scope: 'city',
        lastRun: {
          at: popularity.finishedAt.toISOString(),
          state: source.state === 'kept' ? 'failed' : 'succeeded',
          records: source.state === 'fresh' ? source.found : null,
          unanswered: 0,
        },
        matching: { kind: 'by-link' },
      });
    }

    const checks = await this.parts.checks.all();
    if (checks.some((check) => check.checkId === 'website')) {
      const websites = await reads.lastWebsiteRun(cityId);
      sources.push({
        sourceId: 'website',
        role: 'websites',
        checkId: 'website',
        licence: null,
        scope: 'city',
        lastRun:
          websites === null
            ? null
            : {
                at: websites.at.toISOString(),
                state: 'succeeded',
                records: websites.readings,
                unanswered: websites.unanswered,
              },
        matching: { kind: 'by-address' },
      });
    }

    const coverageOf = async (region: Region): Promise<CoverageLine> => ({
      id: region.regionId,
      names: namesOf(region.names),
      ...(await reads.coverage({ regionIds: regionTree(region.regionId, regions) })),
    });
    const cityLine: CoverageLine = {
      id: cityId,
      names: namesOf(await base.namesOfCity(cityId)),
      ...(await reads.coverage({ cityId })),
    };
    const ownRegion = chain[0];
    const coverage = {
      country: country === null ? null : await coverageOf(country),
      region:
        ownRegion === undefined || ownRegion.regionId === countryId
          ? null
          : await coverageOf(ownRegion),
      city: cityLine,
    };

    const cityAreas = await reads.areasOfCity(cityId);
    const open = (await this.parts.store.doubtful(null)).filter((pair) =>
      cityAreas.includes(pair.areaId),
    );
    const pairs = await this.pairs(open, cityAreas, mapId);
    const wikidataLine = wikidataId === null ? undefined : lastSucceeded.get(wikidataId);

    return {
      cityId,
      sources,
      coverage,
      doubtful: {
        unlinked: wikidataLine?.unmatched ?? 0,
        decided: await reads.decidedPairs(cityAreas),
        pairs,
      },
    };
  }

  private async pairs(
    open: readonly DoubtfulMatch[],
    areaIds: readonly string[],
    mapId: string | null,
  ): Promise<DoubtfulPair[]> {
    if (open.length === 0) return [];
    const placeIds = [...new Set(open.map((pair) => pair.placeId))];
    const places = new Map(
      (await this.parts.base.placesWithIds(placeIds)).map((place) => [place.placeId, place]),
    );
    const linked =
      mapId === null
        ? new Map<string, string>()
        : await this.parts.reads.linkedRecords(mapId, placeIds);
    const queuedAt = await this.parts.reads.pairsQueuedAt(areaIds);
    const found: DoubtfulPair[] = [];
    for (const pair of open) {
      const place = places.get(pair.placeId);
      if (place === undefined) continue;
      const { evidence } = pair;
      const at = queuedAt.get(`${pair.sourceId} ${pair.recordId} ${pair.placeId}`);
      found.push({
        sourceId: pair.sourceId,
        sourceRole: pair.sourceId === mapId ? 'map' : 'wikidata',
        recordId: pair.recordId,
        record: {
          names: [...evidence.recordNames],
          classes: [...evidence.classes],
          location:
            evidence.recordLocation === undefined
              ? null
              : {
                  latitude: evidence.recordLocation.latitude,
                  longitude: evidence.recordLocation.longitude,
                },
        },
        place: {
          placeId: place.placeId,
          kindId: place.kindId,
          names: place.names.map((name) => ({ ...name })),
          location: { latitude: place.location.latitude, longitude: place.location.longitude },
          mapRecord: linked.get(place.placeId) ?? null,
        },
        distanceMeters: Math.max(0, Math.round(evidence.metres)),
        score: Math.min(1000, Math.max(0, Math.round(pair.score))),
        nameScore: Math.min(1000, Math.max(0, Math.round(evidence.nameScore))),
        areaId: pair.areaId,
        createdAt: (at ?? new Date(0)).toISOString(),
      });
    }
    return found;
  }

  async decideDoubtful(
    tx: Transaction,
    pair: { readonly sourceId: string; readonly recordId: string; readonly placeId: string },
    decision: 'same' | 'different',
    curator: CuratorRef,
  ): Promise<boolean> {
    if (!(await this.parts.reads.placeExists(pair.placeId, tx))) {
      throw new CuratorRefusalError('console.place-unknown', `No Place "${pair.placeId}".`);
    }
    return this.parts.store.decide(
      tx,
      pair,
      decision === 'same' ? 'accepted' : 'rejected',
      curator.curatorId,
    );
  }

  async freshnessChecks(now: Date): Promise<ConsoleFreshnessChecks> {
    const checks: ConsoleFreshnessCheck[] = [];
    for (const check of await this.parts.checks.all()) checks.push(await this.row(check, now));
    return { checks };
  }

  async checkRuns(checkId: string): Promise<ConsoleCheckRuns | null> {
    const checks = await this.parts.checks.all();
    if (!checks.some((check) => check.checkId === checkId)) return null;
    const { reads } = this.parts;
    const runs =
      checkId === 'map' || checkId === 'wikidata'
        ? await reads.runsOfSources(await this.sourcesOfCheck(checkId), RUNS_SHOWN)
        : checkId === 'popularity'
          ? await reads.popularityRuns(RUNS_SHOWN)
          : checkId === 'website'
            ? await reads.websiteRuns(RUNS_SHOWN)
            : [];
    return {
      checkId,
      runs: runs.map((run) => ({
        runId: run.runId,
        at: run.at.toISOString(),
        read: run.read,
        proposed: run.proposed,
        applied: run.applied,
        outcome: run.outcome,
      })),
    };
  }

  async changeCheck(
    tx: Transaction,
    checkId: string,
    change: { readonly enabled?: boolean; readonly everyDays?: number },
    now: Date,
  ): Promise<CheckChanged | null> {
    const changed = await this.parts.checks.change(tx, checkId, change, now);
    if (changed === null) return null;
    return {
      before: await this.row(changed.before, now),
      after: await this.row(changed.after, now),
    };
  }

  /** The map's or Wikidata's Sources over every country the configuration names. */
  private async sourcesOfCheck(checkId: 'map' | 'wikidata'): Promise<readonly string[]> {
    const ids = (await this.parts.countries()).map((one) =>
      checkId === 'map' ? one.file.extract.sourceId : one.file.wikidata.sourceId,
    );
    return [...new Set(ids)];
  }

  /** A row of the table, with what the check found in the last thirty days. */
  private async row(check: FreshnessCheck, now: Date): Promise<ConsoleFreshnessCheck> {
    return {
      checkId: check.checkId,
      everyDays: check.everyDays,
      enabled: check.enabled,
      lastRunAt: check.lastRunAt?.toISOString() ?? null,
      nextRunAt: check.nextRunAt.toISOString(),
      lastOutcome: check.lastOutcome,
      lastFailure: check.lastFailure,
      found: await this.found(check, now),
    };
  }

  /**
   * What a check found: `off` while it is switched off, `not-run` before its
   * first run; then for the map and Wikidata the changes their runs wrote in
   * the last thirty days, for popularity the changes of the Key Places it
   * seeded again, for the websites the share that answered its last reading
   * — or nothing new.
   */
  private async found(check: FreshnessCheck, now: Date): Promise<CheckFinding> {
    if (!check.enabled) return { kind: 'off' };
    if (check.lastRunAt === null) return { kind: 'not-run' };
    const since = new Date(now.getTime() - FOUND_WITHIN_DAYS * DAY_MS);
    const changes = (count: number): CheckFinding =>
      count > 0 ? { kind: 'changes', count } : { kind: 'nothing-new' };
    switch (check.checkId) {
      case 'map':
      case 'wikidata':
        return changes(
          await this.parts.reads.changesOfSources(await this.sourcesOfCheck(check.checkId), since),
        );
      case 'popularity':
        return changes(await this.parts.reads.keyPlaceChanges(since));
      case 'website': {
        const run = await this.parts.reads.lastWebsiteRun(null);
        return run === null || run.readings === 0
          ? { kind: 'nothing-new' }
          : { kind: 'answering', perMille: perMille(run.read, run.readings) };
      }
      default:
        return { kind: 'nothing-new' };
    }
  }
}
