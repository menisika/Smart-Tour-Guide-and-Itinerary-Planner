// Compares our walking times between Places with the pedestrian times of a
// Valhalla service started by `walk.sh`, on a seeded sample of pairs of Places
// of a published city version. Prints the summary; writes the sample and the
// result to a JSON file. Run through `walk.sh`.
//
// "Ours" is what the planner is given: the whole seconds at normal pace that the
// sparse matrix of the version stores for the pair, from the Place's own node to
// the other's, the connector from the street to the door included. Valhalla is
// asked for the same two coordinates, once with the walking speed of our graph
// (1 250 mm/s, 4.5 km/h) — the difference then is the graph, the snapping and
// the rules of what may be walked — and once with its own default (5.1 km/h).
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { parseArgs } from 'node:util';

import { loadCity } from './city.ts';

const { values } = parseArgs({
  options: {
    city: { type: 'string' },
    version: { type: 'string' },
    valhalla: { type: 'string' },
    count: { type: 'string', default: '600' },
    seed: { type: 'string', default: '2026' },
    out: { type: 'string' },
    'valhalla-image': { type: 'string', default: '' },
    'extract-date': { type: 'string', default: '' },
  },
});
if (values.city === undefined || values.valhalla === undefined || values.out === undefined) {
  console.error('Usage: compare-walking.ts --city <id> --valhalla <url> --out <file> [--version <id>] [--count n] [--seed n]');
  process.exit(2);
}
const total = Number(values.count);
/** Our graph walks 1 250 millimetres a second. */
const OUR_SPEED_KMH = 4.5;
/** The bands of our time that the sample is spread over evenly, in seconds. */
const BANDS: readonly (readonly [number, number])[] = [
  [0, 300],
  [300, 900],
  [900, 1800],
  [1800, 2700],
];

