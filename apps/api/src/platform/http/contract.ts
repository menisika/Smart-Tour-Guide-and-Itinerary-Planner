import {
  applyDecorators,
  createParamDecorator,
  type ExecutionContext,
  HttpCode,
  RequestMapping,
  RequestMethod,
  SetMetadata,
} from '@nestjs/common';
import type { BodyOf, Endpoint, HttpMethod, ParamsOf, QueryOf } from '@promenade/contracts';
import type { Request } from 'express';

/** Where a route keeps the endpoint of `contracts` it serves. */
export const CONTRACT = Symbol('Contract');

/** Where the validated input of a request is kept for the handler. */
export const VALIDATED_INPUT = Symbol('ValidatedInput');

const methods: Readonly<Record<HttpMethod, RequestMethod>> = {
  GET: RequestMethod.GET,
  POST: RequestMethod.POST,
  PUT: RequestMethod.PUT,
  PATCH: RequestMethod.PATCH,
  DELETE: RequestMethod.DELETE,
};

/**
 * Binds a handler to an endpoint of `contracts`: the method, the path and the
 * status come from the definition, so the route cannot drift from what
 * clients and the OpenAPI document are told, and the request is validated
 * against its schemas before the handler runs (`ContractInterceptor`).
 *
 * ```ts
 * @Controller()
 * class CompatibilityController {
 *   @Contract(compatibilityEndpoint)
 *   report(@Input() input: InputOf<typeof compatibilityEndpoint>) { … }
 * }
 * ```
 *
 * The controller carries no path of its own.
 */
export function Contract(endpoint: Endpoint): MethodDecorator {
  return applyDecorators(
    RequestMapping({ path: endpoint.path, method: methods[endpoint.method] }),
    HttpCode(endpoint.status),
    SetMetadata(CONTRACT, endpoint),
  );
}

export interface InputOf<E extends Endpoint> {
  readonly params: ParamsOf<E>;
  readonly query: QueryOf<E>;
  readonly body: BodyOf<E>;
}

/** The request's input, as its endpoint's schemas parsed it. */
export const Input = createParamDecorator((_data: unknown, context: ExecutionContext): unknown => {
  const request = context.switchToHttp().getRequest<Request & { [VALIDATED_INPUT]?: unknown }>();
  return request[VALIDATED_INPUT];
});
