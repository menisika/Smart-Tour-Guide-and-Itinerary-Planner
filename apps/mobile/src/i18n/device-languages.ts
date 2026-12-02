import { I18nManager, Platform, Settings } from 'react-native';

import { orderDeviceLanguages } from './device-language-order';

/** A source that is not there on this system answers nothing; it never stops the application. */
function quietly<Value>(read: () => Value): Value | undefined {
  try {
    return read();
  } catch {
    return undefined;
  }
}

/**
 * The languages the owner of the phone prefers, most wanted first, from what
 * React Native itself knows: on iOS the system's list of preferred languages
 * (`AppleLanguages`), on both systems the locale the application runs in, and
 * last the locale of the JavaScript engine.
 */
export function deviceLanguages(): readonly string[] {
  return orderDeviceLanguages({
    preferred:
      Platform.OS === 'ios' ? quietly((): unknown => Settings.get('AppleLanguages')) : undefined,
    localeIdentifier: quietly(() => I18nManager.getConstants().localeIdentifier),
    engineLocale: quietly(() => new Intl.DateTimeFormat().resolvedOptions().locale),
  });
}
