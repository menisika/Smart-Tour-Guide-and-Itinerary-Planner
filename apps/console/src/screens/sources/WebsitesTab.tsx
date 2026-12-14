import {
  consoleConfirmPlaceEndpoint,
  consoleDismissReadingEndpoint,
  consoleEnterHoursEndpoint,
  type ConsoleWebsites,
  type InPersonPlace,
  type WebsiteFragment,
} from '@promenade/contracts';
import { useState } from 'react';

import { ApiFailure, failureText } from '../../api/ask.ts';
import { useTranslator } from '../../i18n/InterfaceLanguage.tsx';
import { addressOfPage, useRouting } from '../../routing/router.tsx';
import { useSession } from '../../session/session.tsx';
import { Button, IconButton, Input } from '../../ui/components/controls.tsx';
import { Figures } from '../../ui/components/figures.tsx';
import { Details } from '../../ui/components/forms.tsx';
import { Band, Block, Centred, Pane, Quiet, Split, State } from '../../ui/components/layout.tsx';
import { KindTile, Tag } from '../../ui/components/marks.tsx';
import { ListItem, Notice } from '../../ui/components/records.tsx';
import { NameCell, Table } from '../../ui/components/tables.tsx';
import { Icon } from '../../ui/Icon.tsx';
import { kindName, kindSign, nameOf, whoSaid } from '../places/words.ts';
import { ownZone, perMilleText } from '../proposed-changes/queue-words.ts';

type Said = { readonly is: 'ok' | 'stop'; readonly text: string } | null;

/** The host of an address, as a person reads it: `www.example.test`. */
function hostOf(address: string): string {
  try {
    return new URL(address).host;
  } catch {
    return address;
  }
}

/**
 * The websites of Places and the Places to check in person
 * (`console-sources--sites`, D-04; ADR-0031, points 17–19): the shares of
 * websites that answered and where hours were found; the fragments a
 * website showed, each beside the hours the base holds, for the Curator to
 * enter the hours — an accepted change with the fragment as its evidence —
 * or dismiss it; and the list of Places to check in person, never confirmed
 * first, with a confirmation and a way to correct on the Place's page.
 */
