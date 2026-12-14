import {
  cityMapEndpoint,
  type ConsolePlace,
  consoleMergeEndpoint,
  consolePlaceEndpoint,
  type ConsolePlaceRow,
  consolePlacesEndpoint,
  type InternalRole,
} from '@promenade/contracts';
import { useEffect, useState } from 'react';

import { ApiFailure, failureText } from '../../api/ask.ts';
import { useLoaded } from '../../api/use-loaded.ts';
import { useTranslator } from '../../i18n/InterfaceLanguage.tsx';
import { ConsoleMap } from '../../map/ConsoleMap.tsx';
import { addressOfPage, useRouting } from '../../routing/router.tsx';
import { useSession } from '../../session/session.tsx';
import { Button, Input, Seg } from '../../ui/components/controls.tsx';
import { Confirm } from '../../ui/components/dialog.tsx';
import { Details, Form, FormRow } from '../../ui/components/forms.tsx';
import { Block, Pane, Quiet, Split, State } from '../../ui/components/layout.tsx';
import { MapPane } from '../../ui/components/map.tsx';
import { KindTile, Tag } from '../../ui/components/marks.tsx';
import { List, ListItem, Notice, PairOfRecords } from '../../ui/components/records.tsx';
import { PageHead } from '../../ui/components/shell.tsx';
import { Skeleton } from '../../ui/components/tables.tsx';
import { NeedsRole } from './NeedsRole.tsx';
import { dayText, kindName, kindSign, metresBetween, nameOf, namesOf, textValue } from './words.ts';

/** How far around the Place a duplicate is looked for. */
const NEAR_METRES = 300;
/** Two records this close are a likely duplicate. */
const DUPLICATE_METRES = 100;

const recordOf = (place: ConsolePlace, sourceKind: 'map' | 'wikidata') =>
  place.links.find((link) =>
    sourceKind === 'wikidata'
      ? /^Q[1-9][0-9]*$/.test(link.recordId)
      : !/^Q[1-9][0-9]*$/.test(link.recordId),
  )?.recordId ?? null;

/**
 * Merging a duplicate into a Place (`console-place--merge`, D-04; `PLC-11`):
 * the duplicate is picked near the Place on the map or in the list, or found
 * by name; the two records are set side by side with what stays and what
 * moves; the merge is asked once more, and a split reverses it.
 */
