import { Image, View, type ImageSourcePropType } from 'react-native';

import { Icon } from '../base/Icon';
import { Touch } from '../base/Touch';
import { Txt } from '../base/Txt';
import { weighted } from '../player/type';
import { useTheme } from '../theme/theme';
import { Face } from './Face';

const THUMB = 30;
const THUMB_OVERLAP = 6;
const MARK = 22;
const MARK_ICON = 14;
const VOTE_ICON = 18;
/** At most this many Places are shown as photographs; the rest are a count. */
const SHOWN = 6;

export interface PartyOptionProps {
  /** The character of the Route in a word or two. */
  readonly name: string;
  /** "14:00 — 16:45". */
  readonly times: string;
  /** What is in it for whom: one line, in the guide's italic. */
  readonly line: string;
  /** A tag per member: who, and what they get. */
  readonly tags: readonly { readonly member: string; readonly got: string }[];
  /** The Places in order, as photographs. */
  readonly photos: readonly ImageSourcePropType[];
  /** "11 places · 5.7 km". */
  readonly facts: string;
  readonly chosen?: boolean;
  /** Once the Party votes: two keys with words and a count each (PTY-10). */
  readonly vote?: {
    readonly mine: 'for' | 'against' | '';
    readonly for: number;
    readonly against: number;
    readonly labels: { readonly for: string; readonly against: string };
    readonly onVote?: (side: 'for' | 'against') => void;
  };
}

/** A Route offered to a Party (parts/party.js, `partyOption`). */
export function PartyOption({
  name,
  times,
  line,
  tags,
  photos,
  facts,
  chosen = false,
  vote,
}: PartyOptionProps) {
  const theme = useTheme();
  const { space, color } = theme;
  const sun = theme.scheme === 'sun';
  const shown = photos.slice(0, SHOWN);
  const ring = chosen
    ? `inset 0 0 0 2px ${color.accentInk}`
    : sun
      ? `inset 0 0 0 1.5px ${color.ink}`
      : undefined;

  return (
    <View
      style={{
        paddingTop: space[10],
        paddingHorizontal: space[12],
        paddingBottom: space[12],
        borderRadius: theme.radius.m,
        backgroundColor: color.surface2,
        ...(ring === undefined ? {} : { boxShadow: ring }),
      }}
    >
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'baseline',
          gap: space[8],
          paddingRight: chosen ? space[32] : 0,
        }}
      >
        <Txt type="bodyStrong" style={{ flex: 1, minWidth: 0 }}>
          {name}
        </Txt>
        <Txt type="clockM" numberOfLines={1}>
          {times}
        </Txt>
      </View>
      <Txt type="guideAside" tone="ink2" style={{ marginTop: space[2] }}>
        {line}
      </Txt>
      <View
        role="list"
        style={{
          flexDirection: 'row',
          flexWrap: 'wrap',
          rowGap: space[4],
          columnGap: space[12],
          marginTop: space[8],
        }}
      >
        {tags.map((tag) => (
          <View
            key={tag.member}
            role="listitem"
            style={{ flexDirection: 'row', alignItems: 'center', gap: space[6] }}
          >
            <Face name={tag.member} small />
            <Txt type="caption" tone="ink2">
              <Txt type="caption" style={weighted(theme, 'caption', 'bodyStrong')}>
                {tag.member}
              </Txt>
              {' · '}
              {tag.got}
            </Txt>
          </View>
        ))}
      </View>
      <View
        style={{ flexDirection: 'row', alignItems: 'center', gap: space[10], marginTop: space[8] }}
      >
        <View style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center' }}>
          {shown.map((photo, index) => (
            <Image
              key={index}
              source={photo}
              aria-hidden
              alt=""
              style={{
                width: THUMB,
                height: THUMB,
                marginRight: -THUMB_OVERLAP,
                borderRadius: theme.radius.full,
                boxShadow: `0 0 0 2px ${color.surface2}`,
              }}
            />
          ))}
          {photos.length > shown.length ? (
            <View
              style={{
                width: THUMB,
                height: THUMB,
                borderRadius: theme.radius.full,
                backgroundColor: color.ink,
                boxShadow: `0 0 0 2px ${color.surface2}`,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Txt type="micro" tone="surface" style={weighted(theme, 'micro', 'bodyStrong')}>
                +{photos.length - shown.length}
              </Txt>
            </View>
          ) : null}
        </View>
        <Txt
          type="caption"
          tone="ink2"
          style={[weighted(theme, 'caption', 'body'), { textAlign: 'right' }]}
        >
          {facts}
        </Txt>
      </View>
      {vote === undefined ? null : (
        <View
          role="group"
          aria-label={name}
          style={{ flexDirection: 'row', gap: space[8], marginTop: space[10] }}
        >
          <VoteKey
            icon="like"
            word={vote.labels.for}
            count={vote.for}
            pressed={vote.mine === 'for'}
            {...(vote.onVote === undefined ? {} : { onPress: () => vote.onVote?.('for') })}
          />
          <VoteKey
            icon="dislike"
            word={vote.labels.against}
            count={vote.against}
            pressed={vote.mine === 'against'}
            {...(vote.onVote === undefined ? {} : { onPress: () => vote.onVote?.('against') })}
          />
        </View>
      )}
      {chosen ? (
        <View
          aria-hidden
          style={{
            position: 'absolute',
            right: space[10],
            top: space[8],
            width: MARK,
            height: MARK,
            borderRadius: theme.radius.full,
            backgroundColor: color.accent,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Icon name="check" tone="onAccent" size={MARK_ICON} />
        </View>
      ) : null}
    </View>
  );
}

/** "For" or "against": a key with a word and a count; the one pressed is filled with the ink. */
function VoteKey({
  icon,
  word,
  count,
  pressed,
  onPress,
}: {
  readonly icon: 'like' | 'dislike';
  readonly word: string;
  readonly count: number;
  readonly pressed: boolean;
  readonly onPress?: () => void;
}) {
  const theme = useTheme();
  const { space } = theme;
  const tone = pressed ? 'surface' : 'ink';
  return (
    <Touch
      aria-pressed={pressed}
      {...(onPress === undefined ? {} : { onPress })}
      style={{
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: space[6],
        paddingVertical: space[4],
        paddingHorizontal: space[10],
        borderRadius: theme.radius.action,
        backgroundColor: pressed ? theme.color.ink : theme.color.surface,
      }}
    >
      <Icon name={icon} tone={tone} size={VOTE_ICON} />
      <Txt type="labelStrong" tone={tone}>
        {word}
      </Txt>
      <Txt type="numeral" tone={pressed ? 'surface' : 'ink2'}>
        {count}
      </Txt>
    </Touch>
  );
}
