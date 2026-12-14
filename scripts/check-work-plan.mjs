#!/usr/bin/env node
// @ts-check
/**
 * Keeps docs/WORK-PLAN.md honest.
 *
 *     node scripts/check-work-plan.mjs           check (part of `pnpm lint`)
 *     node scripts/check-work-plan.mjs --write   also regenerate the maps, the board and the lists
 *
 * The plan is a chain: stages (S0…S5) are delivered in increments (`## S1.2 — …`),
 * and an increment is a chain of steps (`### S1.2-03 · …`). A step may group
 * its tasks in parts (`#### api · …`); how it divides the work and which files
 * it names do not bind whoever builds it, so nothing here holds a part to its files.
 *
 * A step is the single source of truth for its status, its dependencies and
 * its requirements. Everything else in the plan that shows them — the maps,
 * the status board, the list of owner-only actions, the table of where the
 * first plan's packages went — is generated here, between
 * `<!-- generated:… -->` markers.
 *
 * It fails when:
 *  - a requirement of the specification has no step in its stage;
 *  - a step names a requirement or a dependency that does not exist;
 *  - dependencies form a cycle, point forward to a later increment, rest on a
 *    dropped gate, or a `done` step rests on one that is not done;
 *  - a step is `done` with a task still open;
 *  - a step is `dropped` without a reason, or the gate that closes a stage is
 *    dropped at all;
 *  - an increment has no step but a gate, more than one gate, or a gate that
 *    is not its last step or not numbered 99;
 *  - a gate is closed while a build step it guards is open, or without the
 *    outcome of the front review of the screens in its "Review" field — or the
 *    words that no screens were built;
 *  - the last increment of a stage does not end with the gate that closes the
 *    stage, titled "Closing stage S…", or that gate is closed while a build step
 *    of the stage is open — an owner's check never holds it;
 *  - a step of an increment is under way while the gate of an earlier
 *    increment is open; a dropped gate counts as closed;
 *  - a step lacks a field, a part's heading is malformed, or a generated block
 *    is out of date.
 *
 * Since the owner's decisions of 14 December 2026 a stage has one gate, at its
 * end, with the front review of the screens the stage built; an increment has
 * no gate of its own. The gates that increments inside S2–S5 were planned with
 * are allowed, and one that does not close a stage may be dropped.
 *
 * A build step has had no "Review" and no "Asked" field since 14 December 2026,
 * when the owner dropped the review between gates and the questions before a
 * step. The steps closed before then keep theirs as history; nothing reads them.
 *
 * Options, for tests and for work on a part of the plan:
 *     --plan <file>      the plan to check          (default docs/WORK-PLAN.md)
 *     --spec <file>      the specification          (default docs/PRODUCT-SPEC.md)
 *     --fragment         the file holds some increments only: skip what needs
 *                        the whole plan (coverage, gates, generated blocks,
 *                        dependencies on steps the file does not hold)
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** @param {string} name @param {string} fallback */
function option(name, fallback) {
  const index = process.argv.indexOf(name);
  const value = index === -1 ? undefined : process.argv[index + 1];
  return value ?? fallback;
}

const specPath = option(
  '--spec',
  fileURLToPath(new URL('../docs/PRODUCT-SPEC.md', import.meta.url)),
);
const planPath = option('--plan', fileURLToPath(new URL('../docs/WORK-PLAN.md', import.meta.url)));
const writeMode = process.argv.includes('--write');
const fragment = process.argv.includes('--fragment');

/**
 * `dropped` is for a step that a check or the owner made unnecessary; whoever
 * depended on it is no longer held back by it.
 */
const STATUSES = ['todo', 'in progress', 'blocked', 'done', 'dropped'];
/** @param {string} status */
const settled = (status) => status === 'done' || status === 'dropped';
/** @param {string} status */
const started = (status) => status === 'in progress' || status === 'done';

