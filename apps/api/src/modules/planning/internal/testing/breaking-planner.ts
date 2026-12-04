/** Test only: a planner pool whose threads return a breaking Route for the option numbers given. */
import { PlannerPool } from '../../../../platform/planner-pool/index.ts';

/**
 * The pool of the API with a broken planner in its threads (`breaking.hook.ts`):
 * the Routes of `breakOptions` come back with legs that take no time, and
 * with what the verifier — the real one, in the same thread — says of them.
 *
 * The thread is run from sources, as the pool's own tests run theirs: the
 * condition makes the workspace packages resolve to their sources.
 */
export function breakingPlannerPool(breakOptions: readonly number[]): PlannerPool {
  return new PlannerPool(
    { size: 1, queueLength: 8, timeoutSeconds: 60 },
    {
      url: new URL('./breaking.worker.ts', import.meta.url),
      execArgv: ['--conditions=@promenade/source'],
      workerData: { breakOptions },
    },
  );
}
