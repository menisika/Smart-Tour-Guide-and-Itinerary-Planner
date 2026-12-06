import { Controller } from '@nestjs/common';
import { type JournalAcknowledgement, journalEndpoint } from '@promenade/contracts';

import {
  ApiError,
  Caller,
  Contract,
  Input,
  type InputOf,
  type RequestCaller,
} from '../../../platform/http/index.ts';
import { JournalIntake } from './journal-intake.ts';

/**
 * `POST /api/journal` (ADR-0017, point 2): the entries of the journal of a
 * device in, where each of their streams stands out. Whose entries they are
 * is said by the token, never by a field of an entry (ADR-0017, point 6).
 */
@Controller()
export class JournalController {
  constructor(private readonly intake: JournalIntake) {}

  @Contract(journalEndpoint)
  send(
    @Input() input: InputOf<typeof journalEndpoint>,
    @Caller() caller: RequestCaller,
  ): Promise<JournalAcknowledgement> {
    // The endpoint needs a person: the authentication guard has refused a request without one.
    if (caller.personId === null) {
      throw new ApiError('access.unauthenticated', 'The journal is sent with a token.');
    }
    return this.intake.accept(caller.personId, input.body);
  }
}
