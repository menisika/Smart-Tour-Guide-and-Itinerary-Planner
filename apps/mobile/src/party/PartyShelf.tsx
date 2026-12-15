import type { OutingListing } from '@promenade/contracts';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { partyApi, type PartyApi } from '../api/party';
import { useTranslator } from '../i18n/LocaleProvider';
import { currentToken } from '../identity';
import { deviceSeconds } from '../routes/collection/ids';
import { dayText } from '../routes/request/say';
import { ListTitle } from '../ui/lists/ListTitle';
import { SettingRow } from '../ui/lists/Settings';
import { useTheme } from '../ui/theme/theme';

export interface PartyShelfProps {
  /** Leads to creating an Outing with a Party. */
  readonly onNew: () => void;
  /** Opens the Invitation page of an Outing the person organises. */
  readonly onOpen: (invitationToken: string) => void;
  /** Changes whenever the screen comes into sight again: the list is read anew. */
  readonly seen?: number;
  readonly api?: PartyApi;
  /** The clock of the device, in seconds; given by a test. */
  readonly now?: number | null;
  /**
   * Whether this device holds a Guest. A device that holds nobody organises
   * nothing, so the list is not asked for: the server would refuse it.
   */
  readonly holdsGuest?: () => Promise<boolean>;
}

const deviceHoldsGuest = async (): Promise<boolean> => (await currentToken()) !== null;

/**
 * The walks with friends on the shelf of Routes (`PTY-2`): the way to invite
 * a Party, and the Outings this person organises, each with where its Party
 * stands — so that the Organizer finds their Party again, on this device or
 * another (S1.10-01: the read of a person's Outings). A device that holds
 * nobody has none, and is only offered the way to invite.
 */
export function PartyShelf({
  onNew,
  onOpen,
  seen = 0,
  api = partyApi,
  now = deviceSeconds(),
  holdsGuest = deviceHoldsGuest,
}: PartyShelfProps) {
  const translator = useTranslator();
  const { t } = translator;
  const theme = useTheme();
  const [outings, setOutings] = useState<readonly OutingListing[]>([]);

  useEffect(() => {
    const abort = new AbortController();
    const stopped = () => abort.signal.aborted;
    void (async () => {
      if (!(await holdsGuest().catch(() => false)) || stopped()) return;
      const answer = await api.outings(abort.signal);
      if (!stopped() && answer.kind === 'ok') setOutings(answer.data.outings);
    })();
    return () => {
      abort.abort();
    };
  }, [api, seen, holdsGuest]);

  return (
    <View>
      <ListTitle>{t('party.list.title')}</ListTitle>
      <View
        role="list"
        aria-label={t('party.list.title')}
        style={
          theme.system === 'android'
            ? {}
            : {
                borderRadius: theme.radius.card,
                backgroundColor: theme.color.surface2,
                overflow: 'hidden',
              }
        }
      >
        <View role="listitem">
          <SettingRow
            first
            icon="people"
            label={t('party.list.new')}
            note={t('party.list.new.note')}
            onPress={onNew}
          />
        </View>
        {outings.map((listing) => {
          const { startAt, timeZone } = listing.outing;
          return (
            <View role="listitem" key={listing.outingId}>
              <SettingRow
                icon="calendar"
                label={t('party.list.row', {
                  day: dayText(translator, startAt, timeZone, now),
                  time: translator.time(startAt * 1000, timeZone),
                })}
                note={t('party.list.row.note', {
                  state: t(`party.state.${listing.state}`),
                  answered: listing.answered,
                  members: listing.members,
                })}
                onPress={() => {
                  onOpen(listing.invitationToken);
                }}
              />
            </View>
          );
        })}
      </View>
    </View>
  );
}
