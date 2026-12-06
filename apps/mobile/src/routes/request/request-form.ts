import {
  MAX_OUTING_SECONDS,
  type Dealbreaker,
  type Relaxation,
  type RequestMember,
  type RouteEndpoint,
  type RouteRequest,
  type TravelMode,
} from '@promenade/contracts';

import type { MapPosition } from '../../map';
import { coarsenToCell } from './cell';
import { SECONDS_PER_MINUTE } from './city-clock';

/**
 * What a person has stated on the request screen (`RTE-1`), and how it
 * becomes the request the API is sent. Everything here is a pure function of
 * its arguments: the screen holds the form, and these say what follows.
 */

/** Where the Outing is: around the person, or in a city or one of its areas. */
export type Where =
  | { readonly kind: 'near-me' }
  | { readonly kind: 'city'; readonly cityId: string }
  | { readonly kind: 'area'; readonly cityId: string; readonly areaId: string };

/**
 * Where the Route starts:
 *
 * - `position` — at the person's position, which is coarsened to a cell
 *   before it is sent;
 * - `picked` — at a point the person picked on the map, sent as picked;
 * - `unset` — not said yet: the person is asked to pick a point.
 */
export type StartChoice =
  | { readonly kind: 'position' }
  | { readonly kind: 'picked'; readonly position: MapPosition }
  | { readonly kind: 'unset' };

/** Where the Route ends: where it starts, at the person's position, or at a picked point. */
export type FinishChoice =
  | { readonly kind: 'same' }
  | { readonly kind: 'position' }
  | { readonly kind: 'picked'; readonly position: MapPosition };

export type When =
  | { readonly kind: 'now' }
  /** An instant, in whole seconds since the Unix epoch. */
  | { readonly kind: 'at'; readonly startAt: number };

export interface RequestForm {
  readonly where: Where;
  readonly start: StartChoice;
  readonly finish: FinishChoice;
  readonly when: When;
  readonly durationSeconds: number;
  readonly goInside: boolean;
  /** The familiar ↔ unusual setting: 0 is familiar, 100 is unusual. */
  readonly unusualPercent: number;
  readonly travelMode: TravelMode;
  readonly excludeUnknownHours: boolean;
  readonly break: RouteRequest['break'];
  readonly pinnedPlaceIds: readonly string[];
  /**
   * Dealbreakers of the Profile lifted for this request only, by a relaxation
   * the person tapped. The Profile itself is not changed.
   */
  readonly liftedDealbreakers: readonly Dealbreaker[];
}

/** The time is stepped by a quarter of an hour, as the approved screen says. */
export const DURATION_STEP_SECONDS = 15 * SECONDS_PER_MINUTE;
export const SHORTEST_OUTING_SECONDS = DURATION_STEP_SECONDS;

/** The three positions of the familiar ↔ unusual setting, in the order they are shown. */
export const unusualSettings = [0, 50, 100] as const;

/** The request a person sees first: around them, now, three hours, as the approved screen is drawn. */
export const firstForm: RequestForm = {
  where: { kind: 'near-me' },
  start: { kind: 'position' },
  finish: { kind: 'same' },
  when: { kind: 'now' },
  durationSeconds: 3 * 60 * SECONDS_PER_MINUTE,
  goInside: false,
  unusualPercent: 50,
  travelMode: 'foot',
  excludeUnknownHours: false,
  break: 'auto',
  pinnedPlaceIds: [],
  liftedDealbreakers: [],
};

/** The length of the Outing, moved by a number of steps and kept between the shortest and a day. */
export function steppedDuration(durationSeconds: number, steps: number): number {
  return Math.min(
    MAX_OUTING_SECONDS,
    Math.max(SHORTEST_OUTING_SECONDS, durationSeconds + steps * DURATION_STEP_SECONDS),
  );
}

/**
 * The form after the person chose where the Outing is. "Near me" starts at
 * the person's position; a city or an area starts at a point picked in it,
 * and keeps a point that was already picked.
 */
export function withWhere(form: RequestForm, where: Where): RequestForm {
  if (where.kind === 'near-me') {
    return {
      ...form,
      where,
      start: form.start.kind === 'picked' ? form.start : { kind: 'position' },
    };
  }
  return { ...form, where, start: form.start.kind === 'picked' ? form.start : { kind: 'unset' } };
}

/** The form with the person's position unusable: an end that was to be taken from it is to be picked. */
export function withoutPosition(form: RequestForm): RequestForm {
  return {
    ...form,
    start: form.start.kind === 'position' ? { kind: 'unset' } : form.start,
    finish: form.finish.kind === 'position' ? { kind: 'same' } : form.finish,
  };
}

/**
 * Whether going inside is ruled out for the request by the person's Profile:
 * a member holds the Dealbreaker "No going inside", and the form has not
 * lifted it. The planner then leaves out every Place that needs going inside
 * (`dealbreakerFlags` of `contracts`), so the form's own setting has nothing
 * left to allow: the switch stands off and says why, and the request asks for
 * no going inside.
 */
