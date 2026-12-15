/**
 * A worker for the harnesses of `integration/workflows.test.ts`: the
 * worker's own drain (`../drain.ts`) over the test workflow, in a process of
 * its own that a test can kill. Run with Node.js alone:
 *
 *     node test-worker.ts
 *
 * `PROMENADE_TEST_DATABASE` names the database; `PROMENADE_TEST_STOP`
 * (`<label>:<step>:kill|hold`) makes the process print `stop <label> <step>`
 * inside that step, after its output is written, and then wait to be killed
 * (`kill`) or go on after a moment (`hold`).
 */
import { Pool } from 'pg';

import { runWorkflows } from '../drain.ts';
import { fiveStepWorkflow, type StopPoint } from './five-step-workflow.ts';

const databaseUrl = process.env['PROMENADE_TEST_DATABASE'];
if (databaseUrl === undefined) throw new Error('PROMENADE_TEST_DATABASE names no database.');

function stopPoint(text: string | undefined): StopPoint | null {
  if (text === undefined || text === '') return null;
  const [label = '', step = '', how = 'kill'] = text.split(':');
  return {
    label,
    step: Number(step),
    at: async () => {
      console.log(`stop ${label} ${step}`);
      // Killed here by the test; a process nobody kills ends after a minute.
      await new Promise((resolve) => setTimeout(resolve, how === 'hold' ? 1500 : 60_000));
      if (how !== 'hold') process.exit(3);
    },
  };
}

const pool = new Pool({ connectionString: databaseUrl, max: 2 });
try {
  const report = await runWorkflows({
    databaseUrl,
    definitions: [fiveStepWorkflow(pool, stopPoint(process.env['PROMENADE_TEST_STOP']))],
    log: (line) => {
      console.log(line);
    },
    pollMs: 200,
  });
  console.log(`report ${JSON.stringify(report)}`);
} finally {
  await pool.end();
}
