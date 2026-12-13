// @ts-check
/**
 * What the scripts that write into an environment — the smoke test, the web
 * walks — check before they write: that the API they talk to publishes the
 * fixed town of the fixtures and no other city. They make Guests, save
 * Routes and send Route requests; against an environment that holds a real
 * city they would leave all of that beside the owner's data, and their checks
 * of the fixed town would fail on another city.
 *
 * Which city the fixed town is, is the fixtures' own data
 * (`apps/api/fixtures/small-fixed-city/seed/cities.json`): no city is named here.
 */
import { readFileSync } from 'node:fs';

const SEED_CITIES = new URL(
  '../apps/api/fixtures/small-fixed-city/seed/cities.json',
  import.meta.url,
);

/** The identifier of the fixed town, as its seed names it. */
export function fixedTownId() {
  const [city] = /** @type {{ cityId: string }[]} */ (
    JSON.parse(readFileSync(SEED_CITIES, 'utf8'))
  );
  if (city === undefined) throw new Error(`The seed at ${SEED_CITIES.pathname} names no city.`);
  return city.cityId;
}

/**
 * Why a script must not write into the environment whose API lists these
 * cities, or `null` when it may: every city with a published version must be
 * the fixed town. A list with no published city is left to the script, which
 * says how to publish the town.
 * @param {readonly { cityId: string, versionId: string | null }[]} cities
 * @param {string} api where the API was asked
 * @param {string} what what the script writes, for the message
 * @returns {string | null}
 */
export function refusalFor(cities, api, what) {
  const town = fixedTownId();
  const others = cities
    .filter((city) => city.versionId !== null && city.cityId !== town)
    .map((city) => city.cityId);
  if (others.length === 0) return null;
  return [
    `The API at ${api} publishes ${others.map((id) => `"${id}"`).join(', ')}, which is not the fixed town "${town}" of the fixtures.`,
    `This script writes ${what} into the environment it talks to, so it does not start.`,
    'Point it at an environment that publishes the fixed town alone — your own compose project, with its port or PROMENADE_API — after `docker compose run --rm job fixed-city` there.',
  ].join('\n');
}

/**
 * Asks the API which cities it lists, and stops the process with the refusal
 * when one it publishes is not the fixed town. An API that does not answer is
 * left to the script, which says so in its own words.
 * @param {string} api the origin of the API
 * @param {string} what what the script writes, for the message
 * @param {string} client the client header the API asks for, `web/0.0.0`
 */
export async function refuseUnlessFixedTown(api, what, client) {
  /** @type {{ cities?: { cityId: string, versionId: string | null }[] }} */
  let list;
  try {
    const answer = await fetch(`${api}/api/cities`, { headers: { 'x-promenade-client': client } });
    if (!answer.ok) return;
    list = /** @type {{ cities?: { cityId: string, versionId: string | null }[] }} */ (
      await answer.json()
    );
  } catch {
    return;
  }
  const refusal = refusalFor(list.cities ?? [], api, what);
  if (refusal !== null) {
    console.error(refusal);
    process.exit(2);
  }
}
