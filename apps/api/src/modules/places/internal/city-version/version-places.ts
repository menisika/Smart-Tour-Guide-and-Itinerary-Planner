import type { CityVersionPlace, Place, PlaceKind } from '@promenade/contracts';

import type { CombinedAccessRules, ResolvedHours } from '../../places.api.ts';
import { categoryOf } from '../sources/extract-rules.ts';
import type { FallbackRules } from './fallback-rules.ts';
import { fallbackThemeScores, tagFlags, themeScoresOf } from './fallback-scores.ts';

/**
 * The kind whose Places are stops only once a Curator has selected them
 * (`PLC-6`): the Venues. One that no Curator selected is in the version as
 * the place of a Break only (S1.1-10). The base says which Place is
 * selected; that the rule binds this kind and no other is said here, because
 * a kind carries no such attribute yet.
 */
export const KIND_SELECTED_BY_CURATOR = 'venue';

/** Everything the build has read about one Place of the base. */
export interface PlaceOfBase {
  readonly place: Place;
  /** Its hours over the horizon of the version, as `HoursApi` resolves them. */
  readonly hours: ResolvedHours;
  /** The Access Rules that bind it, its own and those of the Territories above it. */
  readonly access: CombinedAccessRules | null;
  /** The popularity value as the base holds it; nothing is cut here (ADR-0015, point 7). */
  readonly popularity: number;
  /**
   * True when no Source of popularity knows the Place: its value is the prior,
   * or 0 where nothing was composed for it, and says nothing of it (ADR-0015,
   * point 7, as amended on 4 December 2026).
   */
  readonly unknownPopularity: boolean;
  /** The day the Place was last checked, `YYYY-MM-DD`, or `null` when it never was. */
  readonly lastCheckedOn: string | null;
}

/** Why a Place of the base is not in the version. */
export type LeftOutReason =
  /** Kept in the base and shown to nobody. */
  | 'hidden'
  /** Closed for good: such a Place is never offered (specification §4.3). */
  | 'permanently-closed'
  /** Nested and manual: positioning cannot find it inside its Territory (§3.2). */
  | 'nested-and-manual'
  /** By the glossary a Place is named; this one has no name in any language. */
  | 'unnamed';

export interface LeftOutPlace {
  readonly placeId: string;
  readonly reason: LeftOutReason;
}

export interface VersionPlaces {
  /** The routable Places, in the order they were given: the order that numbers them in a matrix. */
  readonly places: CityVersionPlace[];
  /** The Places of the base the version does not hold, each with its reason. */
  readonly leftOut: LeftOutPlace[];
}

/** A Place names a kind the base does not keep: the build cannot say what it may be in a Route. */
export class UnknownKindOfPlaceError extends Error {
  constructor(
    readonly placeId: string,
    readonly kindId: string,
  ) {
    super(`The Place "${placeId}" is of the kind "${kindId}", which is not among the kinds read.`);
    this.name = 'UnknownKindOfPlaceError';
  }
}

/**
 * Whether a visit is known to cost money, for the Dealbreaker "no paid
 * entry". A price that is not known is not a price: most Places state none,
 * and none of them is paid for that. A visit is paid when a level — the Place
 * or a Territory above it — states a price above nothing, or asks for a
 * ticket without saying that the ticket is free.
 */
export function isPaidEntry(access: CombinedAccessRules | null): boolean {
  return (access?.levels ?? []).some(({ rules }) => {
    if (rules === null) return false;
    if (rules.price !== null) return rules.price.amountMinor > 0;
    return rules.ticketRequired === true;
  });
}

function leftOutReason(
  one: PlaceOfBase,
  rejectedAsStops: ReadonlySet<string>,
): LeftOutReason | null {
  const { place } = one;
  if (place.hidden) return 'hidden';
  if (place.status === 'permanently-closed') return 'permanently-closed';
  if (rejectedAsStops.has(place.placeId)) return 'nested-and-manual';
  if (place.names.length === 0) return 'unnamed';
  return null;
}

