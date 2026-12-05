import type { InfeasibleReason, Relaxation } from '@promenade/contracts';
import { View } from 'react-native';

import { useTranslator } from '../../i18n/LocaleProvider';
import { Icon } from '../../ui/base/Icon';
import { Txt } from '../../ui/base/Txt';
import type { IconName } from '../../ui/icons.generated';
import { ruleAbove } from '../../ui/lists/ListTitle';
import { Figures } from '../../ui/route/Figures';
import { Variant, Variants } from '../../ui/route/Variants';
import { Banner } from '../../ui/states/Banner';
import { useTheme } from '../../ui/theme/theme';
import { relaxationText } from '../request/OptionsBody';
import { distanceText, durationText, timeSpanText } from '../request/say';
import { MeasureTable } from './MeasureTable';
import {
  chosenOption,
  measureRows,
  millisText,
  requestFacts,
  type Fact,
  type ShownEntry,
} from './shown-run';
import { Timeline } from '../request/Timeline';

/**
 * One request of a run, as the page reads it (S1.1-10): what it asked, how
 * long the planning took, and what it was answered — the measures of the
 * Routes offered (S1.1-11), the Routes with the stops of the one looked at in
 * order, each with its time and why it is there; or why nothing fitted and
 * the ways out the planner named; or the code the request was refused with.
 * The measures stand right after the timings, where the panel of the run
 * compared with has them too, so that the two tables are read side by side.
 */

const REASON_ICONS: Record<InfeasibleReason, IconName> = {
  'no-path': 'route',
  'budget-below-travel': 'timer',
  'all-closed': 'clock',
  'pinned-do-not-fit': 'tack',
  'nothing-fits': 'timer',
};

const RELAXATION_ICONS: Record<Relaxation['relax'], IconName> = {
  'time-budget': 'plus',
  'start-time': 'clock',
  'allow-inside': 'door',
  'include-unknown-hours': 'question',
  dealbreaker: 'shield',
  'pinned-place': 'tack',
  break: 'cup',
};

/** The column of the names of the lines of a table of facts, with their signs. */
const FACT_LABEL = 116;
const RELAXATION_SIGN = 18;
/** The sign before the name of a line, of a measure and of a part. */
const LABEL_SIGN = 16;

/**
 * The title over a part of the request, flush with what it heads: the title
 * of a list of settings stands in from the edge of its card, and these parts
 * have none. It is a name, so it is set in the ink of names, with its sign.
 */
function PartTitle({ icon, children }: { readonly icon: IconName; readonly children: string }) {
  const { space } = useTheme();
  return (
    <View
      style={{ flexDirection: 'row', alignItems: 'center', gap: space[6], marginBottom: space[8] }}
    >
      <Icon name={icon} tone="inkLabel" size={LABEL_SIGN} />
      <Txt type="labelStrong" tone="inkLabel" role="heading" aria-level={3} style={{ flex: 1 }}>
        {children}
      </Txt>
    </View>
  );
}

/**
 * What a request asked, as a table. Three things are told apart by colour,
 * weight and size: the name of each line with its sign at the left, in the
 * ink of names; the value asked for, in the ink of text and heavier; and what
 * else is said of it under the value, in the second ink.
 */
function FactTable({ label, facts }: { readonly label: string; readonly facts: readonly Fact[] }) {
  const theme = useTheme();
  const { space } = theme;
  return (
    <View role="list" aria-label={label}>
      {facts.map((fact, index) => (
        <View
          key={fact.label}
          role="listitem"
          style={[
            { flexDirection: 'row', gap: space[12], paddingVertical: space[10] },
            ruleAbove(theme, index === 0),
          ]}
        >
          <View
            style={{
              width: FACT_LABEL,
              flexDirection: 'row',
              alignItems: 'center',
              gap: space[6],
              alignSelf: 'flex-start',
              paddingTop: space[2],
            }}
          >
            <Icon name={fact.icon} tone="inkLabel" size={LABEL_SIGN} />
            <Txt type="label" tone="inkLabel" style={{ flexShrink: 1 }}>
              {fact.label}
            </Txt>
          </View>
          <View style={{ flex: 1, minWidth: 0, gap: space[2] }}>
            <Txt type="row">{fact.value}</Txt>
            {fact.note === undefined || fact.note === '' ? null : (
              <Txt type="body" tone="ink2">
                {fact.note}
              </Txt>
            )}
          </View>
        </View>
      ))}
    </View>
  );
}

export interface EntryDetailProps {
  readonly shown: ShownEntry;
  /** How many requests the run has: "request 3 of 10". */
  readonly count: number;
  /** The option looked at. */
  readonly chosen: number;
  readonly onChoose: (optionNumber: number) => void;
  /** The time zone of the city: every clock time of the request is in it. */
  readonly timeZone: string;
  /** The request differs from the one at the same place of the run it is compared with. */
  readonly differs?: boolean;
}

