import type {
  ConnectorFetch,
  FetchContext,
  SourceArea,
  SourceConnector,
  SourceLicence,
} from '../source-connector.ts';
import type { SourceRecord } from '../source-records.ts';

/**
 * What the double does when it is asked (ADR-0027, point 6): serve its
 * records, fail as an unreachable Source fails, never answer, or answer late.
 */
export type ConnectorMode =
  | { readonly kind: 'serve' }
  | { readonly kind: 'fail'; readonly reason?: string }
  | { readonly kind: 'time-out' }
  | { readonly kind: 'slow'; readonly delayMs: number };

/**
 * A double of the connector interface: it serves the records a test gives it
 * — the fixtures of a Source — or fails, times out or answers slowly when
 * told to. It reads no file and no service.
 */
export class ConnectorDouble<Record extends SourceRecord> implements SourceConnector<Record> {
  private mode: ConnectorMode = { kind: 'serve' };
  /** The contexts it was handed, in order. */
  readonly calls: { readonly area: SourceArea; readonly context: FetchContext<Record> }[] = [];

  constructor(
    readonly sourceId: string,
    readonly licence: SourceLicence,
    private records: readonly Record[],
    private readonly address = `https://${sourceId}.example.test/records`,
  ) {}

  /** Serves these records from the next fetch on. */
  serve(records: readonly Record[]): this {
    this.records = records;
    this.mode = { kind: 'serve' };
    return this;
  }

  behave(mode: ConnectorMode): this {
    this.mode = mode;
    return this;
  }

  async fetch(area: SourceArea, context: FetchContext<Record>): Promise<ConnectorFetch<Record>> {
    this.calls.push({ area, context });
    const mode = this.mode;
    if (mode.kind === 'fail') throw new Error(mode.reason ?? `${this.sourceId} is unavailable`);
    if (mode.kind === 'time-out') {
      // Never answers: the run gives it up when its time is out.
      await new Promise<never>((_, reject) => {
        context.signal.addEventListener(
          'abort',
          () => {
            reject(context.signal.reason as Error);
          },
          {
            once: true,
          },
        );
      });
    }
    if (mode.kind === 'slow') await new Promise((resolve) => setTimeout(resolve, mode.delayMs));
    return { records: this.records, fullCopies: [], address: this.address, upstreamDate: null };
  }
}
