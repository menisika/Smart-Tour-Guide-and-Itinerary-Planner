import type { ErrorCode } from '@promenade/contracts';

/**
 * The HTTP status of every code of the registry. The record is complete by
 * type: a code added to `contracts` does not compile until it has a status
 * here.
 */
export const errorStatus: Readonly<Record<ErrorCode, number>> = {
  'request.invalid': 400,
  'request.not-found': 404,
  'request.too-large': 413,
  'request.too-many': 429,
  'client.version-missing': 400,
  'client.version-invalid': 400,
  // The status for "this client must be updated"; every client reads the code.
  'client.update-required': 426,
  'access.unauthenticated': 401,
  'access.refused': 403,
  'server.unexpected': 500,
  'server.busy': 503,

  // Planning (`packages/contracts/src/planning.ts`). The endpoints come with
  // `S1.1-07`, which may revisit these.
  'planning.invalid-request': 400,
  'planning.travel-mode-not-offered': 422,
  'planning.city-not-published': 422,
  'planning.outside-any-city': 422,
  'planning.unknown-place': 422,
  // The server could not answer in its time; like `server.busy`, it may on another try.
  'planning.timed-out': 503,

  // Places (`packages/contracts/src/city-version.ts`).
  'places.city-unknown': 404,
  'places.city-not-published': 409,

  // Runs of Route requests (`packages/contracts/src/route-runs.ts`).
  'planning.run-unknown': 404,
};
