import { Controller, Inject } from '@nestjs/common';
import {
  type AuditChanges,
  type ChangeRecord,
  consoleAcceptChangeEndpoint,
  consoleAcceptGroupEndpoint,
  type ConsoleChange,
  consoleChangeEndpoint,
  type ConsoleChanges,
  consoleChangesEndpoint,
  type ConsoleDecisionAnswer,
  consoleDiscardHeldRunEndpoint,
  consoleEditAcceptChangeEndpoint,
  type ConsoleHeldRun,
  type ConsoleHeldRunAnswer,
  consoleHeldRunEndpoint,
  consoleRejectChangeEndpoint,
  consoleReleaseHeldRunEndpoint,
  type HeldRun,
} from '@promenade/contracts';

import {
  ApiError,
  Caller,
  Contract,
  Input,
  type InputOf,
  type RequestCaller,
} from '../../../../platform/http/index.ts';
import {
  CHANGE_QUEUE_API,
  type ChangeQueueApi,
  type PlaceReferrers,
} from '../../../places/index.ts';
import { ROUTE_PLACE_REFERENCES } from '../../../planning/index.ts';
import { changesOfRecords } from '../../console.api.ts';
import { answered, ConsoleActions } from '../console-actions.ts';

/** The before and after of what accepting a group wrote, by Place and attribute. */
function changesOfGroup(records: readonly ChangeRecord[]): AuditChanges {
  const changes: Record<string, { before: unknown; after: unknown }> = {};
  for (const record of records) {
    for (const [attribute, change] of Object.entries(changesOfRecords([record]))) {
      changes[`${record.placeId}:${attribute}`] = change;
    }
  }
  return changes as AuditChanges;
}

/** A held run as its entry of the audit log says it: what it would have done, and its state. */
function changesOfRun(before: HeldRun['state'], run: HeldRun): AuditChanges {
  return {
    state: { before, after: run.state },
    closures: { before: null, after: run.closures.would },
  };
}

/**
 * The queue of Proposed Changes and the held runs in the console (S1.3-08;
 * `PLC-13`, `CUR-12`; ADR-0031, points 12 and 13): reading the queue of a
 * city, one change and one held run; and the Curator's answers — accept,
 * reject, edit and accept, accept a low-risk group, release or discard a
 * held run —, each one unit of work with its entry of the audit log
 * (`ConsoleActions`). A released run's job is launched after that unit of
 * work commits, so that the job finds it released.
 */
@Controller()
export class ConsoleChangesController {
  constructor(
    @Inject(CHANGE_QUEUE_API) private readonly queue: ChangeQueueApi,
    @Inject(ROUTE_PLACE_REFERENCES) private readonly referrers: PlaceReferrers,
    @Inject(ConsoleActions) private readonly actions: ConsoleActions,
  ) {}

  @Contract(consoleChangesEndpoint)
  async changes(@Input() input: InputOf<typeof consoleChangesEndpoint>): Promise<ConsoleChanges> {
    const found = await this.queue.changes(
      input.params.cityId,
      input.query,
      this.referrers,
      new Date(),
    );
    if (found === null) {
      throw new ApiError('console.city-unknown', `No city "${input.params.cityId}".`);
    }
    return found;
  }

  @Contract(consoleChangeEndpoint)
  async change(@Input() input: InputOf<typeof consoleChangeEndpoint>): Promise<ConsoleChange> {
    const found = await this.queue.change(input.params.recordId, this.referrers);
    if (found === null) throw unknownChange(input.params.recordId);
    return found;
  }

  @Contract(consoleAcceptChangeEndpoint)
  async accept(
    @Input() input: InputOf<typeof consoleAcceptChangeEndpoint>,
    @Caller() caller: RequestCaller,
  ): Promise<ConsoleDecisionAnswer> {
    const { recordId } = input.params;
    const records = await this.actions.run(caller, input.body.note, async (tx, curator) => {
      const written = await this.queue.accept(tx, recordId, curator);
      return {
        action: 'change.accept',
        entity: { type: 'place', id: placeOf(written, recordId) },
        changes: { ...changesOfRecords(written), accepted: { before: null, after: recordId } },
        result: written,
      };
    });
    return { records: [...records] };
  }

