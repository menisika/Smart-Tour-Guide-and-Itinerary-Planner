import { placeKnowledgeEndpoint, type PlaceKnowledge } from '@promenade/contracts';

import { askEndpoint, type ApiAnswer } from './endpoint';

/**
 * What the screen of a Place asks the API (`KNW-4…8`, `KNW-15…17`), in the
 * types of `contracts`. A screen takes this interface, so that a test hands
 * it answers without a server. Nothing here throws.
 */
export interface KnowledgeApi {
  /** What the guide knows of a Place, read without a token. */
  place(placeId: string, signal?: AbortSignal): Promise<ApiAnswer<PlaceKnowledge>>;
}

/** What the guide knows, from the server this build talks to. */
export const knowledgeApi: KnowledgeApi = {
  place: (placeId, signal) =>
    askEndpoint(placeKnowledgeEndpoint, {
      params: { placeId },
      ...(signal === undefined ? {} : { signal }),
    }),
};
