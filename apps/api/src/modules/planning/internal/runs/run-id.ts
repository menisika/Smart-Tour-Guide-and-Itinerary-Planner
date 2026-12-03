import { randomBytes } from 'node:crypto';

/**
 * The identifier of a run: a UUID of version 7 (RFC 9562), whose first 48
 * bits are the millisecond it was made. Two runs started in the same second
 * — the precision of the times a run keeps — are then still listed in the
 * order they were made, the identifiers comparing as their bytes do.
 */
export function timeOrderedId(
  millis: number = Date.now(),
  random: Uint8Array = randomBytes(10),
): string {
  const bytes = new Uint8Array(16);
  let time = BigInt(Math.floor(millis));
  for (let index = 5; index >= 0; index -= 1) {
    bytes[index] = Number(time & 0xffn);
    time >>= 8n;
  }
  bytes.set(random.subarray(0, 10), 6);
  // The version in the high half of the seventh byte, the variant in the two high bits of the ninth.
  bytes[6] = 0x70 | ((bytes[6] ?? 0) & 0x0f);
  bytes[8] = 0x80 | ((bytes[8] ?? 0) & 0x3f);
  const hex = Buffer.from(bytes).toString('hex');
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join('-');
}
