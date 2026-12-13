/**
 * Marks that would stand on one another, moved apart: the rule of the
 * approved design (`spread` in design/directions/shared/map.js) wherever the
 * numbered stops of a Route are drawn — on the live map of the application
 * and on the picture of a link's preview (`EDT-7`). Each mark moves as little
 * as needed, and the line of the Route stays where it truly runs.
 *
 * Two stops a few metres apart — a café and the gallery above it — would
 * otherwise stand on one another, and the number of the lower one could not
 * be read.
 *
 * It is arithmetic on the points of a plane — a screen, a picture —, in the
 * plane's own units, and names no renderer.
 */

/** A point of a plane: x grows to the right, y downwards. */
export interface PlanePoint {
  readonly x: number;
  readonly y: number;
}

/** A box of the plane, by its edges. */
export interface PlaneBox {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/** How many times the marks are gone over; a crowd that has not settled by then stays as it is. */
const PASSES = 60;

/** The angle between one mark and the next of several that stand at one point: the golden angle. */
const TURN = Math.PI * (3 - Math.sqrt(5));

/**
 * Moves points that are closer than `apart` away from each other, as little
 * as needed, and answers where each then stands, in the order given. A point
 * that is `fixed` stays where it is, and the other of a pair takes the whole
 * move. Where `within` is given, no point is moved out of it.
 *
 * The same points always give the same answer: points that stand at one
 * point move apart in a direction of their own, never a random one.
 */
export function spreadApart(
  points: readonly PlanePoint[],
  apart: number,
  options: { readonly fixed?: readonly boolean[]; readonly within?: PlaneBox } = {},
): PlanePoint[] {
  const { fixed = [], within } = options;
  const moved = points.map((point) => ({ x: point.x, y: point.y }));
  const keepInside = (point: { x: number; y: number }) => {
    if (within === undefined) return;
    point.x = Math.min(within.right, Math.max(within.left, point.x));
    point.y = Math.min(within.bottom, Math.max(within.top, point.y));
  };

  for (let pass = 0; pass < PASSES; pass += 1) {
    let touched = false;
    for (const [i, one] of moved.entries()) {
      for (const [j, other] of moved.entries()) {
        if (j <= i) continue;
        const holdsOne = fixed[i] === true;
        const holdsOther = fixed[j] === true;
        if (holdsOne && holdsOther) continue;
        const dx = other.x - one.x;
        const dy = other.y - one.y;
        const distance = Math.hypot(dx, dy);
        if (distance >= apart) continue;
        // At one point there is no line between two marks to move them along:
        // each such pair takes a direction of its own, the same every time.
        const together = distance < 0.001;
        const alongX = together ? Math.cos((i + j) * TURN) : dx / distance;
        const alongY = together ? Math.sin((i + j) * TURN) : dy / distance;
        const gap = apart - distance;
        const pushOne = holdsOne ? 0 : holdsOther ? gap : gap / 2;
        const pushOther = holdsOther ? 0 : holdsOne ? gap : gap / 2;
        one.x -= alongX * pushOne;
        one.y -= alongY * pushOne;
        other.x += alongX * pushOther;
        other.y += alongY * pushOther;
        if (!holdsOne) keepInside(one);
        if (!holdsOther) keepInside(other);
        touched = true;
      }
    }
    if (!touched) break;
  }
  return moved;
}
