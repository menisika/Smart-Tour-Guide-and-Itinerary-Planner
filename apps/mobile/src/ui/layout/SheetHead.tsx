import type { ReactNode } from 'react';
import { View } from 'react-native';

import { Txt } from '../base/Txt';
import { useTheme } from '../theme/theme';
import { weight } from './face';

/** The head of a sheet: what the sheet is for, and what stands at its end. */
export function SheetHead({
  title,
  note,
  trailing,
}: {
  readonly title: string;
  readonly note?: string;
  readonly trailing?: ReactNode;
}) {
  const { space } = useTheme();
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: space[12],
        marginTop: space[2],
        marginBottom: space[12],
      }}
    >
      <View style={{ flex: 1, minWidth: 0 }}>
        <Txt type="title" role="heading" aria-level={2}>
          {title}
        </Txt>
        {note === undefined ? null : (
          <Txt type="label" tone="ink2" style={[weight(500), { marginTop: space[2] }]}>
            {note}
          </Txt>
        )}
      </View>
      {trailing}
    </View>
  );
}
