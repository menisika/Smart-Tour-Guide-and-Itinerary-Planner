import {
  cityMapEndpoint,
  consoleEditsEndpoint,
  type ConsolePlaceRow,
  type ConsolePlaces,
  consolePlacesEndpoint,
  type InternalRole,
  placeStatuses,
} from '@promenade/contracts';
import { useEffect, useMemo, useState } from 'react';

import { ApiFailure, failureText } from '../../api/ask.ts';
import { useLoaded } from '../../api/use-loaded.ts';
import { localName } from '../../frame/ConsoleFrame.tsx';
import { useCity } from '../../frame/city.tsx';
import { useTranslator } from '../../i18n/InterfaceLanguage.tsx';
import { ConsoleMap } from '../../map/ConsoleMap.tsx';
import { addressOfPage, useRouting } from '../../routing/router.tsx';
import { useSession } from '../../session/session.tsx';
import { Button, Input, Seg, Switch } from '../../ui/components/controls.tsx';
import { Bars, Figures } from '../../ui/components/figures.tsx';
import { Details } from '../../ui/components/forms.tsx';
import { Band, Block, Pane, Quiet, Split, State } from '../../ui/components/layout.tsx';
import { MapPane } from '../../ui/components/map.tsx';
import { KindTile, Tag } from '../../ui/components/marks.tsx';
import { List, ListItem, Notice } from '../../ui/components/records.tsx';
import { PageHead } from '../../ui/components/shell.tsx';
import { Filters, NameCell, Num, Skeleton, Table } from '../../ui/components/tables.tsx';
import { hoursInWords } from './hours-words.ts';
import { NeedsRole } from './NeedsRole.tsx';
import { KEY_HOW_KEYS, kindName, kindSign, nameOf, STATUS_KEYS, STATUS_TONES } from './words.ts';

/** How many rows one page of the list holds, and how many more each "show more" adds. */
const PAGE = 100;
/** How many dots the map of the list draws: the Places of a large city. */
const ON_THE_MAP = 10_000;
/** How long the search waits for the next letter before it asks. */
const TYPING_MS = 300;

/** What the address says of the list: the search, the filters and how it is shown. */
interface Asked {
  readonly q: string;
  readonly kind: string;
  readonly area: string;
  readonly status: string;
  readonly show: 'all' | 'key' | 'flagged';
  readonly view: 'list' | 'map';
}

function askedOf(query: URLSearchParams): Asked {
  const show = query.get('show');
  return {
    q: query.get('q') ?? '',
    kind: query.get('kind') ?? '',
    area: query.get('area') ?? '',
    status: query.get('status') ?? '',
    show: show === 'key' || show === 'flagged' ? show : 'all',
    view: query.get('view') === 'map' ? 'map' : 'list',
  };
}

function addressOf(asked: Asked): string {
  const query = new URLSearchParams();
  const said: readonly (readonly [string, string])[] = [
    ['q', asked.q],
    ['kind', asked.kind],
    ['area', asked.area],
    ['status', asked.status],
    ['show', asked.show],
    ['view', asked.view],
  ];
  for (const [name, value] of said) {
    if (value !== '' && value !== 'all' && value !== 'list') query.set(name, value);
  }
  const written = query.toString();
  return written === '' ? '/places' : `/places?${written}`;
}

/**
 * The list of Places of a city (`console-places`, D-05; `CUR-5`): the city in
 * figures, a search by a part of a name in any language, filters by kind,
 * area and status, the Key Places with how each got on the list, the
 * Territories flagged for having no Entrance, and the same Places on the map.
 */
