/**
 * A demo area (S1.11-01): a part of a city drawn as data — an outline, why it
 * is drawn there, and the Key Places it shows, chosen by popularity — that the
 * show prepares. One file per area in `apps/api/data/demo-areas/`; the code
 * names none.
 *
 * A file is checked whole when it is read: its outline is one closed ring,
 * every Place is named once by its Wikidata item and stands inside the
 * outline, and the area holds about fifty of them.
 */
import { z } from 'zod';

import type { DemoArea } from '../../places.api.ts';

/** How many Places "about fifty" is: no fewer and no more than these. */
export const DEMO_AREA_PLACES = { least: 40, most: 60 } as const;

const positionSchema = z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]);

export const demoAreaFileSchema = z.strictObject({
  about: z.string().min(1),
  cityId: z.string().min(1).max(128),
  /** How the Places were chosen: the run of popularity and the rule. */
  chosen: z.string().min(1),
  outline: z.strictObject({
    type: z.literal('Polygon'),
    coordinates: z.tuple([z.array(positionSchema).min(4)]),
  }),
  places: z.array(
    z.strictObject({
      item: z.string().regex(/^Q[1-9][0-9]*$/),
      name: z.string().min(1).max(512),
      kind: z.string().min(1).max(128),
      popularity: z.int().min(0).max(10_000),
      location: z.strictObject({
        latitude: z.number().min(-90).max(90),
        longitude: z.number().min(-180).max(180),
      }),
    }),
  ),
});
export type DemoAreaFile = z.infer<typeof demoAreaFileSchema>;

/** A demo area that cannot be read, or is not drawn as the format asks. */
export class DemoAreaError extends Error {
  constructor(name: string, problem: string) {
    super(`The demo area "${name}" cannot be used: ${problem}.`);
    this.name = 'DemoAreaError';
  }
}

/**
 * Whether a point lies inside a ring of longitude and latitude, by the even
 * and odd crossings of a ray to the east: over a part of a city, degrees are
 * as good as metres for this.
 */
export function insideRing(
  ring: readonly (readonly [number, number])[],
  point: { readonly latitude: number; readonly longitude: number },
): boolean {
  const { latitude: y, longitude: x } = point;
  let inside = false;
  for (let index = 0, previous = ring.length - 1; index < ring.length; previous = index++) {
    const [xi, yi] = ring[index] ?? [0, 0];
    const [xj, yj] = ring[previous] ?? [0, 0];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** The problems of a demo area's file, none when it is drawn right. */
export function problemsOf(file: DemoAreaFile): string[] {
  const problems: string[] = [];
  const [ring] = file.outline.coordinates;
  const first = ring[0];
  const last = ring[ring.length - 1];
  if (first?.[0] !== last?.[0] || first?.[1] !== last?.[1]) {
    problems.push('its outline does not end where it begins');
  }
  const { least, most } = DEMO_AREA_PLACES;
  if (file.places.length < least || file.places.length > most) {
    problems.push(
      `it holds ${String(file.places.length)} Places, not between ${String(least)} and ${String(most)}`,
    );
  }
  const seen = new Set<string>();
  for (const place of file.places) {
    if (seen.has(place.item)) problems.push(`${place.item} is named twice`);
    seen.add(place.item);
    if (!insideRing(ring, place.location)) {
      problems.push(`${place.item} (${place.name}) stands outside its outline`);
    }
  }
  return problems;
}

/** A file read as a demo area, or why it is not one. */
export function demoAreaOf(name: string, content: unknown): DemoArea {
  const parsed = demoAreaFileSchema.safeParse(content);
  if (!parsed.success) throw new DemoAreaError(name, parsed.error.message);
  const problems = problemsOf(parsed.data);
  if (problems.length > 0) throw new DemoAreaError(name, problems.join('; '));
  const file = parsed.data;
  return {
    name,
    cityId: file.cityId,
    about: file.about,
    outline: file.outline.coordinates[0],
    places: file.places.map((place) => ({
      item: place.item,
      name: place.name,
      location: place.location,
    })),
  };
}
