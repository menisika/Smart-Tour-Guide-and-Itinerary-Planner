import { Icon } from '../Icon.tsx';
import type { IconName } from '../icons.generated.ts';

/**
 * The controls of the console, at its density: 32 px high and never under
 * 24 px either way. Each is a real control of the browser; every word, and
 * the name of a control that is only an icon, is given to it.
 */

export interface ButtonProps {
  readonly label: string;
  readonly icon?: IconName;
  /** A page has one `main` action; the rest are `second` or `quiet`; `danger` removes or hides. */
  readonly kind?: 'main' | 'second' | 'quiet' | 'danger';
  readonly disabled?: boolean;
  /** Being done: the sign turns, the label says what. */
  readonly busy?: boolean;
  readonly onClick?: () => void;
}

/** An action. */
export function Button({
  label,
  icon,
  kind = 'second',
  disabled = false,
  busy = false,
  onClick,
}: ButtonProps) {
  return (
    <button
      type="button"
      className={`cs-btn is-${kind}`}
      disabled={disabled}
      aria-busy={busy ? true : undefined}
      onClick={onClick}
    >
      {busy ? (
        <i className="tt-spinner" />
      ) : icon === undefined ? null : (
        <Icon name={icon} size="small" />
      )}
      <span>{label}</span>
    </button>
  );
}

/** A control that is only an icon: it is given its name. `on` makes it a toggle. */
export function IconButton({
  icon,
  name,
  on,
  disabled = false,
  onClick,
}: {
  readonly icon: IconName;
  readonly name: string;
  readonly on?: boolean;
  readonly disabled?: boolean;
  readonly onClick?: () => void;
}) {
  return (
    <button
      type="button"
      className="cs-icon-btn"
      aria-label={name}
      aria-pressed={on}
      disabled={disabled}
      onClick={onClick}
    >
      <Icon name={icon} size="small" />
    </button>
  );
}

/** Words that lead somewhere: the first cell of a row opens what it names. */
export function LinkButton({
  label,
  note,
  onClick,
}: {
  readonly label: string;
  readonly note?: string;
  readonly onClick?: () => void;
}) {
  return (
    <button type="button" className="cs-link" onClick={onClick}>
      <span>{label}</span>
      {note === undefined || note === '' ? null : <small>{note}</small>}
    </button>
  );
}

export interface Choice {
  readonly label: string;
  readonly count?: number | string;
}

const Count = ({ count }: { readonly count: number | string | undefined }) =>
  count === undefined ? null : <b>{count}</b>;

/** A choice of a few, all in sight. The one chosen carries a tick. */
export function Seg({
  name,
  items,
  chosen,
  onChoose,
}: {
  readonly name: string;
  readonly items: readonly Choice[];
  readonly chosen: number;
  readonly onChoose?: (index: number) => void;
}) {
  return (
    <div className="cs-seg" role="radiogroup" aria-label={name}>
      {items.map((item, i) => (
        <button
          key={item.label}
          type="button"
          role="radio"
          aria-checked={i === chosen}
          onClick={
            onChoose &&
            (() => {
              onChoose(i);
            })
          }
        >
          {i === chosen ? <Icon name="check" size="small" /> : null}
          <span>{item.label}</span>
          <Count count={item.count} />
        </button>
      ))}
    </div>
  );
}

/** The parts of one page, as tabs. */
export function Tabs({
  name,
  items,
  chosen,
  onChoose,
}: {
  readonly name: string;
  readonly items: readonly Choice[];
  readonly chosen: number;
  readonly onChoose?: (index: number) => void;
}) {
  return (
    <div className="cs-tabs" role="tablist" aria-label={name}>
      {items.map((item, i) => (
        <button
          key={item.label}
          type="button"
          role="tab"
          aria-selected={i === chosen}
          onClick={
            onChoose &&
            (() => {
              onChoose(i);
            })
          }
        >
          <span>{item.label}</span>
          <Count count={item.count} />
        </button>
      ))}
    </div>
  );
}

/** A switch with its name: "on" is said by the place of the knob and by a tick. */
export function Switch({
  name,
  on,
  label,
  onToggle,
}: {
  readonly name: string;
  readonly on: boolean;
  /** Words beside the switch, when they are not its name. */
  readonly label?: string;
  readonly onToggle?: (on: boolean) => void;
}) {
  return (
    <button
      type="button"
      className="cs-switch"
      role="switch"
      aria-checked={on}
      aria-label={name}
      onClick={
        onToggle &&
        (() => {
          onToggle(!on);
        })
      }
    >
      <i>{on ? <Icon name="check" size="small" /> : null}</i>
      {label === undefined ? null : <span>{label}</span>}
    </button>
  );
}

