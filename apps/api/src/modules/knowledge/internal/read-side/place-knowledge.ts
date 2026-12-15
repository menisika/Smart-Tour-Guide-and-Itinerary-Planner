import type { KnowledgeSource, PlaceKnowledge } from '@promenade/contracts';

import { ApiError } from '../../../../platform/http/index.ts';
import type { PlaceCardsApi } from '../../../places/index.ts';
import type { KnowledgeStore } from '../knowledge-store.ts';
import type { StoryNarration } from '../narration/narration.ts';

/**
 * What a person reads of a Place (S1.11-01, the read side of S1.4-09;
 * `KNW-4`, `KNW-15…17`): its card from the places module, and from the
 * Dossier every fact with its source and every Story kept as written.
 *
 * Every factual sentence of a Story given out cites facts given out with it,
 * and every fact names a source given out with it: a sentence whose fact is
 * gone — a Dossier corrected since — is given out as not factual rather than
 * pointing at nothing.
 */
export class PlaceKnowledgeReader {
  constructor(
    private readonly places: PlaceCardsApi,
    private readonly store: KnowledgeStore,
    private readonly narrations: {
      narrationsOf(
        placeId: string,
        stories: readonly {
          readonly language: string;
          readonly sentences: readonly { readonly text: string }[];
        }[],
      ): Promise<ReadonlyMap<string, StoryNarration>>;
    } = { narrationsOf: () => Promise.resolve(new Map()) },
  ) {}

  async read(placeId: string): Promise<PlaceKnowledge> {
    const card = await this.places.placeCard(placeId);
    if (card === null || card.names.length === 0) {
      throw new ApiError('knowledge.place-unknown', 'The base holds no such Place to read.');
    }
    const [dossier, storedSources, storedFacts, storedStories] = await Promise.all([
      this.store.dossiers([placeId]),
      this.store.sources(placeId),
      this.store.facts(placeId),
      this.store.stories(placeId),
    ]);
    const sources: KnowledgeSource[] = storedSources.map((source) => ({
      sourceId: source.sourceId,
      kind: source.kind,
      title: source.title,
      language: source.language === '' ? null : source.language,
      url: source.url,
      revision: source.revision,
      revisedOn: source.revisedOn,
      retrievedOn: source.retrievedOn,
      licence: source.licence,
      licenceUrl: source.licenceUrl,
    }));
    const sourceIds = new Set(sources.map((source) => source.sourceId));
    const facts = storedFacts
      .filter((fact) => sourceIds.has(fact.sourceId))
      .flatMap((fact) => {
        const statements = Object.entries(fact.statements).flatMap(([locale, text]) =>
          text === undefined || text.trim() === '' ? [] : [{ locale, text }],
        );
        return statements.length === 0
          ? []
          : [{ factId: fact.factId, statements, sourceId: fact.sourceId, quote: fact.quote }];
      });
    const factIds = new Set(facts.map((fact) => fact.factId));
    const narrations = await this.narrations.narrationsOf(placeId, storedStories);
    const verified = dossier.get(placeId)?.verified ?? false;
    return {
      placeId,
      kindId: card.kindId,
      names: card.names.map((name) => ({ locale: name.locale, name: name.name })),
      photo: card.photo,
      since: dossier.get(placeId)?.since ?? null,
      sources,
      facts,
      stories: storedStories.map((story) => ({
        language: story.language,
        sentences: story.sentences.map((sentence) => ({
          text: sentence.text,
          factIds: sentence.factIds.every((factId) => factIds.has(factId))
            ? [...sentence.factIds]
            : [],
        })),
        model: story.model,
        modelVersion: story.modelVersion,
        writtenOn: story.writtenOn,
        verified: story.verified && verified,
        narration: ((narration) =>
          narration === undefined
            ? null
            : {
                voice: narration.voice,
                sentences: narration.sentences.map((one) => ({ ...one })),
              })(narrations.get(story.language)),
      })),
    };
  }
}
