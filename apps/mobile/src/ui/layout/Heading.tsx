import { View } from 'react-native';

import { Txt } from '../base/Txt';
import { useTheme } from '../theme/theme';

/** The words that open a page: what it is about, in the timetable's voice. */
export function Heading({ title, note }: { readonly title: string; readonly note?: string }) {
  const { space } = useTheme();
  return (
    <View style={{ marginBottom: space[16] }}>
      <Txt type="titleL" role="heading" aria-level={1}>
        {title}
      </Txt>
      {note === undefined ? null : (
        <Txt type="body" tone="ink2" style={{ marginTop: space[6] }}>
          {note}
        </Txt>
      )}
    </View>
  );
}
