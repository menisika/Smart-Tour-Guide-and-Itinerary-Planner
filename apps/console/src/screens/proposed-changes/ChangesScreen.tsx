import {
  type AppliedChange,
  type ChangeGroup,
  changeOriginFilters,
  changeOrders,
  type ConsoleChanges,
  consoleAcceptGroupEndpoint,
  consoleChangesEndpoint,
  type HeldRun,
  type InternalRole,
  type QueueChange,
  type QueuePlace,
} from '@promenade/contracts';
import { type ReactNode, useEffect, useState } from 'react';

import { ApiFailure, failureText } from '../../api/ask.ts';
import { useLoaded } from '../../api/use-loaded.ts';
import { localName } from '../../frame/ConsoleFrame.tsx';
import { useCity } from '../../frame/city.tsx';
import { useQueueCount } from '../../frame/queue-count.tsx';
import { useTranslator } from '../../i18n/InterfaceLanguage.tsx';
import { addressOfPage, type Page, useRouting } from '../../routing/router.tsx';
import { useSession } from '../../session/session.tsx';
import { Button } from '../../ui/components/controls.tsx';
import { Figures } from '../../ui/components/figures.tsx';
import { Heading } from '../../ui/components/Heading.tsx';
import { Band, Centred, Quiet, Split, State } from '../../ui/components/layout.tsx';
import { KindTile, Tag } from '../../ui/components/marks.tsx';
import { ListItem, Notice } from '../../ui/components/records.tsx';
import { PageHead } from '../../ui/components/shell.tsx';
import { Filters, Skeleton } from '../../ui/components/tables.tsx';
import { NeedsRole } from '../places/NeedsRole.tsx';
import { kindName, kindSign, nameOf } from '../places/words.ts';
import { ChangeDetail } from './ChangeDetail.tsx';
import { HeldRunDetail } from './HeldRunDetail.tsx';
import {
  APPLIED_KEYS,
  changeLine,
  checkName,
  checkSign,
  numberText,
  originSign,
  originWord,
  ownZone,
  perMilleText,
  SORT_KEYS,
  WAITING_KEYS,
  WAITING_SIGNS,
} from './queue-words.ts';

type Chosen = Extract<Page, { kind: 'changes' }>['chosen'];

/** What the address says of the queue: its filters, kept while a change is chosen. */
interface Asked {
  readonly area: string;
  readonly origin: string;
  readonly kind: string;
  readonly order: string;
}

function askedOf(query: URLSearchParams): Asked {
  const origin = query.get('origin') ?? '';
  const order = query.get('order') ?? '';
  return {
    area: query.get('area') ?? '',
    origin: (changeOriginFilters as readonly string[]).includes(origin) ? origin : '',
    kind: query.get('kind') ?? '',
    order: (changeOrders as readonly string[]).includes(order) ? order : '',
  };
}

function searchOf(asked: Asked): string {
  const query = new URLSearchParams();
  const said: readonly (readonly [string, string])[] = [
    ['area', asked.area],
    ['origin', asked.origin],
    ['kind', asked.kind],
    ['order', asked.order],
  ];
  for (const [name, value] of said) if (value !== '') query.set(name, value);
  const written = query.toString();
  return written === '' ? '' : `?${written}`;
}

/** The change or held run shown when none is named: the first held run, else the first change waiting. */
function firstOf(changes: ConsoleChanges): Chosen {
  const held = changes.heldRuns[0];
  if (held !== undefined) return { kind: 'held', heldRunId: held.heldRunId };
  const change = changes.groups[0]?.places[0]?.changes[0];
  return change === undefined
    ? { kind: 'none' }
    : { kind: 'change', recordId: change.record.recordId };
}

