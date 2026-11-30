import { Platform, Text, View } from 'react-native';

import { useTranslator } from '../i18n/LocaleProvider';
import type { Compatibility } from './useCompatibility';

/**
 * PLACEHOLDER: the plain "update required" message (ADR-0025, point 4), in the
 * language of the interface. On a phone it asks for the new version; on the
 * web, a reload brings it. The designed screen arrives with the client's own
 * screens; what stays is that the application says it and keeps working —
 * an Outing on the device does not need the server.
 */
export function UpdateRequiredNotice({ compatibility }: { readonly compatibility: Compatibility }) {
  const { t } = useTranslator();
  if (compatibility !== 'update-required') return null;

  return (
    <View role="alert">
      <Text>{t(Platform.OS === 'web' ? 'update.required.page' : 'update.required.app')}</Text>
    </View>
  );
}
