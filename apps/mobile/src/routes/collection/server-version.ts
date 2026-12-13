import { routeVersionEndpoint } from '@promenade/contracts';

import { askEndpoint } from '../../api/endpoint';
import type { ServerVersionRead } from './server-lines';

/**
 * A version of a Route of the person as the server holds it, read through the
 * endpoint every client has (`GET /api/routes/:routeId/versions/:versionId`),
 * with the token of the person this device holds. `null` for any answer but
 * the version.
 */
export const serverVersion: ServerVersionRead = async (routeId, versionId) => {
  const answer = await askEndpoint(routeVersionEndpoint, { params: { routeId, versionId } });
  return answer.kind === 'ok' ? answer.data : null;
};
