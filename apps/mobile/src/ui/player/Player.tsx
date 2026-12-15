import type { ReactNode } from 'react';
import { View } from 'react-native';

import { Icon } from '../base/Icon';
import { Pane } from '../base/Pane';
import { Touch } from '../base/Touch';
import { Txt } from '../base/Txt';
import type { IconName } from '../icons.generated';
import { useTheme } from '../theme/theme';
import { Key } from './Key';
import { weighted } from './type';
import { Voice, type VoiceProps } from './Voice';

/**
 * - `playing`, `paused` — the voice and where it is;
 * - `ended` — the Story is over: the main key starts the next one;
 * - `preparing` — the Story is not ready yet (SC-9): the player says so, and only "next" works;
 * - `quiet` — the Outing is in Quiet Mode: Stories do not start by themselves.
 */
export type PlayerState = 'playing' | 'paused' | 'ended' | 'preparing' | 'quiet';

/** What a screen reader says for each key; the words come from the screen. */
export interface PlayerLabels {
  readonly speed: string;
  readonly back10: string;
  readonly play: string;
  readonly pause: string;
  readonly nextStory: string;
  readonly text: string;
}

/** The Place after this one, as the row at the foot of the player names it. */
export interface NextPlace {
  readonly order: number;
  /** "Next · 14:38". */
  readonly lead: string;
  readonly name: string;
  /** "122 m · 2 min". */
  readonly far: string;
}

export interface PlayerProps {
  readonly state: PlayerState;
  /** The voice, when there is one to show: playing, paused or ended. */
  readonly voice: Omit<VoiceProps, 'playing'>;
  /** Why nothing plays, when the Story is not ready or the Outing is quiet: a word and what follows from it. */
  readonly note?: { readonly lead: string; readonly rest: string };
  /** The rate of speech, as written on its key: "1×". */
  readonly speed: string;
  readonly labels: PlayerLabels;
  /** The Place after this one; none on the page of a Place, read outside an Outing. */
  readonly next?: NextPlace;
  /**
   * The player of a Place's page, outside an Outing (S1.11-01): only the voice
   * and its three keys — speed, back, play — since the text is on the page
   * and no Story follows.
   */
  readonly bare?: boolean;
  readonly onPlay?: () => void;
  readonly onPause?: () => void;
  readonly onBack10?: () => void;
  readonly onNextStory?: () => void;
  readonly onText?: () => void;
  readonly onSpeed?: () => void;
  readonly onNextPlace?: () => void;
}

/** The player of a Story: the voice as bars, five keys, the next Place (parts/story.js, `player`). */
export function Player({
  state,
  voice,
  note,
  speed,
  labels,
  next,
  bare = false,
  onPlay,
  onPause,
  onBack10,
  onNextStory,
  onText,
  onSpeed,
  onNextPlace,
}: PlayerProps) {
  const theme = useTheme();
  const { space } = theme;
  const android = theme.system === 'android';
  const off = state === 'preparing';
  const said = state === 'preparing' || state === 'quiet';

  const main =
    state === 'playing'
      ? { label: labels.pause, icon: 'pause' as const, press: onPause }
      : state === 'ended' && !bare
        ? { label: labels.nextStory, icon: 'next' as const, press: onNextStory }
        : { label: labels.play, icon: 'play' as const, press: onPlay };

  return (
    <Pane
      kind="regular"
      corner="card"
      style={[
        {
          paddingTop: space[12],
          paddingHorizontal: space[16],
          paddingBottom: space[10],
        },
        android ? { backgroundColor: theme.color.mdSurfaceHigh } : null,
      ]}
    >
      {said && note !== undefined ? (
        <Note icon={state === 'quiet' ? 'quiet' : 'clock'} lead={note.lead} rest={note.rest} />
      ) : (
        <Voice {...voice} playing={state === 'playing'} />
      )}
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          marginTop: space[6],
        }}
      >
        <Cell>
          <Key
            label={labels.speed}
            sign={speed}
            disabled={off}
            {...(onSpeed === undefined ? {} : { onPress: onSpeed })}
          />
        </Cell>
        <Cell>
          <Key
            label={labels.back10}
            icon="back10"
            disabled={off}
            {...(onBack10 === undefined ? {} : { onPress: onBack10 })}
          />
        </Cell>
        <Key
          kind="main"
          label={main.label}
          icon={main.icon}
          disabled={off}
          {...(main.press === undefined ? {} : { onPress: main.press })}
        />
        {bare ? (
          <>
            <Cell>{null}</Cell>
            <Cell>{null}</Cell>
          </>
        ) : (
          <>
            <Cell>
              <Key
                label={labels.nextStory}
                icon="next"
                {...(onNextStory === undefined ? {} : { onPress: onNextStory })}
              />
            </Cell>
            <Cell>
              <Key
                label={labels.text}
                icon="lines"
                disabled={off}
                {...(onText === undefined ? {} : { onPress: onText })}
              />
            </Cell>
          </>
        )}
      </View>
      {next === undefined ? null : (
        <NextRow next={next} {...(onNextPlace === undefined ? {} : { onPress: onNextPlace })} />
      )}
    </Pane>
  );
}

/** A column of the keys: they share the width, the main key keeps its own. */
function Cell({ children }: { readonly children: ReactNode }) {
  return <View style={{ flex: 1, alignItems: 'center' }}>{children}</View>;
}

/** A message in place of the bars: why nothing is playing. */
function Note({
  icon,
  lead,
  rest,
}: {
  readonly icon: IconName;
  readonly lead: string;
  readonly rest: string;
}) {
  const theme = useTheme();
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: theme.space[8],
        minHeight: 28,
      }}
    >
      <Icon name={icon} tone="ink2" size={18} />
      <Txt type="label" tone="ink2" style={[weighted(theme, 'label', 'body'), { flex: 1 }]}>
        <Txt type="labelStrong">{lead}</Txt> · {rest}
      </Txt>
    </View>
  );
}

/** The Place after this one. The row is a control: it opens that Place. */
export function NextRow({
  next,
  onPress,
}: {
  readonly next: NextPlace;
  readonly onPress?: () => void;
}) {
  const theme = useTheme();
  const { space, color } = theme;
  return (
    <Touch
      {...(onPress === undefined ? {} : { onPress })}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: space[8],
        marginTop: space[4],
        paddingTop: space[6],
        borderTopWidth: 0.5,
        borderTopColor: color.rule,
      }}
    >
      <View
        style={{
          width: 24,
          height: 24,
          borderRadius: theme.radius.full,
          borderWidth: 2,
          borderColor: color.line,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Txt type="numeral">{next.order}</Txt>
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Txt type="micro" tone="ink2">
          {next.lead}
        </Txt>
        <Txt type="body" numberOfLines={1} style={weighted(theme, 'body', 'row')}>
          {next.name}
        </Txt>
      </View>
      <Txt type="label" tone="ink2" style={weighted(theme, 'label', 'body')}>
        {next.far}
      </Txt>
      <Icon name="chevronRight" tone="ink2" size={15} />
    </Touch>
  );
}
