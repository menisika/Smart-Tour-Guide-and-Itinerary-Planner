import { TEST_LOOP_COUNT, TEST_LOOP_RADIUS, type Point } from '@promenade/triggers';
import { router } from 'expo-router';
import { useEffect, useMemo } from 'react';
import { View } from 'react-native';

import { useTranslator } from '../../i18n/LocaleProvider';
import { Txt } from '../../ui/base/Txt';
import { MapView, type MapPosition, type MapRoute } from '../../map';
import { Action } from '../../ui/controls/Action';
import { Field } from '../../ui/controls/Field';
import { Segments } from '../../ui/controls/Segments';
import { Stepper } from '../../ui/controls/Stepper';
import { Switch } from '../../ui/controls/Switch';
import { Bar } from '../../ui/layout/Bar';
import { Heading } from '../../ui/layout/Heading';
import { Page } from '../../ui/layout/Page';
import { ListTitle } from '../../ui/lists/ListTitle';
import { Log } from '../../ui/lists/Log';
import { SettingList } from '../../ui/lists/Settings';
import { Key } from '../../ui/player/Key';
import { MiniPlayer } from '../../ui/player/Mini';
import { Figures } from '../../ui/route/Figures';
import { Banner } from '../../ui/states/Banner';
import { useTheme } from '../../ui/theme/theme';
import { OTHER_AUDIO, SPEEDS } from '../audio/playback-engine';
import type { OutingSnapshot } from '../engine/outing-engine';
import { MAP_AREA, mapAreaMiddle, outingCheck, PACES } from './check-store';
import { shownLine } from './log-lines';
import {
  boundsOf,
  layTestOuting,
  mapRouteOf,
  type TestOuting,
  testPlaceNumber,
} from './test-outing';
import { useOutingCheck } from './use-outing-check';

/** How far the circle steps, in metres. */
const RADIUS_STEP = 50;
/** The map takes a share of the page, never more than this nor, before the page scrolls, less. */
const HERO_MOST = 420;
const HERO_LEAST = 240;