export function EntryDetail({
  shown,
  count,
  chosen,
  onChoose,
  timeZone,
  differs = false,
}: EntryDetailProps) {
  const translator = useTranslator();
  const { t } = translator;
  const { space } = useTheme();
  const { entry, outcome, offer, options } = shown;
  const response = entry.response;
  const looked = chosenOption(options, chosen);
  const budget = entry.request.durationSeconds;
  const measured = measureRows(translator, shown, chosen);

  return (
    <View style={{ gap: space[20] }}>
      <View style={{ gap: space[4] }}>
        <Txt type="label" tone="inkLabel">
          {t('runs.request.of', { number: entry.position + 1, count })}
        </Txt>
        <Txt type="title" role="heading" aria-level={2}>
          {entry.label}
        </Txt>
      </View>

      {differs ? (
        <Banner icon="swap" lead={t('runs.differs')} rest={t('runs.differs.note')} tone="warn" />
      ) : null}

      <View>
        <PartTitle icon="list">{t('runs.asked')}</PartTitle>
        <FactTable
          label={t('runs.asked')}
          facts={requestFacts(translator, entry.request, timeZone)}
        />
      </View>

      {entry.timings === null ? null : (
        <View>
          <PartTitle icon="gauge">{t('runs.timings')}</PartTitle>
          <Figures
            items={[
              {
                icon: 'layers',
                label: t('runs.timing.prepare'),
                value: millisText(translator, entry.timings.prepareMillis),
              },
              {
                icon: 'route',
                label: t('runs.timing.plan'),
                value: millisText(translator, entry.timings.planMillis),
              },
              {
                icon: 'timer',
                label: t('runs.timing.total'),
                value: millisText(translator, entry.timings.totalMillis),
              },
            ]}
          />
        </View>
      )}

      {measured.length === 0 ? null : (
        <View>
          <PartTitle icon="bars">{t('runs.measures')}</PartTitle>
          <MeasureTable rows={measured} />
        </View>
      )}

      {outcome === 'refused' ? (
        <Banner
          icon="alert"
          lead={t('runs.outcome.refused')}
          rest={`${translator.error(entry.errorCode ?? '')} ${t('runs.refused.code', {
            code: entry.errorCode ?? '',
          })}`}
          tone="stop"
        />
      ) : null}

      {outcome === 'no-further-option' ? (
        <Txt type="body" tone="ink2" role="status">
          {t('planning.no-further-option')}
        </Txt>
      ) : null}

      {outcome === 'infeasible' && response !== null && response.answer.outcome === 'infeasible' ? (
        <View style={{ gap: space[12] }}>
          <Banner
            icon={REASON_ICONS[response.answer.reason]}
            lead={t(`options.infeasible.${response.answer.reason}`)}
            rest={t(`planning.infeasible.${response.answer.reason}`)}
            tone="warn"
          />
          <View>
            <PartTitle icon="swap">{t('runs.relaxations')}</PartTitle>
            {response.answer.relaxations.length === 0 ? (
              <Txt type="body" tone="ink2">
                {t('runs.relaxations.none')}
              </Txt>
            ) : (
              <View role="list" aria-label={t('runs.relaxations')}>
                {response.answer.relaxations.map((relaxation, index) => {
                  const { label, note } = relaxationText(translator, relaxation, {
                    budgetSeconds: budget,
                    startAt: response.startAt,
                    timeZone,
                    places: offer?.places ?? new Map(),
                  });
                  return (
                    <View
                      key={index}
                      role="listitem"
                      style={{
                        flexDirection: 'row',
                        alignItems: 'flex-start',
                        gap: space[10],
                        paddingVertical: space[6],
                      }}
                    >
                      <View style={{ marginTop: space[2] }}>
                        <Icon
                          name={RELAXATION_ICONS[relaxation.relax]}
                          tone="ink2"
                          size={RELAXATION_SIGN}
                        />
                      </View>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Txt type="body">{label}</Txt>
                        {note === undefined ? null : (
                          <Txt type="caption" tone="ink2">
                            {note}
                          </Txt>
                        )}
                      </View>
                    </View>
                  );
                })}
              </View>
            )}
          </View>
        </View>
      ) : null}

      {outcome === 'options' && response !== null ? (
        <View>
          <PartTitle icon="route">
            {t('options.kicker', {
              count: options.length,
              time: translator.time(response.checkedAt * 1000, timeZone),
            })}
          </PartTitle>
          <Variants label={t('options.name')}>
            {options.map((option) => (
              <Variant
                key={option.optionNumber}
                name={t(`planning.character.${option.character}`)}
                why={t(`options.character.${option.character}`)}
                times={timeSpanText(translator.locale, option.startAt, option.finishAt, timeZone)}
                facts={t('options.facts', {
                  places: t('options.places', { count: option.stops.length }),
                  distance: distanceText(translator, option.walkMeters),
                })}
                reserve={t('options.reserve', {
                  duration: durationText(
                    t,
                    Math.max(0, budget - (option.finishAt - option.startAt)),
                  ),
                })}
                places={option.stops.map((stop) => ({
                  kind: stop.type === 'break' ? 'cup' : (stop.place?.kindId ?? 'building'),
                }))}
                chosen={option.optionNumber === looked?.optionNumber}
                onPress={() => {
                  onChoose(option.optionNumber);
                }}
              />
            ))}
          </Variants>
        </View>
      ) : null}

      {looked === null ? null : (
        <View>
          <PartTitle icon="pin">
            {t('runs.stops', { character: t(`planning.character.${looked.character}`) })}
          </PartTitle>
          <Timeline
            label={t('options.stops')}
            option={looked}
            timeZone={timeZone}
            startWord={t('options.leave')}
            finishWord={t('options.return')}
          />
        </View>
      )}
    </View>
  );
}
