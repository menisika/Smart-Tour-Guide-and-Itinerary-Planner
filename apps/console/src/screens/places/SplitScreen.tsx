import {
  cityMapEndpoint,
  type ConsolePlace,
  consolePlaceEndpoint,
  consoleSplitEndpoint,
  type InternalRole,
  type SourceRecordRef,
} from '@promenade/contracts';
import { useEffect, useState } from 'react';

import { ApiFailure, failureText } from '../../api/ask.ts';
import { useLoaded } from '../../api/use-loaded.ts';
import { useTranslator } from '../../i18n/InterfaceLanguage.tsx';
import { ConsoleMap } from '../../map/ConsoleMap.tsx';
import { addressOfPage, useRouting } from '../../routing/router.tsx';
import { useSession } from '../../session/session.tsx';
import { Button, Seg } from '../../ui/components/controls.tsx';
import { Confirm } from '../../ui/components/dialog.tsx';
import { Details, Form, FormRow } from '../../ui/components/forms.tsx';
import { Block, Centred, Pane, Split, State } from '../../ui/components/layout.tsx';
import { MapPane } from '../../ui/components/map.tsx';
import { KindTile } from '../../ui/components/marks.tsx';
import { Notice } from '../../ui/components/records.tsx';
import { PageHead } from '../../ui/components/shell.tsx';
import { Skeleton } from '../../ui/components/tables.tsx';
import { NeedsRole } from './NeedsRole.tsx';
import { kindSign, nameOf, namesOf, sourceKey, textValue } from './words.ts';

const keyOf = (link: SourceRecordRef) => `${link.sourceId} ${link.recordId}`;

/**
 * Splitting a Place (`console-place--split`, D-04; `PLC-11`): its records of
 * Sources, each marked to stay with it (A) or to go to the other Place (B);
 * where the Dossier goes; what each keeps afterwards. A Place merged in
 * before is offered back with its own records, and gets its number back.
 * The split is asked once more before it is applied.
 */
