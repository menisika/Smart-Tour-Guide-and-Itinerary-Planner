---
name: run-step
description: Runs one step of docs/WORK-PLAN.md from picking it to the merged pull request — questions to the owner, contract first, lanes built by parallel agents, integration, independent review. Use when asked to take, do or continue a step or "the next step" of the plan, or to go on with the plan («следующий шаг», «продолжай по плану», «возьми шаг»).
---

# Run a step

A step is one outcome, one branch, one pull request. You are its session: you fix what the lanes share, dispatch the lanes, integrate them, have the result reviewed and carry it to `main`. Git and pull-request rules are in `CONTRIBUTING.md`; the plan's own rules are at the top of `docs/WORK-PLAN.md`.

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

Build and commit what the step's "Contract first" names, and anything else two lanes would both touch: types and schemas in `packages/contracts`, the shape of an endpoint, texts in `packages/i18n`, a migration, a shared fixture, a new dependency. Lanes start from this commit.

Done when each lane can be built without waiting for another lane's code.

## 6. Lanes

Dispatch one `lane-worker` agent per lane, all in one message so that they run at the same time; at most four. A step with one lane or none you build yourself, by the same rules a lane-worker follows.

The brief of a lane, in full:

```
Step <ID> · <title> of docs/WORK-PLAN.md, lane "<kind> · <title>".
Working tree: <absolute path>. The contract is committed at <sha>.
Other lanes running now: <kind · title — what they own>.
<Anything the owner answered in step 3 that concerns this lane.>
```

The agent reads the rest from the plan. Give it facts, not your design.

## 7. Collect

For each lane that returns:

- compare `git status --porcelain` with the lane's "Owns"; a file outside it is either moved into your integration work or sent back;
- make the changes it listed under "Needs from the session";
- commit its work — one logical change per commit, with the scope of its part of the repository and `Refs: <step ID>`;
- send a lane back to the same agent, with what is missing, when a task is unbuilt without a reason you accept.

Done when every task of every lane is built or its blocker is in front of the owner.

## 8. Integrate

Do what the step's "Integration" says, wire the lanes together, and tick each task in the plan. Then make every line of the step's "Done when" hold and keep the proof of each: the name of the test, or the command and the end of its output. Run `pnpm lint`, `pnpm test`, and `pnpm test:integration` and the smoke test when the step touches the API, the database or the image.

A line that cannot be made to hold stops the step: set its status to `blocked`, say why in the pull request, tell the owner.

## 9. Review

Dispatch the `step-reviewer` agent with this brief and nothing more:

```
Review step <ID> of docs/WORK-PLAN.md.
Working tree: <absolute path>. Range: <merge-base with main>..HEAD.
```

Check every finding yourself before acting on it — run it, read the line. Correct the confirmed ones, `blocking` first, and re-run the checks. A finding you do not accept gets one written sentence of why. Dispatch the reviewer again only when a `blocking` finding led to a change larger than its own fix.

Write the result into the step's field with the number of the pull request, which `pnpm lint` asks for — open the pull request first if it has none yet:
`- **Review:** 7 findings — 5 corrected, 2 answered — #24`.

When the step adds or changes a screen, run the `ui-review` skill as well, once the step reviewer's corrections are in: the step closes with its screens at 8 of 10 or more, and its score goes under "Review" in the pull request.

Done when no confirmed `blocking` finding is open and, for a step with screens, the last UI review scored 8 or more.

## 10. Close

Set the status to `done`, add what you made better to the improvement log and what you propose to "Proposals for the owner", run `pnpm plan:update`. Tick every task: a closed step with an open task is refused. Open the pull request with the template: the proofs of "Done when" under "How it was checked", what was asked and proposed, the review's findings and what became of each, and what is left for the owner. Merge by squash when the checks pass.

Tell the owner, in Russian: what now works and how to see it, what the review found and the screens' score, what you made better, what you propose, and what only they can do. When the step was the last build step of its increment, say that its gate is next.
