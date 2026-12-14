import {
  type ConsoleHeldRun,
  consoleDiscardHeldRunEndpoint,
  consoleHeldRunEndpoint,
  consoleReleaseHeldRunEndpoint,
  type HeldRun,
  type SourceRunLine,
} from '@promenade/contracts';
import type { MessageKey } from '@promenade/i18n';
import { useEffect, useState } from 'react';

import { ApiFailure, failureText } from '../../api/ask.ts';
import { useLoaded } from '../../api/use-loaded.ts';
import { localName } from '../../frame/ConsoleFrame.tsx';
import { useTranslator } from '../../i18n/InterfaceLanguage.tsx';
import { useSession } from '../../session/session.tsx';
import { Button } from '../../ui/components/controls.tsx';
import { Confirm } from '../../ui/components/dialog.tsx';
import { Bars, Figures } from '../../ui/components/figures.tsx';
import { Block, Pane, Quiet } from '../../ui/components/layout.tsx';
import { Tag, type Tone } from '../../ui/components/marks.tsx';
import { Notice, Timeline } from '../../ui/components/records.tsx';
import { Skeleton } from '../../ui/components/tables.tsx';
import { checkName, checkWhat, numberText, ownZone, perMilleText } from './queue-words.ts';

const STATES: Readonly<
  Record<
    HeldRun['state'],
    {
      readonly key: MessageKey;
      readonly is: Tone;
      readonly icon: 'pause' | 'reload' | 'check' | 'close' | 'swap';
    }
  >
> = {
  held: { key: 'console.changes.held.tag', is: 'stop', icon: 'pause' },
  releasing: { key: 'console.changes.held.state.releasing', is: 'info', icon: 'reload' },
  released: { key: 'console.changes.held.state.released', is: 'ok', icon: 'check' },
  discarded: { key: 'console.changes.held.state.discarded', is: 'quiet', icon: 'close' },
  superseded: { key: 'console.changes.held.state.superseded', is: 'quiet', icon: 'swap' },
};

const OUTCOMES: Readonly<
  Record<SourceRunLine['outcome'], { readonly key: MessageKey; readonly is: Tone | 'now' }>
> = {
  passed: { key: 'console.changes.held.run.passed', is: 'ok' },
  held: { key: 'console.changes.held.run.held', is: 'stop' },
  failed: { key: 'console.changes.held.run.failed', is: 'warn' },
};

/**
 * A run held for a Curator (`console-changes--held`, D-04; ADR-0031,
 * point 12): nothing of it was applied and the administrators were alerted;
 * the limits it passed, what it would have done by sort, and why such runs
 * are held; the Curator releases it — its job applies it — or discards it.
 * Beside it, the runs of its Sources over the same ground.
 */
