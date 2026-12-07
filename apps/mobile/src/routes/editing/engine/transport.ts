import { routeEditEndpoint } from '@promenade/contracts';

import { askEndpoint } from '../../../api/endpoint';
import type { EditTransport } from './engine';

/** The server that computes the edits needing the data of the city (`POST /api/routes/edits`). */
export const serverTransport: EditTransport = async (request) => {
  const answer = await askEndpoint(routeEditEndpoint, { body: request });
  if (answer.kind === 'ok') return { kind: 'ok', data: answer.data };
  if (answer.kind === 'refused') return { kind: 'refused', code: answer.code };
  return { kind: 'unreachable' };
};
