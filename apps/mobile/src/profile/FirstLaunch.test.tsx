// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { Platform } from 'react-native';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { PROFILE_STORAGE_KEY } from './browser-profile-keeping';
import { FirstLaunch } from './FirstLaunch';
import { neutralProfile } from './profile.types';
import { ProfileProvider, useProfile } from './ProfileProvider';

// The router's own `Redirect` needs a navigator around it; here it says where it leads.
vi.mock('expo-router', () => ({
  Redirect: ({ href }: { readonly href: string }) => <output data-leads-to={href} />,
}));

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

/** Lets the provider read the browser, and whatever follows from it happen. */
const settled = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)));

const ledTo = () => document.querySelector('[data-leads-to]')?.getAttribute('data-leads-to');

function Skip() {
  const kept = useProfile();
  return (
    <button
      onClick={() => {
        void kept.save(neutralProfile, 'skipped');
      }}
    >
      skip
    </button>
  );
}

const launched = () => (
  <ProfileProvider>
    <FirstLaunch>
      <main>the first destination</main>
    </FirstLaunch>
    <Skip />
  </ProfileProvider>
);

describe('the first launch', () => {
  it('takes a person who has not been through the set-up to it, in place of the first destination', async () => {
    render(launched());

    await waitFor(() => {
      expect(ledTo()).toBe('/setup');
    });
    expect(screen.queryByRole('main')).toBeNull();
  });

  it.each(['done', 'skipped'])(
    'shows the first destination to a person whose set-up is %s',
    async (setUp) => {
      window.localStorage.setItem(
        PROFILE_STORAGE_KEY,
        JSON.stringify({ profile: neutralProfile, setUp }),
      );
      render(launched());
      await settled();

      expect(screen.getByRole('main')).toBeTruthy();
      expect(ledTo()).toBeUndefined();
    },
  );

  it('shows the first destination once the person has skipped the set-up', async () => {
    render(launched());
    await waitFor(() => {
      expect(ledTo()).toBe('/setup');
    });

    await act(async () => {
      screen.getByRole('button').click();
      await Promise.resolve();
    });

    expect(screen.getByRole('main')).toBeTruthy();
    expect(ledTo()).toBeUndefined();
  });

  it('sends the first destination itself from the server that renders the page', () => {
    const page = renderToString(launched());

    expect(page).toContain('the first destination');
    expect(page).not.toContain('data-leads-to');
  });

  it('shows nothing on a phone for the moment its database takes to open', () => {
    const web = Platform.OS;
    Platform.OS = 'android';
    try {
      render(
        <ProfileProvider keeping={{ status: 'opening' }}>
          <FirstLaunch>
            <main>the first destination</main>
          </FirstLaunch>
        </ProfileProvider>,
      );

      expect(screen.queryByRole('main')).toBeNull();
      expect(ledTo()).toBeUndefined();
    } finally {
      Platform.OS = web;
    }
  });

  it('shows the first destination outside the provider of the Profile', async () => {
    render(
      <FirstLaunch>
        <main>the first destination</main>
      </FirstLaunch>,
    );
    await settled();

    expect(screen.getByRole('main')).toBeTruthy();
    expect(ledTo()).toBeUndefined();
  });
});
