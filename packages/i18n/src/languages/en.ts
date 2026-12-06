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
  'theme',
  'dealbreaker',
  'pace',
  'setup',
  'request',
  'options',
  'map',
  'runs',
  'settings',
  'update',
  'count',
  'error',
  'planning',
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
  'routes.empty': 'There are no routes yet. Saved routes will be listed here.',
  'outing.title': 'Outing',
  'outing.none': 'No outing is under way',
  'outing.none.note': 'Plan a route on the map, and see where you could walk.',
  'outing.plan': 'Build a route',
  'profile.title': 'Profile',
  // The Profile screen (`PRF-5`, `PRF-7`): what is set now, row by row, and the two languages.
  'profile.preferences': 'Preferences',
  'profile.interests': 'Interests',
  'profile.interests.liked':
    '{liked} liked{disliked, plural, =0 {} one {, # disliked} other {, # disliked}}',
  'profile.dealbreakers': 'Dealbreakers',
  'profile.dealbreakers.none': 'none',
  'profile.dealbreakers.count': '{count, plural, one {# chosen} other {# chosen}}',
  'profile.pace': 'Pace',
  'profile.languages': 'Language',
  'profile.interfaceLanguage': 'Language of the interface',
  'profile.storyLanguage': 'Language of the stories',
  'profile.storyLanguage.same': 'Same as the interface',
  'profile.about': 'About',
  'profile.photoCredits': 'Photo credits',
  'profile.close': 'Close',
  'profile.notKept.lead': 'Not saved on this device',
  'profile.notKept.rest': 'Your choices hold until the application is closed.',
  // The lists of the Profile (`PRF-2…4`): the themes of Interests, the Dealbreakers and the paces, by identifier of `contracts`.
  'theme.history': 'History',
  'theme.architecture': 'Architecture',
  'theme.art': 'Art and street art',
  'theme.nature': 'Nature and parks',
  'theme.food': 'Food and coffee',
  'theme.nightlife': 'Bars and nightlife',
  'theme.legends': 'Legends and curiosities',
  'theme.views': 'Views and photo spots',
  'theme.soviet-heritage': 'Soviet heritage',
  'theme.religion': 'Religion and sacred places',
  'theme.science': 'Science and technology',
  'theme.markets': 'Markets and shopping',
  'dealbreaker.no-alcohol': 'No alcohol venues',
  'dealbreaker.no-inside': 'No going inside',
  'dealbreaker.no-stairs': 'No stairs or steep climbs',
  'dealbreaker.no-paid-entry': 'No paid entry',
  'dealbreaker.no-religious': 'No religious sites',
  'dealbreaker.no-cemeteries-or-memorials': 'No cemeteries or memorials',
  'pace.relaxed': 'Relaxed',
  'pace.normal': 'Normal',
  'pace.brisk': 'Brisk',
  // The set-up of the first launch, the Route request, its options and the map
  // (S1.1-09): the lanes of the step add their texts under these areas.
  'setup.welcome.title': 'A city outing made for you',
  'setup.welcome.note':
    'Say how long you have and what you would like to see. We plan a route, check it against the clock — and tell you about each place on the way.',
  'setup.welcome.guest': 'No account needed',
  'setup.welcome.start': 'Set up in a minute',
  'setup.skip': 'Skip',
  'setup.step': 'Step {step} of {steps}',
  'setup.back': 'Back',
  'setup.next': 'Next',
  'setup.done': 'Done',
  'setup.language': 'Language',
  'setup.language.close': 'Close',
  'setup.interests.title': 'What interests you',
  'setup.interests.note':
    'Press once for “like”, again for “not interested”. Soft: we steer round such places but don’t rule them out.',
  'setup.taste.like': 'liked',
  'setup.taste.neutral': 'neutral',
  'setup.taste.dislike': 'not interested',
  'setup.limits.title': 'What you rule out',
  'setup.limits.note': 'A dealbreaker is stricter than “not interested”: a route never breaks it.',
  'setup.dealbreakers': 'Dealbreakers',
  'setup.pace': 'Pace',
  'setup.pace.note': 'Pace changes the time on the way and at a place.',
  // The Route request (`RTE-1`), in the words of the approved screen.
  'request.where': 'Where',
  'request.where.nearMe': 'Near me',
  'request.where.loading': 'Loading the cities…',
  'request.where.none': 'No city is ready yet',
  'request.where.none.note': 'Routes can be built once the data of a city is published.',
  'request.start': 'Start',
  'request.finish': 'Finish',
  'request.end.position': 'My position',
  'request.end.picked': 'Point on the map',
  'request.end.same': 'Same as the start',
  'request.pick.start': 'Start of the route',
  'request.pick.start.note': 'Choose the point on the map where the route starts.',
  'request.pick.finish': 'Finish of the route',
  'request.pick.finish.note': 'Choose the point on the map where the route ends.',
  'request.pick.cancel': 'Cancel',
  'request.travelMode': 'How to get around',
  'request.travelMode.foot': 'On foot',
  'request.travelMode.bicycle': 'By bicycle',
  'request.travelMode.car': 'By car',
  'request.when': 'When',
  'request.when.now': 'Now',
  'request.when.nowAt': 'Now · {time}',
  'request.when.later': 'Date and time',
  'request.when.day': 'Day',
  'request.when.today': 'Today',
  'request.when.tomorrow': 'Tomorrow',
  'request.when.dayBefore': 'A day earlier',
  'request.when.dayAfter': 'A day later',
  'request.when.time': 'Start time',
  'request.when.time.note': 'city time · 15-min steps',
  'request.when.earlier': 'Earlier start',
  'request.when.later15': 'Later start',
  'request.duration': 'How long do you have',
  'request.duration.note': 'in 15-minute steps',
  'request.duration.less': 'Less time',
  'request.duration.more': 'More time',
  'request.duration.hours': '{hours}\u00A0h',
  'request.duration.minutes': '{minutes}\u00A0min',
  'request.duration.hoursMinutes': '{hours}\u00A0h {minutes}\u00A0min',
  'request.inside': 'Go inside',
  'request.inside.note': 'Museums and other places you visit indoors',
  'request.inside.held': 'Your profile says “No going inside”',
  'request.excludeUnknownHours': 'No places with unknown hours',
  'request.excludeUnknownHours.note': 'Otherwise such places are marked “Opening hours unknown”',
  'request.unusual': 'Which places',
  'request.unusual.familiar': 'Main sights',
  'request.unusual.balanced': 'A mix',
  'request.unusual.unusual': 'Off the beaten path',
  'request.cafes.note': 'Cafés come as breaks, not as places',
  'request.build': 'Build the routes',
  'request.locating': 'Finding your position…',
  'request.needsNetwork': 'Needs a network',
  'request.offline': 'No network',
  'request.offline.note': 'A new route needs a network',
  'request.noPermission': 'No access to your location',
  'request.noPermission.note': 'Choose the starting point on the map — that works too',
  'request.noPosition': 'Your position was not found',
  'request.noPosition.note': 'Choose the starting point on the map',
  'request.noStart': 'The route has no start yet',
  'request.noStart.note': 'Choose the starting point on the map',
  'request.locate': 'My position',
  'request.sheet.expand': 'Expand',
  'request.sheet.collapse': 'Collapse',
  'request.close': 'Close',
  // The Routes offered (`RTE-7`, `RTE-9`, `RTE-10`, `RTE-13`).
  'options.another': 'Another option',
  'options.another.note': 'one more calculation',
  'options.another.busy': 'Building another option',
  'options.another.failed': 'Another option could not be built',
  'options.back': 'Back',
  'options.name': 'Route options',
  'options.kicker': '{count, plural, one {# option} other {# options}} · checked at {time}',
  'options.open': 'Open',
  // Saving the opened option to the personal collection (`EDT-6`).
  'options.save': 'Save route',
  'options.saved': 'Saved',
  'options.save.failed': 'Not saved. Try again',
  // What each character of an option leans to (`RTE-7`): the weighting, not a promise about any one Place.
  'options.character.classic': 'Mostly the main sights',
  'options.character.unusual': 'Mostly off the beaten path',
  'options.character.relaxed': 'Unhurried, with time to spare',
  'options.facts': '{places} · {distance}',
  'options.places': '{count, plural, one {# place} other {# places}}',
  'options.reserve': '{duration} to spare',
  'options.distance.km': '{km}\u00A0km',
  'options.distance.m': '{m}\u00A0m',
  'options.leave': 'Start',
  'options.leg': 'On foot: {leg}',
  'options.return': 'Return',
  'options.walk': 'On foot',
  'options.fits': 'Fits your {duration}',
  'options.stops': 'Places in order',
  'options.stop.visit': '{visit} there',
  'options.break.title': 'A break at a café, ~{duration}',
  'options.finish': 'Finish',
  'options.warning.unknown-hours': 'Opening hours unknown: we may not get inside',
  'options.warning.temporarily-closed': 'Temporarily closed: seen from outside only',
  'options.building': 'Building your route',
  'options.building.note': 'This usually takes a few seconds.',
  'options.building.choosing': 'Choosing places',
  'options.building.checking': 'Checking times and opening hours',
  'options.infeasible.no-path': 'There is no way there',
  'options.infeasible.budget-below-travel': 'Not enough time',
  'options.infeasible.all-closed': 'Everything is closed at this time',
  'options.infeasible.pinned-do-not-fit': 'The pinned places do not fit',
  'options.infeasible.nothing-fits': 'Nothing fits',
  'options.relax.time-budget.note': 'makes {duration}',
  'options.relax.startElsewhere': 'Start somewhere else',
  'options.relax.startElsewhere.note': 'pick a point on the map',
  'options.relax.finishCloser': 'Finish closer',
  'options.relax.finishCloser.note': 'pick a point on the map',
  'options.infeasible.least': '{budget} is not enough: it takes at least {least}.',
  'options.infeasible.oneChange':
    'With these conditions the places within reach make no route. Any one change below makes one.',
  'options.relax.otherTime': 'Choose another time',
  'options.relax.otherTime.note': 'date and time',
  'options.changeRequest': 'Change the request',
  'options.retry': 'Try again',
  'options.failed': 'The route could not be built',
  'options.offline': 'No network',
  'options.offline.note': 'A new route is built on the server. Try again when the network is back.',
  'options.nowhere': 'We do not work here yet',
  'options.nowhere.note':
    'The start is outside the cities that have data. Choose a city from the list.',
  'options.chooseCity': 'Choose a city',
  'options.outside.start': 'The start is outside {city}',
  'options.outside.finish': 'The finish is outside {city}',
  'options.outside.end.note':
    'Routes are planned inside the city. Pick the point again on the map.',
  'options.outside.both': 'The start and the finish are outside {city}',
  'options.outside.both.note':
    'Both ends lie beyond the city chosen. Choose another city, or change the request.',
  'options.outside.unknown': 'The start or the finish is too far from the streets of {city}',
  'options.outside.unknown.note':
    'Each end of a route has to be near a street. Change the request and pick the ends again.',
  'options.pickStartAgain': 'Pick the start again',
  'options.pickFinishAgain': 'Pick the finish again',
  'options.retryIn.seconds':
    'You can try again in {seconds, plural, one {# second} other {# seconds}}.',
  'options.retryIn.minutes':
    'You can try again in {minutes, plural, one {# minute} other {# minutes}}.',
  'map.label': 'Map',
  'map.stop': 'Stop {order}: {name}',
  'map.me': 'You are here',
  'map.terminus.start': 'Start',
  'map.terminus.finish': 'Finish',
  'map.terminus.both': 'Start and finish',
  'map.unavailable': 'The map cannot be drawn in this browser.',
  'map.pick.start': 'Move the map with the arrow keys. Enter puts the start on the square.',
  'map.pick.finish': 'Move the map with the arrow keys. Enter puts the finish on the square.',
  // The service page of the stored runs of Route requests (S1.1-10): the local environment only.
  'runs.title': 'Runs of route requests',
  'runs.kicker': 'Run of route requests',
  'runs.summary': '{name} · {count, plural, one {# request} other {# requests}} in {seconds} s',
  'runs.startedAt': '{day}, {time}',
  'runs.loading': 'Reading the runs…',
  'runs.none': 'No run is kept yet',
  'runs.none.note':
    'A run is recorded by a job of the server: job route-run, with the name of a file of requests.',
  'runs.off': 'Runs are shown in the local environment only',
  'runs.off.note':
    'This server does not serve its service endpoints. Open the page against the API of the local environment.',
  'runs.unreachable': 'The API cannot be reached',
  'runs.unreachable.note': 'Start the API of the local environment and open the page again.',
  'runs.failed': 'The run could not be read',
  'runs.latest': 'Show the latest run',
  'runs.refused.code': 'Code: {code}.',
  'runs.run': 'Run',
  'runs.kept': '{count, plural, one {# run kept} other {# runs kept}}',
  'runs.compare': 'Compare with',
  'runs.compare.note': 'Another run of the same requests: each request beside its pair.',
  'runs.compare.none': 'Nothing',
  'runs.compared': 'Compared run',
  'runs.compared.none': 'This run has no request at this place',
  'runs.front': 'In front on the map',
  'runs.front.run': 'This run',
  'runs.front.compared': 'Compared run',
  'runs.requests': 'Requests of the run',
  'runs.request.options': 'Request {number}: {label}. Routes offered',
  'runs.request.no-further-option': 'Request {number}: {label}. No further option',
  'runs.request.infeasible': 'Request {number}: {label}. Nothing fits',
  'runs.request.refused': 'Request {number}: {label}. Refused',
  'runs.request.of': 'Request {number} of {count}',
  'runs.differs': 'Another request',
  'runs.differs.note': 'This run asked otherwise here: the two answers are not a pair.',
  'runs.asked': 'What was asked',
  'runs.fact.leaves': 'Leaves',
  'runs.fact.leaves.value': '{weekday}, {time}',
  'runs.fact.duration': 'Time',
  'runs.fact.ends': 'Ends',
  'runs.fact.ends.same': 'Where it started',
  'runs.fact.ends.other': 'Somewhere else',
  'runs.fact.profile': 'Profile',
  'runs.fact.member': 'Member {number}',
  'runs.fact.settings': 'Settings',
  'runs.profile.likes': 'likes {themes}',
  'runs.profile.dislikes': 'dislikes {themes}',
  'runs.profile.neutral': 'every theme neutral',
  'runs.profile.pace': 'pace: {pace}',
  'runs.setting.inside': 'inside allowed',
  'runs.setting.outside': 'outside only',
  'runs.setting.unusual': '{percent} % unusual',
  'runs.setting.knownHours': 'known hours only',
  'runs.setting.break': 'a break asked for',
  'runs.setting.kinds': 'asks for: {kinds}',
  'runs.setting.pinned': '{count, plural, one {# place pinned} other {# places pinned}}',
  'runs.timings': 'How long the planning took',
  'runs.timing.prepare': 'Preparing',
  'runs.timing.plan': 'Planner',
  'runs.timing.total': 'In all',
  'runs.millis': '{ms} ms',
  'runs.seconds': '{s} s',
  'runs.outcome.refused': 'The request was refused',
  'runs.relaxations': 'Ways out the planner named',
  'runs.relaxations.none': 'The planner named none.',
  'runs.stops': '{character}: the stops in order',
  // The measures of the options of a request and of a whole run (S1.1-11).
  'runs.measures': 'Measures of the options',
  'runs.measures.note':
    'Time used runs from the start to the finish, of the time asked for. A break is no stop. Repeated: the stops another option has too.',
  'runs.measures.run': 'Mean over {count, plural, one {# option} other {# options}} of the run',
  'runs.measure.option': 'Option',
  'runs.measure.time': 'Time used, %',
  'runs.measure.pace': 'Stops an hour',
  'runs.measure.inside': 'Inside, %',
  'runs.measure.repeated': 'Repeated, %',
  'settings.title': 'Settings',
  'settings.language': 'Language of the interface',
  'settings.language.device': 'Same as on this device',
  'settings.back': 'Back to the profile',
  'settings.deviceData': 'Data on this device',
  'settings.deviceData.opening': 'Opening the data on this device…',
  'settings.deviceData.ready': 'Ready, version {version} of the structure.',
  'settings.deviceData.failed': 'The data on this device did not open.',
  'settings.deviceData.absent': 'A browser keeps no outing data: outings run in the application.',

  // The one "update required" answer of the API (ADR-0025, point 4). A plain
  // text until each client's designed screen replaces it.
  'update.required.app':
    'This version of Promenade is too old for the server. Install the new version to go on.',
  'update.required.page': 'This page is out of date. Reload it to get the new version.',

  // A number with its word, in the form the number asks for.
  'count.places': '{count, plural, one {# place} other {# places}}',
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
  'error.request.too-many':
    'That is a lot of requests in a short time. Wait a little and try again.',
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
    'This request for a route cannot be planned as it is. Check the time, the start and the finish, and try again.',
  'error.planning.travel-mode-not-offered':
    'Routes are planned on foot for now. Choose walking and try again.',
  'error.planning.city-not-published':
    'This city is not ready yet. Choose a city that already has routes.',
  'error.planning.outside-any-city':
    'This point is outside every city Promenade knows. Pick a start inside one of them.',
  'error.planning.unknown-place':
    'A place in this request is no longer in the data of the city. Remove it and try again.',
  'error.planning.timed-out':
    'The route took too long to put together. Try again, or make the walk shorter.',
  'error.places.city-unknown': 'There is no such city here.',
  'error.places.city-not-published': 'This city is not ready for routes yet.',
  'error.planning.run-unknown': 'There is no such run of route requests.',
  'error.planning.route-unknown': 'This route is not among your saved routes.',
  'error.planning.route-version-unknown': 'This version of the route was not found.',
  'error.planning.route-request-unknown':
    'This option can no longer be saved. Ask for routes again and save the one you like.',
  'error.journal.entry-kind-unhandled':
    'The server does not take this change yet. It stays on this phone and is sent again later.',
  'error.journal.entry-version-unknown':
    'The server does not know this change from this version of the app. It stays on this phone and is sent again later.',
  'error.journal.entry-invalid': 'The server could not read this change. It stays on this phone.',

  // Planning (`RTE-7`, `RTE-9`, `RTE-10`): what a person reads for each part of
  // an answer of the planner. The key ends with the code the answer carries —
  // the character of an option, the feature of a stop, the reason nothing
  // fits, the relaxation — as `error.` ends with an error code.
  'planning.character.classic': 'Classic',
  'planning.character.unusual': 'Unusual',
  'planning.character.relaxed': 'Relaxed',

  // "Why it is here": one line per feature of a stop.
  'planning.why.theme': 'Matches your interest: {theme}',
  'planning.why.popular': 'One of the best-known places around',
  'planning.why.off-the-beaten-path': 'Off the beaten path: few people know this place',
  'planning.why.on-the-way': 'On the way, with time to drop in',
  'options.why.shared':
    '{count, plural, one {# place matches} other {# places match}} your interest: {theme}',
  'planning.why.pinned': 'You put this place on the route yourself',

  // Why nothing fits: what happened and what to do next.
  'planning.infeasible.no-path':
    'There is no way from the start to the finish. Pick another start or another finish.',
  'planning.infeasible.budget-below-travel':
    'The way from the start to the finish alone takes longer than the time you have. Add time, or pick a finish closer to the start.',
  'planning.infeasible.all-closed':
    'Every place within reach is closed at this time. Start at another time.',
  'planning.infeasible.pinned-do-not-fit':
    'The places you pinned do not fit into this route. Give it more time, start at another time, or unpin one of them.',
  'planning.infeasible.nothing-fits':
    'With the time and the conditions you set, the places within reach make no route. Give it more time, or loosen one of its conditions.',

  // What to relax: each is one change that gives a Route.
  'planning.relax.time-budget': 'Add {minutes}\u00A0min',
  'planning.relax.start-later': 'Start later, at {time}',
  'planning.relax.start-earlier': 'Start earlier, at {time}',
  'planning.relax.allow-inside': 'Allow going inside',
  'planning.relax.include-unknown-hours': 'Include places whose opening hours are unknown',
  'planning.relax.pinned-place': 'Unpin {place}',
  'planning.relax.break': 'Plan without a break',
  'planning.relax.dealbreaker.no-alcohol': 'Lift your dealbreaker “no alcohol” for this request',
  'planning.relax.dealbreaker.no-inside':
    'Lift your dealbreaker “no going inside” for this request',
  'planning.relax.dealbreaker.no-stairs': 'Lift your dealbreaker “no stairs” for this request',
  'planning.relax.dealbreaker.no-paid-entry':
    'Lift your dealbreaker “no paid entry” for this request',
  'planning.relax.dealbreaker.no-religious':
    'Lift your dealbreaker “no religious sites” for this request',
  'planning.relax.dealbreaker.no-cemeteries-or-memorials':
    'Lift your dealbreaker “no cemeteries or memorials” for this request',

  'planning.no-further-option':
    'There are no more routes that differ enough from the ones you have seen.',

  // The edge cases of a request that never reach the planner (specification §4.5).
  'planning.notice.wish-not-understood':
    'We could not understand this wish, so the route is built from your profile alone. Rephrase the wish, or go on without it.',
  'planning.notice.location-permission-missing':
    'Promenade may not use your location, so it cannot plan “near me”. Pick the start on the map.',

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
