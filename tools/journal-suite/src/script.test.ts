import { journalEntryTypes, readJournalEntry } from '@promenade/contracts';
import { describe, expect, it } from 'vitest';

import { entryKinds } from './registry.ts';
import { generateScript, type Script, type ScriptOptions } from './script.ts';

const options = (seed: number): ScriptOptions => ({
  seed,
  kinds: entryKinds,
  requests: [{ requestId: '0b6c8f4e-4a2d-4c1b-9f3e-2d7a1c5e8b90', options: 3 }],
  maxActions: 30,
  faultPercent: 30,
  serverKillPercent: 50,
  serverKillOffsets: [-400, 30],
  firstInstant: 1_900_000_000,
});

const printed = (script: Script) =>
  JSON.stringify({ ...script, faults: [...script.faults], expected: [...script.expected.keys()] });

describe('the kinds of entry', () => {
  it('cover every type of entry the contract accepts, each type once', () => {
    const covered = entryKinds.flatMap((kind) => kind.entryTypes);
    expect([...covered].sort()).toEqual([...journalEntryTypes].sort());
    expect(new Set(entryKinds.map((kind) => kind.name)).size).toBe(entryKinds.length);
  });
});

describe('a script', () => {
  it('is the same for the same seed, and another for another seed', () => {
    expect(printed(generateScript(options(5)))).toBe(printed(generateScript(options(5))));
    expect(printed(generateScript(options(5)))).not.toBe(printed(generateScript(options(6))));
  });

  it('writes only entries the contract accepts, and names only Routes it saved before', () => {
    for (let seed = 0; seed < 200; seed += 1) {
      const saved = new Set<string>();
      for (const step of generateScript(options(seed)).steps) {
        if (step.kind !== 'act') continue;
        expect(readJournalEntry(step.draft)).toMatchObject({ ok: true });
        const routeId = String(step.draft.payload['routeId']);
        if (
          step.draft.type === 'route.version-created' &&
          step.draft.payload['parentVersionId'] === null
        ) {
          expect(saved.has(routeId)).toBe(false);
          saved.add(routeId);
        } else {
          expect(saved.has(routeId)).toBe(true);
        }
      }
    }
  });

  it('meets a fault within its first three batches, and makes later actions later', () => {
    for (let seed = 0; seed < 200; seed += 1) {
      const script = generateScript(options(seed));
      expect([0, 1, 2].some((batch) => script.faults.has(batch))).toBe(true);

      const instants = script.steps.flatMap((step) =>
        step.kind === 'act'
          ? [
              Number(
                step.draft.payload['createdAt'] ??
                  step.draft.payload['renamedAt'] ??
                  step.draft.payload['deletedAt'],
              ),
            ]
          : [],
      );
      expect(instants).toEqual([...instants].sort((left, right) => left - right));
      expect(new Set(instants).size).toBe(instants.length);
    }
  });
});
