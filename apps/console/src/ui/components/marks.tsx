import { Icon } from '../Icon.tsx';
import { icons, type IconName } from '../icons.generated.ts';

/** What a mark says beyond its words: the sign of a state comes with it. */
export type Tone = 'ok' | 'warn' | 'stop' | 'info' | 'quiet';

/** The sign each tone carries, so that a state is never told by colour alone. */
export const TONE_SIGN: Readonly<Record<Tone, IconName | undefined>> = {
  ok: 'check',
  warn: 'warning',
  stop: 'alert',
  info: 'info',
  quiet: undefined,
};

const isIconName = (name: string): name is IconName => Object.hasOwn(icons, name);

/** The icon of a kind of Place; a kind without one of its own is a building. */
export const kindIcon = (kind: string): IconName => (isIconName(kind) ? kind : 'building');

/** A status mark: always a word, with a sign of its own, never colour alone. */
export function Tag({
  label,
  is = 'quiet',
  icon,
}: {
  readonly label: string;
  readonly is?: Tone;
  /** A sign of its own, in place of the tone's. */
  readonly icon?: IconName;
}) {
  const sign = icon ?? TONE_SIGN[is];
  return (
    <span className={`cs-tag is-${is}`}>
      {sign === undefined ? null : <Icon name={sign} size="small" />}
      <span>{label}</span>
    </span>
  );
}

/** A number in a disc, as a stop of a Route has one: an order. */
export function Disc({ n, is }: { readonly n: number | string; readonly is?: 'off' | 'accent' }) {
  return <i className={`cs-disc${is === undefined ? '' : ` is-${is}`}`}>{n}</i>;
}

/** The sign of a kind of Place on a tile. */
export function KindTile({ kind }: { readonly kind: string }) {
  return (
    <span className="cs-kind">
      <Icon name={kindIcon(kind)} size="small" />
    </span>
  );
}

/** The first letter of a name, as one sees it. */
const initial = (name: string): string =>
  new Intl.Segmenter().segment(name)[Symbol.iterator]().next().value?.segment ?? '';

/** A person: an initial in a disc, a name, and what they are here. */
export function Person({ name, note }: { readonly name: string; readonly note?: string }) {
  return (
    <span className="cs-person">
      <i aria-hidden="true">{initial(name)}</i>
      <span>
        <b>{name}</b>
        {note === undefined ? null : <small>{note}</small>}
      </span>
    </span>
  );
}

/** "Yes" or "no" in a cell: a sign, and a word for a screen reader. */
export function Mark({
  on,
  yes,
  no,
}: {
  readonly on: boolean;
  readonly yes: string;
  readonly no: string;
}) {
  return (
    <span className={`cs-mark${on ? ' is-on' : ''}`}>
      <Icon name={on ? 'check' : 'minus'} size="small" />
      <span className="tt-sr">{on ? yes : no}</span>
    </span>
  );
}
