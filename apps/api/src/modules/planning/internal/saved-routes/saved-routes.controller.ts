import { Controller } from '@nestjs/common';
import {
  type RouteActionAnswer,
  routeActionEndpoint,
  type RouteVersion,
  routeVersionEndpoint,
  type SavedRoutes,
  savedRoutesEndpoint,
} from '@promenade/contracts';

import {
  ApiError,
  Caller,
  Contract,
  Input,
  type InputOf,
  type RequestCaller,
} from '../../../../platform/http/index.ts';
import { SavedRoutesService } from './saved-routes.service.ts';

/** The person of a request to an endpoint that needs one: the authentication guard refused any other. */
function personOf(caller: RequestCaller): string {
  if (caller.personId === null) {
    throw new ApiError('access.unauthenticated', 'Saved Routes are read and changed with a token.');
  }
  return caller.personId;
}

/**
 * Saved Routes over HTTP (`EDT-6`, `EDT-8`): the collection and a version,
 * read when a screen gains focus (ADR-0017, point 5), and the Route actions
 * of the web build, which has no journal. A phone changes its saved Routes
 * through `POST /api/journal`, which applies the same entries the same way.
 */
@Controller()
export class SavedRoutesController {
  constructor(private readonly savedRoutes: SavedRoutesService) {}

  @Contract(savedRoutesEndpoint)
  collection(@Caller() caller: RequestCaller): Promise<SavedRoutes> {
    return this.savedRoutes.collection(personOf(caller));
  }

  @Contract(routeVersionEndpoint)
  version(
    @Input() input: InputOf<typeof routeVersionEndpoint>,
    @Caller() caller: RequestCaller,
  ): Promise<RouteVersion> {
    return this.savedRoutes.version(personOf(caller), input.params.routeId, input.params.versionId);
  }

  @Contract(routeActionEndpoint)
  act(
    @Input() input: InputOf<typeof routeActionEndpoint>,
    @Caller() caller: RequestCaller,
  ): Promise<RouteActionAnswer> {
    return this.savedRoutes.applyAction(personOf(caller), input.body);
  }
}
