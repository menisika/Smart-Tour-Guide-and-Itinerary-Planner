// @vitest-environment jsdom
import { supportedLocales, translate, type Locale } from '@promenade/i18n';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { Linking } from 'react-native';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { InterfaceLanguage } from '../i18n/InterfaceLanguage';
import { LocaleProvider } from '../i18n/LocaleProvider';
import { ProfileScreen } from '../screens/ProfileScreen';
import { DeviceDatabaseContext } from '../storage/DeviceDatabaseContext';
import { PROFILE_STORAGE_KEY } from './browser-profile-keeping';
import { neutralProfile, type Profile } from './profile.types';
import { ProfileProvider } from './ProfileProvider';
import { setUpPictures } from './set-up-pictures';

const router = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock('expo-router', () => ({ router }));

afterEach(() => {
  cleanup();
  router.push.mockClear();
  window.localStorage.clear();
  vi.restoreAllMocks();
});

const profile: Profile = {
  interests: { history: 'like', architecture: 'like', nightlife: 'dislike' },
  dealbreakers: ['no-stairs', 'no-paid-entry'],
  pace: 'relaxed',
  storyLanguage: null,
};

const kept = (): { profile: Profile; setUp: string } | null =>
  JSON.parse(window.localStorage.getItem(PROFILE_STORAGE_KEY) ?? 'null') as {
    profile: Profile;
    setUp: string;
  } | null;

function keep(what: Profile, setUp: 'done' | 'skipped') {
  window.localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify({ profile: what, setUp }));
}

function renderIn(locale: Locale, children: ReactNode) {
  return render(
    <LocaleProvider locale={locale}>
      <ProfileProvider>{children}</ProfileProvider>
    </LocaleProvider>,
  );
}

