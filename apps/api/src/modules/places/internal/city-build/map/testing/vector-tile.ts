/**
 * Writes a vector tile — the Mapbox Vector Tile format, version 2, which is
 * what a base map archive holds — and reads back what the tests ask of one.
 * Only what the fixture archives need: lines and polygons, with text, whole
 * numbers and yes-or-no as attributes.
 */

/** The side of a tile in its own units. */
export const TILE_EXTENT = 4096;

export type TilePoint = readonly [x: number, y: number];
export type AttributeValue = string | number | boolean;

export interface TileFeature {
  readonly id: number;
  /** Each part is a line of its own; of a polygon, a ring, the first point not repeated at the end. */
  readonly geometry: 'line' | 'polygon';
  readonly parts: readonly (readonly TilePoint[])[];
  readonly attributes: Readonly<Record<string, AttributeValue>>;
}

export interface TileLayer {
  readonly name: string;
  readonly features: readonly TileFeature[];
}

// ── Protocol buffers, as far as a tile goes ─────────────────────────────────

const VARINT = 0;
const BYTES = 2;

class Message {
  private readonly bytes: number[] = [];

  private varint(value: number): void {
    let rest = value;
    while (rest >= 0x80) {
      this.bytes.push((rest % 0x80) + 0x80);
      rest = Math.floor(rest / 0x80);
    }
    this.bytes.push(rest);
  }

  number(field: number, value: number): this {
    this.varint(field * 8 + VARINT);
    this.varint(value);
    return this;
  }

  embedded(field: number, content: Uint8Array | readonly number[]): this {
    this.varint(field * 8 + BYTES);
    this.varint(content.length);
    for (const byte of content) this.bytes.push(byte);
    return this;
  }

  text(field: number, value: string): this {
    return this.embedded(field, new TextEncoder().encode(value));
  }

  packed(field: number, values: readonly number[]): this {
    const inner = new Message();
    for (const value of values) inner.varint(value);
    return this.embedded(field, inner.bytes);
  }

  done(): Uint8Array {
    return Uint8Array.from(this.bytes);
  }
}

/** A signed step as the format writes it: small either way stays small. */
const zigzag = (value: number): number => (value < 0 ? -2 * value - 1 : 2 * value);

const MOVE_TO = 1;
const LINE_TO = 2;
const CLOSE_PATH = 7;
const command = (id: number, count: number): number => count * 8 + id;

function geometryOf(feature: TileFeature): number[] {
  const commands: number[] = [];
  let penX = 0;
  let penY = 0;
  const step = ([x, y]: TilePoint): void => {
    commands.push(zigzag(x - penX), zigzag(y - penY));
    penX = x;
    penY = y;
  };

  for (const part of feature.parts) {
    const [first, ...rest] = part;
    if (first === undefined || rest.length === 0) continue;

    commands.push(command(MOVE_TO, 1));
    step(first);
    commands.push(command(LINE_TO, rest.length));
    rest.forEach(step);
    if (feature.geometry === 'polygon') commands.push(command(CLOSE_PATH, 1));
  }
  return commands;
}

function valueOf(value: AttributeValue): Uint8Array {
  const message = new Message();
  if (typeof value === 'string') return message.text(1, value).done();
  if (typeof value === 'boolean') return message.number(7, value ? 1 : 0).done();
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(
      `An attribute is text, yes or no, or a whole number from zero, not ${value}.`,
    );
  }
  return message.number(5, value).done();
}

function layerBytes(layer: TileLayer): Uint8Array {
  const keys: string[] = [];
  const values: AttributeValue[] = [];
  const indexIn = <T>(list: T[], item: T): number => {
    const found = list.indexOf(item);
    return found === -1 ? list.push(item) - 1 : found;
  };

  const message = new Message().number(15, 2).text(1, layer.name);
  for (const feature of layer.features) {
    const tags = Object.entries(feature.attributes).flatMap(([key, value]) => [
      indexIn(keys, key),
      indexIn(values, value),
    ]);
    message.embedded(
      2,
      new Message()
        .number(1, feature.id)
        .packed(2, tags)
        .number(3, feature.geometry === 'line' ? 2 : 3)
        .packed(4, geometryOf(feature))
        .done(),
    );
  }
  for (const key of keys) message.text(3, key);
  for (const value of values) message.embedded(4, valueOf(value));
  return message.number(5, TILE_EXTENT).done();
}

