import { useState } from 'react';
import { Linking, ScrollView, View } from 'react-native';

import { useInterfaceLanguage } from '../i18n/InterfaceLanguage';
import { useTranslator } from '../i18n/LocaleProvider';
import { useDeviceDatabase } from '../storage/DeviceDatabaseContext';
import { Icon } from '../ui/base/Icon';
import { Touch } from '../ui/base/Touch';
import { Txt } from '../ui/base/Txt';
import { Options } from '../ui/controls/Options';
import { Heading } from '../ui/layout/Heading';
import { Over } from '../ui/layout/Over';
import { SettingList } from '../ui/lists/Settings';
import { Thumb } from '../ui/route/Thumb';
import { Banner } from '../ui/states/Banner';
import { useTheme } from '../ui/theme/theme';
import { PageColumn, ROOT_TOP } from './PageColumn';
import { tasteCounts, withStoryLanguage } from './profile-edits';
import { useProfile } from './ProfileProvider';
import { photoCredits, type PhotoCredit } from './set-up-pictures';
import type { SetUpStep } from './SetUpScreen';

/** The side of a photograph in the list of credits, as in a row of Places (`PlaceRow`). */
const THUMB = 44;

/**
 * Whom one photograph is to be credited to: the photograph itself, what it
 * shows, its author and its licence. The row leads to the page the
 * photograph was taken from, which holds the licence itself.
 */
function CreditRow({ credit, first }: { readonly credit: PhotoCredit; readonly first: boolean }) {
  const theme = useTheme();
  const { space } = theme;
  return (
    <Touch
      accessibilityRole="link"
      onPress={() => {
        // A device with nothing to open a page with keeps the credit in sight all the same.
        Linking.openURL(credit.page).catch(() => undefined);
      }}
      style={[
        {
          flexDirection: 'row',
          alignItems: 'center',
          gap: space[12],
          minHeight: theme.size.control,
          paddingVertical: space[8],
        },
        first ? null : { boxShadow: `inset 0 0.5px 0 ${theme.color.rule}` },
      ]}
    >
      <Thumb photo={credit.source} kind={credit.kind} size={THUMB} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Txt type="body">{credit.name}</Txt>
        <Txt type="caption" tone="ink2">
          {`${credit.author} · ${credit.licence}`}
        </Txt>
      </View>
      <Icon name="external" tone="ink3" size={theme.size.iconS} />
    </Touch>
  );
}

export interface ProfileViewProps {
  /** Opens a page of the set-up, to change what is set. */
  readonly onEdit: (page: Exclude<SetUpStep, 'welcome'>) => void;
}

/**
 * The Profile and the two languages (`PRF-5`, `PRF-7`): the third
 * destination of the application, on a phone and on the web
 * (`design/approved/D-03`, `profile`; `D-05`, `web-profile`). Each row says
 * what is set now and opens where it is changed — the pages of the set-up for
 * the Interests, the Dealbreakers and the pace, a list for each language.
 *
 * The last group says whom the photographs of the application are to be
 * credited to: the credit a licence asks for stands here, in one list, and
 * on no photograph.
 *
 * The rows of the approved screen that lead to what is not built yet — the
 * account, the settings of an Outing, the journal — come with their steps: a
 * row that opens nothing is not drawn.
 */
