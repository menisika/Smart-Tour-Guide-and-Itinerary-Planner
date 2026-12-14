/**
 * Editing a Route by hand (`EDT-1…5`, `EDT-8`; ADR-0009, point 5, as amended
 * on 6 December 2026; ADR-0017, point 4): the operations a person makes, the
 * one-line summary of a change that the history of a Route shows, and what
 * the server answers for the edits it computes.
 *
 * Where an edit is computed is the owner's decision of 6 December 2026:
 *
 * - removing a stop, moving one, pinning and unpinning a Place and replacing
 *   one with a similar Place are computed by the shared editing code over
 *   what the version carries (`routeEditGroundSchema`), on the device and in
 *   the browser, with no network; the server replays the same operation from
 *   the journal with the same code;
 * - adding a Place chosen on the map, adding a Custom Place and rebuilding
 *   the Route around its pinned Places need the city's data and are asked of
 *   the server; it keeps what it computed under an identifier of its own, and
 *   the entry of the journal adopts it by that identifier, so that the point
 *   of a Custom Place never travels in the journal.
 *
 * Every quantity is an integer here; a coordinate appears only in what the
 * endpoint of the server-computed edits takes and answers, never in an
 * operation the journal carries.
 */
import { z } from 'zod';

import { localeCodeSchema } from './locale.ts';
import { geoPointSchema } from './places.ts';
import { candidateNode, FINISH_NODE, START_NODE } from './planning-rules.ts';
import {
  infeasibleReasonSchema,
  type PlannedRoute,
  plannedRouteSchema,
  type PlanningCandidate,
  type PlanningProblem,
  planningVersionsSchema,
  relaxationSchema,
  type RouteViolation,
  routeViolationSchema,
} from './planning.ts';
import {
  routeEditGroundSchema,
  routePlaceSchema,
  routeRequestSchema,
  walkingLineSchema,
  type RoutePlace,
  type WalkingLine,
} from './planning-wire.ts';

const identifierSchema = z.string().min(1).max(128);

/** A place in the order of the stops, from 0. */
const indexSchema = z.int().min(0);

// ── A stop, named ───────────────────────────────────────────────────────────

/**
 * A stop of a Route, named the way the stop names itself: a Place by its
 * identifier, a Break by the identifier of its option. A Route holds a
 * candidate at most once, so the name is the stop.
 */
export const stopRefSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('place'), placeId: identifierSchema }),
  z.strictObject({ type: z.literal('break'), breakId: identifierSchema }),
]);
export type StopRef = z.infer<typeof stopRefSchema>;

/** The stop a stop or a reference to it names, as one string: `place:<id>`, `break:<id>`. */
export function stopKey(
  stop:
    | { readonly type: 'place'; readonly placeId: string }
    | { readonly type: 'break'; readonly breakId: string },
): string {
  return stop.type === 'place' ? `place:${stop.placeId}` : `break:${stop.breakId}`;
}

/** The reference to a stop of a Route. */
export function stopRefOf(
  stop:
    | { readonly type: 'place'; readonly placeId: string }
    | { readonly type: 'break'; readonly breakId: string },
): StopRef {
  return stop.type === 'place'
    ? { type: 'place', placeId: stop.placeId }
    : { type: 'break', breakId: stop.breakId };
}

// ── The operations ──────────────────────────────────────────────────────────

/**
 * An edit computed on the device and in the browser, with no network, over
 * what the version carries — and replayed by the server from the journal
 * with the same code:
 *
 * - `remove` — the stop leaves the Route; a pinned Place loses its pin with it
 *   (`EDT-1`);
 * - `move` — the stop takes the place `toIndex` among the stops (`EDT-1`);
 * - `pin`, `unpin` — a Place of the Route is pinned, or no longer
 *   (`EDT-3`): rebuilding keeps every pinned Place;
 * - `replace` — a Place of the Route gives its place to a spare Place that is
 *   similar and keeps the Route feasible (`EDT-4`).
 */
export const localEditSchema = z.discriminatedUnion('op', [
  z.strictObject({ op: z.literal('remove'), stop: stopRefSchema }),
  z.strictObject({ op: z.literal('move'), stop: stopRefSchema, toIndex: indexSchema }),
  z.strictObject({ op: z.literal('pin'), placeId: identifierSchema }),
  z.strictObject({ op: z.literal('unpin'), placeId: identifierSchema }),
  z.strictObject({
    op: z.literal('replace'),
    placeId: identifierSchema,
    withPlaceId: identifierSchema,
  }),
]);
export type LocalEdit = z.infer<typeof localEditSchema>;

