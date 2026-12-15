import { randomUUID } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';
import {
  type AnswerInvitation,
  type AnsweredInvitation,
  type CastVote,
  type ChooseOption,
  type CreatedOuting,
  type CreateOuting,
  type InvitationRead,
  MAX_PARTY_MEMBERS,
  type OutingList,
  type PartyErrorCode,
  type PartyView,
} from '@promenade/contracts';

import { Database, type Queryable, UnitOfWork } from '../../../platform/database/index.ts';
import { ApiError, type RequestCaller } from '../../../platform/http/index.ts';
import { COSTLY_REQUESTS, type CostlyRequests } from '../../../platform/rate-limits/index.ts';
import { IDENTITY_API, type IdentityApi } from '../../identity/index.ts';
import { PLACES_API, type PlacesApi } from '../../places/index.ts';
import { PLANNING_API, type PlanningApi } from '../../planning/index.ts';
import type { InvitationsApi } from '../party.api.ts';
import { partyRouteRequest } from './party-request.ts';
import {
  answerOf,
  type MemberRecord,
  type OutingRecord,
  type PartyReader,
  partyView,
  stateOf,
} from './party-view.ts';
import { PartyStore } from './party.store.ts';
import { newPartyToken, tokenHash } from './tokens.ts';

/** What a refusal says to developers; people read a text the client chooses by code. */
const messages: Readonly<Record<PartyErrorCode, string>> = {
  'party.invitation-unknown': 'No Invitation has this link.',
  'party.invitation-replaced': 'The Organizer replaced this link.',
  'party.outing-unknown': 'No Outing of this person has this identifier.',
  'party.not-organizer': 'Only the Organizer of the Outing may do this.',
  'party.full': 'The Party has as many members as a Party may have.',
  'party.member-unknown': 'The member token speaks for no member of this Party.',
  'party.options-changed': 'The options named were planned again since.',
  'party.option-unknown': 'The options have no option of this number.',
  'party.not-deciding': 'The options have not been offered to the Party, or it has agreed.',
  'party.agreed': 'The Party has agreed on a Route.',
};

const refuse = (code: PartyErrorCode): ApiError => new ApiError(code, messages[code]);

/** Now, in whole seconds since the Unix epoch. */
const nowSeconds = (): number => Math.floor(Date.now() / 1000);

/**
 * The Party's endpoints (`PTY-1…12`; S1.11-01): the Organizer creates an
 * Outing and its Invitation, members answer and vote through the link with
 * no account, and the Organizer has the options planned for every member
 * who answered, offers them and chooses.
 *
 * Every change runs in one unit of work, the Outing's row held until it
 * ends, so that two answers at once cannot make an eleventh member and a
 * vote never lands on options planned again in the meantime. Planning runs
 * outside any unit of work, in the planner pool, as every Route request does.
 */
@Injectable()
export class PartyService implements InvitationsApi {
  constructor(
    private readonly store: PartyStore,
    private readonly database: Database,
    private readonly unitOfWork: UnitOfWork,
    @Inject(IDENTITY_API) private readonly identity: IdentityApi,
    @Inject(PLACES_API) private readonly places: PlacesApi,
    @Inject(PLANNING_API) private readonly planning: PlanningApi,
    @Inject(COSTLY_REQUESTS) private readonly costly: CostlyRequests,
  ) {}

  // ── The Organizer ───────────────────────────────────────────────────────

  /** Creates the Outing with its Party of one, its Organizer (`PTY-2`). */
  async create(personId: string, body: CreateOuting): Promise<CreatedOuting> {
    const timeZone = await this.timeZoneOf(body.outing.cityId);
    if ((await this.places.publishedCityVersion(body.outing.cityId)) === null) {
      throw new ApiError('places.city-not-published', 'The city has no published version.');
    }
    const outingId = randomUUID();
    const memberId = randomUUID();
    const memberToken = newPartyToken();
    return this.unitOfWork.run(async (tx) => {
      // The Organizer's first remembered action makes the record of the person (ADR-0019, point 1).
      await this.identity.ensurePerson(tx, personId);
      await this.store.createOuting(tx, outingId, personId, newPartyToken(), body.outing);
      await this.store.addMember(tx, {
        memberId,
        outingId,
        role: 'organizer',
        personId,
        tokenHash: tokenHash(memberToken),
        answer: body.organizer,
        answeredAt: nowSeconds(),
      });
      const party = await this.viewOf(tx, outingId, { viewer: 'organizer', memberId }, timeZone);
      return { memberToken, party };
    });
  }

