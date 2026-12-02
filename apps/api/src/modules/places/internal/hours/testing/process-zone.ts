/**
 * Runs the work with the process in another time zone, as if it had been
 * started there, and puts the zone back afterwards.
 *
 * The runtime re-reads `TZ` when it is assigned. That it did is checked: a
 * test that believes it changed the zone and did not would prove nothing.
 */
export function inProcessZone<Result>(zone: ProcessZone, work: () => Result): Result {
  const before = process.env['TZ'];
  process.env['TZ'] = zone.name;

  try {
    const offsets = [new Date(2027, 0, 15, 12), new Date(2027, 6, 15, 12)].map((date) =>
      date.getTimezoneOffset(),
    );
    if (offsets[0] !== zone.januaryOffset || offsets[1] !== zone.julyOffset) {
      throw new Error(`The process did not move to the zone ${zone.name}.`);
    }

    return work();
  } finally {
    if (before === undefined) delete process.env['TZ'];
    else process.env['TZ'] = before;
  }
}

/** A zone to run a process in, with what `getTimezoneOffset` answers there in January and in July. */
export interface ProcessZone {
  readonly name: string;
  readonly januaryOffset: number;
  readonly julyOffset: number;
}

/**
 * Zones that name no city. Two of them change their clocks, on different
 * nights: the second Sunday of March and the first of November.
 */
export const processZones: readonly ProcessZone[] = [
  { name: 'UTC', januaryOffset: 0, julyOffset: 0 },
  { name: 'Etc/GMT-14', januaryOffset: -840, julyOffset: -840 },
  { name: 'Etc/GMT+12', januaryOffset: 720, julyOffset: 720 },
  { name: 'PST8PDT', januaryOffset: 480, julyOffset: 420 },
  { name: 'EST5EDT', januaryOffset: 300, julyOffset: 240 },
];

/** The same for work that waits: the zone is put back when the work has settled. */
export async function whileInProcessZone<Result>(
  zone: ProcessZone,
  work: () => Promise<Result>,
): Promise<Result> {
  const before = process.env['TZ'];

  try {
    // Moves the process and checks that it moved.
    inProcessZone(zone, () => undefined);
    process.env['TZ'] = zone.name;
    return await work();
  } finally {
    if (before === undefined) delete process.env['TZ'];
    else process.env['TZ'] = before;
  }
}
