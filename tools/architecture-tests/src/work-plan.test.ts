import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { repositoryRoot } from './repository.ts';

/**
 * `scripts/check-work-plan.mjs` is what makes the plan's process leave traces:
 * a step cannot be closed with a task open, a stage cannot be closed without
 * the outcome of the front review of its screens, and no step of a later
 * increment starts while an earlier gate is open. Since 14 December 2026 an
 * increment needs no gate of its own; a stage still ends with one. Each rule
 * is proven here on a small plan that breaks exactly that rule.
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
  readonly asked?: string;
  readonly dropped?: string;
  readonly title?: string;
  readonly body?: string;
  readonly decisions?: boolean;
}

function step(id: string, options: StepOptions = {}): string {
  const kind = options.kind ?? 'build';
  const status = options.status ?? 'todo';
  const tick = status === 'done' ? 'x' : ' ';
  return [
    `### ${id} · ${options.title ?? 'A step'}`,
    '',
    `- **Status:** ${status}`,
    `- **Kind:** ${kind}`,
    `- **Depends on:** ${options.dependsOn ?? '—'}`,
    `- **Requirements:** ${options.requirements ?? '—'}`,
    ...(kind === 'gate' || options.decisions === false ? [] : ['- **Decisions:** ADR-0006']),
    // Since 14 December 2026 a build step has neither field; those closed before keep theirs.
    ...(options.review === undefined ? [] : [`- **Review:** ${options.review}`]),
    ...(options.asked === undefined ? [] : [`- **Asked:** ${options.asked}`]),
    ...(options.dropped === undefined ? [] : [`- **Dropped:** ${options.dropped}`]),
    '',
    '**Outcome.** Something a person can see.',
    '',
    '**Done when**',
    '',
    '- It holds.',
    '',
    options.body ?? `**Tasks**\n\n- [${tick}] Do it.`,
    '',
  ].join('\n');
}

/** A step that was closed as the rules ask: done, with every task ticked. */
const closed = (extra: StepOptions = {}): StepOptions => ({ status: 'done', ...extra });

/** A gate that was closed as the rules ask, with the outcome of its front review. */
const closedGate = (increment: string, extra: StepOptions = {}): StepOptions => ({
  kind: 'gate',
  status: 'done',
  review: `Front review: 6.5 → 8.5 / 10, 4 findings — 3 corrected, 1 answered — docs/reviews/${increment}.md`,
  ...extra,
});

const NO_SCREENS = 'No screens were built — nothing to review';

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

const REQUIREMENTS = '`RTE-1`, `OUT-15`, `NFR-1`';

interface Overrides {
  readonly first?: StepOptions;
  readonly firstExtra?: string[];
  /** `null` leaves the first increment without a gate. */
  readonly firstGate?: StepOptions | null;
  readonly second?: StepOptions;
  readonly secondExtra?: string[];
  /** `null` leaves the stage's last increment without its gate. */
  readonly secondGate?: StepOptions | null;
  readonly beta?: StepOptions;
  readonly betaGate?: StepOptions;
}

const betaIncrement = (beta: StepOptions = {}, betaGate: StepOptions = {}): string =>
  increment(
    'S4.1',
    step('S4.1-01', { requirements: '`OUT-15`', body: '', ...beta }),
    step('S4.1-99', { kind: 'gate', title: 'Closing stage S4', body: '', ...betaGate }),
  );

/**
 * A plan that passes: two increments of S1, the second closing the stage, and
 * one of S4. The first increment keeps a gate of its own, as those of S2–S5
 * still do. Each test changes one thing in it.
 */
function soundPlan(overrides: Overrides = {}): string {
  return plan(
    increment(
      'S1.1',
      step('S1.1-01', { requirements: REQUIREMENTS, ...overrides.first }),
      ...(overrides.firstExtra ?? []),
      ...(overrides.firstGate === null
        ? []
        : [step('S1.1-99', { kind: 'gate', dependsOn: 'S1.1-01', ...overrides.firstGate })]),
    ),
    increment(
      'S1.2',
      step('S1.2-01', { dependsOn: 'S1.1-01', ...overrides.second }),
      ...(overrides.secondExtra ?? []),
      ...(overrides.secondGate === null
        ? []
        : [step('S1.2-99', { kind: 'gate', title: 'Closing stage S1', ...overrides.secondGate })]),
    ),
    betaIncrement(overrides.beta, overrides.betaGate),
  );
}