  /** The Outings the person organises (`PTY-1`: only those with a Party; a Party of one has none). */
  async outings(personId: string): Promise<OutingList> {
    const records = await this.store.outingsOf(this.database, personId);
    const outings = await Promise.all(
      records.map(async (record) => {
        const members = await this.store.members(this.database, record.outingId);
        const timeZone = await this.timeZoneOf(record.outing.cityId);
        return {
          outingId: record.outingId,
          invitationToken: record.invitationToken,
          state: stateOf(record),
          outing: { ...record.outing, timeZone },
          members: members.length,
          answered: members.filter((member) => member.answer !== null).length,
          choice: record.choice,
        };
      }),
    );
    return { outings };
  }

  /**
   * Plans the Party's options for every member who answered (`PTY-7`), in
   * place of those before, whose votes go with them; the options are the
   * Organizer's until offered. Counted as a Route request of the Organizer.
   */
  async planOptions(outingId: string, caller: RequestCaller): Promise<PartyView> {
    const record = await this.organizersOuting(this.database, outingId, caller);
    if (record.choice !== null) throw refuse('party.agreed');
    const members = await this.store.members(this.database, outingId);
    const answered = members.flatMap((member) => {
      const answer = answerOf(member);
      return answer === null ? [] : [{ memberId: member.memberId, answer }];
    });
    const request = partyRouteRequest(record.outing, answered);
    const response = await this.planning.requestRoutes(request, caller);
    const timeZone = await this.timeZoneOf(record.outing.cityId);

    return this.unitOfWork.run(async (tx) => {
      const held = await this.organizersOuting(tx, outingId, caller, true);
      if (held.choice !== null) throw refuse('party.agreed');
      await this.store.putOptions(tx, outingId, response, request, nowSeconds());
      return this.viewOf(tx, outingId, this.organizerReader(members), timeZone);
    });
  }

  /** Offers the options planned to the Party (§3.5, Deciding). */
  async offer(outingId: string, requestId: string, caller: RequestCaller): Promise<PartyView> {
    return this.unitOfWork.run(async (tx) => {
      const record = await this.organizersOuting(tx, outingId, caller, true);
      if (record.choice !== null) throw refuse('party.agreed');
      if (record.options?.requestId !== requestId) throw refuse('party.options-changed');
      await this.store.offer(tx, outingId);
      return this.organizersView(tx, record);
    });
  }

  /**
   * The Organizer's choice (`PTY-10`; §3.5, Agreed): the option offered
   * becomes the Route of the Outing, as the version of the Organizer's
   * collection their device saved it as. The same choice again changes
   * nothing.
   */
  async choose(outingId: string, body: ChooseOption, caller: RequestCaller): Promise<PartyView> {
    return this.unitOfWork.run(async (tx) => {
      const record = await this.organizersOuting(tx, outingId, caller, true);
      const { choice, options } = record;
      if (
        choice !== null &&
        choice.requestId === body.requestId &&
        choice.optionNumber === body.optionNumber &&
        choice.routeId === body.routeId &&
        choice.versionId === body.versionId
      ) {
        return this.organizersView(tx, record);
      }
      if (choice !== null || options?.offered !== true) {
        throw refuse('party.not-deciding');
      }
      if (options.requestId !== body.requestId) throw refuse('party.options-changed');
      if (!this.hasOption(record, body.optionNumber)) throw refuse('party.option-unknown');
      await this.store.choose(
        tx,
        outingId,
        body.optionNumber,
        body.routeId,
        body.versionId,
        nowSeconds(),
      );
      return this.organizersView(tx, record);
    });
  }

  /** A new Invitation link; the old one answers that it was replaced (`PTY-12`). */
  async replaceInvitation(outingId: string, caller: RequestCaller): Promise<PartyView> {
    return this.unitOfWork.run(async (tx) => {
      const record = await this.organizersOuting(tx, outingId, caller, true);
      await this.store.replaceToken(
        tx,
        outingId,
        tokenHash(record.invitationToken),
        newPartyToken(),
      );
      return this.organizersView(tx, record);
    });
  }

