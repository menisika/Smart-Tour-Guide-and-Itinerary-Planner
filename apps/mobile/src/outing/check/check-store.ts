import type { Point, TestLoop } from '@promenade/triggers';
import { File, Paths } from 'expo-file-system';
import { shareAsync } from 'expo-sharing';
import { openDatabaseAsync } from 'expo-sqlite';
import { AppState, Platform } from 'react-native';

import mapArea from '../../../scripts/map-test-area/fixture/test-area.json';
import type { MapBounds } from '../../map';
import { DEFAULT_OTHER_AUDIO } from '../audio/audio-mode';
import { createExpoAudioEngine } from '../audio/expo-audio-engine';
import type { Narration, OtherAudio } from '../audio/playback-engine';
import {
  createOutingEngine,
  type OutingEngine,
  type OutingSnapshot,
  type RecordDetail,
  type RecordKind,
} from '../engine/outing-engine';
import { listeners } from '../listeners';
import { createDeviceLocationSession } from '../location/device-location-session';
import { expoLocationApi } from '../location/expo-location-api';
import type { LocationSession } from '../location/location-session';
import { createSimulatedLocationSession } from '../location/simulated-location-session';
import { readBattery } from './battery';
import { CHECK_DATABASE_NAME, type CheckEntry, type CheckLog, openCheckLog } from './check-log';
import { writeNarrationFiles } from './narration-files';
import { DEFAULT_TEST_LOOP, layTestOuting, recordedWalkOf, testPlaceNumber } from './test-outing';
import { buildMode, engineName, type PlannerTiming } from './timing/planner-timing';

/**
 * The state of the device check on the phone, outside any screen: the engine
 * of the Outing runs on while the screen of the check is left or the phone is
 * locked, and the log is written as it goes. A screen reads it through
 * `useOutingCheck` (`use-outing-check.ts`).
 */
export interface CheckSettings {
  /** Where the positions come from: the phone's session, or a recorded walk played back. */
  readonly source: 'device' | 'recorded';
  /** How many times faster the recorded walk is played. */
  readonly pace: number;
  readonly loop: TestLoop;
  readonly otherAudio: OtherAudio;
  readonly autoPlay: boolean;
  /** The address of the map's archive, read by range requests; empty for no map. */
  readonly mapArchive: string;
}

export const PACES: readonly number[] = [1, 4, 10];

/** The words the check needs from the screen: it holds no text of its own. */
export interface CheckWords {
  readonly placeName: (number: number) => string;
  readonly album: string;
  readonly notification: { readonly title: string; readonly body: string };
}

export interface CheckView {
  readonly ready: boolean;
  readonly settings: CheckSettings;
  /** A point picked on the map that the places are laid round, instead of the first fix. */
  readonly anchor: Point | null;
  readonly outing: OutingSnapshot | null;
  readonly recent: readonly CheckEntry[];
  readonly lines: number;
}

/** The map's test area of S1.1-09: data, and where a recorded walk goes when no point is picked. */
export const MAP_AREA: { readonly bounds: MapBounds; readonly attribution: string } = {
  bounds: mapArea.bounds as unknown as MapBounds,
  attribution: mapArea.attribution,
};

function configuredArchive(): string {
  // Written out in full: Metro inlines `process.env.EXPO_PUBLIC_…` only in this form.
  const configured: unknown = process.env.EXPO_PUBLIC_MAP_TEST_ARCHIVE;
  return typeof configured === 'string' ? configured : '';
}

const DEFAULT_SETTINGS: CheckSettings = {
  source: 'device',
  pace: 4,
  loop: DEFAULT_TEST_LOOP,
  otherAudio: DEFAULT_OTHER_AUDIO,
  autoPlay: true,
  mapArchive: configuredArchive(),
};

const SETTINGS_KEY = 'settings';
const RECENT_LINES = 12;

/** The middle of the map's test area. */
export function mapAreaMiddle(): Point {
  const [west, south, east, north] = MAP_AREA.bounds;
  return { latitude: (south + north) / 2, longitude: (west + east) / 2 };
}

