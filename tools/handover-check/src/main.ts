/**
 * `pnpm check:handover`: prepares the check of S1.2-06 on the phones
 * (docs/checks/S1.2-06.md). It asks the local environment for a Route of
 * twenty stops, saves it as a Guest so that it has a Route Page, and puts
 * into the public bucket — which `compose.lan.yaml` opens to the phone — a
 * page with the Route's link to each map application cut at every length,
 * the links that leave the start out, and its GPX and KML files. Every link
 * and file is read back before it is put there.
 *
 * It sends Route requests, makes a Guest and saves one Route, in whichever
 * environment its variables name.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { networkInterfaces } from 'node:os';
import { join } from 'node:path';

import { routePagePath, routePreviewPath } from '@promenade/contracts';
import { handoverOf } from '@promenade/geo';

import { answersAt, makeGuest, offer, publishedCities, saveOption, sharedRoute } from './api.ts';
import { attachmentOf, objectAddress, putObject } from './bucket.ts';
import { wallClockInstant } from './clock.ts';
import { cutsOf, faultsOf, fromHereFaults, fromHereOf } from './cuts.ts';
import { fileFaults, filesOf } from './files.ts';
import { pageOf } from './page.ts';
import { checkRequest, cityToPlan, middleOf, wordsOf } from './request.ts';
import { findRoute, NoRouteOfStops } from './search.ts';
import { candidateAddresses, settingsOf, USAGE, UsageError } from './settings.ts';

/** Where the page and its files lie in the public bucket. */
const FOLDER = 'handover-check';
/** The hour of the next day, by the city's clock, the test Route is asked for. */
const MORNING_HOUR = 10;

const say = (line: string) => {
  process.stdout.write(`${line}\n`);
};

