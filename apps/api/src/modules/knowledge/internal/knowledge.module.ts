import { Module } from '@nestjs/common';

import { KNOWLEDGE_API } from '../knowledge.api.ts';
import { Dossiers } from './dossiers.ts';

/** Offers the module through `KNOWLEDGE_API`; its tables, from S1.4-03, stay inside. */
@Module({
  providers: [Dossiers, { provide: KNOWLEDGE_API, useExisting: Dossiers }],
  exports: [KNOWLEDGE_API],
})
export class KnowledgeModule {}