describe.each(supportedLocales)('the Profile screen, in "%s"', (locale) => {
  const other = supportedLocales.find((code) => code !== locale) ?? locale;
  const say = (key: Parameters<typeof translate>[1], values?: Parameters<typeof translate>[2]) =>
    translate(locale, key, values);
  /** The row of a setting: its name, and what is set now. */
  const row = (label: string) => screen.findByRole('button', { name: new RegExp(`^${label}`) });

  it('is one main region under one heading', async () => {
    keep(profile, 'done');
    renderIn(locale, <ProfileScreen />);

    const main = screen.getByRole('main', { name: say('profile.title') });
    expect(within(main).getByRole('heading', { level: 1 }).textContent).toBe(say('profile.title'));
    await row(say('profile.interests'));
    expect(
      within(main)
        .getAllByRole('heading', { level: 2 })
        .map((one) => one.textContent),
    ).toEqual([say('profile.preferences'), say('profile.languages'), say('profile.about')]);
  });

  it('credits every photograph of the application in one list: what it shows, its author, its licence', async () => {
    keep(profile, 'done');
    const opened = vi.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    renderIn(locale, <ProfileScreen />);
    const pictures = [setUpPictures.welcome, setUpPictures.interests].filter(
      (picture) => picture !== null,
    );
    expect(pictures).toHaveLength(2);

    // Closed, the list says nothing yet: the row leads to it.
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(await row(say('profile.photoCredits')));

    const list = within(screen.getByRole('dialog', { name: say('profile.photoCredits') }));
    const credits = list.getAllByRole('listitem');
    expect(credits.map((one) => one.textContent)).toEqual(
      pictures.map(
        (picture) => `${picture.names[locale] ?? ''}${picture.author} · ${picture.licence}`,
      ),
    );
    for (const picture of pictures) {
      expect(picture.author).not.toBe('');
      expect(picture.licence).not.toBe('');
    }
    // Each credit shows the photograph it is for, beside what it shows.
    expect(credits.map((one) => one.querySelector('img')?.getAttribute('src'))).toEqual(
      pictures.map((picture) => picture.source),
    );

    // A credit leads to the page the photograph was taken from.
    const first = pictures[0];
    fireEvent.click(within(credits[0] ?? document.body).getByRole('link'));
    expect(opened).toHaveBeenCalledWith(first?.page);

    // The cross at the end of the sheet's head closes it.
    const cross = screen.getAllByRole('button', { name: say('profile.close') }).at(-1);
    fireEvent.click(cross ?? document.body);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('says what is set: the Interests, the Dealbreakers, the pace and the two languages', async () => {
    keep(profile, 'done');
    renderIn(locale, <ProfileScreen />);

    // Both what is liked and what is not: a dislike is set as deliberately as a like.
    expect((await row(say('profile.interests'))).textContent).toContain(
      say('profile.interests.liked', { liked: 2, disliked: 1 }),
    );
    expect((await row(say('profile.dealbreakers'))).textContent).toBe(
      `${say('profile.dealbreakers')}${say('profile.dealbreakers.count', { count: 2 })}`,
    );
    expect((await row(say('profile.pace'))).textContent).toBe(
      `${say('profile.pace')}${say('pace.relaxed')}`,
    );
    expect((await row(say('profile.interfaceLanguage'))).textContent).toBe(
      `${say('profile.interfaceLanguage')}${say('language.name')}`,
    );
    // Stories follow the interface until the person chooses otherwise.
    expect((await row(say('profile.storyLanguage'))).textContent).toBe(
      `${say('profile.storyLanguage')}${say('language.name')}`,
    );
  });

  it('shows the neutral Profile of a skipped set-up', async () => {
    keep(neutralProfile, 'skipped');
    renderIn(locale, <ProfileScreen />);

    expect((await row(say('profile.interests'))).textContent).toContain(
      say('profile.interests.liked', { liked: 0, disliked: 0 }),
    );
    expect((await row(say('profile.dealbreakers'))).textContent).toContain(
      say('profile.dealbreakers.none'),
    );
    expect((await row(say('profile.pace'))).textContent).toContain(say('pace.normal'));
  });

  it('opens the page where each preference is changed', async () => {
    keep(profile, 'done');
    renderIn(locale, <ProfileScreen />);

    fireEvent.click(await row(say('profile.interests')));
    fireEvent.click(await row(say('profile.dealbreakers')));
    fireEvent.click(await row(say('profile.pace')));

    expect(router.push.mock.calls).toEqual([
      [{ pathname: '/setup', params: { edit: 'interests' } }],
      [{ pathname: '/setup', params: { edit: 'limits' } }],
      [{ pathname: '/setup', params: { edit: 'limits' } }],
    ]);
  });

  it('lets the person choose the language of Stories apart from the language of the interface', async () => {
    keep(profile, 'done');
    document.cookie = `promenade_language=${locale}; Path=/`;
    render(
      <InterfaceLanguage>
        <ProfileProvider>
          <ProfileScreen />
        </ProfileProvider>
      </InterfaceLanguage>,
    );

    // Stories in the other language: the interface stays as it is.
    fireEvent.click(await row(say('profile.storyLanguage')));
    const stories = within(screen.getByRole('dialog', { name: say('profile.storyLanguage') }));
    expect(stories.getAllByRole('radio').map((one) => one.textContent)).toEqual([
      say('profile.storyLanguage.same'),
      'Русский',
      'English',
    ]);
    expect(stories.getByRole('radio', { checked: true }).textContent).toBe(
      say('profile.storyLanguage.same'),
    );
    fireEvent.click(stories.getByRole('radio', { name: translate(other, 'language.name') }));

    await waitFor(() => {
      expect(kept()?.profile.storyLanguage).toBe(other);
    });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(say('profile.title'));
    expect((await row(say('profile.storyLanguage'))).textContent).toBe(
      `${say('profile.storyLanguage')}${translate(other, 'language.name')}`,
    );
    expect((await row(say('profile.interfaceLanguage'))).textContent).toBe(
      `${say('profile.interfaceLanguage')}${say('language.name')}`,
    );
    // The rest of the Profile is as it was, and the set-up is not asked again.
    expect(kept()).toEqual({ profile: { ...profile, storyLanguage: other }, setUp: 'done' });

    // The interface in the other language: the Stories stay as they are.
    fireEvent.click(await row(say('profile.interfaceLanguage')));
    const shown = within(screen.getByRole('dialog', { name: say('profile.interfaceLanguage') }));
    fireEvent.click(shown.getByRole('radio', { name: translate(other, 'language.name') }));

    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
      translate(other, 'profile.title'),
    );
    expect(document.documentElement.lang).toBe(other);
    expect(kept()?.profile.storyLanguage).toBe(other);

    // Back to Stories that follow the interface.
    fireEvent.click(
      await screen.findByRole('button', {
        name: new RegExp(`^${translate(other, 'profile.storyLanguage')}`),
      }),
    );
    fireEvent.click(
      screen.getByRole('radio', { name: translate(other, 'profile.storyLanguage.same') }),
    );
    await waitFor(() => {
      expect(kept()?.profile.storyLanguage).toBeNull();
    });
  });

  it('closes a list of languages without choosing', async () => {
    keep(profile, 'done');
    renderIn(locale, <ProfileScreen />);

    fireEvent.click(await row(say('profile.storyLanguage')));
    // The grabber, the first of the ways out, closes it.
    const grabber = screen.getAllByRole('button', { name: say('profile.close') })[0];
    fireEvent.click(grabber ?? document.body);

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(kept()).toEqual({ profile, setUp: 'done' });
  });

  it('says so when the device cannot keep what is set', async () => {
    render(
      <LocaleProvider locale={locale}>
        <DeviceDatabaseContext value={{ status: 'failed', error: new Error('disk full') }}>
          <ProfileScreen />
        </DeviceDatabaseContext>
      </LocaleProvider>,
    );

    const notice = await screen.findByRole('status');
    expect(notice.textContent).toBe(`${say('profile.notKept.lead')}${say('profile.notKept.rest')}`);
  });

  it('says so when a change could not be written, and keeps showing the change', async () => {
    keep(profile, 'done');
    renderIn(locale, <ProfileScreen />);
    await row(say('profile.storyLanguage'));
    expect(screen.queryByRole('status')).toBeNull();
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
    });

    fireEvent.click(await row(say('profile.storyLanguage')));
    fireEvent.click(screen.getByRole('radio', { name: translate(other, 'language.name') }));

    expect((await screen.findByRole('status')).textContent).toContain(say('profile.notKept.lead'));
    expect((await row(say('profile.storyLanguage'))).textContent).toContain(
      translate(other, 'language.name'),
    );
  });

  it('gives every control a role and a name', async () => {
    keep(profile, 'done');
    const { container } = renderIn(locale, <ProfileScreen />);
    fireEvent.click(await row(say('profile.storyLanguage')));

    for (const control of container.querySelectorAll(
      'a, button, input, select, [tabindex], [role=button], [role=radio]',
    )) {
      // The dimmed screen behind a sheet, which a press closes, is hidden from a
      // screen reader and out of the keyboard's way: no control to name.
      if (control.closest('[aria-hidden="true"]') !== null) continue;
      const name = control.getAttribute('aria-label') ?? control.textContent;
      expect(name.trim(), control.outerHTML).not.toBe('');
    }
  });

  it('draws with no provider around it: the neutral Profile', () => {
    render(
      <LocaleProvider locale={locale}>
        <ProfileScreen />
      </LocaleProvider>,
    );

    expect(screen.getByRole('main', { name: say('profile.title') })).toBeTruthy();
    expect(
      screen.getByRole('button', { name: new RegExp(`^${say('profile.pace')}`) }).textContent,
    ).toContain(say('pace.normal'));
  });
});