/**
 * `build` makes something. `check` is a measurement or a verdict that needs
 * the owner — a walk with a phone, a listening comparison — and holds neither
 * the gate of its increment nor the gate of its stage: it holds only the steps
 * that depend on it. One still open when its stage closes is a known limitation
 * of the stage, pending the owner's check.
 * `gate` closes a stage, with the front review of the screens built since the
 * gate before it; it is the last step of the stage's last increment. An
 * increment inside a stage may still end with one, as those of S2–S5 do.
 */
const KINDS = ['build', 'check', 'gate'];

/** What a part of a step is named after: the part of the repository it touches. */
const PARTS = ['core', 'api', 'client', 'console', 'data', 'infra', 'design', 'tools', 'docs'];

const INCREMENT_ID = 'S[0-5]\\.\\d+';
const INCREMENT_HEADING = new RegExp(`^## (${INCREMENT_ID}) — (.+)$`);
const STEP_HEADING = new RegExp(`^### (${INCREMENT_ID}-\\d{2}) · (.+)$`);
const PART_HEADING = /^#### ([a-z]+) · (.+)$/;

/** What the "Review" field of a closed gate says when the increment built no screen. */
const NO_SCREENS = /\bno screens were built\b/i;

/** @type {string[]} */
const problems = [];

// ── The specification: which requirements exist, and in which stages ────────

/**
 * @typedef {{ id: string, stages: string[], functional: boolean }} Requirement
 * @returns {Requirement[]}
 */
function readRequirements() {
  /** @type {Requirement[]} */
  const requirements = [];
  let section = 0;

  for (const line of readFileSync(specPath, 'utf8').split('\n')) {
    const heading = /^## (\d+)\./.exec(line);
    if (heading) {
      section = Number(heading[1]);
      continue;
    }
    // Section 4 holds the functional requirements with a stage column,
    // section 5 the non-functional ones with a threshold column.
    if (section !== 4 && section !== 5) continue;
    if (!/^\|\s*\**[A-Z0-9]+-\d+\**\s*\|/.test(line)) continue;

    const cells = line
      .split('|')
      .slice(1, -1)
      .map((cell) => cell.trim());
    const id = (cells[0] ?? '').replaceAll('*', '');
    const lastCell = cells.at(-1) ?? '';
    const stages = section === 4 ? [...new Set(lastCell.match(/S[1-5]/g) ?? [])] : [];

    requirements.push({ id, stages, functional: section === 4 });
  }
  return requirements;
}

// ── The plan: increments, steps and their parts ─────────────────────────────

/**
 * @typedef {object} Part
 * @property {string} kind
 * @property {string} title
 *
 * @typedef {object} Step
 * @property {string} id
 * @property {string} title
 * @property {string} increment   S1.2
 * @property {string} stage       S0 for the design, S1…S5
 * @property {string} status
 * @property {string} kind
 * @property {string[]} dependsOn
 * @property {string[]} requirements
 * @property {string} review      of a gate: the outcome of the front review of its increment's screens
 * @property {string} dropped     why the step was dropped
 * @property {boolean} hasOpenTask
 * @property {string[]} was       work packages of the first plan this step took over
 * @property {string[]} ownerOnly
 *
 * @typedef {{ id: string, name: string, stage: string }} Increment
 */

const planText = readFileSync(planPath, 'utf8');
const planLines = planText.split('\n');

/** @type {Increment[]} */
const increments = [];
/** @type {Step[]} */
const steps = [];

/** @param {string} line @param {string} field */
function fieldValue(line, field) {
  const prefix = `- **${field}:**`;
  return line.startsWith(prefix) ? line.slice(prefix.length).trim() : null;
}

/** @param {string} value */
const isEmpty = (value) => value === '' || value === '—' || value === '-';

/** @param {string} value */
function listOf(value) {
  return isEmpty(value)
    ? []
    : value
        .split(',')
        .map((item) => item.trim().replaceAll('`', ''))
        .filter(Boolean);
}

