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

- **Small and inside what the increment built** — correct it in a pull request of its own (`fix/<increment>-gate-<slug>`, `Refs:` the gate), with a test that would have caught it, and merge it before the report. The gate's own branch holds the plan and the report only.
- **A step's worth of work** — add the step to this increment in a pull request that changes the plan alone (record it in the change log), merge it, run the step with `run-step`, and come back to the gate. The gate stays `in progress` meanwhile; rebase its branch when you return.
- **A requirement, a decision record, a glossary term, money or an account** — put it to the owner with your recommendation, and wait for the answer where the finding is `blocking`.
- **Minor, and not worth doing now** — write it into "Proposals for the owner" with the reason.

Done when no confirmed `blocking` finding is open and every other confirmed finding is corrected, planned or proposed.

## 5. Score the screens

Once the critic has returned, run the `ui-review` skill over every screen the increment built, in every state its steps name.
Done when the last round scored every screen at 8 of 10 or more, with no cap in force.

## 6. Re-read the next increment

Read the next increment of the plan against what this one really left behind and against the critic's "The next increment". Correct its steps, lanes, dependencies and order where they no longer fit, and record each change in the plan change log. Dropping or merging a step that holds a requirement goes to the owner first. This re-reading does not replace the pruning that `run-step` makes before the first step of the increment is claimed.

## 7. Write the report

`docs/reviews/<increment>.md`, from the critic's report, with your work added — the critic's words stay as they were written:

```
# <increment> — <its title>: the gate

| | |
|---|---|
| Critic's verdict | … |
| UI review | <first> → <last> / 10 in <n> rounds (lowest screen: …) |
| Closed at | commit <sha>, pull request #<n> |

## Findings

| # | Severity | What the critic found | Verified | What was done |
|---|---|---|---|---|
| 1 | blocking | … | confirmed — <evidence> | corrected in <commit> / step <ID> added / proposed / the owner decided: … |

## Requirements
<the critic's table>

## The product
<the critic's text>

## Changes to the next increment
<what step 6 changed, or "none">

## Not checked
<the critic's list, and what of it remains open>
```

For the gate that closes a stage, add the record §7.4 of the specification asks for: the scenarios and how each passed, the thresholds measured, the known limitations.

## 8. Close

Set the gate to `done` with `- **Review:** docs/reviews/<increment>.md — <n> findings, <how they ended>` and `- **Asked:** <what was put to the owner at this gate and what was answered, or that nothing needed a decision>`, tick its tasks, run `pnpm plan:update`, open the pull request and merge it when the checks pass.

Tell the owner, in Russian: the critic's verdict, what was found and corrected, what is proposed and what waits for their decision, the screens' score, what changed in the plan of the next increment, and which step is ready now.
