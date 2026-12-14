import {
  type CheckFinding,
  checkIntervalPresets,
  type CheckRun,
  type ConsoleCheckRuns,
  type ConsoleFreshnessCheck,
  type ConsoleFreshnessChecks,
  consoleChangeCheckEndpoint,
  consoleCheckRunsEndpoint,
  consoleStartCheckEndpoint,
} from '@promenade/contracts';
import type { MessageKey } from '@promenade/i18n';
import { useState } from 'react';

import { ApiFailure, failureText } from '../../api/ask.ts';
import { useLoaded } from '../../api/use-loaded.ts';
import { useTranslator } from '../../i18n/InterfaceLanguage.tsx';
import { useRouting } from '../../routing/router.tsx';
import { useSession } from '../../session/session.tsx';
import { Button, Select, Switch } from '../../ui/components/controls.tsx';
import { Pane, Quiet } from '../../ui/components/layout.tsx';
import { KindTile, Tag, type Tone } from '../../ui/components/marks.tsx';
import { Notice } from '../../ui/components/records.tsx';
import { NameCell, Num, Skeleton, Table } from '../../ui/components/tables.tsx';
import {
  checkName,
  checkSign,
  checkWhat,
  numberText,
  ownZone,
  perMilleText,
} from '../proposed-changes/queue-words.ts';

type Said = { readonly is: 'ok' | 'stop'; readonly text: string } | null;

const OUTCOMES: Readonly<
  Record<CheckRun['outcome'], { readonly key: MessageKey; readonly is: Tone }>
> = {
  succeeded: { key: 'console.sources.runs.succeeded', is: 'ok' },
  held: { key: 'console.sources.runs.held', is: 'stop' },
  failed: { key: 'console.sources.runs.failed', is: 'stop' },
};

/** How often a check runs, in words: a day, a week, a month, a quarter, or every so many days. */
function oftenText(t: ReturnType<typeof useTranslator>['t'], everyDays: number): string {
  switch (everyDays) {
    case 1:
      return t('console.sources.every.1');
    case 7:
      return t('console.sources.every.7');
    case 30:
      return t('console.sources.every.30');
    case 91:
      return t('console.sources.every.91');
    default:
      return t('console.sources.every.other', { count: everyDays });
  }
}

/** What a check found, in words; its last run failing is said first. */
function foundText(
  translator: ReturnType<typeof useTranslator>,
  check: ConsoleFreshnessCheck,
): { readonly text: string; readonly quiet: boolean } {
  const { t, locale } = translator;
  const found: CheckFinding = check.found;
  if (check.enabled && check.lastOutcome === 'failed')
    return { text: t('console.sources.found.failed'), quiet: false };
  switch (found.kind) {
    case 'not-run':
      return { text: t('console.sources.found.not-run'), quiet: true };
    case 'off':
      return { text: t('console.sources.found.off'), quiet: true };
    case 'changes':
      return { text: t('console.sources.found.changes', { count: found.count }), quiet: false };
    case 'nothing-new':
      return { text: t('console.sources.found.nothing-new'), quiet: true };
    case 'answering':
      return {
        text: t('console.sources.found.answering', { share: perMilleText(locale, found.perMille) }),
        quiet: false,
      };
  }
}

/**
 * The Freshness Checks (`console-sources--checks`, D-04; ADR-0031, point 15):
 * each row what it reads, how often — a choice of a day, a week, a month, a
 * quarter —, its last and next run, what it found, its cost, a switch and a
 * start by hand; under the table, the ledger of the chosen check's runs. The
 * freshness by kind of Place the drawing shows beside the ledger belongs to
 * S1.4-09; until then the ledger takes the room.
 */