for (let index = 0; index < planLines.length; index += 1) {
  const line = planLines[index] ?? '';

  const incrementHeading = INCREMENT_HEADING.exec(line);
  if (incrementHeading) {
    const id = incrementHeading[1] ?? '';
    increments.push({ id, name: (incrementHeading[2] ?? '').trim(), stage: id.slice(0, 2) });
    continue;
  }

  const heading = STEP_HEADING.exec(line);
  if (!heading) {
    if (/^### \S*\d\S* · /.test(line)) {
      problems.push(`Line ${index + 1}: "${line}" looks like a step with a malformed ID.`);
    }
    continue;
  }

  const id = heading[1] ?? '';
  const increment = id.replace(/-\d{2}$/, '');
  /** @type {Step} */
  const step = {
    id,
    title: (heading[2] ?? '').trim(),
    increment,
    stage: increment.slice(0, 2),
    status: '',
    kind: 'build',
    dependsOn: [],
    requirements: [],
    review: '',
    dropped: '',
    hasOpenTask: false,
    was: [],
    ownerOnly: [],
  };

  let hasOutcome = false;
  let hasDoneWhen = false;
  let hasTask = false;
  let hasDecisions = false;
  /** @type {Part | null} */
  let part = null;

  for (let inner = index + 1; inner < planLines.length; inner += 1) {
    const body = planLines[inner] ?? '';
    if (body.startsWith('### ') || body.startsWith('## ')) break;

    if (body.startsWith('#### ')) {
      const partHeading = PART_HEADING.exec(body);
      const kind = partHeading?.[1] ?? '';
      if (!partHeading || !PARTS.includes(kind)) {
        problems.push(
          `${id}: "${body}" is not a part heading; write "#### <${PARTS.join('|')}> · <title>".`,
        );
        part = null;
        continue;
      }
      part = { kind, title: (partHeading[2] ?? '').trim() };
      continue;
    }

    // "`S1-PLC-15` (part), `S1-PLC-16`": only the identifiers count.
    const was = fieldValue(body, 'Was');
    if (was !== null) step.was.push(...(was.match(/[A-Z][A-Z0-9]*(?:-[A-Z]+)?-\d{2}/g) ?? []));

    if (/^\s*- \[[ x]\] /.test(body)) {
      hasTask = true;
      if (/^\s*- \[ \] /.test(body)) step.hasOpenTask = true;
    }
    if (body.startsWith('**Owner only.**')) {
      const text = body.slice('**Owner only.**'.length).trim();
      step.ownerOnly.push(part ? `${text} (${part.kind} · ${part.title})` : text);
    }

    // The fields of a step stand before its parts; a part's own fields are only hints.
    if (part) continue;

    const status = fieldValue(body, 'Status');
    if (status !== null) step.status = status;

    const kind = fieldValue(body, 'Kind');
    if (kind !== null) step.kind = kind;

    const dependsOn = fieldValue(body, 'Depends on');
    if (dependsOn !== null) step.dependsOn = listOf(dependsOn);

    const requirements = fieldValue(body, 'Requirements');
    if (requirements !== null) step.requirements = requirements.match(/[A-Z0-9]+-\d+/g) ?? [];

    const review = fieldValue(body, 'Review');
    if (review !== null) step.review = review;

    const dropped = fieldValue(body, 'Dropped');
    if (dropped !== null) step.dropped = dropped;

    if (fieldValue(body, 'Decisions') !== null) hasDecisions = true;
    if (body.startsWith('**Outcome.**')) hasOutcome = true;
    if (body.startsWith('**Done when**')) hasDoneWhen = true;
  }

  if (!STATUSES.includes(step.status)) {
    problems.push(`${id}: status "${step.status}" is not one of ${STATUSES.join(', ')}.`);
  }
  if (!KINDS.includes(step.kind)) {
    problems.push(`${id}: kind "${step.kind}" is not one of ${KINDS.join(', ')}.`);
  }
  if (!hasOutcome) problems.push(`${id}: no "**Outcome.**" line before its parts.`);
  if (!hasDoneWhen) problems.push(`${id}: no "**Done when**" list before its parts.`);
  if (!hasDecisions && step.kind === 'build') problems.push(`${id}: no "Decisions" field.`);
  // Stages S4 and S5 are planned as large blocks; their task lists come later.
  if (!hasTask && !['S4', 'S5'].includes(step.stage)) {
    problems.push(`${id}: no task ("- [ ] …").`);
  }
  if (/-99$/.test(id) !== (step.kind === 'gate')) {
    problems.push(`${id}: a gate, and only a gate, is numbered 99.`);
  }

  // What a tool can hold a closed step to. Whether the front review was a good
  // one it cannot know; that the tasks and the review left a trace it can.
  if (step.status === 'done') {
    if (step.hasOpenTask) problems.push(`${id} is done, but one of its tasks is not ticked.`);
    if (step.kind === 'gate') {
      if (isEmpty(step.review)) {
        problems.push(
          `${id} is done, but its "Review" field is empty: a gate is closed with the outcome of the front review of the screens built since the gate before it, or "No screens were built — nothing to review".`,
        );
      } else if (
        !step.review.includes(`docs/reviews/${increment}.md`) &&
        !NO_SCREENS.test(step.review)
      ) {
        problems.push(
          `${id} is done: its "Review" field names docs/reviews/${increment}.md, where the front review is recorded, or says "No screens were built".`,
        );
      }
    }
  }
  // A gate inside a stage may be dropped like any step; the gate that closes a
  // stage may not, which needs the whole plan and is held below.
  if (step.status === 'dropped') {
    if (isEmpty(step.dropped)) {
      problems.push(`${id} is dropped, but has no "Dropped" field saying why.`);
    }
  }

  steps.push(step);
}

