import {
  fileFormats,
  fileOf,
  linksOf,
  linkTargets,
  partsOf,
  type FileFormat,
  type HandoverRoute,
  type LinkTarget,
} from '@promenade/geo';
import type { MessageKey } from '@promenade/i18n';
import { useState } from 'react';
import { ScrollView, View } from 'react-native';

import { useTranslator } from '../i18n/LocaleProvider';
import { Txt } from '../ui/base/Txt';
import { Action } from '../ui/controls/Action';
import { Over } from '../ui/layout/Over';
import { SettingList, type SettingRowProps } from '../ui/lists/Settings';
import { Verdict } from '../ui/sheets/Verdict';
import { useTheme } from '../ui/theme/theme';
import { handoverSystem as systemOfThisBuild } from './system';
import type { HandoverSystem } from './system-type';

/** What each link target is called, by its identifier. */
const TARGET_NAMES: Readonly<Record<string, MessageKey>> = {
  yandex: 'routes.open.yandex',
  google: 'routes.open.google',
  apple: 'routes.open.apple',
};

const FILE_WORDS: Readonly<Record<FileFormat, { name: MessageKey; note: MessageKey }>> = {
  gpx: { name: 'routes.file.gpx', note: 'routes.file.gpx.note' },
  kml: { name: 'routes.file.kml', note: 'routes.file.kml.note' },
};

/** The link of the Route Page, as the sheet offers it. */
export type PageLink =
  /** The server holds the Route: its page has this address. */
  | { readonly state: 'ready'; readonly address: string }
  /** The Route is saved on this device and not yet delivered: it has no page yet. */
  | { readonly state: 'waiting' };

export interface HandoverSheetProps {
  /** What the sheet is called: "Share the route" on the Route screen. */
  readonly title: string;
  /** The Route as it is handed over (`handoverRouteOf`). */
  readonly route: HandoverRoute;
  /** The link of its Route Page to share; left out where the sheet offers none (the Route Page itself). */
  readonly link?: PageLink;
  /** The system the actions are carried out by; given by a test. */
  readonly system?: HandoverSystem;
  readonly onClose: () => void;
}

type Said =
  { readonly kind: 'copied'; readonly address: string } | { readonly kind: 'failed' } | null;

/**
 * Handing a Route over (`EDT-7`, `EDT-9`; ADR-0032): the link of its Route
 * Page — copied, or handed to the share sheet on a phone —, the Route opened
 * in Yandex Maps, Google Maps or Apple Maps, Yandex Maps first, or saved as a
 * GPX or KML file. One sheet for the Route screen of the application and of
 * the web and for the Route Page.
 *
 * Only the stops leave the product: a start or a finish taken from the
 * person's position never does (`handoverOf`). When a Route needs more than
 * one link for an application, the sheet says how many points a link holds
 * and in how many parts the Route goes before the first link opens, and
 * offers the file instead.
 */
