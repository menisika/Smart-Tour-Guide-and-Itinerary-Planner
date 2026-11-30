import type { Locale } from '@promenade/i18n';

import raw from './sample.generated.json';

/**
 * The content the specimens are drawn with: the reference Outing of the
 * mockups, its Story and the marked samples, generated from `design/data` by
 * `pnpm design:build`. A city is data: a specimen takes the name of a Place
 * from here and never writes one.
 */
export type Localised = Readonly<Record<Locale, string>>;

export interface SampleStop {
  readonly order: number;
  readonly name: Localised;
  /** Clock times, "14:13". */
  readonly arrive: string;
  readonly leave: string;
  readonly arriveMin: number;
  readonly leaveMin: number;
  readonly legMetres: number;
  readonly legMinutes: number;
  readonly built: Localised;
  /** "Why it is here" (`RTE-9`). */
  readonly why: Localised;
  readonly heritage: boolean;
  /** The kind of Place; also the name of its icon. */
  readonly kind: string;
  readonly photo?: { readonly ratio: number; readonly author: string; readonly licence: string };
}

export const sample = raw;

export const stops: readonly SampleStop[] = raw.stops;
export const route = raw.route;
export const outingNow = raw.outingNow;
