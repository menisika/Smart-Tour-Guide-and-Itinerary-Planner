/** The public interface of the knowledge module. Other code imports this file only. */
export { KnowledgeModule } from './internal/knowledge.module.ts';
export {
  KNOWLEDGE_API,
  KNOWLEDGE_NARRATION_API,
  KNOWLEDGE_PREPARATION_API,
  type KnowledgeNarrationApi,
  type NarrationReport,
  type KnowledgeApi,
  type KnowledgePreparationApi,
  type PreparationReport,
} from './knowledge.api.ts';
