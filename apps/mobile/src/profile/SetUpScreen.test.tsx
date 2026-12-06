// @vitest-environment jsdom
import { dealbreakers, paces, themeIds } from '@promenade/contracts';
import { supportedLocales, translate, type Locale } from '@promenade/i18n';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { BackHandler, Platform } from 'react-native';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { InterfaceLanguage } from '../i18n/InterfaceLanguage';
import { LocaleProvider } from '../i18n/LocaleProvider';
import { PROFILE_STORAGE_KEY } from './browser-profile-keeping';
import { neutralProfile, type Profile } from './profile.types';
import { ProfileProvider } from './ProfileProvider';
import { setUpPictures } from './set-up-pictures';
import { SetUpScreen } from './SetUpScreen';

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

/** What the browser keeps of the Profile now; `null` before anything was kept. */
const kept = (): { profile: Profile; setUp: string } | null =>
  JSON.parse(window.localStorage.getItem(PROFILE_STORAGE_KEY) ?? 'null') as {
    profile: Profile;
    setUp: string;
  } | null;

function keep(profile: Profile, setUp: 'done' | 'skipped') {
  window.localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify({ profile, setUp }));
}

function renderIn(locale: Locale, children: ReactNode) {
  return render(
    <LocaleProvider locale={locale}>
      <ProfileProvider>{children}</ProfileProvider>
    </LocaleProvider>,
  );
}

