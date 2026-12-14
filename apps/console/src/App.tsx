import type { InternalRole } from '@promenade/contracts';
import { useCallback, useEffect, useState } from 'react';

import { updateRequired } from './client.ts';
import { ConsoleFrame } from './frame/ConsoleFrame.tsx';
import { CityProvider } from './frame/city.tsx';
import { QueueCountProvider } from './frame/queue-count.tsx';
import { useTranslator } from './i18n/InterfaceLanguage.tsx';
import { Router, pageOf, useRouting } from './routing/router.tsx';
import {
  RefusedGate,
  SignInGate,
  UnconfiguredGate,
  UnreachableGate,
  WaitGate,
} from './screens/gates/Gates.tsx';
import { MergeScreen } from './screens/places/MergeScreen.tsx';
import { PlaceScreen } from './screens/places/PlaceScreen.tsx';
import { PlacesScreen } from './screens/places/PlacesScreen.tsx';
import { SplitScreen } from './screens/places/SplitScreen.tsx';
import { ChangesScreen } from './screens/proposed-changes/ChangesScreen.tsx';
import { SourcesScreen } from './screens/sources/SourcesScreen.tsx';
import type { IdentityClient, SignedInPerson } from './session/firebase-sdk.ts';
import { SessionProvider, useSession } from './session/session.tsx';
import { Button } from './ui/components/controls.tsx';
import { Gate } from './ui/components/Gate.tsx';
import { Centred, State } from './ui/components/layout.tsx';

/**
 * The internal console (ADR-0007, points 4 and 5; S1.3-05): a person signs
 * in, the API says which internal roles the database gives them, and the
 * console opens the sections those roles may use. Before that, and for a
 * person with no role, nothing of the base is shown. The API checks the role
 * on every request; the console's own checks only shape what it draws.
 */
export function App({ identity }: { readonly identity: () => Promise<IdentityClient | null> }) {
  return (
    <SessionProvider identity={identity}>
      <Router>
        <Console />
      </Router>
    </SessionProvider>
  );
}

function Console() {
  const { t } = useTranslator();
  const session = useSession();
  const { access } = session;
  const [signingIn, setSigningIn] = useState(false);
  const [outdated, setOutdated] = useState(false);

  // An old console hears "update" once, when it starts (ADR-0025, point 4).
  useEffect(() => {
    const controller = new AbortController();
    void updateRequired(controller.signal).then((required) => {
      if (!controller.signal.aborted) setOutdated(required);
    });
    return () => {
      controller.abort();
    };
  }, []);

  useEffect(() => {
    if (access.kind !== 'open') document.title = t('console.title');
  }, [access.kind, t]);

  if (outdated) {
    return (
      <Gate
        brand={t('console.brand')}
        word={t('console.word')}
        icon="reload"
        title={t('console.update.title')}
        text={t('update.required.page')}
      />
    );
  }

  switch (access.kind) {
    case 'starting':
      return <WaitGate words={t('console.starting')} />;
    case 'unconfigured':
      return <UnconfiguredGate />;
    case 'signed-out':
      return (
        <SignInGate
          failed={access.failed}
          busy={signingIn}
          onSignIn={() => {
            setSigningIn(true);
            void session.signIn().finally(() => {
              setSigningIn(false);
            });
          }}
        />
      );
    case 'checking':
      return <WaitGate words={t('console.checking')} />;
    case 'refused':
      return (
        <RefusedGate
          person={access.person}
          at={access.at}
          onSignOut={() => void session.signOut()}
        />
      );
    case 'unreachable':
      return <UnreachableGate onRetry={session.retry} onSignOut={() => void session.signOut()} />;
    case 'open':
      return (
        <CityProvider>
          <QueueCountProvider>
            <Pages roles={access.roles} person={access.person} />
          </QueueCountProvider>
        </CityProvider>
      );
  }
}