const byId = new Map(steps.map((step) => [step.id, step]));
if (byId.size !== steps.length) {
  const seen = new Set();
  for (const { id } of steps) {
    if (seen.has(id)) problems.push(`${id}: the ID is used by more than one step.`);
    seen.add(id);
  }
}

const incrementOrder = new Map(increments.map((increment, position) => [increment.id, position]));
if (incrementOrder.size !== increments.length) {
  problems.push('An increment heading is repeated.');
}
for (const step of steps) {
  if (!incrementOrder.has(step.increment)) {
    problems.push(`${step.id}: no "## ${step.increment} — …" heading for its increment.`);
  }
}
/** @param {Step} step */
const orderOf = (step) => incrementOrder.get(step.increment) ?? -1;

// ── Dependencies: they exist, they point backwards, they do not loop ────────

for (const step of steps) {
  for (const dependency of step.dependsOn) {
    const target = byId.get(dependency);
    if (!target) {
      if (!fragment) problems.push(`${step.id}: depends on ${dependency}, which does not exist.`);
      continue;
    }
    if (orderOf(target) > orderOf(step)) {
      problems.push(
        `${step.id} depends on ${dependency}, a step of a later increment: the plan is a chain.`,
      );
    }
    if (step.status === 'done' && !settled(target.status)) {
      problems.push(`${step.id} is done but depends on ${dependency}, which is not.`);
    }
    // A dropped gate holds nothing back: whoever waited for it waits instead for
    // the last build steps of the increment it would have closed.
    if (target.kind === 'gate' && target.status === 'dropped' && step.status !== 'dropped') {
      problems.push(
        `${step.id} depends on ${dependency}, a dropped gate: depend on the last build steps of ${target.increment} instead.`,
      );
    }
  }
}

/** @type {Map<string, 'visiting' | 'visited'>} */
const visitState = new Map();
/** @param {string} id @param {string[]} path */
function visit(id, path) {
  const state = visitState.get(id);
  if (state === 'visited') return;
  if (state === 'visiting') {
    problems.push(`Dependency cycle: ${[...path.slice(path.indexOf(id)), id].join(' → ')}.`);
    return;
  }
  visitState.set(id, 'visiting');
  for (const dependency of byId.get(id)?.dependsOn ?? []) {
    if (byId.has(dependency)) visit(dependency, [...path, id]);
  }
  visitState.set(id, 'visited');
}
for (const { id } of steps) visit(id, []);

// ── Gates: a stage ends with one; an increment has at most one, as its last step

/** @param {string} incrementId */
const stepsOf = (incrementId) => steps.filter((step) => step.increment === incrementId);

