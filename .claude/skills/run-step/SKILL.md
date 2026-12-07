---
name: run-step
description: Runs one step of docs/WORK-PLAN.md from picking it to the merged pull request — the increment critic before an increment's first step, questions to the owner, one step-worker building the whole step right the first time, an independent review every fifth build step. Use when asked to take, do or continue a step or "the next step" of the plan, or to go on with the plan («следующий шаг», «продолжай по плану», «возьми шаг»).
---

# Run a step

A step is one task: one outcome, one branch, one pull request. It says in full what is to be done — its Outcome, its tasks, its "Done when"; how to build it, its division into parts and its file paths included, is the call of the one `step-worker` that builds it, within the project's conventions. You are its session, and **the session only orchestrates**: it builds nothing itself. The session picks, reads, asks the owner, briefs, checks what comes back, commits, opens and merges the pull request, and reports. Git and pull-request rules are in `CONTRIBUTING.md`; the plan's own rules are at the top of `docs/WORK-PLAN.md`.

What the session does by hand is only what no agent can do for it: the questions to the owner, the commits and the pull request, and the plan's bookkeeping (status, ticks, the log fields, a step's text corrected where the worker departed from it, `pnpm plan:update`).

## 1. Pick

Update `main`, run `pnpm lint:plan`, and take the first step of the status board that is `todo`, whose dependencies are all `done` or `dropped`, in the earliest increment whose earlier gates are closed. When the owner named a step, take that one and check the same conditions. A step of kind `gate` is run with the `stage-gate` skill instead.

**At the first step of an increment**, before you claim it, dispatch the `increment-critic` with this brief and nothing more:

```
Critique increment <ID> of docs/WORK-PLAN.md before its first step.
Working tree: <absolute path>, on main at <sha>.
```

Verify each proposal yourself — read the step, the requirement, the code or the line of the report it rests on — and accept it, reject it in one written sentence, or take it to the owner. A proposal that loses a requirement, touches a `check` or changes the specification, a decision record or the glossary goes to the owner, in Russian with your recommendation, before it is made. Hand the accepted ones to a `step-worker` as a **plan brief**, check what comes back, and merge it in a pull request of the plan alone (`docs/<increment in lower case>-plan`), recorded in the change log. Then pick again from the reshaped increment.

Done when you can name the step and say why it is ready — and, at the first step of an increment, every proposal of its critic is merged, rejected with its reason, or in front of the owner.

## 2. Read

The step; every requirement it names in `docs/PRODUCT-SPEC.md` with the rules, edge cases and acceptance criteria of its area; every point of every decision record it names; the glossary terms it uses; the code it will touch. For a screen, its image under `design/approved/` and `docs/ui-rules.md`.

Done when you could explain to the owner what the step delivers and what it leaves out.

## 3. Ask and propose

Before any code, put to the owner in one message (in Russian):

- every question the documents leave open, each with your recommended answer;
- every improvement you see that needs a decision — it changes a requirement, a decision record or a glossary term, costs money, creates an account, adds a dependency or moves a line of "Done when".

Then start; you wait only for an answer the step cannot be built without. Improvements that need no decision go into the brief and the improvement log. Ideas that can wait go to "Proposals for the owner" in the plan.

Write into the step's field what was asked and what the owner answered — `- **Asked:** whether a Custom Place may be a start: yes` — or that nothing needed asking and why. `pnpm lint` refuses a closed step whose field is empty, and the pull request repeats it under "Asked and proposed".

Done when every open point is asked, decided by a document, or written down as a proposal, and the "Asked" field says so.

## 4. Claim

In the session's worktree (create one when the session has none), create the branch `<type>/<step id in lower case>-<slug>` (for example `feat/s1.2-03-editing-screens`). In the first commit set the step's status to `in progress` and run `pnpm plan:update`.

## 5. Build

Dispatch one `step-worker` with a **step brief**:

```
Step <ID> · <title> of docs/WORK-PLAN.md, the whole step.
Working tree: <absolute path>, branch <name> at <sha>.
<What the owner answered in part 3 that concerns the step.>
<For a screen: follow the build-screen skill.>
```

