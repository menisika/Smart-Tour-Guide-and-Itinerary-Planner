import type { ReactNode } from 'react';

import { Icon } from '../Icon.tsx';
import { Chip, Input, LinkButton, Select, type SelectProps } from './controls.tsx';
import type { Tone } from './marks.tsx';

/**
 * What narrows a list: a search, a few switches that are all in sight, and
 * how much is shown.
 */
export function Filters({
  name,
  search,
  chips = [],
  selects = [],
  summary,
  tools,
}: {
  readonly name: string;
  readonly search?: {
    readonly name: string;
    readonly hint: string;
    readonly value?: string;
    readonly onChange?: (value: string) => void;
  };
  readonly chips?: readonly {
    readonly label: string;
    readonly on: boolean;
    readonly count?: number | string;
    readonly onToggle?: (on: boolean) => void;
  }[];
  readonly selects?: readonly SelectProps[];
  readonly summary?: string;
  /** What stands after the summary: how the list is shown. */
  readonly tools?: ReactNode;
}) {
  return (
    <div className="cs-filters" role="group" aria-label={name}>
      {search === undefined ? null : (
        <Input
          name={search.name}
          hint={search.hint}
          icon="search"
          type="search"
          {...(search.value === undefined ? {} : { value: search.value })}
          {...(search.onChange === undefined ? {} : { onChange: search.onChange })}
        />
      )}
      {chips.map((chip) => (
        <Chip key={chip.label} {...chip} />
      ))}
      {selects.map((select) => (
        <Select key={select.name} {...select} />
      ))}
      {summary === undefined ? null : (
        <p className="cs-filters-sum" aria-live="polite">
          {summary}
        </p>
      )}
      {tools}
    </div>
  );
}

export interface TableColumn {
  /** The words of the head; empty for a column whose head shows nothing. */
  readonly label: string;
  /** A head that sorts is a control and says which way. */
  readonly sort?: 'ascending' | 'descending' | 'none';
  /** Numbers stand at the right. */
  readonly end?: boolean;
  /** As a CSS width. */
  readonly width?: string;
  /** What a screen reader says for a head that shows nothing. */
  readonly say?: string;
  /** Sorts by the column: its head is then a control. */
  readonly onSort?: () => void;
}

export interface TableRow {
  /** What tells the row from the others while the list changes; its place in the list without it. */
  readonly key?: string;
  /** The first cell names the row. */
  readonly cells: readonly ReactNode[];
  readonly is?: 'chosen' | 'off' | 'warn' | 'stop';
}

const SORT_SIGN = { ascending: 'chevronUp', descending: 'chevronDown', none: 'sort' } as const;

/**
 * A table. A head that sorts is a control and says which way; a row may be
 * chosen, struck out, or marked; the first cell of a row names it.
 */
export function Table({
  name,
  columns,
  rows,
  foot,
  tall = false,
}: {
  /** The caption, for a screen reader. */
  readonly name: string;
  readonly columns: readonly TableColumn[];
  readonly rows: readonly TableRow[];
  /** A last row that sums the others: its name over the first `span` columns, then a cell for each column left. */
  readonly foot?: {
    readonly label: string;
    readonly span: number;
    readonly cells: readonly ReactNode[];
  };
  /** Rows of two lines. */
  readonly tall?: boolean;
}) {
  const endOf = (i: number) => (columns[i]?.end === true ? 'is-end' : undefined);
  return (
    <table className={`cs-table${tall ? ' is-tall' : ''}`}>
      <caption className="tt-sr">{name}</caption>
      <thead>
        <tr>
          {columns.map((column, i) => (
            <th
              key={i}
              scope="col"
              className={endOf(i)}
              style={column.width === undefined ? undefined : { width: column.width }}
              aria-sort={column.sort}
            >
              {column.sort === undefined ? (
                column.label === '' ? (
                  <span className="tt-sr">{column.say}</span>
                ) : (
                  column.label
                )
              ) : (
                <button type="button" className="cs-sort" onClick={column.onSort}>
                  <span>{column.label}</span>
                  <Icon name={SORT_SIGN[column.sort]} size="small" />
                </button>
              )}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, r) => (
          <tr
            key={row.key ?? r}
            className={row.is === undefined ? undefined : `is-${row.is}`}
            aria-selected={row.is === 'chosen' ? true : undefined}
          >
            {row.cells.map((cell, i) =>
              i === 0 ? (
                <th key={i} scope="row" className={endOf(i)}>
                  {cell}
                </th>
              ) : (
                <td key={i} className={endOf(i)}>
                  {cell}
                </td>
              ),
            )}
          </tr>
        ))}
      </tbody>
      {foot === undefined ? null : (
        <tfoot>
          <tr>
            <th scope="row" colSpan={foot.span}>
              {foot.label}
            </th>
            {foot.cells.map((cell, i) => (
              <td key={i} className={endOf(i + foot.span)}>
                {cell}
              </td>
            ))}
          </tr>
        </tfoot>
      )}
    </table>
  );
}

/** The cell that names a row: a sign or a picture, a name, a line under it. */
export function NameCell({
  lead,
  name,
  note,
  go = true,
  onOpen,
}: {
  readonly lead?: ReactNode;
  readonly name: string;
  readonly note?: string;
  /** Whether the name opens what it names. */
  readonly go?: boolean;
  /** What opening it does. */
  readonly onOpen?: () => void;
}) {
  return (
    <span className="cs-name">
      {lead}
      {go ? (
        <LinkButton
          label={name}
          {...(note === undefined ? {} : { note })}
          {...(onOpen === undefined ? {} : { onClick: onOpen })}
        />
      ) : (
        <span className="cs-name-words">
          <span>{name}</span>
          {note === undefined || note === '' ? null : <small>{note}</small>}
        </span>
      )}
    </span>
  );
}

/** A number of a table, with what it counts. */
export function Num({ value, unit }: { readonly value: string | number; readonly unit?: string }) {
  return (
    <span className="cs-num">
      {value}
      {unit === undefined ? null : <small>{unit}</small>}
    </span>
  );
}

/** A share as a number and a short bar. */
export function ShareCell({
  share,
  text,
  is = 'quiet',
}: {
  /** From 0 to 1. */
  readonly share: number;
  readonly text: string;
  readonly is?: Tone;
}) {
  return (
    <span className={`cs-share is-${is}`}>
      <b>{text}</b>
      <i>
        <i style={{ width: `${String(Math.round(Math.min(1, share) * 100))}%` }} />
      </i>
    </span>
  );
}

/** The shapes of rows not yet there. */
export function Skeleton({ rows }: { readonly rows: number }) {
  return (
    <div className="cs-skel" aria-hidden="true">
      {Array.from({ length: rows }, (_, i) => (
        <i key={i} />
      ))}
    </div>
  );
}
