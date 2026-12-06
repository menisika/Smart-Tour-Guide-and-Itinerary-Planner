// Checks, with the planner's own functions, that every Route CP-SAT found is a
// Route and that its objective is the one CP-SAT claims: `timetableOf` and
// `runExcess` of the planner run over the exported problem. A disagreement means
// the model of `solve_gap.py` is wrong, and the gap is not to be believed.
import { readFileSync } from 'node:fs';

import { runExcess } from '../../../packages/planner/src/monotony.ts';
import { type Ground, timetableOf } from '../../../packages/planner/src/schedule.ts';

const [problemsFile, resultFile] = process.argv.slice(2);
if (problemsFile === undefined || resultFile === undefined) {
  console.error('Usage: check-routes.ts <problems.json> <gap-result.json>');
  process.exit(2);
}
interface Stop { worth: number; runKind: number; isBreak: boolean; pinned: boolean; visitSeconds: number; alwaysOpen: boolean; opensAt: number[]; closesAt: number[]; walkFromStart: number }
interface Problem { id: string; startAt: number; deadline: number; stops: Stop[]; travel: number[][]; rules: { runLength: number; penalty: number; mustBreak: boolean; maxFreePlaces: number } }
const problems = new Map((JSON.parse(readFileSync(problemsFile, 'utf8')) as { problems: Problem[] }).problems.map((p) => [p.id, p]));
const rows = (JSON.parse(readFileSync(resultFile, 'utf8')) as { problems: { id: string; route?: number[]; objective?: number }[] }).problems;

let checked = 0;
const wrong: string[] = [];
for (const row of rows) {
  const problem = problems.get(row.id);
  if (problem === undefined || row.route === undefined || row.objective === undefined) continue;
  const size = problem.stops.length + 2;
  const travel = new Int32Array(size * size);
  problem.travel.forEach((line, from) => line.forEach((seconds, to) => (travel[from * size + to] = seconds)));
  const ground = {
    startAt: problem.startAt,
    deadline: problem.deadline,
    stops: problem.stops,
    placeCount: problem.stops.filter((stop) => !stop.isBreak).length,
    size,
    travel,
  } as unknown as Ground;
  const table = timetableOf(ground, row.route);
  const worth = row.route.reduce((sum, index) => sum + (problem.stops[index]?.worth ?? 0), 0);
  const objective = worth - problem.rules.penalty * runExcess(ground, row.route, problem.rules.runLength);
  const breaks = row.route.filter((index) => problem.stops[index]?.isBreak).length;
  const free = row.route.filter((index) => !problem.stops[index]?.isBreak && !problem.stops[index]?.pinned).length;
  const ok =
    table !== null &&
    objective === row.objective &&
    breaks === (problem.rules.mustBreak ? 1 : 0) &&
    free <= problem.rules.maxFreePlaces;
  checked += 1;
  if (!ok) wrong.push(row.id);
}
console.log(`Routes of CP-SAT checked by the planner's own timetable and monotony count: ${checked - wrong.length} of ${checked} agree`);
if (wrong.length > 0) {
  console.log(`DISAGREE: ${wrong.join(', ')}`);
  process.exit(1);
}
