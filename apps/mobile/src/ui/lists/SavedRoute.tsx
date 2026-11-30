import type { ReactNode } from 'react';
import { View } from 'react-native';

import { Icon } from '../base/Icon';
import { Touch } from '../base/Touch';
import { Txt } from '../base/Txt';
import { useTheme } from '../theme/theme';

export interface SavedRouteProps {
  /** The Route's own line on the map, as a small picture. */
  readonly map: ReactNode;
  /** What was asked for. */
  readonly title: string;
  /** "14:00 — 16:45", in the timetable's numerals. */
  readonly times: string;
  /** "11 places · 5.7 km". */
  readonly facts: string;
  /** A line in the accent under the facts. */
  readonly note?: string;
  readonly onPress?: () => void;
}

const MAP = 104;

/**
 * A Route in the collection (EDT-6), or a past Outing (ACC-10;
 * design/system/parts/lists.js, `saved`): its line on the map, what was asked
 * for, its two times and its measures.
 */
export function SavedRoute({ map, title, times, facts, note, onPress }: SavedRouteProps) {
  const theme = useTheme();
  const { color, space } = theme;
  return (
    <Touch
      {...(onPress === undefined ? {} : { onPress })}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: space[12],
        padding: space[8],
        borderRadius: theme.radius.card,
        backgroundColor: color.surface2,
        ...(theme.scheme === 'sun' ? { boxShadow: `inset 0 0 0 1.5px ${color.ink}` } : {}),
      }}
    >
      <View
        aria-hidden
        style={{
          width: MAP,
          height: MAP,
          borderRadius: theme.radius.m,
          overflow: 'hidden',
          boxShadow: theme.lift.thumb,
        }}
      >
        {map}
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Txt type="row" numberOfLines={2}>
          {title}
        </Txt>
        <Txt type="clockM" numberOfLines={1} style={{ marginTop: space[4] }}>
          {times}
        </Txt>
        <Txt type="caption" tone="ink2" style={{ marginTop: space[2] }}>
          {facts}
        </Txt>
        {note === undefined ? null : (
          <Txt type="caption" tone="accentInk" style={{ marginTop: space[2] }}>
            {note}
          </Txt>
        )}
      </View>
      <Icon name="chevronRight" tone="ink3" size={18} />
    </Touch>
  );
}
