import { currentRouteVersion, type RoutePlace, type RouteVersion } from '@promenade/contracts';
import { View } from 'react-native';

import { useTranslator } from '../../i18n/LocaleProvider';
import { Txt } from '../../ui/base/Txt';
import { Over } from '../../ui/layout/Over';
import { SettingList } from '../../ui/lists/Settings';
import { useTheme } from '../../ui/theme/theme';
import { nameOf, type ShownStop } from '../request/offered';
import { changeText } from './say-version';

/**
 * The versions of a Route (`EDT-8`; the approved screen `versions--usual`):
 * each edit made a new one and the earlier ones stay; the newest first, each
 * with its time, its Places and what it changed in the one it was made from.
 * That one is the version listed under it, unless the Route was edited from
 * an earlier one — on two devices at once —; then it is named, by what it
 * changed itself: several versions may share a minute, never their changes.
 */
export function VersionsSheet({
  versions,
  timeZone,
  onClose,
}: {
  /** Every version of the Route, the oldest first. */
  readonly versions: readonly RouteVersion[];
  readonly timeZone: string;
  readonly onClose: () => void;
}) {
  const translator = useTranslator();
  const { t } = translator;
  const { space } = useTheme();
  const current = currentRouteVersion(versions)?.versionId ?? null;
  const byId = new Map(versions.map((version) => [version.versionId, version]));
  const newestFirst = [...versions].sort(
    (a, b) => b.createdAt - a.createdAt || (a.versionId < b.versionId ? 1 : -1),
  );
  /** What a version changed in the one it was made from: its line in the list. */
  const why = (version: RouteVersion) => {
    if (version.change === undefined) {
      return t('routes.versions.option', {
        character: t(`planning.character.${version.route.character}`),
      });
    }
    const parent = version.parentVersionId === null ? undefined : byId.get(version.parentVersionId);
    return changeText(
      translator,
      version.change,
      parent === undefined ? [version] : [version, parent],
    );
  };
  return (
    <Over
      label={t('routes.versions.title')}
      title={t('routes.versions.title')}
      note={t('routes.versions.note')}
      closeLabel={t('routes.close')}
      onClose={onClose}
    >
      <View role="list" aria-label={t('routes.versions.title')} style={{ gap: space[2] }}>
        {newestFirst.map((version, index) => {
          const places = t('options.places', {
            count: version.route.stops.filter((stop) => stop.type === 'place').length,
          });
          const parent =
            version.parentVersionId === null ? undefined : byId.get(version.parentVersionId);
          const what =
            version.versionId === current
              ? t('routes.versions.now', { places })
              : version.parentVersionId === null
                ? t('routes.versions.offered', { places })
                : t('routes.versions.edited', { places });
          const changed = why(version);
          // The version it was made from is named only where it is not the one listed under it.
          const from =
            parent === undefined || parent.versionId === newestFirst[index + 1]?.versionId
              ? null
              : parent.parentVersionId === null
                ? t('routes.versions.fromOffered')
                : t('routes.versions.from', { change: why(parent) });
          return (
            <View
              key={version.versionId}
              role="listitem"
              style={{ flexDirection: 'row', gap: space[12], paddingVertical: space[8] }}
            >
              <Txt
                type="bodyStrong"
                tone={version.versionId === current ? 'accentInk' : 'ink2'}
                style={{ minWidth: 48 }}
              >
                {translator.time(version.createdAt * 1000, timeZone)}
              </Txt>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Txt type="row">{what}</Txt>
                <Txt type="caption" tone="ink2">
                  {from === null ? changed : `${changed} · ${from}`}
                </Txt>
              </View>
            </View>
          );
        })}
      </View>
    </Over>
  );
}

/**
 * What can be done with one stop besides moving and removing it (`EDT-2`,
 * `EDT-4`): pinning it, so that a rebuild keeps it, and replacing it with a
 * similar Place that keeps the Route feasible.
 */
export function StopSheet({
  stop,
  pinned,
  similar,
  onPin,
  onReplace,
  onRemove,
  onClose,
}: {
  readonly stop: ShownStop;
  readonly pinned: boolean;
  /** The spare Places that may take its place, the most similar first (`EDT-4`). */
  readonly similar: readonly RoutePlace[];
  readonly onPin: () => void;
  readonly onReplace: (placeId: string) => void;
  readonly onRemove: () => void;
  readonly onClose: () => void;
}) {
  const translator = useTranslator();
  const { t } = translator;
  const { space } = useTheme();
  const isPlace = stop.type === 'place';
  return (
    <Over label={stop.name} title={stop.name} closeLabel={t('routes.close')} onClose={onClose}>
      <View style={{ gap: space[16] }}>
        <SettingList
          title={t('routes.stop.actions')}
          rows={[
            ...(isPlace
              ? [
                  {
                    icon: 'tack' as const,
                    label: t(pinned ? 'routes.edit.unpin' : 'routes.edit.pin'),
                    note: t(pinned ? 'routes.edit.unpin.note' : 'routes.edit.pin.note'),
                    onPress: onPin,
                  },
                ]
              : []),
            { icon: 'trash' as const, label: t('routes.edit.remove'), onPress: onRemove },
          ]}
        />
        {isPlace ? (
          similar.length === 0 ? (
            <View>
              <Txt type="bodyStrong">{t('routes.replace.none')}</Txt>
              <Txt type="label" tone="ink2">
                {t('routes.replace.none.note')}
              </Txt>
            </View>
          ) : (
            <SettingList
              title={t('routes.replace.title')}
              rows={similar.map((place) => ({
                icon: 'swap' as const,
                label: nameOf(place, translator.locale).name,
                note: t('routes.replace.note'),
                onPress: () => {
                  onReplace(place.placeId);
                },
              }))}
            />
          )
        ) : null}
      </View>
    </Over>
  );
}
