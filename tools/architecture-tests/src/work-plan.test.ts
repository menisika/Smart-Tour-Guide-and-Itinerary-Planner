import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { repositoryRoot } from './repository.ts';

/**
 * `scripts/check-work-plan.mjs` is what makes the plan's process happen: a
 * step cannot be closed without its review, an increment cannot be closed
 * without the critic's report, and the next one cannot start before that.
 * Each rule is proven here on a small plan that breaks exactly that rule.
 */
const script = join(repositoryRoot, 'scripts/check-work-plan.mjs');
const scratch = mkdtempSync(join(tmpdir(), 'promenade-work-plan-'));
afterAll(() => {
  rmSync(scratch, { recursive: true, force: true });
});

const SPECIFICATION = `# Specification

## 4. Functional requirements

| ID | Requirement | Stage |
|---|---|---|
| RTE-1 | A request states who is going. | S1 |
| OUT-15 | The Outing works without a network. | unavailable functions S1, airplane mode S4 |

## 5. Non-functional requirements

| ID | Requirement | Threshold |
|---|---|---|
| NFR-1 | Every Route shown is feasible. | 100 % |
`;

interface StepOptions {
  readonly status?: string;
  readonly kind?: string;
  readonly dependsOn?: string;
  readonly requirements?: string;
  readonly review?: string;
  readonly title?: string;
  readonly body?: string;
}

function step(id: string, options: StepOptions = {}): string {
  const kind = options.kind ?? 'build';
  return [
    `### ${id} · ${options.title ?? 'A step'}`,
    '',
    `- **Status:** ${options.status ?? 'todo'}`,
    `- **Kind:** ${kind}`,
    `- **Depends on:** ${options.dependsOn ?? '—'}`,
    `- **Requirements:** ${options.requirements ?? '—'}`,
    ...(kind === 'gate' ? [] : ['- **Decisions:** ADR-0006']),
    `- **Review:** ${options.review ?? '—'}`,
    '',
    '**Outcome.** Something a person can see.',
    '',
    '**Done when**',
    '',
    '- It holds.',
    '',
    options.body ?? '**Tasks**\n\n- [ ] Do it.',
    '',
  ].join('\n');
}

function increment(id: string, ...steps: string[]): string {
  return [
    `## ${id} — An increment`,
    '',
    '**Outcome.** It works.',
    '',
    `<!-- generated:increment ${id} -->`,
    '<!-- /generated -->',
    '',
    ...steps,
  ].join('\n');
}

function plan(...increments: string[]): string {
  return [
    '# Plan',
    '',
    '<!-- generated:map -->',
    '<!-- /generated -->',
    '',
    '<!-- generated:board -->',
    '<!-- /generated -->',
    '',
    ...increments,
    '## What only the owner can do',
    '',
    '<!-- generated:owner -->',
    '<!-- /generated -->',
    '',
    '<!-- generated:packages -->',
    '<!-- /generated -->',
    '',
  ].join('\n');
}

/** A plan that passes: both requirements of S1 covered, S4 covered, gates in place. */
function soundPlan(overrides: { first?: StepOptions; firstGate?: StepOptions } = {}): string {
  return plan(
    increment(
      'S1.1',
      step('S1.1-01', { requirements: '`RTE-1`, `OUT-15`, `NFR-1`', ...overrides.first }),
      step('S1.1-99', { kind: 'gate', dependsOn: 'S1.1-01', ...overrides.firstGate }),
    ),
    increment(
      'S4.1',
      step('S4.1-01', { requirements: '`OUT-15`', dependsOn: 'S1.1-99', body: '' }),
      step('S4.1-99', { kind: 'gate', dependsOn: 'S4.1-01', body: '' }),
    ),
  );
}

let run = 0;

/** Regenerates the blocks of the plan, then checks it, as `plan:update` and `lint:plan` do. */
function check(planText: string, reports: readonly string[] = []): { ok: boolean; output: string } {
  run += 1;
  const directory = join(scratch, String(run));
  const reviews = join(directory, 'reviews');
  mkdirSync(reviews, { recursive: true });
  for (const report of reports) writeFileSync(join(reviews, `${report}.md`), '# Report\n');
  const planPath = join(directory, 'plan.md');
  const specPath = join(directory, 'spec.md');
  writeFileSync(planPath, planText);
  writeFileSync(specPath, SPECIFICATION);

  const options = ['--plan', planPath, '--spec', specPath, '--reviews', reviews];
  spawnSync(process.execPath, [script, ...options, '--write'], { encoding: 'utf8' });
  const result = spawnSync(process.execPath, [script, ...options], { encoding: 'utf8' });
  return { ok: result.status === 0, output: `${result.stdout}${result.stderr}` };
}

