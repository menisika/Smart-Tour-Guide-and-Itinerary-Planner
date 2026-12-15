import type { PartyAnswer, PlannedOuting, RouteRequest } from '@promenade/contracts';

/** A member of the Party with their answer, as the request is made of them. */
export interface AnsweredMember {
  readonly memberId: string;
  readonly answer: PartyAnswer;
}

/**
 * The familiar ↔ unusual setting of a Party's request: the middle. None of
 * the five questions of `PTY-4` asks for it, so the Party is planned neither
 * toward the most viewed Places nor away from them, and its options lean
 * both ways (`RTE-14`).
 */
export const PARTY_UNUSUAL_PERCENT = 50;

/**
 * The Route request of a Party (`PTY-7`, `RTE-16`): one member per answer,
 * in the order the members joined — the liked themes, the Dealbreakers and
 * the pace each gave —, at the time and for the length the Organizer
 * planned, from the meeting point and back to it. A member who has not
 * answered is not in it: they count as neutral (`PTY-10`).
 *
 * The Wish is not read here: it is kept with the answer for where a Wish is
 * understood into constraints (`RTE-2`).
 */
export function partyRouteRequest(
  outing: PlannedOuting,
  members: readonly AnsweredMember[],
): RouteRequest {
  const point = {
    kind: 'point' as const,
    latitude: outing.meetingPoint.latitude,
    longitude: outing.meetingPoint.longitude,
  };
  return {
    cityId: outing.cityId,
    travelMode: outing.travelMode,
    members: members.map(({ memberId, answer }) => ({
      memberId,
      interests: answer.likedThemes.map((themeId) => ({ themeId, attitude: 'like' as const })),
      dealbreakers: [...answer.dealbreakers],
      pace: answer.pace,
    })),
    start: point,
    finish: point,
    when: { kind: 'at', startAt: outing.startAt },
    durationSeconds: outing.durationSeconds,
    goInside: true,
    unusualPercent: PARTY_UNUSUAL_PERCENT,
    excludeUnknownHours: false,
    pinnedPlaceIds: [],
    requestedKindIds: [],
    break: 'auto',
    optionNumber: 0,
  };
}
