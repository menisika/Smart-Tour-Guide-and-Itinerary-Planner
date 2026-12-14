---
name: run-step
description: Runs one step of docs/WORK-PLAN.md from picking it to the merged pull request — the session decides every open point itself by the best option, one step-worker builds the whole step right the first time, the session checks, commits, merges and reports. No questions to the owner, no critic, no reviewer. Use when asked to take, do or continue a step or "the next step" of the plan, or to go on with the plan («следующий шаг», «продолжай по плану», «возьми шаг»).
---

# Run a step

A step is one task: one outcome, one branch, one pull request. It says in full what is to be done — its Outcome, its tasks, its "Done when"; how to build it, its division into parts and its file paths included, is the call of the one `step-worker` that builds it, within the project's conventions. You are its session, and **the session only orchestrates**: it builds nothing itself. It picks, reads, decides, briefs, checks what comes back, commits, opens and merges the pull request, and reports. Git and pull-request rules are in `CONTRIBUTING.md`; the plan's own rules are at the top of `docs/WORK-PLAN.md`.

**The owner is not asked** (the owner's rule of 14 December 2026): not before a step, not during it. The session decides and never waits. What only the owner can do — a walk with a phone, a listening, a reading, money, an account — is handed over in the report and holds nothing back.

What the session does by hand is only what no agent can do for it: the decisions, the commits and the pull request, and the plan's bookkeeping (status, ticks, a step's text corrected where the worker departed from it, the logs, `pnpm plan:update`).

## 1. Pick

Update `main`, run `pnpm lint:plan`, and take the first step of the status board that is `todo`, whose dependencies are all `done` or `dropped`, in the earliest increment whose earlier gates are closed. When the owner named a step, take that one and check the same conditions. A step of kind `gate` is run with the `stage-gate` skill instead.

A `check` is the owner's and is never picked or waited for. A build step held back only by an open `check` is ready: move the owner's verdict into an "Owner only" line of that step, remove the dependency, and record it in the change log.

Done when you can name the step and say why it is ready.

## 2. Read

The step; every requirement it names in `docs/PRODUCT-SPEC.md` with the rules, edge cases and acceptance criteria of its area; every point of every decision record it names; the glossary terms it uses; the code it will touch. For a screen, its image under `design/approved/` and `docs/ui-rules.md`.

Done when you could say what the step delivers and what it leaves out.

## 3. Decide

Where the documents are silent, or a better way than the step's exists, choose the best option — the one that improves the product, makes it more interesting or makes it faster — and put it in the brief. Each decision goes under "Decided" in the pull request, in one line with its reason.

- **The specification, a decision record or the glossary** is amended in the step's own pull request when the step needs it — never to make a step lighter than its Outcome. The change is written where each document keeps its history: a row of the specification's decision log (Appendix A), for a change to the glossary too, and an **Amended** row at the head of a decision record. Each is marked `amended on <date> by the session under the owner's rule of 14 December 2026`.
- **Money, accounts and cloud resources: never.** Take the free path behind the same port, and name the paid alternative, with its price, under "Left for the owner".
- **Real runs that need keys** run when free-tier keys are present in `apps/api/.env`. Otherwise the step closes on the recorded doubles (`docs/development.md`, "Recorded responses"), and the real run becomes an "Owner only" line of the step.
- **An improvement inside the step's Outcome** goes into the brief and the improvement log. An idea beyond it is not built in this step: add it to the plan as a step where it belongs, with a row in the change log, or write it into "Proposals for the owner" when it is not worth a step now.

Done when every open point of the step is decided and in the brief.

## 4. Claim

In the session's worktree (create one when the session has none), create the branch `<type>/<step id in lower case>-<slug>` (for example `feat/s1.2-03-editing-screens`). In the first commit set the step's status to `in progress` and run `pnpm plan:update`.

## 5. Build

Dispatch one `step-worker` with a **step brief**:

```
Step <ID> · <title> of docs/WORK-PLAN.md, the whole step.
Working tree: <absolute path>, branch <name> at <sha>.
Decided: <what part 3 decided for the step, one line each>.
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
- run `pnpm lint`, `pnpm test`, and `pnpm test:integration` and the smoke test when the step touches the API, the database or the image; for a screen, look at the pictures it kept;
- commit its work as its "Changes" group it — one logical change per commit, with the scope of its part of the repository and `Refs: <step ID>`;
- correct the step's text where a departure from its division or paths stands, and tick each task; reword a task the worker found unnecessary to say so.

A line of "Done when" that needs money, an account or the owner's hands becomes an "Owner only" line, and the step closes on what can be proven without it. A line that cannot hold for another reason is rewritten in the plan when another line proves the same Outcome (change log); otherwise set the step to `blocked`, say why in the pull request and in the report, and go on with the next ready step.

Done when every line of "Done when" holds with its proof, every task is ticked, the checks pass, and, for a step with screens, the worker reported the self-check of the `build-screen` skill passed and you looked at its pictures.

## 7. Close

Set the status to `done`, add what was made better to the improvement log, run `pnpm plan:update`. Tick every task: a closed step with an open task is refused. A build step carries no "Review" and no "Asked" field.

Open the pull request with the template: the proofs of "Done when" under "How it was checked"; what the session decided, the documents it amended and the improvements under "Decided"; the self-check of `build-screen` under "Screens"; the "Owner only" lines and the paid alternatives under "Left for the owner". Merge by squash when the checks pass (`CLAUDE.md`, "Pushing").

Tell the owner, in Russian, as information and never as a question: what now works and how to see it, what was decided and amended, what was made better, and what only they can do. When the step was the last build step of its increment, its gate is next.
