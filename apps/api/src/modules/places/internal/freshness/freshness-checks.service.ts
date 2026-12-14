import type { JobLaunch, JobLauncher } from '../../../../ports/job-launcher/index.ts';
import {
  type FreshnessCheck,
  type FreshnessChecksApi,
  type FreshnessRunReport,
  type KeyPlacesApi,
  type PlaceReferrers,
  UnknownFreshnessCheckError,
} from '../../places.api.ts';
import type { GatheringReport } from '../gathering/places-gathering.ts';
import type { PlacesGatheringApi } from '../gathering/places-gathering.service.ts';
import type { PopularityApi } from '../popularity/popularity.api.ts';
import type { FreshnessCheckStore } from './freshness-check-store.ts';

/** The job that runs a Freshness Check: `job freshness-check <check>`. */
export const FRESHNESS_CHECK_JOB = 'freshness-check';

/** The checks of the table and what each reads (ADR-0031, point 15). */
export const FRESHNESS_CHECKS = ['map', 'wikidata', 'popularity', 'website'] as const;
export type FreshnessCheckId = (typeof FRESHNESS_CHECKS)[number];

function isCheck(checkId: string): checkId is FreshnessCheckId {
  return (FRESHNESS_CHECKS as readonly string[]).includes(checkId);
}

/** A country the map and Wikidata are re-read over: its gathering file, and where its Sources answer. */
export interface CheckedCountry {
  readonly gatheringFile: string;
  /** The recorded answers of the Sources' doubles, or `null` for the Sources themselves. */
  readonly recordings: string | null;
}

/** What a check asks of the rest of the module. */
export interface FreshnessChecksParts {
  readonly store: FreshnessCheckStore;
  readonly gathering: Pick<PlacesGatheringApi, 'gather'>;
  readonly popularity: Pick<PopularityApi, 'refreshCity' | 'replayCity'>;
  readonly keyPlaces: KeyPlacesApi;
  /** The countries the configuration names: the fixed town's in the local environment. */
  readonly countries: () => readonly CheckedCountry[];
  /** The cities with a published version, by identifier. */
  readonly publishedCities: () => Promise<readonly string[]>;
  /**
   * The city whose Sources of popularity are recorded beside its seed — the
   * fixed town — with the folder of the seed; `null` where none is.
   */
  readonly recordedPopularity: () => Promise<{
    readonly cityId: string;
    readonly seedDir: string;
  } | null>;
  /** The launcher of the jobs; `null` in a process that launches none. */
  readonly launcher: JobLauncher | null;
  /**
   * Starts a run of the website check (S1.3-08): its durable workflow
   * enqueued under the run's key, and the worker started; `null` in a
   * process that starts no workflow.
   */
  readonly website: {
    start(
      runKey: string,
      now: Date,
    ): Promise<{ readonly workflowId: string; readonly launch: JobLaunch }>;
  } | null;
}

function gatheringLine(country: string, report: GatheringReport): string {
  const { changes } = report;
  return (
    `${country}: read ${report.read === 'all' ? 'every Source' : report.read}` +
    ` — ${String(changes.applied)} applied, ${String(changes.proposed)} proposed to a Curator,` +
    ` ${String(changes.confirmed + report.confirmed)} confirmed, ${String(report.disagreements)} disagreements counted;` +
    ` ${String(report.created)} Places made, ${String(report.gone)} gone from the extract, ${String(report.moved)} moved`
  );
}

/**
 * The Freshness Checks (ADR-0031, points 7, 8, 10, 11, 15, 16; ADR-0011,
 * point 6; `PLC-7`).
 *
 * - **The map** re-reads the extract of each country the configuration names
 *   and compares it with the snapshot in force by what its records say, not
 *   by version: a missed run loses nothing, the next extract carries
 *   everything. What it finds goes through the gathering — the snapshot in
 *   force of Wikidata stands for Wikidata — as change records, applied or
 *   proposed to a Curator by the routing table; a Place gone from the extract
 *   is closed by the table of signals, and one that moved beyond the set
 *   distance is closed and made again.
 * - **Wikidata** re-reads the last revision of every item with coordinates
 *   over the country — those of the Places among them — and what says one is
 *   closed, with the map's snapshot in force.
 * - **The Sources of popularity** are composed again for every published
 *   city; the city whose Sources are recorded beside its seed is replayed
 *   from them, reaching no network.
 *
 * A Place found unchanged writes nothing; the lines of the ledger say what
 * was read. A Source that does not answer changes nothing and leaves its
 * last snapshot in force (`NFR-11`): the check fails, says so on its row, and
 * is due again a day later.
 */
export class FreshnessChecks implements FreshnessChecksApi {
  constructor(private readonly parts: FreshnessChecksParts) {}

