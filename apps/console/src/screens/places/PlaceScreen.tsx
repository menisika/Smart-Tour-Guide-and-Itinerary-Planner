import {
  cityMapEndpoint,
  type ConsolePlace,
  consoleEditsEndpoint,
  consolePlaceEndpoint,
  type CuratorEdit,
  type InternalRole,
} from '@promenade/contracts';
import { useCallback, useEffect, useMemo, useState } from 'react';

import { ApiFailure, failureText } from '../../api/ask.ts';
import { useLoaded } from '../../api/use-loaded.ts';
import { useTranslator } from '../../i18n/InterfaceLanguage.tsx';
import { ConsoleMap, type MapScene, type MapTool } from '../../map/ConsoleMap.tsx';
import { addressOfPage, useRouting } from '../../routing/router.tsx';
import { useSession } from '../../session/session.tsx';
import { Button, Tabs } from '../../ui/components/controls.tsx';
import { Confirm } from '../../ui/components/dialog.tsx';
import { Centred, Split, State } from '../../ui/components/layout.tsx';
import { MapPane, MapTools } from '../../ui/components/map.tsx';
import { KindTile, Tag } from '../../ui/components/marks.tsx';
import { Notice } from '../../ui/components/records.tsx';
import { PageHead } from '../../ui/components/shell.tsx';
import { Skeleton } from '../../ui/components/tables.tsx';
import { AccessTab } from './AccessTab.tsx';
import { HistoryTab } from './HistoryTab.tsx';
import { NeedsRole } from './NeedsRole.tsx';
import { PlaceTab } from './PlaceTab.tsx';
import {
  boundaryOf,
  boundaryPoints,
  type Draft,
  emptyDraft,
  pointOf,
  pointsOf,
  valueNow,
  withEdit,
} from './place-draft.ts';
import { kindSign, nameOf, namesOf, sourceKey } from './words.ts';

type Tab = 'place' | 'access' | 'history';
const TABS: readonly Tab[] = ['place', 'access', 'history'];

/** The records of a Place's Sources as its kicker names them: `WAY/9001 · WIKIDATA Q42`. */
export function recordsLine(
  t: (key: 'console.from.wikidata') => string,
  place: ConsolePlace,
): string {
  return place.links
    .map((link) =>
      sourceKey(link.recordId) === 'console.from.wikidata'
        ? `${t('console.from.wikidata')} ${link.recordId}`
        : link.recordId,
    )
    .join(' · ');
}

/**
 * The page of a Place (`console-place`, D-04: `usual`, `access`, `hidden`;
 * `CUR-5`, `CUR-12`, `PLC-1`, `PLC-12`): its map with the tools that draw its
 * boundary and put its points, and three parts — the Place, its Access Rules
 * with the hours over two weeks, its history with undo. Every attribute shows
 * where it came from and when it was last checked. Edits wait in a draft and
 * are saved together; hiding is done at once, after a question.
 */
