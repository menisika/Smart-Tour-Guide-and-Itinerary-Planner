# Promenade

A planner of city outings; this is its monorepo. One developer owns it, and Claude sessions write the code.

## Where to look

- **Starting any task** → [docs/WORK-PLAN.md](docs/WORK-PLAN.md): the plan is a chain of increments and steps. Take the next ready step and run it with the `run-step` skill — before the first step of an increment an `increment-critic` proposes a smaller, better increment; one `step-worker` builds the whole step right the first time and decides how (two only for two truly independent halves), and a `step-reviewer` reviews every fifth closed build step together with everything merged since the last review. A gate (step `99`) is run with the `stage-gate` skill and its `stage-critic`. The session only orchestrates: every task of a step goes to a subagent.
- **Drawing or building a screen** → the `build-screen` skill, which a `step-worker` follows: it holds [docs/ui-rules.md](docs/ui-rules.md) (signs where they save reading, a glance, the tells of a machine-made look), the misses reviewers found, and the self-check a screen passes before it is returned.
- **A capitalised term** (Place, Route, Outing, Party, Dossier, Story…) → [GLOSSARY.md](GLOSSARY.md); use each term in exactly that sense.
- **What the product must do** → [docs/PRODUCT-SPEC.md](docs/PRODUCT-SPEC.md), by requirement ID.
- **Why something is built the way it is** → [docs/adr/](docs/adr/README.md).
- **How the repository works and how each architecture rule is enforced** → [docs/development.md](docs/development.md).
- **What a critic found at the gate of an increment** → [docs/reviews/](docs/reviews/README.md).
- **Committing, branching, opening a pull request** → [CONTRIBUTING.md](CONTRIBUTING.md). A commit message ends with its `Refs:` line: leave out the `Co-Authored-By` line and any other attribution.

## Rules no tool checks

- Documents and code comments are in English. Talk to the owner in Russian.
- The specification, the decision records and the glossary change only when the owner asks. When a decision turns out impractical, stop and tell the owner.
- A city is data: cities and countries appear in data and fixtures of data, never in code or tests.
- An account, a cloud resource or a paid call is the owner's decision, each time.
- Local first: what can be built, filled with real data and judged in the local environment is, before the cloud.
- Models and voices are free by default. Where a paid one would be noticeably better, say so with its price and let the owner decide. Which model or voice does a task is configuration, never a choice written in code.
- The work plan has no dates and is a floor. Before a step and while building it, bring the owner your questions and your ideas for a better product. What stays inside the step, changes no requirement, decision record or glossary term, costs nothing and adds no dependency you make better without asking, and record in the plan's improvement log. Everything else you ask first; what can wait goes to the plan's proposals for the owner.
- A finding of a reviewer or a critic is checked before it is acted on: reproduce it, then correct it or answer it in writing.

## Pushing

`origin` is reached through the SSH alias `github-mac`. When `ssh -o BatchMode=yes -T git@github-mac` does not greet the owner's account, stop and ask the owner to load the key. A session carries its work to `main` itself: it pushes the branch, opens the pull request, merges it by squash once the four checks pass, and reports. It never merges with a check failing and never goes round the rules of `main`.

`gh` on the owner's machine holds two accounts, and another session may have made the other one active. Before the `gh` commands of this repository, switch to its account and check that it took — without asking the owner, who decided so on 1 December 2026:

```sh
gh auth switch --hostname github.com --user menisika
gh api user --jq .login
```

Name the repository in every command (`-R menisika/Smart-Tour-Guide-and-Itinerary-Planner`), so that a command run after another session switched back fails instead of writing elsewhere.

When the switch fails, or the login it reports is not `menisika`, stop and ask the owner to log the account in.