  checks(): Promise<readonly FreshnessCheck[]> {
    return this.parts.store.all();
  }

  async run(checkId: string, referrers: PlaceReferrers, now: Date): Promise<FreshnessRunReport> {
    if (!isCheck(checkId)) throw new UnknownFreshnessCheckError(checkId);
    let report: FreshnessRunReport;
    try {
      report =
        checkId === 'popularity'
          ? await this.popularity(now)
          : checkId === 'website'
            ? await this.website(now)
            : await this.sources(checkId, referrers, now);
    } catch (error) {
      const failure = error instanceof Error ? error.message : String(error);
      await this.parts.store.ran(checkId, { state: 'failed', failure }, now);
      throw error;
    }
    await this.parts.store.ran(
      checkId,
      report.outcome === 'succeeded'
        ? { state: 'succeeded' }
        : { state: 'failed', failure: report.failures.join('; ') },
      now,
    );
    return report;
  }

  async startByHand(checkId: string, now: Date): Promise<JobLaunch> {
    if (!isCheck(checkId)) throw new UnknownFreshnessCheckError(checkId);
    if (checkId === 'website') {
      // The API enqueues the check's workflow and starts the worker itself (ADR-0012, point 3).
      if (this.parts.website === null) {
        throw new Error('This process starts no workflow: the check is started through the API.');
      }
      const minute = now.toISOString().slice(0, 16);
      return (await this.parts.website.start(`by-hand@${minute}`, now)).launch;
    }
    if (this.parts.launcher === null) {
      throw new Error('This process launches no job: a check is started by hand through the API.');
    }
    const minute = now.toISOString().slice(0, 16);
    return this.parts.launcher.launch({
      target: { kind: 'job', name: FRESHNESS_CHECK_JOB, args: [checkId] },
      idempotencyKey: `places.freshness-check:${checkId}:by-hand@${minute}`,
    });
  }

  private async sources(
    checkId: 'map' | 'wikidata',
    referrers: PlaceReferrers,
    now: Date,
  ): Promise<FreshnessRunReport> {
    const lines: string[] = [];
    const failures: string[] = [];
    const countries = this.parts.countries();
    if (countries.length === 0)
      lines.push('no country is named by the configuration: nothing read');
    for (const country of countries) {
      const report = await this.parts.gathering.gather({
        gatheringFile: country.gatheringFile,
        recordings: country.recordings,
        referrers,
        read: checkId,
        now,
      });
      if (!report.applied) {
        failures.push(...report.failures);
        lines.push(
          `${report.regionId}: a Source did not answer — nothing changed, the last snapshot stays in force`,
        );
      } else {
        lines.push(gatheringLine(report.regionId, report));
      }
    }
    return { checkId, outcome: failures.length === 0 ? 'succeeded' : 'failed', lines, failures };
  }

  /**
   * The website check (ADR-0031, points 17 and 18): a durable workflow, run
   * by the worker this starts, once an hour at most from the tick.
   */
  private async website(now: Date): Promise<FreshnessRunReport> {
    if (this.parts.website === null) {
      throw new Error(
        'This process starts no workflow: the website check runs from the API or its job.',
      );
    }
    const hour = now.toISOString().slice(0, 13);
    const started = await this.parts.website.start(`tick@${hour}`, now);
    return {
      checkId: 'website',
      outcome: 'succeeded',
      lines: [
        `the websites are read by the workflow ${started.workflowId}; the worker was ${started.launch.launched ? 'launched' : 'launched already'} (${started.launch.launchId})`,
      ],
      failures: [],
    };
  }

  private async popularity(now: Date): Promise<FreshnessRunReport> {
    const lines: string[] = [];
    const failures: string[] = [];
    const recorded = await this.parts.recordedPopularity();
    for (const cityId of await this.parts.publishedCities()) {
      try {
        const run =
          recorded?.cityId === cityId
            ? await this.parts.popularity.replayCity(cityId, recorded.seedDir)
            : await this.parts.popularity.refreshCity(cityId);
        const kept = run.sources.filter((source) => source.state === 'kept');
        const keyPlaces = await this.parts.keyPlaces.seedKeyPlaces(cityId);
        lines.push(
          `${cityId}: ${String(run.placeCount)} Places composed with ${run.configId}` +
            (kept.length === 0
              ? ''
              : `, ${kept.map((one) => one.sourceId).join(', ')} kept from the last run`) +
            `; Key Places ${String(keyPlaces.changed)} changed`,
        );
      } catch (error) {
        failures.push(`${cityId}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    if (lines.length === 0 && failures.length === 0) {
      lines.push(`no city is published at ${now.toISOString()}: nothing composed`);
    }
    return {
      checkId: 'popularity',
      outcome: failures.length === 0 ? 'succeeded' : 'failed',
      lines,
      failures,
    };
  }
}
