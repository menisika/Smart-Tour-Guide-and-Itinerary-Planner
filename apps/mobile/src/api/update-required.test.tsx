// @vitest-environment jsdom
import { CLIENT_VERSION_HEADER, type ErrorEnvelope } from '@promenade/contracts';
import { supportedLocales, translate, type Locale } from '@promenade/i18n';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { Platform } from 'react-native';
import { afterEach, describe, expect, it, vi } from 'vitest';

import appConfig from '../../app.json';
import { LocaleProvider } from '../i18n/LocaleProvider';
import { callApi, thisClient } from './client';
import { UpdateRequiredNotice } from './UpdateRequiredNotice';
import { useCompatibility } from './useCompatibility';

const updateRequired: ErrorEnvelope = {
  error: { code: 'client.update-required', message: 'too old' },
};

function Root({ origin }: { readonly origin: string | null }) {
  const compatibility = useCompatibility(origin);
  return <UpdateRequiredNotice compatibility={compatibility} />;
}

function renderIn(locale: Locale, origin: string | null) {
  return render(
    <LocaleProvider locale={locale}>
      <Root origin={origin} />
    </LocaleProvider>,
  );
}

function answer(status: number, body: unknown) {
  const requests: { url: string; headers: Headers }[] = [];
  vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => {
    requests.push({ url, headers: new Headers(init.headers) });
    return Promise.resolve(Response.json(body, { status }));
  });
  return requests;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the application states its version (ADR-0025, point 4)', () => {
  it('on the web it is the web client, at the version of app.json', async () => {
    const requests = answer(200, {});

    await callApi('', '/api/compatibility');

    expect(thisClient).toEqual({ kind: 'web', version: appConfig.expo.version });
    expect(requests[0]?.headers.get(CLIENT_VERSION_HEADER)).toBe(`web/${appConfig.expo.version}`);
  });

  it('asks the API once when it starts', async () => {
    const requests = answer(200, { minimumClientVersion: {} });

    renderIn('ru', '');

    await waitFor(() => {
      expect(requests.map((request) => request.url)).toEqual(['/api/compatibility']);
    });
  });

  it('asks nothing when it does not know where the API is', () => {
    const requests = answer(200, {});

    renderIn('ru', null);

    expect(requests).toEqual([]);
  });
});

describe.each(supportedLocales)('"update required", in "%s"', (locale) => {
  it('the public web asks for a reload', async () => {
    answer(426, updateRequired);

    renderIn(locale, '');

    expect((await screen.findByRole('alert')).textContent).toBe(
      translate(locale, 'update.required.page'),
    );
  });

  it('the application on a phone asks for the new version', async () => {
    vi.spyOn(Platform, 'OS', 'get').mockReturnValue('android');
    answer(426, updateRequired);

    renderIn(locale, 'http://api.test');

    expect((await screen.findByRole('alert')).textContent).toBe(
      translate(locale, 'update.required.app'),
    );
  });
});

describe('says nothing about updating', () => {
  it('when the API serves this version', async () => {
    const requests = answer(200, { minimumClientVersion: {} });

    renderIn('ru', '');
    await waitFor(() => {
      expect(requests).toHaveLength(1);
    });

    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('when the API cannot be reached: the application works offline', async () => {
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Network request failed')));

    renderIn('ru', '');
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(screen.queryByRole('alert')).toBeNull();
  });
});