/** The edits computed on the device. */
export const localEditOps = ['remove', 'move', 'pin', 'unpin', 'replace'] as const;

/** The shortest and the longest visit a person may give a Custom Place, in seconds. */
export const MIN_CUSTOM_PLACE_VISIT_SECONDS = 5 * 60;
export const MAX_CUSTOM_PLACE_VISIT_SECONDS = 4 * 60 * 60;
/** The longest name of a Custom Place. A starting value. */
export const MAX_CUSTOM_PLACE_NAME_LENGTH = 100;

/**
 * An edit the server computes, because it needs the data of the city:
 *
 * - `add` — a Place of the city, chosen on the map, takes the place `atIndex`
 *   among the stops (`EDT-1`, `EDT-2`);
 * - `custom` — a Custom Place (`EDT-5`): a point the person picked, with a
 *   name and a visit time the person can change, no Access Rules and no
 *   Story, takes the place `atIndex`. The point is Route data, sent as picked
 *   to this endpoint, and nowhere else;
 * - `rebuild` — the Route is planned again with every pinned Place mandatory
 *   (`EDT-3`).
 */
export const serverEditSchema = z.discriminatedUnion('op', [
  z.strictObject({ op: z.literal('add'), placeId: identifierSchema, atIndex: indexSchema }),
  z.strictObject({
    op: z.literal('custom'),
    name: z
      .string()
      .min(1)
      .max(MAX_CUSTOM_PLACE_NAME_LENGTH)
      .refine(
        (name) => name.trim() === name && !/\p{Cc}/u.test(name),
        'A name is one line that neither begins nor ends with a space.',
      ),
    /** The language the person wrote the name in. */
    locale: localeCodeSchema,
    point: geoPointSchema,
    visitSeconds: z.int().min(MIN_CUSTOM_PLACE_VISIT_SECONDS).max(MAX_CUSTOM_PLACE_VISIT_SECONDS),
    atIndex: indexSchema,
  }),
  z.strictObject({ op: z.literal('rebuild') }),
]);
export type ServerEdit = z.infer<typeof serverEditSchema>;

/**
 * What the endpoint of the server-computed edits is asked for: one of its own
 * edits, or — for a version saved before versions carried what edits are
 * computed with — any edit, which the server then computes over what it
 * fills in (S1.2-02).
 */
export const routeEditSchema = z.discriminatedUnion('op', [
  ...localEditSchema.options,
  ...serverEditSchema.options,
]);
export type RouteEdit = z.infer<typeof routeEditSchema>;

/** The kind a Custom Place has as a candidate of a problem and as a Place of a version. */
export const CUSTOM_PLACE_KIND = 'custom-place';
/** What the identifier of a Custom Place begins with. */
export const CUSTOM_PLACE_PREFIX = 'custom:';

/** Whether a Place identifier names a Custom Place. */
export function isCustomPlace(placeId: string): boolean {
  return placeId.startsWith(CUSTOM_PLACE_PREFIX);
}

// ── The summary of a change ─────────────────────────────────────────────────

/**
 * What a version changed in the one it was made from, in one line of the
 * history of the Route (`EDT-8`): "removed: X". It names Places and positions
 * only; the client writes it in the person's words and language, with the
 * names of the Places, which the version holds — a Place the Route no longer
 * stops at among its spare Places.
 */
export const routeChangeSchema = z.discriminatedUnion('change', [
  z.strictObject({ change: z.literal('removed'), stop: stopRefSchema }),
  z.strictObject({ change: z.literal('moved'), stop: stopRefSchema, toIndex: indexSchema }),
  z.strictObject({ change: z.literal('pinned'), placeId: identifierSchema }),
  z.strictObject({ change: z.literal('unpinned'), placeId: identifierSchema }),
  z.strictObject({
    change: z.literal('replaced'),
    placeId: identifierSchema,
    withPlaceId: identifierSchema,
  }),
  z.strictObject({ change: z.literal('added'), placeId: identifierSchema, atIndex: indexSchema }),
  z.strictObject({
    change: z.literal('custom-added'),
    placeId: identifierSchema,
    atIndex: indexSchema,
  }),
  z.strictObject({ change: z.literal('rebuilt') }),
]);
export type RouteChange = z.infer<typeof routeChangeSchema>;

