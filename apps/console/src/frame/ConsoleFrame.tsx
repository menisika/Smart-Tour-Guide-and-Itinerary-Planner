import type { InternalRole, LocalizedName } from '@promenade/contracts';
import type { ReactNode } from 'react';

import { useInterfaceLanguage, useTranslator } from '../i18n/InterfaceLanguage.tsx';
import { useRouting } from '../routing/router.tsx';
import { ROLE_KEYS } from '../screens/places/words.ts';
import { useSession } from '../session/session.tsx';
import { Button, Seg } from '../ui/components/controls.tsx';
import { Shell } from '../ui/components/shell.tsx';
import { useCity } from './city.tsx';
import { useQueueCount } from './queue-count.tsx';

/** The section of the console a page belongs to: its item of the navigation is the current one. */
export type ConsoleSection = 'places' | 'changes' | 'sources' | 'none';

/** The name of a city or an area in the language of the interface, else its first. */
export function localName(names: readonly LocalizedName[], locale: string): string {
  return names.find((name) => name.locale === locale)?.name ?? names[0]?.name ?? '';
}

/**
 * The console around a page (D-05): the navigation by section, the city it
 * works on, where one is, the search of Places, the role and the person,
 * whose menu holds the language and signing out. The sections are those the
 * console has: Places, the queue of Proposed Changes with the count that
 * waits, and the Sources (S1.3-08); a section a person's roles do not open
 * says so when it is opened (`console-sign-in--wrongrole`).
 */
export function ConsoleFrame({
  crumbs,
  roles,
  person,
  section = 'places',
  children,
}: {
  readonly crumbs: readonly string[];
  readonly section?: ConsoleSection;
  readonly roles: readonly InternalRole[];
  readonly person: { readonly name: string; readonly address: string | null };
  readonly children: ReactNode;
}) {
  const translator = useTranslator();
  const { t, locale } = translator;
  const { go } = useRouting();
  const session = useSession();
  const { cities, city, choose } = useCity();
  const { languages, choose: chooseLanguage } = useInterfaceLanguage();
  const role = roles[0];
  const { waiting } = useQueueCount();
  const cityName = city === null ? t('console.city.none') : localName(city.names, locale);

  return (
    <Shell
      brand={t('console.brand')}
      word={t('console.word')}
      navName={t('console.nav.name')}
      city={{
        label: t('console.city.label'),
        value: cityName,
        name: t('console.city.choose'),
        options: cities.map((one) => ({ value: one.cityId, label: localName(one.names, locale) })),
        ...(city === null ? {} : { chosen: city.cityId }),
        onChoose: (cityId) => {
          choose(cityId);
          go('/places');
        },
      }}
      nav={[
        {
          title: t('console.nav.places-group'),
          items: [
            {
              icon: 'pin',
              label: t('console.nav.places'),
              current: section === 'places',
              href: '/places',
              onGo: () => {
                go('/places');
              },
            },
            {
              icon: 'swap',
              label: t('console.nav.changes'),
              // How many wait for a Curator; none is shown while it is not known.
              ...(waiting === null || waiting === 0
                ? {}
                : { count: waiting.toLocaleString(locale) }),
              current: section === 'changes',
              href: '/changes',
              onGo: () => {
                go('/changes');
              },
            },
            {
              icon: 'book',
              label: t('console.nav.sources'),
              current: section === 'sources',
              href: '/sources',
              onGo: () => {
                go('/sources');
              },
            },
          ],
        },
      ]}
      crumbs={[cityName, ...crumbs]}
      // An account with no name of its own is named by its address, once.
      me={{
        name: person.name,
        ...(person.address === null || person.address === person.name
          ? {}
          : { note: person.address }),
      }}
      role={role === undefined ? '' : t(ROLE_KEYS[role])}
      say={{
        search: t('console.search.name'),
        hint: t('console.search.hint'),
        onSearch: (text) => {
          go(text === '' ? '/places' : `/places?q=${encodeURIComponent(text)}`);
        },
      }}
      menu={{
        name: t('console.me.menu'),
        content: (
          <>
            <Seg
              name={t('console.language')}
              items={languages.map((language) => ({ label: language.name }))}
              chosen={Math.max(
                0,
                languages.findIndex((language) => language.code === locale),
              )}
              onChoose={(index) => {
                const language = languages[index];
                if (language !== undefined) chooseLanguage(language.code);
              }}
            />
            <Button
              label={t('console.me.sign-out')}
              icon="signOut"
              onClick={() => {
                void session.signOut();
              }}
            />
          </>
        ),
      }}
    >
      {children}
    </Shell>
  );
}
