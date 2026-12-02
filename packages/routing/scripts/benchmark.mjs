/**
 * How long a search takes over a graph of the size of a large city's.
 *
 *   pnpm --filter @promenade/routing benchmark          # a file of about 11 MB
 *   pnpm --filter @promenade/routing benchmark -- 25    # … of about 25 MB
 *
 * The graph is drawn, not read: a square grid of streets walked both ways,
 * with costs and stairways from a seeded generator, so that every run searches
 * the same graph. It prints what it measured and judges nothing — a number
 * here is for a person to read, not a gate.
 */
import { buildGraph, PathSearch, readGraph, writeGraph } from '../src/index.ts';

const megabytes = Number(process.argv[2] ?? 11);
if (!Number.isFinite(megabytes) || megabytes <= 0) {
  throw new Error(`The size of the file is a number of megabytes, not "${process.argv[2]}".`);
}

/** A node of a grid takes about 32 bytes of the file: itself and four edges of seven bytes. */
const BYTES_PER_NODE = 32;
const side = Math.max(2, Math.round(Math.sqrt((megabytes * 1024 * 1024) / BYTES_PER_NODE)));

/** A seeded generator of whole numbers below `bound`, the same on every run. */
function generator(seed) {
  let state = seed >>> 0;
  return (bound) => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    return (state >>> 8) % bound;
  };
}

function gridStreets() {
  const next = generator(20_261_201);
  const edges = [];
  const street = (a, b) => {
    // A block takes 8 to 40 s, and one street in two hundred is a stairway.
    const deciseconds = 80 + next(320);
    const stairs = next(200) === 0;
    edges.push({ from: a, to: b, deciseconds, stairs }, { from: b, to: a, deciseconds, stairs });
  };
  for (let row = 0; row < side; row += 1) {
    for (let column = 0; column < side; column += 1) {
      const node = row * side + column;
      if (column + 1 < side) street(node, node + 1);
      if (row + 1 < side) street(node, node + side);
    }
  }
  return { travelMode: 'foot', nodeCount: side * side, edges };
}

function timed(work) {
  const start = performance.now();
  const result = work();
  return { result, milliseconds: performance.now() - start };
}

/** The middle one of five runs, so that one slow run does not speak for all. */
function median(work) {
  const runs = Array.from({ length: 5 }, () => timed(work).milliseconds).sort((a, b) => a - b);
  return runs[2];
}

const ms = (milliseconds) => `${milliseconds.toFixed(1)} ms`;
const line = (what, value) => {
  console.log(`${what.padEnd(46)} ${value}`);
};

const built = timed(() => buildGraph(gridStreets()));
const written = timed(() => writeGraph(built.result));
const read = timed(() => readGraph(written.result, 'foot'));
const graph = read.result;

const corner = 0;
const centre = Math.trunc(side / 2) * side + Math.trunc(side / 2);
const search = new PathSearch(graph);
const everywhere = { avoidStairs: false, cutOffSeconds: null, until: null };

line('nodes', graph.nodeCount.toLocaleString('en'));
line('directed edges', graph.edgeCount.toLocaleString('en'));
line('file', `${(written.result.byteLength / (1024 * 1024)).toFixed(2)} MB`);
line('build from edges', ms(built.milliseconds));
line('write', ms(written.milliseconds));
line('read', ms(read.milliseconds));

for (const [name, source] of [
  ['centre', centre],
  ['corner', corner],
]) {
  line(
    `search from the ${name} to every node`,
    ms(
      median(() => {
        search.run(source, everywhere);
      }),
    ),
  );
}
line(
  'the same from the centre, without stairs',
  ms(
    median(() => {
      search.run(centre, { ...everywhere, avoidStairs: true });
    }),
  ),
);
for (const minutes of [45, 15]) {
  line(
    `search from the centre, cut-off ${minutes} min`,
    ms(
      median(() => {
        search.run(centre, { ...everywhere, cutOffSeconds: minutes * 60 });
      }),
    ),
  );
}

search.run(centre, everywhere);
const farthest = search.secondsTo(corner);
const path = search.pathTo(corner);
line('centre → corner', `${farthest} s over ${path?.length ?? 0} nodes`);
