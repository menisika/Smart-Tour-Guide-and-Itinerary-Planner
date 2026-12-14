import type { Transaction } from '../../platform/database/index.ts';

/**
 * The public interface of the knowledge module: Dossiers, their facts and
 * Stories (`KNW-*`). The module comes to life with the Dossier of S1.4-03;
 * until then it offers what the places module needs of it, and has nothing
 * to act on.
 */
export interface KnowledgeApi {
  /**
   * Moves the Dossier of one Place to another, in the caller's unit of work:
   * when a Place moved and the old one is closed (§4.3, edge cases; ADR-0031,
   * point 10), when a duplicate is merged, when a split gives a Dossier to
   * the Place split off (ADR-0030, point 2). A Place with no Dossier, or a
   * target that has one of its own, changes nothing. Answers whether a
   * Dossier moved.
   */
  relinkDossier(tx: Transaction, fromPlaceId: string, toPlaceId: string): Promise<boolean>;
}
export const KNOWLEDGE_API = Symbol('KnowledgeApi');