export function ProfileView({ onEdit }: ProfileViewProps) {
  const theme = useTheme();
  const { space } = theme;
  const android = theme.system === 'android';
  const { t } = useTranslator();
  const language = useInterfaceLanguage();
  const kept = useProfile();
  const deviceData = useDeviceDatabase();

  const [choosing, setChoosing] = useState<'interface' | 'stories' | 'credits' | null>(null);
  const [writeFailed, setWriteFailed] = useState(false);

  const { profile } = kept;
  const nameOf = (code: string) =>
    language.languages.find((one) => one.code === code)?.name ?? code;
  const close = () => {
    setChoosing(null);
  };

  // The first row of each list follows something else: the device, the interface.
  const codes: readonly (string | null)[] = [null, ...language.languages.map(({ code }) => code)];
  const names = language.languages.map(({ name }) => ({ label: name }));
  // Each language is named in itself; the first row is in the language of the interface.
  const langs = [language.locale, ...language.languages.map(({ code }) => code)];

  const chooseStoryLanguage = (code: string | null) => {
    kept.save(withStoryLanguage(profile, code), kept.setUp === 'done' ? 'done' : 'skipped').then(
      () => {
        setWriteFailed(false);
      },
      () => {
        setWriteFailed(true);
      },
    );
  };

  const held = writeFailed || deviceData.status === 'failed';
  const credits = photoCredits(language.locale);

  return (
    <PageColumn>
      <ScrollView
        contentContainerStyle={{
          paddingHorizontal: android ? space[16] : space[20],
          paddingBottom: space[24],
        }}
      >
        <View style={{ height: theme.system === 'web' ? space[24] : ROOT_TOP }} />
        <View role="main" aria-label={t('profile.title')}>
          <Heading title={t('profile.title')} />
          {held ? (
            <View style={{ marginBottom: space[16] }}>
              <Banner
                icon="warning"
                tone="warn"
                lead={t('profile.notKept.lead')}
                rest={t('profile.notKept.rest')}
              />
            </View>
          ) : null}
          {kept.state === 'loading' ? null : (
            <>
              <SettingList
                title={t('profile.preferences')}
                rows={[
                  {
                    icon: 'star',
                    label: t('profile.interests'),
                    value: t('profile.interests.liked', tasteCounts(profile)),
                    onPress: () => {
                      onEdit('interests');
                    },
                  },
                  {
                    icon: 'lock',
                    label: t('profile.dealbreakers'),
                    value:
                      profile.dealbreakers.length === 0
                        ? t('profile.dealbreakers.none')
                        : t('profile.dealbreakers.count', { count: profile.dealbreakers.length }),
                    onPress: () => {
                      onEdit('limits');
                    },
                  },
                  {
                    icon: 'walk',
                    label: t('profile.pace'),
                    value: t(`pace.${profile.pace}`),
                    onPress: () => {
                      onEdit('limits');
                    },
                  },
                ]}
              />
              <View style={{ height: space[12] }} />
              <SettingList
                title={t('profile.languages')}
                rows={[
                  {
                    icon: 'globe',
                    label: t('profile.interfaceLanguage'),
                    value: nameOf(language.locale),
                    onPress: () => {
                      setChoosing('interface');
                    },
                  },
                  {
                    icon: 'voice',
                    label: t('profile.storyLanguage'),
                    value: nameOf(profile.storyLanguage ?? language.locale),
                    onPress: () => {
                      setChoosing('stories');
                    },
                  },
                ]}
              />
              <View style={{ height: space[12] }} />
            </>
          )}
          <SettingList
            title={t('profile.about')}
            rows={[
              {
                icon: 'camera',
                label: t('profile.photoCredits'),
                onPress: () => {
                  setChoosing('credits');
                },
              },
            ]}
          />
        </View>
      </ScrollView>

      {choosing === 'interface' ? (
        <Over
          label={t('profile.interfaceLanguage')}
          title={t('profile.interfaceLanguage')}
          closeLabel={t('profile.close')}
          onClose={close}
        >
          <Options
            name={t('profile.interfaceLanguage')}
            items={[{ label: t('settings.language.device') }, ...names]}
            langs={langs}
            chosen={codes.indexOf(language.chosen)}
            onChoose={(index) => {
              language.choose(codes[index] ?? null);
              close();
            }}
          />
        </Over>
      ) : null}
      {choosing === 'stories' ? (
        <Over
          label={t('profile.storyLanguage')}
          title={t('profile.storyLanguage')}
          closeLabel={t('profile.close')}
          onClose={close}
        >
          <Options
            name={t('profile.storyLanguage')}
            items={[{ label: t('profile.storyLanguage.same') }, ...names]}
            langs={langs}
            chosen={codes.indexOf(profile.storyLanguage)}
            onChoose={(index) => {
              chooseStoryLanguage(codes[index] ?? null);
              close();
            }}
          />
        </Over>
      ) : null}
      {choosing === 'credits' ? (
        <Over
          label={t('profile.photoCredits')}
          title={t('profile.photoCredits')}
          closeLabel={t('profile.close')}
          onClose={close}
        >
          <View role="list" aria-label={t('profile.photoCredits')}>
            {credits.map((credit, index) => (
              <View key={credit.page} role="listitem">
                <CreditRow credit={credit} first={index === 0} />
              </View>
            ))}
          </View>
        </Over>
      ) : null}
    </PageColumn>
  );
}
