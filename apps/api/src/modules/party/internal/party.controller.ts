import { Controller } from '@nestjs/common';
import {
  type AnsweredInvitation,
  answerInvitationEndpoint,
  castVoteEndpoint,
  choosePartyOptionEndpoint,
  type CreatedOuting,
  createOutingEndpoint,
  deleteOutingEndpoint,
  invitationEndpoint,
  offerPartyOptionsEndpoint,
  type OutingList,
  outingsEndpoint,
  type PartyView,
  planPartyOptionsEndpoint,
  replaceInvitationEndpoint,
} from '@promenade/contracts';

import {
  ApiError,
  Caller,
  Contract,
  Input,
  type InputOf,
  type RequestCaller,
} from '../../../platform/http/index.ts';
import { PartyService } from './party.service.ts';

/** The person of a request to an endpoint that needs one: the authentication guard refused any other. */
function personOf(caller: RequestCaller): string {
  if (caller.personId === null) {
    throw new ApiError('access.unauthenticated', 'An Outing is created with a token.');
  }
  return caller.personId;
}

/**
 * The Party over HTTP (`PTY-1…12`; S1.11-01): the Organizer's endpoints
 * under `/api/outings`, with their person's token, and the Invitation's
 * under `/api/invitations/:invitationToken`, with no token at all — a member
 * is known by the member token their browser keeps.
 */
@Controller()
export class PartyController {
  constructor(private readonly party: PartyService) {}

  @Contract(createOutingEndpoint)
  create(
    @Input() input: InputOf<typeof createOutingEndpoint>,
    @Caller() caller: RequestCaller,
  ): Promise<CreatedOuting> {
    return this.party.create(personOf(caller), input.body);
  }

  @Contract(outingsEndpoint)
  outings(@Caller() caller: RequestCaller): Promise<OutingList> {
    return this.party.outings(personOf(caller));
  }

  @Contract(deleteOutingEndpoint)
  delete(
    @Input() input: InputOf<typeof deleteOutingEndpoint>,
    @Caller() caller: RequestCaller,
  ): Promise<{ deleted: true }> {
    return this.party.delete(input.params.outingId, caller);
  }

  @Contract(replaceInvitationEndpoint)
  replaceInvitation(
    @Input() input: InputOf<typeof replaceInvitationEndpoint>,
    @Caller() caller: RequestCaller,
  ): Promise<PartyView> {
    return this.party.replaceInvitation(input.params.outingId, caller);
  }

  @Contract(planPartyOptionsEndpoint)
  planOptions(
    @Input() input: InputOf<typeof planPartyOptionsEndpoint>,
    @Caller() caller: RequestCaller,
  ): Promise<PartyView> {
    return this.party.planOptions(input.params.outingId, caller);
  }

  @Contract(offerPartyOptionsEndpoint)
  offer(
    @Input() input: InputOf<typeof offerPartyOptionsEndpoint>,
    @Caller() caller: RequestCaller,
  ): Promise<PartyView> {
    return this.party.offer(input.params.outingId, input.body.requestId, caller);
  }

  @Contract(choosePartyOptionEndpoint)
  choose(
    @Input() input: InputOf<typeof choosePartyOptionEndpoint>,
    @Caller() caller: RequestCaller,
  ): Promise<PartyView> {
    return this.party.choose(input.params.outingId, input.body, caller);
  }

  @Contract(invitationEndpoint)
  invitation(
    @Input() input: InputOf<typeof invitationEndpoint>,
    @Caller() caller: RequestCaller,
  ): Promise<PartyView> {
    return this.party.invitation(input.params.invitationToken, input.query.member, caller);
  }

  @Contract(answerInvitationEndpoint)
  answer(
    @Input() input: InputOf<typeof answerInvitationEndpoint>,
    @Caller() caller: RequestCaller,
  ): Promise<AnsweredInvitation> {
    return this.party.answer(input.params.invitationToken, input.body, caller);
  }

  @Contract(castVoteEndpoint)
  vote(
    @Input() input: InputOf<typeof castVoteEndpoint>,
    @Caller() caller: RequestCaller,
  ): Promise<PartyView> {
    return this.party.vote(input.params.invitationToken, input.body, caller);
  }
}
