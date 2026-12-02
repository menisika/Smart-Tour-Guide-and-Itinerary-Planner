import type { MapPosition } from '../../map';

/**
 * The position of the device, for "near me" and for a start or a finish taken
 * from it (`RTE-1`).
 *
 * A position read here stays on the device: the map draws it as a dot, and a
 * request holds only the centre of its cell (`coarsenToCell`; invariant 8 of
 * specification §3.6). It is never logged and never put into an address.
 */
export type PositionAnswer =
  | { readonly kind: 'position'; readonly position: MapPosition }
  /** The person did not allow it: they are asked to pick a point on the map. */
  | { readonly kind: 'denied' }
  /** Allowed, and the device could not say where it is in time. */
  | { readonly kind: 'unavailable' };

export interface PositionSource {
  /** Whether the person has already allowed the position; asks them nothing. */
  allowed(): Promise<boolean>;
  /** Reads the position once, asking the person for the permission when they have not answered yet. */
  locate(): Promise<PositionAnswer>;
}

/** How long the device is given to say where it is. */
const LOCATE_TIMEOUT_MS = 15_000;

const never = Symbol('too late');

/**
 * The position of this device, through `expo-location` on a phone and the
 * browser's own geolocation on the web. The module is loaded when a position
 * is first asked for, so opening the screen — in a browser, or on the server
 * that renders it — loads nothing and asks nothing.
 */
export const devicePosition: PositionSource = {
  async allowed() {
    try {
      const Location = await import('expo-location');
      return (await Location.getForegroundPermissionsAsync()).granted;
    } catch {
      return false;
    }
  },

  async locate() {
    try {
      const Location = await import('expo-location');
      const permission = await Location.requestForegroundPermissionsAsync();
      if (!permission.granted) {
        // A browser that allows the position and cannot read it answers "allowed, not given".
        const allowed = permission.status === Location.PermissionStatus.GRANTED;
        return { kind: allowed ? 'unavailable' : 'denied' };
      }

      let timer: ReturnType<typeof setTimeout> | undefined;
      const late = new Promise<typeof never>((resolve) => {
        timer = setTimeout(() => {
          resolve(never);
        }, LOCATE_TIMEOUT_MS);
      });
      const found = await Promise.race([
        Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
        late,
      ]);
      clearTimeout(timer);
      if (found === never) return { kind: 'unavailable' };
      return { kind: 'position', position: [found.coords.longitude, found.coords.latitude] };
    } catch {
      // A browser reports a refusal as a failure of the reading itself.
      return { kind: 'unavailable' };
    }
  },
};
