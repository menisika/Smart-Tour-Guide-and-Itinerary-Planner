---
name: stage-gate
description: Closes an increment of docs/WORK-PLAN.md at its gate — an independent critic uses what was built, every finding is verified and dealt with, the report is written to docs/reviews. Use when the next ready step of the plan is a gate (numbered 99), or when asked for the critic, a critique or a review of an increment or a stage («критик», «ворота этапа», «закрой этап»).
---

# Close an increment at its gate

The gate is the last step of an increment (`S1.2-99`). Until it is `done`, `pnpm lint` refuses any work in the next increment. Its purpose is that somebody who did not build the increment uses it before more is built on top.

## 1. Check that the gate is ready

On an updated `main`: every `build` step of the increment is `done` or `dropped` (`pnpm lint:plan`, the status board). An open `check` step does not hold the gate, unless the gate closes a stage (`Closing stage S1`): then every step of the stage is settled first. The system starts by the documented commands.

Create the branch `docs/<increment in lower case>-gate` and set the gate to `in progress`.

## 2. Send the critic

Dispatch the `stage-critic` agent with this brief and nothing more:

```
You are the critic at the gate of increment <ID> of docs/WORK-PLAN.md.
Working tree: <absolute path>, on main at <sha>.
```

Say nothing of how the increment was built, what was hard, or what you expect it to find: a critic handed a conclusion returns it.

## 3. Verify every finding

For each finding and each suspicion: reproduce it yourself. Mark it **confirmed**, **not confirmed** (with what you saw instead) or **the owner's to decide**. The critic's word alone corrects nothing and dismisses nothing.

Done when every row has one of the three marks and its evidence.

## 4. Deal with what is confirmed

- **Small and inside what the increment built** — dispatch a `step-worker` with a correction brief (the confirmed findings, how you reproduced each; for a screen, the `build-screen` skill), then check what came back and correct nothing yourself. Commit it in a pull request of its own (`fix/<increment>-gate-<slug>`, `Refs:` the gate), with a test that would have caught it, and merge it before the report. The gate's own branch holds the plan and the report only.
- **A step's worth of work** — add the step to this increment, described in full by a `step-worker` with a plan brief, in a pull request that changes the plan alone (recorded in the change log); merge it, run the step with `run-step`, and come back to the gate. The gate stays `in progress` meanwhile; rebase its branch when you return.
- **A requirement, a decision record, a glossary term, money or an account** — put it to the owner with your recommendation, and wait for the answer where the finding is `blocking`.
- **Minor, and not worth doing now** — write it into "Proposals for the owner" with the reason.

Done when no confirmed `blocking` finding is open and every other confirmed finding is corrected, planned or proposed.

## 5. Hand over the next increment

The next increment is reshaped by its own `increment-critic`, which `run-step` dispatches before its first step and which reads this report. Here, verify what the critic wrote under "The next increment" as you verified the findings, and carry it into the report. Change the plan of the next increment now only where a correction of this gate made one of its steps wrong, and record that in the change log.

## 6. Write the report

`docs/reviews/<increment>.md`, from the critic's report, with your work added — the critic's words stay as they were written:

```
# <increment> — <its title>: the gate

| | |
|---|---|
| Critic's verdict | … |
| Closed at | commit <sha>, pull request #<n> |

## Findings

| # | Severity | What the critic found | Verified | What was done |
|---|---|---|---|---|
| 1 | blocking | … | confirmed — <evidence> | corrected in <commit> / step <ID> added / proposed / the owner decided: … |

## Requirements
<the critic's table>

## The product
<the critic's text>

## The next increment
<the critic's text, with what you verified of it, and what step 5 changed, or "nothing — left to the increment critic">

## Not checked
<the critic's list, and what of it remains open>
```

For the gate that closes a stage, add the record §7.4 of the specification asks for: the scenarios and how each passed, the thresholds measured, the known limitations.

## 7. Close

Set the gate to `done` with `- **Review:** docs/reviews/<increment>.md — <n> findings, <how they ended>` and `- **Asked:** <what was put to the owner at this gate and what was answered, or that nothing needed a decision>`, tick its tasks, run `pnpm plan:update`, open the pull request and merge it when the checks pass.

Tell the owner, in Russian: the critic's verdict, what was found and corrected, what is proposed and what waits for their decision, what the critic said of the next increment, and that its first step begins with the `increment-critic`.
