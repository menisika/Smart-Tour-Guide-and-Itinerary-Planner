import {
  copiedVersionOf,
  routePageErrorCodes,
  type RoutePageRead,
  type SharedRoute,
} from '@promenade/contracts';
import { translate } from '@promenade/i18n';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { View } from 'react-native';

import { planningApi, type PlanningApi } from '../api/planning';
import { routePagesApi, type RoutePagesApi } from '../api/route-pages';
import { handoverRouteOf, pageAddressOf } from '../handover/handover-route';
import { HandoverSheet } from '../handover/HandoverSheet';
import type { HandoverSystem } from '../handover/system-type';
import { useInterfaceLanguage } from '../i18n/InterfaceLanguage';
import { Reworded, useTranslator, type Rewording } from '../i18n/LocaleProvider';
import { creditReach, MapView, type MapSource } from '../map';
import { useRouteCollection, type RouteCollection } from '../routes/collection';
import { deviceSeconds, randomUuid } from '../routes/collection/ids';
import type { Making } from '../routes/collection/saved-route';
import { Frame } from '../routes/request/Frame';
import { useWide } from '../routes/request/layout';
import { boundsOfOption, endsWhereItStarts } from '../routes/request/offered';
import { ReadingScroll } from '../routes/request/ReadingScroll';
import { distanceText } from '../routes/request/say';
import { legTimeText, Timeline } from '../routes/request/Timeline';
import { mapRouteOfVersion, shownOfVersion } from '../routes/saved/shown-version';
import { Txt } from '../ui/base/Txt';
import { Action } from '../ui/controls/Action';
import { Bar, barReach, leadReach } from '../ui/layout/Bar';
import { SheetHead } from '../ui/layout/SheetHead';
import { Figures } from '../ui/route/Figures';
import { Skeleton } from '../ui/states/Skeleton';
import { StateView } from '../ui/states/StateView';
import { useTheme } from '../ui/theme/theme';
import { WebNav } from '../ui/web/WebNav';
import { namedPageTitle } from '../web/page-metadata';
import { useDocumentTitle } from '../web/use-document-title';
import { endsShown, photosOf, sharedTitle, versionOfShared } from './shown-shared';

/**
 * What the page says in words of its own: its reader did not pin a stop of
 * the Route — the person who made it did (`RTE-9`, `EDT-3`).
 */
const READER_WORDS: Rewording = { 'planning.why.pinned': 'routes.page.why.pinned' };

/** The share of the height a phone leaves to the map above the sheet, as the Route screen does. */
const MAP_SHARE = { shown: 0.36, expanded: 0.08 } as const;

/** What the page shows: the Route, or why it shows none. */
export type PageState =
  | { readonly state: 'loading' }
  | { readonly state: 'shown'; readonly route: SharedRoute }
  | { readonly state: 'unknown' }
  | { readonly state: 'deleted' }
  | { readonly state: 'offline' }
  | { readonly state: 'failed' };

/** What the server's read of a page says to show. */
export function pageStateOf(read: RoutePageRead | null): PageState {
  if (read === null) return { state: 'loading' };
  if (read.ok) return { state: 'shown', route: read.route };
  return read.code === 'planning.route-page-deleted' ? { state: 'deleted' } : { state: 'unknown' };
}

/** Where taking a copy stands. */
type Copying =
  | { readonly state: 'none' }
  | { readonly state: 'taking' }
  | { readonly state: 'taken'; readonly routeId: string }
  | { readonly state: 'failed' };

export interface RoutePageScreenProps {
  readonly pageId: string;
  /** What the server read for the page it rendered; `null` where it read nothing, and the page asks. */
  readonly initial: RoutePageRead | null;
  /** Opens a Route of the person's own collection: their copy. */
  readonly onOpenRoute: (routeId: string) => void;
  /** Leads to the application's own start: planning a Route of one's own. */
  readonly onStart: () => void;
  /** Leaves the page on a phone, which has no bar of the web. */
  readonly onBack: () => void;
  /**
   * The place of the Listen button, which comes with the Stories (S1.5-04);
   * nothing until then.
   */
  readonly listen?: ReactNode;
  /** Given by a test. */
  readonly pages?: RoutePagesApi;
  readonly api?: PlanningApi;
  readonly collection?: RouteCollection | null;
  readonly system?: HandoverSystem;
  readonly making?: Making;
}

