/**
 * The wire form of a Route request and of its answer (ADR-0025, point 2).
 *
 * This is a shape of its own, apart from the planning problem: it says what a
 * person asked for, and the server turns it into the integer problem of
 * `planning.ts` using the city's data. It is the only planning shape that may
 * hold a coordinate — the start and the finish.
 */
import { z } from 'zod';

import { localeCodeSchema } from './locale.ts';
import { photoSchema } from './photos.ts';
import { geoPointSchema, placeKindRoleSchema } from './places.ts';
import { FIRST_OPTIONS, MAX_PARTY_MEMBERS } from './planning-rules.ts';
import {
  dealbreakerSchema,
  infeasibleReasonSchema,
  placeExperienceSchema,
  placeStatusSchema,
  plannedRouteSchema,
  planningProblemSchema,
  planningVersionsSchema,
  relaxationSchema,
  type PlanningErrorCode,
  travelModeSchema,
  type TravelMode,
} from './planning.ts';

/** The Travel Modes a request may ask for today (`RTE-1`: foot only until S4). */
export const offeredTravelModes: readonly TravelMode[] = ['foot'];

const identifierSchema = z.string().min(1).max(128);
const latitudeSchema = z.number().min(-90).max(90);
const longitudeSchema = z.number().min(-180).max(180);

/** The longest Outing a request may ask for: a day. A starting value. */
export const MAX_OUTING_SECONDS = 24 * 60 * 60;

/** Bounds of the cell a person's position is coarsened to (invariant 8 of §3.6). */
export const MIN_CELL_SIZE_METERS = 100;
export const MAX_CELL_SIZE_METERS = 150;

/**
 * A start or a finish.
 *
 * - `cell` — taken from the person's position and coarsened on the device: the
 *   centre of a cell of 100–150 m. Nothing finer may be sent.
 * - `point` — picked on the map by the person; it is Route data and is sent as
 *   picked.
 */
export const routeEndpointSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('cell'),
    centerLatitude: latitudeSchema,
    centerLongitude: longitudeSchema,
    sizeMeters: z.int().min(MIN_CELL_SIZE_METERS).max(MAX_CELL_SIZE_METERS),
  }),
  z.strictObject({
    kind: z.literal('point'),
    latitude: latitudeSchema,
    longitude: longitudeSchema,
  }),
]);
export type RouteEndpoint = z.infer<typeof routeEndpointSchema>;

export const interestAttitudes = ['like', 'dislike'] as const;
export const paces = ['relaxed', 'normal', 'brisk'] as const;

/** A member's Profile as a request carries it (`PRF-2…4`). */
export const requestMemberSchema = z.strictObject({
  memberId: identifierSchema,
  /** Themes that are not neutral. */
  interests: z
    .array(z.strictObject({ themeId: identifierSchema, attitude: z.enum(interestAttitudes) }))
    .refine(
      (items) => new Set(items.map((item) => item.themeId)).size === items.length,
      'A theme is marked once per member.',
    ),
  dealbreakers: z.array(dealbreakerSchema),
  pace: z.enum(paces),
});
export type RequestMember = z.infer<typeof requestMemberSchema>;

const TRAVEL_MODE_NOT_OFFERED: PlanningErrorCode = 'planning.travel-mode-not-offered';

/**
 * A Route request (`RTE-1`).
 *
 * `bicycle` and `car` are part of the type (`NFR-37`) and are refused here
 * with the stable code `planning.travel-mode-not-offered` until S4; see
 * {@link routeRequestErrorCode}.
 */