export function WebsitesTab({
  websites,
  onChanged,
}: {
  readonly websites: ConsoleWebsites;
  readonly onChanged: () => void;
}) {
  const translator = useTranslator();
  const { t, locale } = translator;
  const session = useSession();
  const { go } = useRouting();
  const zone = ownZone();
  const [chosen, setChosen] = useState<string | null>(null);
  const [hours, setHours] = useState<{ readonly readingId: string; readonly text: string } | null>(
    null,
  );
  const [busy, setBusy] = useState<string | null>(null);
  const [said, setSaid] = useState<Said>(null);
  const fragment =
    websites.fragments.find((one) => one.readingId === chosen) ?? websites.fragments[0] ?? null;
  const share = (value: number | null) =>
    value === null ? t('console.sources.sites.none') : perMilleText(locale, value);
  const failure = (error: unknown) =>
    failureText(translator, error instanceof ApiFailure ? error.code : 'server.unexpected');

  const act = async (key: string, work: () => Promise<unknown>, done: string) => {
    setBusy(key);
    setSaid(null);
    try {
      await work();
      setSaid({ is: 'ok', text: done });
      setHours(null);
      onChanged();
    } catch (error) {
      setSaid({ is: 'stop', text: failure(error) });
    } finally {
      setBusy(null);
    }
  };

  const { figures } = websites;
  return (
    <div className="cs-sources-sites">
      <Band>
        <Figures
          items={[
            {
              label: t('console.sources.sites.answering'),
              value: share(figures.answering),
              ...(figures.read === 0
                ? {}
                : { note: t('console.sources.sites.read-note', { count: figures.read }) }),
            },
            {
              label: t('console.sources.sites.not-answering'),
              value: share(figures.notAnswering),
              note: t('console.sources.sites.not-answering-note'),
              ...((figures.notAnswering ?? 0) > 0 ? { is: 'stop' as const } : {}),
            },
            { label: t('console.sources.sites.markup'), value: share(figures.hoursInMarkup) },
            { label: t('console.sources.sites.text'), value: share(figures.hoursInText) },
          ]}
        />
      </Band>
      {said === null ? null : (
        <div className="cs-queue-said">
          <Notice is={said.is} lead={said.text} />
        </div>
      )}
      <div className="cs-queue">
        <Split columns="minmax(0, 296px) minmax(0, 1fr) minmax(0, 440px)">
          <div className="cs-queue-list">
            {websites.fragments.length === 0 ? (
              <Centred>
                <State
                  icon="globe"
                  title={t('console.sources.fragments.empty.title')}
                  text={t('console.sources.fragments.empty.text')}
                  actions={
                    <Button
                      label={t('console.sources.fragments.empty.action')}
                      icon="clock"
                      onClick={() => {
                        go(addressOfPage({ kind: 'sources', tab: 'freshness' }));
                      }}
                    />
                  }
                />
              </Centred>
            ) : (
              <section className="cs-queue-group">
                <div className="cs-list-head">
                  <h2 className="cs-list-title">{t('console.sources.fragments')}</h2>
                </div>
                <p className="cs-queue-run">{t('console.sources.fragments.note')}</p>
                <ul className="cs-list" aria-label={t('console.sources.fragments.list')}>
                  {websites.fragments.map((one) => (
                    <ListItem
                      key={one.readingId}
                      lead={<KindTile kind={kindSign(one.place.kindId)} />}
                      title={nameOf(one.place.names, locale)}
                      note={hostOf(one.address)}
                      at={translator.date(Date.parse(one.checkedAt), zone, 'short')}
                      chosen={fragment?.readingId === one.readingId}
                      tags={<FragmentTags fragment={one} />}
                      onClick={() => {
                        setChosen(one.readingId);
                        setSaid(null);
                      }}
                    />
                  ))}
                </ul>
              </section>
            )}
          </div>
          {fragment === null ? (
            <div aria-hidden="true" />
          ) : (
            <FragmentDetail
              key={fragment.readingId}
              fragment={fragment}
              hours={
                hours?.readingId === fragment.readingId ? hours.text : (fragment.markupHours ?? '')
              }
              busy={busy}
              onHours={(text) => {
                setHours({ readingId: fragment.readingId, text });
              }}
              onEnter={(text) => {
                if (text.trim() === '') {
                  setSaid({ is: 'stop', text: t('console.sources.fragment.empty-hours') });
                  return;
                }
                void act(
                  `enter ${fragment.readingId}`,
                  () =>
                    session.ask(consoleEnterHoursEndpoint, {
                      params: { readingId: fragment.readingId },
                      body: { openingHours: text.trim() },
                    }),
                  t('console.sources.fragment.entered-said'),
                );
              }}
              onDismiss={() => {
                void act(
                  `dismiss ${fragment.readingId}`,
                  () =>
                    session.ask(consoleDismissReadingEndpoint, {
                      params: { readingId: fragment.readingId },
                      body: {},
                    }),
                  t('console.sources.fragment.dismissed-said'),
                );
              }}
            />
          )}
          <InPerson
            places={websites.inPerson}
            busy={busy}
            onConfirm={(one) => {
              const place = nameOf(one.place.names, locale);
              void act(
                `confirm ${one.place.placeId}`,
                () =>
                  session.ask(consoleConfirmPlaceEndpoint, {
                    params: { placeId: one.place.placeId },
                    body: {},
                  }),
                t('console.sources.in-person.confirmed-said', { place }),
              );
            }}
          />
        </Split>
      </div>
    </div>
  );
}

/** What a fragment holds, and what the base holds beside it: the marks of a row of the list. */
function FragmentTags({ fragment }: { readonly fragment: WebsiteFragment }) {
  const { t } = useTranslator();
  return (
    <>
      {fragment.markupHours === null ? (
        <Tag label={t('console.sources.tag.text')} icon="lines" />
      ) : (
        <Tag label={t('console.sources.tag.markup')} icon="list" />
      )}
      {fragment.current.openingHours === null ? (
        <Tag label={t('console.sources.tag.none')} is="warn" />
      ) : fragment.current.readable ? null : (
        <Tag label={t('console.sources.tag.unreadable')} is="stop" />
      )}
    </>
  );
}

