import type { ReactNode } from 'react';

import { Icon } from '../Icon.tsx';
import type { IconName } from '../icons.generated.ts';
import lockupOnDark from '../mark/lockup-on-dark.svg';
import lockup from '../mark/lockup.svg';
import { Heading, type HeadingLevel } from './Heading.tsx';
import { Input } from './controls.tsx';
import { Person, Tag } from './marks.tsx';

/**
 * The product's lockup with the word "console" beside it. The lockup is
 * drawn for a light ground and for a dark one; the style sheet shows the one
 * that suits the theme around it.
 */
export function Brand({ name, word }: { readonly name: string; readonly word: string }) {
  return (
    <p className="cs-brand">
      <img className="is-on-light" src={lockup} alt={name} />
      <img className="is-on-dark" src={lockupOnDark} alt={name} />
      <span>{word}</span>
    </p>
  );
}

export interface NavGroup {
  readonly title: string;
  readonly items: readonly {
    readonly icon: IconName;
    readonly label: string;
    readonly count?: number | string;
    readonly current?: boolean;
  }[];
}

export interface ShellProps {
  /** The name of the product, said for its lockup. */
  readonly brand: string;
  /** The word for "console", beside the lockup. */
  readonly word: string;
  readonly navName: string;
  /** The city the console works on. */
  readonly city: { readonly label: string; readonly value: string };
  readonly nav: readonly NavGroup[];
  /** Where one is, the last being the page. */
  readonly crumbs: readonly string[];
  /** Who one is: a role and an address, not a name. */
  readonly me: { readonly name: string; readonly note: string };
  readonly role: string;
  readonly say: { readonly search: string; readonly hint: string };
  readonly children: ReactNode;
  /** The level of the titles of the groups of the navigation. */
  readonly level?: HeadingLevel;
  /**
   * Whether the bar and the page are the landmarks of the document. A shell
   * drawn inside another page is not.
   */
  readonly landmarks?: boolean;
}

/**
 * The application: the navigation that stays at the side, a bar that says
 * where one is and who one is here, and the page.
 */
export function Shell({
  brand,
  word,
  navName,
  city,
  nav,
  crumbs,
  me,
  role,
  say,
  children,
  level = 2,
  landmarks = true,
}: ShellProps) {
  const Bar = landmarks ? 'header' : 'div';
  const Main = landmarks ? 'main' : 'div';
  return (
    <div className="cs">
      <nav className="cs-nav" aria-label={navName}>
        <Brand name={brand} word={word} />
        {/* Named by what it shows: a name of its own would not match the words in sight. */}
        <button type="button" className="cs-city">
          <Icon name="pin" size="small" />
          <span>
            <small>{city.label}</small>
            <b>{city.value}</b>
          </span>
          <Icon name="chevronDown" size="small" />
        </button>
        {nav.map((group) => (
          <div key={group.title} className="cs-nav-group">
            <Heading level={level}>{group.title}</Heading>
            {group.items.map((item) => (
              <button
                key={item.label}
                type="button"
                className="cs-nav-item"
                aria-current={item.current === true ? 'page' : undefined}
              >
                <Icon name={item.icon} size="small" />
                <span>{item.label}</span>
                {item.count === undefined ? null : <b>{item.count}</b>}
              </button>
            ))}
          </div>
        ))}
      </nav>
      <Bar className="cs-bar">
        <ol className="cs-crumbs">
          {crumbs.map((crumb, i) => (
            <li key={crumb} aria-current={i === crumbs.length - 1 ? 'page' : undefined}>
              {crumb}
            </li>
          ))}
        </ol>
        <Input name={say.search} hint={say.hint} icon="search" type="search" />
        <Tag label={role} icon="shield" />
        <button type="button" className="cs-me">
          <Person name={me.name} note={me.note} />
          <Icon name="chevronDown" size="small" />
        </button>
      </Bar>
      <Main className="cs-main">{children}</Main>
    </div>
  );
}

/** The head of a page: what it is, in one line, with what can be done to all of it. */
export function PageHead({
  title,
  kicker,
  note,
  tags,
  actions,
  lead,
  level = 1,
}: {
  readonly title: string;
  /** What kind of page it is, above the title. */
  readonly kicker?: string;
  readonly note?: string;
  /** Marks: beside the kicker, or beside the title when there is none. */
  readonly tags?: ReactNode;
  readonly actions?: ReactNode;
  /** What stands before the title: the sign of a kind of Place, the way back. */
  readonly lead?: ReactNode;
  readonly level?: HeadingLevel;
}) {
  return (
    <header className="cs-head">
      {lead}
      <div className="cs-head-words">
        {kicker === undefined ? null : (
          <p className="cs-kicker">
            <span>{kicker}</span>
            {tags}
          </p>
        )}
        <div className="cs-head-title">
          <Heading level={level}>{title}</Heading>
          {kicker === undefined ? tags : null}
        </div>
        {note === undefined ? null : <p className="cs-head-note">{note}</p>}
      </div>
      {actions === undefined ? null : <div className="cs-actions">{actions}</div>}
    </header>
  );
}
