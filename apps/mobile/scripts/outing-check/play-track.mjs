#!/usr/bin/env node
// @ts-check
/**
 * Walks the test Outing of the device check through the location of an
 * Android emulator: the walk of the loop (`@promenade/triggers`, `loopWalk`)
 * laid round a point, played fix by fix with `adb emu geo fix`, so that the
 * check build reads it through the location session of the platform — the
 * watcher and its foreground service — with the screen locked, which the
 * simulated source inside the application cannot judge (its timers stop
 * behind a locked screen).
 *
 *     node apps/mobile/scripts/outing-check/play-track.mjs --anchor <latitude,longitude> \
 *       [--places 6] [--radius 250] [--stand 75] [--walk-speed 1.4] [--serial emulator-5554] [--dry-run]
 *
 * The point is a parameter: this script names no place. The emulator is
 * first put at the point, where the check lays its places round the first
 * fix; the walk starts once the check has been started (press Enter).
 *
 * It reads `@promenade/triggers` from its `dist`: run `pnpm build` first.
 */
import { execFileSync } from 'node:child_process';
import { createInterface } from 'node:readline/promises';
import { parseArgs } from 'node:util';

import { loopWalk, syntheticTrack, TEST_LOOP_COUNT, TEST_LOOP_RADIUS } from '@promenade/triggers';

const { values } = parseArgs({
  options: {
    anchor: { type: 'string' },
    places: { type: 'string', default: '6' },
    radius: { type: 'string', default: '250' },
    stand: { type: 'string', default: '75' },
    'walk-speed': { type: 'string', default: '1.4' },
    serial: { type: 'string', default: 'emulator-5554' },
    'dry-run': { type: 'boolean', default: false },
  },
});

const [latitude, longitude] = (values.anchor ?? '').split(',').map(Number);
const count = Number(values.places);
const radiusMeters = Number(values.radius);
const standSeconds = Number(values.stand);
const speed = Number(values['walk-speed']);
if (
  latitude === undefined ||
  longitude === undefined ||
  !Number.isFinite(latitude) ||
  !Number.isFinite(longitude) ||
  !(count >= TEST_LOOP_COUNT.min && count <= TEST_LOOP_COUNT.max) ||
  !(radiusMeters >= TEST_LOOP_RADIUS.min && radiusMeters <= TEST_LOOP_RADIUS.max) ||
  !(standSeconds >= 0) ||
  !(speed > 0)
) {
  process.stderr.write(
    `Usage: play-track.mjs --anchor <latitude,longitude> [--places ${TEST_LOOP_COUNT.min}–${TEST_LOOP_COUNT.max}] ` +
      `[--radius ${TEST_LOOP_RADIUS.min}–${TEST_LOOP_RADIUS.max}] [--stand <s>] [--walk-speed <m/s>] [--serial <device>] [--dry-run]\n`,
  );
  process.exit(2);
}

const track = syntheticTrack(
  {
    description: 'The walk of the test Outing, played into an emulator.',
    origin: { latitude, longitude },
  },
  loopWalk({ count, radiusMeters }, { standSeconds, speed }),
);

/** `geo fix` takes the longitude first. */
function put(fix) {
  const args = [
    '-s',
    values.serial,
    'emu',
    'geo',
    'fix',
    String(fix.longitude),
    String(fix.latitude),
  ];
  if (values['dry-run']) process.stdout.write(`adb ${args.join(' ')}\n`);
  else execFileSync('adb', args, { stdio: 'ignore' });
}

const first = track.fixes[0];
if (first === undefined) process.exit(1);
put(first);
process.stdout.write(
  `The emulator stands at the point. Start the outing on the page of the check, then press Enter.\n`,
);
if (!values['dry-run']) {
  const prompt = createInterface({ input: process.stdin, output: process.stdout });
  await prompt.question('');
  prompt.close();
}

const startedAt = Date.now();
for (const [index, fix] of track.fixes.entries()) {
  const due = startedAt + (fix.timestampMs - first.timestampMs);
  const wait = due - Date.now();
  if (wait > 0 && !values['dry-run']) await new Promise((resolve) => setTimeout(resolve, wait));
  put(fix);
  if (index % 30 === 0) {
    process.stdout.write(
      `${index + 1}/${track.fixes.length} fixes, ${Math.round((Date.now() - startedAt) / 1000)} s\n`,
    );
  }
}
process.stdout.write(`The walk is over: ${track.fixes.length} fixes.\n`);