export function PlacesScreen({ roles }: { readonly roles: readonly InternalRole[] }) {
  const translator = useTranslator();
  const { t, locale } = translator;
  const session = useSession();
  const { city, loading: cityLoading } = useCity();
  const { location, go } = useRouting();
  const asked = askedOf(location.query);
  const [limit, setLimit] = useState(PAGE);
  const [typed, setTyped] = useState(asked.q);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [keyFailure, setKeyFailure] = useState<string | null>(null);

  const cityId = city?.cityId ?? '';
  const loadKey = `${cityId} ${addressOf(asked)} ${String(asked.view === 'map' ? ON_THE_MAP : limit)}`;
  const { loaded, reload } = useLoaded<ConsolePlaces | null>(loadKey, (signal) =>
    cityId === ''
      ? Promise.resolve(null)
      : session.ask(
          consolePlacesEndpoint,
          {
            params: { cityId },
            query: {
              q: asked.q === '' ? undefined : asked.q,
              kind: asked.kind === '' ? undefined : asked.kind,
              area: asked.area === '' ? undefined : asked.area,
              status: asked.status === '' ? undefined : asked.status,
              show: asked.show,
              limit: asked.view === 'map' ? ON_THE_MAP : limit,
            },
          },
          signal,
        ),
  );
  const map = useLoaded(`map ${cityId}`, (signal) =>
    cityId === '' || city?.versionId === null
      ? Promise.resolve(null)
      : session.ask(cityMapEndpoint, { params: { cityId } }, signal).catch(() => null),
  );

  const change = (changes: Partial<Asked>) => {
    setLimit(PAGE);
    go(addressOf({ ...asked, ...changes }), { replace: true });
  };

  const toggleKey = async (row: ConsolePlaceRow, key: boolean) => {
    setBusyKey(row.placeId);
    setKeyFailure(null);
    try {
      await session.ask(consoleEditsEndpoint, {
        params: { placeId: row.placeId },
        body: { edits: [{ attribute: 'keyPlace', value: key }] },
      });
      reload();
    } catch (error) {
      setKeyFailure(error instanceof ApiFailure ? error.code : 'server.unexpected');
    } finally {
      setBusyKey(null);
    }
  };

  // The search asks once the person stops typing, not at every letter.
  useEffect(() => {
    const now = askedOf(location.query);
    if (typed.trim() === now.q) return;
    const waiting = window.setTimeout(() => {
      setLimit(PAGE);
      go(addressOf({ ...now, q: typed.trim() }), { replace: true });
    }, TYPING_MS);
    return () => {
      window.clearTimeout(waiting);
    };
  }, [typed, location, go]);

  const open = (placeId: string) => {
    go(addressOfPage({ kind: 'place', placeId, tab: 'place' }));
  };

  if (city === null) {
    return cityLoading ? (
      <div className="cs-list-loading" role="status" aria-label={t('console.places.loading')}>
        <Skeleton rows={8} />
      </div>
    ) : (
      <State icon="pin" title={t('console.city.none')} />
    );
  }
  if (loaded.kind === 'failed' && loaded.code === 'access.refused') {
    return <NeedsRole roles={roles} at={loaded.at} />;
  }

  const places = loaded.kind === 'ready' ? loaded.value : null;
  const areaName = new Map(
    (places?.areas ?? []).map((area) => [area.areaId, localName(area.names, locale)]),
  );
  const counted = (value: number | undefined) =>
    value === undefined ? '…' : value.toLocaleString(locale);

  return (
    <>
      <PageHead title={t('console.places.title')} note={t('console.places.note')} />
      <Band>
        <Figures
          items={[
            { label: t('console.places.count'), value: counted(places?.counts.places) },
            { label: t('console.places.territories'), value: counted(places?.counts.territories) },
            { label: t('console.places.key'), value: counted(places?.counts.keyPlaces) },
            {
              label: t('console.places.no-entrance'),
              value: counted(places?.counts.territoriesWithoutEntrance),
              note: t('console.places.no-entrance-note'),
              ...((places?.counts.territoriesWithoutEntrance ?? 0) > 0
                ? { is: 'warn' as const }
                : {}),
            },
          ]}
        />
      </Band>
      <Filters
        name={t('console.places.filters')}
        search={{
          name: t('console.places.search'),
          hint: t('console.places.search-hint'),
          value: typed,
          onChange: setTyped,
        }}
        chips={[
          {
            label: t('console.places.all'),
            on: asked.show === 'all',
            count: counted(places?.counts.places),
            onToggle: () => {
              change({ show: 'all' });
            },
          },
          {
            label: t('console.places.only-key'),
            on: asked.show === 'key',
            count: counted(places?.counts.keyPlaces),
            onToggle: (on) => {
              change({ show: on ? 'key' : 'all' });
            },
          },
          {
            label: t('console.places.only-flagged'),
            on: asked.show === 'flagged',
            count: counted(places?.counts.territoriesWithoutEntrance),
            onToggle: (on) => {
              change({ show: on ? 'flagged' : 'all' });
            },
          },
        ]}
        selects={[
          {
            name: t('console.places.kind'),
            value: asked.kind,
            options: [
              { value: '', label: t('console.places.any-kind') },
              ...(places?.kinds ?? []).map((kind) => ({
                value: kind.kindId,
                label: kindName(t, kind.kindId),
              })),
            ],
            onChange: (kind) => {
              change({ kind });
            },
          },
          {
            name: t('console.places.area'),
            value: asked.area,
            options: [
              { value: '', label: t('console.places.whole-city') },
              ...(places?.areas ?? []).map((area) => ({
                value: area.areaId,
                label: localName(area.names, locale),
              })),
            ],
            onChange: (area) => {
              change({ area });
            },
          },
          {
            name: t('console.places.status'),
            value: asked.status,
            options: [
              { value: '', label: t('console.places.any-status') },
              ...placeStatuses.map((status) => ({ value: status, label: t(STATUS_KEYS[status]) })),
            ],
            onChange: (status) => {
              change({ status });
            },
          },
        ]}
        {...(places === null
          ? {}
          : {
              summary: t('console.places.shown', {
                shown: places.places.length,
                matching: places.matching,
              }),
            })}
        tools={
          <Seg
            name={t('console.places.show-as')}
            items={[{ label: t('console.places.as-list') }, { label: t('console.places.as-map') }]}
            chosen={asked.view === 'map' ? 1 : 0}
            onChoose={(index) => {
              change({ view: index === 1 ? 'map' : 'list' });
            }}
          />
        }
      />
      {keyFailure === null ? null : <Notice is="stop" lead={failureText(translator, keyFailure)} />}
      {loaded.kind === 'loading' || (loaded.kind === 'ready' && loaded.value === null) ? (
        <div className="cs-list-loading" role="status" aria-label={t('console.places.loading')}>
          <Skeleton rows={8} />
        </div>
      ) : loaded.kind === 'failed' ? (
        <State
          icon="alert"
          is="error"
          title={t('console.places.failed')}
          text={failureText(translator, loaded.code)}
          actions={
            <Button label={t('console.try-again')} kind="main" icon="reload" onClick={reload} />
          }
        />
      ) : places === null || places.matching === 0 ? (
        <State
          icon="search"
          title={t('console.places.empty.title')}
          text={t('console.places.empty.text')}
          actions={
            <Button
              label={t('console.places.empty.action')}
              icon="close"
              onClick={() => {
                setTyped('');
                go('/places', { replace: true });
              }}
            />
          }
        />
      ) : asked.view === 'map' ? (
        <MapPane
          credit={map.loaded.kind === 'ready' ? (map.loaded.value?.attribution ?? '') : ''}
          legend={[{ mark: 'chosen', label: t('console.places.map-note') }]}
        >
          <ConsoleMap
            label={t('console.places.map')}
            archiveUrl={map.loaded.kind === 'ready' ? (map.loaded.value?.archiveUrl ?? null) : null}
            language={locale}
            frame={city.boundary.coordinates.flatMap((polygon) =>
              (polygon[0] ?? []).map(([longitude, latitude]) => ({ latitude, longitude })),
            )}
            scene={{
              dots: places.places.map((row) => ({
                id: row.placeId,
                at: row.location,
                name: nameOf(row.names, locale),
              })),
            }}
            onChoose={open}
            sayDot={(name) =>
              name === null
                ? t('console.places.map-focus-none')
                : t('console.places.map-focus', { name })
            }
          />
        </MapPane>
      ) : (
        <Split columns={asked.show === 'key' ? 'minmax(0, 1fr) 300px' : 'minmax(0, 1fr)'}>
          <div className="cs-list-pane">
            <PlacesTable
              places={places}
              areaName={areaName}
              busyKey={busyKey}
              keys={asked.show === 'key'}
              onOpen={open}
              onKey={(row, key) => void toggleKey(row, key)}
            />
            {places.places.length < places.matching ? (
              <p className="cs-list-more">
                <Button
                  label={t('console.places.more', {
                    count: Math.min(PAGE, places.matching - places.places.length),
                  })}
                  icon="chevronDown"
                  onClick={() => {
                    setLimit((now) => now + PAGE);
                  }}
                />
              </p>
            ) : null}
          </div>
          {asked.show === 'key' ? (
            <KeyPanel places={places} cityId={cityId} areaName={areaName} onAdded={reload} />
          ) : null}
        </Split>
      )}
    </>
  );
}

