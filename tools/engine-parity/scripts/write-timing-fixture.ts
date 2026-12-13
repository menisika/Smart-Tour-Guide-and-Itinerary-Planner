import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { TIMING_FIXTURE_FILE, timingFixtureProblem } from '@promenade/planner-suites';

/** Writes the problem the check build times the planner on (`tools/planner-suites/src/timing-fixture.ts`). */
const target = join(import.meta.dirname, '../../..', TIMING_FIXTURE_FILE);
writeFileSync(target, `${JSON.stringify(timingFixtureProblem())}\n`);
process.stdout.write(`${target}\n`);
