import type { RoutePlace, RouteVersion } from '@promenade/contracts';
import type { ReactNode } from 'react';
import { ScrollView, View } from 'react-native';

import { useTranslator } from '../../i18n/LocaleProvider';
import type { MapPosition } from '../../map';
import { Txt } from '../../ui/base/Txt';
import { Action } from '../../ui/controls/Action';
import { Field } from '../../ui/controls/Field';
import { Stepper } from '../../ui/controls/Stepper';
import { SheetHead } from '../../ui/layout/SheetHead';
import { PlaceRow } from '../../ui/lists/PlaceRow';
import { SettingList } from '../../ui/lists/Settings';
import { PhotoCredits } from '../../ui/route/PhotoCredits';
import { kindIcon } from '../../ui/route/Thumb';
import { Banner } from '../../ui/states/Banner';
import { useTheme } from '../../ui/theme/theme';
import { nameOf, type ShownOption } from '../request/offered';
import { distanceText, durationText } from '../request/say';
import { creditsOfStops, photoOfStop, type StopPhoto } from '../request/stop-photos';
import { type FoundPlace, pinnedOf } from './shown-version';
import { FitVerdict, Violations } from './VersionBody';

/** What the last edit came to, when it changed nothing: said over the list. */
export interface EditNotice {
  readonly icon: 'noNetwork' | 'alert' | 'warning';
  readonly lead: string;
  readonly rest: string;
}

/** What the last edit came to, when it changed nothing. */
function NoticeBand({ notice }: { readonly notice: EditNotice | null }) {
  if (notice === null) return null;
  return <Banner icon={notice.icon} tone="stop" lead={notice.lead} rest={notice.rest} />;
}

/** The sheet of a Route being edited scrolls as a whole; large text may need it. */
function Scroll({ label, children }: { readonly label: string; readonly children: ReactNode }) {
  const { space } = useTheme();
  return (
    <ScrollView
      aria-label={label}
      style={{ flex: 1 }}
      contentContainerStyle={{ gap: space[12], paddingBottom: space[16] }}
      showsVerticalScrollIndicator={false}
    >
      {children}
    </ScrollView>
  );
}

/**
 * A saved Route being edited (`EDT-1…5`; the approved screens `edit--usual`
 * and `edit--error`): whether it fits, what it breaks, a Place from the map,
 * a Custom Place, a rebuild around the pinned Places, and its stops — each
 * moved by its two keys, removed by the third, and pinned or replaced from
 * what a press of its name opens.
 */
export function EditList({
  version,
  shown,
  timeZone,
  notice,
  busy,
  onMove,
  onRemove,
  onStop,
  onAdd,
  onCustom,
  onRebuild,
}: {
  readonly version: RouteVersion;
  readonly shown: ShownOption;
  readonly timeZone: string;
  readonly notice: EditNotice | null;
  readonly busy: boolean;
  readonly onMove: (index: number, toIndex: number) => void;
  readonly onRemove: (index: number) => void;
  readonly onStop: (index: number) => void;
  readonly onAdd: () => void;
  readonly onCustom: () => void;
  readonly onRebuild: () => void;
}) {
  const translator = useTranslator();
  const { t } = translator;
  const { space } = useTheme();
  const pinned = pinnedOf(version);
  const last = shown.stops.length - 1;
  return (
    <>
      <SheetHead title={t('routes.edit.title')} />
      <Scroll label={t('routes.edit.title')}>
        <FitVerdict version={version} />
        <NoticeBand notice={notice} />
        {busy ? (
          <Txt type="label" tone="ink2" role="status">
            {t('routes.edit.busy')}
          </Txt>
        ) : null}
        <Violations version={version} />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -space[12] }}>
          <Action
            kind="plain"
            icon="map"
            label={t('routes.edit.fromMap')}
            disabled={busy}
            onPress={onAdd}
          />
          <Action
            kind="plain"
            icon="plus"
            label={t('routes.edit.custom')}
            disabled={busy}
            onPress={onCustom}
          />
          <Action
            kind="plain"
            icon="tack"
            label={t('routes.edit.rebuild')}
            // With nothing pinned a rebuild would plan the whole Route anew and drop
            // every Custom Place (`EDT-3`): it waits for a pin.
            disabled={busy || pinned.size === 0}
            onPress={onRebuild}
          />
        </View>
        {pinned.size === 0 ? (
          // Said under the rebuild it is about, closer to it than to the stops below.
          <Txt type="caption" tone="ink2" style={{ marginTop: -space[8] }}>
            {t('routes.edit.rebuild.none')}
          </Txt>
        ) : null}
        <View role="list" aria-label={t('options.stops')}>
          {shown.stops.map((stop, index) => {
            const isPinned = stop.type === 'place' && pinned.has(stop.id);
            const visit = t('routes.edit.visit', { visit: durationText(t, stop.visitSeconds) });
            const time = translator.time(stop.arriveAt * 1000, timeZone);
            return (
              <PlaceRow
                key={`${stop.type}:${stop.id}`}
                order={stop.order}
                name={stop.name}
                time={
                  isPinned
                    ? `${t('routes.edit.pinned')} · ${time} · ${visit}`
                    : `${time} · ${visit}`
                }
                kind={stop.type === 'break' ? 'cup' : (stop.place?.kindId ?? 'building')}
                {...photoProp(photoOfStop(stop))}
                pinned={isPinned}
                moveUp={t('routes.edit.moveUp')}
                moveDown={t('routes.edit.moveDown')}
                remove={t('routes.edit.remove')}
                first={index === 0}
                last={index === last}
                {...(busy
                  ? {}
                  : {
                      onMoveUp: () => {
                        onMove(index, index - 1);
                      },
                      onMoveDown: () => {
                        onMove(index, index + 1);
                      },
                      onRemove: () => {
                        onRemove(index);
                      },
                      onMore: () => {
                        onStop(index);
                      },
                    })}
                more={t('routes.edit.more')}
              />
            );
          })}
        </View>
        <PhotoCredits label={t('routes.photos.credits')} credits={creditsOfStops(shown.stops)} />
      </Scroll>
    </>
  );
}

