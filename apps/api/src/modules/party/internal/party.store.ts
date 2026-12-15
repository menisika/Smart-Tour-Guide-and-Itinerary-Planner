import { Injectable } from '@nestjs/common';
import type {
  Dealbreaker,
  OutingMode,
  PartyAnswer,
  PlannedOuting,
  RouteRequest,
  RouteResponse,
  TravelMode,
  VoteSide,
} from '@promenade/contracts';

import { type Queryable, sql, type Transaction } from '../../../platform/database/index.ts';
import type { MemberRecord, OutingRecord, VoteRecord } from './party-view.ts';

interface OutingRow {
  outing_id: string;
  organizer_person_id: string;
  invitation_token: string;
  city_id: string;
  start_at: string;
  duration_seconds: number;
  meeting_latitude: number;
  meeting_longitude: number;
  meeting_point_name: string | null;
  mode: OutingMode;
  travel_mode: TravelMode;
  options_request_id: string | null;
  options_response: RouteResponse | null;
  options_request: RouteRequest | null;
  options_planned_at: string | null;
  options_offered: boolean;
  chosen_option_number: number | null;
  chosen_route_id: string | null;
  chosen_version_id: string | null;
  chosen_at: string | null;
}

interface MemberRow {
  member_id: string;
  position: number;
  role: 'organizer' | 'participant';
  person_id: string | null;
  name: string;
  language: string;
  liked_themes: string[] | null;
  dealbreakers: Dealbreaker[] | null;
  pace: PartyAnswer['pace'] | null;
  wish: string | null;
  answered_at: string | null;
}

interface VoteRow {
  member_id: string;
  request_id: string;
  option_number: number;
  side: VoteSide;
}

function outingOf(row: OutingRow): OutingRecord {
  const outing: PlannedOuting = {
    cityId: row.city_id,
    startAt: Number(row.start_at),
    durationSeconds: row.duration_seconds,
    meetingPoint: { latitude: row.meeting_latitude, longitude: row.meeting_longitude },
    meetingPointName: row.meeting_point_name,
    mode: row.mode,
    travelMode: row.travel_mode,
  };
  return {
    outingId: row.outing_id,
    organizerPersonId: row.organizer_person_id,
    invitationToken: row.invitation_token,
    outing,
    options:
      row.options_request_id === null ||
      row.options_response === null ||
      row.options_request === null ||
      row.options_planned_at === null
        ? null
        : {
            requestId: row.options_request_id,
            response: row.options_response,
            request: row.options_request,
            plannedAt: Number(row.options_planned_at),
            offered: row.options_offered,
          },
    choice:
      row.chosen_option_number === null ||
      row.chosen_route_id === null ||
      row.chosen_version_id === null ||
      row.chosen_at === null ||
      row.options_request_id === null
        ? null
        : {
            requestId: row.options_request_id,
            optionNumber: row.chosen_option_number,
            routeId: row.chosen_route_id,
            versionId: row.chosen_version_id,
            chosenAt: Number(row.chosen_at),
          },
  };
}

function memberOf(row: MemberRow): MemberRecord {
  return {
    memberId: row.member_id,
    position: row.position,
    role: row.role,
    personId: row.person_id,
    name: row.name,
    language: row.language,
    answer:
      row.liked_themes === null ||
      row.dealbreakers === null ||
      row.pace === null ||
      row.answered_at === null
        ? null
        : {
            likedThemes: row.liked_themes,
            dealbreakers: row.dealbreakers,
            pace: row.pace,
            wish: row.wish,
            answeredAt: Number(row.answered_at),
          },
  };
}

/** A new member, with their answer. */
export interface NewMember {
  readonly memberId: string;
  readonly outingId: string;
  readonly role: 'organizer' | 'participant';
  readonly personId: string | null;
  readonly tokenHash: string;
  readonly answer: PartyAnswer;
  readonly answeredAt: number;
}

/**
 * The tables of the party module (`party.*`): the Outing with its Party and
 * Invitation, the replaced links, the members, their answers and their
 * votes. Every statement names the schema; nothing here reads another
 * module's tables.
 */
