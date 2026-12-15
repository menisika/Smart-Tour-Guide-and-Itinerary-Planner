import { invitationPath, type PartyView } from '@promenade/contracts';
import { useState } from 'react';
import { Platform, View } from 'react-native';

import { apiOrigin } from '../api/client';
import type { PartyApi } from '../api/party';
import { handoverSystem } from '../handover/system';
import type { HandoverSystem } from '../handover/system-type';
import { useTranslator } from '../i18n/LocaleProvider';
import { Icon } from '../ui/base/Icon';
import { Txt } from '../ui/base/Txt';
import { Action } from '../ui/controls/Action';
import { Over } from '../ui/layout/Over';
import { SettingRow } from '../ui/lists/Settings';
import { Verdict } from '../ui/sheets/Verdict';
import { useTheme } from '../ui/theme/theme';

/**
 * The address of an Invitation, made as a Route Page's is (S1.10-01): on the
 * address the web was opened on — the machine's address on the network when
 * the environment is opened to a phone by `compose.lan.yaml` —, and in the
 * application on the API's address. `null` where neither is known.
 */
export function invitationAddress(invitationToken: string): string | null {
  const origin =
    Platform.OS === 'web' && typeof window !== 'undefined' ? window.location.origin : apiOrigin();
  return origin === null || origin === '' ? null : `${origin}${invitationPath(invitationToken)}`;
}

/** What the last action of the sheet did, said in its band. */
type Said =
  | { readonly kind: 'copied' }
  | { readonly kind: 'replaced' }
  | { readonly kind: 'failed'; readonly code: string };

export interface LinkSheetProps {
  readonly party: PartyView;
  readonly address: string | null;
  /** The link is the Organizer's to replace: the sheet does it, and hands on the Party with its new link. */
  readonly api: PartyApi;
  readonly onReplaced: (party: PartyView) => void;
  readonly onClose: () => void;
  /** Leads to the Invitation page, from the sheet of a new Outing. */
  readonly onOpen?: () => void;
  readonly system?: HandoverSystem;
}

/**
 * The Invitation ready to send (`PTY-2`, `PTY-12`; the approved
 * `party-create`, `link`): the link, sent through the system's share sheet
 * where there is one or copied where there is none, copied on its own, and
 * replaced when it went to the wrong people — the old one then opens nothing.
 */
export function LinkSheet({
  party,
  address,
  api,
  onReplaced,
  onClose,
  onOpen,
  system = handoverSystem,
}: LinkSheetProps) {
  const { t } = useTranslator();
  const theme = useTheme();
  const { space } = theme;
  const [said, setSaid] = useState<Said | null>(null);
  const [replacing, setReplacing] = useState(false);
  const message =
    address === null ? '' : t('party.link.message', { name: party.organizerName, link: address });

  const copy = async () => {
    if (address === null) return;
    try {
      await system.copy(address);
      setSaid({ kind: 'copied' });
    } catch {
      setSaid({ kind: 'failed', code: 'server.unexpected' });
    }
  };

  const send = async () => {
    if (address === null) return;
    if (system.shareLink !== null) {
      await system.shareLink(address, message).catch(() => undefined);
      return;
    }
    // A browser with a share sheet of its own hands the link to it; another copies it.
    const browser = globalThis.navigator as Navigator | undefined;
    if (typeof browser?.share === 'function') {
      try {
        await browser.share({
          title: t('party.title', { name: party.organizerName }),
          text: message,
          url: address,
        });
        return;
      } catch {
        // Closed without sending, or refused: the link is copied instead.
      }
    }
    await copy();
  };

  const replace = async () => {
    if (replacing) return;
    setReplacing(true);
    const replaced = await api.replaceInvitation(party.outingId);
    setReplacing(false);
    if (replaced.kind === 'ok') {
      setSaid({ kind: 'replaced' });
      onReplaced(replaced.data);
    } else {
      setSaid({
        kind: 'failed',
        code: replaced.kind === 'refused' ? replaced.code : 'server.unexpected',
      });
    }
  };

  return (
    <Over
      label={t('party.link.title')}
      title={t('party.link.title')}
      note={t('party.link.note')}
      closeLabel={t('party.link.close')}
      onClose={onClose}
    >
      <View style={{ gap: space[12] }}>
        <View style={{ gap: space[6] }}>
          <Txt type="label" tone="ink2">
            {t('party.link.label')}
          </Txt>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: space[10],
              padding: space[12],
              borderRadius: theme.radius.m,
              backgroundColor: theme.color.surface2,
            }}
          >
            <Txt type="body" selectable style={{ flex: 1, minWidth: 0 }}>
              {address ?? ''}
            </Txt>
            <Icon name="link" tone="ink2" size={theme.size.iconS} />
          </View>
        </View>
        <View role="status" aria-live="polite">
          {said === null ? null : said.kind === 'copied' ? (
            <Verdict kind="ok" lead={t('party.link.copied')} rest={address ?? ''} />
          ) : said.kind === 'replaced' ? (
            <Verdict
              kind="ok"
              lead={t('party.link.replaced')}
              rest={t('party.link.replaced.note')}
            />
          ) : (
            <Verdict
              kind="stop"
              lead={t('party.action.failed')}
              rest={t(`error.${said.code}` as 'error.server.unexpected')}
            />
          )}
        </View>
        <Action
          icon={theme.system === 'android' ? 'shareAndroid' : 'shareIos'}
          label={t('party.link.send')}
          disabled={address === null}
          onPress={() => void send()}
        />
        <View
          style={{
            borderRadius: theme.radius.card,
            backgroundColor: theme.color.surface2,
            overflow: 'hidden',
          }}
        >
          <SettingRow
            first
            icon="link"
            label={t('party.link.copy')}
            leads="here"
            onPress={() => void copy()}
          />
          <SettingRow
            icon="reload"
            label={t('party.link.replace')}
            note={t('party.link.replace.note')}
            leads="here"
            onPress={() => void replace()}
          />
        </View>
        {onOpen === undefined ? null : (
          <Action kind="second" icon="people" label={t('party.link.open')} onPress={onOpen} />
        )}
        <Txt type="caption" tone="ink2">
          {t('party.link.footnote')}
        </Txt>
      </View>
    </Over>
  );
}
