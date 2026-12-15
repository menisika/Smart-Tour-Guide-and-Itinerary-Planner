import {
  consoleChangeEndpoint,
  consoleChangesEndpoint,
  consoleCheckRunsEndpoint,
  consoleDecisionAnswerSchema,
  consoleFreshnessChecksEndpoint,
  consoleHeldRunEndpoint,
  consoleHistoryEndpoint,
  consoleSourcesEndpoint,
  consoleWebsitesEndpoint,
} from '@promenade/contracts';
import { describe, expect, it } from 'vitest';

import { checks, mapRuns, sources, websites } from '../sources/testing/sources-answers.ts';
import {
  appliedDetail,
  closure,
  closureDetail,
  decided,
  emptyQueue,
  heldDetail,
  historyOf,
  hoursDetail,
  queue,
  refusedDetail,
} from './testing/changes-answers.ts';

/**
 * The canned answers of the queues' browser tests are what the API may
 * answer: each parses with its endpoint's schema, as the console's client
 * parses every answer. A canned answer that drifts from the contract fails
 * here, with the field, and not as a screen that never loads.
 */
describe('the answers the queues are tested on', () => {
  it.each([
    ['the queue', consoleChangesEndpoint.response, queue],
    ['the empty queue', consoleChangesEndpoint.response, emptyQueue],
    ['a closure', consoleChangeEndpoint.response, closureDetail],
    ['hours with another origin', consoleChangeEndpoint.response, hoursDetail],
    ['an accepted change whose undo is refused', consoleChangeEndpoint.response, refusedDetail],
    ['a change applied without a person', consoleChangeEndpoint.response, appliedDetail],
    ['a held run', consoleHeldRunEndpoint.response, heldDetail],
    ['a history', consoleHistoryEndpoint.response, historyOf('61', closure)],
    ['what an answer wrote', consoleDecisionAnswerSchema, decided('accepted')],
    ['the Sources', consoleSourcesEndpoint.response, sources],
    ['the Freshness Checks', consoleFreshnessChecksEndpoint.response, checks],
    ['the runs of the map', consoleCheckRunsEndpoint.response, mapRuns],
    ['the websites', consoleWebsitesEndpoint.response, websites],
  ])('%s parse with the contract', (_what, schema, answer) => {
    const parsed = schema.safeParse(answer);
    expect(parsed.success, parsed.success ? '' : JSON.stringify(parsed.error.issues, null, 2)).toBe(
      true,
    );
  });
});
