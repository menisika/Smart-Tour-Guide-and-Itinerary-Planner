import { type ReactNode, useId, useState } from 'react';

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
    /** The address of the section: the item is then a link. */
    readonly href?: string;
    /** Following the link, without a reload. */
    readonly onGo?: () => void;
  }[];
}

export interface ShellProps {
  /** The name of the product, said for its lockup. */
  readonly brand: string;
  /** The word for "console", beside the lockup. */
  readonly word: string;
  readonly navName: string;
  /** The city the console works on, and the others it can be switched to. */
  readonly city: {
    readonly label: string;
    readonly value: string;
    /** What a screen reader calls the choice of the city. */
    readonly name?: string;
    readonly options?: readonly { readonly value: string; readonly label: string }[];
    readonly chosen?: string;
    readonly onChoose?: (value: string) => void;
  };
  readonly nav: readonly NavGroup[];
  /** Where one is, the last being the page. */
  readonly crumbs: readonly string[];
  /** Who one is: a role and an address, not a name. */
  readonly me: { readonly name: string; readonly note?: string };
  readonly role: string;
  readonly say: {
    readonly search: string;
    readonly hint: string;
    /** Enter in the search of the bar. */
    readonly onSearch?: (text: string) => void;
  };
  /** What the person's own menu holds: the language, signing out. */
  readonly menu?: { readonly name: string; readonly content: ReactNode };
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
  menu,
  children,
  level = 2,
  landmarks = true,
}: ShellProps) {
  const Bar = landmarks ? 'header' : 'div';
  const Main = landmarks ? 'main' : 'div';
  const [menuOpen, setMenuOpen] = useState(false);
  const [search, setSearch] = useState('');
  const menuId = useId();
  return (
    <div className="cs">
      <nav className="cs-nav" aria-label={navName}>
        <Brand name={brand} word={word} />
        {city.options === undefined || city.onChoose === undefined ? (
          /* Named by what it shows: a name of its own would not match the words in sight. */
          <button type="button" className="cs-city">
            <Icon name="pin" size="small" />
            <span>
              <small>{city.label}</small>
              <b>{city.value}</b>
            </span>
            <Icon name="chevronDown" size="small" />
          </button>
        ) : (
          <label className="cs-city">
            <Icon name="pin" size="small" />
            <span>
              <small>{city.label}</small>
              <b>{city.value}</b>
            </span>
            <Icon name="chevronDown" size="small" />
            <select
              aria-label={city.name ?? city.label}
              value={city.chosen}
              onChange={(event) => {
                city.onChoose?.(event.target.value);
              }}
            >
              {city.options.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
        )}
        {nav.map((group) => (
          <div key={group.title} className="cs-nav-group">
            <Heading level={level}>{group.title}</Heading>
            {group.items.map((item) => {
              const inside = (
                <>
                  <Icon name={item.icon} size="small" />
                  <span>{item.label}</span>
                  {item.count === undefined ? null : <b>{item.count}</b>}
                </>
              );
              return item.href === undefined ? (
                <button
                  key={item.label}
                  type="button"
                  className="cs-nav-item"
                  aria-current={item.current === true ? 'page' : undefined}
                >
                  {inside}
                </button>
              ) : (
                <a
                  key={item.label}
                  href={item.href}
                  className="cs-nav-item"
                  aria-current={item.current === true ? 'page' : undefined}
                  onClick={(event) => {
                    if (item.onGo === undefined || event.metaKey || event.ctrlKey) return;
                    event.preventDefault();
                    item.onGo();
                  }}
                >
                  {inside}
                </a>
              );
            })}
          </div>
        ))}
      </nav>
      <Bar className="cs-bar">
        <ol className="cs-crumbs">
          {crumbs.map((crumb, i) => (
            <li
              key={`${crumb} ${String(i)}`}
              aria-current={i === crumbs.length - 1 ? 'page' : undefined}
            >
              {crumb}
            </li>
          ))}
        </ol>
        {say.onSearch === undefined ? (
          <Input name={say.search} hint={say.hint} icon="search" type="search" />
        ) : (
          <Input
            name={say.search}
            hint={say.hint}
            icon="search"
            type="search"
            value={search}
            onChange={setSearch}
            onEnter={() => {
              say.onSearch?.(search.trim());
            }}
          />
        )}
        <Tag label={role} icon="shield" />
        <div className="cs-me-box">
          <button
            type="button"
            className="cs-me"
            aria-expanded={menu === undefined ? undefined : menuOpen}
            aria-controls={menu === undefined ? undefined : menuId}
            onClick={
              menu === undefined
                ? undefined
                : () => {
                    setMenuOpen((open) => !open);
                  }
            }
          >
            <Person name={me.name} {...(me.note === undefined ? {} : { note: me.note })} />
            {/* The name a screen reader says holds the words in sight, and what the menu is for. */}
            {menu === undefined ? null : <span className="tt-sr">{menu.name}</span>}
            <Icon name={menuOpen ? 'chevronUp' : 'chevronDown'} size="small" />
          </button>
          {menu === undefined || !menuOpen ? null : (
            <div
              id={menuId}
              className="cs-me-menu"
              onKeyDown={(event) => {
                if (event.key === 'Escape') setMenuOpen(false);
              }}
            >
              {menu.content}
            </div>
          )}
        </div>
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
