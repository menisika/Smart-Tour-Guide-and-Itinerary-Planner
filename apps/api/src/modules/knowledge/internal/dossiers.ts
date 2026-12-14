import { Injectable } from '@nestjs/common';

import type { Transaction } from '../../../platform/database/index.ts';
import type { KnowledgeApi } from '../knowledge.api.ts';

/**
 * The Dossiers of Places. None exists before S1.4-03 builds them, so there is
 * nothing to re-link: every call answers that no Dossier moved, and writes
 * nothing. S1.4-03 replaces the body with the move of the row of the Dossier.
 */
@Injectable()
export class Dossiers implements KnowledgeApi {
  relinkDossier(_tx: Transaction, _fromPlaceId: string, _toPlaceId: string): Promise<boolean> {
    return Promise.resolve(false);
  }
}
