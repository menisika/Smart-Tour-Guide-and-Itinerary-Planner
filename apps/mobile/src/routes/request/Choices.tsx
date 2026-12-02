import { offeredTravelModes, type CityListing } from '@promenade/contracts';
import { ScrollView, View } from 'react-native';

import { useTranslator, type Translator } from '../../i18n/LocaleProvider';
import { Txt } from '../../ui/base/Txt';
import { Options } from '../../ui/controls/Options';
import { Over } from '../../ui/layout/Over';
import { SheetHead } from '../../ui/layout/SheetHead';
import { ListTitle } from '../../ui/lists/ListTitle';
import { useTheme } from '../../ui/theme/theme';
import type { FinishChoice, RequestForm, StartChoice, Where } from './request-form';

/**
 * The choices the rows of the request open, each in a sheet that rises over
 * the form and waits: where the Outing is, where the Route starts and ends,
 * and the Travel Mode.
 */

/**
 * Where the Outing is, in words. A city and an area are named by their
 * identifiers: the listing of cities carries no names yet.
 */
export function whereText(t: Translator['t'], where: Where): string {
  switch (where.kind) {
    case 'near-me':
      return t('request.where.nearMe');
    case 'city':
      return where.cityId;
    case 'area':
      return where.areaId;
  }
}

function sameWhere(a: Where, b: Where): boolean {
  if (a.kind === 'near-me' || b.kind === 'near-me') return a.kind === b.kind;
  if (a.cityId !== b.cityId) return false;
  return a.kind === 'area' ? b.kind === 'area' && a.areaId === b.areaId : b.kind === 'city';
}

/** Where the Outing is: around the person, or a city with published data, or one of its areas. */
export function WhereChoice({
  where,
  cities,
  loading,
  onChoose,
  onClose,
}: {
  readonly where: Where;
  /** The cities a Route can be asked for in. */
  readonly cities: readonly CityListing[];
  /** The list of cities has not arrived yet. */
  readonly loading: boolean;
  readonly onChoose: (where: Where) => void;
  readonly onClose: () => void;
}) {
  const { t } = useTranslator();
  const { space } = useTheme();
  const choices: { readonly where: Where; readonly note?: string }[] = [
    { where: { kind: 'near-me' } },
    ...cities.flatMap((city) => [
      { where: { kind: 'city', cityId: city.cityId } as const },
      ...city.areas.map((area) => ({
        where: { kind: 'area', cityId: city.cityId, areaId: area.areaId } as const,
        note: city.cityId,
      })),
    ]),
  ];

  return (
    <Over label={t('request.where')} closeLabel={t('request.close')} onClose={onClose}>
      <SheetHead title={t('request.where')} />
      <ScrollView showsVerticalScrollIndicator={false}>
        <Options
          name={t('request.where')}
          items={choices.map((choice) => ({
            label: whereText(t, choice.where),
            ...(choice.note === undefined ? {} : { note: choice.note }),
          }))}
          chosen={choices.findIndex((choice) => sameWhere(choice.where, where))}
          onChoose={(index) => {
            const choice = choices[index];
            if (choice !== undefined) onChoose(choice.where);
          }}
        />
        {loading ? (
          <Txt type="caption" tone="ink2" role="status" style={{ marginTop: space[8] }}>
            {t('request.where.loading')}
          </Txt>
        ) : null}
      </ScrollView>
    </Over>
  );
}

const STARTS = ['position', 'picked'] as const;
const FINISHES = ['same', 'position', 'picked'] as const;

/**
 * Where the Route starts and where it ends (`RTE-1`): at the person's
 * position, or at a point picked on the map; the finish may be the start.
 * Choosing a point closes the sheet and hands the map to the person.
 */
export function EndsChoice({
  form,
  onStart,
  onFinish,
  onClose,
}: {
  readonly form: RequestForm;
  /** `position`, or `picked` to pick the start on the map. */
  readonly onStart: (kind: Exclude<StartChoice['kind'], 'unset'>) => void;
  readonly onFinish: (kind: FinishChoice['kind']) => void;
  readonly onClose: () => void;
}) {
  const { t } = useTranslator();
  const { space } = useTheme();
  const point = (isPicked: boolean) => t(isPicked ? 'request.end.picked' : 'request.end.pick');

  return (
    <Over label={t('request.ends.title')} closeLabel={t('request.close')} onClose={onClose}>
      <SheetHead title={t('request.ends.title')} />
      <ScrollView showsVerticalScrollIndicator={false}>
        <ListTitle>{t('request.start')}</ListTitle>
        <Options
          name={t('request.start')}
          items={[
            { label: t('request.end.position') },
            { label: point(form.start.kind === 'picked') },
          ]}
          chosen={STARTS.findIndex((kind) => kind === form.start.kind)}
          onChoose={(index) => {
            const kind = STARTS[index];
            if (kind !== undefined) onStart(kind);
          }}
        />
        <View style={{ height: space[16] }} />
        <ListTitle>{t('request.finish')}</ListTitle>
        <Options
          name={t('request.finish')}
          items={[
            { label: t('request.end.same') },
            { label: t('request.end.position') },
            { label: point(form.finish.kind === 'picked') },
          ]}
          chosen={FINISHES.findIndex((kind) => kind === form.finish.kind)}
          onChoose={(index) => {
            const kind = FINISHES[index];
            if (kind !== undefined) onFinish(kind);
          }}
        />
      </ScrollView>
    </Over>
  );
}

/**
 * The Travel Mode (`RTE-1`): the modes a request may ask for today, which
 * until S4 is "on foot" alone. The list is that of `contracts`, so a mode
 * appears here the day it is offered.
 */
export function TravelModeChoice({
  form,
  onChoose,
  onClose,
}: {
  readonly form: RequestForm;
  readonly onChoose: (travelMode: RequestForm['travelMode']) => void;
  readonly onClose: () => void;
}) {
  const { t } = useTranslator();
  return (
    <Over label={t('request.travelMode')} closeLabel={t('request.close')} onClose={onClose}>
      <SheetHead title={t('request.travelMode')} />
      <Options
        name={t('request.travelMode')}
        items={offeredTravelModes.map((mode) => ({ label: t(`request.travelMode.${mode}`) }))}
        chosen={offeredTravelModes.findIndex((mode) => mode === form.travelMode)}
        onChoose={(index) => {
          const mode = offeredTravelModes[index];
          if (mode !== undefined) onChoose(mode);
        }}
      />
    </Over>
  );
}
