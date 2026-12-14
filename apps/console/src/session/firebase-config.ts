/**
 * Which Firebase project the people of the console sign in to (ADR-0019,
 * point 3), as the build was given it: the project, its public key for web
 * clients and, in the local environment only, the Authentication emulator.
 * A build that names no project has no sign-in, and says so.
 */
export interface FirebaseConfiguration {
  readonly projectId: string;
  readonly apiKey: string;
  /** `http://127.0.0.1:9099` locally; `null` for Firebase itself. */
  readonly emulatorUrl: string | null;
}

export function firebaseConfiguration(
  env: Readonly<Record<string, string | undefined>> = import.meta.env,
): FirebaseConfiguration | null {
  const projectId = env['VITE_FIREBASE_PROJECT_ID']?.trim() ?? '';
  const apiKey = env['VITE_FIREBASE_API_KEY']?.trim() ?? '';
  if (projectId === '' || apiKey === '') return null;
  const emulator = env['VITE_FIREBASE_AUTH_EMULATOR_URL']?.trim() ?? '';
  return { projectId, apiKey, emulatorUrl: emulator === '' ? null : emulator };
}

/** Where the product's public web is, or `null` when the build does not say. */
export function publicWebOrigin(
  env: Readonly<Record<string, string | undefined>> = import.meta.env,
): string | null {
  const origin = env['VITE_PUBLIC_WEB_ORIGIN']?.trim() ?? '';
  return origin === '' ? null : origin;
}