export function ChecksTab({
  checks,
  onChanged,
}: {
  readonly checks: ConsoleFreshnessChecks;
  readonly onChanged: () => void;
}) {
  const translator = useTranslator();
  const { t } = translator;
  const session = useSession();
  const { location, go } = useRouting();
  const zone = ownZone();
  const [said, setSaid] = useState<Said>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const asked = location.query.get('check');
  const chosen = checks.checks.find((check) => check.checkId === asked) ?? checks.checks[0] ?? null;
  const day = (instant: string) => translator.date(Date.parse(instant), zone, 'short');

  const failure = (error: unknown) =>
    failureText(translator, error instanceof ApiFailure ? error.code : 'server.unexpected');

  const change = async (
    check: ConsoleFreshnessCheck,
    body: { readonly enabled?: boolean; readonly everyDays?: number },
  ) => {
    setBusy(`change ${check.checkId}`);
    setSaid(null);
    try {
      await session.ask(consoleChangeCheckEndpoint, { params: { checkId: check.checkId }, body });
      setSaid({
        is: 'ok',
        text: t('console.sources.checks.saved', { check: checkName(t, check.checkId) }),
      });
      onChanged();
    } catch (error) {
      setSaid({ is: 'stop', text: failure(error) });
    } finally {
      setBusy(null);
    }
  };

  const start = async (check: ConsoleFreshnessCheck) => {
    const name = checkName(t, check.checkId);
    setBusy(`start ${check.checkId}`);
    setSaid(null);
    try {
      const answer = await session.ask(consoleStartCheckEndpoint, {
        params: { checkId: check.checkId },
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
      onChanged();
    } catch (error) {
      setSaid({ is: 'stop', text: failure(error) });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="cs-sources-checks">
      {said === null ? null : (
        <div className="cs-queue-said">
          <Notice is={said.is} lead={said.text} />
        </div>
      )}
      <Table
        name={t('console.sources.checks.table')}
        columns={[
          { label: t('console.sources.checks.column.check') },
          { label: t('console.sources.checks.column.often'), width: '156px' },
          { label: t('console.sources.checks.column.last'), width: '112px' },
          { label: t('console.sources.checks.column.next'), width: '104px' },
          { label: t('console.sources.checks.column.found'), width: '176px' },
          { label: t('console.sources.checks.column.cost'), width: '92px' },
          { label: t('console.sources.checks.column.on'), width: '84px' },
          { label: '', say: t('console.sources.checks.column.start'), width: '120px' },
        ]}
        rows={checks.checks.map((check) => {
          const name = checkName(t, check.checkId);
          const found = foundText(translator, check);
          const presets: readonly number[] = checkIntervalPresets;
          const options = [
            ...presets.map((days) => ({ value: String(days), label: oftenText(t, days) })),
            ...(presets.includes(check.everyDays)
              ? []
              : [{ value: String(check.everyDays), label: oftenText(t, check.everyDays) }]),
          ];
          return {
            key: check.checkId,
            ...(chosen?.checkId === check.checkId ? { is: 'chosen' as const } : {}),
            cells: [
              <NameCell
                key="name"
                lead={<KindTile kind={checkSign(check.checkId)} />}
                name={name}
                note={checkWhat(t, check.checkId)}
                onOpen={() => {
                  go(`/sources/freshness?check=${encodeURIComponent(check.checkId)}`, {
                    replace: true,
                  });
                }}
              />,
              <Select
                key="often"
                name={t('console.sources.often-name', { check: name })}
                value={String(check.everyDays)}
                options={options}
                onChange={(value) => {
                  void change(check, { everyDays: Number(value) });
                }}
              />,
              check.lastRunAt === null ? (
                <Quiet key="last">{t('console.sources.found.not-run')}</Quiet>
              ) : (
                day(check.lastRunAt)
              ),
              check.enabled ? day(check.nextRunAt) : <Quiet key="next">—</Quiet>,
              found.quiet ? (
                <Quiet key="found">{found.text}</Quiet>
              ) : check.enabled && check.lastOutcome === 'failed' ? (
                <Tag key="found" label={found.text} is="stop" />
              ) : (
                found.text
              ),
              <Quiet key="cost">{t('console.sources.free')}</Quiet>,
              <Switch
                key="on"
                name={t('console.sources.switch-name', { check: name })}
                on={check.enabled}
                {...(busy === null
                  ? {
                      onToggle: (on: boolean) => {
                        void change(check, { enabled: on });
                      },
                    }
                  : {})}
              />,
              <Button
                key="start"
                label={t('console.sources.start')}
                icon="play"
                kind="quiet"
                busy={busy === `start ${check.checkId}`}
                disabled={busy !== null}
                onClick={() => void start(check)}
              />,
            ],
          };
        })}
      />
      {chosen === null ? null : <Runs key={chosen.checkId} checkId={chosen.checkId} />}
    </div>
  );
}

/** The ledger of a check's runs: when, what it read, proposed and applied, and how it ended. */
function Runs({ checkId }: { readonly checkId: string }) {
  const translator = useTranslator();
  const { t, locale } = translator;
  const session = useSession();
  const zone = ownZone();
  const { loaded, reload } = useLoaded<ConsoleCheckRuns>(`runs ${checkId}`, (signal) =>
    session.ask(consoleCheckRunsEndpoint, { params: { checkId } }, signal),
  );
  const name = checkName(t, checkId);
  return (
    <Pane
      flush
      title={t('console.sources.runs', { check: name })}
      note={t('console.sources.runs.note')}
    >
      {loaded.kind === 'loading' ? (
        <div
          className="cs-list-loading"
          role="status"
          aria-label={t('console.sources.runs.loading')}
        >
          <Skeleton rows={4} />
        </div>
      ) : loaded.kind === 'failed' ? (
        <div className="cs-queue-said">
          <Notice
            is="stop"
            lead={t('console.sources.runs.failed-load')}
            rest={failureText(translator, loaded.code)}
            tools={<Button label={t('console.try-again')} icon="reload" onClick={reload} />}
          />
        </div>
      ) : loaded.value.runs.length === 0 ? (
        <p className="cs-sources-none">
          <Quiet>{t('console.sources.runs.empty')}</Quiet>
        </p>
      ) : (
        <Table
          name={`${t('console.sources.runs.table')}: ${name}`}
          columns={[
            { label: t('console.sources.runs.column.when') },
            { label: t('console.sources.runs.column.read'), end: true, width: '144px' },
            { label: t('console.sources.runs.column.proposed'), end: true, width: '144px' },
            { label: t('console.sources.runs.column.applied'), end: true, width: '144px' },
            { label: t('console.sources.runs.column.outcome'), width: '160px' },
          ]}
          rows={loaded.value.runs.map((run) => {
            const outcome = OUTCOMES[run.outcome];
            return {
              key: run.runId,
              ...(run.outcome === 'succeeded' ? {} : { is: 'stop' as const }),
              cells: [
                translator.date(Date.parse(run.at), zone, 'short'),
                run.read === null ? (
                  <Quiet key="read">—</Quiet>
                ) : (
                  <Num key="read" value={numberText(locale, run.read)} />
                ),
                <Num key="proposed" value={numberText(locale, run.proposed)} />,
                run.applied === 0 ? (
                  <Quiet key="applied">{t('console.sources.runs.none')}</Quiet>
                ) : (
                  <Num key="applied" value={numberText(locale, run.applied)} />
                ),
                <Tag
                  key="outcome"
                  label={t(outcome.key)}
                  is={outcome.is}
                  {...(run.outcome === 'held' ? { icon: 'pause' as const } : {})}
                />,
              ],
            };
          })}
        />
      )}
    </Pane>
  );
}
