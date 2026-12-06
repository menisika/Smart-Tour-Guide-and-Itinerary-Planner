"""Solves the planner's exported problems exactly with CP-SAT and prints its gap.

Run through `gap.sh`. The problem is the one a search of the planner is given
(`packages/planner/src/search.ts`): choose and order stops so that

  maximise   sum of the worths of the stops  -  penalty * (Places beyond the run)

where every Route holds at least one Place, every visit lies inside one of its
stop's opening intervals, the finish is reached by the deadline, a Break is on
the Route exactly when the search must have one, a free Place at the door
(within `doorSeconds` of the start) never opens the Route, and at most
`maxFreePlaces` Places are held.

What this leaves out of the planner's order of preference: after the objective
the planner prefers fewer Places in a run, more Places, and an earlier finish.
Those tie-breaks do not enter the gap. The Route is checked against the same
rules by `evaluate`, which the planner's own order must pass.
"""

from __future__ import annotations

import argparse
import json
import statistics
import sys

from ortools.sat.python import cp_model

NONE = -1


def evaluate(problem: dict, order: list[int]) -> int | None:
    """The objective of an order, or None when it is not a Route under the rules."""
    rules, stops, travel = problem["rules"], problem["stops"], problem["travel"]
    at, point = problem["startAt"], 0
    worth, places, free = 0, 0, 0
    kind, run, excess = NONE, 0, 0
    breaks = 0
    first_place_seen = False
    for index in order:
        stop = stops[index]
        leg = travel[point][index + 2]
        if leg == NONE:
            return None
        arrive = at + leg
        starts = []
        if stop["alwaysOpen"]:
            starts.append(arrive)
        else:
            for opens, closes in zip(stop["opensAt"], stop["closesAt"]):
                start = max(arrive, opens)
                if start + stop["visitSeconds"] <= closes:
                    starts.append(start)
        if not starts:
            return None
        at = min(starts) + stop["visitSeconds"]
        point = index + 2
        worth += stop["worth"]
        if stop["isBreak"]:
            breaks += 1
        else:
            places += 1
            if not stop["pinned"]:
                free += 1
                if (
                    not first_place_seen
                    and rules["doorSeconds"] > 0
                    and stop["walkFromStart"] != NONE
                    and stop["walkFromStart"] <= rules["doorSeconds"]
                ):
                    return None
            first_place_seen = True
        run_kind = stop["runKind"]
        run = run + 1 if run_kind != NONE and run_kind == kind else 1
        kind = run_kind
        if run_kind != NONE and run > rules["runLength"]:
            excess += 1
    last = travel[point][1]
    if last == NONE or at + last > problem["deadline"]:
        return None
    if places < 1 or free > rules["maxFreePlaces"]:
        return None
    if breaks != (1 if rules["mustBreak"] else 0):
        return None
    return worth - rules["penalty"] * excess


