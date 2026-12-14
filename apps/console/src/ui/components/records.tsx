import type { ReactNode } from 'react';

import { Icon } from '../Icon.tsx';
import type { IconName } from '../icons.generated.ts';
import { Heading, type HeadingLevel } from './Heading.tsx';
import { LinkButton } from './controls.tsx';
import { Details, type Pair } from './forms.tsx';
import { TONE_SIGN, type Tone } from './marks.tsx';

/** The sign of a line that is so or not, by its tone. */
const LINE_SIGN: Readonly<Record<Tone, IconName>> = {
  ok: 'check',
  warn: 'warning',
  stop: 'alert',
  info: 'info',
  quiet: 'clock',
};

// ── Runs ─────────────────────────────────────────────────────────────────

export interface RunStep {
  readonly label: string;
  /** How many have passed it. */
  readonly value: string;
  /** The same, from 0 to 1. */
  readonly share: number;
  readonly is: 'done' | 'now' | 'wait' | 'failed';
  /** Why it failed. */
  readonly note?: string;
}

/** A run through its steps: how many have passed each, and where it stands. */
export function Run({ steps }: { readonly steps: readonly RunStep[] }) {
  return (
    <ol className="cs-run">
      {steps.map((step) => (
        <li
          key={step.label}
          className={`is-${step.is}`}
          aria-current={step.is === 'now' ? 'step' : undefined}
        >
          <i>
            {step.is === 'done' ? <Icon name="check" size="small" /> : null}
            {step.is === 'failed' ? <Icon name="alert" size="small" /> : null}
            {step.is === 'now' ? <span className="tt-spinner" /> : null}
          </i>
          <span className="cs-run-label">{step.label}</span>
          {step.value === '' ? null : <b>{step.value}</b>}
          <u>
            <u style={{ width: `${(Math.min(1, step.share) * 100).toFixed(0)}%` }} />
          </u>
          {step.note === undefined ? null : <small>{step.note}</small>}
        </li>
      ))}
    </ol>
  );
}

/**
 * What has to hold before something is done: each line is so or not, in
 * words, with its way out beside it.
 */
export function Checklist({
  items,
}: {
  readonly items: readonly {
    readonly is: Tone;
    readonly lead: string;
    readonly rest?: string;
    readonly tool?: ReactNode;
  }[];
}) {
  return (
    <ul className="cs-checks">
      {items.map((item) => (
        <li key={item.lead} className={`is-${item.is}`}>
          <Icon name={LINE_SIGN[item.is]} size="small" />
          <span>
            <b>{item.lead}</b>
            {item.rest === undefined ? null : ` ${item.rest}`}
          </span>
          {item.tool}
        </li>
      ))}
    </ul>
  );
}

/** A note inside a pane: what follows from a state, in a line or two. */
export function Notice({
  icon,
  lead,
  rest,
  is = 'info',
  tools,
}: {
  readonly icon?: IconName;
  readonly lead: string;
  readonly rest?: ReactNode;
  readonly is?: Tone;
  readonly tools?: ReactNode;
}) {
  return (
    <p className={`cs-notice is-${is}`} role="status">
      <Icon name={icon ?? TONE_SIGN[is] ?? 'info'} size="small" />
      <span>
        <b>{lead}</b>
        {rest === undefined ? null : <> {rest}</>}
      </span>
      {tools}
    </p>
  );
}

// ── Changes ──────────────────────────────────────────────────────────────

/**
 * An old value and the new one: the old struck through on the second ground,
 * the new in a full outline and heavier, told apart without colour.
 */
export function Diff({
  old,
  next,
  oldNote,
  nextNote,
  say,
  is,
}: {
  readonly old: string;
  readonly next: string;
  /** Where the old one stands. */
  readonly oldNote?: string;
  /** Where the new one comes from. */
  readonly nextNote?: string;
  readonly say: { readonly old: string; readonly next: string };
  readonly is?: 'serif' | 'code';
}) {
  return (
    <div className={`cs-diff${is === undefined ? '' : ` is-${is}`}`}>
      <p className="cs-diff-old">
        <small>
          {say.old}
          {oldNote === undefined ? null : ` · ${oldNote}`}
        </small>
        <del>{old}</del>
      </p>
      <Icon name="arrowRight" size="small" />
      <p className="cs-diff-new">
        <small>
          {say.next}
          {nextNote === undefined ? null : ` · ${nextNote}`}
        </small>
        <ins>{next}</ins>
      </p>
    </div>
  );
}

/** What happened to something, by time, the latest first. */
export function Timeline({
  entries,
}: {
  readonly entries: readonly {
    readonly at: string;
    /** The same moment for a machine, as `<time datetime>` reads it. */
    readonly dateTime?: string;
    readonly title: string;
    readonly note?: string;
    /** Who or what made it. */
    readonly by?: string;
    readonly body?: ReactNode;
    /** The control that undoes it. */
    readonly tools?: ReactNode;
    readonly is?: Tone | 'now';
  }[];
}) {
  return (
    <ol className="cs-timeline">
      {entries.map((entry, i) => (
        <li key={i} className={entry.is === undefined ? undefined : `is-${entry.is}`}>
          <time dateTime={entry.dateTime}>{entry.at}</time>
          <i />
          <div>
            <p>
              <b>{entry.title}</b>
              {entry.by === undefined ? null : <span>{entry.by}</span>}
            </p>
            {entry.note === undefined ? null : <small>{entry.note}</small>}
            {entry.body}
            {entry.tools === undefined ? null : <div className="cs-actions">{entry.tools}</div>}
          </div>
        </li>
      ))}
    </ol>
  );
}

