/**
 * The Profile of the person of this device (`PRF-1…5`, `PRF-7`).
 *
 * - `ProfileProvider` reads the Profile from where the device keeps it — the
 *   device database on a phone, the local storage in a browser — and
 *   `useProfile()` gives it to a screen, with `save`.
 * - `useSetUpPending()` says whether the set-up of the first launch is still
 *   to come; `FirstLaunch` stands around the first destination and takes the
 *   person to the set-up. It is imported by its own path, `./FirstLaunch`,
 *   being the one file here that names the router.
 * - `SetUpScreen` and `ProfileView` are the screens: the set-up of the first
 *   launch, and the Profile with the two languages. Neither names the router;
 *   the routes of `app/` give them their ways out.
 * - On a wide window of the web both stand in a column as wide as the panel
 *   of the request screen (`PageColumn`). No photograph carries its credit:
 *   the Profile lists whom each is to be credited to (`photoCredits`).
 * - `memberOfProfile` is the only way a Profile leaves the device: as the
 *   member of a Route request.
 * - `narrationLanguage` chooses the language a Story is told in.
 *
 * Nothing here sends anything or makes a Guest: keeping a User's Profile the
 * same on every device comes with `S1.2-03`.
 */
export { memberOfProfile } from './member-of-profile';
export { narrationLanguage } from './narration-language';
export { ProfileProvider, useProfile, useSetUpPending } from './ProfileProvider';
export { ProfileView, type ProfileViewProps } from './ProfileView';
export { SetUpScreen, setUpTitle, type SetUpScreenProps, type SetUpStep } from './SetUpScreen';
export {
  neutralProfile,
  type Profile,
  type ProfileOfDevice,
  type ProfileSetUp,
} from './profile.types';
