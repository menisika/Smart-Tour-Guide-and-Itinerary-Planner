import type { Locale } from '@promenade/i18n';
import type { ReactNode } from 'react';

export interface SpecimenContext {
  readonly lang: Locale;
  /** One of the states the design system lists for the component; `''` when it has none. */
  readonly variant: string;
}

/**
 * A component of the design system as it stands in the product: a small
 * piece of a screen, on real content. Its title, its note and its states come
 * from the design system's own list (`list.generated.json`), by `id`.
 */
export interface Specimen {
  /** The `id` of the specimen in design/system/specimens.js. */
  readonly id: string;
  /**
   * What stands behind the component, because glass is only glass over
   * something: the map, a photograph, or the solid page. `bare` is for a
   * specimen that draws a whole screen itself.
   */
  readonly backdrop: 'map' | 'photo' | 'page' | 'bare';
  readonly render: (context: SpecimenContext) => ReactNode;
}
