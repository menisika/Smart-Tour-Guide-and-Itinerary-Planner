import { editResultOf, type RouteVersion, sameEditResult } from '@promenade/contracts';

/**
 * The walking lines the server draws for the legs an edit made on the device
 * (`RTE-19`; ADR-0009, point 5). An edit computed here — remove, move, pin,
 * unpin, replace — gives each leg it makes no line, and a map draws that leg
 * straight; once the server has applied the edit, its version of the same
 * Route holds the line of every leg, and the device takes those lines into
 * the version it keeps. Nothing else of the version changes: no version and
 * no entry of the journal is made (`EDT-8`).
 */

/**
 * Reads a version of a Route of the person from the server
 * (`GET /api/routes/:routeId/versions/:versionId`): the version, or `null`
 * when it cannot be had now — no network, a refusal, no person yet. Never
 * throws.
 */
export type ServerVersionRead = (
  routeId: string,
  versionId: string,
) => Promise<RouteVersion | null>;

/** Whether a version holds a leg without its walking line. */
export function lacksLines(version: RouteVersion): boolean {
  return version.legLines.some((line) => line === null);
}

/**
 * The version as the device holds it, with the server's line for each leg it
 * holds without one; a leg it holds with a line keeps it. `null` when the
 * server's version is not this very version — another Route, other stops —
 * or brings no line it lacks.
 */
export function withServerLines(held: RouteVersion, server: RouteVersion): RouteVersion | null {
  if (
    server.routeId !== held.routeId ||
    server.versionId !== held.versionId ||
    server.legLines.length !== held.legLines.length ||
    !sameEditResult(editResultOf(server.route), editResultOf(held.route))
  ) {
    return null;
  }
  const legLines = held.legLines.map((line, leg) => line ?? server.legLines[leg] ?? null);
  const taken = legLines.some((line, leg) => line !== held.legLines[leg]);
  return taken ? { ...held, legLines } : null;
}

/**
 * Reads each version from the server, one after another, and gives those
 * that took a line in, as they are to be kept. A read that fails leaves its
 * version as it was, to be read again the next time.
 */
export async function linesFromServer(
  versions: readonly RouteVersion[],
  read: ServerVersionRead,
): Promise<RouteVersion[]> {
  const taken: RouteVersion[] = [];
  for (const version of versions) {
    const server = await read(version.routeId, version.versionId).catch(() => null);
    const drawn = server === null ? null : withServerLines(version, server);
    if (drawn !== null) taken.push(drawn);
  }
  return taken;
}

// ── Who is told ─────────────────────────────────────────────────────────────

type LinesListener = (versions: readonly RouteVersion[]) => void;

const listeners = new Set<LinesListener>();

/**
 * Calls `listener` with the versions whose lines were taken in, wherever they
 * were — after the journal's acknowledgement on a phone, after an action the
 * server applied on the web, when a Route is opened — so that a screen that
 * shows one of them redraws it. Returns the way to stop.
 */
export function onLinesTaken(listener: LinesListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Tells every listener of the versions that took their lines in. A listener that throws is skipped. */
export function announceLinesTaken(versions: readonly RouteVersion[]): void {
  if (versions.length === 0) return;
  for (const listener of [...listeners]) {
    try {
      listener(versions);
    } catch {
      // A screen's mistake does not stop the others from hearing.
    }
  }
}
