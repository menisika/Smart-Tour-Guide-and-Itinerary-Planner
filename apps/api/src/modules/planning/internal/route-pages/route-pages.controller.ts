import { Controller } from '@nestjs/common';
import {
  type RoutePageAddress,
  routePageAddressEndpoint,
  routePageEndpoint,
  type SharedRoute,
} from '@promenade/contracts';

import {
  ApiError,
  Caller,
  Contract,
  Input,
  type InputOf,
  type RequestCaller,
} from '../../../../platform/http/index.ts';
import { RoutePagesService } from './route-pages.service.ts';

/**
 * Route Pages over HTTP (`EDT-7`, `CAT-1`): the address of the page of a
 * Route of the person's collection, which the Route screen offers as the link
 * to share once the server holds the Route, and the Route a page shows, read
 * by anyone with the link and without a token.
 */
@Controller()
export class RoutePagesController {
  constructor(private readonly pages: RoutePagesService) {}

  @Contract(routePageAddressEndpoint)
  address(
    @Input() input: InputOf<typeof routePageAddressEndpoint>,
    @Caller() caller: RequestCaller,
  ): Promise<RoutePageAddress> {
    if (caller.personId === null) {
      throw new ApiError(
        'access.unauthenticated',
        'The page of a saved Route is read with a token.',
      );
    }
    return this.pages.address(caller.personId, input.params.routeId);
  }

  @Contract(routePageEndpoint)
  page(@Input() input: InputOf<typeof routePageEndpoint>): Promise<SharedRoute> {
    return this.pages.shared(input.params.pageId);
  }
}