if (!fragment) {
  for (const increment of increments) {
    const own = stepsOf(increment.id);
    const gates = own.filter((step) => step.kind === 'gate');
    const closesStage =
      increments.filter((other) => other.stage === increment.stage).at(-1) === increment;

    if (own.length === gates.length) {
      problems.push(
        gates.length === 0
          ? `${increment.id}: an increment has at least one step.`
          : `${increment.id}: an increment has at least one step before its gate.`,
      );
    }
    if (gates.length > 1) {
      problems.push(`${increment.id}: an increment has at most one gate (found ${gates.length}).`);
      continue;
    }

    const gate = gates[0];
    if (!gate) {
      // Since 14 December 2026 an increment inside a stage needs no gate; the
      // last increment of a stage still ends with the gate that closes it.
      if (closesStage) {
        problems.push(
          `${increment.id}: the last increment of stage ${increment.stage} ends with the gate that closes the stage` +
            (increment.stage === 'S0' ? '.' : `, "Closing stage ${increment.stage}".`),
        );
      }
      continue;
    }
    if (own.at(-1) !== gate) {
      problems.push(`${gate.id}: a gate is the last step of its increment.`);
      continue;
    }

    // A stage ends with the gate that closes it, and no other gate claims to.
    const closes = /^Closing stage (S[0-5])$/.exec(gate.title)?.[1];
    if (closes && (closes !== increment.stage || !closesStage)) {
      problems.push(`${gate.id}: only the last gate of stage ${closes} is titled "${gate.title}".`);
    }
    if (!closes && closesStage && increment.stage !== 'S0') {
      problems.push(
        `${gate.id}: the last gate of stage ${increment.stage} is titled "Closing stage ${increment.stage}".`,
      );
    }
    if (closesStage && gate.status === 'dropped') {
      problems.push(
        `${gate.id} closes stage ${increment.stage}: the gate of a stage is never dropped.`,
      );
    }
    if (gate.status !== 'done') continue;

    // A check waits for the owner and may outlive the gate; a build step may not.
    for (const step of own) {
      if (step !== gate && step.kind === 'build' && !settled(step.status)) {
        problems.push(`${gate.id} closes ${increment.id}, but ${step.id} is ${step.status}.`);
      }
    }
    // The gate that closes a stage waits for every build step of the stage, as a
    // gate does for its increment's; an open check is left to the owner.
    const stage = closes;
    if (stage) {
      for (const step of steps) {
        if (
          step.stage === stage &&
          step.increment !== increment.id &&
          step.kind === 'build' &&
          !settled(step.status)
        ) {
          problems.push(`${gate.id} closes stage ${stage}, but ${step.id} is ${step.status}.`);
        }
      }
    }
  }

  // No step of an increment is under way while the gate of an earlier increment
  // is open. A dropped gate holds nothing; an increment without one holds by
  // its steps' dependencies alone.
  for (const step of steps) {
    if (!started(step.status)) continue;
    for (const earlier of increments) {
      if ((incrementOrder.get(earlier.id) ?? 0) >= orderOf(step)) break;
      const gate = stepsOf(earlier.id).find((candidate) => candidate.kind === 'gate');
      if (gate && !settled(gate.status)) {
        problems.push(
          `${step.id} is ${step.status}, but the gate ${gate.id} of ${earlier.id} is not closed: ` +
            'no step of a later increment is under way while an earlier gate is open.',
        );
        break;
      }
    }
  }
}

// ── Coverage: every requirement has a step in each of its stages ────────────

const requirements = readRequirements();
const knownRequirements = new Set(requirements.map((requirement) => requirement.id));

for (const step of steps) {
  for (const requirement of step.requirements) {
    if (!knownRequirements.has(requirement)) {
      problems.push(`${step.id}: ${requirement} is not a requirement of the specification.`);
    }
  }
}

