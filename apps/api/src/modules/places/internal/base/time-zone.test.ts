import { describe, expect, it } from 'vitest';

import { isTimeZone } from './time-zone.ts';

describe('isTimeZone', () => {
  it.each(['UTC', 'Etc/GMT-3', 'Etc/GMT+5'])('knows the zone %s', (name) => {
    expect(isTimeZone(name)).toBe(true);
  });

  it.each(['', 'Nowhere/Never', 'Etc/GMT+99', 'not a zone'])('does not know "%s"', (name) => {
    expect(isTimeZone(name)).toBe(false);
  });

  it('refuses a fixed offset: an offset is not a zone', () => {
    expect(isTimeZone('+03:00')).toBe(false);
    expect(isTimeZone('-0500')).toBe(false);
  });
});
