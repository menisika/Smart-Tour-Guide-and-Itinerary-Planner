import { dealbreakers, paces, themeIds } from '@promenade/contracts';
import { useEffect, useState, type ReactNode } from 'react';
import { BackHandler, Platform, ScrollView, View } from 'react-native';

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
import { Bar } from '../ui/layout/Bar';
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

/** The heights of the photographs at the head of the pages (design/screens/phone/before.js). */
const WELCOME_HEAD = { ios: 440, android: 460 } as const;
const INTERESTS_HEAD = 196;
/**
 * The share of the page a photograph takes at most: on a phone held upright
 * it reaches its height in the design first. A short page — a window held on
 * its side, or text enlarged in a browser — keeps the rest for the words and
 * the buttons, and the photograph gives way.
 */
const WELCOME_SHARE = '58%';
const INTERESTS_SHARE = '30%';
/** The sign beside the name on the first page (design/system/css/screens.css, `tt-lockup`). */
const SIGN = 24;
/** The two pages after the welcome. */
const STEPS = 2;

/** A page of the set-up. */
export type SetUpStep = 'welcome' | 'interests' | 'limits';

export interface SetUpScreenProps {
  /**
   * One page opened from the Profile, to change what is set (`PRF-5`): every
   * change is kept at once, and the page has one way out. Without it the
   * screen is the set-up of the first launch, from its welcome.
   */
  readonly edit?: Exclude<SetUpStep, 'welcome'>;
  /** The set-up was finished or skipped, or the page opened from the Profile is left. */
  readonly onLeave: () => void;
}

/**
 * How far the actions at the foot of a page stand from its bottom edge
 * (design/system/css/controls.css, `.tt-dock`; web.css for a page of the
 * web): a phone keeps the edge for the bar of its system, a browser has none.
 */
const FOOT = { ios: 38, android: 32, web: 16 } as const;

/** A page with what scrolls above and the actions at its foot, where a thumb is. */
function Standing({ children, foot }: { readonly children: ReactNode; readonly foot: ReactNode }) {
  const theme = useTheme();
  const { space } = theme;
  return (
    <View role="main" style={{ flex: 1, minHeight: 0 }}>
      {/* Reached from a keyboard too: where the words do not fit, the arrows scroll them. */}
      <ScrollView
        tabIndex={0}
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingBottom: space[16] }}
      >
        {children}
      </ScrollView>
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
  kicker?: string,
): {
  readonly hero?: ReactNode;
  readonly heroHeight?: `${number}%`;
  readonly heroMaxHeight?: number;
} {
  if (picture === null) return {};
  return {
    heroHeight: share,
    heroMaxHeight: most,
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
export function SetUpScreen({ edit, onLeave }: SetUpScreenProps) {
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
      <PageColumn lifted>
        <Page
          {...head(setUpPictures.welcome, WELCOME_SHARE, most)}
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
            <Heading title={t('setup.welcome.title')} note={t('setup.welcome.note')} />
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
      <PageColumn lifted>
        <Page
          {...head(
            setUpPictures.interests,
            INTERESTS_SHARE,
            INTERESTS_HEAD + spared,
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
            <Heading title={t('setup.interests.title')} note={t('setup.interests.note')} />
            <Chips>
              {themeIds.map((themeId) => {
                const taste = tasteOf(profile, themeId);
                return (
                  <Taste
                    key={themeId}
                    label={t(`theme.${themeId}`)}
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
    <PageColumn lifted>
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
          foot={
            <Dock>
              <Action label={t('setup.done')} icon="check" onPress={editing ? onLeave : finish} />
            </Dock>
          }
        >
          <Heading title={t('setup.limits.title')} note={t('setup.limits.note')} />
          {/* Two groups, each under its name, as the groups of the Profile are. */}
          <GroupName>{t('setup.dealbreakers')}</GroupName>
          <View role="group" aria-label={t('setup.dealbreakers')}>
            {dealbreakers.map((dealbreaker) => (
              <Switch
                key={dealbreaker}
                label={t(`dealbreaker.${dealbreaker}`)}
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