/** The bytes of a tile. A layer with no feature is left out, and a tile of no layer is empty. */
export function writeVectorTile(layers: readonly TileLayer[]): Uint8Array {
  const message = new Message();
  for (const layer of layers) {
    if (layer.features.length > 0) message.embedded(3, layerBytes(layer));
  }
  return message.done();
}

// ── Reading back ────────────────────────────────────────────────────────────

interface Field {
  readonly field: number;
  readonly value: number | Uint8Array;
}

function fieldsOf(bytes: Uint8Array): Field[] {
  const fields: Field[] = [];
  let at = 0;
  const varint = (): number => {
    let value = 0;
    let scale = 1;
    for (;;) {
      const byte = bytes[at];
      if (byte === undefined) throw new RangeError('The tile ends in the middle of a number.');
      at += 1;
      value += (byte % 0x80) * scale;
      if (byte < 0x80) return value;
      scale *= 0x80;
    }
  };

  while (at < bytes.byteLength) {
    const key = varint();
    const field = Math.floor(key / 8);
    const wire = key % 8;
    if (wire === VARINT) {
      fields.push({ field, value: varint() });
    } else if (wire === BYTES) {
      const length = varint();
      fields.push({ field, value: bytes.subarray(at, at + length) });
      at += length;
    } else {
      throw new RangeError(`The tile holds a field of a kind (${wire}) this reader does not know.`);
    }
  }
  return fields;
}

const embeddedOf = (fields: readonly Field[], field: number): Uint8Array[] =>
  fields.flatMap((entry) =>
    entry.field === field && entry.value instanceof Uint8Array ? [entry.value] : [],
  );
const numberOf = (fields: readonly Field[], field: number): number | undefined =>
  fields.flatMap((entry) =>
    entry.field === field && typeof entry.value === 'number' ? [entry.value] : [],
  )[0];
/** The numbers of a packed run: varints one after another, with no keys between them. */
function unpacked(bytes: Uint8Array | undefined): number[] {
  const numbers: number[] = [];
  let value = 0;
  let scale = 1;
  for (const byte of bytes ?? []) {
    value += (byte % 0x80) * scale;
    scale *= 0x80;
    if (byte < 0x80) {
      numbers.push(value);
      value = 0;
      scale = 1;
    }
  }
  return numbers;
}

export interface ReadTileLayer {
  readonly name: string;
  readonly extent: number;
  readonly features: readonly {
    readonly id: number | undefined;
    readonly geometry: 'point' | 'line' | 'polygon' | 'unknown';
    readonly attributes: Readonly<Record<string, AttributeValue>>;
  }[];
}

/** The layers of a tile with the attributes of their features; the shapes are not redrawn. */
export function readVectorTile(bytes: Uint8Array): ReadTileLayer[] {
  const text = new TextDecoder();

  return embeddedOf(fieldsOf(bytes), 3).map((layerBytesRead) => {
    const layer = fieldsOf(layerBytesRead);
    const keys = embeddedOf(layer, 3).map((key) => text.decode(key));
    const values = embeddedOf(layer, 4).map((packedValue): AttributeValue => {
      const value = fieldsOf(packedValue);
      const string = embeddedOf(value, 1)[0];
      if (string !== undefined) return text.decode(string);
      const yesOrNo = numberOf(value, 7);
      if (yesOrNo !== undefined) return yesOrNo === 1;
      return numberOf(value, 5) ?? numberOf(value, 4) ?? 0;
    });

    return {
      name: text.decode(embeddedOf(layer, 1)[0] ?? new Uint8Array()),
      extent: numberOf(layer, 5) ?? TILE_EXTENT,
      features: embeddedOf(layer, 2).map((featureBytes) => {
        const feature = fieldsOf(featureBytes);
        const tags = unpacked(embeddedOf(feature, 2)[0]);
        const attributes: Record<string, AttributeValue> = {};
        for (let i = 0; i + 1 < tags.length; i += 2) {
          const key = keys[tags[i] ?? -1];
          const value = values[tags[i + 1] ?? -1];
          if (key !== undefined && value !== undefined) attributes[key] = value;
        }
        const kinds = ['unknown', 'point', 'line', 'polygon'] as const;
        return {
          id: numberOf(feature, 1),
          geometry: kinds[numberOf(feature, 3) ?? 0] ?? 'unknown',
          attributes,
        };
      }),
    };
  });
}
