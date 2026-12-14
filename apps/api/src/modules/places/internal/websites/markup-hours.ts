import { canonicalRule } from '../hours/rule-parser.ts';
import type { MarkupHours } from './page-reading.ts';

/**
 * Hours from schema.org markup in the syntax of the map (ADR-0031, point 17),
 * read by a program and no model: `openingHours` is written in nearly that
 * syntax already (`Mo-Fr 10:00-19:00`); `openingHoursSpecification` gives
 * days and the times each opens and closes, which are grouped by their times.
 * The result is the rule as the standard parser writes it back, so that two
 * spellings of one week compare equal — `null` when the parser cannot read
 * it, which is then no markup at all.
 */

const DAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'] as const;
const DAY_NAMES: Readonly<Record<string, (typeof DAYS)[number]>> = {
  monday: 'Mo',
  tuesday: 'Tu',
  wednesday: 'We',
  thursday: 'Th',
  friday: 'Fr',
  saturday: 'Sa',
  sunday: 'Su',
  mo: 'Mo',
  tu: 'Tu',
  we: 'We',
  th: 'Th',
  fr: 'Fr',
  sa: 'Sa',
  su: 'Su',
};

/** `https://schema.org/Monday`, `Monday`, `Mo` → `Mo`. */
function dayOf(written: string): (typeof DAYS)[number] | null {
  const last = written.split('/').pop()?.trim().toLowerCase() ?? '';
  return DAY_NAMES[last] ?? null;
}

/** `10:00:00`, `10:00`, `10.00` → `10:00`; a closing at midnight is `24:00`. */
function timeOf(written: string, closing: boolean): string | null {
  const found = /^(\d{1,2})[:.](\d{2})/.exec(written.trim());
  if (found === null) return null;
  const hours = Number(found[1]);
  const minutes = Number(found[2]);
  if (hours > 24 || minutes > 59) return null;
  if (closing && hours === 0 && minutes === 0) return '24:00';
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

/** Days as the map writes them: runs of three or more as a range — `Mo-Fr,Su`. */
function daysWritten(days: ReadonlySet<(typeof DAYS)[number]>): string {
  const runs: string[] = [];
  let index = 0;
  while (index < DAYS.length) {
    const day = DAYS[index];
    if (day === undefined || !days.has(day)) {
      index += 1;
      continue;
    }
    let last = index;
    while (last + 1 < DAYS.length && days.has(DAYS[last + 1] ?? 'Mo')) last += 1;
    const first = DAYS[index] ?? 'Mo';
    const end = DAYS[last] ?? 'Mo';
    if (last - index >= 2) runs.push(`${first}-${end}`);
    else runs.push(...DAYS.slice(index, last + 1));
    index = last + 1;
  }
  return runs.join(',');
}

/** One `openingHours` value as the map writes it: dashes and spaces made plain. */
function textRule(value: string): string {
  return value
    .replace(/[–—]/g, '-')
    .replace(/\s*-\s*/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

/** What markup says of the hours, as one rule of the map; `null` when it says nothing readable. */
export function markupRule(markup: readonly MarkupHours[]): string | null {
  const parts: string[] = [];
  for (const one of markup) {
    if (one.kind === 'text') parts.push(textRule(one.value));
  }
  const byTimes = new Map<string, Set<(typeof DAYS)[number]>>();
  for (const one of markup) {
    if (one.kind !== 'spec') continue;
    const opens = timeOf(one.opens, false);
    const closes = timeOf(one.closes, true);
    if (opens === null || closes === null) continue;
    const key = `${opens}-${closes}`;
    const days = byTimes.get(key) ?? new Set();
    for (const day of one.days) {
      const known = dayOf(day);
      if (known !== null) days.add(known);
    }
    byTimes.set(key, days);
  }
  for (const [times, days] of byTimes) {
    const written = daysWritten(days);
    if (written !== '') parts.push(`${written} ${times}`);
  }
  if (parts.length === 0) return null;
  return canonicalRule(parts.join('; '));
}

/** The hours of the base as the parser writes them back; `null` when it cannot read them. */
export function baseRule(openingHours: string | null): string | null {
  return openingHours === null ? null : canonicalRule(openingHours);
}
