import { Directory, File, Paths } from 'expo-file-system';

import { NARRATION_BYTES, narrationSamples, wavOf } from './synthetic-narration';

/** Where the synthetic Narrations are written on the phone: beside the application's own files. */
const FOLDER = 'outing-check';

/**
 * Writes the synthetic Narration of each Place of the test area to a file
 * of the device, once — a file of the right size is left as it is — and
 * gives the address of each, in the order of the Places.
 */
export async function writeNarrationFiles(count: number): Promise<string[]> {
  const folder = new Directory(Paths.document, FOLDER);
  folder.create({ idempotent: true, intermediates: true });

  const addresses: string[] = [];
  for (let number = 1; number <= count; number += 1) {
    const file = new File(folder, `narration-${number}.wav`);
    if (!file.exists || file.size !== NARRATION_BYTES) {
      file.create({ overwrite: true });
      await file.write(wavOf(narrationSamples(number)));
    }
    addresses.push(file.uri);
  }
  return addresses;
}