Give it facts, not your design: it reads the step itself and decides how to build it.

**A second worker** only when the step has two halves that are truly independent — neither needs the other's code to be built and proven — that touch different files, and when running them side by side clearly saves time. Send both briefs in one message, each with:

```
Your half: <name> — <what it delivers>, in <files>.
The other half, built now by another worker: <name> — <files>.
```

When both are back, send the wiring and the remaining lines of "Done when" to one of the two.

## 6. Check and commit

When the worker returns:

- compare `git status --porcelain` with its "Changes": a file it does not account for goes back to it;
- send back to the same worker (by its agent ID, so that it keeps its context) a task unbuilt without a reason you accept, or a line of "Done when" without its proof;
- put each "Needs from the session" to the owner, or send it back once decided;
- run `pnpm lint`, `pnpm test`, and `pnpm test:integration` and the smoke test when the step touches the API, the database or the image; for a screen, look at the pictures it kept;
- commit its work as its "Changes" group it — one logical change per commit, with the scope of its part of the repository and `Refs: <step ID>`;
- correct the step's text where a departure from its division or paths stands, and tick each task; reword a task the worker found unnecessary to say so.

A line of "Done when" that cannot be made to hold stops the step: set its status to `blocked`, say why in the pull request, tell the owner.

Done when every line of "Done when" holds with its proof, every task is ticked, the checks pass, and, for a step with screens, the worker reported the self-check of the `build-screen` skill passed and you looked at its pictures.

## 7. Review, every fifth build step

_The independent review lives in this part alone. Should the owner drop it, remove this part, its mentions in part 8, and the "Review" rules of `scripts/check-work-plan.mjs` for a closed step that is not a gate, with their tests._

The `step-reviewer` runs after every fifth closed build step, over everything merged since the last review. Count the build steps whose "Review" field says `covered by the next review`: this step is one more. Open the pull request first if it has none yet, for its number.

- **Not the fifth** — no review: `- **Review:** covered by the next review (<n> of 5) — #<this pull request>`. A `check` is not counted: `- **Review:** the owner's check — #<this pull request>`.
- **The fifth** — dispatch the `step-reviewer` with this brief and nothing more. The range starts at the commit on `main` that merged the pull request named in the most recently merged "Review" field that reports findings.

```
Review steps <ID>, <ID>, <ID>, <ID>, <ID> of docs/WORK-PLAN.md, and everything merged with them.
Working tree: <absolute path>. Range: <that commit>..HEAD.
```

Check every finding yourself before acting on it — run it, read the line. Send the confirmed ones, `blocking` first, as a **correction brief**: what lies in this step to its own `step-worker`; what lies in steps already merged to a new `step-worker`, on this branch when it is small, or in a fix pull request of its own (`fix/<step id>-review-<slug>`, `Refs:` this step) merged before this step closes. A finding you do not accept gets one written sentence of why. Check what comes back as in part 6. Dispatch the reviewer again only when a `blocking` finding led to a change larger than its own fix.

```
Correction after the review of steps <IDs>: the reviewer's confirmed findings.
1. [<severity>] <finding> — reproduced by <command> → <what it showed>.
```

Write the result into this step's field — `- **Review:** S1.2-01 to S1.2-06: 7 findings — 5 corrected, 2 answered — #58` — and turn each `covered by the next review` before it into `covered by the review after <this step> — #<its own pull request>`. `pnpm lint` refuses a fifth step that waits, and a field that names a review no step holds.

Done when the "Review" field is written and, for the fifth step, no confirmed `blocking` finding is open.

## 8. Close

Set the status to `done`, add what was made better to the improvement log and what is proposed to "Proposals for the owner", run `pnpm plan:update`. Tick every task: a closed step with an open task is refused. Open the pull request with the template: the proofs of "Done when" under "How it was checked", what was asked and proposed, for the fifth step the review's findings and what became of each, and what is left for the owner. Merge by squash when the checks pass.

Tell the owner, in Russian: what now works and how to see it, what the review found when one ran, what the self-check of the screens left, what was made better, what is proposed, and what only they can do. When the step was the last build step of its increment, say that its gate is next.