@Injectable()
export class PartyStore {
  async createOuting(
    tx: Transaction,
    outingId: string,
    organizerPersonId: string,
    invitationToken: string,
    outing: PlannedOuting,
  ): Promise<void> {
    await tx.query(sql`
      insert into party.outing (
        outing_id, organizer_person_id, invitation_token, city_id, start_at, duration_seconds,
        meeting_latitude, meeting_longitude, meeting_point_name, mode, travel_mode)
      values (
        ${outingId}, ${organizerPersonId}, ${invitationToken}, ${outing.cityId}, ${outing.startAt},
        ${outing.durationSeconds}, ${outing.meetingPoint.latitude}, ${outing.meetingPoint.longitude},
        ${outing.meetingPointName}, ${outing.mode}, ${outing.travelMode})`);
  }

  /** The Outing of this Invitation, or `null`; with `lock`, held until the unit of work ends. */
  async outingByToken(
    on: Queryable,
    invitationToken: string,
    lock = false,
  ): Promise<OutingRecord | null> {
    const result = lock
      ? await on.query<OutingRow>(
          sql`select * from party.outing where invitation_token = ${invitationToken} for update`,
        )
      : await on.query<OutingRow>(
          sql`select * from party.outing where invitation_token = ${invitationToken}`,
        );
    const row = result.rows[0];
    return row === undefined ? null : outingOf(row);
  }

  /** The Outing with this identifier, or `null`; with `lock`, held until the unit of work ends. */
  async outingById(on: Queryable, outingId: string, lock = false): Promise<OutingRecord | null> {
    const result = lock
      ? await on.query<OutingRow>(
          sql`select * from party.outing where outing_id = ${outingId} for update`,
        )
      : await on.query<OutingRow>(sql`select * from party.outing where outing_id = ${outingId}`);
    const row = result.rows[0];
    return row === undefined ? null : outingOf(row);
  }

  /** The Outings a person organises, the one that starts first first. */
  async outingsOf(on: Queryable, personId: string): Promise<OutingRecord[]> {
    const result = await on.query<OutingRow>(
      sql`select * from party.outing
          where organizer_person_id = ${personId}
          order by start_at, outing_id`,
    );
    return result.rows.map(outingOf);
  }

  /** True when a replaced link of some Outing had the token of this hash. */
  async isRetired(on: Queryable, hash: string): Promise<boolean> {
    const result = await on.query(
      sql`select 1 from party.retired_invitation where token_hash = ${hash}`,
    );
    return result.rows.length > 0;
  }

  /** Gives the Outing a new link, and keeps the hash of the old one as replaced. */
  async replaceToken(
    tx: Transaction,
    outingId: string,
    oldHash: string,
    newToken: string,
  ): Promise<void> {
    await tx.query(sql`
      insert into party.retired_invitation (token_hash, outing_id)
      values (${oldHash}, ${outingId})
      on conflict (token_hash) do nothing`);
    await tx.query(
      sql`update party.outing set invitation_token = ${newToken} where outing_id = ${outingId}`,
    );
  }

  async members(on: Queryable, outingId: string): Promise<MemberRecord[]> {
    const result = await on.query<MemberRow>(sql`
      select m.member_id, m.position, m.role, m.person_id, m.name, m.language,
             a.liked_themes, a.dealbreakers, a.pace, a.wish, a.answered_at
      from party.member m
      left join party.answer a on a.member_id = m.member_id
      where m.outing_id = ${outingId}
      order by m.position`);
    return result.rows.map(memberOf);
  }

  /** The member of this Outing whose token has this hash, by identifier; `null` for none. */
  async memberByToken(on: Queryable, outingId: string, hash: string): Promise<string | null> {
    const result = await on.query<{ member_id: string }>(sql`
      select member_id from party.member where outing_id = ${outingId} and token_hash = ${hash}`);
    return result.rows[0]?.member_id ?? null;
  }

  async addMember(tx: Transaction, member: NewMember): Promise<void> {
    await tx.query(sql`
      insert into party.member (member_id, outing_id, position, role, person_id, token_hash, name, language)
      values (
        ${member.memberId}, ${member.outingId},
        (select coalesce(max(position), 0) + 1 from party.member where outing_id = ${member.outingId}),
        ${member.role}, ${member.personId}, ${member.tokenHash}, ${member.answer.name},
        ${member.answer.language})`);
    await this.putAnswer(tx, member.memberId, member.answer, member.answeredAt);
  }