export function PlaceScreen({
  placeId,
  tab,
  roles,
  me,
  onTitle,
}: {
  readonly placeId: string;
  readonly tab: Tab;
  readonly roles: readonly InternalRole[];
  /** The person's identifier is not known to the page: a record of theirs says "Curator". */
  readonly me: string | null;
  /** The name of the Place, for the crumbs of the frame and the title of the document. */
  readonly onTitle: (title: string | null) => void;
}) {
  const translator = useTranslator();
  const { t, locale } = translator;
  const session = useSession();
  const { go, guard } = useRouting();
  const { loaded, reload, put } = useLoaded<ConsolePlace>(`place ${placeId}`, (signal) =>
    session.ask(consolePlaceEndpoint, { params: { placeId } }, signal),
  );
  const place = loaded.kind === 'ready' ? loaded.value : null;
  const map = useLoaded(`map ${place?.cityId ?? ''}`, (signal) =>
    place?.cityId == null
      ? Promise.resolve(null)
      : session
          .ask(cityMapEndpoint, { params: { cityId: place.cityId } }, signal)
          .catch(() => null),
  );

  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [tool, setTool] = useState<MapTool>('look');
  const [saving, setSaving] = useState(false);
  const [said, setSaid] = useState<{ readonly is: 'ok' | 'stop'; readonly text: string } | null>(
    null,
  );
  const [asking, setAsking] = useState<'hide' | { readonly leaveTo: string } | null>(null);
  const [mapFailed, setMapFailed] = useState(false);
  const [crossing, setCrossing] = useState(false);

  const name = place === null ? null : nameOf(namesOf(place), locale);
  useEffect(() => {
    onTitle(place === null ? null : nameOf(namesOf(place), locale));
  }, [place, locale, onTitle]);

  // Leaving the Place with edits not saved asks first; its own tabs are the same page.
  useEffect(
    () =>
      guard((to) => {
        const ownTabs = TABS.map((one) => addressOfPage({ kind: 'place', placeId, tab: one }));
        if (draft.size === 0 || ownTabs.includes(to)) return true;
        setAsking({ leaveTo: to });
        return false;
      }),
    [guard, draft, placeId],
  );
  useEffect(() => {
    if (draft.size === 0) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => {
      window.removeEventListener('beforeunload', warn);
    };
  }, [draft]);

  const edit = useCallback(
    (change: CuratorEdit) => {
      if (place === null) return;
      setSaid(null);
      setDraft((now) => withEdit(now, place, change));
    },
    [place],
  );

  const send = useCallback(
    async (edits: readonly CuratorEdit[]) => {
      setSaving(true);
      setSaid(null);
      try {
        const answer = await session.ask(consoleEditsEndpoint, {
          params: { placeId },
          body: { edits },
        });
        put(answer.place);
        setDraft(emptyDraft);
        setSaid(
          answer.records.length === 0
            ? { is: 'ok', text: t('console.place.nothing-to-save') }
            : { is: 'ok', text: t('console.place.saved', { count: answer.records.length }) },
        );
      } catch (error) {
        setSaid({
          is: 'stop',
          text: failureText(
            translator,
            error instanceof ApiFailure ? error.code : 'server.unexpected',
          ),
        });
      } finally {
        setSaving(false);
      }
    },
    [session, placeId, put, t, translator],
  );

  const scene = useMemo((): MapScene => {
    if (place === null) return {};
    const parking = ['car', 'bicycle'].flatMap(
      (mode) => pointOf(valueNow(place, draft, `parking:${mode}`)) ?? [],
    );
    const radius = valueNow(place, draft, 'triggerRadiusMeters');
    return {
      place: pointOf(valueNow(place, draft, 'location')),
      boundary: boundaryOf(valueNow(place, draft, 'boundary')),
      entrances: pointsOf(valueNow(place, draft, 'entrances')),
      radiusMeters: typeof radius === 'number' ? radius : null,
      parking,
      marks: place.nested.map((nested, index) => ({
        id: nested.placeId,
        at: nested.location,
        label: String(index + 1),
      })),
    };
  }, [place, draft]);

  if (loaded.kind === 'failed') {
    return loaded.code === 'access.refused' ? (
      <NeedsRole roles={roles} at={loaded.at} />
    ) : (
      <State
        icon="alert"
        is="error"
        title={t('console.place.failed')}
        text={failureText(translator, loaded.code)}
        actions={
          <Button label={t('console.try-again')} kind="main" icon="reload" onClick={reload} />
        }
      />
    );
  }
  if (place === null || name === null) {
    return (
      <div className="cs-list-loading" role="status" aria-label={t('console.place.loading')}>
        <Skeleton rows={10} />
      </div>
    );
  }
  if (place.mergedInto !== null) {
    const into = place.mergedInto;
    const intoName = nameOf(into.names, locale);
    return (
      <Centred>
        <State
          icon="merge"
          title={t('console.place.merged.title')}
          text={t('console.place.merged.text', { name: intoName })}
          actions={
            <Button
              label={t('console.place.merged.action', { name: intoName })}
              kind="main"
              icon="arrowRight"
              onClick={() => {
                go(addressOfPage({ kind: 'place', placeId: into.placeId, tab: 'place' }));
              }}
            />
          }
        />
      </Centred>
    );
  }

  const placeName = nameOf(namesOf(place), locale);
  const hidden = place.attributes['hidden']?.value === true;
  const isKey = place.attributes['keyPlace']?.value != null;
  const kind =
    typeof place.attributes['kindId']?.value === 'string' ? place.attributes['kindId'].value : '';
  const boundary = boundaryOf(valueNow(place, draft, 'boundary'));
  const protectedNow = place.protection.curatorDecided || place.protection.referred;
  const radius = scene.radiusMeters;

  const tools: {
    icon: Parameters<typeof MapTools>[0]['groups'][number][number]['icon'];
    name: string;
    tool: MapTool;
  }[] = [
    { icon: 'drag', name: t('console.map.tool.look'), tool: 'look' },
    { icon: 'boundary', name: t('console.map.tool.boundary'), tool: 'boundary' },
    ...(boundary === null
      ? []
      : [
          {
            icon: 'edit' as const,
            name: t('console.map.tool.edit-boundary'),
            tool: 'edit-boundary' as const,
          },
        ]),
    ...(boundary === null
      ? []
      : [
          {
            icon: 'door' as const,
            name: t('console.map.tool.entrance'),
            tool: 'entrance' as const,
          },
        ]),
    { icon: 'pin', name: t('console.map.tool.point'), tool: 'point' },
    { icon: 'car', name: t('console.map.tool.car'), tool: 'car' },
    { icon: 'bicycle', name: t('console.map.tool.bicycle'), tool: 'bicycle' },
  ];
  const hint =
    tool === 'boundary'
      ? t('console.map.hint.boundary')
      : tool === 'edit-boundary'
        ? t('console.map.hint.edit-boundary')
        : tool === 'entrance'
          ? t('console.map.hint.entrance')
          : tool === 'look'
            ? undefined
            : t('console.map.hint.point');

  return (
    <>
      <PageHead
        lead={<KindTile kind={kindSign(kind)} />}
        kicker={
          place.parent === null
            ? `${t('console.place.kicker')} · ${recordsLine(t, place)}`
            : t('console.place.nested-kicker', { name: nameOf(place.parent.names, locale) })
        }
        tags={
          <>
            {place.isTerritory ? <Tag label={t('console.territory')} icon="boundary" /> : null}
            {place.parent === null ? null : (
              <Tag label={t('console.place.tag.nested')} icon="boundary" />
            )}
            {isKey ? <Tag label={t('console.place.tag.key')} icon="key" /> : null}
            {hidden ? <Tag label={t('console.place.tag.hidden')} is="stop" icon="eyeOff" /> : null}
            {protectedNow ? <Tag label={t('console.place.tag.protected')} icon="shield" /> : null}
          </>
        }
        title={placeName}
        actions={
          <>
            <Button
              label={t('console.place.history')}
              kind="quiet"
              icon="history"
              onClick={() => {
                go(addressOfPage({ kind: 'place', placeId, tab: 'history' }));
              }}
            />
            <Button
              label={t('console.place.merge')}
              kind="quiet"
              icon="merge"
              onClick={() => {
                go(addressOfPage({ kind: 'merge', placeId }));
              }}
            />
            <Button
              label={t('console.place.split')}
              kind="quiet"
              icon="split"
              onClick={() => {
                go(addressOfPage({ kind: 'split', placeId }));
              }}
            />
            {hidden ? (
              <Button
                label={t('console.place.unhide')}
                kind="main"
                icon="eye"
                busy={saving}
                onClick={() => void send([{ attribute: 'hidden', value: false }])}
              />
            ) : (
              <>
                <Button
                  label={t('console.place.hide')}
                  kind="danger"
                  icon="eyeOff"
                  onClick={() => {
                    setAsking('hide');
                  }}
                />
                <Button
                  label={saving ? t('console.place.saving') : t('console.place.save')}
                  kind="main"
                  icon="check"
                  busy={saving}
                  disabled={draft.size === 0}
                  onClick={() => void send([...draft.values()])}
                />
              </>
            )}
          </>
        }
      />
      {said === null ? null : <Notice is={said.is} lead={said.text} />}
      {protectedNow ? (
        <Notice
          is="info"
          icon="shield"
          lead={t('console.place.protected-note', {
            why: t(
              place.protection.curatorDecided && place.protection.referred
                ? 'console.place.protected.both'
                : place.protection.referred
                  ? 'console.place.protected.referred'
                  : 'console.place.protected.curator',
            ),
          })}
        />
      ) : null}
      <Split columns="minmax(0, 1fr) minmax(0, 1fr)">
        <MapPane
          credit={map.loaded.kind === 'ready' ? (map.loaded.value?.attribution ?? '') : ''}
          tools={
            <MapTools
              groups={[
                tools.map((one) => ({
                  icon: one.icon,
                  name: one.name,
                  on: tool === one.tool,
                  onUse: () => {
                    setCrossing(false);
                    setTool(one.tool);
                  },
                })),
              ]}
            />
          }
          legend={[
            ...(boundary === null
              ? [{ mark: 'chosen' as const, label: t('console.map.legend.place') }]
              : [
                  {
                    mark: 'edge' as const,
                    label: t('console.map.legend.boundary', { count: boundaryPoints(boundary) }),
                  },
                ]),
            ...(scene.entrances === undefined || scene.entrances.length === 0
              ? []
              : [
                  {
                    mark: 'entrance' as const,
                    label: t('console.map.legend.entrances', { count: scene.entrances.length }),
                  },
                ]),
            ...(place.nested.length === 0
              ? []
              : [
                  {
                    mark: 'place' as const,
                    label: t('console.map.legend.nested', { count: place.nested.length }),
                  },
                ]),
            ...(radius == null
              ? []
              : [
                  {
                    mark: 'radius' as const,
                    label: t('console.map.legend.radius', { meters: radius }),
                  },
                ]),
            ...(scene.parking === undefined || scene.parking.length === 0
              ? []
              : [{ mark: 'parking' as const, label: t('console.map.legend.parking') }]),
          ]}
          {...(hidden
            ? { note: t('console.place.hidden-note') }
            : crossing
              ? { note: t('console.map.crossing') }
              : mapFailed
                ? { note: t('console.map.failed') }
                : hint === undefined
                  ? {}
                  : { note: hint })}
        >
          <ConsoleMap
            label={t('console.map.label', { name: placeName })}
            archiveUrl={map.loaded.kind === 'ready' ? (map.loaded.value?.archiveUrl ?? null) : null}
            language={locale}
            frame={[
              ...(scene.place == null ? [] : [scene.place]),
              ...(boundary?.coordinates.flatMap((polygon) =>
                (polygon[0] ?? []).map(([longitude, latitude]) => ({ latitude, longitude })),
              ) ?? []),
            ]}
            scene={scene}
            tool={tool}
            onPoint={(used, point) => {
              if (used === 'point') edit({ attribute: 'location', value: point });
              if (used === 'car' || used === 'bicycle')
                edit({ attribute: 'parking', travelMode: used, value: point });
              if (used === 'entrance')
                edit({
                  attribute: 'entrances',
                  value: [...pointsOf(valueNow(place, draft, 'entrances')), point],
                });
              setTool('look');
            }}
            onBoundary={(drawn) => {
              setCrossing(false);
              edit({ attribute: 'boundary', value: drawn });
              if (tool === 'boundary') setTool('look');
            }}
            onRefused={() => {
              setCrossing(true);
            }}
            onCancel={() => {
              setTool('look');
            }}
            onChoose={(id) => {
              go(addressOfPage({ kind: 'place', placeId: id, tab: 'place' }));
            }}
            onFailed={() => {
              setMapFailed(true);
            }}
          />
        </MapPane>
        <div className="cs-place-parts">
          <Tabs
            name={t('console.place.tabs')}
            items={[
              { label: t('console.place.tab.place') },
              { label: t('console.place.tab.access') },
              { label: t('console.place.tab.history') },
            ]}
            chosen={TABS.indexOf(tab)}
            onChoose={(index) => {
              go(addressOfPage({ kind: 'place', placeId, tab: TABS[index] ?? 'place' }));
            }}
          />
          <div className="cs-place-part" role="tabpanel" aria-label={t(`console.place.tab.${tab}`)}>
            {tab === 'place' ? (
              <PlaceTab
                place={place}
                draft={draft}
                me={me}
                onEdit={edit}
                onTool={setTool}
                onOpen={(id) => {
                  go(addressOfPage({ kind: 'place', placeId: id, tab: 'place' }));
                }}
              />
            ) : tab === 'access' ? (
              <AccessTab place={place} draft={draft} me={me} onEdit={edit} />
            ) : (
              <HistoryTab place={place} me={me} onChanged={reload} />
            )}
          </div>
        </div>
      </Split>
      <Confirm
        open={asking === 'hide'}
        icon="eyeOff"
        title={t('console.hide.confirm-title', { name: placeName })}
        text={t('console.hide.confirm-text')}
        yes={t('console.place.hide')}
        no={t('console.cancel')}
        danger
        close={t('console.cancel')}
        onYes={() => {
          setAsking(null);
          void send([{ attribute: 'hidden', value: true }]);
        }}
        onNo={() => {
          setAsking(null);
        }}
      />
      <Confirm
        open={asking !== null && asking !== 'hide'}
        icon="warning"
        title={t('console.leave.title')}
        text={t('console.leave.text')}
        yes={t('console.leave.go')}
        no={t('console.leave.stay')}
        danger
        close={t('console.leave.stay')}
        onYes={() => {
          const to = asking !== null && asking !== 'hide' ? asking.leaveTo : null;
          setAsking(null);
          setDraft(emptyDraft);
          if (to !== null)
            window.setTimeout(() => {
              go(to);
            }, 0);
        }}
        onNo={() => {
          setAsking(null);
        }}
      />
    </>
  );
}