/** The summary of the change an edit makes. */
export function changeOfEdit(edit: LocalEdit): RouteChange {
  switch (edit.op) {
    case 'remove':
      return { change: 'removed', stop: edit.stop };
    case 'move':
      return { change: 'moved', stop: edit.stop, toIndex: edit.toIndex };
    case 'pin':
      return { change: 'pinned', placeId: edit.placeId };
    case 'unpin':
      return { change: 'unpinned', placeId: edit.placeId };
    case 'replace':
      return { change: 'replaced', placeId: edit.placeId, withPlaceId: edit.withPlaceId };
  }
}

// ── An edited Route ─────────────────────────────────────────────────────────

/**
 * A Route as an edit leaves it: what a new version holds besides its
 * identifiers, its time and what it keeps of the version it was made from.
 *
 * - `route` is re-timed, and marked "edited by hand" where a person changed
 *   what it is made of (`EDT-1`);
 * - `legLines` keeps the walking line of every leg the edit left as it was;
 *   a leg the edit made has none until the server draws it, and a map draws
 *   it straight (ADR-0009, point 5);
 * - `violations` is what the verifier found, each with its size (`EDT-1`);
 * - `places` and `breaks` are those of the stops, and `travel` what the next
 *   edit is computed with, its spare Places included;
 * - `versions` is what an edit that moved the Route onto another version of
 *   the city was computed with — a rebuild plans on the published version
 *   (S1.3-07) — and is left out by every edit that stays on the version of
 *   its parent.
 */
export const routeEditedSchema = z
  .strictObject({
    route: plannedRouteSchema,
    legLines: z.array(walkingLineSchema.nullable()).min(1),
    violations: z.array(routeViolationSchema),
    places: z.array(routePlaceSchema),
    breaks: z.array(z.strictObject({ breakId: identifierSchema, placeId: identifierSchema })),
    travel: routeEditGroundSchema,
    change: routeChangeSchema,
    versions: planningVersionsSchema.optional(),
  })
  .refine((edited) => edited.legLines.length === edited.route.legs.length, {
    path: ['legLines'],
    error: 'Every leg of the Route has its place in the list of lines.',
  })
  .refine((edited) => edited.route.origin === 'edited' || edited.violations.length === 0, {
    path: ['violations'],
    error: 'A Route the planner made breaks nothing (`RTE-6`).',
  });
export type RouteEdited = z.infer<typeof routeEditedSchema>;

/**
 * The version an edit the server computes is based on, as the device holds
 * it: the device may have made it with no network, so the server is not
 * asked to know it. Its walking lines stay on the device.
 */
export const routeEditBaseSchema = z.strictObject({
  versionId: z.uuid(),
  /** The stored Route request the version's parameters come from. */
  requestId: z.uuid(),
  request: routeRequestSchema,
  versions: planningVersionsSchema,
  route: plannedRouteSchema,
  places: z.array(routePlaceSchema),
  breaks: z.array(z.strictObject({ breakId: identifierSchema, placeId: identifierSchema })),
  /** What edits are computed with; a version saved before it existed has none, and the server fills it in. */
  travel: routeEditGroundSchema.optional(),
});
export type RouteEditBase = z.infer<typeof routeEditBaseSchema>;

/** What `POST /api/routes/edits` takes. */
export const routeEditRequestSchema = z.strictObject({
  base: routeEditBaseSchema,
  edit: routeEditSchema,
});
export type RouteEditRequest = z.infer<typeof routeEditRequestSchema>;

/**
 * How the server answers an edit it computes:
 *
 * - `edited` — the Route as the edit leaves it, kept under `editId`, which
 *   the entry that makes it a version names; nothing is kept for the person
 *   until that entry arrives;
 * - `infeasible` — rebuilding around the pinned Places has no Route, for the
 *   reason given and with what to relax (`RTE-10`). Nothing is kept.
 */
export const routeEditAnswerSchema = z.discriminatedUnion('outcome', [
  z.strictObject({ outcome: z.literal('edited'), editId: z.uuid(), edited: routeEditedSchema }),
  z.strictObject({
    outcome: z.literal('infeasible'),
    reason: infeasibleReasonSchema,
    relaxations: z.array(relaxationSchema),
  }),
]);
export type RouteEditAnswer = z.infer<typeof routeEditAnswerSchema>;

// ── What an edit entry states ───────────────────────────────────────────────

/**
 * An edit as the journal carries it: one computed on the device, or the
 * adoption of one the server computed, by its identifier.
 */
