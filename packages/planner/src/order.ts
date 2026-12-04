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

/**
 * The whole part of the square root of a whole number that is not negative:
 * the greatest whole number whose square is not above it. Newton's method in
 * whole numbers, which every engine computes alike; `Math.sqrt` is not used.
 *
 * Exact as long as the number is a safe integer.
 */
export function wholeSquareRoot(value: number): number {
  if (value < 2) return Math.max(0, value);
  let root = value;
  let next = Math.trunc((root + 1) / 2);
  while (next < root) {
    root = next;
    next = Math.trunc((root + Math.trunc(value / root)) / 2);
  }
  return root;
}
