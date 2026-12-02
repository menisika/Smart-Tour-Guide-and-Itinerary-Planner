/**
 * A day of a calendar, as a whole number: the days since 1 January 1970.
 *
 * A day here has no time zone and no clock — it is a square of a wall
 * calendar. Whose midnight starts it is decided where the day meets a city
 * (`city-clock.ts`), so nothing in this file reads the zone of the process.
 */
export const SECONDS_PER_DAY = 86_400;

const WRITTEN_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** The number of the day written `YYYY-MM-DD`, or `null` when no calendar has such a day. */
export function dayNumberOf(day: string): number | null {
  const written = WRITTEN_DAY.exec(day);
  if (written === null) return null;

  const milliseconds = Date.UTC(Number(written[1]), Number(written[2]) - 1, Number(written[3]));
  // 30 February is carried over into March by the runtime: only a day that reads back as it
  // was written is a day. Years before 100 do not read back and are refused with it.
  if (new Date(milliseconds).toISOString().slice(0, 10) !== day) return null;

  return milliseconds / (SECONDS_PER_DAY * 1000);
}

/** The day as it is written, `YYYY-MM-DD`. */
export function writtenDayOf(dayNumber: number): string {
  return new Date(dayNumber * SECONDS_PER_DAY * 1000).toISOString().slice(0, 10);
}

/** The day of the week, `0` for Sunday to `6` for Saturday. */
export function weekdayOf(dayNumber: number): number {
  // 1 January 1970 was a Thursday.
  return (((dayNumber + 4) % 7) + 7) % 7;
}

/** The Monday of the week the day lies in. */
export function mondayOf(dayNumber: number): number {
  return dayNumber - ((weekdayOf(dayNumber) + 6) % 7);
}
