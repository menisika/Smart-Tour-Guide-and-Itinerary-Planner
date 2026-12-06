import { dealbreakers, paces, themeIds } from '@promenade/contracts';
import type { MessageKey } from '@promenade/i18n';
import { useEffect, useRef, useState, type ComponentRef, type ReactNode, type Ref } from 'react';
import { BackHandler, Platform, View } from 'react-native';

import { useInterfaceLanguage } from '../i18n/InterfaceLanguage';
import { useTranslator } from '../i18n/LocaleProvider';
import { Icon } from '../ui/base/Icon';
import { Txt } from '../ui/base/Txt';
import { Action } from '../ui/controls/Action';
import { Chips } from '../ui/controls/Chips';
import { Dock } from '../ui/controls/Dock';
import { Options } from '../ui/controls/Options';
import { RoundControl } from '../ui/controls/RoundControl';
import { Segments } from '../ui/controls/Segments';
import { Switch } from '../ui/controls/Switch';
import { Taste } from '../ui/controls/Taste';
import { Bar, barReach } from '../ui/layout/Bar';
import { weight } from '../ui/layout/face';
import { Heading } from '../ui/layout/Heading';
import { Hero } from '../ui/layout/Hero';
import { Over } from '../ui/layout/Over';
import { Page } from '../ui/layout/Page';
import { SheetHead } from '../ui/layout/SheetHead';
import { useTheme } from '../ui/theme/theme';
import { Brand } from '../ui/web/Sign';
import { GroupName } from './GroupName';
import { PageColumn, useTopSpared } from './PageColumn';
import { nextTaste, tasteOf, withDealbreaker, withPace, withTaste } from './profile-edits';
import { neutralProfile, type Profile } from './profile.types';
import { useProfile } from './ProfileProvider';
import { setUpPictures, type SetUpPicture } from './set-up-pictures';
import { useStepFocus } from './step-focus';
import { dealbreakerSigns, themeSigns } from './signs';

/** The heights of the photographs at the head of the pages (design/screens/phone/before.js). */
const WELCOME_HEAD = { ios: 440, android: 460 } as const;
const INTERESTS_HEAD = 196;
/**
 * The share of the page a photograph takes at most: on a phone held upright
 * it reaches its height in the design first. Where the words and the buttons
 * need more of the page — a window held on its side, or text enlarged in a
 * browser —, the photograph gives way to them (`Page`).
 */
const WELCOME_SHARE = '58%';
const INTERESTS_SHARE = '30%';
/**
 * The least of the welcome's photograph, below which the page scrolls: a band
 * that leaves the name, the heading and both actions in sight on a phone held
 * on its side. Its bar holds one control, at the end of the line, clear of the
 * name at its start.
 */
const WELCOME_LEAST = 64;
/** The sign beside the name on the first page (design/system/css/screens.css, `tt-lockup`). */
const SIGN = 24;
/** The two pages after the welcome. */
const STEPS = 2;

/** A page of the set-up. */
export type SetUpStep = 'welcome' | 'interests' | 'limits';

/** The heading of each page, which is also its title in the browser's tab. */
const TITLES: Readonly<Record<SetUpStep, MessageKey>> = {
  welcome: 'setup.welcome.title',
  interests: 'setup.interests.title',
  limits: 'setup.limits.title',
};

/** The title of a page of the set-up: the key of its heading. */
export function setUpTitle(step: SetUpStep): MessageKey {
  return TITLES[step];
}

export interface SetUpScreenProps {
  /**
   * One page opened from the Profile, to change what is set (`PRF-5`): every
   * change is kept at once, and the page has one way out. Without it the
   * screen is the set-up of the first launch, from its welcome.
   */
  readonly edit?: Exclude<SetUpStep, 'welcome'>;
  /** The set-up was finished or skipped, or the page opened from the Profile is left. */
  readonly onLeave: () => void;
  /** Hears the page in front, when it opens and whenever it changes: the title of the tab follows it. */
  readonly onStep?: (step: SetUpStep) => void;
}

/**
 * How far the actions at the foot of a page stand from its bottom edge
 * (design/system/css/controls.css, `.tt-dock`; web.css for a page of the
 * web): a phone keeps the edge for the bar of its system, a browser has none.
 */
const FOOT = { ios: 38, android: 32, web: 16 } as const;

/**
 * A page with its words above and its actions at its foot, where a thumb is.
 * The words and the actions keep the height they need — the page gives way
 * around them (`Page`) —, and what the page has to spare stands between them.
 */
function Standing({
  children,
  foot,
  ref,
}: {
  readonly children: ReactNode;
  readonly foot: ReactNode;
  readonly ref?: Ref<ComponentRef<typeof View>>;
}) {
  const theme = useTheme();
  const { space } = theme;
  return (
    <View ref={ref} role="main" style={{ flexGrow: 1 }}>
      {children}
      {/* The room to spare; on a short page, the least distance between the words and the actions. */}
      <View style={{ flexGrow: 1, minHeight: space[16] }} />
      {/* The page has margins of its own: the actions reach as far as the words above them. */}
      <View style={{ marginHorizontal: -space[16] }}>{foot}</View>
      {/* The dock keeps a margin of its own under the actions; the rest of the distance is here. */}
      <View style={{ height: FOOT[theme.system] - space[12] }} />
    </View>
  );
}

