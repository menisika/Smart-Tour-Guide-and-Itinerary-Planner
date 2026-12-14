---
name: stage-gate
description: Closes an increment of docs/WORK-PLAN.md at its gate — every build step settled, one front review of the screens the increment built or changed (the ui-review skill) with its confirmed findings corrected on the gate's branch, the outcome written into the gate. No critic. Use when the next ready step of the plan is a gate (numbered 99), or when asked to close an increment or a stage («ворота», «закрой инкремент», «закрой этап»).
---

# Close an increment

The gate is the last step of an increment (`S1.3-99`). Until it is `done`, `pnpm lint` refuses any work in the next increment. It checks that the increment is complete, reviews its screens once, and closes it. Like a step, it asks the owner nothing and waits for nobody: the owner's checks never block it (the owner's rule of 14 December 2026; `run-step`, part 3).

## 1. Check that the increment is complete

On an updated `main`: every `build` step of the increment is `done` or `dropped` (`pnpm lint:plan`, the status board). An open `check` does not hold the gate, nor the gate of a stage.

Create the branch `docs/<increment in lower case>-gate`; in its first commit set the gate to `in progress` and run `pnpm plan:update`. The gate's tasks in the plan are this procedure: tick each as it is done.

**The gate that closes a stage** (`Closing stage S1`) waits for every build step of its stage, as any gate does, and for nothing else. It also:

- checks that the record §7.4 of the specification asks for, which a step of its stage builds, exists and is true of what was built: the scenarios and how each passed, the thresholds measured, the known limitations;
- writes each `check` of the stage still open into that record's known limitations, as `pending the owner's check: <step ID> — <what it measures>`. The owner does it when he can; a verdict that changes anything becomes a new step.

Done when no build step of the increment — of the stage, at a stage's gate — is open.

## 2. Review the screens

Find whether the increment built or changed screens: the merged pull requests of its steps, and what their commits changed under `apps/mobile/src`, `apps/console/src` and the screens' texts in `packages/i18n`.

- **It did** — run the `ui-review` skill once, over every screen and state the increment built or changed. It is served from a compose project of the session's own, never the owner's. Its confirmed findings are corrected by one `step-worker` on the gate's own branch, in the gate's own pull request.
- **It did not** — nothing is reviewed.

Done when the `ui-review` skill is done, or no screen was built or changed.

## 3. Close

Write the gate's field, one of:

```
- **Review:** Front review: <first> → <last> / 10, <n> findings — <c> corrected, <a> answered — docs/reviews/<increment>.md
- **Review:** No screens were built — nothing to review
```

`pnpm lint` refuses a closed gate whose field is empty, or that neither names `docs/reviews/<increment>.md` nor says no screens were built. Set the gate to `done`, tick its tasks, run `pnpm plan:update`, open the pull request — under "Screens", the front review's score and each finding with what became of it — and merge it by squash when the checks pass.

Tell the owner, in Russian, as information: the increment is closed, what its front review scored and corrected, and what only they can do — at a stage's gate, each of its checks still pending. The first step of the next increment is next.
