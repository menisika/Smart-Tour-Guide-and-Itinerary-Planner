import { distanceMeters } from './geometry.ts';
import { triggerRadiusMeters } from './scenes.ts';
import {
  type Draft,
  draftOf,
  findPlace,
  type Listening,
  stepOf,
  type TriggerPlace,
  type TriggerState,
  type TriggerStep,
  type VisitMethod,
} from './state.ts';

/** The time of a Visit leaves the device rounded to this, in milliseconds (`OUT-8`). */
export const VISIT_ROUNDING_MS = 300_000;

/** A time rounded to the nearest five minutes. */
export function roundedToFiveMinutes(atMs: number): number {
  return Math.round(atMs / VISIT_ROUNDING_MS) * VISIT_ROUNDING_MS;
}

/**
 * The Visit rule, first branch: the stay after a trigger that is enough — the
 * smaller of a minute and 30 % of the visit the Route plans at the Place.
 */
export function stayNeededMs(draft: Draft, place: TriggerPlace): number {
  const { rules } = draft.state;
  const share = Math.max(0, place.plannedVisitSeconds) * 10 * rules.visitStayPercent;
  return Math.min(rules.visitStayMs, share);
}

/** The share of its Story heard at a Place, in whole per cent, at most 100. */
function heardPercent(listening: Listening | undefined): number {
  if (listening === undefined || listening.durationMs <= 0) return 0;
  return Math.min(100, Math.floor((listening.heardMs * 100) / listening.durationMs));
}

/**
 * Records a Visit at a Place, once per Outing. The event carries what the
 * server may receive and nothing else: never a position (`OUT-8`).
 */
export function recordVisit(
  draft: Draft,
  placeId: string,
  method: VisitMethod,
  atMs: number,
): void {
  if (draft.visited.includes(placeId)) return;
  draft.visited.push(placeId);
  draft.events.push({
    type: 'visit',
    placeId,
    roundedAtMs: roundedToFiveMinutes(atMs),
    method,
    heardPercent: heardPercent(draft.listening.find((item) => item.placeId === placeId)),
  });
}

/**
 * The Visit rule, first branch, for a scene the Party is present at: every
 * Place of it where the stay since the arrival is long enough has a Visit.
 */
export function visitsByStay(draft: Draft, sceneIndex: number, atMs: number): void {
  const arrivedAtMs = draft.progress[sceneIndex]?.arrivedAtMs ?? null;
  const scene = draft.state.scenes[sceneIndex];
  if (arrivedAtMs === null || scene === undefined) return;

  const stayMs = atMs - arrivedAtMs;
  for (const place of scene.places) {
    if (stayMs >= stayNeededMs(draft, place)) recordVisit(draft, place.placeId, 'stay', atMs);
  }
}

/** What the player reports of a Story: how much more of it was heard since the last report. */
export interface StoryHeardReport {
  readonly placeId: string;
  /** Heard since the last report, in milliseconds of the Story. */
  readonly heardMs: number;
  /** The length of the Story. */
  readonly durationMs: number;
  /** When it was heard. */
  readonly atMs: number;
}

/**
 * The Visit rule, second branch: a Place whose Story was heard at least half
 * within two radii of it has a Visit. What is heard elsewhere counts towards
 * the share the Visit reports, not towards the rule.
 */
export function storyHeard(state: TriggerState, report: StoryHeardReport): TriggerStep {
  const found = findPlace(state, report.placeId);
  if (
    found === null ||
    !Number.isFinite(report.heardMs) ||
    report.heardMs <= 0 ||
    !Number.isFinite(report.durationMs)
  ) {
    return { state, events: [] };
  }

  const draft = draftOf(state);
  const { rules, lastFix } = state;
  const near =
    lastFix !== null &&
    distanceMeters(found.place, lastFix) <=
      triggerRadiusMeters(rules, found.place, lastFix.accuracyMeters) * rules.visitHeardRadii;

  const index = draft.listening.findIndex((item) => item.placeId === report.placeId);
  const before = draft.listening[index] ?? {
    placeId: report.placeId,
    durationMs: 0,
    heardMs: 0,
    heardNearMs: 0,
  };
  const after: Listening = {
    placeId: report.placeId,
    durationMs: Math.max(0, report.durationMs),
    heardMs: before.heardMs + report.heardMs,
    heardNearMs: before.heardNearMs + (near ? report.heardMs : 0),
  };
  if (index === -1) draft.listening.push(after);
  else draft.listening[index] = after;

  if (
    after.durationMs > 0 &&
    after.heardNearMs * 100 >= after.durationMs * rules.visitHeardPercent
  ) {
    recordVisit(draft, report.placeId, 'story', report.atMs);
  }
  return stepOf(draft);
}

/** The Visit rule, third branch: the person marked the Place visited by hand. */
export function markVisited(state: TriggerState, placeId: string, atMs: number): TriggerStep {
  if (findPlace(state, placeId) === null || state.visited.includes(placeId)) {
    return { state, events: [] };
  }
  const draft = draftOf(state);
  recordVisit(draft, placeId, 'manual', atMs);
  return stepOf(draft);
}
