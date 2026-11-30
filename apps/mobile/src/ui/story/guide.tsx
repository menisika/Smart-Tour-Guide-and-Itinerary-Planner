import { useState, type ReactNode } from 'react';
import { Image, View, type ImageSourcePropType } from 'react-native';

import { Icon } from '../base/Icon';
import { Pane } from '../base/Pane';
import { Txt } from '../base/Txt';
import { RoundControl } from '../controls/RoundControl';
import type { IconName } from '../icons.generated';
import { Credit } from '../layout/Credit';
import { FILL, weight } from '../layout/face';
import { fontOf } from '../theme/fonts';
import { useTheme } from '../theme/theme';
import { font } from '../tokens.generated';

/** Where the page's top stands on the screen (design/system/css/sheets.css). */
const TOP = {
  half: { ios: 236, android: 244 },
  full: { ios: 112, android: 108 },
} as const;
/** What the page keeps free at its foot for the player over it. */
const FOOT = { half: { ios: 184, android: 196 }, full: 96 } as const;
const PHOTO = { half: 112, full: 172 } as const;
const CHIP = { height: 30, disc: 22 } as const;
const BODY_TOP = 11;
const KIND_ICON = 15;
const NAME_GAP = 3;
const INSET = 14;
const FOOTNOTE_RULE = 56;
const MADE_ICON = 14;
const FACT = { height: 30, icon: 17 } as const;
const WHY = { size: 17, line: 24 } as const;

/** The head of the page: the photograph of the Place, or its plan when it has no free photograph. */
export interface GuideHead {
  readonly photo?: ImageSourcePropType;
  /** What stands for a Place without a photograph: its own plan. */
  readonly plan?: ReactNode;
  /** Who made the photograph, or where the plan comes from. */
  readonly caption: string;
  /** The number of the Place, its time of arrival and how long one stays: the chip on the photograph. */
  readonly order: number;
  readonly arrive: string;
  readonly stay: string;
  /** The key that folds the page back or closes it, where there is one. */
  readonly fold?: { readonly label: string; readonly onPress?: () => void };
}

function Sheet({
  full,
  foot,
  children,
}: {
  readonly full: boolean;
  readonly foot: number;
  readonly children: ReactNode;
}) {
  const theme = useTheme();
  const android = theme.system === 'android';
  const inset = theme.size.sheetInset;
  const corner = theme.radius.sheet;
  const top = full ? TOP.full : TOP.half;
  return (
    <View
      style={{
        position: 'absolute',
        left: inset,
        right: inset,
        bottom: inset,
        top: android ? top.android : top.ios,
        borderTopLeftRadius: corner,
        borderTopRightRadius: corner,
        borderBottomLeftRadius: android ? 0 : corner,
        borderBottomRightRadius: android ? 0 : corner,
        backgroundColor: theme.color.surface,
        boxShadow: theme.lift.page,
        overflow: 'hidden',
      }}
    >
      {children}
      <View style={{ height: foot }} />
    </View>
  );
}

function Head({ head, tall }: { readonly head: GuideHead; readonly tall: boolean }) {
  const theme = useTheme();
  const { space } = theme;
  return (
    <View
      style={{
        height: tall ? PHOTO.full : PHOTO.half,
        marginTop: space[8],
        marginHorizontal: space[8],
        borderRadius: theme.radius.photo,
        overflow: 'hidden',
        backgroundColor: theme.color.mGround,
      }}
    >
      {head.photo === undefined ? (
        <View style={FILL}>{head.plan}</View>
      ) : (
        <Image
          source={head.photo}
          resizeMode="cover"
          aria-hidden
          alt=""
          style={[FILL, { width: '100%', height: '100%' }]}
        />
      )}
      {/* The chip on a photograph is regular glass: a photograph can be any colour. */}
      <Pane
        kind="regular"
        corner="full"
        style={{
          position: 'absolute',
          left: space[8],
          top: space[8],
          flexDirection: 'row',
          alignItems: 'center',
          gap: space[6],
          minHeight: CHIP.height,
          paddingVertical: space[2],
          paddingLeft: space[4],
          paddingRight: space[12],
        }}
      >
        <View
          style={{
            width: CHIP.disc,
            height: CHIP.disc,
            borderRadius: theme.radius.full,
            backgroundColor: theme.color.accent,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Txt type="numeral" tone="onAccent">
            {head.order}
          </Txt>
        </View>
        <Txt type="labelStrong">{head.arrive}</Txt>
        <Txt type="label" style={weight(500)}>
          {head.stay}
        </Txt>
      </Pane>
      {head.fold === undefined ? null : (
        <View style={{ position: 'absolute', right: space[8], top: space[8] }}>
          <RoundControl
            icon="chevronDown"
            glass="regular"
            label={head.fold.label}
            {...(head.fold.onPress === undefined ? {} : { onPress: head.fold.onPress })}
          />
        </View>
      )}
      <Credit text={head.caption} />
    </View>
  );
}

/** What the Place is and its name, at the top of the body. */
function Title({
  kind,
  about,
  name,
  large,
}: {
  readonly kind: IconName;
  readonly about: string;
  readonly name: string;
  readonly large: boolean;
}) {
  const theme = useTheme();
  return (
    <View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space[4] }}>
        <Icon name={kind} size={KIND_ICON} tone="accentInk" />
        <Txt type="label" tone="ink2" style={weight(500)}>
          {about}
        </Txt>
      </View>
      <Txt
        type={large ? 'guideTitleL' : 'guideTitle'}
        role="heading"
        aria-level={1}
        style={{ marginTop: NAME_GAP }}
      >
        {name}
      </Txt>
    </View>
  );
}

