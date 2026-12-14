import {
  attributeChangeOf,
  type ChangeRecord,
  type ConsoleHistory,
  consoleHistoryEndpoint,
  type ConsolePlace,
  consoleUndoEndpoint,
} from '@promenade/contracts';
import type { MessageKey } from '@promenade/i18n';
import { useState } from 'react';

import { ApiFailure, failureText } from '../../api/ask.ts';
import { useLoaded } from '../../api/use-loaded.ts';
import { useTranslator } from '../../i18n/InterfaceLanguage.tsx';
import { useSession } from '../../session/session.tsx';
import { Button } from '../../ui/components/controls.tsx';
import { Block, Quiet } from '../../ui/components/layout.tsx';
import { Diff, Notice, Timeline } from '../../ui/components/records.tsx';
import { Skeleton } from '../../ui/components/tables.tsx';
import { attributeName, nameOf, valueText, whoSaid } from './words.ts';

const STATE_KEYS: Readonly<Record<ChangeRecord['state'], MessageKey>> = {
  proposed: 'console.history.proposed',
  applied: 'console.history.applied',
  accepted: 'console.history.accepted',
  rejected: 'console.history.rejected',
  superseded: 'console.history.superseded',
};

/**
 * The history of a Place (`console-changes--history`, D-04; `PLC-12`,
 * `CUR-12`): its change records, the latest first, each with who or what
 * said it, the value before and after, and its undo where it is allowed —
 * or why not where it is refused.
 */
export function HistoryTab({
  place,
  me,
  onChanged,
}: {
  readonly place: ConsolePlace;
  readonly me: string | null;
  /** A record was written: the Place changed. */
  readonly onChanged: () => void;
}) {
  const translator = useTranslator();
  const { t, locale } = translator;
  const session = useSession();
  const { loaded, reload } = useLoaded<ConsoleHistory>(
    `history ${place.placeId} ${JSON.stringify(place.attributes['hidden'])}`,
    (signal) => session.ask(consoleHistoryEndpoint, { params: { placeId: place.placeId } }, signal),
  );
  const [undoing, setUndoing] = useState<string | null>(null);
  const [said, setSaid] = useState<{ readonly is: 'ok' | 'stop'; readonly text: string } | null>(
    null,
  );
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;

  const undo = async (recordId: string) => {
    setUndoing(recordId);
    setSaid(null);
    try {
      await session.ask(consoleUndoEndpoint, { params: { recordId }, body: {} });
      setSaid({ is: 'ok', text: t('console.history.undone') });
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

  if (loaded.kind === 'loading') {
    return (
      <div role="status" aria-label={t('console.history.loading')}>
        <Skeleton rows={6} />
      </div>
    );
  }
  if (loaded.kind === 'failed') {
    return (
      <Notice
        is="stop"
        lead={t('console.history.failed')}
        rest={failureText(translator, loaded.code)}
        tools={<Button label={t('console.try-again')} icon="reload" onClick={reload} />}
      />
    );
  }

  const history = loaded.value;
  const named = new Map(history.places.map((one) => [one.placeId, nameOf(one.names, locale)]));
  const nameOfId = (placeId: string) => named.get(placeId) ?? '';

  const titleOf = (record: ChangeRecord): string => {
    const subject = record.subject;
    switch (subject.kind) {
      case 'created':
        return t(subject.adopted ? 'console.history.adopted' : 'console.history.created');
      case 'merged':
        return record.placeId === place.placeId
          ? t('console.history.merged-into', { name: nameOfId(subject.into) })
          : t('console.history.merged-in', { name: nameOfId(record.placeId) });
      case 'split':
        return record.placeId === place.placeId
          ? t('console.history.split-off', { name: nameOfId(subject.off) })
          : t('console.history.split-from', { name: nameOfId(record.placeId) });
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

  const entries = [...history.entries].reverse();
  return (
    <Block title={t('console.history.title')} note={t('console.history.note')}>
      {said === null ? null : <Notice is={said.is} lead={said.text} />}
      {entries.length === 0 ? (
        <Quiet>{t('console.history.empty')}</Quiet>
      ) : (
        <Timeline
          entries={entries.map((entry, index) => {
            const { record, undo: undoable } = entry;
            const change = attributeChangeOf(record.subject);
            const evidence = record.evidence;
            const by = whoSaid(
              t,
              record.origin,
              evidence.kind === 'source' ? evidence.recordId : null,
              me,
            );
            const source =
              evidence.kind === 'source'
                ? [by, evidence.recordId, entry.licence].filter((part) => part !== null).join(' · ')
                : by;
            return {
              at: translator.date(Date.parse(record.createdAt), zone, 'short'),
              dateTime: record.createdAt,
              title: titleOf(record),
              by: source,
              ...(index === 0 ? { is: 'now' as const } : {}),
              ...(change === null
                ? {}
                : {
                    body: (
                      <Diff
                        old={valueText(translator, change.attribute, change.from)}
                        next={valueText(translator, change.attribute, change.to)}
                        say={{ old: t('console.history.before'), next: t('console.history.after') }}
                      />
                    ),
                  }),
              ...(undoable.allowed
                ? {
                    tools: (
                      <Button
                        // Undoing an undo gives the edit back: the key says so.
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
                : undoable.reason === 'not-a-change'
                  ? {}
                  : {
                      note: `${t('console.history.undo-refused-lead')} ${
                        undoable.reason === 'changed-since' && undoable.later !== null
                          ? t('console.history.undo-changed-since', {
                              date: translator.date(Date.parse(undoable.later.at), zone, 'short'),
                            })
                          : t('console.history.undo-not-applied')
                      }`,
                    }),
            };
          })}
        />
      )}
    </Block>
  );
}
