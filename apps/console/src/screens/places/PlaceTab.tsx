import {
  type ConsolePlace,
  type CuratorEdit,
  placeKinds,
  placeStatuses,
  type PlaceStatus,
} from '@promenade/contracts';

import { useTranslator } from '../../i18n/InterfaceLanguage.tsx';
import type { MapTool } from '../../map/ConsoleMap.tsx';
import { Button, Seg, Select, Stepper, Switch } from '../../ui/components/controls.tsx';
import { Form, FormRow } from '../../ui/components/forms.tsx';
import { Block, Group, Quiet, Strong } from '../../ui/components/layout.tsx';
import { Disc, KindTile, Tag } from '../../ui/components/marks.tsx';
import { Tree } from '../../ui/components/records.tsx';
import { From } from './From.tsx';
import { type Draft, pointOf, pointsOf, valueNow } from './place-draft.ts';
import {
  kindName,
  kindSign,
  metresBetween,
  nameOf,
  namesOf,
  STATUS_KEYS,
  textValue,
} from './words.ts';

/** A visit is stepped by five minutes, between five minutes and eight hours. */
const VISIT_STEP = 300;
const VISIT_MOST = 28_800;
/** A trigger radius is stepped by five metres, between five and five hundred. */
const RADIUS_STEP = 5;
const RADIUS_MOST = 500;
/** The radius a Curator starts from when the rules decided until now. */
const RADIUS_FIRST = 30;

/**
 * The part "Place" of the page of a Place (`console-place--usual`, D-04): what
 * it is, how its Story starts, its Entrances and parking, whether it is a
 * Venue selected for Routes and a Key Place, and what is nested in it. Each
 * row says where its value came from and when it was last checked.
 */
