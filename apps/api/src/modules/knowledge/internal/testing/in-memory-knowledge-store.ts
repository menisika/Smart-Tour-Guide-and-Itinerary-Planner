import type { Transaction } from '../../../../platform/database/index.ts';
import type {
  DossierState,
  KnowledgeStore,
  SourceToKeep,
  StoredFact,
  StoredSource,
  StoredStory,
} from '../knowledge-store.ts';
import type { StoryWriting } from '../stories/story-writing.ts';

/** The tables of the knowledge module in memory, for the tests of preparation and reading. */
export class InMemoryKnowledgeStore implements KnowledgeStore {
  readonly dossierRows = new Map<string, DossierState>();
  readonly sourceRows: (StoredSource & { placeId: string })[] = [];
  readonly factRows: (StoredFact & { placeId: string })[] = [];
  readonly storyRows = new Map<string, StoryWriting & { placeId: string; language: string }>();
  private next = 1;

  dossiers(placeIds: readonly string[]): Promise<ReadonlyMap<string, DossierState>> {
    return Promise.resolve(
      new Map(
        placeIds.flatMap((id) => {
          const row = this.dossierRows.get(id);
          return row === undefined ? [] : [[id, row] as const];
        }),
      ),
    );
  }

  storyLanguages(placeIds: readonly string[]): Promise<ReadonlyMap<string, ReadonlySet<string>>> {
    const out = new Map<string, Set<string>>();
    for (const row of this.storyRows.values()) {
      if (!placeIds.includes(row.placeId)) continue;
      out.set(row.placeId, (out.get(row.placeId) ?? new Set()).add(row.language));
    }
    return Promise.resolve(out);
  }

  saveDossier(
    placeId: string,
    sources: readonly SourceToKeep[],
    extraction: DossierState['extraction'],
    since: number | null,
  ): Promise<void> {
    for (const source of sources) {
      const exists = this.sourceRows.some(
        (row) =>
          row.placeId === placeId && row.kind === source.kind && row.language === source.language,
      );
      if (exists) continue;
      const sourceId = String(this.next++);
      const { facts, contentSha256: _hash, ...kept } = source;
      this.sourceRows.push({ ...kept, sourceId, placeId });
      for (const fact of facts) {
        this.factRows.push({
          factId: String(this.next++),
          sourceId,
          placeId,
          statements: fact.statements,
          quote: fact.quote,
          property: fact.property,
        });
      }
    }
    this.dossierRows.set(placeId, { extraction, since, verified: false });
    return Promise.resolve();
  }

  sources(placeId: string): Promise<readonly StoredSource[]> {
    return Promise.resolve(this.sourceRows.filter((row) => row.placeId === placeId));
  }

  facts(placeId: string): Promise<readonly StoredFact[]> {
    return Promise.resolve(this.factRows.filter((row) => row.placeId === placeId));
  }

  saveStory(placeId: string, language: string, writing: StoryWriting): Promise<void> {
    const key = `${placeId}|${language}`;
    if (!this.storyRows.has(key)) this.storyRows.set(key, { ...writing, placeId, language });
    return Promise.resolve();
  }

  stories(placeId: string): Promise<readonly StoredStory[]> {
    return Promise.resolve(
      [...this.storyRows.values()].flatMap((row) =>
        row.placeId === placeId && row.outcome === 'written'
          ? [
              {
                language: row.language,
                sentences: row.sentences,
                model: row.model,
                modelVersion: row.modelVersion,
                writtenOn: '2026-12-15',
                verified: false,
              },
            ]
          : [],
      ),
    );
  }

  relink(_tx: Transaction, _from: string, _to: string): Promise<boolean> {
    return Promise.resolve(false);
  }
}
