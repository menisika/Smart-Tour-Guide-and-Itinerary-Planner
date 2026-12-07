import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { repositoryRoot } from './repository.ts';

/**
 * `scripts/check-work-plan.mjs` is what makes the plan's process leave traces:
 * a step cannot be closed without the pull request of its review and a record
 * of what the owner was asked, an increment cannot be closed without the
 * critic's report, and the next one cannot start before that. Each rule is
 * proven here on a small plan that breaks exactly that rule.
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

const REPORT = '# The gate\n\n## Findings\n\nNone.\n';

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
    `- **Review:** ${options.review ?? '—'}`,
    `- **Asked:** ${options.asked ?? '—'}`,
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

/** A step that was closed as the rules ask. */
const closed = (extra: StepOptions = {}): StepOptions => ({
  status: 'done',
  review: '2 findings, both corrected — #21',
  asked: 'nothing: the step left no question open',
  ...extra,
});

/** A gate that was closed as the rules ask; its report must exist too. */
const closedGate = (increment: string, extra: StepOptions = {}): StepOptions => ({
  kind: 'gate',
  status: 'done',
  review: `docs/reviews/${increment}.md — 1 finding, corrected`,
  asked: 'the owner decided the one open finding',
  ...extra,
});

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
  readonly firstGate?: StepOptions;
  readonly second?: StepOptions;
  readonly secondExtra?: string[];
  readonly secondGate?: StepOptions;
  readonly beta?: StepOptions;
}

const betaIncrement = (beta: StepOptions = {}): string =>
  increment(
    'S4.1',
    step('S4.1-01', { requirements: '`OUT-15`', body: '', ...beta }),
    step('S4.1-99', { kind: 'gate', title: 'Closing stage S4', body: '' }),
  );

/**
 * A plan that passes: two increments of S1, the second closing the stage, and
 * one of S4. Each test changes one thing in it.
 */
function soundPlan(overrides: Overrides = {}): string {
  return plan(
    increment(
      'S1.1',
      step('S1.1-01', { requirements: REQUIREMENTS, ...overrides.first }),
      ...(overrides.firstExtra ?? []),
      step('S1.1-99', { kind: 'gate', dependsOn: 'S1.1-01', ...overrides.firstGate }),
    ),
    increment(
      'S1.2',
      step('S1.2-01', { dependsOn: 'S1.1-01', ...overrides.second }),
      ...(overrides.secondExtra ?? []),
      step('S1.2-99', { kind: 'gate', title: 'Closing stage S1', ...overrides.secondGate }),
    ),
    betaIncrement(overrides.beta),
  );
}

let run = 0;

