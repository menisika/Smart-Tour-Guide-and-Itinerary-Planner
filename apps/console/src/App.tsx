import { type HealthReport, healthReportSchema } from '@promenade/contracts';
import { defaultLocale, type Locale, translate } from '@promenade/i18n';
import { useEffect, useState } from 'react';

import { callApi, updateRequired } from './client.ts';

type ApiState =
  | { readonly kind: 'checking' }
  | { readonly kind: 'answered'; readonly report: HealthReport }
  | { readonly kind: 'unreachable' };

/** Asks the API once how it is; the answer is validated against the shared contract. */
async function fetchHealth(signal: AbortSignal): Promise<ApiState> {
  try {
    const response = await callApi('/health', { signal });
    return { kind: 'answered', report: healthReportSchema.parse(await response.json()) };
  } catch {
    return { kind: 'unreachable' };
  }
}

/**
 * PLACEHOLDER: the shell of the console. It proves the path from this
 * application to the API through the shared contracts; the tables, the
 * Dossier editor and the queues of the Curator come later.
 *
 * When the API no longer serves this version of the console, it says so in
 * plain words (ADR-0025, point 4); the designed screen comes with the
 * console's own screens.
 */
export function App({ locale = defaultLocale }: { readonly locale?: Locale }) {
  const [api, setApi] = useState<ApiState>({ kind: 'checking' });
  const [outdated, setOutdated] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    void fetchHealth(controller.signal).then((state) => {
      if (!controller.signal.aborted) setApi(state);
    });
    void updateRequired(controller.signal).then((required) => {
      if (!controller.signal.aborted) setOutdated(required);
    });
    return () => {
      controller.abort();
    };
  }, []);

  return (
    <main>
      <h1>{translate(locale, 'console.title')}</h1>
      {outdated && <p role="alert">{translate(locale, 'update.required.page')}</p>}
      <p>{translate(locale, 'skeleton.notice')}</p>
      <ApiStatus api={api} locale={locale} />
    </main>
  );
}

function ApiStatus({ api, locale }: { readonly api: ApiState; readonly locale: Locale }) {
  if (api.kind === 'checking') {
    return <p role="status">{translate(locale, 'console.api.checking')}</p>;
  }
  if (api.kind === 'unreachable' || api.report.status !== 'ok') {
    return <p role="alert">{translate(locale, 'console.api.unavailable')}</p>;
  }

  const { postgresVersion, postgisVersion } = api.report.database;
  return (
    <p role="status">
      {translate(locale, 'console.api.ok')} Postgres {postgresVersion}, PostGIS {postgisVersion}.
    </p>
  );
}
