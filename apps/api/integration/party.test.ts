import { randomUUID } from 'node:crypto';

import {
  answeredInvitationSchema,
  answerInvitationEndpoint,
  AUTHORIZATION_HEADER,
  AUTHORIZATION_SCHEME,
  castVoteEndpoint,
  choosePartyOptionEndpoint,
  CLIENT_VERSION_HEADER,
  createdOutingSchema,
  createOutingEndpoint,
  type CreateOuting,
  type CityVersionPlace,
  dealbreakerFlags,
  deleteOutingEndpoint,
  errorEnvelopeSchema,
  invitationEndpoint,
  type InvitationRead,
  MAX_PARTY_MEMBERS,
  offerPartyOptionsEndpoint,
  outingListSchema,
  outingsEndpoint,
  type PartyAnswer,
  type PartyView,
  partyViewSchema,
  planPartyOptionsEndpoint,
  replaceInvitationEndpoint,
  routeActionAnswerSchema,
  routeActionEndpoint,
  routeVersionEndpoint,
  routeVersionSchema,
} from '@promenade/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { INVITATIONS_API, type InvitationsApi } from '../src/modules/party/index.ts';
import { testConfig } from '../src/testing/start-api.ts';
import { emulatorDevice, type EmulatorDevice, type SignedIn } from './identity-emulator.ts';
import {
  type FixedTown,
  placeThat,
  publishFixedTown,
  type RunningPlanning,
  TUESDAY_MORNING,
} from './planning-fixed-town.ts';

/**
 * The Party through the whole API (S1.11-01; the "Done when" of S1.10-04 up
 * to Agreed, and the tests of the Invitation of S1.10-01), over the published
 * version of the fixed town, with a Guest of the Authentication emulator as
 * the Organizer and Participants who answer with no account at all: the
 * Outing created, three Participants answering, the options planned for all
 * of them keeping every Dealbreaker and telling what each gets, offered,
 * voted on, planned again on a late answer with the votes discarded, and the
 * Organizer's choice — saved in their collection — making the Party agree.
 * And the edges: the eleventh member refused, the replaced link refused, a
 * stranger refused the Organizer's powers, and deleting the Outing deleting
 * every answer and every vote (`PTY-5`).
 */
const WEB = { [CLIENT_VERSION_HEADER]: 'web/1.0.0' };

let fixed: FixedTown;
let api: RunningPlanning;
let device: EmulatorDevice;
let organizer: SignedIn;

beforeAll(async () => {
  fixed = await publishFixedTown();
  api = await fixed.start({
    whole: true,
    config: {
      rateLimits: {
        ...testConfig.rateLimits,
        routeRequest: { maxRequests: 1000, windowSeconds: 3600 },
        invitationAnswer: { maxRequests: 1000, windowSeconds: 3600 },
      },
    },
  });
  device = emulatorDevice();
  organizer = await device.signInAnonymously();
}, 180_000);

afterAll(async () => {
  await device.removeCreatedUsers();
  await fixed.close();
});

// ── Asking ───────────────────────────────────────────────────────────────────

const byToken = (token: string | undefined) =>
  token === undefined ? {} : { [AUTHORIZATION_HEADER]: `${AUTHORIZATION_SCHEME} ${token}` };