function PlacesTable({
  places,
  areaName,
  busyKey,
  keys,
  onOpen,
  onKey,
}: {
  readonly places: ConsolePlaces;
  readonly areaName: ReadonlyMap<string, string>;
  readonly busyKey: string | null;
  readonly keys: boolean;
  readonly onOpen: (placeId: string) => void;
  readonly onKey: (row: ConsolePlaceRow, key: boolean) => void;
}) {
  const translator = useTranslator();
  const { t, locale } = translator;
  return (
    <Table
      name={t('console.places.table')}
      tall
      // Beside the panel of Key Places the list leaves out the area and the flag, as
      // `console-places--keys` draws it, so that the names keep their room.
      columns={[
        { label: t('console.places.column.key'), width: '92px' },
        { label: t('console.places.column.place') },
        ...(keys ? [] : [{ label: t('console.places.column.area'), width: '120px' }]),
        { label: t('console.places.column.status'), width: '160px' },
        { label: t('console.places.column.hours'), width: '184px' },
        { label: t('console.places.column.nested'), width: '120px' },
        { label: t('console.places.column.views'), end: true, width: '92px' },
        ...(keys ? [] : [{ label: t('console.places.column.flag'), width: '170px' }]),
      ]}
      rows={places.places.map((row) => {
        const name = nameOf(row.names, locale);
        const kind = kindName(t, row.kindId);
        const kindNote = row.isTerritory ? t('console.territory-of', { kind }) : kind;
        const note =
          keys && row.keyPlace !== null
            ? `${kindNote} · ${t(KEY_HOW_KEYS[row.keyPlace.how])}`
            : kindNote;
        return {
          key: row.placeId,
          ...(row.flaggedNoEntrance
            ? { is: 'warn' as const }
            : row.hidden
              ? { is: 'off' as const }
              : {}),
          cells: [
            <Switch
              key="key"
              name={t('console.places.key-switch', { name })}
              on={row.keyPlace !== null}
              {...(busyKey === row.placeId
                ? {}
                : {
                    onToggle: (on: boolean) => {
                      onKey(row, on);
                    },
                  })}
            />,
            <NameCell
              key="name"
              lead={<KindTile kind={kindSign(row.kindId)} />}
              name={name}
              note={row.hidden ? `${note} · ${t('console.places.hidden')}` : note}
              onOpen={() => {
                onOpen(row.placeId);
              }}
            />,
            ...(keys
              ? []
              : [
                  row.areaId === null ? (
                    <Quiet key="area">{t('console.places.outside-areas')}</Quiet>
                  ) : (
                    (areaName.get(row.areaId) ?? '')
                  ),
                ]),
            <Tag key="status" label={t(STATUS_KEYS[row.status])} is={STATUS_TONES[row.status]} />,
            <HoursCell key="hours" hours={row.hours} />,
            row.isTerritory ? (
              `${String(row.nestedCount)} · ${t('console.places.entrances', { count: row.entranceCount })}`
            ) : (
              <Quiet key="nested">{t('console.places.none')}</Quiet>
            ),
            row.views === null ? (
              <Quiet key="views">{t('console.places.no-data')}</Quiet>
            ) : (
              <Num key="views" value={row.views.toLocaleString(locale)} />
            ),
            ...(keys
              ? []
              : [
                  row.flaggedNoEntrance ? (
                    <Tag key="flag" label={t('console.places.flag.no-entrance')} is="warn" />
                  ) : (
                    <Quiet key="flag">{t('console.places.none')}</Quiet>
                  ),
                ]),
          ],
        };
      })}
    />
  );
}

