import { Injectable } from '@nestjs/common';

import type { WorkflowDefinition } from './workflows.api.ts';
import { workflowNameOf } from './workflows-settings.ts';

/** A workflow is registered twice under one name. */
export class DuplicateWorkflowError extends Error {
  constructor(name: string) {
    super(`The workflow "${name}" is registered twice.`);
    this.name = 'DuplicateWorkflowError';
  }
}

/**
 * The durable workflows of the modules (ADR-0012): a module registers each
 * of its workflows here when it starts (`onModuleInit`), as it registers its
 * scheduled work with the tick. The worker hands them all to the library
 * before it launches it; the API only enqueues by name and runs none.
 * Registering runs nothing and opens nothing.
 */
@Injectable()
export class WorkflowRegistry {
  private readonly list: WorkflowDefinition[] = [];

  register(definition: WorkflowDefinition): void {
    const name = workflowNameOf(definition);
    if (this.list.some((one) => workflowNameOf(one) === name)) {
      throw new DuplicateWorkflowError(name);
    }
    this.list.push(definition);
  }

  definitions(): readonly WorkflowDefinition[] {
    return this.list;
  }
}
