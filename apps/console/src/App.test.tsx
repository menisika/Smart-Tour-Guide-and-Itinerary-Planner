import { CLIENT_VERSION_HEADER, type ErrorEnvelope, type HealthReport } from '@promenade/contracts';
import { supportedLocales, translate } from '@promenade/i18n';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import manifest from '../package.json';
import { App } from './App.tsx';

const healthy: HealthReport = {
  status: 'ok',
  database: { reachable: true, postgresVersion: '18.1', postgisVersion: '3.6.1' },
};
const updateRequired: ErrorEnvelope = {
  error: { code: 'client.update-required', message: 'console/0.0.0 is too old' },
};

/** Answers like the API: the health report, and the compatibility answer given. */
function serve(compatibility: { status: number; body: unknown }) {
  const requests: { path: string; headers: Headers }[] = [];
  vi.stubGlobal('fetch', (path: string, init: RequestInit = {}) => {
    requests.push({ path, headers: new Headers(init.headers) });
    const answer = path === '/health' ? { status: 200, body: healthy } : compatibility;
    return Promise.resolve(Response.json(answer.body, { status: answer.status }));
  });
  return requests;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('the console states its version and hears "update required" (ADR-0025, point 4)', () => {
  it('sends its kind and version with every request', async () => {
    const requests = serve({ status: 200, body: { minimumClientVersion: {} } });

    render(<App />);
    await screen.findByText(new RegExp(translate('ru', 'console.api.ok')));

    expect(requests.map((request) => request.path).sort()).toEqual([
      '/api/compatibility',
      '/health',
    ]);
    for (const request of requests) {
      expect(request.headers.get(CLIENT_VERSION_HEADER)).toBe(`console/${manifest.version}`);
    }
  });

  it.each(supportedLocales)(
    'shows the plain message in "%s" when it is too old',
    async (locale) => {
      serve({ status: 426, body: updateRequired });

      render(<App locale={locale} />);

      const alert = await screen.findByRole('alert');
      expect(alert.textContent).toBe(translate(locale, 'update.required.page'));
    },
  );

  it('says nothing about updating when it is served, or when the API cannot be reached', async () => {
    serve({ status: 200, body: { minimumClientVersion: {} } });
    render(<App />);
    await screen.findByText(new RegExp(translate('ru', 'console.api.ok')));
    expect(screen.queryByText(translate('ru', 'update.required.page'))).toBeNull();
    cleanup();

    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Failed to fetch')));
    render(<App />);
    await screen.findByText(translate('ru', 'console.api.unavailable'));
    expect(screen.queryByText(translate('ru', 'update.required.page'))).toBeNull();
  });
});
