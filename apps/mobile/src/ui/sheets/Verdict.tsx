import { View } from 'react-native';

import { Icon } from '../base/Icon';
import { Txt } from '../base/Txt';
import type { IconName } from '../icons.generated';
import { weight } from '../layout/face';
import { useTheme } from '../theme/theme';
import type { ColorRole } from '../tokens.generated';

/** It fits; it is tight (it eats into the buffer of RTE-5); it does not fit. */
export type VerdictKind = 'ok' | 'warn' | 'stop';

const LOOK: Record<
  VerdictKind,
  { icon: IconName; ground: ColorRole; disc: ColorRole; ink: ColorRole }
> = {
  ok: { icon: 'check', ground: 'okTint', disc: 'accent', ink: 'onAccent' },
  warn: { icon: 'warning', ground: 'warnTint', disc: 'warnFill', ink: 'onWarn' },
  stop: { icon: 'alert', ground: 'stopTint', disc: 'stopFill', ink: 'onStop' },
};

const DISC = 22;
const MARK = 14;
/** The mark in the disc is drawn heavier than an icon beside words. */
const MARK_LINE = 3;
const PAD = 7;

/**
 * The verdict of the check (design/system/parts/route.js, `verdict`): said in
 * words, with an icon; the colour only repeats it.
 */
export function Verdict({
  kind,
  lead,
  rest,
}: {
  readonly kind: VerdictKind;
  /** The verdict: "Fits your 3 h". */
  readonly lead: string;
  /** What follows from it: "15 min to spare". */
  readonly rest: string;
}) {
  const theme = useTheme();
  const { space } = theme;
  const look = LOOK[kind];
  return (
    <View
      style={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        alignItems: 'center',
        rowGap: space[2],
        columnGap: space[8],
        padding: PAD,
        paddingRight: space[12],
        borderRadius: theme.radius.m,
        backgroundColor: theme.color[look.ground],
        ...(theme.scheme === 'sun' ? { boxShadow: `inset 0 0 0 1.5px ${theme.color.ink}` } : {}),
      }}
    >
      <View
        style={{
          width: DISC,
          height: DISC,
          borderRadius: theme.radius.full,
          backgroundColor: theme.color[look.disc],
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Icon name={look.icon} size={MARK} tone={look.ink} weight={MARK_LINE} />
      </View>
      <Txt type="labelStrong">{lead}</Txt>
      <Txt type="label" style={weight(500)}>
        {rest}
      </Txt>
    </View>
  );
}
