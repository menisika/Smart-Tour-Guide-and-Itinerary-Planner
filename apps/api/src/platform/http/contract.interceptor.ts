import {
  type CallHandler,
  type ExecutionContext,
  Inject,
  Injectable,
  type NestInterceptor,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Endpoint } from '@promenade/contracts';
import type { Request } from 'express';
import { map, type Observable } from 'rxjs';
import type { z } from 'zod';

import { APP_CONFIG, type AppConfig } from '../config/app-config.ts';
import { ApiError } from './api-error.ts';
import { CONTRACT, VALIDATED_INPUT } from './contract.ts';

/**
 * Validates every request against the schemas of its endpoint before the
 * handler runs (ADR-0025, point 2), and — outside production — every answer
 * against the schema of its response.
 *
 * A route without an endpoint is refused with `server.unexpected`; a test
 * checks that there is none.
 */
@Injectable()
export class ContractInterceptor implements NestInterceptor {
  constructor(
    private readonly reflector: Reflector,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const endpoint = endpointOf(this.reflector, context);
    if (endpoint === undefined) {
      throw new Error(
        `${context.getClass().name}.${context.getHandler().name} is not bound to an endpoint of contracts: decorate it with @Contract(…).`,
      );
    }

    const request = context.switchToHttp().getRequest<Request & { [VALIDATED_INPUT]?: unknown }>();
    request[VALIDATED_INPUT] = {
      params: parse(endpoint.params, request.params, 'path parameters do'),
      query: parse(endpoint.query, request.query, 'query does'),
      body: endpoint.body === null ? undefined : parse(endpoint.body, request.body, 'body does'),
    };

    const answer = next.handle();
    if (!this.config.validateResponses) return answer;

    return answer.pipe(
      map((body: unknown) => {
        const checked = endpoint.response.safeParse(body);
        if (!checked.success) {
          // Our own mistake, not the client's: unexpected, with the detail in the log.
          throw new Error(
            `The answer of ${endpoint.method} ${endpoint.path} does not match its schema: ${describeIssues(checked.error)}`,
          );
        }
        return body;
      }),
    );
  }
}

export function endpointOf(reflector: Reflector, context: ExecutionContext): Endpoint | undefined {
  return reflector.get<Endpoint | undefined>(CONTRACT, context.getHandler());
}

/** `part` is the part of the request with its verb: "query does", "path parameters do". */
function parse(schema: z.ZodType, value: unknown, part: string): unknown {
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    throw new ApiError(
      'request.invalid',
      `The ${part} not match the schema of this endpoint: ${describeIssues(parsed.error)}`,
    );
  }
  return parsed.data;
}

/** Where and what, never the value itself: it may be personal. */
function describeIssues(error: z.ZodError): string {
  return error.issues
    .slice(0, 5)
    .map((issue) => `${issue.path.length === 0 ? '(root)' : issue.path.join('.')}: ${issue.code}`)
    .join('; ');
}