export function HeldRunDetail({
  heldRunId,
  onTitle,
  onDecided,
}: {
  readonly heldRunId: string;
  readonly onTitle: (title: string | null) => void;
  readonly onDecided: () => void;
}) {
  const translator = useTranslator();
  const { t, locale } = translator;
  const session = useSession();
  const { loaded, reload, put } = useLoaded<ConsoleHeldRun>(`held ${heldRunId}`, (signal) =>
    session.ask(consoleHeldRunEndpoint, { params: { heldRunId } }, signal),
  );
  const [asking, setAsking] = useState<'release' | 'discard' | null>(null);
  const [busy, setBusy] = useState<'release' | 'discard' | null>(null);
  const [said, setSaid] = useState<{ readonly is: 'ok' | 'stop'; readonly text: string } | null>(
    null,
  );
  const zone = ownZone();
  const answer = loaded.kind === 'ready' ? loaded.value : null;
  const title =
    answer === null
      ? null
      : t('console.changes.group.run', {
          check: checkName(t, answer.run.checkId),
          date: translator.date(Date.parse(answer.run.heldAt), zone, 'short'),
        });
  useEffect(() => {
    onTitle(title);
  }, [title, onTitle]);

  const decide = async (what: 'release' | 'discard') => {
    setAsking(null);
    setBusy(what);
    setSaid(null);
    try {
      const done = await session.ask(
        what === 'release' ? consoleReleaseHeldRunEndpoint : consoleDiscardHeldRunEndpoint,
        { params: { heldRunId }, body: {} },
      );
      if (answer !== null) put({ ...answer, run: done.run });
      setSaid({
        is: 'ok',
        text: t(
          what === 'release'
            ? 'console.changes.held.released-said'
            : 'console.changes.held.discarded-said',
        ),
      });
      onDecided();
    } catch (error) {
      setSaid({
        is: 'stop',
        text: failureText(
          translator,
          error instanceof ApiFailure ? error.code : 'server.unexpected',
        ),
      });
    } finally {
      setBusy(null);
    }
  };

  if (loaded.kind === 'loading') {
    return (
      <>
        <div className="cs-queue-wait" role="status" aria-label={t('console.changes.held.loading')}>
          <Skeleton rows={9} />
        </div>
        <div className="cs-queue-wait" aria-hidden="true">
          <Skeleton rows={6} />
        </div>
      </>
    );
  }
  if (loaded.kind === 'failed' || answer === null || title === null) {
    return (
      <div className="cs-queue-wide">
        <Notice
          is="stop"
          lead={t('console.changes.held.failed')}
          rest={failureText(
            translator,
            loaded.kind === 'failed' ? loaded.code : 'server.unexpected',
          )}
          tools={<Button label={t('console.try-again')} icon="reload" onClick={reload} />}
        />
      </div>
    );
  }

  const { run, history } = answer;
  const state = STATES[run.state];
  const would = run.would;
  const bars: readonly {
    readonly key: MessageKey;
    readonly value: number;
    readonly over?: boolean;
  }[] = [
    { key: 'console.changes.held.bar.closures', value: would.closures, over: run.over.closures },
    { key: 'console.changes.held.bar.kinds', value: would.kinds },
    { key: 'console.changes.held.bar.moves', value: would.moves },
    { key: 'console.changes.held.bar.hours', value: would.hours },
    { key: 'console.changes.held.bar.names', value: would.names },
    { key: 'console.changes.held.bar.other', value: would.other },
    ...(would.created > 0
      ? [{ key: 'console.changes.held.bar.created' as const, value: would.created }]
      : []),
  ];
  const most = Math.max(1, ...bars.map((bar) => bar.value));
  const held = run.state === 'held';

  return (
    <>
      <Pane
        title={title}
        note={checkWhat(t, run.checkId)}
        tools={<Tag label={t(state.key)} is={state.is} icon={state.icon} />}
        {...(held
          ? {
              foot: (
                <>
                  <Button
                    label={t('console.changes.held.discard')}
                    kind="danger"
                    busy={busy === 'discard'}
                    disabled={busy !== null}
                    onClick={() => {
                      setAsking('discard');
                    }}
                  />
                  <span className="cs-foot-gap" />
                  <Button
                    label={t('console.changes.held.release')}
                    kind="main"
                    icon="check"
                    busy={busy === 'release'}
                    disabled={busy !== null}
                    onClick={() => {
                      setAsking('release');
                    }}
                  />
                </>
              ),
            }
          : {})}
      >
        {said === null ? null : <Notice is={said.is} lead={said.text} />}
        {held ? (
          <Notice
            is="stop"
            lead={t('console.changes.held.nothing-lead')}
            rest={t('console.changes.held.nothing-rest')}
          />
        ) : run.state === 'releasing' ? (
          <Notice
            is="info"
            icon="reload"
            lead={t('console.changes.held.releasing-lead')}
            rest={t('console.changes.held.releasing-rest')}
          />
        ) : (
          <Notice
            is="quiet"
            icon="check"
            lead={t('console.changes.held.closed-lead')}
            rest={t('console.changes.held.closed-rest', {
              state: t(state.key),
              date:
                run.decidedAt === null
                  ? ''
                  : translator.date(Date.parse(run.decidedAt), zone, 'short'),
            })}
          />
        )}
        <Block>
          <Figures
            items={[
              {
                label: t('console.changes.held.figure.closures'),
                value: numberText(locale, run.closures.would),
                note: t('console.changes.held.limit', {
                  limit: numberText(locale, run.closures.limit),
                }),
                ...(run.over.closures ? { is: 'stop' as const } : {}),
              },
              ...(run.area === null
                ? []
                : [
                    {
                      label: t('console.changes.held.figure.share'),
                      value: perMilleText(locale, run.area.perMille),
                      note: t('console.changes.held.limit', {
                        limit: perMilleText(locale, run.area.limitPerMille),
                      }),
                      ...(run.over.share ? { is: 'stop' as const } : {}),
                    },
                  ]),
            ]}
          />
          {run.area === null ? null : (
            <p className="cs-queue-run cs-queue-area">
              {t('console.changes.held.area', {
                area: localName(run.area.names, locale),
                changed: numberText(locale, run.area.changed),
                places: numberText(locale, run.area.places),
              })}
            </p>
          )}
        </Block>
        <Block title={t('console.changes.held.what')}>
          <Bars
            name={t('console.changes.held.what')}
            items={bars.map((bar) => ({
              label: t(bar.key),
              value: numberText(locale, bar.value),
              share: bar.value / most,
              ...(bar.over === true ? { is: 'stop' as const } : {}),
            }))}
          />
        </Block>
        <Notice
          is="info"
          lead={t('console.changes.held.mass-lead')}
          rest={t('console.changes.held.mass-rest')}
        />
      </Pane>
      <Pane
        quiet
        title={t('console.changes.held.runs', { check: checkName(t, run.checkId) })}
        note={t('console.changes.held.runs-note')}
      >
        {history.length === 0 ? (
          <Quiet>{t('console.changes.held.runs-none')}</Quiet>
        ) : (
          <Timeline
            entries={history.map((line, index) => {
              const outcome = OUTCOMES[line.outcome];
              return {
                at: translator.date(Date.parse(line.at), zone, 'short'),
                dateTime: line.at,
                title: t(outcome.key),
                by: checkName(t, run.checkId),
                note:
                  line.read === null
                    ? t('console.changes.held.run.failed-line')
                    : t('console.changes.held.run.line', {
                        read: numberText(locale, line.read),
                        proposed: numberText(locale, line.proposed),
                        applied: numberText(locale, line.applied),
                      }),
                is: index === 0 ? ('now' as const) : outcome.is === 'now' ? 'now' : outcome.is,
              };
            })}
          />
        )}
      </Pane>
      <Confirm
        open={asking !== null}
        icon={asking === 'discard' ? 'close' : 'check'}
        title={t(
          asking === 'discard'
            ? 'console.changes.held.discard-q'
            : 'console.changes.held.release-q',
        )}
        text={t(
          asking === 'discard'
            ? 'console.changes.held.discard-text'
            : 'console.changes.held.release-text',
        )}
        yes={t(
          asking === 'discard' ? 'console.changes.held.discard' : 'console.changes.held.release',
        )}
        no={t('console.cancel')}
        danger={asking === 'discard'}
        close={t('console.cancel')}
        onYes={() => {
          if (asking !== null) void decide(asking);
        }}
        onNo={() => {
          setAsking(null);
        }}
      />
    </>
  );
}