  /** Deletes the Outing with its Party and everything its members answered (`PTY-5`). */
  async delete(outingId: string, caller: RequestCaller): Promise<{ deleted: true }> {
    return this.unitOfWork.run(async (tx) => {
      await this.organizersOuting(tx, outingId, caller, true);
      await this.store.deleteOuting(tx, outingId);
      return { deleted: true as const };
    });
  }

  // ── Through the Invitation ──────────────────────────────────────────────

  /** What the public web renders an Invitation page with: the Party as a visitor sees it. */
  async read(invitationToken: string): Promise<InvitationRead> {
    try {
      const record = await this.outingOfToken(this.database, invitationToken);
      const timeZone = await this.timeZoneOf(record.outing.cityId);
      const party = await this.viewOf(
        this.database,
        record.outingId,
        { viewer: 'visitor', memberId: null },
        timeZone,
      );
      return { ok: true, party };
    } catch (error) {
      if (
        error instanceof ApiError &&
        (error.code === 'party.invitation-unknown' || error.code === 'party.invitation-replaced')
      ) {
        return { ok: false, code: error.code };
      }
      throw error;
    }
  }

  /** The Party as the reader of its Invitation sees it (`PTY-3`). */
  async invitation(
    invitationToken: string,
    memberToken: string | undefined,
    caller: RequestCaller,
  ): Promise<PartyView> {
    const record = await this.outingOfToken(this.database, invitationToken);
    const members = await this.store.members(this.database, record.outingId);
    const reader = await this.readerOf(this.database, record, members, memberToken ?? null, caller);
    const timeZone = await this.timeZoneOf(record.outing.cityId);
    return this.viewOf(this.database, record.outingId, reader, timeZone);
  }

  /**
   * An answer through the Invitation (`PTY-3`, `PTY-4`): a new member joins
   * with it and gets their token, a member's token changes their answer, and
   * the Organizer changes theirs with their person's token. Counted as a
   * costly request of the caller; the eleventh member is refused (`PTY-6`).
   */
  async answer(
    invitationToken: string,
    body: AnswerInvitation,
    caller: RequestCaller,
  ): Promise<AnsweredInvitation> {
    return this.unitOfWork.run(async (tx) => {
      const record = await this.outingOfToken(tx, invitationToken, true);
      await this.costly.count(tx, 'invitation-answer', caller);
      const members = await this.store.members(tx, record.outingId);
      const answeredAt = nowSeconds();
      let memberId: string;
      let memberToken: string;

      if (body.memberToken !== null) {
        const known = await this.store.memberByToken(
          tx,
          record.outingId,
          tokenHash(body.memberToken),
        );
        if (known === null) throw refuse('party.member-unknown');
        memberId = known;
        memberToken = body.memberToken;
        await this.store.putAnswer(tx, memberId, body.answer, answeredAt);
      } else if (caller.personId !== null && caller.personId === record.organizerPersonId) {
        // The Organizer answers by their person; their member token is drawn anew and given back.
        const organizer = members.find((member) => member.role === 'organizer');
        if (organizer === undefined) throw refuse('party.member-unknown');
        memberId = organizer.memberId;
        memberToken = newPartyToken();
        await this.store.putToken(tx, memberId, tokenHash(memberToken));
        await this.store.putAnswer(tx, memberId, body.answer, answeredAt);
      } else {
        if (members.length >= MAX_PARTY_MEMBERS) throw refuse('party.full');
        memberId = randomUUID();
        memberToken = newPartyToken();
        await this.store.addMember(tx, {
          memberId,
          outingId: record.outingId,
          role: 'participant',
          personId: null,
          tokenHash: tokenHash(memberToken),
          answer: body.answer,
          answeredAt,
        });
      }

      const timeZone = await this.timeZoneOf(record.outing.cityId);
      const viewer = caller.personId === record.organizerPersonId ? 'organizer' : 'member';
      const party = await this.viewOf(tx, record.outingId, { viewer, memberId }, timeZone);
      return { memberToken, party };
    });
  }