let run = 0;

/** Regenerates the blocks of the plan, then checks it, as `plan:update` and `lint:plan` do. */
function check(planText: string): { ok: boolean; output: string; regenerated: string } {
  run += 1;
  const directory = join(scratch, String(run));
  mkdirSync(directory, { recursive: true });
  const planPath = join(directory, 'plan.md');
  const specPath = join(directory, 'spec.md');
  writeFileSync(planPath, planText);
  writeFileSync(specPath, SPECIFICATION);

  const options = ['--plan', planPath, '--spec', specPath];
  spawnSync(process.execPath, [script, ...options, '--write'], { encoding: 'utf8' });
  const result = spawnSync(process.execPath, [script, ...options], { encoding: 'utf8' });
  return {
    ok: result.status === 0,
    output: `${result.stdout}${result.stderr}`,
    regenerated: readFileSync(planPath, 'utf8'),
  };
}

describe('the work plan is checked', () => {
  it('accepts a sound plan', () => {
    const result = check(soundPlan());
    expect(result.output).toContain('Work plan: 6 steps');
    expect(result.ok).toBe(true);
  });

  it('accepts the plan of this repository', () => {
    const result = spawnSync(process.execPath, [script], { encoding: 'utf8' });
    expect(`${result.stdout}${result.stderr}`).toContain('Work plan:');
    expect(result.status).toBe(0);
  });

  describe('a step is closed with its tasks ticked', () => {
    it('accepts a build step closed with no "Review" and no "Asked" field', () => {
      expect(step('S1.1-01', closed())).not.toMatch(/\*\*(?:Review|Asked):\*\*/);
      const result = check(soundPlan({ first: closed() }));
      expect(result.output).toContain('Work plan: 6 steps');
      expect(result.ok).toBe(true);
    });

    it('keeps the "Review" and "Asked" fields of steps closed before 14 December 2026 as history', () => {
      const old = closed({ review: 'covered by the review after S1.1-07 — #22', asked: '—' });
      expect(check(soundPlan({ first: old })).ok).toBe(true);
    });

    it('lets any number of closed build steps go without a review', () => {
      const waiting = (number: number): string =>
        step(
          `S1.1-0${String(number)}`,
          closed({ review: `covered by the next review (${String(number)} of 5)` }),
        );
      const result = check(
        soundPlan({ first: closed(), firstExtra: [2, 3, 4, 5, 6].map(waiting) }),
      );
      expect(result.ok).toBe(true);
    });

    it('refuses one with a task not ticked', () => {
      const result = check(soundPlan({ first: closed({ body: '- [x] One.\n- [ ] Another.' }) }));
      expect(result.ok).toBe(false);
      expect(result.output).toContain('S1.1-01 is done, but one of its tasks is not ticked');
    });

    it('refuses one that rests on a step that is not done', () => {
      const result = check(soundPlan({ second: closed() }));
      expect(result.ok).toBe(false);
      expect(result.output).toContain('S1.2-01 is done but depends on S1.1-01, which is not');
    });

    it('refuses a dropped step without a reason, and accepts one with it', () => {
      const without = check(soundPlan({ secondExtra: [step('S1.2-02', { status: 'dropped' })] }));
      expect(without.ok).toBe(false);
      expect(without.output).toContain('S1.2-02 is dropped, but has no "Dropped" field');

      const withReason = step('S1.2-02', {
        status: 'dropped',
        dropped: 'the device check passed',
      });
      expect(check(soundPlan({ secondExtra: [withReason] })).ok).toBe(true);
    });
  });

  describe('a gate is closed with the front review of its screens', () => {
    const closedIncrement = { first: closed(), firstGate: closedGate('S1.1') };

    it('accepts a gate closed with the outcome of the front review of its screens', () => {
      expect(check(soundPlan(closedIncrement)).ok).toBe(true);
    });

    it('accepts a gate closed with no screens to review', () => {
      const result = check(
        soundPlan({ first: closed(), firstGate: closedGate('S1.1', { review: NO_SCREENS }) }),
      );
      expect(result.ok).toBe(true);
    });

    it('accepts closed gates with no report file', () => {
      // No file docs/reviews/S4.1.md exists, here or in the repository.
      const result = check(
        soundPlan({
          ...closedIncrement,
          second: closed(),
          secondGate: closedGate('S1.2', { review: NO_SCREENS }),
          beta: closed(),
          betaGate: closedGate('S4.1'),
        }),
      );
      expect(result.regenerated).toContain('| S4.1-99 | Closing stage S4 | gate | **done** |');
      expect(result.ok).toBe(true);
    });

    it('refuses a closed gate with an empty "Review" field, or none', () => {
      const empty = check(
        soundPlan({ first: closed(), firstGate: closedGate('S1.1', { review: '—' }) }),
      );
      expect(empty.ok).toBe(false);
      expect(empty.output).toContain('S1.1-99 is done, but its "Review" field is empty');

      const none = check(
        soundPlan({ first: closed(), firstGate: { kind: 'gate', status: 'done' } }),
      );
      expect(none.ok).toBe(false);
      expect(none.output).toContain('S1.1-99 is done, but its "Review" field is empty');
    });

    it('refuses a gate whose "Review" neither names the record nor says no screens were built', () => {
      const result = check(
        soundPlan({ first: closed(), firstGate: closedGate('S1.1', { review: 'fine — #30' }) }),
      );
      expect(result.ok).toBe(false);
      expect(result.output).toContain('its "Review" field names docs/reviews/S1.1.md');
    });

    it('refuses a gate closed over an open build step', () => {
      const result = check(soundPlan({ ...closedIncrement, firstExtra: [step('S1.1-02')] }));
      expect(result.ok).toBe(false);
      expect(result.output).toContain('S1.1-99 closes S1.1, but S1.1-02 is todo');
    });

    it('lets an open check outlive the gate of its increment', () => {
      const openCheck = step('S1.1-02', { kind: 'check' });
      const result = check(soundPlan({ ...closedIncrement, firstExtra: [openCheck] }));
      expect(result.ok).toBe(true);
    });

    it('refuses an increment whose gate is not its last step', () => {
      const result = check(
        plan(
          increment(
            'S1.1',
            step('S1.1-99', { kind: 'gate', title: 'Closing stage S1' }),
            step('S1.1-01', { requirements: REQUIREMENTS }),
          ),
          betaIncrement(),
        ),
      );
      expect(result.ok).toBe(false);
      expect(result.output).toContain('S1.1-99: a gate is the last step of its increment');
    });

    it('refuses a gate that is not numbered 99, and a second gate in an increment', () => {
      const result = check(soundPlan({ firstExtra: [step('S1.1-02', { kind: 'gate' })] }));
      expect(result.ok).toBe(false);
      expect(result.output).toContain('S1.1-02: a gate, and only a gate, is numbered 99');
      expect(result.output).toContain('S1.1: an increment has at most one gate (found 2)');
    });

    it('refuses an increment that is nothing but a gate', () => {
      const result = check(
        plan(
          increment(
            'S1.1',
            step('S1.1-01', { requirements: REQUIREMENTS }),
            step('S1.1-99', { kind: 'gate' }),
          ),
          increment('S1.2', step('S1.2-99', { kind: 'gate', title: 'Closing stage S1' })),
          betaIncrement(),
        ),
      );
      expect(result.ok).toBe(false);
      expect(result.output).toContain('S1.2: an increment has at least one step before its gate');
    });
  });

  describe('an increment needs no gate of its own; a stage ends with one', () => {
    it('accepts an increment without a gate when it does not close a stage', () => {
      const result = check(soundPlan({ firstGate: null }));
      expect(result.output).toContain('Work plan: 5 steps');
      expect(result.ok).toBe(true);
    });

    it('lets the next increment start when the one before has no gate', () => {
      const result = check(
        soundPlan({ first: closed(), firstGate: null, second: { status: 'in progress' } }),
      );
      expect(result.ok).toBe(true);
    });

    it("refuses a stage's last increment without its gate", () => {
      const result = check(soundPlan({ secondGate: null }));
      expect(result.ok).toBe(false);
      expect(result.output).toContain(
        'S1.2: the last increment of stage S1 ends with the gate that closes the stage, "Closing stage S1"',
      );
    });

    it('accepts a dropped gate with a "Dropped" field, and counts it as closed', () => {
      const dropped = { status: 'dropped', dropped: 'one gate at the end of S1' };
      const result = check(
        soundPlan({ first: closed(), firstGate: dropped, second: { status: 'in progress' } }),
      );
      expect(result.regenerated).toContain('| S1.1-99 | A step | gate | **dropped** |');
      expect(result.ok).toBe(true);
    });

    it('refuses a dropped gate without a "Dropped" field', () => {
      const result = check(soundPlan({ firstGate: { status: 'dropped' } }));
      expect(result.ok).toBe(false);
      expect(result.output).toContain('S1.1-99 is dropped, but has no "Dropped" field');
    });

    it('refuses a dropped gate of a stage', () => {
      const result = check(soundPlan({ secondGate: { status: 'dropped', dropped: 'no time' } }));
      expect(result.ok).toBe(false);
      expect(result.output).toContain(
        'S1.2-99 closes stage S1: the gate of a stage is never dropped',
      );
    });

    it('refuses a step that depends on a dropped gate', () => {
      const result = check(
        soundPlan({
          firstGate: { status: 'dropped', dropped: 'one gate at the end of S1' },
          second: { dependsOn: 'S1.1-99' },
        }),
      );
      expect(result.ok).toBe(false);
      expect(result.output).toContain(
        'S1.2-01 depends on S1.1-99, a dropped gate: depend on the last build steps of S1.1 instead',
      );
    });

    it('refuses work in the next increment while the gate before it is open', () => {
      const result = check(soundPlan({ first: closed(), second: { status: 'in progress' } }));
      expect(result.ok).toBe(false);
      expect(result.output).toContain(
        'S1.2-01 is in progress, but the gate S1.1-99 of S1.1 is not closed',
      );
    });

    it('refuses a step of a later stage under way while an earlier gate is open, past a dropped one', () => {
      const result = check(
        soundPlan({
          first: closed(),
          firstGate: { status: 'dropped', dropped: 'one gate at the end of S1' },
          second: closed(),
          beta: { status: 'in progress' },
        }),
      );
      expect(result.ok).toBe(false);
      expect(result.output).toContain(
        'S4.1-01 is in progress, but the gate S1.2-99 of S1.2 is not closed',
      );
    });
  });

  describe('a stage is closed by its last gate', () => {
    const closedStage = (extra: StepOptions): Overrides => ({
      first: closed(),
      firstExtra: [step('S1.1-02', extra)],
      firstGate: closedGate('S1.1'),
      second: closed(),
      secondGate: closedGate('S1.2'),
    });

    it('accepts a stage closed with a check of it still open: the owner does it when he can', () => {
      const result = check(soundPlan(closedStage({ kind: 'check' })));
      expect(result.output).not.toContain('closes stage S1');
      expect(result.ok).toBe(true);
    });

    it('refuses a stage closed while a build step of it is open', () => {
      const result = check(soundPlan(closedStage({ kind: 'build' })));
      expect(result.ok).toBe(false);
      expect(result.output).toContain('S1.2-99 closes stage S1, but S1.1-02 is todo');
    });

    it('refuses a last gate under another title, and the title on a gate that is not last', () => {
      const renamed = check(soundPlan({ secondGate: { title: 'Closing stage S1 and more' } }));
      expect(renamed.ok).toBe(false);
      expect(renamed.output).toContain('the last gate of stage S1 is titled "Closing stage S1"');

      const early = check(soundPlan({ firstGate: { title: 'Closing stage S1' } }));
      expect(early.ok).toBe(false);
      expect(early.output).toContain('only the last gate of stage S1 is titled');
    });
  });

  describe('requirements and dependencies', () => {
    it('refuses a requirement with no step in one of its stages', () => {
      const result = check(soundPlan({ beta: { requirements: '—' } }));
      expect(result.ok).toBe(false);
      expect(result.output).toContain('OUT-15: no step of stage S4 covers it');
    });

    it('does not count a check as what covers a requirement', () => {
      const result = check(
        soundPlan({
          first: { requirements: '`OUT-15`, `NFR-1`' },
          firstExtra: [step('S1.1-02', { kind: 'check', requirements: '`RTE-1`' })],
        }),
      );
      expect(result.ok).toBe(false);
      expect(result.output).toContain('RTE-1: no step of stage S1 covers it');
    });

    it('refuses a requirement the specification does not have', () => {
      const result = check(soundPlan({ first: { requirements: `${REQUIREMENTS}, \`RTE-99\`` } }));
      expect(result.ok).toBe(false);
      expect(result.output).toContain('RTE-99 is not a requirement of the specification');
    });

    it('refuses a dependency that points forward, one that is missing and a cycle', () => {
      const depending = (dependsOn: string): string =>
        soundPlan({ first: { requirements: REQUIREMENTS, dependsOn } });

      const forward = check(depending('S4.1-01'));
      expect(forward.ok).toBe(false);
      expect(forward.output).toContain('S1.1-01 depends on S4.1-01, a step of a later increment');

      expect(check(depending('S1.1-07')).output).toContain(
        'S1.1-01: depends on S1.1-07, which does not exist',
      );
      expect(check(depending('S1.1-99')).output).toContain('Dependency cycle');
    });
  });

  describe('parts of a step group its tasks and bind no files', () => {
    const part = (kind: string, title: string, owns: string | null, task = true): string =>
      [
        `#### ${kind} · ${title}`,
        '',
        ...(owns === null ? [] : [`- **Owns:** ${owns}`, '']),
        task ? '- [ ] Build it.' : 'Nothing to do.',
        '',
      ].join('\n');
    const withParts = (body: string): string =>
      soundPlan({ first: { requirements: REQUIREMENTS, body } });

    it('accepts any number of parts, sharing files or naming none, with no contract', () => {
      const body =
        part('api', 'The endpoint', '`apps/api/src/modules/planning/**`') +
        part('api', 'The same module', '`apps/api/src/modules/planning/plan.ts`') +
        part('client', 'The screen', null) +
        part('console', 'The page', '`apps/console/**`', false) +
        part('core', 'The rule', '`packages/planner/**`');
      const result = check(withParts(body));
      expect(result.output).toContain('Work plan: 6 steps in 3 increments');
      expect(result.ok).toBe(true);
    });

    it('counts no parts on the board or the maps', () => {
      const body =
        part('api', 'The endpoint', '`apps/api/**`') +
        part('client', 'The screen', '`apps/mobile/**`');
      const { regenerated } = check(withParts(body));
      expect(regenerated).toContain('| Step | Title | Kind | Status | Depends on |');
      expect(regenerated).toContain('| S1.1-01 | A step | build | todo | — |');
      expect(regenerated).not.toMatch(/\blanes?\b/i);
    });

    it('refuses a part of an unknown kind', () => {
      expect(check(withParts(part('backend', 'The endpoint', '`apps/api/**`'))).output).toContain(
        'is not a part heading',
      );
    });

    it('reads the fields of a step before its parts only', () => {
      const result = check(withParts(`${part('api', 'The endpoint', null)}- **Status:** done\n`));
      expect(result.output).not.toContain('S1.1-01 is done');
      expect(result.ok).toBe(true);
    });
  });

  describe('the form of a step', () => {
    it('refuses an unknown status, a missing "Decisions" field and a malformed ID', () => {
      expect(
        check(soundPlan({ first: { requirements: REQUIREMENTS, status: 'started' } })).output,
      ).toContain('status "started" is not one of');
      expect(
        check(soundPlan({ first: { requirements: REQUIREMENTS, decisions: false } })).output,
      ).toContain('S1.1-01: no "Decisions" field');
      expect(check(soundPlan({ firstExtra: ['### S1.1-2 · A step\n'] })).output).toContain(
        'looks like a step with a malformed ID',
      );
    });

    it('refuses an ID used twice', () => {
      const result = check(soundPlan({ firstExtra: [step('S1.1-01')] }));
      expect(result.ok).toBe(false);
      expect(result.output).toContain('S1.1-01: the ID is used by more than one step');
    });
  });

  it('reports generated blocks that are out of date', () => {
    const directory = join(scratch, 'stale');
    mkdirSync(directory, { recursive: true });
    const planPath = join(directory, 'plan.md');
    const specPath = join(directory, 'spec.md');
    writeFileSync(planPath, soundPlan());
    writeFileSync(specPath, SPECIFICATION);
    const options = ['--plan', planPath, '--spec', specPath];

    const stale = spawnSync(process.execPath, [script, ...options], { encoding: 'utf8' });
    expect(stale.status).toBe(1);
    expect(stale.stderr).toContain('Run "pnpm plan:update"');

    spawnSync(process.execPath, [script, ...options, '--write'], { encoding: 'utf8' });
    expect(readFileSync(planPath, 'utf8')).toContain('| S1.1-01 | A step | build | todo |');
    expect(spawnSync(process.execPath, [script, ...options]).status).toBe(0);
  });
});