const deviceMaking: Making = { newId: randomUuid, now: deviceSeconds };
const KNOWN_CODES: ReadonlySet<string> = new Set(routePageErrorCodes);

/**
 * The Route Page (`EDT-7`, `CAT-1`; the approved drawings `web-route--*` of
 * D-04): the current version of a shared Route, read without an account —
 * its map with the walking line and the stops in order, its times and
 * Places with their photographs and the date of its last edit — from which a
 * person takes a copy into their own collection, a Guest's included, or
 * hands the Route to another map application.
 *
 * It shows nothing of the request the Route was planned from, and no end
 * taken from the position of the person who shared it (`RTE-19`).
 */
export function RoutePageScreen({
  pageId,
  initial,
  onOpenRoute,
  onStart,
  onBack,
  listen = null,
  pages = routePagesApi,
  api = planningApi,
  collection,
  system,
  making = deviceMaking,
}: RoutePageScreenProps) {
  const ofThisDevice = useRouteCollection();
  const kept = collection === undefined ? ofThisDevice : collection;
  const translator = useTranslator();
  const { t } = translator;
  const theme = useTheme();
  const { space } = theme;
  const web = theme.system === 'web';
  const wide = useWide() && web;
  const language = useInterfaceLanguage();

  const [page, setPage] = useState<PageState>(() => pageStateOf(initial));
  const [asked, setAsked] = useState(0);
  const [source, setSource] = useState<MapSource | null>(null);
  const [copying, setCopying] = useState<Copying>({ state: 'none' });
  const [handing, setHanding] = useState(false);
  const [expanded, setExpanded] = useState(false);
  // Whether a copy is being taken or was taken: read at once, where the state is read only at the
  // next render, so that presses quicker than a render take one copy (`CAT-1`).
  const copyHeld = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // Read in the browser where the server read nothing, and again on "Try again".
  const readOnServer = initial !== null && asked === 0;
  useEffect(() => {
    if (readOnServer) return undefined;
    const abort = new AbortController();
    void pages.page(pageId, abort.signal).then((answer) => {
      if (abort.signal.aborted) return;
      if (answer.kind === 'ok') setPage({ state: 'shown', route: answer.data });
      else if (answer.kind === 'unreachable') setPage({ state: 'offline' });
      else if (KNOWN_CODES.has(answer.code)) {
        setPage(
          answer.code === 'planning.route-page-deleted'
            ? { state: 'deleted' }
            : { state: 'unknown' },
        );
      } else setPage({ state: 'failed' });
    });
    return () => {
      abort.abort();
    };
  }, [pages, pageId, asked, readOnServer]);

  const shared = page.state === 'shown' ? page.route : null;
  const cityId = shared?.versions.cityVersion.cityId ?? null;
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

  const version = useMemo(() => (shared === null ? null : versionOfShared(shared)), [shared]);
  const shown = useMemo(
    () => (version === null ? null : shownOfVersion(version, translator.locale)),
    [version, translator.locale],
  );

  const copy = async () => {
    if (shared === null || kept === null || copyHeld.current) return;
    copyHeld.current = true;
    setCopying({ state: 'taking' });
    const routeId = making.newId();
    const made = copiedVersionOf(shared, {
      routeId,
      versionId: making.newId(),
      requestId: making.newId(),
      createdAt: making.now(),
    });
    try {
      if (made === null) throw new Error('A Route with no point to begin at cannot be copied.');
      await kept.copy(made, { pageId: shared.pageId, sourceVersionId: shared.versionId });
      // The copy keeps the name it was shared under; it is the person's own to change.
      if (shared.name !== null) await kept.rename(routeId, shared.name);
      if (mounted.current) setCopying({ state: 'taken', routeId });
    } catch {
      // A copy that failed may be taken again; one taken is opened from now on.
      copyHeld.current = false;
      if (mounted.current) setCopying({ state: 'failed' });
    }
  };

  // ── What the page shows ───────────────────────────────────────────────────

  const other = language.languages.find((one) => one.code !== language.locale);
  const controls = web ? (
    <View
      style={{
        position: 'absolute',
        top: space[12],
        right: space[12],
        ...(wide ? {} : { left: space[12] }),
        alignItems: 'flex-end',
      }}
    >
      <WebNav
        name={t('app.name')}
        languages={{
          current: t('language.short'),
          other: other === undefined ? '' : translate(other.code, 'language.short'),
        }}
        action={t('routes.page.toApp')}
        {...(other === undefined
          ? {}
          : {
              onLanguage: () => {
                language.choose(other.code);
              },
            })}
        onAction={onStart}
      />
    </View>
  ) : (
    <Bar
      lead="back"
      leadLabel={t('options.back')}
      onLead={onBack}
      overPhoto={theme.system === 'android'}
    />
  );

  const map = (
    <MapView
      source={source}
      language={translator.locale}
      bounds={shown === null ? null : boundsOfOption(shown)}
      // The Route keeps clear of the bar at the top, and of its way back at the start.
      padding={{ top: barReach(theme), left: leadReach(theme) }}
      routes={
        shown === null || shared === null
          ? []
          : [
              {
                ...mapRouteOfVersion(shown, (seconds) => legTimeText(t, { seconds, meters: 0 })),
                // A leg the page leaves out is drawn as nothing and says nothing.
                legLabels: shown.legs.map((leg, index) =>
                  shared.legs[index] === null
                    ? null
                    : legTimeText(t, { seconds: leg.seconds, meters: 0 }),
                ),
              },
            ]
      }
      start={
        shared?.start === null || shared === null
          ? null
          : [shared.start.longitude, shared.start.latitude]
      }
      finish={
        shared?.finish === null || shared === null
          ? null
          : [shared.finish.longitude, shared.finish.latitude]
      }
      accessibilityLabel={t('map.label')}
    />
  );

  let body: ReactNode;
  let foot: ReactNode | undefined;
  let title = t('routes.page.loading');
  if (page.state === 'shown' && shared !== null && shown !== null) {
    const timeZone = shared.timeZone;
    const clock = (seconds: number) => translator.time(seconds * 1000, timeZone);
    title = sharedTitle(t, shared);
    const finishWord = t(endsWhereItStarts(shown) ? 'options.return' : 'options.finish');
    body = (
      // The head scrolls with the rest: on a short window or at large text the sheet keeps
      // nothing fixed above its foot that the foot could cover.
      <ReadingScroll
        label={title}
        contentContainerStyle={{ gap: space[16], paddingBottom: space[16] }}
      >
        <View>
          <Txt type="caption" tone="ink2" style={{ paddingTop: space[4] }}>
            {t('routes.page.kicker', {
              date: translator.date(shared.checkedAt * 1000, timeZone, 'long'),
            })}
          </Txt>
          <SheetHead
            title={title}
            note={t('routes.page.edited', {
              date: translator.date(shared.editedAt * 1000, timeZone, 'long'),
            })}
          />
        </View>
        <Figures
          items={[
            { label: t('options.leave'), value: clock(shown.startAt) },
            { label: finishWord, value: clock(shown.finishAt) },
            { label: t('options.walk'), value: distanceText(translator, shown.walkMeters) },
          ]}
        />
        <Reworded words={READER_WORDS}>
          <Timeline
            label={t('options.stops')}
            option={shown}
            timeZone={timeZone}
            startWord={t('map.terminus.start')}
            finishWord={finishWord}
            ends={endsShown(shared)}
            photos={photosOf(shared)}
          />
        </Reworded>
      </ReadingScroll>
    );
    // Two actions side by side while their words fit; at large text on a phone each takes a
    // line of its own rather than break a word. The width grows only so far with the text, so
    // that a wider window at large text keeps them side by side and leaves the sheet its Route.
    const actionBasis = 160 * Math.min(theme.textScale, 1.3);
    foot = (
      // The foot of the sheet is a row: the actions take its whole width, and wrap where it is narrow.
      <View style={{ flex: 1, minWidth: 0, gap: space[8] }}>
        {copying.state === 'failed' ? (
          <View role="alert">
            <Txt type="label" tone="stop">
              {t('routes.page.copyFailed')}
            </Txt>
            <Txt type="caption" tone="ink2">
              {t('routes.page.copyFailed.note')}
            </Txt>
          </View>
        ) : null}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[8] }}>
          <View style={{ flexGrow: 1, flexBasis: actionBasis }}>
            {copying.state === 'taken' ? (
              <Action
                kind="second"
                icon="bookmark"
                label={t('routes.page.copied')}
                value={t('routes.page.copied.note')}
                onPress={() => {
                  onOpenRoute(copying.routeId);
                }}
              />
            ) : (
              <Action
                kind="second"
                icon="bookmark"
                label={t(copying.state === 'taking' ? 'routes.page.copying' : 'routes.page.copy')}
                value={t('routes.page.copy.note')}
                busy={copying.state === 'taking'}
                disabled={kept === null}
                onPress={() => void copy()}
              />
            )}
          </View>
          <View style={{ flexGrow: 1, flexBasis: actionBasis }}>
            <Action
              kind="second"
              icon="external"
              label={t('routes.page.open')}
              value={t('routes.page.open.note')}
              onPress={() => {
                setHanding(true);
              }}
            />
          </View>
          {listen}
        </View>
      </View>
    );
  } else if (page.state === 'loading') {
    body = (
      <View aria-busy>
        <StateView icon="route" title={t('routes.page.loading')}>
          <Skeleton />
        </StateView>
      </View>
    );
  } else {
    const [icon, heading, note] =
      page.state === 'deleted'
        ? (['link', 'routes.page.deleted', 'routes.page.deleted.note'] as const)
        : page.state === 'unknown'
          ? (['link', 'routes.page.unknown', 'routes.page.unknown.note'] as const)
          : page.state === 'offline'
            ? (['noNetwork', 'routes.page.offline', 'routes.page.offline.note'] as const)
            : (['alert', 'routes.page.failed', 'routes.page.failed.note'] as const);
    title = t(heading);
    const retry = page.state === 'offline' || page.state === 'failed';
    body = (
      <StateView
        icon={icon}
        title={t(heading)}
        text={t(note)}
        {...(page.state === 'failed' ? { tone: 'error' as const } : {})}
        actions={
          retry ? (
            <Action
              icon="reload"
              label={t('routes.retry')}
              onPress={() => {
                setPage({ state: 'loading' });
                setAsked((held) => held + 1);
              }}
            />
          ) : (
            <Action icon="plus" label={t('routes.page.build')} onPress={onStart} />
          )
        }
      />
    );
  }

  const over =
    handing && shared !== null ? (
      <HandoverSheet
        title={t('routes.page.open')}
        route={handoverRouteOf(shared, title, pageAddressOf(shared.pageId), translator)}
        {...(system === undefined ? {} : { system })}
        onClose={() => {
          setHanding(false);
        }}
      />
    ) : undefined;

  return (
    <>
      <DocumentTitle title={namedPageTitle(t, title)} />
      <Frame
        map={map}
        controls={controls}
        mapShare={expanded ? MAP_SHARE.expanded : MAP_SHARE.shown}
        mapLeast={expanded ? 0 : barReach(theme) + creditReach(theme)}
        below={0}
        wide={wide}
        hug={page.state !== 'shown'}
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
    </>
  );
}

/** The title of the browser's tab, as a part of the tree: a hook may not follow the early states. */
function DocumentTitle({ title }: { readonly title: string }) {
  useDocumentTitle(title);
  return null;
}
