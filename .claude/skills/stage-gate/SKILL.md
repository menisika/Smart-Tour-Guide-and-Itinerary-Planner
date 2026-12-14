---
name: stage-gate
description: Closes a stage of docs/WORK-PLAN.md at its one gate ("Closing stage S1") — every build step of the stage settled, the record of specification §7.4 checked, one front review of every screen the stage built or changed (the ui-review skill) with its confirmed findings corrected in the gate's pull request, the outcome written into the gate. Also runs a gate that an increment inside S2–S5 still has. No critic. Use when the next ready step of the plan is a gate (numbered 99), or when asked to close a stage («ворота», «закрой этап»).
---

# Close a stage

Since the owner's decision of 14 December 2026 a stage has one gate, the last step of its last increment (`S1.9-99`, "Closing stage S1"); an increment has no gate of its own. The gate checks that the stage is complete, has every screen the stage built reviewed once, checks the record of §7.4, and closes the stage. Until it is `done`, `pnpm lint` refuses any work in the next stage. Like a step, it asks the owner nothing and waits for nobody: the owner's checks never block it (the owner's rule of 14 December 2026; `run-step`, part 3).

The gate is the last step of its batch (`run-step`): it is claimed, committed and closed on the batch's branch, and its pull request is the batch's. A gate run alone is a batch of one, on the branch `docs/<increment in lower case>-gate`.

**A gate inside a stage.** The increments of S2–S5 were planned before that decision, each with a gate, and keep them until a session drops one (the plan's "How a stage is closed"). Such a gate is run by this same procedure over its own increment: part 1 without the record of §7.4, and part 2 over the screens built since the gate before it.

## 1. Check that the stage is complete

On the batch's branch, with every other step of the batch closed: every `build` step of the stage is `done` or `dropped` (`pnpm lint:plan`, the status board). An open `check` does not hold the gate.

Claim the gate: in its first commit set it to `in progress` and run `pnpm plan:update`. The gate's tasks in the plan are this procedure: tick each as it is done.

The gate that closes a stage waits for every build step of its stage and for nothing else. It also:

- checks that the record §7.4 of the specification asks for, which a step of its stage builds, exists and is true of what was built: the scenarios and how each passed, the thresholds measured, the known limitations;
- writes each `check` of the stage still open into that record's known limitations, as `pending the owner's check: <step ID> — <what it measures>`. The owner does it when he can; a verdict that changes anything becomes a new step.

Done when no build step of the stage — of the increment, at a gate inside a stage — is open.

## 2. Review the screens

The front review covers every screen and state the stage built or changed that no gate before it has reviewed: in S1, every screen of S1.3 to S1.10, the screens built since 14 December 2026, when the front review began (the screens up to S1.2 had their gates' critics); at a gate inside a stage, the screens built since the gate before it. The gate's "The front review looks at" lists them. Check the list against the merged pull requests of the stage's steps and what their commits changed under `apps/mobile/src`, `apps/console/src` and the screens' texts in `packages/i18n`, and add what it misses; leave out what a step dropped.

- **The stage built screens** — run the `ui-review` skill once over all of them. It is served from a compose project of the session's own, never the owner's. Its confirmed findings are corrected on the batch's branch, in its pull request, as `ui-review`, part 4 says.
- **It built none** — nothing is reviewed.

Done when the `ui-review` skill is done, or no screen was built or changed.

## 3. Close

Write the gate's field, one of:

```
- **Review:** Front review: <first> → <last> / 10, <n> findings — <c> corrected, <a> answered — docs/reviews/<increment>.md
- **Review:** No screens were built — nothing to review
```

The record is named after the gate's increment: `docs/reviews/S1.9.md` for stage S1. `pnpm lint` refuses a closed gate whose field is empty, or that neither names `docs/reviews/<increment>.md` nor says no screens were built. Set the gate to `done`, tick its tasks, run `pnpm plan:update`, and close the batch as `run-step`, part 8 says — under "Screens" in the pull request, the front review's score and each finding with what became of it.

Tell the owner, in Russian, as information: the stage is closed, what its front review scored and corrected, and what only they can do — each check of the stage still pending among it. The first step of the next stage is next.
