import { expoLocationApi } from './expo-location-api';

/**
 * At the start of the application: a location session that an Outing left
 * running when the application was killed is stopped, since no Outing is in
 * progress until its Start (`OUT-1`). Android would otherwise bring its
 * foreground service back by itself the next time the application comes to
 * the front. Never throws.
 */
export async function stopLeftoverLocation(): Promise<readonly string[]> {
  try {
    return await expoLocationApi.stopLeftovers();
  } catch {
    return [];
  }
}
