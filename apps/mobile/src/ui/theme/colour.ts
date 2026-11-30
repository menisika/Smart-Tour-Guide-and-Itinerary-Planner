/**
 * Arithmetic on the colours of the tokens. A component never writes a colour;
 * where the design lays a token over something at a given strength, it asks
 * here for that token made translucent.
 */

/** `#rrggbb` or `#rrggbbaa` → the same colour at `alpha` times its own strength. */
export function withAlpha(hex: string, alpha: number): string {
  const digits = hex.replace('#', '');
  const own = digits.length === 8 ? parseInt(digits.slice(6, 8), 16) : 255;
  const strength = Math.max(0, Math.min(255, Math.round(own * alpha)));
  return `#${digits.slice(0, 6)}${strength.toString(16).padStart(2, '0')}`;
}