  @Contract(consoleRejectChangeEndpoint)
  async reject(
    @Input() input: InputOf<typeof consoleRejectChangeEndpoint>,
    @Caller() caller: RequestCaller,
  ): Promise<ConsoleDecisionAnswer> {
    const { recordId } = input.params;
    const records = await this.actions.run(caller, input.body.note, async (tx, curator) => {
      const written = await this.queue.reject(tx, recordId, curator);
      return {
        action: 'change.reject',
        entity: { type: 'place', id: placeOf(written, recordId) },
        changes: { rejected: { before: null, after: recordId } },
        result: written,
      };
    });
    return { records: [...records] };
  }

  @Contract(consoleEditAcceptChangeEndpoint)
  async editAndAccept(
    @Input() input: InputOf<typeof consoleEditAcceptChangeEndpoint>,
    @Caller() caller: RequestCaller,
  ): Promise<ConsoleDecisionAnswer> {
    const { recordId } = input.params;
    const records = await this.actions.run(caller, input.body.note, async (tx, curator) => {
      const written = await this.queue.editAndAccept(tx, recordId, input.body.value, curator);
      return {
        action: 'change.edit-accept',
        entity: { type: 'place', id: placeOf(written, recordId) },
        changes: { ...changesOfRecords(written), rejected: { before: null, after: recordId } },
        result: written,
      };
    });
    return { records: [...records] };
  }

  @Contract(consoleAcceptGroupEndpoint)
  async acceptGroup(
    @Input() input: InputOf<typeof consoleAcceptGroupEndpoint>,
    @Caller() caller: RequestCaller,
  ): Promise<ConsoleDecisionAnswer> {
    const { groupId, recordIds } = input.body;
    const records = await this.actions.run(caller, input.body.note, async (tx, curator) => {
      const written = await this.queue.acceptGroup(tx, groupId, recordIds, curator);
      return {
        action: 'change.accept-group',
        entity: { type: 'change-group', id: groupId },
        changes: changesOfGroup(written),
        result: written,
      };
    });
    return { records: [...records] };
  }

  @Contract(consoleHeldRunEndpoint)
  async heldRun(@Input() input: InputOf<typeof consoleHeldRunEndpoint>): Promise<ConsoleHeldRun> {
    const found = await this.queue.heldRun(input.params.heldRunId);
    if (found === null) {
      throw new ApiError('console.held-run-unknown', `No held run "${input.params.heldRunId}".`);
    }
    return found;
  }

  @Contract(consoleReleaseHeldRunEndpoint)
  async release(
    @Input() input: InputOf<typeof consoleReleaseHeldRunEndpoint>,
    @Caller() caller: RequestCaller,
  ): Promise<ConsoleHeldRunAnswer> {
    const { heldRunId } = input.params;
    const now = new Date();
    const run = await this.actions.run(caller, input.body.note, async (tx, curator) => {
      const released = await this.queue.releaseHeldRun(tx, heldRunId, curator, now);
      return {
        action: 'run.release',
        entity: { type: 'held-run', id: heldRunId },
        changes: changesOfRun('held', released),
        result: released,
      };
    });
    try {
      const launch = await this.queue.launchRelease(heldRunId, now);
      return { run, launch: { launchId: launch.launchId, launched: launch.launched } };
    } catch (error) {
      throw answered(error);
    }
  }

  @Contract(consoleDiscardHeldRunEndpoint)
  async discard(
    @Input() input: InputOf<typeof consoleDiscardHeldRunEndpoint>,
    @Caller() caller: RequestCaller,
  ): Promise<ConsoleHeldRunAnswer> {
    const { heldRunId } = input.params;
    const run = await this.actions.run(caller, input.body.note, async (tx, curator) => {
      const discarded = await this.queue.discardHeldRun(tx, heldRunId, curator, new Date());
      return {
        action: 'run.discard',
        entity: { type: 'held-run', id: heldRunId },
        changes: changesOfRun('held', discarded),
        result: discarded,
      };
    });
    return { run, launch: null };
  }
}

/** The Place the records of an answer are of. */
function placeOf(records: readonly ChangeRecord[], recordId: string): string {
  const [first] = records;
  if (first === undefined) throw unknownChange(recordId);
  return first.placeId;
}

function unknownChange(recordId: string): ApiError {
  return new ApiError('console.change-unknown', `No change record "${recordId}".`);
}
