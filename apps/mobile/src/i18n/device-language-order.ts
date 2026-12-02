/** What a phone can tell about the languages of its owner, each as far as it is known. */
export interface DeviceLanguageSources {
  /** The person's list of languages, most wanted first, where the system gives one. */
  readonly preferred?: unknown;
  /** The locale the system runs the application in: `ru_RU`. */
  readonly localeIdentifier?: unknown;
  /** The locale the JavaScript engine formats by. */
  readonly engineLocale?: unknown;
}

const isTag = (value: unknown): value is string => typeof value === 'string' && value !== '';

/**
 * The languages of the device, most wanted first, without repeats: the
 * person's own list where the system has one, then the locale of the system,
 * then the one of the engine. Anything that is not a text is passed over —
 * these come from native modules and are not ours to trust.
 */
export function orderDeviceLanguages(sources: DeviceLanguageSources): readonly string[] {
  const listed = Array.isArray(sources.preferred) ? sources.preferred.filter(isTag) : [];
  const all = [...listed, sources.localeIdentifier, sources.engineLocale].filter(isTag);
  return [...new Set(all)];
}
