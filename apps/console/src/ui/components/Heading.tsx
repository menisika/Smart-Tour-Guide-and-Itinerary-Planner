import { createElement, type ReactNode } from 'react';

/**
 * The level of a heading. The console's own pages start at 1; a component
 * shown on the components page starts under the page's own `h2`.
 */
export type HeadingLevel = 1 | 2 | 3 | 4 | 5 | 6;

/** One level down, as far as there are levels. */
export const below = (level: HeadingLevel): HeadingLevel =>
  level === 6 ? 6 : ((level + 1) as HeadingLevel);

export function Heading({
  level,
  className,
  id,
  children,
}: {
  readonly level: HeadingLevel;
  readonly className?: string;
  /** For what names itself by the heading: a dialog, a region. */
  readonly id?: string;
  readonly children: ReactNode;
}) {
  return createElement(
    `h${String(level)}`,
    { ...(className === undefined ? {} : { className }), ...(id === undefined ? {} : { id }) },
    children,
  );
}
