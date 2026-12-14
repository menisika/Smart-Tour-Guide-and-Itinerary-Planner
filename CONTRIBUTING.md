# Contributing

How a change gets into this repository. There is one developer, and Claude sessions do the writing, so the rules are few and tools enforce what they can.

## The flow

`main` is the only long-lived branch and is always green.

1. **A batch of steps, one branch, one pull request.** A piece of work is a batch: one or more steps of [docs/WORK-PLAN.md](docs/WORK-PLAN.md) in their order, the last of a stage's batches ending with the gate that closes the stage. Inside a batch each step is still claimed, built, checked and closed in the plan on its own, and its commits carry `Refs: <its ID>`. The pull request is opened as a draft after the first claim and lists each step with what was decided, its screens and what it left for the owner; the branch is pushed after each step closes, so that the checks run early. The plan names the batches of the rest of S1 ("How to work a step").
2. **Name the branch** `<type>/<first step>-to-<last step>-<short-slug>` for a batch, for example `feat/s1.8-01-to-s1.10-04-accounts-and-the-party`, and `<type>/<step-id>-<short-slug>` for a batch of one step, for example `feat/s1.1-03-verifier-and-scoring`; a gate run alone, on `docs/<increment>-gate`, for example `docs/s2.0-gate`. Work outside the plan: `<type>/<short-slug>`.
3. **Title the pull request as a commit header** (see below), for a batch one that says what the batch delivers as a whole. It becomes the one commit on `main`: pull requests are squash-merged when their last step is closed, and the branch is deleted.
4. **Merge when the four checks pass:** `Lint and tests`, `Planner on both engines`, `Compose smoke test`, `Terraform format and validation`. No review by a second person is required. The agent that builds a step checks it against the step and runs the checks before it returns, and its pull request says what the session decided where the documents were silent (the [`run-step`](.claude/skills/run-step/SKILL.md) skill). Each stage is closed at its one gate, with one front review of every screen the stage built or changed, by agents that built none of them; its corrections are made in the gate's pull request (the [`stage-gate`](.claude/skills/stage-gate/SKILL.md) skill). The session that did the work merges, by squash, with a `Refs:` line naming every step of the batch as the description. A ruleset on `main` refuses a direct push, a merge with a check failing, and any merge method but squash.

Parallel sessions each work in their own worktree, on their own branch. A step is built by one agent in its batch's worktree — two, when the step has two independent halves in different files; agents do not commit — the session commits their work when it returns.

**Why pull requests for one developer.** Every change must pass automated checks before it reaches `main` (`NFR-38`, ADR-0002); on GitHub that is a required check on a pull request. A pull request is also the unit a session hands over, the owner reads, and a `git revert` undoes. Release branches and a `develop` branch would add nothing: there is one deployable, built from `main`.

## Commit messages

[Conventional Commits](https://www.conventionalcommits.org/), kept short. The `commit-msg` hook checks every rule below with commitlint ([commitlint.config.mjs](commitlint.config.mjs)).

```
type(scope): subject

Optional body: why the change was needed.

Refs: S1.1-03
```

- **Header** — at most 72 characters; the subject starts in lower case, is in the imperative ("add", not "added"), and has no full stop.
- **Type** — one of:

  | Type       | For                                    |
  | ---------- | -------------------------------------- |
  | `feat`     | new behaviour                          |
  | `fix`      | a defect corrected                     |
  | `docs`     | documents only                         |
  | `refactor` | structure changed, behaviour unchanged |
  | `test`     | tests only                             |
  | `perf`     | faster or lighter, behaviour unchanged |
  | `build`    | the image, the build, dependencies     |
  | `ci`       | the pipeline                           |
  | `chore`    | upkeep that fits none of the above     |
  | `revert`   | undoing an earlier commit              |

- **Scope** — required; the part of the repository that changed: `api`, `mobile`, `console`, `contracts`, `planner`, `verifier`, `routing`, `triggers`, `i18n`, `tools`, `infra`, `docker`, `ci`, `docs`, `design`, `spikes`, `deps`, or `repo` for what belongs to no single part.
- **Body** — optional. It says _why_, never what the diff already shows. At most 600 characters, lines of at most 100.
- **Trailers** — `Refs:` with the step or requirement the commit serves, and nothing else. A commit is the owner's alone: it carries no `Co-Authored-By` line and no line naming the tool that wrote it, and the hook refuses one that does.

One commit holds one logical change. A header that needs "and" is two commits.

| Accepted                                             | Rejected, and why                                  |
| ---------------------------------------------------- | -------------------------------------------------- |
| `feat(planner): add the candidate preselection rule` | `feat: add preselection` — no scope                |
| `fix(api): close the pool on shutdown`               | `fix(api): Closed the pool.` — capital, full stop  |
| `docs(docs): describe the recording format`          | `update(backend): things` — unknown type and scope |

## Hooks

`pnpm install` installs the hooks (Husky). They run the same tools as the pipeline, earlier.

| Hook         | What it runs                 |
| ------------ | ---------------------------- |
| `pre-commit` | Prettier on the staged files |
| `commit-msg` | commitlint                   |
| `pre-push`   | `pnpm lint` and `pnpm test`  |

When a hook is wrong, fix the hook in a commit of its own; `--no-verify` leaves the next person with the same wrong hook.

## What the owner decides

- Anything that costs money or creates an account or a cloud resource. A session never asks: it takes the free path and names the paid one in its pull request, under "Left for the owner".
- A change to the rules of `main` or to who may reach it. Sessions merge their own pull requests and keep the repository's settings as this file describes them.

A change to [the specification](docs/PRODUCT-SPEC.md), [a decision record](docs/adr/README.md), [the glossary](GLOSSARY.md) or `CONCEPT.md` is made by the session, in the pull request of the step that needs it, under the owner's rule of 14 December 2026: marked `amended on <date> by the session under the owner's rule of 14 December 2026` where the document keeps its history, and listed under "Decided" in the pull request.
