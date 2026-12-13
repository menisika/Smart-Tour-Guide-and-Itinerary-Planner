import type { MessageKey } from '@promenade/i18n';

import type { CheckEntry } from './check-log';
import { testPlaceNumber } from './test-outing';

/** A line of the log as the screen of the check shows it: words only, no identifier. */
export interface ShownLine {
  readonly label: string;
  readonly note?: string;
  readonly is?: 'ok' | 'warn';
}

type T = (key: MessageKey, values?: Record<string, string | number>) => string;

const TRIGGER_KEYS: Readonly<Record<string, MessageKey>> = {
  arrived: 'check.log.arrived',
  ask: 'check.log.ask',
  left: 'check.log.left',
  'story-start': 'check.log.story-start',
  'story-queued': 'check.log.story-queued',
  'tell-me-on-the-way': 'check.log.tell-me-on-the-way',
  passed: 'check.log.passed',
  'replanning-offered': 'check.log.replanning-offered',
  visit: 'check.log.visit',
};

const AUDIO_KEYS: Readonly<Record<string, MessageKey>> = {
  playing: 'check.log.playing',
  paused: 'check.log.paused',
  finished: 'check.log.finished',
  skipped: 'check.log.skipped',
  error: 'check.log.error',
};

const FOCUS_KEYS: Readonly<Record<string, MessageKey>> = {
  lowered: 'check.log.focus.lowered',
  restored: 'check.log.focus.restored',
  paused: 'check.log.focus.paused',
  resumed: 'check.log.focus.resumed',
  taken: 'check.log.focus.taken',
};

const APP_KEYS: Readonly<Record<string, MessageKey>> = {
  background: 'check.log.app.background',
  active: 'check.log.app.active',
  inactive: 'check.log.app.inactive',
};

const text = (value: unknown): string => (typeof value === 'string' ? value : '');

/** The Place a line is about, by its name in the test area. */
function placeOf(entry: CheckEntry, t: T): string | undefined {
  const id = text(entry.detail.place) || text(entry.detail.scene) || text(entry.detail.to);
  const number = testPlaceNumber(id);
  return number === 0 ? undefined : t('check.place', { number });
}

/** Where the application was: the note says it when it was behind the lock screen or another one. */
function whereApp(entry: CheckEntry, t: T): string | undefined {
  return entry.detail.app === 'background' ? t('check.log.locked') : undefined;
}

function joined(...parts: (string | undefined)[]): string | undefined {
  const kept = parts.filter((part): part is string => part !== undefined && part !== '');
  return kept.length === 0 ? undefined : kept.join(' · ');
}

/** What a line of the log says, in the words of the interface. */
export function shownLine(entry: CheckEntry, t: T): ShownLine {
  const { detail } = entry;
  switch (entry.kind) {
    case 'check':
      return { label: t('check.log.check') };
    case 'session': {
      if (detail.started === true) {
        return detail.locked === true
          ? { label: t('check.log.session.started'), is: 'ok' }
          : { label: t('check.log.session.notLocked'), is: 'warn' };
      }
      if (detail.refused === true) return { label: t('check.log.session.refused'), is: 'warn' };
      if (detail.started === false) return { label: t('check.log.session.failed'), is: 'warn' };
      if (detail.stopped === true) return { label: t('check.log.session.stopped') };
      if (typeof detail.laid === 'number') return { label: t('check.log.session.laid') };
      return { label: t('check.log.session.notice') };
    }
    case 'app':
      return { label: t(APP_KEYS[text(detail.state)] ?? 'check.log.app.inactive') };
    case 'fix-gap': {
      const note = whereApp(entry, t);
      return {
        label: t('check.log.gap', { seconds: Number(detail.seconds ?? 0) }),
        ...(note === undefined ? {} : { note }),
        is: 'warn',
      };
    }
    case 'fix-minute': {
      const note = joined(whereApp(entry, t));
      return {
        label: t('check.log.minute', { count: Number(detail.fixes ?? 0) }),
        ...(note === undefined ? {} : { note }),
      };
    }
    case 'trigger': {
      const note = joined(placeOf(entry, t), whereApp(entry, t));
      return {
        label: t(TRIGGER_KEYS[text(detail.type)] ?? 'check.log.session.notice'),
        ...(note === undefined ? {} : { note }),
        ...(detail.type === 'visit' ? { is: 'ok' as const } : {}),
      };
    }
    case 'auto-start': {
      const note = joined(placeOf(entry, t), whereApp(entry, t));
      return {
        label: t('check.log.auto-start'),
        ...(note === undefined ? {} : { note }),
        is: 'ok',
      };
    }
    case 'audio': {
      const note = joined(placeOf(entry, t), whereApp(entry, t));
      return {
        label: t(AUDIO_KEYS[text(detail.type)] ?? 'check.log.error'),
        ...(note === undefined ? {} : { note }),
        ...(detail.type === 'error' ? { is: 'warn' as const } : {}),
      };
    }
    case 'focus': {
      const note = joined(placeOf(entry, t), whereApp(entry, t));
      return {
        label: t(FOCUS_KEYS[text(detail.change)] ?? 'check.log.focus.paused'),
        ...(note === undefined ? {} : { note }),
      };
    }
    case 'battery':
      return { label: t('check.log.battery') };
    case 'planner':
      return {
        label: t('check.log.planner'),
        note: t('check.timing.ms', { ms: Number(detail.slowestMs ?? 0) }),
        is: detail.withinLimit === true ? 'ok' : 'warn',
      };
    case 'person':
      return { label: t('check.log.person') };
  }
}
