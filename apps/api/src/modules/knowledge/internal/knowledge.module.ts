import { Module } from '@nestjs/common';

import { APP_CONFIG, type AppConfig } from '../../../platform/config/app-config.ts';

import { Database, UnitOfWork } from '../../../platform/database/index.ts';
import { OBJECT_STORE, type ObjectStore } from '../../../ports/object-store/index.ts';
import {
  SPEECH_SYNTHESIS,
  type SpeechSynthesis,
} from '../../../ports/speech-synthesis/speech-synthesis.port.ts';
import {
  LANGUAGE_MODEL,
  type LanguageModel,
} from '../../../ports/language-model/language-model.port.ts';
import { PLACE_CARDS_API, type PlaceCardsApi, PlacesModule } from '../../places/index.ts';
import {
  KNOWLEDGE_API,
  KNOWLEDGE_NARRATION_API,
  KNOWLEDGE_PREPARATION_API,
} from '../knowledge.api.ts';
import { Dossiers } from './dossiers.ts';
import { KNOWLEDGE_STORE, type KnowledgeStore, SqlKnowledgeStore } from './knowledge-store.ts';
import { Narration } from './narration/narration.ts';
import { KnowledgePreparation } from './preparation.ts';
import { PlaceKnowledgeController } from './read-side/place-knowledge.controller.ts';
import { PlaceKnowledgeReader } from './read-side/place-knowledge.ts';

/** Offers the module through `KNOWLEDGE_API` and `KNOWLEDGE_PREPARATION_API`; its tables stay inside. */
@Module({
  imports: [PlacesModule],
  controllers: [PlaceKnowledgeController],
  providers: [
    {
      provide: KNOWLEDGE_STORE,
      inject: [Database, UnitOfWork],
      useFactory: (database: Database, unitOfWork: UnitOfWork) =>
        new SqlKnowledgeStore(database, unitOfWork),
    },
    Dossiers,
    { provide: KNOWLEDGE_API, useExisting: Dossiers },
    {
      provide: Narration,
      inject: [
        Database,
        PLACE_CARDS_API,
        KNOWLEDGE_STORE,
        SPEECH_SYNTHESIS,
        OBJECT_STORE,
        APP_CONFIG,
      ],
      useFactory: (
        database: Database,
        places: PlaceCardsApi,
        store: KnowledgeStore,
        speech: SpeechSynthesis,
        files: ObjectStore,
        config: AppConfig,
      ) => new Narration({ database, places, store, speech, files, voices: config.speech.voices }),
    },
    { provide: KNOWLEDGE_NARRATION_API, useExisting: Narration },
    {
      provide: PlaceKnowledgeReader,
      inject: [PLACE_CARDS_API, KNOWLEDGE_STORE, Narration],
      useFactory: (places: PlaceCardsApi, store: KnowledgeStore, narration: Narration) =>
        new PlaceKnowledgeReader(places, store, narration),
    },
    {
      provide: KNOWLEDGE_PREPARATION_API,
      inject: [PLACE_CARDS_API, KNOWLEDGE_STORE, LANGUAGE_MODEL],
      useFactory: (places: PlaceCardsApi, store: KnowledgeStore, model: LanguageModel) =>
        new KnowledgePreparation({ places, store, model }),
    },
  ],
  exports: [KNOWLEDGE_API, KNOWLEDGE_PREPARATION_API, KNOWLEDGE_NARRATION_API],
})
export class KnowledgeModule {}
