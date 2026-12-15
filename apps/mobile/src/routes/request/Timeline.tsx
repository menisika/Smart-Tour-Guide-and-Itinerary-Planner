import { CUSTOM_PLACE_PREFIX, type PlacePhoto } from '@promenade/contracts';
import { messageKeys, type MessageKey } from '@promenade/i18n';
import type { ReactNode } from 'react';
import { View } from 'react-native';

import type { IconName } from '../../ui/icons.generated';

import { useTranslator, type Translator } from '../../i18n/LocaleProvider';
import { Icon } from '../../ui/base/Icon';
import { Txt } from '../../ui/base/Txt';
import { PhotoCredits } from '../../ui/route/PhotoCredits';
import { Thumb } from '../../ui/route/Thumb';
import { useOpenPlace } from '../../place/open-place';
import { Touch } from '../../ui/base/Touch';
import { withAlpha } from '../../ui/theme/colour';
import { useTheme } from '../../ui/theme/theme';
import { sharedTheme, type ShownLeg, type ShownOption, type ShownStop } from './offered';
import { distanceText, durationText } from './say';
import { creditsOfStops, photoOfStop } from './stop-photos';

/**
 * The stops of a Route in order, as the approved screen `route--list` draws
 * them and the chart of a Route lays them out (`ui/route/Chart`): the clock
 * time in a column of its own, the start, a capsule with the number of each
 * stop on the line, the walk of each leg between them, and the finish. A row
 * is as tall as what it says, so that every reason and every warning is read
 * in full. A stop has its photograph beside it, or the sign of its kind where
 * the base has none (the owner's decision of 5 December 2026); whom the
 * photographs are to be credited to is one tap away under the list, behind
 * the camera (`PhotoCredits`; S1.11-01).
 */

const KNOWN_KEYS: ReadonlySet<string> = new Set(messageKeys);

/** The name of a theme of Interests; its identifier when this version has no text for it. */
function themeName(t: Translator['t'], themeId: string): string {
  const key = `theme.${themeId}`;
  return KNOWN_KEYS.has(key) ? t(key as MessageKey) : themeId;
}

/**
 * "Why it is here", in one line (`RTE-9`): the leading feature the planner
 * names, in the words of the catalogue — never a text a model wrote
 * (ADR-0015, point 4). A Break says what it is in its own row.
 */
export function whyText(t: Translator['t'], stop: ShownStop): string | null {
  if (stop.type === 'break') return null;
  const lead = stop.why[0];
  if (lead === undefined) return null;
  return lead.feature === 'theme'
    ? t('planning.why.theme', { theme: themeName(t, lead.themeId) })
    : t(`planning.why.${lead.feature}`);
}

/**
 * The measures of the chart, so that the two read as one — but for the
 * column of clock times: "12:24" in bold figures of even width is 46 points
 * wide, more than the 44 the chart's column leaves it, and is cut to "12:…".
 * A language that writes "10:00 AM" needs more still.
 */
const TIME_COLUMN = 60;
const TIME_COLUMN_12_HOUR = 96;
const DWELL_COLUMN = 30;
const DWELL = 24;
const SPINE = 4;
const LEG_HEIGHT = 34;
const END = { width: 24, height: 20 } as const;
const SIGN = 14;
const THUMB = 40;

/** The sign of why a stop is on the Route, by what led to it. */
function whySign(shown: ShownStop): IconName {
  if (shown.type === 'break') return 'cup';
  switch (shown.why[0]?.feature) {
    case 'theme':
      return 'like';
    case 'popular':
      return 'star';
    case 'off-the-beaten-path':
      return 'compass';
    case 'pinned':
      return 'tack';
    default:
      return 'info';
  }
}

/**
 * The least walk a leg is said to take: a walk of a few steps is "1 min",
 * not "0 min"; only no walk at all is none.
 */
const LEAST_WALK_SECONDS = 60;