def solve(problem: dict, seconds: float, workers: int) -> dict:
    rules, stops, travel = problem["rules"], problem["stops"], problem["travel"]
    n = len(stops)
    start_at = problem["startAt"]
    horizon = problem["deadline"] - start_at
    door = rules["doorSeconds"]
    run_length = rules["runLength"]

    model = cp_model.CpModel()
    # Points: 0 start, 1 finish, i + 2 stop i.
    skip = [model.new_bool_var(f"skip{i}") for i in range(n)]
    selected = [skip[i].negated() for i in range(n)]
    arcs: list[tuple[int, int, cp_model.IntVar]] = []
    arc = {}

    def add_arc(a: int, b: int) -> None:
        literal = model.new_bool_var(f"a{a}_{b}")
        arc[(a, b)] = literal
        arcs.append((a, b, literal))

    closing = model.new_constant(1)
    arcs.append((1, 0, closing))
    for i in range(n):
        arcs.append((i + 2, i + 2, skip[i]))
        if travel[0][i + 2] != NONE:
            add_arc(0, i + 2)
        if travel[i + 2][1] != NONE:
            add_arc(i + 2, 1)
        for j in range(n):
            if i != j and travel[i + 2][j + 2] != NONE:
                add_arc(i + 2, j + 2)
    model.add_circuit(arcs)

    visit_at = [model.new_int_var(0, horizon, f"t{i}") for i in range(n)]
    for i, stop in enumerate(stops):
        visit = stop["visitSeconds"]
        model.add(visit_at[i] + visit <= horizon)
        if not stop["alwaysOpen"]:
            choices = []
            for k, (opens, closes) in enumerate(zip(stop["opensAt"], stop["closesAt"])):
                z = model.new_bool_var(f"z{i}_{k}")
                model.add(visit_at[i] >= opens - start_at).only_enforce_if(z)
                model.add(visit_at[i] + visit <= closes - start_at).only_enforce_if(z)
                choices.append(z)
            model.add(sum(choices) == 1).only_enforce_if(selected[i])
            model.add(sum(choices) == 0).only_enforce_if(skip[i])
    for (a, b), literal in arc.items():
        if a == 0:
            model.add(visit_at[b - 2] >= travel[0][b]).only_enforce_if(literal)
        elif b == 1:
            model.add(
                visit_at[a - 2] + stops[a - 2]["visitSeconds"] + travel[a][1] <= horizon
            ).only_enforce_if(literal)
        else:
            model.add(
                visit_at[b - 2]
                >= visit_at[a - 2] + stops[a - 2]["visitSeconds"] + travel[a][b]
            ).only_enforce_if(literal)

    # Which stops are Places, Breaks, free Places.
    place_ids = [i for i, s in enumerate(stops) if not s["isBreak"]]
    break_ids = [i for i, s in enumerate(stops) if s["isBreak"]]
    free_ids = [i for i in place_ids if not stops[i]["pinned"]]
    for i, s in enumerate(stops):
        if s["pinned"]:
            model.add(selected[i] == 1)
    model.add(sum(selected[i] for i in place_ids) >= 1)
    model.add(sum(selected[i] for i in break_ids) == (1 if rules["mustBreak"] else 0))
    model.add(sum(selected[i] for i in free_ids) <= rules["maxFreePlaces"])

    # A free Place at the door never opens the Route, with or without a Break before it.
    if door > 0:
        for i in free_ids:
            walk = stops[i]["walkFromStart"]
            if walk == NONE or walk > door:
                continue
            if (0, i + 2) in arc:
                model.add(arc[(0, i + 2)] == 0)
            for b in break_ids:
                if (0, b + 2) in arc and (b + 2, i + 2) in arc:
                    model.add(arc[(0, b + 2)] + arc[(b + 2, i + 2)] <= 1)

    # Monotony: the run that ends at a stop, and what it holds beyond the run length.
    excess_terms = []
    for i, s in enumerate(stops):
        if s["runKind"] == NONE:
            continue
        run = model.new_int_var(1, n, f"run{i}")
        excess = model.new_int_var(0, n, f"excess{i}")
        excess_terms.append((i, run, excess))
    runs = {i: run for i, run, _ in excess_terms}
    for i, run, excess in excess_terms:
        for (a, b), literal in arc.items():
            if b != i + 2:
                continue
            if a >= 2 and stops[a - 2]["runKind"] == stops[i]["runKind"]:
                model.add(run == runs[a - 2] + 1).only_enforce_if(literal)
            else:
                model.add(run == 1).only_enforce_if(literal)
        model.add(excess >= run - run_length).only_enforce_if(selected[i])

    worth = sum(stops[i]["worth"] * selected[i] for i in range(n))
    monotony = sum(excess for _, _, excess in excess_terms)
    model.maximize(worth - rules["penalty"] * monotony)

    # The planner's own Route is a hint; it is checked by `evaluate` first.
    order = problem["planner"]["order"]
    for i in range(n):
        model.add_hint(skip[i], 0 if i in order else 1)

    solver = cp_model.CpSolver()
    solver.parameters.max_time_in_seconds = seconds
    solver.parameters.num_workers = workers
    solver.parameters.random_seed = 1
    status = solver.solve(model)
    result = {
        "status": solver.status_name(status),
        "optimal": status == cp_model.OPTIMAL,
        "seconds": round(solver.wall_time, 2),
    }
    if status in (cp_model.OPTIMAL, cp_model.FEASIBLE):
        result["objective"] = int(round(solver.objective_value))
        result["bound"] = int(solver.best_objective_bound)
        # The Route CP-SAT found, read back and checked by the independent count.
        route, point = [], 0
        while True:
            nxt = next((b for (a, b), lit in arc.items() if a == point and solver.boolean_value(lit)), None)
            if nxt is None or nxt == 1:
                break
            route.append(nxt - 2)
            point = nxt
        result["route"] = route
        result["routeObjective"] = evaluate(problem, route)
    return result