/** The photograph a row of a stop shows, where its Place has one. */
function photoProp(photo: StopPhoto | undefined): { readonly photo?: { readonly uri: string } } {
  return photo === undefined ? {} : { photo: { uri: photo.url } };
}

/** What a tap on the map found, for the sheet of a Place from the map. */
export type FoundOnMap =
  | { readonly state: 'none-asked' }
  | { readonly state: 'looking' }
  | { readonly state: 'found'; readonly places: readonly FoundPlace[] };

/**
 * A Place added from the map (`EDT-2`, `EDT-3`; the approved screen
 * `edit--add`): a tap on the map finds the Places of the city a Route may stop
 * at there, the nearest chosen first; the spare Places the version carries
 * stand on the map and in a list below, for a keyboard and with no network.
 * The one chosen is added where it bends the walk least, re-timed and checked.
 */
export function AddBody({
  found,
  spares,
  chosen,
  notice,
  onChoose,
}: {
  readonly found: FoundOnMap;
  readonly spares: readonly RoutePlace[];
  readonly chosen: string | null;
  readonly notice: EditNotice | null;
  readonly onChoose: (place: RoutePlace) => void;
}) {
  const translator = useTranslator();
  const { t } = translator;
  const row = (place: RoutePlace, note: string) => ({
    icon: place.placeId === chosen ? ('check' as const) : kindIcon(place.kindId),
    label: nameOf(place, translator.locale).name,
    note: place.placeId === chosen ? `${t('routes.add.chosen')} · ${note}` : note,
    onPress: () => {
      onChoose(place);
    },
  });
  return (
    <>
      <SheetHead title={t('routes.add.title')} note={t('routes.add.note')} />
      <Scroll label={t('routes.add.title')}>
        <NoticeBand notice={notice} />
        {found.state === 'looking' ? (
          <Txt type="caption" tone="ink2" role="status">
            {t('routes.add.looking')}
          </Txt>
        ) : null}
        {found.state === 'found' && found.places.length > 0 ? (
          <SettingList
            title={t('routes.add.found')}
            rows={found.places.map(({ place, fromRoute }) =>
              row(
                place,
                t('routes.add.fromRoute', { distance: distanceText(translator, fromRoute) }),
              ),
            )}
          />
        ) : null}
        {spares.length > 0 ? (
          <SettingList
            title={t('routes.add.list')}
            rows={spares.map((place) => row(place, t('routes.add.near')))}
          />
        ) : null}
      </Scroll>
    </>
  );
}

/** The least, the most and the step of the time at a Custom Place, in minutes. */
export const CUSTOM_VISIT = { least: 5, most: 180, step: 5, first: 20 } as const;

/**
 * A Custom Place (`EDT-5`; the approved screen `edit--custom`): a name, a
 * point picked on the map and the time there. It has no Story and no rules of
 * entry; its time counts.
 */
export function CustomBody({
  name,
  point,
  visitMinutes,
  notice,
  onName,
  onVisit,
}: {
  readonly notice: EditNotice | null;
  readonly name: string;
  readonly point: MapPosition | null;
  readonly visitMinutes: number;
  readonly onName: (name: string) => void;
  readonly onVisit: (minutes: number) => void;
}) {
  const { t } = useTranslator();
  const { space } = useTheme();
  return (
    <>
      <SheetHead title={t('routes.custom.title')} note={t('routes.custom.note')} />
      <Scroll label={t('routes.custom.title')}>
        <NoticeBand notice={notice} />
        <Field
          name={t('routes.custom.name')}
          value={name}
          hint={t('routes.custom.name.hint')}
          onChangeText={onName}
        />
        <View role="status" style={{ flexDirection: 'row', gap: space[8], alignItems: 'center' }}>
          <Txt type="bodyStrong" style={{ flex: 1 }}>
            {t('routes.custom.point')}
          </Txt>
          <Txt type="label" tone={point === null ? 'ink2' : 'accentInk'}>
            {t(point === null ? 'routes.custom.point.pick' : 'routes.custom.point.picked')}
          </Txt>
        </View>
        <Stepper
          name={t('routes.custom.visit')}
          value={t('request.duration.minutes', { minutes: visitMinutes })}
          less={t('routes.custom.less')}
          more={t('routes.custom.more')}
          onLess={
            visitMinutes > CUSTOM_VISIT.least
              ? () => {
                  onVisit(visitMinutes - CUSTOM_VISIT.step);
                }
              : undefined
          }
          onMore={
            visitMinutes < CUSTOM_VISIT.most
              ? () => {
                  onVisit(visitMinutes + CUSTOM_VISIT.step);
                }
              : undefined
          }
        />
      </Scroll>
    </>
  );
}
