/**
 * Orders by identifier, comparing UTF-16 code units. `localeCompare` would
 * depend on the engine's locale data and is therefore not used.
 */
export function compareIds(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

/**
 * The whole part of a quotient, rounded toward zero. It is never the negative
 * zero, which `Math.trunc` gives for a small negative quotient and which would
 * not compare as equal to zero everywhere.
 *
 * Exact as long as the numerator is a safe integer.
 */
export function wholeQuotient(numerator: number, denominator: number): number {
  const quotient = Math.trunc(numerator / denominator);
  return quotient === 0 ? 0 : quotient;
}
