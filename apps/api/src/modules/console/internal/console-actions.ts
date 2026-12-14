import { Inject, Injectable } from '@nestjs/common';

import { type Transaction, UnitOfWork } from '../../../platform/database/index.ts';
import { ApiError, type RequestCaller } from '../../../platform/http/index.ts';
import { AUDIT_LOG, type AuditLog } from '../../identity/index.ts';
import { type CuratorRef, CuratorRefusalError } from '../../places/index.ts';
import type { ActionDone } from '../console.api.ts';

/**
 * How every console endpoint that changes something runs (`ACC-8`; ADR-0019,
 * point 7): in one unit of work, the change and then its one entry of the
 * audit log, so that both are committed or neither is. An action cannot
 * return without saying what to write: its work answers an {@link ActionDone},
 * and the entry is written from it before the transaction ends.
 *
 * A refusal of the places module is answered with its code of the console.
 */
@Injectable()
export class ConsoleActions {
  constructor(
    @Inject(UnitOfWork) private readonly unitOfWork: UnitOfWork,
    @Inject(AUDIT_LOG) private readonly audit: AuditLog,
  ) {}

  async run<Result>(
    caller: RequestCaller,
    note: string | null | undefined,
    work: (tx: Transaction, curator: CuratorRef) => Promise<ActionDone<Result>>,
  ): Promise<Result> {
    const personId = personOf(caller);
    try {
      return await this.unitOfWork.run(async (tx) => {
        const done = await work(tx, { curatorId: personId, note: note ?? null });
        await this.audit.write(tx, {
          actor: { kind: 'person', personId },
          action: done.action,
          entity: done.entity,
          changes: done.changes,
        });
        return done.result;
      });
    } catch (error) {
      throw answered(error);
    }
  }
}

/** The person of a request the guard let through to an internal endpoint. */
export function personOf(caller: RequestCaller): string {
  if (caller.personId === null) {
    // The guard lets no request without a person reach an internal endpoint.
    throw new ApiError('access.refused', 'This endpoint needs an internal role.');
  }
  return caller.personId;
}

/** A refusal of the places module as the console's error, anything else as it is. */
export function answered(error: unknown): unknown {
  return error instanceof CuratorRefusalError ? new ApiError(error.code, error.message) : error;
}
