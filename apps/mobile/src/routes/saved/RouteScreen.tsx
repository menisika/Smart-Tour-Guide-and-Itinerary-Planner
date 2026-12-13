import {
  CUSTOM_PLACE_KIND,
  type RouteEdit,
  type RoutePlace,
  type RouteVersion,
} from '@promenade/contracts';
import { messageKeys, type MessageKey } from '@promenade/i18n';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { View } from 'react-native';

import { planningApi, type PlanningApi } from '../../api/planning';
import { routePagesApi, type RoutePagesApi } from '../../api/route-pages';
import { handoverRouteOf, pageAddressOf, sharedOfVersion } from '../../handover/handover-route';
import { HandoverSheet, type PageLink } from '../../handover/HandoverSheet';
import type { HandoverSystem } from '../../handover/system-type';
import { useTranslator, type Translator } from '../../i18n/LocaleProvider';
import { creditReach, MapView, type MapPosition, type MapRoute, type MapSource } from '../../map';
import { Action } from '../../ui/controls/Action';
import { RoundGroup } from '../../ui/controls/RoundGroup';
import { Bar, barReach, leadReach } from '../../ui/layout/Bar';
import { Page } from '../../ui/layout/Page';
import { StateView } from '../../ui/states/StateView';
import { Skeleton } from '../../ui/states/Skeleton';
import { useTheme } from '../../ui/theme/theme';
import { onLinesTaken, useRouteCollection, type RouteCollection } from '../collection';
import { deviceSeconds, randomUuid } from '../collection/ids';
import type { Making } from '../collection/saved-route';
import {
  editingEngine,
  serverTransport,
  type EditOutcome,
  type EditTransport,
} from '../editing/engine';
import { Frame } from '../request/Frame';
import { useWide } from '../request/layout';
import { boundsOfOption } from '../request/offered';
import { legTimeText } from '../request/Timeline';
import {
  AddBody,
  CUSTOM_VISIT,
  CustomBody,
  EditList,
  type EditNotice,
  type FoundOnMap,
} from './EditBodies';
import { ManageSheet } from './ManageSheet';
import { StopSheet, VersionsSheet } from './RouteSheets';
import { routeTitle } from './say-version';
import {
  addablePlaces,
  endsOfVersion,
  foundNear,
  insertionIndex,
  mapRouteOfVersion,
  pinnedOf,
  positionOfEnd,
  shownOfVersion,
  SPARES_ROUTE,
  sparesOnMap,
} from './shown-version';
import { useTimeZones } from './time-zones';
import { VersionBody } from './VersionBody';

/** The share of the height a phone leaves to the map above the sheet. */
const MAP_SHARE = { view: 0.36, edit: 0.26, pick: 0.5, expanded: 0.08 } as const;

/** The identifier of the point of a Custom Place on the map, while it is picked. */
const PICKED_ROUTE = 'picked';

/** How many similar Places a stop offers to be replaced with (`EDT-4`). */
const SIMILAR = 5;

/**
 * Where a tap on the map looks for Places to add (`EDT-2`): within a short
 * walk of the point, the nearest few — a tap names a place, not an area.
 */
const TAP_NEAR = { radiusMeters: 150, limit: 5 } as const;

type Loaded =
  | { readonly state: 'loading' }
  | { readonly state: 'missing' }
  | { readonly state: 'ready'; readonly version: RouteVersion; readonly name: string | null };

type Mode = 'view' | 'edit' | 'add' | 'custom';

type Sheet =
  | { readonly kind: 'versions'; readonly versions: readonly RouteVersion[] }
  | { readonly kind: 'manage' }
  | { readonly kind: 'share' }
  | { readonly kind: 'stop'; readonly index: number }
  | null;

export interface RouteScreenProps {
  readonly routeId: string;
  /** Leaves the screen: back to the collection. */
  readonly onBack: () => void;
  /** The collection of this device; given by a test. */
  readonly collection?: RouteCollection | null;
  readonly api?: PlanningApi;
  /** Where the address of the Route's page is asked for; given by a test. */
  readonly pages?: RoutePagesApi;
  /** How a Route is handed over; given by a test. */
  readonly system?: HandoverSystem;
  /** How the edits needing the server reach it; given by a test. */
  readonly transport?: EditTransport;
  readonly making?: Making;
}