function readSettings(text: string | null): CheckSettings {
  if (text === null) return DEFAULT_SETTINGS;
  try {
    return { ...DEFAULT_SETTINGS, ...(JSON.parse(text) as Partial<CheckSettings>) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function createCheckStore() {
  const changes = listeners<CheckView>();
  let log: CheckLog | null = null;
  let opening: Promise<void> | null = null;
  let engine: OutingEngine | null = null;
  let session: LocationSession | null = null;
  let view: CheckView = {
    ready: false,
    settings: DEFAULT_SETTINGS,
    anchor: null,
    outing: null,
    recent: [],
    lines: 0,
  };

  const publish = (next: Partial<CheckView>) => {
    view = { ...view, ...next };
    changes.emit(view);
  };

  const refreshLog = async () => {
    if (log === null) return;
    publish({ recent: await log.recent(RECENT_LINES), lines: await log.count() });
  };

  let refreshing = false;
  const record = (kind: RecordKind | 'planner', detail: RecordDetail, atMs: number) => {
    const entry: CheckEntry = { atMs, kind, detail };
    // Also to the console: an emulator's log shows it without exporting anything.
    console.log(`[outing-check] ${JSON.stringify({ kind, ...detail })}`);
    void log?.append(entry).then(() => {
      if (refreshing) return;
      refreshing = true;
      void refreshLog().finally(() => {
        refreshing = false;
      });
    });
  };

  const open = () => {
    opening ??= (async () => {
      const database = await openDatabaseAsync(CHECK_DATABASE_NAME);
      log = await openCheckLog(database);
      publish({ ready: true, settings: readSettings(await log.setting(SETTINGS_KEY)) });
      await refreshLog();
    })();
    return opening;
  };

  AppState.addEventListener('change', (state) => {
    if (engine !== null && view.outing?.phase === 'running') {
      record('app', { state }, Date.now());
    }
  });

  return {
    subscribe: (listener: (next: CheckView) => void) => changes.add(listener),
    view: () => view,
    open,

    configure: (next: Partial<CheckSettings>) => {
      const settings = { ...view.settings, ...next };
      publish({ settings });
      void log?.keep(SETTINGS_KEY, JSON.stringify(settings));
    },

    pick: (anchor: Point | null) => {
      publish({ anchor });
    },

    start: async (words: CheckWords) => {
      await open();
      if (view.outing?.phase === 'running' || view.outing?.phase === 'starting') return;
      const { settings } = view;

      const addresses = await writeNarrationFiles(settings.loop.count);
      const narration = (placeId: string): Narration | null => {
        const number = testPlaceNumber(placeId);
        const source = addresses[number - 1];
        if (source === undefined) return null;
        return { id: placeId, source, title: words.placeName(number), album: words.album };
      };

      const anchor = view.anchor ?? (settings.source === 'recorded' ? mapAreaMiddle() : null);
      const laid = anchor === null ? null : layTestOuting(anchor, settings.loop);
      session =
        settings.source === 'recorded' && laid !== null
          ? createSimulatedLocationSession(recordedWalkOf(laid), { speed: settings.pace })
          : createDeviceLocationSession(expoLocationApi, {
              platform: Platform.OS === 'ios' ? 'ios' : 'android',
              notification: words.notification,
            });

      engine = createOutingEngine({
        session,
        playback: createExpoAudioEngine(),
        route:
          laid === null
            ? { kind: 'at-first-fix', lay: (at) => layTestOuting(at, settings.loop).places }
            : { kind: 'fixed', places: laid.places },
        narration,
        autoPlay: settings.autoPlay,
        otherAudio: settings.otherAudio,
        nowPlaying: { title: words.notification.body, album: words.album },
        record,
        appState: () => AppState.currentState ?? 'unknown',
        now: () => Date.now(),
        battery: readBattery,
      });
      engine.subscribe((outing) => {
        publish({ outing });
      });

      record(
        'check',
        {
          platform: Platform.OS,
          system: String(Platform.Version),
          build: buildMode(),
          engine: engineName(),
          source: settings.source,
          pace: settings.source === 'recorded' ? settings.pace : 1,
          places: settings.loop.count,
          radius: settings.loop.radiusMeters,
          laidAt: anchor === null ? 'first fix' : 'point',
          otherAudio: settings.otherAudio,
          autoPlay: settings.autoPlay,
          map: settings.mapArchive === '' ? 'none' : 'archive',
        },
        Date.now(),
      );
      await engine.start();
    },

    stop: async () => {
      await engine?.stop();
    },

    outing: () => engine,

    logTiming: (timing: PlannerTiming) => {
      void open().then(() => {
        record(
          'planner',
          {
            runsMs: timing.runsMs,
            medianMs: timing.medianMs,
            slowestMs: timing.slowestMs,
            withinLimit: timing.withinLimit,
            candidates: timing.candidates,
            stops: timing.stops,
            build: timing.mode,
            engine: timing.engine,
          },
          Date.now(),
        );
      });
    },

    exportLog: async () => {
      await open();
      if (log === null) return;
      const name = `outing-check-${new Date().toISOString().replace(/[:.]/g, '-')}.jsonl`;
      const file = new File(Paths.cache, name);
      file.create({ overwrite: true });
      await file.write(await log.exportText());
      await shareAsync(file.uri, { mimeType: 'application/x-ndjson', dialogTitle: name });
    },

    clearLog: async () => {
      await open();
      await log?.clear();
      await refreshLog();
    },
  };
}

/** The one check of the phone. */
export const outingCheck = createCheckStore();
