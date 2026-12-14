---
name: ui-review
description: The front review of an increment of docs/WORK-PLAN.md, run once at its gate when the increment built or changed screens — an independent ui-reviewer scores them out of 10 against docs/ui-rules.md across every aspect (the tells of a machine-made look, glance, signs, interaction, accessibility at 200 % text and in the sun theme, craft, words, fit), the session reproduces each finding, one step-worker corrects the confirmed ones, and a second pass runs only under 8. Run by the stage-gate skill, or when asked for a UI review («UI-ревью», «проверь фронт», «оцени дизайн»).
---

# The front review of an increment

Screens are built to the rules by the `build-screen` skill and its self-check. Once per increment, at its gate (`stage-gate`, part 2), and only when the increment built or changed screens, an independent `ui-reviewer` looks at them for AI slop and for any bad front, so that they are made better. It did not build them and is told nothing about them but where they are.

A screen passes at **8 out of 10 or more**; the aim is **9**. The session asks the owner nothing here either (`run-step`, part 3).

## 1. Serve the screens

Serve the gate's branch where a browser reaches it, as `docs/development.md` says, from a compose project of the session's own: `docker --context default compose -p promenade-<increment, e.g. s13> up --build --wait`, with every `PROMENADE_*_PORT` moved to a free port and `PROMENADE_API` set to its API. Never the owner's project `promenade` or its volumes. Then the web export or `pnpm dev:mobile` against it; the Android emulator too when a screen differs on Android.

List every screen and every state the increment built or changed, each with how to reach it: its address, and what to do on it ("ask for 20 minutes: nothing fits").

Done when every listed state opens in a browser at the address you will give.

## 2. Send the reviewer

Dispatch the `ui-reviewer` agent with this brief and nothing more:

```
Front review of increment <ID>: its screens against docs/ui-rules.md.
Working tree: <absolute path>, at <sha>. Served at: <address>; Android emulator: <serial, or none>.
Screens:
- <name> — <address> — <how to reach each state>
Environment:
- docker --context default.
- The screens are served by the compose project promenade-<name>; PROMENADE_API=<its API>.
- Never the owner's project promenade or its volumes.
```

Say nothing of what changed, what was hard, or what you expect it to find: a reviewer handed a conclusion returns it.

## 3. Reproduce every finding

Open the screen in the state the finding names and look; read the line it cites. Mark each finding **confirmed** or **not confirmed**, with what you saw instead. A correction that changes an approved screen beyond what `docs/ui-rules.md` asks is made when it makes the screen better, and goes under "Decided"; an asset that costs money is never bought — the free one is used and the paid one named under "Left for the owner".

The score stands as given, less the deductions you showed were wrong; recompute it by the rubric in `.claude/agents/ui-reviewer.md` and write down each one you took back and why.

Done when every finding is marked, with its evidence.

## 4. Correct

Dispatch one `step-worker` with every confirmed finding — a cap's cause first, then the largest deductions, then the ones marked "to reach 9" that the screens can hold — on the gate's own branch:

```
Correction after the front review of <increment>: the confirmed findings, by the build-screen skill.
Working tree: <absolute path>, branch <the gate's branch> at <sha>.
1. [<severity>] <screen · state> — <finding> — reproduced by <what you did> → <what you saw>.
Keep: <what the reviewer listed as good>.
Environment: <the block of part 2, with a project name of the worker's own>
```

Check and commit what comes back as `run-step`, part 6 says, `Refs:` the gate.

## 5. A second pass, only under 8

When the first pass scored under 8 or left a cap in force, serve the corrected branch and dispatch a **new** `ui-reviewer` with the same brief at the new commit; reproduce and correct its findings as in parts 3 and 4. Never a third pass: what the second leaves is corrected where it is small, and otherwise recorded with its reason.

Done when the last pass scored 8 or more, or the second pass is done, and every finding of every pass is corrected or answered in a sentence.

## 6. Record

`docs/reviews/<increment>.md`, from the reviewer's reports with your work added — the reviewer's words stay as written:

```
# <increment> — <its title>: the front review

| | |
|---|---|
| Score | <first> → <last> / 10 (lowest: <screen · state>), in <1 or 2> passes |
| Machine tells | <first count> → <last count> |
| Closed at | commit <sha>, pull request #<n> |

## Screens
<the last pass's table>

## Findings
| # | Pass | Severity | Screen · state | What the reviewer found | Reproduced | What was done |

## What is good

## Not checked
```

The same score and the findings, each with what became of it, go under "Screens" in the gate's pull request, and the gate's "Review" field takes the line `stage-gate`, part 3 gives.
