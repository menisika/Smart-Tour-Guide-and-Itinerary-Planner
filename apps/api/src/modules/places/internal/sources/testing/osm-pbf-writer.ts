import { deflateSync } from 'node:zlib';

/**
 * Writes an extract of the map in the PBF format of OpenStreetMap — the format
 * of a country's extract, which DuckDB reads — from elements in the JSON form
 * of the map: the form the streets of the fixed town are drawn in. It exists
 * so that a test can hand the reader of extracts a small file of an invented
 * town, written as data beside it, instead of a slice of a real country.
 *
 * It writes what a reader needs and nothing more: a header block that asks
 * for the schema and dense nodes, then one block of dense nodes, one of ways
 * and one of relations, each compressed with zlib as extracts are. No author,
 * version or date is written; coordinates are kept to seven decimals, as the
 * format keeps them.
 *
 * Specification: https://wiki.openstreetmap.org/wiki/PBF_Format
 */

/** An element of the JSON form of the map. */
export type OsmJsonElement =
  | {
      readonly type: 'node';
      readonly id: number;
      readonly lat: number;
      readonly lon: number;
      readonly tags?: Readonly<Record<string, string>>;
    }
  | {
      readonly type: 'way';
      readonly id: number;
      readonly nodes: readonly number[];
      readonly tags?: Readonly<Record<string, string>>;
    }
  | {
      readonly type: 'relation';
      readonly id: number;
      readonly members: readonly {
        readonly type: 'node' | 'way' | 'relation';
        readonly ref: number;
        readonly role: string;
      }[];
      readonly tags?: Readonly<Record<string, string>>;
    };

// ── Protocol buffers ────────────────────────────────────────────────────────

/** A message being written: fields appended one after another. */
class Message {
  private readonly parts: Uint8Array[] = [];

  /** Field number and wire type. */
  private key(field: number, wireType: number): void {
    this.parts.push(varint(BigInt((field << 3) | wireType)));
  }

  uint(field: number, value: number | bigint): this {
    this.key(field, 0);
    this.parts.push(varint(BigInt(value)));
    return this;
  }

  sint(field: number, value: number | bigint): this {
    this.key(field, 0);
    this.parts.push(varint(zigzag(BigInt(value))));
    return this;
  }

  bytes(field: number, value: Uint8Array): this {
    this.key(field, 2);
    this.parts.push(varint(BigInt(value.byteLength)), value);
    return this;
  }

  string(field: number, value: string): this {
    return this.bytes(field, new TextEncoder().encode(value));
  }

  message(field: number, value: Message): this {
    return this.bytes(field, value.toBytes());
  }

  /** A packed repeated field of unsigned varints. */
  packedUint(field: number, values: readonly (number | bigint)[]): this {
    return values.length === 0
      ? this
      : this.bytes(field, concat(values.map((value) => varint(BigInt(value)))));
  }

  /** A packed repeated field of signed (zigzag) varints. */
  packedSint(field: number, values: readonly (number | bigint)[]): this {
    return values.length === 0
      ? this
      : this.bytes(field, concat(values.map((value) => varint(zigzag(BigInt(value))))));
  }

  toBytes(): Uint8Array {
    return concat(this.parts);
  }
}

function varint(value: bigint): Uint8Array {
  if (value < 0n) throw new RangeError(`A varint is not negative: ${value}.`);
  const bytes: number[] = [];
  let rest = value;
  do {
    const low = Number(rest & 0x7fn);
    rest >>= 7n;
    bytes.push(rest === 0n ? low : low | 0x80);
  } while (rest !== 0n);
  return Uint8Array.from(bytes);
}

function zigzag(value: bigint): bigint {
  return value >= 0n ? value << 1n : (-value << 1n) - 1n;
}

function concat(parts: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((total, part) => total + part.byteLength, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.byteLength;
  }
  return out;
}

/** Differences from the previous value, the first from zero: how the format packs ids and coordinates. */
function deltas(values: readonly bigint[]): bigint[] {
  return values.map((value, index) => value - (index === 0 ? 0n : (values[index - 1] ?? 0n)));
}

// ── Blocks ──────────────────────────────────────────────────────────────────

/** The strings of one block: index 0 is the empty string, as the format asks. */
class StringTable {
  private readonly indexes = new Map<string, number>([['', 0]]);

  of(text: string): number {
    const known = this.indexes.get(text);
    if (known !== undefined) return known;
    const index = this.indexes.size;
    this.indexes.set(text, index);
    return index;
  }

  toMessage(): Message {
    const table = new Message();
    for (const text of this.indexes.keys()) table.string(1, text);
    return table;
  }
}

/** Degrees to the units of the format at its default granularity of 100 nanodegrees. */
function units(degrees: number): bigint {
  return BigInt(Math.round(degrees * 10_000_000));
}

