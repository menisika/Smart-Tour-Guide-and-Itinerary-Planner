import {
  createContext,
  type MouseEvent,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';

/**
 * Where the console is: the path and the query of the address, as the
 * browser's own history keeps them, so that back and forward, a reload and a
 * link to a Place all work without a router of a library.
 */
export interface Location {
  readonly path: string;
  readonly query: URLSearchParams;
}

interface Routing {
  readonly location: Location;
  /** Goes to an address of the console; `replace` takes the place of the current entry. */
  readonly go: (to: string, options?: { readonly replace?: boolean }) => void;
  /** Asks before leaving: a screen with unsaved changes says whether to stay. Returns how to stop asking. */
  readonly guard: (ask: (to: string) => boolean) => () => void;
}

const read = (): Location => ({
  path: window.location.pathname,
  query: new URLSearchParams(window.location.search),
});

const RoutingContext = createContext<Routing>({
  location: { path: '/', query: new URLSearchParams() },
  go: () => undefined,
  guard: () => () => undefined,
});

/** The history of the console's own pages. */
export function Router({ children }: { readonly children: ReactNode }) {
  const [location, setLocation] = useState(read);
  const [guards] = useState(() => new Set<(to: string) => boolean>());

  useEffect(() => {
    const moved = () => {
      setLocation(read());
    };
    window.addEventListener('popstate', moved);
    return () => {
      window.removeEventListener('popstate', moved);
    };
  }, []);

  const go = useCallback(
    (to: string, options: { readonly replace?: boolean } = {}) => {
      for (const ask of guards) if (!ask(to)) return;
      if (options.replace === true) window.history.replaceState(null, '', to);
      else window.history.pushState(null, '', to);
      setLocation(read());
      window.scrollTo({ top: 0 });
    },
    [guards],
  );

  const guard = useCallback(
    (ask: (to: string) => boolean) => {
      guards.add(ask);
      return () => {
        guards.delete(ask);
      };
    },
    [guards],
  );

  const routing = useMemo(() => ({ location, go, guard }), [location, go, guard]);
  return <RoutingContext value={routing}>{children}</RoutingContext>;
}

export function useRouting(): Routing {
  return useContext(RoutingContext);
}

/** A link to a page of the console: a real link, which the router follows without a reload. */
export function Link({
  to,
  children,
  className,
}: {
  readonly to: string;
  readonly children: ReactNode;
  readonly className?: string;
}) {
  const { go } = useRouting();
  const follow = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
    event.preventDefault();
    go(to);
  };
  return (
    <a href={to} onClick={follow} {...(className === undefined ? {} : { className })}>
      {children}
    </a>
  );
}

/** The pages of the console, by their addresses. */
export type Page =
  | { readonly kind: 'places' }
  | {
      readonly kind: 'place';
      readonly placeId: string;
      readonly tab: 'place' | 'access' | 'history';
    }
  | { readonly kind: 'merge'; readonly placeId: string }
  | { readonly kind: 'split'; readonly placeId: string }
  | { readonly kind: 'unknown' };

/** The page an address names. */
export function pageOf(path: string): Page {
  const parts = path.split('/').filter((part) => part !== '');
  if (parts.length === 0 || (parts.length === 1 && parts[0] === 'places'))
    return { kind: 'places' };
  if (parts[0] !== 'places' || parts[1] === undefined || parts.length > 3)
    return { kind: 'unknown' };
  let placeId: string;
  try {
    placeId = decodeURIComponent(parts[1]);
  } catch {
    // An address with a broken escape names no page.
    return { kind: 'unknown' };
  }
  switch (parts[2]) {
    case undefined:
      return { kind: 'place', placeId, tab: 'place' };
    case 'access':
    case 'history':
      return { kind: 'place', placeId, tab: parts[2] };
    case 'merge':
      return { kind: 'merge', placeId };
    case 'split':
      return { kind: 'split', placeId };
    default:
      return { kind: 'unknown' };
  }
}

/** The address of a page. */
export function addressOfPage(page: Exclude<Page, { kind: 'unknown' }>): string {
  switch (page.kind) {
    case 'places':
      return '/places';
    case 'place':
      return `/places/${encodeURIComponent(page.placeId)}${page.tab === 'place' ? '' : `/${page.tab}`}`;
    case 'merge':
    case 'split':
      return `/places/${encodeURIComponent(page.placeId)}/${page.kind}`;
  }
}
