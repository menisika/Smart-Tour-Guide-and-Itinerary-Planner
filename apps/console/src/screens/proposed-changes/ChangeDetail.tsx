import {
  type AppliedChange,
  attributeChangeOf,
  type AttributeValue,
  type ChangeRecord,
  type ConsoleChange,
  type ConsoleChanges,
  consoleAcceptChangeEndpoint,
  consoleChangeEndpoint,
  consoleEditAcceptChangeEndpoint,
  consoleRejectChangeEndpoint,
  consoleUndoEndpoint,
  placeStatuses,
} from '@promenade/contracts';
import { type ReactNode, useEffect, useState } from 'react';

import { ApiFailure, failureText } from '../../api/ask.ts';
import { useLoaded } from '../../api/use-loaded.ts';
import { useTranslator } from '../../i18n/InterfaceLanguage.tsx';
import { addressOfPage, useRouting } from '../../routing/router.tsx';
import { useSession } from '../../session/session.tsx';
import { Button, Input, Select } from '../../ui/components/controls.tsx';
import { Details, type Pair } from '../../ui/components/forms.tsx';
import { Block, Pane, Text } from '../../ui/components/layout.tsx';
import { Tag } from '../../ui/components/marks.tsx';
import { Diff, Notice } from '../../ui/components/records.tsx';
import { Skeleton } from '../../ui/components/tables.tsx';
import {
  attributeName,
  dayText,
  kindName,
  nameOf,
  STATUS_KEYS,
  valueText,
} from '../places/words.ts';
import { PlaceHistoryPane } from './PlaceHistoryPane.tsx';
import {
  APPLIED_RULE_KEYS,
  originWord,
  ownZone,
  ruleKey,
  STATE_TAGS,
  WHY_KEYS,
} from './queue-words.ts';

type Said = { readonly is: 'ok' | 'stop'; readonly text: string } | null;

/** The attributes the Curator can give a value of their own for here; any other is corrected on the Place's page. */
type Editor = 'status' | 'hours' | 'name' | 'kind';

function editorOf(attribute: string): Editor | null {
  if (attribute === 'status') return 'status';
  if (attribute === 'openingHours') return 'hours';
  if (attribute === 'kindId') return 'kind';
  if (attribute.startsWith('name:')) return 'name';
  return null;
}

/** What a field of the editor holds at the start: the value proposed, as words a person edits. */
function draftOf(attribute: string, value: AttributeValue): string {
  if (value === null) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'object' && !Array.isArray(value)) {
    if (attribute === 'openingHours' && typeof value['openingHours'] === 'string')
      return value['openingHours'];
    if (attribute.startsWith('name:') && typeof value['name'] === 'string') return value['name'];
  }
  return '';
}

/**
 * The value the Curator gives, as the attribute holds it: hours as the map
 * writes them, known; a name marked as the Curator's, local or not as the
 * proposal was; a status and a kind by their identifiers.
 */
function valueOf(attribute: string, draft: string, proposed: AttributeValue): AttributeValue {
  const text = draft.trim();
  if (attribute === 'openingHours') return { openingHours: text, hoursConfidence: 'known' };
  if (attribute.startsWith('name:')) {
    const local =
      typeof proposed === 'object' &&
      proposed !== null &&
      !Array.isArray(proposed) &&
      proposed['local'] === true;
    return { name: text, origin: 'curator', local };
  }
  return text;
}

/**
 * A change of the queue in detail (`console-changes--usual`, `--refused`):
 * what was and what is proposed, the evidence beside the current value, the
 * rule it came by and why it waits; the other origins that propose something
 * else for the same attribute, side by side; and the Curator's answers — or,
 * once it is decided, whether it can be undone. Beside it, the history of
 * its Place.
 */
