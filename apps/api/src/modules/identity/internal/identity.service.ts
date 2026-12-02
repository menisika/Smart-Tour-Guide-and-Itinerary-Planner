import { Injectable } from '@nestjs/common';

import { sql, type Transaction } from '../../../platform/database/index.ts';
import type { IdentityApi } from '../identity.api.ts';

/** The longest identifier Firebase Authentication gives a user, and the table accepts. */
const MAX_PERSON_ID_LENGTH = 128;

/**
 * The persons the server remembers (ADR-0019, points 1 and 2): one row per
 * person, written at the first remembered action and never before.
 */
@Injectable()
export class IdentityService implements IdentityApi {
  async ensurePerson(tx: Transaction, personId: string): Promise<void> {
    // A caller's mistake, said here in words: the database would say it by
    // refusing the statement, which rolls the caller's whole unit of work back.
    if (personId.length === 0 || personId.length > MAX_PERSON_ID_LENGTH) {
      throw new Error(
        `A person's identifier is 1 to ${MAX_PERSON_ID_LENGTH} characters, as the identity provider gives it; got ${personId.length}.`,
      );
    }

    // "Unless it exists" is said in the statement, so a second call changes
    // nothing, and of two units of work that insert the same person at once
    // the second waits for the first and then finds the row.
    await tx.query(sql`
      insert into identity.person (person_id)
      values (${personId})
      on conflict (person_id) do nothing
    `);
  }
}
