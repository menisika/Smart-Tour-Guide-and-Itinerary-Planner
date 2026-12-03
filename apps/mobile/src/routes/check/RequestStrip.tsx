import { View } from 'react-native';

import { useTranslator } from '../../i18n/LocaleProvider';
import { Touch } from '../../ui/base/Touch';
import { Txt } from '../../ui/base/Txt';
import { useTheme } from '../../ui/theme/theme';
import type { ColorRole } from '../../ui/tokens.generated';
import type { EntryOutcome } from './shown-run';

/** The disc of a request: the size of a stop's number on the chart of a Route, and a little more. */
const DISC = 32;

export interface StripItem {
  readonly position: number;
  readonly label: string;
  readonly outcome: EntryOutcome;
}

/**
 * The requests of a run as a row of numbered discs, one tap each: the one
 * shown is filled; one nothing fitted is tinted as a warning, one that was
 * refused as a stop. The colour repeats what the name of each says.
 */
export function RequestStrip({
  items,
  chosen,
  onChoose,
}: {
  readonly items: readonly StripItem[];
  /** The position of the request shown. */
  readonly chosen: number;
  readonly onChoose: (position: number) => void;
}) {
  const { t } = useTranslator();
  const theme = useTheme();
  const { color, space } = theme;
  const looks: Record<EntryOutcome, { ground: ColorRole; edge: ColorRole; ink: ColorRole }> = {
    options: { ground: 'surface2', edge: 'surface2', ink: 'ink' },
    'no-further-option': { ground: 'surface2', edge: 'surface2', ink: 'ink' },
    infeasible: { ground: 'warnTint', edge: 'warn', ink: 'ink' },
    refused: { ground: 'stopTint', edge: 'stop', ink: 'ink' },
  };

  return (
    <View
      role="radiogroup"
      aria-label={t('runs.requests')}
      style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: space[2], rowGap: space[2] }}
    >
      {items.map((item) => {
        const on = item.position === chosen;
        const look = looks[item.outcome];
        return (
          <Touch
            key={item.position}
            role="radio"
            aria-checked={on}
            aria-label={t(`runs.request.${item.outcome}`, {
              number: item.position + 1,
              label: item.label,
            })}
            onPress={() => {
              onChoose(item.position);
            }}
            style={{
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: theme.radius.full,
            }}
          >
            <View
              style={{
                width: DISC,
                height: DISC,
                borderRadius: theme.radius.full,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: on ? color.ink : color[look.ground],
                borderWidth: 1.5,
                borderColor: on ? color.ink : color[look.edge],
              }}
            >
              <Txt type="numeral" tone={on ? 'surface' : look.ink}>
                {item.position + 1}
              </Txt>
            </View>
          </Touch>
        );
      })}
    </View>
  );
}
