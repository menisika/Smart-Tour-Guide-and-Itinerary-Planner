import {
  attributeChangeOf,
  type ChangeRecord,
  type ConsoleHistory,
  consoleHistoryEndpoint,
  consoleUndoEndpoint,
} from '@promenade/contracts';
import type { MessageKey } from '@promenade/i18n';
import { useState } from 'react';

import { ApiFailure, failureText } from '../../api/ask.ts';
import { useLoaded } from '../../api/use-loaded.ts';
import { useTranslator } from '../../i18n/InterfaceLanguage.tsx';
import { useSession } from '../../session/session.tsx';
import { Button } from '../../ui/components/controls.tsx';
import { Pane, Quiet } from '../../ui/components/layout.tsx';
import { Diff, Notice, Timeline } from '../../ui/components/records.tsx';
import { Skeleton } from '../../ui/components/tables.tsx';
import { attributeName, nameOf, valueText } from '../places/words.ts';
import { originWord, ownZone } from './queue-words.ts';

const STATE_KEYS: Readonly<Record<ChangeRecord['state'], MessageKey>> = {
  proposed: 'console.changes.state.proposed',
  applied: 'console.history.applied',
  accepted: 'console.history.accepted',
  rejected: 'console.history.rejected',
  superseded: 'console.history.superseded',
};

/**
 * The history of the chosen change's Place, beside it (`console-changes`,
 * D-04): its records, the latest first and the chosen one marked, each with
 * who said it, the value before and after, and its undo where it is allowed.
 * Records are only ever added.
 */
export function PlaceHistoryPane({
  placeId,
  chosen,
  me,
  onChanged,
}: {
  readonly placeId: string;
  /** The record the page shows: it is marked in the history. */
  readonly chosen: string;
  readonly me: string | null;
  readonly onChanged: () => void;
}) {
  const translator = useTranslator();
  const { t, locale } = translator;
  const session = useSession();
  const { loaded, reload } = useLoaded<ConsoleHistory>(`queue-history ${placeId}`, (signal) =>
    session.ask(consoleHistoryEndpoint, { params: { placeId } }, signal),
  );
  const [undoing, setUndoing] = useState<string | null>(null);
  const [said, setSaid] = useState<{ readonly is: 'ok' | 'stop'; readonly text: string } | null>(
    null,
  );
  const zone = ownZone();

  const undo = async (recordId: string) => {
    setUndoing(recordId);
    setSaid(null);
    try {
      await session.ask(consoleUndoEndpoint, { params: { recordId }, body: {} });
      setSaid({ is: 'ok', text: t('console.changes.undone') });
      reload();
      onChanged();
    } catch (error) {
      setSaid({
        is: 'stop',
        text: failureText(
          translator,
          error instanceof ApiFailure ? error.code : 'server.unexpected',
        ),
      });
    } finally {
      setUndoing(null);
    }
  };

  const titleOf = (record: ChangeRecord, named: (id: string) => string): string => {
    const subject = record.subject;
    switch (subject.kind) {
      case 'created':
        return t(subject.adopted ? 'console.history.adopted' : 'console.history.created');
      case 'merged':
        return record.placeId === placeId
          ? t('console.history.merged-into', { name: named(subject.into) })
          : t('console.history.merged-in', { name: named(record.placeId) });
      case 'split':
        return record.placeId === placeId
          ? t('console.history.split-off', { name: named(subject.off) })
          : t('console.history.split-from', { name: named(record.placeId) });
      case 'confirmed':
        return `${t('console.history.confirmed')} · ${attributeName(translator, subject.attribute)}`;
      default: {
        const change = attributeChangeOf(subject);
        const what = change === null ? '' : ` · ${attributeName(translator, change.attribute)}`;
        if (record.undoes !== null) return `${t('console.history.undo')}${what}`;
        if (record.origin.kind === 'curator' && record.state === 'accepted')
          return `${t('console.history.edit')}${what}`;
        return `${t(STATE_KEYS[record.state])}${what}`;
      }
    }
  };

  return (
    <Pane quiet title={t('console.history.title')} note={t('console.history.note')}>
      {said === null ? null : <Notice is={said.is} lead={said.text} />}
      {loaded.kind === 'loading' ? (
        <div role="status" aria-label={t('console.history.loading')}>
          <Skeleton rows={6} />
        </div>
      ) : loaded.kind === 'failed' ? (
        <Notice
          is="stop"
          lead={t('console.history.failed')}
          rest={failureText(translator, loaded.code)}
          tools={<Button label={t('console.try-again')} icon="reload" onClick={reload} />}
        />
      ) : loaded.value.entries.length === 0 ? (
        <Quiet>{t('console.history.empty')}</Quiet>
      ) : (
        (() => {
          const history = loaded.value;
          const names = new Map(
            history.places.map((one) => [one.placeId, nameOf(one.names, locale)]),
          );
          const named = (id: string) => names.get(id) ?? '';
          return (
            <Timeline
              entries={[...history.entries].reverse().map((entry) => {
                const { record, undo: undoable } = entry;
                const change = attributeChangeOf(record.subject);
                const by =
                  record.origin.kind === 'curator' &&
                  record.origin.curatorId !== null &&
                  record.origin.curatorId === me
                    ? t('console.from.you')
                    : originWord(t, record);
                return {
                  at: translator.date(Date.parse(record.createdAt), zone, 'short'),
                  dateTime: record.createdAt,
                  title: titleOf(record, named),
                  by,
                  ...(record.recordId === chosen ? { is: 'now' as const } : {}),
                  ...(change === null
                    ? {}
                    : {
                        body: (
                          <Diff
                            old={valueText(translator, change.attribute, change.from)}
                            next={valueText(translator, change.attribute, change.to)}
                            say={{
                              old: t('console.history.before'),
                              next: t('console.history.after'),
                            }}
                          />
                        ),
                      }),
                  ...(undoable.allowed && record.recordId !== chosen
                    ? {
                        tools: (
                          <Button
                            label={t(
                              record.undoes === null
                                ? 'console.history.undo-action'
                                : 'console.history.redo-action',
                            )}
                            icon="undo"
                            busy={undoing === record.recordId}
                            onClick={() => void undo(record.recordId)}
                          />
                        ),
                      }
                    : {}),
                };
              })}
            />
          );
        })()
      )}
    </Pane>
  );
}
