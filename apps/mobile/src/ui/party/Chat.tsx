import { TextInput, View } from 'react-native';

import { Icon } from '../base/Icon';
import { Pane } from '../base/Pane';
import { Touch } from '../base/Touch';
import { Txt } from '../base/Txt';
import { weighted } from '../player/type';
import { useTheme } from '../theme/theme';
import { Face } from './Face';

const SMALL_ICON = 12;
const WELL_ICON = 18;
const SEND_ICON = 20;
/** A line of the Chat takes at most this share of the width. */
const LINE_WIDTH = '86%';

/** What the system says ("Route recalculated"), or a message of a member. */
export type ChatLine =
  | { readonly event: string }
  | {
      /** The author; none for one's own message. */
      readonly from?: string;
      readonly text: string;
      readonly at: string;
      readonly mine?: boolean;
      /** The count of reactions, when there are any. */
      readonly reaction?: string;
      /** Not sent yet: why, in place of the time. */
      readonly waiting?: string;
    };

/** The Chat of a Party (parts/party.js, `chat`): messages, reactions, what the system says. */
export function Chat({
  lines,
  label,
}: {
  readonly lines: readonly ChatLine[];
  readonly label: string;
}) {
  const theme = useTheme();
  const { space, color } = theme;
  return (
    <View role="list" aria-label={label} style={{ gap: space[10] }}>
      {lines.map((line, index) =>
        'event' in line ? (
          <View
            key={index}
            role="listitem"
            style={{
              alignSelf: 'center',
              paddingVertical: space[2],
              paddingHorizontal: space[12],
              borderRadius: theme.radius.full,
              backgroundColor: color.surface2,
            }}
          >
            <Txt type="caption" tone="ink2" style={weighted(theme, 'caption', 'body')}>
              {line.event}
            </Txt>
          </View>
        ) : (
          <View
            key={index}
            role="listitem"
            style={{
              flexDirection: 'row',
              alignItems: 'flex-end',
              gap: space[8],
              maxWidth: LINE_WIDTH,
              alignSelf: line.mine === true ? 'flex-end' : 'flex-start',
              marginBottom: line.reaction === undefined ? 0 : space[10],
            }}
          >
            {line.from === undefined ? null : <Face name={line.from} />}
            <View
              style={{
                flexShrink: 1,
                paddingTop: space[8],
                paddingHorizontal: space[12],
                paddingBottom: space[6],
                borderRadius: theme.radius.m,
                backgroundColor: line.mine === true ? color.okTint : color.surface2,
              }}
            >
              {line.from === undefined ? null : (
                <Txt
                  type="caption"
                  tone="accentInk"
                  style={weighted(theme, 'caption', 'bodyStrong')}
                >
                  {line.from}
                </Txt>
              )}
              <Txt type="body">{line.text}</Txt>
              <View
                style={{
                  flexDirection: 'row',
                  justifyContent: 'flex-end',
                  alignItems: 'center',
                  gap: space[4],
                }}
              >
                {line.waiting === undefined ? null : (
                  <Icon name="sync" tone="ink2" size={SMALL_ICON} />
                )}
                <Txt type="micro" tone="ink2">
                  {line.waiting ?? line.at}
                </Txt>
              </View>
              {line.reaction === undefined ? null : (
                <View
                  style={{
                    position: 'absolute',
                    right: space[8],
                    bottom: -12,
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: space[2],
                    paddingVertical: space[2],
                    paddingHorizontal: space[6],
                    borderRadius: theme.radius.full,
                    backgroundColor: color.surface,
                    boxShadow: theme.lift.thumb,
                  }}
                >
                  <Icon name="like" tone="accentInk" size={SMALL_ICON} />
                  <Txt type="micro" style={weighted(theme, 'micro', 'bodyStrong')}>
                    {line.reaction}
                  </Txt>
                </View>
              )}
            </View>
          </View>
        ),
      )}
    </View>
  );
}

export interface ComposerProps {
  /** What the well says while empty; also its name. */
  readonly hint: string;
  /** What a screen reader says for the key that sends. */
  readonly send: string;
  /** Without a network: why it cannot be used (OUT-15). */
  readonly off?: string;
  readonly onSend?: () => void;
}

/** Where a message is written (parts/party.js, `composer`). */
export function Composer({ hint, send, off, onSend }: ComposerProps) {
  const theme = useTheme();
  const { space } = theme;
  const side = theme.size.control;
  return (
    <Pane
      kind="regular"
      corner="full"
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: space[6],
        paddingVertical: space[4],
        paddingRight: space[4],
        paddingLeft: space[16],
      }}
    >
      <View
        style={{
          flex: 1,
          minWidth: 0,
          flexDirection: 'row',
          alignItems: 'center',
          gap: space[8],
        }}
      >
        {off === undefined ? null : <Icon name="noNetwork" tone="ink2" size={WELL_ICON} />}
        <TextInput
          aria-label={hint}
          placeholder={off ?? hint}
          placeholderTextColor={theme.color.ink2}
          editable={off === undefined}
          aria-disabled={off !== undefined}
          maxFontSizeMultiplier={theme.largest('body')}
          style={[
            theme.text('body'),
            {
              flex: 1,
              minWidth: 0,
              minHeight: theme.size.target,
              color: theme.color.ink,
            },
          ]}
        />
      </View>
      <Touch
        accessibilityLabel={send}
        disabled={off !== undefined}
        aria-disabled={off !== undefined}
        {...(onSend === undefined ? {} : { onPress: onSend })}
        style={{
          width: side,
          height: side,
          borderRadius: theme.radius.full,
          backgroundColor: theme.color.accent,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Icon name="send" tone="onAccent" size={SEND_ICON} />
      </Touch>
    </Pane>
  );
}
