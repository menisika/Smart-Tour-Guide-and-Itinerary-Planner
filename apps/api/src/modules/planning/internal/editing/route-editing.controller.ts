import { Controller } from '@nestjs/common';
import { type RouteEditAnswer, routeEditEndpoint } from '@promenade/contracts';

import {
  Caller,
  Contract,
  Input,
  type InputOf,
  type RequestCaller,
} from '../../../../platform/http/index.ts';
import { RouteEditingService } from './route-editing.service.ts';

/**
 * `POST /api/routes/edits` (`EDT-1…5`): the edits of a saved Route that need
 * the data of the city — a Place from the map, a Custom Place, a rebuild
 * around the pinned Places — computed on the version the device sends, and
 * kept under an identifier until an entry of the journal adopts them
 * (ADR-0009, point 5, as amended on 6 December 2026).
 *
 * It needs no token, as a Route request does not (ADR-0019, point 1): the
 * edit is kept for nobody, and a person is made only by the entry that adopts
 * it. It is counted as a Route request of the caller (ADR-0028).
 */
@Controller()
export class RouteEditingController {
  constructor(private readonly editing: RouteEditingService) {}

  @Contract(routeEditEndpoint)
  edit(
    @Input() input: InputOf<typeof routeEditEndpoint>,
    @Caller() caller: RequestCaller,
  ): Promise<RouteEditAnswer> {
    return this.editing.edit(input.body, caller);
  }
}
