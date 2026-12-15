import type { Translator } from '@promenade/i18n';

/**
 * Opening hours as the map writes them (`Mo-Fr 10:00-21:00; Sa,Su 10:00-18:00`)
 * said in the language of the reader: the days by the names the language
 * gives them, the times by its clock — `пн–пт 10:00–21:00; сб, вс 10:00–18:00`,
 * `Mon–Fri 10:00 AM–9:00 PM; Sat, Sun 10:00 AM–6:00 PM`.
 *
 * It reads the part of the syntax of OpenStreetMap that a list of Places
 * needs to be read at a glance: rules of days and times, `off`, `24/7`,
 * public holidays. Anything else — months, weeks, sunrise, comments — is
 * `null`, and the list says the hours cannot be read; the page of the Place
 * and the planner read the whole syntax on the server.
 */

const DAY_CODES = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'] as const;
const DAY = '(?:Mo|Tu|We|Th|Fr|Sa|Su|PH)';
const DAYS = `${DAY}(?:-${DAY})?(?:,${DAY}(?:-${DAY})?)*`;
const TIME = '\\d{1,2}:\\d{2}-\\d{1,2}:\\d{2}\\+?';
const TIMES = `${TIME}(?:,${TIME})*`;
const RULE = new RegExp(`^(?:(${DAYS}):?(?:\\s+|$))?(${TIMES}|off|closed|24/7)?$`);

/** A Monday: the week the names of the days are taken from. */
const MONDAY = Date.UTC(2001, 0, 1, 12);
const DAY_MS = 86_400_000;

function dayName(locale: string, index: number): string {
  return new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' }).format(
    MONDAY + index * DAY_MS,
  );
}

/** A time of the map, `09:30`, by the reader's clock; `null` when it is no time of a day. */
function timeOf(translator: Translator, written: string): string | null {
  const [hours, minutes] = written.split(':').map(Number);
  if (hours === undefined || minutes === undefined || hours > 24 || minutes > 59) return null;
  if (hours === 24 && minutes > 0) return null;
  return translator.time(Date.UTC(2001, 0, 1, hours, minutes), 'UTC');
}

function daysOf(translator: Translator, written: string): string | null {
  if (written === 'Mo-Su') return translator.t('console.hours.daily');
  const parts: string[] = [];
  for (const range of written.split(',')) {
    const [from, to] = range.split('-');
    const name = (code: string | undefined): string | null => {
      if (code === 'PH') return translator.t('console.hours.holidays');
      const index = DAY_CODES.indexOf(code as (typeof DAY_CODES)[number]);
      return index < 0 ? null : dayName(translator.locale, index);
    };
    const first = name(from);
    if (first === null) return null;
    if (to === undefined) {
      parts.push(first);
      continue;
    }
    const last = name(to);
    if (last === null || from === 'PH' || to === 'PH') return null;
    parts.push(`${first}–${last}`);
  }
  return parts.join(', ');
}

function timesOf(translator: Translator, written: string): string | null {
  const spans: string[] = [];
  for (const span of written.split(',')) {
    const [from, to] = span.replace(/\+$/, '').split('-');
    const opens = from === undefined ? null : timeOf(translator, from);
    const closes = to === undefined ? null : timeOf(translator, to);
    if (opens === null || closes === null) return null;
    spans.push(`${opens}–${closes}`);
  }
  return spans.join(', ');
}

/** One rule — `Sa,Su 10:00-18:00`, `Mo off`, `24/7` — in words; `null` when it is beyond the part read. */
function ruleOf(translator: Translator, rule: string): string | null {
  const { t } = translator;
  const found = RULE.exec(rule);
  if (found === null) return null;
  const [, writtenDays, what] = found;
  if (writtenDays === undefined && what === undefined) return null;
  const days =
    writtenDays === undefined
      ? what === '24/7'
        ? null
        : t('console.hours.daily')
      : daysOf(translator, writtenDays);
  if (writtenDays !== undefined && days === null) return null;
  if (what === 'off' || what === 'closed') {
    return days === null ? null : t('console.hours.off', { days });
  }
  if (what === undefined || what === '24/7') {
    return days === null
      ? t('console.hours.always')
      : t('console.hours.rule', { days, times: t('console.hours.always') });
  }
  const times = timesOf(translator, what);
  if (times === null || days === null) return null;
  return t('console.hours.rule', { days, times });
}

/** The hours in words, or `null` when they are written beyond the part this reads. */
export function hoursInWords(translator: Translator, openingHours: string): string | null {
  const written = openingHours
    .trim()
    // A list of days or of times written with spaces after its commas.
    .replace(new RegExp(`(${DAY})\\s*,\\s*(?=${DAY}\\b)`, 'g'), '$1,')
    .replace(/(\d)\s*,\s*(?=\d)/g, '$1,')
    .replace(/\s*-\s*(?=\d)/g, '-')
    .replace(/(\d)\s*-\s*/g, '$1-');
  if (written === '') return null;
  const rules = written
    .split(/\s*(?:;|\|\|)\s*|(?<=\d|off|closed)\s*,\s*(?=(?:Mo|Tu|We|Th|Fr|Sa|Su|PH)\b)/)
    .filter((rule) => rule !== '');
  const said: string[] = [];
  for (const rule of rules) {
    const words = ruleOf(translator, rule);
    if (words === null) return null;
    said.push(words);
  }
  return said.length === 0 ? null : said.join('; ');
}
