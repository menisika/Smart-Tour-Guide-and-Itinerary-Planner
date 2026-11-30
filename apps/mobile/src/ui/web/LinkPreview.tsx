import type { ReactNode } from 'react';
import { Image, View, type ImageSourcePropType } from 'react-native';

import { Icon } from '../base/Icon';
import { Touch } from '../base/Touch';
import { Txt } from '../base/Txt';
import { useTheme } from '../theme/theme';
import { Brand } from './Sign';

/** The picture of a link is 1200 × 630 in the messenger: composed at half of that, shown at half again. */
const PICTURE = { width: 600, height: 315, shown: 0.5 } as const;
const CARD_WIDTH = PICTURE.width * PICTURE.shown;
const FACE = 36;
/** A message takes at most this share of the width. */
const MESSAGE_WIDTH = '86%';

export interface LinkPictureProps {
  /** The line of the Route on the map, as a picture. */
  readonly map: ImageSourcePropType;
  /** The name of the product. */
  readonly brand: string;
  readonly kicker: string;
  readonly title: string;
  /** What matters first, in the timetable's numerals: the length of the walk. */
  readonly figure: string;
  readonly note: string;
}

/**
 * The picture a link carries into a messenger (parts/web.js, `linkPicture`;
 * ADR-0007): the line of the Route on the map, the name of the product, and
 * in the timetable's numerals what matters first.
 */
export function LinkPicture({ map, brand, kicker, title, figure, note }: LinkPictureProps) {
  const theme = useTheme();
  const { space } = theme;
  const { width, height, shown } = PICTURE;
  return (
    <View aria-hidden style={{ width: width * shown, height: height * shown, overflow: 'hidden' }}>
      <View
        style={{
          position: 'absolute',
          left: (width * shown - width) / 2,
          top: (height * shown - height) / 2,
          width,
          height,
          flexDirection: 'row',
          backgroundColor: theme.color.surface,
          transform: [{ scale: shown }],
        }}
      >
        <View style={{ flex: 1, padding: space[24], gap: space[4] }}>
          <View style={{ marginBottom: 'auto' }}>
            <Brand name={brand} />
          </View>
          <Txt type="body" tone="ink2">
            {kicker}
          </Txt>
          <Txt type="titleL">{title}</Txt>
          <Txt type="clockL" numberOfLines={1}>
            {figure}
          </Txt>
          <Txt type="body" tone="ink2">
            {note}
          </Txt>
        </View>
        <Image source={map} alt="" resizeMode="cover" style={{ flex: 1, height: '100%' }} />
      </View>
    </View>
  );
}

export interface LinkPreviewProps {
  readonly picture: ReactNode;
  readonly title: string;
  readonly text: string;
  /** The site the link leads to. */
  readonly host: string;
  readonly onPress?: () => void;
}

/**
 * A link as a messenger shows it (parts/web.js, `linkPreview`): the picture,
 * a title, a line, the site. The frame is the messenger's; what is inside is ours.
 */
export function LinkPreview({ picture, title, text, host, onPress }: LinkPreviewProps) {
  const theme = useTheme();
  const { space } = theme;
  return (
    <Touch
      role="link"
      accessibilityRole="link"
      {...(onPress === undefined ? {} : { onPress })}
      style={{
        width: CARD_WIDTH,
        maxWidth: '100%',
        marginTop: space[6],
        borderRadius: theme.radius.s,
        overflow: 'hidden',
        backgroundColor: theme.color.surface,
      }}
    >
      {picture}
      <View
        style={{ paddingTop: space[8], paddingHorizontal: space[12], paddingBottom: space[10] }}
      >
        <Txt type="micro" tone="ink2">
          {host}
        </Txt>
        <Txt type="labelStrong">{title}</Txt>
        <Txt type="caption" tone="ink2">
          {text}
        </Txt>
      </View>
    </Touch>
  );
}

export interface MessengerMessage {
  readonly from?: string;
  readonly text?: string;
  readonly link?: ReactNode;
  readonly mine?: boolean;
  readonly at: string;
}

/**
 * A conversation in someone else's messenger (parts/web.js, `messenger`),
 * drawn plainly: it is not our design, it is where our link arrives.
 */
export function Messenger({
  title,
  people,
  messages,
}: {
  readonly title: string;
  readonly people: string;
  readonly messages: readonly MessengerMessage[];
}) {
  const theme = useTheme();
  const { space, color } = theme;
  return (
    <View
      aria-label={title}
      style={{
        position: 'absolute',
        top: 0,
        right: 0,
        bottom: 0,
        left: 0,
        backgroundColor: color.surface2,
      }}
    >
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: space[10],
          paddingVertical: space[8],
          paddingHorizontal: space[16],
          backgroundColor: color.surface,
          borderBottomWidth: 0.5,
          borderBottomColor: color.rule,
        }}
      >
        <View
          style={{
            width: FACE,
            height: FACE,
            borderRadius: theme.radius.full,
            backgroundColor: color.surface2,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Icon name="people" tone="ink2" />
        </View>
        <View>
          <Txt type="labelStrong">{title}</Txt>
          <Txt type="label" tone="ink2">
            {people}
          </Txt>
        </View>
      </View>
      <View
        role="list"
        style={{
          flex: 1,
          justifyContent: 'flex-end',
          gap: space[8],
          paddingTop: space[12],
          paddingHorizontal: space[12],
          paddingBottom: space[40],
        }}
      >
        {messages.map((m, index) => (
          <View
            key={index}
            role="listitem"
            style={{
              alignSelf: m.mine === true ? 'flex-end' : 'flex-start',
              maxWidth: MESSAGE_WIDTH,
              paddingTop: space[8],
              paddingHorizontal: space[10],
              paddingBottom: space[4],
              borderRadius: theme.radius.m,
              backgroundColor: m.mine === true ? color.okTint : color.surface,
            }}
          >
            {m.from === undefined ? null : (
              <Txt type="labelStrong" tone="accentInk">
                {m.from}
              </Txt>
            )}
            {m.text === undefined ? null : <Txt type="label">{m.text}</Txt>}
            {m.link}
            <Txt type="micro" tone="ink2" style={{ textAlign: 'right' }}>
              {m.at}
            </Txt>
          </View>
        ))}
      </View>
    </View>
  );
}
