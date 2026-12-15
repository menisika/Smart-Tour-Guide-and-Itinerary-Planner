# Promenade — work plan

What is to be built, as one chain. The requirements come from [the specification](PRODUCT-SPEC.md) and the reasons from [the decision records](adr/README.md); this file adds only the order, the slicing and the way of working.

Four properties, by the owner's decision:

- **No dates.** The plan holds no deadline, duration or estimate. Order comes from dependencies alone.
- **A floor.** A step states the least that must exist. Where something can and should be better, make it better, and write it down in the [improvement log](#improvement-log).
- **Local first.** What can be built, filled with real data and judged in the local environment is, before the cloud. The first city is gathered, prepared and narrated on the developer's machine. Stage S1 — the minimum viable product — is closed there. The first increment of S2 (`S2.0`) then makes the local environment imitate the cloud as fully as one machine can, and takes the product to the cloud; the data is moved there, not made again (the owner's decisions of 5 and 13 December 2026).
- **Built right the first time.** The agent that builds a step checks it against the step — its outcome, its "Done when", the requirements and decisions it names — and runs the checks before it returns; no independent review follows. A stage ends with one gate, where every screen the stage built gets one front review, which looks for what reads as machine-made and for poor UI and has it improved. `pnpm lint` holds a closed step to its ticked tasks and a closed gate to its "Review" field — the outcome of that front review, or "no screens were built" — and lets no step start while the gate of an earlier increment is open (the owner's decisions of 14 December 2026).

## The shape of the plan

| Unit          | Looks like | What it is                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ------------- | ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Stage**     | `S1`       | A stage of the specification (§7). Each ends with a product that works end to end, and with its **gate** (`Closing stage S1`): its close, with the front review of every screen the stage built.                                                                                                                                                                                                                                                                                                                                                                                             |
| **Increment** | `S1.2`     | A part of a stage that ends with something a person can use. Increments follow each other in the order of this file, their steps held in order by their dependencies. Since the owner's decision of 14 December 2026 an increment has no gate of its own, except the last of a stage, whose gate closes the stage; the increments of S2–S5, planned before, keep theirs, and no step of a later increment starts while such a gate is open.                                                                                                                                                  |
| **Step**      | `S1.2-03`  | One task: one outcome, built by one session's `step-worker`, closed in the plan on its own, its commits carrying its ID. Steps reach `main` in batches: several steps in their order share a branch and a pull request. A step is described well and in full — what is to be done, its outcome, its "Done when", the requirements and decisions it serves — and may cut across the server, the clients, the console and the data. Steps are `build` (the default), `check` — a measurement or a verdict that takes the owner, such as a walk with a phone — or `gate`, always numbered `99`. |

A check holds nothing but the steps that depend on its verdict, and never a gate: neither the gate that closes its stage nor, in S2–S5, the gate of its increment. It stands early in the chain on purpose, so that the owner's walk or comparison may be finished by the time its verdict is needed; a check still open when its stage closes goes into the known limitations of the stage as "pending the owner's check: <step ID> — <what it measures>", and if its verdict later changes anything, that becomes a new step (the owner's rule of 14 December 2026).

**What binds and what does not.** What a step says is to be done binds: its outcome, its tasks, its "Done when". How it divides the work does not: a `####` part inside a step (`#### api · …`), its "Owns" and every file path, and the order that "Contract first" and "Integration" imply, were written before the code existed. The tasks of a part are the step's tasks; how to build them is the call of the agent that builds the step, within the project's conventions.

**Detail thins with distance.** Stage S1 is written down to tasks, S2 and S3 down to steps with tasks, S4 and S5 are large blocks. Whoever reaches a step that is not yet written down to tasks writes it down in full first, in the step's own pull request; no critic reshapes an increment before it starts.

## How to work a step

The whole procedure, with the brief for the agent, is the skill [`run-step`](../.claude/skills/run-step/SKILL.md). In short:

1. **Pick the next ready step** — its status is `todo`, every step under "Depends on" is `done` or `dropped`, and no gate of an earlier increment is open. The [status board](#status-board) shows it, and its batch is the batch below that holds it.
2. **Read what it names** — each requirement in the specification, with the rules, edge cases and acceptance criteria of its area; each decision record; the terms in the [glossary](../GLOSSARY.md).
3. **Decide; never ask.** Whatever the step leaves open, the session decides by the owner's rule of 14 December 2026: it takes the best option — the one that improves the project, or makes it more interesting or faster — builds it, and records what it decided and why under "Decided" in the pull request. When the best option needs the specification, a decision record or the glossary changed, the change is made in the step's own pull request, dated, "under the owner's rule of 14 December 2026". Money, accounts and cloud resources are never decided this way: they go to [proposals for the owner](#proposals-for-the-owner), and the step goes on without them.
4. **Claim it** — on its batch's branch, in the step's first commit, set its status to `in progress` and run `pnpm plan:update`. The first claim of a batch creates the branch and opens the batch's pull request as a draft.
5. **Build it and check it** — one agent (the `step-worker`) builds the whole step: what its parts share, the parts, their wiring and every line of "Done when", each with its proof. It decides how within the project's conventions; where it departs from the step's division or paths, the session corrects the step. Before it returns it checks its work against the step, the requirements and decisions it names, and runs `pnpm lint`, `pnpm test`, and `pnpm test:integration` and the smoke test where the step touches the API, the database or the image; a step with screens also passes the self-check of [`build-screen`](../.claude/skills/build-screen/SKILL.md). A second worker only for two halves that are truly independent, touch different files and clearly go faster side by side. A worker does not commit; the session checks its work against the step and commits it.
6. **Close it** — set the status to `done`, run `pnpm plan:update`, commit, push the batch's branch so that the checks run, and fill the step's line in the pull request; then take the next step of the batch. The pull request is merged by squash when the batch's last step is closed and the checks pass. A line of "Done when" that cannot be made to hold without money, an account or the owner's hands moves to the step's "Owner only" with what it needs; one that cannot hold for another reason is rewritten in the same pull request to what can, with the reason under "Decided".

**Batches.** Steps reach `main` in batches, so that the rest of S1 is three pull requests (the owner's decision of 14 December 2026). A batch is one branch, `<type>/<first step>-to-<last step>-<slug>`, and one pull request, opened as a draft at its first claim and listing each step with what it decided, its screens and what it left for the owner. Inside it each step is still claimed, built by one `step-worker`, checked, committed with `Refs: <its ID>` and closed in the plan on its own, in the batch's order; the branch is pushed after each step closes, so that the checks run early, and the pull request is merged by squash when its last step is closed and the four checks pass. A batch may be one step when that is all that is ready. The batches of the rest of S1, in their order:

1. `S1.3-08`, `S1.3-12`, `S1.4-01`, `S1.4-03`, `S1.4-09`, `S1.4-11`, `S1.4-06`;
2. `S1.8-01`, `S1.10-01`, `S1.10-04`;
3. `S1.5-01`, `S1.5-05`, `S1.6-02`, `S1.6-04`, `S1.9-01`, `S1.9-02` and the gate `S1.9-99`.

`S1.3-07` is carried to `main` on its own, before the first. `S1.11-01`, the show, is carried to `main` on its own too, before the first batch; the first batch's `S1.3-08` may join it when it is ready in time (the owner's decision of 14 December 2026, evening). When a step of a batch turns `blocked`, the batch goes on with the steps that do not wait for it and is merged when they are closed; the blocked step, and those that wait for it, go into a later batch.

**"Owner only"** marks what a session cannot do: anything on a real phone or in the street, accounts and keys, spending, and the owner's own listening, reading or labelling where it would add to the session's. The session prepares it, writes it into the step, and moves on: an "Owner only" line never blocks a step, a gate or an increment (the owner's rule of 14 December 2026). The owner's list is [below](#what-only-the-owner-can-do).

## How an increment is opened

An increment is opened by its first ready step, which the session takes as it takes any other: no critic reshapes the increment first (the owner's decision of 14 December 2026). A step that proves too large, too small or wrong is reshaped by the session in its own pull request, as [improving on the plan](#improving-on-the-plan) says.

## How a stage is closed

An increment ends when its last step is done: since the owner's decision of 14 December 2026 it has no gate of its own. A stage ends with one gate, the last step of its last increment (`Closing stage S1`), and the skill [`stage-gate`](../.claude/skills/stage-gate/SKILL.md) is its procedure. Every screen the stage built or changed that no gate before it reviewed — in S1, every screen of S1.3 to S1.10, which `S1.9-99` lists — gets one front review by the skill [`ui-review`](../.claude/skills/ui-review/SKILL.md): it looks for what reads as machine-made and for poor UI, and what it finds is corrected in the gate's pull request. The outcome of that review — or "no screens were built" — goes into the gate's "Review" field; only then is the gate `done`, and only then can a step of the next stage start.

The increments of S2–S5 were planned before that decision, each with a gate, and keep them: such a gate is run by the same skill over the screens built since the gate before it, and no step of a later increment starts while it is open. A gate inside a stage may be `dropped` like any step, with a "Dropped" field, and every dependency on it repointed to the last build steps of its increment; the gate of a stage never is.

The gate that closes a stage also applies the rule of [specification §7.4](PRODUCT-SPEC.md#74-when-a-stage-is-done), and waits for every build step of the stage. It does not wait for the stage's checks: a check still open goes into the known limitations of the record of §7.4 as "pending the owner's check: <step ID> — <what it measures>", and if its verdict later changes anything, that becomes a new step.

## Improving on the plan

A session is expected to think about the product, not only to execute the step.

- **Do without asking** every improvement that costs nothing and needs no account — inside the step or beside it, with the specification, a decision record or a glossary term changed in the same pull request when the improvement needs it, dated, under the owner's rule of 14 December 2026. Record it in the [improvement log](#improvement-log), and a change of the plan in the [change log](#plan-change-log).
- **Never spend or create** money, accounts or cloud resources. Name what would need them in [proposals for the owner](#proposals-for-the-owner), with the price where there is one, and go on without it.

**Changing the plan is part of the work.** Split a step that proved too large, merge steps that are one outcome, add one that was missing, reorder when a dependency was wrong, describe a vague step in full, set to `dropped` one that a check or a decision made unnecessary — with a "Dropped" field saying why; the gate of a stage is never dropped — and record it in the [change log](#plan-change-log). `pnpm lint` then checks that every requirement of the specification still has a step in its stage, that dependencies exist, point backwards, do not loop and rest on no dropped gate, that every stage ends with its gate and an increment has at most one, as its last step, that a closed step has every task ticked and a closed gate its "Review" field, and that the maps and the board match the steps (`scripts/check-work-plan.mjs`, proven rule by rule in `tools/architecture-tests/src/work-plan.test.ts`).

## The map

The stages in order, and the increments of each with their progress. Grey — not started, yellow — under way, green — done. Each increment below has a map of its own: a box is a step, a rounded box is a check, a hexagon is the gate, an arrow reads "is needed by", and a dashed box is a step of another increment.

<!-- generated:map -->
<!-- prettier-ignore-start -->
```mermaid
flowchart LR
  classDef done fill:#d3f9d8,stroke:#2b8a3e,color:#000
  classDef progress fill:#fff3bf,stroke:#e67700,color:#000
  classDef blocked fill:#ffe3e3,stroke:#c92a2a,color:#000
  classDef todo fill:#f1f3f5,stroke:#868e96,color:#000
  classDef outside fill:#ffffff,stroke:#868e96,stroke-dasharray:4 3,color:#000
  subgraph S0["Stage zero — the design, approved by the owner"]
    direction TB
    S0_1["<b>S0.1</b> · The approved design<br/>6 of 6 done"]:::done
  end
  subgraph S1["Stage S1 — a solo Outing on foot"]
    direction TB
    S1_0["<b>S1.0</b> · What was built before the plan changed shape<br/>11 of 11 done"]:::done
    S1_1["<b>S1.1</b> · A walk on the map, in the fixed town<br/>14 of 14 done"]:::done
    S1_2["<b>S1.2</b> · Keep, change and hand over a Route<br/>7 of 8 done"]:::progress
    S1_3["<b>S1.3</b> · The base of Places<br/>11 of 13 done"]:::progress
    S1_11["<b>S1.11</b> · The show<br/>0 of 1 done"]:::progress
    S1_4["<b>S1.4</b> · Knowledge: what the guide knows<br/>9 of 14 done"]:::progress
    S1_8["<b>S1.8</b> · Accounts<br/>3 of 4 done"]:::progress
    S1_10["<b>S1.10</b> · A Party agrees on a Route<br/>4 of 6 done"]:::progress
    S1_5["<b>S1.5</b> · Voice<br/>5 of 7 done"]:::progress
    S1_6["<b>S1.6</b> · The guided Outing<br/>4 of 6 done"]:::progress
    S1_9["<b>S1.9</b> · Closing stage S1<br/>1 of 4 done"]:::progress
  end
  subgraph S2["Stage S2 — the Party"]
    direction TB
    S2_0["<b>S2.0</b> · Feedback and operations, on this machine and then in the cloud<br/>0 of 19 done"]:::todo
    S2_2["<b>S2.2</b> · The Party, live<br/>0 of 6 done"]:::todo
    S2_3["<b>S2.3</b> · Around the Party, and closing stage S2<br/>0 of 4 done"]:::todo
  end
  subgraph S3["Stage S3 — the Catalog"]
    direction TB
    S3_1["<b>S3.1</b> · Routes in the Catalog<br/>0 of 6 done"]:::todo
    S3_2["<b>S3.2</b> · What the Catalog teaches, and closing stage S3<br/>0 of 6 done"]:::todo
  end
  subgraph S4["Stage S4 — beta: the way in the app, without a network, bicycle and car"]
    direction TB
    S4_1["<b>S4.1</b> · Beta: the way in the app, and the Outing without a network<br/>0 of 4 done"]:::todo
    S4_2["<b>S4.2</b> · Beta: bicycle and car<br/>0 of 5 done"]:::todo
  end
  subgraph S5["Stage S5 — other cities"]
    direction TB
    S5_1["<b>S5.1</b> · Other cities of Belarus<br/>0 of 4 done"]:::todo
  end
  S0 ==> S1 ==> S2 ==> S3 ==> S4 ==> S5
```
<!-- prettier-ignore-end -->
<!-- /generated -->

## Status board

Generated from the steps; change a status in its step, never here.

<!-- generated:board -->
<!-- prettier-ignore-start -->
148 steps in 20 increments: 71 todo · 2 in progress · 0 blocked · 43 done · 32 dropped.

| Step | Title | Kind | Status | Depends on |
|---|---|---|---|---|
| S0.1-01 | Design brief and three directions | build | **done** | — |
| S0.1-02 | Design system | build | **done** | S0.1-01 |
| S0.1-03 | Screens of the solo Outing on iOS and Android | build | **done** | S0.1-02 |
| S0.1-04 | Screens of the web and of the console | build | **done** | S0.1-02 |
| S0.1-05 | Key screens of the Party and of the Catalog | build | **done** | S0.1-02 |
| S0.1-99 | Walk-through and the owner's approval | gate | **done** | S0.1-03, S0.1-04, S0.1-05 |
| S1.0-01 | Repository skeleton | build | **done** | — |
| S1.0-02 | Repository on GitHub with hooks and a green pipeline | build | **done** | S1.0-01 |
| S1.0-03 | Error envelope, validation and client version | build | **done** | — |
| S1.0-04 | Module schemas, transactions and domain events | build | **done** | — |
| S1.0-05 | Planner on the phone's engine in the pipeline | build | **done** | — |
| S1.0-06 | Object-store port, S3 adapter and signed links | build | **done** | — |
| S1.0-07 | Design system in code | build | **done** | S0.1-99 |
| S1.0-08 | Shared description of a planning problem | build | **done** | — |
| S1.0-09 | Application shell and languages | build | **done** | — |
| S1.0-10 | Arrival trigger rules | build | **done** | — |
| S1.0-99 | Gate: the critic's review of S1.0 | gate | **done** | S1.0-01, S1.0-02, S1.0-03, S1.0-04, S1.0-05, S1.0-06, S1.0-07, S1.0-08, S1.0-09, S1.0-10 |
| S1.1-01 | The Place model ‖ walking times | build | **done** | S1.0-99, S1.0-03, S1.0-04, S1.0-08 |
| S1.1-02 | Territories, opening hours and the seed of the fixed town | build | **done** | S1.1-01 |
| S1.1-03 | The verifier ‖ candidate scoring | build | **done** | S1.0-99, S1.0-08 |
| S1.1-04 | One feasible Route, planned off the request thread | build | **done** | S1.1-03, S1.0-03 |
| S1.1-05 | Options, reasons and what to relax, under suites that gate every change | build | **done** | S1.1-04, S1.0-05 |
| S1.1-06 | The city version of the fixed town | build | **done** | S1.1-01, S1.1-02, S1.0-06, S1.0-08 |
| S1.1-07 | Identity, limits and the planning API | build | **done** | S1.1-01, S1.1-04, S1.1-05, S1.1-06, S1.0-03, S1.0-04 |
| S1.1-08 | Interface languages | build | **done** | S1.0-99, S1.0-03, S1.0-07, S1.0-09 |
| S1.1-09 | The map, the Profile and the request screens | build | **done** | S1.1-07, S1.1-08, S1.0-07, S1.0-09, S0.1-99 |
| S1.1-10 | The first city on the developer's machine | build | **done** | S1.1-06, S1.1-07, S1.1-09 |
| S1.1-11 | Routes a local would walk | build | **done** | S1.1-10 |
| S1.1-12 | Answers within three seconds on the first city | build | **done** | S1.1-11 |
| S1.1-13 | The request and the Routes, to the bar of the screen rules | build | **done** | S1.1-11 |
| S1.1-99 | Gate: the critic's review of S1.1 | gate | **done** | S1.1-01, S1.1-02, S1.1-03, S1.1-04, S1.1-05, S1.1-06, S1.1-07, S1.1-08, S1.1-09, S1.1-10, S1.1-11, S1.1-12, S1.1-13 |
| S1.2-01 | The journal, and a saved Route that reaches the server exactly once | build | **done** | S1.1-99, S1.1-01, S1.1-04, S1.1-07, S1.1-09, S1.0-03, S1.0-04, S1.0-09 |
| S1.2-02 | Edit a saved Route, and open it from the collection | build | **done** | S1.2-01, S1.1-01, S1.1-03, S1.1-04, S1.1-07, S1.1-09, S1.0-05, S1.0-07, S0.1-99 |
| S1.2-03 | Editing screens and the collection | build | **dropped** | S1.2-01, S1.2-02 |
| S1.2-04 | The Route Page, and handing a Route to other map applications | build | **done** | S1.2-02, S1.1-09, S1.0-07, S0.1-99 |
| S1.2-05 | Yardsticks of Route quality and walking times on the real city | build | **done** | S1.1-10, S1.1-05, S1.1-07, S1.1-11 |
| S1.2-06 | check: handed-over Routes on both phones | check | **in progress** | S1.2-04 |
| S1.2-07 | Walking lines for edited Routes, and copies that can be edited | build | **done** | S1.2-02, S1.2-04 |
| S1.2-99 | Gate: the critic's review of S1.2 | gate | **done** | S1.2-01, S1.2-02, S1.2-04, S1.2-05, S1.2-07 |
| S1.3-10 | The engine of an Outing, built for the device check | build | **done** | S1.1-09, S1.1-04, S1.0-09, S1.0-10 |
| S1.3-11 | check: the device check on an iPhone and an Android phone | check | todo | S1.3-10 |
| S1.3-01 | Jobs on a schedule, and internal roles | build | **dropped** | S1.2-99, S1.1-07 |
| S1.3-02 | Change records, history and undo; doubles that fail on purpose | build | **dropped** | S1.3-01, S1.1-01, S1.1-02, S1.0-06 |
| S1.3-03 | Sources: the map, Wikidata and popularity on one connector framework | build | **done** | S1.2-99, S1.1-06, S1.1-10, S1.0-06 |
| S1.3-04 | The base gathered and matched through change records | build | **done** | S1.3-03, S1.1-01, S1.1-02, S1.1-06 |
| S1.3-05 | The console: a Curator signs in, finds, traces and edits Places | build | **done** | S1.3-04, S1.1-07, S1.0-03, S1.0-07, S0.1-99 |
| S1.3-06 | The outbox, status rules and the queue of Proposed Changes | build | **dropped** | S1.3-04, S1.3-02, S1.3-01, S1.1-07, S1.0-04, S0.1-99, S1.0-07 |
| S1.3-07 | The base re-read on the hour, and a change reaching Routes within a day | build | **done** | S1.3-04, S1.3-03, S1.2-02, S1.2-07, S1.0-04 |
| S1.3-08 | The Curator's queues | build | **done** | S1.3-07, S1.3-05, S1.0-04, S1.0-07, S0.1-99 |
| S1.3-09 | City versions from the base, refreshed daily | build | **dropped** | S1.3-07, S1.3-05, S1.3-04, S1.3-03, S1.3-01, S1.1-06 |
| S1.3-12 | The country gathered, the first city published — in the local environment | build | todo | S1.3-08, S1.3-07, S1.2-05 |
| S1.3-99 | Gate: closing S1.3 | gate | **dropped** | S1.3-03, S1.3-04, S1.3-05, S1.3-07, S1.3-08, S1.3-10, S1.3-12 |
| S1.11-01 | The show: what a person sees, end to end | build | **in progress** | S1.3-07, S1.3-10, S1.2-04, S1.2-07, S1.1-09 |
| S1.4-01 | Models, sources of facts, and photographs | build | todo | S1.3-12, S1.3-03, S1.3-05, S1.3-07, S1.3-08, S1.2-02, S1.2-04, S1.1-09, S1.0-06 |
| S1.4-02 | Model adapters, sources of facts and photos | build | **dropped** | S1.4-01 |
| S1.4-03 | From a Place to a checked Story | build | todo | S1.4-01, S1.3-04, S1.3-05, S1.3-07, S0.1-99, S1.0-07 |
| S1.4-04 | Stories in their forms, and the statement check | build | **dropped** | S1.4-03 |
| S1.4-05 | Theme scores, names, and Preparation of a Place end to end | build | **dropped** | S1.4-03 |
| S1.4-09 | What a person reads, and the Wish | build | todo | S1.4-03, S1.4-01, S1.3-04, S1.3-05, S1.3-07, S1.2-02, S1.2-04, S1.1-07, S1.1-09, S1.0-03, S1.0-08, S0.1-99, S1.0-07 |
| S1.4-10 | The Wish | build | **dropped** | S1.4-09 |
| S1.4-11 | Venues, and stale Dossiers | build | todo | S1.4-03, S1.3-04, S1.3-05, S1.3-07, S1.3-08, S0.1-99, S1.0-07 |
| S1.4-06 | The model and thresholds chosen, and the first city prepared as text | build | todo | S1.4-01, S1.4-03, S1.4-09, S1.4-11, S1.3-12 |
| S1.4-07 | check: comparison of language models on ten Places | check | **dropped** | S1.4-06 |
| S1.4-08 | check: the labelled sample of sentence–fact pairs | check | **dropped** | S1.4-06 |
| S1.4-12 | The chosen model and thresholds applied | build | **dropped** | S1.4-06 |
| S1.4-13 | The first city prepared as text | build | **dropped** | S1.4-06 |
| S1.4-99 | Gate: closing S1.4 | gate | **dropped** | S1.4-01, S1.4-03, S1.4-09, S1.4-11, S1.4-06 |
| S1.8-01 | Registration and sign-in, and a person's data on every device | build | todo | S1.4-06, S1.3-08, S1.2-01, S1.2-02, S1.1-07, S1.1-09, S1.0-07, S0.1-99 |
| S1.8-07 | The Profile on every device | build | **dropped** | S1.8-01, S1.1-07, S1.1-09, S1.0-07, S0.1-99 |
| S1.8-02 | A person's data on every device | build | **dropped** | S1.8-01, S1.8-07, S1.2-01, S1.2-02, S1.0-07, S0.1-99 |
| S1.8-99 | Gate: closing S1.8 | gate | **dropped** | S1.8-01 |
| S1.10-01 | The Party's screens, the Invitation and the answers | build | todo | S1.8-01, S1.4-09, S1.2-01, S1.2-04, S1.1-07, S1.0-04, S0.1-99 |
| S1.10-02 | Outings with an Invitation | build | **dropped** | S1.10-01 |
| S1.10-03 | Answers of Participants | build | **dropped** | S1.10-01 |
| S1.10-04 | Planning for the whole Party, voting and the choice | build | todo | S1.10-01 |
| S1.10-05 | Voting and the choice | build | **dropped** | S1.10-04 |
| S1.10-99 | Gate: closing S1.10 | gate | **dropped** | S1.10-01, S1.10-04 |
| S1.5-01 | Narration | build | todo | S1.10-04, S1.4-01, S1.4-03, S1.4-09, S1.3-04, S1.3-10, S1.2-04, S1.0-03, S1.0-06, S0.1-99, S1.0-07 |
| S1.5-02 | Narration with back-transcription; the pronunciation editor; the listening harness | build | **dropped** | S1.5-01 |
| S1.5-03 | check: the listening comparison of voices | check | **dropped** | S1.5-01 |
| S1.5-04 | The chosen voice applied; listening in the console and on the web | build | **dropped** | S1.5-01 |
| S1.5-05 | The Curator's listening, introductions, finales and bridges, and the first city narrated | build | todo | S1.5-01, S1.4-03, S1.4-06, S1.4-09, S1.3-05, S1.2-02, S0.1-99, S1.0-07 |
| S1.5-06 | Narration of the first city | build | **dropped** | S1.5-05 |
| S1.5-99 | Gate: closing S1.5 | gate | **dropped** | S1.5-01, S1.5-05 |
| S1.6-02 | The Route Pack, the Outing screen and its lifecycle, and past Outings | build | todo | S1.5-01, S1.5-05, S1.4-01, S1.4-09, S1.10-01, S1.8-01, S1.3-10, S1.2-01, S1.2-02, S1.1-07, S1.1-09, S1.1-01, S1.0-06, S1.0-07, S0.1-99 |
| S1.6-03 | The Outing screen and its lifecycle | build | **dropped** | S1.6-02 |
| S1.6-04 | The guide on the walk | build | todo | S1.6-02, S1.5-01, S1.5-05, S1.4-01, S1.4-09, S1.3-10, S1.2-01, S1.2-02, S1.1-05, S1.1-07, S1.0-07, S0.1-99 |
| S1.6-05 | Bridges, the introduction and the finale; replanning on the device | build | **dropped** | S1.6-04 |
| S1.6-06 | When the network drops | build | **dropped** | S1.6-04 |
| S1.6-99 | Gate: closing S1.6 | gate | **dropped** | S1.6-02, S1.6-04 |
| S1.9-01 | The native Outing engine — only if the device check failed | build | todo | S1.6-04, S1.3-11 |
| S1.9-02 | S1 proven | build | todo | S1.6-04, S1.10-01, S1.5-01, S1.5-05, S1.4-09, S1.4-11, S1.3-05, S1.3-07, S1.3-08, S1.2-04, S1.1-06, S1.1-09 |
| S1.9-04 | The scenarios of S1 automated, and the record of the stage | build | **dropped** | S1.9-02 |
| S1.9-99 | Closing stage S1 | gate | todo | S1.9-01, S1.9-02 |
| S2.0-08 | Configuration, secrets and telemetry, as the cloud will mount them | build | todo | S1.9-99, S1.3-07, S1.0-03 |
| S2.0-09 | Release and rollback by digest on this machine, and the reachability page | build | todo | S2.0-08, S1.2-04, S1.0-03 |
| S2.0-10 | Compatibility suites and the load harness | build | todo | S2.0-09, S1.1-04, S1.1-07, S1.2-01, S1.2-04, S1.0-03, S1.0-04 |
| S2.0-11 | What else the cloud does, imitated | build | todo | S2.0-08, S2.0-10, S1.3-07, S1.3-08 |
| S2.0-12 | Field protocol and calibration | build | todo | S2.0-09, S1.6-04, S1.4-06, S1.5-05 |
| S2.0-13 | Product events and ratings | build | todo | S1.8-01, S1.6-04, S1.2-01, S1.1-07, S1.0-04, S1.0-07, S0.1-99 |
| S2.0-14 | Corrections, their outcome and their inbox | build | todo | S2.0-13, S1.9-02, S1.5-01, S1.4-03, S1.4-09, S1.3-07, S1.3-08, S1.0-07, S0.1-99 |
| S2.0-15 | Notifications, the daily export, and measures in the console | build | todo | S2.0-13, S2.0-14, S1.5-05, S1.4-01, S1.4-09, S2.0-11, S1.3-05, S1.3-07, S1.3-08, S1.2-02, S1.0-06, S1.0-07, S0.1-99 |
| S2.0-16 | Backups, administration and account deletion | build | todo | S1.8-01, S2.0-13, S2.0-14, S1.4-01, S1.3-04, S1.3-05, S1.3-07, S1.3-08, S1.2-01, S1.2-02, S1.1-07, S1.0-06, S1.0-07, S0.1-99 |
| S2.0-17 | Budgets and alerts; privacy tests | build | todo | S2.0-13, S2.0-16, S1.4-01, S1.4-09, S2.0-08, S1.3-05, S1.3-07, S1.3-08, S1.2-04, S1.0-07, S0.1-99 |
| S2.0-18 | Sizing from the measurements | build | todo | S2.0-17, S2.0-10, S2.0-11 |
| S2.0-01 | The cloud environment in Terraform | build | todo | S2.0-08, S2.0-11 |
| S2.0-02 | Deployment by the pipeline, and the reachability page in the cloud | build | todo | S2.0-01, S2.0-09 |
| S2.0-03 | check: reachability from Belarus | check | todo | S2.0-02 |
| S2.0-04 | check: idle cost and latency | check | todo | S2.0-02, S2.0-10 |
| S2.0-05 | What was gathered and prepared locally, moved to the cloud | build | todo | S2.0-02, S2.0-04, S1.3-12, S1.4-06, S1.5-05 |
| S2.0-06 | check: sizes once a city is published and prepared, in the cloud | check | todo | S2.0-05, S1.5-05 |
| S2.0-07 | Platform alerts, billing budgets and sizes in the cloud | build | todo | S2.0-04, S2.0-06, S2.0-18 |
| S2.0-99 | Gate: closing S2.0 | gate | todo | S2.0-08, S2.0-09, S2.0-10, S2.0-11, S2.0-12, S2.0-13, S2.0-14, S2.0-15, S2.0-16, S2.0-17, S2.0-18, S2.0-01, S2.0-02, S2.0-05, S2.0-07 |
| S2.2-01 | Real-time gateway | build | todo | S2.0-99, S1.10-01, S2.0-04 |
| S2.2-02 | Chat | build | todo | S2.2-01, S1.10-01 |
| S2.2-03 | Complaints and the Moderator | build | todo | S2.2-02, S1.3-05, S1.10-01 |
| S2.2-04 | Meeting Point and position sharing | build | todo | S2.2-01, S1.10-01 |
| S2.2-05 | The shared Outing | build | todo | S2.2-01, S1.10-01 |
| S2.2-99 | Gate: closing S2.2 | gate | todo | S2.2-01, S2.2-02, S2.2-03, S2.2-04, S2.2-05 |
| S2.3-01 | Party notifications | build | todo | S2.2-99, S1.10-04, S1.3-08, S1.10-01 |
| S2.3-02 | Organizer's cover, ratings and inviting again | build | todo | S2.2-05, S1.4-01, S1.10-01 |
| S2.3-03 | Party measures | build | todo | S1.10-04, S2.0-15, S1.10-01 |
| S2.3-99 | Closing stage S2 | gate | todo | S2.2-03, S2.2-04, S2.3-01, S2.3-02, S2.3-03 |
| S3.1-01 | Screens of the Catalog in full | build | todo | S2.3-99, S0.1-99 |
| S3.1-02 | Curator Routes and Catalog filters | build | todo | S2.3-99, S3.1-01 |
| S3.1-03 | Publishing by Users | build | todo | S3.1-02, S2.2-03, S3.1-01 |
| S3.1-04 | Ratings, Reviews and Catalog order | build | todo | S3.1-03, S3.1-01 |
| S3.1-05 | Complaints about publications | build | todo | S3.1-04, S3.1-01 |
| S3.1-99 | Gate: closing S3.1 | gate | todo | S3.1-01, S3.1-02, S3.1-03, S3.1-04, S3.1-05 |
| S3.2-01 | Learning from ratings | build | todo | S3.1-99, S3.1-04, S2.0-15, S3.1-01 |
| S3.2-02 | Recap and the personal map | build | todo | S2.3-99, S3.1-01 |
| S3.2-03 | Ask the guide | build | todo | S2.3-99, S1.4-01, S3.1-01 |
| S3.2-04 | Story text in Belarusian | build | todo | S2.3-99, S3.1-01 |
| S3.2-05 | Pass, subscription and sandbox payments | build | todo | S1.6-02, S3.1-01 |
| S3.2-99 | Closing stage S3 | gate | todo | S3.2-01, S3.1-05, S3.2-02, S3.2-03, S3.2-04, S3.2-05 |
| S4.1-01 | The map and the street network in the Route Pack | build | todo | S3.2-99, S1.6-02, S1.6-04, S1.1-01, S1.1-09 |
| S4.1-02 | Straying, the way back, and triggers on the approach | build | todo | S4.1-01, S1.3-10, S1.6-02 |
| S4.1-03 | The whole Outing in airplane mode | build | todo | S4.1-01, S4.1-02, S1.6-04, S2.0-12 |
| S4.1-99 | Gate: closing S4.1 | gate | todo | S4.1-01, S4.1-02, S4.1-03 |
| S4.2-01 | Screens of bicycle and car, and of other cities | build | todo | S4.1-99, S0.1-99 |
| S4.2-02 | Travel times for bicycle and car | build | todo | S3.2-99 |
| S4.2-03 | Planning by bicycle and car across Territories | build | todo | S4.2-02 |
| S4.2-04 | The Outing while moving | build | todo | S4.2-03, S4.2-01 |
| S4.2-99 | Closing stage S4 | gate | todo | S4.2-01, S4.2-02, S4.2-03, S4.2-04 |
| S5.1-01 | A second city and public Coverage | build | todo | S4.2-99, S3.2-99, S4.2-01 |
| S5.1-02 | Immediate Routes on light data | build | todo | S5.1-01, S4.2-01 |
| S5.1-03 | Preparation started by Users within quotas | build | todo | S5.1-02, S1.4-01, S1.1-07 |
| S5.1-99 | Closing stage S5 | gate | todo | S5.1-01, S5.1-02, S5.1-03 |
<!-- prettier-ignore-end -->
<!-- /generated -->

## S0.1 — The approved design

Before anything of the product is built, the owner sees it: every key screen, on each system it will run on, in a visual language made for this product and for no other. The mockups are also a test of understanding — each screen is a claim about what the specification means, and the owner's corrections show where it was read differently. The design lives in the repository, under `design/`, as files that open locally; it is not a hosted page.

This increment is closed. Its gate was the owner's walk-through with an independent review beside it; the screens of the later stages are designed where they begin to be built (`S1.10-01` for the Party, `S3.1-01`, `S4.2-01`). What moved to stage S4 on 30 November 2026 — the way back to the Route, the map without a network — stays drawn and approved, and waits there.

**Outcome.** The owner has walked through the product on the mockups and approved the design.

<!-- generated:increment S0.1 -->
<!-- prettier-ignore-start -->
```mermaid
flowchart LR
  classDef done fill:#d3f9d8,stroke:#2b8a3e,color:#000
  classDef progress fill:#fff3bf,stroke:#e67700,color:#000
  classDef blocked fill:#ffe3e3,stroke:#c92a2a,color:#000
  classDef todo fill:#f1f3f5,stroke:#868e96,color:#000
  classDef outside fill:#ffffff,stroke:#868e96,stroke-dasharray:4 3,color:#000
  S0_1_01["<b>S0.1-01</b><br/>Design brief and three directions"]:::done
  S0_1_02["<b>S0.1-02</b><br/>Design system"]:::done
  S0_1_03["<b>S0.1-03</b><br/>Screens of the solo Outing on iOS and Android"]:::done
  S0_1_04["<b>S0.1-04</b><br/>Screens of the web and of the console"]:::done
  S0_1_05["<b>S0.1-05</b><br/>Key screens of the Party and of the Catalog"]:::done
  S0_1_99{{"<b>S0.1-99</b><br/>Walk-through and the owner's approval"}}:::done
  S0_1_01 --> S0_1_02
  S0_1_02 --> S0_1_03
  S0_1_02 --> S0_1_04
  S0_1_02 --> S0_1_05
  S0_1_03 --> S0_1_99
  S0_1_04 --> S0_1_99
  S0_1_05 --> S0_1_99
```
<!-- prettier-ignore-end -->
<!-- /generated -->

### S0.1-01 · Design brief and three directions

- **Status:** done
- **Kind:** build
- **Depends on:** —
- **Requirements:** —
- **Decisions:** ADR-0005, ADR-0007, ADR-0008
- **Review:** closed before steps had reviews (pull request #2)
- **Asked:** closed before the plan kept this record
- **Was:** `D-01`

**Outcome.** The owner has chosen one visual direction out of three that differ in kind.

**Tasks**

- [x] Write `design/brief.md` from the specification: who uses the product and in what conditions (walking, one hand, sunlight, headphones, the screen locked), what it should feel like, a list of what it must never look like, and scenarios SC-1…SC-7 as the screens they imply.
- [x] Study what exists and record it with sources: the products named in `docs/research/01-market-competitors-users.md`, and recognised work in maps, audio guides and travel — what to learn from each and what to avoid.
- [x] Propose three directions that differ in idea, not in colour. Each has a name, a reason tied to the subject (a city, a walk, a voice, company), type for Latin and Cyrillic, colour in light and dark, a treatment of the map and of the Story being played, and motion.
- [x] Draw the same two screens in each direction — the Route with its map, and the Outing while a Story plays — for iOS, Android and the web, with the names, times and distances of a real Outing in Russian and English. Story text is taken from a cited passage of an open source, or marked as sample text: no history is invented for a mockup.
- [x] Put the three side by side as static pages under `design/directions/`, opened with one command. `design/README.md` says how to open them and which checks of the repository apply to the folder.

**Done when**

- Each direction shows both screens on all three systems, in light and dark, in both languages, with no filler text.
- Every font and image used has a licence that allows shipping it, recorded in the brief.
- The owner's choice — or the request for another round — is written into `design/brief.md`.

**Owner only.** Choosing the direction.

### S0.1-02 · Design system

- **Status:** done
- **Kind:** build
- **Depends on:** S0.1-01
- **Requirements:** `NFR-24`, `NFR-25`, `NFR-27`
- **Decisions:** ADR-0005, ADR-0007 (point 6), ADR-0008
- **Review:** closed before steps had reviews (pull request #3)
- **Asked:** closed before the plan kept this record
- **Was:** `D-02`

**Outcome.** One system of tokens and components from which every screen is made, the same idea on each platform and native to each.

**Tasks**

- [x] Define the tokens in one source file that the applications can later import: colour for light, dark and bright sunlight; a type scale; spacing; radii; elevation; motion.
- [x] Draw the style of the map for light and dark, for the tile schema of ADR-0008, so that the Route and the person's position read at a glance.
- [x] Draw the components: buttons, inputs, sheets, lists, the Story player, progress along a Route, map markers, and the states every screen needs — loading, empty, no network, unavailable, error.
- [x] Write down where iOS and Android differ and why: navigation, back, sheets, system controls, the lock screen.
- [x] Draw an icon set of the product's own, or choose a licensed one; pictographic characters are not icons.
- [x] Design the product's own mark in the chosen direction: the application's icon and a wordmark.
- [x] Study motion for the moments that carry the product — arriving at a Place, a Story starting by itself, the Route recalculating — and keep each as a short animated page.
- [x] Set the accessibility rules and check them: contrast at WCAG 2.2 level AA, touch targets, text that scales, labels for screen readers, one-handed reach.

**Done when**

- `design/system/` shows every token and every component, in light and dark, in Russian and English, and for iOS and Android wherever they differ.
- A script checks every text-on-background pair of the tokens against level AA, and it passes.
- Every interactive component is at least as large as its platform's minimum touch target.
- The icon, the wordmark and each of the three motion studies exist and are shown on the system's page.

**Room to improve.** Short sounds for arrival and for a Story starting, designed with the motion.

### S0.1-03 · Screens of the solo Outing on iOS and Android

- **Status:** done
- **Kind:** build
- **Depends on:** S0.1-02
- **Requirements:** —
- **Decisions:** ADR-0005, ADR-0008, ADR-0016, ADR-0017
- **Review:** closed before steps had reviews (pull request #4)
- **Asked:** closed before the plan kept this record
- **Was:** `D-03`

**Outcome.** Every screen that stage S1 builds for the phone exists for both systems, with real content, in every state.

**Tasks**

- [x] Stage S1, the solo Outing: first launch and the one-minute set-up of the Profile; the Route request with its Wish; "how I understood your request"; the Route options; the Route as a map and a list with "why it is here"; editing with violations listed; the answer when nothing fits, with its one-tap relaxations; the versions of a Route; the download of the Route Pack with its size and the Wi-Fi-only choice; the Outing in Guided and in Quiet Mode; the Story with its text following the audio and its sources one tap away; the lock screen; "Are you at…?"; straying from the Route; skip, shorten, extend and a Break; the battery warning; the end of the Outing with ratings; a Correction on a sentence; saved Routes and past Outings; sign-in, what a Guest keeps and the question about merging; "my Corrections" with their outcomes; the list of notifications; deleting the account; "update required"; settings.
- [x] The same screens with no network: what needs one is shown as unavailable, never hidden.
- [x] Use the names, times and distances of a real Outing in Russian and in English. Story text is taken from a cited passage of an open source, or marked as sample text.
- [x] Note on every screen the requirement IDs it shows, so that a remark of the owner leads back to the specification.

**Done when**

- Every screen of the list exists for iOS and for Android, in light and dark.
- Each screen of stage S1 is drawn in its states: usual, loading, empty, no network, error.
- Scenarios SC-1 and SC-4 can be followed from the first screen to the last without a missing step.

### S0.1-04 · Screens of the web and of the console

- **Status:** done
- **Kind:** build
- **Depends on:** S0.1-02
- **Requirements:** —
- **Decisions:** ADR-0007
- **Review:** closed before steps had reviews (pull request #5)
- **Asked:** closed before the plan kept this record
- **Was:** `D-04`

**Outcome.** Every key page of the public web and of the internal console exists, for a phone's browser and for a desktop.

**Tasks**

- [x] The public web: the Route Page as it opens from a messenger; the Invitation page that is answered in a minute; the Route request and editing; playing a Story by hand; sign-in and deleting the account.
- [x] The preview a messenger shows for a Route Page and for an Invitation.
- [x] Note on every page the requirement IDs it shows.
- [x] The console, desktop first: the verification queue; the Dossier editor with facts, sources, sensitivity and the preview of Stories; the pronunciation editor with playback; the Place editor with its map; the queue of Proposed Changes with the history of a Place; the Corrections inbox; starting Preparation and watching its progress and cost; the Sources with doubtful matches and the table of Freshness Checks; Venue selection; the dashboards; Administration with roles, Plans, budgets and the audit log.

**Done when**

- Every page of the public web is drawn at the width of a phone and of a desktop.
- Scenarios SC-5 and SC-6 can be followed through the console's screens without a missing step.
- The console and the public web are visibly one family and are never mistaken for each other.

### S0.1-05 · Key screens of the Party and of the Catalog

- **Status:** done
- **Kind:** build
- **Depends on:** S0.1-02
- **Requirements:** —
- **Decisions:** ADR-0007, ADR-0018, ADR-0022
- **Review:** closed before steps had reviews (pull request #6)
- **Asked:** closed before the plan kept this record
- **Was:** `D-09`

**Outcome.** The owner sees where the product goes after the solo Outing: the main screens of stages S2 and S3, drawn in the same system, before anything is built.

**Tasks**

- [x] Stage S2, the Party: creating an Outing with an Invitation; the Invitation page and its answer; the options with what is in each for whom; voting; the Chat; the Meeting Point and who is on the way.
- [x] Stage S3, the Catalog: the Catalog with its filters; a published Route with its Reviews; the Recap; the personal map of Visits.
- [x] Draw each for the phone on both systems and, where the web has it, for the web.
- [x] Note on every screen the requirement IDs it shows.

**Done when**

- Every screen of the two lists exists in light and dark, in Russian and English.
- Scenarios SC-2 and SC-7 can be followed through their main steps; the full sets of screens come with `S1.10-01` and `S3.1-01`.

### S0.1-99 · Walk-through and the owner's approval

- **Status:** done
- **Kind:** gate
- **Depends on:** S0.1-03, S0.1-04, S0.1-05
- **Requirements:** —
- **Decisions:** ADR-0005, ADR-0007
- **Review:** `docs/reviews/S0.1.md` — the owner's walk-through and an independent review of twenty-two findings (pull request #7)
- **Asked:** closed before the plan kept this record
- **Was:** `D-05`

**Outcome.** The owner has walked through the product on the mockups and approved the design, and everything the walk showed about the product is written down.

**Tasks**

- [x] Link the screens into click-through walks of scenarios SC-1, SC-2, SC-4, SC-5, SC-6 and SC-7 under `design/walkthrough/`, opened with one command.
- [x] Review every screen against the brief's list of what the product must never look like, and against the usual marks of generated design: stock gradients, glass panels for their own sake, pictographic characters as icons, interchangeable grids of cards, filler copy. Correct what is found.
- [x] Have an independent reviewer do the same review without being told the reasoning behind the direction, and settle each of its findings.
- [x] Check that every package of stage S1 with a screen to build has that screen among the mockups; draw what is missing.
- [x] Serve the walks over the local network, so that they open at real size on the owner's iPhone and Android phone, outdoors as well as indoors.
- [x] Walk the owner through. Sort every remark into a change of design, made here, or a place where the specification was understood differently, listed for the owner to decide.
- [x] Export each approved screen as an image under `design/approved/`, as the fixed reference that built screens are later compared with.

**Done when**

- Each of the six walks runs from its first screen to its last without a dead end.
- No finding of either review is left open.
- Every stumble of the first-time walkers is either designed out or recorded with the reason it stays.
- The owner's approval is recorded in `design/README.md` with the list of approved screens.
- Every difference in understanding is either corrected in the mockups or handed to the owner as a question about the specification.

**Owner only.** The walk-through on both phones and the approval. Asking two or three people who have never seen the product to go through scenario SC-1 on the mockups while their stumbles are noted. A change to the specification that the walk-through suggests.

**Room to improve.** The images a store listing needs.

## S1.0 — What was built before the plan changed shape

The first plan was cut by module, and ten of its packages were done when the plan became a chain: the repository and its pipeline, the pieces every module stands on, the shared description of a planning problem, the application shell and the arrival triggers. They are kept here as they were closed.

What they did not have is a critic. The gate of this increment is the first use of the new way of working: before anything is built on these foundations, an independent critic reads them against what they claimed.

**Outcome.** The foundations run with one command, pass their own checks, and have been through an independent critic.

<!-- generated:increment S1.0 -->
<!-- prettier-ignore-start -->
```mermaid
flowchart LR
  classDef done fill:#d3f9d8,stroke:#2b8a3e,color:#000
  classDef progress fill:#fff3bf,stroke:#e67700,color:#000
  classDef blocked fill:#ffe3e3,stroke:#c92a2a,color:#000
  classDef todo fill:#f1f3f5,stroke:#868e96,color:#000
  classDef outside fill:#ffffff,stroke:#868e96,stroke-dasharray:4 3,color:#000
  S1_0_01["<b>S1.0-01</b><br/>Repository skeleton"]:::done
  S1_0_02["<b>S1.0-02</b><br/>Repository on GitHub with hooks and a green pipeline"]:::done
  S1_0_03["<b>S1.0-03</b><br/>Error envelope, validation and client version"]:::done
  S1_0_04["<b>S1.0-04</b><br/>Module schemas, transactions and domain events"]:::done
  S1_0_05["<b>S1.0-05</b><br/>Planner on the phone's engine in the pipeline"]:::done
  S1_0_06["<b>S1.0-06</b><br/>Object-store port, S3 adapter and signed links"]:::done
  S1_0_07["<b>S1.0-07</b><br/>Design system in code"]:::done
  S1_0_08["<b>S1.0-08</b><br/>Shared description of a planning problem"]:::done
  S1_0_09["<b>S1.0-09</b><br/>Application shell and languages"]:::done
  S1_0_10["<b>S1.0-10</b><br/>Arrival trigger rules"]:::done
  S1_0_99{{"<b>S1.0-99</b><br/>Gate: the critic's review of S1.0"}}:::done
  S0_1_99(["S0.1-99"]):::outside
  S1_0_01 --> S1_0_02
  S0_1_99 --> S1_0_07
  S1_0_01 --> S1_0_99
  S1_0_02 --> S1_0_99
  S1_0_03 --> S1_0_99
  S1_0_04 --> S1_0_99
  S1_0_05 --> S1_0_99
  S1_0_06 --> S1_0_99
  S1_0_07 --> S1_0_99
  S1_0_08 --> S1_0_99
  S1_0_09 --> S1_0_99
  S1_0_10 --> S1_0_99
```
<!-- prettier-ignore-end -->
<!-- /generated -->

### S1.0-01 · Repository skeleton

- **Status:** done
- **Kind:** build
- **Depends on:** —
- **Requirements:** `NFR-33`
- **Decisions:** ADR-0001, ADR-0002, ADR-0003, ADR-0004, ADR-0005, ADR-0006, ADR-0007, ADR-0010, ADR-0014, ADR-0019, ADR-0024, ADR-0026, ADR-0027
- **Review:** closed before steps had reviews (the first commits of the repository, before pull request #1)
- **Asked:** closed before the plan kept this record
- **Was:** `F-01`

**Outcome.** An empty but running repository that already enforces the rules of the architecture.

**Tasks**

- [x] The pnpm workspace with strict TypeScript: `apps/api`, `apps/mobile`, `apps/console` and six shared packages as stubs.
- [x] The rules as automated checks, each proven to fail on a deliberate violation: the verifier may not import the planner; no floating-point code in `planner`, `verifier` and `routing`; a module of the API is used only through its `index.ts`.
- [x] One container image with entry points for the API, the worker, a batch job and the migrations; the public web rendered inside the API.
- [x] `docker compose up` with Postgres and PostGIS, the Firebase Authentication emulator, object storage with a public and a private bucket, and a mail catcher.
- [x] Forward-only SQL migrations, the first of which enables PostGIS.
- [x] The `LanguageModel`, `SpeechSynthesis` and `SpeechRecognition` ports, each with an adapter that replays recordings.
- [x] Terraform with providers pinned and no resources.

**Done when**

- `docker compose up --build --wait` starts everything and `node scripts/smoke.mjs` passes every check.
- `pnpm lint` and `pnpm test` pass on a fresh clone, with nothing built.

**Room to improve.** What the skeleton leaves out is listed in the README under "Not here yet"; each item is a package of this plan.

### S1.0-02 · Repository on GitHub with hooks and a green pipeline

- **Status:** done
- **Kind:** build
- **Depends on:** S1.0-01
- **Requirements:** `NFR-38`
- **Decisions:** ADR-0002 (point 2)
- **Review:** closed before steps had reviews (pull request #8)
- **Asked:** closed before the plan kept this record
- **Was:** `F-02`

**Outcome.** Every change reaches `main` through a pull request that passed the pipeline.

**Tasks**

- [x] Push the repository; the pipeline runs lint, tests, the compose smoke test and the Terraform checks, and is green.
- [x] Commit-message rules checked by a hook; lint and tests run before every push ([CONTRIBUTING.md](../CONTRIBUTING.md)).
- [x] This work plan, with the script that keeps it in step with the specification.
- [x] Protect `main`: pull requests only, the three checks required, linear history, no force-push.

**Done when**

- A push straight to `main` is refused, and a pull request cannot be merged while a check is failing.
- A commit whose message breaks the rules is refused locally.

**Owner only.** Switching on the protection of `main` in the repository's settings, and logging the repository's account into the `gh` command so that sessions can open pull requests themselves.

### S1.0-03 · Error envelope, validation and client version

- **Status:** done
- **Kind:** build
- **Depends on:** —
- **Requirements:** `NFR-29`, `NFR-38`
- **Decisions:** ADR-0025 (points 1, 2, 4, 5)
- **Review:** closed before steps had reviews (pull request #16)
- **Asked:** closed before the plan kept this record
- **Was:** `F-03`

**Outcome.** Every answer of the API that is an error uses the one envelope of `contracts`, every request and response is validated against its schema at the boundary, every request states the client's version, and an OpenAPI document is generated from `contracts`.

**Tasks**

- [x] Add a global exception filter in `apps/api/src/platform/` that maps every error — validation, not found, refused, unexpected — to `errorEnvelopeSchema`, with a stable `code` and no stack trace or internal detail in the body.
- [x] Introduce the registry of error codes in `contracts` (a closed list grown per package) and a test that every code the API emits is in it.
- [x] Validate request bodies, parameters and queries against the `contracts` schema of the route, and responses in tests (not in production) against their schemas — an interceptor rather than a pipe, since a pipe does not know which endpoint its route serves.
- [x] Define the client-version header in `contracts`; enforce a configurable minimum per client kind (mobile, web, console) and answer below it with the single "update required" code; requests of the three clients to the JSON endpoints without the header are refused with their own code. Pages rendered on the server, link previews, the health checks and the hourly trigger are exempt, and the list of exempt routes is written down.
- [x] Teach each client (mobile, public web, console) to send its version and to show a plain "update required" message from the code, in both languages of `packages/i18n`; the designed screen arrives with each client's own screens.
- [x] Generate an OpenAPI document from `contracts` as a build artefact; fail the pipeline when the generated document is out of date with the schemas.

**Done when**

- Every error answer of every endpoint parses with `errorEnvelopeSchema`; a test walks the registered routes and provokes at least a validation error on each.
- A request with a client version below the minimum gets the "update required" code from every endpoint, and each of the three clients shows the update message for it.
- `pnpm lint` fails when the committed OpenAPI document differs from the one generated from `contracts`.

**Room to improve.** Publish the OpenAPI document with the web build for people outside the repository; a lint rule that forbids throwing framework exceptions with free-text messages outside the filter.

### S1.0-04 · Module schemas, transactions and domain events

- **Status:** done
- **Kind:** build
- **Depends on:** —
- **Requirements:** `NFR-38`, `NFR-29`
- **Decisions:** ADR-0003 (points 1, 5), ADR-0026 (points 1, 2, 5, 7)
- **Review:** closed before steps had reviews (pull request #12)
- **Asked:** closed before the plan kept this record
- **Was:** `F-04`

**Outcome.** Each module of the API owns a Postgres schema of its own, a migration can touch only its module's schema and this is checked automatically, modules share a transaction through one helper, and a module can publish in-process domain events that other modules handle through their interfaces.

**Tasks**

- [x] Give each existing module (`places`, `planning`) a Postgres schema named after it in a migration, and document the convention in `apps/api/migrations/README.md` and `apps/api/src/modules/README.md`.
- [x] Add an automated check (in `tools/architecture-tests`) that a migration named `<module>_…` creates and alters objects only in schema `<module>`, and that module code queries only its own schema — the rule "a module reads and writes only its own tables" stops being review-only.
- [x] Write the transaction helper in `platform/database`: a unit of work that a request opens and passes to the interfaces of several modules, committed once; nested use joins the outer transaction.
- [x] Write the in-process domain-event bus: a module publishes a typed event (schema in `contracts` or in the module's interface) inside a transaction; handlers registered by other modules run inside the same transaction or, when marked so, right after commit within the same request — never after the response (ADR-0024, rule 2).
- [x] Add tests: a rolled-back transaction publishes nothing after commit; a handler's failure inside the transaction rolls the whole unit back; no handler runs after the response is sent.
- [x] Add a test that each migration applied twice in the local environment is a no-op and that migrations only add in the release they appear in (expand), with removals allowed only for objects marked deprecated in an earlier release (contract).

**Done when**

- A deliberate migration that alters another module's schema fails `pnpm test` with a message naming the module, as do the existing architecture rules.
- The transaction and event tests above pass in `pnpm test` and against the compose database in the integration run.
- `docker compose up` applies every migration on a fresh volume and the smoke test passes.

**Room to improve.** A Postgres role per module with grants on its own schema only, so that the rule is enforced by the database as well. "Marked deprecated in an earlier release" is checked as "in an earlier migration file" until deployment (`S2.0-09`) records which migration each release ended with.

### S1.0-05 · Planner on the phone's engine in the pipeline

- **Status:** done
- **Kind:** build
- **Depends on:** —
- **Needs:** The planner, verifier and routing packages and the generator of planning requests used by the property suite (the stubs are enough to set the job up).
- **Requirements:** `NFR-2`, `NFR-38`
- **Decisions:** ADR-0006 (points 2, 9), ADR-0027 (point 2)
- **Review:** closed before steps had reviews (pull request #15)
- **Asked:** closed before the plan kept this record
- **Was:** `F-07`

**Outcome.** On every change the pipeline runs the same fixed set of planning requests on the server's JavaScript engine and on the phone's (the engine the Expo application ships), both from the command line, and fails unless the outputs are byte-identical.

**Tasks**

- [x] Bundle `planner`, `verifier` and `routing` with a small command-line driver into one script for each engine, from the same sources.
- [x] Keep the fixed set of planning requests as a corpus in the repository, with the hash of each expected answer; `S1.1-05` extends it.
- [x] Obtain the phone's engine as a command-line binary in the pipeline at the version the pinned React Native ships, pinned and checksummed, without a device or emulator. No such binary is published for this version of Hermes, so the pipeline builds it from the pinned commit, whose hash and tree hash are checked, and keeps it in its cache.
- [x] Commit a fixed corpus of planning requests (generated once from a seed, including Party-shaped and edge-case requests as they appear) and run it on both engines, writing canonical JSON.
- [x] Compare the outputs byte for byte; on mismatch print the first differing request and the two results.
- [x] Add the job to `.github/workflows/ci.yml` as a required check.

**Done when**

- The new pipeline job passes on `main` and is listed among the required checks.
- A deliberately introduced engine-dependent expression (for example an iteration order that differs between engines) makes the job fail, shown by a test in `tools/architecture-tests`.

**Required check.** The session that closes the package adds the job's name to the required checks of the ruleset of `main`, once the job has passed on `main` — by the owner's standing permission of 26 November 2026.

### S1.0-06 · Object-store port, S3 adapter and signed links

- **Status:** done
- **Kind:** build
- **Depends on:** —
- **Requirements:** `NFR-23`, `NFR-31`, `NFR-33`
- **Decisions:** ADR-0010 (points 3, 5), ADR-0002 (point 3)
- **Review:** closed before steps had reviews (pull request #14)
- **Asked:** closed before the plan kept this record
- **Was:** `F-08`

**Outcome.** Every file the system writes or serves goes through an `ObjectStore` port with a public and a private bucket, content-addressed immutable keys, and signed links for the private bucket, working against the local SeaweedFS and against Cloudflare R2 by configuration.

**Tasks**

- [x] Define the `ObjectStore` port: put by content hash (idempotent: an existing key is not rewritten), head, get with byte ranges, delete (for account deletion and dump retention), list by prefix, and `signedLink(key, lifetime)` for the private bucket.
- [x] Write the S3 adapter with the standard S3 client; endpoint, buckets and credentials are configuration; works with the local emulator and with R2.
- [x] Return public links for the public bucket and signed links (about a day) for the private bucket; issue fresh links on request so that a resumed download can continue.
- [x] Write a fault-injecting double for the port (fails, times out, answers slowly) for other packages' tests.
- [x] Add integration tests against the compose object storage: anonymous read of public, refusal of private, signed link works, altered or expired link is refused, range request returns the range, putting the same content twice writes once.

**Done when**

- The integration tests above pass in the compose environment in the pipeline.
- No module writes files except through the port (import rule in `.dependency-cruiser.cjs`, proven by an architecture test).

**Room to improve.** `put` and `get` hold a whole object in memory; the first file too large for that (a database dump, `S2.0-16`) adds a streaming operation to the port. A conditional write (`If-None-Match`) instead of looking the object up first, once both the local emulator and R2 are known to honour it.

### S1.0-07 · Design system in code

- **Status:** done
- **Kind:** build
- **Depends on:** S0.1-99
- **Requirements:** `NFR-24`, `NFR-27`
- **Decisions:** ADR-0005 (point 2), ADR-0007 (points 1, 4, 6)
- **Review:** closed before steps had reviews (pull request #17)
- **Asked:** closed before the plan kept this record
- **Was:** `F-12`

**Outcome.** The approved design exists as code that the app, the public web and the console import, so that every screen is built from the same tokens and components.

**Tasks**

- [x] Turn the token file of `S0.1-02` into the source that the three clients import; changing a token changes every screen.
- [x] Build the base components for the app and the public web: buttons, inputs, sheets, lists, and the states for loading, empty, no network and error — with minimum target sizes, contrast that holds in sunlight, text that scales, and accessibility labels and roles.
- [x] Build the console's variant of the components on the same tokens.
- [x] Add a page that shows every component in every state, in both languages, to be set beside `design/system/`.
- [x] Add a rule that screens take colour, type and spacing from the tokens only, and prove that it fails on a hard-coded value.

**Done when**

- Each component of `design/system/` has its counterpart in code, shown on the components page in light and dark.
- The rule fails on a deliberate hard-coded colour (architecture test).
- The automated accessibility check passes on the components page.

**Owner only.** Accepting a seventh shared package, if the tokens and components need one: ADR-0005 lists six.

### S1.0-08 · Shared description of a planning problem

- **Status:** done
- **Kind:** build
- **Depends on:** —
- **Requirements:** `RTE-1`, `RTE-4`, `NFR-37`, `PTY-1`
- **Decisions:** ADR-0006 (points 2, 3, 4, 7, 11, 12), ADR-0009 (point 1), ADR-0015 (points 1–3, 7), ADR-0025 (points 2, 3, 5), ADR-0029 (points 3, 5)
- **Review:** closed before steps had reviews (pull request #11)
- **Asked:** closed before the plan kept this record
- **Was:** `S1-RTE-01`

**Outcome.** `packages/contracts` holds the full, integer-only description of a planning problem and of its answer, which both the planner and the verifier are written against.

**Tasks**

- [x] Replace the PLACEHOLDER types in `packages/contracts/src/planning.ts`. Define a problem as: a Travel Mode (`foot`, `bicycle`, `car`); a Party whose members each bring theme weights, Dealbreakers and pace (one member in S1); start and finish nodes; the start time and time budget in seconds; the buffer; whether going inside is allowed; the familiar ↔ unusual setting; whether Places with unknown hours are excluded; pinned Places; a Break request; the option number; and references to the city version, the score versions and the planner configuration.
- [x] Define a candidate as: Place identifier, kind, seen-from-outside or visited-inside, status, visit seconds before pace, opening intervals already intersected with every Territory above it, hours confidence (known or unknown), the flags each Dealbreaker needs (alcohol, inside, stairs, paid entry, religious, cemetery or memorial), fixed-point theme scores, the popularity value and the manual flag. A Break option is a candidate of its own kind.
- [x] Define the travel-time part of the problem: integer seconds between every pair of the problem's nodes (start, finish, candidates), with "no path" stated explicitly. The verifier may depend on `contracts` only, so it must find every travel time inside the problem.
- [x] Define the answer: stops with arrival, start of visit and departure in seconds; legs with their travel seconds; Breaks; per-stop warnings (unknown hours, temporarily closed); per-stop "why" features (the leading themes and their contributions); and the option's character. Separately, define the infeasible answer: which constraint to relax and by how much.
- [x] Define the closed list of violation codes that the verifier reports and an edited Route lists (`EDT-1`), and the stable error codes of the planning API in the envelope of ADR-0025.
- [x] Write zod schemas for the wire form of the request and the answer. The wire request is a shape of its own, apart from the integer planning problem: a start or a finish arrives as a tagged value — a coarse cell, or a point the person picked on the map — and only the wire shape may hold a coordinate. Accept `bicycle` and `car` in the type but refuse them on the wire with a stable "travel mode not offered yet" code until S4.
- [x] Add a test-only entry point that generates planning problems (fast-check arbitraries), so the planner's and the verifier's suites share one generator without the verifier importing the planner.
- [x] Move the planner and verifier stubs and their tests onto the new types, keeping them passing.

**Done when**

- `pnpm lint` passes. `promenade/no-floating-point` and the import boundaries report nothing for `contracts`, `planner` and `verifier`.
- Every schema round-trips each generated problem and answer unchanged, and rejects a value with a fractional number in each integer field (a named test per schema).
- A request with Travel Mode `bicycle` or `car` is refused by the wire schema with the stable code.
- No type of the planning problem — what the planner and the verifier receive — has a field that can hold a coordinate; the wire request lives apart from it.

**Room to improve.** Generate the OpenAPI fragment for the planning endpoints from the schemas now rather than waiting for the API package.

### S1.0-09 · Application shell and languages

- **Status:** done
- **Kind:** build
- **Depends on:** —
- **Requirements:** `I18N-1`, `I18N-3`, `PRF-7`
- **Decisions:** ADR-0005 (points 1, 2, 4), ADR-0007 (point 1)
- **Review:** closed before steps had reviews (pull request #9)
- **Asked:** closed before the plan kept this record
- **Was:** `S1-OUT-01`

**Outcome.** The Expo application has its navigation skeleton, its two interface languages, a local SQLite database with migrations, and a development build for Android made on Linux. Visual design waits for the approved mockups, so the device-check build does not.

**Tasks**

- [x] Set up the navigation of the app and the web with Expo Router: Routes, Outing, Profile and settings, as unstyled placeholder screens. Replace the PLACEHOLDER home screen.
- [x] Keep locale codes as open strings in data schemas, so that adding a language changes no data structure (`I18N-3`). Extend `packages/i18n` with the shell's texts in Russian and English; choosing the language is wired by `S1.1-08`.
- [x] Add `expo-sqlite` with forward-only migrations on the device, and a small data-access layer the screens read from.
- [x] Give every placeholder control an accessibility label and role, so that the designed components inherit the habit.
- [x] Add a development-build configuration (`expo-dev-client`), with the Expo SDK pinned exactly. Document the Android build on Linux and the iOS build on the owner's Mac.

**Done when**

- `pnpm lint` and `pnpm test` pass. The web build renders every tab in Russian and English (component tests).
- A test opens the device database, applies the migrations twice, and finds the same schema.
- The Android development build is produced on Linux by one documented command.

**Owner only.** Build and install on the iPhone through the Mac.

### S1.0-10 · Arrival trigger rules

- **Status:** done
- **Kind:** build
- **Depends on:** —
- **Requirements:** `OUT-3`, `OUT-4`, `NFR-37`
- **Decisions:** ADR-0005 (point 3), ADR-0027 (point 3)
- **Review:** closed before steps had reviews (pull request #13)
- **Asked:** closed before the plan kept this record
- **Was:** `S1-OUT-03`

**Outcome.** `packages/triggers` decides arrival at a Place from a stream of positions, by rules T1–T4, T7 and T10, as a pure function (state, fix) → (state, events), tested against tracks.

**Tasks**

- [x] Define the trigger configuration as data: radius bounds (25–60 m), the confirmation rule, the leave factor (1.5), the uncertainty limit (50 m) and a per-Place radius override. Key it by Travel Mode.
- [x] T2: adapt the radius to the reported accuracy within the bounds, with the per-Place override winning.
- [x] T3: confirm arrival by two consecutive fixes inside the radius or a dwell of a few seconds. Above the uncertainty limit, emit "ask: are you at …?" instead of an arrival (`OUT-4`).
- [x] T4: register leaving only beyond 1.5 × the radius. Emit an automatic start at most once per Place per Outing.
- [x] T7: group Places closer than two radii into a scene with one arrival and an ordered list. T10: never emit an automatic start for a manual Place; emit a prompt.
- [x] Define the format of a recorded track (fixes with time, position, accuracy) and a generator of synthetic tracks with noise, jumps and gaps. Replace the PLACEHOLDER `advance`.

**Done when**

- Each rule has named fixtures that make it fire and not fire.
- Property tests over synthetic tracks: no Place is auto-started twice; no arrival is emitted while accuracy is worse than the limit; the events of a track do not depend on how the fixes are split across calls.
- No fixture is a track of a person using the product (a header field in each fixture states its origin).

### S1.0-99 · Gate: the critic's review of S1.0

- **Status:** done
- **Kind:** gate
- **Depends on:** S1.0-01, S1.0-02, S1.0-03, S1.0-04, S1.0-05, S1.0-06, S1.0-07, S1.0-08, S1.0-09, S1.0-10
- **Requirements:** —
- **Review:** docs/reviews/S1.0.md — 11 findings and 3 suspicions: 8 corrected (#21, #22, #23), 2 planned in `S1.1-08` and `S2.0-08`, 2 proposed to the owner, 2 not confirmed
- **Asked:** nothing needed a decision before the gate could close. Three things wait for the owner's word in "Proposals for the owner": whether the components page may be public, a compose project name per worktree, and the "update required" notice that cannot be cured by reloading

**Outcome.** An independent critic has used what S1.0 built, every finding is either corrected or answered in writing, and the report is in `docs/reviews/S1.0.md`.

**Done when**

- Every build step of S1.0 is done or dropped.
- `docs/reviews/S1.0.md` holds the critic's findings, each with its evidence, and what was done about each.
- No finding that the critic marked blocking is open.
- The plan of the next increment was re-read against what S1.0 really built, and corrected where it no longer fits.

**The critic walks this.** Take `main` as it stands. Run `pnpm lint`, `pnpm test`, `docker compose up --build --wait` and the smoke test, and read each step of this increment against the code and the tests that claim to prove it: the error envelope and the client version, the module schemas and their ownership check, the object store with signed links, the planner on both engines, the design system in code, the planning contract, the application shell, the arrival triggers. Look for a test that proves nothing, a placeholder a later step will trip on, and a rule of `docs/development.md` that the code does not keep. Then read `S1.1` and say whether it can be built on this as planned.

**Tasks**

- [x] Run the procedure of `.claude/skills/stage-gate/SKILL.md` for S1.0.
- [x] Verify every finding yourself before acting on it; correct the confirmed ones.
- [x] Bring to the owner what only the owner can decide.
- [x] Re-read the next increment of this plan and correct it.

## S1.1 — A walk on the map, in the fixed town

This increment builds the shortest path from a request to a Route drawn on a map, on the small fixed town of the local environment. It begins with the two foundations the rest is written against: the Place model of the `places` module beside the walking times of `routing`, then the Territories, opening hours and the seed of the fixed town. The verifier and candidate scoring come next, because the planner is written against them; the planner follows in the pool of worker threads, then options, reasons and relaxations, locked in by the suites that gate every planner change. With the planner in place the fixed town's city version is built — graph, matrix, base map — and the planning API serves it to Guests behind rate limits, with the walking line of every leg computed on the server (`RTE-19`). The increment ends with the client: first the catalogue of interface texts in two languages with the rule that keeps written-out texts off the screens, so that it holds from the first screen on; then one map component reading the archive from the public bucket, the Profile, and the request screen.

At its end a person, in the local environment, sets up a Profile or skips it, asks for a Route in the fixed town, and sees two or three verified options, each as its Places in order with the walking line between them, on the web and in the Android build. The increment closes with the first city itself built in the local environment from real map data, so that Routes are judged on real streets at its gate and not three increments later. Its critic judged them poor outings and slow, and three steps were added at the gate: Routes a local would walk, answers within three seconds, and the screens of the request brought to the bar of the screen rules. Nothing is kept yet: saving, editing and handing a Route over are S1.2.

**Outcome.** In the local environment, on the small fixed town, a person sets up a Profile, asks for a Route, gets two or three verified options and sees each as Places in order with the walking line, on the web and in the Android build.

<!-- generated:increment S1.1 -->
<!-- prettier-ignore-start -->
```mermaid
flowchart LR
  classDef done fill:#d3f9d8,stroke:#2b8a3e,color:#000
  classDef progress fill:#fff3bf,stroke:#e67700,color:#000
  classDef blocked fill:#ffe3e3,stroke:#c92a2a,color:#000
  classDef todo fill:#f1f3f5,stroke:#868e96,color:#000
  classDef outside fill:#ffffff,stroke:#868e96,stroke-dasharray:4 3,color:#000
  S1_1_01["<b>S1.1-01</b><br/>The Place model ‖ walking times"]:::done
  S1_1_02["<b>S1.1-02</b><br/>Territories, opening hours and the seed of the fixed town"]:::done
  S1_1_03["<b>S1.1-03</b><br/>The verifier ‖ candidate scoring"]:::done
  S1_1_04["<b>S1.1-04</b><br/>One feasible Route, planned off the request thread"]:::done
  S1_1_05["<b>S1.1-05</b><br/>Options, reasons and what to relax, under suites that gate every change"]:::done
  S1_1_06["<b>S1.1-06</b><br/>The city version of the fixed town"]:::done
  S1_1_07["<b>S1.1-07</b><br/>Identity, limits and the planning API"]:::done
  S1_1_08["<b>S1.1-08</b><br/>Interface languages"]:::done
  S1_1_09["<b>S1.1-09</b><br/>The map, the Profile and the request screens"]:::done
  S1_1_10["<b>S1.1-10</b><br/>The first city on the developer's machine"]:::done
  S1_1_11["<b>S1.1-11</b><br/>Routes a local would walk"]:::done
  S1_1_12["<b>S1.1-12</b><br/>Answers within three seconds on the first city"]:::done
  S1_1_13["<b>S1.1-13</b><br/>The request and the Routes, to the bar of the screen rules"]:::done
  S1_1_99{{"<b>S1.1-99</b><br/>Gate: the critic's review of S1.1"}}:::done
  S0_1_99(["S0.1-99"]):::outside
  S1_0_03(["S1.0-03"]):::outside
  S1_0_04(["S1.0-04"]):::outside
  S1_0_05(["S1.0-05"]):::outside
  S1_0_06(["S1.0-06"]):::outside
  S1_0_07(["S1.0-07"]):::outside
  S1_0_08(["S1.0-08"]):::outside
  S1_0_09(["S1.0-09"]):::outside
  S1_0_99(["S1.0-99"]):::outside
  S1_0_99 --> S1_1_01
  S1_0_03 --> S1_1_01
  S1_0_04 --> S1_1_01
  S1_0_08 --> S1_1_01
  S1_1_01 --> S1_1_02
  S1_0_99 --> S1_1_03
  S1_0_08 --> S1_1_03
  S1_1_03 --> S1_1_04
  S1_0_03 --> S1_1_04
  S1_1_04 --> S1_1_05
  S1_0_05 --> S1_1_05
  S1_1_01 --> S1_1_06
  S1_1_02 --> S1_1_06
  S1_0_06 --> S1_1_06
  S1_0_08 --> S1_1_06
  S1_1_01 --> S1_1_07
  S1_1_04 --> S1_1_07
  S1_1_05 --> S1_1_07
  S1_1_06 --> S1_1_07
  S1_0_03 --> S1_1_07
  S1_0_04 --> S1_1_07
  S1_0_99 --> S1_1_08
  S1_0_03 --> S1_1_08
  S1_0_07 --> S1_1_08
  S1_0_09 --> S1_1_08
  S1_1_07 --> S1_1_09
  S1_1_08 --> S1_1_09
  S1_0_07 --> S1_1_09
  S1_0_09 --> S1_1_09
  S0_1_99 --> S1_1_09
  S1_1_06 --> S1_1_10
  S1_1_07 --> S1_1_10
  S1_1_09 --> S1_1_10
  S1_1_10 --> S1_1_11
  S1_1_11 --> S1_1_12
  S1_1_11 --> S1_1_13
  S1_1_01 --> S1_1_99
  S1_1_02 --> S1_1_99
  S1_1_03 --> S1_1_99
  S1_1_04 --> S1_1_99
  S1_1_05 --> S1_1_99
  S1_1_06 --> S1_1_99
  S1_1_07 --> S1_1_99
  S1_1_08 --> S1_1_99
  S1_1_09 --> S1_1_99
  S1_1_10 --> S1_1_99
  S1_1_11 --> S1_1_99
  S1_1_12 --> S1_1_99
  S1_1_13 --> S1_1_99
```
<!-- prettier-ignore-end -->
<!-- /generated -->

### S1.1-01 · The Place model ‖ walking times

- **Status:** done
- **Kind:** build
- **Depends on:** S1.0-99, S1.0-03, S1.0-04, S1.0-08
- **Requirements:** `PLC-1`, `PLC-4`, `PLC-5`, `PLC-8`, `PLC-9`, `NFR-21`, `NFR-26`, `NFR-37`, `RTE-4`, `PRF-4`, `NFR-2`
- **Decisions:** ADR-0030 (points 1, 4, 14, 15, 20), ADR-0031 (point 22), ADR-0029 (points 1, 8), ADR-0010 (point 1), ADR-0003 (point 5), ADR-0026, ADR-0009 (points 1–5, 8, 10), ADR-0006 (point 2)
- **Review:** 4 notes and 2 suspicions, none blocking — all answered in the pull request, the fresh-volume line of "Done when" proven by the session — #26
- **Asked:** nothing needed the owner's decision. Decided by default, for the owner to correct: the working list of themes is the twelve of the draft in specification §4.2, until the owner fixes the list with the Profile (S1.1-09); an edge of the graph costs deciseconds, rounded up to whole seconds once per path, where the plan said whole seconds per edge
- **Was:** `S1-PLC-01`, `S1-RTE-02`

**Outcome.** The `places` module stores cities, areas and Places with every attribute of §3.2, and `packages/routing` computes walking times and paths in integers behind a travel-times port and a paths port — the two foundations that the city data and the planner are written against.

**Contract first.** The session writes in `packages/contracts` the Place types that the api lane exports (kinds, statuses, Access Rules, Travel Mode as an enumeration of three values), and fixes the binary layout of the pedestrian graph and of the sparse matrix — a header with the format version and the Travel Mode, nodes by index, edges with an integer cost (deciseconds, summed and rounded up to whole seconds once per path) and the stairs attribute, no coordinate — in `docs/development.md`, so that the core lane's loader reads what S1.1-06 will write. It also puts a working list of themes and of Dealbreakers into `contracts` as data — the Place model, the candidate scoring of S1.1-03 and the fallback theme scores of S1.1-06 all need their identifiers; the owner fixes the final list with the Profile (S1.1-09).

**Integration.** The session runs `pnpm lint` and `pnpm test` over both lanes and the migrations against the compose database.

**Done when**

- `pnpm lint` and `pnpm test` pass with both lanes merged, and `docker compose up` applies the new migrations on a fresh volume with the smoke test passing.

#### api · Cities, areas and the Place model

- **Owns:** `apps/api/src/modules/places/**`, `apps/api/migrations/**`
- **Was:** `S1-PLC-01`
- **Needs:** The API contract conventions and the error envelope in `packages/contracts`; the fixed list of themes that the Profile uses (theme identifiers only).

**Goal.** The `places` module owns tables and shared types for regions, cities, areas and Places. Every attribute of §3.2 can be stored, and no city is fixed in code.

**Tasks**

- [x] Add migrations of the `places` module for regions, cities and areas. A city carries its boundary, its time zone, a reference to its holiday calendar, the margin by which its graph is cut, and its languages. An area can be marked "opened to a Curator".
- [x] Add the Place table with identifiers of our own that are issued once and never reused. Columns: kind, outside or inside, typical visit duration, status (open, temporarily closed, permanently closed, unknown), parent Territory, manual flag, trigger radius, hidden flag, a parking point for cars and one for bicycles, and a point or boundary in PostGIS.
- [x] Add names per Place and language with the local name always kept. Each name has a mark of how it was obtained: from a source, transliterated, generated, or set by a Curator. The table takes any language code, with no column per language.
- [x] Define the kinds as data: sights, nature, Venues, markets, memorial plaques, lodging, entertainment without sessions and entertainment by sessions. Give each kind its role in a Route (stop, start or finish only, shown near a Route), its default for outside or inside, and "excluded by default" for memorial plaques.
- [x] Add Access Rules (opening hours as written in the source, with a confidence of known or unknown; price; ticket required) and Entrances of Territories.
- [x] Give every attribute two references to change records, the one that set it and the one that last confirmed it. Leave them as nullable foreign keys to be filled by S1.3-02.
- [x] Export the types through `places/index.ts` and `packages/contracts`. Travel Mode is an enumeration of three values wherever a Place field depends on it (parking points), and areas outside a city's boundary are allowed.

**Lane done when**

- Migrations apply forward on an empty database, and the previous release's suite passes against the new schema.
- A test inserts two cities with different time zones, languages and calendars from data alone, with no code change.
- A test stores names of one Place in three languages plus a fourth, invented language code with no schema change.
- No identifier, boundary or language of a real city appears in code or tests (checked by a test that searches the module's sources for the city names of the seed data).

**Room to improve.** A lint rule that rejects city or country names in code across the repository, not only in this module.

#### core · Pedestrian travel times in `routing`

- **Owns:** `packages/routing/**`
- **Was:** `S1-RTE-02`
- **Needs:** The format of the pedestrian graph and of the sparse matrix as the city-data build writes them. This package can start on a synthetic graph and adopt that format when it is fixed.

**Goal.** `packages/routing` computes walking times and paths deterministically in integers, on the server and on the device, behind a travel-times port and a paths port that take the Travel Mode.

**Tasks**

- [x] Define the compact graph in memory: nodes by index, edges with an integer cost and the attributes the planner needs (stairs at least). Write the reader and the writer of the city version's two binary forms, as `docs/development.md` fixes them: the city-data build of S1.1-06 writes with the same code this package reads with.
- [x] Implement shortest paths with an integer priority queue and explicit tie-breaking by node index, plus a variant that avoids stairs edges for the "no stairs" Dealbreaker.
- [x] Apply pace as an integer percentage of walking time with the one rounding rule that `contracts` already states — `secondsAtPace` in `packages/contracts/src/planning-rules.ts`, which the planner and the verifier share (S1.0-08). Use it; do not write a second one.
- [x] Implement sparse-matrix lookup: a pair beyond the walking cut-off is "no path", never guessed and never free. Replaces the PLACEHOLDER `travelSeconds`.
- [x] Implement the two ports with the Travel Mode as a parameter. `foot` is served; `bicycle` and `car` return a typed "mode not available" result.
- [x] Build the matrix among a problem's nodes for S1.0-08 from the sparse matrix plus on-demand searches from the start and the finish.

**Lane done when**

- Property tests over generated graphs: times are symmetric where edges are; the triangle inequality holds; the stairs-free time is never shorter than the unrestricted one; and the same query gives the same answer when the edges are given in a different order.
- A pair with no stored time and no path returns "no path" (named test).
- `promenade/no-floating-point` passes on `routing`. No function of the package takes latitude or longitude.
- A search from one node over a fixture graph of the size of the Minsk graph (about 11 MB) finishes, and its time is printed by a benchmark script (not a gate).

**Room to improve.** A bidirectional or contraction-based search if server latency demands it; a binary graph layout readable without copying.

### S1.1-02 · Territories, opening hours and the seed of the fixed town

- **Status:** done
- **Kind:** build
- **Depends on:** S1.1-01
- **Requirements:** `PLC-2`, `PLC-3`, `PLC-4`, `PLC-8`, `NFR-21`
- **Decisions:** ADR-0010 (point 1), ADR-0029 (points 1–3, 6, 8), ADR-0030 (point 13), ADR-0027 (points 5, 11), ADR-0002, specification §3.2 and the edge cases of §4.3
- **Review:** 5 findings and 1 suspicion, none blocking — 2 corrected, 4 answered — #29
- **Asked:** nothing needed the owner's decision. Decided by default, for the owner to correct: the names of the fixed town are in Russian and English — the two languages of the interface and of the Stories, though the step said "no real city's language" — because later steps show and narrate the town in both; a working day the government moves changes only a rule that names public holidays, and gives that day the hours common to Monday to Friday of its week; the reader of a seed is the one file of a module allowed to read the disk
- **Was:** `S1-PLC-03`, `S1-PLC-12`, `S1-PLC-18`

**Outcome.** The fixed town exists as a seed in the `places` module — Places, Territories, Entrances and hours — and for every Place of it the parent Territory is computed and the opening hours inherited down the tree resolve into absolute intervals in the town's time zone and calendar.

**Contract first.** Before the lanes start the session:

- writes the migration of this step — the days of a city's holiday calendar (S1.1-01 created the calendar itself) and the tags of a Place as its source writes them, which the fallback theme scores of S1.1-06 read beside the kind — and carries the tags through the contract and `PlacesBase`; migration files belong to no lane here. A Territory with no known Entrance needs no column: it is computed;
- adds the signatures of the new operations to `places.api.ts`, one interface per lane with its token: `TerritoriesApi` (parents, Territories without an Entrance, the combined Access Rules), `HoursApi` (the days of a calendar, the hours of a Place or of a city over a horizon) and `SeedApi` (loading a seed);
- fixes the type of the combined rule set that the Territory lane produces and the hours lane resolves into intervals (`CombinedAccessRules`: the levels from the Place up, each with its own rules as written), and of what the hours lane returns (`ResolvedHours`);
- fixes the file format of the seed in `apps/api/src/modules/places/internal/seed-format.ts` — one JSON file per table, a Place named by a key of the seed since the base issues the identifiers, no parent stated — so that the seed lane writes data the other two lanes can test on. The invented names of the town go into `apps/api/fixtures/names-kept-out-of-code.json`, the list that the test of S1.1-01 searches the sources for;
- adds the parser of opening hours that ADR-0029 calls the standard one, `opening_hours`, to the API.

**Integration.** The session binds the lanes' providers in `places.module.ts`, loads the seed into an empty database, computes parents and resolves the hours over it. It also writes the files that give each lane's suite a real database (`apps/api/integration`), lets the reader of a seed read the disk (`.dependency-cruiser.cjs`, with its proof), and adds the invented names to the list kept out of code.

**Done when**

- Loading the seed into an empty compose database gives the fixed town's Places with their parent Territories, and the seed's greenhouse inside the garden has no Monday interval while its other intervals lie inside the garden's (integration test).
- The seed holds no real city's name or boundary, and the code of this step names no city (the test of S1.1-01 searching the sources passes). The town's names are written in the two languages of the product, Russian and English: later steps show the town in the language of the interface and narrate it in both.

#### api · Territory tree and inherited Access Rules

- **Owns:** `apps/api/src/modules/places/internal/territories/**`
- **Was:** `S1-PLC-03`

**Goal.** Every Place has at most one parent, the smallest Territory that contains it. The tree can be of any depth, and Access Rules resolved for a Place combine those of every Territory above it.

**Tasks**

- [x] Compute the parent of each Place with PostGIS as the smallest containing Territory. Overlapping Territories resolve to the smaller one, and ties are broken by Place identifier.
- [x] Flag a Territory with no known Entrance for the Curator and treat it as open on all sides.
- [x] Combine Access Rules down the tree. Hours become the intersection of the Place's own hours with those of every ancestor, prices add up, and "ticket required" is true if any level needs one. Keep the result as a rule set that is resolved into intervals by the hours lane of this step.
- [x] Reject a nested Place that is not outdoors-positionable (inside a building) as a stop: it stays in the base marked manual.

**Lane done when**

- A fixture with three levels of nesting and overlapping Territories gives the expected parents, also after the input order is shuffled.
- The Botanical Garden example of §3.2, as a fixture with invented names, resolves to: no availability for the greenhouse on Mondays, both tickets summed, and availability inside both sets of hours on other days.
- A Territory without an Entrance appears in the list of Territories flagged for the Curator.

#### api · City calendar and opening-hour intervals

- **Owns:** `apps/api/src/modules/places/internal/hours/**`
- **Was:** `S1-PLC-12`

**Goal.** For every Place of a city, the opening hours with the rules inherited from Territories above it resolve into absolute integer intervals for a two-week horizon, in the city's time zone and calendar. Unknown hours stay unknown.

**Tasks**

- [x] Store the holiday calendar of a city as data (holidays and moved working days per year).
- [x] Expand public-holiday rules into dates from the city's calendar before parsing, so that the parser's built-in table never decides.
- [x] Resolve hours into intervals for the horizon in the city's time zone, whatever the zone of the process, and intersect them down the tree.
- [x] Mark hours the parser cannot read as unknown, never guessed. Keep the weekly pattern for requests beyond the horizon.
- [x] Apply "unknown hours raise a warning" only to Places visited inside, with the default by kind.

**Lane done when**

- A test runs the resolver under two different process time zones and gets identical intervals.
- A rule with a public holiday resolves from the city's calendar, including a holiday and a moved working day that the parser's own table lacks.
- The greenhouse fixture has no Monday interval, and its other intervals lie inside the garden's.

**Owner only.** Confirm the holiday calendar of the first city for the coming year against the official list.

#### data · The seed of the fixed town

- **Owns:** `apps/api/fixtures/small-fixed-city/**`, `apps/api/src/modules/places/internal/seed/**`
- **Was:** `S1-PLC-18`
- **Needs:** The compose environment and smoke test (exists).

**Goal.** The invented fixed town exists as a seed that a loader writes straight into the `places` module, so that every other step can plan against it locally before the Sources exist; S1.3-09 rebuilds the same town from the Source doubles.

**Tasks**

- [x] Write the fixed town's data as a seed — Places, Territories, Entrances and opening hours, with names in two languages — loaded straight into the `places` module by a loader, with no Source doubles yet. It has the garden Territory, Venues, lodging, a plaque, a sensitive memorial and a Place without facts.

### S1.1-03 · The verifier ‖ candidate scoring

- **Status:** done
- **Kind:** build
- **Depends on:** S1.0-99, S1.0-08
- **Requirements:** `RTE-6`, `RTE-4`, `RTE-5`, `RTE-13`, `NFR-1`, `RTE-14`, `PRF-2`, `RTE-3`
- **Decisions:** ADR-0006 (points 2, 3, 7, 12), ADR-0029 (point 3), ADR-0027 (point 1), ADR-0015 (points 1–3, 7)
- **Review:** 3 findings and 2 suspicions — 1 carried into the plan of S1.1-07, 4 answered — #25
- **Asked:** nothing needed the owner's decision. Decided by default, for the owner to correct: the ceiling per kind is 50 and the weight of popularity a quarter of one liked theme, as starting values of configuration `planner-1` (the step's "Owner only"); a request names the kinds of Place it asks for (`requestedKindIds`) instead of carrying a flag for memorial plaques
- **Was:** `S1-RTE-03`, `S1-RTE-04`

**Outcome.** `packages/verifier` lists every hard constraint a Route breaks, and `packages/planner` reduces and scores candidates for a request — both written against the description of a planning problem alone, neither importing the other.

**Contract first.** Both lanes are written against `packages/contracts` as S1.0-08 left it. If the verifier needs a violation code or the planner a candidate field that is missing, the session adds it there before the lanes start; neither lane edits `contracts`. One thing was known to be missing, and the session added it: neither the wire request nor the planning problem could say that the person asks for memorial plaques (`PLC-5`). Both now carry `requestedKindIds`, the kinds a request asks for by name, and a Place candidate carries `excludedByDefault`, the mark of its kind — a kind is only an identifier to the planner. The scoring lane's exclusion rule reads the two, and so does the monotony penalty of S1.1-04 (`RTE-15`).

**Integration.** The session merges both lanes and runs `pnpm lint:boundaries` and `pnpm test`.

**Done when**

- With both lanes merged, `pnpm lint:boundaries` proves that the verifier imports nothing but `contracts` and that neither package imports the other, and `pnpm test` passes.

#### core · Independent verifier of every hard constraint

- **Owns:** `packages/verifier/**`
- **Was:** `S1-RTE-03`

**Goal.** `packages/verifier` lists every hard constraint a Route breaks, written from the problem description alone, and is the guarantee behind every Route shown.

**Tasks**

- [x] Recompute the schedule from the stops, the problem's travel times and the pace-scaled visit times. Never trust the planner's totals.
- [x] Check: start and finish; time budget less the buffer; each visit inside one known opening interval from arrival to departure; Dealbreaker flags of every member; pinned Places present; each Place at most once; Travel Mode matches; a Break present when the problem requires one; a permanently closed Place never present; a temporarily closed Place never as an inside stop; a Place with unknown hours present only if not excluded, and then carrying its warning.
- [x] Report each breach with its code, the stop and the size of the breach in seconds where it has one, so that an edited Route can say "over by 12 minutes" (`EDT-1`).
- [x] Accept a Route marked as edited by hand and return its violations instead of rejecting it; the caller decides what to show.
- [x] Write the nested-hours test from specification §3.2 and §4.3. A greenhouse inside a garden, closed on Mondays, is refused as a Monday stop and accepted on a Tuesday inside both sets of hours.

**Lane done when**

- Every violation code of S1.0-08 has at least one test that produces it and one that does not.
- The nested-hours test passes.
- `pnpm lint:boundaries` still proves that the verifier imports nothing but `contracts`.

#### core · Candidate preselection and scoring

- **Owns:** `packages/planner/**`
- **Was:** `S1-RTE-04`

**Goal.** The planner reduces any number of candidates to at most the configured limit (150) by a fixed rule, and scores each in fixed-point integers for the request.

**Tasks**

- [x] Score a candidate for a Party member as the sum of the member's theme weights × the Place's theme scores, in fixed point. Like is positive, neutral is zero, dislike is a soft negative. Apply Wish adjustments as further weights.
- [x] Apply the familiar ↔ unusual setting as a signed weight on the popularity value, which separates only the most-viewed quarter (ADR-0015, point 7).
- [x] Exclude before the search: Dealbreaker flags; permanently closed Places; Places of a kind left out by default — memorial plaques — unless the request asks for the kind (`excludedByDefault`, `requestedKindIds`); Places with unknown hours when the person excluded them; inside Places when going inside is not allowed.
- [x] Preselect: keep the pinned Places; keep the Places reachable within the budget from the start and to the finish; order by score, then popularity, then Place identifier; apply a ceiling per kind; cut at the limit.
- [x] Put the score scale, the ceiling per kind and the limit in a versioned planner configuration, which is part of what makes a Route reproducible.

**Lane done when**

- On a generated problem of 709 candidates (the measured size of a three-hour area of Minsk), preselection returns at most 150, every pinned Place among them, no kind above its ceiling.
- Shuffling the candidate list never changes the preselection (property test, 1 000 runs).
- No excluded Place is ever preselected (property test over generated Dealbreakers and flags).

**Owner only.** Set the ceiling per kind and the weight of popularity after looking at real Routes of Minsk (ADR-0006, "Not verified").

### S1.1-04 · One feasible Route, planned off the request thread

- **Status:** done
- **Kind:** build
- **Depends on:** S1.1-03, S1.0-03
- **Requirements:** `RTE-3`, `RTE-4`, `RTE-5`, `RTE-11`, `RTE-15`, `NFR-2`, `NFR-4`, `NFR-13`
- **Decisions:** ADR-0006 (points 1–3, 10, 12), ADR-0003 (point 4)
- **Review:** 3 findings and 2 suspicions — 3 corrected, 1 of them blocking (tests that timed out beside the other projects), 2 answered — #28
- **Asked:** nothing needed the owner's decision. Decided by default, for the owner to correct — the step's "Owner only": the buffer is a tenth of the time budget, an Outing longer than three hours gets a Break, and a fourth Place of one kind in a row counts as monotony; the pool runs two plans at once and lets eight wait, until the load test of S2.0-10 sets the numbers. All are in configuration, none in code
- **Was:** `S1-RTE-05`, `F-06`

**Outcome.** `packages/planner` builds one feasible Route by a seeded iterated local search, and on the server every planning run executes in a pool of worker threads inside the API process.

**Contract first.** The pool wraps whatever `planRoute` is: its signature in `packages/planner/src/index.ts` and the planning problem of `contracts` stay as they are, so the api lane can start on the existing stub while the core lane replaces it. The session states the bundle entry points of `planner` and `verifier` that a worker thread loads: they are the packages' own — `planRoute` of `@promenade/planner` and `verifyRoute` of `@promenade/verifier`, resolved like any workspace package (their sources under the `@promenade/source` condition in tests and from sources, their `dist` in the image). The worker is a file of the pool, `apps/api/src/platform/planner-pool/planner.worker.ts`, compiled with the API, and it imports nothing else of the API. The answers of the corpus of the engines change with the real planner: the session updates their hashes at integration (`tools/engine-parity`, which belongs to no lane). The session also adds the stable code a full queue is answered with, `server.busy`, to the registry of `contracts` with its status in the API.

**Integration.** The session writes the import rule that forbids calling `planRoute` directly in the API in `.dependency-cruiser.cjs` (root configuration belongs to no lane) with its proof in `tools/architecture-tests`, and runs the pool over the real planner. It also does what lies outside both lanes: the two numbers of the pool in the configuration of the API (`platform/config`, `.env.example`, the test configuration); the pool in `app.module.ts` and in the planning service; the configuration of the planner as a subpath any code may read; the corpus of the engines, which names the planner's configuration and gets the hashes of the real planner's answers; the texts of `server.busy` in `packages/i18n`; and a longer time limit for the property tests of the shared packages in `vitest.config.ts`.

**Done when**

- With the real planner in the pool, the same problem gives byte-identical output from the pool and from the main thread, ten times over (test).
- A direct import of `planRoute` in a module of the API fails `pnpm lint:boundaries` (architecture test).

#### core · Iterated local search for one Route

- **Owns:** `packages/planner/**`
- **Was:** `S1-RTE-05`

**Goal.** `packages/planner` builds one feasible Route by a seeded iterated local search with an iteration budget, integers only, single-threaded.

**Tasks**

- [x] Write an integer pseudo-random generator seeded from the request hash and the option number (built from `Math.imul` and shifts only).
- [x] Write schedule evaluation for an order: arrival times, waiting for an opening interval, pace-scaled visit times, buffer, Breaks. Reject an order that breaks any window.
- [x] Construct a start by cheapest feasible insertion with the pinned Places first. Improve with insert, remove, swap and two-opt moves, perturbation and acceptance. Stop on an iteration budget, never on elapsed time. Break ties by Place identifier.
- [x] Insert a Break when the Outing exceeds the configured length or the request asks for one: reserved time plus nearby options, with no endorsement (specification §3.2).
- [x] Penalise monotony: a run of the same kind longer than the configured length lowers the objective, unless the request asks for that kind (`RTE-15`).
- [x] Allow a Route of a single Place (`RTE-11`), and return an empty answer, handed to S1.1-05, when not even that fits.
- [x] Replace the PLACEHOLDER planner and keep its existing tests. Search over the preselection of S1.1-03 (`preselect`), report its blocked pins, and plan with the configuration the problem names: look `versions.plannerConfigId` up with `plannerConfigById` and refuse an identifier that names none — until then nothing ties a Route to the numbers it was planned with (`NFR-2`).

**Lane done when**

- Every Route produced over 1 000 generated problems is accepted by the verifier (the first gate of ADR-0027, run here before S1.1-05 makes it permanent).
- The same problem gives byte-identical output ten times and when the candidate list is reversed.
- With a pinned Place that fits, every Route contains it. With one candidate that fits, the Route has exactly that stop.
- On generated problems where one kind dominates the scores, no Route has a run longer than the configured length unless the request asks for that kind.

**Owner only.** Set the starting values the specification does not give: the Outing length that triggers a Break, the buffer, and the run length for monotony.

**Room to improve.** Or-opt and relocation-chain moves; adaptive perturbation strength; a separate iteration budget for the phone and the server (ADR-0006, Consequences).

#### api · Planner in a pool of worker threads

- **Owns:** `apps/api/src/platform/planner-pool/**`
- **Was:** `F-06`
- **Needs:** The planner and verifier packages with their request and result types in `contracts` (the stub that exists today is enough to start; the pool wraps whatever `planRoute` is).

**Goal.** On the server every planning run executes in a pool of worker threads inside the API process, each run single-threaded, so that planning never blocks other requests on the instance.

**Tasks**

- [x] Add a thread-pool service in `platform/` that loads the planner and verifier bundles once per thread and runs one request per thread at a time; pool size and queue length are configuration.
- [x] Route every server-side call of the planner (and of the verifier after it) through the pool; forbid calling `planRoute` directly in the API by an import rule.
- [x] Transfer only serialisable integer data (the planning problem of `contracts`) between threads. A thread loads nothing of a city version: by the contract of S1.0-08 a problem carries its own candidates and its own matrix of travel times, so the request's thread builds the problem (S1.1-07) and a planner thread needs nothing else.
- [x] When the queue is full, answer with a stable "busy" code of the envelope instead of queueing without bound.
- [x] Add a test that the same request gives byte-identical output in the pool and in the main thread, and a test that a health request is answered while every thread runs a long plan.

**Lane done when**

- The reproducibility suite (ten repetitions identical) passes with the planner running in the pool.
- With all threads busy on a deliberately long plan, `GET /health/live` and a cheap API request still answer within their normal time (test).

**Room to improve.** Pool size set automatically from the instance's processor count; per-request planning time exported as a metric (picked up by S2.0-08).

### S1.1-05 · Options, reasons and what to relax, under suites that gate every change

- **Status:** done
- **Kind:** build
- **Depends on:** S1.1-04, S1.0-05
- **Requirements:** `RTE-7`, `RTE-8`, `RTE-9`, `RTE-10`, `RTE-4`, `NFR-1`, `NFR-2`
- **Decisions:** ADR-0006 (points 5, 6, 9), ADR-0015 (point 4), ADR-0025 (point 5), ADR-0027 (points 1, 2)
- **Review:** 2 notes and 1 suspicion, none blocking — all answered; the cross-engine run the reviewer could not make was made by the session — #30
- **Asked:** nothing needed the owner's decision. Decided by default, for the owner to correct: a walk from the start to the finish with no Place on it is no Route — such a request is infeasible; the classic option leans the request fully to the familiar, the unusual one away from it, and the relaxed one uses three quarters of the time; `budget-below-travel` is said only when more time alone gives a Route, and `all-closed` only when a closed Place is within reach — otherwise the reason is `nothing-fits`
- **Was:** `S1-RTE-06`, `S1-RTE-07`, `S1-RTE-08`

**Outcome.** One request returns two or three verified options of distinct character with a reason for every stop, an infeasible request names what to relax, and the pipeline refuses any change that lets the planner produce a Route the verifier rejects, that makes results vary, or that blinds the verifier.

**Contract first.** The session fixes in `packages/contracts` what the suites run against, and the tools lane writes its suites against these shapes and the existing `planRoute` signature, calling the planner only through it:

- the answer to a problem, which asks for one option by its number: a Route, `infeasible` with its reason and its relaxations, or `no-further-option` when no Route differs enough from the options with lower numbers; and `planningOptionsSchema`, what a request is first answered with — the options numbered 0 to `FIRST_OPTIONS - 1` that exist, or the infeasible answer;
- the structured "why" features of a stop: a theme with its contribution, `popular`, `off-the-beaten-path`, `pinned`;
- the stable codes of the edge cases of §4.5 that the planner can see, as the reasons of an infeasible answer: `no-path`, `budget-below-travel` (the first relaxation states how much to add), `all-closed`, `pinned-do-not-fit`, `nothing-fits`. "Outside any city with data" is the error code `planning.outside-any-city` of S1.0-08; "the Wish was not understood" and "near me without permission" never reach the planner — their messages are texts of `i18n`, keyed like the others, for S1.4-10 and S1.1-09 to show.

The contract commit leaves nine expectations of the planner's own tests and the hashes of the corpus behind: bringing the first in line opens the core lane, and the session updates the second at integration.

**Integration.** The session adds the texts of the "why" features and of the relaxation messages, in Russian and English, to `packages/i18n` from the core lane's list of keys; runs the suites over the merged planner; computes the hashes of the extended corpus; and makes the suites part of `pnpm test`. It also corrects the test of the planning service of the API, which expected the walk alone as a Route, and gives the tools and the mobile tests a longer time limit: with the suites, `pnpm test` plans thousands of problems beside them.

**Done when**

- With both lanes merged, `pnpm test` runs the acceptance suite over at least 1 000 problems against the options and the infeasible answers of the real planner, and passes.
- The cross-engine job of S1.0-05 passes on the extended corpus.

#### core · Route options, "another option", "why it is here" and what to relax

- **Owns:** `packages/planner/**`
- **Was:** `S1-RTE-06`, `S1-RTE-07`

**Goal.** One request returns two or three Routes of distinct character, a further option is a number in the request, and every stop carries a one-line reason derived from the planner's own numbers. When no Route fits, the planner names the constraint to relax and by how much, from an exact search over the mandatory core.

**Tasks**

- [x] Define the weight profiles of the options (for example classic, unusual, relaxed) in the planner configuration.
- [x] Require a minimum difference from the options already produced (shared stops below a threshold). When no distinct option exists, return fewer rather than duplicates.
- [x] Treat "another option" as an option number above the first three. The same number always gives the same Route.
- [x] Derive "why it is here" from the top-contributing themes and, where relevant, the popularity term. Emit it as structured features, rendered into Russian and English text by `i18n`, never by a model.
- [x] Tag each option with its character for the interface.
- [x] Write the exact search over start, pinned Places and finish: the minimal budget, and which pinned Place or window blocks.
- [x] Produce the relaxations: "add N minutes", "allow going inside", "include Places with unknown hours", "unpin this Place", "start later or earlier". A Dealbreaker is never offered as a relaxation to anyone but its owner (specification §4.5 rule; in S1 the owner is the only member).
- [x] Give each edge case of specification §4.5 its own stable code and message: budget shorter than start-to-finish travel (with the minimal budget stated); every candidate closed at the time asked; outside any city with data; Wish not understood (the Route is still built from the Profile); "near me" without location permission.
- [x] Write the messages in Russian and English in `i18n`, keyed by code (ADR-0025, point 5).

**Lane done when**

- Over 1 000 generated problems, the options of one request are pairwise different by the configured threshold or fewer options are returned. Every option is accepted by the verifier.
- Option number n gives the same Route on every repetition (property test).
- Every stop of every option has at least one "why" feature, and its text exists in both languages (named test over `i18n` keys).
- Each edge case of §4.5 has a named test that produces its specific code, and for the budget case the stated minimal budget makes the request feasible when applied.
- Applying the first suggested relaxation to a generated infeasible problem yields a Route the verifier accepts (property test, 1 000 runs).

#### tools · Suites that gate every planner change

- **Owns:** `tools/planner-suites/**`, `tools/engine-parity/**`
- **Was:** `S1-RTE-08`
- **Needs:** The pipeline job that runs a script on the phone's JavaScript engine from the command line, for the comparison across engines.

**Goal.** The pipeline refuses any change that lets the planner produce a Route the verifier rejects, that makes results vary between runs or engines, or that blinds the verifier.

**Tasks**

- [x] Write the acceptance suite: at least 1 000 generated problems covering pins, Breaks, unknown hours, Territories, Dealbreakers, single-Place budgets and infeasible cases. Every option shown is accepted by the verifier.
- [x] Write the reproducibility suite: ten repetitions give identical answers, and shuffled candidates give identical answers.
- [x] Write a set of deliberately broken planners (ignores a window by one second, drops the buffer, ignores a Dealbreaker, double-counts a leg, skips a pin), each of which the verifier must catch on the generated set.
- [x] Extend the fixed corpus of S1.0-05 with problems that exercise every constraint, with their expected answers hashed. The job of S1.0-05 runs the corpus on Node and on the phone's engine and compares the hashes byte for byte.
- [x] Make the suites part of `pnpm test` and therefore of the required check `Lint and tests`.

**Lane done when**

- `pnpm test` runs the acceptance suite over at least 1 000 problems and fails if one Route is rejected.
- Each broken planner fails the suite (a test asserts that the suite catches it).
- The cross-engine job prints identical hashes for the corpus on both engines and fails the pipeline otherwise.

**Room to improve.** Shrinking output that prints the smallest failing problem as a ready-to-paste fixture.

### S1.1-06 · The city version of the fixed town

- **Status:** done
- **Kind:** build
- **Depends on:** S1.1-01, S1.1-02, S1.0-06, S1.0-08
- **Requirements:** `NFR-37`, `NFR-23`, `NFR-19`, `PLC-8`, `PLC-5`, `NFR-21`, `RTE-19`
- **Decisions:** ADR-0009 (points 1–4, 9, 10), ADR-0006 (points 2, 12), ADR-0008 (points 1, 3, 6, 7), ADR-0010 (points 4, 5), ADR-0015 (points 1, 2, 7), ADR-0029 (points 2, 4), ADR-0030 (point 13), ADR-0027 (points 5, 11), ADR-0002
- **Review:** 3 findings and 2 suspicions, none blocking — 1 corrected, 4 answered with the runs the reviewer could not make — #31
- **Asked:** nothing needed the owner's decision. Decided by default, for the owner to correct: a walk is counted at 4.5 km/h, the speed research report 06 assumed, and the cut-off of the matrix is 45 minutes — both settings; a Place closed for good is left out of a version (specification §4.3: "never offered"); the Places near a point are asked for by `POST`, so that no coordinate is left in a log; the streets of the fixed town are drawn by hand in the JSON form of OpenStreetMap, a real extract being binary; the numbers of the fallback theme scores are starting values
- **Was:** `S1-PLC-13`, `S1-PLC-14`, `S1-PLC-15`, `S1-PLC-18`

**Outcome.** `docker compose up` followed by one job publishes the fixed town's immutable city version — Places with resolved intervals and fallback theme scores, the pedestrian graph, the matrix and the base map — from the seed of S1.1-02, and `PlacesApi.publishedCityVersion` returns it. Until S1.3-09 the seed, not the Sources, supplies the Places and their names.

**Contract first.** The session fixes, before the lanes start:

- the manifest of a city version in `packages/contracts/src/city-version.ts` — blobs by hash, the version identifier, the city, the horizon of its opening intervals, one network per Travel Mode — and the Place as a version holds it (`cityVersionPlaceSchema`): what planning, the map and a list read;
- the two interfaces the api lane's `city-build` calls, in `apps/api/src/modules/places/internal/city-build/city-build.api.ts`: `CityNetworkBuilder` ("build the graph and the matrix of a city", the data lane) and `CityMapCutter` ("cut the city's map", the infra lane), each returning the blobs it wrote;
- the file of node coordinates that the data lane writes beside the graph and S1.1-07 reads outside `routing`: `PGN`, in `docs/development.md`;
- what `PlacesApi` gives of a published version: `publishedCity(cityId, travelMode)` — the manifest, the Places and the bytes of the network — beside `publishedCityVersion`;
- the three public endpoints of the api lane with their shapes — `citiesEndpoint`, `cityMapEndpoint`, `placesNearEndpoint` in `packages/contracts/src/endpoints.ts` — and the two error codes they answer with, with their messages in `packages/i18n`. The endpoints join the list `endpoints` at integration, when their handlers exist: the test that every route is an endpoint and every endpoint a route would fail before.

**Integration.** The session wires `city-build` to the two lanes in `places.module.ts` and in the worker's module, writes the migration of the two tables of a version, adds the three endpoints to the list of `contracts`, names what the build reads in the configuration and in `compose.yaml`, lets the reader of the streets and the runner of the map tool touch the disk (`.dependency-cruiser.cjs`), makes the API depend on `routing`, adds the fixture folder to `files` in `apps/api/package.json`, has the pipeline publish the fixed town before the smoke test, and does the rest of the fixed town's work:

- [x] Add a job `fixed-city` that loads the seed of S1.1-02 and runs city-build, with no network.
- [x] Extend `scripts/smoke.mjs` to check that a published version of the fixed town exists.
- [x] Document the fixed town's Places and their purpose for other tracks' tests in `docs/development.md`.

**Done when**

- In the pipeline's compose environment, `docker compose run --rm job fixed-city` publishes a version and the smoke test passes.
- The published version's graph connects every Place of the fixed town, its matrix answers every pair within the cut-off, and its map is readable by range requests from the local public bucket (integration test).

#### data · Pedestrian graph and travel-time matrix

- **Owns:** `apps/api/src/modules/places/internal/city-build/graph/**`, `apps/api/fixtures/small-fixed-city/streets/**`
- **Was:** `S1-PLC-13`
- **Needs:** The integer one-to-many search of `packages/routing`, which S1.1-01 built; this package uses it and adds nothing to that package.

**Goal.** For each city, a compact pedestrian graph with integer costs is built from the map extract, cut with the city's margin, and a sparse matrix of walking times between its Places is computed with the same `routing` code. Both are keyed by Travel Mode.

**Tasks**

- [x] Read the streets from a fixture extract of the map around the fixed town's seeded Places, kept in the fixture folder; S1.3-03 feeds the build from the snapshot of the map Source instead. The town is invented, so its streets are too: the extract is drawn by hand as data, in the format of a real one, with enough streets, a stairway and a wide road to cross for the walkability rules to have something to decide.
- [x] Port the walkability rules of the spike into the city-data build. Edges carry integer costs and the stairs attribute.
- [x] Cut the graph with the margin stored on the city, and check that every Place of the city reaches the rest.
- [x] Write the graph's binary format, versioned, with Travel Mode in its header (only "on foot" is built).
- [x] Write the coordinates of the graph's nodes in a file of their own beside the graph, outside `routing`: the snapping of a point to a node and the walking line of each leg (`RTE-19`) read it.
- [x] Compute the sparse matrix between Places with the walking cut-off as a setting, using the `routing` search, in integers only.
- [x] Declare the travel-time and path interfaces with Travel Mode as a parameter, so that bicycle and car slot in behind them in S4.

**Lane done when**

- The fixture town yields a connected graph, and every Place reaches every other within the cut-off or is listed as unreachable.
- Two builds of the same extract produce byte-identical graph and matrix files.
- The `no-floating-point` rule passes on `routing`, and no coordinate enters `routing`.

**Room to improve.** The offline comparison against Valhalla's pedestrian times on a sample (ADR-0009, point 7).

#### api · Published city version

- **Owns:** `apps/api/src/modules/places/internal/city-version/**`, `apps/api/src/modules/places/internal/places.service.ts`, `apps/api/src/jobs/city-build.job.ts`
- **Was:** `S1-PLC-15`
- **Needs:** The planner track reads the version through `PlacesApi`. The shape of the planning problem in `packages/contracts` is shared with that track.

**Goal.** A city version is published as an immutable, content-addressed set. It contains Places with resolved intervals, theme scores and popularity values, the graph, the matrix and the base map. `PlacesApi.publishedCityVersion` returns it. Here it is built from the seed: names come from the seed, and S1.3-09 rebuilds it from the base of Places with names per language and Curator operations.

**Tasks**

- [x] Compute the deterministic fallback theme score of each Place from its kind and tags, as integers. Store the popularity value as it is: the planner itself tells the most viewed quarter apart, among the Places of a problem (`packages/planner/src/score.ts`), so a value already cut to a quarter here would be cut twice.
- [x] Assemble the version from what S1.1-02 left: `HoursApi.resolveHoursOfCity` gives a Place its own confidence and, apart from it, the intervals that the Territories above it allow — a Place with unknown hours inside a garden with known ones has both, and the version must keep the bound; `TerritoriesApi.nestedPlacesRejectedAsStops` names the nested Places that are no stops; a level with no Access Rules makes a price "not known", which most Places will be. It holds routable Places only (no hidden Places, no unselected Venues, plaques flagged excluded by default, lodging as start or finish only, entertainment by sessions as "near a Route"), with resolved intervals, outside or inside, status and the date each was last checked.
- [x] Write the manifest listing blobs by hash, and give the version an identifier that changes whenever any input changes.
- [x] Register the job `city-build` for one city: resolve hours, build graph and matrix, cut the map, publish.
- [x] Replace the placeholder in `places.service.ts` with the real lookup of the latest published version of a city.
- [x] Serve what a client reads of a published city, as public endpoints of the `places` module defined in `contracts`: the cities with their areas, the address of a city's map archive in the public bucket, and the Places near a point with what a map and a list show of them. The request screen and the map of S1.1-09 and adding a Place from the map (S1.2-02) read them.

**Lane done when**

- Building the same inputs twice gives the same version identifier and byte-identical blobs, and any changed input gives a new identifier.
- A second invented city is added and published by loading its data only (acceptance of §4.3, "a new city can be added … by loading data only", up to the planner's part).
- Each kept kind lands in the version with its stated role, which a test checks kind by kind.

#### infra · Base map extract

- **Owns:** `Dockerfile`, `apps/api/src/modules/places/internal/city-build/map/**`, `apps/api/fixtures/map-archives/**`
- **Was:** `S1-PLC-14`
- **Needs:** The `ObjectStore` port (public bucket); the map style, glyphs and sprites if another track owns the map component.

**Goal.** The city-data build cuts the city's area from a daily Protomaps build with `pmtiles extract` and copies it into the public bucket as part of the city version. The source of the map can be replaced by configuration.

**Tasks**

- [x] Add the `pmtiles` command-line tool to the image at a pinned version with a checked hash.
- [x] Cut the city's area plus its margin from the pinned daily build, and fall back to an error that names Planetiler when the build is unavailable. For the fixed town the source is a small fixture archive made from its invented streets, so that the map behind its Routes is not blank; real streets come with S1.1-10.
- [x] Copy the extract content-addressed into the public bucket, with the OpenStreetMap attribution as metadata.
- [x] Keep the map source behind one configuration value, so replacing it touches nothing else.

**Lane done when**

- Against a local fixture archive, the build writes a content-addressed `.pmtiles` file to the local public bucket that is readable by range requests.
- Changing the configured source to another fixture archive changes the output without a code change.

### S1.1-07 · Identity, limits and the planning API

- **Status:** done
- **Kind:** build
- **Depends on:** S1.1-01, S1.1-04, S1.1-05, S1.1-06, S1.0-03, S1.0-04
- **Requirements:** `ACC-1`, `ACC-2`, `NFR-15`, `NFR-31`, `NFR-22`, `NFR-34`, `RTE-1`, `RTE-6`, `RTE-8`, `RTE-12`, `RTE-19`
- **Decisions:** ADR-0019 (points 1, 2), ADR-0017 (point 6), ADR-0028 (points 1–3, 5–7), ADR-0006 (points 7, 10, 11), ADR-0009 (points 1, 4, 5, 8), ADR-0003 (point 4), ADR-0025 (points 1–5), ADR-0029 (point 5)
- **Review:** 5 findings, 1 blocking — no test sent the Route request through the whole API, so "no person record" and the limit of one identity were shown only where no guard ran: the test was written (`route-requests-whole-api.test.ts`, with Firebase's SDK against the emulator) and fails when the request is not counted or the guard drops the person; 2 recorded in the plan, 2 notes answered — #32
- **Asked:** nothing was asked; the owner had said to decide by default. Decided, for the owner to correct: the seventh shared package `packages/geo` is built (the step's "Owner only"; ADR-0005 still lists six — see the proposals); a Route asked for is stored without who asked, and creates no person record with a token either; the limits start at 60 Route requests an hour and 300 other requests a minute per caller, and a caller with no token is keyed by the first 24 bits of an IPv4 address or the first 48 of an IPv6 one; `POST /api/routes/requests` answers 201, and option number 0 asks for the first options; a walking line is written in the order of GeoJSON, `[longitude, latitude]`; an Outing is at most a day long; the planning settings — a point snaps to a street within 500 m, a liked theme weighs the whole scale, a relaxed pace takes a quarter longer and a brisk one a fifth less, a Break is half an hour at any Venue of the version — are starting values; a date beyond the horizon of the hours is planned on the intervals moved by whole weeks; a token is verified without asking whether it was revoked; on the web the Guest is kept in the browser's own stores, the web having no device database
- **Was:** `S1-ACC-01`, `F-11`, `S1-RTE-09`

**Outcome.** `POST /api/routes/requests` turns a request into verified Route options for the fixed town, each leg carrying its walking line, and every answer can be rebuilt from what is stored with it; tokens are verified behind a port, a person record appears only at the first remembered action, and requests are limited per identity or coarse network address.

**Contract first.** Before the lanes start the session:

- writes the migrations of this step — the `identity` schema with its person table, the counter and configuration tables of the rate limits, the planning tables that store an offered Route — since migration files belong to no lane here;
- defines in `packages/contracts` the endpoint `POST /api/routes/requests`, the "too many requests" code with its retry-after hint, and the person's identifier in the request context, which the guard fills, the limiter keys on and the planning module reads;
- extends the wire answer of S1.0-08: a leg gains its walking line, a list of coordinates allowed in the wire answer only, never in the planning problem;
- fixes the two interfaces the planning lane calls in the other api lanes: the costly-request counter (in the unit of work) and `ensurePerson`;
- adds the package `packages/geo` to the workspace and writes the import rules that keep it out of `planner`, `verifier` and `routing` (root configuration); the planning lane writes the package itself.

**Integration.** The session imports the new modules in `app.module.ts`, registers the planning endpoint with the guard and the costly counter, and runs the end-to-end check against the compose environment with the fixed town published. It also wires what no lane owns: the token of the person the device holds in the requests of the application (`apps/mobile/src/api/client.ts`, `apps/mobile/src/app/_layout.tsx`), the Firebase project of the public web as arguments of the image build (`Dockerfile`, `compose.yaml`, `apps/mobile/.env.example`), the client's test against the emulator in the pipeline (`.github/workflows/ci.yml`), the settings of identity, limits and trusted proxies (`apps/api/src/platform/config/**`, `apps/api/.env.example`), the texts of the new error code (`packages/i18n`), the import rules of the identity provider, the scope `geo` of commit messages, and a Route request in the smoke test (`scripts/smoke.mjs`).

**Done when**

- Against the compose environment with the fixed town published, a Route request sent with no token (by the integration test, as the web build will send it) gets two or three verified options whose legs carry their walking lines, and creates no person record (integration test against the emulator).
- The request one over the configured limit of Route requests from one identity is refused with the "too many requests" code, and a request that was rolled back did not count (integration test).

**Owner only.** Accept a seventh shared package, `packages/geo`, for code that computes with coordinates and that both the API and the app import (ADR-0005 lists six). If the owner declines, the same code goes into `packages/triggers`, which already computes with coordinates.

#### api · Guest identity and token verification

- **Owns:** `apps/api/src/modules/identity/**`, `apps/api/src/ports/identity-provider/**`, `apps/api/src/platform/auth/**`
- **Was:** `S1-ACC-01`
- **Needs:** The device's local database and journal (ADR-0017), where a Guest's Profile, Routes and history live on the device.

**Goal.** An `identity` module verifies a Firebase token on every request that needs one, behind an `IdentityProvider` port, and a person record exists on the server only from the first action the server must remember.

**Tasks**

- [x] Create the `identity` module with its schema: person (identifier = Firebase user identifier, registered flag, created time), nothing else personal.
- [x] Define the `IdentityProvider` port (verify token, create custom token, link, delete user) with the Firebase Admin adapter against the emulator locally, and its fault-injecting double (a plain double until the shared harness of S1.3-02 exists, which then takes it over).
- [x] Add the authentication guard: endpoints are marked public, person-required or internal; a person-required endpoint verifies the token and puts the person's identifier in the request context; opening pages and reading public data never needs a token.
- [x] Add `ensurePerson` to the module interface, called by modules in the unit of work of their first remembered action (saved Route, Correction, answer to an Invitation), which creates the record idempotently.
- [x] Keep Firebase's automatic removal of old anonymous users off, as configuration with a comment pointing to ADR-0019 point 2. Locally it is off: the emulator's project sets none. The setting of the cloud project is Terraform, which declares no resource yet — it is a task of S2.0-08.

**Lane done when**

- Calling the operation that creates a person twice for one anonymous user yields exactly one person record, and opening any number of pages without a remembered action creates none (integration test against the emulator).
- Every person-required endpoint refuses a missing or forged token with the envelope's code (test walking the routes).

#### client · The Guest on the device and the web

- **Owns:** `apps/mobile/src/identity/**`
- **Was:** `S1-ACC-01`

**Goal.** The app and web create the anonymous Firebase user silently at the moment of the first remembered action, and never before.

**Tasks**

- [x] In the mobile app and the web, sign in anonymously lazily — only before the first remembered action — and keep the Guest's identity in the device's database; never on app start or page open.

#### api · Rate limits and abuse protection

- **Owns:** `apps/api/src/platform/rate-limits/**`
- **Was:** `F-11`
- **Needs:** The cost ledger with monthly budgets of Preparation (ADR-0012, points 5–6), to act as the last line.

**Goal.** Cheap endpoints are limited in the process and costly ones are counted in the database inside the transaction that does the work, both keyed by the person's identifier or, before one exists, the coarse network address, with one "too many requests" code.

**Tasks**

- [x] Write the in-process limiter (token bucket per key and endpoint class) as a guard; limits are configuration.
- [x] Write the database counter for costly endpoints, incremented in the unit of work of S1.0-04 so that a rolled-back request does not count; the endpoints named in ADR-0028 point 3 register with it as they are built.
- [x] Derive the key: Guest or User identifier when a token is present; otherwise the network address truncated to a coarse prefix, never stored in full.
- [x] Answer over the limit with a stable code and a retry-after hint; record the refusal as a metric.
- [x] Expose the limits for the Administrator to change without a release (configuration table read by the guard; the console screen for them comes with Administration, S2.0-16).

**Lane done when**

- Tests show a costly endpoint refuses the request one over its limit, even under ten concurrent requests from the same identity, and that a rolled-back request does not consume the count.
- A cheap endpoint refuses above its rate and recovers after the window (test).
- No full network address is found in the database or logs after the tests (privacy assertion).

**Room to improve.** Attestation that requests come from the real app (ADR-0028, consequences) if Guests are abused.

#### api · Planning module of the API

- **Owns:** `apps/api/src/modules/planning/**`, `packages/geo/**`
- **Was:** `S1-RTE-09`
- **Needs:**
  - A published city version: Places with resolved opening intervals, theme scores, popularity, kinds and flags; the pedestrian graph; the sparse matrix.
  - The places module's interface that reads it.
  - The pool of worker threads for the planner.
  - The error envelope and client-version rules applied to every answer.
  - Identity (Guest and User).
  - Counting of costly requests (ADR-0028).

**Goal.** `POST /api/routes/requests` turns a request into verified Route options, each leg with its walking line, and every answer can be rebuilt from what is stored with it.

**Tasks**

- [x] Validate the request with the schema of S1.0-08. Refuse a request that pins more Places than the limit of the preselection: pinned Places are always kept (ADR-0006, point 12), so nothing else bounds the search (found by the review of S1.1-03). The wire request does not require what the planning problem does — a member listed once, a Dealbreaker listed once: refuse or fold the duplicates when the request is turned into a problem, so that they are answered with `planning.invalid-request` and never as an unexpected error (named test). Accept the start or finish as a coarse cell or a picked point, and route from the cell's centre (invariant 8 of §3.6). Write the snapping of a point to a node of the graph — the centre of a cell, a picked point, a Custom Place — in a module that both the API and the app import and that lies outside `planner`, `verifier` and `routing`, because it works with coordinates.
- [x] Build the planning problem from the published city version through the places module's interface: candidates, intervals for the requested time, the problem's travel-time matrix (S1.1-01).
- [x] Name the planner's current configuration in the problem (`currentPlannerConfig.id`, read through `@promenade/planner/config`, which the import rule of S1.1-04 allows), take the buffer from it (`bufferSecondsOf`), and set `break.required` only when the person asked for a Break — the planner adds the Break of a long Outing itself.
- [x] Run the planner in the worker-thread pool (`PlannerPool.plan`, which verifies in the same thread), then check the verifier's answer for every option. Never return an option the verifier rejects: log it as an incident and return the remaining options or the infeasible answer.
- [x] Read where the nodes are from the `PGN` file of the version (`PublishedCity.nodes`): its reader, `readNodeCoordinates` of the places module, moves into `packages/geo` with this step, since another module cannot import it from there. A node with no edge is a Place off the streets: snapping a point skips such nodes. A start farther than the cut-off of the matrix from the finish has no time to it — answer that as `no-path`, not as an error.
- [x] Compute the walking line of each leg of every option with the paths port of `routing` — a sequence of graph nodes — and turn it into coordinates outside `routing`, from the node coordinates of the city version. Store the line with the Route offered and return it in the answer (`RTE-19`).
- [x] Re-check the status and hours of the chosen Places when the Route is built, and store the check date (`RTE-12`).
- [x] Store the request parameters, the city version, the score versions, the planner configuration version and the option number with each Route offered (§3.4).
- [x] Count Route requests in the transaction that does the work (ADR-0028), and answer every error with a stable code.
- [x] Replace the PLACEHOLDER `PlanningService` and `PlanningApi`.

**Lane done when**

- An integration test against the compose environment and a small fixed city requests the same Route ten times and gets identical options.
- An integration test with a planner stub that returns a breaking Route shows that the endpoint never returns it.
- A request whose start is tagged as the person's position and carries exact coordinates instead of a cell is refused, and a point picked on the map is accepted as picked (named tests).
- The stored record of a Route is enough to rebuild the same option offline in a test.
- Every leg of every option answered carries a walking line that begins at its stop, ends at the next one and follows edges of the graph, and the line is the same on every repetition (integration test).

**Room to improve.** Cache plans by request hash and city version.

### S1.1-08 · Interface languages

- **Status:** done
- **Kind:** build
- **Depends on:** S1.0-99, S1.0-03, S1.0-07, S1.0-09
- **Requirements:** `I18N-1`, `I18N-3`, `PRF-7`
- **Decisions:** ADR-0025 (point 5)
- **Review:** 3 notes and 2 suspicions, none blocking — 1 corrected in the plan, 4 answered — #27
- **Asked:** nothing needed the owner's decision. Decided by default, for the owner to correct: the web keeps the choice of language in a first-party cookie that holds the code of the language and nothing else, with no notice; the console, being another origin, has a switch of its own until the Profile holds the choice on the server (S1.1-09); `apps/mobile` declares `expo-server`, which the API already uses, to read the request in the page
- **Was:** `S1-ACC-10`

**Outcome.** The app, the web and the console take every text from one catalogue in Russian and English, follow the person's language without a restart, and accept a third language by texts alone.

**Integration.** The session does what lies outside the lane's files: registers the lint rule in the root `eslint.config.mjs` with its proof in `tools/architecture-tests`; mounts the choice of language in the shell (`apps/mobile/src/app/_layout.tsx`, the settings screen, the page's metadata) and in the console (`App.tsx`, `main.tsx`); and declares `expo-server` in `apps/mobile`, which the page needs to read the request.

**Done when**

- Switching the interface language in the settings of the application shell changes the app and the web, and the switch of the console changes the console, each without a restart, and every error code shows its message in the chosen language (browser and unit tests). The console is another origin: a choice made in the app reaches it only once the Profile holds the choice on the server.

#### core · Interface languages

- **Owns:** `packages/i18n/**`, `apps/mobile/src/i18n/**`, `apps/mobile/src/app/+html.tsx`, `apps/console/src/i18n/**`, `tools/eslint-plugin/**`
- **Was:** `S1-ACC-10`
- **Needs:** Every screen's texts come from `packages/i18n`: this step stands before the first screens (S1.1-09) so that its lint rule holds from the first of them.

**Goal.** The interface of the app, the web and the console exists in Russian and English from `packages/i18n`, the language follows the person's choice (default: the device's), every error code has a message in both, and a third language can be added by adding texts only.

**Tasks**

- [x] Fill `packages/i18n` with the message catalogue structure: keys by area, plural rules, dates and times formatted for the language.
- [x] Add a test that every key exists in every language of the catalogue and every error code of `contracts` has a message in each.
- [x] Wire language choice: the person's chosen interface language when set (the Profile holds it from S1.1-09), otherwise the device's or browser's, falling back to Russian; switching takes effect without a restart.
- [x] Add a test that adds a third language as a fixture with texts only and shows the app loads it — no data-structure change (`I18N-3`).
- [x] Add a lint rule that forbids string literals rendered as text in screens of the three clients.
- [x] State the language of the page: the `lang` attribute of the public web and of the console follows the interface language, on the page the server renders and after a switch. Today the web says `lang="en"` over Russian text, so a screen reader reads it by the wrong rules (`NFR-27`; found at the gate of S1.0).

**Lane done when**

- The catalogue completeness test, the third-language test and the lint rule pass in `pnpm lint` and `pnpm test`.
- A page rendered by the server in each language carries that language in `lang`, and so does the page after the language is switched (test).

### S1.1-09 · The map, the Profile and the request screens

- **Status:** done
- **Kind:** build
- **Depends on:** S1.1-07, S1.1-08, S1.0-07, S1.0-09, S0.1-99
- **Requirements:** `OUT-2`, `I18N-2`, `RTE-19`, `PRF-1`, `PRF-2`, `PRF-3`, `PRF-4`, `PRF-5`, `PRF-7`, `RTE-1`, `RTE-7`, `RTE-9`, `RTE-10`, `RTE-13`, `NFR-24`
- **Decisions:** ADR-0008 (points 1–3, 5–7), ADR-0015 (points 1, 3), ADR-0017 (points 1, 5), ADR-0006 (point 11), ADR-0007 (point 1), ADR-0025 (point 5)
- **Review:** 5 findings, none blocking — 1 on "Done when": the session reworded it so that the walk on Android is the owner's recorded check, the machine having no Android SDK — the owner looked at the screens and said to merge, and the check on Android stays open with him; 1 answered: the suite of S1.1-05 plans over members with every subset of the Dealbreakers and demands 200 Routes under one (`tools/planner-suites/src/town.ts`, `acceptance.test.ts`), and the Profile's own tests show that its Dealbreakers reach the request; 3 notes, recorded in "Asked" — #33
- **Asked:** the owner looked at the screens on 2 December 2026, had them changed and said to merge; the walk on Android was run at the gate on 4 December 2026, on an Android 15 emulator, by [`docs/checks/S1.1-09-android.md`](checks/S1.1-09-android.md), where the result stands: every line was seen but the start "near me", for which the emulator gives no position, and Android's own back left the request, corrected in #45. He decided: a row of the request form reads the name of the field, then its value, with the start and the finish as rows of their own — a departure from the approved drawing; the familiar ↔ unusual setting is called "Which places" with "Main sights", "A mix" and "Off the beaten path"; the switch for Places with unknown hours stays as it is; the credit of a photograph is not drawn on it and stands in the Profile under "Photo credits"; a focus ring shows for the keyboard only; the set-up and the Profile stand in a column on a wide window. Decided by default before that, for the owner to correct: the list of twelve themes and six Dealbreakers is taken as fixed in the form of the approved screens `interests` and `limits` (the lane's "Owner only"); the Android half of "Done when" is the owner's recorded check, because the machine of the sessions has no Android SDK ([`docs/checks/S1.1-09-android.md`](checks/S1.1-09-android.md)), and nothing of the phone's map was run on a device; the Wish and "how we understood the request" of the approved request screen are left to S1.4-10, and saving an option to S1.2-02; an opened option is an ordered list of its stops, not the timetable chart, which the short visits of the fixed town make unreadable; on the web the Profile is kept in the browser's local storage; the Profile no longer links to `/settings` — both languages are chosen on the Profile — and the page stays reachable by its address; the rows of the approved Profile that lead nowhere yet are not drawn; a position is coarsened to a fixed global grid of 125 m; "go inside" starts off, three hours, "near me"; the local environment allows 600 Route requests an hour; the pictures of the set-up are the specimens' photographs
- **Was:** `S1-OUT-02`, `S1-RTE-13`, `S1-RTE-14`

**Outcome.** On the web build and in the Android build a person sets up or skips a Profile, states a request in the fixed town, and sees two or three options, each drawn on one map component as its stops in order with the walking line, with reasons, warnings and "another option".

**Contract first.** Before the lanes start the session fixes the map component's interface (a Route's walking line, its stops in order, the person's position; the city's archive address; the style), the device-side read of the Profile that the request lane maps into a Party member, and the client of `POST /api/routes/requests` in `packages/contracts` terms. It also does the Profile lane's contract task:

- [x] Take the theme list and the Dealbreaker list that S1.1-01 put into `contracts` as data, add their texts in `i18n`, and replace the working list with the one the owner fixes. A skipped set-up yields a neutral Profile: all themes neutral, no Dealbreakers, normal pace.

**Integration.** The session adds the texts the lanes list to `packages/i18n`, places the map component in the options screen, wires the Profile into the request, and runs the end-to-end test of the step. It also does what no lane owns: mounts the Profile in the root and the first launch in the first section (`apps/mobile/src/app/_layout.tsx`), adds the typed client of the endpoints (`apps/mobile/src/api/endpoint.ts`), the libraries of the map and of the position with their plugins (`apps/mobile/package.json`, `app.json`), the copying of the map's files before the web is served or exported, the page `/map-check`, the check of the map's files in the smoke test, the walk of the request as `pnpm test:e2e:web` and as a step of the pipeline, the local limit of Route requests (`compose.yaml`), and the tests of the shell that named the placeholder screens. The lanes wrote their texts into `packages/i18n` themselves, each under its own areas.

**Done when**

- On the web build, against the compose environment with the fixed town published, a person skips the set-up, states a request with a point picked on the map, and sees the options drawn as stops in order with their walking lines and the attribution of the map (end-to-end test, `pnpm test:e2e:web`, run by the pipeline).
- The Android development build with the map and the position compiles in the pipeline, and the same walk on an Android emulator or phone is a recorded check, by [`docs/checks/S1.1-09-android.md`](checks/S1.1-09-android.md).

#### client · The map from the public bucket

- **Owns:** `apps/mobile/src/map/**`, `apps/mobile/assets/map/**`, `apps/mobile/scripts/map-test-area/**`
- **Was:** `S1-OUT-02`
- **Needs:** None for the test area, which this package cuts. The city's PMTiles extract published with the city version is needed later.

**Goal.** One map component renders a PMTiles archive from the public bucket on the phone and on the web, with the style, glyphs and sprites shipped with the application, labels in the person's language and OpenStreetMap attribution.

**Tasks**

- [x] Add `@maplibre/maplibre-react-native` on the phone and MapLibre GL JS on the web behind one component interface (layers for the Route's walking line, its stops in order and the person's position).
- [x] Write a working style in the Protomaps schema (replaced by the approved design's style in the screens that depend on `S0.1-99`) with labels in the person's language and the local name otherwise. Bundle glyph ranges for Latin and Cyrillic and the sprites as local files.
- [x] Read the city's PMTiles archive from the public bucket on the phone, as on the web (ADR-0008, point 3), by range requests, with no tile server.
- [x] Add a script that cuts a small test area from a public build with `pmtiles extract` into a fixture, with no city named in code: the area is a parameter.
- [x] Keep the OpenStreetMap attribution visible at all times.

**Lane done when**

- In the Android emulator, the test area renders from the local public bucket with Cyrillic and Latin labels (screenshot test or recorded manual check in the PR).
- The web build renders the same area from the local object store.
- The glyphs and the sprites are served by the image, not only by the development server: the page names them, and the smoke check "every file the page names is served" passes. At the gate of S1.0 the image answered 404 for every typeface while the development server served them all.

#### client · The Profile

- **Owns:** `apps/mobile/src/profile/**`, `apps/mobile/src/screens/ProfileScreen.tsx`, `apps/mobile/src/app/(tabs)/profile.tsx`, `apps/mobile/src/app/setup.tsx`, `apps/mobile/src/storage/migrations.ts`
- **Was:** `S1-RTE-13`
- **Needs:**
  - The profile module of the API with its storage for Users.
  - Identity.

**Goal.** A person sets up Interests, Dealbreakers, pace and languages in under a minute or skips it, can edit them at any time, and the planner receives them as weights and hard exclusions.

**Tasks**

- [x] Build the first-launch set-up screen: like, neutral or dislike per theme, Dealbreakers, pace. Make it skippable, with large targets, and make it obvious that dislike is soft and a Dealbreaker is hard.
- [x] Let the person choose the interface language and the Story language separately (`PRF-7`).
- [x] Store the Profile in SQLite on the device. Keeping a User's Profile the same on every device is added by S1.8-01, through its versioned endpoint.
- [x] Map the Profile to a Party member of the planning problem: weights, Dealbreaker flags, pace percentage.
- [x] Add a Profile editing screen reachable at any time, on the app and the web.

**Lane done when**

- A Guest's Profile is readable on the device with the network off (device-side test).
- A skipped set-up produces the neutral Profile (named test).
- Over generated Profiles with Dealbreakers, no planned Route violates one (included in the suite of S1.1-05).
- Switching the Story language changes the language of the next Story played (a unit test on the Narration choice; the test on the playback queue joins in S1.6-04).

**Owner only.** Fix the final theme list and Dealbreaker list (specification §4.2, "to be fixed in S1"). Time the set-up in a usability run with at least one person, against 60 seconds.

#### client · Requesting a Route and choosing an option

- **Owns:** `apps/mobile/src/routes/request/**`, `apps/mobile/src/screens/RoutesScreen.tsx`, `apps/mobile/src/app/(tabs)/index.tsx`, `apps/mobile/src/app/(tabs)/_layout.tsx`, `apps/mobile/src/api/planning.ts`
- **Was:** `S1-RTE-14`
- **Needs:**
  - The API client with the client-version header.
  - The list of cities and districts from the published city data.

**Goal.** On the app and the web a person states a request, gets two or three options with reasons and warnings, each on the map with its walking line, and can ask for another. Entering a Wish and correcting its interpretation join in S1.4-10; saving the chosen option joins in S1.2-01.

**Tasks**

- [x] Build the request screen with these fields:
  - where: city, district or "near me";
  - when: now or a date and time;
  - how long;
  - start and finish, picked on the map or taken from the position;
  - whether going inside is allowed;
  - the familiar ↔ unusual setting;
  - Travel Mode, shown with only "on foot" available;
  - whether to exclude Places with unknown hours.
- [x] Coarsen a start or finish taken from the position to a 100–150 m cell on the device before sending. Send a point picked on the map as picked.
- [x] Show the options on the map, each as its stops in order with the walking line of every leg (`RTE-19`), with their character, timing, per-stop reasons, warnings for unknown hours and temporary closure, and "another option". The answer of S1.1-07 carries what this needs with no second request: `places` holds the Place of every stop and of every Break, `breaks` says which Place a Break is taken at, and a line is `[longitude, latitude]` positions. Over the limit the answer is `request.too-many` with `retryAfterSeconds`: say when to try again.
- [x] Show an infeasible answer as its message with one-tap relaxations. "Near me" without permission asks the person to pick a point.
- [x] Replace the placeholder bar of the sections (`(tabs)/_layout.tsx`, the platform's default with its default icons) with the navigation of the approved design, from the components of S1.0-07. No step owned it before the gate of S1.0.

**Lane done when**

- On the web build and in the Android emulator, a request goes from form to options shown on the map against the compose environment (end-to-end test).
- Each edge-case code of S1.1-05 renders its own message in both languages (component test).
- No request sent from the device contains a position finer than the cell (test on the request builder).

**Owner only.** Walk the screen on a real phone in sunlight with one hand (`NFR-24`).

### S1.1-10 · The first city on the developer's machine

- **Status:** done
- **Kind:** build
- **Depends on:** S1.1-06, S1.1-07, S1.1-09
- **Requirements:** `PLC-8`, `NFR-21`, `NFR-2`, `RTE-14`, `NFR-39`
- **Decisions:** ADR-0009 (points 2, 9, 10), ADR-0029 (points 1, 2), ADR-0010 (points 4, 5), ADR-0015 (point 7), ADR-0030 (point 5), ADR-0031 (point 16)
- **Review:** 4 findings — 3 corrected, 1 answered — #35
- **Asked:** the owner answered on 3 December 2026, before the step. Popularity is the composite of ADR-0015, point 7 (amended in #34), and its open base is built in this step, so that the ten Routes show what "Which places" does. Nothing of value lives only on the machine that built it, since it all moves to the cloud later: the extract and the seed are kept in the private bucket under their hashes and the version names them, and the ten Routes are kept in the base — the second and third lines of "Done when" say so, and a fourth was added for popularity. A Venue no Curator selected becomes a Break option of the version. The ten Routes are a run that can be repeated and compared on a service page. The seed is read from the extract by DuckDB, not from the outputs of the spike. How far Places snap to the streets is measured before the join is changed. A fresh extract, the map build and the Android build may be downloaded, and the Android check of S1.1-09 is done on the owner's phone during this step. Not taken now: a map built by Planetiler from the same extract (in the proposals) After seeing the screens, the owner asked on 3 December that the name of a field, its value and what else is said of it differ in colour, weight and size, and for signs where the page was text alone: the design system gained a text role for names (`ink-label`), and the service page, the measures and the Routes offered carry signs.

**Outcome.** In the local environment a person asks for a Route in the real first city and sees it on real streets: a city version built by the same city build as the fixed town, from the map extract of the country, with the Places read from that extract and a popularity value from the open base of ADR-0015. The extract, the seed and every file of the version live in the object store and the base, never only on the machine that built them, so that the same command runs in the cloud later. The critic at the gate of this increment, and the owner, judge ten stored Routes as outings long before the base of Places is gathered through the Sources (S1.3).

**Contract first.** Before the lanes start the session:

- writes the migrations of this step: the names of a city and of an area per language; the snapshots of what was fetched from outside (Source, address, upstream date and checksum, hash, object key, size, time); the configuration of popularity as versioned rows, its observations — the restricted ones in a table of their own — and the composite of each Place with the part of each Source; a named run of Route requests with its timings;
- extends `packages/contracts`: names per language in the listing of `GET /api/cities` and in the seed format; a Venue that no Curator selected carried in the city version as a Break option only; the manifest naming the snapshots it was built from and the configuration and Sources of its popularity, and whether a restricted Source was used; the endpoint of a stored run, served in the local environment only;
- fixes the interfaces the lanes call across: the popularity values of a city that the city build reads (`PopularityApi`), a file kept under its hash in the private bucket with a local cache (`SourceSnapshots`), and the streets the graph build takes from an extract;
- adds DuckDB to the API's dependencies and checks that the image builds with it.

**Integration.** The session registers the jobs and wires the readers into the modules, adds the cache volume and the addresses of the extract and of the map build to the compose environment, adds the texts of the lanes to `packages/i18n`, runs the command on the first city in the local environment, and stores the ten Routes.

**Done when**

- With the extract fetched, one documented command builds and publishes the city version of the first city in the local environment, and the web build shows two or three verified Routes there, each with its walking line on the map of the city.
- The extract and the seed made from it are kept in the private bucket under their hashes, and the city version names them; a folder on the machine is only a cache that the command fills again from the bucket. Code and tests name no city: the city arrives as a configuration file of data.
- Ten Route requests with different starts, lengths and Profiles are kept with their answers in the base as one named run, and a service page of the web application draws them on the map of the city, for the critic of the gate and for the owner to read.
- Every Place of the version carries a popularity value computed from the open base, and the version names the configuration and the snapshots of that value.

**Owner only.** Look at the ten Routes on the map and say what is wrong with them as outings. That judgement, not a number, is what this step is for. Mark about forty Places of the city "must see", "worth it" or "for locals", the set on which the weights of popularity are calibrated.

#### data · The first city from its extract

- **Owns:** `apps/api/src/modules/places/internal/sources/**`, `apps/api/src/jobs/city-from-extract.job.ts`, `apps/api/data/cities/**`, `apps/api/fixtures/sources/**`
- **Needs:** The `ObjectStore` port and its private bucket; the street-extract interface of the graph build (S1.1-06).

**Goal.** One command turns the map extract of the country into the first city of the local environment: it keeps the extract in the private bucket, reads the city's Places and streets from it with DuckDB, and hands them to the loader and the city build that made the fixed town.

**Tasks**

- [x] Write the configuration of the first city as data: the relation of its boundary in the map, the margin of its graph, its time zone, its calendar of public holidays and moved working days for the horizon (from the official list, cited), its languages, and the addresses of the country's extract and of the map build. S1.3-12 completes it with the country and its regions.
- [x] Fetch the extract once into the private bucket under its hash, with a snapshot record; a later run with the same hash fetches nothing, and a local cache is filled again from the bucket.
- [x] Read the extract with DuckDB (ADR-0031, point 16): the Places of the kinds the base keeps, with names per language, tags, opening hours, Territories with their boundaries and Entrances, and the city's areas with their names. Carry over the rules of the city-data spike (`spikes/minsk-city-data/src`, research report 06) with no city named in code.
- [x] Write from it a seed in the format of the fixed town's seed (S1.1-02), keep it in the private bucket under its hash, and give the graph build the streets of the same extract in place of its fixture.
- [x] Write the job that runs it all in order — fetch, seed, load, popularity, build, publish — and gives the same version from the same extract and configuration.
- [x] Document the command in `docs/development.md`: what it downloads, how large it is and how long it runs.

**Lane done when**

- Building twice from the same extract gives the same version identifier.
- A small extract of an invented town gives the expected seed, and its streets the same graph as the fixture they stand for (tests).
- The command sends no request but the downloads it documents, and none to a service that needs an account.

#### api · The open base of popularity

- **Owns:** `apps/api/src/modules/places/internal/popularity/**`, `apps/api/fixtures/popularity/**`
- **Needs:** The Places of a city with their tags and Wikidata links; the private bucket for the QRank file.

**Goal.** Each Place of a city has a popularity value composed from the open base by the rules of ADR-0015, point 7, and every observation and every part of the value is kept with its provenance.

**Tasks**

- [x] Define the port of a Source of popularity: its family (attention or significance), what it covers, how it counts a Place it does not have, and its licence class.
- [x] Write the QRank connector: the open file kept in the private bucket under its hash, its value per Wikidata item stored as an observation.
- [x] Write the significance connectors: the heritage category, a listing in Wikivoyage and the number of languages of a Place's articles, read from Wikidata in batched requests that identify the client and obey "retry after"; `tourism=attraction` from the tags of the base.
- [x] Store observations with their Source, record, period, snapshot, match and licence class; restricted ones in their own table, removable Source by Source.
- [x] Keep the configuration as versioned rows — Sources on or off, weights, what each covers, marker values, the prior, `k` and `s` — seeded with starting values.
- [x] Compute the composite: the percentile within the city and kind group, attention as a weighted mean drawn towards the prior, significance as the strongest marker, the two joined so that neither lowers a Place; an integer from 0 to 10 000, stored per Place with the part of each Source and the configuration's identifier, and given to the city build through `PopularityApi`.
- [x] Write a double of each connector.

**Lane done when**

- Property tests: an added observation never lowers a value; a Place a Source does not know and a Place it lacks within its coverage are told apart; the same observations under the same configuration give the same values.
- With every connector failing, the values of the last run stay in force (`NFR-11`).

#### api · A real city in the base and in its version

- **Owns:** `apps/api/src/modules/places/internal/seed/**`, `apps/api/src/modules/places/internal/base/**`, `apps/api/src/modules/places/internal/city-version/**`, `apps/api/src/modules/planning/internal/prepare-request.ts`, `apps/api/src/modules/planning/internal/planning.settings.ts`
- **Needs:** The popularity values of a city; the snapshots the version is built from.

**Goal.** The base takes a city of thousands of Places beside the fixed town, and the city build publishes it with names, popularity, Break options and what it was built from.

**Tasks**

- [x] Load a seed into a base that holds other cities — refusing only the same city — in bulk, and read the combined Access Rules of a whole city in one query (proposal of S1.1-02).
- [x] Keep the names of a city and of its areas per language in the base, and give them in the listing of `GET /api/cities` (proposal of S1.1-01).
- [x] Carry a Venue that no Curator selected in the version as a Break option only: the planning module offers Breaks at it and never makes it a stop (proposal of S1.1-07).
- [x] Read the popularity values from `PopularityApi` in place of 0, and name in the manifest the snapshots the version was built from and the configuration of its popularity, marking a version that used a restricted Source.
- [x] Measure on the first city how far its Places snap to the street graph and how many opening hours depend on sunrise or sunset, and record both for S1.2-05.

**Lane done when**

- A second invented city loads beside the fixed town, and the fixed town's version is rebuilt the same apart from its popularity and the new fields (integration test).
- A Venue that no Curator selected is a Break option and never a stop (test).
- Loading and building the first city is timed and takes minutes, not hours.

#### client · The ten Routes, and the names of the city

- **Owns:** `apps/api/src/modules/planning/internal/runs/**`, `apps/api/src/jobs/route-run.job.ts`, `apps/api/data/route-runs/**`, `apps/mobile/src/routes/check/**`, `apps/mobile/src/app/routes-check.tsx`, `apps/mobile/src/routes/request/Choices.tsx`, `apps/mobile/src/routes/request/RequestScreen.tsx`
- **Needs:** The planning module's interface; the names of cities and areas in the listing.

**Goal.** Ten different Route requests in the first city are stored with their answers and timings as a named run that a service page draws on the map, and the request screen names the city and its areas.

**Tasks**

- [x] Write the ten requests as data — starts, lengths, times and Profiles — and a job that sends them through the planning module and stores them as a named run, with the time the request's own thread spends turning a request into a problem (the two searches of the graph, the reach, the matrix) and the time of the planner's runs.
- [x] Serve a stored run through its endpoint, in the local environment only.
- [x] Build the service page `/routes-check` on the pattern of `/map-check`: the Routes of a run on the map of the city, each with its stops in order, times and reasons, and two runs side by side, so that a change of configuration is seen on the same requests.
- [x] Show the names of the city and its areas in the interface language in the "where" of the request screen, which shows identifiers today (found by S1.1-09).

**Lane done when**

- A run in the fixed town is stored and read back the same, and the page draws it (test).
- The "where" shows names in both languages (component test).

### S1.1-11 · Routes a local would walk

- **Status:** done
- **Kind:** build
- **Depends on:** S1.1-10
- **Requirements:** `RTE-3`, `RTE-5`, `RTE-7`, `RTE-9`, `RTE-14`, `RTE-15`
- **Decisions:** ADR-0006 (points 3, 5), ADR-0015 (points 4, 7)
- **Review:** 4 findings — 4 answered: the time used is proven by the stored run `01a2411b…`, whose lowest option of two hours or more uses 63 %, so the run has nothing to explain; going inside is held by the named tests and requests 2, 4 and 9 of the run; the run lives in the owner's local base and its measures are in the pull request; the wording of a stub follows the owner's answer — #48
- **Asked:** on 4 December 2026, before the step: what monotony is counted over — over a category of a Place from its tags (a museum, a church, a mural, a sculpture…), stored in the city version, its kind unchanged; how popularity is ranked — only among the Places some Source knows, one no Source knows in the middle, at full lean as much as one liked theme; the neutral reason — «По пути, есть время заглянуть» / "On the way, with time to look in"; worth — by the square root of the visit, a visit inside half as much again, the numbers configuration; whether to wait for the owner's marks of popularity — no, they are a run of their own later. The owner accepted every recommendation. Then: whether the owner's local environment may take the step's API, a new version of the first city and the new run beside the run of S1.1-10 — yes. Then, after that run: whether to put right in this step two faults it showed — a stub told by its Places took the second and third options from a request whose second was an hour in one museum, and a Place nobody asked for, worth a whole liked theme by itself, made a gallery and a market of four hours for a person who likes nature and views — by telling a stub by its time alone, which moves a line of "Done when" and the wording of ADR-0006, point 5, and by making a Place by itself worth a quarter of a liked theme, the bonus of a visit inside and the price of monotony set again — yes, both here.

**Outcome.** The Routes of the first city and of the fixed town are outings a person who knows the city would take: they use the time asked for, go inside when the person allows it, differ in character from option to option, follow "Which places", start with a Place worth starting with, and say a true "why it is here". The ten stored requests are run again for the owner to judge.

**Found at the gate of S1.1.** The critic read the ten Routes of the first city ([the report](reviews/S1.1.md), findings 2–7): a dislike and the rule against monotony made forty minutes of a three-hour request, because monotony is compared before worth; the classic option took nearly every Place and left the others a stub; no Route went inside, because many short stops outweigh one long visit; "Which places" changed almost nothing, nine Places in ten sitting at the prior of popularity; and a Place nothing is known of was said to be off the beaten path. The owner decided on 4 December 2026 how each is put right; the tasks below are those decisions.

**Contract first.** Before the lanes start the session:

- amends ADR-0006: monotony becomes a penalty in the objective, weighed against worth, and is no longer compared before it, counted over the category of a Place; worth grows with the visit and a visit inside; the first option is capped and a stub of it is not offered; no first stop at the door;
- amends ADR-0015, points 4 and 7: the weight of popularity in the objective and the ranking of the Places some Source knows, so that "Which places" changes the first option, and the neutral reason;
- adds the new numbers as a new entry of the planner's configuration (an entry that planned a Route is never edited);
- adds to `contracts` the reason of a Place of which nothing is known, the category of a Place and the mark of a Place no Source knows — in the city version and in the planning problem —, and the measures of quality of a stored run.

**Integration.** The session adds the texts of the lanes to `packages/i18n`, rebuilds the fixed town, stores the ten requests of the first city again as a new run beside the run of S1.1-10, and updates the hashes of the engine-parity corpus with the reason.

**Done when**

- On the ten stored requests of the first city no option of two hours or more uses less than half of its time, unless the run says what left the rest empty.
- With "go inside" allowed and a museum within reach, an option of three hours or more goes inside at least once (named test, and the stored run).
- The second and third options share at most half of their Places with the first, and an option with less than half the time of the first is not offered (property test over the suites' problems).
- On the same request, "Main sights" and "Off the beaten path" give first options that differ in at least a third of their Places (named test in the fixed town and in the stored run).
- No Route's first stop is a Place within a minute's walk of its start, and a Place of which nothing is known carries no claim of fame or obscurity (property tests).
- `/routes-check` shows for each option the share of its time used, stops per hour, the share of Places visited inside and Places repeated, for the old run and the new one side by side.

**Owner only.** Read the ten new Routes on the map as outings and say what is still wrong with them.

#### core · The objective of an outing

- **Owns:** `packages/planner/src/**`, `tools/planner-suites/**`, `tools/engine-parity/**`
- **Needs:** The amended points of ADR-0006 and ADR-0015, and the new entry of the configuration.

**Goal.** The planner prefers the Route a person would rather walk: worth that grows with the time a Place holds, monotony that costs instead of ruling, options of their own character, and a reason that never claims what is not known.

**Tasks**

- [x] Weigh a Place's worth by the time of its visit, and give a Place visited inside a bonus when the request allows going inside.
- [x] Count monotony as a penalty in the objective instead of the first comparison of two Routes, over the category of a Place, or its kind where it has none.
- [x] Cap the share of the eligible Places the classic option may take, and leave out an option that is a stub of the first.
- [x] Apply the amended weight of popularity, so that the familiar ↔ unusual setting moves the first option.
- [x] Keep a Place within a minute's walk of the start from being the first stop.
- [x] Give a Place of which nothing is known the neutral reason instead of "off the beaten path".
- [x] Add a property to the suites for each rule above, and keep every suite of S1.1-05 green.
- [x] Make `planner-2` the configuration new Routes are planned with, leaving `planner-1` planning as it did.

**Lane done when**

- The suites of S1.1-05 and the new properties pass on both engines.
- Every Route of the suites is still accepted by the verifier.

#### api · What the objective is fed

- **Owns:** `apps/api/src/modules/planning/internal/prepare-request.ts`, `apps/api/src/modules/planning/internal/prepare-request.test.ts`, `apps/api/src/modules/planning/internal/planning.settings.ts`, `apps/api/src/modules/places/internal/city-version/**`, `apps/api/src/modules/places/internal/popularity/**`, `apps/api/src/modules/places/internal/sources/extract-rules.ts`, `apps/api/fixtures/small-fixed-city/**`, `apps/api/fixtures/popularity/**`
- **Needs:** The Break part of the planning problem.

**Goal.** The planner gets what the new objective reads, in the fixed town as in the first city, and a person who likes food gets a Break.

**Tasks**

- [x] Give each Place of a version its category from its tags — `museum`, `worship`, `memorial`, `mural`, `sculpture`, `building`, `garden`, `viewpoint`, `fountain`, `embankment` and the like —, `null` where the tags say no more than the kind, and mark a Place no Source of popularity knows.
- [x] Pass the category and the mark to the planning problem.
- [x] Give the Places of the fixed town popularity values, so that its reasons and "Which places" are judged on something.
- [x] Ask for a Break on every Outing of an hour and a half or more of a Party in which someone likes the theme `food`: Venues are Break options only (`PLC-6`), and that is how a person who likes food gets one.

**Lane done when**

- The fixed town's version carries a popularity value for every Place (integration test).
- The category of a Place follows its tags, and a Place no Source knows is marked, in the version and in the planning problem (tests).
- A request of an hour and a half by a person who likes food has a Break; the same request by a person who does not, has none (named test).

#### client · The measures of a run

- **Owns:** `apps/api/src/modules/planning/internal/runs/**`, `apps/api/src/jobs/route-run.job.ts`, `apps/api/data/route-runs/**`, `apps/mobile/src/routes/check/**`
- **Needs:** The measures of quality in `contracts`.

**Goal.** A stored run says, option by option, how much of its time it uses, how dense and how varied it is, so that two runs are compared by numbers as well as by eye.

**Tasks**

- [x] Compute for each option of a run the share of its time used, stops per hour, the share of Places visited inside and the Places it repeats from the other options.
- [x] Show them on `/routes-check`, for two runs side by side.

**Lane done when**

- The measures of a run in the fixed town are what a hand count gives (test), and the page draws them (component test).

### S1.1-12 · Answers within three seconds on the first city

- **Status:** done
- **Kind:** build
- **Depends on:** S1.1-11
- **Requirements:** `NFR-4`, `NFR-2`, `RTE-8`
- **Decisions:** ADR-0003, ADR-0006
- **Review:** 7 findings and 2 suspicions, none blocking — 4 corrected, 3 answered; one suspicion measured and recorded, one not confirmed — #49
- **Asked:** whether to plan the options of a request side by side: no — an option differs from every option before it (ADR-0006, point 5) and a run is single-threaded, so the waste is cut first and no Route changes; what answers a search past the limit: the code `planning.timed-out` after a wait set in configuration (10 s), with "try again" in the app and never a part of a Route; where it is measured: in a local environment of the session, and the owner's environment takes the step's API and a new run of the first city at the end: yes, to all three (4 December 2026); whether to correct here that a start and a finish farther apart than the walking cut-off get no Route whatever the length, which changes the answers of such requests: yes, as the session judges best (4 December 2026) — they are planned once more with the walks from the start and to the finish as far as the budget, only where the first plan has no Route, so the Routes of every other request stay as they were

**Outcome.** A Route request in the first city is answered within three seconds at the 95th percentile on the developer's machine, and the same request still gives the same Routes.

**Found at the gate of S1.1.** The stored run of the first city took 0.07 to 13.8 s a request, and its processor time about equalled its wall time: the cost is in the search, not in a busy machine ([the report](reviews/S1.1.md), finding 8). The owner decided on 4 December 2026 that it is done in S1.1, `NFR-4` being claimed met.

**Contract first.** The session added the stable code `planning.timed-out` to the registry of `contracts` with its status (503) and its text in both languages, the one-block form of a matrix that crosses into a thread (`travel-transfer.ts` of `contracts`), and the planner's time limit to the configuration of the API (`PLANNER_TIMEOUT_SECONDS`, in `app-config.ts` and `.env.example`).

**Integration.** The session wired the limit into the start of the API for tests (`testing/start-api.ts`), answered it in `apps/api/integration/planning.test.ts`, listed the code in `docs/api/openapi.json`, and described the benchmark and the plans of a request in `docs/development.md`.

**Done when**

- Over the stored requests of the first city and a benchmark of a hundred generated requests there, the time from request to answer is at most 3 s at the 95th percentile in the local environment; the benchmark is one documented command.
- Ten repetitions of every request give the same Routes (`NFR-2`), on both engines.
- A request whose search would outlast the limit is answered by a stable code the client explains, never by a Route that depends on the clock.

#### core · A faster search

- **Owns:** `packages/planner/src/**`, `packages/routing/src/**`, `tools/planner-suites/**`, `tools/engine-parity/**`, `apps/api/src/platform/planner-pool/**`, `apps/api/src/modules/planning/**`, `apps/api/src/jobs/**`
- **Needs:** The stored run of the first city and its timings.

**Goal.** The same Routes, sooner: the search spends its time where it changes the answer, and the options of a request are planned one after another in one run of a thread.

**Tasks**

- [x] Profile a slow request of the first city: preparing the problem, the preselection, the search, each option.
- [x] Cut what the profile shows wasted — iterations that never improve, restarts, a preselection larger than a Route can use — with the budget still counted in iterations, never in time. The profile put the waste elsewhere: the first option planned three times, the matrix copied into a thread row by row, the reach rule over every stop for each node settled, and a second plan of the same problem. Those were cut; iterations, restarts and the preselection stayed as they were, since cutting them changes Routes.
- [x] Plan the first options of a request in one run of a thread of ADR-0003, one after another as ADR-0006 asks, instead of a run for each option that plans every option before it again.
- [x] Answer a search that would outlast the limit with a stable code, and write the benchmark.

**Lane done when**

- The benchmark meets `NFR-4`, and the suites of S1.1-05 and S1.1-11 still pass on both engines.

### S1.1-13 · The request and the Routes, to the bar of the screen rules

- **Status:** done
- **Kind:** build
- **Depends on:** S1.1-11
- **Requirements:** `RTE-7`, `RTE-9`, `RTE-10`, `RTE-19`, `NFR-27`
- **Decisions:** ADR-0008 (point 1), ADR-0007 (point 1)
- **Review:** 4 findings — 1 corrected, 1 closed by the UI review, 2 answered — #53
- **Asked:** before the code, on 5 December 2026, and the owner agreed to every recommendation: a stop with no photograph yet shows a square with the icon of its category, until the gathering of S1.3 brings photographs; the start and the finish are labelled with the Place's name, else «Старт» or «Финиш», and «Старт и финиш» when they are one point; with a far finish, "Not enough time" names the least time that fits and offers «Добавить N мин» and «Финиш ближе» with both ends on the map, while a loop keeps «Начать в другом месте»; a café shows as a Break row («Перерыв в кафе, ~20 мин») and the form says cafés come as Breaks; the walking time of a leg is written on its line on the map; and the UI review aims at 9 of 10

**Outcome.** The request screen and the Routes offered meet [the rules of a screen](ui-rules.md) and the approved drawings, and score at least 8 of 10 in the UI review.

**Found at the gate of S1.1.** The critic found the opened Route flatter than its approved drawing, the advice and the buttons of "Not enough time" at odds, the start and the finish unlabelled, the dark wide window below the contrast of level AA, "Which places" hidden under the main button, and words to mend ([the report](reviews/S1.1.md), findings 9 and 11–15). The owner decided the words on 4 December 2026.

**Done when**

- The UI review of the request screen and of the Routes offered scores 8 or more with no cap in force, in both languages and both themes, at phone and desk width.
- The walk of `pnpm test:e2e:web` holds every state at WCAG 2.2 level AA, the dark wide window included.

**Integration.** The findings of the UI review reached the parts the screens of the step share with others, which the session changed beside the lane: the components of `apps/mobile/src/ui/**`; the routes of `apps/mobile/src/app/**`, the set-up and the Profile (`profile/**`) and the Outing tab, which the bar of the sections leads to; the scheme and the title of the web page (`apps/mobile/src/web/**`); the check screen, which reads the same rows of a Route (`routes/check/**`); and an icon of the design system with the files generated from it. Each is in the improvement log.

#### client · The request and the Routes offered

- **Owns:** `apps/mobile/src/routes/request/**`, `apps/mobile/src/map/**`, `packages/i18n/src/**`
- **Needs:** The reasons and the Break of S1.1-11.

**Goal.** A person reads the options, the opened Route and every state of the request at a glance, with a screen reader as with eyes.

**Tasks**

- [x] Draw the opened Route as the approved drawing `route--list` does: a row for the start, the walking time and distance of each leg, the times of each stop in a column of their own; when an option is opened, the map shows that option alone.
- [x] Mark the start and the finish on the map with labelled signs that a stop near them does not hide, and give each stop one name for a screen reader.
- [x] Make the advice of "Not enough time" and its buttons say the same, and frame both ends on the map.
- [x] Keep the ground behind the sheet of a dark wide window dark, so that its text holds level AA.
- [x] Bring "Which places" into view above the main button, give the sheets `aria-modal` and the page one main heading, and keep the count of more stops off the sign of the walker.
- [x] Tell a person that cafés are offered as Breaks, not as stops.
- [x] Mend the words: the terms of the glossary in lower case on the screens of both languages (capitals stay in the documents); «Нехоженые» becomes «Малоизвестные», and «Места с неизвестными часами» becomes «Часы работы неизвестны»; and the other words the critic found.
- [x] Run the `ui-review` skill to 8 or more. It reached 8.5 / 10 in the third round (4.5 → 5 → 8.5 in 3 rounds).

**Lane done when**

- The component tests and the walk of `pnpm test:e2e:web` pass with the new states, and the UI review's score is written in the pull request.

### S1.1-99 · Gate: the critic's review of S1.1

- **Status:** done
- **Kind:** gate
- **Depends on:** S1.1-01, S1.1-02, S1.1-03, S1.1-04, S1.1-05, S1.1-06, S1.1-07, S1.1-08, S1.1-09, S1.1-10, S1.1-11, S1.1-12, S1.1-13
- **Requirements:** —
- **Review:** docs/reviews/S1.1.md — 19 findings and 3 suspicions: 5 corrected in pull requests of their own (#38, #39, #40, #41, #45), 12 planned as the steps S1.1-11, S1.1-12 and S1.1-13 that #43 added (built in #48, #49 and #53), 1 divided between a correction (#42), those steps and a proposal, 1 proposed; of the suspicions 2 confirmed and dealt with (#37, #44) and 1 not confirmed. Open, the owner's: the start "near me" on a phone; the caption of the town's map and the names of areas in the language of the interface are proposed
- **Asked:** the eight questions of the gate on 3 December 2026, each with a recommendation, and the owner answered on 4 December "accept all, as recommended": (1) a session installs the Android emulator, accepts the SDK licence and walks `docs/checks/S1.1-09-android.md` itself; (2) the step S1.1-11 for Routes a local would walk, with monotony as a price and not the first comparison; (3) the step S1.1-12 for answers within three seconds, `NFR-4` being claimed met in S1.1; (4) cafés stay Breaks only, the person is told so, and a person who likes food is offered a Break; (5) the web keeps a saved Route in the browser's storage and sends it straight to the server, with no journal; (6) `S1.2-05` waits for `S1.1-11`; (7) what map tiles tell of a person's position is a recorded limitation in ADR-0008 until S4, when the device holds the map of the whole city; (8) the terms in lower case on the screens, «Малоизвестные», «Часы работы неизвестны». The owner later said yes to marking the range requests of the map as seen on the emulator in ADR-0008 (4 December), and to the session's own questions inside the steps, each recorded in that step's "Asked"; the owner paused the UI review on 6 December. Left with the owner: the start "near me" on a phone, the forty marks of popularity, the reading of the twelve new Routes, and the proposals of this gate

**Outcome.** An independent critic has used what S1.1 built, every finding is either corrected or answered in writing, and the report is in `docs/reviews/S1.1.md`.

**Done when**

- Every build step of S1.1 is done or dropped.
- `docs/reviews/S1.1.md` holds the critic's findings, each with its evidence, and what was done about each.
- No finding that the critic marked blocking is open.
- The plan of the next increment was re-read against what S1.1 really built, and corrected where it no longer fits.

**The critic walks this.** Start the local environment with `docker compose up` and publish the fixed town with `docker compose run --rm job fixed-city`. On the web build and in the Android emulator, skip the Profile set-up once, then set up a Profile with a Dealbreaker and a dislike, and request Routes in the fixed town from a point picked on the map, for several durations and start times. Look at every option: two or three of distinct character, each drawn as its Places in order with the walking line between them, a true "why it is here" on each stop, warnings for unknown hours, "another option" giving the same Route for the same number. Ask for something impossible (too short a budget, every Place closed) and judge the message and its relaxations. Hold it to `RTE-1`, `RTE-4…10`, `RTE-19`, `PRF-1…5`, `OUT-2` and `NFR-14`. Then do the same in the first city built by S1.1-10, and read its ten stored Routes on the map as a person who knows the city would: the order of the Places, doubling back, how the options differ, the first and the last stop.

**Tasks**

- [x] Run the procedure of `.claude/skills/stage-gate/SKILL.md` for S1.1.
- [x] Verify every finding yourself before acting on it; correct the confirmed ones.
- [x] Bring to the owner what only the owner can decide.
- [x] Re-read the next increment of this plan and correct it.

## S1.2 — Keep, change and hand over a Route

This increment makes a Route a person's own. It starts with the journal and a saved Route, because everything a device does reaches the server through the journal exactly once, and a saved Route is the first thing the journal carries: the journal on the device and its intake on the API, Route versions and the personal collection, and the suite that gates them. Editing comes next, in one step with the screens: shared code re-times an edited Route and lists its violations, a saved version carries the problem data its edits need and the travel times among its stops, a few spare Places and its start and finish nodes, so that remove, move, pin and replace are computed on the device and in the browser, also without a network, an edit reaches the server as a journal entry that the server replays with the same code, and the server answers the rest; on top of it stand the Route screen, the collection with its history, and the edit sheets. Last comes the Route Page, which opens by a link without an account and from which a person takes a copy, together with handing a Route to another map application as a link or a file (`EDT-9`, ADR-0032), and the opening of the local environment to a phone on the same network; a check on both phones then sets how many stops each application's link really holds. Beside them stand the two yardsticks of Route quality — the planner against an exact solver, our walking times against a reference engine — measured on the first city as soon as it exists in the local environment. The Outing's state on the device and the Outings module on the server wait for the Outing screen (S1.6-03), where they are first used, and the Profile kept the same on every device waits for the account that makes a User (S1.8-01).

At its end a person saves a Route, edits it and sees every violation, opens its Route Page by a link without an account, and opens the Route in Yandex Maps, Google Maps or Apple Maps or saves it as a GPX or KML file. Its critic found that a leg made by an edit on the device stayed drawn straight for good, that the server drew no line to a Custom Place, and that a copy holding one could not be edited, and a step was added at the gate to mend them (S1.2-07).

**Outcome.** A person saves a Route, edits it and sees every violation, opens its Route Page by a link without an account, and opens the Route in another map application or saves it as a file.

<!-- generated:increment S1.2 -->
<!-- prettier-ignore-start -->
```mermaid
flowchart LR
  classDef done fill:#d3f9d8,stroke:#2b8a3e,color:#000
  classDef progress fill:#fff3bf,stroke:#e67700,color:#000
  classDef blocked fill:#ffe3e3,stroke:#c92a2a,color:#000
  classDef todo fill:#f1f3f5,stroke:#868e96,color:#000
  classDef outside fill:#ffffff,stroke:#868e96,stroke-dasharray:4 3,color:#000
  S1_2_01["<b>S1.2-01</b><br/>The journal, and a saved Route that reaches the server exactly once"]:::done
  S1_2_02["<b>S1.2-02</b><br/>Edit a saved Route, and open it from the collection"]:::done
  S1_2_03["<b>S1.2-03</b><br/>Editing screens and the collection"]:::outside
  S1_2_04["<b>S1.2-04</b><br/>The Route Page, and handing a Route to other map applications"]:::done
  S1_2_05["<b>S1.2-05</b><br/>Yardsticks of Route quality and walking times on the real city"]:::done
  S1_2_06(["<b>S1.2-06</b><br/>check: handed-over Routes on both phones"]):::progress
  S1_2_07["<b>S1.2-07</b><br/>Walking lines for edited Routes, and copies that can be edited"]:::done
  S1_2_99{{"<b>S1.2-99</b><br/>Gate: the critic's review of S1.2"}}:::done
  S0_1_99(["S0.1-99"]):::outside
  S1_0_03(["S1.0-03"]):::outside
  S1_0_04(["S1.0-04"]):::outside
  S1_0_05(["S1.0-05"]):::outside
  S1_0_07(["S1.0-07"]):::outside
  S1_0_09(["S1.0-09"]):::outside
  S1_1_01(["S1.1-01"]):::outside
  S1_1_03(["S1.1-03"]):::outside
  S1_1_04(["S1.1-04"]):::outside
  S1_1_05(["S1.1-05"]):::outside
  S1_1_07(["S1.1-07"]):::outside
  S1_1_09(["S1.1-09"]):::outside
  S1_1_10(["S1.1-10"]):::outside
  S1_1_11(["S1.1-11"]):::outside
  S1_1_99(["S1.1-99"]):::outside
  S1_1_99 --> S1_2_01
  S1_1_01 --> S1_2_01
  S1_1_04 --> S1_2_01
  S1_1_07 --> S1_2_01
  S1_1_09 --> S1_2_01
  S1_0_03 --> S1_2_01
  S1_0_04 --> S1_2_01
  S1_0_09 --> S1_2_01
  S1_2_01 --> S1_2_02
  S1_1_01 --> S1_2_02
  S1_1_03 --> S1_2_02
  S1_1_04 --> S1_2_02
  S1_1_07 --> S1_2_02
  S1_1_09 --> S1_2_02
  S1_0_05 --> S1_2_02
  S1_0_07 --> S1_2_02
  S0_1_99 --> S1_2_02
  S1_2_01 --> S1_2_03
  S1_2_02 --> S1_2_03
  S1_2_02 --> S1_2_04
  S1_1_09 --> S1_2_04
  S1_0_07 --> S1_2_04
  S0_1_99 --> S1_2_04
  S1_1_10 --> S1_2_05
  S1_1_05 --> S1_2_05
  S1_1_07 --> S1_2_05
  S1_1_11 --> S1_2_05
  S1_2_04 --> S1_2_06
  S1_2_02 --> S1_2_07
  S1_2_04 --> S1_2_07
  S1_2_01 --> S1_2_99
  S1_2_02 --> S1_2_99
  S1_2_04 --> S1_2_99
  S1_2_05 --> S1_2_99
  S1_2_07 --> S1_2_99
```
<!-- prettier-ignore-end -->
<!-- /generated -->

### S1.2-01 · The journal, and a saved Route that reaches the server exactly once

- **Status:** done
- **Kind:** build
- **Depends on:** S1.1-99, S1.1-01, S1.1-04, S1.1-07, S1.1-09, S1.0-03, S1.0-04, S1.0-09
- **Requirements:** `OUT-16`, `NFR-9`, `NFR-37`, `EDT-6`, `EDT-8`
- **Decisions:** ADR-0017 (points 1, 2, 4–8), ADR-0025 (points 3, 4), ADR-0003 (point 5), ADR-0021 (point 6), ADR-0019 (point 1), ADR-0026, ADR-0027 (point 4)
- **Review:** 3 findings — 1 met in the plan (the web check reads the stored version with the network off, because no screen opens a saved Route before S1.2-02; the browser collection's named test opens it, and the walk of S1.2-02 now opens it from the collection offline), 2 answered (the files outside the lanes are the integration's wiring; the intake takes sequence numbers that are not consecutive, as the contract says, and the sender removes only what was acknowledged) — #57
- **Asked:** before the increment, whether to re-cut it so that the journal is proven on saving a Route, the Outing state goes to S1.6-03 and the Profile to S1.8-07: yes (the owner, 6 December 2026, #55); the web keeps its saves outside the journal by the owner's decision of 4 December 2026, so nothing else needed asking
- **Was:** `S1-OUT-08` (part), `S1-OUT-09` (part), `S1-OUT-10`, `S1-RTE-11`, `S1-RTE-14`

**Outcome.** The device keeps every action in its journal and sends it in order; a Route the person saves is kept on the device (in the browser's storage on the web), opens with no network and reaches the server exactly once; the API accepts journal entries idempotently by a high-water mark per device and stream and keeps Route versions and the personal collection; and a suite that cuts the network, resends and kills both sides gates every change with zero lost and zero duplicated actions. The Outing state, its Visits and the track follow with the Outing screen (S1.6-03), and editing with S1.2-02.

**Contract first.** Before the lanes start the session defines in `packages/contracts` the journal envelope (device identifier, stream, sequence number, entry type and version, Outing, payload) and the entry types of Route versions — created, renamed, deleted — with no field that can hold a coordinate; the endpoint `POST /api/journal` with its acknowledgement; the read endpoints of the collection and of a version, and the shape of a Route version (parent, request parameters, data versions, stops with their walking lines, "edited by hand" mark and its violations) that the lanes use; and the interface of the device-side sender — a function over an injected SQLite handle and an injected transport — so that the tools lane can drive it from Node before the device lane's code exists. It adds the device migration of the journal table and of the tables of saved Routes to `apps/mobile/src/storage/migrations.ts`, which no lane owns. Where a test of this increment needs a User — a registered person, or one person on two devices — it makes the account directly in the authentication emulator: the product's own registration and sign-in are S1.8-01. It also does the api lane's contract task:

- [x] Define journal entry types for "Route version created", "Route renamed" and "Route deleted", versioned in `contracts`.

**Integration.** The session wires the first save to `ensurePerson` and to the lazy Guest sign-in of S1.1-07, runs the exactly-once suite against the merged sender and intake, adds it to the integration step of `.github/workflows/ci.yml`, runs the end-to-end test, and fixes whatever it finds.

**Done when**

- The exactly-once suite runs the merged device-side sender against the merged intake in the compose environment of the pipeline and passes.
- A Route saved on the phone, killed between send and acknowledgement, reaches the server exactly once (part of the suite).
- Saving the first Route on the web build creates the Guest and exactly one person record, and the saved Route opens with the network off (end-to-end test against the emulator).
- Two diverging versions from two devices of one User both survive and the later is current (named test).
- Deleting a Route removes it from the collection and keeps its versions.

#### client · The journal on the device

- **Owns:** `apps/mobile/src/journal/**`
- **Was:** `S1-OUT-08` (part)
- **Needs:**
  - Identity of the Guest or User, carried by journal entries.
  - The product-event schemas that travel through the same journal.

**Goal.** The device keeps every action in its journal in SQLite, sends the journal in order and removes entries only after acknowledgement.

**Tasks**

- [x] Add the journal table: device identifier, stream, sequence number, entry type and version, Outing, payload. Ratings, Corrections and product events reuse the same envelope.
- [x] Make the Guest before the first journal entry is sent: `ensureGuest()` of `apps/mobile/src/identity` (S1.1-07) has no caller until this step.
- [x] Add the sender: in order per stream, retries with back-off only while the app is in the foreground, removal on acknowledgement.
- [x] Ensure that no journal entry type has a field that can hold a coordinate.

**Lane done when**

- A test with a fake server that drops, duplicates and reorders acknowledgements shows the device sending each entry until it is acknowledged, and never out of order.

#### client · Saved Routes on the device and the web

- **Owns:** `apps/mobile/src/routes/collection/**`, `apps/mobile/src/routes/request/**`
- **Was:** `S1-RTE-11`, `S1-RTE-14`
- **Needs:**
  - The journal sender and the entry types of this step.
  - Identity of Guests and Users, with the Guest upgraded in place.

**Goal.** A Route version is created on the device and kept there, so that a saved Route opens with no network, and delivered to the server through the journal; the option a person picks is saved to the collection. Edits join in S1.2-02.

**Tasks**

- [x] Store versions and the collection in the device's SQLite, so that a saved Route opens with no network (`ACC-2`), and deliver them to the server through the journal for every identity. The first save is the remembered action that creates the Guest (ADR-0019, point 1), and the server needs the Route for its Route Page, its Route Pack and its introduction.
- [x] On the web, which has neither the device's database nor the journal, keep saved Routes in the browser's storage as the Profile is kept, and send each save straight to the server; a saved Route opens there with no network too (the owner's decision of 4 December 2026).
- [x] Save the chosen option to the collection.
- [x] Rename and delete a Route in the collection on the device and in the browser's storage, and deliver the change as "Route renamed" and "Route deleted" (through the journal on the phone, straight to the server on the web); a deleted Route leaves its versions. The screens for it come with S1.2-03.

**Lane done when**

- A saved Route is a row in the device's database with one journal entry for it, and opens with no network (unit test over the injected database).
- Deleting a Route removes it from the device's collection and keeps its versions (named test).

#### api · Journal intake, and Route versions and the collection

- **Owns:** `apps/api/src/modules/journal/**`, `apps/api/src/modules/planning/**`, `apps/api/migrations/**`
- **Was:** `S1-OUT-09` (part), `S1-RTE-11`
- **Needs:**
  - Identity and token verification, with the Guest upgraded in place.
  - The feedback module's interface for ratings and Corrections.
  - The staging table of product events.
  - The error envelope and minimum client version.
  - Fetching and caching conventions of the API client.

**Goal.** The API accepts journal entries idempotently by a high-water mark per device and stream, in a module of its own, and hands each to the module that owns its kind; the planning module keeps every Route version with a pointer to its parent, for a Guest as for a User, and Routes can be saved, renamed and deleted.

**Tasks**

- [x] Create the `journal` module with `POST /api/journal`. For each device and stream, apply entries in order in one transaction with advancing the high-water mark, ignore anything at or below it, and acknowledge.
- [x] Dispatch entries to their owning module through its interface. A module registers its handler when it is built: Route versions here, edits with S1.2-02, Outings, Visits and skips in S1.6-03, events and ratings in S2.0-13, Corrections in S2.0-14; an entry of a kind with no handler yet is refused with a stable code and stays in the device's journal.
- [x] Accept every entry version still on devices. Refuse an unknown version with a stable code.
- [x] Call `ensurePerson` in the unit of work of the first entry the intake remembers.
- [x] Add the planning module's tables: Route, Route version (parent, request parameters, data versions, stops, "edited by hand" mark and its violations), personal collection. Use forward-only migrations.
- [x] Apply those entries on the server idempotently. When two devices diverge, keep both versions and make the later current, without overwriting.
- [x] Deleting a Route removes it from the collection and keeps its versions; the Outings that used it and the versions they are bound to are kept too (specification §4.6; the Outings arrive in S1.6-03).
- [x] Add read endpoints for the collection and a version, used on focus.

**Lane done when**

- Sending the same batch twice changes nothing the second time (integration test).
- An entry with a coordinate-like field is refused by the schema (named test).
- A test proves that the journal module reads only its own tables and calls other modules through their `index.ts`, as `pnpm lint:boundaries` checks.
- Two diverging versions from two devices of one User both survive and the later is current (named test).
- Deleting a Route leaves its versions readable (named test).

#### tools · Exactly-once suite for the journal

- **Owns:** `tools/journal-suite/**`
- **Was:** `S1-OUT-10`
- **Needs:** The compose environment in the pipeline.

**Goal.** A suite that gates every change cuts the network, resends and kills the process on both sides, and asserts zero lost and zero duplicated saved Routes, renames, deletes and Route versions, and, as the steps that build their handlers add them, Visits, ratings and Corrections.

**Tasks**

- [x] Drive the device-side sender from Node against the API in the compose environment, through a proxy that can drop, delay and cut connections.
- [x] Kill and restart the API process mid-batch, and kill the sender between send and acknowledgement.
- [x] Generate scripts of actions (saves, renames, deletes and new versions of Routes; later Visits, ratings, Corrections, skips, edits) and compare the server's state with the script. The suite takes the kinds of entry from a registry: Route versions now, edits with S1.2-02, Outings, Visits and skips with S1.6-03, events and ratings with S2.0-13 and Corrections with S2.0-14, each added by the step that builds its handler.
- [x] Run it in the pipeline's integration step.

**Lane done when**

- Over at least 200 generated scripts with faults injected at random points, the server holds each action exactly once (the suite fails on one loss or duplicate).
- A Route saved on the phone and killed between send and acknowledgement reaches the server exactly once (part of the suite).
- The suite is part of the required checks.

### S1.2-02 · Edit a saved Route, and open it from the collection

- **Status:** done
- **Kind:** build
- **Depends on:** S1.2-01, S1.1-01, S1.1-03, S1.1-04, S1.1-07, S1.1-09, S1.0-05, S1.0-07, S0.1-99
- **Requirements:** `EDT-1`, `EDT-2`, `EDT-3`, `EDT-4`, `EDT-5`, `EDT-6`, `EDT-8`
- **Decisions:** ADR-0017 (points 1, 4), ADR-0025 (points 3, 4), ADR-0026, ADR-0006 (point 7), ADR-0015 (point 5), ADR-0009 (points 4, 5)
- **Review:** covered by the review after S1.3-03 — #60
- **Asked:** where edits are computed: the saved version carries the matrix of its stops and spare Places; remove, move, pin and replace run on the device and the web offline, add from the map, the Custom Place and rebuild ask the server — the owner, 6 December 2026; the merge with the former `S1.2-03` loses no requirement, so it was not put to the owner (the increment critic's proposal, verified by the session, 7 December 2026)
- **Was:** `S1-RTE-12`, `S1-RTE-15`

**Outcome.** A person opens a saved Route from the collection and edits it — remove, add (also from the map), reorder, pin, replace, Custom Place, rebuild around pinned Places — and sees times recalculated and every violation listed, on the app and the web, also with no network for the edits the device computes. Shared code performs every manual change, re-times the Route and lists the verifier's violations; a saved or offered version carries the problem data its edits need and the travel times among its stops, a few spare Places and its start and finish nodes. Every edit is a new version with a pointer to its parent and a one-line summary of the change, reaches the server as a journal entry that the server replays with the same code, and shows in the history of the Route. The collection is the "Saved" half of the Routes tab, with rename and delete.

**Starts from.** What S1.2-01 left: the journal, its entries `route.version-created`, `route.renamed` and `route.deleted`, the versions and the collection on the server, and the saved Route that opens with no network. No screen yet opens a saved Route: a Route is only the sheet in `apps/mobile/src/routes/request/OptionsBody.tsx`.

**Done when**

- Editing a Route three times yields four versions on the device and on the server, for a Guest and for a User, each with its parent (integration test).
- Remove, move and replace computed on the device with the network off give the same version as the server computes (named test); for every operation the server replays its journal entry with the shared code and reaches the same version as the device (integration test).
- No journal entry of an edit holds a coordinate, a Custom Place's point included; an edit the server computes is adopted by its identifier (test over the entries).
- Adding past the budget lists exactly the "over budget" violation with its size.
- Removing a Place shortens the Route and shows it verified; adding one past the budget shows exactly that violation (end-to-end test on the web build).
- Every edit made in the test creates exactly one new version, and the history of a Route edited three times lists its four versions with their parents and their change summaries.
- A version saved by S1.2-01, which carries no matrix, is edited: the server fills the matrix in on its first edit and the edit succeeds (integration test).
- A Route saved on the web build opens from the collection with the network off (end-to-end test).
- A rename shows in the collection at once and on the server after delivery; a delete removes the Route from the list and its versions stay on the server (end-to-end test on the web build).
- The exactly-once suite of S1.2-01 includes the edit entries and passes.
- A full request, edit and save by a Guest on the web creates exactly one person record (end-to-end test against the emulator).
- The automated WCAG 2.2 AA check passes on the Route screen, the edit sheets, the collection and the history in the web build.

#### core · The saved version, and the edit entry

- **Owns:** `packages/contracts/**`
- **Was:** —

**Goal.** What a version carries and how an edit travels are fixed in `contracts` before anything is built on them, so that the device, the server and the verifier read one shape.

**Tasks**

- [x] Fix what a saved version carries for its edits and for the verifier: the opening intervals, visit durations, Access Rules, pace and theme scores of its stops and of its spare Places, and the travel-time matrix complete over its stops, its spare Places and its start and finish nodes (ADR-0009, point 5, as amended).
- [x] Define the journal entry `route.version-edited`, a new entry of a Route's stream at its version 1: the parent version, the operation — remove, move, pin, unpin, replace — and its arguments as Place identifiers and positions, with no field that can hold a coordinate.
- [x] Define how an edit the server computes (add from the map, the Custom Place, rebuild around pinned Places) travels: the server stores the result as an offered option is stored, and the entry adopts it by its identifier, so that a Custom Place's point never travels in the journal.
- [x] Give a version a one-line change summary ("removed: X") for the history.
- [x] Define the endpoints that answer the operations the device does not compute, each taking the version it is based on and answering with the edited version and its violations.

**Lane done when**

- The schemas reject an edit entry with a coordinate in any field (unit test).
- The version's schema accepts one saved by S1.2-01 without a matrix (unit test).

#### core · Editing operations with re-verification

- **Owns:** `packages/planner/src/editing/**`
- **Was:** `S1-RTE-12`

**Goal.** Shared code performs every manual change to a Route over the version's own travel-time matrix, re-times it and returns the verifier's list of violations, so the device and the server give the same answer.

**Tasks**

- [x] Write remove, add at position and move operations. Re-time the result with the planner's schedule evaluation and run the verifier on it, marking it "edited by hand".
- [x] Write pin and unpin, and "rebuild around pinned Places" as a fresh plan with pins as mandatory.
- [x] Write "replace with similar": rank candidates by closeness of theme scores, kind and travel time. Offer only those that keep the Route feasible, and never a closed Place.
- [x] Write the Custom Place: a node with a name, a default visit duration the person can change, no Access Rules and no Story. Its travel times come from an on-demand search from the snapped point.
- [x] Return, for every edit, the violations with their size ("over the budget by 12 minutes").
- [x] Take every travel time from the version's own matrix, the spare Places' included; an operation that needs a time the matrix lacks (add from the map, the Custom Place, rebuild) is given it by the caller and never searches.

**Lane done when**

- Removing a stop from a verified Route always yields a verified Route that is not longer (property test).
- Adding a stop that breaks the budget lists exactly the "over budget" violation with its size (named test).
- Over generated Routes, "replace with similar" never offers a closed Place or a Place that would make the Route infeasible (property test).

#### api · Editing on the server, and the matrix of a saved version

- **Owns:** `apps/api/src/modules/planning/**`, `apps/api/src/platform/planner-pool/**`, `apps/api/migrations/**`
- **Was:** —
- **Needs:**
  - The Places near a point, read from the published city data, for adding from the map.
  - The planning port and the on-demand search from a snapped point.
  - The version and entry types of S1.2-01 and of the contract part above.

**Goal.** A saved or offered version carries the problem data and the travel times its edits need, so that the device computes most edits itself; the server replays every edit entry with the shared code and answers the edits that need the city's data.

**Tasks**

- [x] Give every offered and every saved version the problem data of the contract part and the travel times among its stops, a few spare Places close to each stop in kind and theme (how many is configuration) and its start and finish nodes, complete over them as the matrix of a Route Pack is (ADR-0009, point 5), and store them with the version.
- [x] Fill the matrix in for a version saved by S1.2-01, which carries none, on its first edit.
- [x] Accept the entry `route.version-edited`: replay the operation with the shared editing code on the parent version and reach the same version; refuse an entry whose result differs, with a specific answer.
- [x] Answer "add from the map": the Places near a point read from the published city data, and the travel times of the chosen Place to the stops.
- [x] Answer the Custom Place: snap the point to the graph and search on demand from the snapped point for its travel times.
- [x] Answer "rebuild around pinned Places": a fresh plan with the pins as mandatory.
- [x] Store each result of the three answers above on the server as an offered option is stored, return it as an edited version with its violations, and let the entry that adopts it name it by its identifier.
- [x] Store the one-line change summary with each version.

**Lane done when**

- An offered version carries a matrix complete over its stops, spare Places and start and finish nodes, and a saved one returns it unchanged (integration test).
- Add from the map, the Custom Place and rebuild around pinned Places answer with the edited version and its violations, and the rebuilt Route keeps every pin (integration test).
- A replayed edit entry reaches the version the device made, for each of the five operations (integration test); the entry that adopts a Custom Place carries no coordinate.

#### client · Editing on the device and the web

- **Owns:** `apps/mobile/src/routes/editing/engine/**`
- **Was:** —
- **Needs:** The endpoints of the api part for the operations the device does not compute.

**Goal.** Remove, move, pin and replace with similar are computed by the shared code on the phone and in the browser, also without a network; the operations the server answers work online only; each result is a new version created on the device.

**Tasks**

- [x] Add `planner` and `verifier` to the dependencies of `apps/mobile`.
- [x] Compute remove, move, pin and unpin, and replace with similar on the device and in the browser with the code of the core part over the version's own matrix, with no network.
- [x] Ask the server for add from the map, the Custom Place and rebuild around pinned Places; with no network answer with a stable "needs a network" outcome for the screens to show.
- [x] Store each result as a new version created on the device, with its parent and its change summary, and deliver it as in S1.2-01: through the entry `route.version-edited` of the journal on the phone, in the browser's storage and straight to the server on the web.

**Lane done when**

- Remove, move, pin and replace run with the transport replaced by one that fails, and each result is a version with its parent (unit test).
- Add from the map with no network answers "needs a network" and changes nothing (unit test).

#### client · The Route screen, the collection and the history

- **Owns:** `apps/mobile/src/routes/saved/**`, `apps/mobile/src/routes/collection/**`, `apps/mobile/src/app/route/**`, `apps/mobile/src/app/(tabs)/routes.tsx` (as built)
- **Was:** `S1-RTE-15`
- **Needs:** The engine of the part above; Places near a point, read from the published city data, for adding by map; the rename and delete of a Route on the device and the web, from S1.2-01. Screens are built by the `build-screen` skill, from the approved `design/approved/D-03` (`route--*`, `routes--*`, `versions--usual`, `edit--*`).

**Goal.** On the app and the web a person opens a saved Route from the collection and edits it, sees times recalculated and every violation listed, reads the history of versions, and renames and deletes Routes.

**Tasks**

- [x] Build the standalone Route screen, which no step has built (a Route is today only the sheet in `apps/mobile/src/routes/request/OptionsBody.tsx`), reusing its timeline, figures and map marks; it opens a saved Route and shows the "edited by hand" mark and the list of violations with their size after every change.
- [x] Build the collection as the "Saved" half of the Routes tab, with rename and delete; "Walks" waits for S1.6.
- [x] Build the history sheet: the versions of a Route with their parents and change summaries.
- [x] Build the edit sheet as `design/approved/D-03/edit--*` draws it: the stop list with remove and pin, reorder by up and down keys, a Done key, the history icon, "Place from map", "Own place" (a point and a name with an editable duration) and "Rebuild around pinned".
- [x] Build "replace with similar" as a light sheet showing the feasible suggestions: no step builds the Place screen that `place--replace` belongs to.
- [x] Save each edit as a new version through the engine; show the "needs a network" outcome where an edit needs the server.
- [x] Add the texts the screens list to `packages/i18n`.

**Lane done when**

- A rename shows in the collection at once; a delete removes the Route from the list (component test).
- Reordering works by the up and down keys alone (component test).
- The automated WCAG 2.2 AA check passes on the new screens of the web build.

### S1.2-03 · Editing screens and the collection

- **Status:** dropped
- **Kind:** build
- **Depends on:** S1.2-01, S1.2-02
- **Requirements:** `EDT-1`, `EDT-2`, `EDT-3`, `EDT-4`, `EDT-5`, `EDT-6`
- **Decisions:** ADR-0006 (point 7), ADR-0017 (point 4)
- **Review:** —
- **Asked:** —
- **Dropped:** merged into S1.2-02 on 7 December 2026, one agent per step: the screens and the collection are built over the operations they use, by the same agent and in the same step; its requirements, tasks and "Done when" lines moved there and no requirement was lost.
- **Was:** —

**Outcome.** Merged into S1.2-02 "Edit a saved Route, and open it from the collection".

**Done when**

- Nothing: the lines of this step are in S1.2-02.

- [ ] Nothing to do: see S1.2-02.

### S1.2-04 · The Route Page, and handing a Route to other map applications

- **Status:** done
- **Kind:** build
- **Depends on:** S1.2-02, S1.1-09, S1.0-07, S0.1-99
- **Requirements:** `EDT-7`, `EDT-9`, `CAT-1`, `NFR-27`, `I18N-2`, `NFR-14`, `NFR-19`, `NFR-23`, `RTE-19`
- **Decisions:** ADR-0007 (points 1–3, 6), ADR-0008 (points 3, 5, 6), ADR-0032 (points 1–7)
- **Review:** covered by the review after S1.3-03 — #61
- **Asked:** the link preview's image: drawn on the server as the walking line with numbered stops on the map's ground colour, with `@resvg/resvg-js` as a new dependency — the owner, 6 December 2026; this departs from the approved `design/approved/D-04/preview-route--usual`, which draws a street map, by the owner's choice. the new dependencies `expo-clipboard`, `expo-sharing` and `expo-file-system` for the actions (`expo-linking` is already there): yes — the owner, 7 December 2026; `resvg` silently skips a woff2 font, and a woff2 decompressed to TTF draws Cyrillic and Latin, so `wawoff2` is added to the API to decompress the repository's fonts at start: yes — the owner, 7 December 2026
- **Was:** `S1-RTE-16`

**Outcome.** Every Route the server holds has a public page that renders on the server with a link preview and shows the current version of the Route, with its edit date, the map with the walking line, Places, photos, timing and Travel Mode without an account, and from which a person takes a copy into their own collection; and from the Route screen of the app and the web and from the Route Page a person opens the Route in Yandex Maps, Google Maps or Apple Maps, or saves it as a GPX or KML file, with only the stops leaving the product. The local environment can be opened to a phone on the same network.

**Contract first.** Before the lanes start the session fixes the input of handing a Route over — a Route version's stops in order with their names in the person's language and their coordinates (of the Entrance for a Territory, of the chosen Venue for a Break), which end of the Route came from the person's position, its walking line, its name, its Route Page address — and the interface of the three link targets and two file formats; and the actions component's props (a Route version, the language), so that the Route Page lane leaves a place for it while the actions lane builds it. The choice of home for the core lane: `packages/geo`, beside the snapping of a point to a node of S1.1-07 — both read coordinates and both must stay outside `planner`, `verifier` and `routing` (ADR-0032, point 6).

It also adds `@resvg/resvg-js` to the API's dependencies for the link preview's image (the owner's decision of 6 December 2026), and, once the owner has said yes, `expo-clipboard`, `expo-sharing` and `expo-file-system` to `apps/mobile`. The repository's fonts are woff2 only: before building on it the step checks what `resvg` can load, and says what it found.

**Integration.** The session adds the texts the lanes list to `packages/i18n`, places the actions on the Route screen of the app and the web (S1.2-02) and on the Route Page, and runs the end-to-end test.

**Done when**

- On the web build, a saved Route's Route Page opened without cookies shows its stops in order with the walking line, and its "Open in…" links and "Save as a file" give the same stops in the same order as the Route screen of the app (end-to-end test against the compose environment).
- A Route whose start came from the person's position is handed over from the app and from the Route Page with no point other than its stops and the legs of its line that join two stops (end-to-end test).
- The anonymous read of a Route returns its current version and no request data, and no leg that touches a start or finish taken from the person's position (`RTE-19`); the page shows the current version with its edit date (integration test).
- A Route saved on a device and not yet delivered has no link to share: the link is offered once the server holds the Route (component test).
- "Take a copy" makes the server copy the version into the recipient's collection, a Guest's included; the copy is unchanged after the original is edited and after it is deleted (integration test).
- The Open Graph tags of a Route Page and its preview PNG are read back locally and hold the Route's name, its stops in order and the image's address, in place of the messenger check, which waits for the cloud (S2.0-02).
- With the compose override on, the API, the web and the object store answer on the machine's address; with it off they answer on 127.0.0.1 only (command output kept).

#### api · The public read of a Route, the copy, and the local environment on the network

- **Owns:** `apps/api/src/modules/planning/**`, `apps/api/src/platform/public-web/**`, `compose.lan.yaml` (as built: Compose reads an override beside `compose.yaml`)
- **Was:** —
- **Needs:** The versions of S1.2-01 and S1.2-02; the entry types of the journal.

**Goal.** A Route's current version can be read without an account and without any request data, copied into another person's collection by the server, and the local environment can be opened to a phone.

**Tasks**

- [x] Add an anonymous read endpoint of a Route's current version for the Route Page, exposing no request data and no leg that touches a start or finish taken from the person's position (`RTE-19`), and carrying the date of the version's edit.
- [x] Offer the Route Page's link only once the server holds the Route: a Route saved on a device and not yet delivered has none.
- [x] Make the server copy a version into the recipient's collection as a new Route, since a version's request belongs to another person: a new journal entry `route.copied` or an endpoint, whichever the step finds fits ADR-0017, with the copy independent of the original (`CAT-1`).
- [x] Add a documented way to open the local environment to a phone on the same network — a compose override that binds the API, the web and the object store to the machine's address as well as to 127.0.0.1, off by default — and say in `docs/development.md` what it exposes. The device check (S1.3-11) and S1.2-06 use it too. (Moved from S1.2-06.)

**Lane done when**

- The read returns the current version without request data and without a leg touching a position-taken start or finish (integration test).
- A copy is unchanged after the original is edited and after it is deleted (integration test).
- The override is off by default and `docs/development.md` names what it exposes.

#### client · The Route Page on the web

- **Owns:** `apps/mobile/src/app/r/**`, `apps/mobile/src/route-page/**`
- **Was:** `S1-RTE-16`
- **Needs:**
  - The public web mounted in the API.
  - Photos with author and licence (from S1.4-02; until then the page shows whatever photos the read side returns, proven on a fixture photo).
  - The city's map file in the public bucket.
  - Names of Places per language.

**Goal.** Every Route has a public page that renders on the server with a link preview and shows map, Places, photos, timing and Travel Mode, without an account or an installation.

**Tasks**

- [x] Add the Expo Router page for a Route by an unguessable link. Use `generateMetadata` for the title, description and Open Graph image or map preview, in the language of the request.
- [x] Draw the link preview's image on the server: the Route's walking line with its numbered stops on the map's ground colour, rasterised with `@resvg/resvg-js`, and name it as the page's Open Graph image. Record in the step that this departs from the approved `D-04/preview-route--usual` (a street map) by the owner's choice, and first check what `resvg` can load, since the repository's fonts are woff2 only.
- [x] Show the current version of the Route, read anonymously, with its edit date.
- [x] Render the map with the map component of S1.1-09 (MapLibre GL JS) from the public PMTiles, with the Route's stops in order and its walking line (`RTE-19`), and with OpenStreetMap attribution visible.
- [x] List the Places with their names in the reader's language, falling back to the local name or a transliteration (`I18N-2`), with photos and their attribution, timing and Travel Mode.
- [x] Make the page readable on a phone browser and keyboard and screen-reader accessible.
- [x] Show a Route that has been deleted or is unavailable with a specific message, not an error page.
- [x] Offer "take a copy": the server copies the version into the recipient's own collection, a Guest's included, and no later change to either Route touches the other (`CAT-1`).
- [x] Leave a place for the Listen button, which waits for S1.5-04.

**Lane done when**

- Fetching the page without cookies returns HTML containing the Open Graph tags and the names of the stops (integration test against the compose environment).
- The preview image of a fixture Route is served as a PNG that draws its stops in order, and is the one named in the page's Open Graph tags (integration test); the same is read back locally by a command whose output is kept.
- The automated WCAG 2.2 AA check passes on the page.
- The page renders at a 375-pixel viewport with no horizontal scroll (browser test).
- A copy taken from the page lands in the recipient's collection (end-to-end test against the compose environment).
- A Place with a fixture photo is shown with the photo, its author and its licence (component test); the real photos are checked in S1.4-02.

#### core · Links and files for other map applications

- **Owns:** `packages/geo/src/handover/**`

**Goal.** Shared, pure TypeScript turns a Route version into a link for each of three map applications and into a GPX and a KML file, from its stops alone, with no call to any server.

**Tasks**

- [x] Write one interface for a link target and three targets behind it, each a small pure function: Yandex Maps (`rtext` with `rtt=pd`), Google Maps (the directions link with `travelmode=walking`) and Apple Maps (the format of Apple's own documentation, read when the step starts, since ADR-0032 could not read it). The travel mode of the link follows the Travel Mode of the Route; adding or removing a target touches nothing else (`NFR-23`).
- [x] Give each target, as data, how many stops one link holds — nine waypoints for Google Maps and three in a mobile browser by its documentation; starting values for Yandex Maps and Apple Maps until S1.2-06 sets them — and split a Route with more stops into consecutive parts, each beginning at the stop where the previous one ended. A stop is never dropped.
- [x] Hand over the stops of one Route version in order, each with its name in the person's language and the coordinates of the Place — of its Entrance where it is a Territory. A Break is handed over only when a Venue was chosen for it.
- [x] Never hand over a point taken from the person's position: when the start or the finish came from the position, the link begins at the first Place and ends at the last. A point the person picked on the map is Route data and is handed over.
- [x] Write the GPX 1.1 file — the stops as waypoints and as one route, the walking line as a track — and the KML file with the same content. Each carries the name of the Route, the address of its Route Page and the attribution to OpenStreetMap, and no Story text and nothing about the person.
- [x] Write property tests over generated Route versions: a file read back gives the stops in order; no output — link or file — holds a coordinate that is not a stop of the Route or a point of a leg between two stops, and a start or finish taken from the person's position is in none of them, nor is the leg that touches it; the parts of a split Route together give every stop once, in order, joined at their ends.

**Lane done when**

- The property tests above pass in `pnpm test`, and none calls a network.
- Each target's link for a fixture Route matches its documented format in a named test, and changing a target's limit in its data changes only the split.
- `packages/geo` is imported by none of `planner`, `verifier` and `routing` (`pnpm lint:boundaries`).

#### client · "Open in…" and "Save as a file"

- **Owns:** `apps/mobile/src/handover/**`

**Goal.** On the Route screen of the app and the web and on the Route Page a person opens the Route in another map application or saves it as a file, told before the first link opens when the Route goes in parts.

**Tasks**

- [x] Build the actions "Open in…" (Yandex Maps, Google Maps, Apple Maps) and "Save as a file" (GPX, KML) as one component for the Route screen of the app and the web and for the Route Page. Yandex Maps comes first in "Open in…".
- [x] Add the Expo modules the actions need and the application lacks — `expo-clipboard`, `expo-sharing`, `expo-file-system` (`expo-linking` is there) — once the owner has said yes under "Asked".
- [x] Share the Route Page's link (copy, and the system share sheet on the phone) from the Route screen.
- [x] Open a link through the operating system; pass a file to the system's share sheet on the phone and download it in the browser.
- [x] When a Route needs more than one link for a target, tell the person how many stops a link holds and in how many parts the Route goes before the first link opens, and offer the file instead.
- [x] Say once on the Route screen that the line and the time the other application shows are its own and may differ from ours.
- [x] Give every text of the actions in Russian and English through `i18n`.

**Lane done when**

- On the web build, "Save as a file" downloads a GPX and a KML file that read back to the Route's stops in order (browser test).
- On the phone, "Save as a file" hands the file to the share sheet and "Open in…" hands the link to the operating system (component test with the system calls replaced).
- A Route with more stops than a target holds shows the message about parts before the first link opens (component test).
- "Share the link" copies the Route Page's address, and on the phone hands it to the share sheet (component test with the system calls replaced); "Open in…" lists Yandex Maps first.
- The automated WCAG 2.2 AA check passes on the actions in the web build.

### S1.2-05 · Yardsticks of Route quality and walking times on the real city

- **Status:** done
- **Kind:** build
- **Depends on:** S1.1-10, S1.1-05, S1.1-07, S1.1-11
- **Requirements:** `NFR-3`, `NFR-1`
- **Decisions:** ADR-0006 (point 8), ADR-0009 (point 7), ADR-0027 (point 13)
- **Review:** 3 findings and 2 suspicions — 2 corrected (the summary counted 64 proven where 68 are optimal and left the 12 unproven out; the report now says how the yardsticks differ from the wording of ADR-0006, -0009 and -0027), 1 answered (the sample's limits — over 50 Places, no Break search — are stated in the report and proposed), both suspicions settled; the reviewer's reading that the step stays open until the second run was not taken, since that run is a task of S1.3-12 — #56
- **Asked:** nothing needed asking: the step names both yardsticks and both tools, each runs by hand outside the workspace on free local software, and whether the numbers are good enough is the owner's call after the run (its "Owner only")
- **Was:** `S1-RTE-17`

**Outcome.** Two scripts, run by hand, report how far the planner is from an exact solver and how far our walking times on the first city's graph are from a reference engine.

**Measured in S1.1-10.** On 3 December 2026 `job city-measure minsk` read the first city's version `99e4c2e5` (the extract of 1 December 2026, 6 561 Places). Every Place is joined to a street. From a Place to the street node it is joined to: median 12.4 m, 90th percentile 27.3 m, 95th 35 m, 99th 59.2 m, at most 225 m; for Territories median 15.5 m, 90th percentile 45.6 m, at most 156.3 m; 16 Places lie 100–250 m away. No Place's own opening hours name sunrise, sunset, dawn or dusk.

**Measured in S1.2-05.** On 6 December 2026, on the first city's version `5a20b519` (published on 4 December 2026 by S1.1-11, which superseded `99e4c2e5`; the extract of 1 December 2026), planner configuration `planner-2`, OR-Tools 9.15 and Valhalla 3.9.3 (`spikes/yardsticks/REPORT.md`). The planner against CP-SAT on 80 searches of at most 50 Places: 68 proven optimal, 64 of them with a gap — median 0.0 %, 90th percentile 0.0 %, largest 6.8 %; 12 of the largest not proven within 60 s, one of them at least 21.2 % below the best Route found. Our walking times against Valhalla on 600 pairs: median 3.2 %, 90th percentile 20.3 % (28 s and 105 s); 2–3 % from five minutes up, the short pairs differing most.

**Done when**

- Both scripts have been run once on the city version of the first city built in the local environment (S1.1-10), and their summaries are recorded with the date and the versions used. They are run again on the version published from the base of Places (S1.3-12).

#### tools · Yardsticks of route quality and walking times

- **Owns:** `spikes/yardsticks/**`
- **Was:** `S1-RTE-17`
- **Needs:** A published city version of Minsk with its graph: the one of S1.1-10, built in the local environment.

**Goal.** Two scripts, run by hand, measure how far the planner is from an exact solver and how far our walking times are from a reference engine.

**Tasks**

- [x] Export generated planning problems to a neutral file format, and write a by-hand tool that solves them exactly with CP-SAT and prints the planner's gap per problem. Keep the tool outside the workspace and the pipeline.
- [x] Write a by-hand script that compares our walking times on a sample of pairs of the Minsk graph with Valhalla's pedestrian times, from a locally started Valhalla container. Store the sample and the result as a fixture and a report.
- [x] Record the results with the date and the versions used.

**Lane done when**

- Each script runs from one documented command and prints its summary (median and 90th-percentile gap, median and 90th-percentile time difference).
- Neither script is called by `pnpm test` or the pipeline.

**Owner only.** Decide whether the measured gap and the time difference are acceptable. Calibrate `NFR-3` on real Outings (S2.0-12).

### S1.2-06 · check: handed-over Routes on both phones

- **Status:** in progress
- **Kind:** check
- **Depends on:** S1.2-04
- **Requirements:** `EDT-9`
- **Decisions:** ADR-0032 (points 3, 4, "Not verified")
- **Review:** —
- **Asked:** nothing needed asking: the step prepares the owner's check as written, with the starting limits already in the targets' data (Google 9 waypoints, 3 in a phone's browser; Apple 5; Yandex 10), and needs no account, money or new dependency
- **Was:** —

**Outcome.** It is known, on the iPhone and on the Android phone, how many stops one link holds in Yandex Maps, Google Maps and Apple Maps, whether the application or the browser opens the link, and which applications take a GPX or a KML file; the numbers are in the targets' data.

**Done when**

- The table of results is filled for both phones and the three applications, each cell from an observation of the owner.
- The limits of the three targets in their data are the measured ones, and the split of a twenty-stop Route follows them (the test of S1.2-04 still passes).

**Tasks**

- [x] Prepare a test Route of twenty stops on the first city — the fixed town lies on made-up coordinates at sea and holds at most seven stops — and publish it in the local environment opened to the phone by the compose override of S1.2-04 (`pnpm check:handover`, `tools/handover-check`).
- [x] Prepare a page listing, for that Route, each target's link with all twenty stops, the same links cut at every length from two, and the GPX and the KML file to download — a static page in the public bucket, every link and file read back before it is put there.
- [x] Prepare the table to fill (`docs/checks/S1.2-06.md`, with the owner's procedure): per phone and per application, the most stops a link opened with, whether the application or the browser opened, whether the stops came in order, and whether the file was taken from the share sheet.
- [ ] Write the owner's numbers into the targets' data, and hand the owner the text for "Not verified" of ADR-0032.

**Owner only.** Open the Route by each link in Yandex Maps, Google Maps and Apple Maps on the iPhone and on the Android phone, pass the GPX and the KML file to each, and fill the table; then approve the change to ADR-0032.

### S1.2-07 · Walking lines for edited Routes, and copies that can be edited

- **Status:** done
- **Kind:** build
- **Depends on:** S1.2-02, S1.2-04
- **Requirements:** `RTE-19`, `EDT-5`, `EDT-8`, `CAT-1`
- **Decisions:** ADR-0009 (point 5)
- **Review:** covered by the review after S1.3-03 — #68
- **Asked:** nothing needed asking: the step builds what the specification (§4.7) and ADR-0009 point 5 already say, with no change of contract, decision record or glossary, and the owner had handed the night over on 12 December 2026

**Outcome.** A leg that an edit computed on the device makes has no walking line only until the server has applied the edit — with no network, until the network returns (ADR-0009, point 5): then the app and the web take into the stored version the line the server drew for it, and show it with its distance along the streets on the map, in the leg's row and in the GPX and KML files they hand over, as the Route Page shows the same version. The server draws both legs of a Custom Place it adds; a copy taken from a Route Page is edited like any Route, a copy that holds a Custom Place included; and the app, the web and the Route Page give the finish of one version the same word and show no leg of no time and no length. No contract and no decision record changes: the version endpoint, the lines a version carries, and the start and the finish of the Route Page's read already hold what the step needs.

**Found at the gate of S1.2.** The critic of S1.2 found on 13 December 2026, and the session confirmed in the code (findings 1a, 1b, 2 and 13 of the gate's report, `docs/reviews/S1.2.md`):

- An edit computed on the device — remove, move, pin, unpin, replace — gives every leg it makes no line (`carriedLegLines`, `packages/contracts/src/planning-editing.ts`), and the app draws such a leg straight (`linesOfVersion`, `apps/mobile/src/routes/saved/shown-version.ts`). Nothing brings the server's line back: the journal's acknowledgement carries sequence numbers only, the web's sender (`apps/mobile/src/routes/collection/route-action-sender.ts`) keeps nothing of its answer, and no code of the app reads a version (`routeVersionEndpoint` has no caller there). The app and the web keep the straight leg and its straight-line distance for good and hand over GPX and KML files whose track of that leg has two points, while the Route Page draws the same version on the streets with other kilometres. `RTE-19` held for unedited Routes only, against §4.7 of the specification and ADR-0009, point 5, by which the straight leg is replaced by its walking line when the network returns.
- The server's Custom Place (`custom()` in `apps/api/src/modules/planning/internal/editing/route-editing.service.ts`) builds the context of the city before the new Place exists, so the two legs that touch it are stored with no line and the Route Page draws them straight too.
- A copy taken from a Route Page carries no `travel`, so its every edit asks the server, which fills the ground in (`fillGround`) by preparing the stored request again without the copy's Custom Places, and then refuses the Route: a copy that holds a Custom Place cannot be edited at all (`planning.route-edit-invalid`), against `CAT-1` and `EDT-5`. `customNodesOf` already snaps Custom Places to the graph, and `rebuild` already passes them to the preparation as `pinnedCustomPlaces`.
- The app says «Финиш» where the Route Page says «Возврат» for the same version, because the word is chosen by comparing the two ends of the drawn line (`endsWhereItStarts`, `apps/mobile/src/routes/request/offered.ts`), and a straight first leg begins at the point asked for while the server's last line ends at its node of the graph; and a leg row «0 мин · 0 м» stands before the return (`Timeline.tsx`, `endsOfVersion`).

**Done when**

- On the web build, a stop removed with the network off is drawn straight; once the network returns, the Route screen draws every leg with the line the server stored for that version, the distances of the legs and of the Route are measured along those lines, and a GPX and a KML file saved then carry the server's line as the track of that leg (end-to-end test against the compose environment).
- On the phone, an edit made with the network off and delivered through the journal is read back once it is acknowledged, and the stored version then holds, for every leg it held without a line, the line the server stored for that version, which its distances and its GPX and KML files follow (integration test that drives the device's journal and collection from Node against the API, as the exactly-once suite does).
- Taking the server's lines in makes no new version and no journal entry and changes nothing of the version but the lines it lacked; a read that fails leaves the legs straight and is made again (unit tests).
- While a leg has no line, neither its row nor the Route's distance is the length of the straight segment drawn for it (component test).
- A Custom Place added on the server has a walking line on both legs that touch it, in the answer of the edit, in the version that adopts it and in the Route Page's read (integration test).
- A copy taken from a Route Page whose version holds a Custom Place is edited — a stop removed, a stop moved, a Place added from the map, the Custom Place pinned and the Route rebuilt around it — and each edit succeeds, keeping the Custom Place with both its legs drawn (integration test).
- For the same version, the Route screen of the app and the web and its Route Page give the finish the same word — «Возврат» / "Return" exactly when the start and the finish of the request are one point — whether a leg is drawn straight or on the streets (component tests). A Route Page of a Route started from the person's position carries no start and no finish (`NFR-14`) and says «Финиш» / "Finish", since the time it shows is the departure from the last stop.
- No leg of no time and no length is shown as a row of a Route (component test).

**Tasks**

- [x] Give a Custom Place the server adds its node in the context its legs are drawn with, so that both legs that touch it get their walking line; the same wherever the server computes or replays an edit over a Custom Place whose node the context lacks.
- [x] Fill the ground of a version that carries none — a copy taken from a Route Page, or a version saved by S1.2-01 — with the version's Custom Places as candidates of their own, snapped as `customNodesOf` snaps them and passed to the preparation as `rebuild` passes its pinned ones, so that every edit of a copy that holds a Custom Place succeeds (`CAT-1`, `EDT-5`).
- [x] Once the server has applied an edit of the device — the entry `route.version-edited` acknowledged in the journal on the phone, the action answered as applied on the web — read that version back through the existing version endpoint (`GET /api/routes/:routeId/versions/:versionId`) and take into the stored version the server's line of every leg the device holds without one; a Route screen that shows the version redraws with them. The answer of `POST /api/routes/actions` carries the Route's summary, not its lines, so the web reads the version back as the phone does.
- [x] Take in nothing but those lines: the stops, the times, the violations, the parent, the change summary and the history stay as the device made them, no version and no journal entry is made (`EDT-8`), and a leg the device already holds with a line keeps it. A read that fails is made again when the Route is next opened with a network, which also brings the lines to a version made before this step.
- [x] While a leg has no line yet, show its walking time from the version's travel times, which are exact, and take its distance from them too, never from the length of the straight segment drawn, in the leg's row and in the Route's distance. The matrix holds seconds only, so the step says how it turns a time into a distance without a change of contract, or shows the time alone. Once the line is in, the distance is measured along it. Built as the time alone: the walking speed the times are made with is a setting of the server's city build that no version carries, so the row and the Route's figure say the walking time until every line is in.
- [x] Choose the word of the finish from the ends of the request — «Возврат» / "Return" when the start and the finish are one point — on the app, on the web and on the Route Page (from the start and the finish its read carries), not from the ends of the drawn line.
- [x] Show no row for a leg of no time and no length.

### S1.2-99 · Gate: the critic's review of S1.2

- **Status:** done
- **Kind:** gate
- **Depends on:** S1.2-01, S1.2-02, S1.2-04, S1.2-05, S1.2-07
- **Requirements:** —
- **Review:** docs/reviews/S1.2.md — 15 findings and 2 suspicions: 3 corrected by the added step S1.2-07 (#68), 9 corrected in #64, #65 and #66, 4 proposed to the owner, 1 not confirmed, the offline banner left to S1.6-06; both suspicions confirmed and dealt with
- **Asked:** on 8 December 2026 the owner was asked about the screens of #61 (merge them), the Route request a web walk had stored in the owner's environment (keep it) and the numbers of S1.2-05 (acceptable); on 12 December the owner handed the night over with no questions. Nothing at this gate needed the owner's decision; what is the owner's to decide is in the proposals

**Outcome.** An independent critic has used what S1.2 built, every finding is either corrected or answered in writing, and the report is in `docs/reviews/S1.2.md`.

**Done when**

- Every build step of S1.2 is done or dropped.
- `docs/reviews/S1.2.md` holds the critic's findings, each with its evidence, and what was done about each.
- No finding that the critic marked blocking is open.
- The plan of the next increment was re-read against what S1.2 really built, and corrected where it no longer fits.

**The critic walks this.** In the local environment with the fixed town published, as a Guest on the web build, request a Route and save an option, then open it from the collection and edit it: remove a stop, add one past the budget, pin one and rebuild, replace one with a similar one, add a Custom Place — and check that times are recalculated, every violation is listed with its size and each edit is a new version, with the history listing the versions and what changed in each. Switch the network off and open the saved Route on the Android build, and edit it there. Save a Route offline, then share it: the link is offered only once the server holds the Route. Open the Route Page by its link in a private window with no account and take a copy; delete the original and check that the copy is unchanged. Open the Route Page of a Route started from the person's position and check that no leg touching that start is drawn or handed over; then use "Open in…" for each of the three applications and "Save as a file", read the files back, and make sure nothing but the Route's stops and line is in them, also for a Route started from the position. Hold it to `EDT-1…9`, `CAT-1`, `OUT-16` and `NFR-14`.

**Tasks**

- [x] Run the procedure of `.claude/skills/stage-gate/SKILL.md` for S1.2.
- [x] Verify every finding yourself before acting on it; correct the confirmed ones.
- [x] Bring to the owner what only the owner can decide.
- [x] Re-read the next increment of this plan and correct it.

## S1.3 — The base of Places

This increment turns the seeded fixed town of S1.1 into a base of Places that is gathered from the Sources, kept current and corrected through one path, and published as city versions the same way a real city will be.

It opens, on purpose, with the engine of an Outing and the device check (S1.3-10, S1.3-11), away from its theme. ADR-0005, point 6, puts the device check before S1 is built out; its verdict decides how S1.6-01, S1.6-03, S1.6-04 and S1.6-05 are built; and it takes the owner's walks with two phones, which can run while the data steps are built. The engine depends on the map and the planner of S1.1, not on the rest of this increment, and its Android build is the artifact of the pipeline.

Then the base, in the order it needs: the Sources on one connector framework (S1.3-03); the base gathered and matched through change records, with the fixed town gathered from its Source doubles (S1.3-04); the console, where a Curator signs in, finds, traces and edits Places (S1.3-05); the base re-read on the hour by Freshness Checks, and a change reaching Routes within a day while Routes saved on an earlier version stay editable (S1.3-07); the Curator's queues — held runs and their alert, Proposed Changes, the website Freshness Check on durable workflows, the Sources tab (S1.3-08); and last, the country gathered and the first city published from the base in the local environment (S1.3-12). The cloud comes after stage S1 (`S2.0`).

The increment critic reshaped it on 13 December 2026 ([change log](#plan-change-log)): S1.3-01, S1.3-02, S1.3-06 and S1.3-09 are `dropped`, each saying where its work went, and the steps that stayed kept their numbers.

**Outcome.** In the local environment the fixed town's city version is built by gathering and matching its Source doubles; a Curator in the console finds, traces, edits, merges, splits, hides and undoes Places, answers Proposed Changes and held runs, and runs Freshness Checks; each change reaches the next city version within a day, and a Route saved on an earlier version stays editable; the first city is published from the base; and the build for the device check is in the owner's hands.

<!-- generated:increment S1.3 -->
<!-- prettier-ignore-start -->
```mermaid
flowchart LR
  classDef done fill:#d3f9d8,stroke:#2b8a3e,color:#000
  classDef progress fill:#fff3bf,stroke:#e67700,color:#000
  classDef blocked fill:#ffe3e3,stroke:#c92a2a,color:#000
  classDef todo fill:#f1f3f5,stroke:#868e96,color:#000
  classDef outside fill:#ffffff,stroke:#868e96,stroke-dasharray:4 3,color:#000
  S1_3_10["<b>S1.3-10</b><br/>The engine of an Outing, built for the device check"]:::done
  S1_3_11(["<b>S1.3-11</b><br/>check: the device check on an iPhone and an Android phone"]):::todo
  S1_3_01["<b>S1.3-01</b><br/>Jobs on a schedule, and internal roles"]:::outside
  S1_3_02["<b>S1.3-02</b><br/>Change records, history and undo; doubles that fail on purpose"]:::outside
  S1_3_03["<b>S1.3-03</b><br/>Sources: the map, Wikidata and popularity on one connector framework"]:::done
  S1_3_04["<b>S1.3-04</b><br/>The base gathered and matched through change records"]:::done
  S1_3_05["<b>S1.3-05</b><br/>The console: a Curator signs in, finds, traces and edits Places"]:::done
  S1_3_06["<b>S1.3-06</b><br/>The outbox, status rules and the queue of Proposed Changes"]:::outside
  S1_3_07["<b>S1.3-07</b><br/>The base re-read on the hour, and a change reaching Routes within a day"]:::done
  S1_3_08["<b>S1.3-08</b><br/>The Curator's queues"]:::done
  S1_3_09["<b>S1.3-09</b><br/>City versions from the base, refreshed daily"]:::outside
  S1_3_12["<b>S1.3-12</b><br/>The country gathered, the first city published — in the local environment"]:::todo
  S1_3_99{{"<b>S1.3-99</b><br/>Gate: closing S1.3"}}:::outside
  S0_1_99(["S0.1-99"]):::outside
  S1_0_03(["S1.0-03"]):::outside
  S1_0_04(["S1.0-04"]):::outside
  S1_0_06(["S1.0-06"]):::outside
  S1_0_07(["S1.0-07"]):::outside
  S1_0_09(["S1.0-09"]):::outside
  S1_0_10(["S1.0-10"]):::outside
  S1_1_01(["S1.1-01"]):::outside
  S1_1_02(["S1.1-02"]):::outside
  S1_1_04(["S1.1-04"]):::outside
  S1_1_06(["S1.1-06"]):::outside
  S1_1_07(["S1.1-07"]):::outside
  S1_1_09(["S1.1-09"]):::outside
  S1_1_10(["S1.1-10"]):::outside
  S1_2_02(["S1.2-02"]):::outside
  S1_2_05(["S1.2-05"]):::outside
  S1_2_07(["S1.2-07"]):::outside
  S1_2_99(["S1.2-99"]):::outside
  S1_1_09 --> S1_3_10
  S1_1_04 --> S1_3_10
  S1_0_09 --> S1_3_10
  S1_0_10 --> S1_3_10
  S1_3_10 --> S1_3_11
  S1_2_99 --> S1_3_01
  S1_1_07 --> S1_3_01
  S1_3_01 --> S1_3_02
  S1_1_01 --> S1_3_02
  S1_1_02 --> S1_3_02
  S1_0_06 --> S1_3_02
  S1_2_99 --> S1_3_03
  S1_1_06 --> S1_3_03
  S1_1_10 --> S1_3_03
  S1_0_06 --> S1_3_03
  S1_3_03 --> S1_3_04
  S1_1_01 --> S1_3_04
  S1_1_02 --> S1_3_04
  S1_1_06 --> S1_3_04
  S1_3_04 --> S1_3_05
  S1_1_07 --> S1_3_05
  S1_0_03 --> S1_3_05
  S1_0_07 --> S1_3_05
  S0_1_99 --> S1_3_05
  S1_3_04 --> S1_3_06
  S1_3_02 --> S1_3_06
  S1_3_01 --> S1_3_06
  S1_1_07 --> S1_3_06
  S1_0_04 --> S1_3_06
  S0_1_99 --> S1_3_06
  S1_0_07 --> S1_3_06
  S1_3_04 --> S1_3_07
  S1_3_03 --> S1_3_07
  S1_2_02 --> S1_3_07
  S1_2_07 --> S1_3_07
  S1_0_04 --> S1_3_07
  S1_3_07 --> S1_3_08
  S1_3_05 --> S1_3_08
  S1_0_04 --> S1_3_08
  S1_0_07 --> S1_3_08
  S0_1_99 --> S1_3_08
  S1_3_07 --> S1_3_09
  S1_3_05 --> S1_3_09
  S1_3_04 --> S1_3_09
  S1_3_03 --> S1_3_09
  S1_3_01 --> S1_3_09
  S1_1_06 --> S1_3_09
  S1_3_08 --> S1_3_12
  S1_3_07 --> S1_3_12
  S1_2_05 --> S1_3_12
  S1_3_03 --> S1_3_99
  S1_3_04 --> S1_3_99
  S1_3_05 --> S1_3_99
  S1_3_07 --> S1_3_99
  S1_3_08 --> S1_3_99
  S1_3_10 --> S1_3_99
  S1_3_12 --> S1_3_99
```
<!-- prettier-ignore-end -->
<!-- /generated -->

### S1.3-10 · The engine of an Outing, built for the device check

- **Status:** done
- **Kind:** build
- **Depends on:** S1.1-09, S1.1-04, S1.0-09, S1.0-10
- **Requirements:** `OUT-8`, `OUT-3`, `OUT-12`, `OUT-1`, `OUT-5`, `OUT-7`, `NFR-25`
- **Decisions:** ADR-0005 (points 3, 4, 6, 7), ADR-0027 (point 3), ADR-0014 (point 5), ADR-0006 (Not verified), ADR-0008 (point 3, Not verified)
- **Review:** covered by the review after S1.3-03 — #71
- **Asked:** nothing needed asking: the packages are the ones ADR-0005 decided on (`expo-audio`, `expo-location`'s session and its background modes) and the two that session and the log need — `expo-task-manager`, through which `expo-location` delivers positions with the screen locked, and `expo-battery`, for the log's battery level — first-party and free, in the SDK ADR-0005 chose; whether the device check also plays a Story against another map application's directions (SC-10) waits in "Proposals for the owner", and the log records every change of audio focus either way
- **Was:** `S1-OUT-04` (part), `S1-OUT-05`, `S1-OUT-06`, `S1-OUT-07`

**Outcome.** The trigger rules queue and offer Stories, mark passed Places and decide Visits; location and audio sessions run with the screen locked behind interfaces a native module could replace; and one development build — the pipeline's Android artifact, and the owner's own build on the iPhone — exercises them with the map from the public bucket and the planner's timing, and logs what the device check reads, every change of audio focus included.

Nothing of it exists yet: `packages/triggers` says that T6, T8 and T9 are still to come (T5 waits for S4.1-02), and `apps/mobile/src/outing` does not exist. Its packages are the ones ADR-0005 decided on — `expo-audio`, and Expo's location session (`expo-location`, already a dependency of the application) with what its documented background mode needs: the location and audio background modes on iOS, the location foreground service and its permissions on Android. They need no new question; nor do the two first-party packages the session and the log turned out to need, `expo-task-manager` (`expo-location` delivers positions with the screen locked through it) and `expo-battery`.

**Contract first.** The session commits the location session's interface (start, stop, fix stream) and the playback engine's interface (load, play, pause, seek, speed, events — the changes of audio focus among them), the new events of the trigger function (queued Story, "tell me on the way", passed Place, "replanning offered", Visit) in `packages/triggers`' public types, and adds `expo-audio` and the background modes and permissions of the location and audio sessions to the application's configuration.

**Integration.** One development build exercises location, triggers, automatic audio and the map read from the public bucket on a test area for an hour with the screen locked, and times the planner on the phone, so that the owner can run S1.3-11. The session assembles it from the three parts below and the map of S1.1-09:

- [x] Assemble a test Outing from a parameterised test area: a handful of synthetic Places with synthetic Narrations and a Route through them. No city is named in code. The synthetic Narrations are 16-bit WAV files generated on the phone, beeps that count the Place and then a tune; real Narrations in AAC come later.
- [x] Wire fixes → triggers → automatic playback, with the map showing position and stops.
- [x] Add a timing screen that runs the planner on a fixture problem of 150 candidates and shows the time. The fixture's writer and its file test live in `tools/engine-parity`, the package with Node types.
- [x] Write a log on the device of fix gaps, trigger events, automatic starts, audio session errors, every change of audio focus — lowered, paused, resumed, taken by another application — and battery level, which the owner can export by hand. The log stays on the device unless exported. Whether the device check also plays a Story against another map application's spoken directions (SC-10) was decided on 14 December 2026: yes, in the protocol of S1.3-11; the log records audio focus, so it needs no new build.
- [x] Make the check build for Android the artifact of the pipeline's development build (`.github/workflows/android-dev-build.yml`, an improvement of S1.0-09), not a cold local build: the S1.2 gate measured one at 24 min 41 s, built with JDK 21 where the guide asks for 17. Check that the workflow runs on the step's pull request, whose new native modules change `apps/mobile/package.json` and `app.json`, and add to its trigger any path of the native configuration it misses. The check build carries its JavaScript bundle and runs it in production mode — today's `assembleDebug` with the development client loads its code from a development server on the desk, which a walk of an hour does not have, and times the planner in development mode, which says nothing of `NFR-4` — so the pipeline also keeps a variant built that way (for example the release variant signed with the debug key), and the iPhone's build on the Mac is made in the same mode. The pipeline generates the native project once and builds both variants in it: a second `expo prebuild` recreates `android` and deleted the first package on the runner.
- [x] Write a one-page check sheet in the PR with the criteria of the device check (S1.3-11) — the conditions of ADR-0005 point 6 that S1 keeps, and whether MapLibre Native reads the PMTiles archive from the public bucket by range requests — and where each is read in the log.

**Done when**

- The build runs in the Android emulator with a played-back track, auto-starts Stories at the test Places and fills the log, with an entry of audio focus when another application takes the audio. The emulator has no fused location (recorded in S1.1 and again at the gate of S1.2), so it judges the simulated source only; real fixes are judged on the phones in S1.3-11.
- The planner timing screen shows a result for the fixture problem.
- The pipeline's Android build ran on the step's pull request, and its artifact is the build the owner installs (the run is named in the pull request): it starts, plays and logs in the emulator with no development server running, and its timing screen reports a production-mode run.

**Owner only.** Build for the iPhone on the Mac, install on both phones — on the Android phone, the pipeline's artifact — walk an hour with the screen locked on a test area, and record the outcome of S1.3-11.

#### core · Queueing, passing and the Visit rule

- **Owns:** `packages/triggers/**`
- **Was:** `S1-OUT-04` (part)

**Goal.** The trigger function also queues and offers Stories, marks passed Places, allows out-of-order arrival, and decides Visits by the Visit rule.

**Tasks**

- [x] T6: when a trigger fires while a Story plays, queue the next Story. If the person has walked on, emit "tell me on the way".
- [x] T8: mark a passed Place "skipped — listen anyway?" without interrupting playback. T9: accept out-of-order arrival and emit "replanning offered".
- [x] Evaluate the Visit rule: a trigger plus a stay of the smaller of 60 s and 30 % of the planned visit; or half the Story heard within two radii; or marked by hand. Emit a Visit event with the time rounded to five minutes, the method and the share heard, and no coordinates.

**Lane done when**

- Each of T6, T8, T9 and each branch of the Visit rule has fixtures that make it fire and not fire.
- A track that leaves the Route for any distance and comes back loses no Visit and no Story position and never resets the Outing: the S1 half of `OUT-12` (fixture). Showing the way back is S4.1-02.
- Property test: a Visit event never carries a position.
- The suite runs in `pnpm test`.

#### client · Location session

- **Owns:** `apps/mobile/src/outing/location/**`
- **Was:** `S1-OUT-05`

**Goal.** Location runs only between an explicit Start and the end of an Outing, under the "while using the app" permission, keeps delivering fixes with the screen locked, and feeds the trigger function.

**Tasks**

- [x] Request the foreground ("while using") permission only, at Start. Never request "always".
- [x] Start the documented session (iOS live updates with a background activity session; Android foreground service) on the Start tap, and stop it at pause or finish.
- [x] Hide the session behind a small interface (start, stop, fix stream) so that a native module can replace it if the device check (S1.3-11) fails.
- [x] Feed each fix to `advance` and persist the resulting events — here into the check log on the device; the Outing's state and its Visits in the product's storage come with S1.6-03. Log gaps between fixes for the device check.
- [x] Add a simulated source that plays a recorded track, for the emulator and for tests — the only source the emulator can judge, since it has no fused location. React Native's timers stop while the host is paused, so with the screen locked the emulator's location is fed instead by a host script, `apps/mobile/scripts/outing-check/play-track.mjs`, through the phone's own session.

**Lane done when**

- In the Android emulator, a played-back track produces arrival events with the screen off (recorded in the PR).
- No code path requests location before Start (unit test on the session wrapper).

**Owner only.** Confirm fixes keep arriving with the screen locked on the iPhone and the Android phone (part of S1.3-11).

#### client · Audio session and playback

- **Owns:** `apps/mobile/src/outing/audio/**`
- **Was:** `S1-OUT-06`
- **Needs:** None for the test area, which uses synthetic recorded Narrations. Real Narrations in AAC, with word timings, are needed later.

**Goal.** A playback engine plays Narrations from local files with lock-screen and headset controls, changes speed, rewinds, and behaves correctly around calls, other audio and headphones.

**Tasks**

- [x] Add `expo-audio` with lock-screen metadata and the controls play, pause, replay and next, also from a headset.
- [x] Make "lower other audio" or "pause other audio" a configuration choice, so that the result of S1.3-11 is a setting, not a rewrite.
- [x] Report every change of audio focus — lowered by another application, paused, resumed, taken — as an event of the engine, which the log of the check build records.
- [x] Pause on a phone call and resume after it. Pause when headphones disconnect, never switching to the loudspeaker.
- [x] Add speed (slower and faster) and rewind by a fixed step.
- [x] Hide the engine behind an interface (load, play, pause, seek, speed, events) that a native module can replace.

**Lane done when**

- In the Android emulator, a Narration plays from a local file and the media notification controls it (recorded in the PR).
- Unit tests of the engine's state machine cover the call, headphones, audio focus and speed transitions.

**Owner only.** Confirm on both phones that a Story starts by itself from the background with working lock-screen controls, and whether other audio is lowered or must be paused (part of S1.3-11).

### S1.3-11 · check: the device check on an iPhone and an Android phone

- **Status:** todo
- **Kind:** check
- **Depends on:** S1.3-10
- **Requirements:** —
- **Decisions:** ADR-0005 (points 6–7), ADR-0006, ADR-0008 (point 3, Not verified)
- **Review:** —
- **Asked:** —
- **Was:** `C-01`

**Outcome.** A recorded verdict: the Outing engine stays in TypeScript, or the location session, the trigger engine and the audio session move into a native module; and it is known whether MapLibre Native on each phone reads the map from an object store by range requests — the local one, opened to the local network; the bucket in the cloud is confirmed by `S2.0-02`.

**Done when**

- Each condition of the protocol is marked passed or failed for the iPhone and for the Android phone, with evidence from the log.
- The verdict is in the plan's change log, and every step that depended on this check points at the path the verdict chose.

**Owner only.** Installing the check build — on the iPhone through the owner's Mac, on the Android phone from the pipeline's artifact — and walking for an hour with each phone, screen locked.

**Tasks**

- [ ] Write the protocol of the walk in `docs/checks/S1.3-11-device-check.md`: the conditions of ADR-0005, point 6 — except "the map renders from a local file with no network", which waits for S4 (S4.1-01) — and whether MapLibre Native reads the PMTiles archive from the public bucket by range requests (ADR-0008, "Not verified"); what to note for each, and how to hand over the log of the check build.
- [ ] Add scenario SC-10 to the protocol (decided on 14 December 2026): a Story of Promenade playing while another map application speaks its directions — which of the two is lowered, and whether either stops — read from the entries of audio focus in the log of S1.3-10.
- [ ] Have the map condition checked before the walk, at home: the check build reads the PMTiles archive from the object store of the local environment over the local network, on each phone. The walk itself needs no map, and the cloud bucket does not exist yet.
- [ ] After the walks, read both logs and fill in the result for each condition on each phone, with the evidence.
- [ ] State the verdict. If lock-screen controls forced exclusive audio, write the proposed change to the rule of specification §4.7 for the owner.
- [ ] If the verdict is "TypeScript", set S1.6-01 to `dropped`. If it is "native module", point the steps that waited for this check at S1.6-01.

### S1.3-01 · Jobs on a schedule, and internal roles

- **Status:** dropped
- **Kind:** build
- **Depends on:** S1.2-99, S1.1-07
- **Requirements:** —
- **Decisions:** ADR-0003 (points 2, 3), ADR-0012 (point 3), ADR-0024 (rules 1–3), ADR-0031 (point 15), ADR-0019 (points 6, 7), ADR-0007 (point 5), ADR-0028 (point 7), ADR-0022 (point 2)
- **Review:** —
- **Asked:** —
- **Dropped:** merged by outcome on 13 December 2026, by the increment critic of S1.3: it delivered infrastructure with nothing to use it — its own "Done when" launched only `environment-report` and guarded "a probe endpoint". The job launcher and the hourly tick went to S1.3-07, whose Freshness Checks and daily refresh are their first real users; the internal roles, the console's guard, the audit log and the job that grants the first roles went to S1.3-05, the first step with console endpoints to guard; the cloud adapter of the job launcher and the scheduler's identity went to S2.0-11, which runs them against stand-ins (local first); the endpoints of Administration went to S2.0-16, the first to call them. Its requirements went to S1.3-05 (`ACC-7`, `ACC-8`, `ACC-9`, `NFR-31`) and S1.3-07 (`NFR-33`, `NFR-34`); none was lost.
- **Was:** —

**Outcome.** Merged into S1.3-07 and S1.3-05; see "Dropped".

**Done when**

- Nothing: the lines of this step are in S1.3-05 and S1.3-07.

- [ ] Nothing to do: see S1.3-05 and S1.3-07.

### S1.3-02 · Change records, history and undo; doubles that fail on purpose

- **Status:** dropped
- **Kind:** build
- **Depends on:** S1.3-01, S1.1-01, S1.1-02, S1.0-06
- **Requirements:** —
- **Decisions:** ADR-0031 (points 1–7), ADR-0030 (points 3, 4), ADR-0027 (points 6, 11, 12), ADR-0010 (point 1), ADR-0029 (point 2)
- **Review:** —
- **Asked:** —
- **Dropped:** merged by outcome on 13 December 2026, by the increment critic of S1.3: change records, history and undo went to S1.3-04, because matching writes its creation records and Proposed Changes through them and "a Curator's decisions survive a run" needs both; the console's history with undo is S1.3-05's. Of the fault-injecting doubles, the object store's and the identity provider's exist already, the model and speech ports' are tasks of S1.4-02 and S1.5-01, the job launcher's is S1.3-07's and the Notifier's S1.3-08's; the check that every port has a double went to S1.3-07, and the degraded test of the object store to S1.3-03. The account-deletion hook went to S2.0-16, whose workflow already holds the places module's handler: a change record keeps only a Correction's identifier. Its requirements went to S1.3-04 (`PLC-1`, `PLC-2`, `PLC-12`, `PLC-13`, `NFR-11`) and S1.3-05 (`PLC-12`); none was lost.
- **Was:** —

**Outcome.** Merged into S1.3-04; see "Dropped".

**Done when**

- Nothing: the lines of this step are in S1.3-04, S1.3-05 and S1.3-07.

- [ ] Nothing to do: see S1.3-04.

### S1.3-03 · Sources: the map, Wikidata and popularity on one connector framework

- **Status:** done
- **Kind:** build
- **Depends on:** S1.2-99, S1.1-06, S1.1-10, S1.0-06
- **Requirements:** `PLC-1`, `PLC-5`, `PLC-7`, `NFR-11`, `NFR-19`, `NFR-37`
- **Decisions:** ADR-0030 (points 5, 6, 10, 14, 17), ADR-0011 (points 1, 2, 8, 10, 11), ADR-0031 (points 15, 16), ADR-0027 (points 6, 11), ADR-0009 (points 1–4)
- **Review:** S1.2-02, S1.2-04, S1.2-07, S1.3-10, S1.3-03: 5 findings and 3 suspicions, none blocking — 5 corrected (2 of them in merged code: the web walks and the smoke test now refuse an environment of another city, and the plan words a persisted event and the LAN binding as they are); 2 suspicions confirmed and corrected, 1 not confirmed (the query service does answer revisions) — #73
- **Asked:** nothing needed asking: the Sources and their licences are those ADR-0011 and ADR-0030 decided; the Wikidata query service and the Wikimedia APIs are free and need no account, and the client identifies itself by the repository address and no personal data, as the step says
- **Was:** `S1-PLC-04`, `S1-PLC-05` (part), `S1-PLC-13` (part)

**Outcome.** The map, Wikidata and the Sources of popularity run on one connector framework: every run writes typed source records with their Source, licence and retrieval reference, a snapshot, and a line in the ledger of runs; and a Source that fails, or an object store that fails during a run, leaves the last snapshot in force.

Much of it was built in S1.1-10 and is reused, not written again: the fixed town's fixture extract with its unnamed mosaic (`apps/api/fixtures/sources/fixed-town-extract`, joined with its streets in `places/internal/sources/testing/fixed-town-extract.ts`); snapshots in the private bucket (`places/internal/sources/source-snapshots.ts`); DuckDB reading the extract; the polite Wikimedia client with `Retry-After` and `maxlag` (`places/internal/popularity/connectors/wikimedia-client.ts`); and the first city's graph read from the snapshot of its extract. What remains is below. The state heritage bank is a source of facts for a Dossier (ADR-0011, point 9; ADR-0030, point 16), and nothing in S1.3 reads it — heritage categories come from Wikidata — so its connector is built where Dossiers are compiled, in S1.4-02.

**Contract first.** The session commits the connector interface (fetch for an area; typed source records with Source, licence and retrieval reference), the shape of a ledger line, and the interface of the shared HTTP client for Sources — the Wikimedia client of S1.1-10, generalised (stated limit, "retry after").

**Done when**

- A run of every connector — the map, Wikidata and each Source of popularity — against its double writes a snapshot and one ledger line, and every source record carries its Source, licence and retrieval reference.
- With a connector's double failing or timing out, and again with the object store failing during the run, the ledger records the failure and the last snapshot stays in force (`NFR-11`, fault tests).
- The fixed town's graph and matrix built from the map Source's snapshot are byte-identical to those built from the fixture extract the city build read before.

#### data · The connector framework and the map

- **Owns:** `apps/api/src/modules/places/internal/sources/**`, `apps/api/src/modules/places/internal/city-build/**`, `apps/api/fixtures/sources/**`
- **Was:** `S1-PLC-04`, `S1-PLC-13` (part)

**Goal.** A Source connector interface exists, with a ledger of runs, snapshots in object storage and a test double for every Source; the map connector reads the extract of the country with DuckDB, as S1.1-10 already does, through it.

**Tasks**

- [x] Define the connector interface. It fetches for an area, returns typed source records with the reference needed to fetch them again (dated extract, revision), and states the Source's licence.
- [x] Make the snapshots of S1.1-10 each connector's output: a filtered snapshot in the private bucket, and a full copy only of what cannot be fetched again identically. Add a retention rule for old snapshots that never removes one a kept city version names.
- [x] Add the ledger of runs: Source, area, records fetched and changed, matched and unmatched, throttled or failed requests, and the snapshot produced. Matching fills its columns from S1.3-04 on.
- [x] Generalise the Wikimedia client of S1.1-10 into the shared HTTP client for Sources: it identifies the client by the repository address and no personal data, keeps each Source's stated limit, and obeys "retry after".
- [x] Write the map connector over the DuckDB reading of S1.1-10: source records of the kinds the base keeps, memorial plaques included as their own kind, with the lifecycle prefixes (`disused:`, `was:` and the others) and the `opening_hours` "closed" or "off" values carried as signals.
- [x] Add variants of the fixed town's fixture extract — a lifecycle prefix, a "closed" value, a deleted object, a café with other hours — for the status rules and the map Freshness Check of S1.3-07, beside the extract S1.1-10 built with its garden Territory, greenhouse, café, hotel, cinema, plaque and unnamed artwork.
- [x] Write a test double for the connector interface that serves fixtures, times out, fails and answers slowly.
- [x] Feed the city build's pedestrian graph and travel-time matrix (S1.1-06) from the snapshot of the map Source.
- [x] Test that an object store failing during a run leaves the failure in the ledger and the last snapshot in force, and that the system keeps serving what does not need the store (moved from S1.3-02).

**Lane done when**

- The map connector, run against the fixture extract, writes a snapshot and one ledger line whose counts match the fixture.

#### data · Wikidata and the Sources of popularity

- **Owns:** `apps/api/src/modules/places/internal/sources/wikidata/**`, `apps/api/src/modules/places/internal/popularity/connectors/**`, `apps/api/fixtures/sources/wikidata/**`, `apps/api/fixtures/popularity/**`
- **Was:** `S1-PLC-05` (part)

**Goal.** Connectors exist for Wikidata items in an area and the last revision of linked items, and the Sources of popularity built by S1.1-10 run on the same framework. Each has a test double.

**Tasks**

- [x] Write the Wikidata connector: items with coordinates in an area, labels per language, class, heritage identifiers, article links, and the closure properties (P576, P3999, P5817); fetch the items 50 per request. Items in an area go through the query service, whose limits ADR-0011 and ADR-0030 did not measure — they measured `wbgetentities`: measure them, keep within them, and say in the pull request how the country is cut into requests.
- [x] Put the Sources of popularity built by S1.1-10 — QRank and the significance markers — on the connector framework: what they fetch becomes snapshots and ledger lines like every Source's. They keep their own port and join the framework through the runs (`SourceRuns.record`), since they observe the Places of a city rather than fetch an area.
- [x] Record the licence of each Source on every record (ODbL for the map, CC0 for Wikidata, and those of the Sources of popularity).
- [x] Write a test double for each with recorded answers, plus failure, timeout and slow-answer modes.

**Lane done when**

- Each connector, run against its double, produces source records with Source, revision or date, and licence.
- A test shows that each connector stays within its configured request rate and waits on "retry after".

### S1.3-04 · The base gathered and matched through change records

- **Status:** done
- **Kind:** build
- **Depends on:** S1.3-03, S1.1-01, S1.1-02, S1.1-06
- **Requirements:** `PLC-1`, `PLC-2`, `PLC-5`, `PLC-8`, `PLC-11`, `PLC-12`, `PLC-13`, `NFR-2`, `NFR-11`, `NFR-21`, `NFR-26`, `I18N-2`
- **Decisions:** ADR-0030 (points 1–4, 7, 8, 13, 15, 19), ADR-0031 (points 1–7, 11), ADR-0027 (points 6, 11, 12), ADR-0012 (point 12), ADR-0010 (point 1), ADR-0029 (point 2), ADR-0003 (point 1)
- **Review:** covered by the next review (1 of 5) — #74
- **Asked:** how a name with no English in any Source is transliterated (ADR-0030 point 19 names no scheme): the owner chose the official Belarusian romanisation, the one on the city's street signs, over plain BGN/PCGN — a setting of the country in data, not code (13 December 2026); after the build the owner confirmed the proposed labels of the eight doubtful pairs of the labelled set and the table for local names in Russian, and asked to amend ADR-0031 point 2 with the two origins the base gives itself, `derived` and `preparation` (13 December 2026)
- **Was:** `S1-PLC-02`, `S1-PLC-03` (part), `S1-PLC-06`, `S1-PLC-07`, `S1-PLC-18` (part)

**Outcome.** One job, `places-gather`, gathers every Source and matches its records to Places of our own, writing each Place it creates and each change it finds as an append-only change record — the one path every writer of the base uses, with a history and undo; every Place is named in each output language; and `job fixed-city` gathers the fixed town from its Source doubles, the path a real city takes, keeping the identifiers of a base that was loaded from a seed.

The city version already reads the base: it leaves out hidden, permanently closed and unnamed Places, and makes a Venue no Curator selected the place of a Break only (`places/internal/city-version/version-places.ts`); of building it from the base only the names by rank remain, and they are here. A change record keeps no text and no author of a Correction, only its identifier, which the account-deletion workflow of S2.0-16 clears.

**Contract first.** The step's first commits hold the change-record types (subject, origin, evidence, state) and the history and Proposed Change calls of `places/index.ts` as signatures; the migrations of the change records' columns and of the table that links source records to Places; and the planning module's interface that says whether a saved Route version, a copy or a Route Page refers to a Place. The worker wrote them with the rest; they come first in the branch.

**Done when**

- A change record written as a Curator's edit through `places/index.ts`, then undone, leaves the Place as it was, and both entries are in its history.
- The Base of Places suite of ADR-0027 point 11 passes for change records and matching: a Place's state equals its snapshot plus its applied records (property test over generated sequences); undo is refused after a later change; a rejected value is not proposed again after an unrelated change at its origin; the order of input does not matter, a second run changes nothing, a Curator's decisions survive a run, and identifiers stay put when a source record is renamed, moved or deleted; a protected Place is never merged, split or removed by the job.
- In the pipeline's compose environment, `docker compose run --rm job fixed-city` gathers and matches the Source doubles with no request outside the compose network and publishes a version with the Places, Territories and hours of the seed it replaces — no Place for the unnamed artwork, every Place named in each configured language with its mark; the smoke test passes; and building it twice gives the same version identifier.
- Gathering over a base that holds the fixed town loaded from its seed keeps every Place's identifier, and a Route saved on the seeded town still resolves and plans the same afterwards (integration test; `PLC-11`, `NFR-2`). Neither the fixed town nor the first city keeps its seed's keys in the base — `seed/seed-loader.ts` holds them in memory, and `places.place` has no source key — so this is matching's work, not a lookup.
- With a Source double failing, a gathering run changes nothing in the base and leaves the last snapshot in force (`NFR-11`).

#### data · Change records, history and undo

- **Owns:** `apps/api/src/modules/places/**`
- **Was:** `S1-PLC-02`, `S1-PLC-03` (part)

**Goal.** Every change to the data of a Place is an append-only change record that starts as a Proposed Change and ends as applied, accepted, rejected or superseded. The records form the Place's history, and a recent change can be undone.

**Tasks**

- [x] Extend the change-record table — `places.change_record` exists since S1.1-01 with its identifier alone, because every attribute of a Place already refers to it; add its columns with `ADD COLUMN IF NOT EXISTS`, each nullable or with a default. A record holds the subject (an attribute from one value to another, or a Place created, closed, reopened, merged or split), its origin (Source, Freshness Check, Correction, Curator — and, by the owner's amendment of ADR-0031 point 2, `derived` for a transliteration or a change of parent and `preparation` for a name from Preparation), its evidence, its time and its state. Records are only ever added.
- [x] Check that the evidence matches the origin. A Source gives its record and revision or date. A Freshness Check gives the address, time, hash and fragment, never a copy of the page. A Correction is referred to by its identifier only, with no text and no author. A Curator may add a note.
- [x] Implement applying a record. It updates the Place, sets the attribute's "set by" reference, and renews "last confirmed" only when the confirming origin's value equals the current one.
- [x] Keep at most one open Proposed Change per Place, attribute and origin; a newer one supersedes it. Remember a rejection by Place, attribute, origin and value, and propose the value again only when that origin's value changes.
- [x] Implement undo as a new record that restores the earlier value. Refuse undo when a later record changed the same thing.
- [x] Expose through `places/index.ts`: read the history of a Place; list, accept, reject, and edit-and-accept Proposed Changes; and record a Curator's edit, accepted as it is made. The console shows the history with undo in S1.3-05 and the queue in S1.3-08.
- [x] Recompute parents when a boundary changes, and write each change of parent as a change record.

#### data · Matching and the gathering job

- **Owns:** `apps/api/src/modules/places/**`, `apps/api/src/jobs/**`, `apps/api/fixtures/matching/**`
- **Was:** `S1-PLC-06`
- **Needs:** The planning module answers, through an interface it exposes (`ROUTE_PLACE_REFERENCES`; the places module declares the port `PlaceReferrers`, and the jobs hand one to the other, since the two modules may not import each other), whether a saved Route version, a copy or a Route Page refers to a Place; the Outings module answers for Visits once it records them (S1.6-03).

**Goal.** One batch job gathers every Source for the country and matches records to Places of our own. It creates Places only for named records of a kept kind, and never overrides a Curator or touches a protected Place.

**Tasks**

- [x] Add the table linking source records to Places, kept between runs.
- [x] Implement matching in three steps. First, explicit links, accepted only when the linked item's class fits the Place's kind. Second, position and name, accepted above a strict threshold. Third, pairs between the two thresholds go to the queue of doubtful matches in areas opened to a Curator (shown in the Sources tab of S1.3-08), and stay unmatched records elsewhere.
- [x] Create a new Place only for a record of a kind the base keeps that has a name in at least one Source. Write one creation record per Place that refers to the snapshot it came from.
- [x] Fill only what no Curator has set. Everything else becomes a Proposed Change through the change records above.
- [x] Never merge, split or remove a protected Place by the job; propose instead. A Place is protected (ADR-0030, point 2) when it has a Dossier, a decision of a Curator, a Visit, or a Route referring to it — and a Route that refers to it is a saved Route version, a copy or a Route Page, not every offered Route kept with its request in `planning.route_request`: those name nearly every Place of the first city, which a job could then never close, merge or split. Leave a marker on a merged or removed Place so that old identifiers resolve.
- [x] Adopt a base loaded from a seed: the first gathering over the fixed town or the first city matches their source records to the Places already there, so that no Place is created twice and every identifier stays.
- [x] Build a labelled set of match decisions from the fixture and from a sample of real pairs, with thresholds set on it — 24 pairs, 11 of them real from research report 07 §3.4, in `apps/api/fixtures/matching/`; thresholds 850 and 550.
- [x] Register the job `places-gather` in the job registry: gather for the country, match, then recompute the tree. The country's area is a boundary in its gathering file (`gathering/gathering-file.ts`), not read from the extract on every run; the first country's file is S1.3-12's.

**Lane done when**

- Matching agrees with the labelled set at the set thresholds.
- `docker compose run --rm job places-gather` on the fixture creates the expected Places and no Place for the unnamed artwork.

**Owner only.** Confirm the labels of the doubtful pairs in the labelled set of match decisions.

#### data · Names per language

- **Owns:** `apps/api/src/modules/places/**`
- **Was:** `S1-PLC-07`

**Goal.** Every Place has a name in each output language: taken from the Sources by a fixed rank, or else transliterated and marked, until a generated or Curator-set name replaces it; and the city version takes its names from here instead of the seed.

**Tasks**

- [x] Implement the rank of Sources per language as configuration, and the choice of name from it.
- [x] Implement a deterministic transliteration from the local name, marked as transliterated, for a language with no name.
- [x] Accept a name proposed by Preparation as a change record that is applied and marked as generated. Never let it replace a name set by a Curator.
- [x] Expose the name and its mark per language through `places/index.ts`, and build the city version's names from them in place of the seed's.

**Lane done when**

- A test over the fixture gives every named Place a name in each configured language, each with the right mark.
- A generated name never overwrites a Curator's name, and a Source's name replaces a transliteration but not a Curator's name.
- Each kept kind lands in the version built from the base with its stated role; a hidden Place, a permanently closed one and a Venue no Curator selected are no stop in it; and every Place has a name in each configured language with its mark (a test, kind by kind).

#### data · The fixed town through its Sources

- **Owns:** `apps/api/src/jobs/**`, `apps/api/fixtures/small-fixed-city/**`
- **Was:** `S1-PLC-18` (part)

**Goal.** The job `fixed-city` builds the invented fixed town from the Source doubles, replacing the seed, so that every other step plans, prepares and walks against a town gathered the way a real city is — the gathering's first real run.

**Tasks**

- [x] Bundle the fixtures of every Source double as the fixed town's data. It has the garden Territory, Venues, lodging, a plaque, a sensitive memorial and a Place without facts — the Places of the seed of S1.1-02, now as source records.
- [x] Re-point the job `fixed-city` so that it runs gather, match and city-build against the doubles with no network, replacing the seed loader of S1.1-06. The seed loader keeps only the town's frame (`SeedApi.ensureFrameLoaded`); what the map cannot say about the town — visit times, prices, selection, statuses — is its Curator's, written through the Curator's path from `curator-decisions.json`. `FixedTownSources` and the recordings of S1.3-03 gave way to the gathering.

### S1.3-05 · The console: a Curator signs in, finds, traces and edits Places

- **Status:** done
- **Kind:** build
- **Depends on:** S1.3-04, S1.1-07, S1.0-03, S1.0-07, S0.1-99
- **Requirements:** `ACC-7`, `ACC-8`, `ACC-9`, `NFR-31`, `CUR-5`, `CUR-9`, `CUR-12`, `PLC-1`, `PLC-2`, `PLC-6`, `PLC-9`, `PLC-11`, `PLC-12`
- **Decisions:** ADR-0019 (points 3, 6, 7), ADR-0007 (point 5), ADR-0028 (point 7), ADR-0030 (points 2, 3, 4, 17, 20), ADR-0031 (points 2, 4, 5, 10, 21, 22), ADR-0029 (point 8), ADR-0010 (point 1), ADR-0008 (point 2), ADR-0025
- **Review:** covered by the next review (2 of 5) — #76
- **Asked:** how a Curator signs in before S1.8-01 (the increment critic's question): the owner chose Google through Firebase Authentication, the screen showing only the methods that exist until S1.8-01 adds the e-mail code; which library draws boundaries, Entrances and parking points on the console's map: the owner chose `terra-draw` with its MapLibre adapter (MIT, in MapLibre's own examples; a multipolygon is kept as several polygons and joined on save) — both 13 December 2026; after the build the owner accepted all six proposals of the step (14 December 2026): Russian nested quotes, the name of a Place on the dots of the map, adding a Key Place by search, the hours of the list in the reader's language and lower-case terms in D-04 became tasks of S1.3-08, and Google's own mark on the sign-in button a task of S1.8-01; the console offers no Apple sign-in, and "Give the edit back" stays as it is
- **Was:** `S1-ACC-03`, `S1-CUR-01`, `S1-CUR-02`, `S1-CUR-03`, `S1-PLC-09`, `S1-PLC-17` (part)

**Outcome.** A Curator signs in to the console, finds a Place in the list of Places or on the map, sees where each of its attributes came from and its history with undo, edits every attribute, merges, splits and hides Places and selects Venues, and keeps the city's list of Key Places; every console endpoint requires its internal role, refuses and logs anyone else, and writes an append-only audit entry in the same transaction as its change.

**How a Curator signs in before S1.8-01** — the owner's answer of 13 December 2026: Google through Firebase Authentication (ADR-0019, point 3), which the Auth emulator emulates. The approved `console-sign-in--usual` (D-05) leads with an e-mail one-time code, which S1.8-01 builds; until then the screen shows only the methods that exist. The one-off job that grants the first roles names the person by their account, since `identity.person` holds no e-mail address.

The console is a placeholder today (`apps/console/src/App.tsx`). Boundaries, Entrances and parking points are drawn on the map with `terra-draw` and its MapLibre adapter, a new dependency the owner approved on 13 December 2026.

**Contract first.** The step's first commits hold the console's API conventions in `packages/contracts` — the console endpoint group, its error envelope, a Place as the console reads it with names and their marks per language, and the endpoints of the list of Places, the Place page and the Curator operations; the declaration an endpoint uses to name the internal role it needs, and the audit writer's call signature; the migrations of roles and of the audit log; the Curator operations of `places/index.ts` as signatures (edit an attribute, merge, split, hide and unhide, select and deselect a Venue, move with a re-linked Dossier, preview resolved intervals, add and remove a Key Place); the knowledge module's interface for re-linking a Dossier, declared with an implementation that has nothing to re-link until S1.4-03; and the interface texts in `packages/i18n` in both languages. The worker wrote them with the rest; they come first in the branch, and the migrations open the api commits that follow. The console module has a schema of its own, empty until a console table is needed, as the migration check asks of a module.

**Done when**

- A person signed in to the console without an internal role sees nothing of the base and is told so (`console-sign-in--refused`), a person with another role is refused at the section (`console-sign-in--wrongrole`), and a test walks every route marked internal and finds every refusal logged.
- In the console on the fixed town gathered by `job fixed-city` (S1.3-04), a Curator finds a Place by its name in the list of Places, opens it, traces every attribute to its Source with its licence and last-checked date, edits its hours and sees the resolved intervals change, undoes the edit, merges two Places and splits them back; the Place's history shows each step, and each wrote one audit entry in the transaction of its change (end-to-end test in a browser against the compose environment).
- The list of Key Places of the fixed town is the one seeded from its page views and heritage categories, and a Curator's addition shows in it and in the Place's history.
- Updating or deleting an audit row from the application's database role fails (test), and the route-enumeration test finds no console action without an audit entry.

#### api · Internal roles, the console's guard and the audit log

- **Owns:** `apps/api/src/modules/identity/**`, `apps/api/src/platform/auth/**`
- **Was:** `S1-ACC-03`

**Goal.** Curator, Moderator and Administrator roles are granted per person in our database and mirrored into the token, every console endpoint requires its role and refuses and logs anything else, and every action taken with a role is written to an append-only audit log in the same transaction.

**Tasks**

- [x] Add roles to the `identity` schema (person, role, granted by, granted at, revoked by, revoked at); several roles per person; Moderator exists from S1 with no powers until S2.
- [x] Mirror roles into Firebase custom claims on change; the guard always checks the database, the claim only shapes the console's interface.
- [x] Add the internal guard in place of today's refusal of everyone: an endpoint declares the role it needs; a request without it is refused with the envelope's code and logged with the hashed identifier, the endpoint and the time.
- [x] Write the audit writer on the unit of work of S1.0-04: who, what (action code), when, on what (entity type and identifier), with the before and after of changed fields where small; the audit table accepts inserts only: update and delete are revoked from the application's role, and triggers refuse update, delete and truncate. The migration check learned grants and revokes on a module's own tables and repeatable functions and triggers in its own schema.
- [x] Add a check that fails any console endpoint without an audit-log write (a test that enumerates the routes).
- [x] Add a one-off job, run by the owner, that grants the first Administrator and Curator roles to a person named by their account — `job grant-roles <account> [roles…]`, the account given by its identifier or its address. The endpoints that grant and revoke roles and read the audit log come with Administration, the first to call them (S2.0-16).

**Lane done when**

- Every console action added in S1 appears in the audit log (a test per action that performs it and reads the log; later steps add their own).

**Owner only.** Running the job that grants the first Administrator and Curator roles, locally, and in the cloud once it exists.

#### api · Curator operations on Places, and the Key Places

- **Owns:** `apps/api/src/modules/places/**`
- **Was:** `S1-PLC-09`, `S1-PLC-17` (part)
- **Needs:** The planning and Outing modules resolve references to merged or split Places through the markers this module exposes.

**Goal.** The places module offers, as change records, every Place operation the console needs — edit attributes, merge, split, hide, select or deselect a Venue, move with a re-linked Dossier — and keeps each city's list of Key Places.

**Tasks**

- [x] Implement merge and split. They carry Routes, Visits and Dossiers through markers and are reversible by the opposite operation. Splitting off a merged Place's own records gives it back under its old identifier; splitting a Place never merged creates a new one with a copy of its state and a Curator's creation record. A Place protected in the sense of S1.3-04 is shown as such, and its merge or split is the Curator's decision.
- [x] Implement hide and unhide. A hidden Place is never in a city version.
- [x] Implement Venue selection: a Venue is a stop in city versions only while it is selected, and lodging and entertainment are never Venues.
- [x] Implement edits of every Curator-editable attribute: boundary, Entrances, Access Rules, kind, outside or inside, manual flag, trigger radius, parking points per Travel Mode and names. Each edit is recorded as an accepted change record and outranks every Source. One save of the Place page sends up to 40 edits as one action, so it writes one `place.edit` entry of the audit log that lists every changed field.
- [x] Preview the resolved intervals of an edited Place for the next two weeks before it is saved — a read (`GET`), which writes no audit entry.
- [x] Re-link the Dossier of a moved Place to the new Place through the knowledge module's interface — `KnowledgeApi.relinkDossier` of a new `knowledge` module (`apps/api/src/modules/knowledge/**`), which has nothing to re-link until S1.4-03.
- [x] Seed each city's list of Key Places from page views and the highest heritage categories — the Sources of popularity of S1.1-10 and the heritage identifiers of Wikidata — and let a Curator add and remove entries as change records (moved from S1.3-09). The queue of Proposed Changes of S1.3-08 orders by it. A Key Place is an attribute of the Place (`keyPlace`), set through change records under the derived rule `key-places` by `fixed-city` and `city-from-extract`; a Place that is both national heritage and among the most read is listed by heritage, which does not move with the month's page views.

**Lane done when**

- Merge then split restores the original Places, and old identifiers resolve to the right Place after a merge.
- A Venue no Curator selected is no stop in any city version — only the place of a Break (S1.1-10) — and a selected one is.
- After any Curator edit, a gathering run on the fixture leaves the edited attribute unchanged (the console's integration test, which runs the gathering again over the edit).

#### console · Sign-in, the list of Places and the map

- **Owns:** `apps/console/src/**`, `apps/api/src/modules/console/**`
- **Was:** `S1-CUR-01`

**Goal.** The console signs a person in, shows only what their internal roles allow, calls the API through a typed client that checks every answer against the shared contracts, renders a MapLibre map from the city's PMTiles, and lets a Curator find one Place among a city's thousands — by name in the list of Places, among the Key Places, or on the map.

**Tasks**

- [x] Add sign-in as the owner decides (above), and the two refusals of `console-sign-in` (D-05).
- [x] Add routing, layout and navigation by role — a small router on the History API, since a routing library would be a new dependency. Below 1024 px the layout narrows (the navigation becomes a band, the map sits above its pane) so that text at 200 % fits; the drawings are for a desk.
- [x] Add a typed API client validated against `packages/contracts`, with the error envelope handled — the endpoint definitions and schemas of `packages/contracts` themselves, the ones the server validates with, and no generated code; every request has a 30-second limit.
- [x] Add a map component with MapLibre GL JS reading the city version's PMTiles and showing OpenStreetMap attribution.
- [x] Add the list of Places as the approved `console-places` draws it (D-05): a search by name in either language, filters by kind, area and status (`usual`), the list of Key Places with how each got on it (`keys`), the Territories with no tagged Entrance flagged (`flagged`), and nothing found (`empty`).
- [x] Add interface texts to `packages/i18n` in both languages.

**Lane done when**

- A search finds a Place of the fixed town by a part of its name in either language, and each filter narrows the list as the same query of the base does (integration test through the console API).

#### console · The Place page and the Place editor

- **Owns:** `apps/console/src/screens/places/**`, `apps/api/src/modules/console/internal/places/**`
- **Was:** `S1-CUR-02`, `S1-CUR-03`

**Goal.** A Curator edits a Place on a map: Territory boundary, Entrances, Access Rules with confidence, kind, outside or inside, manual flag, trigger radius, parking points, and names per language. The Curator sees each attribute's source, licence and last-checked date, and the resolved intervals. The Place page shows the Place's history with undo, and the Curator can merge two Places, split one, and hide or unhide a Place — as `console-place` (D-04: `usual`, `access`, `merge`, `split`, `hidden`) and the history of `console-changes` draw them.

**Tasks**

- [x] Add the Place page with all attributes, each showing provenance, licence and last confirmation.
- [x] Add drawing and editing of Territory boundaries and Entrances on the map.
- [x] Add the Access Rules editor with a preview of the resolved intervals for the next two weeks.
- [x] Add edits for kind, outside or inside, manual flag, trigger radius, the parking points per Travel Mode, and names with their marks.
- [x] Save each edit through the Curator operations above as an accepted change record.
- [x] Show the history of a Place: change records in order, with origin, evidence and state.
- [x] Add undo where allowed, with the reason shown where it is refused.
- [x] Add merge (pick a duplicate on the map or in the list), split, and hide or unhide, each with a confirmation.

**Lane done when**

- An integration test edits each attribute through the console API and finds an accepted change record and an audit entry for each.
- Every attribute shown can be traced to its source in the console (acceptance of §4.3).
- An integration test merges, splits, hides and undoes through the console API, and the history shows each step.

### S1.3-06 · The outbox, status rules and the queue of Proposed Changes

- **Status:** dropped
- **Kind:** build
- **Depends on:** S1.3-04, S1.3-02, S1.3-01, S1.1-07, S1.0-04, S0.1-99, S1.0-07
- **Requirements:** —
- **Decisions:** ADR-0020 (points 1, 2, 4, 5), ADR-0024 (rules 2, 3), ADR-0031 (points 6, 8–14, 21), ADR-0030 (point 2), ADR-0027 (point 11)
- **Review:** —
- **Asked:** —
- **Dropped:** merged by outcome on 13 December 2026, by the increment critic of S1.3. The outbox with its e-mail channel, held runs with their alert, and the queue of Proposed Changes went to S1.3-08, the Curator's queues; the table of signals and the rules of what is applied without a person went to S1.3-07, where the Freshness Checks first produce what they decide. Nothing in S1.3 sends a push — the alert of a held run goes by e-mail to the mail catcher — so the channel of Firebase Cloud Messaging went to S2.0-11, which runs it against a catcher, and the device's push token and the owner's set-up of Firebase messaging went to S2.0-15, the first push. The intake of a Correction went to S2.0-14, whose contract already holds it. Its requirements went to S1.3-07 (`PLC-7`, `PLC-13`) and S1.3-08 (`NTF-1`, `NFR-11`, `NFR-17`, `NFR-23`, `PLC-13`, `CUR-12`); none was lost.
- **Was:** —

**Outcome.** Merged into S1.3-08 and S1.3-07; see "Dropped".

**Done when**

- Nothing: the lines of this step are in S1.3-07 and S1.3-08.

- [ ] Nothing to do: see S1.3-07 and S1.3-08.

### S1.3-07 · The base re-read on the hour, and a change reaching Routes within a day

- **Status:** done
- **Kind:** build
- **Depends on:** S1.3-04, S1.3-03, S1.2-02, S1.2-07, S1.0-04
- **Requirements:** `NFR-33`, `NFR-34`, `NFR-11`, `NFR-21`, `PLC-7`, `PLC-8`, `PLC-13`, `EDT-1`, `EDT-5`, `CAT-1`
- **Decisions:** ADR-0003 (points 2, 3), ADR-0024 (rules 1–3), ADR-0031 (points 7–11, 15, 16), ADR-0030 (points 2, 8), ADR-0011 (point 6), ADR-0029 (points 2, 4, 7), ADR-0010 (points 4, 5), ADR-0006 (point 12), ADR-0009 (point 9), ADR-0027 (points 5, 6, 11)
- **Review:** no review — the owner's rule of 14 December 2026 — #78
- **Asked:** nothing needed asking: ADR-0031 holds the starting values of the signal-to-status table (point 8, the closure properties of Wikidata included) and the routing table of what is applied without a person (point 11); how the pin of the map source moves when the map changes stays the owner's open proposal of S1.1-06, which this step does not need
- **Was:** `F-05`, `F-10` (part), `S1-OPS-01`, `S1-PLC-08`, `S1-PLC-10`, `S1-PLC-15` (part), `S1-PLC-16`

**Outcome.** The API starts a batch job or the worker through one port and never waits for it, and one hourly tick dispatches whatever is due; the map, Wikidata and the Sources of popularity are re-read by Freshness Checks whose findings become change records or confirmations, by the table of signals and the rules of what is applied without a person; once a day each city's horizon is refreshed and a new version published only when something the planner reads has changed, reusing the map, the graph and the matrix it did not change; and a Route saved or copied on an earlier version stays editable.

It is two halves that touch different files, if the session wants two workers: the platform and the places module (the launcher, the tick, the Freshness Checks, the status rules, the refresh and its reuse of blobs), and the planning module (Routes of an earlier version, and what refers to a version).

**Contract first.** The step's first commits hold the `JobLauncher` port's interface in `apps/api/src/ports/job-launcher/` (start `worker` or `job <name>` with a small argument set and an idempotency key); the registry interface through which a module registers a task with its interval or a table of rows; the migrations of the tick's row keyed by the hour and of the table of Freshness Checks; and, in `places/index.ts`, loading a city version by its identifier — not only the published one — and the question of what refers to a version, which the planning module answers.

**Done when**

- In the compose environment, a tick fired by hand launches the due map Freshness Check as a job through the port; against a changed fixture extract — one café's hours, one deletion, one lifecycle prefix — it writes exactly the expected change records, applied or proposed to the Curator by the rules of ADR-0031, point 11; and a second tick in the same hour launches nothing (integration test).
- A Source double that does not answer changes nothing in the base and leaves the last snapshot in force (`NFR-11`).
- A Place closed by an applied change is absent from the version the next daily refresh publishes, and a Route asked for on the fixed town no longer includes it; with nothing changed, the refresh publishes nothing; and a refresh after a change of hours alone publishes a version whose map, graph and matrix are those of the version it follows, with no request to the map's source (tests with a fake clock).
- After a second version of the fixed town is published, a saved Route and a copy, each once with and once without a Custom Place, can still be edited — a Place added from the map, a Custom Place added, a rebuild — and a stop whose Place is no longer in the published version is named as a violation, not dropped (integration test).
- Retention keeps every city version that a saved Route version, a copy, a `planning.route_edit` row or the stored request of a Route Page names, and removes one that nothing names and that is not published (test).

#### api · The job launcher and the hourly tick

- **Owns:** `apps/api/src/ports/job-launcher/**`, `apps/api/src/platform/scheduler/**`, `apps/api/src/jobs/**`, `docker/cron/**`, `scripts/smoke.mjs`, `tools/architecture-tests/**`
- **Was:** `F-05`, `F-10` (part), `S1-OPS-01`

**Goal.** The API can start the worker or a named batch job of the same image through one `JobLauncher` port and never waits for it; one endpoint of the API, called once an hour, dispatches everything that is due from a registry — locally from a cron container. The port's cloud adapter and the tick's check of the scheduler's identity are S2.0-11's, which runs them against stand-ins of the platform.

**Tasks**

- [x] Define the `JobLauncher` port: start `worker` or `job <name>` with a small argument set; idempotent per key, so that two starts within a short window launch one execution. The launcher is idempotent above a raw `JobExecutor` of each environment, its launches kept in `platform.job_launch`, because the cloud's job API takes no idempotency key.
- [x] Write the local adapter, which starts the same image's entry point in the compose environment (through the container engine or as a child process of the API container — chosen at implementation, documented in `docs/development.md`) — a child process of the API container, detached: the Docker socket is never mounted into a container, which would hand the API every project of the machine's Docker.
- [x] Add a fault-injecting double (fails, times out) and a test that a failed launch is recorded and retried by the next tick rather than lost.
- [x] Register the existing `environment-report` job and the worker with the launcher, and add a smoke step that launches each through the API in the compose environment and checks its exit status.
- [x] Add the internal endpoint for the tick, accepting a shared local secret in compose; S2.0-11 replaces the secret with the scheduler's identity token. It is `POST /api/scheduler/tick`, beside endpoints that launch a job and read a launch's state: the API never waits for a job, so the job records its own end, and the smoke test reads it.
- [x] Write the dispatcher registry: a module registers a task with its interval (hourly, daily, weekly, monthly) or as a table of rows with next-run times; the tick runs due in-request tasks and launches due jobs through the port.
- [x] Make the tick idempotent per hour (a row keyed by the hour), so that a repeated or late call does nothing twice and a missed hour is caught up once.
- [x] Add a cron container to `compose.yaml` that calls the endpoint hourly, and a command to fire one tick by hand for tests — the application's image running a mounted script (`docker/cron/hourly-tick.mjs`), no new image, and `pnpm tick`.
- [x] Add a test that the tick on an idle system issues only the queries needed to find due work, and an architecture test that no module starts a timer or interval in the API process.
- [x] Add the check that every port in `apps/api/src/ports/` has a registered fault double, failing when a port without one is added (moved from S1.3-02). The object store's and the identity provider's doubles exist, the launcher's is above, the Notifier's comes with S1.3-08, and those of the model and speech ports with S1.4-02 and S1.5-01.

**Lane done when**

- A tick fired by hand runs a registered test task once; firing it twice in the same hour runs it once (integration test).
- Two launches with the same key within the window produce one execution (test).
- The architecture test fails on a deliberate `setInterval` in a module, and the check of doubles fails on a port added without one.

#### data · Freshness Checks, and the rules of what applies

- **Owns:** `apps/api/src/modules/places/**`, `apps/api/fixtures/sources/freshness/**`
- **Was:** `S1-PLC-08`, `S1-PLC-10`

**Goal.** Freshness Checks are rows of a table that the hourly tick dispatches as jobs. The map, Wikidata and the Sources of popularity are re-read at their intervals, and what they find becomes change records or confirmations; the signals of the Sources become proposals of status by a table kept as data, applied or left to the Curator by the rules of ADR-0031, point 11.

**Tasks**

- [x] Add the Freshness Check table: what, how often, last run, next run, on or off. Seed it with the map weekly, Wikidata weekly and the Sources of popularity monthly; the heritage bank's quarterly row comes with its connector (S1.4-02), and the website's with its check (S1.3-08).
- [x] Register with the hourly tick: start as a job whatever is due, and let a Curator start a check by hand through `places/index.ts` (the console's switch is S1.3-08's).
- [x] Compare the new map extract with the previous snapshot by the content of the attributes kept, not by version. A missed run loses nothing.
- [x] Re-read the last revision of every linked Wikidata item and its closure properties (P576, P3999, P5817). The rule runs in `places-gather` and `fixed-city` too, so the fixed town's well, demolished in 1990 by its fixture, is proposed to a Curator to close.
- [x] Write confirmations only when evidence was read. A Place found unchanged writes nothing, and the ledger line says what was read.
- [x] Keep the signal-to-status table as data, with the starting values of ADR-0031 point 8. This includes "gone from the extract": temporarily closed, then permanently closed after 30 days still absent.
- [x] Implement the routing table of ADR-0031 point 11, with its distances and limits as settings. It covers Correction, protected Place, Place in an opened area or elsewhere, disagreeing origins, website evidence, plain fill-ins and generated names; Corrections reach it through the intake of S2.0-14.
- [x] Count origins that disagree in areas no Curator looks at, for the freshness of the area that S1.4-09 shows.
- [x] Treat a move beyond the set distance as the old Place closed and a new one created. Leave re-linking the Dossier to the Curator.

**Lane done when**

- A test with a fake clock shows each check dispatched at its interval and never twice in one period. Nothing runs between tick calls.
- The table of ADR-0031 point 11 is exercised row by row by tests, and a protected Place is never closed without a Curator.

#### data · The daily refresh, and the versions Routes stand on

- **Owns:** `apps/api/src/modules/places/internal/city-build/**`, `apps/api/src/modules/places/internal/refresh/**`, `apps/api/src/modules/planning/**`
- **Was:** `S1-PLC-15` (part), `S1-PLC-16`

**Goal.** Once a day each city's horizon is refreshed. A new version is published only when something the planner reads has changed, so a closure reaches Routes within a day; a refresh cuts no map it can reuse; and a Route saved or copied on an earlier version stays editable while that version is kept.

**Tasks**

- [x] Register the daily refresh with the tick.
- [x] Compare the would-be version with the current one and publish only on a difference in intervals, status or another planner-read attribute (ADR-0029, point 7; ADR-0031, point 9).
- [x] Say what "intervals changed" means when the two-week horizon rolls each day (ADR-0029, points 2 and 7): a day of the new horizon is compared with what the version in force answers for that day — its intervals inside its horizon, and beyond it the weekly pattern under the city's calendar, as a request beyond the horizon is answered today. So a base in which nothing changed publishes nothing on a day when only the horizon moved, and a public holiday or a dated rule entering the horizon publishes. Write the rule in the module's documentation.
- [x] Reuse the map, the graph and the matrix of the version a refresh follows when their inputs are unchanged — the same snapshot of the map Source, the same positions of Places, the same settings — instead of cutting the map again from its recorded source, as every build does today (`city-version/city-build.ts`, `city-build/map/city-map-cutter.ts`). The first city's map source is a pinned daily build kept about a week, so a refresh that cut it again would fail a week later. How the pin moves when the map itself changes stays the owner's open proposal (of S1.1-06).
- [x] Let planning load the version a saved Route was planned on, not only the published one — through a port of the places module that loads a given version, cached by version — so that a Route saved or copied before a refresh stays editable. Today `cityOf` in `planning/internal/editing/route-editing.service.ts` refuses every server edit of a Route whose version is no longer the published one. An edit that moves a Route onto the published version, such as a rebuild, names a stop whose Place is no longer in it — hidden, permanently closed, merged or split — as a violation of the Route (`EDT-1`), and does not drop it — with the existing code `permanently-closed`, which the planner suites and the verifier already know.
- [x] Keep earlier versions readable, and apply a retention rule to versions nothing refers to. A version is referred to while any of these names it: a saved Route version, a copy, a `planning.route_edit` row, the stored request of a Route Page (the gate of S1.2). The published version is always kept, and a blob is removed only when no kept version lists it.

**Lane done when**

- A test with a fake clock and an unchanged base publishes nothing on a day when only the horizon moved, and one applied closure publishes exactly one new version on the next daily run.

### S1.3-08 · The Curator's queues

- **Status:** done
- **Kind:** build
- **Depends on:** S1.3-07, S1.3-05, S1.0-04, S1.0-07, S0.1-99
- **Requirements:** `PLC-7`, `PLC-13`, `CUR-12`, `NTF-1`, `NFR-6`, `NFR-11`, `NFR-12`, `NFR-17`, `NFR-23`, `KNW-2`, `KNW-3`
- **Decisions:** ADR-0020 (points 1, 2, 4, 5), ADR-0012 (points 1–4, 7, 8), ADR-0024 (rules 1–3), ADR-0003 (point 2), ADR-0031 (points 3, 12, 13, 15, 17, 18, 19, 21), ADR-0030 (points 7, 10, 11, 15), ADR-0027 (points 6, 7, 11)
- **Was:** `S1-FBK-01` (part), `S1-CUR-04`, `S1-KNW-01`, `S1-PLC-11`, `S1-CUR-05`, `S1-PLC-17` (part)

**Outcome.** What the base cannot decide reaches a Curator: a run that would change too much is held and its alert reaches the mail catcher through the notification outbox; in the console the Curator answers Proposed Changes and held runs, decides doubtful matches, switches and starts Freshness Checks, reads what the website Freshness Check found and confirms Places from the list of those to check in person; and the worker drains durable workflows — the website Freshness Check the first of them — and exits.

It is two halves that touch different files, if the session wants two workers: the outbox, held runs and the queue of Proposed Changes; and durable workflows, the website Freshness Check, the in-person list and the Sources tab.

**Contract first.** The session commits the `notifications` module's interface (enqueue an intent inside a transaction) and the notification kinds and payload schemas in `packages/contracts`, the alert of a held run among them; the places calls the queue and the Sources tab read and act on (list grouped Proposed Changes, accept, reject, edit-and-accept, batch-accept, release or discard a held run; the ledger of runs, doubtful matches, Freshness Checks with switch, interval and manual start, website fragments, Places to check in person) and their console endpoints in `packages/contracts`; and the DBOS library pinned in the API's dependencies, with the enqueue-and-start call's signature (module, workflow, workflow identifier).

**Done when**

- A generated run on the fixed town that exceeds the limit is held and applies nothing, one alert reaches the local mail catcher through the outbox, and a Curator releasing it in the console applies its changes with the expected change records and audit entries (integration test with the tick fired by hand).
- In the console on the fixed town, a Curator accepts, rejects, edits and accepts, and batch-accepts Proposed Changes, each with the expected change records and audit entries.
- A Curator starts the website Freshness Check by hand in the console; it runs as a durable workflow on recorded pages, its fragments appear beside the current hours with "enter hours" and "dismiss", and a vanished host puts its Place on the in-person list, from which the Curator confirms it.
- Ten concurrent starts with one workflow identifier produce one execution; killing the worker at each step and restarting it finishes the workflow with no duplicated or corrupted output; and `docker compose run --rm worker` on an empty queue exits with code 0.
- In the Sources tab a Curator decides a doubtful match and switches a Freshness Check off and on, each with an audit entry.

#### api · The notification outbox and its e-mail channel

- **Owns:** `apps/api/src/modules/notifications/**`, `apps/api/src/ports/notifier/**`
- **Was:** `S1-FBK-01` (part)

**Goal.** An intent to notify is written to an outbox in the same transaction as the change that causes it, delivered right after commit within the same request through a `Notifier` port, and retried or delivered when due by the hourly tick. Its channel here is e-mail; push joins with its first sender — the adapter of Firebase Cloud Messaging in S2.0-11, the device's token in S2.0-15.

**Tasks**

- [x] Create the `notifications` module and schema: outbox (kind, recipient, payload by schema, due time, attempts, delivered time).
- [x] Define notification kinds and payload schemas in `contracts`; payloads carry what happened and where to look, never a position or free text from another person.
- [x] Define the `Notifier` port with the e-mail channel — SMTP to the mail catcher locally; a provider adapter switched on by configuration — and its fault double, which the check of doubles of S1.3-07 then finds.
- [x] Deliver after commit inside the request; register an outbox task with the hourly tick (S1.3-07) that delivers what failed and what is due.
- [x] Send the alert of a held run to an address set in configuration: `identity.person` holds no e-mail address before S1.8-01.
- [x] Tests: a rolled-back change sends nothing; a failing channel leaves the entry for the next tick, which delivers it once; a due entry is not sent before its time.

**Lane done when**

- The three tests above pass against the compose environment, with the hourly tick fired by hand.
- An architecture test fails if any module sends through a channel adapter instead of the outbox.

#### api · Held runs and the queue of Proposed Changes

- **Owns:** `apps/api/src/modules/places/**`

**Goal.** A run that would apply too much applies nothing and waits for a Curator (ADR-0031, point 12), and the Proposed Changes of the base are offered to a Curator in groups (ADR-0031, point 13).

**Tasks**

- [x] Hold a run that would close more than the set number of Places, or change more than the set share of an area: apply nothing from it, keep it held — its tally and the snapshots it read, which a release gathers again with its limits lifted —, and write the alert's intent to the outbox in the same transaction.
- [x] Expose through `places/index.ts` the Proposed Changes grouped by Place and by run and ordered by Key Place, popularity and age, with accept, reject, edit-and-accept, batch-accept of a group of one low-risk sort, and release or discard of a held run; each is a Curator action with its audit entry.

**Lane done when**

- A generated run that exceeds the limit applies nothing, leaves its changes held and emits one alert; releasing it applies exactly its changes, and discarding it applies none.

#### console · The queue of Proposed Changes

- **Owns:** `apps/console/src/screens/proposed-changes/**`, `apps/api/src/modules/console/internal/proposed-changes/**`
- **Was:** `S1-CUR-04`

**Goal.** The Curator works through Proposed Changes grouped by Place and by run and ordered by Key Place, popularity and age, as `console-changes` draws it (D-04: `usual`, `held`, `refused`, `empty`). Evidence is shown beside the current value, and the Curator can accept, reject, edit and accept, batch-accept a group of one low-risk sort, or release or discard a held run.

**Tasks**

- [x] Add the queue view with grouping, ordering and filters (area, origin, kind).
- [x] Show evidence beside the current value, with origins that disagree side by side.
- [x] Add accept, reject, edit-and-accept, batch-accept of a low-risk group, and release or discard of a held run.

**Lane done when**

- An integration test on the fixed town accepts, rejects, edits and batch-accepts through the console API, with the expected change records and audit entries.

#### api · Durable workflows and the worker

- **Owns:** `apps/api/src/worker.ts`, `apps/api/src/worker.module.ts`, `apps/api/src/platform/workflows/**`
- **Was:** `S1-KNW-01`

**Goal.** The worker runs DBOS durable workflows from a Postgres queue until the queue is empty, then exits. The API enqueues a workflow and starts the worker through the `JobLauncher` port of S1.3-07, a workflow identifier de-duplicates concurrent starts, and nothing polls while idle. Its first user is the website Freshness Check (ADR-0031, point 18); Preparation follows in S1.4.

**Tasks**

- [x] Add the DBOS TypeScript library pinned to a version, with its tables owned by the worker's module and migrated by the library.
- [x] Replace the placeholder in `worker.ts`: launch, drain the queues, shut down, exit. Use the direct connection.
- [x] Add an enqueue-and-start call for modules. It enqueues with a given workflow identifier and starts the worker through the job launcher.
- [x] Write a test workflow with five steps, each writing content-hashed output, and a harness that kills the worker process at each step and restarts it.
- [x] Add a harness that starts the same workflow ten times concurrently.
- [x] Assert that an idle worker process makes no database query after it has exited, and that the API holds no queue connection.

**Lane done when**

- Ten concurrent starts with one identifier produce one execution (Preparation suite of ADR-0027 point 7, on the test workflow).

#### data · The website Freshness Check

- **Owns:** `apps/api/src/modules/places/**`, `apps/api/fixtures/websites/**`
- **Was:** `S1-PLC-11`

**Goal.** In areas opened to a Curator, a durable workflow reads once a quarter the website that belongs to one Place alone. It turns markup into a confirmation or a Proposed Change, and a text fragment into evidence for the Curator. No language model is used.

**Tasks**

- [x] Add its quarterly row to the table of Freshness Checks (S1.3-07); it runs only in areas opened to a Curator.
- [x] Select eligible Places: an address that belongs to that Place alone, not a social network, map, listing service, chain or directory.
- [x] Fetch with one request that obeys the robots file and identifies the client, and accept a refusal. Keep the address, time, hash and fragment, never the page.
- [x] Treat a page that names neither the Place nor its street as no evidence, and propose removing the address.
- [x] Read schema.org opening hours with a program. Otherwise find a time range beside a word about working time in Russian, Belarusian and English, and take the fragment around it.
- [x] Confirm hours equal to the base, propose different hours from markup, and attach a fragment as evidence beside the current value.
- [x] Mark the step between "find the fragment" and "propose" as the place for a later model step, with no model called.
- [x] Add recorded pages as fixtures, covering markup, text only, a refusal, a vanished host and a page about something else.

**Lane done when**

- The website Freshness Check runs against recorded pages and produces the expected confirmation, Proposed Change or evidence for each (Base of Places suite).
- No stored record contains page text beyond the fragment.
- A website that no longer exists puts the Place on the list of Places to check in person and does not change its status.

#### data · Places to check in person

- **Owns:** `apps/api/src/modules/places/**`
- **Was:** `S1-PLC-17` (part)

**Goal.** A list of Places to check in person keeps current the Places that have no website of their own (ADR-0031, point 19), and a Curator confirms or corrects from it.

**Tasks**

- [x] Build the list of Places to check in person, ordered by how long ago each was confirmed and how much it matters (Key Place, popularity); a Place whose website vanished joins it (moved from S1.3-09).
- [x] Let a Curator confirm a Place from it, as a confirmation, or correct it, as a change record.

**Lane done when**

- On the fixture, the list's order matches one computed by hand, and a confirmation moves its Place to the end.

#### console · The Sources tab

- **Owns:** `apps/console/src/screens/sources/**`, `apps/api/src/modules/console/internal/sources/**`
- **Was:** `S1-CUR-05`

**Goal.** A Sources tab, as `console-sources` draws it (D-04: `usual`, `checks`, `sites`), shows each Source with its licence, last run, records, share matched and errors, and counts by country, region and city (ADR-0030, point 11). It also holds the queue of doubtful matches, the table of Freshness Checks with their switches, intervals, manual start and ledger, the website fragments to read, and the list of Places to check in person.

**Tasks**

- [x] Add the Sources view from the ledger of runs, with counts by country, region and city. Names of regions per language are kept as those of cities and areas, closing the open proposal of S1.1-01.
- [x] Add the doubtful-match queue: two records on a map, with match or keep-apart.
- [x] Add the Freshness Check table: switch on or off, change interval, start now, and see the runs.
- [x] Add the fragments from websites beside current hours, with "enter hours" and "dismiss".
- [x] Add the list of Places to check in person, with confirm or correct.

**Lane done when**

- An integration test switches a Freshness Check, starts it by hand, decides a doubtful match and confirms a Place from the in-person list through the console API.

#### console · What the owner decided after S1.3-05

- **Owns:** `apps/console/src/**`, `packages/i18n/**`, `design/approved/D-04/**`
- **Was:** —

**Goal.** The console of S1.3-05 as the owner accepted its proposals on 14 December 2026.

**Tasks**

- [x] Nest quotes in Russian texts as «Пекарня „Корица“» instead of «Пекарня «Корица»», in `packages/i18n` for every surface.
- [x] Show the name of a Place when its dot on the console's map of Places is hovered or focused.
- [x] Let a Curator add a Key Place by searching for it from the panel of Key Places, not only from the Place's own page.
- [x] Show the hours in the console's list of Places in the reader's language, not in the syntax of OpenStreetMap.
- [x] Write the glossary terms of `console-place` (D-04) in lower case in running text, as ui-rules 7.2 does, and export its pictures again.

**Lane done when**

- The browser tests of the console show each of the five in both languages.

### S1.3-09 · City versions from the base, refreshed daily

- **Status:** dropped
- **Kind:** build
- **Depends on:** S1.3-07, S1.3-05, S1.3-04, S1.3-03, S1.3-01, S1.1-06
- **Requirements:** —
- **Decisions:** ADR-0010 (points 4, 5), ADR-0015 (points 1, 2, 7), ADR-0006 (point 12), ADR-0029 (points 2, 4, 7), ADR-0009 (point 9), ADR-0031 (points 4, 9, 19, 21), ADR-0024 (rule 3), ADR-0030 (points 11, 13, 17, 20), ADR-0027 (points 5, 11), ADR-0002
- **Review:** —
- **Asked:** —
- **Dropped:** merged by outcome on 13 December 2026, by the increment critic of S1.3. The daily refresh and the retention of versions went to S1.3-07, together with what it lacked: Routes of an earlier version kept editable, and the map, graph and matrix of an unchanged version reused. The fixed town gathered through its Sources and the names by rank went to S1.3-04, where `job fixed-city` is the gathering's first real run — the city version already read the base. The Key Places went to S1.3-05, the list of Places to check in person to S1.3-08, and Coverage with freshness by area and kind to S1.4-09, which shows them and comes after verified Dossiers first exist (S1.4-03). Its requirements went to S1.3-04 (`PLC-5`, `PLC-8`, `NFR-21`), S1.3-07 (`PLC-7`, `PLC-8`, `NFR-21`) and S1.4-09 (`PLC-10`, `PLC-14`); none was lost.
- **Was:** —

**Outcome.** Merged into S1.3-04, S1.3-05, S1.3-07, S1.3-08 and S1.4-09; see "Dropped".

**Done when**

- Nothing: the lines of this step are in S1.3-04 and S1.3-07.

- [ ] Nothing to do: see S1.3-04 and S1.3-07.

### S1.3-12 · The country gathered, the first city published — in the local environment

- **Status:** todo
- **Kind:** build
- **Depends on:** S1.3-08, S1.3-07, S1.2-05
- **Requirements:** `PLC-7`, `PLC-8`, `NFR-33`
- **Decisions:** ADR-0030 (points 14, 15), ADR-0031 (point 15), ADR-0010 (point 4)
- **Review:** —
- **Asked:** —
- **Was:** `S1-PLC-19`

**Outcome.** In a home of its own in the local environment, the map and Wikidata are gathered for the whole country, the first city is opened to a Curator, and its city version is published from the base of Places — in place of the seeded one of S1.1-10 — with the Freshness Checks switched on and a backup rehearsed. Everything after this step is built and judged on the real city without leaving the developer's machine.

**Done when**

- The API of the real data's home answers `publishedCityVersion` for the first city with a version published from the base: its manifest names the snapshots of the gathering, not the seed of S1.1-10, and its blobs are in the local buckets; and a Route asked for in the first city through the web build returns options drawn with their walking lines on the map read from the local public bucket.
- A backup taken after the run restores into an empty environment that publishes the same city version identifier.
- The tick's first dispatch of the Freshness Checks is in the ledger of runs.
- The measured sizes stand beside the estimates (71 MB of the base, 36 MB of city files), and the yardsticks of S1.2-05 have been run again on the published version, with their difference from the run on the seeded city recorded.

#### data · Belarus gathered and the first city published

- **Owns:** `apps/api/data/**`
- **Was:** `S1-PLC-19`
- **Needs:** The local environment: the worker and the batch jobs of the image, Postgres, both buckets of the local object store, and the cron container that fires the hourly tick.

**Goal.** In the local environment the map and Wikidata are gathered for the whole country. Minsk is opened to a Curator, its first city version is published from the base, and the Freshness Checks are switched on.

**Tasks**

- [ ] Write the configuration data of the country, its regions and the first city (boundary, margin, time zone, calendar, languages), as data only, completing the file of the first city that S1.1-10 began.
- [ ] Write the country's gathering file for `places-gather` (S1.3-04): its boundary, written once from the extract, and the table of real Wikidata classes to the kinds the base keeps — the fixed town's file under `apps/api/fixtures/small-fixed-city/sources/` shows its shape.
- [ ] Give the real data a home of its own: a compose project with its own name and volumes, apart from the one that tests and the worktrees of other sessions start, so that no branch's unmerged migration and no `down --volumes` reaches it. Document how to start it.
- [ ] Before the run, tell the owner what becomes of the environment the first city lives in now — its Places loaded from the seed of S1.1-10, the Routes of S1.1-10 and S1.1-11, and the Routes saved in S1.2. By default it stays as it is, a working environment, and the home starts empty; whatever the owner wants carried over is moved, its Places' identifiers adopted by the gathering's matching (S1.3-04). Write the answer in `docs/development.md`.
- [ ] Write a backup command for that home — a dump of the database and a copy of both buckets into a folder outside the repository — and a restore that is rehearsed once. It is run before every real run from here on (gathering, Preparation, Narration): until the data is moved to the cloud (`S2.0-05`) this is the only copy.
- [ ] Run `places-gather` for the country and `city-build` for the first city in the local environment.
- [ ] Measure the database size, the run's compute time and the size of the city version, and record them beside the estimates of ADR-0030 and ADR-0010.
- [ ] Run the two yardsticks of S1.2-05 again on the published version and record the difference from the run on the seeded city.
- [ ] Let the map Freshness Check reach the newest extract of the country. It reads the dated extract the gathering file pins (S1.3-07), so a weekly check reads the same file until the file is edited; an optional block in the gathering file with the current extract and its checksum would do it. How the pin moves is the owner's open proposal of S1.1-06: bring it with a recommendation before this task.
- [ ] Switch on the Freshness Checks and confirm the first dispatch by the tick.

**Owner only.** Open the first city's area to a Curator.

### S1.3-99 · Gate: closing S1.3

- **Status:** dropped
- **Kind:** gate
- **Depends on:** S1.3-03, S1.3-04, S1.3-05, S1.3-07, S1.3-08, S1.3-10, S1.3-12
- **Requirements:** —
- **Dropped:** the owner's decision of 14 December 2026 — one gate at the end of S1, `S1.9-99`; the front review of these screens moves there.

**Outcome.** None of its own: S1.3 ends when its last build step is done, and the front review of its screens is part of `S1.9-99`.

**Done when**

- Nothing: what this gate's front review was to look at is listed in `S1.9-99`.

**Tasks**

- [ ] Nothing to do: see `S1.9-99`.

## S1.11 — The show

By the owner's decision of 14 December 2026 (evening), before a show to investors, everything a person sees end to end is built in one step and carried to `main` in one pull request: the real Minsk in one command, photographs, the Place and its Story with a source for every sentence, the voice, the guided Outing, the Party, the Wish and the welcome. What nobody sees — gathering the country, the Curator's queues, budgets, the statement check of ADR-0013 — comes after the show, in the steps of S1.3 to S1.10 that hold it, which stay `todo` and build on what this step leaves. Nothing is dropped and nothing is a mockup: every part runs on real data through the real ports (ADR-0004, ADR-0014), so the work stays after the show.

The parts are built in the order below, each complete and green before the next; where the night ends, the parts not reached stay in the steps that already hold them. The increment has no gate of its own: its screens get one front review inside the step (part 8), and the gate that closes the stage, `S1.9-99`, still reviews them with the rest of S1.

**Outcome.** One command brings up a local environment with the real Minsk published and its central area prepared; a person plans a walk with a Wish, sees Routes whose stops carry photographs, opens a Place with its photos, its Story in Russian or English with a source for every sentence and a voice whose text follows the audio, starts a guided Outing from a saved Route and hears each Story start on arrival; and an Organizer invites friends who answer in a browser without an account, vote on options planned for the whole Party, and turn the chosen one into the Outing.

<!-- generated:increment S1.11 -->
<!-- prettier-ignore-start -->
```mermaid
flowchart LR
  classDef done fill:#d3f9d8,stroke:#2b8a3e,color:#000
  classDef progress fill:#fff3bf,stroke:#e67700,color:#000
  classDef blocked fill:#ffe3e3,stroke:#c92a2a,color:#000
  classDef todo fill:#f1f3f5,stroke:#868e96,color:#000
  classDef outside fill:#ffffff,stroke:#868e96,stroke-dasharray:4 3,color:#000
  S1_11_01["<b>S1.11-01</b><br/>The show: what a person sees, end to end"]:::progress
  S1_1_09(["S1.1-09"]):::outside
  S1_2_04(["S1.2-04"]):::outside
  S1_2_07(["S1.2-07"]):::outside
  S1_3_07(["S1.3-07"]):::outside
  S1_3_10(["S1.3-10"]):::outside
  S1_3_07 --> S1_11_01
  S1_3_10 --> S1_11_01
  S1_2_04 --> S1_11_01
  S1_2_07 --> S1_11_01
  S1_1_09 --> S1_11_01
```
<!-- prettier-ignore-end -->
<!-- /generated -->

### S1.11-01 · The show: what a person sees, end to end

- **Status:** in progress
- **Kind:** build
- **Depends on:** S1.3-07, S1.3-10, S1.2-04, S1.2-07, S1.1-09
- **Needs:** The free tier of an OpenAI-compatible model provider (Groq), its key in `apps/api/.env` and never committed; a free local speech synthesiser behind the speech port; the approved drawings `welcome`, `place`, `story`, `sentence`, `web-story`, `walk`, `quiet`, `are-you-at`, `finish`, `party-create`, `web-invitation`, `preview-invitation`, `party-answer`, `party-options`, `party-vote`, `party-outing` and `understood`.
- **Requirements:** `KNW-4`, `KNW-5`, `KNW-6`, `KNW-8`, `KNW-11`, `KNW-15`, `KNW-16`, `KNW-17`, `KNW-20`, `OUT-1`, `OUT-2`, `OUT-3`, `OUT-4`, `OUT-5`, `OUT-6`, `OUT-7`, `OUT-8`, `OUT-13`, `OUT-18`, `OUT-20`, `PTY-1`, `PTY-2`, `PTY-3`, `PTY-4`, `PTY-5`, `PTY-6`, `PTY-7`, `PTY-8`, `PTY-9`, `PTY-10`, `RTE-1`, `RTE-2`, `RTE-16`
- **Decisions:** ADR-0004 (the model port, its adapters chosen by configuration), ADR-0011 (Wikidata, Wikipedia and Commons as Sources), ADR-0014 (the speech port, the voice chosen by configuration), ADR-0032 (handing a Route to other map applications, kept on every new screen of a Route)
- **Was:** —

**Outcome.** In a compose project of its own, `promenade-show`, one documented command brings up the real Minsk published from its extract, with a demo area of central Minsk whose fifty or so Key Places, chosen by popularity, each have photographs from Wikimedia Commons with their author and licence, a Dossier of sourced facts, a Story in Russian and in English whose every factual sentence cites its facts, and a Narration of each Story in both languages. A person sees the photographs on Route stops, on the Route Page and on the Place screen; reads and hears a Story with its source one tap away from each sentence; walks a saved Route in Guided or Quiet Mode with the Story starting on arrival or by hand; writes a Wish that is understood and can be corrected; and, as an Organizer, invites a Party whose members answer in a browser without an account, vote on options that respect every Dealbreaker, and turn the chosen one into the Outing.

By the owner's decision of 14 December 2026 (evening) this step brings forward, for a show to investors, the parts of `S1.3-12`, `S1.4-01`, `S1.4-03`, `S1.4-09`, `S1.5-01`, `S1.6-02`, `S1.6-04`, `S1.10-01` and `S1.10-04` that a person sees. Those steps stay `todo` and keep everything this step does not build — the country gathered, budgets and the cost ledger, the entailment check of ADR-0013, back-transcription, the Route Pack and the Outing without a network — and each builds on what this step leaves rather than doing it again.

**Tasks**

**Part 1 · Minsk in one command.**

- [x] A documented command brings up `promenade-show` — its own compose project, ports and volumes, never the owner's `promenade` — and publishes the real Minsk with the existing `city-from-extract minsk` and base jobs; no country-wide gathering.
- [x] Choose, as data, a demo area of central Minsk with about fifty Key Places, taken by popularity, and record why it was drawn where it is.

**Part 2 · Photographs.**

- [x] For each Place of the demo area with a Wikidata image (P18), read its file from Wikimedia Commons through the Commons API — a thumbnail, its author and its licence — and keep it in the object store; a file without a licence that allows reuse is not kept.
- [x] Show the photograph on Route stops, on the Route Page and on the Place screen, with author and licence one tap away; a stop with a photograph is never an empty square, and a stop without one shows the sign of its kind.

**Part 3 · Place and Story.**

- [x] An OpenAI-compatible language-model adapter behind the model port of ADR-0004, chosen by configuration together with its model; Groq and a model strong in Russian are the configuration of the show, and the choice and its reason are recorded. The replay adapter stays the default of tests.
- [x] A Dossier of facts per Place of the demo area, from the Wikipedia extracts in Russian and English and the Wikidata claims of the Place, each fact with its source, revision or retrieval date and licence (`KNW-4`, `KNW-5`).
- [x] A Story per Place in Russian and English, written by the model from the Dossier alone: every factual sentence cites the identifiers of its facts, and a sentence without a citation, or citing a fact not in the Dossier, is rejected; too little left and the Story is withheld (`KNW-6`, `KNW-8`). The entailment check of ADR-0013 stays in `S1.4-03`.
- [x] The Place and Story screens in the app and on the web, as the approved `place`, `story`, `sentence` and `web-story` draw them: the photographs, the Story's text, the source of each sentence one tap away, the author and licence of each photo, and the note that the Story was written automatically and is not verified (`KNW-15`, `KNW-16`, `KNW-17`).
- [x] With no model key configured, the Place screen shows the facts and the photographs only, and says nothing is missing.

**Part 4 · Voice.**

- [x] A free local synthesiser behind the speech port of ADR-0014 — Piper for its licence —, its voices chosen by configuration per language; the cloud voice stays a configuration choice.
- [x] Narrations of the Stories of the demo area in Russian and English, kept in the object store, each with the timing of its sentences.
- [x] A player whose text follows the audio, on the Place and Story screens and on the Route Page: play, pause, rewind, speed (`OUT-7`, `OUT-20`).

**Part 5 · The guided Outing.**

- [ ] Start an Outing from a saved Route by an explicit tap: the `walk` screen with the map, the position, the next stop, and the distance and time left (`OUT-1`, `OUT-2`, `OUT-18`).
- [ ] The arrival triggers of the engine of `S1.3-10` start the Story by themselves in Guided Mode and offer it in Quiet Mode (`quiet`); the mode switches at any moment (`OUT-3`, `OUT-6`).
- [ ] The `are-you-at` prompt, by which a stop is confirmed by hand, also indoors; a Visit is recorded without coordinates (`OUT-4`, `OUT-8`).
- [ ] Pause, resume and finish, with the `finish` summary (`OUT-13`). Narrations stream from the server; the offline Route Pack stays in `S1.6-02`.

**Part 6 · The Party.**

- [x] The server's Outings module as `S1.10-01` describes it; a Guest Organizer creates a Party Outing (`party-create`) and gets an Invitation link (`web-invitation`, `preview-invitation`) (`PTY-1`, `PTY-2`, `PTY-6`).
- [x] A Participant answers in a browser without an account (`party-answer`): at most five questions, pre-filled from a Profile, in their own language, with an optional Wish; a Guest's answers are deleted with the Outing (`PTY-3`, `PTY-4`, `PTY-5`).
- [x] Planning for the whole Party: every Dealbreaker is a hard constraint, the least satisfied member is maximised and then the total, each option says what is in it for whom (`party-options`), and when nothing fits the blocking Dealbreaker is named without naming whose (`RTE-16`, `PTY-7`, `PTY-8`, `PTY-9`).
- [x] Votes for and against (`party-vote`); the Organizer chooses, and the chosen Route becomes the Outing (`party-outing`) (`PTY-10`).
- [ ] It works over the local network with `compose.lan.yaml`.

**Part 7 · The Wish.**

- [ ] A free-text Wish in the request; the model interprets it into the closed set of constraints and weights, shown in `understood`, where the person corrects it before the Route is calculated; with no model it falls back to the Profile and says so (`RTE-1`, `RTE-2`).

**Part 8 · Polish.**

- [ ] The `welcome` screens with photographs of Minsk from the demo area.
- [ ] One front review by the `ui-review` skill, one pass per surface — the app, the web, the console —, and the confirmed findings corrected.
- [ ] `docs/demo.md`: the investor script step by step, with the addresses of `promenade-show` and how a phone joins it.
- [ ] Leave `promenade-show` running with everything prepared.

**Stretch, only once every part above is done.**

- [ ] The Catalog of ready walks (`catalog`, `catalog-route`) with five to eight themed Curator Routes of Minsk, the recap after a walk (`recap`), and Google sign-in through the Firebase emulator — or, for each not reached, a line saying which later step holds it.

**Done when**

- From an empty machine state, the documented command brings up `promenade-show` and its API answers `publishedCityVersion` for Minsk; the demo area holds about fifty Key Places (test of the area's data; the command's run recorded in the pull request).
- Every Key Place of the demo area with a Wikidata image has its photograph in the object store with author and licence, and the Route options, the Route Page and the Place screen show it (browser tests; the web walk's pictures).
- Each Place of the demo area has a Dossier whose every fact names its source, and Stories in Russian and English whose every factual sentence cites facts of that Dossier; a Story sentence without a citation is rejected (unit tests; the adapter proven on recordings, the Stories of the show made by a real run of the free tier).
- Each demo Story has a Narration in both languages in the object store, and the player's text follows the audio (tests).
- From a saved Route a person starts the Outing; a simulated arrival starts the Story in Guided Mode and offers it in Quiet Mode; "Are you at …?" confirms a stop by hand; pause and finish lead to the summary (tests; the web walk's pictures).
- On the web build against the compose environment, an Organizer creates a Party, three Participants answer without an account, the options respect every Dealbreaker and say what is in each for whom, the members vote, and the Organizer's choice becomes the Outing (end-to-end test).
- A Wish is understood into constraints the person can correct, and with no model the request falls back to the Profile (tests).
- `pnpm lint`, `pnpm test`, `pnpm test:integration` and the smoke test pass, and the four checks of the pull request are green.

**Owner only.** Walk a demo Route with a phone on the local network; listen to the voices in both languages; read a handful of Stories against their sources.

## S1.4 — Knowledge: what the guide knows

This increment builds Preparation as text, on the base of Places that S1.3 gathered and the first city it published in the local environment. By the owner's decision of 14 December 2026 it is five build steps, whose screens the gate of the stage reviews (`S1.9-99`), in the order in which a person sees something first and the long run comes last: the models, the sources of facts and the photographs, which put the first photographs on the stops of a Route (S1.4-01); a Place taken to a checked Story — the Dossier with its verification queue, Stories with the statement check, theme scores, names and Preparation end to end (S1.4-03); what a person reads — the screens of a Place and of a Story in the app and on the web, the Dossier editor, Preparation control, the dashboards — and the Wish (S1.4-09); Venues and stale Dossiers, which the same decision put into S1.4-03 and which stay a step of their own because together the two would be more than one worker builds and proves at once (S1.4-11); and last, the model and the thresholds chosen and the first city prepared as text (S1.4-06). The session runs the comparison of models, chooses the model, labels the sample of sentence–fact pairs and calibrates the thresholds itself, so the two checks that waited for the owner (S1.4-07, S1.4-08) are `dropped`. Every real run is made on the developer's machine with the free-tier keys present in `apps/api/.env`; where none is, the step closes on the recorded doubles and the real run becomes an "Owner only" line of S1.9-99. Which model does which task is configuration, and the harness that compares two of them stays as a tool for every later change (`NFR-39`). Voice — synthesis, the pronunciation dictionary, Narration — is the increment S1.5: where an old package spanned both, its text part is here and its voice part there.

In every step of this increment, the files of the `knowledge` module are split between parts by folder under `apps/api/src/modules/knowledge/internal/`; `knowledge/index.ts`, `knowledge.api.ts` and the module class belong to no part — a step changes the interface in its "Contract first" and the wiring in its "Integration". New migration files (`<time>_<module>_…sql`) and new recordings (named by the hash of their request) are added beside the module or port they belong to; they are new files that never collide. At the end of the increment, a person asks for a Route in the real city and gets Places chosen by the themes of their Profile and their Wish, each with its photographs and a Story as text whose every factual sentence shows its source.

**Outcome.** For the Places of the first city a Curator sees Dossiers of sourced facts and Stories as text in the console and verifies them; a person reads a Place, its photographs and its Story with the source of every factual sentence, in the app and on the web; and the same request with different Profiles or a different Wish gives visibly different Routes of that city.

<!-- generated:increment S1.4 -->
<!-- prettier-ignore-start -->
```mermaid
flowchart LR
  classDef done fill:#d3f9d8,stroke:#2b8a3e,color:#000
  classDef progress fill:#fff3bf,stroke:#e67700,color:#000
  classDef blocked fill:#ffe3e3,stroke:#c92a2a,color:#000
  classDef todo fill:#f1f3f5,stroke:#868e96,color:#000
  classDef outside fill:#ffffff,stroke:#868e96,stroke-dasharray:4 3,color:#000
  S1_4_01["<b>S1.4-01</b><br/>Models, sources of facts, and photographs"]:::todo
  S1_4_02["<b>S1.4-02</b><br/>Model adapters, sources of facts and photos"]:::outside
  S1_4_03["<b>S1.4-03</b><br/>From a Place to a checked Story"]:::todo
  S1_4_04["<b>S1.4-04</b><br/>Stories in their forms, and the statement check"]:::outside
  S1_4_05["<b>S1.4-05</b><br/>Theme scores, names, and Preparation of a Place end to end"]:::outside
  S1_4_09["<b>S1.4-09</b><br/>What a person reads, and the Wish"]:::todo
  S1_4_10["<b>S1.4-10</b><br/>The Wish"]:::outside
  S1_4_11["<b>S1.4-11</b><br/>Venues, and stale Dossiers"]:::todo
  S1_4_06["<b>S1.4-06</b><br/>The model and thresholds chosen, and the first city prepared as text"]:::todo
  S1_4_07(["<b>S1.4-07</b><br/>check: comparison of language models on ten Places"]):::outside
  S1_4_08(["<b>S1.4-08</b><br/>check: the labelled sample of sentence–fact pairs"]):::outside
  S1_4_12["<b>S1.4-12</b><br/>The chosen model and thresholds applied"]:::outside
  S1_4_13["<b>S1.4-13</b><br/>The first city prepared as text"]:::outside
  S1_4_99{{"<b>S1.4-99</b><br/>Gate: closing S1.4"}}:::outside
  S0_1_99(["S0.1-99"]):::outside
  S1_0_03(["S1.0-03"]):::outside
  S1_0_06(["S1.0-06"]):::outside
  S1_0_07(["S1.0-07"]):::outside
  S1_0_08(["S1.0-08"]):::outside
  S1_1_07(["S1.1-07"]):::outside
  S1_1_09(["S1.1-09"]):::outside
  S1_2_02(["S1.2-02"]):::outside
  S1_2_04(["S1.2-04"]):::outside
  S1_3_03(["S1.3-03"]):::outside
  S1_3_04(["S1.3-04"]):::outside
  S1_3_05(["S1.3-05"]):::outside
  S1_3_07(["S1.3-07"]):::outside
  S1_3_08(["S1.3-08"]):::outside
  S1_3_12(["S1.3-12"]):::outside
  S1_3_12 --> S1_4_01
  S1_3_03 --> S1_4_01
  S1_3_05 --> S1_4_01
  S1_3_07 --> S1_4_01
  S1_3_08 --> S1_4_01
  S1_2_02 --> S1_4_01
  S1_2_04 --> S1_4_01
  S1_1_09 --> S1_4_01
  S1_0_06 --> S1_4_01
  S1_4_01 --> S1_4_02
  S1_4_01 --> S1_4_03
  S1_3_04 --> S1_4_03
  S1_3_05 --> S1_4_03
  S1_3_07 --> S1_4_03
  S0_1_99 --> S1_4_03
  S1_0_07 --> S1_4_03
  S1_4_03 --> S1_4_04
  S1_4_03 --> S1_4_05
  S1_4_03 --> S1_4_09
  S1_4_01 --> S1_4_09
  S1_3_04 --> S1_4_09
  S1_3_05 --> S1_4_09
  S1_3_07 --> S1_4_09
  S1_2_02 --> S1_4_09
  S1_2_04 --> S1_4_09
  S1_1_07 --> S1_4_09
  S1_1_09 --> S1_4_09
  S1_0_03 --> S1_4_09
  S1_0_08 --> S1_4_09
  S0_1_99 --> S1_4_09
  S1_0_07 --> S1_4_09
  S1_4_09 --> S1_4_10
  S1_4_03 --> S1_4_11
  S1_3_04 --> S1_4_11
  S1_3_05 --> S1_4_11
  S1_3_07 --> S1_4_11
  S1_3_08 --> S1_4_11
  S0_1_99 --> S1_4_11
  S1_0_07 --> S1_4_11
  S1_4_01 --> S1_4_06
  S1_4_03 --> S1_4_06
  S1_4_09 --> S1_4_06
  S1_4_11 --> S1_4_06
  S1_3_12 --> S1_4_06
  S1_4_06 --> S1_4_07
  S1_4_06 --> S1_4_08
  S1_4_06 --> S1_4_12
  S1_4_06 --> S1_4_13
  S1_4_01 --> S1_4_99
  S1_4_03 --> S1_4_99
  S1_4_09 --> S1_4_99
  S1_4_11 --> S1_4_99
  S1_4_06 --> S1_4_99
```
<!-- prettier-ignore-end -->
<!-- /generated -->

### S1.4-01 · Models, sources of facts, and photographs

- **Status:** todo
- **Kind:** build
- **Depends on:** S1.3-12, S1.3-03, S1.3-05, S1.3-07, S1.3-08, S1.2-02, S1.2-04, S1.1-09, S1.0-06
- **Requirements:** `KNW-4`, `KNW-17`, `KNW-19`, `KNW-20`, `ENT-1`, `ENT-2`, `ENT-3`, `ENT-4`, `NFR-19`, `NFR-22`, `NFR-23`, `NFR-39`
- **Decisions:** ADR-0012 (points 5, 6, 11), ADR-0024 (rules 6, 7), ADR-0004 (points 1, 2, 5, 6, 7, 9–12), ADR-0014 (points 7, 8), ADR-0022 (points 1–4, 7), ADR-0027 (points 6, 12), ADR-0011 (points 3, 4, 5, 9, 11), ADR-0030 (points 5, 9, 16), ADR-0031 (point 15), ADR-0010 (points 3, 5)
- **Was:** `S1-KNW-02`, `S1-ACC-08`, `S1-KNW-03`, `S1-KNW-05`, `S1-KNW-15`, `S1-PLC-05` (part); on 14 December 2026 it took the whole of the step S1.4-02

**Outcome.** Every paid call through a model or speech port is metered and stops at its budget, and one function answers whether a person may use a gated capability, with open access on; the language-model port has cloud adapters and a recorder, and the model of every task is a row of configuration; the "collect" step of Preparation stores a Place's sources with revision and licence, the state heritage bank among them; and the Places of the fixed town have photographs with author and licence, shown on every stop of a Route in the app and on the Route Page — a stop is never an empty grey square.

By the owner's decision of 14 December 2026 this step holds what were two: the cost ledger with Plans and open access (its own), and the model adapters, the sources of facts and the photos (S1.4-02). The ledger comes first inside it, because the configuration of models is a table of the ledger and every adapter is metered; the photographs come last, because they are what a person sees.

**Contract first.** The interface of the ledger in `modules/costs/costs.api.ts` (meter a call, check a budget, read cost per Place and per component, the state of every budget) and of `entitlements` in `entitlements.api.ts` (`may`, `limit`); the shapes of the console's endpoints for budgets, Plans and open access in `packages/contracts`. The metering decorator lives in `ports/metering/` and writes through an interface that the `costs` module implements, so that `ports/` imports no module. The `knowledge` module's skeleton and schema, if S1.3 did not leave one; its interface for collected sources and for photos with attribution in `knowledge.api.ts`; the shape of a photo with author, licence and source page in `packages/contracts`, as the Route Page of S1.2-04 and the screens that show a Place read it. The configuration of models and voices — which adapter, host, model and parameters serve each task — is rows of a table of the cost ledger, read through one function; this step fixes that function's signature and the rows it expects.

**Integration.** Import both modules in `app.module.ts`; wrap the replay adapters of the three ports in the metering decorator in the local environment; wire the sources and photos into the `knowledge` module; make the Route Page and every screen that shows a Place — the stops of the Routes offered, of a saved Route and of its editing, in the app and on the web — read the photos of the fixed town through the read path of S1.2-04 instead of its fixture photo; run the suites together.

**Done when**

- In the local environment a replayed call through the language-model port writes one ledger row, and with open access switched off through the console's endpoint, the entitlement check for Preparation beyond the free quota answers no for a Free person (integration test across both modules).
- The Route Page (S1.2-04) and every screen that shows a Place show the real photos of the fixed town with author and licence (end-to-end test on the web build against the compose environment).
- In the app and on the web, every stop of a Route shows its photograph with author and licence as the approved `route` and `place` draw it, and a stop without a photograph shows the sign of its category on its colour, never an empty grey square (component tests, and the end-to-end test above).

#### api · Cost ledger and monthly budgets

- **Owns:** `apps/api/src/modules/costs/**`, `apps/api/src/ports/metering/**`
- **Was:** `S1-KNW-02`
- **Needs:** The notification outbox for the "budget exceeded" alert; the Administrator role for changing a budget.

**Goal.** Every paid call through a model or speech port is metered into a cost ledger: provider, model, task, Place, tokens, characters or audio seconds. A monthly budget per provider and quantity is a hard stop.

**Tasks**

- [ ] Add the ledger and budget tables. Keep them with the ports rather than inside `knowledge`, so that Wish interpretation by the planning track is metered by the same ledger.
- [ ] Add beside them the configuration of models and voices as a table: per task, the adapter, the host, the model or the voice and its parameters, and the name of the secret that holds its key. Seed it from a file of defaults; read it through one function; change it through an endpoint of the Administrator that writes the audit log, taking effect without a build or a release (`NFR-39`). The console screen for it comes with Administration (S2.0-16).
- [ ] Wrap each port in a metering decorator that writes one row per call with the task and, when given, the Place.
- [ ] Check the budget before a call. A step that would exceed it is not started, and the workflow waits for the next period or a raised budget.
- [ ] Raise one alert through the outbox when a budget is reached.
- [ ] Add the budget per Place that an Administrator sets (`NFR-22`): after each Preparation compare the cost of the Place with it, and raise one alert through the outbox when it is exceeded.
- [ ] Record the other components of `KNW-19`: source requests ("search") per Place, and Curator review time per Place from console actions.
- [ ] Expose cost per Place and per component, and the state of every budget.

**Lane done when**

- With a budget set below one call's cost, the step is not started, the workflow waits, and one alert is emitted; raising the budget lets it resume.
- The cost of a replayed Preparation of a fixture Place is reported per component.

#### api · Plans and entitlements with open access

- **Owns:** `apps/api/src/modules/entitlements/**`, `tools/architecture-tests/src/plan-names.test.ts`, `tools/architecture-tests/fixtures/plan-names/**`
- **Was:** `S1-ACC-08`
- **Needs:** Each gated feature calls the single entitlement function: Narration beyond the free number of Places, Route Packs, Preparation beyond the free quota (ask the guide arrives in S3).

**Goal.** An `entitlements` module answers "may this person do this?" through one function, Plans are configuration an Administrator edits in the console, open access grants everyone the Plus set and is on, and no feature code mentions a Plan by name.

**Tasks**

- [ ] Create the `entitlements` module and schema: capabilities and limits by stable code; Plans as named sets (Free, Plus) of capabilities and limits; the open-access setting; grants with person, Plan, start, end and source (Pass, subscription, access code, Organizer's cover, Administrator) — all sources modelled now.
- [ ] Write the function `may(person, capability)` and `limit(person, capability)`, resolving open access, active grants and the default Plan; time is passed in, never read inside.
- [ ] Add a lint rule or architecture test that fails when code outside the `entitlements` module names a Plan (by its code or display name).
- [ ] Expose the endpoints that the console's Administration (S2.0-16) uses for Plans and open access; every change is audited (S1.3-05) and takes effect without a release.
- [ ] Seed Free and Plus per §8 with open access on.
- [ ] Tests: with open access on everyone may every gated capability; with it off a Free person may not and a person with an active grant may; a grant stops at its end.

**Lane done when**

- The tests above pass and the Plan-name check fails on a deliberate violation (architecture test).
- An Administrator changes what Free grants through the console's endpoint and the next request sees it, with an audit entry (integration test).

#### api · Language-model cloud adapters and recordings

- **Owns:** `apps/api/src/ports/language-model/**`, `apps/api/src/ports/model-ports.module.ts`
- **Was:** `S1-KNW-03`
- **Needs:** The owner's keys as local configuration that is never committed (the local bundles of S2.0-08 will hold them, and the cloud's secrets from S2.0-01). For the Vertex AI adapter: a Google Cloud project with Vertex AI enabled, which the owner creates here — S2.0-01 later builds the environment in the same project — and, on the developer's machine, the owner's own application-default credentials in place of the service identity the cloud will use. No recording run needs it: the adapter is built and tested on recordings.

**Goal.** The `LanguageModel` port has a Vertex AI adapter and an OpenAI-compatible adapter (Groq first). Configuration maps each task to a model, and a recorder mode writes recordings in the replay format.

**Tasks**

- [ ] Write the Vertex AI adapter with JSON-schema output, reporting model, version and usage.
- [ ] Write the OpenAI-compatible adapter with a configurable address and key, strict JSON-schema output, and "retry after" obeyed.
- [ ] Map each task to an adapter and model in configuration, including a judge of a different family from the generator.
- [ ] Read the model of every task — extraction, generation, the judge, scoring, naming, the Wish — from the configuration table of S1.4-01 at each call: the adapter, the address of its host, the model and its parameters. Changing a task's model is a change of a row, with no change of code, no build and no release. Any host that speaks the OpenAI protocol is one more row: Groq, OpenRouter, another (`NFR-39`). A key is never in the table: a row names the secret that holds it.
- [ ] Add a recorder mode that calls a cloud adapter and writes `recordings/language-model/<key>.json` in the documented format. It refuses to record a request containing anything that looks like a key, an identifier of a person or a precise location.
- [ ] Add a test double with failure, timeout and slow-answer modes, and the degraded behaviour: steps wait and resume.
- [ ] Test the adapters against recorded HTTP exchanges, so that no test calls a provider.

**Lane done when**

- With the process running, changing the row of a task makes its next call answer from the second host's recordings (integration test with two recorded hosts, no restart), and the artefact it produces names the model and the host that made it.
- The fault-injection suite of ADR-0027 point 6 passes for the language-model port.
- Switching a task from one adapter to the other is a configuration change, with a test that runs the same task through both on recordings.
- A test proves that the recorder refuses a request carrying an e-mail address or coordinates.

**Owner only.** Create the Groq account, enable Vertex AI, and store the keys in `apps/api/.env`. It blocks nothing: the adapters are built and tested on recordings, and a real recording run uses whatever free-tier key is present there.

#### api · Sources of facts, then photos

- **Owns:** `apps/api/src/modules/knowledge/internal/sources/**`, `apps/api/src/modules/knowledge/internal/photos/**`
- **Was:** `S1-KNW-05`, `S1-KNW-15`
- **Needs:** The `ObjectStore` port (public bucket).

**Goal.** The "collect" step of Preparation reads the records the base of Places holds for a Place. It fetches only what is missing (Wikipedia articles in Belarusian, Russian and English, and heritage bank records) and stores each source with its revision or retrieval date and licence. A Place can have photos from Wikimedia Commons, copied content-addressed into the public bucket at fixed sizes, each with author, licence and source page.

**Tasks**

- [ ] Add the knowledge module's source table: kind, address, language, revision identifier, retrieval date, licence, and content hash.
- [ ] Read the Place's gathered records through `places/index.ts`.
- [ ] Fetch missing article revisions through the Sources' official interfaces, with the shared client's identification and limits, caching by revision.
- [ ] Strip article markup into plain text with section boundaries for extraction.
- [ ] Add test doubles serving recorded articles in all three languages, including a Belarusian-only Place.
- [ ] Write the heritage bank connector on the connector framework of S1.3-03 (moved from S1.3-03 on 13 December 2026): the dating and description of listed objects, each as a citable record with its Source and the licence "terms not stated"; mark the description "material for facts, not published as text". Give it a test double with recorded answers, plus failure, timeout and slow-answer modes, and add its quarterly row to the table of Freshness Checks of S1.3-07.
- [ ] Fetch Commons file metadata (author, licence, page) for the Place's linked image, and refuse files without a licence that allows reuse.
- [ ] Resize to fixed sizes and store under content hashes.
- [ ] Expose photos with attribution through `knowledge/index.ts`.
- [ ] Show each photograph with its author and licence where it stands, on every screen of the app and the web that shows a Place, as the approved `route` and `place` draw it; a Place with no photograph shows the sign of its category on its colour, never an empty grey square (`KNW-17`, `NFR-19`).

**Lane done when**

- Collecting for a fixture Place stores every source with revision, date and licence, and a repeated collect fetches nothing new.
- With the Source double failing, the step waits and resumes, and nothing already stored changes.
- Every stored photo of the fixed town has author, licence and source, and a fixture file with an unknown licence is refused.
- The heritage bank connector, run against its double, writes a ledger line and source records with their Source, date and licence; with the double failing, it changes nothing (`NFR-11`).

**Owner only.** Accept that the heritage bank is read while its terms are unknown; this is already recorded as a limitation in ADR-0011 and needs no new decision unless the owner wants to revisit it.

### S1.4-02 · Model adapters, sources of facts and photos

- **Status:** dropped
- **Kind:** build
- **Depends on:** S1.4-01
- **Requirements:** —
- **Decisions:** ADR-0004 (points 1, 2, 5, 6, 9–12), ADR-0027 (points 6, 12), ADR-0011 (points 3, 4, 5, 9, 11), ADR-0012 (point 11), ADR-0030 (points 5, 9, 16), ADR-0031 (point 15), ADR-0010 (points 3, 5)
- **Dropped:** merged on 14 December 2026, by the owner's decision that the rest of stage S1 becomes fewer steps, merged by outcome, with what a person sees first. Its outcome, contract, "Done when", both parts and their "Owner only" went whole to S1.4-01, with its requirements (`NFR-23`, `KNW-4`, `KNW-17`, `KNW-20`, `NFR-19`, `NFR-39`); none was lost.
- **Was:** —

**Outcome.** Merged into S1.4-01; see "Dropped".

**Done when**

- Nothing: the lines of this step are in S1.4-01.

- [ ] Nothing to do: see S1.4-01.

### S1.4-03 · From a Place to a checked Story

- **Status:** todo
- **Kind:** build
- **Depends on:** S1.4-01, S1.3-04, S1.3-05, S1.3-07, S0.1-99, S1.0-07
- **Requirements:** `KNW-1`, `KNW-2`, `KNW-3`, `KNW-4`, `KNW-5`, `KNW-6`, `KNW-7`, `KNW-8`, `KNW-9`, `KNW-10`, `KNW-14`, `KNW-16`, `KNW-20`, `CUR-1`, `PLC-10`, `NFR-18`, `NFR-23`, `NFR-26`
- **Decisions:** ADR-0012 (points 1, 2, 7, 9, 11, 12), ADR-0004 (points 4, 5, 9), ADR-0013 (points 1–7), ADR-0015 (points 1, 2, 6, 7), ADR-0016 (point 1), ADR-0027 (points 7, 12), ADR-0030 (points 17, 19), specification §3.3 and the edge cases of §4.4
- **Was:** `S1-KNW-06`, `S1-CUR-07`, `S1-KNW-08`, `S1-KNW-09`, `S1-KNW-07`, `S1-KNW-12`; on 14 December 2026 it took the whole of the steps S1.4-04 and S1.4-05

**Outcome.** One durable workflow per Place and Dossier version takes a Place to a checked Story — collect, extract, score, name, generate, check. It extracts a draft Dossier of sourced atomic facts, which a Curator finds in the console's verification queue with Key Places first; from the Dossier alone it generates, per language, a Place Story, "More" blocks and bridge fragments as labelled sentences, and every factual sentence is checked against its cited facts before the Story is available; and the next city version carries the model's theme scores, so the planner chooses Places by interest from them. The knowledge module answers the share of Key Places whose Dossier is verified, which Coverage reads (S1.4-09).

By the owner's decision of 14 December 2026 this step holds what were three, built in this order inside it: the Dossier and its verification queue (its own), Stories in their forms with the statement check (S1.4-04), and theme scores, names and Preparation of a Place end to end (S1.4-05). The same decision put Venues and stale Dossiers here too; they stay the step S1.4-11, because with them this step would hold some forty tasks, more than one worker builds and proves at once.

**Contract first.** In `knowledge.api.ts`: the Dossier with its version and state, and the list of draft Dossiers with what the queue orders by (Place, area, kind, Key Place, expected popularity, sensitivity); the share of Key Places (S1.3-05) with a verified Dossier, which Coverage reads in S1.4-09; the sentence of a Story (text, label factual or non-factual, cited fact identifiers, the hook marked) and the Story's state and reason when withheld; the signature of each Preparation step as the workflow calls it — collect, extract, score, name, generate, check — and the workflow identifier "Place plus Dossier version". The statement-verifier port's signature (a sentence and its cited facts in; a verdict, a score and which step decided out), and a shared fixture of recorded sentences — supported, contradicted, a smuggled date in a non-factual sentence; the check removes sentences and withholds Stories through the stories interface, not through its tables. In the places module's interface (S1.3-04, S1.3-07), how a city version reads model scores with their model version and how a generated name is received. In `packages/contracts`: the console's endpoint of the queue, with the reason for each Place's rank.

**Integration.** Wire the Dossier and the queue into the module; chain extraction, generation and the check for the fixture Places on replay; compose the scoring and naming steps into the workflow; run the Preparation suite on the whole chain, and build a city version of the fixed town from the result.

**Done when**

- On the fixed town, replayed extraction fills the console's verification queue with draft Dossiers in the configured order, and the knowledge module answers the share of Key Places with a verified Dossier (integration test through the console API).
- On replay for the fixed town's fixture Places, generated Stories go through the statement check, and every Story left available in either language has each factual sentence citing a fact of its own Dossier that the check accepted (integration test).
- A replayed Preparation of the fixed town started for the city runs every step for each Place, the next city version carries the model scores, and the same request with two Profiles that like different themes returns different Routes (end-to-end test against the compose environment).

#### api · Dossier of atomic facts

- **Owns:** `apps/api/src/modules/knowledge/internal/dossier/**`, `apps/api/src/modules/knowledge/internal/extraction/**`
- **Was:** `S1-KNW-06`

**Goal.** A Dossier per Place holds atomic facts. Each fact has one or more confirming sources, theme tags and a sensitivity flag, with contradictions noted. The Dossier is draft when compiled and verified only through a Curator.

**Tasks**

- [ ] Add the Dossier, fact and fact–source tables. A Dossier has a version and a state (draft or verified), and a Place carries a sensitivity flag with its category.
- [ ] Write the extraction step: the language model reads source text in any of the three languages and returns facts as JSON, each citing the source passage. The model and version are recorded.
- [ ] Admit a fact only if a cited source confirms it. When sources contradict each other, admit the fact with the contradiction noted, or drop it.
- [ ] Flag facts and the Place as sensitive by category (war, repression, contested twentieth-century history, religion, living persons), from the model's labels and the Place's tags.
- [ ] Never change a verified Dossier in a workflow: a re-preparation produces a proposal for the Curator's queue.
- [ ] Expose the Dossier, its state and Coverage inputs through `knowledge/index.ts`.
- [ ] Implement, in the knowledge module's interface, the share of Key Places with a verified Dossier, which Coverage computes and shows in S1.4-09.
- [ ] Implement, in the same interface, re-linking the Dossier of a moved Place to the new Place, which the Curator operations of S1.3-05 call and which did nothing until now.

**Lane done when**

- On replayed extraction for fixture Places, every stored fact has at least one source with revision, date and licence, and a fact without a source is rejected.
- A test shows that a workflow run on a verified Dossier changes no fact and creates one proposal.
- A Belarusian-only fixture Place gets facts usable for Russian and English Stories.

#### console · Verification queue

- **Owns:** `apps/console/src/screens/verification-queue/**`, `apps/api/src/modules/knowledge/internal/verification-queue/**`
- **Was:** `S1-CUR-07`

**Goal.** Draft Dossiers of opened areas wait in a queue ordered by expected popularity and sensitivity, with Key Places first; the ordering by open Corrections joins in S2.0-14.

**Tasks**

- [ ] Add the ordering as configuration over Key Place, popularity and sensitivity.
- [ ] Add the queue view with filters by area, kind and sensitivity, and the reason for each Place's rank.

**Lane done when**

- On the fixed town, the queue order matches the configured rule, and a sensitive Key Place comes first.

#### api · Stories in their forms

- **Owns:** `apps/api/src/modules/knowledge/internal/stories/**`
- **Was:** `S1-KNW-08`

**Goal.** From the Dossier alone, Preparation generates per output language a Place Story, thematic "More" blocks and bridge fragments. Each is a list of sentences labelled factual or non-factual, and factual ones cite fact identifiers. A Place without confirmed facts gets nothing.

**Tasks**

- [ ] Add the Story table: form, Place, language, sentences with labels and fact identifiers, theme tags of "More" blocks, the model and version, and the state (not verified or verified).
- [ ] Write the generation step for the Place Story with a hook first. Check its length automatically against the target (about 90 seconds, 250–300 words) and retry or withhold when outside it.
- [ ] Generate "More" blocks tagged with themes from the fixed list.
- [ ] Generate bridge fragments (the spoken name and a one- or two-sentence teaser). A sensitive Place whose Dossier is not verified gets a name-only fragment.
- [ ] Generate nothing for a Place without confirmed facts, and record why.
- [ ] Mark a Story that changed after its Dossier was verified as not verified, except for changes caused by the Curator's own edit.

**Lane done when**

- On replay, every factual sentence of every generated Story cites at least one fact of its own Dossier, and a Place without facts has no Story in either language.
- The length check rejects a recorded Story outside the target.
- A sensitive unverified fixture Place has no teaser.

#### api · Statement check

- **Owns:** `apps/api/src/ports/statement-verifier/**`, `apps/api/src/modules/knowledge/internal/statement-check/**`
- **Was:** `S1-KNW-09`

**Goal.** Behind a verifier port, each factual sentence is checked against its cited facts. A multilingual entailment model runs under ONNX in the worker, and sentences between two thresholds go to a judge of another model family. Failed sentences are removed, a Story with too little left is withheld, and non-factual sentences are spot-checked.

**Tasks**

- [ ] Define the statement-verifier port, and write its entailment-then-judge implementation.
- [ ] Run the multilingual entailment model under ONNX Runtime for Node in the worker. Pin the model file by hash, and load it from the image or from the private bucket.
- [ ] Make both thresholds and the minimum Story length configuration, with provisional values until S1.4-06 calibrates them.
- [ ] Route sentences between the thresholds to the judge task through the `LanguageModel` port, with the sentence and cited facts only.
- [ ] Remove failed sentences. Withhold a Story that falls below the minimum or loses its hook, and record the reason.
- [ ] Spot-check non-factual sentences for numbers, dates and names with the entailment model.
- [ ] Compute the automatic measure of `NFR-18` (the share of factual statements with a Dossier fact) per Story and over a set.

**Lane done when**

- On recorded sentences, a smuggled date in a "non-factual" sentence is caught, a contradicted sentence is removed, and a Story reduced below the minimum is withheld.
- The automatic `NFR-18` measure is reported for a replayed set.
- The judge runs on a model family different from the generator's, by configuration, and a test fails if they are the same.

**Room to improve.** Cache entailment results by sentence and fact hash, so that regenerated Stories recheck only new sentences.

#### api · Theme scores, popularity and proposed names

- **Owns:** `apps/api/src/modules/knowledge/internal/scoring/**`, `apps/api/src/modules/knowledge/internal/naming/**`, `apps/api/src/modules/places/internal/city-version/**`
- **Was:** `S1-KNW-07`
- **Needs:** The fixed list of themes shared with the Profile.

**Goal.** Preparation scores a Place on every theme from its Dossier and proposes its name in each output language that no Source supplies. The scores reach the next city version, and the names reach the base as generated names.

**Tasks**

- [ ] Write the scoring step: integer scores per theme with the model version, adjustable later by a Curator.
- [ ] Make the city version read model scores where they exist, replacing the fallback score in the next version.
- [ ] Write the name-proposal step for output languages with no Source name, sent to the places module as a generated name.

**Lane done when**

- After a replayed Preparation of a fixture Place, the next city version carries its model scores with the model version, and its English name is marked generated.

#### api · Preparation of a Place, end to end

- **Owns:** `apps/api/src/modules/knowledge/internal/preparation/**`
- **Was:** `S1-KNW-12`
- **Needs:** The entitlement check for "Preparation beyond the free quota" exists as an interface (open access on).

**Goal.** One durable workflow per Place and Dossier version chains collect, extract, score, name, generate and check; synthesise and transcribe join it in S1.5-01. It can be started for a city, an area or a list of Places, shows progress and failures, and resumes after a failure.

**Tasks**

- [ ] Compose the workflow from the steps, with the identifier "Place plus Dossier version".
- [ ] Add start for a city, an area or a list of Places, skipping Places whose result is current.
- [ ] Expose progress, failures and the last step reached per Place from workflow state.
- [ ] Isolate failure: one Place failing leaves the others running and existing data intact.
- [ ] Queue a Correction that arrives during re-preparation against the new version.

**Lane done when**

- The Preparation suite of ADR-0027 point 7 passes on the real workflow with replayed ports: ten concurrent starts yield exactly one Dossier and one set of Stories, and killing the worker at each step and restarting it finishes without duplicates or corruption.
- A batch of the fixed town's Places where one Place's double fails completes for the rest.

### S1.4-04 · Stories in their forms, and the statement check

- **Status:** dropped
- **Kind:** build
- **Depends on:** S1.4-03
- **Requirements:** —
- **Decisions:** ADR-0013 (points 1–7), ADR-0016 (point 1), ADR-0015 (point 6), ADR-0004 (points 5, 9), ADR-0027 (point 12)
- **Dropped:** merged on 14 December 2026, by the owner's decision that the rest of stage S1 becomes fewer steps, merged by outcome, with what a person sees first. Its outcome, contract, "Done when" and both parts went whole to S1.4-03, with its requirements (`KNW-6`, `KNW-7`, `KNW-8`, `KNW-9`, `KNW-10`, `KNW-16`, `KNW-20`, `NFR-18`, `NFR-23`); none was lost.
- **Was:** —

**Outcome.** Merged into S1.4-03; see "Dropped".

**Done when**

- Nothing: the lines of this step are in S1.4-03.

- [ ] Nothing to do: see S1.4-03.

### S1.4-05 · Theme scores, names, and Preparation of a Place end to end

- **Status:** dropped
- **Kind:** build
- **Depends on:** S1.4-03
- **Requirements:** —
- **Decisions:** ADR-0015 (points 1, 2), ADR-0012 (points 1, 2, 7, 9, 11, 12), ADR-0030 (point 19), ADR-0027 (point 7)
- **Dropped:** merged on 14 December 2026, by the owner's decision that the rest of stage S1 becomes fewer steps, merged by outcome, with what a person sees first. Its outcome, contract, "Done when" and both parts went whole to S1.4-03, with its requirements (`KNW-1`, `KNW-2`, `KNW-3`, `KNW-20`, `NFR-26`); none was lost.
- **Was:** —

**Outcome.** Merged into S1.4-03; see "Dropped".

**Done when**

- Nothing: the lines of this step are in S1.4-03.

- [ ] Nothing to do: see S1.4-03.

### S1.4-09 · What a person reads, and the Wish

- **Status:** todo
- **Kind:** build
- **Depends on:** S1.4-03, S1.4-01, S1.3-04, S1.3-05, S1.3-07, S1.2-02, S1.2-04, S1.1-07, S1.1-09, S1.0-03, S1.0-08, S0.1-99, S1.0-07
- **Requirements:** `KNW-6`, `KNW-8`, `KNW-10`, `KNW-14`, `KNW-15`, `KNW-16`, `KNW-17`, `NFR-19`, `NFR-20`, `NFR-27`, `CUR-2`, `CUR-4`, `CUR-8`, `PLC-10`, `PLC-14`, `NFR-22`, `RTE-2`, `PRF-6`, `NFR-36`, `NFR-11`
- **Decisions:** ADR-0013 (point 1), ADR-0016 (point 1), ADR-0025, ADR-0012 (points 7, 9), ADR-0015 (points 1, 3), ADR-0030 (points 11, 15, 20), ADR-0031 (point 21), ADR-0024 (rule 7), ADR-0004 (points 3, 9–12), ADR-0028 (point 3), ADR-0027 (points 6, 12, 13), ADR-0006 (point 11), ADR-0007 (points 1, 2, 6), ADR-0011 (points 3, 4), specification §4.4 rules
- **Was:** `S1-KNW-16`, `S1-CUR-08`, `S1-CUR-11`, `S1-CUR-12`, `S1-PLC-17` (part), `S1-RTE-10`, `S1-RTE-14`; on 14 December 2026 it took the whole of the step S1.4-10, and gained the screens of a Place and of a Story

**Outcome.** A person reads a Place in the app and on the public web as the approved drawings show it: its photographs with author and licence, why it is here, and its Story as text — every factual sentence with its source one tap away, the "More" blocks, the mark "generated automatically" with "verified by a Curator" or "not verified" — and, for a sensitive Place whose Dossier is not verified, no Story and the reason in words. A person writes a Wish with a Route request on the app or the web, sees "how I understood your request", corrects it, and gets Routes built from the corrected interpretation; with no model reachable, the Routes are built from the Profile alone. In the console a Curator starts and follows Preparation, edits and verifies a Dossier, and reads Coverage, freshness and cost per Place.

By the owner's decision of 14 December 2026 this step holds what were two — what clients read of a Story, with the console's Dossier editor, Preparation control and dashboards (its own), and the Wish (S1.4-10) — and adds what no step built before: the screens of a Place and of a Story in the app and on the public web, built by their approved images under `design/approved/` (`place`, `story`, `sentence`, `web-story`; see `design/approved/README.md`). It stands before the long run of S1.4-06, so that what a person reads is built first. Narration and its player join these screens in S1.5-01; the Outing's own states of a Story, in S1.6-04.

**Contract first.** The read contract in `packages/contracts`: sentences, the facts and sources behind each, labels and photos; Narration blob hashes and timings join it in S1.5-01. The console's endpoints of the three console parts in `packages/contracts`; in `knowledge.api.ts`, editing facts, theme scores and proposed names, regenerating Stories, marking a Dossier verified, starting, following and resuming Preparation, and opening an area to a Curator; in `places/index.ts`, Coverage and freshness by area and kind. The closed interpretation schema of a Wish in `contracts`: theme weight changes, Dealbreaker-like exclusions for this request only, inside allowed, kinds asked for (memorial plaques included), a requested Break, and "not understood" parts; the shape of `POST /api/routes/wish-interpretations` and the field of the Route request that carries the corrected interpretation; one recorded interpretation, and one "not understood", that the client's tests replay. The texts of the screens of a Place, a Story and a sentence's source in `packages/i18n` in both languages.

**Integration.** Wire the read side and the console's endpoints into the modules; walk the scenario below end to end; show the read side in the app and the web wherever they show a Place — the stops of a Route open the screen of a Place, and the screen of a Place opens its Story. Connect the request screen of S1.1-09 to the endpoint of the Wish and the corrected interpretation to the Route request, and run the end-to-end tests.

**Done when**

- On the fixed town in the local environment, a Curator starts Preparation from the console on replay, verifies the Dossier of the sensitive fixture Place in the Dossier editor, and the read side then returns its Stories, while the dashboards show the cost of every prepared Place (end-to-end test through the console API).
- On the web build and in the Android emulator, a request with a Wish goes from form to saved option against the compose environment (end-to-end test with the replayed model).
- In the app (the web build, and the Android build in the emulator) and on the public web, the screen of a Place of the fixed town and its Story match their approved images in every state that needs no audio — `place` (`usual`, `unknown`, `replace`, `closed`), `story` (`usual`, `full`, `more`, `unverified`), `sentence` (`usual`, `offline`) and `web-story` (`usual`): the Story's text, every factual sentence leading in one tap to its fact and source — the work or article, its revision or retrieval date and its licence —, the "More" blocks, the photographs with author and licence, and the marks of automatic origin and verification (component tests per state, and an end-to-end test on the web build against the compose environment).
- A Place without confirmed facts, and a sensitive Place whose Dossier is not verified, show no Story in either language and say why in words, in the app and on the web (component tests).
- The automated WCAG 2.2 AA check passes on the web's pages of a Place and of a Story, and in the app every Story's text is read by a screen reader (tests).

#### api · Story read side for clients

- **Owns:** `apps/api/src/modules/knowledge/internal/read-side/**`
- **Was:** `S1-KNW-16`
- **Needs:** The error envelope and API versioning; the Route Pack and Route Page tracks consume this read side.

**Goal.** The knowledge module offers what clients show of a Place: Story text per sentence with its sources one tap away, the "generated automatically" mark with "verified by a Curator" or "not verified", and photos; Narration references with timings join in S1.5-01. It holds nothing for a sensitive Place whose Dossier is not verified.

**Tasks**

- [ ] Withhold every Story form of a sensitive Place until its Dossier is verified, in both languages.
- [ ] Exclude withheld Stories and Places without facts, with the reason available to the console.

**Lane done when**

- A sensitive, unverified fixture Place appears with no Story in both languages, and gets its Stories after verification (acceptance of §4.4).
- Every factual sentence returned resolves to at least one source with licence.

#### console · Dossier editor

- **Owns:** `apps/console/src/screens/dossier-editor/**`, `apps/api/src/modules/knowledge/internal/console/dossier-editor/**`
- **Was:** `S1-CUR-08`

**Goal.** A Curator sees facts with their sources one click away, themes and sensitivity. The Curator adds, edits and removes facts, adjusts theme scores and proposed names, previews Stories per language with each sentence's facts and check result, regenerates Stories, and marks the Dossier verified; regenerating and listening to the Narration join in S1.5-01.

**Tasks**

- [ ] Add the fact list with sources (address, revision, licence), themes, the sensitivity flag and the contradiction note.
- [ ] Add, edit and remove facts. Edits to a verified Dossier are Curator actions that mark dependent Stories for re-check.
- [ ] Add the Story preview per form and language, with per-sentence facts, check outcome and removed sentences.
- [ ] Add "regenerate Stories" for this Place.
- [ ] Add "mark verified", which records the Curator's review time for the cost ledger.
- [ ] Add theme-score adjustment and proposed-name editing.

**Lane done when**

- An integration test on a fixture Place removes a fact, regenerates on replay, finds the dependent sentence gone, and marks the Dossier verified.
- After verification, no workflow changes the Dossier (checked by re-running Preparation).

#### console · Preparation control and opened areas

- **Owns:** `apps/console/src/screens/preparation/**`, `apps/api/src/modules/knowledge/internal/console/preparation/**`
- **Was:** `S1-CUR-11`

**Goal.** A Curator opens an area to a Curator, starts Preparation for a city, an area or a list of Places, and sees progress, failures and cost per Place. The Curator can resume a failed Preparation.

**Tasks**

- [ ] Add opening and closing an area to a Curator.
- [ ] Add starting Preparation by city, area (drawn or picked) or list, with an estimate from the ledger's averages.
- [ ] Add a progress view per Place: step, failure, cost and resume.

**Lane done when**

- An integration test starts Preparation for the fixed town through the console API on replay, sees each Place complete, fails one through its double, and resumes it.

#### console · Dashboards

- **Owns:** `apps/console/src/screens/dashboards/**`, `apps/api/src/modules/console/internal/dashboards/**`
- **Was:** `S1-CUR-12`

**Goal.** Dashboards show Coverage per city (the Curator's view of `PLC-10`), the freshness table by area and kind, and cost per Place against its budget, with room for the views that the feedback and operations tracks add. Coverage and freshness are computed here (moved from S1.3-09 on 13 December 2026: verified Dossiers first exist in S1.4-03).

**Tasks**

- [ ] Compute Coverage of a city (ADR-0030, point 20): the share of its Key Places (S1.3-05) with a verified Dossier, read through the knowledge module's interface of S1.4-03, and the share with known hours over Venues and Places visited inside.
- [ ] Compute freshness by area and kind (ADR-0031, point 21): the share of Places confirmed within the period, open Proposed Changes, how much was applied without review, and the disagreements counted by the status rules of S1.3-07.
- [ ] Add Coverage per city and region, with areas not opened to a Curator shown as reviewed by nobody.
- [ ] Add the freshness table by area and kind with its counts.
- [ ] Add cost per Place and per component against the budget an Administrator set (`NFR-22`).
- [ ] Leave named places in the dashboard area for the views of ratings and measures (S2.0-15) and of operations (S2.0-17), which those steps fill.

**Lane done when**

- On the fixed town after a replayed Preparation, every panel shows values equal to those the modules report, and a Place whose cost is above the budget per Place of S1.4-01 is marked as such.
- On the fixture, Coverage and the freshness table match values computed by hand, and changing one confirmation changes exactly one cell.

#### client · The screens of a Place and of a Story

- **Owns:** `apps/mobile/src/place/**`, `apps/mobile/src/story/**`, `apps/mobile/src/route-page/**`, `apps/mobile/src/ui/story/**`
- **Was:** —

**Goal.** A person reads what the guide knows about a Place before and after the walk: in the app and on the public web, the screen of a Place and its Story as text, with the source of every factual sentence one tap away and the photographs credited where they stand, as the approved `place`, `story`, `sentence` and `web-story` draw them.

**Tasks**

- [ ] Build the screen of a Place in the app as the approved `place` draws it (D-03: `usual`, `unknown`, `replace`, `closed`), opened from every stop of a Route: its photographs with author and licence where they stand, why it is here, its hours with their confidence, and its Story. The state `wrong` waits for the Corrections of S2.0-14.
- [ ] Build the Story as text as the approved `story` draws it (D-03: `usual`, `full`, `more`, `unverified`): the text in the guide's face, the "More" blocks whose theme the Profile likes added after it and the others offered on request (`KNW-10`), and the mark "generated automatically" with "verified by a Curator" or "not verified" (`KNW-15`, `NFR-20`). The player and the states that need audio join in S1.5-01, and the Outing's own states in S1.6-04.
- [ ] Build the source of a sentence as the approved `sentence` draws it (D-03: `usual`, `offline`): a tap on a factual sentence shows its fact and the source behind it — the work or article, its revision or retrieval date and its licence — and only opening the article itself needs a network (`KNW-16`, `NFR-19`). A non-factual sentence leads nowhere (`KNW-8`).
- [ ] Build the same on the public web: the Route Page shows each Place with its photograph and its credit and opens its Story as the approved `web-story` draws it (D-04: `usual`), as text with its sources one tap away; the player joins in S1.5-01.
- [ ] Say in words why a Place has no Story — no confirmed facts (`KNW-6`), or a sensitive Place whose Dossier is not verified (`KNW-14`) — in the app and on the web, as the approved `story` absent state describes it.
- [ ] Show the Story in the Story language of the Profile, put every text of these screens in `packages/i18n` in both languages, and make the Story's text available to screen readers (`NFR-27`).
- [ ] Run the self-check of `.claude/skills/build-screen/SKILL.md` on every screen and state, in both themes and both languages, before the step returns.

**Lane done when**

- Each state above is drawn from the fixed town's replayed Preparation, not from a fixture written for the screen (component tests).

#### api · Wish interpretation through the language-model port

- **Owns:** `apps/api/src/modules/planning/internal/wish/**`, `apps/api/fixtures/wishes/**`, `tools/wish-scoring/**`
- **Was:** `S1-RTE-10`
- **Needs:** The `LanguageModel` port with the OpenAI-compatible adapter (Groq) and its replay adapter; the budget and request counting of the spending envelope.

**Goal.** A Wish becomes a closed set of constraints and weights, shown back to the person as "how I understood your request" and correctable before planning; with no model reachable it degrades to the Profile alone.

**Tasks**

- [ ] Write the prompt and call through the port with strict JSON-schema output. Send no identifier of the person and no location finer than the city (`NFR-16`).
- [ ] Merge the interpretation with the Profile: the Wish wins for this request, except that a Dealbreaker can be lifted only by its owner (specification §4.5). Never store the Wish in the Profile.
- [ ] Add `POST /api/routes/wish-interpretations`, returning the interpretation as editable fields. The Route request carries the corrected interpretation, not the text.
- [ ] Inject faults with a test double that times out, fails or answers slowly: the answer is "not understood" and the Route is built from the Profile alone.
- [ ] Draft a labelled set of Wishes in Russian and English with their expected fields, and a by-hand script that scores a model against it field by field. Record its responses as replay recordings.
- [ ] Review the labelled set and run the scoring script against the real model with a free-tier key present in `apps/api/.env`, inside the budget; below the ≥ 90 % field-by-field result of `NFR-36`, change the prompt and run it again. With no key present, the replayed set stands, and the real run is an "Owner only" line of S1.9-99.

**Lane done when**

- The replayed labelled set passes in `pnpm test` with the recorded responses, and no automated check calls a model.
- Each fault of the double produces "not understood" and a Route from the Profile (named tests).
- A Wish that tries to lift a Dealbreaker leaves it in force (named test).

**Owner only.** Reading the labelled set and the result of the scoring run, if the owner wishes; it blocks nothing.

#### client · Entering and correcting a Wish

- **Owns:** `apps/mobile/src/routes/request/wish/**`
- **Was:** `S1-RTE-14`
- **Needs:** The API client with the client-version header.

**Goal.** On the app and the web a person adds an optional Wish to the request, and sees and corrects the interpretation of the Wish before planning.

**Tasks**

- [ ] Add to the request screen of S1.1-09 its last field: an optional Wish.
- [ ] Show "how I understood your request" as editable fields before planning, and "not understood" honestly, as the approved `understood` draws it (D-03: `usual`, `loading`, `offline`, `error`).

### S1.4-10 · The Wish

- **Status:** dropped
- **Kind:** build
- **Depends on:** S1.4-09
- **Requirements:** —
- **Decisions:** ADR-0004 (points 3, 9–12), ADR-0015 (point 3), ADR-0028 (point 3), ADR-0027 (points 6, 12, 13), ADR-0006 (point 11), ADR-0025 (point 5)
- **Dropped:** merged on 14 December 2026, by the owner's decision that the rest of stage S1 becomes fewer steps, merged by outcome, with what a person sees first. Its outcome, contract, "Done when", both parts and their "Owner only" went whole to S1.4-09, with its requirements (`RTE-2`, `PRF-6`, `NFR-36`, `NFR-11`); none was lost.
- **Was:** —

**Outcome.** Merged into S1.4-09; see "Dropped".

**Done when**

- Nothing: the lines of this step are in S1.4-09.

- [ ] Nothing to do: see S1.4-09.

### S1.4-11 · Venues, and stale Dossiers

- **Status:** todo
- **Kind:** build
- **Depends on:** S1.4-03, S1.3-04, S1.3-05, S1.3-07, S1.3-08, S0.1-99, S1.0-07
- **Requirements:** `KNW-1`, `KNW-3`, `KNW-18`, `CUR-6`, `PLC-6`
- **Decisions:** specification §3.3, specification §4.4 rules on freshness, ADR-0030 (point 3), ADR-0031 (point 22), ADR-0011 (point 6), ADR-0012 (point 9)
- **Was:** `S1-KNW-14`, `S1-CUR-06`, `S1-KNW-13`

**Outcome.** A Curator selects Venues in the console and each selected Venue gets a practical Dossier and a "why here" and appears in the next city version; a material change of a source article marks a Dossier stale, which is re-prepared, or proposed to the Curator when verified.

By the owner's decision of 14 December 2026 this step was to join S1.4-03; it stays a step of its own, because together the two would hold some forty tasks, more than one worker builds and proves at once. It comes after what a person reads (S1.4-09) and before the first city is prepared (S1.4-06), whose Venues it prepares.

**Contract first.** In `knowledge.api.ts`: "prepare this Venue" and "Venue deselected", and the practical Dossier as the console shows it; in the places module's interface (S1.3-05, S1.3-07), the Curator operation that selects a Venue and the kind of Freshness Check row for article revisions.

**Integration.** Wire the Venue variant and the stale-Dossier handling into the Preparation workflow; run the scenario below end to end.

**Done when**

- On the fixed town, selecting a fixture Venue in the console prepares its practical Dossier on replay and puts it in the next city version, and a recorded material revision of a source article marks exactly one Dossier stale (end-to-end test through the console API).

#### api · Venue practical Dossier

- **Owns:** `apps/api/src/modules/knowledge/internal/venues/**`
- **Was:** `S1-KNW-14`

**Goal.** A selected Venue gets a short practical Dossier (what it is, price level if known, hours) and a one-line "why here", and no historical Story.

**Tasks**

- [ ] Add the Venue variant of Preparation, which builds the practical facts from the base of Places and generates the "why here" line.
- [ ] Prevent the Place Story, "More" and teaser forms for Venues.
- [ ] Prepare only Venues the Curator has selected.

**Lane done when**

- A selected fixture Venue gets a practical Dossier and a "why here" in both languages and no Story, and an unselected Venue gets nothing.

#### console · Venue selection

- **Owns:** `apps/console/src/screens/venues/**`, `apps/api/src/modules/places/internal/venue-selection/**`
- **Was:** `S1-CUR-06`

**Goal.** A Curator sees the Venues of an area on a map and in a list with hours and their known state. The Curator selects or deselects each Venue and sees the selected Venues' practical Dossiers and "why here".

**Tasks**

- [ ] Add the Venue view with filters by area and kind, and hours confidence shown.
- [ ] Add select and deselect, which enqueues the Venue Dossier on selection.
- [ ] Show the practical Dossier and "why here" of selected Venues.

**Lane done when**

- Selecting a fixture Venue through the console makes it appear in the next city version, and deselecting removes it.

#### api · Stale Dossiers and re-preparation

- **Owns:** `apps/api/src/modules/knowledge/internal/freshness/**`
- **Was:** `S1-KNW-13`

**Goal.** Article revisions are compared monthly by a Freshness Check row. A material change, or an accepted Correction, marks a Dossier stale. A stale draft is re-prepared, and a stale verified Dossier goes to the Curator as a proposal.

**Tasks**

- [ ] Add the monthly article-revision Freshness Check row and its comparison.
- [ ] Define "material change" as configuration (share of changed text, and changed sentences containing cited passages).
- [ ] Mark the Dossier stale and enqueue its re-preparation, or a proposal when it is verified.

**Lane done when**

- Two recorded revisions, one cosmetic and one material, mark only the material one stale, and a verified Dossier is not changed by the re-preparation.

### S1.4-06 · The model and thresholds chosen, and the first city prepared as text

- **Status:** todo
- **Kind:** build
- **Depends on:** S1.4-01, S1.4-03, S1.4-09, S1.4-11, S1.3-12
- **Requirements:** `KNW-1`, `KNW-9`, `KNW-19`, `KNW-20`, `NFR-18`, `NFR-22`, `NFR-39`
- **Decisions:** ADR-0004 (points 2, 4, 5, 7, 11), ADR-0013 (point 6), ADR-0027 (point 13), ADR-0012, ADR-0024 (spending envelope)
- **Was:** `S1-KNW-18`, `S1-KNW-20`, `C-02`, `C-04`, `S1-KNW-21`, `S1-KNW-22`; on 14 December 2026 it took the whole of the steps S1.4-07, S1.4-08, S1.4-12 and S1.4-13
- **Needs:** The local environment with the worker, the first city published in it (S1.3-12), and the free-tier keys of the providers in `apps/api/.env` when they are there.

**Outcome.** One command compares two models on the ten Places and writes the report; the session runs it on free tiers, reads it and chooses the model, with a judge of another family; it draws sentence–fact pairs from the comparison, labels them itself and sets the thresholds of the statement check from its labels, with the first reading of `NFR-18`; Preparation runs with that model and those thresholds; and the first city's area is prepared as text in the local environment inside the monthly budgets, its Dossiers waiting for the Curator in the verification queue. With no free-tier key present, the step closes on the recorded doubles, and the real run becomes an "Owner only" line of S1.9-99.

By the owner's decision of 14 December 2026 this step holds what were five: the harness and the labelled sample (its own); the two checks that waited for the owner — the comparison of models on ten Places (S1.4-07) and the labelled sample of sentence–fact pairs (S1.4-08) —, which the session now makes itself; the chosen model and thresholds applied (S1.4-12); and the first city prepared as text (S1.4-13). It is the last step of the increment, so that what a person reads (S1.4-09) is built before the long run.

**Contract first.** The format of the comparison's output that the sample is drawn from — per Place and model: the Stories with their sentences, cited facts, the source passage of each fact and the check's outcome — with a small synthetic output file that both tools test against; the two new workspace packages in `pnpm-workspace.yaml` and `pnpm-lock.yaml`.

**Integration.** Draw a sample from the replayed comparison's real output and run the calibration on a synthetically labelled copy of it; then run the comparison for real, choose, label, calibrate and apply, and prepare the first city with what was chosen.

**Done when**

- From replayed responses with no network, the comparison report is produced, a labelling sheet is drawn from its output, and the calibration command runs on a synthetically labelled copy of that sheet.
- The comparison report shows, for every candidate on all ten Places, the facts taken from Belarusian-language sources, the share of statements that survive the statement check, the Stories side by side in Russian and English, and tokens and cost; the chosen model is the configured one, with its reasons in `docs/checks/S1.4-07-model-comparison.md`, and what was spent is in the ledger and within its budget. With no free-tier key present, the report is the replayed one and says so.
- Every pair of the sample carries a label, made by the session and marked as such; the thresholds are in configuration, and `docs/checks/S1.4-08-labelled-sample.md` states both measures of `NFR-18` against their targets.
- A replayed Preparation of the fixed town runs with the configured model and thresholds, and the measure of `NFR-18` it reports is the one recorded in `docs/checks/S1.4-08-labelled-sample.md` for that configuration.
- With a free-tier key present: the console shows cost per Place and component for the prepared Places of the first city, no budget was exceeded, and the measured figures are written down beside the estimates. Without one: the step says so in its pull request, the replayed Preparation of the fixed town stands in for the run, and the real run is an "Owner only" line of S1.9-99.

#### tools · Model comparison harness and the ten Places

- **Owns:** `tools/model-comparison/**`
- **Was:** `S1-KNW-18`

**Goal.** A command runs extraction, generation and the statement check for the ten Places of report 06 §8.2 (and its reserve) on two configured models. It writes a report the owner reads: facts from Belarusian sources, the share of statements surviving the check, the Stories side by side, and cost.

**Tasks**

- [ ] Build the harness as a tool that stays, not as the script of one check: it takes any two entries of the model configuration and any fixed sample, runs each task on both — from recordings, or live with the owner's key and word — and writes one report side by side, with the cost of each. It is how a model is tried before it replaces the current one (`NFR-39`), and a free candidate and a paid one are compared the same way.
- [ ] Add the ten Places and the reserve as a data file outside the product's code (data, not code).
- [ ] Write the harness that runs both configurations, caches responses by model and prompt, and refuses to run past a cost cap.
- [ ] Write a Markdown report of facts per source language, surviving share, Stories in both languages and cost (a document, not a page).
- [ ] Test the harness on replayed responses.

**Lane done when**

- The harness produces the full report from replayed responses with no network.
- A real run is one command, needs only the owner's keys, and stops at its cost cap.

**Owner only.** A real run with a key the owner adds later, if the free tiers left a candidate out; it blocks nothing. The session runs the comparison itself (below).

#### tools · Labelled sample material and threshold calibration

- **Owns:** `tools/labelled-sample/**`
- **Was:** `S1-KNW-20`

**Goal.** Sentence–fact pairs in Russian and English are drawn from the comparison output into a labelling sheet. A calibration command sets the two thresholds from the labels and reports agreement and the first reading of `NFR-18`.

**Tasks**

- [ ] Draw a stratified sample of sentence–fact pairs in both languages from the comparison's output, covering pass, fail and borderline cases.
- [ ] Write the labelling sheet as a CSV file with, in each row, the sentence, its cited facts and the passage of the source each fact came from. Two links are labelled (supports, does not support, partly): sentence to fact, and fact to source — `NFR-18` asks whether the source supports the statement. Build no page: this is data only.
- [ ] Write the calibration command, which picks thresholds for the target precision and reports agreement of the automatic check with the labels and the lower bound of the confidence interval.

**Lane done when**

- The calibration command runs on a synthetic labelled file and outputs thresholds and agreement.

**Owner only.** Labelling the sample again by hand, if the owner wishes: a person's labels then replace the session's. It blocks nothing; the session labels it (below).

#### tools · The comparison run, the choice and the labels

- **Was:** `C-02`, `C-04`

**Goal.** The session runs the comparison of models on the ten Places itself, chooses the model, and labels the sample that sets the thresholds of the statement check — the two checks the owner was to make until 14 December 2026.

**Tasks**

- [ ] Run the comparison once per candidate with the free-tier keys present in `apps/api/.env`, inside the budget set in the cost ledger, every response kept as a recording. A paid candidate is not run: name it in "Proposals for the owner" with its price, if it looks noticeably better.
- [ ] Assemble the reading pack in `docs/checks/S1.4-07-model-comparison.md`: for each Place and candidate — the facts taken from Belarusian-language sources, the share of statements that survive the statement check, the Stories side by side in Russian and English, tokens and cost.
- [ ] Choose the model by the harness's scores and the session's own reading of the Stories; record the choice and its reasons in configuration and in the results, and name the judge model, which must be of another family than the generator.
- [ ] Draw the sample from the Stories of the model comparison: sentence–fact pairs in Russian and English, including sentences labelled non-factual.
- [ ] Label the sheet: for each pair, does the cited fact support the sentence, and does the passage of the source support the fact. Every label says that the session made it.
- [ ] From the labels, set the upper and the lower threshold of the entailment step, and report both measures of `NFR-18` with their confidence interval in `docs/checks/S1.4-08-labelled-sample.md`.
- [ ] Keep the labelled sample in the repository as the fixed set that tests and later readings reuse.

**Owner only.** Accounts and keys of the model providers. Reading the comparison and the Stories, and labelling the sample again by hand, if the owner wishes: a person's labels then replace the session's. None of it blocks anything.

#### api · Chosen model and thresholds applied

- **Owns:** `apps/api/src/ports/language-model/**`, `apps/api/src/modules/knowledge/internal/statement-check/**`
- **Was:** `S1-KNW-21`

**Goal.** The model the session chose and the thresholds it calibrated (above) are the configuration of Preparation, and the recordings of the fixed town are regenerated to match; the voice is chosen and applied in S1.5-01.

**Tasks**

- [ ] Set the task-to-model configuration for extraction, scoring, naming and generation, and set the judge to a different family — as rows of the configuration table and in its file of defaults, not in code.
- [ ] Set the thresholds and minimum length from the labelled sample, and record the first reading of `NFR-18` in the "measured since" list of ADR-0013 in the step's own pull request, dated, under the owner's rule of 14 December 2026.
- [ ] Replace the synthetic recordings the fixed town's tests rely on with ones shaped like the chosen model's outputs.

**Lane done when**

- Every suite passes with the new configuration on replay, and the configuration names the chosen model and the calibrated thresholds.

#### data · The first city prepared as text

- **Was:** `S1-KNW-22`
- **Needs:** The local environment with the worker, the first city published in it (S1.3-12), and the free-tier keys of the providers in `apps/api/.env` when they are there.

**Goal.** Preparation of the first city's area runs in the local environment with real providers inside the monthly budgets, up to Stories as text, and the Curator receives Dossiers in the verification queue.

**Tasks**

- [ ] Set the monthly budgets per provider from the spending envelope of ADR-0024.
- [ ] Start Preparation for the first area from the console, with the free-tier keys present; without them, record in the pull request that the run waits for the owner, and add it to the "Owner only" of S1.9-99.
- [ ] Measure the cost per Place and per component, the database size after the run and the compute hours used, and record them beside the estimates of ADR-0004, ADR-0010 and ADR-0012.

**Owner only.** Verifying Dossiers is the Curator's work, done by the owner; it blocks nothing.

### S1.4-07 · check: comparison of language models on ten Places

- **Status:** dropped
- **Kind:** check
- **Depends on:** S1.4-06
- **Requirements:** —
- **Decisions:** ADR-0004 (points 2, 4, 5, 7, 11), ADR-0013
- **Dropped:** the owner's rule of 14 December 2026 — the session chooses the model and labels the sample, in S1.4-06. Its tasks and "Done when" went whole to S1.4-06; a check holds no requirement, so none was lost.
- **Was:** —

**Outcome.** Made by the session in S1.4-06; see "Dropped".

**Done when**

- Nothing: the lines of this check are in S1.4-06.

- [ ] Nothing to do: see S1.4-06.

### S1.4-08 · check: the labelled sample of sentence–fact pairs

- **Status:** dropped
- **Kind:** check
- **Depends on:** S1.4-06
- **Requirements:** —
- **Decisions:** ADR-0013 (point 6)
- **Dropped:** the owner's rule of 14 December 2026 — the session chooses the model and labels the sample, in S1.4-06. Its tasks and "Done when" went whole to S1.4-06; a check holds no requirement, so none was lost.
- **Was:** —

**Outcome.** Made by the session in S1.4-06; see "Dropped".

**Done when**

- Nothing: the lines of this check are in S1.4-06.

- [ ] Nothing to do: see S1.4-06.

### S1.4-12 · The chosen model and thresholds applied

- **Status:** dropped
- **Kind:** build
- **Depends on:** S1.4-06
- **Requirements:** —
- **Decisions:** ADR-0004 (points 4, 5), ADR-0013 (point 6)
- **Dropped:** merged on 14 December 2026, by the owner's decision that the rest of stage S1 becomes fewer steps, merged by outcome, with what a person sees first. Its outcome, "Done when" and its part went whole to S1.4-06, with its requirements (`KNW-9`, `NFR-18`); none was lost.
- **Was:** —

**Outcome.** Merged into S1.4-06; see "Dropped".

**Done when**

- Nothing: the lines of this step are in S1.4-06.

- [ ] Nothing to do: see S1.4-06.

### S1.4-13 · The first city prepared as text

- **Status:** dropped
- **Kind:** build
- **Depends on:** S1.4-06
- **Requirements:** —
- **Decisions:** ADR-0012, ADR-0024 (spending envelope), ADR-0004
- **Dropped:** merged on 14 December 2026, by the owner's decision that the rest of stage S1 becomes fewer steps, merged by outcome, with what a person sees first. Its outcome, "Done when", tasks, "Needs" and "Owner only" went whole to S1.4-06, with its requirements (`KNW-1`, `KNW-19`, `NFR-22`); none was lost.
- **Was:** —

**Outcome.** Merged into S1.4-06; see "Dropped".

**Done when**

- Nothing: the lines of this step are in S1.4-06.

- [ ] Nothing to do: see S1.4-06.

### S1.4-99 · Gate: closing S1.4

- **Status:** dropped
- **Kind:** gate
- **Depends on:** S1.4-01, S1.4-03, S1.4-09, S1.4-11, S1.4-06
- **Requirements:** —
- **Dropped:** the owner's decision of 14 December 2026 — one gate at the end of S1, `S1.9-99`; the front review of these screens moves there.

**Outcome.** None of its own: S1.4 ends when its last build step is done, and the front review of its screens is part of `S1.9-99`.

**Done when**

- Nothing: what this gate's front review was to look at is listed in `S1.9-99`.

**Tasks**

- [ ] Nothing to do: see `S1.9-99`.

## S1.8 — Accounts

This increment gives a person an account. By the owner's decision of 13 December 2026 it is one step, `S1.8-01`, holding everything essential to an account, in the order the parts need each other: registration with Google, Apple and an e-mail one-time code, the Guest keeping the same identifier; then the Profile kept the same on every device, since a Profile is shared by a User; then the merge question on sign-in. `S1.8-07` and `S1.8-02`, which held the Profile and the merge, are `dropped`, their work whole in `S1.8-01`.

By the owner's decision of 14 December 2026 the increment stands right after Knowledge and before the Party: the accounts and the Party need no key of any provider and are the product's main focus — planning walks for a company — so they come before voice and the guided walk. The list of past Outings and the merge of a Guest's Outings moved with that decision to `S1.6-02`, where Outings first exist on a device. The feedback that stood here moved by the decision of 13 December 2026, whole and in its order, after stage S1: product events and ratings, Corrections with their inbox, notifications with the daily export and the measures, and backups, administration and account deletion (`S1.8-03` … `S1.8-06`) became `S2.0-13` … `S2.0-16`.

**Outcome.** A Guest becomes a User with Google, Apple or an e-mail code without losing anything, and sees the same Profile and their Routes on every device and on the web.

<!-- generated:increment S1.8 -->
<!-- prettier-ignore-start -->
```mermaid
flowchart LR
  classDef done fill:#d3f9d8,stroke:#2b8a3e,color:#000
  classDef progress fill:#fff3bf,stroke:#e67700,color:#000
  classDef blocked fill:#ffe3e3,stroke:#c92a2a,color:#000
  classDef todo fill:#f1f3f5,stroke:#868e96,color:#000
  classDef outside fill:#ffffff,stroke:#868e96,stroke-dasharray:4 3,color:#000
  S1_8_01["<b>S1.8-01</b><br/>Registration and sign-in, and a person's data on every device"]:::todo
  S1_8_07["<b>S1.8-07</b><br/>The Profile on every device"]:::outside
  S1_8_02["<b>S1.8-02</b><br/>A person's data on every device"]:::outside
  S1_8_99{{"<b>S1.8-99</b><br/>Gate: closing S1.8"}}:::outside
  S0_1_99(["S0.1-99"]):::outside
  S1_0_07(["S1.0-07"]):::outside
  S1_1_07(["S1.1-07"]):::outside
  S1_1_09(["S1.1-09"]):::outside
  S1_2_01(["S1.2-01"]):::outside
  S1_2_02(["S1.2-02"]):::outside
  S1_3_08(["S1.3-08"]):::outside
  S1_4_06(["S1.4-06"]):::outside
  S1_4_06 --> S1_8_01
  S1_3_08 --> S1_8_01
  S1_2_01 --> S1_8_01
  S1_2_02 --> S1_8_01
  S1_1_07 --> S1_8_01
  S1_1_09 --> S1_8_01
  S1_0_07 --> S1_8_01
  S0_1_99 --> S1_8_01
  S1_8_01 --> S1_8_07
  S1_1_07 --> S1_8_07
  S1_1_09 --> S1_8_07
  S1_0_07 --> S1_8_07
  S0_1_99 --> S1_8_07
  S1_8_01 --> S1_8_02
  S1_8_07 --> S1_8_02
  S1_2_01 --> S1_8_02
  S1_2_02 --> S1_8_02
  S1_0_07 --> S1_8_02
  S0_1_99 --> S1_8_02
  S1_8_01 --> S1_8_99
```
<!-- prettier-ignore-end -->
<!-- /generated -->

### S1.8-01 · Registration and sign-in, and a person's data on every device

- **Status:** todo
- **Kind:** build
- **Depends on:** S1.4-06, S1.3-08, S1.2-01, S1.2-02, S1.1-07, S1.1-09, S1.0-07, S0.1-99
- **Requirements:** `ACC-3`, `ACC-4`, `ACC-5`, `PRF-5`, `PRF-7`, `NFR-31`
- **Decisions:** ADR-0019 (points 2, 3, 4, 5), ADR-0023 (point 4), ADR-0020 (point 2), ADR-0028 (point 3), ADR-0017 (points 4, 5), ADR-0025 (point 3), ADR-0003 (point 5)
- **Was:** `S1-ACC-04`, `S1-ACC-05`, `S1-ACC-02`, `S1-ACC-06`; on 13 December 2026 it took the whole of the steps S1.8-07 and S1.8-02, and on 14 December 2026 its past Outings went to S1.6-02

**Outcome.** A Guest registers with Google, Apple or an e-mail one-time code and keeps the same identifier, so their saved Routes, Profile and journal stay attached; registration is recorded in our database. Every device of a User reads the same Profile: it is written on the device first, sent when the network is available and refreshed when the screen gains focus, and a write based on an old version is refused so that nothing is overwritten silently. A Guest who signs in to an existing account is asked whether to merge, and a merge loses, duplicates and silently overwrites nothing.

By the owner's decision of 13 December 2026 this step holds what were three: registration and sign-in by code (its own), the Profile on every device (`S1.8-07`) and a person's data on every device (`S1.8-02`). They are built in that order inside it — the Profile stands after registration and before the merge, since a Profile is shared by a User. A Guest has no second device, so the Profile stays on the device until the person registers. By the owner's decision of 14 December 2026 the list of past Outings — its endpoint, its screen and the scenario that needs a finished Outing — and the Outings module's part of the merge moved to `S1.6-02`, where Outings first exist on a device: this step now comes before them.

**Contract first.** The session commits before the parts are built: in `packages/contracts`, the endpoints that record a registration, issue a code and check a code, with their error codes in the envelope; the endpoints to read and write the Profile, with the version a write is based on and the conflict code; the merge endpoint, which answers with both Profiles when both exist; the domain event "person merged (from, into)" (the first task of the merge), which every module that holds a person's data handles — the Outings module's handler joins in `S1.6-02`; the methods these add to the interface of the `identity` module; the migrations of the `identity` schema for the registration record and the codes; and the texts of the sign-in, Profile and merge screens in `packages/i18n`.

**Integration.** Offer the e-mail code on the sign-in screen beside Google and Apple, calling the two endpoints of the code; import the `profile` module in `app.module.ts`; register the merge handlers of every module in their module classes; and run the end-to-end tests and the two-device scenario below.

**Done when**

- On the web build against the emulators, one Guest registers with the emulated Google provider and another with an e-mail code read from the mail catcher; both keep their identifier and their saved Routes (scenario test).
- A Profile edited on the web build is the one the Android build of the same User reads after a focus refresh, and planning from either device uses it (end-to-end test against the compose environment).
- A Guest with saved Routes on one device signs in to an existing account, accepts the merge, and on a second device sees every Route once and the Profile choice offered (scenario test). The same scenario with a finished Outing, seen in the list of past Outings, is a line of `S1.6-02`.

#### api · Recording a registration

- **Owns:** `apps/api/src/modules/identity/internal/registration/**`
- **Was:** `S1-ACC-04`
- **Needs:** The saved Routes and Outing history modules, so that the end-to-end test can show they stay attached after the upgrade.

**Goal.** A Guest registers with Google or Apple by linking the provider to the same anonymous Firebase user, so the identifier does not change and everything recorded under it stays attached; registration is recorded in our database.

**Tasks**

- [ ] Add the endpoint that records registration in the `identity` schema after a successful link (registered flag, providers, time), idempotently.

#### api · Sign-in by e-mail one-time code

- **Owns:** `apps/api/src/modules/identity/internal/email-code/**`, `apps/api/integration/email-code/**`
- **Was:** `S1-ACC-05`

**Goal.** A person enters an e-mail address, receives a one-time code through the e-mail channel of the `Notifier`, and on a correct code the address is attached to the same Firebase user as a permanent credential and a Firebase token is issued.

**Tasks**

- [ ] Add code issue: a random short code, stored hashed with its address, expiry and attempt counter; issuing is counted per address and per identity as a costly endpoint (S1.1-07).
- [ ] Send the code through the `Notifier` e-mail channel in both languages; the code is never logged.
- [ ] Add code check: limited attempts and lifetime; on success attach the verified address to the current user, mark the person registered in our database, and return a custom Firebase token for the client to sign in with.
- [ ] If the address already belongs to another account, sign the person in to that account and offer the merge of this step (below).
- [ ] Prove on the emulator whether the upgraded user leaves Firebase's anonymous state; record the result in the module's README and keep the anonymous clean-up off either way (ADR-0019 point 2).
- [ ] Tests: wrong code, expired code, too many attempts, too many codes for one address, reuse of a used code — each with its own code of the envelope.

**Lane done when**

- In the compose environment, a Guest requests a code, reads it in the mail catcher, enters it and is registered with the same identifier (integration test reading the mail catcher's interface).
- Each failure test above passes, and no code appears in logs. Traces come with the telemetry of `S2.0-08`, whose redaction refuses a field shaped as a code.

**Owner only.** Buying a domain and choosing the e-mail provider for the cloud; until then sign-in by code works locally only and the cloud offers Google, as recorded in ADR-0019 and ADR-0024.

#### client · Sign-in in the app and on the web

- **Owns:** `apps/mobile/src/account/**`, `apps/mobile/src/app/sign-in.tsx`, `apps/mobile/e2e/registration/**`
- **Was:** `S1-ACC-04`

**Goal.** A Guest links Google or Apple to the same anonymous Firebase user from the app and the web, and nothing recorded under the identifier is lost.

**Tasks**

- [ ] Add "Sign in" in the mobile app and on the web with Google and Apple, linking to the current anonymous user when there is one, signing in plainly when there is none.
- [ ] Handle "credential already in use": the person is signed in to the existing account and the merge of this step (below) is offered; nothing is merged without the answer.
- [ ] Handle registration started offline: the action waits in the device's queue and completes when the network returns.
- [ ] End-to-end test on the emulator: a Guest saves Routes and a Profile, links Google, and the identifier, Routes and Profile are unchanged.
- [ ] Draw the Google button with Google's own "G" mark as Google's brand rules give it, in the app, on the web and in the console (the owner's decision of 14 December 2026). The console offers no Apple sign-in.

**Lane done when**

- The end-to-end test passes on the emulator in the pipeline, for the emulated Google provider.
- On the web build against the emulator, a Guest with saved Routes registers and sees them all afterwards (scenario test).

**Owner only.** Creating the OAuth client for Google and the Apple Services identifier and key (Apple needs a developer account, ADR-0023); confirming Sign in with Apple on a real iPhone, which is a recorded limitation until a paid Apple account exists.

#### api · Profile storage and synchronisation

- **Owns:** `apps/api/src/modules/profile/**`, `apps/api/migrations/**`
- **Was:** `S1-ACC-02`
- **Needs:** The Profile set-up and editing screens and the closed lists of themes and Dealbreakers (`PRF-1…4`). The Profile travels through the versioned endpoint of this package and not through the journal: a write based on an old version must be refused, and a journal entry cannot be.

**Goal.** A `profile` module stores each person's Profile — Interests, Dealbreakers, pace, interface language and Story language — with a version, and every device of a User reads the same Profile, refreshed when the screen gains focus.

**Tasks**

- [ ] Create the `profile` module and schema: one Profile per person, versioned, with update time and the device that wrote it; themes and Dealbreakers stored by stable code so that the lists can grow.
- [ ] Add endpoints to read and to write the Profile; a write carries the version it was based on; a write based on an older version than the current one is rejected with a code so the device can show both and let the person choose — nothing is overwritten silently.
- [ ] Expose `profileOf(person)` and `profilesOf(persons)` on the module interface for planning and, later, the Party.
- [ ] Add a test with two devices of one User: an edit on one is present on the other after a focus refresh; concurrent edits produce a conflict answer and no silent loss.

**Lane done when**

- The two-device test passes against the compose environment.
- Switching the Story language in the Profile on one device changes the language used for the next Story requested from another device of the same User (test at the API level).

#### client · The Profile kept on every device

- **Owns:** `apps/mobile/src/profile/sync/**`
- **Was:** `S1-ACC-02`

**Goal.** The device writes the Profile locally first and keeps it the same as the server's, refreshed when the screen gains focus.

**Tasks**

- [ ] On the device, write the Profile to the local database first and send it when the network is available; fetch on focus and replace the local copy only when the server's version is newer.

#### api · Merging device data on sign-in

- **Owns:** `apps/api/src/modules/identity/internal/merge/**`, `apps/api/src/modules/profile/internal/merge/**`, `apps/api/src/modules/planning/internal/merge/**`, `apps/api/src/modules/outings/internal/merge/**`, `apps/api/integration/merge/**`
- **Was:** `S1-ACC-06`
- **Needs:** A merge operation on the interface of every module that holds a person's data in S1 (saved Routes with their versions, Outing history, Visits); the Route version model of ADR-0017 point 4.

**Goal.** A Guest who signs in to an existing account on a device holding Guest data is asked whether to merge, and a merge moves the Guest's records into the account without loss, duplicates or silent overwriting of newer data.

**Tasks**

- [ ] Define the domain event "person merged (from, into)" handled in one unit of work by every module that holds personal data; each module registers its handler.
- [ ] Merge the Profile: when both exist, keep the newer; never replace silently.
- [ ] Add the endpoint that merges, refused unless the caller proves both identities (the Guest's token held by the device and the account's token).
- [ ] Test: Guest data on device B, account data on device A with a newer Profile; after merge every Route of both exists once, both Route versions are kept with the later current, and the Profile choice is offered.

**Lane done when**

- The merge test passes; a second merge call with the same identities changes nothing (idempotent).
- After registering on one device, every Route and the Profile created as a Guest are present on a second device (acceptance of §4.1, integration test).

#### client · The merge question on the device

- **Owns:** `apps/mobile/src/merge/**`
- **Was:** `S1-ACC-06`

**Goal.** After sign-in on a device holding Guest data, the person decides whether to merge, and chooses field by field between two Profiles.

**Tasks**

- [ ] Ask the question on the device after sign-in when the local database holds Guest data; "do not merge" leaves the Guest's data on the device under the Guest identity.
- [ ] When both Profiles exist, show the older to the person to accept field by field.

### S1.8-07 · The Profile on every device

- **Status:** dropped
- **Kind:** build
- **Depends on:** S1.8-01, S1.1-07, S1.1-09, S1.0-07, S0.1-99
- **Requirements:** —
- **Decisions:** ADR-0017 (point 5), ADR-0025 (point 3)
- **Review:** —
- **Asked:** —
- **Dropped:** merged on 13 December 2026, by the owner's decision that the authentication steps of S1.8 become one step holding everything essential to an account. Its outcome, contract, "Done when" and both parts — Profile storage and synchronisation on the server, and the Profile kept on every device — went whole to S1.8-01, with its requirements (`ACC-5`, `PRF-5`, `PRF-7`); none was lost.
- **Was:** —

**Outcome.** Merged into S1.8-01; see "Dropped".

**Done when**

- Nothing: the lines of this step are in S1.8-01.

- [ ] Nothing to do: see S1.8-01.

### S1.8-02 · A person's data on every device

- **Status:** dropped
- **Kind:** build
- **Depends on:** S1.8-01, S1.8-07, S1.2-01, S1.2-02, S1.0-07, S0.1-99
- **Requirements:** —
- **Decisions:** ADR-0019 (point 5), ADR-0017 (points 4, 5), ADR-0003 (point 5)
- **Review:** —
- **Asked:** —
- **Dropped:** merged on 13 December 2026, by the owner's decision that the authentication steps of S1.8 become one step holding everything essential to an account. Its outcome, contract, "Done when" and its four parts — the merge on the server and its question on the device, past Outings through the API and on every device — went whole to S1.8-01, with its requirements (`ACC-4`, `ACC-5`, `ACC-10`); none was lost.
- **Was:** —

**Outcome.** Merged into S1.8-01; see "Dropped".

**Done when**

- Nothing: the lines of this step are in S1.8-01.

- [ ] Nothing to do: see S1.8-01.

### S1.8-99 · Gate: closing S1.8

- **Status:** dropped
- **Kind:** gate
- **Depends on:** S1.8-01
- **Requirements:** —
- **Dropped:** the owner's decision of 14 December 2026 — one gate at the end of S1, `S1.9-99`; the front review of these screens moves there.

**Outcome.** None of its own: S1.8 ends when its last build step is done, and the front review of its screens is part of `S1.9-99`.

**Done when**

- Nothing: what this gate's front review was to look at is listed in `S1.9-99`.

**Tasks**

- [ ] Nothing to do: see `S1.9-99`.

## S1.10 — A Party agrees on a Route

By the owner's decision of 13 December 2026 the Party's agreement on a Route is part of stage S1, built as the real module and not as a mockup: the whole of what was increment `S2.1` moved here with its requirements, tasks and "Done when", and its steps were renumbered (`S2.1-01` … `S2.1-05` and `S2.1-99` became `S1.10-01` … `S1.10-05` and `S1.10-99`). It stands after the accounts, because an Organizer has an account (specification §2.1), and — by the owner's decision of 14 December 2026 — before voice and the guided Outing: the Party needs no key of any provider and is the product's main focus, planning walks for a company. The increment that closes the stage, `S1.9`, kept its number: the order of the chain is the order of this file.

By the same decision of 14 December 2026 the increment is two build steps: the Party's screens, the Invitation and the answers (`S1.10-01`), then planning for the whole Party with voting and the choice (`S1.10-04`). An Outing as a planned event that an Organizer creates is recorded by the `outings` module, whose base — the module, its migration, the Outing and its Party — `S1.10-01` builds, moved from `S1.6-03`; the Outing on the device, its lifecycle and its Visits come with `S1.6-02`. The screens no longer wait for the owner's approval: the front review at the gate of the stage, `S1.9-99`, covers them. The live phases stay in stage S2 — the real-time gateway, Chat, Complaints, the Meeting Point and position sharing, the shared Outing (`S2.2`) — and so do the Party's notifications, the Organizer's cover, inviting again and the Party measures (`S2.3`). Without the gateway, a member sees the answers, the options, the votes and the choice when the page is opened or refreshed.

Until the cloud (`S2.0`), an Invitation is opened over the local network. `compose.lan.yaml` opens to a phone on the same network everything the Invitation needs — the API, which serves the public web that renders the Invitation page, the object store that serves the map, and the Authentication emulator in which a Guest Participant is made (`docs/development.md`, "Opening the environment to a phone") — and a link made there carries this machine's address on that network. A friend on another network, and a messenger's preview of the link, wait for the cloud (`S2.0-02`), as the preview of a Route Page does. The steps are written down to tasks; whoever builds one describes in full, in its own pull request, what is still vague in it.

**Outcome.** An Organizer with an account invites friends by a link, each answers in a browser within a minute — over the local network until the cloud —, the Party gets Routes that respect every Dealbreaker, votes and has one chosen.

<!-- generated:increment S1.10 -->
<!-- prettier-ignore-start -->
```mermaid
flowchart LR
  classDef done fill:#d3f9d8,stroke:#2b8a3e,color:#000
  classDef progress fill:#fff3bf,stroke:#e67700,color:#000
  classDef blocked fill:#ffe3e3,stroke:#c92a2a,color:#000
  classDef todo fill:#f1f3f5,stroke:#868e96,color:#000
  classDef outside fill:#ffffff,stroke:#868e96,stroke-dasharray:4 3,color:#000
  S1_10_01["<b>S1.10-01</b><br/>The Party's screens, the Invitation and the answers"]:::todo
  S1_10_02["<b>S1.10-02</b><br/>Outings with an Invitation"]:::outside
  S1_10_03["<b>S1.10-03</b><br/>Answers of Participants"]:::outside
  S1_10_04["<b>S1.10-04</b><br/>Planning for the whole Party, voting and the choice"]:::todo
  S1_10_05["<b>S1.10-05</b><br/>Voting and the choice"]:::outside
  S1_10_99{{"<b>S1.10-99</b><br/>Gate: closing S1.10"}}:::outside
  S0_1_99(["S0.1-99"]):::outside
  S1_0_04(["S1.0-04"]):::outside
  S1_1_07(["S1.1-07"]):::outside
  S1_2_01(["S1.2-01"]):::outside
  S1_2_04(["S1.2-04"]):::outside
  S1_4_09(["S1.4-09"]):::outside
  S1_8_01(["S1.8-01"]):::outside
  S1_8_01 --> S1_10_01
  S1_4_09 --> S1_10_01
  S1_2_01 --> S1_10_01
  S1_2_04 --> S1_10_01
  S1_1_07 --> S1_10_01
  S1_0_04 --> S1_10_01
  S0_1_99 --> S1_10_01
  S1_10_01 --> S1_10_02
  S1_10_01 --> S1_10_03
  S1_10_01 --> S1_10_04
  S1_10_04 --> S1_10_05
  S1_10_01 --> S1_10_99
  S1_10_04 --> S1_10_99
```
<!-- prettier-ignore-end -->
<!-- /generated -->

### S1.10-01 · The Party's screens, the Invitation and the answers

- **Status:** todo
- **Kind:** build
- **Depends on:** S1.8-01, S1.4-09, S1.2-01, S1.2-04, S1.1-07, S1.0-04, S0.1-99
- **Needs:** An Organizer with an account and a User's Profile kept on the server (`S1.8-01`); server-rendered pages of the public web (ADR-0007, the Route Page of `S1.2-04`); the Profile questions and closed lists (PRF); the Wish (`S1.4-09`); the Route versions of the planning module, by identifier through its interface (`S1.2-01`).
- **Requirements:** `PTY-1`, `PTY-2`, `PTY-3`, `PTY-4`, `PTY-5`, `PTY-6`, `PTY-11`, `PTY-12`, `I18N-4`
- **Decisions:** ADR-0007, ADR-0018, ADR-0028 (points 3–5), ADR-0019 (point 1), ADR-0003 (point 5), ADR-0026 (point 5)
- **Was:** `D-06`, `S2-01`, `S2-02`, `S1-OUT-09` (part); steps `S2.1-01` … `S2.1-03` until 13 December 2026, and on 14 December 2026 it took the whole of the steps S1.10-02 and S1.10-03 and the base of the Outings module of S1.6-03

**Outcome.** Every screen of the Party exists for iOS, Android and the web, in the approved design system: those of its agreement on a Route, built in this increment, and those of its live phases and of what surrounds them, built in stage S2. An Organizer with an account creates an Outing — a planned event with date, time, duration, area, start, mode and Travel Mode, which the `outings` module records as belonging to a Party — and gets an unguessable, replaceable Invitation link whose page opens in a browser without installation or account; a Party has at most ten members. A Participant answers at most five questions — name, Dealbreakers, liked themes, pace, an optional Wish — pre-filled from their Profile if they have one, each in their own language, within a minute; a late answer offers the Organizer a recalculation.

By the owner's decision of 14 December 2026 this step holds what were three — the screens of the Party in full (its own), Outings with an Invitation (`S1.10-02`) and the answers of Participants (`S1.10-03`) — and the base of the `outings` module, which stood in `S1.6-03` and is needed here first. The screens no longer wait for the owner's walk-through and approval: the front review of `S1.9-99` covers them.

**Contract first.** The session commits before the parts are built: the `outings` module — its class, its `index.ts` and its migration — with the Outing as a planned event and its Party; the `party` module's interface (Party, members with role, Invitation token, answers) and its migration; in `packages/contracts`, the endpoints that create an Outing with a Party, replace its link, hand over the role, remove a member and answer an Invitation, with their error codes; and the texts of the Party's screens in `packages/i18n` in both languages.

**Integration.** Serve the Invitation page from the public web's server build; link creating an Outing from the Route an Organizer chose; make the answer form create a Guest Participant at submission; run the scenario test below.

**Done when**

- Scenarios SC-2 and SC-3 can be followed from the first screen to the last on every system.
- The drawn screens are exported under `design/approved/`, and `design/README.md` records that they were drawn and taken under the owner's rule of 14 December 2026, with no approval awaited; the owner's approval, if given later, is recorded there too.
- The tests of the Invitation (below) pass, and the Invitation page renders without an account in a phone's browser: the Android emulator's, and a phone on the same network as the local environment opened by `compose.lan.yaml`.
- A scenario test answers four Invitations from four browser sessions without accounts, in two languages.
- An Outing whose Route is deleted is still readable with the version it is bound to, and the `outings` module reads only its own tables and calls other modules through their `index.ts`, as `pnpm lint:boundaries` checks (named tests).

#### design · The Party's screens in full

- **Was:** `D-06`

**Tasks**

- [ ] Draw the Invitation page and its answer form, and creating an Outing with a Party.
- [ ] Draw the Route options with the line on what is in each for whom, voting and the Organizer's choice.
- [ ] Draw the Chat with its system events, the Meeting Point with each member's status, and position sharing with its limits visible.
- [ ] Draw the shared Outing on the app and on the web, the Party's notifications with their settings, the rating by each member and "invite the same people".
- [ ] Draw the console's side: Complaints and the Moderator's inbox, and the Party measures.
- [ ] Link the screens into walks of scenarios SC-2 and SC-3 and check them as in `S0.1-99`; the owner's walk-through, if the owner wants one, blocks nothing.

**Owner only.** The walk-through and the approval of the Party's screens, if the owner wishes; it blocks nothing — the front review of `S1.9-99` covers them.

#### api · The Outings module and the Outing as a planned event

- **Owns:** `apps/api/src/modules/outings/**`, `apps/api/migrations/**`
- **Was:** `S1-OUT-09` (part)

**Goal.** The `outings` module records an Outing as a planned event that belongs to a Party — of one, for a person planning alone (`PTY-1`). The device's Outing, its lifecycle entries and its Visits join it in `S1.6-02`.

**Tasks**

- [ ] Create the `outings` module and its schema, with the tables for Outing (Party, Travel Mode, Route version, mode, state, and the date, time, duration, area and start an Organizer plans) and Party with members (one Organizer, and the Participants of an Invitation). A person planning alone is a Party of one, and nothing of an Invitation, voting or Chat is shown to them (`PTY-1`). The table of Visits and the journal's handlers come with `S1.6-02`.
- [ ] Add a read endpoint for a person's Outings, used on focus and to resume on another device.
- [ ] Deleting a Route keeps the Outings that used it and the versions they are bound to (specification §4.6).

#### api · Outings with an Invitation

- **Was:** `S2-01`

**Tasks**

- [ ] Create the `party` module: Party, members with role, Invitation token (revocable), answers stored with the Outing and deleted with it.
- [ ] Server-render the Invitation page with link-preview tags; opening it creates nothing.
- [ ] Organizer powers: hand over the role, remove a member, replace the link (old link and removed members lose access at once); the role passes to the longest-standing member after the planned start if the Organizer is gone.
- [ ] Count answers to an Invitation as a costly endpoint; refuse the eleventh member.
- [ ] Tests: replaced link refused; removed member refused; deleting the Outing deletes every Guest answer.
- [ ] Until the cloud, the Invitation is opened over the local network: its link is made as a Route Page's link is — on the address the web was opened on, in the app on the API's address — so that in the environment `compose.lan.yaml` opens it carries this machine's address on that network, and the page and its answer form make a Guest Participant in the Authentication emulator that the override opens too. Write in `docs/development.md`, "Opening the environment to a phone", how a Party on the same network answers; a friend on another network and a messenger's preview of the link wait for the cloud (`S2.0-02`).
- [ ] Build creating an Outing with a Party in the app and on the web as the approved `party-create` draws it (`usual`, `link`), with the Invitation link to share, and the Invitation page as `web-invitation` and its preview as `preview-invitation` draw them; run the self-check of `.claude/skills/build-screen/SKILL.md` on each.

#### client · Answers of Participants

- **Was:** `S2-02`

**Tasks**

- [ ] Build the answer form for the web and the app, pre-filled from the Profile; a Guest is created at submission.
- [ ] Store each member's language; everything shown to a member uses it.
- [ ] When an answer arrives after options were offered, offer the Organizer a recalculation; a member joining on the day counts as neutral until they answer.
- [ ] Prepare the usability run: a script of the answer flow and a way to time it.

**Owner only.** The usability run with people who have not seen the form: answering takes under a minute. Until the cloud they answer on phones on the same network as the local environment. It blocks nothing.

### S1.10-02 · Outings with an Invitation

- **Status:** dropped
- **Kind:** build
- **Depends on:** S1.10-01
- **Requirements:** —
- **Decisions:** ADR-0028 (points 3–5), ADR-0019 (point 1), ADR-0007 (point 2)
- **Dropped:** merged on 14 December 2026, by the owner's decision that the rest of stage S1 becomes fewer steps, merged by outcome, with what a person sees first. Its outcome, "Needs", tasks and "Done when" went whole to S1.10-01, with its requirements (`PTY-2`, `PTY-3`, `PTY-5`, `PTY-6`, `PTY-12`); none was lost.
- **Was:** —

**Outcome.** Merged into S1.10-01; see "Dropped".

**Done when**

- Nothing: the lines of this step are in S1.10-01.

- [ ] Nothing to do: see S1.10-01.

### S1.10-03 · Answers of Participants

- **Status:** dropped
- **Kind:** build
- **Depends on:** S1.10-01
- **Requirements:** —
- **Decisions:** ADR-0019 (point 1)
- **Dropped:** merged on 14 December 2026, by the owner's decision that the rest of stage S1 becomes fewer steps, merged by outcome, with what a person sees first. Its outcome, "Needs", tasks, "Done when" and "Owner only" went whole to S1.10-01, with its requirements (`PTY-4`, `PTY-11`, `I18N-4`); none was lost.
- **Was:** —

**Outcome.** Merged into S1.10-01; see "Dropped".

**Done when**

- Nothing: the lines of this step are in S1.10-01.

- [ ] Nothing to do: see S1.10-01.

### S1.10-04 · Planning for the whole Party, voting and the choice

- **Status:** todo
- **Kind:** build
- **Depends on:** S1.10-01
- **Needs:** The planner and verifier (ADR-0006, point 4) extended with the lexicographic Party objective and the generator of Parties in the property suite; the drawings of the Party option cards with their line and tags, and of voting and the choice (`S1.10-01`).
- **Requirements:** `RTE-16`, `PTY-7`, `PTY-8`, `PTY-9`, `PTY-10`
- **Decisions:** ADR-0006 (points 4–6), ADR-0027 (point 1)
- **Was:** `S2-03`, `S2-04`; steps `S2.1-04` and `S2.1-05` until 13 December 2026, and on 14 December 2026 it took the whole of the step S1.10-05

**Outcome.** Routes for a Party respect every member's Dealbreakers, maximise the least satisfied member and then the total, carry one line per option saying what is in it for whom with a tag per member, and when Dealbreakers leave nothing feasible say which Dealbreaker blocks without naming whose. Participants mark each option "for" or "against", members who have not answered count as neutral, the Organizer makes the final choice, and a recalculation discards the votes.

By the owner's decision of 14 December 2026 this step holds what were two: planning for the whole Party (its own) and voting with the choice (`S1.10-05`).

**Tasks**

- [ ] Combine members' Profiles and answers into the Party planning request; ties broken by total satisfaction; each member finds at least one option leaning their way.
- [ ] Generate the option line and per-member tags from the planner's features; never promise "suits everyone".
- [ ] Explain infeasibility by Dealbreaker and offer the Organizer's relaxations (time, area, fewer stops); only a member can lift their own Dealbreaker.
- [ ] Extend the property suite: over generated Parties no offered Route violates any member's Dealbreaker; the conflict case of §4.8's acceptance names the least-served member.
- [ ] Store votes per member and option version; show the tally to the Party. Until the real-time gateway (`S2.2-01`) a member reads the tally and the choice when the page is opened or refreshed; the gateway later announces the same state.
- [ ] Organizer confirms an option, moving the Party to Agreed (§3.5).
- [ ] Discard votes on recalculation; tests for each transition.
- [ ] Build the Party's options and voting in the app and on the web as the approved `party-options` (`usual`, `late`) and `party-vote` (`usual`, `organizer`, `chosen`) draw them, every text in both languages, and run the self-check of `.claude/skills/build-screen/SKILL.md` on each.

**Done when**

- The Party property suite passes on every change, with the byte-identical engine check of `S1.0-05` extended to Party requests.
- The state transitions of §3.5 up to Agreed are covered by tests.
- On the web build against the compose environment, four members answer, the Party's options show their line and tags, the members vote, and the Organizer's choice moves the Party to Agreed (end-to-end test).

### S1.10-05 · Voting and the choice

- **Status:** dropped
- **Kind:** build
- **Depends on:** S1.10-04
- **Requirements:** —
- **Decisions:** —
- **Dropped:** merged on 14 December 2026, by the owner's decision that the rest of stage S1 becomes fewer steps, merged by outcome, with what a person sees first. Its outcome, "Needs", tasks and "Done when" went whole to S1.10-04, with its requirement (`PTY-10`); none was lost.
- **Was:** —

**Outcome.** Merged into S1.10-04; see "Dropped".

**Done when**

- Nothing: the lines of this step are in S1.10-04.

- [ ] Nothing to do: see S1.10-04.

### S1.10-99 · Gate: closing S1.10

- **Status:** dropped
- **Kind:** gate
- **Depends on:** S1.10-01, S1.10-04
- **Requirements:** —
- **Dropped:** the owner's decision of 14 December 2026 — one gate at the end of S1, `S1.9-99`; the front review of these screens moves there.
- **Was:** step `S2.1-99` until 13 December 2026

**Outcome.** None of its own: S1.10 ends when its last build step is done, and the front review of its screens is part of `S1.9-99`.

**Done when**

- Nothing: what this gate's front review was to look at is listed in `S1.9-99`.

**Tasks**

- [ ] Nothing to do: see `S1.9-99`.

## S1.5 — Voice

This increment gives the Stories of S1.4 their voice. By the owner's decision of 14 December 2026 it is two build steps. First Narration (S1.5-01): the cloud adapters of the speech ports and the pronunciation dictionary with text normalisation, which together turn a Story into a synthesis request; Narration with back-transcription, joined to the Preparation workflow; the voice, which the session chooses itself by the accuracy of back-transcription and the report of the listening harness, so the listening check S1.5-03 is `dropped`; the read side's Narration references; and listening on the web, where a person plays each Story of a Route by hand. With no cloud speech key present, the session may put a free local synthesis behind the same port and narrate with it; the cloud voice stays a change of configuration (`NFR-39`). Then the Curator's listening — the pronunciation editor and listening in the Dossier editor, which stand here so that S1.5-01 stays what one worker builds at once —, the introductions, finales and bridge connectives, voiced per Route, and the Narration of the first city (S1.5-05), under the rule of keys of S1.4-06: with no key present the step closes on the recorded doubles, and the real run becomes an "Owner only" line of S1.9-99. The sizes are measured in the cloud (`S2.0-06`). The voice is where quality is heard first: a paid voice that would be noticeably better is named with its price in "Proposals for the owner", and the provider and the voice stay configuration.

The conventions of S1.4 hold here: parts split the `knowledge` module by folder, and new migrations and recordings are new files added beside the module or port they belong to. At the end of the increment, a person opens a Route of the first city on the web and plays each Story by hand with its text following the audio.

**Outcome.** Every Story of the first city has a Narration in Russian and English in the chosen voice, with names stressed as the pronunciation dictionary says; a Curator listens and corrects a stress in the console; a person plays a Story by hand on the web with the text following.

<!-- generated:increment S1.5 -->
<!-- prettier-ignore-start -->
```mermaid
flowchart LR
  classDef done fill:#d3f9d8,stroke:#2b8a3e,color:#000
  classDef progress fill:#fff3bf,stroke:#e67700,color:#000
  classDef blocked fill:#ffe3e3,stroke:#c92a2a,color:#000
  classDef todo fill:#f1f3f5,stroke:#868e96,color:#000
  classDef outside fill:#ffffff,stroke:#868e96,stroke-dasharray:4 3,color:#000
  S1_5_01["<b>S1.5-01</b><br/>Narration"]:::todo
  S1_5_02["<b>S1.5-02</b><br/>Narration with back-transcription; the pronunciation editor; the listening harness"]:::outside
  S1_5_03(["<b>S1.5-03</b><br/>check: the listening comparison of voices"]):::outside
  S1_5_04["<b>S1.5-04</b><br/>The chosen voice applied; listening in the console and on the web"]:::outside
  S1_5_05["<b>S1.5-05</b><br/>The Curator's listening, introductions, finales and bridges, and the first city narrated"]:::todo
  S1_5_06["<b>S1.5-06</b><br/>Narration of the first city"]:::outside
  S1_5_99{{"<b>S1.5-99</b><br/>Gate: closing S1.5"}}:::outside
  S0_1_99(["S0.1-99"]):::outside
  S1_0_03(["S1.0-03"]):::outside
  S1_0_06(["S1.0-06"]):::outside
  S1_0_07(["S1.0-07"]):::outside
  S1_10_04(["S1.10-04"]):::outside
  S1_2_02(["S1.2-02"]):::outside
  S1_2_04(["S1.2-04"]):::outside
  S1_3_04(["S1.3-04"]):::outside
  S1_3_05(["S1.3-05"]):::outside
  S1_3_10(["S1.3-10"]):::outside
  S1_4_01(["S1.4-01"]):::outside
  S1_4_03(["S1.4-03"]):::outside
  S1_4_06(["S1.4-06"]):::outside
  S1_4_09(["S1.4-09"]):::outside
  S1_10_04 --> S1_5_01
  S1_4_01 --> S1_5_01
  S1_4_03 --> S1_5_01
  S1_4_09 --> S1_5_01
  S1_3_04 --> S1_5_01
  S1_3_10 --> S1_5_01
  S1_2_04 --> S1_5_01
  S1_0_03 --> S1_5_01
  S1_0_06 --> S1_5_01
  S0_1_99 --> S1_5_01
  S1_0_07 --> S1_5_01
  S1_5_01 --> S1_5_02
  S1_5_01 --> S1_5_03
  S1_5_01 --> S1_5_04
  S1_5_01 --> S1_5_05
  S1_4_03 --> S1_5_05
  S1_4_06 --> S1_5_05
  S1_4_09 --> S1_5_05
  S1_3_05 --> S1_5_05
  S1_2_02 --> S1_5_05
  S0_1_99 --> S1_5_05
  S1_0_07 --> S1_5_05
  S1_5_05 --> S1_5_06
  S1_5_01 --> S1_5_99
  S1_5_05 --> S1_5_99
```
<!-- prettier-ignore-end -->
<!-- /generated -->

### S1.5-01 · Narration

- **Status:** todo
- **Kind:** build
- **Depends on:** S1.10-04, S1.4-01, S1.4-03, S1.4-09, S1.3-04, S1.3-10, S1.2-04, S1.0-03, S1.0-06, S0.1-99, S1.0-07
- **Requirements:** `KNW-1`, `KNW-2`, `KNW-3`, `KNW-11`, `KNW-12`, `KNW-13`, `KNW-16`, `OUT-20`, `NFR-20`, `NFR-23`, `NFR-27`, `NFR-39`
- **Decisions:** ADR-0014 (points 1–8), ADR-0027 (points 6, 7, 12), ADR-0010 (points 3, 5), ADR-0012 (points 1, 2, 7, 8, 9, 11), ADR-0003 (point 7), ADR-0013 (point 1), ADR-0016 (point 1), ADR-0025, ADR-0007 (point 1), ADR-0005 (point 2)
- **Was:** `S1-KNW-04`, `S1-KNW-10`, `S1-KNW-11`, `S1-KNW-12`, `S1-KNW-19`, `C-03`, `S1-KNW-21`, `S1-KNW-16`, `S1-OUT-20`; on 14 December 2026 it took the steps S1.5-02, S1.5-03 and S1.5-04, but their two console parts, which went to S1.5-05

**Outcome.** The synthesis and recognition ports have cloud adapters with recorders, and a Story's text, normalised and carrying the dictionary's pronunciation hints, becomes a synthesis request. Preparation synthesises every Story in Russian and English in the voice the session chose and transcribes it back, and a corrected entry of the pronunciation dictionary regenerates every Narration it touches. The read side of a Story returns its Narration references with timings, and on the web a person plays each Story of a Route by hand with its text following the audio.

By the owner's decision of 14 December 2026 this step holds what were four, built in this order inside it: the speech adapters and the pronunciation dictionary (its own); Narration with back-transcription, the pronunciation editor and the listening harness (`S1.5-02`); the listening comparison of voices that waited for the owner (`S1.5-03`), which the session now makes by the accuracy of back-transcription and the harness; and the chosen voice applied, with listening on the web (`S1.5-04`). The console's two parts of those steps — the pronunciation editor and listening in the Dossier editor — stand in `S1.5-05`: with them this step would hold some forty tasks, more than one worker builds and proves at once. If no cloud speech key is present in `apps/api/.env`, the session may put a free local synthesis behind the same port — its own decision, recorded in the pull request — and narrate with it; the cloud voice then stays a change of a row of configuration.

**Contract first.** `PronunciationHint` and the synthesis request as `apps/api/src/ports/speech-synthesis/speech-synthesis.port.ts` defines them — any change to them is made and committed first; the pronunciation dictionary's interface in `knowledge.api.ts` (look up entries for a text and language, correct an entry, the event "entry corrected"). In `knowledge.api.ts`: the Narration (Story, language, content hash, word timings, mismatch flags), the synthesise and transcribe step signatures as the workflow calls them, and the progress of a regeneration. The read contract in `packages/contracts` gains the Narration blob hashes and timings, per Story and language, and the public or signed link by which the web player and the console's player fetch a Narration; a fixture Story with its Narration and timings that the client's and, in S1.5-05, the console's tests use; and the new workspace package of the listening harness in `pnpm-workspace.yaml` and `pnpm-lock.yaml`.

**Integration.** Run the normaliser and the dictionary's hints through the replayed synthesis adapter in both hint modes; put the player on the Route Page of S1.2-04, its Outing view and the Story page of S1.4-09; regenerate the fixed town's Narrations in the chosen voice on replay; run the browser test below.

**Done when**

- For a fixture Story containing a name with a dictionary entry, the normalised text and its hints go through the replay adapter of the synthesis port, and the request carries the hint in the configured mode, SSML or respelling (integration test).
- The listening harness has synthesised every line of its material in every candidate voice the free tiers reach — and in the free local synthesis, if the session put one behind the port — with and without hints, and `docs/checks/S1.5-03-listening-comparison.md` names the voice chosen per language, with the accuracy of back-transcription of each candidate, and answers with counts whether hints changed what was transcribed and how often stress in ordinary words was wrong.
- On the web build against the compose environment, a person opens the Route Page of a Route of the fixed town and plays a Story whose Narration was made in the chosen voice, and the highlighted text follows it (browser test).

#### api · Speech cloud adapters and recordings

- **Owns:** `apps/api/src/ports/speech-synthesis/**`, `apps/api/src/ports/speech-recognition/**`
- **Was:** `S1-KNW-04`
- **Needs:** The Text-to-Speech service enabled in the Google Cloud project of S1.4-01, the owner's application-default credentials on the developer's machine, and the owner's keys of any other provider as local configuration that is never committed.

**Goal.** `SpeechSynthesis` has a Google Cloud Text-to-Speech adapter that turns pronunciation hints into SSML (with respelling as the fallback inside the adapter). `SpeechRecognition` has a hosted Whisper adapter on Groq that returns word timings. Both have recorder modes and fault doubles.

**Tasks**

- [ ] Keep the provider and the voice of each language behind `SpeechSynthesis`, and the recogniser behind `SpeechRecognition`, in the same configuration that is data as the models of S1.4-01. Write the port, the recorder and the fault double so that an adapter for another provider — a paid one, when the owner says yes to it — is one file and one entry of that configuration (`NFR-39`).
- [ ] Write the synthesis adapter, which returns AAC mono in M4A and translates hints into `<phoneme>` or stressed spelling according to configuration.
- [ ] Implement the respelling fallback, switched by configuration, which keeps the displayed text unchanged.
- [ ] Write the recognition adapter, returning the text and word-level timings.
- [ ] Add recorder modes that write `recordings/speech-synthesis` and `recordings/speech-recognition` in the documented format.
- [ ] Add test doubles with failure, timeout and slow-answer modes.
- [ ] If no cloud speech key is present in `apps/api/.env`, put a free local synthesis — an open speech model run on this machine — behind the same port as its second adapter (ADR-0014, point 1), record the choice and its reasons in the pull request, and narrate with it; the cloud voice stays a change of a row of configuration (`NFR-39`).

**Lane done when**

- The fault-injection suite of ADR-0027 point 6 passes for both speech ports.
- The adapters pass tests against recorded HTTP exchanges, and the replay adapters serve the recorder's output unchanged.

**Owner only.** Enable the speech service and store the keys in `apps/api/.env`. It blocks nothing: the adapters are built on recordings, a real recording run uses whatever free-tier key is present, and without one the free local synthesis may stand in.

#### api · Pronunciation dictionary and text normalisation

- **Owns:** `apps/api/src/modules/knowledge/internal/pronunciation/**`, `apps/api/src/modules/knowledge/internal/normalisation/**`
- **Was:** `S1-KNW-10`, `S1-KNW-07`

**Goal.** Our own pronunciation dictionary holds, per entity and language, the stressed spelling and an optional phonetic reading. Text is normalised and the entries applied before synthesis, and a correction regenerates every affected Narration.

**Tasks**

- [ ] Add the dictionary table (entity, language, written form, stressed spelling, phonetic reading, origin, unknown-stress flag) and per-Story overrides for an ordinary word.
- [ ] Seed entries from the stress marks in the lead of Russian articles where present. Otherwise flag the stress as unknown, which marks the Story for listening.
- [ ] Seed pronunciation dictionary entries for the names that Preparation proposes (S1.4-03), through the dictionary's interface.
- [ ] Write the normaliser for numbers, dates, years, Roman numerals and abbreviations in Russian and English.
- [ ] Apply entries as `PronunciationHint`s to the synthesis request.
- [ ] On a correction, find every Narration that contains the entity and enqueue its regeneration.

**Lane done when**

- A test changes one entry and finds exactly the Narrations containing that entity enqueued for regeneration.
- The normaliser turns the abbreviation-and-numbers line of the listening material (report 06 §8.3, line 26) into the expected spoken text.

#### api · Narration and back-transcription, in the Preparation workflow

- **Owns:** `apps/api/src/modules/knowledge/internal/narration/**`, `apps/api/src/modules/knowledge/internal/preparation/**`
- **Was:** `S1-KNW-11`, `S1-KNW-12`
- **Needs:** The `ObjectStore` port (private bucket).

**Goal.** Every Story has a Narration in Russian and English, stored content-addressed in the private bucket. Each Narration is transcribed back, its word timings are stored, and mismatches with the text are flagged for the Curator. The Preparation workflow of S1.4-03 gains the synthesise and transcribe steps.

**Tasks**

- [ ] Write the synthesis step per Story and language, stopping at the synthesis budget.
- [ ] Store audio under its content hash, so a repeated step overwrites nothing.
- [ ] Write the back-transcription step and store word timings with the Narration for the text that follows the audio.
- [ ] Compare the transcript with the normalised text and flag mismatching words for the Curator.
- [ ] Keep the Story text always alongside the Narration in the read model.
- [ ] Add the synthesise and transcribe steps to the Preparation workflow, after the statement check.

**Lane done when**

- On replay, each fixture Story has a Narration in both languages, with timings, in the local private bucket.
- A recorded transcript with a substituted name produces one flag.
- A synthesis budget of zero stops the step and leaves the Story with text and no audio.
- The Preparation suite of ADR-0027 point 7 passes again with the synthesise and transcribe steps in the workflow.

#### tools · Listening comparison material and harness

- **Owns:** `tools/listening-comparison/**`
- **Was:** `S1-KNW-19`

**Goal.** A command synthesises the thirty lines of report 06 §8.3 in each candidate voice — the Google voice families, and any voice of another provider the owner agreed to try — with and without pronunciation hints. It writes a blind listening set: audio files under shuffled names, a marking sheet (CSV) and a separate key file. Files from an open model that the owner supplies are shuffled in the same way.

**Tasks**

- [ ] Let the listening set take samples of any provider beside the free voices — a paid one the owner agreed to try, an open model — under the same shuffled names, so that quality is compared by ear before money is spent. Name the paid candidates worth hearing, with what narrating the first city would cost in each, in "Proposals for the owner". Keep the harness as a tool for every later change of voice.
- [ ] Add the thirty lines with their sourced stresses as a data file.
- [ ] Write the harness to synthesise each line per voice family, with hints on and off, within the free quota, and cap the characters.
- [ ] Write the blind set: shuffled file names, a marking sheet, and the key in a separate file that the harness reveals only after marking. Build no page: this is data only.
- [ ] Test it on replayed audio.
- [ ] Score each candidate by back-transcription: transcribe every line back through the recognition port and count the names, stresses and numbers transcribed wrong, beside the share of the free quota it used — the measure by which the session chooses the voice (moved from the check S1.5-03).
- [ ] Run the synthesis of the lines with names of Places in each candidate voice family the free tiers reach, with and without pronunciation hints, inside the free quota — and in the free local synthesis, if the session put one behind the port. A paid voice is not synthesised: name it in "Proposals for the owner" with what narrating the first city would cost, if it sounds noticeably better in its published samples.
- [ ] Record the outcome in `docs/checks/S1.5-03-listening-comparison.md`: the family chosen per language and why, the accuracy of back-transcription of each candidate, whether hints changed what was transcribed, how often stress in ordinary words was wrong.
- [ ] If stress in ordinary words is wrong too often, add to this plan, before S1.5-05, the step of the automatic stress — the small Python job ADR-0003, point 7 names as the one case that brings Python back — and say so in the change log.

**Lane done when**

- The set is built from replayed audio with no network, and neither the file names nor the sheet reveal the key.

**Owner only.** Producing samples of other open models, listening to the blind set and marking it, if the owner wishes; the cloud account the voices are synthesised with; which paid voices, if any, are bought for a comparison, and whether the chosen voice may cost money. None of it blocks anything — the session chooses by back-transcription and the harness, on free voices.

#### api · Chosen voice and Narration references

- **Owns:** `apps/api/src/modules/knowledge/internal/read-side/**`, `apps/api/src/ports/speech-synthesis/**`
- **Was:** `S1-KNW-21`, `S1-KNW-16`

**Goal.** The voice family and hint mode the session chose (above) are the configuration of synthesis, the fixed town's speech recordings are regenerated to match, and the read side of a Story also returns its Narration references with timings.

**Tasks**

- [ ] Set the voice per language and the hint mode (SSML or respelling) the session chose by the harness — as rows of the configuration table of S1.4-01 and in its file of defaults, not in code.
- [ ] Replace the synthetic speech recordings the fixed town's tests rely on with ones made in the chosen voices.
- [ ] Return with each Story the Narration blob hashes and timings of the read contract, withheld with the Story.

**Lane done when**

- Every suite passes with the voice configuration on replay, and the configuration names the voices recorded in `docs/checks/S1.5-03-listening-comparison.md`.

#### client · Manual play of Stories on the web

- **Owns:** `apps/mobile/src/web/story-player/**`
- **Was:** `S1-OUT-20`
- **Needs:** Public or signed links to Narrations, and Story texts with word timings.

**Goal.** On the web a person sees the Route and plays each Story by hand with its text following the audio. Nothing starts by itself, and there is no offline work.

**Tasks**

- [ ] Add a play control per stop on the Route Page and its Outing view, using the web side of the playback interface.
- [ ] Show the text in step with the audio, with speed and rewind.
- [ ] Show the automatic Outing and offline use as "available in the app", not hidden.
- [ ] Respect entitlements for Narrations through the single entitlement check.

**Lane done when**

- A browser test plays a fixture Story by hand and the highlighted text follows it.
- The automated WCAG 2.2 AA check passes on the page with the player.

### S1.5-02 · Narration with back-transcription; the pronunciation editor; the listening harness

- **Status:** dropped
- **Kind:** build
- **Depends on:** S1.5-01
- **Requirements:** —
- **Decisions:** ADR-0014 (points 2–8), ADR-0010 (points 3, 5), ADR-0012 (points 1, 2, 7, 8, 9, 11), ADR-0027 (point 7)
- **Dropped:** merged on 14 December 2026, by the owner's decision that the rest of stage S1 becomes fewer steps, merged by outcome, with what a person sees first. Its outcome, contract, "Done when", its three parts and their "Owner only" went to S1.5-01 — but the pronunciation editor with its line of "Done when", which went to S1.5-05 — with its requirements (`KNW-1`, `KNW-2`, `KNW-3`, `KNW-11`, `KNW-12`, `KNW-13`, `NFR-39` to S1.5-01, `CUR-3` to S1.5-05); none was lost.
- **Was:** —

**Outcome.** Merged into S1.5-01 and S1.5-05; see "Dropped".

**Done when**

- Nothing: the lines of this step are in S1.5-01 and S1.5-05.

- [ ] Nothing to do: see S1.5-01 and S1.5-05.

### S1.5-03 · check: the listening comparison of voices

- **Status:** dropped
- **Kind:** check
- **Depends on:** S1.5-01
- **Requirements:** —
- **Decisions:** ADR-0014 (points 6 and 8), ADR-0003 (point 7)
- **Dropped:** the owner's rule of 14 December 2026 — the session chooses the voice by the accuracy of back-transcription and the listening harness, in S1.5-01. Its tasks and "Done when" went whole to S1.5-01; a check holds no requirement, so none was lost.
- **Was:** —

**Outcome.** Made by the session in S1.5-01; see "Dropped".

**Done when**

- Nothing: the lines of this check are in S1.5-01.

- [ ] Nothing to do: see S1.5-01.

### S1.5-04 · The chosen voice applied; listening in the console and on the web

- **Status:** dropped
- **Kind:** build
- **Depends on:** S1.5-01
- **Requirements:** —
- **Decisions:** ADR-0014 (points 6, 8), ADR-0013 (point 1), ADR-0016 (point 1), ADR-0025, ADR-0012 (point 9), ADR-0007 (point 1), ADR-0005 (point 2)
- **Dropped:** merged on 14 December 2026, by the owner's decision that the rest of stage S1 becomes fewer steps, merged by outcome, with what a person sees first. Its outcome, contract, "Done when", its three parts and their "Owner only" went to S1.5-01 — but listening in the Dossier editor, which went to S1.5-05 — with its requirements (`KNW-11`, `KNW-12`, `KNW-16`, `NFR-20`, `OUT-20`, `NFR-27` to S1.5-01, `CUR-2` to S1.5-05); none was lost.
- **Was:** —

**Outcome.** Merged into S1.5-01 and S1.5-05; see "Dropped".

**Done when**

- Nothing: the lines of this step are in S1.5-01 and S1.5-05.

- [ ] Nothing to do: see S1.5-01 and S1.5-05.

### S1.5-05 · The Curator's listening, introductions, finales and bridges, and the first city narrated

- **Status:** todo
- **Kind:** build
- **Depends on:** S1.5-01, S1.4-03, S1.4-06, S1.4-09, S1.3-05, S1.2-02, S0.1-99, S1.0-07
- **Requirements:** `KNW-1`, `KNW-7`, `KNW-11`, `KNW-12`, `KNW-13`, `KNW-19`, `CUR-2`, `CUR-3`, `NFR-22`
- **Decisions:** ADR-0016 (points 1–5), ADR-0013, ADR-0014, ADR-0012, ADR-0024 (spending envelope), ADR-0025
- **Was:** `S1-KNW-17`, `S1-KNW-22`, `S1-CUR-09`, `S1-CUR-08` (part); on 14 December 2026 it took the whole of the step S1.5-06, and the console's parts of S1.5-02 and S1.5-04
- **Needs:** The local environment with the worker, and the free-tier keys of the speech providers in `apps/api/.env` when they are there.

**Outcome.** A Curator corrects a pronunciation in the console and the affected Narrations are regenerated, and listens to a Narration with its text and its back-transcription flags in the Dossier editor. The connective phrases exist voiced in both languages, and for a chosen Route the worker prepares a checked and voiced introduction and finale, ready for the Route Pack. The Stories of the first city's prepared area are narrated in the local environment in the chosen voice, inside the monthly budgets and the free quota of synthesis. With no key present, the step closes on the recorded doubles, and the real run becomes an "Owner only" line of S1.9-99.

By the owner's decision of 14 December 2026 this step holds what were two: introductions, finales and bridge connectives (its own) and the Narration of the first city (`S1.5-06`), under the rule of keys of S1.4-06. It also holds the console's parts of the steps `S1.5-01` took — the pronunciation editor (`S1.5-02`) and listening in the Dossier editor (`S1.5-04`) — so that `S1.5-01` stays what one worker builds and proves at once; the Curator corrects the names of the first city here, where it is narrated.

**Contract first.** The console's endpoints of the pronunciation editor and of regenerating and listening to a Narration in the Dossier editor in `packages/contracts`.

**Integration.** Wire the editor's endpoints to the dictionary and to the regeneration of `S1.5-01`, and walk the correction below end to end.

**Done when**

- On replay, a correction made in the console's pronunciation editor regenerates, through the Preparation workflow, the Narration of the fixed town's Story that contains the name, and the new Narration has its word timings and the new hint in its request (integration test through the console API).
- When a Route of the fixed town is saved to the collection on replay, its introduction and finale are prepared in both languages and readable through the knowledge module's interface with their Route version (integration test).
- With a free-tier key present, or the free local synthesis of S1.5-01: the console shows cost per Place and component, speech included, for the narrated Places of the first city, no budget was exceeded, and the measured figures of speech are written down beside the estimates. Without either: the step says so in its pull request, and the real run is an "Owner only" line of S1.9-99.

#### api · Introductions, finales and bridge connectives

- **Owns:** `apps/api/src/modules/knowledge/internal/route-stories/**`, `apps/api/src/modules/knowledge/internal/connectives/**`
- **Was:** `S1-KNW-17`
- **Needs:** The planning track signals that a Route was chosen (with its version and Places); the Route Pack track adds the results to the Pack; the notification outbox tells the person that Stories are ready (`NTF-1`).

**Goal.** A fixed set of connective phrases is voiced once per language. For a chosen Route, the worker generates, checks and voices an introduction and a finale from the facts of its Places, leaving out sensitive unverified Places.

**Tasks**

- [ ] Write the connective phrases per language as data, marked non-factual, and synthesise them once.
- [ ] Add the Route workflow: generate the introduction and finale from the Places' facts, check them, synthesise them, and hand them to the Route Pack.
- [ ] Leave the facts of sensitive unverified Places out of both.
- [ ] Mark the result as tied to its Route version, so that a changed Route falls back to assembled ones.

**Lane done when**

- For a replayed chosen Route of the fixed town, the introduction and finale exist in both languages with Narration, and none cites a fact of the sensitive unverified Place.
- Their cost is recorded per Route in the ledger.

#### console · Pronunciation editor

- **Owns:** `apps/console/src/screens/pronunciation/**`, `apps/api/src/modules/knowledge/internal/console/pronunciation/**`
- **Was:** `S1-CUR-09`

**Goal.** A Curator finds entries by entity and language, edits the stressed spelling or phonetic reading, plays a preview, and saves. Affected Narrations are regenerated, and back-transcription mismatches and unknown stresses are listed for review.

**Tasks**

- [ ] Add the entry list with filters (unknown stress, flagged by back-transcription).
- [ ] Add the editor with playback of a preview synthesis, which counts against the synthesis budget.
- [ ] Save, then show the Narrations enqueued for regeneration and their progress.
- [ ] Add a per-Story ordinary-word override.

**Lane done when**

- An integration test corrects an entry on replay and finds the regenerated Narration's request carrying the new hint (acceptance of §4.4, the audible check being the owner's).

#### console · Listening in the Dossier editor

- **Owns:** `apps/console/src/screens/dossier-editor/**`, `apps/api/src/modules/knowledge/internal/console/dossier-editor/**`
- **Was:** `S1-CUR-08`

**Goal.** In the Dossier editor a Curator regenerates the Narration of a Place and listens to it with the text.

**Tasks**

- [ ] Add regenerating the Narration for this Place, the Narration player with following text, and back-transcription flags.

#### data · Narration of the first city

- **Was:** `S1-KNW-22`
- **Needs:** The local environment with the worker, and the free-tier keys of the speech providers in `apps/api/.env` when they are there.

**Tasks**

- [ ] Start the Narration of the first area's Stories from the console and let synthesis follow the free quota; with no key and no free local synthesis, record in the pull request that the run waits for the owner, and add it to the "Owner only" of S1.9-99.
- [ ] Measure the cost of speech per Place and the size of the stored audio, and record them beside the estimates of ADR-0014 and ADR-0010.

**Owner only.** Listening to the Narrations flagged for listening is the Curator's work, done by the owner; it blocks nothing.

### S1.5-06 · Narration of the first city

- **Status:** dropped
- **Kind:** build
- **Depends on:** S1.5-05
- **Requirements:** —
- **Decisions:** ADR-0012, ADR-0024 (spending envelope), ADR-0014 (point 8)
- **Dropped:** merged on 14 December 2026, by the owner's decision that the rest of stage S1 becomes fewer steps, merged by outcome, with what a person sees first. Its outcome, "Needs", "Done when", tasks and "Owner only" went whole to S1.5-05, with its requirements (`KNW-1`, `KNW-11`, `KNW-19`, `NFR-22`); none was lost.
- **Was:** —

**Outcome.** Merged into S1.5-05; see "Dropped".

**Done when**

- Nothing: the lines of this step are in S1.5-05.

- [ ] Nothing to do: see S1.5-05.

### S1.5-99 · Gate: closing S1.5

- **Status:** dropped
- **Kind:** gate
- **Depends on:** S1.5-01, S1.5-05
- **Requirements:** —
- **Dropped:** the owner's decision of 14 December 2026 — one gate at the end of S1, `S1.9-99`; the front review of these screens moves there.

**Outcome.** None of its own: S1.5 ends when its last build step is done, and the front review of its screens is part of `S1.9-99`.

**Done when**

- Nothing: what this gate's front review was to look at is listed in `S1.9-99`.

**Tasks**

- [ ] Nothing to do: see `S1.9-99`.

## S1.6 — The guided Outing

This increment turns the engine that S1.3-10 built for the device check into the Outing a person takes with the phone in a pocket. By the owner's decision of 14 December 2026 it is two build steps, built on the TypeScript engine of S1.3-10 without waiting for the device check of S1.3-11: the native engine that a failed check would call for moved to the end of the stage, as `S1.9-01`. First the Route Pack — its manifest on the server and its download on the device — with the Outing screen and its lifecycle, the Outing's state on the device and its Visits on the server, the estimate of a leg from the person's position that both the pre-Start re-timing and replanning use, and the list of past Outings on every device with the merge of a Guest's Outings, which moved here from `S1.8-01` because Outings first exist here (S1.6-02). Then the guide on the walk: Guided and Quiet Mode with Story playback and the battery, bridges, the introduction and the finale, replanning on the device, the entitlement snapshot that lets downloaded content play without a network, and what happens when the network drops (S1.6-04). The field protocol — the tools with which the owner walks the reference Outing and calibrates from it — comes after stage S1, with the imitation of the cloud (`S2.0-12`).

The Route Pack holds no map and no street network until S4 (`OUT-23`): map tiles come from the public bucket as on the web, a leg from the person's position is estimated on the device and stays an estimate — nothing about it is sent to the server (ADR-0009, point 11) — and a leg between two Places that replanning created is drawn straight until the server supplies its walking line. Straying and the way back (`OUT-12`) and the whole Outing in airplane mode are S4's. At the end of this increment an Outing on a Route of the first city, driven by a recorded track in the emulator with the screen off, runs to its end: Stories start by themselves, bridges play between Places, a skip or "40 minutes left" is replanned on the phone, and the guide keeps working when the network drops.

**Outcome.** In the local environment, an Outing on a Route of the first city, driven by a recorded track with the screen off, runs to its end: Stories start by themselves at the Places, bridges play between them, a skip or "40 minutes left" replans on the phone, and the guide keeps working when the network drops; and a person sees their past Outings on every device and on the web.

<!-- generated:increment S1.6 -->
<!-- prettier-ignore-start -->
```mermaid
flowchart LR
  classDef done fill:#d3f9d8,stroke:#2b8a3e,color:#000
  classDef progress fill:#fff3bf,stroke:#e67700,color:#000
  classDef blocked fill:#ffe3e3,stroke:#c92a2a,color:#000
  classDef todo fill:#f1f3f5,stroke:#868e96,color:#000
  classDef outside fill:#ffffff,stroke:#868e96,stroke-dasharray:4 3,color:#000
  S1_6_02["<b>S1.6-02</b><br/>The Route Pack, the Outing screen and its lifecycle, and past Outings"]:::todo
  S1_6_03["<b>S1.6-03</b><br/>The Outing screen and its lifecycle"]:::outside
  S1_6_04["<b>S1.6-04</b><br/>The guide on the walk"]:::todo
  S1_6_05["<b>S1.6-05</b><br/>Bridges, the introduction and the finale; replanning on the device"]:::outside
  S1_6_06["<b>S1.6-06</b><br/>When the network drops"]:::outside
  S1_6_99{{"<b>S1.6-99</b><br/>Gate: closing S1.6"}}:::outside
  S0_1_99(["S0.1-99"]):::outside
  S1_0_06(["S1.0-06"]):::outside
  S1_0_07(["S1.0-07"]):::outside
  S1_1_01(["S1.1-01"]):::outside
  S1_1_05(["S1.1-05"]):::outside
  S1_1_07(["S1.1-07"]):::outside
  S1_1_09(["S1.1-09"]):::outside
  S1_10_01(["S1.10-01"]):::outside
  S1_2_01(["S1.2-01"]):::outside
  S1_2_02(["S1.2-02"]):::outside
  S1_3_10(["S1.3-10"]):::outside
  S1_4_01(["S1.4-01"]):::outside
  S1_4_09(["S1.4-09"]):::outside
  S1_5_01(["S1.5-01"]):::outside
  S1_5_05(["S1.5-05"]):::outside
  S1_8_01(["S1.8-01"]):::outside
  S1_5_01 --> S1_6_02
  S1_5_05 --> S1_6_02
  S1_4_01 --> S1_6_02
  S1_4_09 --> S1_6_02
  S1_10_01 --> S1_6_02
  S1_8_01 --> S1_6_02
  S1_3_10 --> S1_6_02
  S1_2_01 --> S1_6_02
  S1_2_02 --> S1_6_02
  S1_1_07 --> S1_6_02
  S1_1_09 --> S1_6_02
  S1_1_01 --> S1_6_02
  S1_0_06 --> S1_6_02
  S1_0_07 --> S1_6_02
  S0_1_99 --> S1_6_02
  S1_6_02 --> S1_6_03
  S1_6_02 --> S1_6_04
  S1_5_01 --> S1_6_04
  S1_5_05 --> S1_6_04
  S1_4_01 --> S1_6_04
  S1_4_09 --> S1_6_04
  S1_3_10 --> S1_6_04
  S1_2_01 --> S1_6_04
  S1_2_02 --> S1_6_04
  S1_1_05 --> S1_6_04
  S1_1_07 --> S1_6_04
  S1_0_07 --> S1_6_04
  S0_1_99 --> S1_6_04
  S1_6_04 --> S1_6_05
  S1_6_04 --> S1_6_06
  S1_6_02 --> S1_6_99
  S1_6_04 --> S1_6_99
```
<!-- prettier-ignore-end -->
<!-- /generated -->

### S1.6-02 · The Route Pack, the Outing screen and its lifecycle, and past Outings

- **Status:** todo
- **Kind:** build
- **Depends on:** S1.5-01, S1.5-05, S1.4-01, S1.4-09, S1.10-01, S1.8-01, S1.3-10, S1.2-01, S1.2-02, S1.1-07, S1.1-09, S1.1-01, S1.0-06, S1.0-07, S0.1-99
- **Requirements:** `OUT-1`, `OUT-2`, `OUT-8`, `OUT-13`, `OUT-14`, `OUT-15`, `OUT-18`, `OUT-19`, `RTE-12`, `RTE-19`, `NFR-8`, `NFR-10`, `NFR-24`, `NFR-27`, `PTY-1`, `ACC-4`, `ACC-5`, `ACC-10`
- **Decisions:** ADR-0010 (points 3, 5), ADR-0009 (points 5, 11), ADR-0016 (points 3–5), ADR-0029 (points 4, 5), ADR-0022 (point 4), ADR-0005 (points 4, 5), ADR-0017 (points 2–5), ADR-0003 (point 5), ADR-0026, ADR-0006 (point 11), ADR-0019 (point 5)
- **Was:** `S1-OUT-11`, `S1-OUT-12`, `S1-OUT-08` (part), `S1-OUT-09` (part), `S1-OUT-13`, `S1-ACC-07`, `S1-ACC-06` (part); on 14 December 2026 it took the step S1.6-03 but the base of the Outings module, which went to S1.10-01, and the past Outings of S1.8-01; its entitlement snapshot went to S1.6-04

**Outcome.** For a saved Route version the server returns a manifest of its Route Pack — Narrations, texts, sources, photos, bridge fragments, spare Places, travel times and the day's opening intervals — and the device downloads only what it lacks and verifies every blob. A person starts an Outing by an explicit tap after a plain-words check, sees the position, the next Place, the remaining distance along the walking line and time, and progress, can pause, resume and finish early, and Visits are journalled; a leg from the person's position is timed by the estimate of ADR-0009 point 11. The Outing's state survives a kill and a restart, the detailed track stays on the device for at most 30 days, and the server records the Outing's lifecycle and its Visits through the journal intake. A person sees their past Outings on every device and on the web, and a Guest's Outings join the account they sign in to.

By the owner's decision of 14 December 2026 this step holds what were two — the Route Pack (its own) and the Outing screen with its lifecycle (`S1.6-03`) — and the list of past Outings with the Outings module's part of the merge, moved from `S1.8-01`. Two pieces left it so that it stays what one worker builds and proves at once: the base of the `outings` module, which the Party needs first (`S1.10-01`), and the signed entitlement snapshot, which belongs with the Outing without a network (`S1.6-04`).

**Contract first.** The session commits before the parts are built: the manifest of the Route Pack in `packages/contracts` (the first task of the manifest part), versioned so that S4 adds kinds of blob — the map extract and the graph cut of `OUT-23` — without restructuring it (§7.3), with the slot of the entitlement snapshot that `S1.6-04` fills; the Route Pack's place in the `outings` module that `S1.10-01` created; the signature of the estimate (a position, the person's pace, the Route Pack's matrix and the coordinates of its stops and spare Places in; an integer travel time and the stop it was taken from out); in `packages/contracts` the mark of a leg as estimated and of a Route version as holding an estimated leg, the journal entry types of the Outing — Visit, skip, shorten, extend, Break inserted, Outing started, paused, finished — with no field that can hold a coordinate (the schema test of S1.2-01 covers them), and the paged endpoint of past Outings; the device migration of the Outing state, the Visits and the track table in `apps/mobile/src/storage/migrations.ts`; the migration of the Visits on the server; and the texts of the Outing and past-Outings screens in `packages/i18n`.

**Integration.** Wire the download so that a usable Pack is recorded on the device for the Outing state to read as Packed; call the estimate from the pre-Start re-timing; add the Outing and Visit handlers to the interface of the `outings` module and register them on the journal intake; register the Outings module's handler of "person merged"; link "past Outings" from the Profile tab; and run the end-to-end tests, the exactly-once suite with Visits and skips, and the two-device scenario below.

**Done when**

- In the compose environment, a fixture Route of the fixed town is saved, its manifest is requested, the device downloads the Pack, verifies every hash and marks it usable (end-to-end test). Playing a downloaded Narration with the network cut, under the snapshot issued with the manifest, is a line of `S1.6-04`.
- The size of the Pack without the map is printed and recorded for `NFR-8`.
- An Outing scripted on the device, killed mid-step and restored, delivers each of its entries to the server exactly once (part of the exactly-once suite).
- In the Android emulator, a test Outing whose start was taken from the person's position is re-timed by the estimate before Start, marked as holding an estimated leg, accepted by the verifier, and taken from Start to Finished by a played-back track (end-to-end test).
- A Guest with saved Routes and a finished Outing on one device signs in to an existing account, accepts the merge, and on a second device sees every Route once, the Profile choice offered, and the Outing in the list of past Outings, once (scenario test; moved from `S1.8-01`).

#### api · The Route Pack on the server

- **Owns:** `apps/api/src/modules/outings/internal/route-pack/**`, `apps/api/integration/route-pack/**`
- **Was:** `S1-OUT-11`
- **Needs:** The `ObjectStore` port with signed links. The entitlement check "Route Packs"; the signed entitlement snapshot fills its slot in `S1.6-04`. Narrations with word timings, Story texts and sources per language, photos with attribution, bridge fragments and connectives, and introductions and finales when ready.

**Goal.** `GET /api/routes/{id}/versions/{v}/pack` returns a manifest that lists every blob of the Route Pack by hash, with signed links, its total size and the date its hours were re-checked.

**Tasks**

- [ ] Define the manifest in `contracts`. It lists, each blob by hash and size:
  - Narrations and texts with word timings per language;
  - sources;
  - photos with attribution;
  - bridge fragments and connective phrases;
  - the introduction and finale if ready;
  - the spare Places with their candidate data, and beside it the coordinates of the stops and of the spare Places — for the map and for the estimate of a leg from the person's position; they never enter the planning problem;
  - the matrix around the Route and the spares, complete over them: a pair that the city's sparse matrix leaves out is computed when the Pack is built, so that replanning can time any order of them (ADR-0009, point 5);
  - the opening intervals for the day of the Outing;
  - the slot of the entitlement snapshot, which `S1.6-04` fills.
- [ ] Choose the spare Places by a fixed rule from the preselection of the Route's request within the walking cut-off of the matrix, and record the rule in the planner configuration.
- [ ] Build and store the content-addressed blobs that are per Route (matrix, intervals). Blobs already stored are not written again.
- [ ] Re-check the status and hours of the Route's Places when the manifest is requested, and store the check date (`RTE-12`).
- [ ] Check the entitlement for Route Packs through the single entitlement function. Issue new signed links when a download resumes.
- [ ] Report the total size. Refuse with a stable code a Pack that would exceed 150 MB.
- [ ] Measure the size of a Route Pack of the first city with and without audio, and record it beside the estimate of ADR-0010 (`NFR-8`: without the map the size is measured, not bounded).

**Lane done when**

- For a fixture Route of three hours, the manifest lists every kind of blob above, and every hash matches its blob (integration test).
- The reported size of the fixture Pack is printed and is at most 150 MB.
- A person without the entitlement is refused with the stable code. With open access on, they are not.

#### client · Route Pack download and verification on the device

- **Owns:** `apps/mobile/src/route-pack/**`
- **Was:** `S1-OUT-12`

**Goal.** The device downloads only the blobs it lacks, resumes after interruption, verifies every hash, and marks the Pack usable only when complete. The size is shown first, with a Wi-Fi-only option.

**Tasks**

- [ ] Add a content-addressed blob store on the device, shared between Routes.
- [ ] Compute the size of what is missing before download and expose it, with a Wi-Fi-only setting, to the interface (the screen is built below).
- [ ] Download with resumption: on interruption or expired links, fetch a fresh manifest and continue from what was stored.
- [ ] Verify each blob's hash, and mark the Pack usable only when all are present and verified. Record the Pack as usable on the device; the Outing state (below) reads that as Packed.
- [ ] Delete a Pack, keeping blobs that other Packs still use.

**Lane done when**

- A test interrupts the download at random points 100 times and always ends with a complete, verified Pack and no blob fetched twice after it was stored.
- A blob with a wrong hash is never marked usable (named test).
- A second Pack sharing a Narration does not download it again (named test).

#### client · Outing screen and lifecycle

- **Owns:** `apps/mobile/src/screens/outing/**`, `apps/mobile/src/screens/OutingScreen.tsx`, `apps/mobile/src/app/(tabs)/outing.tsx`, `apps/mobile/src/outing/lifecycle/**`, `apps/mobile/e2e/outing-screen/**`
- **Was:** `S1-OUT-13`

**Goal.** A person starts an Outing by an explicit tap after a plain-words check, sees position, next Place, remaining distance and time, whether they will reach it before it closes, and progress. They can pause, resume and finish early, and Visits are journalled.

**Tasks**

- [ ] Build the screen from the components of S1.0-07, adding those that this screen alone needs (`NFR-24`, `NFR-27`).
- [ ] Before Start, re-time the first and the last leg of the Route from the true position (ADR-0006, point 11).
- [ ] Run a pre-Start check of the Route Pack, the audio output and the location permission, and say in plain words what is missing. Show the Pack's size and the Wi-Fi-only choice before download.
- [ ] Show position, the next Place, remaining distance along the walking line of the leg (`RTE-19`) and time, and "you will (not) reach it before it closes" from the Pack's intervals in the city's time zone.
- [ ] Show progress along the Route at all times.
- [ ] Add pause, resume and finish early. Mark an Outing Abandoned after no activity for the configured time.
- [ ] Turn Visit events into journal entries. Offer marking a Place by hand.
- [ ] If the person starts far from the planned start, offer to replan from here (hand over to the replanning of S1.6-04).

**Lane done when**

- In the Android emulator, a played-back track takes a test Outing from Start to Finished, with Visits journalled and progress shown (end-to-end test).
- Killing the app mid-Outing and reopening it resumes at the same stop (emulator test).
- Times shown are in the city's time zone when the device is set to another (unit test).

**Owner only.** Walk a test Outing with the screen locked.

#### client · The estimate of a leg from the person's position

- **Owns:** `apps/mobile/src/outing/estimate/**`
- **Was:** —

**Goal.** Until S4 the device has no street graph: a leg that starts at the person's position is estimated from the Route Pack, and the Route version says so (ADR-0009, point 11).

**Tasks**

- [ ] Estimate a leg that starts at the person's position without a graph: the stored travel time from the nearest stop or spare Place of the Route Pack, plus the straight distance to that Place walked at the person's pace with a fixed detour factor taken from configuration. Integer arithmetic over coordinates, outside `routing`.
- [ ] Mark the resulting Route version as holding an estimated leg, and the leg as estimated; the verifier checks it like any other.

**Lane done when**

- On fixture positions, the estimate equals the rule of ADR-0009 point 11 computed by hand, uses integers only, and marks the version (unit test).

#### client · Outing state and the track on the device

- **Owns:** `apps/mobile/src/outing/state/**`, `apps/mobile/src/outing/track/**`
- **Was:** `S1-OUT-08` (part)
- **Needs:**
  - Identity of the Guest or User, carried by journal entries.
  - The journal sender of S1.2-01 and the entry types of the Outing.

**Goal.** The device keeps every Outing's state in SQLite and restores the Outing exactly after a kill. The detailed track stays on the device for at most 30 days.

**Tasks**

- [ ] Model an Outing on the device: belongs to a Party with one Organizer; has a Travel Mode, a Route version and a mode (Guided or Quiet); follows the lifecycle of §3.4 (Chosen, Packed, InProgress, Paused, Finished, Abandoned).
- [ ] Persist the current stop, the Story and the position within it at every change, and restore them at start-up.
- [ ] Write the Outing's started, paused and finished entries to the journal through the sender of S1.2-01.
- [ ] Store the detailed track in its own table. Delete fixes older than 30 days at start-up and at the end of an Outing, and give the person a "delete my track" action.

**Lane done when**

- A test kills the process (by abandoning the database handle mid-transaction) at every step of a scripted Outing and restores the same stop, Story and position.
- A test advances the clock 31 days and finds no older fix. "Delete my track" leaves none.

#### api · The Outings module: the lifecycle and the Visits

- **Owns:** `apps/api/src/modules/outings/internal/outings/**`, `apps/api/migrations/**`, `tools/journal-suite/**`
- **Was:** `S1-OUT-09` (part)
- **Needs:**
  - The `outings` module with the Outing and its Party, of `S1.10-01`.
  - The journal intake of S1.2-01, with its registry of handlers.
  - The Route versions of the planning module, by identifier through its interface.
  - The error envelope and minimum client version.

**Goal.** The outings module records the lifecycle of an Outing and its Visits without coordinates, from the journal entries the intake hands to it. The module itself, the Outing as a planned event, its Party, the read endpoint of a person's Outings and Outings kept when their Route is deleted are `S1.10-01`'s.

**Tasks**

- [ ] Add to the outings module the table of Visits (Place, time rounded to five minutes, method, share heard), beside the Outing and its Party of `S1.10-01`.
- [ ] Register handlers on the journal intake for Outing started, paused and finished, Visit and skip, applied idempotently.
- [ ] Add Visits and skips to the registry of the exactly-once suite.

**Lane done when**

- An Outing started, a Visit and a skip delivered twice are recorded once (integration test).
- A Visit holds a time rounded to five minutes and no coordinate (named test).
- The exactly-once suite passes over at least 200 generated scripts that include Visits and skips.

#### api · Past Outings, read through the API

- **Owns:** `apps/api/src/modules/outings/internal/history/**`
- **Was:** `S1-ACC-07`
- **Needs:** The Outings module with finished and abandoned Outings and their Visits on the server, delivered through the journal.

**Goal.** A person's past Outings — Route, date, duration, Places visited — are served by the Outings module's interface.

**Tasks**

- [ ] Add the read endpoint for a person's past Outings with paging, served by the Outings module's interface.

#### client · Past Outings on every device

- **Owns:** `apps/mobile/src/past-outings/**`, `apps/mobile/src/app/past-outings.tsx`, `apps/mobile/e2e/past-outings/**`
- **Was:** `S1-ACC-07`

**Goal.** A person sees a list of their past Outings — Route, date, duration, Places visited — on every device and on the web, read through the API and cached on the device.

**Tasks**

- [ ] Add the list screen in the mobile app and on the web, as the approved `routes` draws it (`past`), with its empty state, in both languages.
- [ ] Cache the list in the device's database; refresh on focus and after the journal delivers an Outing's end.
- [ ] Show a Guest's list from the device alone while offline.
- [ ] Test: an Outing finished on device A appears in the list on device B after a focus refresh; a Guest sees their list in airplane mode.

**Lane done when**

- The two-device test and the offline Guest test pass.

**Room to improve.** Filters by city and period; a link from each Outing to its Route Page.

#### api · The Outings module's part of the merge

- **Owns:** `apps/api/src/modules/outings/internal/merge/**`, `apps/api/integration/merge/**`
- **Was:** `S1-ACC-06` (part)

**Goal.** When a Guest signs in to an existing account and accepts the merge of `S1.8-01`, their Outings, Visits and Party memberships move into the account without loss or duplicates.

**Tasks**

- [ ] Register the `outings` module's handler of the domain event "person merged (from, into)" of `S1.8-01`, in the same unit of work as the other modules': every Outing, Visit and Party membership of the Guest moves to the account once, and a second merge with the same identities changes nothing.

### S1.6-03 · The Outing screen and its lifecycle

- **Status:** dropped
- **Kind:** build
- **Depends on:** S1.6-02
- **Requirements:** —
- **Decisions:** ADR-0005 (points 4, 5), ADR-0029 (points 4, 5), ADR-0017 (points 2, 3), ADR-0003 (point 5), ADR-0026, ADR-0006 (point 11), ADR-0009 (point 11)
- **Dropped:** merged on 14 December 2026, by the owner's decision that the rest of stage S1 becomes fewer steps, merged by outcome, with what a person sees first. Its outcome, contract, "Done when", its four parts and their "Owner only" went to S1.6-02 — but the base of the Outings module (the module, its migration, the Outing and its Party, the read endpoint of a person's Outings, and Outings kept when their Route is deleted), which went to S1.10-01, where the Party first needs it — with its requirements (`OUT-1`, `OUT-2`, `OUT-8`, `OUT-13`, `OUT-18`, `OUT-19`, `NFR-10`, `PTY-1`, `RTE-19`, `NFR-24`, `NFR-27`); none was lost.
- **Was:** —

**Outcome.** Merged into S1.6-02 and S1.10-01; see "Dropped".

**Done when**

- Nothing: the lines of this step are in S1.6-02 and S1.10-01.

- [ ] Nothing to do: see S1.6-02 and S1.10-01.

### S1.6-04 · The guide on the walk

- **Status:** todo
- **Kind:** build
- **Depends on:** S1.6-02, S1.5-01, S1.5-05, S1.4-01, S1.4-09, S1.3-10, S1.2-01, S1.2-02, S1.1-05, S1.1-07, S1.0-07, S0.1-99
- **Requirements:** `OUT-4`, `OUT-5`, `OUT-6`, `OUT-7`, `OUT-9`, `OUT-10`, `OUT-11`, `OUT-15`, `OUT-17`, `RTE-19`, `ENT-6`, `NFR-10`, `NFR-11`, `NFR-25`, `NFR-27`, `I18N-1`
- **Decisions:** ADR-0005 (points 5, 6), ADR-0006 (points 1, 7, 11), ADR-0008 (point 3), ADR-0009 (points 5, 11), ADR-0014 (point 4), ADR-0015 (point 6), ADR-0016 (points 3–5), ADR-0017 (points 1, 4), ADR-0022 (point 5), ADR-0027 (point 6)
- **Was:** `S1-OUT-14`, `S1-OUT-19`, `S1-OUT-15`, `S1-OUT-16`, `S1-OUT-18`, `S1-ACC-09`; on 14 December 2026 it took the whole of the steps S1.6-05 and S1.6-06, and the entitlement snapshot of S1.6-02

**Outcome.** During an Outing, trigger events start Stories in Guided Mode and prompt in Quiet Mode, the text follows the audio, and the whole Outing can be done with the screen locked; an introduction, a bridge on every leg and a finale play; skip, shorten, extend, "Break now" and "replan from here" produce a verified Route version on the phone from the Route Pack, with a new leg between two Places drawn straight until the server, once the network is back, supplies its walking line, while a leg from the person's position stays an estimate and a straight segment; the app warns when the battery will not last and offers a saver mode; downloaded content plays without a network under a signed entitlement snapshot; and with the network cut after Start the guide, triggers, Visits and replanning keep working from the Route Pack, map tiles not yet loaded, Chat, shared positions and ask the guide are shown as unavailable, not hidden, and the app recovers when the network returns.

By the owner's decision of 14 December 2026 this step holds what were three — Guided and Quiet Mode with Story playback and the battery (its own), bridges with the introduction and the finale and replanning on the device (`S1.6-05`), and what happens when the network drops (`S1.6-06`) — and the signed entitlement snapshot of `S1.6-02`, which is what lets downloaded content play offline. It builds on the TypeScript engine of `S1.3-10`; the native engine, if the device check calls for it, is `S1.9-01`.

**Contract first.** The session commits before the parts are built: where the Outing screen of `S1.6-02` shows the player and the battery warning (two named slots), and the setting the saver mode exposes to playback (the map off, a dimmed screen, audio unchanged); the shape of a replanned Route version as the bridges read it (remaining stops, spare Places that joined, which legs are estimated); the journal entry of a Route version bound to an Outing as the server receives it — its stops in order and nothing of the person's position: a leg from the position is not in it (invariant 8, `NFR-14`); in the map component of S1.1-09, a leg without a walking line drawn as a straight segment; the snapshot schema in `packages/contracts`, the method of the `entitlements` interface that issues a signed snapshot for a person, and the public key of the compose environment for the device's tests.

**Integration.** Put the player and the battery warning into the Outing screen; feed every replanned version into the bridge assembly; put the signed snapshot into the manifest of `S1.6-02` and fetch it with the Profile on focus; and run a test Outing with saver mode on and the screen off, and the end-to-end checks below.

**Done when**

- In the Android emulator, a test Outing with a played-back track, the screen off and saver mode on plays every Story without a touch after Start, at the lower fix rate (end-to-end test).
- In the Android emulator with the network cut, a skip replans the Route, the next bridge names the new next Place, and the new leg is drawn straight; when the network returns, the walking line of the new leg arrives from the server and replaces the straight segment (end-to-end test).
- With the network cut after Start in the Android emulator, a map area not yet loaded is shown as unavailable in words, every Story plays, Visits are recorded and a skip is replanned; after the network returns the journal drains once (end-to-end test, the acceptance of §4.7).
- In the compose environment, the device plays a downloaded Narration with the network cut, honouring the snapshot issued with the manifest; a tampered snapshot is refused, and a grant stops granting at its end on a device that stayed offline (end-to-end and unit tests; moved from `S1.6-02`).

#### client · Guided Mode, Quiet Mode and Story playback

- **Owns:** `apps/mobile/src/outing/playback/**`, `apps/mobile/src/outing/audio/**`, `apps/mobile/src/screens/outing/story/**`, `apps/mobile/e2e/guided-mode/**`
- **Was:** `S1-OUT-14`
- **Needs:** Stories with "verified" or "not verified" status, sources per statement, "More" blocks with themes, and word timings. Correction and "liked" actions of the feedback track, which this screen offers (added in S2.0-13 and S2.0-14).

**Goal.** Trigger events drive Story playback in Guided Mode and prompts in Quiet Mode, switchable at any moment. The text follows the audio, and the whole Outing can be done with the screen locked after Start.

**Tasks**

- [ ] Build a playback queue fed by trigger events:
  - automatic start once per Place;
  - a queued next Story;
  - "tell me on the way";
  - "skipped — listen anyway?";
  - "Are you at …?";
  - a prompt for manual Places.
- [ ] Add a Guided or Quiet switch at any time. In Quiet Mode nothing starts by itself and a Story can still be started by hand. Add a separate switch for automatic start.
- [ ] Append "More" blocks whose theme the Profile likes. Offer the others on request.
- [ ] Show the Story text in step with the audio from the word timings, with speed and rewind. Make the text available to screen readers.
- [ ] Play in the Story language of the Profile. Show "generated automatically" and verified or not verified, with sources one tap away.

**Lane done when**

- In the Android emulator, a test Outing with a played-back track and the screen off plays every Story without a touch after Start (end-to-end test).
- Switching mode mid-Outing changes the behaviour at the next trigger (unit test of the queue).
- The highlighted word follows the audio position within one word on a fixture Narration (unit test).

**Owner only.** Confirm by ear that a whole test Outing works from the pocket.

#### client · Battery warnings and saver mode

- **Owns:** `apps/mobile/src/outing/battery/**`, `apps/mobile/src/outing/location/**`, `apps/mobile/src/screens/outing/battery/**`
- **Was:** `S1-OUT-19`

**Goal.** The app shows the battery level, warns when the remaining charge will not last the remaining Outing, and offers a saver mode.

**Tasks**

- [ ] Read the battery level and its rate of change during the Outing.
- [ ] Estimate the charge needed for the remaining time, and warn once when it will not last.
- [ ] Add a saver mode: a lower fix rate where the trigger rules allow, the map off, a dimmed screen, and audio unchanged.
- [ ] Log battery use per hour to the device log for `NFR-7`.

**Lane done when**

- Unit tests of the estimate cover enough, not enough, and charging.
- Turning on saver mode lowers the requested fix rate (unit test on the session wrapper).

**Owner only.** Measure the battery use per hour with the screen off and on, on both phones (`NFR-7`).

#### client · Bridges, introduction and finale on the device

- **Owns:** `apps/mobile/src/outing/bridges/**`, `apps/mobile/src/outing/playback/**`
- **Was:** `S1-OUT-15`
- **Needs:** Bridge fragments (the spoken name and a teaser, with no teaser for a sensitive unverified Place), connective phrases in each language, and the introduction and finale with their readiness.

**Goal.** In Guided Mode the device plays an introduction at the start, a bridge assembled from fragments on each leg (also after replanning), and a finale at the last stop, falling back to assembled ones when the generated ones are not ready.

**Tasks**

- [ ] Assemble a bridge for the next leg: a connective, the name, the teaser, and a spoken distance or direction where the Route gives one. Select the parts by a fixed rule.
- [ ] Play the generated introduction and finale when the Pack has them and they match the current Route version. Otherwise assemble them from fragments.
- [ ] Use the same assembly for spare Places after replanning.
- [ ] Play the parts back to back without audible gaps (gapless queue of local files).

**Lane done when**

- For every pair of a fixture Route and its spares, a bridge can be assembled (property test).
- A Route changed after its introduction was generated plays the assembled introduction (named test).
- A sensitive unverified Place's bridge contains only a connective and its name (named test).

**Owner only.** Judge by ear whether assembled bridges sound continuous (ADR-0016, "Not verified").

#### client · Replanning on the device

- **Owns:** `apps/mobile/src/outing/replanning/**`, `apps/mobile/src/screens/outing/replanning/**`, `apps/mobile/e2e/replanning/**`
- **Was:** `S1-OUT-16`

**Goal.** Skip, shorten, extend, "coffee now", replanning offered after an out-of-order arrival, and "replan from here" all produce a Route on the device from the Route Pack, verified on the device before it is shown and bound to the Outing as a new version.

**Tasks**

- [ ] Build the planning problem on the device from the Pack: remaining stops, spare Places, matrix, intervals of the day, and a leg from the current position estimated by the rule of S1.6-02 (ADR-0009, point 11).
- [ ] Re-time the first leg from the true position (ADR-0006, point 11).
- [ ] Implement skip, shorten by N minutes, extend by N minutes and "Break now". Rerun the planner with the visited stops fixed, and offer the relaxation when nothing fits.
- [ ] Run the verifier on the device. Never show a Route that fails it.
- [ ] Save the result as a new Route version bound to the Outing, and journal it.
- [ ] When a Place closes earlier today than planned, warn and offer a replacement.
- [ ] Mark a replanned version that holds an estimated leg as such; the mark and the estimate stay on the device.
- [ ] Draw a leg between two Places created by replanning as a straight segment until the server supplies its walking line, and replace it when the line arrives (§4.7); draw a leg from the person's position as a straight segment.

**Lane done when**

- Over 1 000 generated mid-Outing situations, every replanned Route is accepted by the verifier (property test in `pnpm test`).
- Skip, shorten, extend and "Break now" each work with the network cut in the emulator (end-to-end test).

**Owner only.** Measure the replanning time on a mid-range phone against the 2 seconds of `NFR-4`.

#### api · Walking lines for legs replanned on the device

- **Owns:** `apps/api/src/modules/planning/internal/replanned-legs/**`, `apps/api/integration/replanned-legs/**`

**Goal.** When a Route version replanned on the device reaches the server, the server computes the walking line of each new leg between two Places, so the device can replace the straight segment (ADR-0009, point 5; `RTE-19`). It learns nothing of where the person was.

**Tasks**

- [ ] When a Route version bound to an Outing arrives through the journal with a leg between two Places that has no walking line, compute the line with the paths port of `routing` and store it with the version (`RTE-19`).
- [ ] Return the lines on the device's next fetch of the Route.
- [ ] Refuse, with a stable code, a version that carries a coordinate that is not a Place of the city or a point the person picked on the map.

**Lane done when**

- A replanned version delivered through the journal is stored with the walking line of each new leg between two Places, and nothing stored or logged for it holds a position of the person (integration test).

#### api · The entitlement snapshot, signed on the server

- **Owns:** `apps/api/src/modules/entitlements/internal/snapshot/**`
- **Was:** `S1-ACC-09`
- **Needs:** The Route Pack and Narration playback on the device consult the snapshot before playing downloaded content.

**Goal.** The device holds a server-signed snapshot of the person's entitlements with the end of each grant, honours it without a network, and stops honouring a grant at its end time.

**Tasks**

- [ ] Define the snapshot schema in `contracts`: capabilities, limits, each grant's end, issue time, open-access flag, signature.
- [ ] Sign snapshots on the server with a key supplied as configuration: a local key pair in the compose environment, and the cloud's key as a secret once S2.0-01 exists (the cloud comes after stage S1). Publish the public key to clients with the build.

#### client · The entitlement snapshot on the device

- **Owns:** `apps/mobile/src/entitlements/**`
- **Was:** `S1-ACC-09`

**Goal.** The device verifies the snapshot, honours it without a network, and stops honouring a grant at its end time.

**Tasks**

- [ ] Fetch the snapshot with the Profile on focus; verify the signature on the device; reject a tampered snapshot.
- [ ] Write the device-side check used by gated playback, evaluated against the device clock.
- [ ] Tests: an expired grant stops granting on a device that stayed offline past its end; a tampered snapshot is rejected; with open access on everything downloaded plays offline.

**Lane done when**

- The device-side tests above pass in the mobile app's test suite.

#### client · Degraded functions and recovery

- **Owns:** `apps/mobile/src/outing/connectivity/**`, `apps/mobile/src/screens/outing/**`, `apps/mobile/src/route-pack/**`, `apps/mobile/e2e/network-cut/**`
- **Was:** `S1-OUT-18`
- **Needs:** The entitlement snapshot honoured offline. Test doubles of the object store that fail, time out and answer slowly.

**Goal.** With the network cut after Start, the guide, triggers, Visits and replanning keep working from the Route Pack. Functions that need the network are shown as unavailable, not hidden, and the app recovers when the network returns.

**Tasks**

- [ ] Add a connectivity state that the interface reads, and mark the network-dependent functions as unavailable while offline. In S1 that is map tiles not yet loaded and everything but the Outing itself; Chat, shared positions and ask the guide arrive later as placeholders.
- [ ] Make every screen of the Outing read from SQLite and the Pack only, except the map's tiles, which come from the public bucket until S4.
- [ ] Inject faults: object store failing or slow during download; API unreachable during journal sending. Assert the messages and the resumption.
- [ ] Rehearse in the emulator the Outing with the network cut after Start: cut the network mid-Outing, skip a Place, replan, restore the network, and check that the journal drains once.

**Lane done when**

- The rehearsal with the network cut after Start passes as an end-to-end test in the Android emulator.
- Each fault of the object-store double produces its specific message and a resumed download (named tests).

### S1.6-05 · Bridges, the introduction and the finale; replanning on the device

- **Status:** dropped
- **Kind:** build
- **Depends on:** S1.6-04
- **Requirements:** —
- **Decisions:** ADR-0016 (points 3–5), ADR-0006 (points 1, 7, 11), ADR-0009 (points 5, 11), ADR-0017 (point 4)
- **Dropped:** merged on 14 December 2026, by the owner's decision that the rest of stage S1 becomes fewer steps, merged by outcome, with what a person sees first. Its outcome, contract, "Done when", its three parts and their "Owner only" went whole to S1.6-04, with its requirements (`OUT-6`, `OUT-9`, `OUT-10`, `OUT-11`, `RTE-19`, `NFR-25`); none was lost.
- **Was:** —

**Outcome.** Merged into S1.6-04; see "Dropped".

**Done when**

- Nothing: the lines of this step are in S1.6-04.

- [ ] Nothing to do: see S1.6-04.

### S1.6-06 · When the network drops

- **Status:** dropped
- **Kind:** build
- **Depends on:** S1.6-04
- **Requirements:** —
- **Decisions:** ADR-0005 (point 5), ADR-0017 (point 1), ADR-0027 (point 6), ADR-0008 (point 3)
- **Dropped:** merged on 14 December 2026, by the owner's decision that the rest of stage S1 becomes fewer steps, merged by outcome, with what a person sees first. Its outcome, "Done when" and its part went whole to S1.6-04, with its requirements (`OUT-15`, `NFR-10`, `NFR-11`); none was lost.
- **Was:** —

**Outcome.** Merged into S1.6-04; see "Dropped".

**Done when**

- Nothing: the lines of this step are in S1.6-04.

- [ ] Nothing to do: see S1.6-04.

### S1.6-99 · Gate: closing S1.6

- **Status:** dropped
- **Kind:** gate
- **Depends on:** S1.6-02, S1.6-04
- **Requirements:** —
- **Dropped:** the owner's decision of 14 December 2026 — one gate at the end of S1, `S1.9-99`; the front review of these screens moves there.

**Outcome.** None of its own: S1.6 ends when its last build step is done, and the front review of its screens is part of `S1.9-99`.

**Done when**

- Nothing: what this gate's front review was to look at is listed in `S1.9-99`.

**Tasks**

- [ ] Nothing to do: see `S1.9-99`.

## S1.9 — Closing stage S1

This increment closes stage S1. By the owner's decision of 13 December 2026 the budgets and alerts with the privacy tests (`S1.9-01` then) and the sizing from the measurements (`S1.9-03`) moved, whole, after the stage, where they became `S2.0-17` and `S2.0-18`: they stand on the imitation of the cloud, its telemetry and its load harness, which moved there too. SC-6 left the stage with the Corrections it needs (`S2.0-14`).

By the owner's decision of 14 December 2026 the increment holds two build steps and the gate that closes the stage. `S1.9-01`, a number left free, is now the native engine of an Outing, moved from `S1.6` (it was `S1.6-01`): the guided Outing is built on the TypeScript engine, and the native module replaces it behind the same interfaces only if the device check of `S1.3-11` failed. `S1.9-02` proves the stage: SC-5 made to pass through the console alone, beside the accessibility check of the public web and the console, which needs their screens finished — the Party's among them; the scenarios of S1 automated, every acceptance criterion of S1 with its test or its recorded hand check, and the record of the stage. Then the gate closes the stage by the rule of specification §7.4: the scenarios SC-1, SC-5 and SC-10 pass without a developer's help, the acceptance criteria of S1 pass automatically where they can, the thresholds are measured, and the known limitations are written down.

**Outcome.** Stage S1 is closed by the rule of specification §7.4 for scenarios SC-1, SC-5 and SC-10.

<!-- generated:increment S1.9 -->
<!-- prettier-ignore-start -->
```mermaid
flowchart LR
  classDef done fill:#d3f9d8,stroke:#2b8a3e,color:#000
  classDef progress fill:#fff3bf,stroke:#e67700,color:#000
  classDef blocked fill:#ffe3e3,stroke:#c92a2a,color:#000
  classDef todo fill:#f1f3f5,stroke:#868e96,color:#000
  classDef outside fill:#ffffff,stroke:#868e96,stroke-dasharray:4 3,color:#000
  S1_9_01["<b>S1.9-01</b><br/>The native Outing engine — only if the device check failed"]:::todo
  S1_9_02["<b>S1.9-02</b><br/>S1 proven"]:::todo
  S1_9_04["<b>S1.9-04</b><br/>The scenarios of S1 automated, and the record of the stage"]:::outside
  S1_9_99{{"<b>S1.9-99</b><br/>Closing stage S1"}}:::todo
  S1_1_06(["S1.1-06"]):::outside
  S1_1_09(["S1.1-09"]):::outside
  S1_10_01(["S1.10-01"]):::outside
  S1_2_04(["S1.2-04"]):::outside
  S1_3_05(["S1.3-05"]):::outside
  S1_3_07(["S1.3-07"]):::outside
  S1_3_08(["S1.3-08"]):::outside
  S1_3_11(["S1.3-11"]):::outside
  S1_4_09(["S1.4-09"]):::outside
  S1_4_11(["S1.4-11"]):::outside
  S1_5_01(["S1.5-01"]):::outside
  S1_5_05(["S1.5-05"]):::outside
  S1_6_04(["S1.6-04"]):::outside
  S1_6_04 --> S1_9_01
  S1_3_11 --> S1_9_01
  S1_6_04 --> S1_9_02
  S1_10_01 --> S1_9_02
  S1_5_01 --> S1_9_02
  S1_5_05 --> S1_9_02
  S1_4_09 --> S1_9_02
  S1_4_11 --> S1_9_02
  S1_3_05 --> S1_9_02
  S1_3_07 --> S1_9_02
  S1_3_08 --> S1_9_02
  S1_2_04 --> S1_9_02
  S1_1_06 --> S1_9_02
  S1_1_09 --> S1_9_02
  S1_9_02 --> S1_9_04
  S1_9_01 --> S1_9_99
  S1_9_02 --> S1_9_99
```
<!-- prettier-ignore-end -->
<!-- /generated -->

### S1.9-01 · The native Outing engine — only if the device check failed

- **Status:** todo
- **Kind:** build
- **Depends on:** S1.6-04, S1.3-11
- **Requirements:** `OUT-3`, `OUT-5`, `NFR-25`
- **Decisions:** ADR-0005 (point 7), ADR-0027 (point 3)
- **Was:** `S1-OUT-21`; the step S1.6-01 until 14 December 2026

**Outcome.** If the device check of S1.3-11 failed, the location session, the trigger engine and the audio session run in a native Expo module behind the interfaces they already have, and the rest of the app does not change. If the device check passed, this step is set to `dropped` and nothing is built.

By the owner's decision of 14 December 2026 the guided Outing of S1.6 is built on the TypeScript engine of S1.3-10 without waiting for the device check, and this step moved here from S1.6, where it was `S1.6-01`; the tasks of `S1.3-11` that name `S1.6-01` mean this step. The gate that closes the stage waits for it, built or dropped. If the device check is still open when the stage closes, this step is set to `dropped` on the evidence there is — the TypeScript engine stands, the check is written into the known limitations as pending the owner —, and a failed verdict later becomes a new step.

**Done when**

- The app runs an Outing on the native implementation, selected by configuration, and on the TypeScript implementation still passes its tests.

#### client · Native location, trigger and audio module

- **Owns:** `apps/mobile/modules/outing-engine/**`, `apps/mobile/src/outing/engine/**`, `tools/trigger-parity/**`
- **Was:** `S1-OUT-21`

**Goal.** If the device check fails, the location session, the trigger engine and the audio session run in a native Expo module (Swift and Kotlin) behind the interfaces the TypeScript ones already have, and nothing else changes.

**Tasks**

- [ ] Write an Expo module in Swift and Kotlin with the session interfaces of S1.3-10.
- [ ] Port the trigger function, and run the same recorded tracks against it through a test harness that compares its events with the TypeScript function's.
- [ ] Switch the app to the native implementation by configuration.

**Lane done when**

- The native trigger engine produces the same events as `packages/triggers` on every recorded and synthetic track.
- Every end-to-end emulator test of the Outing passes on the native implementation.

**Owner only.** Repeating the device check on the native implementation, if this step is built; it blocks nothing. Whether the step is built is the verdict of S1.3-11, not a question.

### S1.9-02 · S1 proven

- **Status:** todo
- **Kind:** build
- **Depends on:** S1.6-04, S1.10-01, S1.5-01, S1.5-05, S1.4-09, S1.4-11, S1.3-05, S1.3-07, S1.3-08, S1.2-04, S1.1-06, S1.1-09
- **Requirements:** `CUR-1`, `CUR-2`, `CUR-3`, `CUR-4`, `NFR-4`, `NFR-5`, `NFR-7`, `NFR-27`, `NFR-38`
- **Decisions:** ADR-0027 (points 5, 10, 13–15), ADR-0007 (point 6), ADR-0023 (point 4), specification §4.11 acceptance
- **Was:** `S1-CUR-14` (part), `S1-OPS-09`, `S1-GATE-01`; on 14 December 2026 it took the whole of the step S1.9-04

**Outcome.** SC-5 passes on the fixed town through the console's API alone with every action in the audit log; on every change the public web — the Party's Invitation page and its answer form among its pages — and the console are checked against WCAG 2.2 level AA; scenarios `SC-1`, `SC-5` and `SC-10` run as tests in the pipeline; every acceptance criterion of S1 — the Party's agreement on a Route among them — has its test or its recorded hand check; and the record of the stage holds the measured thresholds and the known limitations — what specification §7.4 asks for before the stage is closed.

By the owner's decision of 14 December 2026 this step holds what were two: SC-5 through the console with the accessibility of the web (its own), and the scenarios of S1 automated with the record of the stage (`S1.9-04`).

SC-6 through the console left this step on 13 December 2026 with the Corrections it needs: its scenario test is a task of `S2.0-14`, and runs in the job of the console's scenarios this step adds. The audit log is read as the tests of `S1.3-05` read it; the console's view of it comes with Administration (`S2.0-16`). On the same day the scenarios were narrowed to what stays in S1: SC-6 runs as a test with the Corrections (`S2.0-14`), and what is measured with the load harness, the daily export and the field protocol is measured with them in `S2.0`.

**Contract first.** The session commits before the parts are built: the names of the two pipeline jobs (the console's scenarios and smoke; the accessibility check), each in a workflow file of its own, so that the parts touch no shared pipeline file.

**Integration.** Mark both jobs as required in the pipeline's configuration, and run them on the branch.

**Done when**

- Both new pipeline jobs pass on the step's branch, and each fails on its deliberate violation (a scenario action missing from the audit log; an unlabeled button).
- The three scenario tests pass in the pipeline.
- Every S1 acceptance criterion in the table is either covered by a passing test or has a completed hand check recorded.
- The stage record lists a measured value, not an assumption, for each threshold named above; a threshold only the owner's walk can measure (`NFR-5`, and `NFR-7` on a phone) that has not been walked by then is written as "pending the owner's check", which blocks nothing.

#### console · SC-5 through the console

- **Owns:** `apps/api/integration/scenarios/**`, `apps/console/test/smoke/**`, `.github/workflows/console-scenarios.yml`
- **Was:** `S1-CUR-14` (part)
- **Needs:** The integration test harness of the pipeline (compose environment).

**Goal.** SC-5 passes on the fixed town through the console's API alone, with replayed models and speech, and every action is in the audit log.

**Tasks**

- [ ] Write the SC-5 scenario test: start Preparation, take Dossiers from the queue in order, fix a stress, remove a doubtful fact, play the Narration, and mark verified. The sensitive Place stays without a Story until then.
- [ ] Assert that the audit log holds one entry per action of the scenario.
- [ ] Add a browser-level smoke of the console's main screens in the pipeline.

**Lane done when**

- The scenario test passes in the pipeline's compose environment with no direct storage access.

**Owner only.** Walk SC-5 by hand in the console on the first city (§7.4).

#### tools · Accessibility checks of the web

- **Owns:** `tools/accessibility/**`, `.github/workflows/accessibility.yml`
- **Was:** `S1-OPS-09`
- **Needs:** The public web's screens (Route Page, Route request and editing, Story player, the Invitation page and its answer form) and the console's screens as they are built.

**Goal.** On every change the web build and the console are checked automatically against WCAG 2.2 level AA on every page in a list that grows with the screens.

**Tasks**

- [ ] Add a browser-driven check (an axe-based runner) over the server-rendered public pages and the console in the compose environment.
- [ ] Keep the list of pages and states to check in one file; a new route of the web without an entry fails a test.
- [ ] Check keyboard-only navigation of the Route Page and the Story player, and that every Story's text is present beside its audio.
- [ ] Add the job to the pipeline as a required check.

**Lane done when**

- The job passes on `main` with zero violations of level AA on every listed page, and fails on a deliberately unlabeled button.

**Owner only.** The screen-reader pass by hand on the web and on both phones before the stage is called done.

#### tools · The scenarios of S1 automated, and the record of the stage

- **Was:** `S1-GATE-01`

**Tasks**

- [ ] Write one automated scenario test per scenario against the compose environment, as far as automation reaches: `SC-1` through request, edit, Route Pack and an Outing driven by a recorded track, and again with the network cut after Start and restored; `SC-5` through the console's endpoints only; `SC-10` from the Route and its walking line on the map, through a swapped Place, to the links for the three map applications and the GPX and KML files.
- [ ] Make a table of every S1 requirement's acceptance criterion — those of the accounts and of the Party's agreement on a Route among them — with the test that covers it, or the reason it is checked by hand; fill the gaps found. A criterion whose part comes with a step of `S2.0` (the ordering of the verification queue by open Corrections, the dashboards of ratings and trigger reliability) names that step.
- [ ] Collect the measured values into the stage record: `NFR-4` as `S1.1-12` measured it on warm requests in the first city and `S1.6-04` on a phone's replanning, `NFR-7` from the battery measured in `S1.6-04`, `NFR-8` from the size of the Route Pack (`S1.6-02`), `NFR-18` from the sample below, and `NFR-5` as the owner's walks of the gate note it. What is measured with the tools that moved to `S2.0` — the latency under the design load and after an idle period (`S2.0-10`, `S2.0-11`), `NFR-3` and the delay of a start after entering the radius (`S2.0-12`, `S2.0-15`) — is written down as measured there.
- [ ] Write the stage's known limitations: those recorded in the decision records (iPhone push, Sign in with Apple, e-mail sign-in only locally, the development address of public files, one instance for real time, hourly accuracy of reminders, the map needing the network for tiles not yet shown during an Outing, the estimated leg from the person's position and the straight replanned leg, the stops one link of another map application holds, the walk made with no server in reach — the map showing only the tiles viewed at home and the journal sent back after the walk —, the cloud not deployed yet — what only the cloud can show is measured in `S2.0` —); what moved after the stage by the owner's decision of 13 December 2026 — the imitation of the cloud with the release by digest, the telemetry, the pooler, the proxy and push (`S2.0-08` … `S2.0-11`), the field protocol (`S2.0-12`), ratings, Corrections and SC-6, notifications, the daily export and the measures, backups, administration and account deletion, budgets, alerts and the privacy tests (`S2.0-13` … `S2.0-17`); an Invitation answered only on the local network until the cloud; under the owner's rule of 14 December 2026, the model and the voice chosen and the samples labelled by the session rather than by the owner, the screens drawn and built with no approval awaited, the real runs that waited for keys (`S1.4-06`, `S1.5-05`), and every check still open, as "pending the owner's check: <step ID> — <what it measures>"; and any threshold not met.
- [ ] Compare every screen built in this stage with its image under `design/approved/` and list the differences for the owner.
- [ ] Draw a random sample from the Stories that the first Preparation produced (S1.4-06), label it against their sources — the session labels it under the owner's rule of 14 December 2026 and says so; labels the owner makes replace its own —, and report it as the reading of `NFR-18` for the stage.
- [ ] Verify from a clean clone that `docker compose up --build --wait` and the smoke test pass. The release by digest into the local environment comes with the imitation of the cloud (`S2.0-09`).

### S1.9-04 · The scenarios of S1 automated, and the record of the stage

- **Status:** dropped
- **Kind:** build
- **Depends on:** S1.9-02
- **Requirements:** —
- **Decisions:** ADR-0027 (points 5, 13–15), ADR-0023 (point 4)
- **Dropped:** merged on 14 December 2026, by the owner's decision that the rest of stage S1 becomes fewer steps, merged by outcome, with what a person sees first. Its outcome, "Done when" and tasks went whole to S1.9-02, with its requirements (`NFR-4`, `NFR-5`, `NFR-7`, `NFR-38`); none was lost.
- **Was:** —

**Outcome.** Merged into S1.9-02; see "Dropped".

**Done when**

- Nothing: the lines of this step are in S1.9-02.

- [ ] Nothing to do: see S1.9-02.

### S1.9-99 · Closing stage S1

- **Status:** todo
- **Kind:** gate
- **Depends on:** S1.9-01, S1.9-02
- **Requirements:** —

**Outcome.** Stage S1 is closed by the rule of specification §7.4 — its scenarios pass without a developer's help, its acceptance criteria pass automatically where they can, its thresholds are measured and its known limitations are written down — and every screen the stage built from S1.3 to S1.10 has had its one front review, with what it found improved. It is the one gate of S1 after `S1.2-99` (the owner's decision of 14 December 2026): the gates of S1.3, S1.4, S1.8, S1.10, S1.5 and S1.6 are `dropped`, and their front reviews are this one.

**Done when**

- Every build step of S1 is done or dropped. An open check does not hold the stage (the owner's rule of 14 December 2026): a check still open at the stage's close goes into the known limitations of the record of §7.4 as "pending the owner's check: <step ID> — <what it measures>", and if its verdict later changes anything, that becomes a new step.
- The record of the stage of `S1.9-02` is read against §7.4: the scenario tests pass in the pipeline, the table of acceptance criteria against its tests, the stage record against its measured values, and the written limitations against the decision records.
- Every screen and state that S1.3 to S1.10 built or changed — the list below, checked against what their pull requests changed — had one front review by `.claude/skills/ui-review/SKILL.md`, which looked for what reads as machine-made and for poor UI, with a second pass only under 8; what it found is corrected in the gate's pull request, and the gate's "Review" field holds its outcome and names `docs/reviews/S1.9.md`.

**The front review looks at.** Every screen and state that S1.3 to S1.10 built or changed, each beside its approved image under `design/approved/`, in both themes and both languages — the lists the dropped gates of those increments held:

- **S1.3 — the base of Places**, in the console: signing in and its two refusals (`console-sign-in`: `usual`, `refused`, `wrongrole`); the list of Places with its filters, the Key Places and the Territories flagged (`console-places`); the Place page and the Place editor, with merge, split and hide (`console-place`); the queue of Proposed Changes and held runs, and the history of a Place with undo (`console-changes`); and the Sources tab with the Freshness Checks, the website fragments and the Places to check in person (`console-sources`). The build of the device check (S1.3-10) is a tool for the owner's walk, not a screen of the product, and is left out.
- **S1.4 — knowledge**: in the app and on the web, the photographs on the stops of a Route and on the Route Page, the screen of a Place (`place`), a Story as text with its "More" blocks and its marks (`story`), the source of a sentence (`sentence`) and a Story on the web (`web-story`); the Wish on the request screen and "how I understood your request" (`understood`); and in the console, the verification queue (`console-queue`), the Dossier editor (`console-dossier`), Preparation control (`console-preparation`), the dashboards (`console-dashboards`) and Venue selection (`console-venues`).
- **S1.8 — accounts**: signing in in the app and on the web — Google, Apple and the e-mail code (`sign-in`, `guest`, `web-sign-in`) — and the letter with the code (`mail`); the Profile kept on every device, in the app and on the web (`profile`, `web-profile`), with the conflict of two edits offered to the person; and the merge question on sign-in with the choice, field by field, between two Profiles.
- **S1.10 — the Party**, on iOS, Android and the web: creating an Outing with a Party and its link (`party-create`); the Invitation page, its preview and its answer form (`web-invitation`, `preview-invitation`, `party-answer`); the Party's options with what is in each for whom (`party-options`); voting and the Organizer's choice (`party-vote`); and the drawings of the Party's live phases that `S1.10-01` adds for stage S2.
- **S1.5 — voice**: the player on the web — on the Route Page and on the page of a Story, with the text following the voice, speed and rewind, and the end of a Story (`web-story`, `usual` and `ended`) —; and in the console, the pronunciation editor (`console-pronunciation`) and listening in the Dossier editor (`console-dossier`).
- **S1.6 — the guided Outing**, on iOS and Android: the Route Pack before and during its download (`pack`); the check before Start and the re-timing from the person's position (`preflight`, `retime`); the Outing between two Places (`walk`), a Story playing with its text following the voice (`story`, with the states that need audio), Quiet Mode (`quiet`), the questions and prompts of the trigger rules (`are-you-at`, `skipped`, `prompts`), a Break (`break`), the battery warning and saver mode (`battery`), the lock screen (`lock`) and the finish (`finish`); the Outing with the network cut; and the list of past Outings in the app and on the web (`routes`, `past`).
- **S1.9** builds no screen of its own: the accessibility of the web and the console, and the comparison of every screen of the stage with its approved image, are tasks of `S1.9-02`. If `S1.9-01` is built, the screens of the Outing of `S1.6` are looked at on the native engine.

**Tasks**

- [ ] Run the procedure of `.claude/skills/stage-gate/SKILL.md` for stage S1, its front review over every screen listed above.

**Owner only.** Walking the reference Outing in Minsk twice with the screen locked on an iPhone and an Android phone, noting which Places started their Story by themselves, any false start and the battery use (`NFR-5`, `NFR-7`), and once with the network cut after Start — the export of the device log and the script that measure such a walk come with the field protocol (`S2.0-12`); opening a handed-over Route in each supported map application on both phones (SC-10); answering an Invitation on a phone on the same network; running `SC-5` in the console personally; the screen-reader pass; the real runs of `S1.4-06` and `S1.5-05` — the first city prepared as text and narrated with the providers' keys —, and the scoring of the Wish against the real model (`S1.4-09`), if those steps closed on the recorded doubles; declaring the stage done. None of it holds the gate (the owner's rule of 14 December 2026): what is not done by then is written into the known limitations of the stage.

## S2.0 — Feedback and operations, on this machine and then in the cloud

Stage S1 was built and closed on the developer's machine; that is the owner's decision of 5 December 2026. By the owner's decision of 13 December 2026 — stage S1 is prepared to be shown to investors, and preparing it must lower the quality of nothing, so that nothing has to be rewritten later — three groups of work moved here from S1, whole, with their requirements, tasks and "Done when". The increment holds them in the order of the plan's rule of local first:

1. **The cloud, imitated on this machine** (was `S1.7`; now `S2.0-08` … `S2.0-12`). It makes the local environment the fullest imitation of the cloud that one machine can hold, so that the move later changes configuration and accounts, not code: the configuration and the secrets as the cloud will mount them, and the telemetry every later measurement reads; a release and a rollback by digest into the local environment, with the reachability page; the compatibility suites and the load harness, run on it; what the cloud's services do that compose does not do yet — a pooler in front of the database, the limits and the cold start of an instance, a proxy in front of the API, push, the hosting of the console; and the tools of the field protocol, with which the owner walks the reference Outing: the phone takes the Route Pack from this machine over the home network before it goes out, walks with no server, as the walk with the network cut after Start proves it can, and sends its journal when it is home again. It comes first because what follows is built on its configuration, its telemetry and its stand-ins, and the cloud steps stand on it.
2. **Feedback and operations** (was `S1.8-03` … `S1.8-06`, `S1.9-01` and `S1.9-03`; now `S2.0-13` … `S2.0-18`), in their order. Product events come before ratings, Corrections and measures because all of these emit them: ratings and Corrections arrive through the journal, Corrections reach a Curator's inbox and come back with an outcome — SC-6 passes here —, two notifications tell people what changed, and a daily export computes the measures the console shows. Backups, administration and account deletion follow; deletion comes last of the three because it must reach every store the earlier steps create, and must agree with the retention of backups. Then the budgets, alerts and the operations view with the privacy tests, and the sizing of the local environment from the measurements, which the sizing in the cloud (`S2.0-07`) starts from. They are built and judged on this machine, before the cloud, by the rule of local first; the notifications need the push catcher of the imitation, the alerts its telemetry and the sizing its load harness.
3. **Into the cloud** (`S2.0-01` … `S2.0-07`, which kept their numbers). The cloud environment in Terraform, filled with the secrets bundles the local environment already mounts; then deployment by the pipeline, with the same steps as the local release and its rollback, and the reachability page published. Two checks follow for the owner: reachability from Belarus — of every service a phone or a browser talks to directly, and of the three map applications a Route is handed to — and the idle cost and latency of the deployment, with the load harness run against it. Then what the local environment holds is moved, not made again: the base of Places of the country, the published version of the first city, its Dossiers, Stories and Narrations. The sizes are measured against the free allowances, and the platform's alerts, budgets and sizes are set from what was measured.

The steps that moved here were renumbered, and those of the cloud kept their numbers, so the order of the work is the order of this file, not of the numbers. Identity, push and the object store were built behind their ports without waiting for the check from Belarus: a service that does not answer from there has its adapter replaced, and nothing else changes. Most of the cloud steps are not yet cut into parts: whoever reaches them does that first.

**Outcome.** The local environment runs the image the cloud will run, released and rolled back by digest, behind the configuration, secrets, telemetry, pooler, limits and proxy the cloud will have, and every cloud service the product talks to has a stand-in; people rate Stories and Outings and send Corrections that a Curator answers, are told what changed, and can delete their account; the measures, budgets and alerts of the product are computed and shown, and the owner has the tools to walk the reference Outing and calibrate from it. Then the product is deployed by the pipeline and reachable, its idle cost and latency are measured, the cloud holds the first city with its Stories and Narrations as the local environment made them, and the platform's alerts, budgets and sizes are set from measurements.

<!-- generated:increment S2.0 -->
<!-- prettier-ignore-start -->
```mermaid
flowchart LR
  classDef done fill:#d3f9d8,stroke:#2b8a3e,color:#000
  classDef progress fill:#fff3bf,stroke:#e67700,color:#000
  classDef blocked fill:#ffe3e3,stroke:#c92a2a,color:#000
  classDef todo fill:#f1f3f5,stroke:#868e96,color:#000
  classDef outside fill:#ffffff,stroke:#868e96,stroke-dasharray:4 3,color:#000
  S2_0_08["<b>S2.0-08</b><br/>Configuration, secrets and telemetry, as the cloud will mount them"]:::todo
  S2_0_09["<b>S2.0-09</b><br/>Release and rollback by digest on this machine, and the reachability page"]:::todo
  S2_0_10["<b>S2.0-10</b><br/>Compatibility suites and the load harness"]:::todo
  S2_0_11["<b>S2.0-11</b><br/>What else the cloud does, imitated"]:::todo
  S2_0_12["<b>S2.0-12</b><br/>Field protocol and calibration"]:::todo
  S2_0_13["<b>S2.0-13</b><br/>Product events and ratings"]:::todo
  S2_0_14["<b>S2.0-14</b><br/>Corrections, their outcome and their inbox"]:::todo
  S2_0_15["<b>S2.0-15</b><br/>Notifications, the daily export, and measures in the console"]:::todo
  S2_0_16["<b>S2.0-16</b><br/>Backups, administration and account deletion"]:::todo
  S2_0_17["<b>S2.0-17</b><br/>Budgets and alerts; privacy tests"]:::todo
  S2_0_18["<b>S2.0-18</b><br/>Sizing from the measurements"]:::todo
  S2_0_01["<b>S2.0-01</b><br/>The cloud environment in Terraform"]:::todo
  S2_0_02["<b>S2.0-02</b><br/>Deployment by the pipeline, and the reachability page in the cloud"]:::todo
  S2_0_03(["<b>S2.0-03</b><br/>check: reachability from Belarus"]):::todo
  S2_0_04(["<b>S2.0-04</b><br/>check: idle cost and latency"]):::todo
  S2_0_05["<b>S2.0-05</b><br/>What was gathered and prepared locally, moved to the cloud"]:::todo
  S2_0_06(["<b>S2.0-06</b><br/>check: sizes once a city is published and prepared, in the cloud"]):::todo
  S2_0_07["<b>S2.0-07</b><br/>Platform alerts, billing budgets and sizes in the cloud"]:::todo
  S2_0_99{{"<b>S2.0-99</b><br/>Gate: closing S2.0"}}:::todo
  S0_1_99(["S0.1-99"]):::outside
  S1_0_03(["S1.0-03"]):::outside
  S1_0_04(["S1.0-04"]):::outside
  S1_0_06(["S1.0-06"]):::outside
  S1_0_07(["S1.0-07"]):::outside
  S1_1_04(["S1.1-04"]):::outside
  S1_1_07(["S1.1-07"]):::outside
  S1_2_01(["S1.2-01"]):::outside
  S1_2_02(["S1.2-02"]):::outside
  S1_2_04(["S1.2-04"]):::outside
  S1_3_04(["S1.3-04"]):::outside
  S1_3_05(["S1.3-05"]):::outside
  S1_3_07(["S1.3-07"]):::outside
  S1_3_08(["S1.3-08"]):::outside
  S1_3_12(["S1.3-12"]):::outside
  S1_4_01(["S1.4-01"]):::outside
  S1_4_03(["S1.4-03"]):::outside
  S1_4_06(["S1.4-06"]):::outside
  S1_4_09(["S1.4-09"]):::outside
  S1_5_01(["S1.5-01"]):::outside
  S1_5_05(["S1.5-05"]):::outside
  S1_6_04(["S1.6-04"]):::outside
  S1_8_01(["S1.8-01"]):::outside
  S1_9_02(["S1.9-02"]):::outside
  S1_9_99(["S1.9-99"]):::outside
  S1_9_99 --> S2_0_08
  S1_3_07 --> S2_0_08
  S1_0_03 --> S2_0_08
  S2_0_08 --> S2_0_09
  S1_2_04 --> S2_0_09
  S1_0_03 --> S2_0_09
  S2_0_09 --> S2_0_10
  S1_1_04 --> S2_0_10
  S1_1_07 --> S2_0_10
  S1_2_01 --> S2_0_10
  S1_2_04 --> S2_0_10
  S1_0_03 --> S2_0_10
  S1_0_04 --> S2_0_10
  S2_0_08 --> S2_0_11
  S2_0_10 --> S2_0_11
  S1_3_07 --> S2_0_11
  S1_3_08 --> S2_0_11
  S2_0_09 --> S2_0_12
  S1_6_04 --> S2_0_12
  S1_4_06 --> S2_0_12
  S1_5_05 --> S2_0_12
  S1_8_01 --> S2_0_13
  S1_6_04 --> S2_0_13
  S1_2_01 --> S2_0_13
  S1_1_07 --> S2_0_13
  S1_0_04 --> S2_0_13
  S1_0_07 --> S2_0_13
  S0_1_99 --> S2_0_13
  S2_0_13 --> S2_0_14
  S1_9_02 --> S2_0_14
  S1_5_01 --> S2_0_14
  S1_4_03 --> S2_0_14
  S1_4_09 --> S2_0_14
  S1_3_07 --> S2_0_14
  S1_3_08 --> S2_0_14
  S1_0_07 --> S2_0_14
  S0_1_99 --> S2_0_14
  S2_0_13 --> S2_0_15
  S2_0_14 --> S2_0_15
  S1_5_05 --> S2_0_15
  S1_4_01 --> S2_0_15
  S1_4_09 --> S2_0_15
  S2_0_11 --> S2_0_15
  S1_3_05 --> S2_0_15
  S1_3_07 --> S2_0_15
  S1_3_08 --> S2_0_15
  S1_2_02 --> S2_0_15
  S1_0_06 --> S2_0_15
  S1_0_07 --> S2_0_15
  S0_1_99 --> S2_0_15
  S1_8_01 --> S2_0_16
  S2_0_13 --> S2_0_16
  S2_0_14 --> S2_0_16
  S1_4_01 --> S2_0_16
  S1_3_04 --> S2_0_16
  S1_3_05 --> S2_0_16
  S1_3_07 --> S2_0_16
  S1_3_08 --> S2_0_16
  S1_2_01 --> S2_0_16
  S1_2_02 --> S2_0_16
  S1_1_07 --> S2_0_16
  S1_0_06 --> S2_0_16
  S1_0_07 --> S2_0_16
  S0_1_99 --> S2_0_16
  S2_0_13 --> S2_0_17
  S2_0_16 --> S2_0_17
  S1_4_01 --> S2_0_17
  S1_4_09 --> S2_0_17
  S2_0_08 --> S2_0_17
  S1_3_05 --> S2_0_17
  S1_3_07 --> S2_0_17
  S1_3_08 --> S2_0_17
  S1_2_04 --> S2_0_17
  S1_0_07 --> S2_0_17
  S0_1_99 --> S2_0_17
  S2_0_17 --> S2_0_18
  S2_0_10 --> S2_0_18
  S2_0_11 --> S2_0_18
  S2_0_08 --> S2_0_01
  S2_0_11 --> S2_0_01
  S2_0_01 --> S2_0_02
  S2_0_09 --> S2_0_02
  S2_0_02 --> S2_0_03
  S2_0_02 --> S2_0_04
  S2_0_10 --> S2_0_04
  S2_0_02 --> S2_0_05
  S2_0_04 --> S2_0_05
  S1_3_12 --> S2_0_05
  S1_4_06 --> S2_0_05
  S1_5_05 --> S2_0_05
  S2_0_05 --> S2_0_06
  S1_5_05 --> S2_0_06
  S2_0_04 --> S2_0_07
  S2_0_06 --> S2_0_07
  S2_0_18 --> S2_0_07
  S2_0_08 --> S2_0_99
  S2_0_09 --> S2_0_99
  S2_0_10 --> S2_0_99
  S2_0_11 --> S2_0_99
  S2_0_12 --> S2_0_99
  S2_0_13 --> S2_0_99
  S2_0_14 --> S2_0_99
  S2_0_15 --> S2_0_99
  S2_0_16 --> S2_0_99
  S2_0_17 --> S2_0_99
  S2_0_18 --> S2_0_99
  S2_0_01 --> S2_0_99
  S2_0_02 --> S2_0_99
  S2_0_05 --> S2_0_99
  S2_0_07 --> S2_0_99
```
<!-- prettier-ignore-end -->
<!-- /generated -->

### S2.0-08 · Configuration, secrets and telemetry, as the cloud will mount them

- **Status:** todo
- **Kind:** build
- **Depends on:** S1.9-99, S1.3-07, S1.0-03
- **Requirements:** `NFR-31`, `NFR-28`, `NFR-33`, `NFR-17`
- **Decisions:** ADR-0001 (points 1–5), ADR-0010 (points 1, 3, 8, 9), ADR-0018 (point 4), ADR-0007 (point 4), ADR-0024 (rules 3, 5), ADR-0022 (point 5), ADR-0021 (points 1, 2, 4)
- **Was:** `S1-OPS-03`, `F-09`; step `S1.7-01` until 13 December 2026

**Outcome.** The API, the worker and the jobs refuse to start with a missing or malformed setting and name it; the secrets they need are mounted into the local environment as the cloud will mount them, and none is in the repository; and one trace runs from a client request through the job it launched, shown in an observability container and, by configuration, sent to Google Cloud once the cloud exists.

**Contract first.** The session commits the configuration keys of telemetry (exporter destination, sampling) into the configuration schema's list of names, so that the config lane writes the schema and the telemetry lane reads it without waiting; and the crash report's schema (no position field) in `packages/contracts`.

**Integration.** Before anything of the API is reachable beyond the machine the session narrows what `GET /health` tells anyone: the status alone, with the versions of Postgres and PostGIS kept for the console behind its sign-in (found at the gate of S1.0, where the endpoint gave the full build string of the database to a request with no header). The session merges the lane's observability container and the mounted secrets into `compose.yaml` and the observability container's address into `README.md` (root files no lane owns), adds the secret scanner's allow-list for the local emulator keys at the repository's root, and runs `docker compose up` with one request that launches a job.

**Done when**

- After `docker compose up` with the configuration schema in force, one request that launches a job shows as one trace in the observability container, and the API refuses to start when a telemetry variable is malformed, naming it.
- The containers of the local environment read every secret from the mounted bundles, `compose.yaml` holds none, and a test commit with a fake key fails the secret scan in `pnpm lint` and in the pipeline.

#### infra · Configuration and secrets, as the cloud will mount them

- **Owns:** `.github/**`, `apps/api/src/platform/config/**`, `apps/api/src/configure-api.ts`, `docker/secrets/**`
- **Was:** `S1-OPS-03`

**Goal.** No secret is in the repository; the application validates its configuration at start; the secrets the cloud will keep in Secret Manager are mounted into the local containers the way Cloud Run mounts a secret, in the same bundles, so that the code reads them the same way in both places and the move to the cloud only fills the entries.

**Tasks**

- [ ] Define the configuration schema of the API, worker and jobs; the process refuses to start with a missing or malformed value and names it without printing it.
- [ ] Bundle the secrets — database strings, object-store keys, model and speech keys, the entitlement-snapshot signing key, the tick's local secret — into at most the number of entries Secret Manager's free allowance covers (ADR-0024, rule 3), and mount each bundle into the local containers as a file read the way the cloud's mounted secret will be read. The values live outside the repository, beside the keys the owner already keeps there; the shape of each bundle is in it.
- [ ] Add a secret scanner to `pnpm lint` and the pipeline, with an allow-list for the local emulator keys in `docker/`.
- [ ] Generate the entitlement-snapshot key pair and the per-environment pseudonym secret as documented one-off steps; rotate by adding a new version.
- [ ] Give the schema a cloud profile: started in it, the process refuses every address the schema marks as a stand-in's — `FIREBASE_AUTH_EMULATOR_HOST` first, with which the SDK would accept unsigned tokens — and requires what only the cloud has, so that the cloud is reached by configuration alone.

**Lane done when**

- A test commit with a fake key fails the secret scan in the pipeline.
- Started in the cloud profile with an emulator's address set, the API exits naming the setting (test).
- Starting the API without a required variable exits with a message naming the variable (test).
- Starting the local environment with a bundle missing names the bundle and the setting it lacks (test).

**Owner only.** Putting the real keys of the model and speech providers into the local bundle, outside the repository.

#### api · Observability baseline

- **Owns:** `apps/api/src/platform/telemetry/**`, `apps/api/src/entrypoint.ts`, `apps/api/src/ports/job-launcher/**`, `docker/observability/**`
- **Was:** `F-09`

**Goal.** The API, the worker and the batch jobs emit structured logs, metrics and traces through OpenTelemetry with one trace identifier from the client request through a launched job, to a local observability container and, by configuration, to Google Cloud; mobile crashes go to a crash reporter behind a wrapper.

**Tasks**

- [ ] Instrument the API, worker and jobs with the OpenTelemetry SDK: HTTP server and client, database and outgoing port calls; exporter destination is configuration, nothing runs beside the application in the cloud.
- [ ] Structured JSON logs with the trace identifier; a redaction layer that writes a hash in place of a person's identifier and refuses to log fields named or shaped as coordinates, tokens, e-mail addresses or codes.
- [ ] Propagate the trace identifier from the client request into a launched job (`JobLauncher` argument, S1.3-07) so that one trace spans the request and the work it started.
- [ ] Add a single observability container to `compose.yaml` that receives logs, metrics and traces and shows them in a browser; document its address in `README.md`.
- [ ] Add a test that a log line produced from a request carrying a person's identifier and a coarse cell contains neither.

**Lane done when**

- After `docker compose up` and one request that launches a job, the observability container shows one trace covering the request and the job.
- The redaction test passes; a deliberate log of an e-mail address in a test is written as a hash.

#### client · Crash reporter wrapper

- **Owns:** `apps/mobile/src/crash-reporting/**`
- **Was:** `F-09`

**Goal.** Mobile crashes go to a crash reporter behind a wrapper, with a no-op local adapter until a provider is chosen.

**Tasks**

- [ ] Add the crash reporter wrapper to the mobile application with a no-op local adapter; the report schema has no position field.

**Lane done when**

- The application starts with the no-op adapter, and a deliberate crash in a test reaches the wrapper with a report that has no position field.

**Owner only.** Choosing the crash reporter's provider, which needs an account; until then the no-op adapter stays.

### S2.0-09 · Release and rollback by digest on this machine, and the reachability page

- **Status:** todo
- **Kind:** build
- **Depends on:** S2.0-08, S1.2-04, S1.0-03
- **Requirements:** `NFR-29`, `NFR-38`, `NFR-33`, `NFR-23`, `EDT-9`
- **Decisions:** ADR-0002 (point 2), ADR-0026 (points 3, 4), ADR-0023 (points 1, 2), ADR-0001, ADR-0010, ADR-0019, ADR-0020, ADR-0032 (Not verified), README "Checks that come before building on a decision"
- **Was:** `S1-OPS-04`, `S1-OPS-05`; step `S1.7-02` until 13 December 2026

**Outcome.** One command builds the image once, pushes it by digest to a registry of the local environment, runs the migrations before the new image takes traffic, starts it by digest, checks it, and rolls back to an earlier digest without touching the schema — the steps the pipeline will run against the cloud in `S2.0-02`; and a page shows which of the services a phone or a browser talks to directly answer — here their stand-ins — and which of the three map applications open.

**Contract first.** The session fixes the addresses the page calls (API, the console's hosting, public bucket, a signed link of the private bucket, the Firebase services) as configuration — the stand-ins of the local environment now, the outputs of the Terraform of `S2.0-01` later — and a test Route of the fixed town whose three map links the page opens, built with the export functions of S1.2-04.

**Integration.** The session merges the registry into `compose.yaml`, releases the current `main` into the local environment, opens the page against it in a browser and on a phone on the home network, and rolls back once.

**Done when**

- After a release the local environment answers `GET /health/live` from the image of the recorded digest; the rollback returns it to the previous digest and the previous release's smoke test passes against it; and the page reports every stand-in reachable from the developer's machine.

**Owner only.** Opening the page on a phone on the home network.

#### infra · Release and rollback by digest, in the local environment

- **Owns:** `tools/release/**`, `docker/registry/**`
- **Was:** `S1-OPS-04`

**Goal.** A release of the local environment is what a release of the cloud will be: one image built once and pushed by digest, the migrations run with it before the services take it, the services started by digest and checked, and a way back to any earlier digest without touching the schema. The steps are written so that the release workflow of the cloud runs the same ones with other targets.

**Tasks**

- [ ] Add a registry to the local environment (a container the session merges into `compose.yaml`) and a release command that builds the image once, pushes it by digest and records the digest and the release tag.
- [ ] Run `migrate` with the new image before the API, the worker and the jobs are started from it; stop the release if it fails.
- [ ] Start the services by digest, then call `GET /health/live` and one read endpoint once (not periodically), and roll back by itself if either fails.
- [ ] Add a rollback command that takes a digest (default: the previous release) and starts it again with no schema step.
- [ ] Record each release's last migration, so that "marked deprecated in an earlier release" is checked against releases and not against migration files (`apps/api/migrations/README.md`).

**Lane done when**

- A release starts the services from the recorded digest with no manual step, and its log shows the migrations completing before the API is started from it.
- The rollback command returns the services to the previous digest, and the previous release's smoke test passes against it.

#### tools · Reachability page

- **Owns:** `tools/reachability-page/**`, `apps/mobile/src/developer/**`
- **Was:** `S1-OPS-05`

**Goal.** A test page calls every service a phone or a browser talks to directly — the API's address, Firebase Authentication, Firebase Cloud Messaging, the public bucket's address and a signed link of the private bucket, the console's hosting — and opens the links of the three map applications a Route is handed to, and shows which answered. Here it runs against the stand-ins of the local environment; published with the cloud in `S2.0-02`, it is the page of the check from Belarus, `S2.0-03`.

**Tasks**

- [ ] Build the page as a static page of its own that needs nothing but the addresses it is given, so that it can be published before anything else is deployed. It has one row per service, each with the time to answer and the result; it creates nothing (anonymous sign-in is attempted against a test-only path that deletes the user at once, or only the service's discovery endpoint is called).
- [ ] Add one row for each of the three map links of ADR-0032 — Yandex Maps, Google Maps and Apple Maps — that opens a test Route with stops in between and lets the person record whether the application or its page opened (ADR-0032, "Not verified").
- [ ] Add a "copy result" button that produces a text the owner can paste back; the page stores nothing.
- [ ] Include an Android build variant of the same checks reachable from the app's developer menu.
- [ ] Document what the page proves and what it does not (one network, one moment).

**Lane done when**

- The page reports every stand-in of the local environment as reachable (test against compose).

### S2.0-10 · Compatibility suites and the load harness

- **Status:** todo
- **Kind:** build
- **Depends on:** S2.0-09, S1.1-04, S1.1-07, S1.2-01, S1.2-04, S1.0-03, S1.0-04
- **Requirements:** `NFR-29`, `NFR-38`, `NFR-4`, `NFR-32`
- **Decisions:** ADR-0025 (points 3, 6), ADR-0026 (point 4), ADR-0027 (point 8), ADR-0003 (consequences), ADR-0024 (consequences)
- **Was:** `S1-OPS-10`, `S1-OPS-11`; step `S1.7-03` until 13 December 2026

**Outcome.** Every change runs the previous release's contract and suite against the current server and schema, and a repeatable harness reports the latency of warm and cold Route requests under the design load against the local environment — in the pipeline at a reduced rate, and in full on demand; its run against the cloud is `S2.0-04`'s.

**Contract first.** The session fixes the names of the two new pipeline jobs and where in `.github/workflows/ci.yml` they run, and the machine-readable result format of the load harness, so the lanes write their own workflow files and the session wires them.

**Integration.** The session adds both suites and the reduced load run to `ci.yml`, cuts a second release with the command of S2.0-09 so that the compatibility jobs have a previous one, and runs the load harness once in full against the local environment.

**Done when**

- On `main`, after two releases, the pipeline runs both compatibility jobs and the reduced load run, and each passes against its baseline.

#### tools · Compatibility suites

- **Owns:** `tools/compatibility/**`, `.github/workflows/compatibility.yml`
- **Was:** `S1-OPS-10`

**Goal.** On every change the pipeline runs the previous release's contract against the current server, and the previous release's suite against the schema after the current migrations, so that a rollback by digest and old app builds keep working.

**Tasks**

- [ ] Package each release's contract tests (requests and expected response shapes generated from its OpenAPI document and its journal entry versions) as an artefact attached to the release.
- [ ] Add a pipeline job that starts the current server in compose and runs the previous release's contract tests against it.
- [ ] Add a pipeline job that applies the current migrations to a database, then starts the previous release's image against it and runs that release's integration suite.
- [ ] Add a test that every journal entry type and event version of the previous release is still accepted.

**Lane done when**

- Both jobs run and pass on `main` once two releases exist; a deliberately removed column still used by the previous release fails the second job.

#### tools · Load and latency harness

- **Owns:** `tools/load/**`, `.github/workflows/load.yml`
- **Was:** `S1-OPS-11`
- **Needs:** The Route request endpoint and the journal intake.

**Goal.** A repeatable harness drives the design load — 50 Route requests a minute at peak and the journal traffic of 500 Outings in progress — against the compose environment, and later against the cloud with no change but its target, and reports the 95th-percentile latency of warm requests and of the first request after an idle period.

**Tasks**

- [ ] Write the load scenarios with a standard load-testing tool: Route requests from a fixed set; journal batches at the rate of 500 Outings; Route Page loads.
- [ ] Add a cold-path measurement: wait past the container's and the database's idle suspension, then time one Route request end to end, repeated.
- [ ] Report the percentiles, the planner pool's queue and the instance's memory in a short machine-readable result.
- [ ] From the results, write what has to be added to carry ten times the design load — instances, the size of the pool, the size of the database — and name anything that would have to be redesigned (`NFR-32`).
- [ ] Run the harness against compose in the pipeline at a reduced rate as a regression check on warm latency; the full run is on demand.

**Lane done when**

- The reduced run in the pipeline is gated on regression against a baseline stored from the same kind of runner; the full run against the local environment is compared with the thresholds of `NFR-4`.
- The full run produces the result file in the format that the run against the cloud (`S2.0-04`) will produce.
- The result states how ten times the design load is reached by adding capacity, or lists what stands in the way.

### S2.0-11 · What else the cloud does, imitated

- **Status:** todo
- **Kind:** build
- **Depends on:** S2.0-08, S2.0-10, S1.3-07, S1.3-08
- **Requirements:** `NFR-33`, `NFR-4`, `NFR-31`
- **Decisions:** ADR-0010 (points 1, 3, 8, 9), ADR-0001, ADR-0019, ADR-0020, ADR-0024 (rule 3)
- **Was:** step `S1.7-04` until 13 December 2026

**Outcome.** Every cloud service the product talks to has a stand-in in the local environment that behaves as the service does where the code can tell the difference: the API reaches the database through a pooler in the mode of the cloud database's pooler, runs with the memory and processors of one cloud instance and starts again from stopped, stands behind a proxy that ends TLS, and the console is served with the headers of its hosting. The adapters for the cloud are written here and run against stand-ins that speak the services' own interfaces: the job launcher's cloud adapter against a stand-in of the platform's job API, the hourly tick with an identity token from a local issuer, push through Firebase Cloud Messaging against a catcher of the service's send request. What no stand-in can show is written down, for the cloud steps of this increment to measure.

**Contract first.** The session writes in `docs/development.md` the list of the cloud's services the product uses, the stand-in of each in the local environment, and what each stand-in cannot show — reachability from Belarus, idle cost, the real cold start of the platform, its allowances — so that the lanes build to the list.

**Integration.** The session merges the lanes' containers into `compose.yaml`, runs the smoke test and the end-to-end walks of the web through the proxy and the pooler, runs the cold path of the load harness of S2.0-10 against the API started from stopped, and updates the list of `docs/development.md` with what was found.

**Done when**

- The smoke test and the end-to-end walks of the web pass with the API reached through the proxy over TLS and the database reached through the pooler in the mode of the cloud's.
- The API runs within the memory and processors of one cloud instance, and the cold path of the harness reports the first Route request after the API and the database were stopped, beside the six seconds of `NFR-4`.
- The local environment runs the adapters written for the cloud, not adapters of its own: a job launched through the cloud adapter of the `JobLauncher` port runs as a container of the released image, a tick with no identity token of the scheduler's identity is refused, and a notification sent by the adapter of Firebase Cloud Messaging is caught with its device token and payload, none reaching a real device unless the configuration says so.
- Where an adapter's client cannot be pointed at a stand-in, `docs/development.md` names the adapter, why, and the cloud step of this increment that proves it.

#### infra · The database and the API as the cloud runs them

- **Owns:** `docker/pooler/**`, `docker/proxy/**`, `docker/console-hosting/**`

**Goal.** The API meets in the local environment what it will meet in the cloud: a pooled database connection, the limits of one instance, a stop when idle and a start on the next request, a proxy in front of it, and the console served as its hosting serves it.

**Tasks**

- [ ] Put a connection pooler in front of Postgres in transaction mode, as the cloud database's pooled connection works (ADR-0010), and connect the API through it — the worker, the jobs and the migrations directly, as in the cloud. Prove that nothing of the API relies on a session: a prepared statement, an advisory lock or a `SET` held across transactions breaks on the pooler, and a test makes the break visible.
- [ ] Give the API the memory and processors of one cloud instance, and a way to stop it and the database when idle and start them on the next request, as scaling to zero and the database's suspension do; time the first request after a stop.
- [ ] Put a reverse proxy that ends TLS, with a local certificate, in front of the API and the web, and set `TRUSTED_PROXY_HOPS` to its one hop, so that a caller with no token is limited by their own address and not by the proxy's (what S1.1-07 left to the cloud).
- [ ] Serve the console's static build from a container with the headers its hosting will send: HTTPS only, strict transport security, the content security policy.

**Lane done when**

- The integration suite passes with the API on the pooled connection, and the test of a session-bound statement fails on it as it would in the cloud.
- A request with no token through the proxy is limited by the caller's address (integration test).

#### api · The platform's interfaces, imitated

- **Owns:** `docker/push-catcher/**`, `docker/job-platform/**`, `docker/token-issuer/**`, `apps/api/src/ports/notifier/**`, `apps/api/src/ports/job-launcher/**`, `apps/api/src/platform/scheduler/**`
- **Needs:** The `JobLauncher` port and the hourly tick of S1.3-07; the `Notifier` port of S1.3-08.

**Goal.** The code that talks to the cloud's own services is written and runs on this machine, so that the move finds no adapter that has only met doubles: push has a stand-in as e-mail has the mail catcher, the job launcher meets a stand-in of the platform's job API, and the tick is called with an identity token as the scheduler will call it. The cloud adapter of the job launcher, the tick's check of the scheduler's identity and the push channel came here from S1.3 on 13 December 2026: nothing before this step uses them.

**Tasks**

- [ ] Write the push channel of the `Notifier` port: the adapter of Firebase Cloud Messaging through the Admin SDK (ADR-0020), with its fault double. Add a push catcher that answers the send request of Firebase Cloud Messaging's HTTP API, keeps what it received and shows the device token, the title, the body and the data in a browser; point the adapter at it by configuration. If the adapter's client cannot be given another address, send from the adapter over the documented HTTP API, whose address is configuration.
- [ ] Write the cloud adapter of the `JobLauncher` port, which starts a Cloud Run job execution by name through the platform's API with the service's own identity. Add a stand-in of the platform's API for running a job by name that starts the job's container from the released image with the arguments it was given, and run the cloud adapter against it, with the credentials of a local stand-in of the platform's metadata; the local adapter of S1.3-07 stays only for tests that need no container engine.
- [ ] Make the tick accept only the scheduler's identity, verified from its identity token. Add a local issuer of identity tokens that signs as the cloud's issuer does and publishes its keys; the cron container calls the tick with its token, and the tick verifies it by the same code as in the cloud, with the issuer, the audience and the identity as configuration. The shared local secret of S1.3-07 is removed.

**Lane done when**

- An integration test sends a notification through the port and reads it from the catcher with its token and payload.
- An integration test launches the `environment-report` job through the cloud adapter and reads its exit status from the stand-in; a tick with no token, with a token of another identity or for another audience is refused.

### S2.0-12 · Field protocol and calibration

- **Status:** todo
- **Kind:** build
- **Depends on:** S2.0-09, S1.6-04, S1.4-06, S1.5-05
- **Requirements:** `NFR-3`, `NFR-25`, `OUT-3`
- **Decisions:** ADR-0027 (points 3, 14, 15), ADR-0009 (point 11)
- **Was:** `S1-OUT-22`; step `S1.7-05` until 13 December 2026

**Outcome.** The owner has what is needed to walk the reference Outing and calibrate from it: an export of the device log, a script that computes the measures and compares estimated legs with walked times, a command that turns a recorded walk into a trigger fixture, and the written protocol. The phone takes the Route Pack of the reference Outing from the local environment over the home network before the walk.

**Contract first.** The session commits before the lanes start: the format of the exported device log (fixes, trigger events, Visits, planned against actual times, estimated legs with their walked times) and a synthetic exported log in that format.

**Integration.** Export a log of a played-back test walk from the emulator and run the script on it.

**Done when**

- A log exported from a test walk played back in the emulator gives, through the script, the four measures and the comparison of estimated legs with walked times.

**Owner only.** Walk the reference Outing in Minsk per the protocol on both phones; set the calibrated trigger constants and the detour factor of the estimate; accept or reject `NFR-3` and `NFR-5` thresholds; check SC-1 end to end.

#### client · Export of the device log

- **Owns:** `apps/mobile/src/outing/field-log/**`
- **Was:** `S1-OUT-22`
- **Needs:** A prepared reference Outing in Minsk with verified Stories and Narrations, whose Route Pack a phone on the home network downloads from the local environment.

**Goal.** A person exports, on purpose, the device log of a test walk.

**Tasks**

- [ ] Add an export of the device log of a test walk (fixes, trigger events, Visits, planned against actual times), made by the person on purpose.

#### tools · Measures, fixtures and the protocol

- **Owns:** `tools/field-protocol/**`, `packages/triggers/src/testing/recorded/**`
- **Was:** `S1-OUT-22`

**Goal.** An agent provides the tools and the owner walks the reference Outing, so that the trigger constants and `NFR-3` are calibrated from real data and recorded test walks become fixtures.

**Tasks**

- [ ] Write a script that computes from an exported log: automatic starts per Place, false starts, delay after entering the radius, and the planned-against-actual duration.
- [ ] Compare in the same script every estimated leg (ADR-0009, point 11) with its walked time, and print the detour factor the walk implies.
- [ ] Turn exported test-walk tracks, marked as recorded for this purpose, into trigger fixtures.
- [ ] Write the field protocol: how the phone takes the Route Pack from the local environment at home, shows the whole Route at walking zoom before leaving so that the map's tiles are kept on the phone — in the street nothing on the developer's machine can be reached — and sends its journal back after the walk; the reference Outing twice with the screen locked on both phones, once with the network cut after Start; what to record.

**Lane done when**

- The script prints the four measures for a synthetic exported log.
- A recorded test walk can be added as a fixture by one command.

### S2.0-13 · Product events and ratings

- **Status:** todo
- **Kind:** build
- **Depends on:** S1.8-01, S1.6-04, S1.2-01, S1.1-07, S1.0-04, S1.0-07, S0.1-99
- **Requirements:** `ANL-1`, `ANL-4`, `NFR-17`, `FBK-1`, `FBK-2`, `FBK-5`
- **Decisions:** ADR-0021 (points 5, 6, 9), ADR-0017 (points 1, 2, 7, 8)
- **Was:** `S1-FBK-02`, `S1-FBK-03`; step `S1.8-03` until 13 December 2026

**Outcome.** Product events that cannot hold a coordinate arrive from devices through the journal and from the server in the transaction of the change, and are staged under a per-person pseudonym; at the end of a Story and of an Outing a person can rate it, offline, once.

**Contract first.** The session commits before the lanes start: the event catalogue in `packages/contracts` (the second task of the server lane), including the rating events; the journal entry types of both ratings with their versions; and the texts of the rating controls in `packages/i18n`.

**Integration.** Make the device write to the journal the events of the catalogue that happen on it — Outing started, paused, finished and abandoned, Visit recorded, Story started and share heard, and its trigger events — and run the journal suite with events and ratings.

**Done when**

- A test Outing in the Android emulator with a played-back track, rated at the end of a Story and of the Outing with the network cut, leaves after resending exactly one rating of each and exactly one staged event of each kind it produced (end-to-end test).

#### api · Product events and pseudonyms, then ratings

- **Owns:** `apps/api/src/modules/measurement/**`, `apps/api/src/modules/feedback/**`, `apps/api/migrations/**`, `tools/architecture-tests/src/event-schemas.test.ts`, `tools/journal-suite/**`
- **Was:** `S1-FBK-02`, `S1-FBK-03`
- **Needs:** The journal intake on the server and the device journal (ADR-0017, point 7), through which device events travel; the device records its own trigger events (fired, confirmed, asked, false start) for trigger reliability.

**Goal.** Product events are defined as versioned schemas in `contracts` that cannot hold a coordinate, arrive from devices through the journal and from the server in the same transaction as the change, and are written to a staging table under a per-person pseudonym. Ratings of Stories and Outings are stored from the first day for later use. The events come first in this lane; the ratings emit them.

**Tasks**

- [ ] Create the `measurement` module and schema: staging table, per-person pseudonym keys (random key per person; pseudonym = keyed hash of the identifier).
- [ ] Define the event catalogue in `contracts` with type and version: Route requested and offered, Route option chosen, Outing started, paused, finished and abandoned, Visit recorded with how detected, Story started and share heard, trigger events of the device, rating given, Correction sent, second Route requested, planned and actual duration; the first completed Outing is the activation event (`ANL-4`).
- [ ] Restrict event fields to enumerations, bounded integers, identifiers of Places, Routes and Outings, and times rounded to five minutes; add an architecture test that rejects any event schema with a non-integer number, a pair of numbers or a free-text field.
- [ ] Accept journal entries of event type and write them to staging in the transaction that applies the entry; reject entries that do not match their schema.
- [ ] Write a stated purpose for each event type next to its schema (`NFR-17`) and a test that none lacks one.
- [ ] Create the `feedback` module and schema: Story ratings (person, Story, Place, language, value), Outing ratings (person, Outing, value), one per person and subject; a repeat replaces the earlier value.
- [ ] Add journal entry types for both ratings with their versions; apply them idempotently.
- [ ] Emit the rating events of this lane's catalogue in the same transaction.
- [ ] Extend the journal suite: ratings given offline, the network cut, resent and the process killed — zero lost, zero duplicated.

**Lane done when**

- The schema test fails on a deliberately added `lat` number field and on a free-text field.
- Events sent through the journal with the network cut and resent appear in staging exactly once (journal suite extended with events).
- The extended journal suite passes for ratings.

#### client · Rating controls

- **Owns:** `apps/mobile/src/feedback/**`, `apps/mobile/src/outing/playback/**`, `apps/mobile/src/screens/outing/**`
- **Was:** `S1-FBK-03`
- **Needs:** The end-of-Story and end-of-Outing moments in the Outing screens; the journal on device and server.

**Goal.** At the end of a Story the listener can mark "liked" or "did not like", and at the end of an Outing each member can rate it; both are optional, work offline, arrive once, and are stored from the first day for later use.

**Tasks**

- [ ] Add the controls to the Story player (app and web) and the end-of-Outing screen; dismissing them never blocks playback or navigation.

**Lane done when**

- The interface test shows the Story ends and the next one plays whether or not the rating is answered.

### S2.0-14 · Corrections, their outcome and their inbox

- **Status:** todo
- **Kind:** build
- **Depends on:** S2.0-13, S1.9-02, S1.5-01, S1.4-03, S1.4-09, S1.3-07, S1.3-08, S1.0-07, S0.1-99
- **Requirements:** `FBK-3`, `CUR-7`, `CUR-1`
- **Decisions:** ADR-0017 (point 1), ADR-0031 (point 14), ADR-0019 (point 1), ADR-0012 (point 9), ADR-0015 (point 7), ADR-0030 (point 17)
- **Was:** `S1-FBK-04`, `S1-CUR-10`, `S1-CUR-07`, `S1-CUR-14` (part); step `S1.8-04` until 13 December 2026

**Outcome.** A Guest or a User corrects a statement of a Story or the data of a Place; a Curator decides it in one inbox — a Correction about a Place as a Proposed Change, one about a statement in the Dossier editor — and its author sees the outcome; the verification queue puts Places with open Corrections higher.

**Contract first.** The session commits before the lanes start: in `packages/contracts`, the journal entry type of a Correction, the endpoint of "my Corrections", and the console's endpoints of the inbox (list, take, decide with outcome); on the interface of the `feedback` module, those operations and the count of open Corrections per Place; on the interface of the `places` module, filing a Correction about a Place as a Proposed Change and reading its outcome back; the texts of the screens in `packages/i18n`.

**Integration.** Wire the console's inbox to the endpoints, and run SC-6 end to end on the fixed town.

SC-6 is a scenario of stage S2 since 13 December 2026, when this step moved here from S1 with the Corrections it needs; its test through the console alone came with it from `S1.9-02`.

**Done when**

- SC-6 on the fixed town with replayed models and speech: a listener taps a sentence in the app and sends a Correction, a Curator fixes the fact through the console's inbox, the Story and Narration are regenerated, and the listener sees the outcome (scenario test).
- SC-6 passes through the console's API alone, with one entry of the audit log per action, in the pipeline's job of the console's scenarios (`S1.9-02`), and that job fails when an action of it writes no audit entry.

#### api · Corrections and their outcome

- **Owns:** `apps/api/src/modules/feedback/internal/corrections/**`, `apps/api/src/modules/places/internal/corrections/**`, `apps/api/migrations/**`, `tools/journal-suite/**`
- **Was:** `S1-FBK-04`
- **Needs:** Statement and source identifiers in a Story's text (KNW); the Proposed Change of a Place (ADR-0031) into which a Correction about a Place's data turns; the Corrections inbox in the console (`CUR-7`) where a Curator decides.

**Goal.** A person — Guest or User — attaches a Correction to a statement with its source or to a Place's data ("closed", "moved", "wrong hours", "missing from the base"), it reaches a Curator with a status, and its author sees the outcome.

**Tasks**

- [ ] Add Corrections to the `feedback` schema: author, target (statement and source of a Story version, or a Place with a kind of data issue, or a missing Place with a point picked on the map), text, status (received, in review, accepted, rejected, fixed), outcome note, times.
- [ ] Expose on the module interface the operations the Curator's inbox calls (list, take, decide with outcome); a Correction about the data of a Place is handed to the places module when it is filed and becomes a Proposed Change there, so that the Curator decides it once, in that queue, and this module reads the outcome back (ADR-0031, point 14); every decision is audited.
- [ ] In the places module, turn a Correction about the data of a Place into a Proposed Change whose evidence is the Correction's identifier alone, routed to the Curator by the rules of S1.3-07, and report the Curator's decision on it back as the Correction's outcome (moved from S1.3-06 on 13 December 2026).
- [ ] Write the outbox intent "Correction outcome" in the transaction of the decision.
- [ ] Extend the journal suite: a Correction sent offline arrives once.

**Lane done when**

- The journal suite passes for Corrections.
- A Correction about a Place produces one Proposed Change, and accepting it marks the Correction's outcome.

#### client · Correcting a statement or a Place

- **Owns:** `apps/mobile/src/feedback/corrections/**`, `apps/mobile/src/screens/outing/story/**`, `apps/mobile/src/screens/place/**`
- **Was:** `S1-FBK-04`

**Goal.** A person taps a sentence of a Story or opens a Place's card to send a Correction, and sees its status and outcome.

**Tasks**

- [ ] Add the journal entry type and the interface: tap a sentence in the Story text to correct it; a Place's card offers the Place-data kinds; the Correction and the Complaint are offered in different places and named differently.
- [ ] Show "my Corrections" with status and outcome to the author; a Guest's outcome is read by the device.

**Lane done when**

- Steps "taps the sentence and sends a Correction" and "the listener is told the outcome" of `SC-6` pass in a scenario test, with the Curator's decision made through the module interface.

#### console · Corrections inbox, and open Corrections in the verification queue

- **Owns:** `apps/console/src/screens/corrections/**`, `apps/console/src/screens/verification-queue/**`
- **Was:** `S1-CUR-10`, `S1-CUR-07`
- **Needs:** Corrections as filed by the feedback track (statement, its source, the claim, or a claim about a Place), and their status and outcome shown to the author by that track and the notifications track. The count of open Corrections per Place from the feedback track.

**Goal.** A Curator sees Corrections in one inbox. A Correction about a Place opens as a Proposed Change. A Correction about a statement shows the sentence, its facts and sources and the claim, and leads into the Dossier editor. Each decision becomes the Correction's outcome. Draft Dossiers with open Corrections rise in the verification queue.

**Tasks**

- [ ] Add the inbox as the Proposed-Change queue filtered by origin, plus statement Corrections from the knowledge module.
- [ ] Add the statement view (sentence, facts, sources, claim) with "fix the fact", "reject" and "accept without change".
- [ ] Record the outcome for the feedback track.
- [ ] Add open Corrections to the configured ordering of the verification queue of S1.4-03, beside Key Place, popularity and sensitivity, with the count shown in the reason for each Place's rank.
- [ ] Write the SC-6 scenario test through the console's API alone, from a filed Correction to its outcome, assert one audit entry per action, and add it to the job of the console's scenarios of `S1.9-02` (moved from `S1.9-02` on 13 December 2026).

**Lane done when**

- An integration test of SC-6 on the fixed town: a Correction to a statement is fixed in the console, the Story and Narration are regenerated on replay, and the Correction carries its outcome.
- On the fixed town, the queue order matches the configured rule, and a sensitive Key Place with an open Correction comes first.

### S2.0-15 · Notifications, the daily export, and measures in the console

- **Status:** todo
- **Kind:** build
- **Depends on:** S2.0-13, S2.0-14, S1.5-05, S1.4-01, S1.4-09, S2.0-11, S1.3-05, S1.3-07, S1.3-08, S1.2-02, S1.0-06, S1.0-07, S0.1-99
- **Requirements:** `NTF-1`, `ANL-2`, `ANL-4`, `FBK-6`, `NFR-5`, `NFR-6`, `NFR-28`
- **Decisions:** ADR-0020 (points 1–4), ADR-0023 (point 4), ADR-0021 (points 7, 8), ADR-0024 (rule 3), ADR-0010 (point 7)
- **Was:** `S1-FBK-05`, `S1-FBK-06`, `S1-FBK-07`, `S1-FBK-01` (part); step `S1.8-05` until 13 December 2026

**Outcome.** A person is notified when Stories for a saved Route become ready and when a Correction of theirs has an outcome; once a day staged events become files and measures; Curators and Administrators see ratings, Corrections and measures in the console.

**Contract first.** The session commits before the lanes start: the migration of the aggregate tables of the `measurement` schema; the fixture of events with known answers (the fixture of the export lane's tests, which the console lane's test loads); in `packages/contracts`, the endpoint of the in-app list of notifications, the registration of a device's push token, and the internal endpoints of the console's views; the texts in `packages/i18n`.

**Integration.** Register the export as the daily task of the dispatcher in the compose environment, run it over the fixture, and open the console's views on the result.

**Done when**

- In the compose environment, the export job runs over the fixture of events, the console's views show the expected numbers, and a decided Correction of the fixture produces one notification to its author in the in-app list (scenario test).

#### api · Notifications of Stories ready and of a Correction's outcome

- **Owns:** `apps/api/src/modules/notifications/internal/stage-s1/**`, `apps/api/integration/notifications/**`
- **Was:** `S1-FBK-05`
- **Needs:** A domain event when a Story becomes available for a Place in a language (KNW); a way to find the saved Routes and Route Packs that contain a Place (RTE/OUT).

**Goal.** A person is notified when Stories for a saved Route become ready and when one of their Corrections has an outcome — by push on Android, and in the app's and web's own state for everyone.

**Tasks**

- [ ] Keep the device push tokens of a person in the `notifications` schema, registered and removed through the endpoint of the contract (moved from S1.3-06 on 13 December 2026: this is the first push).
- [ ] Handle the "Story available" event: find saved Routes of people whose Stories became complete or improved, and write one "Stories ready" intent per Route, batched so that ten Places finishing do not send ten notifications.
- [ ] Deliver "Correction outcome" (intent from S2.0-14).
- [ ] Respect the person's language for the text; a notification shows no Place coordinates or Story text.
- [ ] Tests with the push catcher of S2.0-11: one Route with several Places finishing yields one notification; a decided Correction yields one notification to its author and none to others.

**Lane done when**

- Both tests pass in the compose environment.

**Owner only.** Creating the Firebase project's messaging configuration and the Android application's registration in it (moved from S1.3-06); then confirming that a push sent from the local environment through Firebase Cloud Messaging arrives on a real Android phone. iPhone push is a recorded limitation until a paid Apple account exists.

#### client · Notifications on the device and the web

- **Owns:** `apps/mobile/src/notifications/**`
- **Was:** `S1-FBK-05`

**Goal.** A notification opens the right screen, and on the web and on iPhone the same is shown in an in-app list.

**Tasks**

- [ ] Register the device's push token from the Android build, and remove it on sign-out and deletion (moved from S1.3-06).
- [ ] Open the right screen from a notification on Android; on the web and on iPhone show the same in an in-app list read from the API.

**Lane done when**

- The Android build in the emulator registers its token with the local API, and signing out removes it (test against the contract).

#### api · Daily export and the measures

- **Owns:** `apps/api/src/modules/measurement/internal/export/**`, `apps/api/src/modules/measurement/internal/measures/**`, `apps/api/src/jobs/**`
- **Was:** `S1-FBK-06`
- **Needs:** The cost ledger of Preparation (ADR-0012, point 5) for time and cost per Place.

**Goal.** Once a day a job exports staged events to files in the private bucket, deletes the staged rows, computes every product measure with DuckDB over the files, and writes the results into aggregate tables.

**Tasks**

- [ ] Write the `export-events` job: read staged rows in pages, write them as files partitioned by day and event type through `ObjectStore`, delete exactly the rows written, resumable after a kill without loss or duplicate files.
- [ ] Write the measures as named DuckDB queries in code: share of started Outings finished; share of Stories heard among Places visited; share of people who request a second Route; reliability of automatic starts and false starts per Outing (`NFR-5`); planned versus actual duration (`NFR-3`); activations (`ANL-4`); time and cost of Preparation per Place from the ledger (`NFR-6`).
- [ ] Write results into aggregate tables of the `measurement` schema by day and city; aggregates hold no pseudonym.
- [ ] Register the job as the daily task of the hourly dispatcher.
- [ ] Tests on a fixture of events with known answers: each measure equals its expected value; killing the job mid-export and rerunning yields the same files and an empty staging table.

**Lane done when**

- The fixture test passes for every measure of `ANL-2`, `ANL-4` and `NFR-5`.
- After the job runs in the compose environment, the staging table is empty and the files are in the private bucket.

**Room to improve.** A retention rule for event files once the 10 GB of object storage is measured against volume.

#### console · Feedback and measures in the console

- **Owns:** `apps/console/src/screens/measures/**`, `apps/api/src/modules/measurement/internal/console/**`, `apps/api/src/modules/feedback/internal/console/**`
- **Was:** `S1-FBK-07`
- **Needs:** The console's dashboard area (`CUR-8`), into which these views go.

**Goal.** Curators and Administrators see ratings, Corrections and product measures in aggregate in the console, without asking a developer.

**Tasks**

- [ ] Add internal read endpoints over the aggregate tables and over Corrections by status, city and kind.
- [ ] Build the console views: ratings of Stories by Place and language; Outing ratings; Corrections by status and age; each measure of `ANL-2` over time; activations.
- [ ] Restrict the views to Curator and Administrator roles; nothing personal is shown.
- [ ] Test: with the fixture of the export lane loaded, every view shows its expected numbers.

**Lane done when**

- The fixture test passes, and the role test of S1.3-05 covers the new endpoints.

### S2.0-16 · Backups, administration and account deletion

- **Status:** todo
- **Kind:** build
- **Depends on:** S1.8-01, S2.0-13, S2.0-14, S1.4-01, S1.3-04, S1.3-05, S1.3-07, S1.3-08, S1.2-01, S1.2-02, S1.1-07, S1.0-06, S1.0-07, S0.1-99
- **Requirements:** `ACC-6`, `NFR-15`, `NFR-30`, `CUR-9`
- **Decisions:** ADR-0019 (point 8), ADR-0021 (point 5), ADR-0010 (point 6), ADR-0027 (point 9), ADR-0026 (point 7, consequences), ADR-0024 (rules 3, 6), ADR-0012 (point 6)
- **Was:** `S1-OPS-06`, `S1-CUR-13`, `S1-ACC-11`, `S1-ACC-03` (part); step `S1.8-06` until 13 December 2026

**Outcome.** A weekly backup and a monthly restore rehearsal run by themselves; an Administrator grants roles, sets limits, budgets and Plans and reads the audit log in the console; and a person deletes their account, after which nothing personal is retrievable through any API.

**Contract first.** The session commits before the lanes start: the retention of backups as configuration (a fixed number of weeks), which the deletion lane's privacy test asserts; the migrations for the record of backup runs and of deletion requests; in `packages/contracts`, the deletion endpoint; the texts of the confirmation screen in `packages/i18n`.

**Integration.** Register the deletion handlers in their module classes, and run the deletion and the backup together: a person deleted after a backup is gone from every API, and the backup that still holds them is beyond the retention at its stated date.

**Done when**

- In the compose environment, a person with data in every module deletes their account from the app, the workflow completes, every read endpoint and console view returns nothing personal, and the latest backup is listed with the date it ages out (scenario test).

#### api · Backups and the restore rehearsal

- **Owns:** `apps/api/src/jobs/**`, `apps/api/integration/backup/**`, `infra/README.md`
- **Was:** `S1-OPS-06`

**Goal.** A weekly job writes a compressed dump to the private bucket and deletes dumps older than the fixed retention, and a monthly job restores the latest dump into a fresh database, applies the migrations after it, checks the result and reports it.

**Tasks**

- [ ] Write the `backup` job: a compressed dump over a direct connection to the private bucket under a dated key; delete dumps beyond the retention (a fixed number of weeks, configuration).
- [ ] Write the `restore-rehearsal` job: create a fresh database (a temporary database locally; a temporary branch or database on the provider in the cloud), restore the latest dump, apply pending migrations, run the integrity checks (row counts per module schema, the audit log readable, one Route replanned from its stored request), drop the database.
- [ ] Register both with the hourly dispatcher (weekly and monthly); record each run's result and raise an alert through the outbox on failure.
- [ ] Write the restore procedure for a real incident in `infra/README.md`, including the database's own short-range restore.
- [ ] Tests in the compose environment: backup then rehearsal succeeds; a corrupted dump makes the rehearsal fail and alert.

**Lane done when**

- Both compose tests pass.

**Room to improve.** Measure the dump's network transfer against the database plan's monthly allowance, and lengthen or shorten the interval from it.

#### console · Administration

- **Owns:** `apps/console/src/screens/administration/**`
- **Was:** `S1-CUR-13`
- **Needs:** Granting and revoking internal roles (identity track); Plans and what they grant, editable without a release (entitlements track); reading the audit log (identity track).

**Goal.** An Administrator grants and revokes internal roles, sets the limits on Preparation and the monthly budgets, edits what each Plan grants, and reads the audit log.

**Tasks**

- [ ] Expose the endpoints of Administration in the identity module: granting and revoking roles, and reading the audit log filtered by person, action, entity and period, each behind the Administrator role and audited (moved from S1.3-01 on 13 December 2026: this is the first step to call them).
- [ ] Add the roles view over the identity track's interface.
- [ ] Add limits on Preparation, monthly budgets per provider and quantity, and the budget per Place.
- [ ] Add the Plans editor over the entitlements track's interface.
- [ ] Add the audit log with filters by person, action and object.

**Lane done when**

- An integration test changes a budget, a limit, a role and a Plan's grant through the console API, and each change appears in the audit log.

#### api · Account deletion

- **Owns:** `apps/api/src/modules/identity/internal/deletion/**`, `apps/api/src/modules/profile/internal/deletion/**`, `apps/api/src/modules/planning/internal/deletion/**`, `apps/api/src/modules/outings/internal/deletion/**`, `apps/api/src/modules/feedback/internal/deletion/**`, `apps/api/src/modules/measurement/internal/deletion/**`, `apps/api/src/modules/places/internal/deletion/**`, `apps/api/integration/deletion/**`
- **Was:** `S1-ACC-11`
- **Needs:** The durable workflow runtime in the worker (ADR-0012, point 10); a delete handler on every module that holds a person's data (saved Routes, Outing history and Visits; change records of Places keep no text and no author of a Correction, ADR-0031).

**Goal.** A person deletes their account, or a Guest their server data, from the app or the web; one durable workflow removes the Firebase user, applies the rules of §4.1 to every store, deletes their files and destroys their event pseudonym key, and a test proves nothing personal is retrievable through any API afterwards.

**Tasks**

- [ ] Add the deletion endpoint; the request is recorded and the workflow enqueued and the worker launched (S1.3-08) in the same request.
- [ ] Write the workflow: delete handlers of every module in order (Profile, private Routes, Outing history, Corrections with their texts and authorship removed from change records), files through `ObjectStore`, the Firebase user, the pseudonym key; each step idempotent and resumable.
- [ ] Write the places module's handler: a change record whose origin was a deleted Correction keeps only that its origin was a Correction, and loses its identifier (ADR-0031, point 3; moved from S1.3-02 on 13 December 2026).
- [ ] Define the domain contract for later stages: published Routes and Reviews unpublished and deleted (S3), names on Chat messages in other people's Outings replaced with "deleted user" (S2) — handlers added by those packages.
- [ ] Write the privacy test: create a person with data in every module, delete, then call every read endpoint (as the person, as another person and as an Administrator) and query the console's views; nothing personal is returned. Assert that backups age out by the fixed retention of the backup lane and that logs hold only hashes.
- [ ] Kill the worker at each step of the workflow and restart it; the deletion completes once.

**Lane done when**

- The privacy test passes in the pipeline and fails when any module's delete handler is removed (test of the test); no text or author of a Correction survives in any change record.
- The kill-at-each-step test passes.

#### client · Deleting an account in the app and on the web

- **Owns:** `apps/mobile/src/account-deletion/**`
- **Was:** `S1-ACC-11`

**Goal.** A person asks for the deletion from the app or the web, confirms it, and the device's data goes with it.

**Tasks**

- [ ] Add the confirmation screen for deletion in the app and on the web.
- [ ] Clear the device's local data on completion; a Guest's deletion removes the device data and the Guest's server records.

### S2.0-17 · Budgets and alerts; privacy tests

- **Status:** todo
- **Kind:** build
- **Depends on:** S2.0-13, S2.0-16, S1.4-01, S1.4-09, S2.0-08, S1.3-05, S1.3-07, S1.3-08, S1.2-04, S1.0-07, S0.1-99
- **Requirements:** `NFR-14`, `NFR-16`, `NFR-17`, `NFR-22`, `NFR-28`, `NFR-31`, `NFR-34`, `EDT-9`
- **Decisions:** ADR-0024 (rules 5–7), ADR-0021 (points 3, 5), ADR-0001 (point 5), ADR-0027 (point 9), ADR-0019 (point 8), ADR-0006 (point 11), ADR-0032 (points 2, 6)
- **Was:** `S1-OPS-07`, `S1-OPS-08`; step `S1.9-01` until 13 December 2026

**Outcome.** The console shows what can run out against its allowance and budget, and every alert but the platform's own is raised by the system through the outbox; and automated tests prove that no exact coordinate of a person reaches the server or another map application, that model and speech requests carry no identifier, that every collected item has a purpose, and that one person cannot read another's data.

**Contract first.** The session commits before the lanes start: the migration of the usage table; the alert intents of the outbox; in `packages/contracts`, the internal endpoint of the operations view; and the names of the quantities of ADR-0024 rule 7 that the job writes and the view reads.

**Integration.** Run the scripted S1 scenario of the privacy lane with the operations job running. The platform's own alerts and billing budgets are Terraform, and come with the cloud (`S2.0-07`).

**Done when**

- In the compose environment, the operations view shows every quantity from stand-in values, a ledger budget reached in a test raises one alert through the outbox, and the privacy suite passes over the same run (scenario test).

#### api · Usage, budgets and system alerts

- **Owns:** `apps/api/src/modules/operations/**`, `apps/api/src/ports/usage/**`, `apps/api/src/jobs/**`
- **Was:** `S1-OPS-07`
- **Needs:** The cost ledger with monthly budgets per provider (ADR-0012, points 5–6); Preparation failure counts from the workflow state.

**Goal.** What can run out is read daily, and every alert but the platform's is raised by the system through the outbox.

**Tasks**

- [ ] Write a daily task that reads usage from the platforms' APIs (Cloud Run instance time, the database provider's consumption, object-storage size) into a usage table; locally the same task reads stand-in values.
- [ ] Raise the other alerts from the system through the outbox to Administrators: Preparation failing repeatedly, a ledger budget reached, outbox or journal backlog, allowance above a threshold, rehearsal failed.

**Lane done when**

- Reaching a ledger budget in a test raises one alert through the outbox and stops the work that would exceed it.

#### console · The operations view

- **Owns:** `apps/console/src/screens/operations/**`
- **Was:** `S1-OPS-07`, `S1-OPS-06`

**Goal.** The console shows what can run out — instance hours including those held by connections, database compute hours and network transfer, storage, and each ledger budget — refreshed daily.

**Tasks**

- [ ] Build the console's operations view: usage against each free allowance and each ledger budget, with the date the allowance resets; last results of backup, rehearsal, export and Freshness Check runs; outbox backlog and journal intake backlog.

**Lane done when**

- The operations view shows every quantity of ADR-0024 rule 7 in the compose environment from stand-in values; from real ones in the cloud is `S2.0-07`'s.
- The first rehearsal's result is visible in the console's operations view.

#### tools · Privacy tests

- **Owns:** `tools/privacy-tests/**`, `apps/api/src/ports/privacy-guard/**`, `apps/api/integration/privacy/**`, `apps/api/migrations/inventory/**`
- **Was:** `S1-OPS-08`
- **Needs:** The Route request with a coarse start cell (RTE); the model and speech ports' request shapes (KNW, RTE).

**Goal.** Automated tests prove that exact coordinates of a person never reach the server, that requests to model and speech services carry no identifier of a person and no location finer than the city, that every collected item has a stated purpose, and that one person cannot read another's data.

**Tasks**

- [ ] Add a guard on the model and speech ports that rejects a request containing a person's identifier, an e-mail address or a coordinate finer than the city, with a test per port.
- [ ] Add a test that the Route request schema accepts a start or finish taken from the person's position only as a cell of the stated size, and that the server stores and logs nothing finer.
- [ ] After a scripted S1 scenario in the compose environment, scan the database, the object storage and the logs for coordinate-shaped values of the scenario's track; only Place data and points picked on the map may appear.
- [ ] Keep a data inventory beside each module's schema — each personal column with its purpose — and a test that fails for a personal column without one.
- [ ] Add a test that walks every person-required endpoint as another person and gets a refusal or an empty result for the first person's data.
- [ ] Add a test that nothing handed over to another map application — no link of any target and neither file — holds a point taken from the person's position (ADR-0032, point 2).

**Lane done when**

- Every test above passes in the pipeline; each fails on a deliberate violation (a coordinate in a log line, an identifier in a model request, a column without purpose).

### S2.0-18 · Sizing from the measurements

- **Status:** todo
- **Kind:** build
- **Depends on:** S2.0-17, S2.0-10, S2.0-11
- **Requirements:** `NFR-4`, `NFR-32`
- **Decisions:** ADR-0003 (consequences), ADR-0024, ADR-0010 (not verified)
- **Was:** `S1-OPS-12`; step `S1.9-03` until 13 December 2026

**Outcome.** The limits of the API's instance, the planner pool, the thresholds of the system's alerts and the free-allowance warnings of the operations view are set from the measurements of the load harness on the local environment, with the limits of one cloud instance (S2.0-11); whatever the measurements did not confirm is written down as a limitation of the stage, and the same sizing against the cloud is `S2.0-07`'s.

**Done when**

- A rerun of the load harness of S2.0-10 against the local environment after the change is recorded beside the values it was set from.

#### infra · Sizing from the measurements

- **Owns:** `apps/api/src/platform/config/**`, `apps/api/src/modules/operations/**`
- **Was:** `S1-OPS-12`

**Goal.** The instance's memory and processors, the planner pool's size, the alert thresholds and the free-allowance warnings are set from the measurements, and what the measurements did not confirm is written down as a limitation.

**Tasks**

- [ ] Set the limits of the API's container and the pool size in configuration from the measured planning time, graph and matrix memory, and cold-path latency; the session carries the limits into `compose.yaml`.
- [ ] Set the allowance thresholds of the operations view and the system's alerts from what the operations job measured over an idle day and a day of tests.
- [ ] Record the measured values and any threshold not met as limitations, for the gate of this increment (`S2.0-99`) and the record of stage S2 (`S2.3-99`).

**Lane done when**

- A rerun of the harness after the change meets `NFR-4` warm and cold on the local environment, or the miss is recorded as a limitation with its number.

**Owner only.** Deciding to accept a missed threshold as a limitation or to spend to meet it.

### S2.0-01 · The cloud environment in Terraform

- **Status:** todo
- **Kind:** build
- **Depends on:** S2.0-08, S2.0-11
- **Requirements:** `NFR-29`, `NFR-34`, `NFR-31`, `NFR-33`
- **Decisions:** ADR-0001 (points 1–5), ADR-0002 (points 1, 2), ADR-0010 (points 1, 3, 8, 9), ADR-0019 (point 2), ADR-0024 (rules 3, 5)
- **Was:** `S1-OPS-02`

**Outcome.** Every cloud resource the product needs is described in Terraform and created by it, the secrets bundles of the local environment are entries of Secret Manager, and the image of the last local release starts in the cloud with no change but its configuration.

**Done when**

- `terraform validate` and `terraform plan` run in the pipeline with no changes pending after the first apply, and every resource in the plan carries a component label (a test over the plan's JSON).
- The image of the last release starts as the Cloud Run service with its secrets from Secret Manager and answers `GET /health/live`, and one request that launches a job shows as one trace in Google Cloud's telemetry.

**Owner only.** Creating the Google Cloud billing account (Poland) and project, the Cloudflare and Neon accounts, the state bucket, and approving the first apply; every later change that creates a paid resource.

**Owner only.** Entering every real secret value into Secret Manager.

**Tasks**

- [ ] Describe the Cloud Run service for the API (one instance at most, scale to zero, image by digest variable, the memory and processors the local environment ran with in S2.0-11) and the jobs `worker`, `job` and `migrate` in a Tier 1 region set as a variable next to the database's region.
- [ ] Describe the one Cloud Scheduler job calling the tick hourly with an identity token, and the service identities with least privilege (the API may start jobs; jobs may read their secrets).
- [ ] Describe Firebase Authentication with the Google provider, messaging, and Hosting for the console's static build with the headers of S2.0-11. Keep its automatic removal of old anonymous users off (`autodelete_anonymous_users = false` of `google_identity_platform_config`), with a comment pointing to ADR-0019 point 2 (moved here from S1.1-07, which had no Terraform to write it in).
- [ ] Set what the local environment set for its own proxy to the cloud's: `TRUSTED_PROXY_HOPS` to the number of proxies in front of the API; the Firebase project and its web key as build arguments of the image (`EXPO_PUBLIC_FIREBASE_PROJECT_ID`, `EXPO_PUBLIC_FIREBASE_API_KEY`), with no emulator address; and the cloud profile of the configuration schema (S2.0-08), which refuses the address of every stand-in.
- [ ] Describe the public and private R2 buckets with the Cloudflare provider and the CORS rules the web needs; the database is a Neon project whose connection strings (pooled for the API, direct for the worker and migrations) are supplied as secrets — through a Terraform provider if one meets ADR-0002's rule of OpenTofu compatibility, otherwise created by the owner.
- [ ] Add workload identity federation for the GitHub repository; the state lives in a Cloud Storage bucket; label every resource with its component.
- [ ] Extend the pipeline's Terraform check with `plan` against the real state on `main` (read-only), and document the bootstrap in `infra/README.md`.
- [ ] Create a Secret Manager entry for each bundle that S2.0-08 mounts locally, mounted into the service and jobs in the same way.
- [ ] Switch the exporter of telemetry to Google Cloud by configuration.
- [ ] Enforce HTTPS only and strict transport security on the API and the console's hosting.

**Room to improve.** A second, short-lived environment per pull request — not free while idle today, so not built.

### S2.0-02 · Deployment by the pipeline, and the reachability page in the cloud

- **Status:** todo
- **Kind:** build
- **Depends on:** S2.0-01, S2.0-09
- **Requirements:** `NFR-29`, `NFR-38`
- **Decisions:** ADR-0002 (point 2), ADR-0026 (points 3, 4), ADR-0023 (points 1, 2), ADR-0032 (Not verified)
- **Was:** `S1-OPS-04`, `S1-OPS-05`

**Outcome.** A merge to `main` deploys the image, the console and an Android APK to the cloud by the steps of the local release — migrations before traffic, a check, and rollback by digest — and the reachability page of S2.0-09 is published there for the check from Belarus.

**Done when**

- What S2.0-11 wrote for the cloud against stand-ins is proven on the deployed environment: a job launched through the `JobLauncher` port runs as a Cloud Run job, and a tick of the hourly trigger from any identity but the scheduler's is refused.
- After a merge to `main` the deployed environment answers `GET /health/live`, the console's hosting and the reachability page, and the page reports every service reachable from the pipeline's runner.
- Running the rollback workflow returns the service to the previous digest, and the previous release's smoke test passes against it.
- What no stand-in could show is proven against the real services: a Guest registers with the real Google provider on the deployed web and on the Android build, a push sent from the deployed API arrives on an Android phone, and the map is read from the public bucket by range requests on the web and on both phones (ADR-0008, "Not verified").
- A Route Page link pasted into a messenger shows the Route's name and its preview image (the owner's check).

**Owner only.** Approving the GitHub environment that holds the deployment permission; installing the APK on test phones; signing in with a real Google account and confirming the push and the map on the phones; pasting a Route Page link into a messenger and confirming the preview (moved from S1.2-04, where only the Open Graph tags and the image can be checked, since a messenger cannot reach the local environment).

**Tasks**

- [ ] Add the release workflow: build the image once, push it to GitHub Container Registry by digest, record the digest and the release tag — the release command of S2.0-09 with the registry and the services of the cloud as its targets.
- [ ] Run `migrate` as a Cloud Run job with the new image before the service receives the new digest; stop the deployment if it fails.
- [ ] Deploy the service by digest through Terraform; afterwards call `GET /health/live` and one read endpoint once (not periodically) and roll back automatically if either fails.
- [ ] Add a rollback workflow that takes a digest (default: the previous release) and redeploys it with no schema step.
- [ ] Build and deploy the console to Firebase Hosting, and build an Android APK attached to each release.
- [ ] Authenticate only through workload identity federation; no long-lived key exists in the repository or its settings.
- [ ] Publish the reachability page of S2.0-09 as a static page of its own (`infra/reachability.tf`), with the deployed addresses as its configuration, so that it can be opened before anything else is deployed.

### S2.0-03 · check: reachability from Belarus

- **Status:** todo
- **Kind:** check
- **Depends on:** S2.0-02
- **Requirements:** —
- **Decisions:** ADR-0001, ADR-0010, ADR-0019, ADR-0020, ADR-0032 (Not verified)
- **Was:** `C-06`

**Outcome.** It is known, from a network in Belarus, whether each service a phone or a browser talks to directly answers, and whether the links of the three map applications open.

**Done when**

- The results hold an outcome for every service from at least one network in Belarus.
- Every service that failed has a replacement named, and the step that makes the replacement is in this plan.

**Owner only.** Finding a person in Belarus to open the page, on a phone and in a browser, on mobile and fixed networks.

**Tasks**

- [ ] Write the instruction for whoever opens the page published by S2.0-02.
- [ ] Record the results in `docs/checks/S2.0-03-reachability.md`; for a service that does not answer, name what replaces it behind its port.

### S2.0-04 · check: idle cost and latency

- **Status:** todo
- **Kind:** check
- **Depends on:** S2.0-02, S2.0-10
- **Requirements:** —
- **Decisions:** ADR-0024, ADR-0010, ADR-0008, ADR-0009
- **Was:** `C-05`

**Outcome.** It is measured, not assumed, that the deployment stays free while idle and answers within the thresholds after an idle period.

**Done when**

- Each measurement of the list has a figure, the date it was taken and the allowance or threshold it is compared with, beside the figure the local environment gave for it in `S2.0-10` and `S2.0-11`.
- Every figure that leaves less than a safe margin has a decision recorded for the owner.

**Owner only.** The cloud accounts the environment runs in; starting the full run of the load harness, which uses free instance and database hours.

The sizes that exist only once a city is published and prepared are measured by S2.0-06.

**Tasks**

- [ ] Measure the database's compute hours over an idle day and over a day of tests.
- [ ] Run the load harness of S2.0-10 once in full against the cloud, and measure the first request after an idle period end to end, against the six seconds of `NFR-4`, and a warm request against three.
- [ ] Record every figure in `docs/checks/S2.0-04-measurements.md` next to its allowance or threshold and the local figure, and set the budgets and the alert thresholds from them.

### S2.0-05 · What was gathered and prepared locally, moved to the cloud

- **Status:** todo
- **Kind:** build
- **Depends on:** S2.0-02, S2.0-04, S1.3-12, S1.4-06, S1.5-05
- **Requirements:** `PLC-7`, `PLC-8`, `NFR-33`
- **Decisions:** ADR-0010 (points 3–5), ADR-0030 (points 14, 15), ADR-0031 (point 15), ADR-0026
- **Was:** `S1-PLC-19`

**Outcome.** The cloud deployment holds what the local environment produced — the base of Places of the country, the published version of the first city, its Dossiers, Stories and Narrations — moved, not made again; the jobs that keep it current run there, and the Freshness Checks are switched on.

**Done when**

- A Route asked for in the first city through the deployed web returns options drawn with their walking lines on the map read from the public bucket, with the same Stories and Narrations as in the local environment.

#### data · The local environment's data moved to the cloud

- **Owns:** `tools/move-to-cloud/**`
- **Was:** `S1-PLC-19`
- **Needs:** The cloud environment: Cloud Run jobs, the database on Neon with a direct connection, both buckets, secrets, the hourly trigger deployed.

**Goal.** One command carries the data of the local environment to the cloud, once, and proves that both sides hold the same.

**Tasks**

- [ ] Stop the local side first: stop its hourly trigger, let the worker finish the workflows in flight, and refuse to move while any is unfinished — a workflow that lives on both sides would run, and spend, twice.
- [ ] Move the database once: a dump of the data alone, restored into the cloud database that the pipeline has already migrated. The command refuses to run unless both sides stand at the same migration, and refuses a database that already holds data; it applies no migration itself (ADR-0026).
- [ ] Copy the content-addressed files of both buckets, each verified by its hash. This part is repeatable: a second run copies only what is missing. Check that no row holds the address of a bucket — rows name files by hash.
- [ ] Carry the internal roles across: the owner's local Curator, Moderator and Administrator identity is mapped to the owner's identity in the cloud, so that verifications and the audit log keep their author. Every other account of the local environment is a test account and is left behind with what it owns.
- [ ] Compare the two sides after the move: the same identifier of the city version, the same counts of Places, Dossiers, Stories and Narrations.
- [ ] Run `city-build` once in the cloud for the first city, to prove the jobs run there: from the same base it publishes the same version identifier.
- [ ] Measure on a cloud instance the memory taken by the pedestrian graph and the matrix of the published city, and the time of a search.
- [ ] Switch on the hourly trigger and the Freshness Checks in the cloud and confirm the first dispatch; the local side stays stopped, so that one side keeps the base current.

**Lane done when**

- The cloud API answers `publishedCityVersion` for the first city with a version whose blobs are in the buckets.
- A second run of the file copy copies nothing, and a second run of the database move is refused (test against two local environments).
- A verification made locally shows its Curator in the cloud console.

**Owner only.** Approve the move and running the jobs in the cloud account.

### S2.0-06 · check: sizes once a city is published and prepared, in the cloud

- **Status:** todo
- **Kind:** check
- **Depends on:** S2.0-05, S1.5-05
- **Requirements:** —
- **Decisions:** ADR-0024, ADR-0010, ADR-0008, ADR-0009
- **Was:** `C-07`

**Outcome.** The sizes that the decisions estimated are measured on the first real city, in the cloud.

**Done when**

- Each measurement has a figure, the date it was taken and the limit it is compared with.
- Every figure that leaves less than a safe margin has a decision recorded for the owner.

**Tasks**

- [ ] Measure the size of the city's map file and of the database after the first Preparation.
- [ ] Record every figure in `docs/checks/S2.0-06-sizes.md` next to the estimate of its decision record and the limit it must stay under: the free storage of the database and of the object store, the memory of an instance.

### S2.0-07 · Platform alerts, billing budgets and sizes in the cloud

- **Status:** todo
- **Kind:** build
- **Depends on:** S2.0-04, S2.0-06, S2.0-18
- **Requirements:** `NFR-28`, `NFR-34`, `NFR-4`, `NFR-32`
- **Decisions:** ADR-0024 (rules 5–7), ADR-0003 (consequences), ADR-0010 (not verified)
- **Was:** `S1-OPS-07`, `S1-OPS-12`

**Outcome.** Platform alerts are at most three, billing budgets warn the owner well below the ceiling, and the instance's size, the planner pool, the alert thresholds and the free-allowance warnings are set from the measurements of S2.0-04 and S2.0-06; whatever they did not confirm is written down as a limitation.

**Done when**

- The Terraform plan has no more than three alert conditions (test over the plan).
- A rerun of the load harness against the cloud after the change meets `NFR-4` warm and cold, or the miss is recorded as a limitation with its number.
- The console's operations view shows every quantity of ADR-0024 rule 7 from the real values of the platforms.

**Owner only.** Setting the budget amounts and the ceiling's notification address; deciding to accept a missed threshold as a limitation or to spend to meet it.

**Tasks**

- [ ] Define at most three platform alert conditions in Terraform: the API not answering (a check of `GET /health/live`, which does not touch the database), a high rate of server errors, and one left for the database's compute hours if the provider exposes it.
- [ ] Add billing budgets well below the owner's ceiling, with notification to the owner.
- [ ] Switch the daily usage task of S2.0-17 from stand-in values to the platforms' APIs.
- [ ] Set the instance size and pool size in Terraform and configuration from the measured planning time, graph and matrix memory, and cold-path latency; set the allowance thresholds of the operations view and the alerts from the measured database hours per idle day and per test day.

### S2.0-99 · Gate: closing S2.0

- **Status:** todo
- **Kind:** gate
- **Depends on:** S2.0-08, S2.0-09, S2.0-10, S2.0-11, S2.0-12, S2.0-13, S2.0-14, S2.0-15, S2.0-16, S2.0-17, S2.0-18, S2.0-01, S2.0-02, S2.0-05, S2.0-07
- **Requirements:** —
- **Was:** the gate `S1.7-99` until 13 December 2026, and the parts of the walks of `S1.8-99` and `S1.9-99` whose steps moved here

**Outcome.** S2.0 is closed: every build step is done or dropped, and the screens it built have had their one front review, with what it found improved.

**Done when**

- Every build step of S2.0 is done or dropped.
- The screens S2.0 built had one front review by `.claude/skills/ui-review/SKILL.md`, which looked for what reads as machine-made and for poor UI; what it found is corrected in the gate's pull request.
- The gate's "Review" field holds the outcome of that review.

**The front review looks at.** The screens S2.0 builds, each beside its approved image under `design/approved/`, in both themes and both languages: rating a Story and an Outing; a Correction on a sentence or a Place and its outcome (`correction`, `corrections`); the notifications on the device and on the web with their settings (`notifications`, `web-notifications`); deleting an account in the app and on the web (`delete-account`, `web-delete`); the export of the device's log; the reachability page; and in the console, the Corrections inbox (`console-corrections`), the measures and ratings on the dashboards (`console-dashboards`), Administration (`console-admin`) and the operations view (`console-operations`).

**Tasks**

- [ ] Run the procedure of `.claude/skills/stage-gate/SKILL.md` for S2.0.

## S2.2 — The Party, live

The phases of a Party that happen in real time, all on the gateway that opens only while they last: the Chat with Complaints and the Moderator, the Meeting Point with position sharing, and the Outing in which every member sees the Visits of the others and listens in their own language.

Stage S2 starts with feedback, operations and the cloud (`S2.0`). The Party agrees on its Route in stage S1 (`S1.10`) since the owner's decision of 13 December 2026, so the Party of this stage is already invited, has answered and has chosen; what it adds is what happens live, then what surrounds it (`S2.3`).

**Outcome.** A Party chats, gathers at the Meeting Point and goes on one Outing in which Visits tick off on every phone and browser.

<!-- generated:increment S2.2 -->
<!-- prettier-ignore-start -->
```mermaid
flowchart LR
  classDef done fill:#d3f9d8,stroke:#2b8a3e,color:#000
  classDef progress fill:#fff3bf,stroke:#e67700,color:#000
  classDef blocked fill:#ffe3e3,stroke:#c92a2a,color:#000
  classDef todo fill:#f1f3f5,stroke:#868e96,color:#000
  classDef outside fill:#ffffff,stroke:#868e96,stroke-dasharray:4 3,color:#000
  S2_2_01["<b>S2.2-01</b><br/>Real-time gateway"]:::todo
  S2_2_02["<b>S2.2-02</b><br/>Chat"]:::todo
  S2_2_03["<b>S2.2-03</b><br/>Complaints and the Moderator"]:::todo
  S2_2_04["<b>S2.2-04</b><br/>Meeting Point and position sharing"]:::todo
  S2_2_05["<b>S2.2-05</b><br/>The shared Outing"]:::todo
  S2_2_99{{"<b>S2.2-99</b><br/>Gate: closing S2.2"}}:::todo
  S1_10_01(["S1.10-01"]):::outside
  S1_3_05(["S1.3-05"]):::outside
  S2_0_04(["S2.0-04"]):::outside
  S2_0_99(["S2.0-99"]):::outside
  S2_0_99 --> S2_2_01
  S1_10_01 --> S2_2_01
  S2_0_04 --> S2_2_01
  S2_2_01 --> S2_2_02
  S1_10_01 --> S2_2_02
  S2_2_02 --> S2_2_03
  S1_3_05 --> S2_2_03
  S1_10_01 --> S2_2_03
  S2_2_01 --> S2_2_04
  S1_10_01 --> S2_2_04
  S2_2_01 --> S2_2_05
  S1_10_01 --> S2_2_05
  S2_2_01 --> S2_2_99
  S2_2_02 --> S2_2_99
  S2_2_03 --> S2_2_99
  S2_2_04 --> S2_2_99
  S2_2_05 --> S2_2_99
```
<!-- prettier-ignore-end -->
<!-- /generated -->

### S2.2-01 · Real-time gateway

- **Status:** todo
- **Kind:** build
- **Depends on:** S2.0-99, S1.10-01, S2.0-04
- **Requirements:** `NFR-13`, `NFR-32`
- **Decisions:** ADR-0018 (points 1–4, 7), ADR-0024 (rule 4), ADR-0003 (point 6)
- **Was:** `S2-05`

**Outcome.** A `realtime` module accepts WebSocket connections only during live phases of a Party, closes them after minutes without traffic, fans out in memory behind a `Fanout` port, and orders messages by a per-Outing sequence number stored in Postgres.

**Tasks**

- [ ] Add the WebSocket endpoint with the same schemas as REST; authenticate on connect; close idle connections.
- [ ] Write the `Fanout` port with its in-memory adapter; clients state the last sequence number they saw and fetch any gap through REST.
- [ ] Show instance hours held by connections on the operations view.
- [ ] Measure latency against `NFR-13` with the harness of `S2.0-10`.

**Done when**

- Messages sent from two devices arrive in the same order on all devices (test); Chat and positions meet 2 s and progress 5 s at the 95th percentile in the harness.

**Owner only.** Accepting the recorded limit of one instance (about a thousand connections) until the broker adapter is written.

### S2.2-02 · Chat

- **Status:** todo
- **Kind:** build
- **Depends on:** S2.2-01, S1.10-01
- **Needs:** The journal on the device for messages composed offline (ADR-0017); design of the Chat (`S1.10-01`).
- **Requirements:** `PTY-13`
- **Decisions:** ADR-0018 (points 3, 6), ADR-0020 (consequences)
- **Was:** `S2-06`

**Outcome.** A Party has a Chat of text messages, reactions and system events, used by Guest Participants on the web too, existing for the life of the Outing and removed with it; a message sent offline is delivered once.

**Tasks**

- [ ] Store messages with their sequence number in one transaction; system events ("Dima answered", "option 2 chosen") as messages of their own kind.
- [ ] Deliver to connected members through the gateway and to disconnected ones through push, de-duplicated by sequence number.
- [ ] Replace the author's name with "deleted user" in the account-deletion workflow of `S2.0-16`.
- [ ] Tests: offline message delivered once; Chat removed with its Outing.

**Done when**

- The tests above pass, and the account-deletion privacy test covers Chat.

### S2.2-03 · Complaints and the Moderator

- **Status:** todo
- **Kind:** build
- **Depends on:** S2.2-02, S1.3-05, S1.10-01
- **Needs:** The console's shell; design of Complaints and the Moderator's inbox in the console (`S1.10-01`).
- **Requirements:** `FBK-4`, `CUR-10`, `ACC-7`
- **Decisions:** ADR-0019 (points 6, 7)
- **Was:** `S2-07`

**Outcome.** Any Chat message can be the subject of a Complaint that goes to a Moderator, who can dismiss it, hide or remove the message, or restrict the person; a restricted person cannot post and is told so.

**Tasks**

- [ ] Add Complaints to the `feedback` module, distinct from Corrections in model and interface.
- [ ] Build the Complaints inbox in the console for the Moderator role; every decision audited.
- [ ] Add restrictions on a person checked by Chat (and later by publishing).
- [ ] Tests: a restricted person's message is refused with its code; a non-Moderator cannot reach the inbox.

**Done when**

- The tests above pass, and the console's role test covers the inbox.

### S2.2-04 · Meeting Point and position sharing

- **Status:** todo
- **Kind:** build
- **Depends on:** S2.2-01, S1.10-01
- **Needs:** The map component on app and web; design of the Meeting Point, statuses and position sharing (`S1.10-01`).
- **Requirements:** `PTY-14`, `PTY-15`, `NFR-14`
- **Decisions:** ADR-0018 (point 5), ADR-0027 (point 9)
- **Was:** `S2-08`

**Outcome.** The Party sees the Meeting Point and each member's status ("on my way", "here"); a member may share their position, off by default, limited in time, stoppable, ending when the Outing starts, relayed in memory and never stored.

**Tasks**

- [ ] Meeting Point and statuses in the Party's state.
- [ ] Position relay in memory only, with the time limit and the end at Start enforced on the server at relay time.
- [ ] Extend the privacy test: after sharing stops, no position in the database, object storage or logs.

**Done when**

- The extended privacy test passes; a shared position reaches the Party within 2 s at the 95th percentile.

### S2.2-05 · The shared Outing

- **Status:** todo
- **Kind:** build
- **Depends on:** S2.2-01, S1.10-01
- **Needs:** Visits delivered by the journal (OUT); manual Story playback on the web (`OUT-20`, S1 part); design of the shared Outing on app and web (`S1.10-01`).
- **Requirements:** `PTY-16`, `OUT-20`, `I18N-4`
- **Decisions:** ADR-0018 (point 6), ADR-0017
- **Was:** `S2-09`

**Outcome.** Visits are visible to every member as they arrive, each member listens on their own device in their own language, a device without a network catches up later, and the web shows the Route and shared progress.

**Tasks**

- [ ] Announce Visits to the Party through the gateway as the journal delivers them.
- [ ] Shared progress on the web page of the Outing.
- [ ] Two members at different Places: each device records its own Visits; progress shows both.
- [ ] Scenario test of `SC-3`: one Outing, Stories in Russian on one device and English on the other, progress shared.

**Done when**

- The `SC-3` scenario test passes, and progress reaches other members within 5 s at the 95th percentile.

### S2.2-99 · Gate: closing S2.2

- **Status:** todo
- **Kind:** gate
- **Depends on:** S2.2-01, S2.2-02, S2.2-03, S2.2-04, S2.2-05
- **Requirements:** —

**Outcome.** S2.2 is closed: every build step is done or dropped, and the screens it built have had their one front review, with what it found improved.

**Done when**

- Every build step of S2.2 is done or dropped.
- The screens S2.2 built had one front review by `.claude/skills/ui-review/SKILL.md`, which looked for what reads as machine-made and for poor UI; what it found is corrected in the gate's pull request.
- The gate's "Review" field holds the outcome of that review.

**The front review looks at.** The screens S2.2 builds, on iOS, Android and the web, each beside its image under `design/approved/`, in both themes and both languages: the Chat with what the system says in it, and its place without a network (`party-chat`); a Complaint and the Moderator's inbox in the console; the Meeting Point with each member's status and position sharing with its limits visible (`party-meeting`); and the shared Outing on the app and on the web (`party-outing`).

**Tasks**

- [ ] Run the procedure of `.claude/skills/stage-gate/SKILL.md` for S2.2.

## S2.3 — Around the Party, and closing stage S2

What a Party needs around its live phases — notifications, the Organizer's cover for the members, ratings and inviting the same people again, and the measures of whether Parties come together — and the closing of the stage.

**Outcome.** Scenarios SC-2 and SC-3 pass without a developer's help.

<!-- generated:increment S2.3 -->
<!-- prettier-ignore-start -->
```mermaid
flowchart LR
  classDef done fill:#d3f9d8,stroke:#2b8a3e,color:#000
  classDef progress fill:#fff3bf,stroke:#e67700,color:#000
  classDef blocked fill:#ffe3e3,stroke:#c92a2a,color:#000
  classDef todo fill:#f1f3f5,stroke:#868e96,color:#000
  classDef outside fill:#ffffff,stroke:#868e96,stroke-dasharray:4 3,color:#000
  S2_3_01["<b>S2.3-01</b><br/>Party notifications"]:::todo
  S2_3_02["<b>S2.3-02</b><br/>Organizer's cover, ratings and inviting again"]:::todo
  S2_3_03["<b>S2.3-03</b><br/>Party measures"]:::todo
  S2_3_99{{"<b>S2.3-99</b><br/>Closing stage S2"}}:::todo
  S1_10_01(["S1.10-01"]):::outside
  S1_10_04(["S1.10-04"]):::outside
  S1_3_08(["S1.3-08"]):::outside
  S1_4_01(["S1.4-01"]):::outside
  S2_0_15(["S2.0-15"]):::outside
  S2_2_03(["S2.2-03"]):::outside
  S2_2_04(["S2.2-04"]):::outside
  S2_2_05(["S2.2-05"]):::outside
  S2_2_99(["S2.2-99"]):::outside
  S2_2_99 --> S2_3_01
  S1_10_04 --> S2_3_01
  S1_3_08 --> S2_3_01
  S1_10_01 --> S2_3_01
  S2_2_05 --> S2_3_02
  S1_4_01 --> S2_3_02
  S1_10_01 --> S2_3_02
  S1_10_04 --> S2_3_03
  S2_0_15 --> S2_3_03
  S1_10_01 --> S2_3_03
  S2_2_03 --> S2_3_99
  S2_2_04 --> S2_3_99
  S2_3_01 --> S2_3_99
  S2_3_02 --> S2_3_99
  S2_3_03 --> S2_3_99
```
<!-- prettier-ignore-end -->
<!-- /generated -->

### S2.3-01 · Party notifications

- **Status:** todo
- **Kind:** build
- **Depends on:** S2.2-99, S1.10-04, S1.3-08, S1.10-01
- **Needs:** Design of Party notifications and their settings (`S1.10-01`).
- **Requirements:** `NTF-2`, `NTF-3`, `NTF-4`, `NTF-5`
- **Decisions:** ADR-0020 (points 2, 3, 5)
- **Was:** `S2-10`

**Outcome.** Party members are notified of a new answer (Organizer only), options offered, the option chosen, a reminder before the Outing and Chat messages; a Guest Participant may leave an e-mail for the chosen option and the reminder; each kind can be switched off; the Invitation page always shows the current state.

**Tasks**

- [ ] Write the intents for each kind in the transactions that cause them; the reminder as a due-time entry.
- [ ] Per-kind preferences per person, checked before delivery.
- [ ] Optional e-mail of a Guest Participant, deleted with the Outing.
- [ ] Test that the Invitation page reflects every state without any notification.

**Done when**

- A test per kind shows delivery and suppression when switched off.

**Owner only.** Buying the domain and switching on the e-mail provider for Guests in the cloud.

### S2.3-02 · Organizer's cover, ratings and inviting again

- **Status:** todo
- **Kind:** build
- **Depends on:** S2.2-05, S1.4-01, S1.10-01
- **Needs:** Design of the Party rating and "invite the same people" (`S1.10-01`).
- **Requirements:** `ENT-5`, `PTY-17`, `PTY-18`
- **Decisions:** ADR-0022 (point 3)
- **Was:** `S2-11`

**Outcome.** For the duration of an Outing the Organizer's entitlements extend to every member, each member rates the Outing for themselves, and a past Party can be invited again in one step.

**Tasks**

- [ ] Grant the Organizer's cover to members for the Outing's duration (grant source "Organizer's cover").
- [ ] Per-member rating at the end (reusing `S2.0-13`).
- [ ] "Invite the same people" copies the member list into a new Outing.
- [ ] Test with open access off: a Free Participant gets Route Packs through a Plus Organizer's cover and loses them after the Outing.

**Done when**

- The test above passes.

### S2.3-03 · Party measures

- **Status:** todo
- **Kind:** build
- **Depends on:** S1.10-04, S2.0-15, S1.10-01
- **Needs:** Design of the Party measures view in the console (`S1.10-01`).
- **Requirements:** `ANL-3`
- **Decisions:** ADR-0021 (point 7)
- **Was:** `S2-12`

**Outcome.** The share of invited people who answer, the time from Invitation to an agreed Route and the share of agreed Outings started are computed daily and shown in the console.

**Tasks**

- [ ] Add the Party events and the three measures with fixture tests.
- [ ] Add the view to the console.

**Done when**

- The fixture test passes for each measure.

### S2.3-99 · Closing stage S2

- **Status:** todo
- **Kind:** gate
- **Depends on:** S2.2-03, S2.2-04, S2.3-01, S2.3-02, S2.3-03
- **Requirements:** `NFR-13`
- **Decisions:** ADR-0027 (points 14, 15)
- **Was:** `S2-13`

**Outcome.** Stage S2 is closed by the rule of specification §7.4: `SC-2`, `SC-3` and `SC-6` pass without a developer's help, real-time thresholds are measured, S2's limitations are recorded, and the screens of S2.3 have had their front review. `SC-6` became a scenario of S2 on 13 December 2026, when the Corrections moved to `S2.0-14`.

**Tasks**

- [ ] Automated `SC-2` with four browser Participants without accounts.
- [ ] Check that the `SC-6` scenario test of `S2.0-14` passes in the pipeline, and walk it.
- [ ] Compare every screen built in this stage with its image under `design/approved/`, list the differences, and correct those the front review finds.
- [ ] Measure `NFR-13` in the cloud; record the one-instance limit and push limitations.
- [ ] Run the procedure of `.claude/skills/stage-gate/SKILL.md` for S2.3, as the gate that closes the stage.

**Done when**

- Every build step of S2 is done or dropped. An open check does not hold the stage (the owner's rule of 14 December 2026): a check still open at the stage's close goes into the known limitations of the record of §7.4 as "pending the owner's check: <step ID> — <what it measures>", and if its verdict later changes anything, that becomes a new step.
- `SC-2`, `SC-3` and `SC-6` scenario tests pass in the pipeline, and the stage record holds measured latencies.
- The screens S2.3 built had one front review by `.claude/skills/ui-review/SKILL.md`, which looked for what reads as machine-made and for poor UI; what it found is corrected in the gate's pull request.
- The gate's "Review" field holds the outcome of that review.

**Owner only.** A real Party of several people on phones and browsers; declaring the stage done. Neither holds the gate.

**The front review looks at.** The screens S2.3 builds, each beside its image under `design/approved/`, in both themes and both languages: the Party's notifications with their settings, the Organizer's cover, the rating by each member and "invite the same people", and the Party measures in the console.

## S3.1 — Routes in the Catalog

Routes that travel beyond one Party: Curator Routes and filters, publishing by Users with screening, ratings, Reviews and Catalog order, Complaints about publications, learning from ratings, the Recap and personal map, ask the guide, Story text in Belarusian, and the Pass, subscription and sandbox payments. Curator Routes come first, so the Catalog is never empty; payments are independent and can come at any point.

Stage S3 is delivered in two increments. This one ends when Routes can be published, found, rated, reviewed and complained about. It starts with the screens of the Catalog in full. Its steps are not yet cut into lanes: whoever reaches the stage does that first.

**Outcome.** A User publishes a Route, another finds it in the Catalog, completes an Outing on it, rates and reviews it, and a Complaint about a Review reaches a Moderator.

<!-- generated:increment S3.1 -->
<!-- prettier-ignore-start -->
```mermaid
flowchart LR
  classDef done fill:#d3f9d8,stroke:#2b8a3e,color:#000
  classDef progress fill:#fff3bf,stroke:#e67700,color:#000
  classDef blocked fill:#ffe3e3,stroke:#c92a2a,color:#000
  classDef todo fill:#f1f3f5,stroke:#868e96,color:#000
  classDef outside fill:#ffffff,stroke:#868e96,stroke-dasharray:4 3,color:#000
  S3_1_01["<b>S3.1-01</b><br/>Screens of the Catalog in full"]:::todo
  S3_1_02["<b>S3.1-02</b><br/>Curator Routes and Catalog filters"]:::todo
  S3_1_03["<b>S3.1-03</b><br/>Publishing by Users"]:::todo
  S3_1_04["<b>S3.1-04</b><br/>Ratings, Reviews and Catalog order"]:::todo
  S3_1_05["<b>S3.1-05</b><br/>Complaints about publications"]:::todo
  S3_1_99{{"<b>S3.1-99</b><br/>Gate: closing S3.1"}}:::todo
  S0_1_99(["S0.1-99"]):::outside
  S2_2_03(["S2.2-03"]):::outside
  S2_3_99(["S2.3-99"]):::outside
  S2_3_99 --> S3_1_01
  S0_1_99 --> S3_1_01
  S2_3_99 --> S3_1_02
  S3_1_01 --> S3_1_02
  S3_1_02 --> S3_1_03
  S2_2_03 --> S3_1_03
  S3_1_01 --> S3_1_03
  S3_1_03 --> S3_1_04
  S3_1_01 --> S3_1_04
  S3_1_04 --> S3_1_05
  S3_1_01 --> S3_1_05
  S3_1_01 --> S3_1_99
  S3_1_02 --> S3_1_99
  S3_1_03 --> S3_1_99
  S3_1_04 --> S3_1_99
  S3_1_05 --> S3_1_99
```
<!-- prettier-ignore-end -->
<!-- /generated -->

### S3.1-01 · Screens of the Catalog in full

- **Status:** todo
- **Kind:** build
- **Depends on:** S2.3-99, S0.1-99
- **Requirements:** —
- **Decisions:** ADR-0007, ADR-0022
- **Was:** `D-07`

**Outcome.** Every screen of stage S3 exists for iOS, Android and the web, in the approved design system, and the owner has approved them.

**Tasks**

- [ ] Draw the Catalog with its filters, a published Route with its rating and Reviews, and publishing a Route.
- [ ] Draw Complaints about publications and how a hidden item looks to its Author and to others.
- [ ] Draw the Recap, the personal map of Visits, and the suggestions for the Profile.
- [ ] Draw "ask the guide" with and without a network, and Story text in Belarusian.
- [ ] Draw Plus, the Pass, the subscription and the checkout with the sandbox provider.
- [ ] Draw the console's side: assembling and publishing Curator Routes, and the review of hidden items.
- [ ] Link the screens into a walk of scenario SC-7, review them as in `S0.1-99`, and walk the owner through.

**Done when**

- Scenario SC-7 can be followed from the first screen to the last on every system.
- The approved screens are exported under `design/approved/` and the owner's approval is recorded in `design/README.md`.

**Owner only.** The walk-through and the approval.

### S3.1-02 · Curator Routes and Catalog filters

- **Status:** todo
- **Kind:** build
- **Depends on:** S2.3-99, S3.1-01
- **Needs:** The Route Page and Route versions (EDT); the console's shell; design of the Catalog and its filters, and Catalog editing in the console (`S3.1-01`).
- **Requirements:** `CAT-2`, `CAT-3`, `CUR-11`
- **Decisions:** ADR-0010 (point 2)
- **Was:** `S3-01`

**Outcome.** Curators assemble and publish Catalog Routes for the Reference City, and people filter the Catalog by duration, themes, district and Travel Mode.

**Tasks**

- [ ] Create the `catalog` module: published Route versions, their state and author.
- [ ] Console editing of Catalog Routes (audited).
- [ ] Catalog screens with filters as plain queries.

**Done when**

- Filters return exactly the matching published Routes on a fixture (test).

### S3.1-03 · Publishing by Users

- **Status:** todo
- **Kind:** build
- **Depends on:** S3.1-02, S2.2-03, S3.1-01
- **Needs:** Design of publishing a Route (`S3.1-01`).
- **Requirements:** `CAT-4`, `CAT-5`, `CAT-8`
- **Decisions:** ADR-0010 (point 3); README "Decisions left for later stages" (covers, screening)
- **Was:** `S3-02`

**Outcome.** A User publishes a Route with a title, description and cover, screened automatically before publication; editing publishes a new version keeping rating and Reviews; the Author can unpublish; a restricted person cannot publish.

**Tasks**

- [ ] Draft, for the owner to accept, the decision on how covers are uploaded and stored, and how titles, descriptions and Custom Place names are screened.
- [ ] Publishing flow on app and web; Custom Places appear as plain points without Stories.
- [ ] Delete published Routes in the account-deletion workflow.

**Done when**

- A restricted person's publication is refused; a published Route's new version keeps its Reviews (tests).

**Owner only.** Accepting the decision record on covers and screening.

### S3.1-04 · Ratings, Reviews and Catalog order

- **Status:** todo
- **Kind:** build
- **Depends on:** S3.1-03, S3.1-01
- **Needs:** Completed Outings per Route (OUT); design of Catalog entries, ratings and Reviews (`S3.1-01`).
- **Requirements:** `CAT-6`, `CAT-7`, `CAT-10`
- **Decisions:** —
- **Was:** `S3-03`

**Outcome.** Catalog entries show rating, number of Outings and Reviews; only a User who completed an Outing on a Route can write one Review of it, editable and deletable; ratings influence the Catalog's order.

**Tasks**

- [ ] Reviews in the `catalog` module with the completion rule enforced on the server.
- [ ] Ordering by a rating-aware score.
- [ ] Delete Reviews in the account-deletion workflow.

**Done when**

- A User who has not completed the Route cannot submit a Review through any endpoint (test).

### S3.1-05 · Complaints about publications

- **Status:** todo
- **Kind:** build
- **Depends on:** S3.1-04, S3.1-01
- **Needs:** Design of Complaints about publications and hidden items (`S3.1-01`).
- **Requirements:** `FBK-4`, `CAT-9`, `CUR-11`
- **Decisions:** —
- **Was:** `S3-05`

**Outcome.** Published Routes, Reviews and Custom Place names can receive Complaints; several Complaints from different people hide the item automatically until a Moderator decides; the Author sees the reason.

**Tasks**

- [ ] Extend Complaints to publications, with a configurable threshold; one Complaint never hides anything.
- [ ] Hidden items: invisible in the Catalog and by link to new visitors, visible to the Author with the reason.
- [ ] Review of hidden items in the console.

**Done when**

- The hiding rules of §4.9's acceptance pass as tests.

### S3.1-99 · Gate: closing S3.1

- **Status:** todo
- **Kind:** gate
- **Depends on:** S3.1-01, S3.1-02, S3.1-03, S3.1-04, S3.1-05
- **Requirements:** —

**Outcome.** S3.1 is closed: every build step is done or dropped, and the screens it built have had their one front review, with what it found improved.

**Done when**

- Every build step of S3.1 is done or dropped.
- The screens S3.1 built had one front review by `.claude/skills/ui-review/SKILL.md`, which looked for what reads as machine-made and for poor UI; what it found is corrected in the gate's pull request.
- The gate's "Review" field holds the outcome of that review.

**The front review looks at.** The screens S3.1 builds, each beside its image under `design/approved/`, in both themes and both languages: the Catalog with its filters and a Route of the Catalog (`catalog`, `catalog-route`); publishing a Route with a title, a description and a cover; ratings and Reviews; and Complaints about publications with the Moderator's side of them in the console.

**Tasks**

- [ ] Run the procedure of `.claude/skills/stage-gate/SKILL.md` for S3.1.

## S3.2 — What the Catalog teaches, and closing stage S3

What stands on ratings and on finished Outings — learning from ratings, the Recap and the personal map — with ask the guide, Story text in Belarusian and the Pass, subscription and sandbox payments, and the closing of the stage.

**Outcome.** Scenario SC-7 passes without a developer's help.

<!-- generated:increment S3.2 -->
<!-- prettier-ignore-start -->
```mermaid
flowchart LR
  classDef done fill:#d3f9d8,stroke:#2b8a3e,color:#000
  classDef progress fill:#fff3bf,stroke:#e67700,color:#000
  classDef blocked fill:#ffe3e3,stroke:#c92a2a,color:#000
  classDef todo fill:#f1f3f5,stroke:#868e96,color:#000
  classDef outside fill:#ffffff,stroke:#868e96,stroke-dasharray:4 3,color:#000
  S3_2_01["<b>S3.2-01</b><br/>Learning from ratings"]:::todo
  S3_2_02["<b>S3.2-02</b><br/>Recap and the personal map"]:::todo
  S3_2_03["<b>S3.2-03</b><br/>Ask the guide"]:::todo
  S3_2_04["<b>S3.2-04</b><br/>Story text in Belarusian"]:::todo
  S3_2_05["<b>S3.2-05</b><br/>Pass, subscription and sandbox payments"]:::todo
  S3_2_99{{"<b>S3.2-99</b><br/>Closing stage S3"}}:::todo
  S1_4_01(["S1.4-01"]):::outside
  S1_6_02(["S1.6-02"]):::outside
  S2_0_15(["S2.0-15"]):::outside
  S2_3_99(["S2.3-99"]):::outside
  S3_1_01(["S3.1-01"]):::outside
  S3_1_04(["S3.1-04"]):::outside
  S3_1_05(["S3.1-05"]):::outside
  S3_1_99(["S3.1-99"]):::outside
  S3_1_99 --> S3_2_01
  S3_1_04 --> S3_2_01
  S2_0_15 --> S3_2_01
  S3_1_01 --> S3_2_01
  S2_3_99 --> S3_2_02
  S3_1_01 --> S3_2_02
  S2_3_99 --> S3_2_03
  S1_4_01 --> S3_2_03
  S3_1_01 --> S3_2_03
  S2_3_99 --> S3_2_04
  S3_1_01 --> S3_2_04
  S1_6_02 --> S3_2_05
  S3_1_01 --> S3_2_05
  S3_2_01 --> S3_2_99
  S3_1_05 --> S3_2_99
  S3_2_02 --> S3_2_99
  S3_2_03 --> S3_2_99
  S3_2_04 --> S3_2_99
  S3_2_05 --> S3_2_99
```
<!-- prettier-ignore-end -->
<!-- /generated -->

### S3.2-01 · Learning from ratings

- **Status:** todo
- **Kind:** build
- **Depends on:** S3.1-99, S3.1-04, S2.0-15, S3.1-01
- **Needs:** Place scores in the city data (ADR-0015); the regeneration of draft Stories and the Curator's queue (KNW); design of Profile suggestions (`S3.1-01`).
- **Requirements:** `FBK-5`, `KNW-21`, `PRF-8`
- **Decisions:** ADR-0015, ADR-0012 (point 9)
- **Was:** `S3-04`

**Outcome.** Once enough ratings exist, they influence which Places are chosen for other people; draft Stories with poor ratings or Corrections are regenerated automatically while verified ones go to the Curator's queue; the system may suggest Profile changes that apply only on confirmation.

**Tasks**

- [ ] Fold rating aggregates into Place scores of the next city version, behind a threshold of data an Administrator sets.
- [ ] Trigger regeneration of draft Stories, and queue verified ones for the Curator.
- [ ] Suggest Profile changes from ratings and behaviour; nothing changes without confirmation; a reset is available.

**Done when**

- Reproducibility still holds: the influence enters only through a new city version (test); a verified Story never changes without a Curator action (test).

### S3.2-02 · Recap and the personal map

- **Status:** todo
- **Kind:** build
- **Depends on:** S2.3-99, S3.1-01
- **Needs:** Visits and Outing history (OUT); design of the Recap and the personal map (`S3.1-01`).
- **Requirements:** `OUT-21`, `ACC-10`
- **Decisions:** —
- **Was:** `S3-06`

**Outcome.** At the end of an Outing the person gets a Recap, and a personal map shows the cities, Places and Outings they visited.

**Tasks**

- [ ] Recap from the Outing's Visits and Stories heard, built on the device from data it holds.
- [ ] Personal map from Visits, without any track.

**Done when**

- The Recap and the map render for an Outing completed offline (test).

### S3.2-03 · Ask the guide

- **Status:** todo
- **Kind:** build
- **Depends on:** S2.3-99, S1.4-01, S3.1-01
- **Needs:** Dossiers of the current and nearby Places; the language-model and speech-recognition ports (KNW); design of ask the guide (`S3.1-01`).
- **Requirements:** `KNW-22`
- **Decisions:** ADR-0004, ADR-0014; README "Decisions left for later stages"
- **Was:** `S3-07`

**Outcome.** By a button a person asks a question in text or voice; the answer uses only the Dossiers of the current and nearby Places and says when it does not know; without a network, pre-generated answers to frequent questions per Place are available.

**Tasks**

- [ ] Draft, for the owner to accept, the decision on where a spoken question is recognised and how offline answers are produced and packed.
- [ ] Grounded answering behind the entitlement "ask the guide"; costly endpoint counted.
- [ ] Offline answers in the Route Pack.

**Done when**

- Answers to a labelled set use only Dossier facts or say they do not know (replayed recordings).

**Owner only.** Accepting the decision; reading the quality set.

### S3.2-04 · Story text in Belarusian

- **Status:** todo
- **Kind:** build
- **Depends on:** S2.3-99, S3.1-01
- **Needs:** Story generation per language (KNW); design of Story text in Belarusian (`S3.1-01`).
- **Requirements:** `KNW-24`
- **Decisions:** ADR-0004
- **Was:** `S3-08`

**Outcome.** Stories are available as text in Belarusian, without Narration (should).

**Tasks**

- [ ] Add Belarusian as a Story-text language with the statement check; no Narration.

**Done when**

- A Belarusian Story text passes the statement check and is shown with its sources.

**Owner only.** Reading a sample of Belarusian Stories.

### S3.2-05 · Pass, subscription and sandbox payments

- **Status:** todo
- **Kind:** build
- **Depends on:** S1.6-02, S3.1-01
- **Needs:** Design of Plus, the Pass, the subscription and checkout (`S3.1-01`).
- **Requirements:** `ENT-7`, `ENT-8`, `ENT-9`
- **Decisions:** ADR-0022 (points 3, 6)
- **Was:** `S3-09`

**Outcome.** Plus can be obtained as a Pass for a few days or a yearly subscription, both modelled with start, end and source; payment goes through a `PaymentProvider` port with a sandbox provider; the model allows access codes granting a Pass.

**Tasks**

- [ ] Write the `PaymentProvider` port and the sandbox adapter; a payment produces a grant.
- [ ] Pass and subscription purchase flows against the sandbox; access-code model (no issuing interface).
- [ ] Acceptance of §4.13: open access off makes gated capabilities unavailable to Free and available with a sandbox Pass; an expired Pass stops granting, also offline.

**Done when**

- The acceptance test of §4.13 passes in the pipeline.

**Owner only.** Which real providers get adapters (a launch decision).

### S3.2-99 · Closing stage S3

- **Status:** todo
- **Kind:** gate
- **Depends on:** S3.2-01, S3.1-05, S3.2-02, S3.2-03, S3.2-04, S3.2-05
- **Requirements:** `CAT-1`
- **Decisions:** ADR-0027 (point 15)
- **Was:** `S3-10`

**Outcome.** Stage S3 is closed by the rule of specification §7.4: `SC-7` passes without a developer's help, S3's limitations are recorded, and the screens of S3.2 have had their front review.

**Tasks**

- [ ] Automated `SC-7`: publish, find, take a copy, start an Outing, rate, review, complain, hide.
- [ ] Compare every screen built in this stage with its image under `design/approved/`, list the differences, and correct those the front review finds.
- [ ] Run the procedure of `.claude/skills/stage-gate/SKILL.md` for S3.2, as the gate that closes the stage.

**Done when**

- Every build step of S3 is done or dropped. An open check does not hold the stage (the owner's rule of 14 December 2026): a check still open at the stage's close goes into the known limitations of the record of §7.4 as "pending the owner's check: <step ID> — <what it measures>", and if its verdict later changes anything, that becomes a new step.
- The `SC-7` scenario test passes in the pipeline.
- The screens S3.2 built had one front review by `.claude/skills/ui-review/SKILL.md`, which looked for what reads as machine-made and for poor UI; what it found is corrected in the gate's pull request.
- The gate's "Review" field holds the outcome of that review.

**Owner only.** Declaring the stage done; it does not hold the gate.

**The front review looks at.** The screens S3.2 builds, each beside its image under `design/approved/`, in both themes and both languages: the Recap and the personal map (`recap`, `visits`); asking the guide, its answers and "I do not know"; a Story in Belarusian; buying a Pass or a subscription from the sandbox provider and its end; and what the console shows of learning from ratings.

## S4.1 — Beta: the way in the app, and the Outing without a network

What the owner's decision of 30 November 2026 moved out of stage S1, so that the first stage could be about building the Route: the map and the street network inside the Route Pack, the way back for a person who strayed with triggers on the approach, and with them the whole Outing in airplane mode. Until here a person follows the walking line that came with the Route and takes directions from the map application they already use (`EDT-9`); from here the app can lead by itself.

The steps are made of the tasks and "Done when" lines that the first plan had for stage S1 — none was dropped — and are planned as large blocks: whoever reaches the stage cuts them into lanes first. The street network on the device replaces two limitations recorded for S1: the estimated leg from the person's position, and the replanned leg drawn straight.

**Outcome.** Scenario SC-4 passes: an Outing started with a complete Route Pack is completed in airplane mode, map and way back included.

<!-- generated:increment S4.1 -->
<!-- prettier-ignore-start -->
```mermaid
flowchart LR
  classDef done fill:#d3f9d8,stroke:#2b8a3e,color:#000
  classDef progress fill:#fff3bf,stroke:#e67700,color:#000
  classDef blocked fill:#ffe3e3,stroke:#c92a2a,color:#000
  classDef todo fill:#f1f3f5,stroke:#868e96,color:#000
  classDef outside fill:#ffffff,stroke:#868e96,stroke-dasharray:4 3,color:#000
  S4_1_01["<b>S4.1-01</b><br/>The map and the street network in the Route Pack"]:::todo
  S4_1_02["<b>S4.1-02</b><br/>Straying, the way back, and triggers on the approach"]:::todo
  S4_1_03["<b>S4.1-03</b><br/>The whole Outing in airplane mode"]:::todo
  S4_1_99{{"<b>S4.1-99</b><br/>Gate: closing S4.1"}}:::todo
  S1_1_01(["S1.1-01"]):::outside
  S1_1_09(["S1.1-09"]):::outside
  S1_3_10(["S1.3-10"]):::outside
  S1_6_02(["S1.6-02"]):::outside
  S1_6_04(["S1.6-04"]):::outside
  S2_0_12(["S2.0-12"]):::outside
  S3_2_99(["S3.2-99"]):::outside
  S3_2_99 --> S4_1_01
  S1_6_02 --> S4_1_01
  S1_6_04 --> S4_1_01
  S1_1_01 --> S4_1_01
  S1_1_09 --> S4_1_01
  S4_1_01 --> S4_1_02
  S1_3_10 --> S4_1_02
  S1_6_02 --> S4_1_02
  S4_1_01 --> S4_1_03
  S4_1_02 --> S4_1_03
  S1_6_04 --> S4_1_03
  S2_0_12 --> S4_1_03
  S4_1_01 --> S4_1_99
  S4_1_02 --> S4_1_99
  S4_1_03 --> S4_1_99
```
<!-- prettier-ignore-end -->
<!-- /generated -->

### S4.1-01 · The map and the street network in the Route Pack

- **Status:** todo
- **Kind:** build
- **Depends on:** S3.2-99, S1.6-02, S1.6-04, S1.1-01, S1.1-09
- **Requirements:** `OUT-23`, `NFR-8`
- **Decisions:** ADR-0008 (point 4), ADR-0009 (points 5, 8, 11), ADR-0010 (point 5), ADR-0005 (point 6)
- **Was:** `S1-RTE-02`, `S1-OUT-02`, `S1-OUT-11`, `S1-OUT-16`, `S1-OUT-07`, `C-01`, `C-07`

**Outcome.** A Route Pack also holds the map of the Route's area and a cut of the street network around the Route and its spare Places; the phone draws the map from the Pack, and a replanned Route has routed times and walking lines without a network.

**Tasks**

- [ ] Cut a subgraph around a set of nodes by walking time (not by coordinates), for the Route Pack and for replanning on the device.
- [ ] Add to the manifest of the Route Pack the map extract, style, glyphs and sprites, and the graph cut around the Route and the spares; choose the spare Places within the graph cut.
- [ ] Build and store the graph cut as a content-addressed blob per Route, beside the matrix and the intervals.
- [ ] Read a `pmtiles://file://` source on the phone. If the binding does not pass it through, side-load an offline database (the documented fallback) and record which path works.
- [ ] Build the planning problem on the device with the graph cut and the current position snapped to the cut, in place of the estimate of ADR-0009 point 11, and draw the walking line of a replanned leg from the device's own graph.
- [ ] Add to the device check the condition S1 left out: the map renders from a local file with no network (ADR-0005, point 6).
- [ ] Measure the size of a Route Pack with the map against the 150 MB of `NFR-8`.
- [ ] Download the map of the whole city to the device with the Pack, so that the tiles a phone asks for as it follows the person no longer tell the server where the person is (`NFR-14`; the limitation recorded in ADR-0008 on 4 December 2026).

**Done when**

- In the Android emulator with networking switched off, the test area renders with Cyrillic and Latin labels (screenshot test or recorded manual check in the PR).
- For a fixture Route of three hours, the manifest lists the map and the graph cut beside every kind of blob it listed before, every hash matches its blob, and the Pack is at most 150 MB.
- A Route replanned on the device with the network off has no estimated leg, and its walking lines are the ones the server computes for the same Route.

**Owner only.** Confirm the map from a local file on the iPhone and the Android phone in airplane mode.

**Room to improve.** Pre-cut map tiles per district so that the map blob is shared between Routes.

### S4.1-02 · Straying, the way back, and triggers on the approach

- **Status:** todo
- **Kind:** build
- **Depends on:** S4.1-01, S1.3-10, S1.6-02
- **Requirements:** `OUT-12`, `OUT-4`
- **Decisions:** ADR-0009 (point 5), specification §4.7 (rule T5)
- **Was:** `S1-OUT-17`, `S1-OUT-04`

**Outcome.** When the person strays, the app shows the way back to the Route on the map and in words, without resetting the Outing. When the position is uncertain, it asks instead of guessing. A Story can begin on the approach to a Place with poor reception.

**Tasks**

- [ ] T5: allow a trigger at a point on the approach along the Route's path, for Places with poor reception (and for vehicles in S4).
- [ ] Detect straying by distance from the Route's path beyond a threshold, and its end on return. Straying never resets the Outing.
- [ ] On a straying event, compute a path back on the graph cut to the nearest useful point of the Route, and draw it on the map layer for the way back.
- [ ] Clear the way back on return, and keep every Visit and the Story position.
- [ ] Show "Are you at …?" with yes and no. Treat yes as a Visit by hand.
- [ ] Offer "replan from here" when the way back is longer than the configured detour.

**Done when**

- T5 and straying each have fixtures that make them fire and not fire.
- A synthetic track that strays and returns ends with the same Outing state as one that did not stray, plus no lost Visit (emulator or unit test).
- The way back is computed with the network off (emulator test).

### S4.1-03 · The whole Outing in airplane mode

- **Status:** todo
- **Kind:** build
- **Depends on:** S4.1-01, S4.1-02, S1.6-04, S2.0-12
- **Requirements:** `OUT-15`, `NFR-8`
- **Decisions:** ADR-0005 (point 5), ADR-0017 (point 1), ADR-0027 (points 6, 14)
- **Was:** `S1-OUT-18`, `S1-OUT-22`, `S1-GATE-01`

**Outcome.** With a complete Route Pack the whole Outing works in airplane mode.

**Tasks**

- [ ] Make every screen of the Outing read from SQLite and the Pack only, the map's tiles included.
- [ ] Rehearse SC-4 in the emulator: cut the network mid-Outing, skip a Place, replan, restore the network, and check that the journal drains once.
- [ ] Add `SC-4` with the network cut mid-Outing and restored to the scenario tests of the pipeline.
- [ ] Add to the field protocol the reference Outing walked once in airplane mode, and what to record.

**Done when**

- The SC-4 rehearsal passes as an end-to-end test in the Android emulator.

**Owner only.** Complete a test Outing in airplane mode on both phones; walk the reference Outing once in airplane mode.

### S4.1-99 · Gate: closing S4.1

- **Status:** todo
- **Kind:** gate
- **Depends on:** S4.1-01, S4.1-02, S4.1-03
- **Requirements:** —

**Outcome.** S4.1 is closed: every build step is done or dropped, and the screens it built have had their one front review, with what it found improved.

**Done when**

- Every build step of S4.1 is done or dropped.
- The screens S4.1 built had one front review by `.claude/skills/ui-review/SKILL.md`, which looked for what reads as machine-made and for poor UI; what it found is corrected in the gate's pull request.
- The gate's "Review" field holds the outcome of that review.

**The front review looks at.** The screens S4.1 builds, each beside its image under `design/approved/`, where straying and the Outing without a network were drawn for stage S1, in both themes and both languages: the map from the Route Pack with no network, the replanned Route with its walking lines, the way back drawn and spoken (`stray`), and every screen of the Outing in airplane mode.

**Tasks**

- [ ] Run the procedure of `.claude/skills/stage-gate/SKILL.md` for S4.1.

## S4.2 — Beta: bicycle and car

Travel Modes beyond walking, built on the interfaces that carry the Travel Mode from S1: times and paths for bicycle and car, planning across Territories with parking, and the Outing while moving. It starts with the screens of bicycle and car, and of other cities. Planned as large blocks: whoever reaches the stage details it first.

**Outcome.** Scenario SC-8 passes on recorded tracks, and the owner has spent a day out by car and by bicycle.

<!-- generated:increment S4.2 -->
<!-- prettier-ignore-start -->
```mermaid
flowchart LR
  classDef done fill:#d3f9d8,stroke:#2b8a3e,color:#000
  classDef progress fill:#fff3bf,stroke:#e67700,color:#000
  classDef blocked fill:#ffe3e3,stroke:#c92a2a,color:#000
  classDef todo fill:#f1f3f5,stroke:#868e96,color:#000
  classDef outside fill:#ffffff,stroke:#868e96,stroke-dasharray:4 3,color:#000
  S4_2_01["<b>S4.2-01</b><br/>Screens of bicycle and car, and of other cities"]:::todo
  S4_2_02["<b>S4.2-02</b><br/>Travel times for bicycle and car"]:::todo
  S4_2_03["<b>S4.2-03</b><br/>Planning by bicycle and car across Territories"]:::todo
  S4_2_04["<b>S4.2-04</b><br/>The Outing while moving"]:::todo
  S4_2_99{{"<b>S4.2-99</b><br/>Closing stage S4"}}:::todo
  S0_1_99(["S0.1-99"]):::outside
  S3_2_99(["S3.2-99"]):::outside
  S4_1_99(["S4.1-99"]):::outside
  S4_1_99 --> S4_2_01
  S0_1_99 --> S4_2_01
  S3_2_99 --> S4_2_02
  S4_2_02 --> S4_2_03
  S4_2_03 --> S4_2_04
  S4_2_01 --> S4_2_04
  S4_2_01 --> S4_2_99
  S4_2_02 --> S4_2_99
  S4_2_03 --> S4_2_99
  S4_2_04 --> S4_2_99
```
<!-- prettier-ignore-end -->
<!-- /generated -->

### S4.2-01 · Screens of bicycle and car, and of other cities

- **Status:** todo
- **Kind:** build
- **Depends on:** S4.1-99, S0.1-99
- **Requirements:** —
- **Decisions:** ADR-0005, ADR-0009
- **Was:** `D-08`

**Outcome.** The screens that stages S4 and S5 add exist in the approved design system, and the owner has approved them.

**Tasks**

- [ ] Draw the Outing while a bicycle or a car is moving: the next Place and one large pause control, and what becomes available at a stop.
- [ ] Draw choosing a Travel Mode, parking, and a Route that drives between Territories and walks inside them.
- [ ] Draw the public Coverage of a city, a Route built at once on light data with "6 of 9 Stories ready", and Preparation started by a User within a quota.
- [ ] Link the screens into walks of scenarios SC-8 and SC-9, review them as in `S0.1-99`, and walk the owner through.

**Done when**

- Scenarios SC-8 and SC-9 can be followed from the first screen to the last.
- The approved screens are exported under `design/approved/` and the owner's approval is recorded in `design/README.md`.

**Owner only.** The walk-through and the approval.

### S4.2-02 · Travel times for bicycle and car

- **Status:** todo
- **Kind:** build
- **Depends on:** S3.2-99
- **Needs:** The city-data build and the travel-time and path ports (ADR-0009); parking points of Places (`PLC-9`, field from S1).
- **Requirements:** `RTE-18`, `RTE-1`, `PLC-9`
- **Decisions:** ADR-0009 (point 6), ADR-0010 (point 4)
- **Was:** `S4-01`

**Outcome.** Valhalla supplies times and paths for bicycle and car behind the existing ports as a batch step of the city-data build, the area may be "the city and its surroundings", and whether Valhalla is also needed at request time is decided.

**Tasks**

- [ ] Add Valhalla as a batch step; integer costs stored with the city version.
- [ ] Draft, for the owner to accept, the decision on request-time use of Valhalla.
- [ ] Parking allowance in the time model.

**Done when**

- Reproducibility and engine-identity suites pass for bicycle and car requests.

**Owner only.** Accepting the decision on Valhalla at request time and any cost it brings.

### S4.2-03 · Planning by bicycle and car across Territories

- **Status:** todo
- **Kind:** build
- **Depends on:** S4.2-02
- **Needs:** The planner and verifier.
- **Requirements:** `RTE-18`, `PTY-19`
- **Decisions:** ADR-0006, ADR-0009
- **Was:** `S4-02`

**Outcome.** Between Territories and stand-alone Places the Party rides or drives, inside a Territory it walks, with a parking allowance; a Party has one Travel Mode.

**Tasks**

- [ ] Mixed legs (vehicle between, foot inside) in planner and verifier.
- [ ] Property suite over vehicle requests.

**Done when**

- The verifier accepts 100 % of vehicle Routes over the generated suite.

### S4.2-04 · The Outing while moving

- **Status:** todo
- **Kind:** build
- **Depends on:** S4.2-03, S4.2-01
- **Needs:** The trigger rules (T5 approach triggers) and Outing screens; design of the Outing while moving (`S4.2-01`).
- **Requirements:** `OUT-22`, `NFR-35`
- **Decisions:** ADR-0005 (point 3)
- **Was:** `S4-03`

**Outcome.** While a bicycle or car moves, the app only speaks; the screen shows the next Place and one large pause control; Stories begin on the approach; no interaction is required while moving.

**Tasks**

- [ ] Moving mode in the Outing screens; approach triggers for vehicles tested on recorded tracks.
- [ ] Automated `SC-8` on recorded tracks.

**Done when**

- The `SC-8` scenario test passes on recorded tracks.

**Owner only.** A day out by car and by bicycle in the field; declaring the stage done.

### S4.2-99 · Closing stage S4

- **Status:** todo
- **Kind:** gate
- **Depends on:** S4.2-01, S4.2-02, S4.2-03, S4.2-04
- **Requirements:** —

**Outcome.** Stage S4 is closed by the rule of specification §7.4 — `SC-4` and `SC-8` pass without a developer's help, its acceptance criteria pass automatically where they can, its thresholds are measured and its limitations are written down — and the screens of S4.2 have had their front review.

**Done when**

- Every build step of S4 is done or dropped. An open check does not hold the stage (the owner's rule of 14 December 2026): a check still open at the stage's close goes into the known limitations of the record of §7.4 as "pending the owner's check: <step ID> — <what it measures>", and if its verdict later changes anything, that becomes a new step.
- The screens S4.2 built had one front review by `.claude/skills/ui-review/SKILL.md`, which looked for what reads as machine-made and for poor UI; what it found is corrected in the gate's pull request.
- The gate's "Review" field holds the outcome of that review.

**The front review looks at.** The screens S4.2 builds, each beside its image under `design/approved/`, in both themes and both languages: choosing a bicycle or a car and other cities, a day by car between Territories and a ride by bicycle within a city, and the Outing while the vehicle moves, when the app only speaks and asks for no touch.

**Tasks**

- [ ] Run the procedure of `.claude/skills/stage-gate/SKILL.md` for S4.2, as the gate that closes the stage.

## S5.1 — Other cities of Belarus

A second city as data, Routes at once on light data, Preparation started by Users within quotas, and public Coverage. Planned as large blocks: whoever reaches the stage details it first.

**Outcome.** Scenario SC-9 passes: a Route in a city nobody prepared is built at once, and its Stories arrive while the person looks at it.

<!-- generated:increment S5.1 -->
<!-- prettier-ignore-start -->
```mermaid
flowchart LR
  classDef done fill:#d3f9d8,stroke:#2b8a3e,color:#000
  classDef progress fill:#fff3bf,stroke:#e67700,color:#000
  classDef blocked fill:#ffe3e3,stroke:#c92a2a,color:#000
  classDef todo fill:#f1f3f5,stroke:#868e96,color:#000
  classDef outside fill:#ffffff,stroke:#868e96,stroke-dasharray:4 3,color:#000
  S5_1_01["<b>S5.1-01</b><br/>A second city and public Coverage"]:::todo
  S5_1_02["<b>S5.1-02</b><br/>Immediate Routes on light data"]:::todo
  S5_1_03["<b>S5.1-03</b><br/>Preparation started by Users within quotas"]:::todo
  S5_1_99{{"<b>S5.1-99</b><br/>Closing stage S5"}}:::todo
  S1_1_07(["S1.1-07"]):::outside
  S1_4_01(["S1.4-01"]):::outside
  S3_2_99(["S3.2-99"]):::outside
  S4_2_01(["S4.2-01"]):::outside
  S4_2_99(["S4.2-99"]):::outside
  S4_2_99 --> S5_1_01
  S3_2_99 --> S5_1_01
  S4_2_01 --> S5_1_01
  S5_1_01 --> S5_1_02
  S4_2_01 --> S5_1_02
  S5_1_02 --> S5_1_03
  S1_4_01 --> S5_1_03
  S1_1_07 --> S5_1_03
  S5_1_01 --> S5_1_99
  S5_1_02 --> S5_1_99
  S5_1_03 --> S5_1_99
```
<!-- prettier-ignore-end -->
<!-- /generated -->

### S5.1-01 · A second city and public Coverage

- **Status:** todo
- **Kind:** build
- **Depends on:** S4.2-99, S3.2-99, S4.2-01
- **Needs:** The city-data build and Coverage computation (PLC); design of public Coverage (`S4.2-01`).
- **Requirements:** `PLC-10`
- **Decisions:** ADR-0010 (point 4), ADR-0030
- **Was:** `S5-01`

**Outcome.** A second city is added by publishing its data only, and every city shows its Coverage to people requesting Routes there.

**Tasks**

- [ ] Publish a second city's version with no code change; show Coverage on the request screen.

**Done when**

- A test adds a city as data and plans in it; no city is named in code.

### S5.1-02 · Immediate Routes on light data

- **Status:** todo
- **Kind:** build
- **Depends on:** S5.1-01, S4.2-01
- **Needs:** Preparation with de-duplication (KNW-1…3); design of Story progress on a Route (`S4.2-01`).
- **Requirements:** `RTE-17`
- **Decisions:** ADR-0009 (point 9), ADR-0012 (point 2)
- **Was:** `S5-02`

**Outcome.** In an area with few Dossiers a Route is built at once from light data, Stories are prepared in the background with visible progress, and the Outing can start without waiting.

**Tasks**

- [ ] Progress "n of m Stories ready" on the Route; Places not ready play without a Story.
- [ ] A second request for the same Places starts no new Preparation (test).

**Done when**

- `SC-9` passes as a scenario test with replayed models.

### S5.1-03 · Preparation started by Users within quotas

- **Status:** todo
- **Kind:** build
- **Depends on:** S5.1-02, S1.4-01, S1.1-07
- **Requirements:** `KNW-23`
- **Decisions:** ADR-0028 (point 3), ADR-0022 (point 1)
- **Was:** `S5-03`

**Outcome.** A User triggers Preparation for Places without a Dossier within a quota by Plan, counted in the database, with the budgets as the last line.

**Tasks**

- [ ] Quota as an entitlement limit; counted as a costly endpoint.
- [ ] Tests: the quota refuses one over; budgets stop work.

**Done when**

- The tests pass; `SC-9` runs without exceeding a test budget.

**Owner only.** Setting the quotas and budgets; declaring the stage done.

### S5.1-99 · Closing stage S5

- **Status:** todo
- **Kind:** gate
- **Depends on:** S5.1-01, S5.1-02, S5.1-03
- **Requirements:** —

**Outcome.** Stage S5 is closed by the rule of specification §7.4 — `SC-9` passes without a developer's help, its acceptance criteria pass automatically where they can, its thresholds are measured and its limitations are written down — and the screens of S5.1 have had their front review.

**Done when**

- Every build step of S5 is done or dropped. An open check does not hold the stage (the owner's rule of 14 December 2026): a check still open at the stage's close goes into the known limitations of the record of §7.4 as "pending the owner's check: <step ID> — <what it measures>", and if its verdict later changes anything, that becomes a new step.
- The screens S5.1 built had one front review by `.claude/skills/ui-review/SKILL.md`, which looked for what reads as machine-made and for poor UI; what it found is corrected in the gate's pull request.
- The gate's "Review" field holds the outcome of that review.

**The front review looks at.** The screens S5.1 builds, each beside its image under `design/approved/`, in both themes and both languages: choosing among several cities, the Coverage a person is shown, Routes offered on light data while Stories are still being prepared, and Preparation started by a User within a quota.

**Tasks**

- [ ] Run the procedure of `.claude/skills/stage-gate/SKILL.md` for S5.1, as the gate that closes the stage.

## What only the owner can do

Collected from the steps; each line is an "Owner only" of its step or of one of its parts.

<!-- generated:owner -->
<!-- prettier-ignore-start -->
- **S0.1-01** — Choosing the direction.
- **S0.1-99** — The walk-through on both phones and the approval. Asking two or three people who have never seen the product to go through scenario SC-1 on the mockups while their stumbles are noted. A change to the specification that the walk-through suggests.
- **S1.0-02** — Switching on the protection of `main` in the repository's settings, and logging the repository's account into the `gh` command so that sessions can open pull requests themselves.
- **S1.0-07** — Accepting a seventh shared package, if the tokens and components need one: ADR-0005 lists six.
- **S1.0-09** — Build and install on the iPhone through the Mac.
- **S1.1-02** — Confirm the holiday calendar of the first city for the coming year against the official list. (api · City calendar and opening-hour intervals)
- **S1.1-03** — Set the ceiling per kind and the weight of popularity after looking at real Routes of Minsk (ADR-0006, "Not verified"). (core · Candidate preselection and scoring)
- **S1.1-04** — Set the starting values the specification does not give: the Outing length that triggers a Break, the buffer, and the run length for monotony. (core · Iterated local search for one Route)
- **S1.1-07** — Accept a seventh shared package, `packages/geo`, for code that computes with coordinates and that both the API and the app import (ADR-0005 lists six). If the owner declines, the same code goes into `packages/triggers`, which already computes with coordinates.
- **S1.1-09** — Fix the final theme list and Dealbreaker list (specification §4.2, "to be fixed in S1"). Time the set-up in a usability run with at least one person, against 60 seconds. (client · The Profile)
- **S1.1-09** — Walk the screen on a real phone in sunlight with one hand (`NFR-24`). (client · Requesting a Route and choosing an option)
- **S1.1-10** — Look at the ten Routes on the map and say what is wrong with them as outings. That judgement, not a number, is what this step is for. Mark about forty Places of the city "must see", "worth it" or "for locals", the set on which the weights of popularity are calibrated.
- **S1.1-11** — Read the ten new Routes on the map as outings and say what is still wrong with them.
- **S1.2-05** — Decide whether the measured gap and the time difference are acceptable. Calibrate `NFR-3` on real Outings (S2.0-12). (tools · Yardsticks of route quality and walking times)
- **S1.2-06** — Open the Route by each link in Yandex Maps, Google Maps and Apple Maps on the iPhone and on the Android phone, pass the GPX and the KML file to each, and fill the table; then approve the change to ADR-0032.
- **S1.3-10** — Build for the iPhone on the Mac, install on both phones — on the Android phone, the pipeline's artifact — walk an hour with the screen locked on a test area, and record the outcome of S1.3-11.
- **S1.3-10** — Confirm fixes keep arriving with the screen locked on the iPhone and the Android phone (part of S1.3-11). (client · Location session)
- **S1.3-10** — Confirm on both phones that a Story starts by itself from the background with working lock-screen controls, and whether other audio is lowered or must be paused (part of S1.3-11). (client · Audio session and playback)
- **S1.3-11** — Installing the check build — on the iPhone through the owner's Mac, on the Android phone from the pipeline's artifact — and walking for an hour with each phone, screen locked.
- **S1.3-04** — Confirm the labels of the doubtful pairs in the labelled set of match decisions. (data · Matching and the gathering job)
- **S1.3-05** — Running the job that grants the first Administrator and Curator roles, locally, and in the cloud once it exists. (api · Internal roles, the console's guard and the audit log)
- **S1.3-12** — Open the first city's area to a Curator. (data · Belarus gathered and the first city published)
- **S1.11-01** — Walk a demo Route with a phone on the local network; listen to the voices in both languages; read a handful of Stories against their sources.
- **S1.4-01** — Create the Groq account, enable Vertex AI, and store the keys in `apps/api/.env`. It blocks nothing: the adapters are built and tested on recordings, and a real recording run uses whatever free-tier key is present there. (api · Language-model cloud adapters and recordings)
- **S1.4-01** — Accept that the heritage bank is read while its terms are unknown; this is already recorded as a limitation in ADR-0011 and needs no new decision unless the owner wants to revisit it. (api · Sources of facts, then photos)
- **S1.4-09** — Reading the labelled set and the result of the scoring run, if the owner wishes; it blocks nothing. (api · Wish interpretation through the language-model port)
- **S1.4-06** — A real run with a key the owner adds later, if the free tiers left a candidate out; it blocks nothing. The session runs the comparison itself (below). (tools · Model comparison harness and the ten Places)
- **S1.4-06** — Labelling the sample again by hand, if the owner wishes: a person's labels then replace the session's. It blocks nothing; the session labels it (below). (tools · Labelled sample material and threshold calibration)
- **S1.4-06** — Accounts and keys of the model providers. Reading the comparison and the Stories, and labelling the sample again by hand, if the owner wishes: a person's labels then replace the session's. None of it blocks anything. (tools · The comparison run, the choice and the labels)
- **S1.4-06** — Verifying Dossiers is the Curator's work, done by the owner; it blocks nothing. (data · The first city prepared as text)
- **S1.8-01** — Buying a domain and choosing the e-mail provider for the cloud; until then sign-in by code works locally only and the cloud offers Google, as recorded in ADR-0019 and ADR-0024. (api · Sign-in by e-mail one-time code)
- **S1.8-01** — Creating the OAuth client for Google and the Apple Services identifier and key (Apple needs a developer account, ADR-0023); confirming Sign in with Apple on a real iPhone, which is a recorded limitation until a paid Apple account exists. (client · Sign-in in the app and on the web)
- **S1.10-01** — The walk-through and the approval of the Party's screens, if the owner wishes; it blocks nothing — the front review of `S1.9-99` covers them. (design · The Party's screens in full)
- **S1.10-01** — The usability run with people who have not seen the form: answering takes under a minute. Until the cloud they answer on phones on the same network as the local environment. It blocks nothing. (client · Answers of Participants)
- **S1.5-01** — Enable the speech service and store the keys in `apps/api/.env`. It blocks nothing: the adapters are built on recordings, a real recording run uses whatever free-tier key is present, and without one the free local synthesis may stand in. (api · Speech cloud adapters and recordings)
- **S1.5-01** — Producing samples of other open models, listening to the blind set and marking it, if the owner wishes; the cloud account the voices are synthesised with; which paid voices, if any, are bought for a comparison, and whether the chosen voice may cost money. None of it blocks anything — the session chooses by back-transcription and the harness, on free voices. (tools · Listening comparison material and harness)
- **S1.5-05** — Listening to the Narrations flagged for listening is the Curator's work, done by the owner; it blocks nothing. (data · Narration of the first city)
- **S1.6-02** — Walk a test Outing with the screen locked. (client · Outing screen and lifecycle)
- **S1.6-04** — Confirm by ear that a whole test Outing works from the pocket. (client · Guided Mode, Quiet Mode and Story playback)
- **S1.6-04** — Measure the battery use per hour with the screen off and on, on both phones (`NFR-7`). (client · Battery warnings and saver mode)
- **S1.6-04** — Judge by ear whether assembled bridges sound continuous (ADR-0016, "Not verified"). (client · Bridges, introduction and finale on the device)
- **S1.6-04** — Measure the replanning time on a mid-range phone against the 2 seconds of `NFR-4`. (client · Replanning on the device)
- **S1.9-01** — Repeating the device check on the native implementation, if this step is built; it blocks nothing. Whether the step is built is the verdict of S1.3-11, not a question. (client · Native location, trigger and audio module)
- **S1.9-02** — Walk SC-5 by hand in the console on the first city (§7.4). (console · SC-5 through the console)
- **S1.9-02** — The screen-reader pass by hand on the web and on both phones before the stage is called done. (tools · Accessibility checks of the web)
- **S1.9-99** — Walking the reference Outing in Minsk twice with the screen locked on an iPhone and an Android phone, noting which Places started their Story by themselves, any false start and the battery use (`NFR-5`, `NFR-7`), and once with the network cut after Start — the export of the device log and the script that measure such a walk come with the field protocol (`S2.0-12`); opening a handed-over Route in each supported map application on both phones (SC-10); answering an Invitation on a phone on the same network; running `SC-5` in the console personally; the screen-reader pass; the real runs of `S1.4-06` and `S1.5-05` — the first city prepared as text and narrated with the providers' keys —, and the scoring of the Wish against the real model (`S1.4-09`), if those steps closed on the recorded doubles; declaring the stage done. None of it holds the gate (the owner's rule of 14 December 2026): what is not done by then is written into the known limitations of the stage.
- **S2.0-08** — Putting the real keys of the model and speech providers into the local bundle, outside the repository. (infra · Configuration and secrets, as the cloud will mount them)
- **S2.0-08** — Choosing the crash reporter's provider, which needs an account; until then the no-op adapter stays. (client · Crash reporter wrapper)
- **S2.0-09** — Opening the page on a phone on the home network.
- **S2.0-12** — Walk the reference Outing in Minsk per the protocol on both phones; set the calibrated trigger constants and the detour factor of the estimate; accept or reject `NFR-3` and `NFR-5` thresholds; check SC-1 end to end.
- **S2.0-15** — Creating the Firebase project's messaging configuration and the Android application's registration in it (moved from S1.3-06); then confirming that a push sent from the local environment through Firebase Cloud Messaging arrives on a real Android phone. iPhone push is a recorded limitation until a paid Apple account exists. (api · Notifications of Stories ready and of a Correction's outcome)
- **S2.0-18** — Deciding to accept a missed threshold as a limitation or to spend to meet it. (infra · Sizing from the measurements)
- **S2.0-01** — Creating the Google Cloud billing account (Poland) and project, the Cloudflare and Neon accounts, the state bucket, and approving the first apply; every later change that creates a paid resource.
- **S2.0-01** — Entering every real secret value into Secret Manager.
- **S2.0-02** — Approving the GitHub environment that holds the deployment permission; installing the APK on test phones; signing in with a real Google account and confirming the push and the map on the phones; pasting a Route Page link into a messenger and confirming the preview (moved from S1.2-04, where only the Open Graph tags and the image can be checked, since a messenger cannot reach the local environment).
- **S2.0-03** — Finding a person in Belarus to open the page, on a phone and in a browser, on mobile and fixed networks.
- **S2.0-04** — The cloud accounts the environment runs in; starting the full run of the load harness, which uses free instance and database hours.
- **S2.0-05** — Approve the move and running the jobs in the cloud account. (data · The local environment's data moved to the cloud)
- **S2.0-07** — Setting the budget amounts and the ceiling's notification address; deciding to accept a missed threshold as a limitation or to spend to meet it.
- **S2.2-01** — Accepting the recorded limit of one instance (about a thousand connections) until the broker adapter is written.
- **S2.3-01** — Buying the domain and switching on the e-mail provider for Guests in the cloud.
- **S2.3-99** — A real Party of several people on phones and browsers; declaring the stage done. Neither holds the gate.
- **S3.1-01** — The walk-through and the approval.
- **S3.1-03** — Accepting the decision record on covers and screening.
- **S3.2-03** — Accepting the decision; reading the quality set.
- **S3.2-04** — Reading a sample of Belarusian Stories.
- **S3.2-05** — Which real providers get adapters (a launch decision).
- **S3.2-99** — Declaring the stage done; it does not hold the gate.
- **S4.1-01** — Confirm the map from a local file on the iPhone and the Android phone in airplane mode.
- **S4.1-03** — Complete a test Outing in airplane mode on both phones; walk the reference Outing once in airplane mode.
- **S4.2-01** — The walk-through and the approval.
- **S4.2-02** — Accepting the decision on Valhalla at request time and any cost it brings.
- **S4.2-04** — A day out by car and by bicycle in the field; declaring the stage done.
- **S5.1-03** — Setting the quotas and budgets; declaring the stage done.
<!-- prettier-ignore-end -->
<!-- /generated -->

## Stage gates

A stage is closed by the rule of [specification §7.4](PRODUCT-SPEC.md#74-when-a-stage-is-done): its scenarios pass without a developer's help, the acceptance criteria of its requirements pass automatically where they can, the thresholds that apply are measured, the system starts locally with one command and is deployed by the pipeline — for S1, started with one command on the developer's machine, where it is closed; the release by digest into the local imitation of the cloud, and the cloud itself, follow in `S2.0`, by the owner's decisions of 5 and 13 December 2026 — and the known limitations are written down. The last gate of a stage applies it, and waits for every build step of the stage but for none of its checks: a check still open at the stage's close goes into the known limitations as "pending the owner's check: <step ID> — <what it measures>", and if its verdict later changes anything, that becomes a new step (the owner's rule of 14 December 2026).

| Stage | What it adds                                                                                                                                   | Closed by | Scenarios that must pass                                                  |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------------- | --------- | ------------------------------------------------------------------------- |
| S0    | The approved design                                                                                                                            | S0.1-99   | the owner's walk-through of SC-1, SC-2, SC-4, SC-5, SC-6, SC-7 on mockups |
| S1    | A solo Outing on foot: built, shown on a map, handed to other maps, guided; accounts; a Party agreeing on a Route — on the developer's machine | S1.9-99   | SC-1, SC-5, SC-10                                                         |
| S2    | The cloud imitated on this machine, feedback and operations, the cloud itself, then the Party live                                             | S2.3-99   | SC-2, SC-3, SC-6                                                          |
| S3    | The Catalog                                                                                                                                    | S3.2-99   | SC-7                                                                      |
| S4    | Beta: the way in the app, without a network, bicycle and car                                                                                   | S4.2-99   | SC-4, SC-8                                                                |
| S5    | Other cities of Belarus                                                                                                                        | S5.1-99   | SC-9                                                                      |

## Improvement log

What was made better than a step asked for. One line each; the pull request holds the detail.

| Step    | Improvement                                                                                                                                                                                                                                                                                                                                                                                       | Pull request |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| S0.1-01 | The map of the mockups is real: OpenStreetMap geometry and the walked line of the reference Outing, built by `design/tools/build-map.mjs`, so that a map treatment is judged on true streets                                                                                                                                                                                                      | #2           |
| S0.1-01 | Every drawing opens alone at its real size and fits a phone held in the hand (`one.html`, `pnpm design --lan`); `check.html` looks through all of them for a control or a text that leaves its screen                                                                                                                                                                                             | #2           |
| S0.1-01 | The sheet of each direction computes the contrast of its colour pairs from its own style sheet and plays the text following the voice                                                                                                                                                                                                                                                             | #2           |
| S0.1-01 | The brief lists the screens of scenarios SC-8 and SC-9 beside SC-1…SC-7, and the letters a typeface must carry                                                                                                                                                                                                                                                                                    | #2           |
| S0.1-01 | A second round at the owner's request: Liquid Glass on iOS and the web, a map seen at an angle on the way, a photograph of every Place with its author and licence, icons of the kinds of Place                                                                                                                                                                                                   | #2           |
| S0.1-01 | A third round at the owner's request joins the two remaining directions into one: Timetable as the base, the guide's page from Guidebook                                                                                                                                                                                                                                                          | #2           |
| S0.1-02 | The style of the map is proven where it will run: MapLibre draws the generated style from a tile archive of the Outing's area, from above and at the walking angle with buildings standing, on the system's page                                                                                                                                                                                  | #3           |
| S0.1-02 | The two screens of `S0.1-01` are assembled from the system's components, and a check page measures every control of 30 components in 848 drawings: target size, a name for screen readers, cut text, reach of a thumb                                                                                                                                                                             | #3           |
| S0.1-02 | A third theme for bright sunlight with text held to 7 : 1, and a saver mode of the map; text on glass is measured over every area the map can put under a pane                                                                                                                                                                                                                                    | #3           |
| S0.1-02 | The two sounds of the plan's "room to improve" are designed with the motion and described in the tokens as tones; each motion study can be slowed and shows what remains with "reduce motion"                                                                                                                                                                                                     | #3           |
| S0.1-02 | The Route recalculated is measured, not drawn: the way round a skipped Place comes from the same pedestrian graph, and the map builder's output is now the same on every run                                                                                                                                                                                                                      | #3           |
| S0.1-02 | The style sheet of the tokens, the map styles and the files of the mark are generated from one file, and `pnpm lint` fails when one is stale or a colour pair falls under level AA                                                                                                                                                                                                                | #3           |
| S0.1-03 | One registry holds every screen with its requirements, its states and the reason for each state it cannot be in; the index, the page of one screen and the check are all drawn from it                                                                                                                                                                                                            | #4           |
| S0.1-03 | The scenarios SC-1, SC-4 and SC-6 run through the screens as walks that can be followed step by step, at real size, on a phone                                                                                                                                                                                                                                                                    | #4           |
| S0.1-03 | The check of the screens also finds a control cut by its pane or covered by another, and an action whose words take two lines: 1 008 drawings of 35 screens                                                                                                                                                                                                                                       | #4           |
| S0.1-03 | What the reference Outing lacks is real where it could be: the Route without one Place is measured, the street off the Route is a real one, the Venues of a Break are from OpenStreetMap; the rest is in one file of marked samples                                                                                                                                                               | #4           |
| S0.1-03 | Each place where a screen had to decide how to read the specification is written down for the owner (`design/screens/README.md`)                                                                                                                                                                                                                                                                  | #4           |
| S0.1-04 | The console's content is real where the research holds it: the queue, the phrases of the pronunciation editor, a Territory with its boundary and Entrances, the Proposed Changes, the doubtful matches and the Venues are copied from the city-data research, each with its source                                                                                                                | #5           |
| S0.1-04 | The console has measures of its own among the tokens, held by `pnpm lint:design`, and its components stand on the system's page and under its check at the width of a desk                                                                                                                                                                                                                        | #5           |
| S0.1-04 | Every page of the public web is one function drawn at two widths, and the picture a link carries into a messenger is composed as the real one is, at half of 1200 × 630                                                                                                                                                                                                                           | #5           |
| S0.1-04 | Two walks of the public web beside the scenarios: a Route opened from a messenger, and an Invitation answered in a minute                                                                                                                                                                                                                                                                         | #5           |
| S0.1-05 | A screen that the web has too is one function: a sheet over the map on a phone, a page in a browser — options, voting, the Chat, the Catalog and a published Route are drawn for both phones and at both widths of the web                                                                                                                                                                        | #6           |
| S0.1-05 | The shared Outing with Visits ticking off is drawn too, so that SC-2 runs to its last step, through the Invitation pages of `S0.1-04`                                                                                                                                                                                                                                                             | #6           |
| S0.1-05 | The Party's Routes are those of the reference Outing, so the line on what is in a Route for whom is written from what is really there — and says who gets least                                                                                                                                                                                                                                   | #6           |
| S0.1-99 | A walk with hints off keeps, on the device, every tap that led nowhere with the name of what was tapped: the stumbles of a first-time walker are a list, not a memory                                                                                                                                                                                                                             | #7           |
| S0.1-99 | The check of the walks finds a dead end by itself — a way on that is missing, outside the screen or under another pane — for both phones and both languages                                                                                                                                                                                                                                       | #7           |
| S0.1-99 | Every package of stage S1 was read against the mockups: some thirty states and eleven screens that a package builds and no mockup showed are drawn, and five places where a mockup and a package disagreed are settled                                                                                                                                                                            | #7           |
| S0.1-99 | The independent review's twenty-two findings are each corrected or kept with the reason written down (`design/walkthrough/README.md`)                                                                                                                                                                                                                                                             | #7           |
| S0.1-99 | The approved screens are exported by a tool, with a headless Chrome, so that the reference can be made again after a change                                                                                                                                                                                                                                                                       | #7           |
| S1.0-08 | The planning files of `contracts` are under `promenade/no-floating-point` themselves, and the rules both sides must compute alike — pace rounding, node numbering, the fixed-point scale — live in one file that imports nothing, so the planner and the verifier run without a schema library                                                                                                    | #11          |
| S1.0-08 | The test-only generators cannot reach shipped code: an import boundary with its proof in `tools/architecture-tests`, and an entry point that has no build in `dist`                                                                                                                                                                                                                               | #11          |
| S1.0-08 | A test per schema lists every integer field it tried a fraction in, so a field added later without the integer constraint fails by name; the stub planner is checked for order-independence with the matrix permuted                                                                                                                                                                              | #11          |
| S1.0-04 | SQL is read with PostgreSQL's own parser, not with patterns over text, and the check fails closed: a statement it does not know is refused until the check is taught about it                                                                                                                                                                                                                     | #12          |
| S1.0-04 | A module cannot send SQL the check does not see: the database layer accepts only `sql` templates, and two import rules keep the pool and the driver out of the modules                                                                                                                                                                                                                            | #12          |
| S1.0-04 | Integration tests run in the pipeline against the compose Postgres, each file in a database of its own (`pnpm test:integration`), so later packages have a place for theirs                                                                                                                                                                                                                       | #12          |
| S1.0-04 | A transaction kept past its unit of work refuses to be used, and a single statement inside a unit of work joins its transaction, so a read sees what the unit has written                                                                                                                                                                                                                         | #12          |
| S1.0-10 | The state of the rules is plain data that survives JSON, so an Outing resumes after a restart with the same events (`OUT-13`), and a "yes" to "are you at …?" is a second pure function, `confirmArrival`                                                                                                                                                                                         | #13          |
| S1.0-10 | Where the radii of two scenes overlap at poor accuracy, a fix speaks for the nearer scene only, and leaving is registered only on a fix that can be trusted: one position never arrives at two scenes, and a thrown fix never ends a presence                                                                                                                                                     | #13          |
| S1.0-10 | The tests were run against nine deliberately broken variants of the rules, and a fixture was added for the one that survived                                                                                                                                                                                                                                                                      | #13          |
| S1.0-09 | The Android development build is made in the pipeline by the documented command — on a change of the native configuration, or by hand — and kept as an artifact, so a phone can be given a build without a toolchain on the desk                                                                                                                                                                  | #9           |
| S1.0-09 | The migrations of the device are tested on a real SQLite file, closed and reopened between the two runs; a step is proven to apply wholly or not at all, and an application older than its data refuses to open it                                                                                                                                                                                | #9           |
| S1.0-09 | The smoke test asks the public web, inside the API's container, for every section of the shell and its heading                                                                                                                                                                                                                                                                                    | #9           |
| S1.0-09 | A text held once per language is a shared schema keyed by an open language code, and a device's preferred languages are matched to those the interface has                                                                                                                                                                                                                                        | #9           |
| S1.0-06 | The promises of the port are one suite run against every implementation: the in-memory double in `pnpm test`, the S3 adapter with the compose storage in the pipeline                                                                                                                                                                                                                             | #14          |
| S1.0-06 | An in-memory store beside the fault-injecting double, so that other packages test their file handling with nothing running                                                                                                                                                                                                                                                                        | #14          |
| S1.0-06 | A module or a batch job cannot write to the disk of the container either: a third import rule, beside the two that keep the S3 client behind the port                                                                                                                                                                                                                                             | #14          |
| S1.0-06 | Signed links are made for the address a device reaches, set apart from the address the API uses, so that they work from the host in the compose environment                                                                                                                                                                                                                                       | #14          |
| S1.0-07 | The accessibility check runs in a real Chrome inside `pnpm test` — axe-core, WCAG 2.2 AA — for both clients, per system, in the sun theme and with text at 200 %, so contrast and target sizes are measured on what a browser draws                                                                                                                                                               | #17          |
| S1.0-07 | The list of components each page must show, the icons and the sample content are generated from `design/system` with the tokens; a test fails when a component of the design has no counterpart in code, and `pnpm lint:design` when a generated file is stale                                                                                                                                    | #17          |
| S1.0-07 | The rule on tokens holds type and spacing as well as colour, follows a value through a condition or a fallback, and has a twin for the console's style sheets (stylelint), where an exception must give its reason                                                                                                                                                                                | #17          |
| S1.0-07 | The components pages carry the titles and notes of the design system's own page and show all three systems and the sun theme in one browser; a tool draws the mockups' map as the picture the specimens of glass stand on                                                                                                                                                                         | #17          |
| S1.0-05 | A test fails when React Native is upgraded and the pin of the phone's engine is not: the pin is compared with the Hermes tag that the application's React Native names                                                                                                                                                                                                                            | #15          |
| S1.0-05 | The hashes of the expected answers are checked in `pnpm test` too, on Node.js alone, so a change of the planner's answers shows on a developer's machine before the pipeline; the corpus holds named edge cases beside the generated requests                                                                                                                                                     | #15          |
| S1.0-05 | The canonical JSON refuses a fraction or a missing value instead of writing it, and the bundled planner holds no schema library                                                                                                                                                                                                                                                                   | #15          |
| S1.0-03 | Endpoints are defined once in `contracts` and a handler takes its method, path and status from the definition; a test checks that the routes are exactly the endpoints, so neither can drift                                                                                                                                                                                                      | #16          |
| S1.0-03 | Every code of the registry has its HTTP status in a record complete by type: a new code does not compile without one                                                                                                                                                                                                                                                                              | #16          |
| S1.0-03 | The version is checked before validation, so an old client that sends an old shape hears "update required", not "invalid"                                                                                                                                                                                                                                                                         | #16          |
| S1.0-03 | `GET /api/compatibility` tells each client the minimum versions, and the smoke test asks it with and without the header                                                                                                                                                                                                                                                                           | #16          |
| S1.0-03 | The console got tests of its own, rendered in a DOM, beside those of the application                                                                                                                                                                                                                                                                                                              | #16          |
| S1.1-03 | The verifier judges the budget and the opening hours on its own count of the schedule, not on the times a Route states, reports one wrong number once and in a fixed order, and gives the size of a breach in seconds, also for a schedule that does not add up                                                                                                                                   | #25          |
| S1.1-03 | A request names the kinds of Place it asks for (`requestedKindIds`), and a candidate carries the mark of a kind left out by default: one field serves memorial plaques (`PLC-5`) and the monotony rule (`RTE-15`)                                                                                                                                                                                 | #25          |
| S1.1-03 | The planning problem refuses travel times of paths with stairs when a member rules stairs out; before, the rule was a comment and nothing could tell                                                                                                                                                                                                                                              | #25          |
| S1.1-03 | Preselection counts what each of its steps left out and reports a pinned Place the request forbids with every reason, which is what the messages of S1.1-05 need; reachability follows chains of stops, because a city's matrix is sparse                                                                                                                                                         | #25          |
| S1.1-01 | An edge of the pedestrian graph costs deciseconds, summed and rounded up to whole seconds once per path: a time between two Places is no longer the sum of dozens of rounded seconds                                                                                                                                                                                                              | #26          |
| S1.1-01 | `routing` holds the one reader and writer of the two binary files and the function that computes the matrix, so the city-data build of S1.1-06 writes with the code the planner reads with; a file is read as views over its bytes, with no copy, and a broken one is refused with a typed error                                                                                                  | #26          |
| S1.1-01 | A Place lies in a region always, carries a score per theme and the Curator's selection — three attributes the plan's column list left out and later steps read (counts by region, the fallback scores, unselected Venues)                                                                                                                                                                         | #26          |
| S1.1-01 | The closed lists of `contracts` are each looped over by the suite of the places module, so a drift between a list and a constraint of the database fails a test; the names kept out of code are data, and the test that searches for them tests its own search                                                                                                                                    | #26          |
| S1.1-01 | `pnpm --filter @promenade/routing benchmark` prints the time of a search over a generated graph of the size of a large city: 62 ms from the centre to every node of 360 000, on the developer's machine                                                                                                                                                                                           | #26          |
| S1.1-08 | The plural rule of a language is text in CLDR notation, read by the package itself: a third language is texts alone, and a phone's engine without plural data cannot break it; the two rules are tested against the engine's own for 0 to 1 000                                                                                                                                                   | #27          |
| S1.1-08 | The completeness check catches a renamed placeholder, a missing plural form and a form the language never uses, beside a missing key; an unknown error code shows the general message, never a blank                                                                                                                                                                                              | #27          |
| S1.1-08 | The page rendered by the server is in the person's language and says so — by the cookie, then by `Accept-Language` — and the browser takes over in that language with no flicker; on a phone nothing is drawn before the stored choice is read                                                                                                                                                    | #27          |
| S1.1-04 | A Route is compared by an order — less monotony, then a Place over none, then score, then more Places, then an earlier finish — so no penalty weight has to be tuned; an exhaustive check on 200 small problems finds the search at the best Route in all of them                                                                                                                                 | #28          |
| S1.1-04 | When seating the pinned Places one by one fails, an exact search over their orders decides, so "unpin this" is not said while an order exists; a Break is moved to the middle of the Outing, and one added only for length never costs the Route its last Place                                                                                                                                   | #28          |
| S1.1-04 | A thread of the pool that crashes or cannot be loaded fails only its own request and is replaced; threads start on first need, hold no timer and report their load, ready for the metric of S2.0-08                                                                                                                                                                                               | #28          |
| S1.1-04 | The planner refuses a configuration it does not know, and its configuration is a subpath any code may read (`@promenade/planner/config`), so the import rule can keep the search itself out of the API without hiding its numbers                                                                                                                                                                 | #28          |
| S1.1-04 | A generator of whole towns for the planner's suites — 12 to 45 Places, missing paths, one-way detours, hours in two intervals — where the shared generator gives at most ten candidates                                                                                                                                                                                                           | #28          |
| S1.1-02 | The fixed town carries the edge cases of §4.3 beyond the step's list — overlapping Territories with a Place in the overlap, a park open round the clock with a café that closes, hours past midnight, hours a source wrote in words, one Place of every kind — and `expected.json` beside it says what the base must make of it; a test derives that again from the seed, so the two cannot drift | #29          |
| S1.1-02 | A rule of opening hours is read once per horizon however many Places write it (2 000 Places in about a tenth of a second), and one that only has times it calls unknown — "by appointment" — resolves to unknown hours, not to "never open"                                                                                                                                                       | #29          |
| S1.1-02 | The parents of a city always form a tree: two Territories with the same boundary cannot become each other's parent, a ring written by hand ends the walk up the tree, and a replaced parent loses the references to the change records that set it                                                                                                                                                | #29          |
| S1.1-02 | The loader of a seed collects every problem of every file before it refuses, and names Places by their key — the seed of a real city is produced by a command in S1.1-10                                                                                                                                                                                                                          | #29          |
| S1.1-05 | Every relaxation the planner lists has been tried: applied alone, it gives a Route — so a person is never told "add 20 minutes" to find that it does not help; where no single change helps, the list is empty                                                                                                                                                                                    | #30          |
| S1.1-05 | The broken planners cover all 17 violation codes and all six Dealbreakers, not only the five defects of the plan, and a test demands one for any new code; the suite cannot pass empty — a planner that gives up on every request fails it                                                                                                                                                        | #30          |
| S1.1-05 | A failing acceptance run reduces the problem and prints it as a constant to paste into a test (the step's "Room to improve"); edge-to-the-second problems — a door that closes as the visit ends, a budget that ends at the finish — are part of the generated set                                                                                                                                | #30          |
| S1.1-05 | The first three options are planned once each (`planFirstOptions`), and an option number far beyond the last costs one plan, however large the number                                                                                                                                                                                                                                             | #30          |
| S1.1-06 | A Place stands at a node of its own, joined to the nearest street, so the time between two Places counts the way from the street to the door and the line of a leg ends at the Place; a stretch too long for the format is divided, never shortened; a Place with no street near it is listed as unreachable, not moved onto a far street                                                         | #31          |
| S1.1-06 | The cutter refuses to publish a blank map — the tool exits cleanly for an area the source does not draw — and the archive of the fixed town is redrawn from its streets and compared byte for byte on every test run, so the map cannot drift from the graph                                                                                                                                      | #31          |
| S1.1-06 | Publishing is a pointer over version rows that never change: building earlier inputs again publishes the earlier identifier, an old manifest stays readable, and every blob read back is checked against its hash and size                                                                                                                                                                        | #31          |
| S1.1-06 | `job fixed-city` may be run at any time: a town that is loaded is left as it is, and a build of unchanged inputs changes nothing; the smoke test asks for the published town, its Places and the first bytes of its map                                                                                                                                                                           | #31          |
| S1.1-07 | An infeasible request is planned once more over the Places the time budget does not reach, so that "add 20 minutes" is found; a relaxation is tested to be honest — sent again with the seconds it names the request gets Routes, with one second less it gets none                                                                                                                               | #32          |
| S1.1-07 | The answer carries the Places of its stops and of its Breaks, so that a client draws a Route with no second request; a stored request names the settings it was planned with besides the versions, and is rebuilt with them whatever today's are                                                                                                                                                  | #32          |
| S1.1-07 | Planning runs outside the transaction that counts: a caller at the limit is refused before anything is planned (`check`), and the count stays exact in the short unit of work that stores the answer; a refused request cannot commit even if its caller swallows the error                                                                                                                       | #32          |
| S1.1-07 | A test fails when the modules of `app.module.ts` change their order — the client's version, the token, then the limit — and proves that a Guest is limited by the person and not by the address; the smoke test asks the running environment for a Route                                                                                                                                          | #32          |
| S1.1-07 | The promises of the identity provider are one suite run against the double and against Firebase's SDK with the emulator; on a device that holds nobody a request does not even load Firebase, and a Guest the server no longer knows is replaced at the next remembered action                                                                                                                    | #32          |
| S1.1-07 | The network address of a caller is read past the trusted proxies (`TRUSTED_PROXY_HOPS`), without which every caller with no token would share one limit in the cloud; ended windows of the count are removed by indexed statements, with no job                                                                                                                                                   | #32          |
| S1.1-09 | The walk of the request runs in a real browser from a first launch — one walk skips the set-up, one goes through it and finds its theme and its Dealbreaker in the request sent — holds every step to WCAG 2.2 level AA with the map included, and fails on a mismatch between the page of the server and the page of the browser; the pipeline runs it                                           | #33          |
| S1.1-09 | A position is coarsened in one place, by one pure function held over twenty thousand generated positions, the poles and the antimeridian included; nobody is asked for the permission before they press for it                                                                                                                                                                                    | #33          |
| S1.1-09 | Stops a few metres apart are spread on the screen as the design draws them, each still pressable and reachable by keyboard; the map fits again when its frame changes size, and takes the part of its frame that a sheet covers                                                                                                                                                                   | #33          |
| S1.1-09 | The renderer of the map loads in the browser only and only on a page that has a map; the server writes the frame, its name and the attribution; a browser without WebGL 2 is told the map cannot be drawn                                                                                                                                                                                         | #33          |
| S1.1-09 | A Profile written by another version of the lists is read without failing; a Profile changed in another tab of the browser shows at once; when the device cannot keep it the Profile says so; Android's own back steps inside the set-up                                                                                                                                                          | #33          |
| S1.1-09 | The smoke test asks the image for every file of the map — the worker of the renderer and each glyph range — which no page names; the Android build of the pipeline runs again when a glyph changes                                                                                                                                                                                                | #33          |
| S1.1-10 | A dated extract that is kept is used without asking its Source again, a download is kept only when it matches the checksum the Source publishes, and an address that carries a key or a token is refused before anything is sent                                                                                                                                                                  | #35          |
| S1.1-10 | The margin of the first city's graph is measured, not guessed: at 3 500 m two Places reach nothing, against 39 with no margin                                                                                                                                                                                                                                                                     | #35          |
| S1.1-10 | Wikidata is asked again without an identifier it never issued, which otherwise fails the whole batch; two runs of popularity starting together take the same row of configuration                                                                                                                                                                                                                 | #35          |
| S1.1-10 | The build of a version reports how long each phase took, and names the Place whose popularity is out of range and the role recorded twice among a city's inputs                                                                                                                                                                                                                                   | #35          |
| S1.1-10 | The starting configuration of popularity reproduces, as a test, the examples the owner approved on 3 December 2026                                                                                                                                                                                                                                                                                | #35          |
| S1.1-10 | The walk between the start and the finish of a request is searched as far as its budget, not only as far as the walking cut-off of the matrix: an Outing whose ends lie more than 45 minutes apart had no path whatever its budget                                                                                                                                                                | #35          |
| S1.1-10 | A base that held a city before the names of cities and areas were kept takes the names it lacks from the city's seed when its job runs again, so the request screen shows names and not identifiers                                                                                                                                                                                               | #35          |
| S1.1-11 | The measures of a run are counted from its stored answers when it is read, so the run of S1.1-10 is measured beside the new one without being run again                                                                                                                                                                                                                                           | #48          |
| S1.1-11 | Liking food asks for a Break that is tried and kept only where the Route still holds a Place, so nobody is refused a Route for want of a café; settings stored before the step plan as they did                                                                                                                                                                                                   | #48          |
| S1.1-11 | The fixed town's popularity is replayed by `job fixed-city` from recordings kept with its seed, with no network, so its reasons and "Which places" are judged on values every run                                                                                                                                                                                                                 | #48          |
| S1.1-11 | The price of monotony grows with the size of the Party, as worth does, so a Party of four is held to variety as one person is; a Route opens at the door only when nothing else can start it or the Place is pinned                                                                                                                                                                               | #48          |
| S1.1-11 | `planner-1` keeps planning exactly as before: the first 360 requests of the engine-parity corpus stay on it, and the 92 new ones run on `planner-2`                                                                                                                                                                                                                                               | #48          |
| S1.1-12 | A request with no Route is planned once where the walking cut-off adds no Place to those of the time budget: the second plan was the same problem, answered the same                                                                                                                                                                                                                              | #49          |
| S1.1-12 | `job route-bench --repeat <n>` checks `NFR-2` too: every request is sent again and the job fails when an answer differs                                                                                                                                                                                                                                                                           | #49          |
| S1.1-12 | The hundred requests of the benchmark are made with a fixed seed from the starts, instants and Travel Mode of the stored requests, so the city stays in the data and every benchmark asks the same                                                                                                                                                                                                | #49          |
| S1.1-12 | A map mark is offered to press only while the whole of it is in sight, and the bar over the map lets presses through where it has no control: in the evening the walk of every pull request failed on a stop half under the sheet or the back button (#50); the walk now prints axe's reason with the node                                                                                        |
| S1.1-13 | A page the server drew is turned dark in a dark browser once it is taken over: the theme reads the scheme after the first render, as the reduced-motion setting is read; every page of a dark browser loaded from the server kept the light ground the server drew                                                                                                                                | #53          |
| S1.1-13 | The name of a start or a finish is written on the side of its sign that the stops near it leave clear, on the web and on a phone                                                                                                                                                                                                                                                                  | #53          |
| S1.1-13 | The title of the browser's tab follows the page in front and the language of the interface; it kept the title of the first page, in the language of the browser                                                                                                                                                                                                                                   | #53          |
| S1.1-13 | A walking time on the map that would stand on a stop, an end, its name or another time is left out until the map comes close enough for it, on both renderers; the list of the Route says every time                                                                                                                                                                                              | #53          |
| S1.1-13 | The Outing tab without an Outing is a state of the design system that leads to the map, where it was an unstyled line                                                                                                                                                                                                                                                                             | #53          |
| S1.1-13 | The browser draws its own scrollbars and controls in the scheme of the page (`color-scheme`): a dark page scrolled with a white bar                                                                                                                                                                                                                                                               | #53          |
| S1.1-13 | The photograph at the head of a page is laid out as a share of the page with a ceiling, not measured from the window: a page drawn on the server showed it a sliver tall, and on a short screen or at large text it now gives way to the words and the buttons                                                                                                                                    | #53          |
| S1.1-13 | An end outside the city is named — the start or the finish — and picking it again is the main action, with the city and both ends on the map; the screen blamed the start and offered a list of cities                                                                                                                                                                                            | #53          |
| S1.1-13 | The name of a start or a finish takes the right, the left, above or below, whichever is clear of the stops and inside the part of the map in sight; what the map shows away from the form keeps clear of the back key                                                                                                                                                                             | #53          |
| S1.1-13 | A key of a stepper held down steps on by itself, faster the longer it is held: ten in the morning was forty taps from midnight                                                                                                                                                                                                                                                                    | #53          |
| S1.1-13 | Where nothing fits, each state says one cause and its first way out is the main action; the advice of the reason is said only where no change of its own is offered                                                                                                                                                                                                                               | #53          |
| S1.1-13 | A number and its unit are joined by a no-break space in every message, and the words of a figure — AM, km — are drawn smaller than its numbers, so that a clock of twelve hours fits a card and a head                                                                                                                                                                                            | #53          |
| S1.1-13 | The time to spare is counted from the minutes an option is shown at, and agrees with them                                                                                                                                                                                                                                                                                                         | #53          |
| S1.1-13 | The design system draws a camera, which signs the photo credits in the Profile instead of the sign of information                                                                                                                                                                                                                                                                                 | #53          |
| S1.1-13 | The Profile writes its counts in words that fit its rows — "2 liked, 1 disliked", "2 chosen" — where it cut them or showed a bare number                                                                                                                                                                                                                                                          | #53          |
| S1.1-13 | The times of the Routes offered stand in one place on every card of the list: beside the names where every card has room, under them where one has not; a clock of twelve hours put them under one name and beside the next                                                                                                                                                                       | #53          |
| S1.1-13 | The part of the map outside the city is dimmed and its edge is drawn, on the screens that ask for a point and where an end is out of the area, so that a person sees where picking is allowed                                                                                                                                                                                                     | #53          |
| S1.1-13 | A reason that several stops share is said once above the list of an opened Route; each row says only what differs                                                                                                                                                                                                                                                                                 | #53          |
| S1.1-13 | The interest chips and the dealbreaker switches of the set-up carry the signs of what they are, beside their words                                                                                                                                                                                                                                                                                | #53          |
| S1.1-13 | Every sheet with a title has a visible cross to close it, at desk width as on a phone                                                                                                                                                                                                                                                                                                             | #53          |
| S1.1-13 | A request for "near me" from outside every city is answered with the nearest city, and the same point gets the same verdict as when that city is named                                                                                                                                                                                                                                            | #53          |
| S1.1-13 | The names of streets are kept off the line of the Route on the map                                                                                                                                                                                                                                                                                                                                | #53          |
| S1.2-05 | The gap summary is printed from a stored result without solving again (`solve_gap.py --summary`), and names the unproven problems with the worst case their bounds allow                                                                                                                                                                                                                          |
| S1.2-01 | The journal sends its streams in turns within a batch, so that a long stream cannot hold back a short one                                                                                                                                                                                                                                                                                         |
| S1.2-01 | The sender runs once at start-up, so what an earlier run left unsent goes without waiting for a new save                                                                                                                                                                                                                                                                                          |
| S1.2-01 | A save made while the web is offline waits and goes again when the collection is next read; a Route the server refuses for good holds back only its own later actions                                                                                                                                                                                                                             |
| S1.2-01 | Each offered option keeps its own Places and Breaks on the server, so that a saved version is built from exactly what was offered                                                                                                                                                                                                                                                                 |
| S1.2-02 | The web collection sends what waits when a screen opens and when the network comes back, so an edit made offline does not sit until the next action                                                                                                                                                                                                                                               |
| S1.2-02 | The time zone of a city is learned from the request screen and kept in the browser, so a saved Route opened offline shows the city's times, not the device's                                                                                                                                                                                                                                      |
| S1.2-02 | The times on a collection card wrap to two lines instead of being cut                                                                                                                                                                                                                                                                                                                             |
| S1.2-02 | The journal suite checks that a saved version equals the option it was offered as                                                                                                                                                                                                                                                                                                                 |
| S1.2-02 | How far a Place found on the map is from the Route is measured to its walking line, not to its stops                                                                                                                                                                                                                                                                                              |
| S1.2-02 | The web build loads its screens at once (`asyncRoutes.web: false`), so the Routes tab opens after the network drops; it costs about 350 KB more on the first load                                                                                                                                                                                                                                 |
| S1.2-04 | Icons never shrink and the words of an action wrap instead, across the application                                                                                                                                                                                                                                                                                                                |
| S1.2-04 | No control shows the browser's own focus ring over its neighbours, and a sheet's grabber draws its ring round its bar, above the heading                                                                                                                                                                                                                                                          |
| S1.2-04 | The web bar no longer overflows at 200 % text and stays on one line at 100 %                                                                                                                                                                                                                                                                                                                      |
| S1.2-04 | A copy taken from a Route Page reads as beginning at its first Place and ending at its last, and claims no fit to a budget the person never set                                                                                                                                                                                                                                                   |
| S1.2-04 | The map of the Route screen and the Route Page keeps clear of the top bar                                                                                                                                                                                                                                                                                                                         |
| S1.2-04 | The link preview fits the Route with a margin, so a short Route fills the picture                                                                                                                                                                                                                                                                                                                 |
| S1.2-04 | The journal suite can be run again against the same environment                                                                                                                                                                                                                                                                                                                                   |
| S1.2-06 | The check page reads every link and both files back before it reaches the phones, and refuses a target that reverses, drops or misorders a stop                                                                                                                                                                                                                                                   |
| S1.2-06 | The check page offers every cut length from two, with the data's and the documentation's numbers marked, so the owner halves to the real limit instead of guessing between a few fixed lengths                                                                                                                                                                                                    |
| S1.2-06 | The check covers the links of a Route started from the position, where Google and Apple are handed no start                                                                                                                                                                                                                                                                                       |
| S1.2-07 | A Custom Place's candidate is of unknown popularity, so a rebuild no longer ranks it as the least-known Place                                                                                                                                                                                                                                                                                     |
| S1.2-07 | One `customCandidate` replaces the Custom Place written out in the editing service, and one `samePoint` the comparisons of points copied across the screens                                                                                                                                                                                                                                       |
| S1.2-07 | A failed read of the server's lines is made again when the Route is next opened, which also brings lines to versions stored before this step                                                                                                                                                                                                                                                      |
| S1.2-07 | The opened option and the Route saved from it give the finish the same word                                                                                                                                                                                                                                                                                                                       |
| S1.3-10 | The check build takes the lock screen at Start, while the app is in front, rather than at the first Story                                                                                                                                                                                                                                                                                         | #71          |
| S1.3-10 | A location session left behind by a killed app is stopped when the app starts, so nothing tracks a person outside an Outing (`OUT-1`)                                                                                                                                                                                                                                                             | #71          |
| S1.3-10 | Release builds read the local bucket over plain HTTP through a config plugin of our own, with no new dependency, and the pipeline's Android build also runs when a config plugin or the lock files change                                                                                                                                                                                         | #71          |
| S1.3-10 | Log rows can drop their chevron when they open nothing, and carry their own key                                                                                                                                                                                                                                                                                                                   | #71          |
| S1.3-03 | A request's time limit covers the wait for the answer to begin, not the body of a large file, and "retry after" given as a date is obeyed                                                                                                                                                                                                                                                         | #73          |
| S1.3-03 | A snapshot removed by retention is put back when the same content comes again, and a snapshot in force that cannot be read counts as none instead of failing every later run                                                                                                                                                                                                                      | #73          |
| S1.3-03 | The API keeps serving the cities, the map address and the Places already read while the object store is down (tested)                                                                                                                                                                                                                                                                             | #73          |
| S1.3-03 | The query service's address is configuration (`WIKIDATA_QUERY_ENDPOINT`), so its change of 2027 is a setting                                                                                                                                                                                                                                                                                      | #73          |
| S1.3-03 | The web walks and the smoke test refuse to write into an environment that publishes a city other than the fixed town, and the smoke test honours `PROMENADE_API`                                                                                                                                                                                                                                  | #73          |
| S1.3-04 | Recorded answers serve an endpoint by its query parameters, so the Wikidata query service and the Action API are doubled from one recording                                                                                                                                                                                                                                                       | #74          |
| S1.3-04 | Each ledger line of a run gets its counts of matched and unmatched records                                                                                                                                                                                                                                                                                                                        | #74          |
| S1.3-04 | A Place outside every city gets the region of the area it lies in, and a city loaded after its Places takes them in                                                                                                                                                                                                                                                                               | #74          |
| S1.3-04 | A change of parent is a change record in the city build too, not only in the gathering                                                                                                                                                                                                                                                                                                            | #74          |
| S1.3-05 | Every request of the console has a 30-second limit, and a request lost on the way says the network is the cause                                                                                                                                                                                                                                                                                   | #76          |
| S1.3-05 | Undoing an undo is offered as "Give the edit back"                                                                                                                                                                                                                                                                                                                                                | #76          |
| S1.3-05 | The console's map redraws when the theme changes, and zooms without motion when the system asks for reduced motion                                                                                                                                                                                                                                                                                | #76          |
| S1.3-05 | A page address with broken escapes opens "not found" instead of failing                                                                                                                                                                                                                                                                                                                           | #76          |
| S1.3-05 | The list of Places has a map view beside the list                                                                                                                                                                                                                                                                                                                                                 | #76          |
| S1.3-05 | The console lays itself out below 1024 px, so that text at 200 % fits                                                                                                                                                                                                                                                                                                                             | #76          |
| S1.3-07 | Every test run keeps its temporary files in a folder of its own, removed at its end — child processes and browsers included — and the loader of the preview fonts removes its folder: the developer's temporary folder is memory                                                                                                                                                                  | #78          |
| S1.3-07 | The DuckDB extension of the integration tests is kept in DuckDB's home folder instead of being downloaded on every run                                                                                                                                                                                                                                                                            | #78          |
| S1.3-07 | Every city build, not only the daily refresh, reuses the map, the graph and the matrix when nothing they depend on changed                                                                                                                                                                                                                                                                        | #78          |
| S1.3-07 | Snapshot retention ignores the versions already removed                                                                                                                                                                                                                                                                                                                                           | #78          |
| S1.3-08 | Region names romanise a missing language by the country's own scheme                                                                                                                                                                                                                                                                                                                              | #80          |
| S1.3-08 | A doubtful pair keeps the record's location, so both points are drawn on the map                                                                                                                                                                                                                                                                                                                  | #80          |
| S1.3-08 | Hours that say "closed" or "off" are never low-risk, and a data file that lists a never-low-risk sort is refused on load                                                                                                                                                                                                                                                                          | #80          |
| S1.3-08 | Two overlapping workers are serialised by an advisory lock                                                                                                                                                                                                                                                                                                                                        | #80          |
| S1.3-08 | The console map of S1.3-05: the focus ring no longer hides under the canvas, and the map keeps its height below 1,024 px                                                                                                                                                                                                                                                                          | #80          |
| S1.3-08 | The area share of a held run counts only from 10 changed Places of the area, so one café's new hours never hold a small area                                                                                                                                                                                                                                                                      | #80          |

## Proposals for the owner

Ideas that came up while working and that are not the business of the step in hand. Each waits for the owner's word; a line is removed when it is decided, and what was decided goes where it belongs — a step, a decision record, or nowhere.

| From                                    | Proposal                                                                                                                                                                                                                                                                                                                                         | Why                                                                                                                                                                                                                                                                                                                                                                                    |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| S1.1-07                                 | Look at the limit of Route requests for callers with no token: 60 an hour for everyone behind one coarse network address                                                                                                                                                                                                                         | A carrier's network or an office shares one address; the limit is configuration, and attestation of the application is the next step ADR-0028 names                                                                                                                                                                                                                                    |
| S1.1-07                                 | Decide before account deletion (`S2.0-16`) whether a token is checked for revocation on every request                                                                                                                                                                                                                                            | Today the token of a deleted or disabled user is accepted until it expires, within the hour; the check costs a call to Firebase per request                                                                                                                                                                                                                                            |
| S1.1-07                                 | Keep the Guest's refresh token in the platform's keystore on a phone (`expo-secure-store`)                                                                                                                                                                                                                                                       | It lies in the device database as plain text, as the standard set-up keeps it; the keystore is a new dependency                                                                                                                                                                                                                                                                        |
| S1.1-07                                 | Say how long a Break is by kind, now that Break options are in the city version                                                                                                                                                                                                                                                                  | Today a Break is half an hour at any Venue of the version, a setting of the planning module; the version leaves out the Venues no Curator selected                                                                                                                                                                                                                                     |
| S1.1-07                                 | A grid of cells in `packages/geo` that the device and the server share, so that the server can refuse a "cell" whose centre is not on it                                                                                                                                                                                                         | Invariant 8 is kept by the device alone today: the server sees only that a size between 100 and 150 m was stated                                                                                                                                                                                                                                                                       |
| S1.1-07                                 | A code of its own (503) for "the identity provider cannot be asked"                                                                                                                                                                                                                                                                              | Today it is `server.unexpected`, which a client shows as a general failure instead of trying again                                                                                                                                                                                                                                                                                     |
| S1.1-07                                 | Time the straight walk from a start or a finish to the street it snaps to, and draw it                                                                                                                                                                                                                                                           | The line begins at the node and the walk to it is not counted — up to the snap limit of 500 m                                                                                                                                                                                                                                                                                          |
| S1.1-09                                 | Generate the three styles of the map and its glyph ranges into the application by `design:build`, as the tokens are, and give the build script and the config plugin of the map a home outside `src/`                                                                                                                                            | Today the application reads the styles from `design/system/map` and a test compares the glyphs byte for byte                                                                                                                                                                                                                                                                           |
| S1.1-09                                 | Look at an English reader's map: in the data of Protomaps almost no street of the test area has an English name, and the schema carries no Belarusian one                                                                                                                                                                                        | `I18N-2` is kept — the local name is shown — but most names stay Cyrillic for a person who reads no Cyrillic                                                                                                                                                                                                                                                                           |
| S1.1-09                                 | Decide what the timetable chart of an opened option shows when visits are a few minutes long                                                                                                                                                                                                                                                     | It is drawn to the scale of minutes and cuts short visits to an unreadable row, so the option opens as an ordered list                                                                                                                                                                                                                                                                 |
| S1.1-09                                 | Say what becomes of `/settings`, now that both languages are chosen on the Profile                                                                                                                                                                                                                                                               | The page is reachable by its address only; it still holds the data of the device                                                                                                                                                                                                                                                                                                       |
| S1.1-09                                 | The pictures of the set-up as assets of their own, and the one the approved drawing of `interests` shows                                                                                                                                                                                                                                         | The set-up reads the photographs of the specimens, and one differs from the drawing                                                                                                                                                                                                                                                                                                    |
| S1.1-09                                 | `fast-check` as a development dependency of the application                                                                                                                                                                                                                                                                                      | Two lanes wrote a seeded generator of their own in its place                                                                                                                                                                                                                                                                                                                           |
| S1.1-09                                 | A favicon for the web                                                                                                                                                                                                                                                                                                                            | The browser's request for one is the only 404 of a page                                                                                                                                                                                                                                                                                                                                |
| the critic of the change of 30 November | Split the steps whose lanes share a session but not an outcome: `S2.0-16`, `S2.0-17`, `S1.9-02`                                                                                                                                                                                                                                                  | Each is several independent lanes under one pull request. They were kept together because lanes that do not touch are exactly what agents build side by side; a session that finds one too large for a pull request splits it                                                                                                                                                          |
| the critic of the change of 30 November | Gather the base of Places with the map Source and matching only before the cloud, and move Freshness Checks, the website check, Proposed Changes and the outbox after Knowledge                                                                                                                                                                  | It would bring Routes chosen by interest forward by about ten steps. It was not done: ADR-0031 makes a base that is kept current part of what a city is published from                                                                                                                                                                                                                 |
| S1.2-06                                 | Write the numbers the check finds — how many stops one link of each map application holds — into ADR-0032, in place of its "Not verified" lines                                                                                                                                                                                                  | A decision record changes only at the owner's word                                                                                                                                                                                                                                                                                                                                     |
| the critic of S1.0                      | Keep the components page (`/components`) out of the image that goes to the cloud, or behind the console's sign-in                                                                                                                                                                                                                                | The image serves it to anyone today. Locally that is how the owner and the critic set a screen beside `design/system`; on the internet it shows the unfinished product to whoever finds the address. Nothing is exposed before `S2.0-02`, so it can wait for the owner's word                                                                                                          |
| the critic of S1.0                      | A compose project name per worktree, so that a session's `docker compose up` does not replace the containers of the owner's checkout                                                                                                                                                                                                             | Every worktree shares the project `promenade`: the critic's build replaced the owner's running API, and a start "from a clean state" would have deleted the owner's local data, so it was not tried. It needs a port per worktree as well, which is why it is a proposal and not a correction                                                                                          |
| the critic of S1.0                      | Say in the "update required" notice of the web what to do when reloading does not help                                                                                                                                                                                                                                                           | The page is served by the same server that refuses its version, so after a wrong minimum version "reload" loops. It is a misconfiguration and cannot happen before the cloud; the notice gets its designed screen with `S1.1-09`                                                                                                                                                       |
| S1.1-03                                 | Two more codes in the closed list of violations: a warning on a stop that the Place does not call for, and a Route whose option number is not the problem's                                                                                                                                                                                      | The verifier cannot report either today: there is no code for them, and the list is part of the contract every client reads                                                                                                                                                                                                                                                            |
| S1.1-03                                 | Look at the ceiling per kind (50) on the real Routes; consider a ceiling per kind as city data, and a second pass that refills the list when only the ceiling kept it short                                                                                                                                                                      | They are starting values chosen by the session, and the step leaves them to the owner (ADR-0006, "Not verified")                                                                                                                                                                                                                                                                       |
| S1.1-01                                 | Run a corpus of generated graphs through both engines in `tools/engine-parity`, beside the planning corpus                                                                                                                                                                                                                                       | A one-off run by the lane gave the same bytes on Node.js and on Hermes for 200 generated towns; nothing checks it on every change, and the device computes with `routing` from S1.6                                                                                                                                                                                                    |
| S1.1-01                                 | A lint rule that refuses the names of the loaded cities and countries anywhere in the repository, fed by `apps/api/fixtures/names-kept-out-of-code.json`                                                                                                                                                                                         | Today the test covers the places module and the migrations only (the lane's "Room to improve")                                                                                                                                                                                                                                                                                         |
| S1.1-08                                 | Say whether the web needs a notice for the cookie that keeps the choice of language                                                                                                                                                                                                                                                              | It is a first-party preference cookie holding a language code for a year; the server cannot render the page in the person's language without it. Whether a notice is wanted is the owner's call (specification §9.3 defers the legal side to a launch)                                                                                                                                 |
| S1.1-08                                 | An entry "Same as on this device" in the language settings, and each language named in its own language with its own `lang`                                                                                                                                                                                                                      | `choose(null)` and the text exist and no screen uses them; a name read by a screen reader in the wrong language is WCAG 3.1.2. Both belong to the designed settings screen (`S1.8-01`)                                                                                                                                                                                                 |
| S1.1-08                                 | `expo-localization` for the languages of the device instead of React Native's own settings                                                                                                                                                                                                                                                       | One file changes, but it is a new dependency and needs a rebuild of the development client; the detection is not proven on a device yet                                                                                                                                                                                                                                                |
| S1.1-04                                 | A `Retry-After` header on `server.busy`, as ADR-0028 gives for rate limits; the size of the pool from the processor count when it is not set; threads started at boot if the first plan after an idle period comes close to the six seconds of `NFR-4`                                                                                           | Each is small, and each wants a measurement first: the load test of `S2.0-10` sets the pool, and a cold start is only seen in the cloud                                                                                                                                                                                                                                                |
| S1.1-04                                 | For a long Outing, decide that a Break is due from the first Route built and search once, not twice; a smaller budget of iterations for the phone                                                                                                                                                                                                | Six hours over 709 candidates take about 170 ms on the server because the search runs twice; the time on the phone's engine is not measured yet                                                                                                                                                                                                                                        |
| S1.1-02                                 | Say what a working day the government moves does to opening hours                                                                                                                                                                                                                                                                                | The step built a reading — only a rule that names public holidays changes, and the day gets the hours common to Monday to Friday of its week — and nothing in the specification or in ADR-0029 says so. It can open a Place on a worked Saturday that in fact stays closed                                                                                                             |
| S1.1-02                                 | Resolve hours that depend on sunrise and sunset from the position of the Place; the first city has none (S1.1-10)                                                                                                                                                                                                                                | They stay unknown today: without a position the parser answers them from constants of its own. How many Places of the first city write such hours is not measured; ADR-0029's 99.6 % was measured with a position given                                                                                                                                                                |
| S1.1-05                                 | Say in the infeasible answer what is in the way when no single change helps                                                                                                                                                                                                                                                                      | Two pinned Places that the request itself forbids give an empty list of relaxations today, and the person is not told which; the same for a budget that is too short together with a second obstacle                                                                                                                                                                                   |
| S1.1-05                                 | Bundle the driver of the engine comparison once and run the same file on both engines; let the verifier or the suites check the character and the reasons of a Route                                                                                                                                                                             | Today the driver is bundled twice, and only the planner's own tests look at `character` and `why`                                                                                                                                                                                                                                                                                      |
| S1.1-06                                 | Say what speed a walk is counted at                                                                                                                                                                                                                                                                                                              | Every travel time rests on it. The build takes 4.5 km/h, the speed research report 06 assumed, as a setting; the specification gives the three paces no speed                                                                                                                                                                                                                          |
| S1.1-06                                 | The day a Place was last checked, as a field of the seed, before the ten real Routes of `S1.1-10` are judged                                                                                                                                                                                                                                     | The base holds neither before the Sources of `S1.3`, so every Place of a version has popularity 0 and no check date: the familiar ↔ unusual setting and the options that lean on it change nothing yet                                                                                                                                                                                 |
| S1.1-06                                 | Install the `pmtiles` tool in the pipeline's test jobs                                                                                                                                                                                                                                                                                           | Without it the tests that run the real tool are skipped there, and the tool is exercised only inside the image, by `job fixed-city` before the smoke test. On a developer's machine `PMTILES_BIN` runs them                                                                                                                                                                            |
| S1.1-06                                 | Decide how the pin on the map source moves once versions are rebuilt daily (`S1.3-07`)                                                                                                                                                                                                                                                           | A published build of the map is kept for about a week, so a pinned address goes stale weekly                                                                                                                                                                                                                                                                                           |
| S1.1-06                                 | Join a Place to the nearest point of a street, not to its nearest node; a waiting cost for crossing a wide road and a slower pace on stairs                                                                                                                                                                                                      | With few nodes on a long straight street the nearest node can be on the wrong street; ADR-0009 names how a wide street is crossed as ours to maintain. To be judged on the real city                                                                                                                                                                                                   |
| S1.1-10                                 | Build the map of a city with Planetiler from the same extract as its Places and its graph, in place of a cut of the Protomaps daily build                                                                                                                                                                                                        | The map and the base would be of one date, the pin on the daily build would not go stale weekly (proposal of S1.1-06), and Belarusian labels could be added; it puts a Java tool into the job image and touches ADR-0008                                                                                                                                                               |
| S1.1-10                                 | Give QRank the item a Wikidata redirect leads to: a Place tagged with a merged item counts as absent today                                                                                                                                                                                                                                       |                                                                                                                                                                                                                                                                                                                                                                                        |
| S1.1-10                                 | Count an explicit Wikidata link of a Place only when the class of the item fits the Place (ADR-0030, point 7), so that an organisation housed in a notable building is not counted for the building                                                                                                                                              |                                                                                                                                                                                                                                                                                                                                                                                        |
| S1.1-10                                 | Keep the title of a city's guide in Wikivoyage, or its Wikidata item, in the city's file, rather than finding the guide by the city's name; follow the continuation of a guide with more than 50 sub-pages                                                                                                                                       |                                                                                                                                                                                                                                                                                                                                                                                        |
| S1.1-10                                 | Value a heritage object listed without a category, and the base's `heritage` tag, in the calibration on the owner's Places; neither is worth anything today                                                                                                                                                                                      |                                                                                                                                                                                                                                                                                                                                                                                        |
| S1.1-10                                 | Keep the cut map of a version as a kept snapshot, so that a version can be rebuilt after the pinned daily map build is gone (about seven days)                                                                                                                                                                                                   |                                                                                                                                                                                                                                                                                                                                                                                        |
| S1.1-10                                 | Resolve the hours of a city with the one query of its Access Rules (`combinedAccessRulesOfCity`), and look at the time of `assignParents`, both measured on the first city                                                                                                                                                                       |                                                                                                                                                                                                                                                                                                                                                                                        |
| S1.1-10                                 | Hand the Places that reach nothing at any margin of the graph to the Curator's list                                                                                                                                                                                                                                                              |                                                                                                                                                                                                                                                                                                                                                                                        |
| S1.1-09                                 | Keep the camera inside the extent of a city's map cut — on the web the extent the archive states, on a phone the camera's own bounds — and cut the map test fixture with a margin around the area its tests fit                                                                                                                                  | Fitted to the boundary of the first city, a frame taller or wider than the city shows where the cut ends, and a person zooming out sees the cut float on an empty ground; the clamp alone breaks the map tests, whose archive is cut exactly to the area they fit (found in S1.1-10)                                                                                                   |
| S1.1-10                                 | Give each Place of an answer a finer category than its kind — church, museum, monument, castle, bridge, park — read from its tags, so that its sign says what it is                                                                                                                                                                              | The kinds of `contracts` are broad: nearly every stop of the first city is a `sight` and is drawn as a building, while the set has signs for churches, museums, monuments and bridges; it changes the contract of a Route's Places and touches the ADR of kinds                                                                                                                        |
| S1.1-99                                 | Make `GET /api/cities` light: simplify the boundaries of a city and its areas when the version is published, and compress the answers of the API                                                                                                                                                                                                 | It is 128 KB on every launch with the first city, 46 KB of them the city's boundary and 81 KB its nine areas, and the client uses them only to find the city of a point and to frame the map; compression is a new dependency of the API                                                                                                                                               |
| S1.1-99                                 | Hide the viewpoints of the first city that are a car park or an office window, when the Curator's console can                                                                                                                                                                                                                                    | Of its 15 viewpoints two or three are not views, and nothing in their tags tells them from the real ones                                                                                                                                                                                                                                                                               |
| S1.1-99                                 | Say the caption of the fixed town's map and the names of a city's areas in the language of the interface, where the data has them: the Russian interface shows the caption in English and areas as transliterations                                                                                                                              | Of its 15 viewpoints two or three are not views, and nothing in their tags tells them from the real ones                                                                                                                                                                                                                                                                               |
| S1.1-11                                 | Offer for "Similar" (`EDT-4`) a Place of the same category before one of the same kind only                                                                                                                                                                                                                                                      | The category of a Place is in the city version since S1.1-11, and the kind alone puts a mural beside a museum: nine Places in ten of the first city are a `sight`                                                                                                                                                                                                                      |
| S1.1-11                                 | Hold the three settings of "Which places" to three different first options as a property of the suites, not only the two ends                                                                                                                                                                                                                    | Each setting gives a first option of its own in every generated district, but the step holds only "Main sights" against "Off the beaten path" to a third apart                                                                                                                                                                                                                         |
| S1.1-11                                 | Give the bonus of a visit inside only from a visit of some length                                                                                                                                                                                                                                                                                | At four times, a church of fifteen minutes inside is worth as much as a short stop the Party likes, as an hour in a museum is meant to be                                                                                                                                                                                                                                              |
| S1.1-11                                 | Give the themes of the first city's Places where a liked theme finds none, beginning with Soviet heritage, and keep offices, dormitories and business centres out of "off the beaten path"                                                                                                                                                       | On the twelve requests of the first city a person who likes Soviet heritage gets no Place for it, and the unusual option of a neutral request walks past a business centre and a dormitory said to be little known                                                                                                                                                                     |
| S1.1-12                                 | Tell "too far for the time" from "no path" between a start and a finish: where the walk between them does not fit the budget, search it farther and offer the time that fits it (`RTE-10`)                                                                                                                                                       | The walk between the ends is searched for only as far as the budget at the pace of the slowest member, and one longer than that is answered "no path" with nothing to relax. In the benchmark two hours from one end of the first city to the other, with a member of relaxed pace, got "no path" for a walk of 102 minutes at normal pace; the app then says there is no way at all   |
| S1.1-12                                 | Keep the matrix of a problem in one block from the preparation to the planner, in `contracts` and on the phone                                                                                                                                                                                                                                   | A long request of the first city spends about a third of its planning in writing the matrix into rows and back; the planner would read one block, as the reach rule already does turned round. The rows also take memory: for the largest request, of 4 164 candidates, they are about twice the 69 MB of one block, and the reach rule holds such a block turned round while it plans |
| the plan's critic of 5 December 2026    | A copy of the local environment's backups off this machine — an encrypted folder on a disk or a storage the owner already has                                                                                                                                                                                                                    | Until the data moves to the cloud (`S2.0-05`) the gathered base, the Dossiers, the Stories and the Narrations live on one disk, and the backup command of S1.3-12 writes beside them                                                                                                                                                                                                   |
| the plan's critic of 5 December 2026    | A tunnel from the phone in the street to the local environment, for the field walk of `S2.0-12`                                                                                                                                                                                                                                                  | Without it the walk has no server: tiles not viewed at home are missing and the journal goes back only at home. A tunnel needs an account, so it is the owner's to decide                                                                                                                                                                                                              |
| S1.1-13                                 | Draw the page of the server in the person's colour scheme, kept in a cookie as the language is                                                                                                                                                                                                                                                   | The server knows no scheme: a dark browser shows the page light for the moment between its first paint and its taking over                                                                                                                                                                                                                                                             |
| S1.1-13                                 | Keep a map mark the edge of the frame cuts from VoiceOver and TalkBack on a phone, as the web keeps it out of reach (`inert`)                                                                                                                                                                                                                    | The phone's renderer still reads such a stop to a screen reader; the web was fixed in #50                                                                                                                                                                                                                                                                                              |
| S1.1-13                                 | Let the web walk run against a city of the owner's environment: name the city it walks by an option, and read every polygon of a boundary, not the first                                                                                                                                                                                         | `pnpm test:e2e:web` asks the running API at port 8080 by default, which now lists Minsk first; Minsk is three polygons, the first a small piece in the east, so the walk takes its centre for a point outside the city and 5 of 8 walks fail there, while all pass on the fixed town of the pipeline                                                                                   |
| S1.2-05                                 | Close the planner's gap on the problems of about 50 Places, which CP-SAT did not prove within 60 s, by a longer limit or a tighter bound, and draw Break searches into the sample                                                                                                                                                                | The measured 0 % is of the problems CP-SAT could close; on one of the largest the planner was at least 21 % below the best Route found, and requests over 50 Places, where the planner has most to lose, were left out                                                                                                                                                                 |
| S1.2-05                                 | Say what a request answers when every Place within reach is one the Party dislikes                                                                                                                                                                                                                                                               | Four problems of the sample give every Place the same negative worth, so the best Route is one disliked Place; the planner offers it as a Route                                                                                                                                                                                                                                        |
| S1.2-01                                 | A read of a Route's versions on the planning module's interface and an endpoint that lists them                                                                                                                                                                                                                                                  | The Route Pack, the Outing and the suite need it; a duplicated version on the server cannot be seen through the API today                                                                                                                                                                                                                                                              |
| S1.2-01                                 | Count the journal entries the intake refuses, as the alert of ADR-0021 on journal intake asks                                                                                                                                                                                                                                                    | A refused entry holds its stream on the device, and nothing tells that it happens                                                                                                                                                                                                                                                                                                      |
| S1.2-01                                 | Give a rename an identifier of its own                                                                                                                                                                                                                                                                                                           | On the web a late resend of an earlier rename made in the same second replaces the later name                                                                                                                                                                                                                                                                                          |
| S1.2-01                                 | Let a person or the console let go of a journal entry the server refuses for good                                                                                                                                                                                                                                                                | Such an entry holds back every later entry of its stream on that device                                                                                                                                                                                                                                                                                                                |
| S1.2-01                                 | Resend the web's unsent saves when the app starts                                                                                                                                                                                                                                                                                                | Today they wait for the next save or the next read of the collection                                                                                                                                                                                                                                                                                                                   |
| S1.2-02                                 | A service worker, so that the web build opens a saved Route after a cold reload with no network                                                                                                                                                                                                                                                  | Today a saved Route opens offline only within the session that loaded the page                                                                                                                                                                                                                                                                                                         |
| S1.2-02                                 | Let the base map of a Route recover after the app started with no network                                                                                                                                                                                                                                                                        | It stays without streets until the Route is opened again                                                                                                                                                                                                                                                                                                                               |
| S1.2-02                                 | Make the web export build the shared packages first                                                                                                                                                                                                                                                                                              | The export reads them from `dist`; a stale build crashes the web on a missing text                                                                                                                                                                                                                                                                                                     |
| S1.2-04                                 | Rate-limit the preview picture of a Route Page                                                                                                                                                                                                                                                                                                   | It is drawn again on every miss of a five-minute cache                                                                                                                                                                                                                                                                                                                                 |
| S1.2-04                                 | Let the web walk refuse the owner's environment on port 8080 unless asked for it by name                                                                                                                                                                                                                                                         | It takes the API from `PROMENADE_API`, not from `PROMENADE_API_PORT`; one run of S1.2-04 reached the owner's API and stored one Route request there                                                                                                                                                                                                                                    |
| S1.2-06                                 | Turn the read-back of the check kit (`readLink`, `faultsOf` in `tools/handover-check`) into a contract test of every link target in the compatibility suites of S2.0-10                                                                                                                                                                          | It proves a target's link carries every stop in order without a phone, and would catch a target that changes its format                                                                                                                                                                                                                                                                |
| S1.2-07                                 | Word a copy's inherited pins for the copier, as the Route Page words them for its reader                                                                                                                                                                                                                                                         | A pinned stop of a copy still tells the copier they put it there; once the copier pins their own, the two cannot be told apart without a mark of who pinned                                                                                                                                                                                                                            |
| S1.2-07                                 | Stop reading a version again on every opening when the server has no line for a leg of it                                                                                                                                                                                                                                                        | A leg with no path within the budget is read again each time the Route opens or the journal is acknowledged                                                                                                                                                                                                                                                                            |
| S1.2-04                                 | Transliterate Place names in the handed-over links and files for a map application in another language                                                                                                                                                                                                                                           | A file opened abroad shows names in the language of the request                                                                                                                                                                                                                                                                                                                        |
| S1.2-99                                 | Let a version in the history be opened and made current                                                                                                                                                                                                                                                                                          | Finding 3 of the gate: nothing a person made can be got back; S1.2 asked only for the history, and the approved `versions--usual` draws a chevron on each row                                                                                                                                                                                                                          |
| S1.2-99                                 | Give a row of the edit sheet a visible cue for pin and replace                                                                                                                                                                                                                                                                                   | Finding 5: the cue exists only in the accessible name; the approved `edit--usual` draws none                                                                                                                                                                                                                                                                                           |
| S1.2-99                                 | Say "Custom place" in English as the glossary does, and make the name of a Custom Place one line                                                                                                                                                                                                                                                 | Finding 7: the English text says "Own place"; the approved `edit--custom` draws a tall field                                                                                                                                                                                                                                                                                           |
| S1.2-99                                 | Show the link in the open share sheet once the Route reaches the server                                                                                                                                                                                                                                                                          | Finding 9: the sheet keeps "The link will appear…" until it is opened again                                                                                                                                                                                                                                                                                                            |
| S1.2-99                                 | Tell Routes apart in the collection — the day, the area or the first and last stop — and draw the map under the thumbnail's line                                                                                                                                                                                                                 | Finding 10: three copies read the same; the thumbnail is drawn from the version so that it shows with no network                                                                                                                                                                                                                                                                       |
| S1.2-99                                 | Answer 404 or 410 for an unknown or deleted Route Page, in the cloud step S2.0-02                                                                                                                                                                                                                                                                | Finding 12: the page answers 200 while its read answers 404 or 410; no requirement asks for the status                                                                                                                                                                                                                                                                                 |
| S1.2-99                                 | Name the unpinned Custom Places a rebuild drops                                                                                                                                                                                                                                                                                                  | A rebuild keeps only pinned Places (`EDT-3`), and a Custom Place goes with no word                                                                                                                                                                                                                                                                                                     |
| S1.2-99                                 | Add the mark of a Place that can be chosen to the design system, and list a spare once when a tap finds it                                                                                                                                                                                                                                       | Built in #65 without a part of the design system; a tapped spare appears under both "Found on the map" and "Places near the route"                                                                                                                                                                                                                                                     |
| S1.2-99                                 | Give the API's tests one budget for real planner threads, and turn on the compile cache in the planner's thread when it runs from sources                                                                                                                                                                                                        | #67: a thread started from sources costs about 200 ms of a core, and the other API tests that start threads sit at the 5 s default                                                                                                                                                                                                                                                     |
| S1.2-99                                 | Say in the development guide to export the web with `--clear` after a dev server ran in the same tree; list every test suite in the README                                                                                                                                                                                                       | A stale bundler cache dropped the Route Page's loader from a local export; the README's "Test" names three of the six suites                                                                                                                                                                                                                                                           |
| the increment critic of S1.3            | Photographs of Places come with `S1.4-02`, not with the gathering of `S1.3` as the answer recorded in `S1.1-13` says ("until the gathering of S1.3 brings photographs"). Recommended by the session: keep them in `S1.4-02`, and read that answer as `S1.4`; until then a stop with no photograph shows the square with the icon of its category | Photographs come from a Place's linked Commons image with the other material of its Dossier. Moving the photo half of `S1.4-02` beside the Wikidata connector of `S1.3-03` would bring them a few steps earlier, into a step that already holds the base                                                                                                                               |
| S1.3-10                                 | A small native module that reports audio focus exactly — lowered or paused, by a person or by another application, and "taken" for good — if the device check of S1.3-11 leaves that question open                                                                                                                                               | `expo-audio` cannot tell a pause pressed on the lock screen from one caused by another application, and never reports that the audio was taken for good                                                                                                                                                                                                                                |
| S1.3-10                                 | Let S1.6-03 take over the stop of a location session left by a killed app, resuming the Outing instead (`OUT-13`)                                                                                                                                                                                                                                | The check build stops such a session at start; an Outing in progress should be resumed, not stopped                                                                                                                                                                                                                                                                                    |
| S1.3-03                                 | Leave settlement classes out of the query service's tile query, behind an option in data                                                                                                                                                                                                                                                         | It would roughly halve the first Wikidata run of the country; settlements are not Places of the base                                                                                                                                                                                                                                                                                   |
| S1.3-03                                 | Add a licence column to the popularity observations                                                                                                                                                                                                                                                                                              | Today the licence of an observation is read from its records snapshot and the ledger, not from the row                                                                                                                                                                                                                                                                                 |
| S1.3-04                                 | When one Source fails, match the other against the failed Source's snapshot in force instead of holding the whole gathering                                                                                                                                                                                                                      | Today a failing Source changes nothing in the base, as `NFR-11` asks, but a Source that keeps failing also stops the updates of the other                                                                                                                                                                                                                                              |
| S1.3-04                                 | Fill `lastCheckedOn` of a city version from the confirmation records (`PLC-1`, `RTE-12`)                                                                                                                                                                                                                                                         | The version's check date does not yet come from what was confirmed                                                                                                                                                                                                                                                                                                                     |
| S1.3-04                                 | A GIN index on the Places of `planning.route_version` once saved Routes grow                                                                                                                                                                                                                                                                     | The question "does a kept Route refer to this Place" scans the versions                                                                                                                                                                                                                                                                                                                |
| S1.3-07                                 | A violation code of its own for a stop whose Place is no longer in the city's data                                                                                                                                                                                                                                                               | A rebuild names such a stop `permanently-closed`, which reads wrong for a Place hidden, merged or split. Recommended: yes, with the next step that touches the violations of a Route                                                                                                                                                                                                   |
| S1.3-07                                 | A grace period of a day in retention for versions named only by recently offered Routes                                                                                                                                                                                                                                                          | A device that saves an offered Route offline just after a refresh could not edit it on the server once the version it was planned on is removed. Recommended: yes                                                                                                                                                                                                                      |

## Plan change log

Steps added, split, reordered or dropped, and why.

| Change                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Why                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Pull request  |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- |
| The plan was written                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Stage zero (design) was put first at the owner's request                                                                                                                                                                                                                                                                                                                                                                                                                                                  | first version |
| `S1.0-05` no longer has an owner-only step                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | The owner's standing permission of 26 November 2026 lets a session add the job to the required checks once it is green on `main`                                                                                                                                                                                                                                                                                                                                                                          | #15           |
| The plan became a chain: stages in increments, increments in steps, steps in lanes. The 182 work packages became 138 steps; every package body was kept (see [where they went](#where-the-work-packages-of-the-first-plan-went))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | The owner's decision of 30 November 2026: tasks that follow one another and cut across components, built by agents side by side, each step reviewed and each increment closed by a critic                                                                                                                                                                                                                                                                                                                 | #18           |
| `S1.0-99`, a gate over what was built before the change, was added                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | The ten finished packages of the first plan never had a critic, and everything else is built on them                                                                                                                                                                                                                                                                                                                                                                                                      | #18           |
| Finding the way inside the app, the map and the street network of the Route Pack, and the Outing in airplane mode moved to the new increment `S4.1`; `S1.2-04` and `S1.2-06` (handing a Route to other map applications) were added; the server computes the walking line of every leg (`S1.1-07`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | The same decision: the first focus is building the Route, directions are left to the map application a person already uses (`EDT-9`, `RTE-19`, `OUT-23`, ADR-0032)                                                                                                                                                                                                                                                                                                                                        | #18           |
| The base of Places is built on a seeded fixed town first (`S1.1-02`, `S1.1-06`) and through the Sources later (`S1.3-09`); Knowledge as text comes before Voice (`S1.4`, `S1.5`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | A Route on a map is reachable without the whole pipeline of Sources; the theme scores that choose Places by interest do not wait for Narration                                                                                                                                                                                                                                                                                                                                                            | #18           |
| Local first: the cloud moved from the fourth increment of S1 to the seventh, after the guided Outing and before accounts (`S1.7`). The country is gathered and the first city published, prepared and narrated in the local environment (`S1.3-12`, `S1.4-13`, `S1.5-06`); a new step moves that data to the cloud (`S1.7-06`), and the measurement of sizes and the field protocol follow it there                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | The owner's decision of 1 December 2026: the emphasis is on local development. Reachability from Belarus is still checked before sign-in and push are built on it, and a phone in the street needs the cloud for the reference Outing                                                                                                                                                                                                                                                                     | #19           |
| The model and the voice of every task became configuration, and the two comparison harnesses became tools that stay (`S1.4-02`, `S1.4-06`, `S1.5-01`, `S1.5-02`; `NFR-39`); paid voices and models may enter a comparison at the owner's word                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | The same decision: free models first, a paid one when quality asks for it, and above all a product in which a model is easy to change and to try                                                                                                                                                                                                                                                                                                                                                          | #19           |
| The first city is built in the local environment from real map data at the end of `S1.1` (`S1.1-10`, new), and the yardsticks of Route quality are measured on it in `S1.2` (`S1.2-05`) instead of after the cloud                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Found by the critic of this change: Routes on real streets were first judged about fifty steps in. A real city needs the map extract and the city build, not the pipeline of Sources and not the cloud                                                                                                                                                                                                                                                                                                    | #18           |
| The closing of stage S1 is two steps: `S1.9-04` builds the scenario tests and the record of the stage, `S1.9-99` is the gate that judges them                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Found by the critic of this change: work done inside a gate would escape the review of a step and be judged by the session that did it                                                                                                                                                                                                                                                                                                                                                                    | #18           |
| The engine of an Outing and the device check stand in `S1.3` (`S1.3-10`, `S1.3-11`); interface languages stand before the first screens (`S1.1-08`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | The check takes a walk by the owner and decides how `S1.6` is built, and the client lanes are free while the data is gathered; the rule against written-out texts should hold from the first screen                                                                                                                                                                                                                                                                                                       | #18           |
| After the gate of `S1.0`: `S1.1-01` reuses the pace rule of `contracts`; `S1.1-03` adds the request for memorial plaques to `contracts` before its lanes; `S1.1-07` answers duplicates in a wire request as an invalid request; `S1.1-08` owns the `lang` of the page; `S1.1-09` owns the bar of the sections and proves the map's glyphs and sprites are served by the image; `S1.7-01` narrows what `GET /health` tells before the API is public                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Found by the critic at the gate of `S1.0` and confirmed against the code ([the report](reviews/S1.0.md)). No step was added, split or reordered                                                                                                                                                                                                                                                                                                                                                           |
| The "Done when" of `S1.1-08` says that the console switches by its own switch, not by the one of the application shell                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | The console is served from another origin (ADR-0007, point 4), so nothing a person sets in the app or on the web reaches it before the Profile is kept on the server. Found while the step was built; the owner was away and left such decisions to the session                                                                                                                                                                                                                                           |
| The "Done when" of `S1.1-02` no longer asks that the seed hold no real city's language: the fixed town is named in Russian and English                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | The town is shown in the language of the interface from `S1.1-09` and narrated in both languages in `S1.5`; a town named in invented languages could serve neither. The names themselves name nothing real. Found by the lane and the reviewer; the owner was away and left such decisions to the session                                                                                                                                                                                                 |
| The task of `S1.1-07` that keeps Firebase's removal of old anonymous users off moved, for the cloud project, to `S1.7-01`; `S1.7-01`, `S1.1-09`, `S1.1-10` and `S1.2-01` gained what `S1.1-07` left them                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | The setting of the cloud project is Terraform, and `infra/` declares no resource before the cloud; locally the emulator has it off                                                                                                                                                                                                                                                                                                                                                                        |
| The "Done when" of `S1.1-09` is two lines: the walk on the web is an end-to-end test of the pipeline, and the walk on Android is the owner's recorded check; `S1.1-10` gained the names of a city and its areas                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | The machine the sessions work on has no Android SDK and no emulator; the Android build itself is compiled by the pipeline                                                                                                                                                                                                                                                                                                                                                                                 |
| `S1.1-10` builds the open base of popularity, keeps the extract and the seed in the object store and the ten Routes in the base, and has four lanes; `S1.3-03` puts the Sources of popularity on the connector framework instead of writing a page-views connector, and `S1.3-07` re-reads them                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | The owner's decisions of 3 December 2026: popularity is a composite of swappable Sources (ADR-0015, point 7), and nothing of value lives only on the machine that built it                                                                                                                                                                                                                                                                                                                                | #35           |
| At the gate of `S1.1`, three steps were added to the increment and its gate waits for them: `S1.1-11` (Routes a local would walk), `S1.1-12` (answers within three seconds on the first city) and `S1.1-13` (the request and the Routes, to the bar of the screen rules). `S1.2-02` keeps a saved Route of the web in the browser's storage and sends it straight to the server, without the journal; `S1.2-05` waits for `S1.1-11`; `S4.1-01` downloads the map of the whole city. The walk on Android of `S1.1-09` is done by a session in an emulator                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Found by the critic at the gate of `S1.1` and confirmed against the code ([the report](reviews/S1.1.md)); the owner's decisions of 4 December 2026: the Routes are the product's focus and are mended before the next increment, `NFR-4` is claimed met in `S1.1`, the web has no journal, the yardstick of the planner measures the problem as it will be posed, and tile requests reveal a person's area until the map is on the device                                                                 | #43           |
| `S1.1-11` counts monotony over a category of a Place and marks the Places no Source of popularity knows: its lane `api` owns the build of a city version and the popularity composite for it                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | The owner's answers of 4 December 2026, before the step: the kind `sight` holds nine stops in ten in the first city                                                                                                                                                                                                                                                                                                                                                                                       | #48           |
| `S1.1-12` plans the options of a request one after another in one run of a thread, not side by side, and its lane owns the preparation of a problem, the travel times among its nodes and the jobs of the API                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | The owner's answers of 4 December 2026, before the step: an option differs from every option before it (ADR-0006, point 5); the profile of the first city put the time in the preparation of a problem and in work done again for every option                                                                                                                                                                                                                                                            | #49           |
| Stage S1 is closed on the developer's machine. `S1.7` became "the cloud, imitated on this machine": configuration and secrets mounted as the cloud will mount them, telemetry, release and rollback by digest into the local environment, the reachability page, the compatibility suites and the load harness run on it, a new step `S1.7-04` with the stand-ins compose lacked (a pooler, the limits and the cold start of an instance, a proxy, push, the console's hosting), and the field protocol (`S1.7-05`, was `S1.7-08`). The cloud became the first increment of S2, `S2.0`: Terraform, deployment by the pipeline, the checks from Belarus, of idle cost and of sizes, the move of the data, and the platform's alerts, budgets and sizes, taken from `S1.7` and `S1.9`. `S1.8-01` no longer waits for the check from Belarus, so accounts are built before it is known that Firebase Authentication answers there; if it does not, the provider is replaced behind its port (ADR-0019) and the sign-in of S1.8 is rebuilt on the replacement. `S2.2-01` waits for `S2.0-04`. After the plan's critic: the adapters written for the cloud run against stand-ins of the services' own interfaces (`S1.7-04`, which takes the proof of the job launcher and the tick from `S1.7-02`); the cloud profile of the configuration moved from `S2.0-01` to `S1.7-01`; the field protocol keeps the map's tiles on the phone; `S2.0-02` proves real sign-in, push and range reads                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | The owner's decision of 5 December 2026: the minimum viable product is the whole of stage S1 without the cloud; it must work locally, the local environment must imitate the cloud as fully as it can, and the move to the cloud must stay easy                                                                                                                                                                                                                                                           | #51           |
| The process changed on 6 December 2026, at the owner's decision. The session only orchestrates: the contract, every lane (a step of one lane or none included), the integration and the corrections after a review go to a `lane-worker`, and the session picks, asks, briefs, dispatches, checks, commits, merges and reports. The UI review (`ui-review`, `ui-reviewer`) is paused to save tokens and runs only when the owner asks; no step or gate calls it, and a step with screens closes when each screen passes the self-check of the new `build-screen` skill, which holds the misses the reviewer found in the three rounds of `S1.1-13`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | The owner's decision of 6 December 2026                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | #53           |
| Before `S1.2`, at the owner's decision of 6 December 2026: `S1.2-01` became "The journal, and a saved Route that reaches the server exactly once" and took the saved Route, its versions and the collection from `S1.2-02`; the Outing's state, the track and the Outings module moved to `S1.6-03`; `S1.2-02` became the editing operations, computed on the device and the web from a saved version's own travel times, with the server answering adding from the map, the Custom Place and rebuilding; `S1.2-03` kept the editing screens and gained the collection's screens; the Profile on every device became `S1.8-07`, which `S1.8-02` waits for; `S1.2-04` gained sharing of the Route Page's link and the preview image                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Nothing calls the device-side Outing state, the track or the Outings module until `S1.6-03`, so the journal's first user is a saved Route. A User exists only from `S1.8-01`. The device and the web hold no street graph, so editing needed the version's own matrix                                                                                                                                                                                                                                     | —             |
| The process changed on 7 December 2026, at the owner's decision. One `step-worker` builds a whole step — what were its contract, its lanes and its integration — right the first time, checking its work against the step and running the checks before it returns, and decides how within the project's conventions; a second worker only for two halves that are truly independent, touch different files and clearly go faster side by side. A step still says well and in full what is to be done, its outcome and its "Done when"; its division into `####` parts and its file paths no longer bind. Before the first step of an increment the new `increment-critic` proposes a smaller, better increment, and the session applies what it accepts in a pull request of the plan alone; the gate leaves the reshaping of the next increment to that critic. The `step-reviewer` runs after every fifth closed build step, over everything merged since the last review; the steps between say which review covers them. `pnpm lint` no longer checks lanes — at most four to a step, no files shared, an "Owns" and a task in each, a "Contract first" for two or more — and the board and the maps no longer count them; it checks instead that a covering review is held by a step and that no more than four closed build steps wait for the next one. The steps themselves are unchanged: each increment's critic reshapes its own                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | The owner's decision of 7 December 2026: four to eight agents a step are far too many; one agent a step, two at most where that clearly saves time; the lanes cut when the plan was written are not a foundation, and the orchestrator or the implementing agent decides how, keeping the project's conventions; before each increment a critic should make its steps fewer and better; a review after every fifth step saves tokens                                                                      | —             |
| The increment critic reshaped the rest of `S1.2` before its second step, its proposals verified against the code at `bb2cac5`. `S1.2-02` and `S1.2-03` became one step, `S1.2-02` "Edit a saved Route, and open it from the collection" (`S1.2-03` is `dropped`; no requirement is lost), and gained what the code showed missing: the problem data and the complete matrix a saved version carries, the edit as the journal entry `route.version-edited` that the server replays and whose server-computed results it adopts by identifier, a change summary, the matrix filled in for versions of `S1.2-01`, and the standalone Route screen, the collection, the history and the edit sheets. `S1.2-04` gained the anonymous read of a Route, the server-made copy, the preview image departing from the approved street map, the new Expo modules awaiting the owner's word, and the compose override moved from `S1.2-06`; its messenger check moved to `S2.0-02`. The gate depends on `S1.2-01`, `-02`, `-04` and `-05` and walks the history, a Route saved offline then shared, the Route Page of a Route started from the position and the copy after the original is deleted                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | The increment critic's proposals of 7 December 2026, verified by the session: the merged screens and operations are one outcome for one agent; a saved version could not be edited without data the plan did not give it; a phone cannot reach the local environment without the override, which the Route Page's preview and `S1.2-06` both need, and a messenger cannot reach it at all                                                                                                                 | —             |
| At the gate of `S1.2`, the step `S1.2-07` (walking lines for edited Routes, and copies that can be edited) was added to the increment, and its gate waits for it: once the server has applied an edit of the device, the app and the web read the version back through the version endpoint and take in the lines of the legs they hold without one, and no distance is measured along a straight leg; the server draws the legs of a Custom Place it adds and fills the ground of a copy with its Custom Places; the word of the finish comes from the ends of the request, and a leg of no time and no length is not shown                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Found by the critic at the gate of `S1.2` on 13 December 2026 (findings 1a, 1b, 2 and 13) and verified by the session against the code: a leg an edit made on the device stayed straight for good, against `RTE-19` and ADR-0009, point 5; a copy holding a Custom Place could not be edited, against `CAT-1` and `EDT-5`. The approach needs no change of contract or decision record                                                                                                                    | —             |
| The increment critic reshaped `S1.3` before its first step, its proposals verified by the session against the code at `fc52b30`: thirteen steps became nine — seven to build, the device check and the gate. `S1.3-10` and `S1.3-11` come first. `S1.3-01`, `S1.3-02`, `S1.3-06` and `S1.3-09` are `dropped`, their work merged by outcome: change records, matching, names and the fixed town gathered from its Source doubles into `S1.3-04`; the internal roles, the guard and the audit log, sign-in, the list of Places and the Place editor into `S1.3-05`; the job launcher, the hourly tick, the Freshness Checks of the map, Wikidata and popularity, the status rules and the daily refresh into `S1.3-07`; the outbox with its e-mail channel, held runs, the queue of Proposed Changes, durable workflows, the website Freshness Check, the Sources tab and the in-person list into `S1.3-08`. Moved out: the heritage bank with its quarterly Freshness Check to `S1.4-02`; Coverage and freshness by area and kind to `S1.4-09`; the cloud adapter of the job launcher, the scheduler's identity and the push channel of Firebase Cloud Messaging to `S1.7-04`; the device's push token and the owner's set-up of Firebase messaging to `S1.8-05`; the endpoints of Administration and the places module's part of account deletion to `S1.8-06`; the intake of a Correction to `S1.8-04`. Dropped: the fault doubles that exist or are planned elsewhere. Added: Routes saved or copied on an earlier city version stay editable, and retention names what refers to a version (`S1.3-07`); a refresh reuses the map, graph and matrix it did not change, and says what a changed horizon is (`S1.3-07`); the list of Places with its Key Places (`S1.3-05`); a base loaded from a seed adopted by matching (`S1.3-04`). `S1.3-03` reuses what `S1.1-10` built; `S1.3-10` takes its Android build from the pipeline and logs audio focus; `S1.3-12` names what its "Done when" proves; the gate walks what was added. Later steps depend on the steps that now hold what they use | The increment critic's proposals of 13 December 2026, verified by the session: the increment was cut by layer, so infrastructure came before anything used it, pieces before what they need, and the device check that decides `S1.6` stood tenth; the gate of `S1.2` asked that Routes stay editable across city versions, which a daily refresh makes daily. No requirement is lost. How a Curator signs in before `S1.8-01`, SC-10 in the device check and where photographs come are put to the owner | —             |
| Stage S1 reshaped, nothing dropped and nothing made a mockup: steps moved whole, with their requirements, tasks and "Done when", and kept their numbers where the rules allow (the stage of a step is read from its number). `S1.7` moved whole to the start of `S2.0`: `S1.7-01` … `S1.7-05` became `S2.0-08` … `S2.0-12`, and the walk of its gate `S1.7-99` joined `S2.0-99`. The accounts of `S1.8` became one step, `S1.8-01` "Registration and sign-in, and a person's data on every device", which took the whole of `S1.8-07` and `S1.8-02` (both `dropped`). `S1.8-03`, `S1.8-04`, `S1.8-05`, `S1.8-06`, `S1.9-01` and `S1.9-03` moved whole and in their order to `S2.0`, after the imitation of the cloud and before the cloud itself, as `S2.0-13` … `S2.0-18`; `S2.0` is now "Feedback and operations, on this machine and then in the cloud". The whole of `S2.1` moved into S1 as the new increment `S1.10`, after the accounts and before `S1.9`: `S2.1-01` … `S2.1-05` and `S2.1-99` became `S1.10-01` … `S1.10-05` and `S1.10-99`; until the cloud an Invitation opens over the local network that `compose.lan.yaml` opens, and the tally is read when the page is opened. `S1.9-02` lost SC-6, whose console test went with the Corrections to `S2.0-14`; `S1.9-04` and `S1.9-99` hold what stays in S1, and `S2.3-99` closes S2 with SC-6. Dependencies were repointed: `S1.8-01` waits for `S1.6-99`, `S1.10-02` for the account of `S1.8-01`, `S1.9-02` for `S1.10-99`, `S2.0-08` for `S1.9-99`, `S2.2-01` for `S2.0-99`. The specification's stage boundaries changed with it (§1.5, §4, §7.1, §7.3, §7.4): S1 gains the Party's agreement on a Route (`PTY-2…12`, `RTE-16`, `I18N-4` for the answers) and loses the imitation of the cloud, ratings, Corrections, the notifications of `NTF-1`, the measures, backups, administration and account deletion (`ACC-6`, `FBK-1…3`, `FBK-5`, `FBK-6`, `CUR-7`, `CUR-9`, `ANL-1`, `ANL-2`, `ANL-4`); SC-6 is a scenario of S2                                                                                                | The owner's decision of 13 December 2026: S1 is prepared to be shown to investors without mockups and without less care for the architecture, the code and the foundations, so that nothing is rewritten later — "we move, we do not delete". `S2.0-07` needs `S2.0-18`, which needs the imitation, the operations view, events and deletion: all six steps belong in `S2.0`, before the cloud by local first. Every requirement kept its step                                                            | —             |
| The way of working and the rest of S1, by the owner's decision of 14 December 2026. The increment critic, the gate's critic with its report, and the review after every fifth step are gone: a step is built right the first time and checked by its worker; a gate holds one front review of the screens its increment built, by `ui-review`, whose outcome its "Review" field holds; "Review" and "Asked" are no longer fields of a step. The session asks nothing and takes the best option, amending the specification, a decision record or the glossary in the step's pull request when needed; "Owner only" blocks nothing; a gate that closes a stage waits for its build steps only, and an open check goes into the stage's known limitations. Every open gate became "Gate: closing …" with what its front review looks at. The rest of S1 runs S1.3 → S1.4 → S1.8 → S1.10 → S1.5 → S1.6 → S1.9, merged by outcome with what a person sees first: `S1.4-01` took `S1.4-02`; `S1.4-03` took `S1.4-04` and `S1.4-05`, and `S1.4-11` stays apart for size; `S1.4-09` took `S1.4-10` and gained the screens of a Place and of a Story; `S1.4-06` took `S1.4-12`, `S1.4-13` and the checks `S1.4-07` and `S1.4-08`, now made by the session; `S1.10-01` took `S1.10-02`, `S1.10-03` and the base of the Outings module from `S1.6-03`; `S1.10-04` took `S1.10-05`; `S1.5-01` took `S1.5-02`, `S1.5-04` and the check `S1.5-03`, the voice chosen by back-transcription; `S1.5-05` took `S1.5-06` and, for size, their two console parts; `S1.6-02` took `S1.6-03` and the past Outings of `S1.8-01`; `S1.6-04` took `S1.6-05`, `S1.6-06` and the entitlement snapshot of `S1.6-02`; `S1.6-01` became `S1.9-01`; `S1.9-02` took `S1.9-04`. Nineteen steps are `dropped`, none losing a requirement, and every dependency on them was repointed                                                                                                                                                                                                                                              | The owner's decision of 14 December 2026, in translation: "Time is short; the product must look as ready as possible. Remove the critic entirely, and the review after every fifth step. Ask me no more questions: pick the best option — the one that improves the project or makes it more interesting or faster — and build it. Build the front by best practice; review it once per increment, at its gate, for AI slop and poor UI. Fewer steps, tasks merged; what a person sees first."            | —             |
| One gate per stage, and steps carried to `main` in batches, by the owner's second decision of 14 December 2026. An increment no longer needs a gate of its own: only the last increment of a stage ends with one, "Closing stage Sx", which holds the front review of every screen the stage built. The gates `S1.3-99`, `S1.4-99`, `S1.8-99`, `S1.10-99`, `S1.5-99` and `S1.6-99` are `dropped`, and what their front reviews were to look at is listed in `S1.9-99`, the one gate of S1 after `S1.2-99`. Every dependency on them was repointed to the last build steps of the increment the gate closed: `S1.4-01` to `S1.3-12` (it already waited for `S1.3-08`; `S1.3-10`, the other last build step of S1.3, is done), `S1.8-01` to `S1.4-06`, `S1.10-01` to `S1.8-01`, which it already named, `S1.5-01` to `S1.10-04`, `S1.6-02` to `S1.5-05`, which it already named, and `S1.9-01` and `S1.9-02` to `S1.6-04`; the order of the chain is unchanged. A pull request may hold several steps in their order — a batch — each still claimed, built by one `step-worker`, checked, committed with its own `Refs:` and closed in the plan on its own; the rest of S1 is three batches, named in "How to work a step", and "How an increment is closed" became "How a stage is closed". The front review of a stage is sent to one reviewer per surface — the app, the web, the console — as one pass, since a stage's screens are more than one reviewer looks at with care. `pnpm lint` now accepts an increment without a gate and a dropped gate inside a stage, and refuses a stage whose last increment has no gate, a dropped gate of a stage and a dependency on a dropped gate. The gates of S2–S5 stay as they are                                                                                                                                                                                                                                                                                                                                                                  | The owner's decision of 14 December 2026, in translation: "Not 7 gates but 1 at the end. Open PRs for several stages at once, so that everything up to the end of S1 is 2–3 big PRs. This is done because the deadlines are really tight."                                                                                                                                                                                                                                                                | —             |
| The increment `S1.11` — The show was added after `S1.3`, with one build step `S1.11-01` "The show: what a person sees, end to end" and no gate. It brings forward, for a show to investors, the parts of `S1.3-12`, `S1.4-01`, `S1.4-03`, `S1.4-09`, `S1.5-01`, `S1.6-02`, `S1.6-04`, `S1.10-01` and `S1.10-04` that a person sees — Minsk in one command, photographs, the Place and its Story, the voice, the guided Outing, the Party, the Wish and the welcome —, in one pull request. Those steps stay `todo` with everything this step does not build, and build on what it leaves; nothing is dropped and nothing is a mockup.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | The owner's decision of 14 December 2026 (evening): "I have very little time left; the main thing is to do as much as possible. Everything in one PR, keep only the tasks that will matter to investors; I have a show soon. Make a new plan that brings together only what is needed to finish the development stage with all the core functionality. You may take something from other stages. Gathering data is not really relevant now." (translated)                                                 | —             |

## Where the work packages of the first plan went

The first plan was cut by module into 182 work packages (`F-03`, `S1-RTE-09`, …). Commits, pull requests #1–#17 and some notes still name them. The table is generated from the "Was" field of the steps and their parts.

<!-- generated:packages -->
<!-- prettier-ignore-start -->
| Work package | Now in |
|---|---|
| C-01 | S1.3-11, S4.1-01 |
| C-02 | S1.4-06 |
| C-03 | S1.5-01 |
| C-04 | S1.4-06 |
| C-05 | S2.0-04 |
| C-06 | S2.0-03 |
| C-07 | S2.0-06, S4.1-01 |
| D-01 | S0.1-01 |
| D-02 | S0.1-02 |
| D-03 | S0.1-03 |
| D-04 | S0.1-04 |
| D-05 | S0.1-99 |
| D-06 | S1.10-01 |
| D-07 | S3.1-01 |
| D-08 | S4.2-01 |
| D-09 | S0.1-05 |
| F-01 | S1.0-01 |
| F-02 | S1.0-02 |
| F-03 | S1.0-03 |
| F-04 | S1.0-04 |
| F-05 | S1.3-07 |
| F-06 | S1.1-04 |
| F-07 | S1.0-05 |
| F-08 | S1.0-06 |
| F-09 | S2.0-08 |
| F-10 | S1.3-07 |
| F-11 | S1.1-07 |
| F-12 | S1.0-07 |
| S1-ACC-01 | S1.1-07 |
| S1-ACC-02 | S1.8-01 |
| S1-ACC-03 | S1.3-05, S2.0-16 |
| S1-ACC-04 | S1.8-01 |
| S1-ACC-05 | S1.8-01 |
| S1-ACC-06 | S1.8-01, S1.6-02 |
| S1-ACC-07 | S1.6-02 |
| S1-ACC-08 | S1.4-01 |
| S1-ACC-09 | S1.6-04 |
| S1-ACC-10 | S1.1-08 |
| S1-ACC-11 | S2.0-16 |
| S1-CUR-01 | S1.3-05 |
| S1-CUR-02 | S1.3-05 |
| S1-CUR-03 | S1.3-05 |
| S1-CUR-04 | S1.3-08 |
| S1-CUR-05 | S1.3-08 |
| S1-CUR-06 | S1.4-11 |
| S1-CUR-07 | S1.4-03, S2.0-14 |
| S1-CUR-08 | S1.4-09, S1.5-05 |
| S1-CUR-09 | S1.5-05 |
| S1-CUR-10 | S2.0-14 |
| S1-CUR-11 | S1.4-09 |
| S1-CUR-12 | S1.4-09 |
| S1-CUR-13 | S2.0-16 |
| S1-CUR-14 | S1.9-02, S2.0-14 |
| S1-FBK-01 | S1.3-08, S2.0-15 |
| S1-FBK-02 | S2.0-13 |
| S1-FBK-03 | S2.0-13 |
| S1-FBK-04 | S2.0-14 |
| S1-FBK-05 | S2.0-15 |
| S1-FBK-06 | S2.0-15 |
| S1-FBK-07 | S2.0-15 |
| S1-GATE-01 | S1.9-02, S4.1-03 |
| S1-KNW-01 | S1.3-08 |
| S1-KNW-02 | S1.4-01 |
| S1-KNW-03 | S1.4-01 |
| S1-KNW-04 | S1.5-01 |
| S1-KNW-05 | S1.4-01 |
| S1-KNW-06 | S1.4-03 |
| S1-KNW-07 | S1.4-03, S1.5-01 |
| S1-KNW-08 | S1.4-03 |
| S1-KNW-09 | S1.4-03 |
| S1-KNW-10 | S1.5-01 |
| S1-KNW-11 | S1.5-01 |
| S1-KNW-12 | S1.4-03, S1.5-01 |
| S1-KNW-13 | S1.4-11 |
| S1-KNW-14 | S1.4-11 |
| S1-KNW-15 | S1.4-01 |
| S1-KNW-16 | S1.4-09, S1.5-01 |
| S1-KNW-17 | S1.5-05 |
| S1-KNW-18 | S1.4-06 |
| S1-KNW-19 | S1.5-01 |
| S1-KNW-20 | S1.4-06 |
| S1-KNW-21 | S1.4-06, S1.5-01 |
| S1-KNW-22 | S1.4-06, S1.5-05 |
| S1-OPS-01 | S1.3-07 |
| S1-OPS-02 | S2.0-01 |
| S1-OPS-03 | S2.0-08 |
| S1-OPS-04 | S2.0-09, S2.0-02 |
| S1-OPS-05 | S2.0-09, S2.0-02 |
| S1-OPS-06 | S2.0-16, S2.0-17 |
| S1-OPS-07 | S2.0-17, S2.0-07 |
| S1-OPS-08 | S2.0-17 |
| S1-OPS-09 | S1.9-02 |
| S1-OPS-10 | S2.0-10 |
| S1-OPS-11 | S2.0-10 |
| S1-OPS-12 | S2.0-18, S2.0-07 |
| S1-OUT-01 | S1.0-09 |
| S1-OUT-02 | S1.1-09, S4.1-01 |
| S1-OUT-03 | S1.0-10 |
| S1-OUT-04 | S1.3-10, S4.1-02 |
| S1-OUT-05 | S1.3-10 |
| S1-OUT-06 | S1.3-10 |
| S1-OUT-07 | S1.3-10, S4.1-01 |
| S1-OUT-08 | S1.2-01, S1.6-02 |
| S1-OUT-09 | S1.2-01, S1.10-01, S1.6-02 |
| S1-OUT-10 | S1.2-01 |
| S1-OUT-11 | S1.6-02, S4.1-01 |
| S1-OUT-12 | S1.6-02 |
| S1-OUT-13 | S1.6-02 |
| S1-OUT-14 | S1.6-04 |
| S1-OUT-15 | S1.6-04 |
| S1-OUT-16 | S1.6-04, S4.1-01 |
| S1-OUT-17 | S4.1-02 |
| S1-OUT-18 | S1.6-04, S4.1-03 |
| S1-OUT-19 | S1.6-04 |
| S1-OUT-20 | S1.5-01 |
| S1-OUT-21 | S1.9-01 |
| S1-OUT-22 | S2.0-12, S4.1-03 |
| S1-PLC-01 | S1.1-01 |
| S1-PLC-02 | S1.3-04 |
| S1-PLC-03 | S1.1-02, S1.3-04 |
| S1-PLC-04 | S1.3-03 |
| S1-PLC-05 | S1.3-03, S1.4-01 |
| S1-PLC-06 | S1.3-04 |
| S1-PLC-07 | S1.3-04 |
| S1-PLC-08 | S1.3-07 |
| S1-PLC-09 | S1.3-05 |
| S1-PLC-10 | S1.3-07 |
| S1-PLC-11 | S1.3-08 |
| S1-PLC-12 | S1.1-02 |
| S1-PLC-13 | S1.1-06, S1.3-03 |
| S1-PLC-14 | S1.1-06 |
| S1-PLC-15 | S1.1-06, S1.3-07 |
| S1-PLC-16 | S1.3-07 |
| S1-PLC-17 | S1.3-05, S1.3-08, S1.4-09 |
| S1-PLC-18 | S1.1-02, S1.1-06, S1.3-04 |
| S1-PLC-19 | S1.3-12, S2.0-05 |
| S1-RTE-01 | S1.0-08 |
| S1-RTE-02 | S1.1-01, S4.1-01 |
| S1-RTE-03 | S1.1-03 |
| S1-RTE-04 | S1.1-03 |
| S1-RTE-05 | S1.1-04 |
| S1-RTE-06 | S1.1-05 |
| S1-RTE-07 | S1.1-05 |
| S1-RTE-08 | S1.1-05 |
| S1-RTE-09 | S1.1-07 |
| S1-RTE-10 | S1.4-09 |
| S1-RTE-11 | S1.2-01 |
| S1-RTE-12 | S1.2-02 |
| S1-RTE-13 | S1.1-09 |
| S1-RTE-14 | S1.1-09, S1.2-01, S1.4-09 |
| S1-RTE-15 | S1.2-02 |
| S1-RTE-16 | S1.2-04 |
| S1-RTE-17 | S1.2-05 |
| S2-01 | S1.10-01 |
| S2-02 | S1.10-01 |
| S2-03 | S1.10-04 |
| S2-04 | S1.10-04 |
| S2-05 | S2.2-01 |
| S2-06 | S2.2-02 |
| S2-07 | S2.2-03 |
| S2-08 | S2.2-04 |
| S2-09 | S2.2-05 |
| S2-10 | S2.3-01 |
| S2-11 | S2.3-02 |
| S2-12 | S2.3-03 |
| S2-13 | S2.3-99 |
| S3-01 | S3.1-02 |
| S3-02 | S3.1-03 |
| S3-03 | S3.1-04 |
| S3-04 | S3.2-01 |
| S3-05 | S3.1-05 |
| S3-06 | S3.2-02 |
| S3-07 | S3.2-03 |
| S3-08 | S3.2-04 |
| S3-09 | S3.2-05 |
| S3-10 | S3.2-99 |
| S4-01 | S4.2-02 |
| S4-02 | S4.2-03 |
| S4-03 | S4.2-04 |
| S5-01 | S5.1-01 |
| S5-02 | S5.1-02 |
| S5-03 | S5.1-03 |
<!-- prettier-ignore-end -->
<!-- /generated -->

A package that appears in several steps was divided, because the chain asks for its parts at different moments:

- **S1-PLC-03, S1-PLC-13, S1-PLC-15, S1-PLC-18** — the fixed town is first a seed written straight into the base (S1.1), then gathered and matched from the doubles of the Sources like any city (S1.3). Change records for a moved boundary, names by the rank of Sources and the Curator's operations join in S1.3; the theme scores of a model join with the Dossier (S1.4).
- **S1-RTE-14, S1-RTE-11, S1-RTE-13, S1-ACC-01, S1-ACC-02** — the Wish waits for the language-model port (S1.4); saving an option waits for Route versions (S1.2); a package that was server and client at once is cut into a lane for each.
- **S1-KNW-07, S1-KNW-12, S1-KNW-16, S1-KNW-21, S1-KNW-22, S1-CUR-08** — text first, voice next: synthesis, back-transcription, Narration references, the chosen voice and listening join in S1.5.
- **S1-CUR-07** — the verification queue is ordered by open Corrections once Corrections exist (`S2.0-14`).
- **S1-OPS-06** — the result of the first rehearsal of a restore is shown where the operations view is built (`S2.0-17`).
- **S1-CUR-14** — SC-5 through the console stays in S1 (`S1.9-02`); SC-6 went with the Corrections to `S2.0-14` on 13 December 2026.
- **S1-FBK-01, F-09, S1-ACC-04 … S1-ACC-11, S1-FBK-03 … S1-FBK-05, S1-OPS-07, S1-OUT-22** — divided into lanes of one step, by the part of the repository each task changes.
- **S1-ACC-10** — moved whole from the accounts to the first screens.
- **C-07** — the size of a Route Pack is measured where the Pack first exists (S1.6); the rest waits for the cloud (S2.0).
- **S1-PLC-19** — the country is gathered and the first city published in the local environment (S1.3); what was made there is moved to the cloud, not made again (S2.0).
- **S1-OUT-22** — moved whole to the cloud increment, because a phone in the street cannot reach the developer's machine; moved back to S1 (`S1.7-05`) on 5 December 2026, because the walk needs no server once the Route Pack is on the phone; moved with the imitation of the cloud to the start of S2 (`S2.0-12`) on 13 December 2026.
- **S1-GATE-01** — its scenario tests, its table of acceptance criteria and the record of the stage are a build step; the gate after it judges them.
- **S1-RTE-17** — moved whole: the yardsticks need a real city, not the cloud.

What the owner's decision of 30 November 2026 moved to stage S4, and where it waits:

- **S1-OUT-17**, whole, and from **S1-OUT-04** rule T5 and the detection of straying → S4.1-02.
- From **S1-RTE-02** the cut of the graph around a Route; from **S1-OUT-02** the map from a local file and the layer for the way back; from **S1-OUT-11**, **S1-OUT-12** and **S1-OUT-16** the map and the graph cut in the Route Pack and the position snapped to it; from **S1-OUT-07** and **C-01** the device-check condition "the map renders from a local file with no network"; from **C-07** the size of a Route Pack with the map → S4.1-01.
- From **S1-OUT-18**, **S1-OUT-22** and **S1-GATE-01** airplane mode and scenario SC-4 → S4.1-03.
