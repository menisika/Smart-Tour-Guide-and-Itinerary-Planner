/**
 * The planner pool: how the API plans. Every server-side run of the planner,
 * and of the verifier after it, goes through `PlannerPool.plan`; nothing in
 * the API imports the planner itself except the pool's own thread
 * (`planner.worker.ts`), which an import rule checks.
 */
export {
  type CheckedAnswer,
  type CheckedOptions,
  PlannerPool,
  PlannerPoolBusyError,
  PlannerPoolClosedError,
  type PlannerPoolLoad,
  type PlannerPoolOptions,
  PlannerRunError,
  PlannerThreadError,
  PlannerTimedOutError,
  type ThreadEdit,
  type ThreadEdited,
} from './planner-pool.ts';
export { PlannerPoolModule } from './planner-pool.module.ts';