function generator(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const random = generator(Number(values.seed));

const city = await loadCity(values.city, values.version);
const { matrix, places } = city;

interface Pair {
  from: string;
  to: string;
  fromAt: [number, number];
  toAt: [number, number];
  band: number;
  oursSeconds: number;
  valhallaSeconds: number | null;
  valhallaDefaultSeconds: number | null;
  valhallaMeters: number | null;
}

const pairs: Pair[] = [];
const seen = new Set<string>();
for (let band = 0; band < BANDS.length; band += 1) {
  const [low, high] = BANDS[band] as readonly [number, number];
  const share = Math.round(total / BANDS.length);
  let drawn = 0;
  for (let attempt = 0; attempt < share * 2000 && drawn < share; attempt += 1) {
    const a = Math.floor(random() * places.length);
    const first = matrix.firstPair[a] as number;
    const last = matrix.firstPair[a + 1] as number;
    if (last === first) continue;
    const slot = first + Math.floor(random() * (last - first));
    const seconds = matrix.seconds[slot] as number;
    if (seconds < low || seconds >= high) continue;
    const b = matrix.to[slot] as number;
    const key = `${a}>${b}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const from = places[a]!;
    const to = places[b]!;
    pairs.push({
      from: from.placeId,
      to: to.placeId,
      fromAt: [from.location.latitude, from.location.longitude],
      toAt: [to.location.latitude, to.location.longitude],
      band,
      oursSeconds: seconds,
      valhallaSeconds: null,
      valhallaDefaultSeconds: null,
      valhallaMeters: null,
    });
    drawn += 1;
  }
}

async function ask(pair: Pair, speedKmh: number | null): Promise<{ seconds: number | null; meters: number | null }> {
  const response = await fetch(`${values.valhalla}/sources_to_targets`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      sources: [{ lat: pair.fromAt[0], lon: pair.fromAt[1] }],
      targets: [{ lat: pair.toAt[0], lon: pair.toAt[1] }],
      costing: 'pedestrian',
      ...(speedKmh === null ? {} : { costing_options: { pedestrian: { walking_speed: speedKmh } } }),
    }),
  });
  if (!response.ok) throw new Error(`Valhalla answered ${response.status}: ${await response.text()}`);
  const body = (await response.json()) as { sources_to_targets: { time: number | null; distance: number | null }[][] };
  const cell = body.sources_to_targets[0]?.[0];
  return {
    seconds: cell?.time ?? null,
    meters: cell?.distance === null || cell?.distance === undefined ? null : Math.round(cell.distance * 1000),
  };
}

for (const pair of pairs) {
  const matched = await ask(pair, OUR_SPEED_KMH);
  const own = await ask(pair, null);
  pair.valhallaSeconds = matched.seconds;
  pair.valhallaMeters = matched.meters;
  pair.valhallaDefaultSeconds = own.seconds;
}

function percentile(sorted: number[], percent: number): number {
  if (sorted.length === 0) return Number.NaN;
  const rank = Math.max(1, Math.ceil((percent * sorted.length) / 100));
  return sorted[rank - 1] as number;
}
const round = (value: number, digits = 2): number => Math.round(value * 10 ** digits) / 10 ** digits;

function summarise(subset: Pair[], reference: (pair: Pair) => number | null) {
  const answered = subset.filter((pair) => reference(pair) !== null);
  const signed = answered
    .map((pair) => ((pair.oursSeconds - (reference(pair) as number)) * 100) / (reference(pair) as number))
    .sort((a, b) => a - b);
  const relative = signed.map(Math.abs).sort((a, b) => a - b);
  const seconds = answered
    .map((pair) => Math.abs(pair.oursSeconds - (reference(pair) as number)))
    .sort((a, b) => a - b);
  return {
    pairs: subset.length,
    valhallaAnswered: answered.length,
    relativeDifferencePercent: {
      median: round(percentile(relative, 50)),
      p90: round(percentile(relative, 90)),
      max: round(relative.at(-1) ?? Number.NaN),
    },
    signedDifferencePercent: { median: round(percentile(signed, 50)), p10: round(percentile(signed, 10)), p90: round(percentile(signed, 90)) },
    absoluteDifferenceSeconds: { median: percentile(seconds, 50), p90: percentile(seconds, 90), max: seconds.at(-1) ?? Number.NaN },
  };
}

const matched = (pair: Pair) => pair.valhallaSeconds;
const result = {
  format: 'yardsticks-walking-1',
  cityVersion: city.manifest.versionId,
  valhallaImage: values['valhalla-image'],
  extractDate: values['extract-date'],
  ourSpeedKmh: OUR_SPEED_KMH,
  seed: Number(values.seed),
  summary: {
    atOurSpeed: summarise(pairs, matched),
    atOurSpeedByBandSeconds: BANDS.map(([low, high], band) => ({
      from: low,
      to: high,
      ...summarise(
        pairs.filter((pair) => pair.band === band),
        matched,
      ),
    })),
    atValhallaDefaultSpeed: summarise(pairs, (pair) => pair.valhallaDefaultSeconds),
  },
  pairs,
};
mkdirSync(dirname(values.out), { recursive: true });
writeFileSync(values.out, JSON.stringify(result, null, 1));

const all = result.summary.atOurSpeed;
console.log(`pairs ${all.pairs}, answered by Valhalla ${all.valhallaAnswered}`);
for (const band of result.summary.atOurSpeedByBandSeconds) {
  console.log(
    `  ours ${String(band.from / 60).padStart(2)}-${String(band.to / 60).padStart(2)} min: ${String(band.valhallaAnswered).padStart(3)} pairs, ` +
      `median ${band.relativeDifferencePercent.median} %, 90th percentile ${band.relativeDifferencePercent.p90} %`,
  );
}
console.log(
  `time difference at our walking speed (${OUR_SPEED_KMH} km/h), ours against Valhalla: ` +
    `median ${all.relativeDifferencePercent.median} %, 90th percentile ${all.relativeDifferencePercent.p90} % ` +
    `(median ${all.absoluteDifferenceSeconds.median} s, 90th percentile ${all.absoluteDifferenceSeconds.p90} s; ` +
    `signed median ${all.signedDifferencePercent.median} %)`,
);
const own = result.summary.atValhallaDefaultSpeed;
console.log(
  `against Valhalla's own pace (5.1 km/h): median ${own.relativeDifferencePercent.median} %, ` +
    `90th percentile ${own.relativeDifferencePercent.p90} %`,
);
console.log(`written ${values.out}`);
