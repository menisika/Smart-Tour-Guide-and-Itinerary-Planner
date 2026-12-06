---
name: ui-review
description: PAUSED since 6 December 2026 — run only when the owner asks for it («UI-ревью», «проверь фронт», «оцени дизайн»). Scores screens out of 10 with an independent ui-reviewer against docs/ui-rules.md — signs, glance, interaction, accessibility, how machine-made it looks — and corrects them until they score 8. No step or gate runs it by itself.
---

# Review screens to a score

**Paused since 6 December 2026, by the owner's decision, to save tokens and make the process faster. This skill runs only when the owner asks for it.** Neither `run-step` nor `stage-gate` calls it; screens are built to the rules by the `build-screen` skill and its self-check.

When it runs, a screen passes at **8 out of 10 or more**, and the aim is **9**. The score is given by the `ui-reviewer` agent, who did not build the screens and is told nothing about them but where they are. You verify what it found, correct the screens, and send a new reviewer until the score holds.

## 1. Serve the screens

Serve the screens of the branch where a browser reaches them, as `docs/development.md` says: the owner's environment rebuilt from the branch (`docker compose -p promenade build migrate`, then `docker compose -p promenade up -d --wait`), or `pnpm dev:mobile` against it. Start the Android emulator too when a screen differs on Android.

List every screen and every state the change touched, each with how to reach it: its address, and what to do on it ("ask for 20 minutes: nothing fits"). At a gate, list every screen the increment built.

Done when every listed state opens in a browser at the address you will give.

## 2. Send the reviewer

Dispatch the `ui-reviewer` agent with this brief and nothing more:

```
Review the screens of <step or increment ID> against docs/ui-rules.md.
Working tree: <absolute path>, at <sha>. Served at: <address>; Android emulator: <serial, or none>.
Screens:
- <name> — <address> — <how to reach each state>
```

Say nothing of what changed, what was hard, or what you expect it to find: a reviewer handed a conclusion returns it.

## 3. Verify every finding

Open the screen in the state the finding names and look; read the line it cites. Mark each finding **confirmed**, **not confirmed** (with what you saw instead) or **the owner's to decide** — a change to an approved screen beyond what `docs/ui-rules.md` asks, a new dependency, an asset that costs money.

The score stands as given, less the deductions you showed were wrong; recompute it by the rubric in `.claude/agents/ui-reviewer.md` and write down each one you took back and why.

## 4. Correct

Correct every confirmed finding in the branch: a finding behind a cap first, then the largest deductions, then the ones marked "to reach 9". Each correction keeps what the reviewer listed as good. Run `pnpm lint` and `pnpm test` after.

## 5. Review again

Serve the corrected branch and dispatch a **new** `ui-reviewer` with the same brief at the new commit. Repeat 3–5 until a round scores **8 or more with no cap in force**. At 8 or 8.5, correct the findings it marks "to reach 9" that the step can hold, and review once more.

After three rounds still under 8, stop: put the scores, the open findings and your recommendation to the owner.

Done when the last round scored 8 or more with no cap in force, and every finding of every round is corrected, answered in a sentence, or before the owner.

## 6. Record

In the pull request, under "Review": `UI review: <first> → <last> / 10 in <n> rounds; <k> findings — <c> corrected, <a> answered, <o> to the owner`, then each finding with what became of it. At a gate, the same lines go into `docs/reviews/<increment>.md`. When the screens are shown to the owner, give the score with them.
