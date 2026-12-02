import type { PluralRules } from '../plural.ts';

/**
 * The areas of the catalogue. The key of a text begins with its area —
 * `settings.title` — so that the texts of one screen stand together and two
 * areas never fight over a name. The type of {@link english} refuses a key
 * that names no area.
 */
export const messageAreas = [
  'app',
  'skeleton',
  'language',
  'shell',
  'routes',
  'outing',
  'profile',
  'settings',
  'update',
  'count',
  'error',
  'console',
] as const;

export type MessageArea = (typeof messageAreas)[number];

const plural: PluralRules = {
  one: 'i = 1 and v = 0',
};

/**
 * English: the language the keys are read from. Every other language gives a
 * text for exactly these keys (`Language` in `../language.ts`).
 */
const messages = {
  'app.name': 'Promenade',
  'app.tagline': 'A walk through the city, planned for your company.',
  'skeleton.notice': 'This is the empty skeleton of the product. Nothing is built yet.',

  // The name of this language, in this language: what a person looks for in
  // a list of languages, whatever language the list is shown in.
  'language.name': 'English',

  // The shell of the application: its sections and what each says when empty.
  'shell.navigation': 'Sections of the application',
  'shell.tab.routes': 'Routes',
  'shell.tab.outing': 'Outing',
  'shell.tab.profile': 'Profile',
  'routes.title': 'Routes',
  'routes.empty': 'There are no Routes yet. Saved Routes will be listed here.',
  'outing.title': 'Outing',
  'outing.none': 'No Outing is under way. An Outing starts from a Route.',
  'profile.title': 'Profile',
  'profile.empty': 'Pace, interests and Dealbreakers will be kept here.',
  'profile.openSettings': 'Settings',
  'settings.title': 'Settings',
  'settings.language': 'Language of the interface',
  'settings.language.device': 'Same as on this device',
  'settings.back': 'Back to the Profile',
  'settings.deviceData': 'Data on this device',
  'settings.deviceData.opening': 'Opening the data on this device…',
  'settings.deviceData.ready': 'Ready, version {version} of the structure.',
  'settings.deviceData.failed': 'The data on this device did not open.',
  'settings.deviceData.absent': 'A browser keeps no Outing data: Outings run in the application.',

  // The one "update required" answer of the API (ADR-0025, point 4). A plain
  // text until each client's designed screen replaces it.
  'update.required.app':
    'This version of Promenade is too old for the server. Install the new version to go on.',
  'update.required.page': 'This page is out of date. Reload it to get the new version.',

  // A number with its word, in the form the number asks for.
  'count.places': '{count, plural, one {# Place} other {# Places}}',
  'count.minutes': '{count, plural, one {# minute} other {# minutes}}',

  // What a person reads for each error code of the API (ADR-0025, point 5):
  // `error.` and the code, one text per code of `@promenade/contracts`. Each
  // says what happened and what to do next. `error.unknown` answers a code
  // this version of the catalogue has never heard of.
  'error.unknown': 'Something went wrong. Try again.',
  'error.request.invalid':
    'The server did not understand this request. Check what you entered and try again.',
  'error.request.not-found': 'There is nothing at this address. It may have been removed.',
  'error.request.too-large': 'This is too much to send at once. Shorten it and try again.',
  'error.client.version-missing':
    'The application did not say which version it is. Update Promenade and try again.',
  'error.client.version-invalid':
    'The server could not read the version of the application. Update Promenade and try again.',
  'error.client.update-required':
    'This version of Promenade is no longer served. Install the new version, or reload the page.',
  'error.access.unauthenticated': 'Sign in to go on.',
  'error.access.refused': 'You do not have access to this.',
  'error.server.unexpected': 'The server failed, and it is not your doing. Try again in a minute.',
  'error.server.busy': 'The planner is busy right now. Try again in a moment.',
  'error.planning.invalid-request':
    'This request for a Route cannot be planned as it is. Check the time, the start and the finish, and try again.',
  'error.planning.travel-mode-not-offered':
    'Routes are planned on foot for now. Choose walking and try again.',
  'error.planning.city-not-published':
    'This city is not ready yet. Choose a city that already has Routes.',
  'error.planning.outside-any-city':
    'This point is outside every city Promenade knows. Pick a start inside one of them.',
  'error.planning.unknown-place':
    'A Place in this request is no longer in the data of the city. Remove it and try again.',
  'error.places.city-unknown': 'There is no such city here.',
  'error.places.city-not-published': 'This city is not ready for Routes yet.',

  'console.title': 'Promenade — internal console',
  'console.language': 'Language of the console',
  'console.api.checking': 'Checking the API…',
  'console.api.ok': 'The API answers and its database is ready.',
  'console.api.versions': 'Postgres {postgres}, PostGIS {postgis}.',
  'console.api.unavailable': 'The API or its database is not available.',
} as const satisfies Readonly<Record<`${MessageArea}.${string}`, string>>;

export type MessageKey = keyof typeof messages;

export const english: { readonly plural: PluralRules; readonly messages: typeof messages } = {
  plural,
  messages,
};
