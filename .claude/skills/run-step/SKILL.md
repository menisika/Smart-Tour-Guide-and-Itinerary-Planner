---
name: run-step
description: Runs one step of docs/WORK-PLAN.md from picking it to the merged pull request — questions to the owner, contract first, lanes built by parallel agents, integration, independent review. Use when asked to take, do or continue a step or "the next step" of the plan, or to go on with the plan («следующий шаг», «продолжай по плану», «возьми шаг»).
---

# Run a step

A step is one outcome, one branch, one pull request. You are its session, and **the session only orchestrates**: it builds nothing itself, not even in a step of one lane or none. Every piece of work — the contract, each lane, the integration, the corrections after the review — is a brief to a `lane-worker` (or another subagent). The session's own work is to pick, read, ask the owner, write the briefs, dispatch, check what comes back, commit, open and merge the pull request, and report. Git and pull-request rules are in `CONTRIBUTING.md`; the plan's own rules are at the top of `docs/WORK-PLAN.md`.

What the session does by hand is only what no agent can do for it: the questions to the owner, the commits and the pull request, and the plan's own bookkeeping (status, ticks, the log fields, `pnpm plan:update`).

## 1. Pick

Update `main`, run `pnpm lint:plan`, and take the first step of the status board that is `todo`, whose dependencies are all `done` or `dropped`, in the earliest increment whose earlier gates are closed. When the owner named a step, take that one and check the same conditions. A step of kind `gate` is run with the `stage-gate` skill instead.

When the step is the first of its increment, prune the increment before you take it. Read all its steps against what the earlier increments really built and what the owner has decided since, and cut the plan to what is still worth doing: drop a step that no longer fits, merge steps that are one outcome, reorder where a dependency was wrong. Make the change in a pull request of the plan alone, recorded in its change log, and merge it first. A change that loses a requirement, or that touches the specification, a decision record or the glossary, goes to the owner before it is made.

Done when you can name the step and say why it is ready — and, for the first step of an increment, the increment is pruned or you can say why it needed nothing.

## 2. Read

The step with its lanes; every requirement it names in `docs/PRODUCT-SPEC.md` with the rules, edge cases and acceptance criteria of its area; every point of every decision record it names; the glossary terms it uses; the code it will touch. For a screen, its image under `design/approved/` and `docs/ui-rules.md`.

Done when you could explain to the owner what the step delivers and what it leaves out.

## 3. Ask and propose

Before any code, put to the owner in one message (in Russian):

- every question the documents leave open, each with your recommended answer;
- every improvement you see that needs a decision — it changes a requirement, a decision record or a glossary term, costs money, creates an account, adds a dependency or moves a line of "Done when".

Then start; you wait only for an answer the step cannot be built without. Improvements that need no decision you simply make, and record in the improvement log. Ideas that can wait go to "Proposals for the owner" in the plan.

Write into the step's field what was asked and what the owner answered — `- **Asked:** whether a Custom Place may be a start: yes` — or that nothing needed asking and why. `pnpm lint` refuses a closed step whose field is empty, and the pull request repeats it under "Asked and proposed".

Done when every open point is asked, decided by a document, or written down as a proposal, and the "Asked" field says so.

## 4. Claim

In the session's worktree (create one when the session has none), create the branch `<type>/<step id in lower case>-<slug>` (for example `feat/s1.2-03-editing-screens`). In the first commit set the step's status to `in progress` and run `pnpm plan:update`.

## 5. Contract first

Dispatch one `lane-worker` with a **contract brief** (format below) to build what the step's "Contract first" names, and anything else two lanes would both touch: types and schemas in `packages/contracts`, the shape of an endpoint, texts in `packages/i18n`, a migration, a shared fixture, a new dependency. Then check what came back (part 7's checks) and commit it. Lanes start from this commit.

Done when the contract is committed and each lane can be built without waiting for another lane's code.

## 6. Lanes

Dispatch one `lane-worker` per lane, all in one message so that they run at the same time; at most four. A step with one lane gets one agent; a step with no lanes gets its work as an integration brief (part 8). The session builds no lane.

Every brief starts with the same facts and then names its kind of task:

```
Step <ID> · <title> of docs/WORK-PLAN.md, <task kind>.
Working tree: <absolute path>. The contract is committed at <sha>.
Other agents running now: <kind · title — what they own>.
<Anything the owner answered in step 3 that concerns this task.>
```

- Lane: `lane "<kind · title>"`. The agent reads the rest from the plan.
- Contract: `contract task`, then the lines of the step's "Contract first" and the files they live in.
- Integration: `integration task`, then the lines of the step's "Integration" and "Done when", the files to touch (the lanes' outputs the session accepted) and the proofs to keep.
- Correction: `correction task`, then the confirmed findings, each with how it was reproduced, and the files to touch.

Give it facts, not your design. A lane that draws or changes a screen follows the `build-screen` skill; say so in the brief.

## 7. Collect

For each agent that returns, check it yourself:

- compare `git status --porcelain` with the brief's files (a lane's "Owns"): a file outside them is either handed to an integration task or sent back;
- turn each "Needs from the session" into an integration task (part 8) — the session makes no change itself;
- run the checks that cover its files; for a screen, look at the pictures it kept;
- commit its work — one logical change per commit, with the scope of its part of the repository and `Refs: <step ID>`;
- send a task back to the same agent, with what is missing, when a task is unbuilt without a reason you accept.

Done when every task of every lane is built or its blocker is in front of the owner.

## 8. Integrate

Dispatch an **integration brief** to a `lane-worker`: what the step's "Integration" says, the wiring of the lanes, the "Needs from the session" of every lane, and every line of the step's "Done when", each to hold with its proof kept — the name of the test, or the command and the end of its output. Then check what came back: run `pnpm lint`, `pnpm test`, and `pnpm test:integration` and the smoke test when the step touches the API, the database or the image; commit; and tick each task in the plan (the plan's bookkeeping is the session's).

A line that cannot be made to hold stops the step: set its status to `blocked`, say why in the pull request, tell the owner.

## 9. Review

Dispatch the `step-reviewer` agent with this brief and nothing more:

```
Review step <ID> of docs/WORK-PLAN.md.
Working tree: <absolute path>. Range: <merge-base with main>..HEAD.
```

Check every finding yourself before acting on it — run it, read the line. Dispatch the confirmed ones, `blocking` first, as a **correction brief** to a `lane-worker`, then check what came back and re-run the checks. A finding you do not accept gets one written sentence of why. Dispatch the reviewer again only when a `blocking` finding led to a change larger than its own fix.

Write the result into the step's field with the number of the pull request, which `pnpm lint` asks for — open the pull request first if it has none yet:
`- **Review:** 7 findings — 5 corrected, 2 answered — #24`.

Done when no confirmed `blocking` finding is open and, for a step with screens, each screen's worker reported the self-check of the `build-screen` skill passed, and you looked at its pictures.

## 10. Close

Set the status to `done`, add what you made better to the improvement log and what you propose to "Proposals for the owner", run `pnpm plan:update`. Tick every task: a closed step with an open task is refused. Open the pull request with the template: the proofs of "Done when" under "How it was checked", what was asked and proposed, the review's findings and what became of each, and what is left for the owner. Merge by squash when the checks pass.

Tell the owner, in Russian: what now works and how to see it, what the review found, what the self-check of the screens left, what you made better, what you propose, and what only they can do. When the step was the last build step of its increment, say that its gate is next.
