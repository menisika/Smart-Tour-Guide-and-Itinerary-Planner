import type { Dealbreaker, PlannedRoute, RouteRequest, RouteResponse } from '@promenade/contracts';
import { describe, expect, it } from 'vitest';

import {
  isLate,
  type MemberRecord,
  type OutingRecord,
  partyView,
  stateOf,
  type StoredOptions,
  type VoteRecord,
} from './party-view.ts';

const ORGANIZER = '00000000-0000-4000-8000-000000000001';
const ANYA = '00000000-0000-4000-8000-000000000002';
const OLYA = '00000000-0000-4000-8000-000000000003';
const REQUEST = '00000000-0000-4000-8000-0000000000aa';

const member = (
  memberId: string,
  position: number,
  name: string,
  likedThemes: readonly string[] | null,
  dealbreakers: readonly Dealbreaker[] = [],
): MemberRecord => ({
  memberId,
  position,
  role: position === 1 ? 'organizer' : 'participant',
  personId: position === 1 ? 'person-1' : null,
  name,
  language: 'ru',
  answer:
    likedThemes === null
      ? null
      : {
          likedThemes,
          dealbreakers,
          pace: 'normal',
          wish: name === 'Anya' ? 'secret' : null,
          answeredAt: 10,
        },
});

const members: MemberRecord[] = [
  member(ORGANIZER, 1, 'Dima', ['food']),
  member(ANYA, 2, 'Anya', ['architecture']),
  member(OLYA, 3, 'Olya', ['nightlife'], ['no-alcohol']),
];

const place = (placeId: string, themeId: string) => ({
  type: 'place' as const,
  placeId,
  kind: 'kind',
  experience: 'outside' as const,
  status: 'open' as const,
  visitSeconds: 600,
  hours: { confidence: 'unknown' as const },
  flags: {
    alcohol: false,
    inside: false,
    stairs: false,
    paidEntry: false,
    religious: false,
    cemeteryOrMemorial: false,
  },
  themeScores: [{ themeId, value: 1000 }],
  popularity: 0,
  manual: false,
  excludedByDefault: false,
});

const route = (optionNumber: number, placeIds: readonly string[]): PlannedRoute => ({
  origin: 'planner',
  travelMode: 'foot',
  optionNumber,
  character: 'classic',
  startAt: 0,
  stops: placeIds.map((placeId) => ({
    type: 'place' as const,
    placeId,
    arriveAt: 0,
    visitStartAt: 0,
    departAt: 0,
    warnings: [],
    why: [],
  })),
  legs: [...placeIds.map(() => ({ travelSeconds: 0 })), { travelSeconds: 0 }],
  finishAt: 0,
});

const request: RouteRequest = {
  cityId: 'city-1',
  travelMode: 'foot',
  members: [
    {
      memberId: ORGANIZER,
      interests: [{ themeId: 'food', attitude: 'like' }],
      dealbreakers: [],
      pace: 'normal',
    },
    {
      memberId: ANYA,
      interests: [{ themeId: 'architecture', attitude: 'like' }],
      dealbreakers: [],
      pace: 'normal',
    },
    {
      memberId: OLYA,
      interests: [{ themeId: 'nightlife', attitude: 'like' }],
      dealbreakers: ['no-alcohol'],
      pace: 'normal',
    },
  ],
  start: { kind: 'point', latitude: 0, longitude: 0 },
  finish: { kind: 'point', latitude: 0, longitude: 0 },
  when: { kind: 'at', startAt: 0 },
  durationSeconds: 3600,
  goInside: true,
  unusualPercent: 50,
  excludeUnknownHours: false,
  pinnedPlaceIds: [],
  requestedKindIds: [],
  break: 'auto',
  optionNumber: 0,
};

const problemParty = {
  members: [
    {
      memberId: ORGANIZER,
      themeWeights: [{ themeId: 'food', value: 1000 }],
      dealbreakers: [],
      pacePercent: 100,
    },
    {
      memberId: ANYA,
      themeWeights: [{ themeId: 'architecture', value: 1000 }],
      dealbreakers: [],
      pacePercent: 100,
    },
    {
      memberId: OLYA,
      themeWeights: [{ themeId: 'nightlife', value: 1000 }],
      dealbreakers: ['no-alcohol' as const],
      pacePercent: 100,
    },
  ],
};

const offered = (optionNumber: number, placeIds: readonly string[]) => ({
  route: route(optionNumber, placeIds),
  legLines: [],
  travel: {
    problem: {
      party: problemParty,
      candidates: [place('gallery', 'architecture'), place('cafe', 'food')],
    },
    spares: [],
  },
});

const response = {
  requestId: REQUEST,
  answer: {
    outcome: 'options',
    routes: [offered(0, ['gallery', 'cafe']), offered(1, ['gallery'])],
  },
} as unknown as RouteResponse;

