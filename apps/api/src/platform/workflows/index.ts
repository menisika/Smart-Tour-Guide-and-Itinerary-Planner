/** Durable workflows (ADR-0012): what a module defines and starts, and the worker's drain. */
export { WorkflowsModule } from './workflows.module.ts';
export { DuplicateWorkflowError, WorkflowRegistry } from './workflow-registry.ts';
export {
  WORKFLOW_STARTER,
  type WorkflowDefinition,
  type WorkflowJson,
  type WorkflowStart,
  type WorkflowStarter,
  type WorkflowSteps,
  type WorkflowsStarted,
} from './workflows.api.ts';
export { WorkflowStartRefusedError } from './dbos-workflow-starter.ts';
export {
  migrateWorkflowTables,
  runWorkflows,
  type DrainOptions,
  type DrainReport,
} from './drain.ts';
export { WORKFLOWS_SCHEMA, WORKFLOWS_VERSION } from './workflows-settings.ts';