/**
 * The photograph at the head of a page. Nothing is written on it: whom it is
 * to be credited to is said in the Profile, in the list of photo credits.
 */
function head(
  picture: SetUpPicture | null,
  share: `${number}%`,
  most: number,
  least: number,
  kicker?: string,
): {
  readonly hero?: ReactNode;
  readonly heroHeight?: `${number}%`;
  readonly heroMaxHeight?: number;
  readonly heroMinHeight?: number;
} {
  if (picture === null) return {};
  return {
    heroHeight: share,
    heroMaxHeight: most,
    heroMinHeight: least,
    hero: <Hero source={picture.source} {...(kicker === undefined ? {} : { kicker })} />,
  };
}

/**
 * The set-up of the first launch (`PRF-1`): the welcome, the Interests, then
 * the Dealbreakers and the pace — three pages of the approved screens
 * (`design/approved/D-03`: `welcome`, `interests`, `limits`). It can be
 * skipped from the first two; a skipped set-up keeps the neutral Profile.
 *
 * What is soft and what is hard are different controls on different pages:
 * a theme is a chip with three states, and "not interested" is said to be
 * soft; a Dealbreaker is a switch, and is said to be stricter.
 *
 * Opened from the Profile with `edit`, one of the two pages changes what is
 * set, and keeps every change as it is made.
 */
