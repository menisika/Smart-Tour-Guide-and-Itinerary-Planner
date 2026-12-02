/**
 * What the two binary files of a city version share (`docs/development.md`,
 * "The base of Places and walking times"): a header of eight 32-bit words,
 * little-endian sections that each start at a multiple of four bytes, and the
 * Travel Mode as a number.
 */
import type { TravelMode } from '@promenade/contracts';

import { type FormatProblem, RoutingFormatError } from './errors.ts';

export const HEADER_WORDS = 8;
export const HEADER_BYTES = 32;

/** The Travel Mode as the header of a file states it. */
const travelModeCodes = { foot: 0, bicycle: 1, car: 2 } as const satisfies Readonly<
  Record<TravelMode, number>
>;
const travelModesByCode: readonly TravelMode[] = ['foot', 'bicycle', 'car'];

export function travelModeCode(travelMode: TravelMode): number {
  return travelModeCodes[travelMode];
}

/** The next multiple of four bytes: where the section after `offset` starts. */
export function aligned(offset: number): number {
  return Math.ceil(offset / 4) * 4;
}

/** True where the engine itself stores numbers little-endian, as the files do. */
const LITTLE_ENDIAN_ENGINE = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;

/**
 * The bytes of one file, read section by section.
 *
 * A section is read **without copying** where that is possible — on a
 * little-endian engine, when the bytes start at a multiple of the width — and
 * the arrays then keep looking at the bytes they were read from: whoever hands
 * the bytes over must not change them afterwards. Otherwise the section is
 * copied number by number, with the same result.
 */
export class FileReader {
  readonly byteLength: number;
  private readonly bytes: Uint8Array;
  private readonly view: DataView;

  constructor(bytes: Uint8Array) {
    this.bytes = bytes;
    this.byteLength = bytes.byteLength;
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  uint32(offset: number): number {
    return this.view.getUint32(offset, true);
  }

  uint32s(offset: number, count: number): Uint32Array {
    const start = this.bytes.byteOffset + offset;
    if (LITTLE_ENDIAN_ENGINE && start % 4 === 0) {
      return new Uint32Array(this.bytes.buffer, start, count);
    }
    const values = new Uint32Array(count);
    for (let index = 0; index < count; index += 1) {
      values[index] = this.view.getUint32(offset + 4 * index, true);
    }
    return values;
  }

  uint16s(offset: number, count: number): Uint16Array {
    const start = this.bytes.byteOffset + offset;
    if (LITTLE_ENDIAN_ENGINE && start % 2 === 0) {
      return new Uint16Array(this.bytes.buffer, start, count);
    }
    const values = new Uint16Array(count);
    for (let index = 0; index < count; index += 1) {
      values[index] = this.view.getUint16(offset + 2 * index, true);
    }
    return values;
  }

  uint8s(offset: number, count: number): Uint8Array {
    return this.bytes.subarray(offset, offset + count);
  }
}

/** A file being written: sections one after another, each at a multiple of four bytes. */
export class FileWriter {
  readonly bytes: Uint8Array;
  private readonly view: DataView;
  private offset = 0;

  constructor(byteLength: number) {
    this.bytes = new Uint8Array(byteLength);
    this.view = new DataView(this.bytes.buffer);
  }

  uint32s(values: Iterable<number>): void {
    this.offset = aligned(this.offset);
    for (const value of values) {
      this.view.setUint32(this.offset, value, true);
      this.offset += 4;
    }
  }

  uint16s(values: Iterable<number>): void {
    this.offset = aligned(this.offset);
    for (const value of values) {
      this.view.setUint16(this.offset, value, true);
      this.offset += 2;
    }
  }

  uint8s(values: Uint8Array): void {
    this.offset = aligned(this.offset);
    this.bytes.set(values, this.offset);
    this.offset += values.length;
  }
}

export function refuse(problem: FormatProblem, message: string): never {
  throw new RoutingFormatError(problem, message);
}

interface Format {
  /** What the file is, for the message of a refusal. */
  readonly name: string;
  readonly magic: number;
  readonly version: number;
}

/**
 * Checks the first three words of a header — magic, format version, Travel
 * Mode — and gives the reader of the rest. The words after them belong to the
 * format.
 */
export function openFile(bytes: Uint8Array, format: Format, travelMode: TravelMode): FileReader {
  const file = new FileReader(bytes);
  if (file.byteLength < HEADER_BYTES) {
    refuse('wrong-length', `${format.name}: ${file.byteLength} bytes do not hold a header.`);
  }
  if (file.uint32(0) !== format.magic) {
    refuse('not-this-format', `${format.name}: the file does not start with its magic number.`);
  }
  const version = file.uint32(4);
  if (version !== format.version) {
    refuse(
      'unsupported-version',
      `${format.name}: format version ${version}, and this reader knows ${format.version}.`,
    );
  }
  const written = travelModesByCode[file.uint32(8)];
  if (written !== travelMode) {
    refuse(
      'other-travel-mode',
      `${format.name}: the file is of the Travel Mode ${written ?? 'unknown'}, not of ${travelMode}.`,
    );
  }
  return file;
}