const options = (offeredToParty: boolean): StoredOptions => ({
  requestId: REQUEST,
  response,
  request,
  plannedAt: 20,
  offered: offeredToParty,
});

const record = (change: Partial<OutingRecord> = {}): OutingRecord => ({
  outingId: '00000000-0000-4000-8000-0000000000ff',
  organizerPersonId: 'person-1',
  invitationToken: 'x'.repeat(43),
  outing: {
    cityId: 'city-1',
    startAt: 0,
    durationSeconds: 3600,
    meetingPoint: { latitude: 0, longitude: 0 },
    meetingPointName: null,
    mode: 'guided',
    travelMode: 'foot',
  },
  options: null,
  choice: null,
  ...change,
});

const votes: VoteRecord[] = [
  { memberId: ANYA, requestId: REQUEST, optionNumber: 0, side: 'for' },
  { memberId: OLYA, requestId: REQUEST, optionNumber: 0, side: 'against' },
  { memberId: OLYA, requestId: 'old-request', optionNumber: 1, side: 'for' },
];

describe('the Party as each reader sees it', () => {
  it('follows §3.5 up to Agreed', () => {
    expect(stateOf(record())).toBe('gathering');
    expect(stateOf(record({ options: options(false) }))).toBe('gathering');
    expect(stateOf(record({ options: options(true) }))).toBe('deciding');
    expect(
      stateOf(
        record({
          options: options(true),
          choice: {
            requestId: REQUEST,
            optionNumber: 0,
            routeId: ANYA,
            versionId: OLYA,
            chosenAt: 30,
          },
        }),
      ),
    ).toBe('agreed');
  });

  it('shows the options to the Organizer alone until they are offered, and the request to nobody else', () => {
    const planned = record({ options: options(false) });
    const asOrganizer = partyView(
      planned,
      members,
      votes,
      { viewer: 'organizer', memberId: ORGANIZER },
      'Europe/A',
    );
    const asMember = partyView(
      planned,
      members,
      votes,
      { viewer: 'member', memberId: ANYA },
      'Europe/A',
    );

    expect(asOrganizer.options?.request).toEqual(request);
    expect(asMember.options).toBeNull();

    const offeredToAll = record({ options: options(true) });
    const now = partyView(
      offeredToAll,
      members,
      votes,
      { viewer: 'member', memberId: ANYA },
      'Europe/A',
    );
    expect(now.options?.request).toBeNull();
    expect(now.options?.offered).toBe(true);
  });

  it("gives a member their own answer, and nobody another's", () => {
    const asAnya = partyView(
      record(),
      members,
      votes,
      { viewer: 'member', memberId: ANYA },
      'Europe/A',
    );
    const asVisitor = partyView(
      record(),
      members,
      votes,
      { viewer: 'visitor', memberId: null },
      'Europe/A',
    );

    expect(asAnya.you?.answer?.wish).toBe('secret');
    expect(asVisitor.you).toBeNull();
    expect(JSON.stringify(asVisitor)).not.toContain('secret');
    expect(asVisitor.members.map((one) => one.answered)).toEqual([true, true, true]);
    expect(asVisitor.organizerName).toBe('Dima');
  });

  it('tells what each option gives each member, names who gets least, and counts the votes on these options only', () => {
    const view = partyView(
      record({ options: options(true) }),
      members,
      votes,
      { viewer: 'member', memberId: OLYA },
      'Europe/A',
    );
    const [first, second] = view.options?.options ?? [];

    expect(first?.shares.map((share) => [share.memberId, share.satisfaction, share.least])).toEqual(
      [
        [ORGANIZER, 1000, false],
        [ANYA, 1000, false],
        [OLYA, 0, true],
      ],
    );
    expect(first?.shares[2]).toMatchObject({
      missing: ['nightlife'],
      dealbreakers: ['no-alcohol'],
    });
    expect(first?.shares[1]?.themes).toEqual([{ themeId: 'architecture', stops: 1 }]);
    expect(first).toMatchObject({ votesFor: 1, votesAgainst: 1 });
    expect(second).toMatchObject({ votesFor: 0, votesAgainst: 0 });
    expect(view.you?.votes).toEqual([{ optionNumber: 0, side: 'against' }]);
  });

  it('is late when an answer is not the one the options were planned with (PTY-11)', () => {
    expect(isLate(options(true), members)).toBe(false);
    const changed = members.map((one) =>
      one.memberId === ANYA && one.answer !== null
        ? { ...one, answer: { ...one.answer, likedThemes: ['nature'] } }
        : one,
    );
    expect(isLate(options(true), changed)).toBe(true);
    const joined = [...members, member('00000000-0000-4000-8000-000000000004', 4, 'Emma', [])];
    expect(isLate(options(true), joined)).toBe(true);
  });
});