/**
 * The hours of a row in the reader's language, not in the syntax of the map:
 * `пн–пт 10:00–21:00`. Hours written beyond what the list reads say so, with
 * what the map writes on hover; the page of the Place shows them whole.
 */
function HoursCell({ hours }: { readonly hours: ConsolePlaceRow['hours'] }) {
  const translator = useTranslator();
  const { t } = translator;
  if (hours === null || hours.confidence === 'unknown') {
    return <Quiet>{t('console.places.hours-unknown')}</Quiet>;
  }
  const words = hoursInWords(translator, hours.openingHours);
  return words === null ? (
    <span className="cs-cell-lines" title={hours.openingHours}>
      <Quiet>{t('console.places.hours-unreadable')}</Quiet>
    </span>
  ) : (
    <span className="cs-cell-lines" title={words}>
      {words}
    </span>
  );
}

/** How many Places the search of the panel of Key Places offers at once. */
const FOUND = 6;

/**
 * How the Key Places of the city got on the list, beside the list of them
 * (`console-places--keys`), and a search to add one to it: a Place found by a
 * part of its name in any language, chosen, and added — the same Curator's
 * change record, with its entry of the audit log, as the switch of a row and
 * the Place's own page write.
 */
function KeyPanel({
  places,
  cityId,
  areaName,
  onAdded,
}: {
  readonly places: ConsolePlaces;
  readonly cityId: string;
  readonly areaName: ReadonlyMap<string, string>;
  readonly onAdded: () => void;
}) {
  const translator = useTranslator();
  const { t, locale } = translator;
  const session = useSession();
  const { views, heritage, curator, removedByCurator } = places.keyPlaces;
  const total = Math.max(1, views + heritage + curator);
  const items = useMemo(
    () => [
      {
        label: t('console.key.by.views'),
        value: views.toLocaleString(locale),
        share: views / total,
      },
      {
        label: t('console.key.by.heritage'),
        value: heritage.toLocaleString(locale),
        share: heritage / total,
      },
      {
        label: t('console.key.by.curator'),
        value: curator.toLocaleString(locale),
        share: curator / total,
      },
    ],
    [t, locale, views, heritage, curator, total],
  );

  const [typed, setTyped] = useState('');
  const [asked, setAsked] = useState('');
  const [chosen, setChosen] = useState<ConsolePlaceRow | null>(null);
  const [adding, setAdding] = useState(false);
  const [said, setSaid] = useState<{ readonly is: 'ok' | 'stop'; readonly text: string } | null>(
    null,
  );
  // The search asks once the person stops typing, as the search of the list does.
  useEffect(() => {
    if (typed.trim() === asked) return;
    const waiting = window.setTimeout(() => {
      setAsked(typed.trim());
      setChosen(null);
    }, TYPING_MS);
    return () => {
      window.clearTimeout(waiting);
    };
  }, [typed, asked]);
  const found = useLoaded<ConsolePlaces | null>(`key-search ${cityId} ${asked}`, (signal) =>
    asked === ''
      ? Promise.resolve(null)
      : session.ask(
          consolePlacesEndpoint,
          { params: { cityId }, query: { q: asked, limit: FOUND } },
          signal,
        ),
  );

  const add = async (row: ConsolePlaceRow) => {
    setAdding(true);
    setSaid(null);
    try {
      await session.ask(consoleEditsEndpoint, {
        params: { placeId: row.placeId },
        body: { edits: [{ attribute: 'keyPlace', value: true }] },
      });
      setSaid({ is: 'ok', text: t('console.key.add.done', { name: nameOf(row.names, locale) }) });
      setChosen(null);
      setTyped('');
      setAsked('');
      onAdded();
    } catch (error) {
      setSaid({
        is: 'stop',
        text: failureText(
          translator,
          error instanceof ApiFailure ? error.code : 'server.unexpected',
        ),
      });
    } finally {
      setAdding(false);
    }
  };

  const hits = found.loaded.kind === 'ready' ? (found.loaded.value?.places ?? []) : [];
  return (
    <Pane
      title={t('console.key.panel.title')}
      note={t('console.key.panel.note')}
      quiet
      foot={
        <>
          <p>{t('console.key.panel.foot')}</p>
          <Button
            label={t('console.key.add.action')}
            kind="main"
            icon="plus"
            busy={adding}
            disabled={chosen?.keyPlace !== null || adding}
            onClick={() => {
              if (chosen !== null) void add(chosen);
            }}
          />
        </>
      }
    >
      <Figures
        items={[
          { label: t('console.places.key'), value: places.counts.keyPlaces.toLocaleString(locale) },
        ]}
      />
      <Bars name={t('console.key.panel.how')} items={items} />
      <Details
        items={[
          { label: t('console.key.panel.removed'), value: removedByCurator.toLocaleString(locale) },
          { label: t('console.key.panel.seed'), value: t('console.key.panel.seed-value') },
        ]}
      />
      <Notice lead={t('console.key.panel.notice-lead')} rest={t('console.key.panel.notice-rest')} />
      <Block title={t('console.key.add.title')}>
        <div className="cs-key-add">
          <Input
            name={t('console.key.add.search')}
            hint={t('console.key.add.hint')}
            icon="search"
            type="search"
            value={typed}
            onChange={setTyped}
            onEnter={() => {
              setAsked(typed.trim());
            }}
          />
          {said === null ? null : <Notice is={said.is} lead={said.text} />}
          {asked === '' ? (
            <Quiet>{t('console.key.add.prompt')}</Quiet>
          ) : found.loaded.kind === 'loading' ? (
            <div role="status" aria-label={t('console.key.add.loading')}>
              <Skeleton rows={3} />
            </div>
          ) : found.loaded.kind === 'failed' ? (
            <Notice is="stop" lead={failureText(translator, found.loaded.code)} />
          ) : hits.length === 0 ? (
            <Quiet>{t('console.key.add.none', { q: asked })}</Quiet>
          ) : (
            <List name={t('console.key.add.found')}>
              {hits.map((row) => {
                const kind = kindName(t, row.kindId);
                const area = row.areaId === null ? null : areaName.get(row.areaId);
                return (
                  <ListItem
                    key={row.placeId}
                    lead={<KindTile kind={kindSign(row.kindId)} />}
                    title={nameOf(row.names, locale)}
                    note={area === undefined || area === null ? kind : `${kind} · ${area}`}
                    chosen={chosen?.placeId === row.placeId}
                    {...(row.keyPlace === null
                      ? {}
                      : { tags: <Tag label={t('console.key.add.on-list')} icon="check" /> })}
                    onClick={() => {
                      setChosen(row);
                    }}
                  />
                );
              })}
            </List>
          )}
        </div>
      </Block>
    </Pane>
  );
}
