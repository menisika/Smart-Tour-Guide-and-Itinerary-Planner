import {
  type ConsoleFreshnessChecks,
  consoleFreshnessChecksEndpoint,
  type ConsoleSources,
  consoleSourcesEndpoint,
  type ConsoleWebsites,
  consoleWebsitesEndpoint,
  type InternalRole,
} from '@promenade/contracts';
import type { ReactNode } from 'react';

import { failureText } from '../../api/ask.ts';
import { type Loaded, useLoaded } from '../../api/use-loaded.ts';
import { useCity } from '../../frame/city.tsx';
import { useTranslator } from '../../i18n/InterfaceLanguage.tsx';
import { addressOfPage, type SourcesTab, useRouting } from '../../routing/router.tsx';
import { useSession } from '../../session/session.tsx';
import { Button, Tabs } from '../../ui/components/controls.tsx';
import { State } from '../../ui/components/layout.tsx';
import { PageHead } from '../../ui/components/shell.tsx';
import { Skeleton } from '../../ui/components/tables.tsx';
import { NeedsRole } from '../places/NeedsRole.tsx';
import { numberText } from '../proposed-changes/queue-words.ts';
import { ChecksTab } from './ChecksTab.tsx';
import { SourcesTable } from './SourcesTable.tsx';
import { WebsitesTab } from './WebsitesTab.tsx';

const TABS: readonly SourcesTab[] = ['sources', 'freshness', 'websites'];

/**
 * The Sources and their freshness (`console-sources`, D-04: `usual`,
 * `checks`, `sites`; `PLC-7`, `CUR-12`; ADR-0030, point 11; ADR-0031,
 * points 15, 17, 19, 21): three tabs, each with the count of what waits in
 * it — the doubtful matches, the Freshness Checks, the fragments of websites
 * and the Places to check in person.
 */
export function SourcesScreen({
  tab,
  roles,
}: {
  readonly tab: SourcesTab;
  readonly roles: readonly InternalRole[];
}) {
  const translator = useTranslator();
  const { t, locale } = translator;
  const session = useSession();
  const { city, loading: cityLoading } = useCity();
  const { go } = useRouting();
  const cityId = city?.cityId ?? '';
  const sources = useLoaded<ConsoleSources | null>(`sources ${cityId}`, (signal) =>
    cityId === ''
      ? Promise.resolve(null)
      : session.ask(consoleSourcesEndpoint, { params: { cityId } }, signal),
  );
  const checks = useLoaded<ConsoleFreshnessChecks>('checks', (signal) =>
    session.ask(consoleFreshnessChecksEndpoint, {}, signal),
  );
  const websites = useLoaded<ConsoleWebsites | null>(`websites ${cityId}`, (signal) =>
    cityId === ''
      ? Promise.resolve(null)
      : session.ask(consoleWebsitesEndpoint, { params: { cityId } }, signal),
  );

  if (city === null) {
    return cityLoading ? (
      <div className="cs-list-loading" role="status" aria-label={t('console.sources.loading')}>
        <Skeleton rows={8} />
      </div>
    ) : (
      <State icon="pin" title={t('console.city.none')} />
    );
  }
  const refused = [sources.loaded, checks.loaded, websites.loaded].find(
    (one): one is Extract<Loaded<unknown>, { kind: 'failed' }> =>
      one.kind === 'failed' && one.code === 'access.refused',
  );
  if (refused !== undefined) return <NeedsRole roles={roles} at={refused.at} />;

  const ready = <Value,>(loaded: Loaded<Value>) => (loaded.kind === 'ready' ? loaded.value : null);
  const foundSources = ready(sources.loaded);
  const foundChecks = ready(checks.loaded);
  const foundWebsites = ready(websites.loaded);
  const counts = [
    foundSources?.doubtful.pairs.length,
    foundChecks?.checks.length,
    foundWebsites === null
      ? undefined
      : foundWebsites.fragments.length + foundWebsites.inPerson.length,
  ];

  const failed = (loaded: Loaded<unknown>, title: string, reload: () => void): ReactNode =>
    loaded.kind === 'failed' ? (
      <State
        icon="alert"
        is="error"
        title={title}
        text={failureText(translator, loaded.code)}
        actions={
          <Button label={t('console.try-again')} kind="main" icon="reload" onClick={reload} />
        }
      />
    ) : null;
  const waiting = (label: string) => (
    <div className="cs-list-loading" role="status" aria-label={label}>
      <Skeleton rows={8} />
    </div>
  );

  return (
    <>
      <PageHead title={t('console.sources.title')} note={t('console.sources.note')} />
      <div className="cs-sources-tabs">
        <Tabs
          name={t('console.sources.tabs')}
          items={TABS.map((one, index) => {
            const count = counts[index];
            return {
              label: t(`console.sources.tab.${one}`),
              ...(count === undefined ? {} : { count: numberText(locale, count) }),
            };
          })}
          chosen={TABS.indexOf(tab)}
          onChoose={(index) => {
            go(addressOfPage({ kind: 'sources', tab: TABS[index] ?? 'sources' }));
          }}
        />
      </div>
      <div className="cs-sources-part" role="tabpanel" aria-label={t(`console.sources.tab.${tab}`)}>
        {tab === 'sources'
          ? (failed(sources.loaded, t('console.sources.failed'), sources.reload) ??
            (foundSources === null ? (
              waiting(t('console.sources.loading'))
            ) : (
              <SourcesTable
                sources={foundSources}
                city={city}
                onChanged={sources.reload}
                onStarted={checks.reload}
              />
            )))
          : tab === 'freshness'
            ? (failed(checks.loaded, t('console.sources.checks.failed'), checks.reload) ??
              (foundChecks === null ? (
                waiting(t('console.sources.checks.loading'))
              ) : (
                <ChecksTab checks={foundChecks} onChanged={checks.reload} />
              )))
            : (failed(websites.loaded, t('console.sources.sites.failed'), websites.reload) ??
              (foundWebsites === null ? (
                waiting(t('console.sources.sites.loading'))
              ) : (
                <WebsitesTab websites={foundWebsites} onChanged={websites.reload} />
              )))}
      </div>
    </>
  );
}
