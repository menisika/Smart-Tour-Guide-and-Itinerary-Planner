---
name: run-step
description: Runs a batch of steps of docs/WORK-PLAN.md — several steps in their order on one branch and one pull request — from picking the first to the merged pull request. For each step in turn the session decides every open point itself by the best option, one step-worker builds the whole step right the first time, and the session checks, commits, closes it and pushes; the pull request opens as a draft at the first claim and is merged when the batch's last step is closed. No questions to the owner, no critic, no reviewer. Use when asked to take, do or continue a step or "the next step" of the plan, or to go on with the plan («следующий шаг», «продолжай по плану», «возьми шаг»).
---

# Run a batch of steps

A step is one task: one outcome, built by one `step-worker` and closed in the plan on its own. Steps reach `main` in **batches** (the owner's decision of 14 December 2026): one branch and one pull request hold several steps in their order, so that the rest of S1 is three pull requests — the plan names them, in "How to work a step". Inside a batch nothing about a step changes: it is still picked, read, decided, claimed, built, checked and closed on its own, its commits carrying `Refs: <its ID>`; only the branch and the pull request are shared, and the branch is pushed after each step so that the checks run early.

A step says in full what is to be done — its Outcome, its tasks, its "Done when"; how to build it, its division into parts and its file paths included, is the call of the one `step-worker` that builds it, within the project's conventions. You are its session, and **the session only orchestrates**: it builds nothing itself. It picks, reads, decides, briefs, checks what comes back, commits, pushes, opens and merges the batch's pull request, and reports. Git and pull-request rules are in `CONTRIBUTING.md`; the plan's own rules are at the top of `docs/WORK-PLAN.md`.

**The owner is not asked** (the owner's rule of 14 December 2026): not before a step, not during it. The session decides and never waits. What only the owner can do — a walk with a phone, a listening, a reading, money, an account — is handed over in the report and holds nothing back.

What the session does by hand is only what no agent can do for it: the decisions, the commits and the pull request, and the plan's bookkeeping (status, ticks, a step's text corrected where the worker departed from it, the logs, `pnpm plan:update`).

## 1. Pick

**The first step of a batch.** Update `main`, run `pnpm lint:plan`, and take the first step of the status board that is `todo`, whose dependencies are all `done` or `dropped`, and that no open gate of an earlier increment holds back. When the owner named a step, take that one and check the same conditions. Its batch is the batch of the plan's "How to work a step" that holds it; a step that no batch names is a batch with the ready steps that follow it on the board and serve one outcome with it — at most one stage-closing gate, and the gate last — or a batch of one step when that is all that is ready.

**The next step of a batch.** When a step of the batch closes (part 7), take the next step of the batch on the same branch, by the same test: `todo`, its dependencies `done` or `dropped` on the branch. A step of kind `gate` is run with the `stage-gate` skill instead, on the batch's branch, as the batch's last step.

A `check` is the owner's and is never picked or waited for. A build step held back only by an open `check` is ready: move the owner's verdict into an "Owner only" line of that step, remove the dependency, and record it in the change log.

Done when you can name the step and its batch, and say why the step is ready.

## 2. Read

The session does not read the step for its worker, and sends no researcher or reader ahead of it: the `step-worker` reads the step, every requirement and decision record it names, the glossary terms it uses and the code it will touch (the owner's decision of 14 December 2026). The session reads the step's Outcome and "Done when" — enough to brief the worker and to check what comes back.

Done when you can say what the step delivers.

## 3. Decide

Where the documents are silent, or a better way than the step's exists, the best option is taken — the one that improves the product, makes it more interesting or makes it faster. The worker takes it while it builds and reports it under "Decided"; the brief carries only what the session already knows — a decision of the owner, the result of an earlier step, a choice the batch needs to keep consistent. When the worker returns, the session reads each decision it reports and keeps it or sends it back. Each goes under "Decided" in the batch's pull request, under the step's ID, in one line with its reason. Whoever decides, these rules hold:

- **The specification, a decision record or the glossary** is amended in the pull request that carries the step, in the step's own commits, when the step needs it — never to make a step lighter than its Outcome. The change is written where each document keeps its history: a row of the specification's decision log (Appendix A), for a change to the glossary too, and an **Amended** row at the head of a decision record. Each is marked `amended on <date> by the session under the owner's rule of 14 December 2026`.
- **Money, accounts and cloud resources: never.** Take the free path behind the same port, and name the paid alternative, with its price, under "Left for the owner".
- **Real runs that need keys** run when free-tier keys are present in `apps/api/.env`. Otherwise the step closes on the recorded doubles (`docs/development.md`, "Recorded responses"), and the real run becomes an "Owner only" line of the step.
- **An improvement inside the step's Outcome** goes into the brief and the improvement log. An idea beyond it is not built in this step: add it to the plan as a step where it belongs, with a row in the change log, or write it into "Proposals for the owner" when it is not worth a step now.

Done when the brief holds what the session already knew, and every decision the worker reported has been kept or sent back.

## 4. Claim

**The first claim of a batch** creates its branch in the session's worktree (create one when the session has none): `<type>/<first step>-to-<last step>-<slug>`, the step IDs in lower case — for example `feat/s1.8-01-to-s1.10-04-accounts-and-the-party` —, or `<type>/<step>-<slug>` for a batch of one step (`feat/s1.2-03-editing-screens`). The type is that of most of the batch's work. In the first commit set the step's status to `in progress` and run `pnpm plan:update`; push the branch and open the pull request **as a draft**, its title a commit header for the whole batch, its body the template with every step of the batch listed under "Steps", so that the four checks run from the first push.

**Every later claim** is a commit on the same branch that sets the next step to `in progress` and runs `pnpm plan:update`.

## 5. Build

Dispatch one `step-worker` with a **step brief**:

```
Step <ID> · <title> of docs/WORK-PLAN.md, the whole step.
Working tree: <absolute path>, branch <name> at <sha>.
Decided: <what the session already knows or decided for the step, one line each — or "nothing: decide by the best option and report it">.
<For a screen: follow the build-screen skill.>
Environment:
- docker --context default.
- A compose project of your own, -p promenade-<short name>, with its own ports
  (the PROMENADE_*_PORT variables of docs/development.md), and PROMENADE_API
  set to its API for the web walks and the smoke test.
- Never the owner's project promenade or its volumes.
```

Give it facts, not your design: it reads the step itself and decides how to build it.

**A second worker** only when the step has two halves that are truly independent — neither needs the other's code to be built and proven — that touch different files, and when running them side by side clearly saves time. Send both briefs in one message, each with the environment block, a project name of its own, and:

```
Your half: <name> — <what it delivers>, in <files>.
The other half, built now by another worker: <name> — <files>.
```

When both are back, send the wiring and the remaining lines of "Done when" to one of the two.

## 6. Check and commit

When the worker returns:

- compare `git status --porcelain` with its "Changes": a file it does not account for goes back to it;
- send back to the same worker (by its agent ID, so that it keeps its context) a task unbuilt without a reason you accept, or a line of "Done when" without its proof;
- decide each "Needs from the session" as part 3 does, and send the decision back;
- read each amendment to the specification, a decision record or the glossary: the step needed it, and it is marked;
- run `pnpm lint`, `pnpm test`, and the tests of the packages the step touched — for the API, the integration test files the step added or changed; the full `pnpm test:integration` and the smoke test run once per batch, before it is marked ready (part 8); for a screen, look at the pictures it kept;
- commit its work as its "Changes" group it — one logical change per commit, with the scope of its part of the repository and `Refs: <step ID>` of this step, never of the batch;
- correct the step's text where a departure from its division or paths stands, and tick each task; reword a task the worker found unnecessary to say so.

A line of "Done when" that needs money, an account or the owner's hands becomes an "Owner only" line, and the step closes on what can be proven without it. A line that cannot hold for another reason is rewritten in the plan when another line proves the same Outcome (change log); otherwise set the step to `blocked`, say why in the pull request and in the report, and go on with the next step of the batch that does not wait for it. The blocked step, and every step of the batch that waits for it, go into a later batch.

Done when every line of "Done when" holds with its proof, every task is ticked, the checks pass, and, for a step with screens, the worker reported the self-check of the `build-screen` skill passed and you looked at its pictures.

The four checks run on every push, and the next step does not wait for them: a failure they report goes back to the worker of its step while the next step goes on. Start the next step's worker as soon as this step is committed, and wait on nothing the next action does not need — no watcher, no timer.

## 7. Close the step

Set the status to `done`, add what was made better to the improvement log, run `pnpm plan:update`, commit, and push the branch: the checks run on every push. The next step does not wait for them; a failure they find is sent to the worker of the step it belongs to, by its agent ID, as soon as it is seen, and corrected before the batch is merged. Tick every task: a closed step with an open task is refused. A build step carries no "Review" and no "Asked" field.

Fill the step's part of the pull request's body (`.github/pull_request_template.md`): its line under "Steps", ticked, with what now works; the proofs of its "Done when" under "How it was checked"; what the session decided for it, the documents it amended and its improvements under "Decided"; the self-check of `build-screen` under "Screens"; its "Owner only" lines and paid alternatives under "Left for the owner" — each under the step's ID.

Then take the next step of the batch (part 1). When there is none, close the batch.

## 8. Close the batch

When the batch's last step is closed: bring `main` into the branch if it moved, run `pnpm plan:update`, `pnpm lint`, `pnpm test`, the full `pnpm test:integration` and the smoke test, push, mark the pull request ready, and merge it by squash when the four checks pass (`CLAUDE.md`, "Pushing"), with a `Refs:` line naming every step of the batch as the squash commit's description.

Tell the owner, in Russian, as information and never as a question, for each step of the batch: what now works and how to see it, what was decided and amended, what was made better, and what only they can do. When the batch held the last build step of a stage, the gate that closes it is next — it ends the batch when the plan names it there.