/** Regenerates the blocks of the plan, then checks it, as `plan:update` and `lint:plan` do. */
function check(
  planText: string,
  reports: Readonly<Record<string, string>> = {},
): { ok: boolean; output: string; regenerated: string } {
  run += 1;
  const directory = join(scratch, String(run));
  const reviews = join(directory, 'reviews');
  mkdirSync(reviews, { recursive: true });
  for (const [name, text] of Object.entries(reports)) {
    writeFileSync(join(reviews, `${name}.md`), text);
  }
  const planPath = join(directory, 'plan.md');
  const specPath = join(directory, 'spec.md');
  writeFileSync(planPath, planText);
  writeFileSync(specPath, SPECIFICATION);

  const options = ['--plan', planPath, '--spec', specPath, '--reviews', reviews];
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

  describe('a step is closed only with the traces of how it was closed', () => {
    it('accepts a step closed with its review, its questions and its tasks ticked', () => {
      expect(check(soundPlan({ first: closed() })).ok).toBe(true);
    });

    it('refuses one without a review', () => {
      const result = check(soundPlan({ first: closed({ review: '—' }) }));
      expect(result.ok).toBe(false);
      expect(result.output).toContain('S1.1-01 is done, but its "Review" field is empty');
    });

    it('refuses a review that names no pull request', () => {
      const result = check(soundPlan({ first: closed({ review: 'ok' }) }));
      expect(result.ok).toBe(false);
      expect(result.output).toContain("names the step's own pull request");
    });

    it('refuses one with no record of what the owner was asked', () => {
      const result = check(soundPlan({ first: closed({ asked: '—' }) }));
      expect(result.ok).toBe(false);
      expect(result.output).toContain('S1.1-01 is done, but its "Asked" field is empty');
    });

    it('refuses one with a task not ticked', () => {
      const result = check(soundPlan({ first: closed({ body: '- [x] One.\n- [ ] Another.' }) }));
      expect(result.ok).toBe(false);
      expect(result.output).toContain('S1.1-01 is done, but one of its tasks is not ticked');
    });

    describe('a review every fifth closed build step covers the steps before it', () => {
      const covered = (by: string): StepOptions => closed({ review: `covered by ${by} — #22` });
      const extra = (number: number, options: StepOptions): string =>
        step(`S1.1-0${String(number)}`, options);

      it('accepts a step waiting for the next review, and one covered by a later review', () => {
        expect(check(soundPlan({ first: covered('the next review (1 of 5)') })).ok).toBe(true);
        const result = check(
          soundPlan({
            first: covered('the review after S1.1-02'),
            firstExtra: [extra(2, closed())],
          }),
        );
        expect(result.ok).toBe(true);
      });

      it('refuses a step waiting for the review without its own pull request', () => {
        const result = check(
          soundPlan({ first: closed({ review: 'covered by the next review' }) }),
        );
        expect(result.ok).toBe(false);
        expect(result.output).toContain("names the step's own pull request");
      });

      it('refuses a covering review that does not exist, is not done or is itself covered', () => {
        const by = (holder: StepOptions): string =>
          check(
            soundPlan({
              first: covered('the review after S1.1-02'),
              firstExtra: [extra(2, holder)],
            }),
          ).output;

        expect(check(soundPlan({ first: covered('the review after S1.1-07') })).output).toContain(
          'covered by the review after S1.1-07, which does not exist',
        );
        expect(by({})).toContain('but S1.1-02 holds no review');
        expect(by(covered('the next review (2 of 5)'))).toContain('but S1.1-02 holds no review');
      });

      it('refuses a fifth closed build step that waits instead of carrying the review', () => {
        const waiting = (number: number): string =>
          extra(number, covered(`the next review (${String(number)} of 5)`));
        const four = [2, 3, 4].map(waiting);
        const first = covered('the next review (1 of 5)');

        expect(check(soundPlan({ first, firstExtra: four })).ok).toBe(true);
        const five = check(soundPlan({ first, firstExtra: [...four, waiting(5)] }));
        expect(five.ok).toBe(false);
        expect(five.output).toContain('5 closed build steps wait for the next review');
      });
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

  describe('an increment is closed only by its gate', () => {
    const closedIncrement = { first: closed(), firstGate: closedGate('S1.1') };

    it('accepts a gate closed with the report of the critic', () => {
      expect(check(soundPlan(closedIncrement), { 'S1.1': REPORT }).ok).toBe(true);
    });

    it('refuses a gate closed without the report', () => {
      const result = check(soundPlan(closedIncrement));
      expect(result.ok).toBe(false);
      expect(result.output).toContain("the critic's report docs/reviews/S1.1.md does not exist");
    });

    it('refuses a report with no findings section', () => {
      const result = check(soundPlan(closedIncrement), { 'S1.1': '' });
      expect(result.ok).toBe(false);
      expect(result.output).toContain('docs/reviews/S1.1.md has no "## Findings" section');
    });

    it('refuses a gate whose review does not name the report', () => {
      const result = check(
        soundPlan({ first: closed(), firstGate: closedGate('S1.1', { review: 'fine — #30' }) }),
        { 'S1.1': REPORT },
      );
      expect(result.ok).toBe(false);
      expect(result.output).toContain('its "Review" field names docs/reviews/S1.1.md');
    });

    it('refuses a gate closed over an open build step', () => {
      const result = check(soundPlan({ ...closedIncrement, firstExtra: [step('S1.1-02')] }), {
        'S1.1': REPORT,
      });
      expect(result.ok).toBe(false);
      expect(result.output).toContain('S1.1-99 closes S1.1, but S1.1-02 is todo');
    });

    it('lets an open check outlive the gate of its increment', () => {
      const openCheck = step('S1.1-02', { kind: 'check' });
      const result = check(soundPlan({ ...closedIncrement, firstExtra: [openCheck] }), {
        'S1.1': REPORT,
      });
      expect(result.ok).toBe(true);
    });

    it('refuses a dropped gate', () => {
      const result = check(
        soundPlan({ first: closed(), firstGate: { status: 'dropped', dropped: 'no time' } }),
      );
      expect(result.ok).toBe(false);
      expect(result.output).toContain('S1.1-99: a gate is closed by its critic, never dropped');
    });

    it('refuses work in the next increment while the gate is open', () => {
      const result = check(soundPlan({ first: closed(), second: { status: 'in progress' } }));
      expect(result.ok).toBe(false);
      expect(result.output).toContain('the gate S1.1-99 of S1.1 is not closed');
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
      expect(result.output).toContain(
        'S1.1: an increment ends with exactly one step of kind "gate"',
      );
    });

    it('refuses a gate that is not numbered 99', () => {
      const result = check(soundPlan({ firstExtra: [step('S1.1-02', { kind: 'gate' })] }));
      expect(result.ok).toBe(false);
      expect(result.output).toContain(
        'S1.1-02: the gate of an increment, and only the gate, is numbered 99',
      );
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

  describe('a stage is closed by its last gate', () => {
    it('refuses a stage closed while a check of it is open', () => {
      const result = check(
        soundPlan({
          first: closed(),
          firstExtra: [step('S1.1-02', { kind: 'check' })],
          firstGate: closedGate('S1.1'),
          second: closed(),
          secondGate: closedGate('S1.2'),
        }),
        { 'S1.1': REPORT, 'S1.2': REPORT },
      );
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
    const reviews = join(directory, 'reviews');
    mkdirSync(reviews, { recursive: true });
    const planPath = join(directory, 'plan.md');
    const specPath = join(directory, 'spec.md');
    writeFileSync(planPath, soundPlan());
    writeFileSync(specPath, SPECIFICATION);
    const options = ['--plan', planPath, '--spec', specPath, '--reviews', reviews];

    const stale = spawnSync(process.execPath, [script, ...options], { encoding: 'utf8' });
    expect(stale.status).toBe(1);
    expect(stale.stderr).toContain('Run "pnpm plan:update"');

    spawnSync(process.execPath, [script, ...options, '--write'], { encoding: 'utf8' });
    expect(readFileSync(planPath, 'utf8')).toContain('| S1.1-01 | A step | build | todo |');
    expect(spawnSync(process.execPath, [script, ...options]).status).toBe(0);
  });
});
