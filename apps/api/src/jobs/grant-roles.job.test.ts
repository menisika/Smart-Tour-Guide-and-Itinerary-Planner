import type { INestApplicationContext } from '@nestjs/common';
import type { InternalRole } from '@promenade/contracts';
import { describe, expect, it } from 'vitest';

import { createGrantRolesJob, type RoleGranter, UnknownAccountError } from './grant-roles.job.ts';

const app = {} as INestApplicationContext;

/** An identity provider with one account, and the grants the job asked for. */
function granter(): RoleGranter & {
  grants: { personId: string; roles: readonly InternalRole[] }[];
} {
  const held = new Map<string, Set<InternalRole>>();
  const grants: { personId: string; roles: readonly InternalRole[] }[] = [];
  return {
    grants,
    personByAddress: (address) =>
      Promise.resolve(address.toLowerCase() === 'owner@example.test' ? 'owner-uid' : null),
    grant: (personId, roles) => {
      grants.push({ personId, roles });
      const now = held.get(personId) ?? new Set();
      const added = roles.filter((role) => !now.has(role));
      for (const role of roles) now.add(role);
      held.set(personId, now);
      return Promise.resolve(added);
    },
  };
}

describe('the job grant-roles', () => {
  it('grants the first Administrator and Curator roles to the person of an account named by its address', async () => {
    const doubles = granter();
    await createGrantRolesJob(() => doubles).run(app, ['Owner@example.test']);

    expect(doubles.grants).toEqual([
      { personId: 'owner-uid', roles: ['administrator', 'curator'] },
    ]);
  });

  it('grants the roles named, each once, to an account named by its identifier', async () => {
    const doubles = granter();
    await createGrantRolesJob(() => doubles).run(app, ['some-uid', 'moderator', 'moderator']);

    expect(doubles.grants).toEqual([{ personId: 'some-uid', roles: ['moderator'] }]);
  });

  it('refuses an address no account has, and grants nothing', async () => {
    const doubles = granter();
    await expect(
      createGrantRolesJob(() => doubles).run(app, ['nobody@example.test']),
    ).rejects.toBeInstanceOf(UnknownAccountError);
    expect(doubles.grants).toEqual([]);
  });

  it('refuses a word that is no role, and no account at all', async () => {
    const doubles = granter();
    const job = createGrantRolesJob(() => doubles);

    await expect(job.run(app, ['owner@example.test', 'owner'])).rejects.toThrow(/no internal role/);
    await expect(job.run(app, [])).rejects.toThrow(/Usage: job grant-roles/);
    expect(doubles.grants).toEqual([]);
  });
});
