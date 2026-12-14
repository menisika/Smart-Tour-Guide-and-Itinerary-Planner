import type { Transaction } from '../../../../platform/database/index.ts';
import type { PlacesBase } from '../base/places-base.ts';
import { sameValue } from '../changes/attributes.ts';
import { ChangeRecords } from '../changes/change-records.ts';
import { SqlChangeStore } from '../changes/sql-change-store.ts';
import { linkKey } from '../matching/matcher.ts';
import type { CuratorDecisions } from './gathering-file.ts';
import type { SqlGatheringStore } from './sql-gathering-store.ts';

/** What writing a Curator's decisions did. */
export interface DecisionsWritten {
  /** Decisions written as change records. */
  readonly written: number;
  /** Decisions the Places held already: nothing written. */
  readonly held: number;
  /** Records the decisions name that no Place is linked to. */
  readonly unlinked: readonly string[];
}

function byText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * A Curator's decisions on the Places of a town, kept as data
 * (`gathering-file.ts`; S1.3-04): each one a Place does not hold already is
 * written as a Curator's edit, accepted as it is made, in one unit of work. A
 * Place is named by a record of a Source linked to it; a decision about a
 * record linked to no Place is reported, not written.
 */
export async function writeCuratorDecisions(
  parts: {
    readonly store: Pick<SqlGatheringStore, 'links'>;
    readonly base: PlacesBase;
    readonly unitOfWork: {
      run<Result>(work: (tx: Transaction) => Promise<Result>): Promise<Result>;
    };
  },
  decisions: CuratorDecisions,
): Promise<DecisionsWritten> {
  const sourceIds = [...new Set(decisions.decisions.map((one) => one.place.sourceId))];
  const links = await parts.store.links(sourceIds);
  return parts.unitOfWork.run(async (tx) => {
    const store = new SqlChangeStore(tx, parts.base);
    const records = new ChangeRecords(store);
    let written = 0;
    let held = 0;
    const unlinked: string[] = [];
    for (const decision of decisions.decisions) {
      const key = linkKey(decision.place.sourceId, decision.place.recordId);
      const placeId = links.get(key)?.placeId;
      if (placeId === undefined) {
        unlinked.push(key);
        continue;
      }
      for (const [attribute, value] of Object.entries(decision.set).sort(([a], [b]) =>
        byText(a, b),
      )) {
        const holding = await store.holding(placeId, attribute);
        if (holding !== null && sameValue(holding.value, value)) {
          held += 1;
          continue;
        }
        await records.edit(placeId, attribute, value, {
          curatorId: null,
          note: decision.note ?? null,
        });
        written += 1;
      }
    }
    return { written, held, unlinked };
  });
}