/**
 * Two records beside each other, and what lies between them: a doubtful
 * match, two Places that may be one.
 */
export function PairOfRecords({
  sides,
  between,
  tools,
}: {
  readonly sides: readonly [RecordSide, RecordSide];
  readonly between: string;
  readonly tools?: ReactNode;
}) {
  const [a, b] = sides;
  return (
    <div className="cs-pair">
      <Side side={a} />
      <p className="cs-pair-between">{between}</p>
      <Side side={b} />
      {tools === undefined ? null : <div className="cs-actions">{tools}</div>}
    </div>
  );
}

export interface RecordSide {
  readonly kicker: string;
  readonly title: string;
  readonly rows: readonly Pair[];
}

const Side = ({ side }: { readonly side: RecordSide }) => (
  <div className="cs-pair-side">
    <small>{side.kicker}</small>
    <b>{side.title}</b>
    <Details items={side.rows} />
  </div>
);

// ── Lists ────────────────────────────────────────────────────────────────

export interface TreeRow {
  readonly lead: ReactNode;
  readonly name: string;
  readonly note?: string;
  readonly tags?: ReactNode;
  /** What opening it does. */
  readonly onOpen?: () => void;
}

const TreeLine = ({ row }: { readonly row: TreeRow }) => (
  <>
    {row.lead}
    <span className="cs-tree-words">
      <LinkButton
        label={row.name}
        {...(row.note === undefined ? {} : { note: row.note })}
        {...(row.onOpen === undefined ? {} : { onClick: row.onOpen })}
      />
    </span>
    {row.tags}
  </>
);

/** A Territory and what is nested in it. */
export function Tree({
  root,
  items,
}: {
  readonly root: TreeRow;
  readonly items: readonly TreeRow[];
}) {
  return (
    <ul className="cs-tree">
      <li>
        <TreeLine row={root} />
        <ul>
          {items.map((item, i) => (
            <li key={`${item.name} ${String(i)}`}>
              <TreeLine row={item} />
            </li>
          ))}
        </ul>
      </li>
    </ul>
  );
}

/** One item of a list from which something is chosen. */
export function ListItem({
  lead,
  title,
  note,
  tags,
  at,
  chosen = false,
  onClick,
}: {
  readonly lead?: ReactNode;
  readonly title: string;
  readonly note?: string;
  readonly tags?: ReactNode;
  /** A time beside it. */
  readonly at?: string;
  readonly chosen?: boolean;
  readonly onClick?: () => void;
}) {
  return (
    <li>
      <button
        type="button"
        className="cs-item"
        aria-current={chosen ? true : undefined}
        onClick={onClick}
      >
        {lead}
        <span className="cs-item-words">
          <b>{title}</b>
          {note === undefined || note === '' ? null : <small>{note}</small>}
        </span>
        {at === undefined ? null : <time>{at}</time>}
        {tags === undefined ? null : <span className="cs-item-tags">{tags}</span>}
      </button>
    </li>
  );
}

/** A list from which something is chosen, under the name of its group. */
export function List({
  name,
  title,
  tools,
  level = 3,
  children,
}: {
  /** What the list is, for a screen reader. */
  readonly name: string;
  /** The name of the group, shown over it. */
  readonly title?: string;
  /** What can be done to the whole group. */
  readonly tools?: ReactNode;
  readonly level?: HeadingLevel;
  readonly children: ReactNode;
}) {
  return (
    <>
      {title === undefined ? null : (
        <div className="cs-list-head">
          <Heading level={level} className="cs-list-title">
            {title}
          </Heading>
          {tools}
        </div>
      )}
      <ul className="cs-list" aria-label={name}>
        {children}
      </ul>
    </>
  );
}

/**
 * Opening hours as they resolve, day by day: a day is a line of twenty-four
 * hours with the open part filled and its times under it; a closed day and a
 * day nobody knows say so in words.
 */
export function Fortnight({
  name,
  days,
}: {
  readonly name: string;
  readonly days: readonly {
    readonly label: string;
    /** The open parts, in minutes of the day. */
    readonly open?: readonly (readonly [number, number])[];
    /** The times, or why there are none. */
    readonly note: string;
    readonly is?: 'today' | 'off' | 'unknown';
  }[];
}) {
  const share = (minutes: number) => `${((minutes / 1440) * 100).toFixed(1)}%`;
  return (
    <ol className="cs-fortnight" aria-label={name}>
      {days.map((day) => (
        <li key={day.label} className={day.is === undefined ? undefined : `is-${day.is}`}>
          <b>{day.label}</b>
          <i>
            {(day.open ?? []).map(([from, to]) => (
              <i key={from} style={{ left: share(from), width: share(to - from) }} />
            ))}
          </i>
          <small>{day.note}</small>
        </li>
      ))}
    </ol>
  );
}
