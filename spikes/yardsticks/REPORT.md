# Yardsticks: the first run

| | |
|---|---|
| Date | 6 December 2026 |
| City | the first city, passed by argument (`minsk` in `apps/api/data/cities`) |
| City version | `5a20b519e7f6d409e125fbdf808add235fa60c38d556ad1cbe0af0a02a7eef59`, published on 4 December 2026 (6 561 Places, 14 days from 2026-12-04). The `99e4c2e5` that the plan names was superseded by it when S1.1-11 republished the city. |
| Extract | Geofabrik, dated 1 December 2026, SHA-256 `af1f86d3ed0d7a003b01c5f516f11f196651fb993f6f771ff2b309d0155ad4fa` — the one the version records, read from the store and given to Valhalla |
| Planner | configuration `planner-2`; `packages/planner` and `packages/verifier` unchanged since commit `dd04531` (5 December 2026); `prepareRequest` last changed in the same commit |
| Valhalla | image `ghcr.io/valhalla/valhalla-scripted:3.9.3` (Valhalla 3.9.3), tiles built from the extract above, no admin, time-zone or elevation data |
| CP-SAT | OR-Tools 9.15.6755, 8 workers, 60 s per problem, seed 1 |

## 1. The planner against an exact solver

Command: `COUNT=80 MAX_PLACES=50 TIME_LIMIT=60 ./gap.sh <city>`

Sample: 80 requests drawn with seed 2026 out of 287 (87 had no Route, 120 held more than 50 Places and were left out), giving 80 problems — 77 first searches and 3 searches without the door rule; no Break search was drawn. Median 42 Places per problem, largest 50. All 80 Routes of CP-SAT were re-checked by the planner's own timetable and monotony count and agree; the planner's own Route passed the model's check in all 80.

```
problems 80: 68 proven optimal (64 with a gap, 4 with an optimum not above zero, gap undefined), 12 not proven within 60 s
gap of the planner to the optimum, over the 64 with a gap: median 0.0 %, 90th percentile 0.0 %, largest 6.823 %
not proven (12): worst case the bounds allow 96.462 % (r0137-first-search), largest gap found at least 21.199 % (r0137-first-search)
```

The same lines, from the stored result without solving: `uv run python solve_gap.py --summary fixtures/gap-result.json`.

The problems are built through the planning module's `prepareRequest` and run by hand outside the pipeline, as the step asks; ADR-0006 point 8, ADR-0009 point 7 and ADR-0027 point 13 speak of generated instances in tests, which this is not.

- 60 of the 64 proven problems have no gap; the other four are 3.2, 4.8, 6.6 and 6.8 %.
- **Not proven (12):** all of the largest problems (about 50 Places). For eleven, the best Route CP-SAT found is no better than the planner's, so the gap is somewhere between 0 and the bound (27–91 %, loose); for one (`r0137`) CP-SAT found a Route at least 21.2 % better, and its bound allows 96.5 %, the worst case of the twelve. The summary above therefore describes the problems CP-SAT could close, which are the easier ones: it is a floor, not the planner's gap on a full-size problem.
- 68 problems are proven optimal, 64 of them with a gap; the other 4 have an optimum that is not above zero (a Party that dislikes what is near), so the gap is undefined and they are left out of the percentiles.
- The optimum -282840 of four of them (`r0029`, `r0033`, `r0154`, `r0237`; 50 and 27 Places, with and without the door rule) is a real case, not a defect: the objective is the sum of the stops' worths less the price of monotony, and in each the Party's worth of a Place is -282840 for every Place (all 50 Places of `r0029` carry it; `r0237` has 20 of 27 at it, the rest worse). Every Route must hold a Place (and the Break, when one is required, is worth 0), so the best Route is one Place at the least bad worth, with no excess. The planner reaches the same -282840 and the gap is 0; the equal value across problems is the shared worth of a Place for that kind of Party, not a constant added by the model.
- What the model leaves out: the tie-breaks after the objective (fewer Places in a run, more Places, earlier finish); the three options of a request together (the gap is of one search); requests with more than 50 Places after preselection, which is where the planner has the most to lose and CP-SAT cannot prove. Exact in the model: the worth of each stop (the planner's own, so the visit weight and the inside bonus are inside it), the opening intervals, the walking times at the pace of the Party, the price of monotony per Place beyond the run, the Break, the door rule, the cap on free Places, the deadline.

Fixture: `fixtures/gap-problems.json.gz`, `fixtures/gap-result.json`.

## 2. Our walking times against Valhalla

Command: `COUNT=600 ./walk.sh <city>`

Sample: 600 pairs of Places drawn with seed 2026 from the sparse matrix of the version, 150 in each band of our time (0–5, 5–15, 15–30, 30–45 minutes). Valhalla answered all 600.

```
time difference at our walking speed (4.5 km/h), ours against Valhalla: median 3.2 %, 90th percentile 20.27 % (median 28 s, 90th percentile 105 s; signed median -1.26 %)
against Valhalla's own pace (5.1 km/h): median 11.82 %, 90th percentile 30.99 %
```

| Our time | Median | 90th percentile |
|---|---|---|
| 0–5 min | 11.49 % | 125 % |
| 5–15 min | 2.78 % | 13.21 % |
| 15–30 min | 2.52 % | 7.8 % |
| 30–45 min | 2.16 % | 5.48 % |

The difference is `|ours − Valhalla| / Valhalla`. Ours is the matrix's time from Place to Place, the connector from the street to the door included; Valhalla gets the two coordinates and snaps them itself. Short pairs differ most because the two snap differently and 28 seconds is large against a two-minute walk; the percentage is also infinite for the 3 pairs Valhalla answers with 0 s (they sit in the 0–5 band and count at its top). On walks of five minutes or more the 90th percentile is 5–13 %. The signed median is slightly negative: ours is a little shorter. Against Valhalla's default pace the planner's 4.5 km/h reads as slower, as expected.

Fixture: `fixtures/walking-result.json` (every pair with both times and the coordinates).

## For the owner

Whether 0 % median and 90th percentile (on what CP-SAT could prove) and 3.2 % / 20.3 % are acceptable is the owner's call; the numbers on the large problems are open until a stronger bound or a longer limit closes them.
