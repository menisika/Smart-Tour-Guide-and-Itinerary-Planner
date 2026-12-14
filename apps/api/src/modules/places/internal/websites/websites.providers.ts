import { Inject, Injectable, type OnModuleInit, Optional, type Provider } from '@nestjs/common';

import { Database, UnitOfWork } from '../../../../platform/database/index.ts';
import {
  WORKFLOW_STARTER,
  WorkflowRegistry,
  type WorkflowStarter,
} from '../../../../platform/workflows/index.ts';
import type { JobLaunch } from '../../../../ports/job-launcher/index.ts';
import { WEB_PAGES, type WebPages } from '../../../../ports/web-pages/index.ts';
import { WEBSITES_API } from '../../places.api.ts';
import { PlacesBase } from '../base/places-base.ts';
import { FreshnessCheckStore } from '../freshness/freshness-check-store.ts';
import {
  WEBSITE_CHECK_ID,
  WEBSITE_CHECK_WORKFLOW,
  WebsiteCheck,
  type WebsiteCheckInput,
} from './website-check.ts';
import { readWebsiteHosts, type WebsiteHosts } from './website-data.ts';
import { WebsiteStore } from './website-store.ts';
import { WebsitesService } from './websites.service.ts';

/** The tables of the website check and of the list to check in person. */
export const WEBSITE_STORE = Symbol('WebsiteStore');
/** The list of hosts that are no Place's own website, read once. */
export const WEBSITE_HOSTS = Symbol('WebsiteHosts');

/**
 * Starts a run of the website Freshness Check (ADR-0012, point 3): enqueues
 * its workflow under the run's key — a second start with the key is the same
 * run — and starts the worker through the `JobLauncher` port. What the API
 * calls for a start by hand, and the check's job for the tick.
 */
export interface WebsiteCheckStart {
  start(
    runKey: string,
    now: Date,
  ): Promise<{ readonly workflowId: string; readonly launch: JobLaunch }>;
}
export const WEBSITE_CHECK_START = Symbol('WebsiteCheckStart');

/**
 * Registers the workflow of the website check with the registry of durable
 * workflows when the module starts — in every process; only the worker runs
 * it —, and starts it through the starter of workflows.
 */
@Injectable()
export class WebsiteCheckWorkflow implements OnModuleInit, WebsiteCheckStart {
  constructor(
    @Inject(WebsiteCheck) private readonly check: WebsiteCheck,
    @Optional() @Inject(WorkflowRegistry) private readonly registry: WorkflowRegistry | null = null,
    @Optional()
    @Inject(WORKFLOW_STARTER)
    private readonly starter: WorkflowStarter | null = null,
  ) {}

  onModuleInit(): void {
    this.registry?.register({
      ...WEBSITE_CHECK_WORKFLOW,
      run: (input, steps) => this.check.run(input as unknown as WebsiteCheckInput, steps),
    });
  }

  async start(
    runKey: string,
    now: Date,
  ): Promise<{ readonly workflowId: string; readonly launch: JobLaunch }> {
    if (this.starter === null) {
      throw new Error('This process starts no workflow: the website check is started by the API.');
    }
    const input: WebsiteCheckInput = { runKey, startedAt: now.toISOString() };
    const started = await this.starter.enqueueAndStart([
      {
        ...WEBSITE_CHECK_WORKFLOW,
        workflowId: `places.website-check@${runKey}`,
        input: { ...input },
      },
    ]);
    return { workflowId: started.workflowIds[0] ?? '', launch: started.launch };
  }
}

/** What the website check and the list to check in person add to the places module. */
export const websitesProviders: Provider[] = [
  {
    provide: WEBSITE_STORE,
    inject: [Database],
    useFactory: (database: Database) => new WebsiteStore(database),
  },
  {
    provide: WEBSITE_HOSTS,
    useFactory: (): (() => Promise<WebsiteHosts>) => {
      let read: Promise<WebsiteHosts> | null = null;
      return () => (read ??= readWebsiteHosts());
    },
  },
  {
    provide: WebsiteCheck,
    inject: [WEB_PAGES, WEBSITE_STORE, PlacesBase, UnitOfWork, Database, WEBSITE_HOSTS],
    useFactory: (
      pages: WebPages,
      store: WebsiteStore,
      base: PlacesBase,
      unitOfWork: UnitOfWork,
      database: Database,
      hosts: () => Promise<WebsiteHosts>,
    ) =>
      new WebsiteCheck({
        pages,
        store,
        base,
        unitOfWork,
        hosts,
        ran: (now) =>
          new FreshnessCheckStore(database).ran(WEBSITE_CHECK_ID, { state: 'succeeded' }, now),
      }),
  },
  WebsiteCheckWorkflow,
  { provide: WEBSITE_CHECK_START, useExisting: WebsiteCheckWorkflow },
  {
    provide: WEBSITES_API,
    inject: [Database, PlacesBase, WEBSITE_STORE, WEBSITE_HOSTS],
    useFactory: (
      database: Database,
      base: PlacesBase,
      store: WebsiteStore,
      hosts: () => Promise<WebsiteHosts>,
    ) => new WebsitesService({ database, base, store, hosts }),
  },
];

/** What of these the module offers outside it: the console's reads and answers. */
export const websitesExports = [WEBSITES_API];