export interface GuidePageProps {
  /** Opened in full: the page reaches the top, the photograph grows, the Story is set larger. */
  readonly full: boolean;
  readonly head: GuideHead;
  /** The icon of the kind of Place, and what it is: "1910 · outside". */
  readonly kind: IconName;
  readonly about: string;
  readonly name: string;
  /** The Story as prose (`StoryText`). */
  readonly story: ReactNode;
  readonly footnote: { readonly mark: string; readonly text: string };
  /** Who made the Story and whether a Curator has looked at it (KNW-15). */
  readonly made: { readonly verified: boolean; readonly text: string };
}

/**
 * The page of the guide (design/system/parts/story.js, `guide`): the
 * photograph of the Place with its author, the name, the Story as prose, its
 * source in a footnote. It is solid, because it is read. At half height the
 * map stays in sight above it; opened in full it reaches the top.
 */
export function GuidePage({
  full,
  head,
  kind,
  about,
  name,
  story,
  footnote,
  made,
}: GuidePageProps) {
  const theme = useTheme();
  const { space } = theme;
  const android = theme.system === 'android';
  const foot = full ? FOOT.full : android ? FOOT.half.android : FOOT.half.ios;
  return (
    <Sheet full={full} foot={foot}>
      <Head head={head} tall={full} />
      <View style={{ flex: 1, minHeight: 0, paddingTop: BODY_TOP, paddingHorizontal: space[20] }}>
        <Title kind={kind} about={about} name={name} large={full} />
        <Reading large={full}>{story}</Reading>
        <View style={{ marginTop: space[8], marginLeft: INSET, paddingTop: space[6] }}>
          <View
            aria-hidden
            style={{
              position: 'absolute',
              top: 0,
              left: 0,
              width: FOOTNOTE_RULE,
              height: 1,
              backgroundColor: theme.color.ink3,
            }}
          />
          <Txt type="guideNote" tone="ink2">
            <Txt type="caption" tone="accentInk">
              {footnote.mark}
            </Txt>{' '}
            {footnote.text}
          </Txt>
        </View>
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: space[4],
            marginTop: space[4],
            marginLeft: INSET,
          }}
        >
          <Icon name={made.verified ? 'shield' : 'info'} size={MADE_ICON} tone="ink2" />
          <Txt type="micro" tone="ink2" style={[weight(500), { flexShrink: 1 }]}>
            {made.text}
          </Txt>
        </View>
      </View>
    </Sheet>
  );
}

/**
 * The window the Story is read in: it takes the room the page leaves and
 * shows whole lines only, so that no line is cut through at its foot.
 */
function Reading({ large, children }: { readonly large: boolean; readonly children: ReactNode }) {
  const theme = useTheme();
  const [room, setRoom] = useState<number | undefined>(undefined);
  const line = theme.text(large ? 'guideBodyL' : 'guideBody').lineHeight ?? 1;
  return (
    <View
      style={{ flex: 1, minHeight: 0, marginTop: theme.space[10] }}
      onLayout={(event) => {
        setRoom(event.nativeEvent.layout.height);
      }}
    >
      <View
        style={{
          overflow: 'hidden',
          ...(room === undefined ? {} : { maxHeight: Math.floor(room / line) * line }),
        }}
      >
        {children}
      </View>
    </View>
  );
}

export interface PlacePageProps {
  readonly head: GuideHead;
  readonly kind: IconName;
  readonly about: string;
  readonly name: string;
  /** Why the Place is on the Route, in the guide's own italic (RTE-9). */
  readonly why: string;
  /** What is known of it: an icon and a few words each. */
  readonly facts: readonly { readonly icon: IconName; readonly label: string }[];
  /** What can be done with it, at the foot of the page. */
  readonly actions?: ReactNode;
}

/**
 * The page of a Place before the Outing (design/system/parts/story.js,
 * `placePage`): the guide speaking, so it is solid and set in the serif.
 */
export function PlacePage({ head, kind, about, name, why, facts, actions }: PlacePageProps) {
  const theme = useTheme();
  const { space } = theme;
  const aside = {
    ...fontOf('serif', 400, true, font.serif.fallback),
    fontSize: theme.scaled(WHY.size, 'guideBody'),
    lineHeight: theme.scaled(WHY.line, 'guideBody'),
  };
  return (
    <Sheet full foot={space[24]}>
      <Head head={head} tall />
      <View style={{ flex: 1, minHeight: 0, paddingTop: BODY_TOP, paddingHorizontal: space[20] }}>
        <Title kind={kind} about={about} name={name} large={false} />
        <Txt type="guideBody" style={[aside, { marginTop: space[8] }]}>
          {why}
        </Txt>
        {facts.length === 0 ? null : (
          <View role="list" style={{ marginTop: space[12] }}>
            {facts.map((fact) => (
              <View
                key={fact.label}
                role="listitem"
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: space[8],
                  minHeight: FACT.height,
                }}
              >
                <Icon name={fact.icon} size={FACT.icon} tone="ink2" />
                <Txt type="label" tone="ink2" style={weight(500)}>
                  {fact.label}
                </Txt>
              </View>
            ))}
          </View>
        )}
        {actions === undefined ? null : (
          <View style={{ gap: space[4], marginTop: 'auto', alignItems: 'flex-start' }}>
            {actions}
          </View>
        )}
      </View>
    </Sheet>
  );
}
