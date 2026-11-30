import type { Locale } from '@promenade/i18n';
import type { ReactNode } from 'react';

export interface SpecimenContext {
  readonly lang: Locale;
  readonly theme: 'light' | 'dark';
}

/**
 * A component of the console as it stands in the console: a piece of a page,
 * at the width of a desk, on real content. Its title and its note come from
 * the design system's own list (`list.generated.json`), by `id`.
 */
export interface Specimen {
  /** The `id` of the specimen in design/system/specimens/console.js. */
  readonly id: string;
  readonly render: (context: SpecimenContext) => ReactNode;
}