if (!fragment) {
  for (const requirement of requirements) {
    // A check measures; it builds nothing, so it cannot be what covers a requirement.
    const holders = steps.filter(
      (step) => step.kind !== 'check' && step.requirements.includes(requirement.id),
    );

    if (!requirement.functional) {
      if (holders.length === 0) problems.push(`${requirement.id}: no step covers it.`);
      continue;
    }
    for (const stage of requirement.stages) {
      if (!holders.some((step) => step.stage === stage)) {
        problems.push(`${requirement.id}: no step of stage ${stage} covers it.`);
      }
    }
  }
}

// ── Generated blocks ────────────────────────────────────────────────────────

const STATUS_CLASS = {
  todo: 'todo',
  'in progress': 'progress',
  blocked: 'blocked',
  done: 'done',
  dropped: 'outside',
};
const CLASS_DEFINITIONS = [
  '  classDef done fill:#d3f9d8,stroke:#2b8a3e,color:#000',
  '  classDef progress fill:#fff3bf,stroke:#e67700,color:#000',
  '  classDef blocked fill:#ffe3e3,stroke:#c92a2a,color:#000',
  '  classDef todo fill:#f1f3f5,stroke:#868e96,color:#000',
  '  classDef outside fill:#ffffff,stroke:#868e96,stroke-dasharray:4 3,color:#000',
];
const STAGE_NAMES = {
  S0: 'Stage zero — the design, approved by the owner',
  S1: 'Stage S1 — a solo Outing on foot',
  S2: 'Stage S2 — the Party',
  S3: 'Stage S3 — the Catalog',
  S4: 'Stage S4 — beta: the way in the app, without a network, bicycle and car',
  S5: 'Stage S5 — other cities',
};

/** @param {string} id */
const nodeId = (id) => id.replaceAll(/[-.]/g, '_');
/** @param {string} text */
const label = (text) => text.replaceAll('"', '#quot;');
/** @param {Step} step */
const statusClass = (step) =>
  STATUS_CLASS[/** @type {keyof typeof STATUS_CLASS} */ (step.status)] ?? 'todo';

/** The whole plan on one screen: the stages in order, and the increments of each. */
function overviewMap() {
  const lines = ['```mermaid', 'flowchart LR', ...CLASS_DEFINITIONS];
  /** @type {string[]} */
  const chain = [];

  for (const [stage, name] of Object.entries(STAGE_NAMES)) {
    const own = increments.filter((increment) => increment.stage === stage);
    if (own.length === 0) continue;
    lines.push(`  subgraph ${stage}["${label(name)}"]`, '    direction TB');
    for (const increment of own) {
      const inside = stepsOf(increment.id);
      const done = inside.filter((step) => settled(step.status)).length;
      const state =
        inside.length > 0 && done === inside.length
          ? 'done'
          : inside.some((step) => step.status !== 'todo')
            ? 'progress'
            : 'todo';
      lines.push(
        `    ${nodeId(increment.id)}["<b>${increment.id}</b> · ${label(increment.name)}<br/>${done} of ${inside.length} done"]:::${state}`,
      );
    }
    lines.push('  end');
    chain.push(stage);
  }
  if (chain.length > 1) lines.push(`  ${chain.join(' ==> ')}`);
  return [...lines, '```'].join('\n');
}

/** @param {string} incrementId */
function incrementMap(incrementId) {
  const own = stepsOf(incrementId);
  const lines = ['```mermaid', 'flowchart LR', ...CLASS_DEFINITIONS];
  const outside = new Set();
  const edges = [];

  for (const step of own) {
    const shape =
      step.kind === 'gate' ? ['{{"', '"}}'] : step.kind === 'check' ? ['(["', '"])'] : ['["', '"]'];
    lines.push(
      `  ${nodeId(step.id)}${shape[0]}<b>${step.id}</b><br/>${label(step.title)}${shape[1]}:::${statusClass(step)}`,
    );
    for (const dependency of step.dependsOn) {
      const target = byId.get(dependency);
      if (!target) continue;
      if (target.increment !== incrementId) outside.add(dependency);
      edges.push(`  ${nodeId(dependency)} --> ${nodeId(step.id)}`);
    }
  }
  for (const id of [...outside].sort()) {
    lines.push(`  ${nodeId(id)}(["${id}"]):::outside`);
  }
  return [...lines, ...edges, '```'].join('\n');
}

