import {
  type Dealbreaker,
  type PartyAnswer,
  type PartyChoice,
  type PartyOption,
  type PartyState,
  type PartyView,
  type PartyViewer,
  partyShares,
  type PlaceCandidate,
  type PlannedOuting,
  type RouteRequest,
  type RouteResponse,
  type VoteSide,
} from '@promenade/contracts';

/** The options last planned for a Party, as they are kept. */
export interface StoredOptions {
  readonly requestId: string;
  readonly response: RouteResponse;
  readonly request: RouteRequest;
  readonly plannedAt: number;
  readonly offered: boolean;
}

/** An Outing with its Party, as it is kept. */
export interface OutingRecord {
  readonly outingId: string;
  readonly organizerPersonId: string;
  readonly invitationToken: string;
  readonly outing: PlannedOuting;
  readonly options: StoredOptions | null;
  readonly choice: PartyChoice | null;
}

/** A member as it is kept, with their answer once they gave one. */
export interface MemberRecord {
  readonly memberId: string;
  readonly position: number;
  readonly role: 'organizer' | 'participant';
  readonly personId: string | null;
  readonly name: string;
  readonly language: string;
  readonly answer: {
    readonly likedThemes: readonly string[];
    readonly dealbreakers: readonly Dealbreaker[];
    readonly pace: PartyAnswer['pace'];
    readonly wish: string | null;
    readonly answeredAt: number;
  } | null;
}

/** A vote as it is kept. */
export interface VoteRecord {
  readonly memberId: string;
  readonly requestId: string;
  readonly optionNumber: number;
  readonly side: VoteSide;
}

/** Who reads the Party, and which member they are, if any. */
export interface PartyReader {
  readonly viewer: PartyViewer;
  readonly memberId: string | null;
}

/** Where a Party stands (§3.5): Agreed once chosen, Deciding once offered, Gathering before. */
export function stateOf(record: OutingRecord): PartyState {
  if (record.choice !== null) return 'agreed';
  if (record.options?.offered === true) return 'deciding';
  return 'gathering';
}

/** The answer of a member, as the five questions were answered. */
export function answerOf(member: MemberRecord): PartyAnswer | null {
  if (member.answer === null) return null;
  return {
    name: member.name,
    language: member.language,
    likedThemes: [...member.answer.likedThemes],
    dealbreakers: [...member.answer.dealbreakers],
    pace: member.answer.pace,
    wish: member.answer.wish,
  };
}

/**
 * True when a member's answer is not the one the options were planned with:
 * they answered after the options were planned, or changed their answer
 * since. The Organizer is then offered a recalculation (`PTY-11`). The Wish
 * is not compared: it is not read into the request yet.
 */
export function isLate(options: StoredOptions, members: readonly MemberRecord[]): boolean {
  const planned = new Map(options.request.members.map((member) => [member.memberId, member]));
  const sameSet = (a: readonly string[], b: readonly string[]) =>
    a.length === b.length && [...a].sort().join('\n') === [...b].sort().join('\n');
  return members.some((member) => {
    if (member.answer === null) return false;
    const was = planned.get(member.memberId);
    if (was === undefined) return true;
    return !(
      sameSet(
        member.answer.likedThemes,
        was.interests.filter((one) => one.attitude === 'like').map((one) => one.themeId),
      ) &&
      sameSet(member.answer.dealbreakers, was.dealbreakers) &&
      member.answer.pace === was.pace
    );
  });
}

/**
 * What each option of the options gives each member it was planned for
 * (`PTY-8`), from the problem each offered Route carries for its edits —
 * the members' theme weights and Dealbreakers, and the theme scores of its
 * Places —, and the votes on it.
 */
export function partyOptionsOf(
  options: StoredOptions,
  votes: readonly VoteRecord[],
): PartyOption[] {
  const { answer } = options.response;
  if (answer.outcome !== 'options') return [];
  return answer.routes.map((offered) => {
    const optionNumber = offered.route.optionNumber;
    const problem = offered.travel?.problem;
    const members = problem?.party.members ?? [];
    const byId = new Map<string, PlaceCandidate>();
    for (const candidate of problem?.candidates ?? []) {
      if (candidate.type === 'place') byId.set(candidate.placeId, candidate);
    }
    const places = offered.route.stops.flatMap((stop) => {
      const place = stop.type === 'place' ? byId.get(stop.placeId) : undefined;
      return place === undefined ? [] : [place];
    });
    const shares = partyShares(members, places).map((share, index) => ({
      ...share,
      themes: share.themes.map((theme) => ({ ...theme })),
      missing: [...share.missing],
      dealbreakers: [...(members[index]?.dealbreakers ?? [])],
    }));
    const on = votes.filter(
      (vote) => vote.requestId === options.requestId && vote.optionNumber === optionNumber,
    );
    return {
      optionNumber,
      shares,
      votesFor: on.filter((vote) => vote.side === 'for').length,
      votesAgainst: on.filter((vote) => vote.side === 'against').length,
    };
  });
}

/**
 * The Party as one reader sees it. The options are the Organizer's until
 * they are offered; the Route request they came from, which holds every
 * member's answer by identifier, is the Organizer's only. No reader sees
 * another member's answer, only that they gave one.
 */
export function partyView(
  record: OutingRecord,
  members: readonly MemberRecord[],
  votes: readonly VoteRecord[],
  reader: PartyReader,
  timeZone: string,
): PartyView {
  const ordered = [...members].sort((a, b) => a.position - b.position);
  const organizer = ordered.find((member) => member.role === 'organizer');
  const you =
    reader.memberId === null
      ? null
      : (ordered.find((member) => member.memberId === reader.memberId) ?? null);
  const options = record.options;
  const organizerReads = reader.viewer === 'organizer';
  const shown = options !== null && (organizerReads || options.offered) ? options : null;

  return {
    outingId: record.outingId,
    invitationToken: record.invitationToken,
    state: stateOf(record),
    outing: { ...record.outing, timeZone },
    organizerName: organizer?.name ?? ordered[0]?.name ?? '',
    members: ordered.map((member) => ({
      memberId: member.memberId,
      name: member.name,
      role: member.role,
      language: member.language,
      answered: member.answer !== null,
    })),
    viewer: reader.viewer,
    you:
      you === null
        ? null
        : {
            memberId: you.memberId,
            answer: answerOf(you),
            votes: votes
              .filter(
                (vote) =>
                  vote.memberId === you.memberId &&
                  options !== null &&
                  vote.requestId === options.requestId,
              )
              .map((vote) => ({ optionNumber: vote.optionNumber, side: vote.side }))
              .sort((a, b) => a.optionNumber - b.optionNumber),
          },
    options:
      shown === null
        ? null
        : {
            requestId: shown.requestId,
            plannedAt: shown.plannedAt,
            offered: shown.offered,
            late: isLate(shown, ordered),
            response: shown.response,
            request: organizerReads ? shown.request : null,
            options: partyOptionsOf(shown, votes),
          },
    choice: record.choice,
  };
}
