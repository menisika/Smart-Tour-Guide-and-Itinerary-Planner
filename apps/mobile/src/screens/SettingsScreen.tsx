import { Link } from 'expo-router';
import { Pressable, Text, View } from 'react-native';

import { useInterfaceLanguage } from '../i18n/InterfaceLanguage';
import { useTranslator, type Translator } from '../i18n/LocaleProvider';
import type { DeviceDatabaseState } from '../storage/device-database';
import { useDeviceDatabase } from '../storage/DeviceDatabaseContext';
import { PlaceholderScreen } from './PlaceholderScreen';

function describeDeviceData(state: DeviceDatabaseState, t: Translator['t']): string {
  switch (state.status) {
    case 'opening':
      return t('settings.deviceData.opening');
    case 'ready':
      return t('settings.deviceData.ready', { version: state.schemaVersion });
    case 'failed':
      return t('settings.deviceData.failed');
    case 'absent':
      return t('settings.deviceData.absent');
  }
}

/**
 * PLACEHOLDER: the settings. It switches the language of the interface — at
 * once, with no restart (`PRF-7`) — and says what state the data of the
 * device is in, which is the first thing read through the data layer.
 */
export function SettingsScreen() {
  const { t } = useTranslator();
  const { locale, languages, choose } = useInterfaceLanguage();
  const deviceData = useDeviceDatabase();

  return (
    <PlaceholderScreen title={t('settings.title')}>
      <Link href="/profile" role="link" aria-label={t('settings.back')}>
        {t('settings.back')}
      </Link>

      <Text role="heading" aria-level={2}>
        {t('settings.language')}
      </Text>
      <View role="radiogroup" aria-label={t('settings.language')}>
        {languages.map(({ code, name }) => (
          <Pressable
            key={code}
            role="radio"
            aria-checked={code === locale}
            onPress={() => {
              choose(code);
            }}
          >
            <Text>{name}</Text>
          </Pressable>
        ))}
      </View>

      <Text role="heading" aria-level={2}>
        {t('settings.deviceData')}
      </Text>
      <Text
        role={deviceData.status === 'failed' ? 'alert' : 'status'}
        aria-live={deviceData.status === 'failed' ? 'assertive' : 'polite'}
      >
        {describeDeviceData(deviceData, t)}
      </Text>
    </PlaceholderScreen>
  );
}