/**
 * The queue of Proposed Changes (`console-changes`, D-04: `usual`, `held`,
 * `refused`, `empty`; `PLC-13`, `CUR-12`; ADR-0031, points 12 and 13): the
 * figures of the base's changes; the held runs first, then the open Proposed
 * Changes grouped by run and by sort, a Place's together, ordered by Key
 * Place, popularity and age, a low-risk group accepted at once; then what was
 * applied without a person in thirty days. Beside the list, the chosen change
 * with its evidence and the history of its Place, or the chosen held run with
 * the runs of its Sources.
 */
export function ChangesScreen({
  chosen,
  roles,
  me,
  onTitle,
}: {
  readonly chosen: Chosen;
  readonly roles: readonly InternalRole[];
  readonly me: string | null;
  /** The name of what is chosen, for the crumbs and the title of the document. */
  readonly onTitle: (title: string | null) => void;
}) {
  const translator = useTranslator();
  const { t, locale } = translator;
  const session = useSession();
  const { city, loading: cityLoading } = useCity();
  const { location, go } = useRouting();
  const { report } = useQueueCount();
  const asked = askedOf(location.query);
  const search = searchOf(asked);
  const cityId = city?.cityId ?? '';
  const { loaded, reload } = useLoaded<ConsoleChanges | null>(
    `changes ${cityId} ${search}`,
    (signal) =>
      cityId === ''
        ? Promise.resolve(null)
        : session.ask(
            consoleChangesEndpoint,
            {
              params: { cityId },
              query: {
                area: asked.area === '' ? undefined : asked.area,
                origin: asked.origin === '' ? undefined : asked.origin,
                kind: asked.kind === '' ? undefined : asked.kind,
                order: asked.order === '' ? undefined : asked.order,
              },
            },
            signal,
          ),
  );
  const changes = loaded.kind === 'ready' ? loaded.value : null;
  const [said, setSaid] = useState<{ readonly is: 'ok' | 'stop'; readonly text: string } | null>(
    null,
  );
  const [busyGroup, setBusyGroup] = useState<string | null>(null);

  // The count beside "Changes" in the navigation follows every answer of the queue.
  useEffect(() => {
    if (changes !== null) report(changes.figures.waiting);
  }, [changes, report]);

  const shown: Chosen = chosen.kind !== 'none' || changes === null ? chosen : firstOf(changes);
  const choose = (next: Chosen) => {
    setSaid(null);
    go(`${addressOfPage({ kind: 'changes', chosen: next })}${search}`);
  };
  const change = (patch: Partial<Asked>) => {
    go(
      `${addressOfPage({ kind: 'changes', chosen: { kind: 'none' } })}${searchOf({ ...asked, ...patch })}`,
      { replace: true },
    );
  };
  /** Something was decided: the list and its figures are read again; the chosen change reads itself. */
  const decided = reload;

  const acceptGroup = async (group: ChangeGroup) => {
    const recordIds = group.places.flatMap((one) =>
      one.changes.map((item) => item.record.recordId),
    );
    setBusyGroup(group.groupId);
    setSaid(null);
    try {
      const answer = await session.ask(consoleAcceptGroupEndpoint, {
        body: { groupId: group.groupId, recordIds },
      });
      setSaid({
        is: 'ok',
        text: t('console.changes.group-accepted', { count: answer.records.length }),
      });
      decided();
    } catch (error) {
      setSaid({
        is: 'stop',
        text: failureText(
          translator,
          error instanceof ApiFailure ? error.code : 'server.unexpected',
        ),
      });
    } finally {
      setBusyGroup(null);
    }
  };

  if (city === null) {
    return cityLoading ? (
      <div className="cs-list-loading" role="status" aria-label={t('console.changes.loading')}>
        <Skeleton rows={8} />
      </div>
    ) : (
      <State icon="pin" title={t('console.city.none')} />
    );
  }
  if (loaded.kind === 'failed' && loaded.code === 'access.refused') {
    return <NeedsRole roles={roles} at={loaded.at} />;
  }

  const figures = changes?.figures;
  const counted = (value: number | undefined) =>
    value === undefined ? '…' : numberText(locale, value);
  const filtered = asked.area !== '' || asked.origin !== '' || asked.kind !== '';
  const nothingWaits =
    changes !== null && changes.groups.length === 0 && changes.heldRuns.length === 0;
  const zone = ownZone();

  return (
    <>
      <PageHead title={t('console.changes.title')} note={t('console.changes.note')} />
      <Band>
        <Figures
          items={[
            { label: t('console.changes.figure.waiting'), value: counted(figures?.waiting) },
            ...((figures?.held ?? 0) > 0
              ? [
                  {
                    label: t('console.changes.figure.held'),
                    value: counted(figures?.held),
                    note: t('console.changes.figure.held-note'),
                    is: 'stop' as const,
                  },
                ]
              : []),
            {
              label: t('console.changes.figure.applied'),
              value: counted(figures?.appliedUnreviewed),
              note: t('console.changes.figure.applied-note'),
            },
            {
              label: t('console.changes.figure.significant'),
              value: counted(figures?.significant30Days),
              note: t('console.changes.figure.significant-note'),
            },
            {
              label: t('console.changes.figure.week'),
              value: counted(figures?.typicalWeek),
              unit: t('console.changes.figure.week-unit'),
              note: t('console.changes.figure.week-note', { worst: counted(figures?.worstWeek) }),
            },
          ]}
        />
      </Band>
      <Filters
        name={t('console.changes.filters')}
        chips={[
          {
            label: t('console.changes.origin.all'),
            on: asked.origin === '',
            onToggle: () => {
              change({ origin: '' });
            },
          },
          ...changeOriginFilters.map((origin) => ({
            label: t(`console.changes.origin.${origin}`),
            on: asked.origin === origin,
            onToggle: (on: boolean) => {
              change({ origin: on ? origin : '' });
            },
          })),
        ]}
        selects={[
          {
            name: t('console.places.area'),
            value: asked.area,
            icon: 'pin',
            options: [
              { value: '', label: t('console.places.whole-city') },
              ...(changes?.areas ?? []).map((area) => ({
                value: area.areaId,
                label: localName(area.names, locale),
              })),
            ],
            onChange: (area) => {
              change({ area });
            },
          },
          {
            name: t('console.places.kind'),
            value: asked.kind,
            options: [
              { value: '', label: t('console.places.any-kind') },
              ...(changes?.kinds ?? []).map((kind) => ({
                value: kind.kindId,
                label: kindName(t, kind.kindId),
              })),
            ],
            onChange: (kind) => {
              change({ kind });
            },
          },
          {
            name: t('console.changes.order'),
            value: asked.order === '' ? 'key' : asked.order,
            icon: 'sort',
            options: [
              { value: 'key', label: t('console.changes.order.key') },
              { value: 'oldest', label: t('console.changes.order.oldest') },
            ],
            onChange: (order) => {
              change({ order: order === 'key' ? '' : order });
            },
          },
        ]}
        summary={t('console.changes.grouped')}
      />
      {said === null ? null : (
        <div className="cs-queue-said">
          <Notice is={said.is} lead={said.text} />
        </div>
      )}
      {loaded.kind === 'failed' ? (
        <State
          icon="alert"
          is="error"
          title={t('console.changes.failed')}
          text={failureText(translator, loaded.code)}
          actions={
            <Button label={t('console.try-again')} kind="main" icon="reload" onClick={reload} />
          }
        />
      ) : changes === null ? (
        <div className="cs-list-loading" role="status" aria-label={t('console.changes.loading')}>
          <Skeleton rows={8} />
        </div>
      ) : (
        <div className="cs-queue">
          <Split columns="minmax(0, 320px) minmax(0, 1fr) minmax(0, 304px)">
            <div className="cs-queue-list">
              <QueueList
                changes={changes}
                chosen={shown}
                busyGroup={busyGroup}
                onChoose={choose}
                onAcceptGroup={(group) => void acceptGroup(group)}
              />
            </div>
            {shown.kind === 'held' ? (
              <HeldRunDetail
                key={shown.heldRunId}
                heldRunId={shown.heldRunId}
                onTitle={onTitle}
                onDecided={decided}
              />
            ) : shown.kind === 'change' ? (
              <ChangeDetail
                key={shown.recordId}
                recordId={shown.recordId}
                kinds={changes.kinds}
                applied={
                  changes.applied.find((one) => one.record.recordId === shown.recordId) ?? null
                }
                me={me}
                onTitle={onTitle}
                onDecided={decided}
                onOpen={(recordId) => {
                  choose({ kind: 'change', recordId });
                }}
              />
            ) : (
              <div className="cs-queue-wide">
                <Centred>
                  {nothingWaits && filtered && changes.figures.waiting > 0 ? (
                    <State
                      icon="funnel"
                      title={t('console.changes.filtered.title')}
                      text={t('console.changes.filtered.text', { count: changes.figures.waiting })}
                      actions={
                        <Button
                          label={t('console.changes.filtered.action')}
                          kind="main"
                          icon="close"
                          onClick={() => {
                            change({ area: '', origin: '', kind: '' });
                          }}
                        />
                      }
                    />
                  ) : (
                    <State
                      icon="check"
                      title={t('console.changes.empty.title')}
                      text={
                        changes.nextMapCheckAt === null
                          ? t('console.changes.empty.off')
                          : t('console.changes.empty.next', {
                              date: translator.date(
                                Date.parse(changes.nextMapCheckAt),
                                zone,
                                'short',
                              ),
                            })
                      }
                      actions={
                        <Button
                          label={t('console.changes.empty.action')}
                          icon="clock"
                          onClick={() => {
                            go(addressOfPage({ kind: 'sources', tab: 'freshness' }));
                          }}
                        />
                      }
                    />
                  )}
                </Centred>
              </div>
            )}
          </Split>
        </div>
      )}
    </>
  );
}

