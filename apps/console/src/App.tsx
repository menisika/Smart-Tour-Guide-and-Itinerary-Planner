import { type HealthReport, healthReportSchema } from '@promenade/contracts';
import { useEffect, useState } from 'react';

import { callApi, updateRequired } from './client.ts';
import { useInterfaceLanguage, useTranslator } from './i18n/InterfaceLanguage.tsx';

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
export function App() {
  const { t } = useTranslator();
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
      <h1>{t('console.title')}</h1>
      <LanguageSwitch />
      {outdated && <p role="alert">{t('update.required.page')}</p>}
      <p>{t('skeleton.notice')}</p>
      <ApiStatus api={api} />
    </main>
  );
}

/** PLACEHOLDER in look: switches the language of the console at once, with no reload. */
function LanguageSwitch() {
  const { t } = useTranslator();
  const { locale, languages, choose } = useInterfaceLanguage();

  return (
    <div role="radiogroup" aria-label={t('console.language')}>
      {languages.map(({ code, name }) => (
        <button
          key={code}
          type="button"
          role="radio"
          aria-checked={code === locale}
          lang={code}
          onClick={() => {
            choose(code);
          }}
        >
          {name}
        </button>
      ))}
    </div>
  );
}

function ApiStatus({ api }: { readonly api: ApiState }) {
  const { t } = useTranslator();

  if (api.kind === 'checking') {
    return <p role="status">{t('console.api.checking')}</p>;
  }
  if (api.kind === 'unreachable' || api.report.status !== 'ok') {
    return <p role="alert">{t('console.api.unavailable')}</p>;
  }

  const { postgresVersion, postgisVersion } = api.report.database;
  return (
    <p role="status">
      {t('console.api.ok')}{' '}
      {t('console.api.versions', {
        postgres: postgresVersion ?? '?',
        postgis: postgisVersion ?? '?',
      })}
    </p>
  );
}