/** A filter that is on or off, with how many it leaves. */
export function Chip({
  label,
  on,
  count,
  onToggle,
}: {
  readonly label: string;
  readonly on: boolean;
  readonly count?: number | string;
  readonly onToggle?: (on: boolean) => void;
}) {
  return (
    <button
      type="button"
      className="cs-chip"
      aria-pressed={on}
      onClick={
        onToggle &&
        (() => {
          onToggle(!on);
        })
      }
    >
      {on ? <Icon name="check" size="small" /> : null}
      <span>{label}</span>
      <Count count={count} />
    </button>
  );
}

export interface InputProps {
  /** What the field is called, for a screen reader. */
  readonly name: string;
  readonly value?: string;
  /** What stands in an empty field. */
  readonly hint?: string;
  /** What the number counts, after it. */
  readonly unit?: string;
  readonly icon?: IconName;
  readonly type?: 'text' | 'search' | 'email' | 'number';
  /** `active` draws the field being typed into; `wrong` one whose value is refused. */
  readonly is?: 'serif' | 'wrong' | 'active';
  /** With it the field holds `value` and says each change; without it, `value` is where it starts. */
  readonly onChange?: (value: string) => void;
  /** Enter in the field. */
  readonly onEnter?: () => void;
  /** The element of another that says more of the field, for a screen reader. */
  readonly describedBy?: string;
}

/** A field of one line. */
export function Input({
  name,
  value,
  hint,
  unit,
  icon,
  type = 'text',
  is,
  onChange,
  onEnter,
  describedBy,
}: InputProps) {
  return (
    <span className={`cs-input${is === undefined ? '' : ` is-${is}`}`}>
      {icon === undefined ? null : <Icon name={icon} size="small" />}
      <input
        type={type}
        aria-label={name}
        {...(onChange === undefined
          ? { defaultValue: value }
          : {
              value: value ?? '',
              onChange: (event) => {
                onChange(event.target.value);
              },
            })}
        onKeyDown={
          onEnter &&
          ((event) => {
            if (event.key === 'Enter') onEnter();
          })
        }
        placeholder={hint}
        aria-invalid={is === 'wrong' ? true : undefined}
        aria-describedby={describedBy}
      />
      {unit === undefined ? null : <small>{unit}</small>}
    </span>
  );
}

/** A field of several lines in the guide's face: the text of a fact being edited. */
export function Textarea({ name, value }: { readonly name: string; readonly value: string }) {
  return (
    <span className="cs-input is-area is-serif is-active">
      <textarea aria-label={name} defaultValue={value} rows={2} />
    </span>
  );
}

export interface SelectProps {
  readonly name: string;
  /** The value chosen, one of `options`. */
  readonly value: string;
  readonly options: readonly { readonly value: string; readonly label: string }[];
  readonly icon?: IconName;
  readonly onChange?: (value: string) => void;
}

/** One of a list. The list is the browser's own. */
export function Select({ name, value, options, icon, onChange }: SelectProps) {
  return (
    <span className={`cs-select${icon === undefined ? '' : ' has-icon'}`}>
      {icon === undefined ? null : (
        <i className="cs-select-sign">
          <Icon name={icon} size="small" />
        </i>
      )}
      <select
        aria-label={name}
        {...(onChange === undefined
          ? { defaultValue: value }
          : {
              value,
              onChange: (event) => {
                onChange(event.target.value);
              },
            })}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      <i className="cs-select-chevron">
        <Icon name="chevronDown" size="small" />
      </i>
    </span>
  );
}

/** A number that is stepped. */
export function Stepper({
  name,
  value,
  less,
  more,
  onLess,
  onMore,
  atLeast = false,
  atMost = false,
}: {
  readonly name: string;
  readonly value: string;
  /** The names of the two keys. */
  readonly less: string;
  readonly more: string;
  readonly onLess?: () => void;
  readonly onMore?: () => void;
  /** The value is at its bound: the key that would pass it says so and does nothing. */
  readonly atLeast?: boolean;
  readonly atMost?: boolean;
}) {
  return (
    <span className="cs-stepper" role="group" aria-label={name}>
      <button
        type="button"
        aria-label={less}
        aria-disabled={atLeast ? true : undefined}
        onClick={atLeast ? undefined : onLess}
      >
        <Icon name="minus" size="small" />
      </button>
      <output aria-live="polite">{value}</output>
      <button
        type="button"
        aria-label={more}
        aria-disabled={atMost ? true : undefined}
        onClick={atMost ? undefined : onMore}
      >
        <Icon name="plus" size="small" />
      </button>
    </span>
  );
}