/** A group of the list: its heading, what can be done to all of it, the run it came from, and its items. */
function GroupOf({
  title,
  run,
  tools,
  children,
}: {
  readonly title: string;
  readonly run?: string;
  readonly tools?: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <section className="cs-queue-group">
      <div className="cs-list-head">
        <Heading level={2} className="cs-list-title">
          {title}
        </Heading>
        {tools}
      </div>
      {run === undefined ? null : <p className="cs-queue-run">{run}</p>}
      <ul className="cs-list" aria-label={run === undefined ? title : `${title} — ${run}`}>
        {children}
      </ul>
    </section>
  );
}

/** The grouped list: held runs, the groups of Proposed Changes, and what was applied without a person. */
function QueueList({
  changes,
  chosen,
  busyGroup,
  onChoose,
  onAcceptGroup,
}: {
  readonly changes: ConsoleChanges;
  readonly chosen: Chosen;
  readonly busyGroup: string | null;
  readonly onChoose: (chosen: Chosen) => void;
  readonly onAcceptGroup: (group: ChangeGroup) => void;
}) {
  const translator = useTranslator();
  const { t, locale } = translator;
  const zone = ownZone();
  const day = (instant: string) => translator.date(Date.parse(instant), zone, 'short');
  const isChosen = (recordId: string) => chosen.kind === 'change' && chosen.recordId === recordId;

  const placeItem = (place: QueuePlace, item: QueueChange | AppliedChange, tags: ReactNode) => (
    <ListItem
      key={item.record.recordId}
      lead={<KindTile kind={kindSign(place.kindId)} />}
      title={nameOf(place.names, locale)}
      note={changeLine(translator, item.record)}
      at={day(item.record.createdAt)}
      chosen={isChosen(item.record.recordId)}
      tags={tags}
      onClick={() => {
        onChoose({ kind: 'change', recordId: item.record.recordId });
      }}
    />
  );

  return (
    <>
      {changes.heldRuns.length === 0 ? null : (
        <GroupOf title={t('console.changes.group.held', { count: changes.heldRuns.length })}>
          {changes.heldRuns.map((run) => (
            <HeldItem
              key={run.heldRunId}
              run={run}
              chosen={chosen.kind === 'held' && chosen.heldRunId === run.heldRunId}
              onChoose={() => {
                onChoose({ kind: 'held', heldRunId: run.heldRunId });
              }}
            />
          ))}
        </GroupOf>
      )}
      {changes.groups.map((group) => {
        const count = group.places.reduce((sum, one) => sum + one.changes.length, 0);
        const sort = t(SORT_KEYS[group.sort]);
        return (
          <GroupOf
            key={group.groupId}
            title={
              group.lowRisk
                ? t('console.changes.group.low-risk', { sort, count })
                : t('console.changes.group.title', { sort, count })
            }
            run={
              group.run === null
                ? t('console.changes.group.no-run')
                : t('console.changes.group.run', {
                    check: originRunName(t, group.run.checkId),
                    date: day(group.run.at),
                  })
            }
            {...(group.lowRisk
              ? {
                  tools: (
                    <Button
                      label={t('console.changes.accept-group', { count })}
                      icon="check"
                      busy={busyGroup === group.groupId}
                      disabled={busyGroup !== null}
                      onClick={() => {
                        onAcceptGroup(group);
                      }}
                    />
                  ),
                }
              : {})}
          >
            {group.places.flatMap(({ place, changes: items }) =>
              items.map((item) =>
                placeItem(
                  place,
                  item,
                  <>
                    <Tag label={originWord(t, item.record)} icon={originSign(item.record)} />
                    <Tag
                      label={t(WAITING_KEYS[item.waiting])}
                      is="warn"
                      icon={WAITING_SIGNS[item.waiting]}
                    />
                  </>,
                ),
              ),
            )}
          </GroupOf>
        );
      })}
      <GroupOf title={t('console.changes.group.applied', { count: changes.applied.length })}>
        {changes.applied.length === 0 ? (
          <li className="cs-queue-none">
            <Quiet>{t('console.changes.applied-none')}</Quiet>
          </li>
        ) : (
          changes.applied.map((item) =>
            placeItem(
              item.place,
              item,
              <>
                <Tag label={originWord(t, item.record)} icon={originSign(item.record)} />
                <Tag label={t(APPLIED_KEYS[item.reason])} icon="check" />
              </>,
            ),
          )
        )}
      </GroupOf>
    </>
  );
}

