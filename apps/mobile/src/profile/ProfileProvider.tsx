import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';

import { profileOf, type KeptProfile } from './kept-profile';
import { useProfileKeeping } from './profile-keeping';
import type { ProfileKeeping, ProfileKeepingState } from './profile-keeping-type';
import { neutralProfile, type ProfileOfDevice } from './profile.types';

/**
 * Outside the provider — in a test that draws one screen — the Profile is the
 * neutral one of a skipped set-up, and saving keeps nothing.
 */
const OUTSIDE: ProfileOfDevice = {
  state: 'ready',
  profile: neutralProfile,
  setUp: 'skipped',
  save: () => Promise.resolve(),
};

const ProfileContext = createContext<ProfileOfDevice>(OUTSIDE);

/** What was read, and from where: a Profile read from another place is not this one's. */
interface Read {
  readonly from: ProfileKeeping;
  /** `null`: nothing is kept yet. `unreadable`: the place could not be read. */
  readonly kept: KeptProfile | null | 'unreadable';
}

/**
 * The Profile of this device for every screen below (`PRF-1…5`, `PRF-7`).
 *
 * It is read once from where the device keeps it — the device database on a
 * phone, the local storage in a browser — and held here, so that the set-up,
 * the Profile screen and the Route request see one Profile and a change in
 * one shows in the others at once. On a phone it stands inside the provider
 * of the device database.
 *
 * - Until the place has been read, and on the server that renders a page,
 *   the state is `loading` and the Profile is the neutral one.
 * - A device that cannot read its place has the neutral Profile of a skipped
 *   set-up, so that nobody is asked twice.
 * - A saved Profile holds at once, before it is written, and keeps holding
 *   until the application is closed when the write fails.
 *
 * Saving is no action the server remembers: nothing is sent and no Guest is
 * made by it.
 *
 * `keeping` replaces where the Profile is kept — a test names the place
 * itself.
 */
export function ProfileProvider({
  keeping: given,
  children,
}: {
  readonly keeping?: ProfileKeepingState;
  readonly children: ReactNode;
}) {
  const found = useProfileKeeping();
  const keeping = given ?? found;
  const place = keeping.status === 'open' ? keeping.keeping : null;

  const [read, setRead] = useState<Read | null>(null);
  const [made, setMade] = useState<KeptProfile | null>(null);
  // Writes take turns, so that the Profile saved last is the one that stays.
  const lastWrite = useRef<Promise<unknown>>(Promise.resolve());
  // A Profile saved before the place was open, to be written once it is.
  const unwritten = useRef<KeptProfile | null>(null);

  const write = useCallback((to: ProfileKeeping, kept: KeptProfile): Promise<void> => {
    const written = lastWrite.current.then(() => to.write(kept));
    lastWrite.current = written.catch(() => undefined);
    return written;
  }, []);

  useEffect(() => {
    if (place === null) return undefined;
    let current = true;

    const waiting = unwritten.current;
    unwritten.current = null;
    if (waiting !== null) write(place, waiting).catch(() => undefined);

    const load = (fromElsewhere: boolean) => {
      place.read().then(
        (kept) => {
          if (!current) return;
          setRead({ from: place, kept });
          // What another tab wrote is newer than what was set in this one.
          if (fromElsewhere) setMade(null);
        },
        () => {
          if (current) setRead({ from: place, kept: 'unreadable' });
        },
      );
    };
    load(false);
    const unwatch = place.watch?.(() => {
      load(true);
    });

    return () => {
      current = false;
      unwatch?.();
    };
  }, [place, write]);

  const opening = keeping.status === 'opening';
  const save = useCallback<ProfileOfDevice['save']>(
    (profile, setUp) => {
      const kept: KeptProfile = { profile: profileOf(profile), setUp };
      setMade(kept);
      if (place !== null) return write(place, kept);
      if (opening) unwritten.current = kept;
      return Promise.resolve();
    },
    [place, opening, write],
  );

  const nowhere = keeping.status === 'none';
  const value = useMemo<ProfileOfDevice>(() => {
    if (made !== null) return { state: 'ready', profile: made.profile, setUp: made.setUp, save };
    const known = place !== null && read?.from === place ? read.kept : undefined;
    if (nowhere || known === 'unreadable') {
      return { state: 'ready', profile: neutralProfile, setUp: 'skipped', save };
    }
    if (known === undefined) {
      return { state: 'loading', profile: neutralProfile, setUp: 'skipped', save };
    }
    if (known === null) {
      return { state: 'ready', profile: neutralProfile, setUp: 'pending', save };
    }
    return { state: 'ready', profile: known.profile, setUp: known.setUp, save };
  }, [made, nowhere, place, read, save]);

  return <ProfileContext value={value}>{children}</ProfileContext>;
}

/** The Profile of this device: what a screen shows, and what the Route request reads. */
export function useProfile(): ProfileOfDevice {
  return useContext(ProfileContext);
}

/**
 * Whether the set-up of the first launch is still to be offered: the device
 * has been read, and the person has neither finished nor skipped it. `false`
 * while the device is being read and on the server, so that nobody is sent
 * to the set-up on a guess.
 */
export function useSetUpPending(): boolean {
  const { state, setUp } = useProfile();
  return state === 'ready' && setUp === 'pending';
}
