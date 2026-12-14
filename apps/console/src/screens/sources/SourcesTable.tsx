import {
  cityMapEndpoint,
  type CityListing,
  type ConsoleSource,
  type ConsoleSources,
  consoleDecideDoubtfulEndpoint,
  consoleStartCheckEndpoint,
  type CoverageLine,
  type DoubtfulPair,
} from '@promenade/contracts';
import { useMemo, useState } from 'react';

import { ApiFailure, failureText } from '../../api/ask.ts';
import { useLoaded } from '../../api/use-loaded.ts';
import { localName } from '../../frame/ConsoleFrame.tsx';
import { useTranslator } from '../../i18n/InterfaceLanguage.tsx';
import { ConsoleMap } from '../../map/ConsoleMap.tsx';
import { useSession } from '../../session/session.tsx';
import { Figures } from '../../ui/components/figures.tsx';
import { Block, Group, Quiet } from '../../ui/components/layout.tsx';
import { MapPane } from '../../ui/components/map.tsx';
import { Icon } from '../../ui/Icon.tsx';
import type { IconName } from '../../ui/icons.generated.ts';
import { KindTile, Tag } from '../../ui/components/marks.tsx';
import { Notice } from '../../ui/components/records.tsx';
import { NameCell, Num, ShareCell, Table } from '../../ui/components/tables.tsx';
import { kindName, nameOf } from '../places/words.ts';
import {
  checkName,
  numberText,
  ownZone,
  perMilleText,
  sourceName,
  sourceWhat,
} from '../proposed-changes/queue-words.ts';

type Said = { readonly is: 'ok' | 'stop'; readonly text: string } | null;

/** The sign of a Source by what it is to the base. */
const ROLE_SIGNS: Readonly<Record<ConsoleSource['role'], IconName>> = {
  map: 'map',
  wikidata: 'book',
  popularity: 'star',
  websites: 'globe',
};

/** Below this likeness of the names a pair's evidence is marked: the names say little. */
const WEAK_NAMES_PER_MILLE = 800;

/** The name of a record of a doubtful pair: its first name, or that it has none. */
const recordName = (t: ReturnType<typeof useTranslator>['t'], pair: DoubtfulPair): string =>
  pair.record.names[0] ?? t('console.sources.doubtful.no-name');

/**
 * The first tab of the Sources (`console-sources--usual`, D-04; ADR-0030,
 * points 7, 10, 11): each Source with its licence, its last run, its records
 * over what, the share matched and its errors, and a start by hand; the
 * Places counted by country, region and city; and the doubtful matches of the
 * city, with the chosen pair's two records on a map.
 */