function tagIndexes(
  strings: StringTable,
  tags: Readonly<Record<string, string>> | undefined,
): { keys: number[]; values: number[] } {
  const keys: number[] = [];
  const values: number[] = [];
  for (const [key, value] of Object.entries(tags ?? {}).sort(([a], [b]) => (a < b ? -1 : 1))) {
    keys.push(strings.of(key));
    values.push(strings.of(value));
  }
  return { keys, values };
}

const MEMBER_TYPES = { node: 0, way: 1, relation: 2 } as const;

function primitiveBlock(strings: StringTable, group: Message): Uint8Array {
  return new Message().message(1, strings.toMessage()).message(2, group).toBytes();
}

function nodesBlock(nodes: readonly Extract<OsmJsonElement, { type: 'node' }>[]): Uint8Array {
  const strings = new StringTable();
  const keysValues: number[] = [];
  for (const node of nodes) {
    const { keys, values } = tagIndexes(strings, node.tags);
    keys.forEach((key, index) => keysValues.push(key, values[index] ?? 0));
    keysValues.push(0);
  }
  const dense = new Message()
    .packedSint(1, deltas(nodes.map((node) => BigInt(node.id))))
    .packedSint(8, deltas(nodes.map((node) => units(node.lat))))
    .packedSint(9, deltas(nodes.map((node) => units(node.lon))))
    .packedUint(10, keysValues);
  return primitiveBlock(strings, new Message().message(2, dense));
}

function waysBlock(ways: readonly Extract<OsmJsonElement, { type: 'way' }>[]): Uint8Array {
  const strings = new StringTable();
  const group = new Message();
  for (const way of ways) {
    const { keys, values } = tagIndexes(strings, way.tags);
    group.message(
      3,
      new Message()
        .uint(1, way.id)
        .packedUint(2, keys)
        .packedUint(3, values)
        .packedSint(8, deltas(way.nodes.map((id) => BigInt(id)))),
    );
  }
  return primitiveBlock(strings, group);
}

function relationsBlock(
  relations: readonly Extract<OsmJsonElement, { type: 'relation' }>[],
): Uint8Array {
  const strings = new StringTable();
  const group = new Message();
  for (const relation of relations) {
    const { keys, values } = tagIndexes(strings, relation.tags);
    group.message(
      4,
      new Message()
        .uint(1, relation.id)
        .packedUint(2, keys)
        .packedUint(3, values)
        .packedUint(
          8,
          relation.members.map((member) => strings.of(member.role)),
        )
        .packedSint(9, deltas(relation.members.map((member) => BigInt(member.ref))))
        .packedUint(
          10,
          relation.members.map((member) => MEMBER_TYPES[member.type]),
        ),
    );
  }
  return primitiveBlock(strings, group);
}

/** One block of the file: its length, its header, and the block itself compressed. */
function fileBlock(type: 'OSMHeader' | 'OSMData', content: Uint8Array): Uint8Array {
  const blob = new Message().uint(2, content.byteLength).bytes(3, deflateSync(content)).toBytes();
  const header = new Message().string(1, type).uint(3, blob.byteLength).toBytes();
  const length = new Uint8Array(4);
  new DataView(length.buffer).setUint32(0, header.byteLength, false);
  return concat([length, header, blob]);
}

/**
 * The extract as the bytes of a `.osm.pbf` file. Nodes, ways and relations
 * are written in ascending order of identifier, each kind in a block of its
 * own, as the format expects of a sorted file.
 */
export function osmPbfOf(elements: readonly OsmJsonElement[]): Uint8Array {
  const byId = <Element extends { readonly id: number }>(a: Element, b: Element): number =>
    a.id - b.id;
  const nodes = elements
    .filter((one): one is Extract<OsmJsonElement, { type: 'node' }> => one.type === 'node')
    .sort(byId);
  const ways = elements
    .filter((one): one is Extract<OsmJsonElement, { type: 'way' }> => one.type === 'way')
    .sort(byId);
  const relations = elements
    .filter((one): one is Extract<OsmJsonElement, { type: 'relation' }> => one.type === 'relation')
    .sort(byId);

  const header = new Message()
    .string(4, 'OsmSchema-V0.6')
    .string(4, 'DenseNodes')
    .string(5, 'Sort.Type_then_ID')
    .string(16, 'promenade test writer')
    .toBytes();

  return concat([
    fileBlock('OSMHeader', header),
    ...(nodes.length > 0 ? [fileBlock('OSMData', nodesBlock(nodes))] : []),
    ...(ways.length > 0 ? [fileBlock('OSMData', waysBlock(ways))] : []),
    ...(relations.length > 0 ? [fileBlock('OSMData', relationsBlock(relations))] : []),
  ]);
}
