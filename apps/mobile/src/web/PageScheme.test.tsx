// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { ThemeProvider } from '../ui/theme/theme';
import { PageScheme } from './PageScheme';

afterEach(() => {
  cleanup();
  document.documentElement.style.colorScheme = '';
});

describe('the scheme the browser draws its own parts in', () => {
  it('is dark on a dark page and light on a light or a sunlit one, and follows the theme', () => {
    const { rerender } = render(
      <ThemeProvider scheme="dark">
        <PageScheme />
      </ThemeProvider>,
    );
    expect(document.documentElement.style.colorScheme).toBe('dark');

    for (const scheme of ['light', 'sun'] as const) {
      rerender(
        <ThemeProvider scheme={scheme}>
          <PageScheme />
        </ThemeProvider>,
      );
      expect(document.documentElement.style.colorScheme).toBe('light');
    }
  });
});