/** The pages of the console, by their addresses, inside its frame. */
function Pages({
  roles,
  person,
}: {
  readonly roles: readonly InternalRole[];
  readonly person: SignedInPerson;
}) {
  const { t } = useTranslator();
  const { location, go } = useRouting();
  const page = pageOf(location.path);
  const [title, setTitle] = useState<string | null>(null);
  const onTitle = useCallback((next: string | null) => {
    setTitle(next);
  }, []);

  // The title of the document follows the page, and focus goes to the new page's heading.
  const section =
    page.kind === 'unknown'
      ? t('console.not-found.title')
      : page.kind === 'changes'
        ? t('console.changes.title')
        : page.kind === 'sources'
          ? t('console.sources.title')
          : t('console.places.title');
  const heading =
    page.kind === 'merge'
      ? t('console.merge.title')
      : page.kind === 'split'
        ? t('console.split.title')
        : page.kind === 'sources' && page.tab !== 'sources'
          ? t(`console.sources.tab.${page.tab}`)
          : null;
  // What a page names of its own: a Place, a change's Place, a held run. The list of
  // Places and the Sources name nothing, whatever a page before them named.
  const named =
    page.kind === 'place' ||
    page.kind === 'merge' ||
    page.kind === 'split' ||
    (page.kind === 'changes' && page.chosen.kind !== 'none')
      ? title
      : null;
  useEffect(() => {
    document.title = [named, heading, section, t('console.title')]
      .filter((part) => part !== null)
      .join(' — ');
  }, [named, heading, section, t]);
  // Focus goes to the heading when the page changes. Choosing a change in the queue or a tab
  // of the Sources is a step inside one page: focus stays where the person put it.
  const focusKey =
    page.kind === 'changes' || page.kind === 'sources'
      ? page.kind
      : `${location.path} ${title ?? ''}`;
  useEffect(() => {
    const found = document.querySelector<HTMLElement>('.cs-main h1');
    if (found !== null) {
      found.tabIndex = -1;
      found.focus({ preventScroll: true });
    }
  }, [focusKey]);

  const crumbs =
    page.kind === 'places' || page.kind === 'unknown'
      ? [section]
      : page.kind === 'changes'
        ? [section, ...(named === null ? [] : [named])]
        : page.kind === 'sources'
          ? [section, ...(heading === null ? [] : [heading])]
          : [
              t('console.places.title'),
              ...(title === null ? [] : [title]),
              ...(heading === null ? [] : [heading]),
            ];

  return (
    <ConsoleFrame
      crumbs={crumbs}
      roles={roles}
      person={person}
      section={
        page.kind === 'changes' || page.kind === 'sources'
          ? page.kind
          : page.kind === 'unknown'
            ? 'none'
            : 'places'
      }
    >
      {page.kind === 'changes' ? (
        <ChangesScreen chosen={page.chosen} roles={roles} me={person.personId} onTitle={onTitle} />
      ) : page.kind === 'sources' ? (
        <SourcesScreen tab={page.tab} roles={roles} />
      ) : page.kind === 'places' ? (
        <PlacesScreen roles={roles} />
      ) : page.kind === 'place' ? (
        <PlaceScreen
          key={page.placeId}
          placeId={page.placeId}
          tab={page.tab}
          roles={roles}
          me={person.personId}
          onTitle={onTitle}
        />
      ) : page.kind === 'merge' ? (
        <MergeScreen key={page.placeId} placeId={page.placeId} roles={roles} onTitle={onTitle} />
      ) : page.kind === 'split' ? (
        <SplitScreen key={page.placeId} placeId={page.placeId} roles={roles} onTitle={onTitle} />
      ) : (
        <Centred>
          <State
            icon="question"
            title={t('console.not-found.title')}
            text={t('console.not-found.text')}
            actions={
              <Button
                label={t('console.not-found.action')}
                kind="main"
                icon="pin"
                onClick={() => {
                  go('/places');
                }}
              />
            }
          />
        </Centred>
      )}
    </ConsoleFrame>
  );
}