export function SourcesTable({
  sources,
  city,
  onChanged,
  onStarted,
}: {
  readonly sources: ConsoleSources;
  readonly city: CityListing;
  /** A pair was decided: the tab is read again. */
  readonly onChanged: () => void;
  /** A check was started: the table of checks is read again. */
  readonly onStarted: () => void;
}) {
  const translator = useTranslator();
  const { t, locale } = translator;
  const session = useSession();
  const zone = ownZone();
  const [said, setSaid] = useState<Said>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [later, setLater] = useState<readonly string[]>([]);
  const [chosen, setChosen] = useState<string | null>(null);
  const keyOf = (pair: DoubtfulPair) => `${pair.sourceId} ${pair.recordId} ${pair.place.placeId}`;
  // A pair put off for later goes to the end of the list, for this visit.
  const pairs = useMemo(
    () =>
      [...sources.doubtful.pairs].sort(
        (a, b) => Number(later.includes(keyOf(a))) - Number(later.includes(keyOf(b))),
      ),
    [sources.doubtful.pairs, later],
  );
  const shown = pairs.find((pair) => keyOf(pair) === chosen) ?? pairs[0] ?? null;

  const failure = (error: unknown) =>
    failureText(translator, error instanceof ApiFailure ? error.code : 'server.unexpected');

  const start = async (source: ConsoleSource) => {
    const name = checkName(t, source.checkId);
    setBusy(`start ${source.sourceId}`);
    setSaid(null);
    try {
      const answer = await session.ask(consoleStartCheckEndpoint, {
        params: { checkId: source.checkId },
        body: {},
      });
      setSaid({
        is: 'ok',
        text: t(
          answer.launch.launched ? 'console.sources.started' : 'console.sources.started-before',
          {
            check: name,
          },
        ),
      });
      onStarted();
    } catch (error) {
      setSaid({ is: 'stop', text: failure(error) });
    } finally {
      setBusy(null);
    }
  };

  const decide = async (pair: DoubtfulPair, decision: 'same' | 'different') => {
    setBusy(`${decision} ${keyOf(pair)}`);
    setSaid(null);
    try {
      const answer = await session.ask(consoleDecideDoubtfulEndpoint, {
        body: {
          sourceId: pair.sourceId,
          recordId: pair.recordId,
          placeId: pair.place.placeId,
          decision,
        },
      });
      setSaid({
        is: 'ok',
        text: !answer.decided
          ? t('console.sources.doubtful.gone-said')
          : decision === 'same'
            ? t('console.sources.doubtful.same-said', { place: nameOf(pair.place.names, locale) })
            : t('console.sources.doubtful.different-said'),
      });
      onChanged();
    } catch (error) {
      setSaid({ is: 'stop', text: failure(error) });
    } finally {
      setBusy(null);
    }
  };

  const coverage = (line: CoverageLine | null, key: 'country' | 'region' | 'city') =>
    line === null
      ? []
      : [
          {
            label: t(`console.sources.coverage.${key}`, { name: localName(line.names, locale) }),
            value: numberText(locale, line.places),
            note: t('console.sources.coverage.unreviewed', {
              count: numberText(locale, line.unreviewed),
            }),
            ...(line.unreviewed > 0 ? { is: 'warn' as const } : {}),
          },
        ];

  return (
    <div className="cs-sources-usual">
      {said === null ? null : (
        <div className="cs-queue-said">
          <Notice is={said.is} lead={said.text} />
        </div>
      )}
      <Table
        name={t('console.sources.table')}
        columns={[
          { label: t('console.sources.column.source') },
          { label: t('console.sources.column.licence'), width: '128px' },
          { label: t('console.sources.column.last-run'), width: '136px' },
          { label: t('console.sources.column.records'), end: true, width: '136px' },
          { label: t('console.sources.column.matched'), width: '176px' },
          { label: t('console.sources.column.requests'), width: '160px' },
          { label: '', say: t('console.sources.column.start'), width: '132px' },
        ]}
        rows={sources.sources.map((source) => {
          const name = sourceName(t, source);
          const run = source.lastRun;
          return {
            key: source.sourceId,
            cells: [
              <NameCell
                key="name"
                go={false}
                lead={<KindTile kind={ROLE_SIGNS[source.role]} />}
                name={name}
                note={sourceWhat(t, source)}
              />,
              source.licence ?? <Quiet key="licence">{t('console.sources.licence-none')}</Quiet>,
              run === null ? (
                <Quiet key="run">{t('console.sources.never')}</Quiet>
              ) : (
                translator.date(Date.parse(run.at), zone, 'short')
              ),
              run?.records == null ? (
                <Quiet key="records">—</Quiet>
              ) : (
                <Num
                  key="records"
                  value={numberText(locale, run.records)}
                  unit={t(`console.sources.scope.${source.scope}`)}
                />
              ),
              source.matching.kind === 'share' ? (
                <ShareCell
                  key="matched"
                  share={source.matching.perMille / 1000}
                  text={perMilleText(locale, source.matching.perMille)}
                />
              ) : (
                <Quiet key="matched">{t(`console.sources.match.${source.matching.kind}`)}</Quiet>
              ),
              run === null ? (
                <Quiet key="requests">—</Quiet>
              ) : run.state === 'failed' ? (
                <Tag key="requests" label={t('console.sources.run-failed')} is="stop" />
              ) : run.unanswered > 0 ? (
                <Tag
                  key="requests"
                  label={t('console.sources.unanswered', {
                    count: numberText(locale, run.unanswered),
                  })}
                  is="warn"
                />
              ) : (
                <Tag key="requests" label={t('console.sources.no-errors')} is="ok" />
              ),
              <StartButton
                key="start"
                name={t('console.sources.start-name', { check: checkName(t, source.checkId) })}
                label={t('console.sources.start')}
                busy={busy === `start ${source.sourceId}`}
                disabled={busy !== null}
                onClick={() => void start(source)}
              />,
            ],
          };
        })}
      />
      <Block title={t('console.sources.coverage')}>
        <Figures
          items={[
            ...coverage(sources.coverage.country, 'country'),
            ...coverage(sources.coverage.region, 'region'),
            ...coverage(sources.coverage.city, 'city'),
          ]}
        />
      </Block>
      <section className="cs-sources-doubtful" aria-labelledby="doubtful-title">
        <header className="cs-sources-doubtful-head">
          <div>
            <h2 id="doubtful-title">{t('console.sources.doubtful')}</h2>
            <p>
              {t('console.sources.doubtful.note', {
                unlinked: numberText(locale, sources.doubtful.unlinked),
                decided: numberText(locale, sources.doubtful.decided),
                waiting: numberText(locale, sources.doubtful.pairs.length),
              })}
            </p>
          </div>
          <Tag label={t('console.sources.doubtful.rule')} is="info" />
        </header>
        {pairs.length === 0 ? (
          <p className="cs-sources-none">
            <Quiet>{t('console.sources.doubtful.empty')}</Quiet>
          </p>
        ) : (
          <div className="cs-sources-pairs">
            <Table
              name={t('console.sources.doubtful.table')}
              tall
              columns={[
                { label: t('console.sources.doubtful.column.record') },
                { label: t('console.sources.doubtful.column.place') },
                { label: t('console.sources.doubtful.column.distance'), end: true, width: '92px' },
                { label: t('console.sources.doubtful.column.basis'), width: '136px' },
                { label: t('console.sources.doubtful.column.decision'), width: '276px' },
              ]}
              rows={pairs.map((pair) => {
                const record = recordName(t, pair);
                const place = nameOf(pair.place.names, locale);
                const key = keyOf(pair);
                return {
                  key,
                  ...(shown !== null && keyOf(shown) === key ? { is: 'chosen' as const } : {}),
                  cells: [
                    <NameCell
                      key="record"
                      name={record}
                      note={`${pair.sourceRole === 'wikidata' ? t('console.source.wikidata') : pair.sourceRole === 'map' ? t('console.source.map') : t('console.from.source')} · ${pair.recordId}`}
                      onOpen={() => {
                        setChosen(key);
                      }}
                    />,
                    <NameCell
                      key="place"
                      go={false}
                      name={place}
                      note={[kindName(t, pair.place.kindId), pair.place.mapRecord]
                        .filter((part) => part !== null)
                        .join(' · ')}
                    />,
                    <Num
                      key="distance"
                      value={numberText(locale, pair.distanceMeters)}
                      unit={t('console.sources.unit.metres')}
                    />,
                    pair.nameScore === 0 ? (
                      <Tag key="basis" label={t('console.sources.doubtful.unlike')} is="warn" />
                    ) : (
                      <Tag
                        key="basis"
                        label={t('console.sources.doubtful.by-name', {
                          score: (pair.nameScore / 1000).toLocaleString(locale, {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          }),
                        })}
                        is={pair.nameScore < WEAK_NAMES_PER_MILLE ? 'warn' : 'quiet'}
                        {...(pair.nameScore < WEAK_NAMES_PER_MILLE
                          ? {}
                          : { icon: 'check' as const })}
                      />
                    ),
                    <Group key="decision">
                      <DecisionButton
                        label={t('console.sources.doubtful.same')}
                        name={t('console.sources.doubtful.same-name', { record, place })}
                        icon="merge"
                        busy={busy === `same ${key}`}
                        disabled={busy !== null}
                        onClick={() => void decide(pair, 'same')}
                      />
                      <DecisionButton
                        label={t('console.sources.doubtful.different')}
                        name={t('console.sources.doubtful.different-name', { record, place })}
                        busy={busy === `different ${key}`}
                        disabled={busy !== null}
                        onClick={() => void decide(pair, 'different')}
                      />
                      <DecisionButton
                        label={t('console.sources.doubtful.later')}
                        name={t('console.sources.doubtful.later-name', { record })}
                        quiet
                        disabled={busy !== null}
                        onClick={() => {
                          setLater((now) => [...now.filter((one) => one !== key), key]);
                        }}
                      />
                    </Group>,
                  ],
                };
              })}
            />
            {shown === null ? null : <PairMap pair={shown} city={city} />}
          </div>
        )}
      </section>
    </div>
  );
}

