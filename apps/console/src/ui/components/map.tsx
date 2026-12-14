import type { ReactNode } from 'react';

import type { IconName } from '../icons.generated.ts';
import { IconButton } from './controls.tsx';

/**
 * The map of the work on a Place, flat and north up: a pane with the tools of
 * the work as a column of keys, a legend, and the attribution of the map in
 * sight.
 */
export function MapPane({
  children,
  tools,
  legend = [],
  note,
  credit,
}: {
  /** The map itself. */
  readonly children: ReactNode;
  readonly tools?: ReactNode;
  readonly legend?: readonly {
    readonly mark: 'edge' | 'entrance' | 'place' | 'chosen' | 'off' | 'radius' | 'parking';
    readonly label: string;
  }[];
  /** What stops the work, over the map. */
  readonly note?: string;
  /** The attribution of the map. */
  readonly credit: string;
}) {
  return (
    <figure className="cs-map">
      {children}
      {tools === undefined ? null : <div className="cs-map-tools">{tools}</div>}
      {legend.length === 0 ? null : (
        <ul className="cs-map-legend">
          {legend.map((item) => (
            <li key={item.label}>
              <i className={`is-${item.mark}`} />
              {item.label}
            </li>
          ))}
        </ul>
      )}
      {note === undefined ? null : <p className="cs-map-note">{note}</p>}
      <figcaption>{credit}</figcaption>
    </figure>
  );
}

/** The tools of a map, as columns of keys; the one in use is filled. */
export function MapTools({
  groups,
}: {
  readonly groups: readonly (readonly {
    readonly icon: IconName;
    readonly name: string;
    readonly on?: boolean;
    /** Taking the tool up. */
    readonly onUse?: () => void;
  }[])[];
}) {
  return groups.map((group, i) => (
    <span key={i} className="cs-map-group">
      {group.map((tool) => (
        <IconButton
          key={tool.name}
          icon={tool.icon}
          name={tool.name}
          {...(tool.on === undefined ? {} : { on: tool.on })}
          {...(tool.onUse === undefined ? {} : { onClick: tool.onUse })}
        />
      ))}
    </span>
  ));
}

interface Point {
  readonly x: number;
  readonly y: number;
}

/** A side of the drawing that the ground is laid out in: a block and its street. */
const BLOCK = 112;
const STREET = 20;

/**
 * The ground of the map in its own colours: blocks of houses between
 * streets, some of the blocks green. It stands for the map until the console draws the real one
 * (the live map is a work package of its own); it shows no real place.
 */
function Ground({ width, height }: { readonly width: number; readonly height: number }) {
  const blocks: ReactNode[] = [];
  for (let row = 0; row * BLOCK < height; row += 1) {
    for (let col = 0; col * BLOCK < width; col += 1) {
      const x = col * BLOCK + STREET / 2;
      const y = row * BLOCK + STREET / 2;
      const side = BLOCK - STREET;
      // A fixed, uneven choice: which blocks are green is the same on every load.
      const green = (col * 7 + row * 5) % 6 === 1;
      blocks.push(
        green ? (
          <rect
            key={`${String(col)}-${String(row)}`}
            className="cs-m-green"
            x={x}
            y={y}
            width={side}
            height={side}
            rx={6}
          />
        ) : (
          <g key={`${String(col)}-${String(row)}`}>
            <rect className="cs-m-block" x={x} y={y} width={side} height={side} rx={6} />
            <rect
              className="cs-m-building"
              x={x + 8}
              y={y + 8}
              width={side / 2 - 12}
              height={side - 16}
              rx={3}
            />
            <rect
              className="cs-m-building"
              x={x + side / 2 + 4}
              y={y + 8}
              width={side / 2 - 12}
              height={side / 2 - 10}
              rx={3}
            />
          </g>
        ),
      );
    }
  }
  return (
    <>
      <rect className="cs-m-street" width={width} height={height} />
      {blocks}
    </>
  );
}

/**
 * The work on a Place on the ground of the map: its boundary with the points
 * that shape it, its Entrances, what is nested in it, and the circle in which
 * a Story starts. Everything is placed in pixels of the drawing.
 */
export function WorkMap({
  label,
  width,
  height,
  boundary = [],
  handles = true,
  entrances = [],
  places = [],
  radius,
}: {
  /** What the map shows, for a screen reader. */
  readonly label: string;
  readonly width: number;
  readonly height: number;
  readonly boundary?: readonly (readonly [number, number])[];
  /** The boundary is being shaped: its points are handles. */
  readonly handles?: boolean;
  readonly entrances?: readonly Point[];
  /** Numbered marks. */
  readonly places?: readonly (Point & {
    readonly n: number | string;
    readonly is?: 'chosen' | 'off' | 'warn';
  })[];
  /** The circle in which a Story starts, its radius in pixels. */
  readonly radius?: Point & { readonly r: number };
}) {
  const outline =
    boundary.length === 0
      ? ''
      : `M${boundary.map(([x, y]) => `${String(x)} ${String(y)}`).join('L')}Z`;
  const at = (point: Point) => `translate(${String(point.x)} ${String(point.y)})`;
  return (
    <svg
      className="cs-map-ground"
      viewBox={`0 0 ${String(width)} ${String(height)}`}
      width={width}
      height={height}
      role="img"
      aria-label={label}
    >
      <Ground width={width} height={height} />
      {outline === '' ? null : (
        <>
          <path className="cs-m-area" d={outline} />
          <path className="cs-m-edge" d={outline} />
        </>
      )}
      {radius === undefined ? null : (
        <circle className="cs-m-radius" cx={radius.x} cy={radius.y} r={radius.r} />
      )}
      {handles
        ? boundary.map(([x, y]) => (
            <g key={`${String(x)}-${String(y)}`} className="cs-m-handle" transform={at({ x, y })}>
              <rect x={-3.5} y={-3.5} width={7} height={7} rx={1.5} />
            </g>
          ))
        : null}
      {entrances.map((entrance) => (
        <g
          key={`${String(entrance.x)}-${String(entrance.y)}`}
          className="cs-m-entrance"
          transform={at(entrance)}
        >
          <rect x={-8} y={-8} width={16} height={16} rx={5} />
          <path d="M-2.5 4.5v-8a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v8M-4.5 4.5h9" />
        </g>
      ))}
      {places.map((place) => (
        <g
          key={place.n}
          className={`cs-m-place${place.is === undefined ? '' : ` is-${place.is}`}`}
          transform={at(place)}
        >
          <circle r={11} />
          <text y={3.6} textAnchor="middle">
            {place.n}
          </text>
        </g>
      ))}
    </svg>
  );
}
