/**
 * What the tool is run with: the addresses of the local environment as this
 * machine reaches them, which follow the variables of `compose.yaml`, and the
 * address of the machine on the network the phone is on, which
 * `compose.lan.yaml` takes too.
 */
import { parseArgs } from 'node:util';

import type { Bucket } from './bucket.ts';

export const USAGE = `Prepares the check of S1.2-06 (docs/checks/S1.2-06.md): publishes a test Route
in the local environment and puts the page of its links and files into the public bucket.

  PROMENADE_LAN_ADDRESS=<this machine's address> pnpm check:handover [options]

Options:
  --city <id>         the city to plan in; needed when more than one is published
  --stops <n>         how many stops the Route has (default 20)
  --from <lat,lon>    where the Route begins and ends (default: the middle of the city's area)
  --page <pageId>     make the page again for a Route already published, instead of a new one
  --locale <code>     the language the stops are named in (default ru)
  --out <folder>      also write the page and the files into a folder
  --help              this text

Variables, as compose.yaml names them: PROMENADE_API (or PROMENADE_API_PORT),
PROMENADE_FIREBASE_AUTH_PORT, PROMENADE_OBJECT_STORAGE_PORT.`;

/** The tool was run wrong: the message says how. */
export class UsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UsageError';
  }
}

export interface Settings {
  /** The API as this machine reaches it. */
  readonly api: string;
  /** The API as the phone reaches it, on the machine's address. */
  readonly phoneApi: string;
  /** The Authentication emulator as this machine reaches it, as `127.0.0.1:9099`. */
  readonly authEmulatorHost: string;
  readonly bucket: Bucket;
  /** The object store as the phone reaches it, on the machine's address. */
  readonly phoneStore: string;
  readonly lanAddress: string;
  readonly cityId: string | null;
  readonly stops: number;
  readonly from: { readonly latitude: number; readonly longitude: number } | null;
  readonly pageId: string | null;
  readonly locale: string;
  readonly out: string | null;
}

/** The fewest and the most stops a test Route may have: the most is far over every limit. */
export const MIN_STOPS = 2;
export const MAX_STOPS = 40;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A host in an address: an IPv6 address in brackets. */
const hostOf = (address: string) => (address.includes(':') ? `[${address}]` : address);

/** `origin` with its host replaced by `host`, its port kept. */
function onHost(origin: string, host: string): string {
  const url = new URL(origin);
  url.hostname = hostOf(host);
  return url.origin;
}

export function settingsOf(
  argv: readonly string[],
  env: Readonly<Record<string, string | undefined>>,
): Settings | 'help' {
  let values;
  try {
    ({ values } = parseArgs({
      args: [...argv],
      options: {
        city: { type: 'string' },
        stops: { type: 'string' },
        from: { type: 'string' },
        page: { type: 'string' },
        locale: { type: 'string' },
        out: { type: 'string' },
        help: { type: 'boolean', short: 'h' },
      },
      strict: true,
      allowPositionals: false,
    }));
  } catch (error) {
    throw new UsageError(error instanceof Error ? error.message : String(error));
  }
  if (values.help === true) return 'help';

  const lanAddress = (env['PROMENADE_LAN_ADDRESS'] ?? '').trim();
  if (lanAddress === '') {
    throw new UsageError(
      "PROMENADE_LAN_ADDRESS is not set: give this machine's address on the network the phone is on, the one compose.lan.yaml was started with.",
    );
  }

  const stops = values.stops === undefined ? 20 : Number(values.stops);
  if (!Number.isInteger(stops) || stops < MIN_STOPS || stops > MAX_STOPS) {
    throw new UsageError(
      `--stops takes a whole number from ${String(MIN_STOPS)} to ${String(MAX_STOPS)}.`,
    );
  }

  let from: Settings['from'] = null;
  if (values.from !== undefined) {
    const [latitude, longitude, ...rest] = values.from.split(',').map(Number);
    if (
      rest.length > 0 ||
      latitude === undefined ||
      longitude === undefined ||
      !(Math.abs(latitude) <= 90) ||
      !(Math.abs(longitude) <= 180)
    ) {
      throw new UsageError('--from takes a latitude and a longitude in degrees, as 1.234,5.678.');
    }
    from = { latitude, longitude };
  }

  if (values.page !== undefined && !UUID.test(values.page)) {
    throw new UsageError('--page takes the identifier of a Route Page: the UUID after /r/.');
  }

  const api = (
    env['PROMENADE_API'] ?? `http://127.0.0.1:${env['PROMENADE_API_PORT'] ?? '8080'}`
  ).replace(/\/+$/, '');
  const storePort = env['PROMENADE_OBJECT_STORAGE_PORT'] ?? '8333';
  const endpoint = env['OBJECT_STORE_ENDPOINT'] ?? `http://127.0.0.1:${storePort}`;

  return {
    api,
    phoneApi: onHost(api, lanAddress),
    authEmulatorHost: `127.0.0.1:${env['PROMENADE_FIREBASE_AUTH_PORT'] ?? '9099'}`,
    bucket: {
      endpoint,
      name: env['OBJECT_STORE_PUBLIC_BUCKET'] ?? 'promenade-public',
      region: env['OBJECT_STORE_REGION'] ?? 'auto',
      accessKeyId: env['OBJECT_STORE_ACCESS_KEY_ID'] ?? 'promenade-local',
      secretAccessKey: env['OBJECT_STORE_SECRET_ACCESS_KEY'] ?? 'promenade-local-secret',
    },
    phoneStore: onHost(endpoint, lanAddress),
    lanAddress,
    cityId: values.city ?? null,
    stops,
    from,
    pageId: values.page?.toLowerCase() ?? null,
    locale: values.locale ?? 'ru',
    out: values.out ?? null,
  };
}

/**
 * The addresses this machine has on its networks, for the message that asks
 * for one: IPv4, not the loopback, not a bridge of Docker.
 */
export function candidateAddresses(
  interfaces: Readonly<
    Record<string, readonly { address: string; family: string; internal: boolean }[] | undefined>
  >,
): string[] {
  return Object.entries(interfaces)
    .filter(([name]) => !/^(docker|br-|veth|virbr|lo)/.test(name))
    .flatMap(([name, addresses]) =>
      (addresses ?? [])
        .filter((one) => one.family === 'IPv4' && !one.internal)
        .map((one) => `${one.address} (${name})`),
    );
}