export function MergeScreen({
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
  const kept = useLoaded<ConsolePlace>(`place ${placeId}`, (signal) =>
    session.ask(consolePlaceEndpoint, { params: { placeId } }, signal),
  );
  const place = kept.loaded.kind === 'ready' ? kept.loaded.value : null;
  const [search, setSearch] = useState('');
  const [chosenId, setChosenId] = useState<string | null>(null);
  const [take, setTake] = useState<{ readonly kindId: boolean; readonly location: boolean }>({
    kindId: false,
    location: false,
  });
  const [asking, setAsking] = useState(false);
  const [merging, setMerging] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  const candidates = useLoaded(`near ${placeId} ${place?.cityId ?? ''} ${search}`, (signal) =>
    place?.cityId == null
      ? Promise.resolve(null)
      : session.ask(
          consolePlacesEndpoint,
          {
            params: { cityId: place.cityId },
            query:
              search.trim() === ''
                ? { near: placeId, within: NEAR_METRES, limit: 30 }
                : { q: search.trim(), near: placeId, within: 5000, limit: 30 },
          },
          signal,
        ),
  );
  const chosen = useLoaded<ConsolePlace | null>(`place ${chosenId ?? ''}`, (signal) =>
    chosenId === null
      ? Promise.resolve(null)
      : session.ask(consolePlaceEndpoint, { params: { placeId: chosenId } }, signal),
  );
  const other = chosen.loaded.kind === 'ready' ? chosen.loaded.value : null;
  const map = useLoaded(`map ${place?.cityId ?? ''}`, (signal) =>
    place?.cityId == null
      ? Promise.resolve(null)
      : session
          .ask(cityMapEndpoint, { params: { cityId: place.cityId } }, signal)
          .catch(() => null),
  );

  const name = place === null ? null : nameOf(namesOf(place), locale);
  useEffect(() => {
    onTitle(name);
  }, [name, onTitle]);

  if (kept.loaded.kind === 'failed') {
    return kept.loaded.code === 'access.refused' ? (
      <NeedsRole roles={roles} at={kept.loaded.at} />
    ) : (
      <State
        icon="alert"
        is="error"
        title={t('console.place.failed')}
        text={failureText(translator, kept.loaded.code)}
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
  const at = (one: ConsolePlace) => {
    const point = one.attributes['location']?.value as {
      latitude: number;
      longitude: number;
    } | null;
    return point ?? { latitude: 0, longitude: 0 };
  };
  const apart = other === null ? null : metresBetween(at(place), at(other));
  const otherName = other === null ? '' : nameOf(namesOf(other), locale);
  const kindA = textValue(place.attributes['kindId']?.value);
  const kindB = other === null ? '' : textValue(other.attributes['kindId']?.value);
  const checkedOf = (one: ConsolePlace) => {
    const day = one.attributes['location']?.confirmedBy?.checkedOn;
    return day === undefined ? t('console.value.none') : dayText(translator, day);
  };
  // The Place itself is never its own duplicate.
  const rows: readonly ConsolePlaceRow[] =
    candidates.loaded.kind === 'ready' && candidates.loaded.value !== null
      ? candidates.loaded.value.places.filter((row) => row.placeId !== placeId)
      : [];

  const merge = async () => {
    if (other === null) return;
    setMerging(true);
    setFailure(null);
    try {
      await session.ask(consoleMergeEndpoint, {
        params: { placeId },
        body: {
          mergedPlaceId: other.placeId,
          take: [
            ...(take.kindId ? (['kindId'] as const) : []),
            ...(take.location ? (['location'] as const) : []),
          ],
        },
      });
      go(addressOfPage({ kind: 'place', placeId, tab: 'history' }));
    } catch (error) {
      setFailure(
        failureText(translator, error instanceof ApiFailure ? error.code : 'server.unexpected'),
      );
      setMerging(false);
    }
  };

  return (
    <>
      <PageHead
        lead={<KindTile kind={kindSign(kindA)} />}
        kicker={t('console.merge.kicker')}
        tags={
          apart !== null && apart <= DUPLICATE_METRES ? (
            <Tag label={t('console.merge.duplicate')} is="warn" />
          ) : undefined
        }
        title={name}
        actions={
          <>
            <Button label={t('console.merge.different')} icon="close" onClick={back} />
            <Button
              label={t('console.merge.go')}
              kind="main"
              icon="merge"
              disabled={other === null}
              busy={merging}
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
            { mark: 'chosen', label: t('console.merge.legend.stays') },
            { mark: 'place', label: t('console.merge.legend.joins') },
          ]}
        >
          <ConsoleMap
            label={t('console.map.label', { name })}
            archiveUrl={map.loaded.kind === 'ready' ? (map.loaded.value?.archiveUrl ?? null) : null}
            language={locale}
            frame={[at(place), ...rows.map((row) => row.location)]}
            scene={{
              marks: [
                {
                  id: place.placeId,
                  at: at(place),
                  label: t('console.merge.mark-a'),
                  is: 'chosen',
                },
                ...rows.map((row) => ({
                  id: row.placeId,
                  at: row.location,
                  label: row.placeId === chosenId ? t('console.merge.mark-b') : '',
                  ...(row.placeId === chosenId ? {} : { is: 'off' as const }),
                })),
              ],
            }}
            onChoose={(id) => {
              if (id !== placeId) setChosenId(id);
            }}
          />
        </MapPane>
        <Pane top>
          {other === null ? (
            <Block title={t('console.merge.choose')} note={t('console.merge.choose-note')}>
              <Input
                name={t('console.places.search')}
                hint={t('console.places.search-hint')}
                icon="search"
                type="search"
                value={search}
                onChange={setSearch}
              />
              {rows.length === 0 ? (
                <Quiet>{t('console.merge.nothing-near', { meters: NEAR_METRES })}</Quiet>
              ) : (
                <List name={t('console.merge.choose')}>
                  {rows.map((row) => (
                    <ListItem
                      key={row.placeId}
                      lead={<KindTile kind={kindSign(row.kindId)} />}
                      title={nameOf(row.names, locale)}
                      note={kindName(t, row.kindId)}
                      {...(row.distanceMeters === null
                        ? {}
                        : { at: t('console.merge.away', { meters: row.distanceMeters }) })}
                      onClick={() => {
                        setChosenId(row.placeId);
                      }}
                    />
                  ))}
                </List>
              )}
            </Block>
          ) : (
            <>
              <Block title={t('console.merge.records')} note={t('console.merge.records-note')}>
                <PairOfRecords
                  between={t('console.merge.apart', { meters: apart ?? 0 })}
                  sides={[
                    {
                      kicker: t('console.merge.record-a'),
                      title: name,
                      rows: [
                        {
                          label: t('console.merge.object'),
                          value: recordOf(place, 'map') ?? t('console.value.none'),
                        },
                        { label: t('console.place.kind'), value: kindName(t, kindA) },
                        {
                          label: t('console.from.wikidata'),
                          value: recordOf(place, 'wikidata') ?? t('console.value.none'),
                        },
                        { label: t('console.merge.checked'), value: checkedOf(place) },
                      ],
                    },
                    {
                      kicker: t('console.merge.record-b'),
                      title: otherName,
                      rows: [
                        {
                          label: t('console.merge.object'),
                          value: recordOf(other, 'map') ?? t('console.value.none'),
                        },
                        { label: t('console.place.kind'), value: kindName(t, kindB) },
                        {
                          label: t('console.from.wikidata'),
                          value: recordOf(other, 'wikidata') ?? t('console.value.none'),
                        },
                        { label: t('console.merge.checked'), value: checkedOf(other) },
                      ],
                    },
                  ]}
                  tools={
                    <Button
                      label={t('console.merge.choose')}
                      kind="quiet"
                      icon="swap"
                      onClick={() => {
                        setChosenId(null);
                      }}
                    />
                  }
                />
              </Block>
              <Block title={t('console.merge.stays')}>
                <Form>
                  <FormRow
                    label={t('console.place.name')}
                    control={<b>{name}</b>}
                    from={t(name === otherName ? 'console.merge.same' : 'console.merge.differs')}
                  />
                  <FormRow
                    label={t('console.place.kind')}
                    control={
                      <Seg
                        name={t('console.place.kind')}
                        items={[{ label: kindName(t, kindA) }, { label: kindName(t, kindB) }]}
                        chosen={take.kindId ? 1 : 0}
                        onChoose={(index) => {
                          setTake((now) => ({ ...now, kindId: index === 1 }));
                        }}
                      />
                    }
                    from={t(kindA === kindB ? 'console.merge.same' : 'console.merge.differs')}
                  />
                  <FormRow
                    label={t('console.merge.position')}
                    control={
                      <Seg
                        name={t('console.merge.position')}
                        items={[
                          { label: t('console.merge.record-a') },
                          { label: t('console.merge.record-b') },
                        ]}
                        chosen={take.location ? 1 : 0}
                        onChoose={(index) => {
                          setTake((now) => ({ ...now, location: index === 1 }));
                        }}
                      />
                    }
                    from={t('console.merge.apart', { meters: apart ?? 0 })}
                  />
                </Form>
              </Block>
              <Block title={t('console.merge.moves')}>
                <Details
                  items={[
                    { label: t('console.merge.dossier'), value: t('console.merge.dossier-value') },
                    { label: t('console.merge.routes'), value: t('console.merge.routes-value') },
                    { label: t('console.merge.number'), value: t('console.merge.number-value') },
                  ]}
                />
              </Block>
              <Notice lead={t('console.merge.notice-lead')} rest={t('console.merge.notice-rest')} />
            </>
          )}
        </Pane>
      </Split>
      <Confirm
        open={asking}
        icon="merge"
        title={t('console.merge.confirm-title', { merged: otherName, kept: name })}
        text={t('console.merge.confirm-text', { merged: otherName })}
        yes={t('console.merge.go')}
        no={t('console.cancel')}
        close={t('console.cancel')}
        onYes={() => {
          setAsking(false);
          void merge();
        }}
        onNo={() => {
          setAsking(false);
        }}
      />
    </>
  );
}