export function HandoverSheet({
  title,
  route,
  link,
  system = systemOfThisBuild,
  onClose,
}: HandoverSheetProps) {
  const { t } = useTranslator();
  const theme = useTheme();
  const { space } = theme;
  const [parts, setParts] = useState<LinkTarget | null>(null);
  const [said, setSaid] = useState<Said>(null);

  /** Runs an action of the system, and says when it failed. */
  const carry = (action: () => Promise<void>, then: Said = null) => {
    setSaid(null);
    action().then(
      () => {
        setSaid(then);
      },
      () => {
        setSaid({ kind: 'failed' });
      },
    );
  };

  const saveFile = (format: FileFormat) => {
    carry(() => system.saveFile(fileOf(route, format)));
  };

  const notice =
    said === null ? null : (
      <View role="status" aria-live="polite">
        {said.kind === 'copied' ? (
          // What was copied, rather than the note the link's section already says.
          <Verdict kind="ok" lead={t('routes.share.copied')} rest={said.address} />
        ) : (
          <Verdict
            kind="stop"
            lead={t('routes.handover.failed')}
            rest={t('routes.handover.failed.note')}
          />
        )}
      </View>
    );

  let body;
  if (parts !== null) {
    const links = linksOf(route, parts);
    const app = t(TARGET_NAMES[parts.id] ?? 'routes.open.title');
    body = (
      <View style={{ gap: space[12] }}>
        <View style={{ gap: space[4] }}>
          <Txt type="bodyStrong">{t('routes.parts.lead', { app, count: parts.pointsPerLink })}</Txt>
          <Txt type="label" tone="ink2">
            {t('routes.parts.note', { parts: links.length })}
          </Txt>
        </View>
        {notice}
        {links.map((address, index) => (
          <Action
            key={address}
            kind={index === 0 ? 'main' : 'second'}
            icon="external"
            label={t('routes.parts.open', { number: index + 1, count: links.length })}
            onPress={() => {
              carry(() => system.openLink(address));
            }}
          />
        ))}
        <Action
          kind="plain"
          icon="download"
          label={t('routes.file.title')}
          value={t('routes.file.gpx')}
          onPress={() => {
            saveFile('gpx');
          }}
        />
        <Action
          kind="plain"
          icon="chevronLeft"
          label={t('options.back')}
          onPress={() => {
            setSaid(null);
            setParts(null);
          }}
        />
      </View>
    );
  } else {
    const linkRows: SettingRowProps[] =
      link === undefined
        ? []
        : link.state === 'waiting'
          ? [
              {
                icon: 'link',
                label: t('routes.share.waiting'),
                note: t('routes.share.waiting.note'),
              },
            ]
          : [
              {
                icon: 'link',
                label: t('routes.share.copy'),
                onPress: () => {
                  carry(() => system.copy(link.address), { kind: 'copied', address: link.address });
                },
                leads: 'here' as const,
              },
              ...(system.shareLink === null
                ? []
                : [
                    {
                      icon:
                        theme.system === 'android'
                          ? ('shareAndroid' as const)
                          : ('shareIos' as const),
                      label: t('routes.share.send'),
                      onPress: () => {
                        const share = system.shareLink;
                        if (share !== null) carry(() => share(link.address, route.name));
                      },
                      leads: 'out' as const,
                    },
                  ]),
            ];
    const openRows: SettingRowProps[] = linkTargets.map((target) => {
      const count = partsOf(route, target).length;
      return {
        label: t(TARGET_NAMES[target.id] ?? 'routes.open.title'),
        ...(count > 1 ? { note: t('routes.parts.count', { count }) } : {}),
        leads: count > 1 ? ('more' as const) : ('out' as const),
        onPress: () => {
          const [only, ...more] = linksOf(route, target);
          if (only === undefined) return;
          if (more.length > 0) {
            setSaid(null);
            setParts(target);
            return;
          }
          carry(() => system.openLink(only));
        },
      };
    });
    const fileRows: SettingRowProps[] = fileFormats.map((format) => ({
      label: t(FILE_WORDS[format].name),
      note: t(FILE_WORDS[format].note),
      leads: 'out' as const,
      onPress: () => {
        saveFile(format);
      },
    }));
    body = (
      <View style={{ gap: space[16] }}>
        {notice}
        {linkRows.length === 0 ? null : (
          <View style={{ gap: space[6] }}>
            <SettingList title={t('routes.share.link')} rows={linkRows} />
            {link?.state === 'ready' ? (
              <Txt type="caption" tone="ink2">
                {t('routes.share.link.note')}
              </Txt>
            ) : null}
          </View>
        )}
        <View style={{ gap: space[6] }}>
          <SettingList title={t('routes.open.title')} rows={openRows} />
          <Txt type="caption" tone="ink2">
            {t('routes.open.differs')}
          </Txt>
        </View>
        <SettingList title={t('routes.file.title')} rows={fileRows} />
      </View>
    );
  }

  return (
    <Over label={title} title={title} closeLabel={t('routes.close')} onClose={onClose}>
      <ScrollView style={{ flexShrink: 1 }} contentContainerStyle={{ paddingBottom: space[4] }}>
        {body}
      </ScrollView>
    </Over>
  );
}
