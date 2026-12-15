import { createHash } from 'node:crypto';

import type { WorkflowDefinition, WorkflowJson } from '../workflows.api.ts';

/**
 * The test workflow of ADR-0027, point 7 and ADR-0012, point 8: five steps,
 * each writing its output under the hash of its content into a table of the
 * test's own (`workflow_test.output`), each output naming the one before it —
 * so a step run twice writes the same row again and adds nothing, and an
 * output missing, extra or out of order shows. Every attempt of a step is
 * also written down (`workflow_test.attempt`), so that a test sees which
 * step a killed worker ran again.
 *
 * Plain TypeScript with no decorator: a test runs it in a process of its own
 * with Node.js alone (`test-worker.ts`).
 */

/** What runs a statement: a pool of `pg`. */
export interface TestQueryable {
  query(text: string, values?: readonly unknown[]): Promise<unknown>;
}

export const TEST_WORKFLOW = { module: 'testing', workflow: 'five-steps' } as const;
export const TEST_STEPS = 5;

/** Creates the test's tables in the scratch database. */
export const TEST_TABLES = `
  create schema if not exists workflow_test;
  create table if not exists workflow_test.output (
    hash text primary key, label text not null, step int not null, content text not null);
  create table if not exists workflow_test.attempt (
    attempt_id bigint generated always as identity primary key,
    label text not null, step int not null);
`;

/** The content of one step's output: what it is, and the output before it. */
export function outputOf(
  label: string,
  step: number,
  previous: string | null,
): { readonly hash: string; readonly content: string } {
  const content = JSON.stringify({ label, step, previous });
  return { hash: createHash('sha256').update(content).digest('hex'), content };
}

/** The five outputs a whole execution writes, in order. */
export function expectedOutputs(label: string): readonly string[] {
  const hashes: string[] = [];
  for (let step = 1; step <= TEST_STEPS; step += 1) {
    hashes.push(outputOf(label, step, hashes.at(-1) ?? null).hash);
  }
  return hashes;
}

/** Where a test stops the worker: inside a step, after its output is written and before the library records it. */
export interface StopPoint {
  readonly label: string;
  readonly step: number;
  /** Runs there: a test's kill, or a pause. */
  readonly at: () => Promise<void>;
}

function labelOf(input: WorkflowJson): string {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('The test workflow takes { label }.');
  }
  const label = (input as Readonly<Record<string, WorkflowJson>>)['label'];
  if (typeof label !== 'string') throw new Error('The test workflow takes { label }.');
  return label;
}

export function fiveStepWorkflow(
  database: TestQueryable,
  stop: StopPoint | null = null,
): WorkflowDefinition {
  return {
    ...TEST_WORKFLOW,
    async run(input, steps) {
      const label = labelOf(input);
      let previous: string | null = null;
      for (let step = 1; step <= TEST_STEPS; step += 1) {
        const before = previous;
        previous = await steps.run(`step-${String(step)}`, async () => {
          await database.query('insert into workflow_test.attempt (label, step) values ($1, $2)', [
            label,
            step,
          ]);
          const output = outputOf(label, step, before);
          await database.query(
            `insert into workflow_test.output (hash, label, step, content) values ($1, $2, $3, $4)
             on conflict (hash) do nothing`,
            [output.hash, label, step, output.content],
          );
          if (stop !== null && stop.label === label && stop.step === step) await stop.at();
          return output.hash;
        });
      }
    },
  };
}