  /** A member's vote on an option offered (`PTY-10`). */
  async vote(invitationToken: string, body: CastVote, caller: RequestCaller): Promise<PartyView> {
    return this.unitOfWork.run(async (tx) => {
      const record = await this.outingOfToken(tx, invitationToken, true);
      const members = await this.store.members(tx, record.outingId);
      const reader = await this.readerOf(tx, record, members, body.memberToken, caller);
      if (reader.memberId === null) throw refuse('party.member-unknown');
      if (stateOf(record) !== 'deciding') throw refuse('party.not-deciding');
      if (record.options?.requestId !== body.requestId) throw refuse('party.options-changed');
      if (!this.hasOption(record, body.optionNumber)) throw refuse('party.option-unknown');
      await this.store.putVote(tx, reader.memberId, body.requestId, body.optionNumber, body.side);
      const timeZone = await this.timeZoneOf(record.outing.cityId);
      return this.viewOf(tx, record.outingId, reader, timeZone);
    });
  }

  // ── Helpers ─────────────────────────────────────────────────────────────

  private async timeZoneOf(cityId: string): Promise<string> {
    const timeZone = await this.places.cityTimeZone(cityId);
    if (timeZone === null) throw new ApiError('places.city-unknown', 'There is no such city.');
    return timeZone;
  }

  private hasOption(record: OutingRecord, optionNumber: number): boolean {
    const answer = record.options?.response.answer;
    return (
      answer?.outcome === 'options' &&
      answer.routes.some((offered) => offered.route.optionNumber === optionNumber)
    );
  }

  /** The Outing of an Invitation, or the refusal that says why there is none. */
  private async outingOfToken(
    on: Queryable,
    invitationToken: string,
    lock = false,
  ): Promise<OutingRecord> {
    const record = await this.store.outingByToken(on, invitationToken, lock);
    if (record !== null) return record;
    if (await this.store.isRetired(on, tokenHash(invitationToken))) {
      throw refuse('party.invitation-replaced');
    }
    throw refuse('party.invitation-unknown');
  }

  /** The Outing, when the caller organises it. */
  private async organizersOuting(
    on: Queryable,
    outingId: string,
    caller: RequestCaller,
    lock = false,
  ): Promise<OutingRecord> {
    const record = await this.store.outingById(on, outingId, lock);
    if (record === null) throw refuse('party.outing-unknown');
    if (caller.personId === null || caller.personId !== record.organizerPersonId) {
      throw refuse('party.not-organizer');
    }
    return record;
  }

  private organizerReader(members: readonly MemberRecord[]): PartyReader {
    const organizer = members.find((member) => member.role === 'organizer');
    return { viewer: 'organizer', memberId: organizer?.memberId ?? null };
  }

  private async organizersView(on: Queryable, record: OutingRecord): Promise<PartyView> {
    const members = await this.store.members(on, record.outingId);
    const timeZone = await this.timeZoneOf(record.outing.cityId);
    return this.viewOf(on, record.outingId, this.organizerReader(members), timeZone);
  }

  /**
   * Who reads: the Organizer by their person's token, a member by their
   * member token, anyone else as a visitor. A member token that speaks for
   * nobody of this Party is refused, so that a browser forgets it.
   */
  private async readerOf(
    on: Queryable,
    record: OutingRecord,
    members: readonly MemberRecord[],
    memberToken: string | null,
    caller: RequestCaller,
  ): Promise<PartyReader> {
    const organizerReads = caller.personId !== null && caller.personId === record.organizerPersonId;
    if (memberToken !== null) {
      const memberId = await this.store.memberByToken(on, record.outingId, tokenHash(memberToken));
      if (memberId === null) throw refuse('party.member-unknown');
      return { viewer: organizerReads ? 'organizer' : 'member', memberId };
    }
    if (organizerReads) return this.organizerReader(members);
    return { viewer: 'visitor', memberId: null };
  }

  private async viewOf(
    on: Queryable,
    outingId: string,
    reader: PartyReader,
    timeZone: string,
  ): Promise<PartyView> {
    const record = await this.store.outingById(on, outingId);
    if (record === null) throw refuse('party.outing-unknown');
    const members = await this.store.members(on, outingId);
    const votes = await this.store.votes(on, outingId);
    return partyView(record, members, votes, reader, timeZone);
  }
}
