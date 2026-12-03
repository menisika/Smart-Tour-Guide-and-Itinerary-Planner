# Reviews at the gates

One file per increment of the [work plan](../WORK-PLAN.md): what an independent critic found when it used what the increment built, how each finding was verified, and what was done about it. The gate of an increment cannot be closed without its file, and the next increment cannot start before the gate is closed (`pnpm lint`).

The procedure is the skill [`stage-gate`](../../.claude/skills/stage-gate/SKILL.md); the critic is the agent [`stage-critic`](../../.claude/agents/stage-critic.md).

At the gate the screens the increment built are also scored out of 10 against [the rules of a screen](../ui-rules.md), by the skill [`ui-review`](../../.claude/skills/ui-review/SKILL.md) and its agent [`ui-reviewer`](../../.claude/agents/ui-reviewer.md); the score heads the report.

The review of a single step is shorter and lives in its pull request, with one line in the step's "Review" field.
