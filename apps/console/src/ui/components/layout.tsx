import type { ReactNode } from 'react';

import { Icon } from '../Icon.tsx';
import type { IconName } from '../icons.generated.ts';
import { Heading, type HeadingLevel } from './Heading.tsx';

/**
 * How the parts of a page stand: panes side by side, divided by a hairline
 * and not lifted as cards; blocks inside a pane; a component alone.
 */

const classes = (base: string, flags: Readonly<Record<string, boolean | undefined>>) =>
  [
    base,
    ...Object.entries(flags)
      .filter(([, on]) => on === true)
      .map(([name]) => `is-${name}`),
  ].join(' ');

/** Panes side by side: a list and what is chosen in it, an editor and its map. */
export function Split({
  columns,
  rows,
  children,
}: {
  /** The widths, as a grid template. */
  readonly columns: string;
  /** The heights, where the panes stand one under another. */
  readonly rows?: string;
  readonly children: ReactNode;
}) {
  return (
    <div
      className="cs-split"
      style={
        rows === undefined
          ? { gridTemplateColumns: columns }
          : { gridTemplateColumns: columns, gridTemplateRows: rows }
      }
    >
      {children}
    </div>
  );
}

export interface PaneProps {
  readonly title?: string;
  readonly note?: string;
  /** What can be done to what the pane shows, in its head. */
  readonly tools?: ReactNode;
  readonly children: ReactNode;
  /** What is done with what it shows, in a foot that stays. */
  readonly foot?: ReactNode;
  /** A body that goes to the edges: a table, a list, a map. */
  readonly flush?: boolean;
  /** The second ground: a pane about what is chosen elsewhere. */
  readonly quiet?: boolean;
  /** Space above a body that otherwise starts under the head. */
  readonly top?: boolean;
  readonly level?: HeadingLevel;
}

/** A pane: a head that stays, a body, and a foot for what is done with it. */
export function Pane({
  title,
  note,
  tools,
  children,
  foot,
  flush,
  quiet,
  top,
  level = 2,
}: PaneProps) {
  return (
    <section className={classes('cs-pane', { flush, quiet, top })}>
      {title === undefined && tools === undefined ? null : (
        <header className="cs-pane-head">
          <div>
            {title === undefined ? null : <Heading level={level}>{title}</Heading>}
            {note === undefined ? null : <p>{note}</p>}
          </div>
          {tools === undefined ? null : <div className="cs-actions">{tools}</div>}
        </header>
      )}
      <div className="cs-pane-body">{children}</div>
      {foot === undefined ? null : <footer className="cs-pane-foot">{foot}</footer>}
    </section>
  );
}

/** A part of a pane under its own small title; without a title, a part set apart. */
export function Block({
  title,
  note,
  tools,
  children,
  level = 3,
}: {
  readonly title?: string;
  readonly note?: string;
  readonly tools?: ReactNode;
  readonly children: ReactNode;
  readonly level?: HeadingLevel;
}) {
  return (
    <section className="cs-block">
      {title === undefined ? null : (
        <header>
          <Heading level={level}>{title}</Heading>
          {note === undefined ? null : <p>{note}</p>}
          {tools === undefined ? null : <div className="cs-actions">{tools}</div>}
        </header>
      )}
      {children}
    </section>
  );
}

/** The figures of a page, in a band under its head. */
export const Band = ({ children }: { readonly children: ReactNode }) => (
  <div className="cs-band">{children}</div>
);

/** The inner space of a pane whose body otherwise goes to its edges. */
export const Padded = ({ children }: { readonly children: ReactNode }) => (
  <div className="cs-pane-body">{children}</div>
);

/** Something kept at a height: a map above a list. */
export const Fixed = ({
  height,
  children,
}: {
  /** In pixels. */
  readonly height: number;
  readonly children: ReactNode;
}) => (
  <div className="cs-fixed" style={{ height }}>
    {children}
  </div>
);

/** A component standing alone, outside the shell: how the components page shows it. */
export function Sample({
  flush,
  narrow,
  children,
}: {
  /** To the edges. */
  readonly flush?: boolean;
  /** In a column, for what is read. */
  readonly narrow?: boolean;
  readonly children: ReactNode;
}) {
  return <div className={classes('cs cs-sample', { flush, narrow })}>{children}</div>;
}

/** A state that takes the place of content stands in the middle of its pane. */
export const Centred = ({ children }: { readonly children: ReactNode }) => (
  <div className="cs-empty">{children}</div>
);

/** A few things one under another, as one column of a row. */
export const Column = ({ children }: { readonly children: ReactNode }) => (
  <div className="cs-col">{children}</div>
);

/** Controls or marks side by side. */
export const Group = ({ children }: { readonly children: ReactNode }) => (
  <span className="cs-actions">{children}</span>
);

/** A line of words in a pane. */
export const Text = ({ children }: { readonly children: ReactNode }) => (
  <p className="cs-text">{children}</p>
);

/** Words said quietly: "none", "no data". */
export const Quiet = ({ children }: { readonly children: ReactNode }) => <small>{children}</small>;

/** A value that matters in a line. */
export const Strong = ({ children }: { readonly children: ReactNode }) => <b>{children}</b>;

/** Panes one under another, or a grid of them. */
export function Stack({
  template,
  along = 'rows',
  children,
}: {
  /** Rows or columns, as a grid template. */
  readonly template?: string;
  readonly along?: 'rows' | 'columns';
  readonly children: ReactNode;
}) {
  const style =
    template === undefined
      ? undefined
      : along === 'rows'
        ? { gridTemplateRows: template }
        : { gridTemplateColumns: template };
  return (
    <div className={`cs-stack is-${along}`} style={style}>
      {children}
    </div>
  );
}

/** A state that takes the place of content: what is so, and what can be done. */
export function State({
  icon,
  title,
  text,
  is,
  actions,
  level = 2,
}: {
  readonly icon: IconName;
  readonly title: string;
  readonly text?: string;
  readonly is?: 'error' | 'off';
  readonly actions?: ReactNode;
  readonly level?: HeadingLevel;
}) {
  return (
    <section
      className={`tt-state${is === undefined ? '' : ` is-${is}`}`}
      role={is === 'error' ? 'alert' : undefined}
    >
      <span className="tt-state-icon">
        <Icon name={icon} />
      </span>
      <Heading level={level}>{title}</Heading>
      {text === undefined ? null : <p>{text}</p>}
      {actions === undefined ? null : <div className="tt-state-actions">{actions}</div>}
    </section>
  );
}