/**
 * Whether a Place is in the version as the place of a Break and nothing else:
 * a Venue no Curator has selected (`PLC-6`; S1.1-10). Planning offers a Break
 * at it and never makes it a stop.
 */
export function isBreakOnly(place: Pick<Place, 'kindId' | 'curatorSelected'>): boolean {
  return place.kindId === KIND_SELECTED_BY_CURATOR && !place.curatorSelected;
}

/**
 * The Places of a city as a version holds them (ADR-0010, point 4): the
 * routable ones only, each with what its kind lets it be in a Route, its
 * resolved hours, its flags and its scores.
 *
 * - **Role.** What a Place may be — a stop, the start or the finish only,
 *   shown near a Route — is what its kind says, and so is whether Routes
 *   leave it out unless asked (`PLC-5`). Nothing here knows a kind by name
 *   but the one rule of {@link KIND_SELECTED_BY_CURATOR}: a Venue no Curator
 *   selected keeps the role of its kind and is marked `breakOnly`, so that
 *   its hours still bound a Break there.
 * - **Hours.** The confidence is that of the Place's own hours; the intervals
 *   are what binds a visit, which a Territory above may do while the Place
 *   itself states nothing. Both are kept, as they are.
 * - **Status.** A Place closed for a time stays, with its status: whoever
 *   reads the version decides what that means for a Route and for a map. A
 *   Place closed for good is left out — it is never offered (§4.3).
 * - **Category.** What a person sees the Place as, read from its tags by
 *   {@link categoryOf} — the tags the base keeps, of a city made from an
 *   extract and of a seed alike; `null` where they say no more than the kind.
 *   Monotony is counted over it (ADR-0006, point 3).
 *
 * A pure function: the same Places, kinds and table give the same list.
 */
export function assembleVersionPlaces(input: {
  readonly kinds: readonly PlaceKind[];
  readonly places: readonly PlaceOfBase[];
  /** `TerritoriesApi.nestedPlacesRejectedAsStops` of the city. */
  readonly rejectedAsStops: ReadonlySet<string>;
  readonly rules: FallbackRules;
}): VersionPlaces {
  const kinds = new Map(input.kinds.map((kind) => [kind.kindId, kind]));
  const places: CityVersionPlace[] = [];
  const leftOut: LeftOutPlace[] = [];

  for (const one of input.places) {
    const { place, hours } = one;
    const kind = kinds.get(place.kindId);
    if (kind === undefined) throw new UnknownKindOfPlaceError(place.placeId, place.kindId);

    const reason = leftOutReason(one, input.rejectedAsStops);
    if (reason !== null) {
      leftOut.push({ placeId: place.placeId, reason });
      continue;
    }

    places.push({
      placeId: place.placeId,
      kindId: place.kindId,
      role: kind.role,
      excludedByDefault: kind.excludedByDefault,
      experience: place.experience,
      status: place.status,
      visitSeconds: place.typicalVisitSeconds,
      manual: place.manual,
      location: { latitude: place.location.latitude, longitude: place.location.longitude },
      names: place.names.map(({ locale, name, origin }) => ({ locale, name, origin })),
      hoursConfidence: hours.confidence,
      intervals:
        hours.intervals === null
          ? null
          : hours.intervals.map(({ opensAt, closesAt }) => ({ opensAt, closesAt })),
      flags: {
        ...tagFlags(input.rules, place.kindId, place.tags),
        inside: place.experience === 'inside',
        paidEntry: isPaidEntry(one.access),
      },
      themeScores: themeScoresOf(
        place.themeScores,
        fallbackThemeScores(input.rules, place.kindId, place.tags),
      ),
      categoryId: categoryOf(place.tags),
      popularity: one.popularity,
      unknownPopularity: one.unknownPopularity,
      breakOnly: isBreakOnly(place),
      lastCheckedOn: one.lastCheckedOn,
    });
  }

  return { places, leftOut };
}