function statusBoard() {
  const rows = ['| Step | Title | Kind | Status | Depends on |', '|---|---|---|---|---|'];
  for (const step of steps) {
    const status = step.status === 'todo' ? 'todo' : `**${step.status}**`;
    rows.push(
      `| ${step.id} | ${step.title} | ${step.kind} | ${status} | ${step.dependsOn.join(', ') || '—'} |`,
    );
  }

  const counts = STATUSES.map(
    (status) => `${steps.filter((step) => step.status === status).length} ${status}`,
  ).join(' · ');
  return `${steps.length} steps in ${increments.length} increments: ${counts}.\n\n${rows.join('\n')}`;
}

function ownerList() {
  const items = steps.flatMap((step) => step.ownerOnly.map((text) => `- **${step.id}** — ${text}`));
  return items.length > 0 ? items.join('\n') : 'Nothing yet.';
}

/** Where each work package of the first plan went, from the "Was" fields. */
function packageTable() {
  /** @type {Map<string, string[]>} */
  const homes = new Map();
  for (const step of steps) {
    for (const old of step.was) {
      const list = homes.get(old) ?? [];
      if (!list.includes(step.id)) list.push(step.id);
      homes.set(old, list);
    }
  }
  if (homes.size === 0) return 'Nothing yet.';
  const rows = ['| Work package | Now in |', '|---|---|'];
  for (const [old, now] of [...homes].sort(([a], [b]) =>
    a.localeCompare(b, 'en', { numeric: true }),
  )) {
    rows.push(`| ${old} | ${now.join(', ')} |`);
  }
  return rows.join('\n');
}

/** @param {string} name */
function generate(name) {
  if (name === 'map') return overviewMap();
  if (name === 'board') return statusBoard();
  if (name === 'owner') return ownerList();
  if (name === 'packages') return packageTable();
  if (name.startsWith('increment ')) return incrementMap(name.slice('increment '.length));
  problems.push(`Unknown generated block "${name}".`);
  return '';
}

let generatedBlocks = 0;
const regenerated = planText.replace(
  /<!-- generated:([^>]+?) -->\n[\s\S]*?<!-- \/generated -->/g,
  (_match, name) => {
    generatedBlocks += 1;
    return [
      `<!-- generated:${name} -->`,
      '<!-- prettier-ignore-start -->',
      generate(String(name).trim()),
      '<!-- prettier-ignore-end -->',
      '<!-- /generated -->',
    ].join('\n');
  },
);

if (!fragment) {
  for (const increment of increments) {
    if (!planText.includes(`<!-- generated:increment ${increment.id} -->`)) {
      problems.push(
        `Increment ${increment.id} has no "<!-- generated:increment ${increment.id} -->" block.`,
      );
    }
  }
  for (const required of ['map', 'board', 'owner', 'packages']) {
    if (!planText.includes(`<!-- generated:${required} -->`)) {
      problems.push(`The plan has no "<!-- generated:${required} -->" block.`);
    }
  }

  if (regenerated !== planText) {
    if (writeMode) {
      writeFileSync(planPath, regenerated);
      console.log(`Regenerated ${generatedBlocks} blocks of the work plan.`);
    } else {
      problems.push(
        'The maps, the status board or the lists are out of date. Run "pnpm plan:update".',
      );
    }
  }
}

// ── Verdict ─────────────────────────────────────────────────────────────────

if (problems.length > 0) {
  console.error(`The work plan has ${problems.length} problem(s):\n`);
  for (const problem of problems) console.error(`  - ${problem}`);
  process.exit(1);
}

const functional = requirements.filter((requirement) => requirement.functional).length;
console.log(
  fragment
    ? `Fragment: ${steps.length} steps in ${increments.length} increments are well formed.`
    : `Work plan: ${steps.length} steps in ${increments.length} increments cover ` +
        `${functional} functional and ${requirements.length - functional} non-functional requirements.`,
);