export const entryEditSchema = z.discriminatedUnion('op', [
  ...localEditSchema.options,
  z.strictObject({ op: z.literal('adopt'), editId: z.uuid() }),
]);
export type EntryEdit = z.infer<typeof entryEditSchema>;

/**
 * What the device found the edit to give: its stops in order and when it
 * reaches the finish. The server replays the edit and refuses the entry when
 * it reaches another Route.
 */
export const editResultSchema = z.strictObject({
  stops: z.array(stopRefSchema),
  finishAt: z.int().min(0),
});
export type EditResult = z.infer<typeof editResultSchema>;

/** What an edited Route states of itself for the server to compare. */
export function editResultOf(route: {
  readonly stops: readonly (
    | { readonly type: 'place'; readonly placeId: string }
    | { readonly type: 'break'; readonly breakId: string }
  )[];
  readonly finishAt: number;
}): EditResult {
  return { stops: route.stops.map(stopRefOf), finishAt: route.finishAt };
}

/** Whether two results are the same Route. */
export function sameEditResult(a: EditResult, b: EditResult): boolean {
  return (
    a.finishAt === b.finishAt &&
    a.stops.length === b.stops.length &&
    a.stops.every((stop, index) => {
      const other = b.stops[index];
      return other !== undefined && stopKey(stop) === stopKey(other);
    })
  );
}

// ── What a version carries for its edits ───────────────────────────────────

/** The identifier of a candidate of a problem. */
function idOfCandidate(candidate: PlanningCandidate): string {
  return candidate.type === 'place' ? `place:${candidate.placeId}` : `break:${candidate.breakId}`;
}

/**
 * A problem reduced to some of its candidates, in the order given — the
 * stops of a Route and its spare Places —, with the travel times among them,
 * the start and the finish taken from its matrix as they are. Its pinned
 * Places are those of `pinnedPlaceIds` that remain candidates. A candidate
 * the problem does not hold is left out.
 */
export function reducedProblem(
  problem: PlanningProblem,
  keep: readonly StopRef[],
  pinnedPlaceIds: readonly string[] = problem.pinnedPlaceIds,
): PlanningProblem {
  const indexOf = new Map(
    problem.candidates.map((candidate, index) => [idOfCandidate(candidate), index]),
  );
  const kept: number[] = [];
  const seen = new Set<string>();
  for (const ref of keep) {
    const key = stopKey(ref);
    const index = indexOf.get(key);
    if (index === undefined || seen.has(key)) continue;
    seen.add(key);
    kept.push(index);
  }
  // The start, the finish, then the candidates kept: rows of the matrix by their old number.
  const rows = [START_NODE, FINISH_NODE, ...kept.map(candidateNode)];
  const candidates = kept.flatMap((index) => {
    const candidate = problem.candidates[index];
    return candidate === undefined ? [] : [candidate];
  });
  const placeIds = new Set(
    candidates.flatMap((candidate) => (candidate.type === 'place' ? [candidate.placeId] : [])),
  );

  return {
    ...problem,
    pinnedPlaceIds: pinnedPlaceIds.filter((placeId) => placeIds.has(placeId)),
    candidates,
    travel: {
      avoidsStairs: problem.travel.avoidsStairs,
      seconds: rows.map((from) => rows.map((to) => problem.travel.seconds[from]?.[to] ?? null)),
    },
  };
}

// ── What a version keeps of its Places and its lines ───────────────────────

type AnyStop =
  | { readonly type: 'place'; readonly placeId: string }
  | { readonly type: 'break'; readonly breakId: string };

function compareIds(a: string, b: string): number {
  if (a < b) return -1;
  return a > b ? 1 : 0;
}

/**
 * Splits the Places an edited Route knows into those of its stops — the Place
 * of every stop and the Place every Break is taken at, as the Places of a
 * version — and the spare ones: every other Place candidate of its problem.
 * A Place the Route stopped at before and does not now is a spare Place,
 * so that the history still names it and it can come back. Both lists are in
 * ascending order of identifier.
 */
