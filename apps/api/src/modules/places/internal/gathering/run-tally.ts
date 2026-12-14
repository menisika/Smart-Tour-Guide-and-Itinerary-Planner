import type { AttributeValue } from '@promenade/contracts';
import { closedStatuses } from '@promenade/contracts';

import type { RunLimits } from './routing-settings.ts';

/** What a run would write, by the sorts the console draws its bars of (ADR-0031, point 12). */
export interface RunWould {
  readonly closures: number;
  readonly kinds: number;
  readonly moves: number;
  readonly hours: number;
  readonly names: number;
  readonly other: number;
  readonly created: number;
}

/** The area of which a run would change the largest share. */
export interface AreaShare {
  readonly areaId: string;
  /** Places the area held before the run. */
  readonly places: number;
  /** Of those, the Places the run would change. */
  readonly changed: number;
  readonly perMille: number;
}

/** Whether a run passes its limits, and what it would have done. */
export interface RunVerdict {
  readonly hold: boolean;
  readonly closures: number;
  readonly area: AreaShare | null;
  readonly over: { readonly closures: boolean; readonly share: boolean };
  readonly would: RunWould;
  readonly limits: RunLimits;
}

function isClosed(value: AttributeValue): boolean {
  return typeof value === 'string' && (closedStatuses as readonly string[]).includes(value);
}

/**
 * What one run of the gathering writes as a change, tallied as it writes it
 * (ADR-0031, point 12): every value applied or proposed to a Curator for a
 * Place the base held before the run — not a confirmation, not a value said
 * before, not one kept as it is —, the Places it closes, the Places it moves
 * away from, and the Places it makes.
 *
 * Only Places that had a record before the run count: the first gathering of
 * a country, and the adoption of a Place loaded from a seed, write a Place's
 * first state, which changes nothing that was there.
 */
export class RunTally {
  private readonly changedPlaces = new Set<string>();
  private readonly closedPlaces = new Set<string>();
  private readonly movedPlaces = new Set<string>();
  private readonly bySort = { kinds: 0, hours: 0, names: 0, other: 0 };
  private created = 0;

  /**
   * @param before The Places that had a record before the run: what a change is of.
   * @param areaOf The area each of them lies in, the smallest one, or none.
   * @param statusOf The status each held before the run: a Place closed already is not closed again.
   */
  constructor(
    private readonly before: ReadonlySet<string>,
    private readonly areaOf: ReadonlyMap<string, string | null>,
    private readonly statusOf: ReadonlyMap<string, AttributeValue> = new Map(),
  ) {}

  /** A value applied or proposed for an attribute of a Place. */
  changed(placeId: string, attribute: string, value: AttributeValue): void {
    if (!this.before.has(placeId)) return;
    this.changedPlaces.add(placeId);
    if (attribute === 'status' && isClosed(value)) {
      if (!isClosed(this.statusOf.get(placeId) ?? null)) this.closedPlaces.add(placeId);
      else this.bySort.other += 1;
      return;
    }
    if (attribute === 'kindId') this.bySort.kinds += 1;
    else if (attribute === 'openingHours') this.bySort.hours += 1;
    else if (attribute.startsWith('name:')) this.bySort.names += 1;
    else this.bySort.other += 1;
  }

  /** A Place whose record of the map moved beyond the set distance: it is closed, and a new one is made. */
  moved(placeId: string): void {
    if (!this.before.has(placeId)) return;
    this.movedPlaces.add(placeId);
    this.changedPlaces.add(placeId);
  }

  /** Places the run makes: of new records, and of records that moved. */
  made(count: number): void {
    this.created += count;
  }

  /** The verdict against the limits. A run that changes nothing that was there is never held. */
  verdict(limits: RunLimits): RunVerdict {
    // A Place a record moved away from is closed too, but counted among the moves.
    const closedOnly = [...this.closedPlaces].filter((placeId) => !this.movedPlaces.has(placeId));
    const closures = this.closedPlaces.size;
    const placesOfArea = new Map<string, number>();
    for (const [placeId, areaId] of this.areaOf) {
      if (areaId === null || !this.before.has(placeId)) continue;
      placesOfArea.set(areaId, (placesOfArea.get(areaId) ?? 0) + 1);
    }
    const changedOfArea = new Map<string, number>();
    for (const placeId of this.changedPlaces) {
      const areaId = this.areaOf.get(placeId) ?? null;
      if (areaId === null) continue;
      changedOfArea.set(areaId, (changedOfArea.get(areaId) ?? 0) + 1);
    }
    const shares: AreaShare[] = [...changedOfArea]
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([areaId, changed]) => {
        const places = Math.max(placesOfArea.get(areaId) ?? 0, changed);
        return { areaId, places, changed, perMille: Math.floor((changed * 1000) / places) };
      });
    const counted = (share: AreaShare) => share.changed >= limits.areaShare.minimumPlaces;
    const over = (share: AreaShare) =>
      counted(share) && share.changed * 1000 > limits.areaShare.perMille * share.places;
    // The area shown is the worst of those the share counts in, else the worst of all.
    const worst = (among: readonly AreaShare[]): AreaShare | null =>
      among.reduce<AreaShare | null>(
        (best, share) =>
          best === null ||
          share.perMille > best.perMille ||
          (share.perMille === best.perMille && share.changed > best.changed)
            ? share
            : best,
        null,
      );
    const area = worst(shares.filter(counted)) ?? worst(shares);
    const overClosures = closures > limits.closures;
    const overShare = shares.some(over);
    return {
      hold: overClosures || overShare,
      closures,
      area,
      over: { closures: overClosures, share: overShare },
      would: {
        closures: closedOnly.length,
        moves: this.movedPlaces.size,
        created: this.created,
        ...this.bySort,
      },
      limits,
    };
  }
}
