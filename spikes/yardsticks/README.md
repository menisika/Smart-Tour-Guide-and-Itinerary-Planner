# Yardsticks of Route quality and walking times

Two scripts, run by hand, outside the workspace (`pnpm-workspace.yaml` does not list `spikes/`, and `eslint` and `prettier` ignore it). Neither is called by `pnpm test` or the pipeline. They read a published city version of the local compose project `promenade` **read only** (one `SELECT`, object-store `GET`s) and write nothing there. The city is an argument; no code names one.

| Yardstick | Command | Prints |
|---|---|---|
| How far the planner is from an exact solver | `./gap.sh <city> [<version>]` | median and 90th-percentile gap to the CP-SAT optimum, the count of optimal and of unproven problems, and the worst case and the largest gap found among the unproven |
| How far our walking times are from Valhalla's | `./walk.sh <city> [<version>]` | median and 90th-percentile time difference, ours against Valhalla's pedestrian time |

Needs: the compose project running with the city published; Node 26; `uv` (`uv run` installs `ortools` on first use); for `walk.sh` Docker (always `--context default`) and about 1.2 GB of disk in `data/` (ignored).

## `gap.sh`

1. `src/export-problems.ts` draws seeded Route requests (starts at Places, 45–120 minutes, one or two members, themes, paces, days of the horizon), turns each into a planning problem with the planning module's own `prepareRequest`, and plans the first option the way `planOnce` of `packages/planner` does. Every search it runs is exported as a problem: the stops that survive the preselection with their worth, run kind, visit time and opening intervals, the travel times among them, the start, the deadline, the rules of the search (run length, price of monotony, Break, door rule, most free Places), and the order the planner found. The replica is checked against `planOption`; a request on which they differ is reported and left out (none did). Requests whose problem holds more than `MAX_PLACES` Places are left out so that CP-SAT can prove optimality.
2. `solve_gap.py` solves each with CP-SAT: maximise the sum of worths less the price of monotony times the Places beyond the run, with a circuit over optional stops, opening intervals, the deadline, one Break exactly when the search needs one, a free Place at the door never opening the Route, and the most free Places. Gap = (optimum − planner) / optimum.
3. `src/check-routes.ts` re-checks every Route CP-SAT found with the planner's own `timetableOf` and `runExcess`.

The summary of a stored result, without solving: `uv run python solve_gap.py --summary fixtures/gap-result.json`.

Settings by environment: `COUNT` (requests, 60), `MAX_PLACES` (60), `TIME_LIMIT` (seconds per problem, 60), `SEED` (2026), `WORKERS` (8). Results are in `out/` (ignored).

What the model leaves out: after the objective the planner prefers fewer Places in a run, then more Places, then an earlier finish; those tie-breaks do not enter the gap. The gap is of one search, the way the planner poses it, not of the three options of a request together. The sample holds problems of at most `MAX_PLACES` Places, which is not every request.

## `walk.sh`

Copies the extract the version was made from (kept in the private bucket under its hash, checked against the manifest) to `data/valhalla/custom_files/`, starts `ghcr.io/valhalla/valhalla-scripted` (3.9.3) as the container `yardsticks-valhalla` on 127.0.0.1 at the first free port from 8002 up, builds tiles on the first run, samples pairs of Places from the version's sparse matrix (equally from four bands of our time, up to 45 minutes), asks Valhalla's `sources_to_targets` for each pair with `pedestrian` costing, and removes the container. Valhalla is asked twice: at our walking speed (1 250 mm/s = 4.5 km/h), so that what differs is the graph, the snapping and what may be walked, and at its own default (5.1 km/h).

Settings: `COUNT` (600), `SEED` (2026), `VALHALLA_IMAGE`, `VALHALLA_PORT`.

## Files

- `src/register.mjs` — a Node load hook that compiles the workspace's `.ts` with the SWC the API depends on (some of it is not erasable-only); `src/city.ts` reads a version; the rest are the steps above.
- `fixtures/` — the sample and the result of the recorded run: `gap-problems.json.gz` (the exported problems), `gap-result.json`, `walking-result.json` (the sample of pairs with both times). Results: [REPORT.md](REPORT.md).