/** A fragment beside the hours of the base, with the field to enter them and the two answers. */
function FragmentDetail({
  fragment,
  hours,
  busy,
  onHours,
  onEnter,
  onDismiss,
}: {
  readonly fragment: WebsiteFragment;
  readonly hours: string;
  readonly busy: string | null;
  readonly onHours: (text: string) => void;
  readonly onEnter: (text: string) => void;
  readonly onDismiss: () => void;
}) {
  const translator = useTranslator();
  const { t, locale } = translator;
  const zone = ownZone();
  const place = nameOf(fragment.place.names, locale);
  const { current } = fragment;
  const setBy = current.setBy;
  return (
    <Pane
      title={place}
      note={kindName(t, fragment.place.kindId)}
      foot={
        <>
          <Button
            label={t('console.sources.fragment.dismiss')}
            kind="danger"
            busy={busy === `dismiss ${fragment.readingId}`}
            disabled={busy !== null}
            onClick={onDismiss}
          />
          <p>{t('console.sources.fragment.no-model')}</p>
          <Button
            label={t('console.sources.fragment.enter')}
            kind="main"
            icon="check"
            busy={busy === `enter ${fragment.readingId}`}
            disabled={busy !== null}
            onClick={() => {
              onEnter(hours);
            }}
          />
        </>
      }
    >
      <Block title={t('console.sources.fragment')} note={t('console.sources.fragment.note')}>
        <blockquote className="cs-queue-fragment">… {fragment.fragment} …</blockquote>
        <Details
          items={[
            { label: t('console.sources.fragment.address'), value: hostOf(fragment.address) },
            {
              label: t('console.sources.fragment.read'),
              value: translator.date(Date.parse(fragment.checkedAt), zone, 'short'),
            },
            {
              label: t('console.sources.fragment.hash'),
              value: `${fragment.sha256.slice(0, 4)}…${fragment.sha256.slice(-4)}`,
            },
            {
              label: t('console.sources.fragment.markup'),
              value: fragment.markupHours ?? t('console.sources.fragment.markup-none'),
            },
          ]}
        />
      </Block>
      <Block
        title={t('console.sources.fragment.now')}
        note={
          setBy === null
            ? t('console.sources.fragment.no-record')
            : `${whoSaid(t, setBy.origin, setBy.sourceRecord, null)} · ${translator.date(
                Date.parse(`${setBy.checkedOn}T12:00:00Z`),
                'UTC',
                'short',
              )}`
        }
      >
        {current.openingHours === null ? (
          <Notice
            is="warn"
            lead={t('console.sources.fragment.none-lead')}
            rest={t('console.sources.fragment.none-rest')}
          />
        ) : (
          <>
            <p className="cs-queue-value">{current.openingHours}</p>
            {current.readable ? null : (
              <Notice
                is="stop"
                lead={t('console.sources.fragment.unreadable-lead')}
                rest={t('console.sources.fragment.unreadable-rest')}
              />
            )}
          </>
        )}
      </Block>
      <Block
        title={t('console.sources.fragment.enter')}
        note={t('console.sources.fragment.enter-note')}
      >
        <Input
          name={t('console.sources.fragment.enter-name', { place })}
          value={hours}
          hint={t('console.sources.fragment.enter-hint')}
          is="active"
          onChange={onHours}
          onEnter={() => {
            onEnter(hours);
          }}
        />
      </Block>
    </Pane>
  );
}

/** The Places to check in person, as the base orders them: never confirmed first, then the oldest. */
function InPerson({
  places,
  busy,
  onConfirm,
}: {
  readonly places: readonly InPersonPlace[];
  readonly busy: string | null;
  readonly onConfirm: (place: InPersonPlace) => void;
}) {
  const translator = useTranslator();
  const { t, locale } = translator;
  const { go } = useRouting();
  const zone = ownZone();
  return (
    <Pane
      quiet
      flush
      title={t('console.sources.in-person')}
      note={t('console.sources.in-person.note')}
    >
      {places.length === 0 ? (
        <p className="cs-sources-none">
          <Quiet>{t('console.sources.in-person.empty')}</Quiet>
        </p>
      ) : (
        <Table
          name={t('console.sources.in-person.table')}
          tall
          columns={[
            { label: t('console.sources.in-person.column.place') },
            { label: t('console.sources.in-person.column.confirmed'), width: '108px' },
            { label: '', say: t('console.sources.in-person.column.actions'), width: '188px' },
          ]}
          rows={places.map((one) => {
            const name = nameOf(one.place.names, locale);
            return {
              key: one.place.placeId,
              cells: [
                <NameCell
                  key="name"
                  go={false}
                  name={name}
                  note={`${kindName(t, one.place.kindId)} · ${t(`console.sources.in-person.${one.reason}`)}`}
                />,
                one.lastConfirmedAt === null ? (
                  <Quiet key="confirmed">{t('console.sources.in-person.no-date')}</Quiet>
                ) : (
                  translator.date(Date.parse(one.lastConfirmedAt), zone, 'short')
                ),
                <span key="actions" className="cs-actions">
                  <button
                    type="button"
                    className="cs-btn is-second"
                    aria-label={t('console.sources.in-person.confirm-name', { place: name })}
                    aria-busy={busy === `confirm ${one.place.placeId}` ? true : undefined}
                    disabled={busy !== null}
                    onClick={() => {
                      onConfirm(one);
                    }}
                  >
                    {busy === `confirm ${one.place.placeId}` ? (
                      <i className="tt-spinner" />
                    ) : (
                      <Icon name="check" size="small" />
                    )}
                    <span>{t('console.sources.in-person.confirm')}</span>
                  </button>
                  <IconButton
                    icon="edit"
                    name={t('console.sources.in-person.correct-name', { place: name })}
                    onClick={() => {
                      go(
                        addressOfPage({ kind: 'place', placeId: one.place.placeId, tab: 'place' }),
                      );
                    }}
                  />
                </span>,
              ],
            };
          })}
        />
      )}
    </Pane>
  );
}