const deviceMaking: Making = { newId: randomUuid, now: deviceSeconds };

const KNOWN_KEYS: ReadonlySet<string> = new Set(messageKeys);

/** What a person reads when an edit changed nothing; `null` when it made a version. */
function noticeOf(translator: Translator, outcome: EditOutcome): EditNotice | null {
  const { t } = translator;
  switch (outcome.kind) {
    case 'edited':
      return null;
    case 'needs-network':
      return {
        icon: 'noNetwork',
        lead: t('routes.edit.needsNetwork'),
        rest: t('routes.edit.needsNetwork.note'),
      };
    case 'refused': {
      const own = `routes.edit.refused.${outcome.code}`;
      return {
        icon: 'alert',
        lead: t('routes.edit.refused'),
        rest: KNOWN_KEYS.has(own) ? t(own as MessageKey) : translator.error(outcome.code),
      };
    }
    case 'infeasible':
      return {
        icon: 'warning',
        lead: t(`options.infeasible.${outcome.reason}`),
        rest: t('routes.edit.infeasible.note'),
      };
    case 'not-kept':
      return { icon: 'alert', lead: t('routes.edit.notKept'), rest: t('routes.edit.notKept.note') };
  }
}

/**
 * A saved Route on its own screen (`EDT-1…6`, `EDT-8`; the approved screens
 * `route--*`, `edit--*` and `versions--usual`): opened from the collection with
 * no network (`ACC-2`), edited — every edit a new version that names its
 * parent —, its versions listed, renamed and deleted.
 *
 * Removing, moving, pinning and replacing a Place are computed on this device
 * with no network; a Place from the map, a Custom Place and a rebuild around
 * the pinned Places ask the server (ADR-0009, point 5, as amended on
 * 6 December 2026).
 */
