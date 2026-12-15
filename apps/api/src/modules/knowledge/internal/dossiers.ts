import { Inject, Injectable } from '@nestjs/common';

import type { Transaction } from '../../../platform/database/index.ts';
import type { KnowledgeApi } from '../knowledge.api.ts';
import { KNOWLEDGE_STORE, type KnowledgeStore } from './knowledge-store.ts';

/**
 * The Dossiers of Places, as the places module moves them: when a Place
 * moved, was merged or split, its Dossier, its sources, its facts and its
 * Stories go to the Place that takes its place, unless that one has a
 * Dossier of its own (§4.3, edge cases; ADR-0031, point 10).
 */
@Injectable()
export class Dossiers implements KnowledgeApi {
  constructor(@Inject(KNOWLEDGE_STORE) private readonly store: KnowledgeStore) {}

  relinkDossier(tx: Transaction, fromPlaceId: string, toPlaceId: string): Promise<boolean> {
    return this.store.relink(tx, fromPlaceId, toPlaceId);
  }
}