export function PlaceTab({
  place,
  draft,
  me,
  onEdit,
  onTool,
  onOpen,
}: {
  readonly place: ConsolePlace;
  readonly draft: Draft;
  readonly me: string | null;
  readonly onEdit: (edit: CuratorEdit) => void;
  readonly onTool: (tool: MapTool) => void;
  readonly onOpen: (placeId: string) => void;
}) {
  const translator = useTranslator();
  const { t, locale } = translator;
  const now = (attribute: string) => valueNow(place, draft, attribute);
  const from = (attribute: string) => (
    <From place={place} attribute={attribute} me={me} edited={draft.has(attribute)} />
  );
  const kind = textValue(now('kindId'));
  const status = (textValue(now('status')) || 'unknown') as PlaceStatus;
  const visit =
    typeof now('typicalVisitSeconds') === 'number' ? (now('typicalVisitSeconds') as number) : 0;
  const radius =
    typeof now('triggerRadiusMeters') === 'number' ? (now('triggerRadiusMeters') as number) : null;
  const entrances = pointsOf(now('entrances'));
  const location = pointOf(now('location'));
  const names = namesOf(place);
  const local = names.find((name) => name.local) ?? names[0];

  return (
    <>
      <Block title={t('console.place.main')}>
        <Form>
          <FormRow
            label={t('console.place.name')}
            control={
              <Group>
                {names.map((name) => (
                  <Tag key={name.locale} label={name.name} />
                ))}
              </Group>
            }
            from={local === undefined ? undefined : from(`name:${local.locale}`)}
          />
          <FormRow
            label={t('console.place.kind')}
            control={
              <Group>
                <Select
                  name={t('console.place.kind')}
                  value={kind}
                  icon={kindSign(kind)}
                  options={placeKinds
                    .map((one) => one.kindId)
                    .concat(kind === '' ? [] : [kind])
                    .filter((one, index, all) => all.indexOf(one) === index)
                    .map((one) => ({ value: one, label: kindName(t, one) }))}
                  onChange={(value) => {
                    onEdit({ attribute: 'kindId', value });
                  }}
                />
                <Seg
                  name={t('console.place.experience')}
                  items={[
                    { label: t('console.place.outside') },
                    { label: t('console.place.inside') },
                  ]}
                  chosen={now('experience') === 'inside' ? 1 : 0}
                  onChoose={(index) => {
                    onEdit({ attribute: 'experience', value: index === 1 ? 'inside' : 'outside' });
                  }}
                />
              </Group>
            }
            from={from('kindId')}
          />
          <FormRow
            label={t('console.place.status')}
            control={
              <Select
                name={t('console.place.status')}
                value={status}
                options={placeStatuses.map((one) => ({ value: one, label: t(STATUS_KEYS[one]) }))}
                onChange={(value) => {
                  onEdit({ attribute: 'status', value: value as PlaceStatus });
                }}
              />
            }
            from={from('status')}
          />
          <FormRow
            label={t('console.place.visit')}
            control={
              <Stepper
                name={t('console.place.visit')}
                value={t('console.place.visit-value', { minutes: Math.round(visit / 60) })}
                less={t('console.place.visit-shorter')}
                more={t('console.place.visit-longer')}
                atLeast={visit <= VISIT_STEP}
                atMost={visit >= VISIT_MOST}
                onLess={() => {
                  onEdit({
                    attribute: 'typicalVisitSeconds',
                    value: Math.max(VISIT_STEP, visit - VISIT_STEP),
                  });
                }}
                onMore={() => {
                  onEdit({
                    attribute: 'typicalVisitSeconds',
                    value: Math.min(VISIT_MOST, visit + VISIT_STEP),
                  });
                }}
              />
            }
            from={from('typicalVisitSeconds')}
          />
        </Form>
      </Block>
      <Block title={t('console.place.story')}>
        <Form>
          <FormRow
            label={t('console.place.radius')}
            control={
              <Group>
                <Stepper
                  name={t('console.place.radius')}
                  value={
                    radius === null
                      ? t('console.place.radius-rules')
                      : t('console.place.radius-value', { meters: radius })
                  }
                  less={t('console.place.radius-smaller')}
                  more={t('console.place.radius-larger')}
                  atLeast={radius !== null && radius <= RADIUS_STEP}
                  atMost={radius !== null && radius >= RADIUS_MOST}
                  onLess={() => {
                    onEdit({
                      attribute: 'triggerRadiusMeters',
                      value:
                        radius === null
                          ? RADIUS_FIRST
                          : Math.max(RADIUS_STEP, radius - RADIUS_STEP),
                    });
                  }}
                  onMore={() => {
                    onEdit({
                      attribute: 'triggerRadiusMeters',
                      value:
                        radius === null
                          ? RADIUS_FIRST
                          : Math.min(RADIUS_MOST, radius + RADIUS_STEP),
                    });
                  }}
                />
                {radius === null ? null : (
                  <Button
                    label={t('console.place.radius-rules')}
                    kind="quiet"
                    onClick={() => {
                      onEdit({ attribute: 'triggerRadiusMeters', value: null });
                    }}
                  />
                )}
                <Switch
                  name={t('console.place.manual')}
                  label={t('console.place.manual')}
                  on={now('manual') === true}
                  onToggle={(on) => {
                    onEdit({ attribute: 'manual', value: on });
                  }}
                />
              </Group>
            }
            from={from('triggerRadiusMeters')}
          />
          {place.isTerritory ? (
            <FormRow
              label={t('console.place.entrances')}
              control={
                <Group>
                  {entrances.length === 0 ? (
                    <Tag label={t('console.place.entrances-none')} is="warn" />
                  ) : (
                    <Strong>{String(entrances.length)}</Strong>
                  )}
                  <Button
                    label={t('console.place.entrance-add')}
                    kind="quiet"
                    icon="plus"
                    onClick={() => {
                      onTool('entrance');
                    }}
                  />
                  {entrances.length === 0 ? null : (
                    <Button
                      label={t('console.place.entrances-clear')}
                      kind="quiet"
                      icon="trash"
                      onClick={() => {
                        onEdit({ attribute: 'entrances', value: [] });
                      }}
                    />
                  )}
                </Group>
              }
              from={from('entrances')}
            />
          ) : null}
        </Form>
      </Block>
      <Block title={t('console.place.parking')} note={t('console.place.parking-note')}>
        <Form>
          {(['car', 'bicycle'] as const).map((mode) => {
            const point = pointOf(now(`parking:${mode}`));
            return (
              <FormRow
                key={mode}
                label={t(
                  mode === 'car' ? 'console.place.parking.car' : 'console.place.parking.bicycle',
                )}
                control={
                  <Group>
                    {point === null || location === null ? (
                      <Quiet>{t('console.place.parking-none')}</Quiet>
                    ) : (
                      <Strong>
                        {t('console.place.parking-at', { meters: metresBetween(location, point) })}
                      </Strong>
                    )}
                    <Button
                      label={t('console.place.parking-set')}
                      kind="quiet"
                      icon="pin"
                      onClick={() => {
                        onTool(mode);
                      }}
                    />
                    {point === null ? null : (
                      <Button
                        label={t('console.place.remove')}
                        kind="quiet"
                        icon="trash"
                        onClick={() => {
                          onEdit({ attribute: 'parking', travelMode: mode, value: null });
                        }}
                      />
                    )}
                  </Group>
                }
                {...(point === null ? {} : { from: from(`parking:${mode}`) })}
              />
            );
          })}
        </Form>
      </Block>
      <Block title={t('console.place.for-routes')}>
        <Form>
          {kind === 'venue' ? (
            <FormRow
              label={t('console.place.selected')}
              note={t('console.place.selected-note')}
              control={
                <Switch
                  name={t('console.place.selected')}
                  on={now('curatorSelected') === true}
                  onToggle={(on) => {
                    onEdit({ attribute: 'curatorSelected', value: on });
                  }}
                />
              }
              from={from('curatorSelected')}
            />
          ) : null}
          <FormRow
            label={t('console.place.key')}
            control={
              <Switch
                name={t('console.place.key')}
                on={now('keyPlace') !== null}
                onToggle={(on) => {
                  onEdit({ attribute: 'keyPlace', value: on });
                }}
              />
            }
            {...(place.attributes['keyPlace']?.setBy == null ? {} : { from: from('keyPlace') })}
          />
        </Form>
      </Block>
      {place.nested.length === 0 ? null : (
        <Block title={t('console.place.nested', { count: place.nested.length })}>
          <Tree
            root={{
              lead: <KindTile kind={kindSign(kind)} />,
              name: nameOf(names, locale),
              note: t('console.territory'),
            }}
            items={place.nested.map((nested, index) => ({
              lead: <Disc n={index + 1} />,
              name: nameOf(nested.names, locale),
              note: kindName(t, nested.kindId),
              onOpen: () => {
                onOpen(nested.placeId);
              },
            }))}
          />
        </Block>
      )}
    </>
  );
}
