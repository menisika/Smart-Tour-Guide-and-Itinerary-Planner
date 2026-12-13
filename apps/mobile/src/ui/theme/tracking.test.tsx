// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { Platform } from 'react-native';
import { afterEach, describe, expect, it } from 'vitest';

import { Action } from '../controls/Action';
import { type } from '../tokens.generated';
import { ThemeProvider, useTheme } from './theme';

const os = Platform.OS;
afterEach(() => {
  cleanup();
  Platform.OS = os;
});

/** The letter spacing the theme gives each role, as a screen reads it. */
function Tracking() {
  const theme = useTheme();
  return (
    <output>
      {JSON.stringify(
        Object.fromEntries(
          Object.keys(type).map((role) => [
            role,
            theme.text(role as keyof typeof type).letterSpacing,
          ]),
        ),
      )}
    </output>
  );
}

function trackingOfRoles(): Record<string, number> {
  render(
    <ThemeProvider system="android" scheme="light">
      <Tracking />
    </ThemeProvider>,
  );
  return JSON.parse(screen.getByRole('status').textContent) as Record<string, number>;
}

describe('the tracking of the type on Android', () => {
  it('sets the words of the interface untracked where Android draws them, and keeps the numerals tracked', () => {
    // React Native's own Platform, as the phone's build sees it.
    Platform.OS = 'android';
    const tracking = trackingOfRoles();
    for (const role of ['action', 'row', 'title', 'titleL'] as const) {
      expect(type[role].tracking, role).toBeLessThan(0);
      expect(tracking[role], role).toBe(0);
    }
    expect(tracking.clockL).toBeLessThan(0);
    expect(tracking.guideTitle).toBeLessThan(0);
  });

  it('keeps the tracking of the tokens wherever another engine draws, the Android theme of the web included', () => {
    const tracking = trackingOfRoles();
    for (const role of ['action', 'row', 'title', 'clockL'] as const) {
      expect(tracking[role], role).toBeLessThan(0);
    }
  });

  it('sets the label of a prominent action untracked on Android, where a tracked one that just fits breaks', () => {
    Platform.OS = 'android';
    render(
      <ThemeProvider system="android" scheme="light">
        <Action icon="plus" label="Добавить в маршрут" />
      </ThemeProvider>,
    );
    expect(getComputedStyle(screen.getByText('Добавить в маршрут')).letterSpacing).toBe('0px');
  });
});
