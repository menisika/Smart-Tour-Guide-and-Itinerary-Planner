import type { AttributeValue, ChangeEvidence, ChangeOrigin } from '@promenade/contracts';

import type { Transaction } from '../../../../platform/database/index.ts';
import type { WorkflowJson, WorkflowSteps } from '../../../../platform/workflows/index.ts';
import type { WebPageReading, WebPages } from '../../../../ports/web-pages/index.ts';
import type { PlacesBase } from '../base/places-base.ts';
import { ChangeRecords, type OfferOutcome } from '../changes/change-records.ts';
import { SqlChangeStore } from '../changes/sql-change-store.ts';
import { ownWebsites, WEBSITE_TAGS } from './eligibility.ts';
import { baseRule, markupRule } from './markup-hours.ts';
import { type MarkupHours, readWebsitePage } from './page-reading.ts';
import type { WebsiteHosts } from './website-data.ts';
import type { NewReading, WebsiteStore } from './website-store.ts';

/** The workflow, as the registry and the starter name it: `places.website-check`. */
export const WEBSITE_CHECK_WORKFLOW = { module: 'places', workflow: 'website-check' } as const;

/** The check's identifier in the table of Freshness Checks, and in the origin of what it writes. */
export const WEBSITE_CHECK_ID = 'website';

const ORIGIN: ChangeOrigin = { kind: 'freshness-check', checkId: WEBSITE_CHECK_ID };

/** What a run of the check is started with. */
export interface WebsiteCheckInput {
  /** What tells the run apart: `by-hand@2026-12-14T20:39`, `tick@2026-12-14T21`. */
  readonly runKey: string;
  /** When it was started: the quarter it reads in is this one's. */
  readonly startedAt: string;
}

/** A Place the run reads, as its first step chose it. */
export interface ChosenPlace {
  readonly placeId: string;
  readonly address: string;
  readonly names: readonly string[];
  readonly streets: readonly string[];
}

/** What the step "fetch" keeps of a reading: never the page. */
export interface Fetched {
  readonly outcome: WebPageReading['kind'];
  readonly address: string;
  readonly checkedAt: string;
  readonly why: string | null;
  readonly status: number | null;
  readonly sha256: string | null;
  readonly markup: readonly MarkupHours[];
  readonly fragment: string | null;
  readonly namesPlace: boolean;
  readonly namesStreet: boolean;
}

/** What "compare" decided. */
export type Comparison =
  | { readonly kind: 'gone' | 'refused' | 'failed' | 'nothing' }
  | { readonly kind: 'remove-address' }
  | { readonly kind: 'evidence' }
  | { readonly kind: 'confirm'; readonly value: AttributeValue }
  | { readonly kind: 'propose'; readonly value: AttributeValue };

/**
 * What a reading comes to beside the hours the base holds (ADR-0031,
 * point 17): a website gone, a refusal and a failure are what they are; a
 * page that names neither the Place nor its street is no evidence, and its
 * address is proposed for removal; hours from markup equal to the base are a
 * confirmation, other hours a Proposed Change; a fragment without markup is
 * evidence for the Curator; anything else, nothing.
 */
export function comparisonOf(
  fetched: Fetched,
  rule: string | null,
  fragment: string | null,
  held: AttributeValue,
): Comparison {
  if (fetched.outcome === 'gone') return { kind: 'gone' };
  if (fetched.outcome === 'refused') return { kind: 'refused' };
  if (fetched.outcome === 'failed') return { kind: 'failed' };
  if (!fetched.namesPlace && !fetched.namesStreet) return { kind: 'remove-address' };
  if (rule !== null) {
    const written = (held as { readonly openingHours?: string } | null)?.openingHours ?? null;
    if (held !== null && baseRule(written) === rule) return { kind: 'confirm', value: held };
    return { kind: 'propose', value: { openingHours: rule, hoursConfidence: 'known' } };
  }
  return fragment === null ? { kind: 'nothing' } : { kind: 'evidence' };
}

/** The first day of the quarter of an instant, in UTC: a website is read once in it. */
export function quarterStart(instant: Date): Date {
  const month = instant.getUTCMonth() - (instant.getUTCMonth() % 3);
  return new Date(Date.UTC(instant.getUTCFullYear(), month, 1));
}

/** What the check asks of the rest of the module. */
export interface WebsiteCheckParts {
  readonly pages: WebPages;
  readonly store: WebsiteStore;
  readonly base: PlacesBase;
  readonly unitOfWork: { run<Result>(work: (tx: Transaction) => Promise<Result>): Promise<Result> };
  readonly hosts: () => Promise<WebsiteHosts>;
  /** The check ran: its row in the table of checks says when. */
  readonly ran: (now: Date) => Promise<void>;
  /** The clock of a reading. */
  readonly now?: () => Date;
}

/** Whether an offer wrote a record: what it said was new. */
function written(outcome: OfferOutcome): boolean {
  return outcome === 'proposed' || outcome === 'applied' || outcome === 'confirmed';
}

