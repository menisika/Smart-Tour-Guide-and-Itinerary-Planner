// @vitest-environment jsdom
import { act } from '@testing-library/react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { View } from 'react-native';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { color } from '../tokens.generated';
import { ThemeProvider, useTheme } from './theme';

function Ground() {
  const theme = useTheme();
  return <View testID="ground" style={{ backgroundColor: theme.color.mGround }} />;
}

const page = () => (
  <ThemeProvider>
    <Ground />
  </ThemeProvider>
);

/** A browser whose system is dark. */
function darkBrowser() {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query === '(prefers-color-scheme: dark)',
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
}

/** The colour of a token as the browser states it. */
function stated(value: string): string {
  const probe = document.createElement('div');
  probe.style.backgroundColor = value;
  return probe.style.backgroundColor;
}

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

describe('a page of the server taken over by a dark browser', () => {
  it('turns dark, with no difference between the two pages on the way', async () => {
    // The server knows no scheme: it draws the page light.
    const served = renderToString(page());
    darkBrowser();
    const container = document.createElement('div');
    container.innerHTML = served;
    document.body.append(container);
    const ground = () => container.querySelector<HTMLElement>('[data-testid="ground"]');
    expect(ground()?.style.backgroundColor).toBe(stated(color.light.mGround));

    const differences: unknown[] = [];
    await act(async () => {
      hydrateRoot(container, page(), {
        onRecoverableError: (error) => {
          differences.push(error);
        },
      });
      await Promise.resolve();
    });

    expect(differences).toEqual([]);
    expect(ground()?.style.backgroundColor).toBe(stated(color.dark.mGround));
  });
});
