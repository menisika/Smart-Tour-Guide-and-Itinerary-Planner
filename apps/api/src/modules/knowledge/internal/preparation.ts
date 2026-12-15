/**
 * What the guide knows of the Places of a demo area, prepared once
 * (S1.11-01; `KNW-1`, `KNW-4…8`, `KNW-20`): for each Place with a Wikidata
 * item, its Dossier — the facts of its item's claims, and those a model takes
 * from the lead of its articles in Russian and English —, then its Place
 * Story in each language, written by a model from that Dossier alone.
 *
 * What is done is not done again: a Place with a Dossier whose articles are
 * read asks its Sources nothing, and a Story kept — written or withheld — is
 * not written again, so a second run changes nothing and calls no model.
 *
 * With no model — none configured, no key, or a limit of a free tier spent —
 * a Dossier keeps the facts of its item's claims and waits for the facts of
 * its articles, and no Story is written: the run says so, keeps what it did,
 * and the next one goes on from there (ADR-0004, point 12; `NFR-11`).
 */
import type { PlaceCardsApi } from '../../places/index.ts';
import {
  type LanguageModel,
  LanguageModelAnswerError,
  LanguageModelUnavailableError,
} from '../../../ports/language-model/language-model.port.ts';
import { RecordingNotFoundError } from '../../../ports/replay/recording-store.ts';
import { claimFacts, namedItems, yearOf } from './dossier/claim-facts.ts';
import { extractFacts } from './dossier/extraction.ts';
import type { FactToKeep, KnowledgeStore, SourceToKeep } from './knowledge-store.ts';
import {
  itemUrl,
  readArticles,
  readEntities,
  sha256Of,
  STORY_LANGUAGES,
  type StoryLanguage,
  WIKIDATA_LICENCE,
  WIKIPEDIA_LICENCE,
} from './sources/encyclopedia.ts';
import { type DossierFact, writeStory } from './stories/story-writing.ts';

/** At most this many facts of a Dossier are given to the writer of a Story. */
export const MOST_FACTS_FOR_A_STORY = 40;

/** What one preparation did. */
export interface PreparationReport {
  readonly cityId: string;
  readonly asked: number;
  readonly unknownItems: readonly string[];
  readonly dossiers: {
    readonly before: number;
    readonly compiled: number;
    readonly waitingForModel: number;
    readonly factsAdmitted: number;
    readonly factsRejected: number;
  };
  readonly stories: {
    readonly before: number;
    readonly written: number;
    readonly withheld: number;
    readonly noFacts: number;
    readonly sentencesRejected: number;
  };
  /** The models that answered; each artefact keeps its version. */
  readonly models: readonly string[];
  /** Why no model answered, once it did not; `null` when every call was answered. */
  readonly modelGone: string | null;
  /** Places left to the next run, with why. */
  readonly failed: readonly string[];
  /** Why the run ended before its last Place — a Source that did not answer — or `null`. */
  readonly stopped: string | null;
  readonly requests: Readonly<
    Record<string, { readonly sent: number; readonly throttled: number; readonly failed: number }>
  >;
}

export interface PreparationParts {
  readonly places: PlaceCardsApi;
  readonly store: KnowledgeStore;
  readonly model: LanguageModel;
}

function isSourceUnavailable(error: unknown): error is Error {
  return error instanceof Error && error.name.startsWith('Source');
}

/** The statement of a fact for a Story in `language`: its own, or the other one. */
function statementFor(
  statements: Readonly<Partial<Record<string, string>>>,
  language: StoryLanguage,
): string | null {
  return statements[language] ?? Object.values(statements).find((one) => one !== undefined) ?? null;
}

export class KnowledgePreparation {
  constructor(private readonly parts: PreparationParts) {}

