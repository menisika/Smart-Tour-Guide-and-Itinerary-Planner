import type { SourceLedger, SourceRunEntry, SourceRunLine } from '../source-ledger.ts';

/** The ledger of runs in memory, keeping the promises of `SqlSourceLedger` with nothing running. */
export class InMemorySourceLedger implements SourceLedger {
  private readonly kept: SourceRunLine[] = [];

  record(entry: SourceRunEntry): Promise<SourceRunLine> {
    const line: SourceRunLine = {
      ...entry,
      fullCopies: [...entry.fullCopies],
      failure: entry.failure === null ? null : entry.failure.slice(0, 2048),
      runId: String(this.kept.length + 1),
    };
    this.kept.push(line);
    return Promise.resolve(line);
  }

  recordMatching(
    runId: string,
    counts: { readonly matched: number; readonly unmatched: number },
  ): Promise<void> {
    const index = this.kept.findIndex((line) => line.runId === runId);
    const line = this.kept[index];
    if (line?.state === 'succeeded' && line.matched === null && line.unmatched === null) {
      this.kept[index] = { ...line, matched: counts.matched, unmatched: counts.unmatched };
    }
    return Promise.resolve();
  }

  lastSucceeded(sourceId: string, areaId: string): Promise<SourceRunLine | null> {
    return Promise.resolve(
      this.newestFirst().find(
        (line) =>
          line.sourceId === sourceId && line.areaId === areaId && line.state === 'succeeded',
      ) ?? null,
    );
  }

  lines(
    query: { readonly sourceId?: string; readonly areaId?: string; readonly limit?: number } = {},
  ): Promise<readonly SourceRunLine[]> {
    return Promise.resolve(
      this.newestFirst()
        .filter(
          (line) =>
            (query.sourceId === undefined || line.sourceId === query.sourceId) &&
            (query.areaId === undefined || line.areaId === query.areaId),
        )
        .slice(0, query.limit ?? 100),
    );
  }

  /** In the order the ledger answers: the newest first, a later line before an earlier one of the same moment. */
  private newestFirst(): SourceRunLine[] {
    return [...this.kept].sort(
      (a, b) =>
        b.finishedAt.getTime() - a.finishedAt.getTime() || Number(b.runId) - Number(a.runId),
    );
  }
}