async function send(
  method: string,
  path: string,
  body?: unknown,
  token?: string,
): Promise<{ status: number; json: unknown }> {
  const response = await fetch(`${api.baseUrl}${path}`, {
    method,
    headers: { 'content-type': 'application/json', ...WEB, ...byToken(token) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  return { status: response.status, json: text === '' ? null : (JSON.parse(text) as unknown) };
}

const fill = (path: string, params: Record<string, string>) =>
  Object.entries(params).reduce((filled, [name, value]) => filled.replace(`:${name}`, value), path);

function codeOf(answer: { json: unknown }): string {
  return errorEnvelopeSchema.parse(answer.json).error.code;
}

const lodging = (): CityVersionPlace =>
  placeThat(fixed.town, (place) => place.role === 'start-or-finish');

function answerOf(name: string, change: Partial<PartyAnswer> = {}): PartyAnswer {
  return {
    name,
    language: 'ru',
    likedThemes: [],
    dealbreakers: [],
    pace: 'normal',
    wish: null,
    ...change,
  };
}

function outingOf(change: Partial<CreateOuting['outing']> = {}): CreateOuting {
  const { latitude, longitude } = lodging().location;
  return {
    outing: {
      cityId: fixed.town.manifest.cityId,
      startAt: TUESDAY_MORNING,
      durationSeconds: 3 * 3600,
      meetingPoint: { latitude, longitude },
      meetingPointName: null,
      mode: 'guided',
      travelMode: 'foot',
      ...change,
    },
    organizer: answerOf('Dima', { likedThemes: ['history'] }),
  };
}

async function create(body: CreateOuting = outingOf()) {
  const answer = await send('POST', createOutingEndpoint.path, body, organizer.token);
  expect(answer.status, JSON.stringify(answer.json)).toBe(201);
  return createdOutingSchema.parse(answer.json);
}

async function read(invitationToken: string, member?: string, token?: string) {
  const query = member === undefined ? '' : `?member=${member}`;
  const answer = await send(
    'GET',
    `${fill(invitationEndpoint.path, { invitationToken })}${query}`,
    undefined,
    token,
  );
  return answer;
}

async function view(invitationToken: string, member?: string, token?: string): Promise<PartyView> {
  const answer = await read(invitationToken, member, token);
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
  return partyViewSchema.parse(answer.json);
}

async function answer(
  invitationToken: string,
  body: PartyAnswer,
  memberToken: string | null = null,
) {
  const sent = await send('POST', fill(answerInvitationEndpoint.path, { invitationToken }), {
    memberToken,
    answer: body,
  });
  expect(sent.status, JSON.stringify(sent.json)).toBe(200);
  return answeredInvitationSchema.parse(sent.json);
}

async function asOrganizer(
  path: string,
  outingId: string,
  body?: unknown,
  token = organizer.token,
) {
  return send('POST', fill(path, { outingId }), body, token);
}

function options(party: PartyView) {
  if (party.options === null) throw new Error('The Party has no options.');
  return party.options;
}

/** The Places of the fixed town by identifier: what a Dealbreaker is checked against. */
function townPlace(placeId: string): CityVersionPlace {
  const place = fixed.town.places.find((one) => one.placeId === placeId);
  if (place === undefined) throw new Error(`The town has no Place ${placeId}.`);
  return place;
}

// ── The walk of the Party ───────────────────────────────────────────────────

describe('a Party agrees on a Route through its Invitation (PTY-1…12, §3.5)', () => {
  it('creates the Outing with its Party of one, gathering, with an Invitation of its own', async () => {
    const created = await create();
    const party = created.party;

    expect(party.state).toBe('gathering');
    expect(party.viewer).toBe('organizer');
    expect(party.invitationToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(created.memberToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(party.members).toEqual([
      expect.objectContaining({ name: 'Dima', role: 'organizer', answered: true }),
    ]);
    expect(party.outing.timeZone).toBe(fixed.town.manifest.timeZone);
    // The Organizer's first remembered action made the record of the person, and only that.
    const people = await fixed.database.query(
      'select count(*)::int as n from identity.person where person_id = $1',
      [organizer.personId],
    );
    expect(people.rows[0]).toEqual({ n: 1 });
  });

  it('walks from the Invitation to the choice: answers, options, votes, a late answer, the choice', async () => {
    const { party: created } = await create();
    const token = created.invitationToken;

    // Opening the link needs no token and makes nothing.
    const visited = await view(token);
    expect(visited.viewer).toBe('visitor');
    expect(visited.you).toBeNull();
    expect(visited.options).toBeNull();

    // Three Participants answer with no account, in two languages.
    const anya = await answer(
      token,
      answerOf('Anya', { likedThemes: ['architecture', 'history'] }),
    );
    const olya = await answer(
      token,
      answerOf('Olya', { language: 'en', likedThemes: ['nature'], dealbreakers: ['no-alcohol'] }),
    );
    const pavel = await answer(
      token,
      answerOf('Pavel', { dealbreakers: ['no-paid-entry'], pace: 'relaxed', wish: 'Без спешки' }),
    );
    expect(anya.party.viewer).toBe('member');
    expect(pavel.party.members.map((member) => member.name)).toEqual([
      'Dima',
      'Anya',
      'Olya',
      'Pavel',
    ]);
    expect(olya.party.members[2]).toMatchObject({ language: 'en', answered: true });

    // A member sees their own answer, and nobody else's.
    const asPavel = await view(token, pavel.memberToken);
    expect(asPavel.you?.answer).toMatchObject({
      wish: 'Без спешки',
      dealbreakers: ['no-paid-entry'],
    });
    expect(JSON.stringify(asPavel.members)).not.toContain('no-paid-entry');

    // The same token changes the answer and makes no new member.
    const changed = await answer(
      token,
      answerOf('Anya', { likedThemes: ['architecture'] }),
      anya.memberToken,
    );
    expect(changed.memberToken).toBe(anya.memberToken);
    expect(changed.party.members).toHaveLength(4);

    // A token of nobody in this Party is refused.
    const stranger = await read(token, 'x'.repeat(43));
    expect(stranger.status).toBe(404);
    expect(codeOf(stranger)).toBe('party.member-unknown');

    // A stranger may not plan the Party's options.
    const other = await device.signInAnonymously();
    const refused = await asOrganizer(
      planPartyOptionsEndpoint.path,
      created.outingId,
      undefined,
      other.token,
    );
    expect(refused.status).toBe(403);
    expect(codeOf(refused)).toBe('party.not-organizer');

    // The Organizer has the options planned for every member who answered.
    const planned = await asOrganizer(planPartyOptionsEndpoint.path, created.outingId);
    expect(planned.status, JSON.stringify(planned.json)).toBe(200);
    const withOptions = partyViewSchema.parse(planned.json);
    const firstOptions = options(withOptions);
    expect(withOptions.state).toBe('gathering');
    expect(firstOptions.offered).toBe(false);
    expect(firstOptions.late).toBe(false);
    expect(firstOptions.request?.members.map((member) => member.memberId)).toEqual(
      withOptions.members.map((member) => member.memberId),
    );
    if (firstOptions.response.answer.outcome !== 'options') {
      throw new Error(
        `The town has Routes for the Party: ${JSON.stringify(firstOptions.response.answer)}`,
      );
    }
    // Every option keeps every member's Dealbreakers (`PTY-7`), and tells what each member gets (`PTY-8`).
    for (const offered of firstOptions.response.answer.routes) {
      for (const stop of offered.route.stops) {
        if (stop.type !== 'place') continue;
        const place = townPlace(stop.placeId);
        for (const dealbreaker of ['no-alcohol', 'no-paid-entry'] as const) {
          expect(place.flags[dealbreakerFlags[dealbreaker]], `${stop.placeId} ${dealbreaker}`).toBe(
            false,
          );
        }
      }
    }
    for (const option of firstOptions.options) {
      expect(option.shares.map((share) => share.memberId)).toEqual(
        withOptions.members.map((member) => member.memberId),
      );
      expect(
        option.shares.find((share) => share.memberId === olya.party.you?.memberId)?.dealbreakers,
      ).toEqual(['no-alcohol']);
      expect(option.votesFor + option.votesAgainst).toBe(0);
    }

    // Before they are offered, the options are the Organizer's alone, and nobody votes.
    expect((await view(token, anya.memberToken)).options).toBeNull();
    const early = await send('POST', fill(castVoteEndpoint.path, { invitationToken: token }), {
      memberToken: anya.memberToken,
      requestId: firstOptions.requestId,
      optionNumber: 0,
      side: 'for',
    });
    expect(codeOf(early)).toBe('party.not-deciding');

    // Offered, the Party decides: every member sees the options and no member the request.
    const offered = partyViewSchema.parse(
      (
        await asOrganizer(offerPartyOptionsEndpoint.path, created.outingId, {
          requestId: firstOptions.requestId,
        })
      ).json,
    );
    expect(offered.state).toBe('deciding');
    const seen = await view(token, olya.memberToken);
    expect(options(seen).offered).toBe(true);
    expect(options(seen).request).toBeNull();

    // The members vote for and against; a vote is changed and taken back.
    const vote = (
      memberToken: string | null,
      optionNumber: number,
      side: 'for' | 'against' | null,
      requestId = firstOptions.requestId,
      as?: string,
    ) =>
      send(
        'POST',
        fill(castVoteEndpoint.path, { invitationToken: token }),
        { memberToken, requestId, optionNumber, side },
        as,
      );
    expect((await vote(anya.memberToken, 0, 'for')).status).toBe(200);
    expect((await vote(olya.memberToken, 0, 'against')).status).toBe(200);
    expect((await vote(olya.memberToken, 0, 'for')).status).toBe(200);
    expect((await vote(pavel.memberToken, 0, 'against')).status).toBe(200);
    expect((await vote(pavel.memberToken, 0, null)).status).toBe(200);
    // The Organizer votes by their person.
    expect((await vote(null, 0, 'for', firstOptions.requestId, organizer.token)).status).toBe(200);
    const tallied = await view(token, olya.memberToken);
    expect(options(tallied).options[0]).toMatchObject({ votesFor: 3, votesAgainst: 0 });
    expect(tallied.you?.votes).toEqual([{ optionNumber: 0, side: 'for' }]);
    // A vote on an option that does not exist, and on options of another request, is refused.
    expect(codeOf(await vote(anya.memberToken, 40, 'for'))).toBe('party.option-unknown');
    expect(codeOf(await vote(anya.memberToken, 0, 'for', randomUUID()))).toBe(
      'party.options-changed',
    );

    // A late answer: the Organizer is offered a recalculation (`PTY-11`).
    const emma = await answer(token, answerOf('Emma', { language: 'en', likedThemes: ['nature'] }));
    const late = await view(token, undefined, organizer.token);
    expect(options(late).late).toBe(true);
    expect(late.members).toHaveLength(5);

    // The recalculation plans for every member and discards the votes (§4.8, rules).
    const again = partyViewSchema.parse(
      (await asOrganizer(planPartyOptionsEndpoint.path, created.outingId)).json,
    );
    const secondOptions = options(again);
    expect(secondOptions.requestId).not.toBe(firstOptions.requestId);
    expect(secondOptions.late).toBe(false);
    expect(secondOptions.offered).toBe(false);
    expect(again.state).toBe('gathering');
    expect(
      secondOptions.options.every((option) => option.votesFor + option.votesAgainst === 0),
    ).toBe(true);
    expect(secondOptions.request?.members).toHaveLength(5);
    const kept = await fixed.database.query(
      'select count(*)::int as n from party.vote v join party.member m using (member_id) where m.outing_id = $1',
      [created.outingId],
    );
    expect(kept.rows[0]).toEqual({ n: 0 });

    await asOrganizer(offerPartyOptionsEndpoint.path, created.outingId, {
      requestId: secondOptions.requestId,
    });
    expect((await vote(emma.memberToken, 0, 'for', secondOptions.requestId)).status).toBe(200);

    // The Organizer saves the option in their collection, as any offered option is, and chooses it.
    const routeId = randomUUID();
    const versionId = randomUUID();
    const saved = await send(
      'POST',
      routeActionEndpoint.path,
      {
        type: 'route.version-created',
        version: 1,
        payload: {
          routeId,
          versionId,
          parentVersionId: null,
          createdAt: TUESDAY_MORNING - 3600,
          requestId: secondOptions.requestId,
          optionNumber: 0,
        },
      },
      organizer.token,
    );
    expect(saved.status, JSON.stringify(saved.json)).toBe(200);
    routeActionAnswerSchema.parse(saved.json);
    const chosen = await asOrganizer(choosePartyOptionEndpoint.path, created.outingId, {
      requestId: secondOptions.requestId,
      optionNumber: 0,
      routeId,
      versionId,
    });
    expect(chosen.status, JSON.stringify(chosen.json)).toBe(200);
    const agreed = partyViewSchema.parse(chosen.json);
    expect(agreed.state).toBe('agreed');
    expect(agreed.choice).toMatchObject({ optionNumber: 0, routeId, versionId });
    // The chosen Route is a version of the Organizer's collection, like any saved Route.
    const version = await send(
      'GET',
      fill(routeVersionEndpoint.path, { routeId, versionId }),
      undefined,
      organizer.token,
    );
    expect(version.status).toBe(200);
    expect(routeVersionSchema.parse(version.json).requestId).toBe(secondOptions.requestId);
    // Every member reads the choice; the options are not planned again, nor voted on.
    expect((await view(token, anya.memberToken)).choice?.optionNumber).toBe(0);
    expect(codeOf(await asOrganizer(planPartyOptionsEndpoint.path, created.outingId))).toBe(
      'party.agreed',
    );
    expect(codeOf(await vote(anya.memberToken, 0, 'for', secondOptions.requestId))).toBe(
      'party.not-deciding',
    );

    // The Organizer's list holds the Outing, agreed.
    const listed = await send('GET', outingsEndpoint.path, undefined, organizer.token);
    expect(
      outingListSchema.parse(listed.json).outings.find((one) => one.outingId === created.outingId),
    ).toMatchObject({ state: 'agreed', members: 5, answered: 5 });
  }, 120_000);

  it('refuses the eleventh member (PTY-6)', async () => {
    const { party } = await create();
    for (let joined = 1; joined < MAX_PARTY_MEMBERS; joined += 1) {
      await answer(party.invitationToken, answerOf(`Member ${String(joined)}`));
    }
    const eleventh = await send(
      'POST',
      fill(answerInvitationEndpoint.path, { invitationToken: party.invitationToken }),
      { memberToken: null, answer: answerOf('Eleventh') },
    );
    expect(eleventh.status).toBe(409);
    expect(codeOf(eleventh)).toBe('party.full');
  }, 60_000);

  it('refuses a replaced link at once, and keeps the members (PTY-12)', async () => {
    const { party } = await create();
    const member = await answer(party.invitationToken, answerOf('Anya'));
    const replaced = partyViewSchema.parse(
      (await asOrganizer(replaceInvitationEndpoint.path, party.outingId)).json,
    );

    expect(replaced.invitationToken).not.toBe(party.invitationToken);
    const old = await read(party.invitationToken);
    expect(old.status).toBe(410);
    expect(codeOf(old)).toBe('party.invitation-replaced');
    expect((await view(replaced.invitationToken, member.memberToken)).you?.memberId).toBe(
      member.party.you?.memberId,
    );
    // What the public web renders the page with says the same.
    const reader = api.app.get<InvitationsApi>(INVITATIONS_API, { strict: false });
    await expect(reader.read(party.invitationToken)).resolves.toEqual<InvitationRead>({
      ok: false,
      code: 'party.invitation-replaced',
    });
    const page = await reader.read(replaced.invitationToken);
    expect(page.ok && page.party.viewer).toBe('visitor');
  });

  it("deletes every Guest's answer and vote with the Outing (PTY-5)", async () => {
    const { party } = await create();
    await answer(party.invitationToken, answerOf('Anya', { wish: 'Только не музеи' }));
    await answer(party.invitationToken, answerOf('Olya'));
    const planned = partyViewSchema.parse(
      (await asOrganizer(planPartyOptionsEndpoint.path, party.outingId)).json,
    );
    await asOrganizer(offerPartyOptionsEndpoint.path, party.outingId, {
      requestId: options(planned).requestId,
    });
    await asOrganizer(replaceInvitationEndpoint.path, party.outingId);

    const deleted = await send(
      'DELETE',
      fill(deleteOutingEndpoint.path, { outingId: party.outingId }),
      undefined,
      organizer.token,
    );
    expect(deleted.status).toBe(200);

    for (const table of ['outing', 'member', 'retired_invitation']) {
      const left = await fixed.database.query(
        `select count(*)::int as n from party.${table} where outing_id = $1`,
        [party.outingId],
      );
      expect(left.rows[0], table).toEqual({ n: 0 });
    }
    const answers = await fixed.database.query(
      "select count(*)::int as n from party.answer where wish = 'Только не музеи'",
    );
    expect(answers.rows[0]).toEqual({ n: 0 });
    expect(codeOf(await read(party.invitationToken))).toBe('party.invitation-unknown');
  }, 60_000);

  it('refuses an Outing for a city that does not exist, and answers without a token as unauthenticated', async () => {
    const unknown = await send(
      'POST',
      createOutingEndpoint.path,
      outingOf({ cityId: 'no-such-city' }),
      organizer.token,
    );
    expect(codeOf(unknown)).toBe('places.city-unknown');
    const anonymous = await send('POST', createOutingEndpoint.path, outingOf());
    expect(anonymous.status).toBe(401);
  });
});
