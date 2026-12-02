/**
 * Which Firebase project holds the people of this client, and where its
 * Authentication answers. Both are configuration of the build, never written
 * in code: the local environment names its emulator, a deployment names its
 * project.
 */
export interface FirebaseConfiguration {
  readonly projectId: string;
  /** The key of the web application of the project. It identifies the project and is not a secret. */
  readonly apiKey: string;
  /** The address of the Authentication emulator; `null` where the real service answers. */
  readonly authEmulatorUrl: string | null;
}

const given = (value: unknown): string | null =>
  typeof value === 'string' && value !== '' ? value : null;

/**
 * The configuration this build was given, or `null` when it names no project:
 * such a build has no Guests, and everything that needs none still works.
 */
export function firebaseConfiguration(): FirebaseConfiguration | null {
  // Written out in full: Metro inlines `process.env.EXPO_PUBLIC_…` only in this form.
  const projectId = given(process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID);
  const apiKey = given(process.env.EXPO_PUBLIC_FIREBASE_API_KEY);
  const authEmulatorUrl = given(process.env.EXPO_PUBLIC_FIREBASE_AUTH_EMULATOR_URL);

  if (projectId === null || apiKey === null) return null;
  return { projectId, apiKey, authEmulatorUrl };
}