function asJson(value: unknown): WorkflowJson {
  return JSON.parse(JSON.stringify(value)) as WorkflowJson;
}

/**
 * The website Freshness Check (ADR-0031, points 17 and 18; ADR-0012): one
 * durable workflow per run, with no language model. Its first step chooses
 * the Places — of the areas opened to a Curator, whose website address
 * belongs to them alone, not read yet this quarter —, then each Place goes
 * through the same fixed sequence of steps, whose results the library keeps,
 * so that a worker killed in the middle goes on after the last one:
 *
 * 1. **fetch** — the `WebPages` port reads the robots file and the page,
 *    once; the page is read in memory, and the step keeps its hash, the
 *    hours its schema.org markup gives, the one fragment around a time range
 *    beside a word about working time, and whether it names the Place or its
 *    street — never the page;
 * 2. **read markup** — the markup's hours in the syntax of the map, by a program;
 * 3. **find the fragment** — the fragment, as a person will read it;
 * 4. **the place of a later model** — the step that would turn a fragment
 *    into hours through the `LanguageModel` port (ADR-0031, point 18), kept
 *    and calling nothing until entering hours by hand becomes the Curator's
 *    bottleneck;
 * 5. **compare** — with the hours the base holds;
 * 6. **propose** — what it found is written through change records and the
 *    routing table, with the reading, in one unit of work: hours from markup
 *    equal to the base are a confirmation; other hours from markup are a
 *    Proposed Change; a fragment without markup waits for the Curator beside
 *    the current hours; a page that names neither the Place nor its street is
 *    no evidence, and the address is proposed for removal; a website that is
 *    gone puts the Place on the list to check in person, its status
 *    unchanged; a refusal and a failure write the reading alone.
 *
 * A last step marks the run on the row of the check.
 */
export class WebsiteCheck {
  constructor(private readonly parts: WebsiteCheckParts) {}

  /** The body of the workflow `places.website-check`. */
  async run(input: WebsiteCheckInput, steps: WorkflowSteps): Promise<void> {
    const startedAt = new Date(input.startedAt);
    const chosen = (await steps.run('select', async () =>
      asJson(await this.choose(startedAt)),
    )) as unknown as ChosenPlace[];

    for (const place of chosen) {
      const id = place.placeId;
      const fetched = (await steps.run(`fetch:${id}`, async () =>
        asJson(await this.fetch(place)),
      )) as unknown as Fetched;
      const rule = await steps.run(`read-markup:${id}`, () =>
        Promise.resolve(markupRule(fetched.markup)),
      );
      const fragment = await steps.run(`find-fragment:${id}`, () =>
        Promise.resolve(fetched.fragment),
      );
      // The place of a later step that turns a fragment into hours through the
      // `LanguageModel` port (ADR-0031, point 18). No model is called: the
      // fragment goes to the Curator as it is.
      await steps.run(`model:${id}`, () => Promise.resolve(null));
      const comparison = (await steps.run(`compare:${id}`, async () =>
        asJson(await this.compare(place, fetched, rule, fragment)),
      )) as unknown as Comparison;
      await steps.run(`propose:${id}`, async () =>
        asJson(await this.propose(input.runKey, place, fetched, rule, fragment, comparison)),
      );
    }
    await steps.run('finish', async () => {
      await this.parts.ran(this.parts.now?.() ?? new Date());
      return chosen.length;
    });
  }

  /**
   * The Places a run reads: of the areas opened to a Curator, with a website
   * address that belongs to them alone, and not read this quarter — a failed
   * reading only is tried again.
   */
  async choose(startedAt: Date): Promise<ChosenPlace[]> {
    const hosts = await this.parts.hosts();
    const own = ownWebsites(await this.parts.store.placesWithWebsites(), hosts);
    const watched = (await this.parts.store.watchedPlaces(null)).filter((place) =>
      own.has(place.placeId),
    );
    const read = await this.parts.store.readSince(
      watched.map((place) => place.placeId),
      quarterStart(startedAt),
    );
    return watched
      .filter((place) => !read.has(place.placeId))
      .map((place) => ({
        placeId: place.placeId,
        address: own.get(place.placeId) ?? '',
        names: place.names.map((name) => name.name),
        streets: place.tags['addr:street'] === undefined ? [] : [place.tags['addr:street']],
      }));
  }

  /** The step "fetch": one reading through the port, and what is kept of it. */
  async fetch(place: ChosenPlace): Promise<Fetched> {
    const checkedAt = (this.parts.now?.() ?? new Date()).toISOString();
    let reading: WebPageReading;
    try {
      reading = await this.parts.pages.read(place.address);
    } catch {
      // The port could not be asked: a failed reading this time, which changes nothing.
      reading = { kind: 'failed', address: place.address, why: 'network', status: null };
    }
    if (reading.kind !== 'page') {
      return {
        outcome: reading.kind,
        address: place.address,
        checkedAt,
        why: reading.why,
        status: reading.status,
        sha256: null,
        markup: [],
        fragment: null,
        namesPlace: false,
        namesStreet: false,
      };
    }
    const facts = readWebsitePage(reading.body, place);
    return {
      outcome: 'page',
      // The address the page was read at, after the redirects of its own host.
      address: reading.address,
      checkedAt,
      why: null,
      status: reading.status,
      ...facts,
    };
  }