  /** Gives a member a new token: the one before speaks for nobody from then on. */
  async putToken(tx: Transaction, memberId: string, hash: string): Promise<void> {
    await tx.query(sql`update party.member set token_hash = ${hash} where member_id = ${memberId}`);
  }

  /** Keeps a member's answer — their name and language with it —, in place of the one before. */
  async putAnswer(
    tx: Transaction,
    memberId: string,
    answer: PartyAnswer,
    answeredAt: number,
  ): Promise<void> {
    await tx.query(sql`
      update party.member set name = ${answer.name}, language = ${answer.language}
      where member_id = ${memberId}`);
    await tx.query(sql`
      insert into party.answer (member_id, liked_themes, dealbreakers, pace, wish, answered_at)
      values (
        ${memberId}, ${JSON.stringify(answer.likedThemes)}::jsonb,
        ${JSON.stringify(answer.dealbreakers)}::jsonb, ${answer.pace}, ${answer.wish}, ${answeredAt})
      on conflict (member_id) do update set
        liked_themes = excluded.liked_themes,
        dealbreakers = excluded.dealbreakers,
        pace = excluded.pace,
        wish = excluded.wish,
        answered_at = excluded.answered_at`);
  }

  async memberCount(on: Queryable, outingId: string): Promise<number> {
    const result = await on.query<{ count: string }>(
      sql`select count(*) as count from party.member where outing_id = ${outingId}`,
    );
    return Number(result.rows[0]?.count ?? 0);
  }

  async votes(on: Queryable, outingId: string): Promise<VoteRecord[]> {
    const result = await on.query<VoteRow>(sql`
      select v.member_id, v.request_id, v.option_number, v.side
      from party.vote v
      join party.member m on m.member_id = v.member_id
      where m.outing_id = ${outingId}`);
    return result.rows.map((row) => ({
      memberId: row.member_id,
      requestId: row.request_id,
      optionNumber: row.option_number,
      side: row.side,
    }));
  }

  /** Keeps the options planned in place of those before, not offered, and discards every vote. */
  async putOptions(
    tx: Transaction,
    outingId: string,
    response: RouteResponse,
    request: RouteRequest,
    plannedAt: number,
  ): Promise<void> {
    await tx.query(sql`
      update party.outing set
        options_request_id = ${response.requestId},
        options_response = ${JSON.stringify(response)}::jsonb,
        options_request = ${JSON.stringify(request)}::jsonb,
        options_planned_at = ${plannedAt},
        options_offered = false
      where outing_id = ${outingId}`);
    await tx.query(sql`
      delete from party.vote
      where member_id in (select member_id from party.member where outing_id = ${outingId})`);
  }

  async offer(tx: Transaction, outingId: string): Promise<void> {
    await tx.query(
      sql`update party.outing set options_offered = true where outing_id = ${outingId}`,
    );
  }

  async putVote(
    tx: Transaction,
    memberId: string,
    requestId: string,
    optionNumber: number,
    side: VoteSide | null,
  ): Promise<void> {
    if (side === null) {
      await tx.query(sql`
        delete from party.vote
        where member_id = ${memberId} and request_id = ${requestId} and option_number = ${optionNumber}`);
      return;
    }
    await tx.query(sql`
      insert into party.vote (member_id, request_id, option_number, side)
      values (${memberId}, ${requestId}, ${optionNumber}, ${side})
      on conflict (member_id, request_id, option_number) do update set
        side = excluded.side, voted_at = now()`);
  }

  async choose(
    tx: Transaction,
    outingId: string,
    optionNumber: number,
    routeId: string,
    versionId: string,
    chosenAt: number,
  ): Promise<void> {
    await tx.query(sql`
      update party.outing set
        chosen_option_number = ${optionNumber},
        chosen_route_id = ${routeId},
        chosen_version_id = ${versionId},
        chosen_at = ${chosenAt}
      where outing_id = ${outingId}`);
  }

  /** Deletes the Outing, and by the cascade its replaced links, members, answers and votes (`PTY-5`). */
  async deleteOuting(tx: Transaction, outingId: string): Promise<void> {
    await tx.query(sql`delete from party.outing where outing_id = ${outingId}`);
  }
}
