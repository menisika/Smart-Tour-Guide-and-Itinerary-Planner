import {
  type Dealbreaker,
  dealbreakers,
  MAX_MEMBER_NAME,
  MAX_WISH_LENGTH,
  paces,
  type PartyAnswer,
  themeIds,
} from '@promenade/contracts';
import { View } from 'react-native';

import { useTranslator } from '../i18n/LocaleProvider';
import { GroupName } from '../profile/GroupName';
import type { Profile } from '../profile/profile.types';
import { dealbreakerSigns, themeSigns } from '../profile/signs';
import { Txt } from '../ui/base/Txt';
import { Chip } from '../ui/controls/Chip';
import { Chips } from '../ui/controls/Chips';
import { Field } from '../ui/controls/Field';
import { Segments } from '../ui/controls/Segments';
import { Switch } from '../ui/controls/Switch';
import { Banner } from '../ui/states/Banner';
import { useTheme } from '../ui/theme/theme';

/** What the form holds while it is filled in: the five questions of `PTY-4`. */
export interface AnswerDraft {
  readonly name: string;
  readonly likedThemes: readonly string[];
  readonly dealbreakers: readonly Dealbreaker[];
  readonly pace: PartyAnswer['pace'];
  readonly wish: string;
}

/** An empty answer: nothing liked, nothing ruled out, the normal pace. */
export const emptyDraft: AnswerDraft = {
  name: '',
  likedThemes: [],
  dealbreakers: [],
  pace: 'normal',
  wish: '',
};

/** The answer a member gave, to change it. */
export function draftOfAnswer(answer: PartyAnswer): AnswerDraft {
  return {
    name: answer.name,
    likedThemes: answer.likedThemes,
    dealbreakers: answer.dealbreakers,
    pace: answer.pace,
    wish: answer.wish ?? '',
  };
}

/**
 * The answer pre-filled from the Profile of this device (`PTY-4`): the
 * themes it likes, its Dealbreakers and its pace. A disliked theme is no
 * question of the five, so it is not carried.
 */
export function draftOfProfile(profile: Profile): AnswerDraft {
  return {
    ...emptyDraft,
    likedThemes: themeIds.filter((themeId) => profile.interests[themeId] === 'like'),
    dealbreakers: profile.dealbreakers,
    pace: profile.pace,
  };
}

/** True when the Profile says anything the answer would carry. */
export function profileSaysSomething(profile: Profile): boolean {
  return (
    Object.values(profile.interests).includes('like') ||
    profile.dealbreakers.length > 0 ||
    profile.pace !== 'normal'
  );
}

/** The answer to send: in the reader's language, the Wish `null` when none was written. */
export function answerOfDraft(draft: AnswerDraft, language: string): PartyAnswer {
  const wish = draft.wish.trim();
  return {
    name: draft.name.trim().slice(0, MAX_MEMBER_NAME),
    language,
    likedThemes: [...draft.likedThemes],
    dealbreakers: dealbreakers.filter((dealbreaker) => draft.dealbreakers.includes(dealbreaker)),
    pace: draft.pace,
    wish: wish === '' ? null : wish.slice(0, MAX_WISH_LENGTH),
  };
}

export interface AnswerFormProps {
  readonly draft: AnswerDraft;
  readonly onChange: (draft: AnswerDraft) => void;
  /** The answer was taken from the Profile of this device: the band says so, and that it stays. */
  readonly fromProfile: boolean;
  /** The name is missing and the answer was sent: the field says so. */
  readonly nameMissing: boolean;
}

/**
 * The answer to an Invitation (`PTY-3`, `PTY-4`; the approved `party-answer`
 * and `web-invitation`): a name, what the member likes, what they definitely
 * don't want, their pace and, if they have one, a Wish — five questions, in a
 * minute, with no account. It holds nothing: the screen owns the draft.
 */
export function AnswerForm({ draft, onChange, fromProfile, nameMissing }: AnswerFormProps) {
  const { t } = useTranslator();
  const theme = useTheme();
  const { space } = theme;
  const toggle = <T,>(items: readonly T[], item: T, on: boolean): T[] =>
    on ? [...items.filter((one) => one !== item), item] : items.filter((one) => one !== item);

  return (
    <View style={{ gap: space[16] }}>
      {fromProfile ? (
        <Banner
          icon="person"
          lead={t('party.answer.prefilled')}
          rest={t('party.answer.prefilled.note')}
          tone="ok"
        />
      ) : null}
      <Field
        name={t('party.answer.name')}
        value={draft.name}
        hint={t('party.answer.name.hint')}
        wrong={nameMissing}
        {...(nameMissing ? { note: t('party.answer.noName.note') } : {})}
        onChangeText={(name) => {
          onChange({ ...draft, name: name.slice(0, MAX_MEMBER_NAME) });
        }}
      />
      <View style={{ gap: space[8] }}>
        <GroupName>
          {t(fromProfile ? 'party.answer.likes.fromProfile' : 'party.answer.likes')}
        </GroupName>
        <View role="group" aria-label={t('party.answer.likes')}>
          <Chips>
            {themeIds.map((themeId) => {
              const on = draft.likedThemes.includes(themeId);
              return (
                <Chip
                  key={themeId}
                  label={t(`theme.${themeId}`)}
                  icon={themeSigns[themeId]}
                  on={on}
                  onPress={() => {
                    onChange({ ...draft, likedThemes: toggle(draft.likedThemes, themeId, !on) });
                  }}
                />
              );
            })}
          </Chips>
        </View>
      </View>
      <View>
        <GroupName>{t('party.answer.dealbreakers')}</GroupName>
        <View role="group" aria-label={t('party.answer.dealbreakers')}>
          {dealbreakers.map((dealbreaker) => (
            <Switch
              key={dealbreaker}
              label={t(`dealbreaker.${dealbreaker}`)}
              icon={dealbreakerSigns[dealbreaker]}
              on={draft.dealbreakers.includes(dealbreaker)}
              onChange={(on) => {
                onChange({ ...draft, dealbreakers: toggle(draft.dealbreakers, dealbreaker, on) });
              }}
            />
          ))}
        </View>
      </View>
      <View style={{ gap: space[8] }}>
        <GroupName>{t('party.answer.pace')}</GroupName>
        <Segments
          name={t('party.answer.pace')}
          items={paces.map((pace) => ({ label: t(`pace.${pace}`) }))}
          chosen={paces.indexOf(draft.pace)}
          onChoose={(index) => {
            const pace = paces[index];
            if (pace !== undefined) onChange({ ...draft, pace });
          }}
        />
      </View>
      <Field
        name={t('party.answer.wish')}
        value={draft.wish}
        hint={t('party.answer.wish.hint')}
        onChangeText={(wish) => {
          onChange({ ...draft, wish: wish.slice(0, MAX_WISH_LENGTH) });
        }}
      />
      <Txt type="caption" tone="ink2">
        {t('party.answer.footnote')}
      </Txt>
    </View>
  );
}
