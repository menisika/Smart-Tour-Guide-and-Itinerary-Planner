/**
 * Many scripts in a row, and what they found together.
 */
import { ROUTES_JOURNAL_STREAM } from '@promenade/contracts';

import type { AnyEntryKind, StoredRequest } from './entry-kind.ts';
import { generateScript, type FaultKind, type Script, type ScriptOptions } from './script.ts';
import type { Runner, Verdict } from './run-script.ts';

export interface SuiteSettings extends Omit<ScriptOptions, 'seed'> {
  readonly firstSeed: number;
  readonly scripts: number;
  /** Stops after the first script that fails, as a developer repeating a failure wants. */
  readonly stopAtFirstFailure?: boolean;
}

export interface SuiteResult {
  readonly verdicts: readonly Verdict[];
  readonly failed: readonly Verdict[];
  readonly totals: {
    readonly actions: number;
    readonly batches: number;
    readonly deviceKills: number;
    readonly serverKills: number;
    readonly twoPhoneScripts: number;
    readonly faults: Readonly<Partial<Record<FaultKind, number>>>;
  };
}

export async function runScripts(runner: Runner, settings: SuiteSettings): Promise<SuiteResult> {
  const verdicts: Verdict[] = [];
  for (let index = 0; index < settings.scripts; index += 1) {
    const script = generateScript({ ...settings, seed: settings.firstSeed + index });
    const verdict = await runner.run(script);
    verdicts.push(verdict);
    if (settings.stopAtFirstFailure === true && verdict.discrepancies.length > 0) break;
  }
  const faults: Partial<Record<FaultKind, number>> = {};
  for (const verdict of verdicts) {
    for (const [kind, count] of Object.entries(verdict.stats.faults) as [FaultKind, number][]) {
      faults[kind] = (faults[kind] ?? 0) + count;
    }
  }
  const sum = (of: (verdict: Verdict) => number) =>
    verdicts.reduce((total, verdict) => total + of(verdict), 0);
  return {
    verdicts,
    failed: verdicts.filter((verdict) => verdict.discrepancies.length > 0),
    totals: {
      actions: sum((verdict) => verdict.stats.actions),
      batches: sum((verdict) => verdict.stats.batches),
      deviceKills: sum((verdict) => verdict.stats.deviceKills),
      serverKills: sum((verdict) => verdict.stats.serverKills),
      twoPhoneScripts: sum((verdict) => (verdict.stats.devices > 1 ? 1 : 0)),
      faults,
    },
  };
}

/** What a failure prints: each failed script by its seed, which repeats it, and what it found. */
export function describeFailures(result: SuiteResult): string {
  return result.failed
    .map((verdict) =>
      [
        `script ${verdict.seed} (${verdict.stats.actions} actions on ${verdict.stats.devices} phone(s), ${verdict.stats.batches} batches, faults ${JSON.stringify(verdict.stats.faults)}):`,
        ...verdict.discrepancies.map((difference) => `  ${difference.kind}: ${difference.what}`),
      ].join('\n'),
    )
    .join('\n');
}

/**
 * A Route saved on the phone, whose process is killed after the server has
 * applied the batch and before the answer arrives (S1.2-01, "Done when").
 */
export function savedThenKilledScript(
  kinds: readonly AnyEntryKind[],
  request: StoredRequest,
  instant: number,
): Script {
  const kind = kinds.find((item) => item.entryTypes.includes('route.version-created'));
  if (kind === undefined) throw new Error('No kind of the registry saves Routes.');
  const state = kind.initial();
  const action = {
    type: 'route.version-created',
    version: 1,
    payload: {
      routeId: crypto.randomUUID(),
      versionId: crypto.randomUUID(),
      parentVersionId: null,
      createdAt: instant,
      requestId: request.requestId,
      optionNumber: 0,
    },
  };
  kind.apply(state, action);
  const draft = kind.draft(action);
  if (draft.stream !== ROUTES_JOURNAL_STREAM)
    throw new Error('A save travels in the stream of saved Routes.');
  return {
    seed: 0,
    devices: 1,
    steps: [
      { kind: 'act', device: 0, entryKind: kind.name, draft },
      { kind: 'send', device: 0, batchSize: 1 },
    ],
    faults: new Map([[0, { kind: 'kill-device-after-server' }]]),
    expected: new Map([[kind.name, state]]),
  };
}
