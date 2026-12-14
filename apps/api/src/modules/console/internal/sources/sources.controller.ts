import { Controller, Inject } from '@nestjs/common';
import {
  type AuditAction,
  type ConsoleCheckRuns,
  type ConsoleCheckStartAnswer,
  consoleChangeCheckEndpoint,
  consoleCheckRunsEndpoint,
  consoleDecideDoubtfulEndpoint,
  type ConsoleDoubtfulAnswer,
  type ConsoleFreshnessCheck,
  type ConsoleFreshnessChecks,
  consoleFreshnessChecksEndpoint,
  type ConsoleSources,
  consoleSourcesEndpoint,
  consoleStartCheckEndpoint,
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
  FRESHNESS_CHECKS_API,
  type FreshnessChecksApi,
  SOURCES_API,
  type SourcesApi,
  UnknownFreshnessCheckError,
} from '../../../places/index.ts';
import { ConsoleActions } from '../console-actions.ts';

/** A doubtful pair that is not open any more: nothing was decided, and nothing is written to the log. */
class PairNotOpen extends Error {
  constructor() {
    super('The doubtful pair is not open.');
    this.name = 'PairNotOpen';
  }
}

function unknownCheck(checkId: string): ApiError {
  return new ApiError('console.check-unknown', `No Freshness Check "${checkId}".`);
}

/**
 * The Sources tab of the console (S1.3-08; `CUR-12`; ADR-0030, points 7, 10,
 * 11; ADR-0031, points 15 and 21): the Sources of a city from the ledger of
 * runs with its coverage and doubtful matches, and the table of Freshness
 * Checks with their runs. A decision on a doubtful pair, a switch, an
 * interval and a start by hand each write one entry of the audit log in the
 * transaction of what they change (`ConsoleActions`); a refusal writes none.
 */
@Controller()
export class ConsoleSourcesController {
  constructor(
    @Inject(SOURCES_API) private readonly sources: SourcesApi,
    @Inject(FRESHNESS_CHECKS_API) private readonly checks: FreshnessChecksApi,
    @Inject(ConsoleActions) private readonly actions: ConsoleActions,
  ) {}

  @Contract(consoleSourcesEndpoint)
  async sourcesOfCity(
    @Input() input: InputOf<typeof consoleSourcesEndpoint>,
  ): Promise<ConsoleSources> {
    const found = await this.sources.sources(input.params.cityId);
    if (found === null) {
      throw new ApiError('console.city-unknown', `No city "${input.params.cityId}".`);
    }
    return found;
  }

  @Contract(consoleDecideDoubtfulEndpoint)
  async decide(
    @Input() input: InputOf<typeof consoleDecideDoubtfulEndpoint>,
    @Caller() caller: RequestCaller,
  ): Promise<ConsoleDoubtfulAnswer> {
    const { sourceId, recordId, placeId, decision, note } = input.body;
    try {
      return await this.actions.run(caller, note, async (tx, curator) => {
        const decided = await this.sources.decideDoubtful(
          tx,
          { sourceId, recordId, placeId },
          decision,
          curator,
        );
        if (!decided) throw new PairNotOpen();
        return {
          action: decision === 'same' ? 'match.same' : 'match.different',
          entity: { type: 'doubtful-match', id: `${sourceId}:${recordId}` },
          changes: { place: { before: null, after: placeId } },
          result: { decided: true },
        };
      });
    } catch (error) {
      if (error instanceof PairNotOpen) return { decided: false };
      throw error;
    }
  }

  @Contract(consoleFreshnessChecksEndpoint)
  freshnessChecks(): Promise<ConsoleFreshnessChecks> {
    return this.sources.freshnessChecks(new Date());
  }

  @Contract(consoleCheckRunsEndpoint)
  async runs(@Input() input: InputOf<typeof consoleCheckRunsEndpoint>): Promise<ConsoleCheckRuns> {
    const found = await this.sources.checkRuns(input.params.checkId);
    if (found === null) throw unknownCheck(input.params.checkId);
    return found;
  }

  @Contract(consoleChangeCheckEndpoint)
  async change(
    @Input() input: InputOf<typeof consoleChangeCheckEndpoint>,
    @Caller() caller: RequestCaller,
  ): Promise<ConsoleFreshnessCheck> {
    const { checkId } = input.params;
    const { enabled, everyDays, note } = input.body;
    return this.actions.run(caller, note, async (tx) => {
      const changed = await this.sources.changeCheck(
        tx,
        checkId,
        {
          ...(enabled === undefined ? {} : { enabled }),
          ...(everyDays === undefined ? {} : { everyDays }),
        },
        new Date(),
      );
      if (changed === null) throw unknownCheck(checkId);
      const { before, after } = changed;
      // A switch is the action when the request switches; otherwise the interval is.
      const action: AuditAction =
        enabled === undefined ? 'check.interval' : enabled ? 'check.switch-on' : 'check.switch-off';
      return {
        action,
        entity: { type: 'freshness-check', id: checkId },
        changes: {
          ...(enabled === undefined
            ? {}
            : { enabled: { before: before.enabled, after: after.enabled } }),
          ...(everyDays === undefined
            ? {}
            : {
                everyDays: { before: before.everyDays, after: after.everyDays },
                nextRunAt: { before: before.nextRunAt, after: after.nextRunAt },
              }),
        },
        result: after,
      };
    });
  }

  @Contract(consoleStartCheckEndpoint)
  async start(
    @Input() input: InputOf<typeof consoleStartCheckEndpoint>,
    @Caller() caller: RequestCaller,
  ): Promise<ConsoleCheckStartAnswer> {
    const { checkId } = input.params;
    // The launch first: one that fails writes nothing to the log.
    const launch = await this.checks.startByHand(checkId, new Date()).catch((error: unknown) => {
      throw error instanceof UnknownFreshnessCheckError ? unknownCheck(checkId) : error;
    });
    return this.actions.run(caller, input.body.note, () =>
      Promise.resolve({
        action: 'check.start' as const,
        entity: { type: 'freshness-check' as const, id: checkId },
        changes: { launch: { before: null, after: launch.launchId } },
        result: {
          checkId,
          launch: { launchId: launch.launchId, launched: launch.launched },
        },
      }),
    );
  }
}
