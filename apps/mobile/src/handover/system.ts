import { setStringAsync } from 'expo-clipboard';
import { File, Paths } from 'expo-file-system';
import { shareAsync } from 'expo-sharing';
import { Linking, Share } from 'react-native';

import type { HandoverSystem } from './system-type';

/**
 * Handing a Route over on a phone: a link goes to the operating system, which
 * opens it in the map application that takes it; a file is written to the
 * cache and handed to the share sheet, where the person picks the
 * application or "Save to Files".
 */
export const handoverSystem: HandoverSystem = {
  openLink: async (address) => {
    await Linking.openURL(address);
  },
  saveFile: async (file) => {
    const written = new File(Paths.cache, file.fileName);
    written.create({ overwrite: true });
    await written.write(file.text);
    await shareAsync(written.uri, { mimeType: file.mediaType, dialogTitle: file.fileName });
  },
  copy: async (text) => {
    await setStringAsync(text);
  },
  shareLink: async (address, title) => {
    await Share.share({ message: address, url: address, title });
  },
};
