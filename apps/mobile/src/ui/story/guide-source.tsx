import type { ReactNode } from 'react';
import { View } from 'react-native';

import { Txt } from '../base/Txt';
import { weight } from '../layout/face';
import { useTheme } from '../theme/theme';

const TERM_WIDTH = 84;
const QUOTE_RULE = 3;

/**
 * Where a sentence of a Story comes from, one tap away (KNW-16;
 * design/system/parts/story.js, `source`): the sentence itself, then the
 * work, the revision and the licence, and the way to say that it is wrong.
 */
export function Source({
  quote,
  lang,
  rows,
  actions,
}: {
  readonly quote: string;
  /** The language of the sentence, where it is not the interface's. */
  readonly lang?: string;
  /** What the sentence comes from, a term and its value to a row. */
  readonly rows: readonly { readonly term: string; readonly value: string }[];
  readonly actions?: ReactNode;
}) {
  const theme = useTheme();
  const { space } = theme;
  return (
    <View>
      <View style={{ paddingLeft: space[12] }}>
        <View
          aria-hidden
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            bottom: 0,
            width: QUOTE_RULE,
            backgroundColor: theme.color.accent,
          }}
        />
        <Txt type="guideBody" {...(lang === undefined ? {} : { lang })}>
          {quote}
        </Txt>
      </View>
      <View role="list" style={{ marginTop: space[16] }}>
        {rows.map((row, index) => (
          <View
            // A sentence may rest on several sources: their rows repeat the same terms.
            key={`${String(index)}|${row.term}`}
            role="listitem"
            style={{
              flexDirection: 'row',
              gap: space[12],
              paddingVertical: space[6],
              borderTopWidth: 0.5,
              borderTopColor: theme.color.rule,
            }}
          >
            <Txt type="caption" tone="ink2" style={[weight(500), { width: TERM_WIDTH }]}>
              {row.term}
            </Txt>
            <Txt type="guideNote" style={{ flex: 1, minWidth: 0 }}>
              {row.value}
            </Txt>
          </View>
        ))}
      </View>
      {actions === undefined ? null : (
        <View style={{ gap: space[4], marginTop: space[16] }}>{actions}</View>
      )}
    </View>
  );
}