/** The start of a check from a row: the words in sight, the check it starts in its name. */
function StartButton({
  label,
  name,
  busy,
  disabled,
  onClick,
}: {
  readonly label: string;
  readonly name: string;
  readonly busy: boolean;
  readonly disabled: boolean;
  readonly onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="cs-btn is-quiet"
      aria-label={name}
      aria-busy={busy ? true : undefined}
      disabled={disabled}
      onClick={onClick}
    >
      {busy ? <i className="tt-spinner" /> : <PlaySign />}
      <span>{label}</span>
    </button>
  );
}

/** A decision on a pair, its name saying which pair. */
function DecisionButton({
  label,
  name,
  icon,
  quiet = false,
  busy = false,
  disabled,
  onClick,
}: {
  readonly label: string;
  readonly name: string;
  readonly icon?: 'merge';
  readonly quiet?: boolean;
  readonly busy?: boolean;
  readonly disabled: boolean;
  readonly onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={`cs-btn ${quiet ? 'is-quiet' : 'is-second'}`}
      aria-label={name}
      aria-busy={busy ? true : undefined}
      disabled={disabled}
      onClick={onClick}
    >
      {busy ? <i className="tt-spinner" /> : icon === undefined ? null : <MergeSign />}
      <span>{label}</span>
    </button>
  );
}