def percentile(sorted_values: list[float], percent: int) -> float:
    rank = max(1, -(-percent * len(sorted_values) // 100))
    return sorted_values[rank - 1]


def summarise(rows: list[dict]) -> dict:
    """The summary block of a result, computed from its rows alone (no solving)."""
    proven = [r for r in rows if r["optimal"] and "gapPercent" in r]
    unproven = [r for r in rows if not r["optimal"]]
    skipped = [r for r in rows if r["optimal"] and "gapPercent" not in r]
    bad = [r for r in rows if not r["plannerRouteChecked"] or not r.get("modelAgrees", True)]
    summary = {
        "problems": len(rows),
        "optimal": len(proven) + len(skipped),
        "proven": len(proven),
        "optimumNotPositive": [r["id"] for r in skipped],
        "notProvenCount": len(unproven),
        "notProven": [r["id"] for r in unproven],
    }
    if proven:
        gaps = sorted(r["gapPercent"] for r in proven)
        summary["gapMedianPercent"] = round(statistics.median(gaps), 3)
        summary["gapP90Percent"] = percentile(gaps, 90)
        summary["gapMaxPercent"] = gaps[-1]
        summary["problemsWithZeroGap"] = sum(1 for g in gaps if g == 0)
        finals = sorted(r["gapPercent"] for r in proven if r["final"])
        if finals:
            summary["finalSearchesProven"] = len(finals)
            summary["finalGapMedianPercent"] = round(statistics.median(finals), 3)
            summary["finalGapP90Percent"] = percentile(finals, 90)
    if unproven:
        summary["notProvenGapBoundsPercent"] = {
            r["id"]: [r.get("gapAtLeastPercent"), r.get("gapAtMostPercent")] for r in unproven
        }
        uppers = [(r.get("gapAtMostPercent") or 0, r["id"]) for r in unproven]
        lowers = [(r.get("gapAtLeastPercent") or 0, r["id"]) for r in unproven]
        summary["notProvenWorstCasePercent"] = max(uppers)[0]
        summary["notProvenWorstCaseId"] = max(uppers)[1]
        summary["notProvenLargestFoundPercent"] = max(lowers)[0]
        summary["notProvenLargestFoundId"] = max(lowers)[1]
    summary["modelDisagreements"] = [r["id"] for r in bad]
    return summary


def print_summary(summary: dict, time_limit: float) -> None:
    print(f"problems {summary['problems']}: {summary['optimal']} proven optimal "
          f"({summary['proven']} with a gap, {len(summary['optimumNotPositive'])} with an optimum not above zero, gap undefined), "
          f"{summary['notProvenCount']} not proven within {time_limit:g} s")
    if summary["proven"]:
        print(f"gap of the planner to the optimum, over the {summary['proven']} with a gap: "
              f"median {summary['gapMedianPercent']} %, 90th percentile {summary['gapP90Percent']} %, "
              f"largest {summary['gapMaxPercent']} %")
    if summary["notProvenCount"]:
        print(f"not proven ({summary['notProvenCount']}): worst case the bounds allow {summary['notProvenWorstCasePercent']} % "
              f"({summary['notProvenWorstCaseId']}), largest gap found at least {summary['notProvenLargestFoundPercent']} % "
              f"({summary['notProvenLargestFoundId']})")
        print("not proven, gap between the best Route found and the bound (%): " + "; ".join(
            f"{k} {v[0]}..{v[1]}" for k, v in summary["notProvenGapBoundsPercent"].items()))
    if summary["modelDisagreements"]:
        print("MODEL DISAGREES WITH THE PLANNER on: " + ", ".join(summary["modelDisagreements"]))


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("problems", nargs="?")
    parser.add_argument("--summary", metavar="RESULT", help="print the summary of a stored result and exit, without solving")
    parser.add_argument("--time-limit", type=float, default=60.0, help="seconds per problem")
    parser.add_argument("--workers", type=int, default=8)
    parser.add_argument("--out")
    args = parser.parse_args()
    if args.summary:
        stored = json.load(open(args.summary))
        summary = summarise(stored["problems"])
        print_summary(summary, stored["timeLimitSeconds"])
        return 1 if summary["modelDisagreements"] else 0
    if not args.problems or not args.out:
        parser.error("problems and --out are required unless --summary is given")

    document = json.load(open(args.problems))
    rows = []
    for problem in document["problems"]:
        planner_objective = problem["planner"]["objective"]
        checked = evaluate(problem, problem["planner"]["order"])
        solved = solve(problem, args.time_limit, args.workers)
        row = {
            "id": problem["id"],
            "step": problem["step"],
            "final": problem["final"],
            "places": sum(1 for s in problem["stops"] if not s["isBreak"]),
            "breakOptions": sum(1 for s in problem["stops"] if s["isBreak"]),
            "plannerObjective": planner_objective,
            "plannerRouteChecked": checked == planner_objective,
            **solved,
        }
        if "objective" in solved:
            routes_ok = solved["routeObjective"] == solved["objective"]
            if solved["optimal"]:
                best = solved["objective"]
                row["modelAgrees"] = routes_ok and best >= planner_objective
                if best > 0:
                    row["gapPercent"] = round(max(0, best - planner_objective) * 100 / best, 3)
            else:
                # Not proven: the best Route found is a floor of the optimum, the bound a ceiling.
                row["modelAgrees"] = routes_ok and solved["bound"] >= planner_objective
                if solved["objective"] > 0:
                    row["gapAtLeastPercent"] = round(max(0, solved["objective"] - planner_objective) * 100 / solved["objective"], 3)
                if solved["bound"] > 0:
                    row["gapAtMostPercent"] = round(max(0, solved["bound"] - planner_objective) * 100 / solved["bound"], 3)
        rows.append(row)
        print(
            f"{row['id']:<32} places {row['places']:>3} breaks {row['breakOptions']:>3}  "
            f"{row['status']:<8} {row['seconds']:>6}s  planner {planner_objective}  "
            f"optimum/best {row.get('objective')}  bound {row.get('bound')}  gap {row.get('gapPercent', (row.get('gapAtLeastPercent'), row.get('gapAtMostPercent')))} %",
            flush=True,
        )

    summary = summarise(rows)
    json.dump({"timeLimitSeconds": args.time_limit, "summary": summary, "problems": rows},
              open(args.out, "w"), indent=1)

    print()
    print_summary(summary, args.time_limit)
    return 1 if summary["modelDisagreements"] else 0


if __name__ == "__main__":
    sys.exit(main())