/** "0:18": a moment of a Story, in minutes and seconds. */
function clock(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

/** The middle of the Places of a loop: the point they were laid round. */
function middleOf(outing: OutingSnapshot): Point {
  const { places } = outing;
  const sum = places.reduce(
    (total, place) => ({
      latitude: total.latitude + place.latitude,
      longitude: total.longitude + place.longitude,
    }),
    { latitude: 0, longitude: 0 },
  );
  return { latitude: sum.latitude / places.length, longitude: sum.longitude / places.length };
}

/**
 * The service page of the device check (S1.3-10, S1.3-11), opened by its
 * address as `/map-check` is: the test Outing on the map with the person's
 * position, the Story that plays with its controls, the settings of the walk,
 * the log as it is written, and the way to export it. The engine runs on
 * when the page is left or the phone is locked.
 */
export function OutingCheckScreen({ mapArchive }: { readonly mapArchive?: string | undefined }) {
  const theme = useTheme();
  const { space } = theme;
  const { t, locale, time } = useTranslator();
  const check = useOutingCheck();
  const { settings } = check;
  const outing = check.outing;
  const phase = outing?.phase ?? 'ready';
  const running = phase === 'running' || phase === 'starting';
  const engine = outingCheck.outing();

  // A link may carry the map's address, so that it need not be typed on the phone.
  useEffect(() => {
    if (check.ready && mapArchive !== undefined && mapArchive !== settings.mapArchive) {
      outingCheck.configure({ mapArchive });
    }
  }, [check.ready, mapArchive, settings.mapArchive]);

  const laid: TestOuting | null = useMemo(() => {
    if (outing !== null && outing.places.length > 0) {
      return { anchor: middleOf(outing), loop: settings.loop, places: outing.places };
    }
    const anchor = check.anchor ?? (settings.source === 'recorded' ? mapAreaMiddle() : null);
    return anchor === null ? null : layTestOuting(anchor, settings.loop);
  }, [outing, check.anchor, settings.source, settings.loop]);

  const placeName = (number: number) => t('check.place', { number });
  const routes: MapRoute[] =
    laid === null
      ? []
      : [
          mapRouteOf(
            laid,
            {
              present: outing?.present ?? [],
              visited: outing?.visited ?? [],
              passed: outing?.passed ?? [],
            },
            placeName,
          ),
        ];
  const me: MapPosition | null =
    outing?.me === null || outing?.me === undefined
      ? null
      : [outing.me.longitude, outing.me.latitude];
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;

  const stateTitle = t(
    phase === 'starting'
      ? 'check.state.starting'
      : phase === 'running'
        ? 'check.state.running'
        : phase === 'refused'
          ? 'check.state.refused'
          : phase === 'failed'
            ? 'check.state.failed'
            : phase === 'ended'
              ? 'check.state.ended'
              : 'check.state.ready',
  );
  const area = t(
    check.anchor === null && settings.source === 'device' ? 'check.area.start' : 'check.area.point',
    {
      count: settings.loop.count,
      radius: settings.loop.radiusMeters,
    },
  );

  const playing = outing?.playing ?? null;
  const offers = [
    ...(outing?.passed ?? [])
      .filter((id) => !(outing?.visited ?? []).includes(id))
      .map((id) => ({ id, note: t('check.offer.passed') })),
    ...(outing?.offered ?? []).map((id) => ({ id, note: t('check.offer.onTheWay') })),
    ...(outing?.prompted ?? []).map((id) => ({ id, note: t('check.offer.manual') })),
  ];

  const start = () => {
    void outingCheck.start({
      placeName,
      album: t('check.title'),
      notification: { title: t('check.title'), body: t('check.state.running') },
    });
  };

  return (
    <Page
      heroHeight="44%"
      heroMaxHeight={HERO_MOST}
      heroMinHeight={HERO_LEAST}
      hero={
        <View style={{ flex: 1 }}>
          <MapView
            source={
              settings.mapArchive === ''
                ? null
                : { archiveUrl: settings.mapArchive, attribution: MAP_AREA.attribution }
            }
            language={locale}
            bounds={
              laid === null ? (settings.mapArchive === '' ? null : MAP_AREA.bounds) : boundsOf(laid)
            }
            routes={routes}
            start={laid === null ? null : [laid.anchor.longitude, laid.anchor.latitude]}
            me={me}
            accessibilityLabel={t('map.label')}
            {...(running
              ? {}
              : {
                  onPick: ([longitude, latitude]: MapPosition) => {
                    outingCheck.pick({ latitude, longitude });
                  },
                })}
          />
        </View>
      }
      bar={
        <Bar
          title={t('check.title')}
          leadLabel={t('check.back')}
          overPhoto
          onLead={() => {
            if (router.canGoBack()) router.back();
            else router.replace('/');
          }}
        />
      }
    >
      <View style={{ gap: space[20], paddingBottom: space[32] }}>
        <Heading title={stateTitle} note={area} />

        {outing === null ? null : (
          <Figures
            items={[
              { label: t('check.figure.fixes'), value: String(outing.fixes), icon: 'locate' },
              {
                label: t('check.figure.gap'),
                value:
                  outing.longestGapSeconds === null
                    ? t('check.none')
                    : t('check.seconds', { seconds: outing.longestGapSeconds }),
                icon: 'timer',
              },
              {
                label: t('check.figure.visits'),
                value: t('check.ofTotal', {
                  done: outing.visited.length,
                  total: outing.places.length,
                }),
                icon: 'check',
              },
            ]}
          />
        )}

        {outing?.locked === false && running ? (
          <Banner
            icon="warning"
            tone="warn"
            lead={t('check.notLocked.lead')}
            rest={t(
              settings.source === 'recorded' ? 'check.notLocked.recorded' : 'check.notLocked.rest',
            )}
          />
        ) : null}
        {phase === 'refused' ? (
          <Banner
            icon="locate"
            tone="stop"
            lead={t('check.state.refused')}
            rest={t('check.refused.note')}
          />
        ) : null}
        {phase === 'failed' ? (
          <Banner
            icon="alert"
            tone="stop"
            lead={t('check.state.failed')}
            rest={t('check.failed.note')}
          />
        ) : null}
        {outing?.replanningOffered === true ? (
          <Banner
            icon="route"
            tone="warn"
            lead={t('check.replanning.lead')}
            rest={t('check.replanning.rest')}
          />
        ) : null}
        {outing?.asking === null || outing?.asking === undefined ? null : (
          <View style={{ gap: space[8] }}>
            <Banner
              icon="question"
              tone="warn"
              lead={t('check.ask.lead', { number: testPlaceNumber(outing.asking) })}
              rest={t('check.ask.rest')}
            />
            <Action
              kind="second"
              icon="check"
              label={t('check.ask.yes')}
              onPress={() => {
                if (outing.asking !== null) engine?.confirm(outing.asking);
              }}
            />
          </View>
        )}

        {playing === null ? null : (
          <View style={{ gap: space[8] }}>
            <MiniPlayer
              times={`${clock(playing.positionMs)} / ${clock(playing.durationMs)}`}
              name={placeName(testPlaceNumber(playing.id))}
              played={playing.durationMs > 0 ? playing.positionMs / playing.durationMs : 0}
              playing={playing.playing}
              labels={{
                back10: t('check.player.back10'),
                play: t('check.player.play'),
                pause: t('check.player.pause'),
              }}
              onBack10={() => engine?.rewind()}
              onToggle={() => engine?.playPause()}
            />
            <View style={{ flexDirection: 'row', justifyContent: 'center', gap: space[16] }}>
              <Key
                icon="reload"
                label={t('check.player.replay')}
                onPress={() => engine?.replay()}
              />
              <Key icon="next" label={t('check.player.next')} onPress={() => engine?.next()} />
              <Key
                sign={t('check.player.rate', { rate: playing.rate })}
                label={t('check.player.speed', { rate: playing.rate })}
                onPress={() => {
                  const at = SPEEDS.indexOf(playing.rate);
                  engine?.setSpeed(SPEEDS[(at + 1) % SPEEDS.length] ?? 1);
                }}
              />
            </View>
          </View>
        )}

        {offers.length === 0 ? null : (
          <SettingList
            title={t('check.offers')}
            rows={offers.map((offer) => ({
              icon: 'play',
              label: placeName(testPlaceNumber(offer.id)),
              note: offer.note,
              onPress: () => engine?.listen(offer.id),
            }))}
          />
        )}

        <Switch
          icon="play"
          label={t('check.autoStart')}
          note={t('check.autoStart.note')}
          on={outing?.autoPlay ?? settings.autoPlay}
          onChange={(on) => {
            outingCheck.configure({ autoPlay: on });
            if (running) engine?.setAutoPlay(on);
          }}
        />

        {running ? null : (
          <View style={{ gap: space[16] }}>
            <ListTitle>{t('check.settings')}</ListTitle>
            <Segments
              name={t('check.source')}
              items={[
                { label: t('check.source.device'), icon: 'locate' },
                { label: t('check.source.recorded'), icon: 'history' },
              ]}
              chosen={settings.source === 'device' ? 0 : 1}
              onChoose={(index) => {
                outingCheck.configure({ source: index === 0 ? 'device' : 'recorded' });
              }}
            />
            {settings.source === 'recorded' ? (
              <Segments
                name={t('check.pace')}
                items={PACES.map((times) => ({ label: t('check.pace.value', { times }) }))}
                chosen={Math.max(0, PACES.indexOf(settings.pace))}
                onChoose={(index) => {
                  outingCheck.configure({ pace: PACES[index] ?? 1 });
                }}
              />
            ) : null}
            <Stepper
              name={t('check.places')}
              value={String(settings.loop.count)}
              less={t('check.places.less')}
              more={t('check.places.more')}
              onLess={
                settings.loop.count <= TEST_LOOP_COUNT.min
                  ? undefined
                  : () => {
                      outingCheck.configure({
                        loop: { ...settings.loop, count: settings.loop.count - 1 },
                      });
                    }
              }
              onMore={
                settings.loop.count >= TEST_LOOP_COUNT.max
                  ? undefined
                  : () => {
                      outingCheck.configure({
                        loop: { ...settings.loop, count: settings.loop.count + 1 },
                      });
                    }
              }
            />
            <Stepper
              name={t('check.radius')}
              value={t('check.radius.value', { meters: settings.loop.radiusMeters })}
              less={t('check.radius.less')}
              more={t('check.radius.more')}
              widest={[t('check.radius.value', { meters: TEST_LOOP_RADIUS.max })]}
              onLess={
                settings.loop.radiusMeters <= TEST_LOOP_RADIUS.min
                  ? undefined
                  : () => {
                      outingCheck.configure({
                        loop: {
                          ...settings.loop,
                          radiusMeters: settings.loop.radiusMeters - RADIUS_STEP,
                        },
                      });
                    }
              }
              onMore={
                settings.loop.radiusMeters >= TEST_LOOP_RADIUS.max
                  ? undefined
                  : () => {
                      outingCheck.configure({
                        loop: {
                          ...settings.loop,
                          radiusMeters: settings.loop.radiusMeters + RADIUS_STEP,
                        },
                      });
                    }
              }
            />
            <Segments
              name={t('check.otherAudio')}
              items={[
                { label: t('check.otherAudio.lower'), icon: 'speaker' },
                { label: t('check.otherAudio.pause'), icon: 'pause' },
              ]}
              chosen={OTHER_AUDIO.indexOf(settings.otherAudio)}
              onChoose={(index) => {
                outingCheck.configure({ otherAudio: OTHER_AUDIO[index] ?? 'lower' });
              }}
            />
            <Field
              name={t('check.map')}
              icon="map"
              value={settings.mapArchive}
              hint={t('check.map.hint')}
              note={t('check.map.note')}
              onChangeText={(value) => {
                outingCheck.configure({ mapArchive: value.trim() });
              }}
            />
            <View style={{ gap: space[8] }}>
              <Txt type="caption" tone="ink2">
                {t(check.anchor === null ? 'check.anchor.pick' : 'check.anchor.chosen')}
              </Txt>
              {settings.source === 'recorded' ? (
                <Txt type="caption" tone="ink2">
                  {t('check.area.recorded')}
                </Txt>
              ) : null}
              {check.anchor === null ? null : (
                <Action
                  kind="plain"
                  icon="locate"
                  label={t('check.anchor.clear')}
                  onPress={() => {
                    outingCheck.pick(null);
                  }}
                />
              )}
            </View>
          </View>
        )}

        <View style={{ gap: space[8] }}>
          {running ? (
            <Action
              kind="danger"
              icon="stop"
              label={t('check.stop')}
              onPress={() => void outingCheck.stop()}
            />
          ) : (
            <Action icon="walk" label={t('check.start')} disabled={!check.ready} onPress={start} />
          )}
          <Action
            kind="second"
            icon="send"
            label={t('check.export')}
            onPress={() => void outingCheck.exportLog()}
          />
          <Action
            kind="plain"
            icon="timer"
            label={t('check.timing')}
            onPress={() => {
              router.push('/planner-timing');
            }}
          />
          {running ? null : (
            <Action
              kind="plainDanger"
              icon="trash"
              label={t('check.clear')}
              onPress={() => void outingCheck.clearLog()}
            />
          )}
        </View>

        <View>
          <ListTitle>{`${t('check.log')} · ${t('check.log.count', { count: check.lines })}`}</ListTitle>
          {check.recent.length === 0 ? (
            <Txt type="caption" tone="ink2">
              {t('check.log.empty')}
            </Txt>
          ) : (
            <Log
              entries={check.recent.map((entry, index) => {
                const line = shownLine(entry, t);
                return {
                  id: `${entry.atMs}-${index}`,
                  go: false,
                  at: time(entry.atMs, zone),
                  label: line.label,
                  ...(line.note === undefined ? {} : { note: line.note }),
                  ...(line.is === undefined ? {} : { is: line.is }),
                };
              })}
            />
          )}
        </View>
      </View>
    </Page>
  );
}
