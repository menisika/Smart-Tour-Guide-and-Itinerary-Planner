import { offeredTravelModes, type CityListing, type LocalizedName } from '@promenade/contracts';
import { ScrollView } from 'react-native';

import { useTranslator, type Translator } from '../../i18n/LocaleProvider';
import { Txt } from '../../ui/base/Txt';
import { Options } from '../../ui/controls/Options';
import type { IconName } from '../../ui/icons.generated';
import { Over } from '../../ui/layout/Over';
import { useTheme } from '../../ui/theme/theme';
import type { FinishChoice, RequestForm, StartChoice, Where } from './request-form';

/**
 * The choices the rows of the request open, each in a sheet that rises over
 * the form and waits: where the Outing is, where the Route starts, where it
 * ends, and the Travel Mode.
 */

/** A name in words, and the language it is in, for a screen reader. */
export interface ShownName {
  readonly name: string;
  readonly lang: string;
}

/**
 * The name of a city or of an area in the language of the interface where
 * the data has it, then in another variant of that language, then its first
 * name — the local one (`PLC-8`, `I18N-2`); its identifier when the data
 * names it in no language.
 */
export function nameIn(
  names: readonly LocalizedName[],
  locale: string,
  identifier: string,
): ShownName {
  const wanted = locale.toLowerCase();
  const language = wanted.split('-')[0];
  const found =
    names.find((one) => one.locale.toLowerCase() === wanted) ??
    names.find((one) => one.locale.toLowerCase().split('-')[0] === language) ??
    names[0];
  return found === undefined
    ? { name: identifier, lang: locale }
    : { name: found.name, lang: found.locale };
}

/** The name of a city of the listing, or its identifier when the listing does not hold it. */
export function cityName(
  cities: readonly CityListing[],
  cityId: string,
  locale: string,
): ShownName {
  return nameIn(cities.find((city) => city.cityId === cityId)?.names ?? [], locale, cityId);
}

/** Where the Outing is, in words, and the language they are in. */
function whereName(
  { t, locale }: Translator,
  where: Where,
  cities: readonly CityListing[],
): ShownName {
  switch (where.kind) {
    case 'near-me':
      return { name: t('request.where.nearMe'), lang: locale };
    case 'city':
      return cityName(cities, where.cityId, locale);
    case 'area': {
      const areas = cities.find((city) => city.cityId === where.cityId)?.areas ?? [];
      const area = areas.find((one) => one.areaId === where.areaId);
      return nameIn(area?.names ?? [], locale, where.areaId);
    }
  }
}

/**
 * Where the Outing is, in words: around the person, or the name of the city
 * or of its area in the language of the interface.
 */
export function whereText(
  translator: Translator,
  where: Where,
  cities: readonly CityListing[],
): string {
  return whereName(translator, where, cities).name;
}

/**
 * The sign of where the Outing is, as the sheets of the start and the finish
 * sign the same things: around the person is their position, a city or an
 * area of it is a place on the map.
 */
const WHERE_SIGNS: Record<Where['kind'], IconName> = {
  'near-me': 'locate',
  city: 'map',
  area: 'map',
};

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
  const translator = useTranslator();
  const { t, locale } = translator;
  const { space } = useTheme();
  const choices: { readonly where: Where; readonly note?: string }[] = [
    { where: { kind: 'near-me' } },
    ...cities.flatMap((city) => [
      { where: { kind: 'city', cityId: city.cityId } as const },
      ...city.areas.map((area) => ({
        where: { kind: 'area', cityId: city.cityId, areaId: area.areaId } as const,
        // An area is told apart from one of the same name in another city by its city.
        note: nameIn(city.names, locale, city.cityId).name,
      })),
    ]),
  ];
  const named = choices.map((choice) => whereName(translator, choice.where, cities));

  return (
    <Over
      label={t('request.where')}
      title={t('request.where')}
      closeLabel={t('request.close')}
      onClose={onClose}
    >
      <ScrollView showsVerticalScrollIndicator={false}>
        <Options
          name={t('request.where')}
          langs={named.map((one) => one.lang)}
          items={choices.map((choice, index) => ({
            label: named[index]?.name ?? '',
            icon: WHERE_SIGNS[choice.where.kind],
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
 * Where the Route starts, or where it ends (`RTE-1`) — the choice of the row
 * pressed: at the person's position, or at a point picked on the map; the
 * finish may also be the start. Choosing a point closes the sheet and hands
 * the map to the person. Each choice has one name, here and in the row of
 * the form: a start still to be picked is already the point on the map.
 */
export function EndChoice({
  end,
  form,
  onStart,
  onFinish,
  onClose,
}: {
  /** Which end of the Route is being chosen. */
  readonly end: 'start' | 'finish';
  readonly form: RequestForm;
  /** `position`, or `picked` to pick the start on the map. */
  readonly onStart: (kind: Exclude<StartChoice['kind'], 'unset'>) => void;
  readonly onFinish: (kind: FinishChoice['kind']) => void;
  readonly onClose: () => void;
}) {
  const { t } = useTranslator();
  const name = t(end === 'start' ? 'request.start' : 'request.finish');
  const start = form.start.kind === 'unset' ? 'picked' : form.start.kind;

  return (
    <Over label={name} title={name} closeLabel={t('request.close')} onClose={onClose}>
      {end === 'start' ? (
        <Options
          name={name}
          items={[
            { label: t('request.end.position'), icon: 'locate' },
            { label: t('request.end.picked'), icon: 'map' },
          ]}
          chosen={STARTS.findIndex((kind) => kind === start)}
          onChoose={(index) => {
            const kind = STARTS[index];
            if (kind !== undefined) onStart(kind);
          }}
        />
      ) : (
        <Options
          name={name}
          items={[
            { label: t('request.end.same'), icon: 'pin' },
            { label: t('request.end.position'), icon: 'locate' },
            { label: t('request.end.picked'), icon: 'map' },
          ]}
          chosen={FINISHES.findIndex((kind) => kind === form.finish.kind)}
          onChoose={(index) => {
            const kind = FINISHES[index];
            if (kind !== undefined) onFinish(kind);
          }}
        />
      )}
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
    <Over
      label={t('request.travelMode')}
      title={t('request.travelMode')}
      closeLabel={t('request.close')}
      onClose={onClose}
    >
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