export function ChangeDetail({
  recordId,
  kinds,
  applied,
  me,
  onTitle,
  onDecided,
  onOpen,
}: {
  readonly recordId: string;
  readonly kinds: ConsoleChanges['kinds'];
  /** Why it was applied without a person, when the list says. */
  readonly applied: AppliedChange | null;
  readonly me: string | null;
  readonly onTitle: (title: string | null) => void;
  readonly onDecided: () => void;
  /** Opens another change of the queue. */
  readonly onOpen: (recordId: string) => void;
}) {
  const translator = useTranslator();
  const { t, locale } = translator;
  const session = useSession();
  const { go } = useRouting();
  const { loaded, reload } = useLoaded<ConsoleChange>(`change ${recordId}`, (signal) =>
    session.ask(consoleChangeEndpoint, { params: { recordId } }, signal),
  );
  const [busy, setBusy] = useState<'accept' | 'reject' | 'edit' | 'undo' | null>(null);
  const [said, setSaid] = useState<Said>(null);
  const [editing, setEditing] = useState<string | null>(null);
  /** How many answers were given here: the history beside is read again after each. */
  const [answered, setAnswered] = useState(0);
  const answer = loaded.kind === 'ready' ? loaded.value : null;
  const placeName = answer === null ? null : nameOf(answer.place.names, locale);

  useEffect(() => {
    onTitle(placeName);
  }, [placeName, onTitle]);

  const act = async (
    what: 'accept' | 'reject' | 'edit' | 'undo',
    work: () => Promise<unknown>,
    done: string,
  ) => {
    setBusy(what);
    setSaid(null);
    try {
      await work();
      setSaid({ is: 'ok', text: done });
      setEditing(null);
      setAnswered((now) => now + 1);
      reload();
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
        <div
          className="cs-queue-wait"
          role="status"
          aria-label={t('console.changes.detail-loading')}
        >
          <Skeleton rows={9} />
        </div>
        <div className="cs-queue-wait" aria-hidden="true">
          <Skeleton rows={6} />
        </div>
      </>
    );
  }
  if (loaded.kind === 'failed' || answer === null) {
    return (
      <div className="cs-queue-wide">
        <Notice
          is="stop"
          lead={t('console.changes.detail-failed')}
          rest={failureText(
            translator,
            loaded.kind === 'failed' ? loaded.code : 'server.unexpected',
          )}
          tools={<Button label={t('console.try-again')} icon="reload" onClick={reload} />}
        />
      </div>
    );
  }

  const { change, place, others, undo } = answer;
  const { record } = change;
  const zone = ownZone();
  const moved = attributeChangeOf(record.subject);
  const attribute =
    moved?.attribute ?? (record.subject.kind === 'confirmed' ? record.subject.attribute : null);
  const proposed = record.state === 'proposed';
  const state = STATE_TAGS[record.state];
  const editor = proposed && attribute !== null ? editorOf(attribute) : null;
  const source = originWord(t, record);
  const sourceRecord = record.evidence.kind === 'source' ? record.evidence.recordId : null;

  const editField = (): ReactNode => {
    if (editing === null || attribute === null || editor === null) return null;
    const name = attributeName(translator, attribute);
    switch (editor) {
      case 'status':
        return (
          <Select
            name={name}
            value={editing}
            options={placeStatuses.map((status) => ({
              value: status,
              label: t(STATUS_KEYS[status]),
            }))}
            onChange={setEditing}
          />
        );
      case 'kind':
        return (
          <Select
            name={name}
            value={editing}
            options={kinds.map((kind) => ({ value: kind.kindId, label: kindName(t, kind.kindId) }))}
            onChange={setEditing}
          />
        );
      case 'hours':
      case 'name':
        return (
          <Input
            name={name}
            value={editing}
            hint={t(
              editor === 'hours'
                ? 'console.changes.edit.hours-hint'
                : 'console.changes.edit.name-hint',
            )}
            onChange={setEditing}
            is="active"
          />
        );
    }
  };

  const foot: ReactNode = proposed ? (
    editing === null ? (
      <>
        <Button
          label={t('console.changes.reject')}
          kind="danger"
          busy={busy === 'reject'}
          disabled={busy !== null}
          onClick={() =>
            void act(
              'reject',
              () => session.ask(consoleRejectChangeEndpoint, { params: { recordId }, body: {} }),
              t('console.changes.rejected-said'),
            )
          }
        />
        <span className="cs-foot-gap" />
        {editor === null ? null : (
          <Button
            label={t('console.changes.edit-accept')}
            icon="edit"
            disabled={busy !== null}
            onClick={() => {
              setSaid(null);
              setEditing(draftOf(attribute ?? '', moved?.to ?? null));
            }}
          />
        )}
        <Button
          label={t('console.changes.accept')}
          kind="main"
          icon="check"
          busy={busy === 'accept'}
          disabled={busy !== null}
          onClick={() =>
            void act(
              'accept',
              () => session.ask(consoleAcceptChangeEndpoint, { params: { recordId }, body: {} }),
              t('console.changes.accepted-said'),
            )
          }
        />
      </>
    ) : (
      <>
        <Button
          label={t('console.cancel')}
          kind="quiet"
          disabled={busy !== null}
          onClick={() => {
            setEditing(null);
          }}
        />
        <span className="cs-foot-gap" />
        <Button
          label={t('console.changes.edit.save')}
          kind="main"
          icon="check"
          busy={busy === 'edit'}
          disabled={busy !== null}
          onClick={() => {
            if (attribute === null) return;
            if (editing.trim() === '') {
              setSaid({ is: 'stop', text: t('console.changes.edit.empty') });
              return;
            }
            void act(
              'edit',
              () =>
                session.ask(consoleEditAcceptChangeEndpoint, {
                  params: { recordId },
                  body: { value: valueOf(attribute, editing, moved?.to ?? null) },
                }),
              t('console.changes.accepted-said'),
            );
          }}
        />
      </>
    )
  ) : undo === null ||
    (!undo.allowed && undo.reason === 'not-a-change') ? undefined : undo.allowed ? (
    <>
      <Button
        label={t('console.changes.undo')}
        kind="main"
        icon="undo"
        busy={busy === 'undo'}
        disabled={busy !== null}
        onClick={() =>
          void act(
            'undo',
            () => session.ask(consoleUndoEndpoint, { params: { recordId }, body: {} }),
            t('console.changes.undone'),
          )
        }
      />
    </>
  ) : (
    <>
      <Button label={t('console.changes.undo')} icon="undo" disabled />
      <Button
        label={t('console.changes.fix')}
        kind="main"
        icon="edit"
        onClick={() => {
          go(addressOfPage({ kind: 'place', placeId: record.placeId, tab: 'place' }));
        }}
      />
    </>
  );

  return (
    <>
      <Pane
        title={nameOf(place.names, locale)}
        note={[kindName(t, place.kindId), sourceRecord].filter((part) => part !== null).join(' · ')}
        tools={<Tag label={t(state.key)} is={state.is} icon={state.icon} />}
        {...(foot === undefined ? {} : { foot })}
      >
        {said === null ? null : <Notice is={said.is} lead={said.text} />}
        {attribute === null ? null : (
          <Block title={attributeName(translator, attribute)}>
            {moved === null ? (
              <Text>{valueText(translator, attribute, change.current)}</Text>
            ) : (
              <Diff
                old={valueText(translator, attribute, proposed ? change.current : moved.from)}
                next={valueText(translator, attribute, moved.to)}
                {...(proposed ? { oldNote: t('console.changes.in-base') } : {})}
                nextNote={source}
                say={{
                  old: t('console.changes.was'),
                  next: t(proposed ? 'console.changes.proposed' : 'console.changes.became'),
                }}
              />
            )}
          </Block>
        )}
        {editing === null ? null : (
          <Block title={t('console.changes.edit.title')} note={t('console.changes.edit.note')}>
            <div className="cs-queue-edit">{editField()}</div>
          </Block>
        )}
        {others.length === 0 ? null : (
          <Block title={t('console.changes.others')}>
            <ul className="cs-queue-others">
              {others.map((other) => {
                const otherMove = attributeChangeOf(other.record.subject);
                return (
                  <li key={other.record.recordId}>
                    <span>
                      <small>{originWord(t, other.record)}</small>
                      <b>
                        {otherMove === null
                          ? ''
                          : valueText(translator, otherMove.attribute, otherMove.to)}
                      </b>
                    </span>
                    <Button
                      label={t('console.changes.open-other')}
                      icon="arrowRight"
                      kind="quiet"
                      onClick={() => {
                        onOpen(other.record.recordId);
                      }}
                    />
                  </li>
                );
              })}
            </ul>
          </Block>
        )}
        <Block title={t('console.changes.evidence')} note={t('console.changes.evidence-note')}>
          <Details items={evidenceRows(translator, record, change.licence, source, zone)} />
          {record.evidence.kind === 'freshness-check' && record.evidence.fragment !== '' ? (
            <blockquote className="cs-queue-fragment">{record.evidence.fragment}</blockquote>
          ) : null}
        </Block>
        <Block title={t('console.changes.rule')}>
          <Text>
            {t(
              record.state === 'applied' && (change.applied ?? applied?.reason ?? null) !== null
                ? APPLIED_RULE_KEYS[change.applied ?? applied?.reason ?? 'filled-empty']
                : ruleKey(record, change.sort),
            )}
          </Text>
        </Block>
        {change.waiting === null ? null : (
          <Notice
            is="warn"
            icon="clock"
            lead={t('console.changes.why-lead')}
            rest={t(WHY_KEYS[change.waiting])}
          />
        )}
        {record.state === 'applied' ? (
          <Notice
            is="info"
            lead={t('console.changes.applied-lead')}
            rest={t('console.changes.applied-rest')}
          />
        ) : null}
        {undo === null || proposed ? null : undo.allowed ? (
          <Notice
            is="info"
            lead={t('console.changes.can-undo')}
            rest={t('console.changes.can-undo-rest')}
          />
        ) : undo.reason === 'not-a-change' ? null : (
          <Notice
            is="stop"
            lead={t('console.changes.cannot-undo')}
            rest={
              undo.reason === 'changed-since' && undo.later !== null
                ? t('console.changes.cannot-undo-rest', {
                    date: translator.date(Date.parse(undo.later.at), zone, 'short'),
                  })
                : t('console.changes.cannot-undo-never')
            }
          />
        )}
      </Pane>
      <PlaceHistoryPane
        key={answered}
        placeId={record.placeId}
        chosen={record.recordId}
        me={me}
        onChanged={onDecided}
      />
    </>
  );
}

