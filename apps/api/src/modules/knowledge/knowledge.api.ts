import type { Transaction } from '../../platform/database/index.ts';
import type { PreparationReport } from './internal/preparation.ts';

/**
 * The public interface of the knowledge module: Dossiers, their facts and
 * Stories (`KNW-*`). S1.11-01 brought forward the Dossier of facts and the
 * Place Story of S1.4-03 for the Places of a demo area; the rest of
 * Preparation — its workflow, budgets, the statement check — stays there.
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

export type { PreparationReport } from './internal/preparation.ts';

/**
 * Prepares what the guide knows of the Places of a city that have these
 * Wikidata items: their Dossiers, then their Place Stories in Russian and
 * English; what is done is not done again (S1.11-01). `recordings` names the
 * answers the doubles of the Sources serve, `null` for the Sources.
 */
export interface KnowledgePreparationApi {
  prepare(request: {
    readonly cityId: string;
    readonly items: readonly string[];
    readonly recordings: string | null;
    readonly now: Date;
  }): Promise<PreparationReport>;
}
export const KNOWLEDGE_PREPARATION_API = Symbol('KnowledgePreparationApi');