export const routeRequestSchema = z.strictObject({
  cityId: identifierSchema,
  travelMode: travelModeSchema.refine((mode) => offeredTravelModes.includes(mode), {
    error: 'This Travel Mode is not offered yet.',
    params: { planningErrorCode: TRAVEL_MODE_NOT_OFFERED },
  }),
  members: z.array(requestMemberSchema).min(1).max(MAX_PARTY_MEMBERS),
  start: routeEndpointSchema,
  finish: routeEndpointSchema,
  /** `now`, or an instant in whole seconds since the Unix epoch. */
  when: z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('now') }),
    z.strictObject({ kind: z.literal('at'), startAt: z.int().min(0) }),
  ]),
  durationSeconds: z.int().min(1).max(MAX_OUTING_SECONDS),
  goInside: z.boolean(),
  /** The familiar ↔ unusual setting: 0 is familiar, 100 is unusual. */
  unusualPercent: z.int().min(0).max(100),
  excludeUnknownHours: z.boolean(),
  pinnedPlaceIds: z.array(identifierSchema),
  /**
   * The kinds of Place the person asks for by name, for example memorial
   * plaques, which Routes otherwise leave out (`PLC-5`, `RTE-15`).
   */
  requestedKindIds: z
    .array(identifierSchema)
    .refine((items) => new Set(items).size === items.length, 'A kind is asked for once.'),
  /** `auto` leaves the Break to the length of the Outing; `requested` asks for one. */
  break: z.enum(['auto', 'requested']),
  /**
   * Which option to return (`RTE-8`). 0 asks for the first options of the
   * request — the numbers 0 to `FIRST_OPTIONS - 1` that exist; any other
   * number asks for that one option, and "another option" is the number after
   * the last one shown.
   */
  optionNumber: z.int().min(0),
});
export type RouteRequest = z.infer<typeof routeRequestSchema>;

/**
 * The stable code to answer with when {@link routeRequestSchema} refuses a
 * value: the code an issue names, or `planning.invalid-request`.
 */
export function routeRequestErrorCode(error: z.ZodError): PlanningErrorCode {
  for (const issue of error.issues) {
    if (issue.code !== 'custom') continue;
    const named: unknown = issue.params?.['planningErrorCode'];
    if (named === TRAVEL_MODE_NOT_OFFERED) return TRAVEL_MODE_NOT_OFFERED;
  }
  return 'planning.invalid-request';
}

// ── The answer ──────────────────────────────────────────────────────────────

/**
 * The walking line of one leg (`RTE-19`): positions in the order they are
 * walked, each `[longitude, latitude]` in degrees — the order of GeoJSON, in
 * which a map draws a line and in which the boundary of a city is written.
 *
 * The line follows the street network the travel times come from. It begins
 * where the leg begins and ends where it ends; a leg that goes nowhere is its
 * one position twice. Coordinates are allowed here, in the wire answer, and
 * never in the planning problem.
 */
export const walkingLineSchema = z
  .array(z.tuple([longitudeSchema, latitudeSchema]))
  .min(2)
  .max(20_000);
export type WalkingLine = z.infer<typeof walkingLineSchema>;

/**
 * A Place of an offered Route as a map and a list show it: what the stops of
 * the Routes name by identifier. `status` and `experience` are what the check
 * of `RTE-12` read when the Route was built.
 */
export const routePlaceSchema = z.strictObject({
  placeId: identifierSchema,
  kindId: identifierSchema,
  role: placeKindRoleSchema,
  experience: placeExperienceSchema,
  status: placeStatusSchema,
  location: geoPointSchema,
  names: z
    .array(z.strictObject({ locale: localeCodeSchema, name: z.string().min(1).max(512) }))
    .min(1),
  /**
   * Its photograph with its provenance (`KNW-17`, `NFR-19`), as the base held
   * it when the Route was offered or edited; absent for a Place with none,
   * and from a Route kept before photographs were.
   */
  photo: photoSchema.optional(),
});
export type RoutePlace = z.infer<typeof routePlaceSchema>;

/**
 * What a Route carries for its edits (`EDT-1…5`; ADR-0009, point 5, as
 * amended on 6 December 2026): enough of its planning problem that removing,
 * moving, pinning and replacing a Place are computed by the shared editing
 * code on the device and in the browser, with no network, and give the
 * answer the server gives.
 *
 * - `problem` is the planning problem of the Route reduced to what its edits
 *   need: the Party, the time, the budget and the settings of the request; as
 *   candidates the Place of every stop and the option of every Break of the
 *   Route, then a few spare Places close to its stops in kind and theme,
 *   each with its opening intervals, visit time, Access Rules (the flags and
 *   the experience) and theme scores; and the travel times among them and
 *   the start and the finish, complete over them — a pair the city's sparse
 *   matrix leaves out was searched for, so that any order of them can be
 *   timed (`null` stays only where no walk of the whole budget joins two of
 *   them). Its pinned Places are the pins of the Route (`EDT-3`). A Custom
 *   Place (`EDT-5`) is a candidate of its own here.
 * - `spares` is how a map and a list show each spare Place, in ascending
 *   order of identifier: a Place that is not a stop of the Route is not
 *   among the Places of its version.
 *
 * It holds a coordinate only in `spares`, as the Places of a version do; the
 * problem holds none.
 */
