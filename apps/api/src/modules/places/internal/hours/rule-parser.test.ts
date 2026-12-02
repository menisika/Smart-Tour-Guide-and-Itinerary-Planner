import { describe, expect, it } from 'vitest';

import { canonicalRule, openTimes } from './rule-parser.ts';
import { inProcessZone, processZones } from './testing/process-zone.ts';

function wall(reading: string): number {
  return Date.parse(`${reading.replace(' ', 'T')}:00Z`) / 1000;
}

function span(from: string, to: string) {
  return { from: wall(from), to: wall(to) };
}

/** When the rule says "open", or `null` when it is not read. */
function openSpans(rule: string, from: number, to: number) {
  return openTimes(rule, from, to)?.open ?? null;
}

describe('the parser of opening hours', () => {
  it('reads a weekly rule into the spans of a wall clock', () => {
    // 1 March 2027 is a Monday.
    expect(
      openSpans(
        'Mo-Fr 09:00-18:00; Sa 10:00-14:00',
        wall('2027-03-05 00:00'),
        wall('2027-03-09 00:00'),
      ),
    ).toEqual([
      span('2027-03-05 09:00', '2027-03-05 18:00'),
      span('2027-03-06 10:00', '2027-03-06 14:00'),
      span('2027-03-08 09:00', '2027-03-08 18:00'),
    ]);
  });

  it('carries an opening past midnight into the next day, and cuts it at the ends asked for', () => {
    expect(
      openSpans('Fr,Sa 22:00-02:30', wall('2027-03-06 00:00'), wall('2027-03-07 01:00')),
    ).toEqual([
      span('2027-03-06 00:00', '2027-03-06 02:30'),
      span('2027-03-06 22:00', '2027-03-07 01:00'),
    ]);
  });

  it('writes a rule back in one spelling', () => {
    expect(canonicalRule('mo-fr 9:00-18:00;sa,su off')).toBe('Mo-Fr 09:00-18:00; Sa,Su off');
    expect(canonicalRule('Mo-Fr 09:00-18:00; ph off')).toBe('Mo-Fr 09:00-18:00; PH off');
  });

  it.each(['whenever we like', 'Mo-Fr 25:00-26:00', 'Mo-Fr 10:00-18:00 except in summer', ''])(
    'cannot read "%s"',
    (text) => {
      expect(canonicalRule(text)).toBeNull();
    },
  );

  it('refuses a rule that still names holidays: no table of its own may answer', () => {
    expect(
      openSpans('Mo-Fr 09:00-18:00; PH off', wall('2027-03-01 00:00'), wall('2027-03-08 00:00')),
    ).toBeNull();
    expect(
      openSpans('Mo-Fr 09:00-18:00; SH off', wall('2027-03-01 00:00'), wall('2027-03-08 00:00')),
    ).toBeNull();
  });

  it('does not count as open a time the rule itself calls unknown, and says that there was one', () => {
    expect(
      openTimes(
        'Mo 10:00-12:00; Tu 10:00-12:00 unknown "by appointment"; We "on request"',
        wall('2027-03-01 00:00'),
        wall('2027-03-04 00:00'),
      ),
    ).toEqual({ open: [span('2027-03-01 10:00', '2027-03-01 12:00')], unsure: true });

    expect(
      openTimes(
        'Mo 10:00-12:00 open "ring the bell"',
        wall('2027-03-01 00:00'),
        wall('2027-03-04 00:00'),
      ),
    ).toEqual({ open: [span('2027-03-01 10:00', '2027-03-01 12:00')], unsure: false });
  });

  describe('whatever the zone of the process', () => {
    // The night of 14 March 2027 has no 02:00-03:00 in two of these zones, and the
    // night of 7 November has 01:00-02:00 twice.
    const rules = [
      'Mo-Su 02:30-05:00',
      'Mo-Su 01:15-02:45; Su 00:30-02:15,23:00-27:30',
      'Sa 20:00-26:30',
      '24/7',
      'Mar 14: 02:10-02:50',
    ];
    const windows = [
      [wall('2027-03-12 00:00'), wall('2027-03-16 00:00')],
      [wall('2027-11-05 00:00'), wall('2027-11-09 00:00')],
    ] as const;
    const read = () =>
      rules.map((rule) =>
        windows.map(([from, to]) => openSpans(canonicalRule(rule) ?? '', from, to)),
      );

    it('answers the same', () => {
      const answers = processZones.map((zone) => inProcessZone(zone, read));

      for (const answer of answers) expect(answer).toEqual(answers[0]);
    });

    it.each(processZones)('keeps 02:30 on a night the process in $name may not have', (zone) => {
      const spans = inProcessZone(zone, () =>
        openSpans('Mo-Su 02:30-05:00', wall('2027-03-14 00:00'), wall('2027-03-15 00:00')),
      );

      expect(spans).toEqual([span('2027-03-14 02:30', '2027-03-14 05:00')]);
    });
  });

  describe('the date of the runtime', () => {
    it('is put back after a rule was read', () => {
      const before = globalThis.Date;

      openSpans('Mo-Su 10:00-12:00', wall('2027-03-01 00:00'), wall('2027-03-02 00:00'));
      canonicalRule('Mo-Su 10:00-12:00');

      expect(globalThis.Date).toBe(before);
      expect(new Date(2027, 2, 14, 12).getTimezoneOffset()).toBe(
        new before(2027, 2, 14, 12).getTimezoneOffset(),
      );
    });

    it('is put back after a rule could not be read', () => {
      const before = globalThis.Date;

      expect(openSpans('no rule at all', 0, 86_400)).toBeNull();
      expect(canonicalRule('no rule at all')).toBeNull();

      expect(globalThis.Date).toBe(before);
    });
  });
});
