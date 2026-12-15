import {
  answerInvitationEndpoint,
  type AnsweredInvitation,
  castVoteEndpoint,
  type CastVote,
  choosePartyOptionEndpoint,
  type ChooseOption,
  type CreatedOuting,
  createOutingEndpoint,
  type CreateOuting,
  deleteOutingEndpoint,
  invitationEndpoint,
  offerPartyOptionsEndpoint,
  type OutingList,
  outingsEndpoint,
  type PartyAnswer,
  type PartyView,
  planPartyOptionsEndpoint,
  replaceInvitationEndpoint,
} from '@promenade/contracts';

import { askEndpoint, type ApiAnswer } from './endpoint';

/**
 * What the Party's screens ask the API (`PTY-1…12`), in the types of
 * `contracts`. A screen takes this interface, so that a test hands it answers
 * without a server. Nothing here throws, and nothing here makes a Guest: the
 * Organizer's screen does that before it creates an Outing.
 */
export interface PartyApi {
  create(body: CreateOuting): Promise<ApiAnswer<CreatedOuting>>;
  outings(signal?: AbortSignal): Promise<ApiAnswer<OutingList>>;
  /** The Party through its Invitation; with a member token, as that member sees it. */
  read(
    invitationToken: string,
    memberToken: string | null,
    signal?: AbortSignal,
  ): Promise<ApiAnswer<PartyView>>;
  answer(
    invitationToken: string,
    memberToken: string | null,
    answer: PartyAnswer,
  ): Promise<ApiAnswer<AnsweredInvitation>>;
  vote(invitationToken: string, vote: CastVote): Promise<ApiAnswer<PartyView>>;
  plan(outingId: string): Promise<ApiAnswer<PartyView>>;
  offer(outingId: string, requestId: string): Promise<ApiAnswer<PartyView>>;
  choose(outingId: string, choice: ChooseOption): Promise<ApiAnswer<PartyView>>;
  replaceInvitation(outingId: string): Promise<ApiAnswer<PartyView>>;
  remove(outingId: string): Promise<ApiAnswer<{ readonly deleted: true }>>;
}

const withSignal = (signal: AbortSignal | undefined) => (signal === undefined ? {} : { signal });

/** The Party of the server this build talks to. */
export const partyApi: PartyApi = {
  create: (body) => askEndpoint(createOutingEndpoint, { body }),
  outings: (signal) => askEndpoint(outingsEndpoint, withSignal(signal)),
  read: (invitationToken, memberToken, signal) =>
    askEndpoint(invitationEndpoint, {
      params: { invitationToken },
      query: { member: memberToken ?? undefined },
      ...withSignal(signal),
    }),
  answer: (invitationToken, memberToken, answer) =>
    askEndpoint(answerInvitationEndpoint, {
      params: { invitationToken },
      body: { memberToken, answer },
    }),
  vote: (invitationToken, vote) =>
    askEndpoint(castVoteEndpoint, { params: { invitationToken }, body: vote }),
  plan: (outingId) => askEndpoint(planPartyOptionsEndpoint, { params: { outingId } }),
  offer: (outingId, requestId) =>
    askEndpoint(offerPartyOptionsEndpoint, { params: { outingId }, body: { requestId } }),
  choose: (outingId, choice) =>
    askEndpoint(choosePartyOptionEndpoint, { params: { outingId }, body: choice }),
  replaceInvitation: (outingId) => askEndpoint(replaceInvitationEndpoint, { params: { outingId } }),
  remove: (outingId) => askEndpoint(deleteOutingEndpoint, { params: { outingId } }),
};