export function SetUpScreen({ edit, onLeave, onStep }: SetUpScreenProps) {
  const theme = useTheme();
  const { space } = theme;
  const android = theme.system === 'android';
  const { t } = useTranslator();
  const language = useInterfaceLanguage();
  const kept = useProfile();
  // A photograph reaches as far down a page of the web as it does on a phone.
  const spared = useTopSpared();

  const [step, setStep] = useState<SetUpStep>(edit ?? 'welcome');
  // The first launch works on a draft, kept when the person is done; a page
  // opened from the Profile works on the Profile itself.
  const [draft, setDraft] = useState<Profile | null>(null);
  const [choosingLanguage, setChoosingLanguage] = useState(false);
  // The page in front: its heading takes the focus when it changes.
  const main = useRef<ComponentRef<typeof View>>(null);
  useStepFocus(main, step);

  useEffect(() => {
    onStep?.(step);
  }, [onStep, step]);

  const editing = edit !== undefined;
  const profile = editing ? kept.profile : (draft ?? kept.profile);

  // Android's own "back" leads a page back, as the control at the top does,
  // instead of leaving the set-up with what was marked. From the welcome, and
  // from a page opened from the Profile, it is the system's to answer.
  useEffect(() => {
    if (Platform.OS !== 'android' || editing || step === 'welcome') return undefined;
    const heard = BackHandler.addEventListener('hardwareBackPress', () => {
      setStep(step === 'limits' ? 'interests' : 'welcome');
      return true;
    });
    return () => {
      heard.remove();
    };
  }, [editing, step]);

  const change = (next: Profile) => {
    if (editing) {
      // The Profile holds at once; a write that fails is said on the Profile screen.
      kept.save(next, 'done').catch(() => undefined);
    } else {
      setDraft(next);
    }
  };

  // The way on does not wait for a write: a saved Profile already holds.
  const finish = () => {
    kept.save(profile, 'done').catch(() => undefined);
    onLeave();
  };
  const skip = () => {
    // A skipped set-up keeps the neutral Profile. A person who has a Profile
    // and came back to these pages keeps it: skipping takes nothing away.
    if (kept.setUp === 'pending') kept.save(neutralProfile, 'skipped').catch(() => undefined);
    onLeave();
  };

  // A page opened from the Profile changes the Profile itself, so it waits for it.
  if (editing && kept.state === 'loading') {
    return (
      <PageColumn lifted>
        <Page />
      </PageColumn>
    );
  }

  const stepOf = (number: number) => t('setup.step', { step: number, steps: STEPS });

  if (step === 'welcome') {
    const most = (android ? WELCOME_HEAD.android : WELCOME_HEAD.ios) + spared;
    const chosen = language.languages.findIndex(({ code }) => code === language.locale);
    return (
      // Each page is a page of its own: it opens at its top, and none of the last one stays.
      <PageColumn key={step} lifted>
        <Page
          {...head(setUpPictures.welcome, WELCOME_SHARE, most, WELCOME_LEAST + spared)}
          bar={
            <Bar
              lead="none"
              overPhoto={setUpPictures.welcome !== null}
              trailing={
                <RoundControl
                  icon="globe"
                  label={t('setup.language')}
                  glass="regular"
                  onPress={() => {
                    setChoosingLanguage(true);
                  }}
                />
              }
            />
          }
        >
          <Standing
            ref={main}
            foot={
              <Dock stacked>
                <Action
                  label={t('setup.welcome.start')}
                  icon="tune"
                  onPress={() => {
                    setStep('interests');
                  }}
                />
                <Action label={t('setup.skip')} kind="plain" onPress={skip} />
              </Dock>
            }
          >
            <View style={{ marginBottom: space[16] }}>
              <Brand name={t('app.name')} sign={SIGN} />
            </View>
            <Heading title={t(TITLES.welcome)} note={t('setup.welcome.note')} />
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[6] }}>
              <Icon name="check" tone="ink2" size={theme.size.iconS} />
              <Txt type="label" tone="ink2" style={weight(500)}>
                {t('setup.welcome.guest')}
              </Txt>
            </View>
          </Standing>
        </Page>
        {choosingLanguage ? (
          <Over
            label={t('setup.language')}
            closeLabel={t('setup.language.close')}
            onClose={() => {
              setChoosingLanguage(false);
            }}
          >
            <SheetHead title={t('setup.language')} />
            <Options
              name={t('setup.language')}
              items={language.languages.map(({ name }) => ({ label: name }))}
              langs={language.languages.map(({ code }) => code)}
              chosen={chosen}
              onChoose={(index) => {
                const picked = language.languages[index];
                if (picked !== undefined) language.choose(picked.code);
                setChoosingLanguage(false);
              }}
            />
          </Over>
        ) : null}
      </PageColumn>
    );
  }

  if (step === 'interests') {
    const say = {
      like: t('setup.taste.like'),
      neutral: t('setup.taste.neutral'),
      dislike: t('setup.taste.dislike'),
    };
    return (
      <PageColumn key={step} lifted>
        <Page
          {...head(
            setUpPictures.interests,
            INTERESTS_SHARE,
            INTERESTS_HEAD + spared,
            // The way back at the start of the bar stands on the photograph, never on the
            // heading, and the count of the steps at the photograph's foot stays clear of it.
            barReach(theme) +
              (editing ? 0 : (theme.text('labelStrong').lineHeight ?? 0) + space[16]),
            editing ? undefined : stepOf(1),
          )}
          bar={
            <Bar
              leadLabel={t('setup.back')}
              overPhoto={setUpPictures.interests !== null}
              onLead={
                editing
                  ? onLeave
                  : () => {
                      setStep('welcome');
                    }
              }
            />
          }
        >
          <Standing
            ref={main}
            foot={
              editing ? (
                <Dock>
                  <Action label={t('setup.done')} icon="check" onPress={onLeave} />
                </Dock>
              ) : (
                <Dock>
                  <Action
                    label={t('setup.next')}
                    onPress={() => {
                      setStep('limits');
                    }}
                  />
                  <Action label={t('setup.skip')} kind="plain" onPress={skip} />
                </Dock>
              )
            }
          >
            <Heading title={t(TITLES.interests)} note={t('setup.interests.note')} />
            <Chips>
              {themeIds.map((themeId) => {
                const taste = tasteOf(profile, themeId);
                return (
                  <Taste
                    key={themeId}
                    label={t(`theme.${themeId}`)}
                    icon={themeSigns[themeId]}
                    value={taste}
                    say={say}
                    onPress={() => {
                      change(withTaste(profile, themeId, nextTaste(taste)));
                    }}
                  />
                );
              })}
            </Chips>
          </Standing>
        </Page>
      </PageColumn>
    );
  }

  return (
    <PageColumn key={step} lifted>
      <Page
        bar={
          <Bar
            title={editing ? '' : stepOf(STEPS)}
            titleIsHeading={false}
            leadLabel={t('setup.back')}
            onLead={
              editing
                ? onLeave
                : () => {
                    setStep('interests');
                  }
            }
          />
        }
      >
        <Standing
          ref={main}
          foot={
            <Dock>
              <Action label={t('setup.done')} icon="check" onPress={editing ? onLeave : finish} />
            </Dock>
          }
        >
          <Heading title={t(TITLES.limits)} note={t('setup.limits.note')} />
          {/* Two groups, each under its name, as the groups of the Profile are. */}
          <GroupName>{t('setup.dealbreakers')}</GroupName>
          <View role="group" aria-label={t('setup.dealbreakers')}>
            {dealbreakers.map((dealbreaker) => (
              <Switch
                key={dealbreaker}
                label={t(`dealbreaker.${dealbreaker}`)}
                icon={dealbreakerSigns[dealbreaker]}
                on={profile.dealbreakers.includes(dealbreaker)}
                onChange={(on) => {
                  change(withDealbreaker(profile, dealbreaker, on));
                }}
              />
            ))}
          </View>
          <View style={{ height: space[16] }} />
          <GroupName>{t('setup.pace')}</GroupName>
          <Segments
            name={t('setup.pace')}
            items={paces.map((pace) => ({ label: t(`pace.${pace}`) }))}
            chosen={paces.indexOf(profile.pace)}
            onChoose={(index) => {
              const pace = paces[index];
              if (pace !== undefined) change(withPace(profile, pace));
            }}
          />
          <Txt type="label" tone="ink2" style={[weight(500), { marginTop: space[8] }]}>
            {t('setup.pace.note')}
          </Txt>
        </Standing>
      </Page>
    </PageColumn>
  );
}