export const routeEditGroundSchema = z.strictObject({
  problem: planningProblemSchema,
  spares: z.array(routePlaceSchema),
});
export type RouteEditGround = z.infer<typeof routeEditGroundSchema>;

/**
 * A Route offered in answer to a request: the Route as the planner returned
 * it and the verifier accepted it, with the walking line of each of its legs
 * and what its edits are computed with. A version saved from it keeps the
 * last, so that it is edited on the device with no network.
 */
export const offeredRouteSchema = z
  .strictObject({
    route: plannedRouteSchema,
    /** One line per leg of the Route, in the order of its legs. */
    legLines: z.array(walkingLineSchema).min(1),
    /**
     * What edits of the Route are computed with. Every Route the server
     * offers carries it; an answer stored before it existed has none.
     */
    travel: routeEditGroundSchema.optional(),
  })
  .refine((offered) => offered.legLines.length === offered.route.legs.length, {
    path: ['legLines'],
    error: 'Every leg of the Route has its walking line.',
  });
export type OfferedRoute = z.infer<typeof offeredRouteSchema>;

/**
 * How a Route request is answered:
 *
 * - `options` — for option number 0, the first options that exist, numbered
 *   from 0 with no gap (`RTE-7`); for another number, that one option;
 * - `infeasible` — nothing fits, with the reason and the ways out (`RTE-10`);
 * - `no-further-option` — Routes exist, and none differs enough from the
 *   options with lower numbers. Option number 0 never answers this.
 */
export const routeRequestAnswerSchema = z.discriminatedUnion('outcome', [
  z.strictObject({
    outcome: z.literal('options'),
    routes: z
      .array(offeredRouteSchema)
      .min(1)
      .max(FIRST_OPTIONS)
      .refine(
        (routes) =>
          routes.every(
            (offered, index) =>
              index === 0 ||
              offered.route.optionNumber === (routes[index - 1]?.route.optionNumber ?? 0) + 1,
          ),
        'The options are in ascending order of their number, with no gap.',
      ),
  }),
  z.strictObject({
    outcome: z.literal('infeasible'),
    reason: infeasibleReasonSchema,
    /** The ways out, most useful first; empty when no single change helps. */
    relaxations: z.array(relaxationSchema),
  }),
  z.strictObject({ outcome: z.literal('no-further-option') }),
]);
export type RouteRequestAnswer = z.infer<typeof routeRequestAnswerSchema>;

/**
 * The answer to a Route request, with everything the Routes are a function of
 * besides the request itself, so that the same Route can be rebuilt (`RTE-8`,
 * `NFR-2`): the versions, and the instant "now" was read as.
 */
export const routeResponseSchema = z.strictObject({
  /** The request as the server stored it with the Routes it offered (§3.4). */
  requestId: z.uuid(),
  versions: planningVersionsSchema,
  /** When the Party leaves the start, in whole seconds since the Unix epoch. */
  startAt: z.int().min(0),
  /**
   * When the status and the hours of the Places were re-checked, in whole
   * seconds since the Unix epoch (`RTE-12`).
   */
  checkedAt: z.int().min(0),
  answer: routeRequestAnswerSchema,
  /**
   * The Places the offered Routes name, in ascending order of identifier: the
   * Place of every stop, and the Place every Break is taken at.
   */
  places: z.array(routePlaceSchema),
  /**
   * Where each Break of the offered Routes is taken: a stop of the type
   * `break` names its option by `breakId`, and this says which of `places`
   * that is. In ascending order of `breakId`.
   */
  breaks: z.array(z.strictObject({ breakId: identifierSchema, placeId: identifierSchema })),
});
export type RouteResponse = z.infer<typeof routeResponseSchema>;
