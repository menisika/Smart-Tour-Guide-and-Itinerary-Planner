import type { RouteRun } from '@promenade/contracts';
import { View } from 'react-native';

import { useTranslator } from '../../i18n/LocaleProvider';
import { Icon } from '../../ui/base/Icon';
import { Txt } from '../../ui/base/Txt';
import type { IconName } from '../../ui/icons.generated';
import { ruleAbove } from '../../ui/lists/ListTitle';
import { useTheme } from '../../ui/theme/theme';
import { measureTexts, runMeasures, type MeasureRow, type MeasureTexts } from './shown-run';

/**
 * The measures of a run (S1.1-11), as tables read down their columns: in
 * each column one measure — the share of the time asked for an option uses,
 * its stops an hour, the share of them visited inside and of them another
 * option holds too. The run compared with draws its own beside them, so that
 * the two are read side by side.
 */

/** The columns: which measure, its sign and its name. */
const COLUMNS: readonly {
  readonly key: keyof MeasureTexts;
  readonly icon: IconName;
  readonly label:
    'runs.measure.time' | 'runs.measure.pace' | 'runs.measure.inside' | 'runs.measure.repeated';
}[] = [
  { key: 'timeUsed', icon: 'timer', label: 'runs.measure.time' },
  { key: 'stopsPerHour', icon: 'pin', label: 'runs.measure.pace' },
  { key: 'inside', icon: 'door', label: 'runs.measure.inside' },
  { key: 'repeated', icon: 'merge', label: 'runs.measure.repeated' },
];

/** The column of the names of the options. */
const NAME_COLUMN = 112;
/** The sign over the name of a measure. */
const SIGN = 14;

interface TableRow {
  readonly key: string;
  readonly texts: MeasureTexts;
  /** The option the row is of, by its character; a table of one row of a whole run has none. */
  readonly name?: string;
  /** The option looked at, set in the accent. */
  readonly chosen?: boolean;
}

/** The table: the names of the measures with their signs, then a row each, under a hairline. */
function Table({ label, rows }: { readonly label: string; readonly rows: readonly TableRow[] }) {
  const { t } = useTranslator();
  const theme = useTheme();
  const { space } = theme;
  const named = rows.some((row) => row.name !== undefined);
  const cell = { flex: 1, minWidth: 0, alignItems: 'flex-end' } as const;

  return (
    <View role="table" aria-label={label}>
      <View
        role="row"
        style={{
          flexDirection: 'row',
          alignItems: 'flex-end',
          gap: space[8],
          paddingBottom: space[6],
        }}
      >
        {named ? (
          <View role="columnheader" style={{ width: NAME_COLUMN }}>
            <Txt type="caption" tone="inkLabel">
              {t('runs.measure.option')}
            </Txt>
          </View>
        ) : null}
        {COLUMNS.map((column) => (
          <View key={column.key} role="columnheader" style={[cell, { gap: space[2] }]}>
            <Icon name={column.icon} tone="inkLabel" size={SIGN} />
            <Txt type="caption" tone="inkLabel" style={{ textAlign: 'right' }}>
              {t(column.label)}
            </Txt>
          </View>
        ))}
      </View>
      {rows.map((row) => (
        <View
          key={row.key}
          role="row"
          style={[
            {
              flexDirection: 'row',
              alignItems: 'baseline',
              gap: space[8],
              paddingVertical: space[8],
            },
            ruleAbove(theme, false),
          ]}
        >
          {named ? (
            <View role="rowheader" style={{ width: NAME_COLUMN }}>
              <Txt
                type={row.chosen === true ? 'bodyStrong' : 'body'}
                tone={row.chosen === true ? 'accentInk' : 'ink'}
                numberOfLines={2}
              >
                {row.name ?? ''}
              </Txt>
            </View>
          ) : null}
          {COLUMNS.map((column) => (
            <View key={column.key} role="cell" style={cell}>
              <Txt type="row" numberOfLines={1}>
                {row.texts[column.key]}
              </Txt>
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}

/**
 * The measures of the options of a request: an option to a row, by its
 * character, the one looked at in the accent, and under them what the
 * measures count.
 */
export function MeasureTable({ rows }: { readonly rows: readonly MeasureRow[] }) {
  const { t } = useTranslator();
  const { space } = useTheme();
  return (
    <View style={{ gap: space[8] }}>
      <Table
        label={t('runs.measures')}
        rows={rows.map(({ optionNumber, name, chosen, ...texts }) => ({
          key: String(optionNumber),
          name,
          chosen,
          texts,
        }))}
      />
      <Txt type="caption" tone="ink2">
        {t('runs.measures.note')}
      </Txt>
    </View>
  );
}

/**
 * The measures of a whole run, as their means over every option it offered:
 * under the name of the run, so that two runs are compared by four numbers
 * before any request is opened. Nothing for a run that offered no option.
 */
export function RunMeasures({ run }: { readonly run: RouteRun }) {
  const translator = useTranslator();
  const { t } = translator;
  const { space } = useTheme();
  const measures = runMeasures(run);
  if (measures === null) return null;
  const label = t('runs.measures.run', { count: measures.options });
  return (
    <View style={{ gap: space[4] }}>
      <Txt type="caption" tone="ink2">
        {label}
      </Txt>
      <Table label={label} rows={[{ key: 'run', texts: measureTexts(translator, measures) }]} />
    </View>
  );
}