export function RouteScreen({
  routeId,
  onBack,
  collection,
  api = planningApi,
  pages = routePagesApi,
  system,
  transport = serverTransport,
  making = deviceMaking,
}: RouteScreenProps) {
  const ofThisDevice = useRouteCollection();
  const kept = collection === undefined ? ofThisDevice : collection;
  const translator = useTranslator();
  const { t } = translator;
  const theme = useTheme();
  const windowIsWide = useWide();
  const wide = windowIsWide && theme.system === 'web';
  const zones = useTimeZones(api);

  const [loaded, setLoaded] = useState<Loaded>({ state: 'loading' });
  const [mode, setMode] = useState<Mode>('view');
  const [sheet, setSheet] = useState<Sheet>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<EditNotice | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [source, setSource] = useState<MapSource | null>(null);
  const [link, setLink] = useState<PageLink>({ state: 'waiting' });
  const [chosenToAdd, setChosenToAdd] = useState<RoutePlace | null>(null);
  const [found, setFound] = useState<FoundOnMap>({ state: 'none-asked' });
  const looking = useRef<AbortController | null>(null);
  const [customName, setCustomName] = useState('');
  const [customPoint, setCustomPoint] = useState<MapPosition | null>(null);
  const [customMinutes, setCustomMinutes] = useState<number>(CUSTOM_VISIT.first);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const engine = useMemo(
    () => (kept === null ? null : editingEngine({ collection: kept, transport, making })),
    [kept, transport, making],
  );

  useEffect(() => {
    if (kept === null) return undefined;
    const abort = new AbortController();
    void (async () => {
      try {
        const [version, all] = await Promise.all([kept.open(routeId), kept.collection()]);
        if (abort.signal.aborted) return;
        const saved = all.routes.find((one) => one.routeId === routeId);
        setLoaded(
          version === null
            ? { state: 'missing' }
            : { state: 'ready', version, name: saved?.name ?? null },
        );
      } catch {
        if (!abort.signal.aborted) setLoaded({ state: 'missing' });
      }
    })();
    return () => {
      abort.abort();
    };
  }, [kept, routeId]);

  const version = loaded.state === 'ready' ? loaded.version : null;

  /**
   * The address of the Route's page, asked of the server: a Route saved here
   * and not yet delivered has none, and so no link to share (`EDT-7`). Asked
   * when the Route opens and again when the sheet that shares it opens.
   */
  const askLink = useCallback(
    (signal?: AbortSignal) =>
      pages.address(routeId, signal).then((answer) => {
        if (signal?.aborted === true || !mounted.current || answer.kind !== 'ok') return;
        const address = pageAddressOf(answer.data.pageId);
        if (address !== null) setLink({ state: 'ready', address });
      }),
    [pages, routeId],
  );
  const opened = version !== null;
  useEffect(() => {
    if (!opened) return undefined;
    const abort = new AbortController();
    void pages.address(routeId, abort.signal).then((answer) => {
      if (abort.signal.aborted || answer.kind !== 'ok') return;
      const address = pageAddressOf(answer.data.pageId);
      if (address !== null) setLink({ state: 'ready', address });
    });
    return () => {
      abort.abort();
    };
  }, [opened, pages, routeId]);

  // A leg an edit made here is drawn straight until the server's line is taken in (ADR-0009,
  // point 5): asked for when the Route opens with a network, and heard of wherever it is taken.
  useEffect(
    () =>
      onLinesTaken((versions) => {
        setLoaded((held) => {
          if (held.state !== 'ready') return held;
          const drawn = versions.find((one) => one.versionId === held.version.versionId);
          return drawn === undefined ? held : { ...held, version: drawn };
        });
      }),
    [],
  );
  useEffect(() => {
    if (!opened || kept === null) return;
    void kept.takeLines(routeId);
  }, [opened, kept, routeId]);

  const cityId = version?.request.cityId ?? null;
  useEffect(() => {
    if (cityId === null) return undefined;
    const abort = new AbortController();
    void api.cityMap(cityId, abort.signal).then((answer) => {
      if (abort.signal.aborted || answer.kind !== 'ok') return;
      setSource({ archiveUrl: answer.data.archiveUrl, attribution: answer.data.attribution });
    });
    return () => {
      abort.abort();
    };
  }, [api, cityId]);

  const shown = useMemo(
    () => (version === null ? null : shownOfVersion(version, translator.locale)),
    [version, translator.locale],
  );

  const edit = useCallback(
    async (change: RouteEdit, then: Mode = 'edit') => {
      if (engine === null || version === null || busy) return;
      setBusy(true);
      setNotice(null);
      const outcome = await engine.edit(version, change);
      if (!mounted.current) return;
      setBusy(false);
      setNotice(noticeOf(translator, outcome));
      if (outcome.kind === 'edited') {
        setLoaded((held) =>
          held.state === 'ready' ? { ...held, version: outcome.version } : held,
        );
        setMode(then);
      }
    },
    [engine, version, busy, translator],
  );

  /** Finds the Places of the city a Route may stop at where the map was tapped (`EDT-2`). */
  const lookNear = async ([longitude, latitude]: MapPosition) => {
    if (version === null) return;
    looking.current?.abort();
    const abort = new AbortController();
    looking.current = abort;
    setNotice(null);
    setFound({ state: 'looking' });
    const answer = await api.placesNear(
      version.request.cityId,
      { point: { latitude, longitude }, ...TAP_NEAR },
      abort.signal,
    );
    if (abort.signal.aborted || !mounted.current) return;
    if (answer.kind !== 'ok') {
      setFound({ state: 'none-asked' });
      setNotice(
        answer.kind === 'unreachable'
          ? noticeOf(translator, { kind: 'needs-network' })
          : noticeOf(translator, { kind: 'refused', code: answer.code }),
      );
      return;
    }
    const near = foundNear(version, answer.data);
    if (near.kind === 'other-version') {
      setFound({ state: 'none-asked' });
      setNotice({
        icon: 'warning',
        lead: t('routes.add.otherVersion'),
        rest: t('routes.add.otherVersion.note'),
      });
      return;
    }
    setFound({ state: 'found', places: near.places });
    const [nearest] = near.places;
    setChosenToAdd(nearest?.place ?? null);
    if (nearest === undefined) {
      setNotice({
        icon: 'warning',
        lead: t('routes.add.nothing'),
        rest: t('routes.add.nothing.note'),
      });
    }
  };

  /**
   * Goes to another mode of the screen. What the last edit or tap said
   * belonged to the mode it was made in, and is not carried into the next.
   */
  const toMode = (next: Mode) => {
    setNotice(null);
    setMode(next);
  };

  const openVersions = async () => {
    if (kept === null) return;
    const versions = await kept.versions(routeId).catch(() => []);
    if (mounted.current) setSheet({ kind: 'versions', versions });
  };

  // ── What the screen shows ─────────────────────────────────────────────────

  const overMap = theme.system === 'android';
  const timeZone = zones.of(cityId ?? '');

  if (loaded.state !== 'ready' || version === null || shown === null) {
    return (
      <Page bar={<Bar lead="back" leadLabel={t('options.back')} onLead={onBack} />}>
        <View role="main" aria-label={t('routes.title')}>
          {loaded.state === 'missing' ? (
            <StateView
              icon="bookmark"
              title={t('routes.notFound')}
              text={t('routes.notFound.note')}
              actions={
                <Action icon="chevronLeft" label={t('routes.toCollection')} onPress={onBack} />
              }
            />
          ) : (
            <View aria-busy accessibilityLabel={t('routes.loading')}>
              <Skeleton />
            </View>
          )}
        </View>
      </Page>
    );
  }

  const title = routeTitle(t, loaded.name, {
    character: version.route.character,
    placeCount: version.route.stops.filter((stop) => stop.type === 'place').length,
  });
  const spares = addablePlaces(version);
  const ends = endsOfVersion(version);
  const lastLeg = shown.legs.length - 1;
  // The point of a Custom Place is marked once it is picked, with the pin its stop will have.
  const picked: MapRoute | null =
    mode === 'custom' && customPoint !== null
      ? {
          id: PICKED_ROUTE,
          legLines: [],
          emphasis: 'choices',
          stops: [
            {
              id: PICKED_ROUTE,
              order: 1,
              position: customPoint,
              kind: 'place',
              state: 'current',
              sign: 'pin',
              label: customName.trim() || t('routes.custom.point'),
            },
          ],
        }
      : null;
  const routes = [
    ...(mode === 'add' ? [sparesOnMap(version, translator.locale, chosenToAdd)] : []),
    picked,
    {
      ...mapRouteOfVersion(shown, (seconds) => legTimeText(t, { seconds, meters: 0 })),
      // The leg to an end the screen does not show says nothing either.
      legLabels: shown.legs.map((leg, index) =>
        (index === 0 && !ends.start) || (index === lastLeg && !ends.finish)
          ? null
          : legTimeText(t, { seconds: leg.seconds, meters: 0 }),
      ),
    },
  ].filter((route) => route !== null);

  const map = (
    <MapView
      source={source}
      language={translator.locale}
      bounds={boundsOfOption(shown)}
      // The Route keeps clear of the bar at the top, and of its way back at the start.
      padding={{ top: barReach(theme), left: leadReach(theme) }}
      routes={routes}
      start={ends.start ? positionOfEnd(version.request.start) : null}
      finish={ends.finish ? positionOfEnd(version.request.finish) : null}
      {...(mode === 'custom'
        ? {
            onPick: (point: MapPosition) => {
              setNotice(null);
              setCustomPoint(point);
            },
            pickKeys: t('routes.custom.pickKeys'),
          }
        : {})}
      {...(mode === 'add'
        ? {
            onPick: (point: MapPosition) => void lookNear(point),
            pickKeys: t('routes.add.pickKeys'),
          }
        : {})}
      // A mark takes a press only where the press does something: a stop opens what can be
      // done with it while the Route is edited, and a Place beside it is chosen to be added.
      {...(mode === 'edit' || mode === 'add'
        ? {
            onStopPress: (mapRoute: string, stopId: string) => {
              if (mode === 'add' && mapRoute === SPARES_ROUTE) {
                // The mark of a Place a tap found keeps it chosen; a spare's mark chooses the spare.
                setNotice(null);
                setChosenToAdd(
                  spares.find((one) => one.placeId === stopId) ??
                    (chosenToAdd?.placeId === stopId ? chosenToAdd : null),
                );
                return;
              }
              if (mode === 'edit') {
                const index = shown.stops.findIndex((stop) => stop.id === stopId);
                if (index >= 0) setSheet({ kind: 'stop', index });
              }
            },
          }
        : {})}
      accessibilityLabel={t('map.label')}
    />
  );

  let controls: ReactNode;
  let body: ReactNode;
  let foot: ReactNode = null;
  let mapShare: number = MAP_SHARE.view;

  const history = {
    icon: 'history' as const,
    label: t('routes.route.history'),
    onPress: () => void openVersions(),
  };

  if (mode === 'view') {
    controls = (
      <Bar
        lead="back"
        leadLabel={t('options.back')}
        onLead={onBack}
        overPhoto={overMap}
        trailing={
          <RoundGroup
            items={[
              {
                icon: 'edit',
                label: t('routes.route.edit'),
                onPress: () => {
                  toMode('edit');
                },
              },
              {
                icon: theme.system === 'android' ? 'shareAndroid' : 'shareIos',
                label: t('routes.share.title'),
                onPress: () => {
                  setSheet({ kind: 'share' });
                  if (link.state === 'waiting') void askLink();
                },
              },
              history,
              {
                icon: theme.system === 'android' ? 'moreAndroid' : 'moreIos',
                label: t('routes.route.manage'),
                onPress: () => {
                  setSheet({ kind: 'manage' });
                },
              },
            ]}
          />
        }
      />
    );
    body = <VersionBody version={version} shown={shown} title={title} timeZone={timeZone} />;
  } else if (mode === 'edit') {
    mapShare = MAP_SHARE.edit;
    controls = (
      <Bar
        lead="back"
        leadLabel={t('routes.edit.done')}
        onLead={() => {
          toMode('view');
        }}
        overPhoto={overMap}
        trailing={<RoundGroup items={[history]} />}
      />
    );
    body = (
      <EditList
        version={version}
        shown={shown}
        timeZone={timeZone}
        notice={notice}
        busy={busy}
        onMove={(index, toIndex) => {
          const stop = version.route.stops[index];
          if (stop === undefined) return;
          void edit({
            op: 'move',
            stop:
              stop.type === 'place'
                ? { type: 'place', placeId: stop.placeId }
                : { type: 'break', breakId: stop.breakId },
            toIndex,
          });
        }}
        onRemove={(index) => {
          const stop = version.route.stops[index];
          if (stop === undefined) return;
          void edit({
            op: 'remove',
            stop:
              stop.type === 'place'
                ? { type: 'place', placeId: stop.placeId }
                : { type: 'break', breakId: stop.breakId },
          });
        }}
        onStop={(index) => {
          setSheet({ kind: 'stop', index });
        }}
        onAdd={() => {
          setChosenToAdd(null);
          setFound({ state: 'none-asked' });
          toMode('add');
        }}
        onCustom={() => {
          setCustomName('');
          setCustomPoint(null);
          setCustomMinutes(CUSTOM_VISIT.first);
          toMode('custom');
        }}
        onRebuild={() => void edit({ op: 'rebuild' })}
      />
    );
    foot = (
      <Action
        icon="check"
        label={t('routes.edit.done')}
        onPress={() => {
          toMode('view');
        }}
      />
    );
  } else {
    mapShare = MAP_SHARE.pick;
    const back = () => {
      looking.current?.abort();
      toMode('edit');
    };
    controls = <Bar lead="close" leadLabel={t('routes.close')} onLead={back} overPhoto={overMap} />;
    if (mode === 'add') {
      const place = chosenToAdd;
      body = (
        <AddBody
          found={found}
          spares={spares}
          chosen={place?.placeId ?? null}
          notice={notice}
          onChoose={(chosen) => {
            setNotice(null);
            setChosenToAdd(chosen);
          }}
        />
      );
      foot = (
        <Action
          icon="plus"
          label={t('routes.add.add')}
          busy={busy}
          disabled={place === null}
          onPress={() => {
            if (place === null) return;
            void edit({
              op: 'add',
              placeId: place.placeId,
              atIndex: insertionIndex(version, place),
            });
          }}
        />
      );
    } else {
      body = (
        <CustomBody
          name={customName}
          point={customPoint}
          visitMinutes={customMinutes}
          notice={notice}
          onName={setCustomName}
          onVisit={setCustomMinutes}
        />
      );
      const name = customName.trim().replace(/\s+/g, ' ');
      foot = (
        <Action
          icon="plus"
          label={t('routes.custom.add')}
          busy={busy}
          disabled={name === '' || customPoint === null}
          onPress={() => {
            if (name === '' || customPoint === null) return;
            const [longitude, latitude] = customPoint;
            const atIndex = insertionIndex(version, {
              placeId: 'custom',
              kindId: CUSTOM_PLACE_KIND,
              role: 'stop',
              experience: 'outside',
              status: 'open',
              location: { latitude, longitude },
              names: [],
            });
            void edit({
              op: 'custom',
              name: name.slice(0, 100),
              locale: translator.locale,
              point: { latitude, longitude },
              visitSeconds: customMinutes * 60,
              atIndex,
            });
          }}
        />
      );
    }
  }

  let over: ReactNode;
  if (sheet?.kind === 'versions') {
    over = (
      <VersionsSheet
        versions={sheet.versions}
        timeZone={timeZone}
        onClose={() => {
          setSheet(null);
        }}
      />
    );
  } else if (sheet?.kind === 'manage') {
    over = (
      <ManageSheet
        name={loaded.name}
        shownName={routeTitle(t, null, {
          character: version.route.character,
          placeCount: version.route.stops.filter((stop) => stop.type === 'place').length,
        })}
        onRename={(name) => {
          setSheet(null);
          // The name shows at once; the server hears of it when it can (`ACC-2`).
          setLoaded((held) => (held.state === 'ready' ? { ...held, name } : held));
          void kept?.rename(routeId, name).catch(() => undefined);
        }}
        onDelete={() => {
          setSheet(null);
          void (async () => {
            await kept?.remove(routeId).catch(() => undefined);
            if (mounted.current) onBack();
          })();
        }}
        onClose={() => {
          setSheet(null);
        }}
      />
    );
  } else if (sheet?.kind === 'share') {
    over = (
      <HandoverSheet
        title={t('routes.share.title')}
        route={handoverRouteOf(
          sharedOfVersion(version, loaded.name),
          title,
          link.state === 'ready' ? link.address : null,
          translator,
        )}
        link={link}
        {...(system === undefined ? {} : { system })}
        onClose={() => {
          setSheet(null);
        }}
      />
    );
  } else if (sheet?.kind === 'stop') {
    const stop = shown.stops[sheet.index];
    const raw = version.route.stops[sheet.index];
    if (stop !== undefined && raw !== undefined) {
      const ref =
        raw.type === 'place'
          ? { type: 'place' as const, placeId: raw.placeId }
          : { type: 'break' as const, breakId: raw.breakId };
      const pinned = raw.type === 'place' && pinnedOf(version).has(raw.placeId);
      over = (
        <StopSheet
          stop={stop}
          pinned={pinned}
          similar={
            raw.type === 'place' && engine !== null
              ? engine.similar(version, raw.placeId, SIMILAR)
              : []
          }
          onPin={() => {
            setSheet(null);
            if (raw.type !== 'place') return;
            void edit({ op: pinned ? 'unpin' : 'pin', placeId: raw.placeId });
          }}
          onReplace={(withPlaceId) => {
            setSheet(null);
            if (raw.type !== 'place') return;
            void edit({ op: 'replace', placeId: raw.placeId, withPlaceId });
          }}
          onRemove={() => {
            setSheet(null);
            void edit({ op: 'remove', stop: ref });
          }}
          onClose={() => {
            setSheet(null);
          }}
        />
      );
    }
  }

  return (
    <Frame
      map={map}
      controls={controls}
      mapShare={expanded ? MAP_SHARE.expanded : mapShare}
      mapLeast={expanded ? 0 : barReach(theme) + creditReach(theme)}
      below={0}
      wide={wide}
      grabberLabel={t(expanded ? 'request.sheet.collapse' : 'request.sheet.expand')}
      onGrabber={() => {
        setExpanded((held) => !held);
      }}
      foot={foot}
      over={over}
    >
      <View role="main" aria-label={title} style={{ flex: 1, minHeight: 0 }}>
        {body}
      </View>
    </Frame>
  );
}