describe('the work plan is checked', () => {
  it('accepts a sound plan', () => {
    const result = check(soundPlan());
    expect(result.output).toContain('Work plan: 4 steps');
    expect(result.ok).toBe(true);
  });

  it('accepts the plan of this repository', () => {
    const result = spawnSync(process.execPath, [script], { encoding: 'utf8' });
    expect(`${result.stdout}${result.stderr}`).toContain('Work plan:');
    expect(result.status).toBe(0);
  });

  it('refuses a step that is done without a review', () => {
    const result = check(soundPlan({ first: { status: 'done' } }));
    expect(result.ok).toBe(false);
    expect(result.output).toContain('S1.1-01 is done, but its "Review" field is empty');
  });

  it('accepts a step that is done with its review recorded', () => {
    const result = check(soundPlan({ first: { status: 'done', review: '#21 — 3 findings' } }));
    expect(result.ok).toBe(true);
  });

  it('refuses a gate closed without the report of the critic', () => {
    const closed = {
      first: { status: 'done', review: '#21 — none' },
      firstGate: { status: 'done', review: 'docs/reviews/S1.1.md' },
    };
    const without = check(soundPlan(closed));
    expect(without.ok).toBe(false);
    expect(without.output).toContain("the critic's report docs/reviews/S1.1.md does not exist");

    expect(check(soundPlan(closed), ['S1.1']).ok).toBe(true);
  });

  it('refuses a gate closed over an open build step, and lets an open check outlive it', () => {
    const gate = step('S1.1-99', {
      kind: 'gate',
      status: 'done',
      review: 'docs/reviews/S1.1.md',
      dependsOn: 'S1.1-01',
    });
    const tail = increment(
      'S4.1',
      step('S4.1-01', { requirements: '`OUT-15`', body: '' }),
      step('S4.1-99', { kind: 'gate', body: '' }),
    );
    const first = step('S1.1-01', {
      requirements: '`RTE-1`, `OUT-15`, `NFR-1`',
      status: 'done',
      review: '#21',
    });

    const withOpenBuild = check(plan(increment('S1.1', first, step('S1.1-02'), gate), tail), [
      'S1.1',
    ]);
    expect(withOpenBuild.ok).toBe(false);
    expect(withOpenBuild.output).toContain('S1.1-99 closes S1.1, but S1.1-02 is todo');

    const withOpenCheck = check(
      plan(increment('S1.1', first, step('S1.1-02', { kind: 'check' }), gate), tail),
      ['S1.1'],
    );
    expect(withOpenCheck.ok).toBe(true);
  });

  it('refuses work in an increment whose predecessor has an open gate', () => {
    const result = check(
      plan(
        increment(
          'S1.1',
          step('S1.1-01', { requirements: '`RTE-1`, `OUT-15`, `NFR-1`' }),
          step('S1.1-99', { kind: 'gate' }),
        ),
        increment(
          'S4.1',
          step('S4.1-01', { requirements: '`OUT-15`', status: 'in progress', body: '' }),
          step('S4.1-99', { kind: 'gate', body: '' }),
        ),
      ),
    );
    expect(result.ok).toBe(false);
    expect(result.output).toContain('the gate S1.1-99 of S1.1 is not closed');
  });

  it('refuses an increment that does not end with a gate', () => {
    const result = check(
      plan(
        increment(
          'S1.1',
          step('S1.1-99', { kind: 'gate' }),
          step('S1.1-01', { requirements: '`RTE-1`, `OUT-15`, `NFR-1`' }),
        ),
        increment(
          'S4.1',
          step('S4.1-01', { requirements: '`OUT-15`', body: '' }),
          step('S4.1-99', { kind: 'gate', body: '' }),
        ),
      ),
    );
    expect(result.ok).toBe(false);
    expect(result.output).toContain('S1.1: an increment ends with exactly one step of kind "gate"');
  });

  it('refuses a stage closed while one of its steps is open', () => {
    const result = check(
      plan(
        increment(
          'S1.1',
          step('S1.1-01', {
            requirements: '`RTE-1`, `OUT-15`, `NFR-1`',
            status: 'done',
            review: '#21',
          }),
          step('S1.1-02', { kind: 'check' }),
          step('S1.1-99', {
            kind: 'gate',
            title: 'Closing stage S1',
            status: 'done',
            review: 'docs/reviews/S1.1.md',
          }),
        ),
        increment(
          'S4.1',
          step('S4.1-01', { requirements: '`OUT-15`', body: '' }),
          step('S4.1-99', { kind: 'gate', body: '' }),
        ),
      ),
      ['S1.1'],
    );
    expect(result.ok).toBe(false);
    expect(result.output).toContain('S1.1-99 closes stage S1, but S1.1-02 is todo');
  });

  it('refuses a requirement with no step in one of its stages', () => {
    const result = check(
      plan(
        increment(
          'S1.1',
          step('S1.1-01', { requirements: '`RTE-1`, `OUT-15`, `NFR-1`' }),
          step('S1.1-99', { kind: 'gate' }),
        ),
        increment(
          'S4.1',
          step('S4.1-01', { body: '' }),
          step('S4.1-99', { kind: 'gate', body: '' }),
        ),
      ),
    );
    expect(result.ok).toBe(false);
    expect(result.output).toContain('OUT-15: no step of stage S4 covers it');
  });

  it('refuses a requirement the specification does not have', () => {
    const result = check(
      soundPlan({ first: { requirements: '`RTE-1`, `OUT-15`, `NFR-1`, `RTE-99`' } }),
    );
    expect(result.ok).toBe(false);
    expect(result.output).toContain('RTE-99 is not a requirement of the specification');
  });

  it('refuses a dependency that points forward, one that is missing and a cycle', () => {
    const forward = check(soundPlan({ first: { dependsOn: 'S4.1-01' } }));
    expect(forward.ok).toBe(false);
    expect(forward.output).toContain('S1.1-01 depends on S4.1-01, a step of a later increment');

    const missing = check(soundPlan({ first: { dependsOn: 'S1.1-07' } }));
    expect(missing.output).toContain('S1.1-01: depends on S1.1-07, which does not exist');

    const cycle = check(soundPlan({ first: { dependsOn: 'S1.1-99' } }));
    expect(cycle.output).toContain('Dependency cycle');
  });

  it('refuses two lanes of one step that own the same files', () => {
    const lanes = [
      '**Contract first.** The shape of the answer.',
      '',
      '#### api · The endpoint',
      '',
      '- **Owns:** `apps/api/src/modules/planning/**`',
      '',
      '- [ ] Build it.',
      '',
      '#### api · The same module again',
      '',
      '- **Owns:** `apps/api/src/modules/planning/internal/plan.service.ts`',
      '',
      '- [ ] Build it too.',
    ].join('\n');
    const result = check(soundPlan({ first: { body: lanes } }));
    expect(result.ok).toBe(false);
    expect(result.output).toContain('both own');
  });

  it('accepts lanes with separate files, and asks them for a contract and for tasks', () => {
    const lanes = (contract: boolean, task: boolean): string =>
      [
        ...(contract ? ['**Contract first.** The shape of the answer.', ''] : []),
        '#### api · The endpoint',
        '',
        '- **Owns:** `apps/api/src/modules/planning/**`',
        '',
        '- [ ] Build it.',
        '',
        '#### client · The screen',
        '',
        '- **Owns:** `apps/mobile/src/screens/request/**`',
        '',
        task ? '- [ ] Draw it.' : 'Nothing to do.',
      ].join('\n');

    expect(check(soundPlan({ first: { body: lanes(true, true) } })).ok).toBe(true);
    expect(check(soundPlan({ first: { body: lanes(false, true) } })).output).toContain(
      'no "**Contract first.**"',
    );
    expect(check(soundPlan({ first: { body: lanes(true, false) } })).output).toContain(
      'lane "client · The screen": no task',
    );
  });

  it('refuses a lane of an unknown kind and a step with an unknown status', () => {
    const lane = '#### backend · The endpoint\n\n- **Owns:** `apps/api/**`\n\n- [ ] Build it.';
    expect(check(soundPlan({ first: { body: lane } })).output).toContain('is not a lane heading');
    expect(check(soundPlan({ first: { status: 'started' } })).output).toContain(
      'status "started" is not one of',
    );
  });

  it('reports generated blocks that are out of date', () => {
    const directory = join(scratch, 'stale');
    mkdirSync(join(directory, 'reviews'), { recursive: true });
    const planPath = join(directory, 'plan.md');
    const specPath = join(directory, 'spec.md');
    writeFileSync(planPath, soundPlan());
    writeFileSync(specPath, SPECIFICATION);
    const options = [
      '--plan',
      planPath,
      '--spec',
      specPath,
      '--reviews',
      join(directory, 'reviews'),
    ];

    const stale = spawnSync(process.execPath, [script, ...options], { encoding: 'utf8' });
    expect(stale.status).toBe(1);
    expect(stale.stderr).toContain('Run "pnpm plan:update"');

    spawnSync(process.execPath, [script, ...options, '--write'], { encoding: 'utf8' });
    expect(readFileSync(planPath, 'utf8')).toContain('| S1.1-01 | A step | build | todo |');
    expect(spawnSync(process.execPath, [script, ...options]).status).toBe(0);
  });
});
