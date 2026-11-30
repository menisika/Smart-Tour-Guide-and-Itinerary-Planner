import { View } from 'react-native';

import { Icon } from '../base/Icon';
import { Txt } from '../base/Txt';
import { Action } from '../controls/Action';
import type { IconName } from '../icons.generated';
import { FILL } from '../layout/face';
import { Raised } from '../layout/Raised';
import { Scrim } from '../layout/Scrim';
import { useTheme } from '../theme/theme';

const BADGE = 40;

export interface DialogProps {
  readonly title: string;
  /** What the question is about, in bold: the name of a Place. */
  readonly lead?: string;
  readonly text: string;
  readonly yes: string;
  readonly no: string;
  readonly icon?: IconName;
  readonly onYes?: () => void;
  readonly onNo?: () => void;
}

/**
 * A question that waits for an answer: "Are you at this place?" (OUT-4;
 * design/system/parts/sheets.js, `dialog`). On iOS it is a pane of glass at
 * the bottom, within reach of a thumb; on Android a Material dialog in the
 * middle, its answers at the end of the row.
 */
export function Dialog({
  title,
  lead,
  text,
  yes,
  no,
  icon = 'question',
  onYes,
  onNo,
}: DialogProps) {
  const theme = useTheme();
  const { space } = theme;
  const android = theme.system === 'android';
  return (
    <View style={[FILL, { justifyContent: android ? 'center' : 'flex-end' }]}>
      <Scrim />
      <Raised
        role="alertdialog"
        aria-label={title}
        corner="sheet"
        level="md3"
        style={{
          marginHorizontal: android ? space[24] : space[16],
          marginBottom: android ? 0 : space[24],
          paddingTop: android ? space[24] : space[20],
          paddingHorizontal: android ? space[24] : space[20],
          paddingBottom: android ? space[24] : space[16],
        }}
      >
        <View
          style={{
            width: BADGE,
            height: BADGE,
            marginBottom: space[12],
            borderRadius: theme.radius.full,
            backgroundColor: theme.color.okTint,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Icon name={icon} tone="accentInk" />
        </View>
        <Txt type="title" role="heading" aria-level={2}>
          {title}
        </Txt>
        {lead === undefined ? null : (
          <Txt type="bodyStrong" tone="ink2" style={{ marginTop: space[6] }}>
            {lead}
          </Txt>
        )}
        <Txt type="body" tone="ink2" style={{ marginTop: space[6] }}>
          {text}
        </Txt>
        <View
          style={{
            flexDirection: android ? 'row-reverse' : 'column',
            flexWrap: android ? 'wrap' : 'nowrap',
            alignItems: android ? 'center' : 'stretch',
            gap: space[8],
            marginTop: space[16],
          }}
        >
          {/* In a row each answer is as wide as its words. */}
          <View style={android ? null : { alignSelf: 'stretch' }}>
            <Action label={yes} {...(onYes === undefined ? {} : { onPress: onYes })} />
          </View>
          <View style={android ? null : { alignSelf: 'center' }}>
            <Action label={no} kind="plain" {...(onNo === undefined ? {} : { onPress: onNo })} />
          </View>
        </View>
      </Raised>
    </View>
  );
}
