/**
 * Whether a text names a time zone of the IANA database, as the runtime knows
 * it. The opening hours of a city are evaluated in its zone (ADR-0029,
 * point 1), so a city is not stored with a zone nobody can compute in.
 *
 * A fixed offset such as `+03:00` is refused although the runtime accepts it:
 * an offset is not a zone — it knows no rule that changes it.
 */
export function isTimeZone(name: string): boolean {
  if (!/^[A-Za-z]/.test(name)) return false;

  try {
    new Intl.DateTimeFormat(undefined, { timeZone: name });
    return true;
  } catch {
    return false;
  }
}
