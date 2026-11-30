import type { CSSProperties } from 'react';

import type { Tone } from './marks.tsx';

/**
 * Numbers and small charts. A bar is ink; green is kept for "within" and
 * "done", red for what failed. A chart is one picture to a screen reader,
 * named with every value it shows.
 */

const percent = (share: number, digits = 1) => `${(Math.min(1, share) * 100).toFixed(digits)}%`;
const toneClass = (is: Tone | undefined) => (is === undefined ? undefined : `is-${is}`);

/** Key figures: the number in the face of numbers, what it counts above it, what follows under it. */
export function Figures({
  items,
}: {
  readonly items: readonly {
    readonly value: string;
    readonly unit?: string;
    readonly label: string;
    readonly note?: string;
    readonly is?: Tone;
  }[];
}) {
  return (
    <dl className="cs-figures">
      {items.map((item) => (
        <div key={item.label} className={toneClass(item.is)}>
          <dt>{item.label}</dt>
          <dd>
            <b>{item.value}</b>
            {item.unit === undefined ? null : <span>{item.unit}</span>}
          </dd>
          {item.note === undefined ? null : <dd className="cs-figures-note">{item.note}</dd>}
        </div>
      ))}
    </dl>
  );
}

export interface ChartItem {
  readonly label: string;
  readonly value: string;
  /** From 0 to 1. */
  readonly share: number;
  readonly is?: Tone;
}

const described = (name: string, items: readonly ChartItem[]) =>
  `${name}: ${items.map((item) => `${item.label} ${item.value}`).join('; ')}`;

/** A small bar chart, read across: a name, a bar, a value; `limit` is a line the bars are read against. */
export function Bars({
  name,
  items,
  limit,
}: {
  readonly name: string;
  readonly items: readonly ChartItem[];
  readonly limit?: { readonly share: number; readonly label: string };
}) {
  return (
    <div className="cs-bars" role="img" aria-label={described(name, items)}>
      {items.map((item) => (
        <div
          key={item.label}
          className={`cs-bars-row${item.is === undefined ? '' : ` is-${item.is}`}`}
        >
          <span>{item.label}</span>
          <i>
            <i style={{ width: percent(item.share) }} />
            {limit === undefined ? null : <u style={{ left: percent(limit.share) }} />}
          </i>
          <b>{item.value}</b>
        </div>
      ))}
      {limit === undefined ? null : (
        <p className="cs-bars-limit">
          <u />
          {limit.label}
        </p>
      )}
    </div>
  );
}

/** The same, read up: a few columns beside each other. */
export function Columns({
  name,
  items,
}: {
  readonly name: string;
  readonly items: readonly ChartItem[];
}) {
  return (
    <div className="cs-cols" role="img" aria-label={described(name, items)}>
      {items.map((item) => (
        <div key={item.label} className={toneClass(item.is)}>
          <b>{item.value}</b>
          <i style={{ '--v': Math.min(1, item.share).toFixed(3) } as CSSProperties} />
          <span>{item.label}</span>
        </div>
      ))}
    </div>
  );
}

/** How much of something is used or done, as one bar with its words; `parts` draws it in pieces. */
export function Meter({
  name,
  share,
  lead,
  rest,
  is = 'ok',
  parts,
}: {
  readonly name: string;
  /** From 0 to 1. */
  readonly share: number;
  readonly lead: string;
  readonly rest?: string;
  readonly is?: Tone;
  readonly parts?: readonly { readonly share: number; readonly is: Tone }[];
}) {
  return (
    <div className={`cs-meter is-${is}`}>
      <p>
        <b>{lead}</b>
        {rest === undefined ? null : <span>{rest}</span>}
      </p>
      <div
        role="progressbar"
        aria-label={name}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(share * 100)}
      >
        {(parts ?? [{ share, is }]).map((part, i) => (
          <i key={i} className={`is-${part.is}`} style={{ width: percent(part.share) }} />
        ))}
      </div>
    </div>
  );
}
