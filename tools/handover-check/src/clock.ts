/**
 * The clock of a city: the test Route is asked for a told instant — a morning
 * of the next day by the city's clock — so that the Route it gets does not
 * depend on the hour the tool is run at.
 */

/** What the clock of `timeZone` shows at `epochSeconds`, as seconds of a UTC calendar. */
function wallSeconds(epochSeconds: number, timeZone: string): number {
  const read: Record<string, number> = {};
  const parts = new Intl.DateTimeFormat('en-u-ca-gregory-nu-latn', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  }).formatToParts(epochSeconds * 1000);
  for (const part of parts) read[part.type] = Number(part.value);
  return (
    Date.UTC(
      read['year'] ?? 1970,
      (read['month'] ?? 1) - 1,
      read['day'] ?? 1,
      read['hour'] ?? 0,
      read['minute'] ?? 0,
      read['second'] ?? 0,
    ) / 1000
  );
}

/**
 * The instant, in whole seconds since the Unix epoch, at which the clock of
 * `timeZone` shows `hour`:00 on the day `days` after the day it shows at
 * `nowSeconds`.
 */
export function wallClockInstant(
  nowSeconds: number,
  timeZone: string,
  days: number,
  hour: number,
): number {
  const today = new Date(wallSeconds(nowSeconds, timeZone) * 1000);
  const wanted =
    Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() + days, hour) / 1000;
  // The offset of the zone at a first guess, then at the instant it gives, for a day the clocks move.
  let instant = wanted - (wallSeconds(wanted, timeZone) - wanted);
  instant = wanted - (wallSeconds(instant, timeZone) - instant);
  return instant;
}