  async prepare(request: {
    readonly cityId: string;
    readonly items: readonly string[];
    readonly recordings: string | null;
    readonly now: Date;
  }): Promise<PreparationReport> {
    const { places, store, model } = this.parts;
    const found = await places.placesWithItems(request.cityId, request.items);
    const knownItems = new Set(found.map((place) => place.item));
    const unknownItems = [...new Set(request.items)].filter((item) => !knownItems.has(item)).sort();
    const placeIds = found.map((place) => place.placeId);
    const wikimedia = await places.wikimedia(request.recordings);
    const today = request.now.toISOString().slice(0, 10);

    const dossiersBefore = await store.dossiers(placeIds);
    const pending = found.filter(
      (place) => dossiersBefore.get(place.placeId)?.extraction !== 'done',
    );
    let compiled = 0;
    let waitingForModel = 0;
    let factsAdmitted = 0;
    let factsRejected = 0;
    const gone: { why: string | null } = { why: null };
    const models = new Set<string>();
    const failed: string[] = [];
    let stopped: string | null = null;

    // The replay adapter with no recording for a request is a model that does not answer it.
    const noModel = (error: unknown): boolean => {
      if (
        error instanceof LanguageModelUnavailableError ||
        error instanceof RecordingNotFoundError
      ) {
        gone.why ??=
          error instanceof RecordingNotFoundError
            ? 'No language model answers: the replay adapter has no recording of the request'
            : error.message;
        return true;
      }
      return false;
    };

    try {
      if (pending.length > 0) {
        const entities = await readEntities(
          wikimedia,
          pending.map((place) => place.item),
          'labels|sitelinks|claims|info',
        );
        const labels = await readEntities(
          wikimedia,
          [...entities.values()].flatMap((entity) => namedItems(entity)),
          'labels',
        );
        const articles = new Map<StoryLanguage, Awaited<ReturnType<typeof readArticles>>>();
        for (const language of STORY_LANGUAGES) {
          const titles = [...entities.values()].flatMap((entity) => {
            const title = entity.articles[language];
            return title === undefined ? [] : [title];
          });
          articles.set(language, await readArticles(wikimedia, language, titles));
        }

        for (const place of pending) {
          const entity = entities.get(place.item);
          if (entity === undefined) {
            failed.push(`${place.item}: Wikidata has no such item`);
            continue;
          }
          const sources: SourceToKeep[] = [];
          const had = dossiersBefore.has(place.placeId);
          const kept = new Set(
            had
              ? (await store.sources(place.placeId)).map((one) => `${one.kind}|${one.language}`)
              : [],
          );
          const claims = claimFacts(entity, labels, STORY_LANGUAGES);
          if (!had && claims.length > 0) {
            sources.push({
              kind: 'wikidata',
              language: '',
              title: entity.labels.en ?? entity.labels.ru ?? entity.item,
              url: itemUrl(entity.item),
              revision: entity.revision,
              revisedOn: entity.revisedOn,
              retrievedOn: today,
              ...WIKIDATA_LICENCE,
              contentSha256: sha256Of(JSON.stringify(entity.claims)),
              facts: claims.map((fact): FactToKeep => ({
                statements: fact.statements,
                quote: null,
                property: fact.property,
                model: null,
                modelVersion: null,
              })),
            });
            factsAdmitted += claims.length;
          }
          let extraction: 'done' | 'waiting-for-model' = 'done';
          for (const language of STORY_LANGUAGES) {
            const title = entity.articles[language];
            const article = title === undefined ? undefined : articles.get(language)?.get(title);
            if (article === undefined || kept.has(`wikipedia|${language}`)) continue;
            if (gone.why !== null) {
              extraction = 'waiting-for-model';
              continue;
            }
            try {
              const extracted = await extractFacts(model, article);
              models.add(extracted.model);
              factsRejected += extracted.rejected;
              if (extracted.admitted.length === 0) continue;
              factsAdmitted += extracted.admitted.length;
              sources.push({
                kind: 'wikipedia',
                language,
                title: article.title,
                url: article.url,
                revision: article.revision,
                revisedOn: article.revisedOn,
                retrievedOn: today,
                ...WIKIPEDIA_LICENCE,
                contentSha256: sha256Of(article.text),
                facts: extracted.admitted.map((fact) => ({
                  statements: { [language]: fact.statement },
                  quote: fact.quote,
                  property: null,
                  model: extracted.model,
                  modelVersion: extracted.modelVersion,
                })),
              });
            } catch (error) {
              if (noModel(error)) {
                extraction = 'waiting-for-model';
                continue;
              }
              if (!(error instanceof LanguageModelAnswerError)) throw error;
              failed.push(`${place.item} (${language}): ${error.message}`);
              extraction = 'waiting-for-model';
            }
          }
          const since =
            (entity.claims['P571'] ?? []).map(yearOf).find((one) => one !== null) ?? null;
          await store.saveDossier(place.placeId, sources, extraction, since, request.now);
          compiled += 1;
          if (extraction === 'waiting-for-model') waitingForModel += 1;
        }
      }
    } catch (error) {
      if (!isSourceUnavailable(error)) throw error;
      stopped = error.message;
    }

    // Stories: from a Dossier whose articles are read, once per language.
    const dossiers = await store.dossiers(placeIds);
    const languagesBefore = await store.storyLanguages(placeIds);
    let storiesBefore = 0;
    let written = 0;
    let withheld = 0;
    let noFacts = 0;
    let sentencesRejected = 0;
    const cards = new Map<string, string>();
    for (const place of found) {
      const dossier = dossiers.get(place.placeId);
      const have = languagesBefore.get(place.placeId) ?? new Set<string>();
      storiesBefore += have.size;
      if (dossier?.extraction !== 'done') continue;
      const missing = STORY_LANGUAGES.filter((language) => !have.has(language));
      if (missing.length === 0) continue;
      const facts = await store.facts(place.placeId);
      if (facts.length === 0) {
        noFacts += 1;
        continue;
      }
      for (const language of missing) {
        if (gone.why !== null) break;
        const given: DossierFact[] = facts.slice(0, MOST_FACTS_FOR_A_STORY).flatMap((fact) => {
          const statement = statementFor(fact.statements, language);
          return statement === null ? [] : [{ factId: fact.factId, statement }];
        });
        const name = await this.nameOf(place.placeId, language, cards);
        try {
          const writing = await writeStory(model, name ?? place.item, language, given);
          models.add(writing.model);
          sentencesRejected += writing.rejected;
          await store.saveStory(place.placeId, language, writing, request.now);
          if (writing.outcome === 'written') written += 1;
          else withheld += 1;
        } catch (error) {
          if (noModel(error)) break;
          if (!(error instanceof LanguageModelAnswerError)) throw error;
          failed.push(`${place.item} (${language} Story): ${error.message}`);
        }
      }
    }

    return {
      cityId: request.cityId,
      asked: found.length,
      unknownItems,
      dossiers: {
        before: [...dossiersBefore.values()].filter((one) => one.extraction === 'done').length,
        compiled,
        waitingForModel,
        factsAdmitted,
        factsRejected,
      },
      stories: { before: storiesBefore, written, withheld, noFacts, sentencesRejected },
      models: [...models].sort(),
      modelGone: gone.why,
      failed,
      stopped,
      requests: wikimedia.requests(),
    };
  }

  /** The name of a Place in a language, or in its own, for the writer. */
  private async nameOf(
    placeId: string,
    language: StoryLanguage,
    cache: Map<string, string>,
  ): Promise<string | null> {
    const key = `${placeId}|${language}`;
    const cached = cache.get(key);
    if (cached !== undefined) return cached;
    const card = await this.parts.places.placeCard(placeId);
    const name =
      card?.names.find((one) => one.locale === language)?.name ?? card?.names[0]?.name ?? null;
    if (name !== null) cache.set(key, name);
    return name;
  }
}