export function insideHeld(form: RequestForm, member: RequestMember): boolean {
  return (
    member.dealbreakers.includes('no-inside') && !form.liftedDealbreakers.includes('no-inside')
  );
}

/** Why a form cannot be sent yet. */
export type Missing =
  /** No start is said: the person picks a point on the map. */
  | 'start'
  /** An end is to be taken from the person's position, and the position is not known. */
  | 'position';

export interface RequestContext {
  /** The city the request is for. */
  readonly cityId: string;
  /** The person as a member of the Party: the mapping of the Profile (S1.1-09, the lane of the Profile). */
  readonly member: RequestMember;
  /**
   * The person's position, as the device knows it. It goes no further than
   * this function: what is built holds the centre of its cell and nothing
   * else of it.
   */
  readonly position: MapPosition | null;
  /** 0 for the first options; the number after the last one shown for "another option". */
  readonly optionNumber: number;
}

function picked([longitude, latitude]: MapPosition): RouteEndpoint {
  return { kind: 'point', latitude, longitude };
}

/**
 * The request the API is sent for a form (`routeRequestSchema`), or what is
 * missing.
 *
 * This is the one place a position of the device becomes part of a request,
 * and it does so only as the centre of its cell (invariant 8 of specification
 * §3.6): a start or a finish taken from the position is `coarsenToCell` of it;
 * a point the person picked on the map is Route data and is sent as picked.
 */
export function buildRouteRequest(
  form: RequestForm,
  context: RequestContext,
):
  | { readonly ok: true; readonly request: RouteRequest }
  | { readonly ok: false; readonly missing: Missing } {
  if (form.start.kind === 'unset') return { ok: false, missing: 'start' };

  // What an end taken from the position is sent as; `null` while the position is not known.
  const cell = context.position === null ? null : coarsenToCell(context.position);
  const start = form.start.kind === 'picked' ? picked(form.start.position) : cell;
  const finish =
    form.finish.kind === 'same'
      ? start
      : form.finish.kind === 'picked'
        ? picked(form.finish.position)
        : cell;
  if (start === null || finish === null) return { ok: false, missing: 'position' };

  const { member } = context;
  return {
    ok: true,
    request: {
      cityId: context.cityId,
      travelMode: form.travelMode,
      members: [
        {
          ...member,
          dealbreakers: member.dealbreakers.filter(
            (dealbreaker) => !form.liftedDealbreakers.includes(dealbreaker),
          ),
        },
      ],
      start,
      finish,
      when: form.when,
      durationSeconds: form.durationSeconds,
      goInside: form.goInside && !insideHeld(form, member),
      unusualPercent: form.unusualPercent,
      excludeUnknownHours: form.excludeUnknownHours,
      pinnedPlaceIds: [...form.pinnedPlaceIds],
      requestedKindIds: [],
      break: form.break,
      optionNumber: context.optionNumber,
    },
  };
}

/**
 * How long the Outing is once more time is added for an infeasible answer
 * (`RTE-10`): the budget and what the planner asked for, rounded up to the
 * step of the form and held to a day. The button, its note and the request
 * all say this one number.
 */
export function relaxedDuration(durationSeconds: number, addSeconds: number): number {
  const stepped =
    Math.ceil((durationSeconds + addSeconds) / DURATION_STEP_SECONDS) * DURATION_STEP_SECONDS;
  return Math.min(MAX_OUTING_SECONDS, stepped);
}

/**
 * The form after one relaxation of an infeasible answer was tapped (`RTE-10`):
 * the one change the planner named, and nothing else.
 *
 * `answeredStartAt` is when the Party would have left in the answer that
 * offered the relaxation — "now" as the server read it, for a request for
 * now — so that "start an hour later" is an hour after that.
 */
export function relaxed(
  form: RequestForm,
  relaxation: Relaxation,
  answeredStartAt: number,
): RequestForm {
  switch (relaxation.relax) {
    case 'time-budget':
      return {
        ...form,
        durationSeconds: relaxedDuration(form.durationSeconds, relaxation.addSeconds),
      };
    case 'start-time':
      return {
        ...form,
        when: { kind: 'at', startAt: Math.max(0, answeredStartAt + relaxation.shiftSeconds) },
      };
    case 'allow-inside':
      return { ...form, goInside: true };
    case 'include-unknown-hours':
      return { ...form, excludeUnknownHours: false };
    case 'dealbreaker':
      return form.liftedDealbreakers.includes(relaxation.dealbreaker)
        ? form
        : { ...form, liftedDealbreakers: [...form.liftedDealbreakers, relaxation.dealbreaker] };
    case 'pinned-place':
      return {
        ...form,
        pinnedPlaceIds: form.pinnedPlaceIds.filter((placeId) => placeId !== relaxation.placeId),
      };
    case 'break':
      return { ...form, break: 'auto' };
  }
}
