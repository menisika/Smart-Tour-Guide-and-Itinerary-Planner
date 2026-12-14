# Promenade

A planner of city outings; this is its monorepo. One developer owns it, and Claude sessions write the code.

## Where to look

- **Starting any task** → [docs/WORK-PLAN.md](docs/WORK-PLAN.md): the plan is a chain of increments and steps. Take the next ready step and run it with the `run-step` skill, which carries steps to `main` in batches — several steps in their order on one branch and one pull request, the rest of S1 in three, as the plan names them; each step is still claimed, built by one `step-worker` right the first time (two only for two truly independent halves), checked and closed on its own. A stage ends with one gate (step `99`, "Closing stage S1"), run with the `stage-gate` skill: it closes the stage with one front review of every screen the stage built (`ui-review`). An increment has no gate of its own. No critic, no reviewer between gates. The session only orchestrates: every task of a step goes to a subagent.
- **Drawing or building a screen** → the `build-screen` skill, which a `step-worker` follows: it holds [docs/ui-rules.md](docs/ui-rules.md) (signs where they save reading, a glance, the tells of a machine-made look), the misses reviewers found, and the self-check a screen passes before it is returned.
- **A capitalised term** (Place, Route, Outing, Party, Dossier, Story…) → [GLOSSARY.md](GLOSSARY.md); use each term in exactly that sense.
- **What the product must do** → [docs/PRODUCT-SPEC.md](docs/PRODUCT-SPEC.md), by requirement ID.
- **Why something is built the way it is** → [docs/adr/](docs/adr/README.md).
- **How the repository works and how each architecture rule is enforced** → [docs/development.md](docs/development.md).
- **What the front review found at the gate of a stage** → [docs/reviews/](docs/reviews/README.md); the critics' reports up to S1.2 stay there as history.
- **Committing, branching, opening a pull request** → [CONTRIBUTING.md](CONTRIBUTING.md). A commit message ends with its `Refs:` line: leave out the `Co-Authored-By` line and any other attribution.

## Rules no tool checks

- Documents and code comments are in English. Talk to the owner in Russian.
- The session asks the owner nothing (the owner's rule of 14 December 2026). Where the documents are silent or a better way exists, it takes the best option — the one that improves the product, makes it more interesting or faster — and records it under "Decided" in the pull request.
- When a step needs it, the session amends the specification, a decision record or the glossary in that step's pull request, marked `amended on <date> by the session under the owner's rule of 14 December 2026` (the `run-step` skill, part 3).
- A city is data: cities and countries appear in data and fixtures of data, never in code or tests.
- An account, a cloud resource or a paid call is the owner's decision, each time. The session never asks: it takes the free path behind the same port and names the paid one, with its price, in its report.
- Local first: what can be built, filled with real data and judged in the local environment is, before the cloud.
- Models and voices are free by default. Where a paid one would be noticeably better, say so with its price in the report. Which model or voice does a task is configuration, never a choice written in code.
- The work plan has no dates and is a floor: make the product better inside each step, and record it in the plan's improvement log.
- A finding of the front review is reproduced before it is acted on, then corrected or answered in writing.
- What only the owner can do — a walk with a phone, a listening, a reading — never blocks a step: it becomes an "Owner only" line, and the work goes on.

## Pushing

`origin` is reached through the SSH alias `github-mac`. When `ssh -o BatchMode=yes -T git@github-mac` does not greet the owner's account, stop and ask the owner to load the key. A session carries its work to `main` itself: it pushes the branch, opens the pull request, merges it by squash once the four checks pass, and reports. It never merges with a check failing and never goes round the rules of `main`.

`gh` on the owner's machine holds two accounts, and another session may have made the other one active. Before the `gh` commands of this repository, switch to its account and check that it took — without asking the owner, who decided so on 1 December 2026:

```sh
gh auth switch --hostname github.com --user menisika
gh api user --jq .login
```

Name the repository in every command (`-R menisika/Smart-Tour-Guide-and-Itinerary-Planner`), so that a command run after another session switched back fails instead of writing elsewhere.

When the switch fails, or the login it reports is not `menisika`, stop and ask the owner to log the account in.