/** How long a leg's walk is said to take, in seconds: none, or at least a minute. */
function walkSeconds(leg: ShownLeg): number {
  return leg.seconds > 0 ? Math.max(leg.seconds, LEAST_WALK_SECONDS) : 0;
}

/** The walking time of a leg, as the map writes it on the leg's line: "7 min"; nothing for no walk. */
export function legTimeText(t: Translator['t'], leg: ShownLeg): string | null {
  return leg.seconds > 0 ? durationText(t, walkSeconds(leg)) : null;
}

/**
 * The walk of a leg in words: "13 min · 970 m"; its time alone while it has
 * no walking line yet, "13 min" — the straight segment drawn for it measures
 * no walk (ADR-0009, point 5).
 */
function legText(translator: Translator, leg: ShownLeg): string {
  const time = durationText(translator.t, walkSeconds(leg));
  return leg.meters === null ? time : `${time} · ${distanceText(translator, leg.meters)}`;
}

/** A leg of no time and no length goes nowhere: it is no walk, and no row says it is. */
function goesNowhere(leg: ShownLeg): boolean {
  return leg.seconds === 0 && (leg.meters ?? 0) === 0;
}

export function Timeline({
  label,
  option,
  timeZone,
  startWord,
  finishWord,
  ends = { start: true, finish: true },
  photos,
  onOpenPlace,
}: {
  /** What the list is, for a screen reader. */
  readonly label: string;
  readonly option: ShownOption;
  readonly timeZone: string;
  /** What the rows of the start and the finish are called. */
  readonly startWord: string;
  readonly finishWord: string;
  /**
   * Which ends the list shows, with the leg that touches each. A Route Page
   * leaves out an end taken from the person's position, and its leg
   * (`RTE-19`; §4.6, rules).
   */
  readonly ends?: { readonly start: boolean; readonly finish: boolean };
  /** A photograph of a stop's Place, by its identifier, shown with its author and licence (`NFR-19`). */
  readonly photos?: ReadonlyMap<string, PlacePhoto>;
  /**
   * Opens the screen of a stop's Place, with its photographs and its Story
   * (S1.11-01): the name of a stop of the base is then a link.
   */
  readonly onOpenPlace?: (placeId: string) => void;
}) {
  const { legs } = option;
  const openerOfApp = useOpenPlace();
  const openPlace = onOpenPlace ?? openerOfApp ?? undefined;
  const translator = useTranslator();
  const { t } = translator;
  const theme = useTheme();
  const { color, space } = theme;
  const twelveHour = /[^\d\s:.]/.test(translator.time(option.startAt * 1000, timeZone));
  const timeColumn = theme.scaled(twelveHour ? TIME_COLUMN_12_HOUR : TIME_COLUMN, 'body');
  const spine = theme.scheme === 'sun' ? color.ink3 : withAlpha(color.ink, 0.16);
  const clock = (epochSeconds: number) => translator.time(epochSeconds * 1000, timeZone);

  const shared = sharedTheme(option.stops);
  const isShared = (shown: ShownStop) =>
    shared !== null &&
    shown.type !== 'break' &&
    shown.why[0]?.feature === 'theme' &&
    shown.why[0].themeId === shared.themeId;

  const time = (text: string) => (
    <View style={{ width: timeColumn, paddingRight: space[8] }}>
      <Txt type="bodyStrong" numberOfLines={1} style={{ textAlign: 'right' }}>
        {text}
      </Txt>
    </View>
  );

  // A leg is a row of the list, read as the walk it is; only the line drawn along it is hidden.
  const leg = (key: string, shown: ShownLeg | undefined) => (
    <View
      key={key}
      {...(shown === undefined
        ? { 'aria-hidden': true }
        : {
            role: 'listitem' as const,
            'aria-label': t('options.leg', { leg: legText(translator, shown) }),
          })}
      style={{ flexDirection: 'row', minHeight: LEG_HEIGHT }}
    >
      <View style={{ width: timeColumn }} />
      <View aria-hidden style={{ width: DWELL_COLUMN, alignItems: 'center' }}>
        <View style={{ flex: 1, width: SPINE, backgroundColor: spine }} />
      </View>
      {shown === undefined ? null : (
        <View
          style={{
            flex: 1,
            flexDirection: 'row',
            alignItems: 'center',
            gap: space[4],
            paddingLeft: space[8],
          }}
        >
          <Icon name="walk" tone="ink2" size={SIGN} />
          <Txt type="caption" tone="ink2" numberOfLines={1}>
            {legText(translator, shown)}
          </Txt>
        </View>
      )}
    </View>
  );

  const end = (key: string, at: number, word: string, icon: 'flag' | 'pin') => (
    <View key={key} role="listitem" style={{ flexDirection: 'row', alignItems: 'center' }}>
      {time(clock(at))}
      <View style={{ width: DWELL_COLUMN, alignItems: 'center' }}>
        <View
          style={{
            width: END.width,
            height: END.height,
            borderRadius: theme.radius.xs,
            backgroundColor: color.ink,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Icon name={icon} tone="surface" size={SIGN} />
        </View>
      </View>
      <Txt type="bodyStrong" style={{ flex: 1, paddingLeft: space[8] }}>
        {word}
      </Txt>
    </View>
  );

  const stop = (shown: ShownStop) => {
    const why = whyText(t, shown);
    const photo = photoOfStop(shown, photos);
    return (
      <View key={`stop-${shown.order}`} role="listitem" style={{ flexDirection: 'row' }}>
        {time(clock(shown.arriveAt))}
        <View style={{ width: DWELL_COLUMN, alignItems: 'center' }}>
          <View
            style={{
              flex: 1,
              width: DWELL,
              minHeight: DWELL,
              borderRadius: DWELL / 2,
              backgroundColor: color.ink,
              alignItems: 'center',
            }}
          >
            <View style={{ height: 22, justifyContent: 'center' }}>
              {shown.type === 'break' ? (
                <Icon name="cup" tone="surface" size={SIGN} />
              ) : (
                <Txt type="numeral" tone="surface">
                  {shown.order}
                </Txt>
              )}
            </View>
          </View>
        </View>
        <View style={{ flex: 1, minWidth: 0, paddingLeft: space[8], gap: space[2] }}>
          {shown.type === 'break' ? (
            <>
              <Txt type="row">
                {t('options.break.title', { duration: durationText(t, shown.visitSeconds) })}
              </Txt>
              <Txt type="caption" tone="ink2" lang={shown.lang}>
                {shown.name}
              </Txt>
            </>
          ) : (
            <PlaceName
              name={shown.name}
              lang={shown.lang}
              {...(openPlace === undefined ? {} : { onOpen: openerOf(shown, openPlace) })}
            />
          )}
          {why === null ? null : isShared(shown) ? (
            // Said once above the list: here its sign alone, and its words for a screen reader.
            <View role="img" aria-label={why} style={{ alignSelf: 'flex-start' }}>
              <Icon name={whySign(shown)} tone="ink2" size={SIGN} />
            </View>
          ) : (
            <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space[6] }}>
              <View style={{ marginTop: space[2] }}>
                <Icon name={whySign(shown)} tone="ink2" size={SIGN} />
              </View>
              <Txt type="guideAside" tone="ink2" style={{ flex: 1 }}>
                {why}
              </Txt>
            </View>
          )}
          {/* The time at a place is said under its name; a sign on every row would repeat itself. */}
          {shown.type === 'break' ? null : (
            <Txt type="caption" tone="ink2">
              {t('options.stop.visit', { visit: durationText(t, shown.visitSeconds) })}
            </Txt>
          )}
          {shown.warnings.map((warning) => (
            <View
              key={warning}
              style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space[6] }}
            >
              <View style={{ marginTop: space[2] }}>
                <Icon name="warning" tone="warn" size={SIGN} />
              </View>
              <Txt type="caption" tone="warn" style={{ flex: 1 }}>
                {t(`options.warning.${warning}`)}
              </Txt>
            </View>
          ))}
        </View>
        <Thumb
          {...(photo === undefined ? {} : { photo: { uri: photo.url } })}
          kind={shown.type === 'break' ? 'cup' : (shown.place?.kindId ?? 'building')}
          size={THUMB}
          style={{ marginLeft: space[8], marginTop: space[2] }}
        />
      </View>
    );
  };

  // Where two rows meet with no walk between them, only the line of the Route joins them.
  const joint = (key: string) => (
    <View key={key} aria-hidden style={{ flexDirection: 'row', height: space[8] }}>
      <View style={{ width: timeColumn }} />
      <View style={{ width: DWELL_COLUMN, alignItems: 'center' }}>
        <View style={{ flex: 1, width: SPINE, backgroundColor: spine }} />
      </View>
    </View>
  );
  const walk = (key: string, shown: ShownLeg | undefined) =>
    shown !== undefined && goesNowhere(shown) ? joint(key) : leg(key, shown);

  const rows: ReactNode[] = ends.start ? [end('start', option.startAt, startWord, 'pin')] : [];
  option.stops.forEach((shown, index) => {
    if (index > 0 || ends.start) rows.push(walk(`leg-${shown.order}`, legs[index]));
    rows.push(stop(shown));
  });
  if (ends.finish) {
    rows.push(walk('leg-back', legs[option.stops.length]));
    rows.push(end('finish', option.finishAt, finishWord, 'flag'));
  }

  const credits = creditsOfStops(option.stops, photos);
  const list = (
    <>
      <View role="list" aria-label={label}>
        {rows}
      </View>
      <PhotoCredits label={t('routes.photos.credits')} credits={credits} />
    </>
  );
  if (shared === null) return <View style={{ gap: space[8] }}>{list}</View>;
  return (
    <View style={{ gap: space[12] }}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space[6] }}>
        <View style={{ marginTop: space[2] }}>
          <Icon name="like" tone="ink2" size={SIGN} />
        </View>
        <Txt type="guideAside" tone="ink2" style={{ flex: 1 }}>
          {t('options.why.shared', {
            count: shared.count,
            theme: themeName(t, shared.themeId),
          })}
        </Txt>
      </View>
      {list}
    </View>
  );
}