export function SplitScreen({
  placeId,
  roles,
  onTitle,
}: {
  readonly placeId: string;
  readonly roles: readonly InternalRole[];
  readonly onTitle: (title: string | null) => void;
}) {
  const translator = useTranslator();
  const { t, locale } = translator;
  const session = useSession();
  const { go } = useRouting();
  const { loaded } = useLoaded<ConsolePlace>(`place ${placeId}`, (signal) =>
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
  const restorable = place?.mergedFrom[0] ?? null;
  const [chosenB, setToB] = useState<ReadonlySet<string> | null>(null);
  // A Place merged in before is offered back: its records are marked B until the Curator chooses.
  const toB = chosenB ?? new Set(restorable?.links.map(keyOf) ?? []);
  const [dossierMoves, setDossierMoves] = useState(false);
  const [asking, setAsking] = useState(false);
  const [splitting, setSplitting] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  const name = place === null ? null : nameOf(namesOf(place), locale);
  useEffect(() => {
    onTitle(name);
  }, [name, onTitle]);

  const restoring =
    restorable !== null &&
    restorable.links.length === toB.size &&
    restorable.links.every((link) => toB.has(keyOf(link)));

  if (loaded.kind === 'failed') {
    return loaded.code === 'access.refused' ? (
      <NeedsRole roles={roles} at={loaded.at} />
    ) : (
      <State
        icon="alert"
        is="error"
        title={t('console.place.failed')}
        text={failureText(translator, loaded.code)}
      />
    );
  }
  if (place === null || name === null) {
    return (
      <div role="status" aria-label={t('console.place.loading')}>
        <Skeleton rows={10} />
      </div>
    );
  }
  const back = () => {
    go(addressOfPage({ kind: 'place', placeId, tab: 'place' }));
  };
  if (place.links.length < 2) {
    return (
      <Centred>
        <State
          icon="split"
          title={t('console.split.nothing.title')}
          text={t('console.split.nothing.text')}
          actions={
            <Button
              label={t('console.back-to-place')}
              kind="main"
              icon="chevronLeft"
              onClick={back}
            />
          }
        />
      </Centred>
    );
  }

  const location = place.attributes['location']?.value as { latitude: number; longitude: number };
  const split = async () => {
    setSplitting(true);
    setFailure(null);
    try {
      const answer = await session.ask(consoleSplitEndpoint, {
        params: { placeId },
        body: {
          links: place.links
            .filter((link) => toB.has(keyOf(link)))
            .map((link) => ({ sourceId: link.sourceId, recordId: link.recordId })),
          dossier: dossierMoves ? 'moves' : 'stays',
        },
      });
      go(addressOfPage({ kind: 'place', placeId: answer.split.placeId, tab: 'place' }));
    } catch (error) {
      setFailure(
        failureText(translator, error instanceof ApiFailure ? error.code : 'server.unexpected'),
      );
      setSplitting(false);
    }
  };
  const valid = toB.size > 0 && toB.size < place.links.length;

  return (
    <>
      <PageHead
        lead={<KindTile kind={kindSign(textValue(place.attributes['kindId']?.value))} />}
        kicker={t('console.split.kicker')}
        title={name}
        actions={
          <>
            <Button label={t('console.split.keep')} icon="close" onClick={back} />
            <Button
              label={t('console.split.go')}
              kind="main"
              icon="split"
              disabled={!valid}
              busy={splitting}
              onClick={() => {
                setAsking(true);
              }}
            />
          </>
        }
      />
      {failure === null ? null : <Notice is="stop" lead={failure} />}
      <Split columns="minmax(0, 1fr) minmax(0, 1fr)">
        <MapPane
          credit={map.loaded.kind === 'ready' ? (map.loaded.value?.attribution ?? '') : ''}
          legend={[
            { mark: 'chosen', label: t('console.split.legend.keeps') },
            ...(restorable === null
              ? []
              : [{ mark: 'place' as const, label: t('console.split.legend.new') }]),
          ]}
        >
          <ConsoleMap
            label={t('console.map.label', { name })}
            archiveUrl={map.loaded.kind === 'ready' ? (map.loaded.value?.archiveUrl ?? null) : null}
            language={locale}
            frame={[location, ...(restorable === null ? [] : [restorable.place.location])]}
            scene={{
              marks: [
                { id: place.placeId, at: location, label: t('console.merge.mark-a'), is: 'chosen' },
                ...(restorable === null
                  ? []
                  : [
                      {
                        id: restorable.place.placeId,
                        at: restorable.place.location,
                        label: t('console.merge.mark-b'),
                      },
                    ]),
              ],
            }}
          />
        </MapPane>
        <Pane top>
          <Block title={t('console.split.two')} note={t('console.split.two-note')}>
            {restorable === null ? null : (
              <Notice
                is="info"
                icon="history"
                lead={t('console.split.restores', { name: nameOf(restorable.place.names, locale) })}
              />
            )}
            <Form>
              {place.links.map((link) => (
                <FormRow
                  key={keyOf(link)}
                  label={t('console.split.record', { source: t(sourceKey(link.recordId)) })}
                  note={link.recordId}
                  control={
                    <Seg
                      name={t('console.split.goes')}
                      items={[
                        { label: t('console.split.to-a') },
                        { label: t('console.split.to-b') },
                      ]}
                      chosen={toB.has(keyOf(link)) ? 1 : 0}
                      onChoose={(index) => {
                        setToB(() => {
                          const next = new Set(toB);
                          if (index === 1) next.add(keyOf(link));
                          else next.delete(keyOf(link));
                          return next;
                        });
                      }}
                    />
                  }
                />
              ))}
            </Form>
            {toB.size === 0 ? <Notice is="warn" lead={t('console.split.none-chosen')} /> : null}
          </Block>
          <Block title={t('console.split.who')}>
            <Form>
              <FormRow
                label={t('console.merge.dossier')}
                control={
                  <Seg
                    name={t('console.merge.dossier')}
                    items={[{ label: t('console.split.to-a') }, { label: t('console.split.to-b') }]}
                    chosen={dossierMoves ? 1 : 0}
                    onChoose={(index) => {
                      setDossierMoves(index === 1);
                    }}
                  />
                }
                from={t('console.split.dossier-one')}
              />
              <FormRow
                label={t('console.split.routes')}
                control={<b>{t('console.split.routes-value')}</b>}
              />
            </Form>
          </Block>
          <Block title={t('console.split.after')}>
            <Details
              items={[
                { label: t('console.split.to-a'), value: t('console.split.after-a') },
                {
                  label: t('console.split.to-b'),
                  value: t(
                    restoring ? 'console.split.after-b-restored' : 'console.split.after-b-new',
                  ),
                },
                { label: t('console.place.history'), value: t('console.split.after-history') },
              ]}
            />
          </Block>
          <Notice
            is="warn"
            lead={t('console.split.notice-lead')}
            rest={t('console.split.notice-rest')}
          />
        </Pane>
      </Split>
      <Confirm
        open={asking}
        icon="split"
        title={t('console.split.confirm-title', { name })}
        text={t('console.split.confirm-text')}
        yes={t('console.split.go')}
        no={t('console.cancel')}
        close={t('console.cancel')}
        onYes={() => {
          setAsking(false);
          void split();
        }}
        onNo={() => {
          setAsking(false);
        }}
      />
    </>
  );
}
