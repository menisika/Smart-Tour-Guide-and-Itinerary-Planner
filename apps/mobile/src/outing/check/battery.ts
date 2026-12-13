import { getBatteryLevelAsync } from 'expo-battery';

/**
 * The charge of the battery, from 0 to 1, for the log of the device check
 * (`NFR-7`; ADR-0005, "Not verified"); `null` when the phone does not say.
 */
export async function readBattery(): Promise<number | null> {
  try {
    const level = await getBatteryLevelAsync();
    return level >= 0 && level <= 1 ? level : null;
  } catch {
    return null;
  }
}