describe.each(supportedLocales)('the set-up of the first launch, in "%s"', (locale) => {
  const say = (key: Parameters<typeof translate>[1], values?: Parameters<typeof translate>[2]) =>
    translate(locale, key, values);
  const press = (name: string) => {
    fireEvent.click(screen.getByRole('button', { name }));
  };
  const theme = (themeId: (typeof themeIds)[number], taste: 'like' | 'neutral' | 'dislike') =>
    `${say(`theme.${themeId}`)}: ${say(`setup.taste.${taste}`)}`;

  /** Opens the set-up on a device that has no Profile yet, and waits until that is known. */
  async function open(onLeave = vi.fn()) {
    renderIn(locale, <SetUpScreen onLeave={onLeave} />);
    await screen.findByRole('heading', { level: 1, name: say('setup.welcome.title') });
    // The browser has been read: nothing is kept in it.
    await waitFor(() => {
      expect(kept()).toBeNull();
    });
    return onLeave;
  }

  it('produces the neutral Profile when the set-up is skipped', async () => {
    const onLeave = await open();

    press(say('setup.skip'));

    await waitFor(() => {
      expect(kept()).toEqual({ profile: neutralProfile, setUp: 'skipped' });
    });
    // All themes neutral, no Dealbreakers, normal pace.
    expect(kept()?.profile).toEqual({
      interests: {},
      dealbreakers: [],
      pace: 'normal',
      storyLanguage: null,
    });
    expect(onLeave).toHaveBeenCalledTimes(1);
  });

  it('produces the neutral Profile when it is skipped after themes were marked', async () => {
    const onLeave = await open();

    press(say('setup.welcome.start'));
    press(theme('history', 'neutral'));
    press(theme('nightlife', 'neutral'));
    press(say('setup.skip'));

    await waitFor(() => {
      expect(kept()).toEqual({ profile: neutralProfile, setUp: 'skipped' });
    });
    expect(onLeave).toHaveBeenCalledTimes(1);
  });

  it('goes from the welcome to the Interests, then to the Dealbreakers and the pace, and keeps what was set', async () => {
    const onLeave = await open();
    expect(screen.getByText(say('setup.welcome.note'))).toBeTruthy();
    expect(screen.getByText(say('setup.welcome.guest'))).toBeTruthy();

    press(say('setup.welcome.start'));
    expect(screen.getByText(say('setup.step', { step: 1, steps: 2 }))).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
      say('setup.interests.title'),
    );
    // Every theme of the list is offered, neutral to begin with.
    for (const themeId of themeIds) {
      expect(screen.getByRole('button', { name: theme(themeId, 'neutral') })).toBeTruthy();
    }

    // One tap likes a theme; a second says "not interested"; a third takes it back.
    press(theme('history', 'neutral'));
    press(theme('nightlife', 'neutral'));
    press(theme('nightlife', 'like'));
    press(theme('markets', 'neutral'));
    press(theme('markets', 'like'));
    press(theme('markets', 'dislike'));
    expect(screen.getByRole('button', { name: theme('history', 'like') })).toBeTruthy();
    expect(screen.getByRole('button', { name: theme('nightlife', 'dislike') })).toBeTruthy();
    expect(screen.getByRole('button', { name: theme('markets', 'neutral') })).toBeTruthy();

    press(say('setup.next'));
    expect(screen.getByText(say('setup.step', { step: 2, steps: 2 }))).toBeTruthy();
    // The count of the steps says where one is; the page has one main heading, its own.
    expect(screen.getAllByRole('heading', { level: 1 }).map((one) => one.textContent)).toEqual([
      say('setup.limits.title'),
    ]);
    const switches = screen.getAllByRole('switch');
    expect(switches.map((one) => one.textContent)).toEqual(
      dealbreakers.map((dealbreaker) => say(`dealbreaker.${dealbreaker}`)),
    );
    expect(switches.every((one) => one.getAttribute('aria-checked') === 'false')).toBe(true);

    fireEvent.click(screen.getByRole('switch', { name: say('dealbreaker.no-stairs') }));
    expect(
      screen
        .getByRole('switch', { name: say('dealbreaker.no-stairs') })
        .getAttribute('aria-checked'),
    ).toBe('true');

    const pace = within(screen.getByRole('radiogroup', { name: say('setup.pace') }));
    expect(pace.getAllByRole('radio').map((one) => one.textContent)).toEqual(
      paces.map((one) => say(`pace.${one}`)),
    );
    expect(pace.getByRole('radio', { checked: true }).textContent).toBe(say('pace.normal'));
    fireEvent.click(pace.getByRole('radio', { name: say('pace.relaxed') }));

    // Nothing is kept before the person is done.
    expect(kept()).toBeNull();
    press(say('setup.done'));

    await waitFor(() => {
      expect(kept()).toEqual({
        profile: {
          interests: { history: 'like', nightlife: 'dislike' },
          dealbreakers: ['no-stairs'],
          pace: 'relaxed',
          storyLanguage: null,
        },
        setUp: 'done',
      });
    });
    expect(onLeave).toHaveBeenCalledTimes(1);
  });

  it('leads back a page at a time, and keeps what was marked on the way', async () => {
    await open();
    press(say('setup.welcome.start'));
    press(theme('views', 'neutral'));
    press(say('setup.next'));

    press(say('setup.back'));
    expect(screen.getByRole('button', { name: theme('views', 'like') })).toBeTruthy();
    press(say('setup.back'));
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(say('setup.welcome.title'));
  });

  it('takes the focus to the heading of each page it leads to, and says which page is in front', async () => {
    const onStep = vi.fn();
    renderIn(locale, <SetUpScreen onLeave={vi.fn()} onStep={onStep} />);
    await screen.findByRole('heading', { level: 1, name: say('setup.welcome.title') });
    // The page a person arrives at is the browser's to focus.
    expect(document.activeElement).toBe(document.body);
    expect(onStep).toHaveBeenLastCalledWith('welcome');

    const focused = (title: Parameters<typeof say>[0]) => {
      const heading = screen.getByRole('heading', { level: 1, name: say(title) });
      expect(document.activeElement).toBe(heading);
      // It takes the focus, and stays out of the keyboard's round of controls.
      expect(heading.getAttribute('tabindex')).toBe('-1');
    };
    const pressAt = (name: string) => {
      const button = screen.getByRole('button', { name });
      button.focus();
      fireEvent.click(button);
    };

    pressAt(say('setup.welcome.start'));
    focused('setup.interests.title');
    expect(onStep).toHaveBeenLastCalledWith('interests');
    pressAt(say('setup.next'));
    focused('setup.limits.title');
    expect(onStep).toHaveBeenLastCalledWith('limits');
    pressAt(say('setup.back'));
    focused('setup.interests.title');
    pressAt(say('setup.back'));
    focused('setup.welcome.title');
    expect(onStep).toHaveBeenLastCalledWith('welcome');
  });

  it("goes back a page on Android's own back, and leaves the welcome to the system", async () => {
    type Listener = Parameters<typeof BackHandler.addEventListener>[1];
    // The press itself says nothing the set-up reads.
    const pressed = {} as Parameters<Listener>[0];
    const heard: Listener[] = [];
    const listen = vi.spyOn(BackHandler, 'addEventListener').mockImplementation((_, handler) => {
      heard.push(handler);
      return { remove: () => heard.splice(heard.indexOf(handler), 1) };
    });
    const web = Platform.OS;
    Platform.OS = 'android';
    try {
      await open();
      // On the welcome nothing listens: the system answers.
      expect(heard).toHaveLength(0);

      press(say('setup.welcome.start'));
      press(say('setup.next'));
      expect(heard).toHaveLength(1);

      let taken: boolean | null | undefined;
      act(() => {
        taken = heard[0]?.(pressed);
      });
      expect(taken).toBe(true);
      expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
        say('setup.interests.title'),
      );

      act(() => {
        heard[0]?.(pressed);
      });
      expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
        say('setup.welcome.title'),
      );
      expect(heard).toHaveLength(0);
    } finally {
      Platform.OS = web;
      listen.mockRestore();
    }
  });

  it('writes no credit on a photograph: the credits stand in the Profile', async () => {
    const { container } = renderIn(locale, <SetUpScreen onLeave={vi.fn()} />);
    await screen.findByRole('heading', { level: 1, name: say('setup.welcome.title') });
    const pictures = [setUpPictures.welcome, setUpPictures.interests].filter(
      (picture) => picture !== null,
    );
    const uncredited = () => {
      // The photograph is there, and neither its author nor its licence is said anywhere on the page.
      expect(container.querySelector('img')).not.toBeNull();
      for (const picture of pictures) {
        expect(container.textContent).not.toContain(picture.author);
        expect(container.textContent).not.toContain(picture.licence);
        expect(container.innerHTML).not.toContain(picture.author);
      }
    };

    uncredited();
    press(say('setup.welcome.start'));
    uncredited();
  });

  it('names its groups as the Profile names its own: the Dealbreakers and the pace', async () => {
    await open();
    press(say('setup.welcome.start'));
    press(say('setup.next'));

    const names = screen.getAllByRole('heading', { level: 2 });
    expect(names.map((one) => one.textContent)).toEqual([
      say('setup.dealbreakers'),
      say('setup.pace'),
    ]);
    // One style for the name of a group: the same face, size and colour.
    const [first, second] = names.map((one) => one.getAttribute('style'));
    expect(first).toBe(second);
    // Every Dealbreaker stands in its group, and the pace in its own.
    expect(
      within(screen.getByRole('group', { name: say('setup.dealbreakers') })).getAllByRole('switch'),
    ).toHaveLength(dealbreakers.length);
    expect(screen.getByRole('radiogroup', { name: say('setup.pace') })).toBeTruthy();
  });

  it('says that "not interested" is soft and a Dealbreaker is hard, with a control of its own for each', async () => {
    await open();

    press(say('setup.welcome.start'));
    // Soft: a chip with three states, on a page that says so and has no switch.
    expect(screen.getByText(say('setup.interests.note'))).toBeTruthy();
    expect(screen.queryAllByRole('switch')).toHaveLength(0);

    press(say('setup.next'));
    // Hard: a switch, on a page that says a Route never breaks it — and no chip of a theme.
    expect(screen.getByText(say('setup.limits.note'))).toBeTruthy();
    expect(screen.getAllByRole('switch')).toHaveLength(dealbreakers.length);
    for (const themeId of themeIds) {
      expect(screen.queryByRole('button', { name: theme(themeId, 'neutral') })).toBeNull();
    }
  });

  it('gives every control of every page a role and a name', async () => {
    const { container } = renderIn(locale, <SetUpScreen onLeave={vi.fn()} />);
    const named = () => {
      for (const control of container.querySelectorAll(
        'a, button, input, select, [tabindex], [role=button], [role=switch], [role=radio]',
      )) {
        // The dimmed screen behind a sheet, which a press closes, is hidden from a
        // screen reader and out of the keyboard's way: no control to name.
        if (control.closest('[aria-hidden="true"]') !== null) continue;
        const name = control.getAttribute('aria-label') ?? control.textContent;
        expect(name.trim(), control.outerHTML).not.toBe('');
      }
    };

    await screen.findByRole('heading', { level: 1, name: say('setup.welcome.title') });
    named();
    press(say('setup.language'));
    named();
    fireEvent.click(screen.getByRole('button', { name: say('setup.language.close') }));
    press(say('setup.welcome.start'));
    named();
    press(say('setup.next'));
    named();
  });

  it('keeps the Profile of a person who comes back to the set-up and skips it', async () => {
    const profile: Profile = { ...neutralProfile, dealbreakers: ['no-alcohol'], pace: 'brisk' };
    keep(profile, 'done');
    const onLeave = vi.fn();
    renderIn(locale, <SetUpScreen onLeave={onLeave} />);
    await screen.findByRole('heading', { level: 1, name: say('setup.welcome.title') });

    press(say('setup.welcome.start'));
    press(say('setup.next'));
    // The pages open on what is set.
    await waitFor(() => {
      expect(
        screen
          .getByRole('switch', { name: say('dealbreaker.no-alcohol') })
          .getAttribute('aria-checked'),
      ).toBe('true');
    });
    press(say('setup.back'));
    press(say('setup.skip'));

    expect(onLeave).toHaveBeenCalledTimes(1);
    expect(kept()).toEqual({ profile, setUp: 'done' });
  });

  it('changes one page of the Profile at a time, and keeps every change at once', async () => {
    const profile: Profile = { ...neutralProfile, interests: { history: 'like' } };
    keep(profile, 'skipped');
    const onLeave = vi.fn();

    const interests = renderIn(locale, <SetUpScreen edit="interests" onLeave={onLeave} />);
    await screen.findByRole('button', { name: theme('history', 'like') });
    press(theme('history', 'like'));
    await waitFor(() => {
      expect(kept()?.profile.interests).toEqual({ history: 'dislike' });
    });
    // A page opened from the Profile is no step of the set-up and cannot be skipped.
    expect(screen.queryByText(say('setup.step', { step: 1, steps: 2 }))).toBeNull();
    expect(screen.queryByRole('button', { name: say('setup.skip') })).toBeNull();
    press(say('setup.done'));
    expect(onLeave).toHaveBeenCalledTimes(1);
    interests.unmount();

    renderIn(locale, <SetUpScreen edit="limits" onLeave={onLeave} />);
    fireEvent.click(await screen.findByRole('switch', { name: say('dealbreaker.no-inside') }));
    fireEvent.click(screen.getByRole('radio', { name: say('pace.brisk') }));
    await waitFor(() => {
      expect(kept()).toEqual({
        profile: {
          interests: { history: 'dislike' },
          dealbreakers: ['no-inside'],
          pace: 'brisk',
          storyLanguage: null,
        },
        setUp: 'done',
      });
    });
    press(say('setup.back'));
    expect(onLeave).toHaveBeenCalledTimes(2);
  });

  it('switches the language of the interface from the welcome, one control away', async () => {
    const other = supportedLocales.find((code) => code !== locale) ?? locale;
    document.cookie = `promenade_language=${locale}; Path=/`;
    render(
      <InterfaceLanguage>
        <ProfileProvider>
          <SetUpScreen onLeave={vi.fn()} />
        </ProfileProvider>
      </InterfaceLanguage>,
    );
    await screen.findByRole('heading', { level: 1, name: say('setup.welcome.title') });

    press(say('setup.language'));
    const languages = within(screen.getByRole('dialog', { name: say('setup.language') }));
    expect(languages.getByRole('radio', { checked: true }).textContent).toBe(say('language.name'));
    fireEvent.click(languages.getByRole('radio', { name: translate(other, 'language.name') }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
      translate(other, 'setup.welcome.title'),
    );
  });
});
