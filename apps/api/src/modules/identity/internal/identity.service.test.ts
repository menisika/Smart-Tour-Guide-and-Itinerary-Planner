import { Global, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';

import { Database, type SqlQuery, type Transaction } from '../../../platform/database/index.ts';
import { IDENTITY_PROVIDER } from '../../../ports/identity-provider/index.ts';
import { InMemoryIdentityProvider } from '../../../ports/identity-provider/testing/in-memory-identity-provider.ts';
import { IDENTITY_API, type IdentityApi, IdentityModule } from '../index.ts';

/**
 * What the module sends, with no database. That two calls — one after the
 * other or at once — leave exactly one record is a promise of the database
 * and is proven against a real one, in `integration/identity.test.ts`.
 */
function recordingTransaction(): { tx: Transaction; sent: SqlQuery[] } {
  const sent: SqlQuery[] = [];
  return {
    sent,
    tx: {
      query: (query: SqlQuery) => {
        sent.push(query);
        return Promise.resolve({ rows: [], rowCount: 0 });
      },
      afterCommit: () => undefined,
      rollbackOnly: () => undefined,
    },
  };
}

/** What the module takes from the platform and the ports, with nothing running. */
@Global()
@Module({
  providers: [
    // Nothing here reads outside the transaction it is given.
    { provide: Database, useValue: { query: () => Promise.reject(new Error('unused')) } },
  ],
  exports: [Database],
})
class Surroundings {}

async function identityApi(): Promise<IdentityApi> {
  const moduleRef = await Test.createTestingModule({
    imports: [Surroundings, IdentityModule],
  })
    // The module brings the provider's port; the provider is the in-memory one here.
    .overrideProvider(IDENTITY_PROVIDER)
    .useValue(new InMemoryIdentityProvider())
    .compile();
  return moduleRef.get<IdentityApi>(IDENTITY_API);
}

describe('ensurePerson', () => {
  it('inserts the person unless the record exists, in the transaction it was given', async () => {
    const identity = await identityApi();
    const { tx, sent } = recordingTransaction();

    await identity.ensurePerson(tx, 'a-person');

    expect(sent).toHaveLength(1);
    expect(sent[0]?.text.replace(/\s+/g, ' ').trim()).toBe(
      'insert into identity.person (person_id) values ($1) on conflict (person_id) do nothing',
    );
    expect(sent[0]?.values).toEqual(['a-person']);
  });

  it('keeps nothing of a person but the identifier: the rest of the row is the defaults of the table', async () => {
    const identity = await identityApi();
    const { tx, sent } = recordingTransaction();

    await identity.ensurePerson(tx, 'a-person');

    expect(sent.flatMap((query) => query.values)).toEqual(['a-person']);
  });

  it.each([
    ['an empty identifier', ''],
    ['an identifier longer than the provider gives', 'x'.repeat(129)],
  ])('refuses %s in words, before anything is sent', async (_what, personId) => {
    const identity = await identityApi();
    const { tx, sent } = recordingTransaction();

    await expect(identity.ensurePerson(tx, personId)).rejects.toThrow(/1 to 128 characters/);
    expect(sent).toEqual([]);
  });

  it('accepts the longest identifier the provider gives', async () => {
    const identity = await identityApi();
    const { tx, sent } = recordingTransaction();

    await identity.ensurePerson(tx, 'x'.repeat(128));

    expect(sent).toHaveLength(1);
  });
});
