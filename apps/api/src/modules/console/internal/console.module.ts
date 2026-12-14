import { Module } from '@nestjs/common';

import { KnowledgeModule } from '../../knowledge/index.ts';
import { PlacesModule } from '../../places/index.ts';
import { PlanningModule } from '../../planning/index.ts';
import { ConsoleActions } from './console-actions.ts';
import { ConsoleMeController } from './me.controller.ts';
import { ConsoleChangesController } from './proposed-changes/changes.controller.ts';
import { ConsolePlacesController } from './places/places.controller.ts';
import { ConsoleSourcesController } from './sources/sources.controller.ts';
import { ConsoleWebsitesController } from './sources/websites.controller.ts';

/**
 * The endpoints of the internal console (S1.3-05; ADR-0007, points 4 and 5):
 * every one internal, naming the role it needs, which the guard of
 * `platform/auth` checks against the database before the handler runs; every
 * one that changes something writes its entry of the audit log in the
 * transaction of its change (`ConsoleActions`). The work itself is the other
 * modules': the Places the places module's, the roles and the audit log the
 * identity module's — global, so that the guard finds them.
 */
@Module({
  imports: [PlacesModule, PlanningModule, KnowledgeModule],
  controllers: [
    ConsoleMeController,
    ConsolePlacesController,
    ConsoleSourcesController,
    ConsoleChangesController,
    ConsoleWebsitesController,
  ],
  providers: [ConsoleActions],
})
export class ConsoleModule {}