  /** The step "compare": what the reading says beside the hours of the base. */
  async compare(
    place: ChosenPlace,
    fetched: Fetched,
    rule: string | null,
    fragment: string | null,
  ): Promise<Comparison> {
    return comparisonOf(fetched, rule, fragment, await this.hoursHeld(place.placeId));
  }

  /** The step "propose": the reading and what it found, written once in one unit of work. */
  async propose(
    runKey: string,
    place: ChosenPlace,
    fetched: Fetched,
    rule: string | null,
    fragment: string | null,
    comparison: Comparison,
  ): Promise<{ readonly readingId: string; readonly recordId: string | null }> {
    return this.parts.unitOfWork.run(async (tx) => {
      // A step repeated after a kill finds what it wrote, and writes nothing again.
      const before = await this.parts.store.readingOfRun(runKey, place.placeId, tx);
      if (before !== null) return { readingId: before.readingId, recordId: before.recordId };

      const evidence: ChangeEvidence | null =
        fetched.sha256 === null
          ? null
          : {
              kind: 'freshness-check',
              address: fetched.address,
              checkedAt: fetched.checkedAt,
              sha256: fetched.sha256,
              fragment: (fragment ?? (rule === null ? '' : `openingHours: ${rule}`)).slice(0, 2000),
            };
      const records = new ChangeRecords(new SqlChangeStore(tx, this.parts.base));
      let recordId: string | null = null;
      if (evidence !== null && comparison.kind === 'confirm') {
        const confirmation = await records.confirm(
          place.placeId,
          'openingHours',
          comparison.value,
          ORIGIN,
          evidence,
        );
        recordId = confirmation?.recordId ?? null;
      } else if (evidence !== null && comparison.kind === 'propose') {
        const outcome = await records.offer(
          place.placeId,
          'openingHours',
          comparison.value,
          ORIGIN,
          evidence,
          { place: { protected: false, openedArea: true } },
        );
        if (written(outcome)) recordId = await this.lastRecordOfCheck(place.placeId, tx);
      } else if (evidence !== null && comparison.kind === 'remove-address') {
        const tags = await this.tagsHeld(place.placeId, tx);
        if (tags !== null) {
          const without = Object.fromEntries(
            Object.entries(tags).filter(
              ([key]) => !(WEBSITE_TAGS as readonly string[]).includes(key),
            ),
          );
          const outcome = await records.offer(place.placeId, 'tags', without, ORIGIN, evidence, {
            place: { protected: false, openedArea: true },
          });
          if (written(outcome)) recordId = await this.lastRecordOfCheck(place.placeId, tx);
        }
      }

      const reading: NewReading = {
        runKey,
        placeId: place.placeId,
        address: fetched.address,
        checkedAt: new Date(fetched.checkedAt),
        outcome:
          fetched.outcome === 'page'
            ? comparison.kind === 'remove-address'
              ? 'not-evidence'
              : 'read'
            : fetched.outcome,
        why: fetched.why,
        status: fetched.status,
        sha256: fetched.sha256,
        // A page about something else is no evidence of the Place: nothing of it is kept.
        fragment:
          fetched.outcome === 'page' && comparison.kind !== 'remove-address' ? fragment : null,
        markupHours: rule,
        namesPlace: fetched.outcome === 'page' ? fetched.namesPlace : null,
        state: comparison.kind === 'evidence' ? 'open' : 'settled',
        recordId,
      };
      const saved = await this.parts.store.write(reading, tx);
      return { readingId: saved.readingId, recordId: saved.recordId };
    });
  }

  private async hoursHeld(placeId: string): Promise<AttributeValue> {
    return this.parts.unitOfWork.run(async (tx) => {
      const holding = await new SqlChangeStore(tx, this.parts.base).holding(
        placeId,
        'openingHours',
      );
      return holding?.value ?? null;
    });
  }

  private async tagsHeld(
    placeId: string,
    tx: Transaction,
  ): Promise<Readonly<Record<string, string>> | null> {
    const holding = await new SqlChangeStore(tx, this.parts.base).holding(placeId, 'tags');
    return (holding?.value ?? null) as Readonly<Record<string, string>> | null;
  }

  /** The newest record the check wrote of a Place in this unit of work: what its offer wrote. */
  private async lastRecordOfCheck(placeId: string, tx: Transaction): Promise<string | null> {
    const records = await new SqlChangeStore(tx, this.parts.base).records(placeId);
    for (let index = records.length - 1; index >= 0; index -= 1) {
      const record = records[index];
      if (record?.origin.kind === 'freshness-check' && record.origin.checkId === WEBSITE_CHECK_ID) {
        return record.recordId;
      }
    }
    return null;
  }
}
