import { Module } from '@nestjs/common';

import { IdentityModule } from '../../identity/index.ts';
import { PlacesModule } from '../../places/index.ts';
import { PlanningModule } from '../../planning/index.ts';
import { INVITATIONS_API } from '../party.api.ts';
import { PartyController } from './party.controller.ts';
import { PartyService } from './party.service.ts';
import { PartyStore } from './party.store.ts';

/**
 * The party module (S1.11-01): the Outing an Organizer plans with its Party,
 * the Invitation and the answers, the options planned for every member, the
 * votes and the choice. It plans through the planning module's interface,
 * reads a city's time zone through the places module's, and makes the
 * Organizer's record through the identity module's; it counts answers as
 * costly requests and writes through the unit of work, which the platform
 * offers the whole application.
 */
@Module({
  imports: [IdentityModule, PlacesModule, PlanningModule],
  controllers: [PartyController],
  providers: [PartyStore, PartyService, { provide: INVITATIONS_API, useExisting: PartyService }],
  exports: [INVITATIONS_API],
})
export class PartyModule {}