export function placesOfEditedRoute(
  stops: readonly AnyStop[],
  candidatePlaceIds: readonly string[],
  known: readonly RoutePlace[],
  breakPlaces: ReadonlyMap<string, string>,
): {
  readonly places: RoutePlace[];
  readonly breaks: { breakId: string; placeId: string }[];
  readonly spares: RoutePlace[];
} {
  const byId = new Map(known.map((place) => [place.placeId, place]));
  const onRoute = new Set<string>();
  const breaks: { breakId: string; placeId: string }[] = [];
  for (const stop of stops) {
    if (stop.type === 'place') {
      onRoute.add(stop.placeId);
      continue;
    }
    const placeId = breakPlaces.get(stop.breakId);
    if (placeId === undefined) continue;
    onRoute.add(placeId);
    breaks.push({ breakId: stop.breakId, placeId });
  }
  const pick = (ids: Iterable<string>): RoutePlace[] =>
    [...new Set(ids)].sort(compareIds).flatMap((placeId) => {
      const place = byId.get(placeId);
      return place === undefined ? [] : [place];
    });

  return {
    places: pick(onRoute),
    breaks: breaks.sort((a, b) => compareIds(a.breakId, b.breakId)),
    spares: pick(candidatePlaceIds.filter((placeId) => !onRoute.has(placeId))),
  };
}

const START = 'start';
const FINISH = 'finish';

/** The two ends of every leg of a Route, in the order of its legs. */
function legEnds(stops: readonly AnyStop[]): string[] {
  return [START, ...stops.map(stopKey), FINISH];
}

/**
 * The walking lines of an edited Route: the line its parent had for a leg
 * between the same two points, and none for a leg the edit made — a map
 * draws that one straight until the server draws it (ADR-0009, point 5).
 */
export function carriedLegLines(
  parentStops: readonly AnyStop[],
  parentLines: readonly (WalkingLine | null)[],
  stops: readonly AnyStop[],
): (WalkingLine | null)[] {
  const before = legEnds(parentStops);
  const lines = new Map<string, WalkingLine>();
  for (let leg = 0; leg + 1 < before.length; leg += 1) {
    const line = parentLines[leg];
    if (line !== null && line !== undefined) lines.set(`${before[leg]} ${before[leg + 1]}`, line);
  }
  const after = legEnds(stops);
  const carried: (WalkingLine | null)[] = [];
  for (let leg = 0; leg + 1 < after.length; leg += 1) {
    carried.push(lines.get(`${after[leg]} ${after[leg + 1]}`) ?? null);
  }
  return carried;
}

/**
 * The Route of an edit as a version holds it (`routeEditedSchema`), the same
 * on the device and on the server: the Places of its stops and the Place of
 * each Break, the spare Places — every other Place candidate of its problem,
 * among them a Place the Route no longer stops at —, and what the next edit
 * is computed with.
 *
 * `known` are every Place the version and its ground know of, as shown;
 * `knownBreaks` where each Break option of the version is taken.
 */
export function editedRouteOf(input: {
  readonly route: PlannedRoute;
  readonly legLines: readonly (WalkingLine | null)[];
  readonly violations: readonly RouteViolation[];
  readonly problem: PlanningProblem;
  readonly known: readonly RoutePlace[];
  readonly knownBreaks?: readonly { readonly breakId: string; readonly placeId: string }[];
  readonly change: RouteChange;
}): RouteEdited {
  const { route, problem } = input;
  const breakPlaces = new Map(
    (input.knownBreaks ?? []).map(({ breakId, placeId }) => [breakId, placeId]),
  );
  const placeIds: string[] = [];
  for (const candidate of problem.candidates) {
    if (candidate.type === 'place') placeIds.push(candidate.placeId);
    else if (candidate.placeId !== undefined) breakPlaces.set(candidate.breakId, candidate.placeId);
  }
  const split = placesOfEditedRoute(route.stops, placeIds, input.known, breakPlaces);
  return {
    route,
    legLines: [...input.legLines],
    violations: [...input.violations],
    places: split.places,
    breaks: split.breaks,
    travel: { problem, spares: split.spares },
    change: input.change,
  };
}

// ── Error codes ─────────────────────────────────────────────────────────────

/** The codes the editing of a Route answers with, on its endpoint and from the journal. */
export const routeEditErrorCodes = [
  /**
   * The edit does not apply to the version: a stop it names is not on the
   * Route, a place beyond the end of the stops, a Place to replace with that
   * is no spare Place of the version, a pin of a Place that is no stop, a
   * Place of the city that is no stop of a Route by its kind.
   */
  'planning.route-edit-invalid',
  /**
   * The edit an entry adopts was not computed by the server, or was computed
   * on another version than the one the entry names as its parent.
   */
  'planning.route-edit-unknown',
  /**
   * Replayed by the server, the edit gives another Route than the device
   * found: the device and the server do not compute the same.
   */
  'planning.route-edit-mismatch',
] as const;
export type RouteEditErrorCode = (typeof routeEditErrorCodes)[number];