const PlaySign = () => <Icon name="play" size="small" />;
const MergeSign = () => <Icon name="merge" size="small" />;

/**
 * The two records of the chosen pair on the map of the city (the task of
 * S1.3-08: "two records on a map"): the Place as the base holds it, and the
 * record of the Source as a numbered mark; the frame holds both.
 */
function PairMap({ pair, city }: { readonly pair: DoubtfulPair; readonly city: CityListing }) {
  const translator = useTranslator();
  const { t, locale } = translator;
  const session = useSession();
  const map = useLoaded(`map ${city.cityId}`, (signal) =>
    city.versionId === null
      ? Promise.resolve(null)
      : session.ask(cityMapEndpoint, { params: { cityId: city.cityId } }, signal).catch(() => null),
  );
  const record = pair.record.location;
  const scene = useMemo(
    () => ({
      place: pair.place.location,
      marks:
        record === null
          ? []
          : [
              {
                id: `${pair.sourceId} ${pair.recordId}`,
                at: record,
                label: '2',
                is: 'warn' as const,
              },
            ],
    }),
    [pair, record],
  );
  return (
    <div className="cs-sources-map">
      <MapPane
        credit={map.loaded.kind === 'ready' ? (map.loaded.value?.attribution ?? '') : ''}
        legend={[
          { mark: 'chosen', label: t('console.sources.doubtful.legend.place') },
          { mark: 'place', label: t('console.sources.doubtful.legend.record') },
        ]}
        {...(record === null ? { note: t('console.sources.doubtful.no-position') } : {})}
      >
        <ConsoleMap
          key={`${pair.sourceId} ${pair.recordId} ${pair.place.placeId}`}
          label={`${t('console.sources.doubtful.map')}: ${recordName(t, pair)} · ${nameOf(pair.place.names, locale)}`}
          archiveUrl={map.loaded.kind === 'ready' ? (map.loaded.value?.archiveUrl ?? null) : null}
          language={locale}
          frame={record === null ? [pair.place.location] : [pair.place.location, record]}
          scene={scene}
        />
      </MapPane>
    </div>
  );
}