async function main(): Promise<void> {
  let settings;
  try {
    settings = settingsOf(process.argv.slice(2), process.env);
  } catch (error) {
    if (!(error instanceof UsageError)) throw error;
    process.stderr.write(`${error.message}\n`);
    if (error.message.includes('PROMENADE_LAN_ADDRESS')) {
      const found = candidateAddresses(networkInterfaces());
      process.stderr.write(
        found.length === 0
          ? 'This machine has no address on a network.\n'
          : `This machine's addresses: ${found.join(', ')}.\n`,
      );
    }
    process.stderr.write(`\n${USAGE}\n`);
    process.exitCode = 2;
    return;
  }
  if (settings === 'help') {
    say(USAGE);
    return;
  }

  // The environment, on this machine and on the network.
  if (!(await answersAt(settings.api))) {
    throw new Error(
      `The API does not answer at ${settings.api}. Start the local environment with compose.lan.yaml (docs/checks/S1.2-06.md).`,
    );
  }
  if (!(await answersAt(settings.phoneApi))) {
    throw new Error(
      `The API answers at ${settings.api} but not at ${settings.phoneApi}, where the phone looks for it: start the environment with compose.lan.yaml and PROMENADE_LAN_ADDRESS=${settings.lanAddress} (docs/checks/S1.2-06.md).`,
    );
  }
  say(`The API answers at ${settings.api} and at ${settings.phoneApi}.`);

  // The Route: a new one of the number of stops asked for, or the one named.
  let pageId = settings.pageId;
  if (pageId === null) {
    const city = cityToPlan(await publishedCities(settings.api), settings.cityId);
    const from = settings.from ?? middleOf(city.boundary);
    const nowSeconds = Math.floor(Date.now() / 1000);
    const startAt = wallClockInstant(nowSeconds, city.timeZone, 1, MORNING_HOUR);
    say(
      `Asking ${city.cityId} (version ${String(city.versionId).slice(0, 8)}) for a Route of ${String(settings.stops)} stops, begun and ended at ${from.latitude.toFixed(5)},${from.longitude.toFixed(5)} tomorrow at ${String(MORNING_HOUR)}:00 by its clock…`,
    );
    const api = settings.api;
    const found = await findRoute(async (probe) => {
      const offered = await offer(api, checkRequest(city.cityId, from, startAt, probe));
      say(
        `  ${String(probe.durationSeconds / 60)} min${probe.optionNumber === 0 ? '' : `, option ${String(probe.optionNumber)}`}: ${
          offered.timedOut === true
            ? 'the planner ran out of time'
            : offered.options.length === 0
              ? 'nothing'
              : `${offered.options.map((option) => String(option.stops)).join(', ')} stops`
        }`,
      );
      return offered;
    }, settings.stops);
    say(
      `Found after ${String(found.asks)} ${found.asks === 1 ? 'request' : 'requests'}: option ${String(found.optionNumber)} of an Outing of ${String(found.durationSeconds / 60)} minutes.`,
    );
    const token = await makeGuest(settings.authEmulatorHost);
    const saved = await saveOption(
      settings.api,
      token,
      found,
      `Handover check, ${String(settings.stops)} stops`,
      nowSeconds,
    );
    pageId = saved.pageId;
    say(`Saved by a Guest as the Route ${saved.routeId}.`);
  }

  const shared = await sharedRoute(settings.api, pageId);
  const route = handoverOf(
    shared,
    shared.name ?? 'Handover check',
    `${settings.phoneApi}${routePagePath(pageId)}`,
    wordsOf(settings.locale),
  );
  if (settings.pageId === null && route.points.length !== settings.stops) {
    throw new Error(
      `The saved Route hands over ${String(route.points.length)} stops, not ${String(settings.stops)}.`,
    );
  }

  // Every link and file, read back.
  const cuts = cutsOf(route);
  const fromHere = fromHereOf(route);
  const files = filesOf(route);
  const faults = [
    ...faultsOf(route, cuts),
    ...fromHereFaults(route, fromHere),
    ...files.flatMap((file) => fileFaults(route, file)),
  ];
  if (faults.length > 0) throw new Error(`What was made does not read back:\n${faults.join('\n')}`);
  const links = cuts.reduce((count, one) => count + one.cuts.length, 0) + fromHere.length;
  const longest = Math.max(...cuts.flatMap((one) => one.cuts.map((cut) => cut.link.length)));
  say(
    `${String(links)} links read back to their stops in order (the longest has ${String(longest)} characters); the GPX and the KML read back to the ${String(route.points.length)} stops in order.`,
  );

  // The page and the files, into the public bucket.
  const fileAddress = (fileName: string) =>
    objectAddress(settings.phoneStore, settings.bucket.name, `${FOLDER}/${fileName}`);
  const page = pageOf({
    route,
    cuts,
    fromHere,
    files: files.map(({ label, file }) => ({
      label,
      fileName: file.fileName,
      address: fileAddress(file.fileName),
    })),
    previewAddress: `${settings.phoneApi}${routePreviewPath(pageId)}`,
    versionId: shared.versionId,
    madeAt: new Date(),
  });
  for (const { file } of files) {
    await putObject(settings.bucket, {
      key: `${FOLDER}/${file.fileName}`,
      body: file.text,
      contentType: file.mediaType,
      contentDisposition: attachmentOf(file.fileName),
    });
  }
  await putObject(settings.bucket, {
    key: `${FOLDER}/index.html`,
    body: page,
    contentType: 'text/html; charset=utf-8',
  });

  if (settings.out !== null) {
    await mkdir(settings.out, { recursive: true });
    await writeFile(join(settings.out, 'index.html'), page);
    for (const { file } of files) await writeFile(join(settings.out, file.fileName), file.text);
    say(`Written into ${settings.out} as well.`);
  }

  say('');
  say(`The Route Page: ${route.pageAddress ?? ''}`);
  say(
    `Open on each phone: ${objectAddress(settings.phoneStore, settings.bucket.name, `${FOLDER}/index.html`)}`,
  );
  say(`The same Route again: pnpm check:handover --page ${pageId}`);
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  if (error instanceof NoRouteOfStops) {
    process.stderr.write(
      'Begin it where many sights stand close together, with --from <latitude,longitude>, or ask for fewer with --stops.\n',
    );
  }
  process.exitCode = 1;
});
