import type { ReactNode } from 'react';

/**
 * A row of a form: what is set, the control, and where the value came from
 * and when it was last checked.
 */
export function FormRow({
  label,
  control,
  from,
  note,
}: {
  readonly label: string;
  readonly control: ReactNode;
  /** The source of the value and the date it was last checked. */
  readonly from?: ReactNode;
  /** A line under the label. */
  readonly note?: string;
}) {
  return (
    <div className="cs-row">
      <span className="cs-row-label">
        {label}
        {note === undefined ? null : <small>{note}</small>}
      </span>
      <span className="cs-row-control">{control}</span>
      {from === undefined ? null : <span className="cs-row-from">{from}</span>}
    </div>
  );
}

/** The rows of a form, one under another. */
export const Form = ({ children }: { readonly children: ReactNode }) => (
  <div className="cs-form">{children}</div>
);

export interface Pair {
  readonly label: string;
  readonly value: ReactNode;
}

/** Pairs of a name and a value, read down. */
export function Details({ items }: { readonly items: readonly Pair[] }) {
  return (
    <dl className="cs-dl">
      {items.map((item) => (
        <div key={item.label}>
          <dt>{item.label}</dt>
          <dd>{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * A statement of the guide with where it comes from: the sentence in the
 * guide's face under a bar, then its source as pairs of a name and a value.
 */
export function Statement({
  quote,
  rows,
}: {
  readonly quote: string;
  readonly rows: readonly Pair[];
}) {
  return (
    <div className="cs-statement">
      <blockquote>{quote}</blockquote>
      <Details items={rows} />
    </div>
  );
}