/** What opens the screen of a stop's Place: one of the base, never a Custom Place. */
function openerOf(
  shown: ShownStop,
  onOpenPlace: (placeId: string) => void,
): (() => void) | undefined {
  const placeId = shown.place?.placeId;
  if (shown.type !== 'place' || placeId === undefined || placeId.startsWith(CUSTOM_PLACE_PREFIX)) {
    return undefined;
  }
  return () => {
    onOpenPlace(placeId);
  };
}

/** The name of a stop; a link to the screen of its Place where it has one. */
function PlaceName({
  name,
  lang,
  onOpen,
}: {
  readonly name: string;
  readonly lang: string;
  readonly onOpen?: (() => void) | undefined;
}) {
  const theme = useTheme();
  if (onOpen === undefined) {
    return (
      <Txt type="row" lang={lang}>
        {name}
      </Txt>
    );
  }
  return (
    <Touch
      accessibilityRole="link"
      onPress={onOpen}
      style={{
        alignSelf: 'flex-start',
        flexDirection: 'row',
        alignItems: 'center',
        gap: theme.space[2],
        minHeight: theme.size.target,
      }}
    >
      <Txt type="row" lang={lang} style={{ flexShrink: 1 }}>
        {name}
      </Txt>
      <Icon name="chevronRight" tone="ink3" size={SIGN} />
    </Touch>
  );
}