/** The evidence of a record as pairs of a name and a value, by what its origin gives (ADR-0031, point 3). */
function evidenceRows(
  translator: ReturnType<typeof useTranslator>,
  record: ChangeRecord,
  licence: string | null,
  source: string,
  zone: string,
): readonly Pair[] {
  const { t } = translator;
  const instant = (at: string) => translator.date(Date.parse(at), zone, 'short');
  const written = { label: t('console.changes.ev.written'), value: instant(record.createdAt) };
  const decided =
    record.decidedAt === null || record.decidedAt === record.createdAt
      ? []
      : [{ label: t('console.changes.ev.decided'), value: instant(record.decidedAt) }];
  const evidence = record.evidence;
  switch (evidence.kind) {
    case 'source':
      return [
        {
          label: t('console.changes.ev.from'),
          value: licence === null ? source : `${source} · ${licence}`,
        },
        { label: t('console.changes.ev.record'), value: evidence.recordId },
        ...(evidence.upstreamDate === null
          ? []
          : [
              {
                label: t('console.changes.ev.snapshot'),
                value: dayText(translator, evidence.upstreamDate),
              },
            ]),
        ...(evidence.revision === null
          ? []
          : [{ label: t('console.changes.ev.revision'), value: evidence.revision }]),
        { label: t('console.changes.ev.read'), value: dayText(translator, evidence.retrievedOn) },
        written,
        ...decided,
      ];
    case 'freshness-check':
      return [
        { label: t('console.changes.ev.from'), value: source },
        { label: t('console.changes.ev.address'), value: evidence.address },
        { label: t('console.changes.ev.read'), value: instant(evidence.checkedAt) },
        {
          label: t('console.changes.ev.hash'),
          value: `${evidence.sha256.slice(0, 4)}…${evidence.sha256.slice(-4)}`,
        },
        written,
        ...decided,
      ];
    case 'correction':
      return [
        {
          label: t('console.changes.ev.from'),
          value: `${source} · ${t('console.changes.ev.correction')}`,
        },
        written,
        ...decided,
      ];
    case 'curator':
      return [
        { label: t('console.changes.ev.from'), value: source },
        {
          label: t('console.changes.ev.note'),
          value: evidence.note ?? t('console.changes.ev.no-note'),
        },
        written,
      ];
    case 'derived':
      return [
        { label: t('console.changes.ev.from'), value: source },
        {
          label: t('console.changes.ev.derived-from'),
          value: t('console.changes.ev.records', { count: evidence.from.length }),
        },
        written,
      ];
    case 'preparation':
      return [
        { label: t('console.changes.ev.from'), value: source },
        ...(evidence.dossierVersion === null
          ? []
          : [{ label: t('console.changes.ev.dossier'), value: evidence.dossierVersion }]),
        written,
      ];
  }
}