/** A run of a Source by the check that reads it: the map, Wikidata; a run no check made, by the gathering's word. */
function originRunName(t: ReturnType<typeof useTranslator>['t'], checkId: string | null): string {
  return checkName(t, checkId ?? 'map');
}

/** A held run in the list: which check, when, and what it would have done past its limit. */
function HeldItem({
  run,
  chosen,
  onChoose,
}: {
  readonly run: HeldRun;
  readonly chosen: boolean;
  readonly onChoose: () => void;
}) {
  const translator = useTranslator();
  const { t, locale } = translator;
  const zone = ownZone();
  const date = translator.date(Date.parse(run.heldAt), zone, 'short');
  const note =
    run.over.closures || run.area === null
      ? t('console.changes.held.would-close', {
          count: run.closures.would,
          limit: run.closures.limit,
        })
      : t('console.changes.held.would-share', {
          share: perMilleText(locale, run.area.perMille),
          limit: perMilleText(locale, run.area.limitPerMille),
        });
  return (
    <ListItem
      lead={<KindTile kind={checkSign(run.checkId)} />}
      title={t('console.changes.group.run', { check: checkName(t, run.checkId), date })}
      note={note}
      at={date}
      chosen={chosen}
      tags={<Tag label={t('console.changes.held.tag')} is="stop" icon="pause" />}
      onClick={onChoose}
    />
  );
}
