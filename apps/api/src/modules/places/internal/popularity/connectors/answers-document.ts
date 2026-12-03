import { canonicalJsonBytes } from '../../city-version/canonical-json.ts';
import type { SourceSnapshot, SourceSnapshots } from '../../sources/source-snapshots.ts';

/** What a document of answers may hold: JSON. */
export type AnswersContent = Parameters<typeof canonicalJsonBytes>[0];

/**
 * Keeps what a Source answered in one run as one document — one snapshot per
 * Source, as the manifest of a version names it. The bytes are canonical
 * JSON, so that the same answers are the same snapshot whenever they are
 * read.
 */
export function keepAnswers(
  snapshots: SourceSnapshots,
  request: {
    readonly sourceId: string;
    /** Where the answers came from. */
    readonly address: string;
    /** The day they were read, `YYYY-MM-DD`. */
    readonly day: string;
    readonly content: AnswersContent;
  },
): Promise<SourceSnapshot> {
  return snapshots.keep({
    sourceId: request.sourceId,
    address: request.address,
    file: { content: canonicalJsonBytes(request.content) },
    mediaType: 'application/json',
    extension: 'json',
    upstreamDate: request.day,
    licence: 'open',
  });
}
