import { Controller, Inject } from '@nestjs/common';
import { type ConsoleMe, consoleMeEndpoint } from '@promenade/contracts';

import { Caller, Contract, type RequestCaller } from '../../../platform/http/index.ts';
import { ROLES_API, type RolesApi } from '../../identity/index.ts';
import { personOf } from './console-actions.ts';

/** Who is asking, for the console: the roles the database gives the person. */
@Controller()
export class ConsoleMeController {
  constructor(@Inject(ROLES_API) private readonly roles: RolesApi) {}

  @Contract(consoleMeEndpoint)
  async me(@Caller() caller: RequestCaller): Promise<ConsoleMe> {
    return { roles: [...(await this.roles.rolesOf(personOf(caller)))] };
  }
}
