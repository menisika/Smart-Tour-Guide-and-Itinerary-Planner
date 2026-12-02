import type { Language } from '../language.ts';

/** Russian. The plural rule is the one of CLDR, written as CLDR writes it. */
export const russian: Language = {
  plural: {
    one: 'v = 0 and i % 10 = 1 and i % 100 != 11',
    few: 'v = 0 and i % 10 = 2..4 and i % 100 != 12..14',
    many: 'v = 0 and i % 10 = 0 or v = 0 and i % 10 = 5..9 or v = 0 and i % 100 = 11..14',
  },
  messages: {
    'app.name': 'Promenade',
    'app.tagline': 'Прогулка по городу, спланированная для вашей компании.',
    'skeleton.notice': 'Это пустой каркас продукта. Здесь пока ничего не построено.',

    'language.name': 'Русский',

    'shell.navigation': 'Разделы приложения',
    'shell.tab.routes': 'Маршруты',
    'shell.tab.outing': 'Прогулка',
    'shell.tab.profile': 'Профиль',
    'routes.title': 'Маршруты',
    'routes.empty': 'Маршрутов пока нет. Сохранённые маршруты появятся здесь.',
    'outing.title': 'Прогулка',
    'outing.none': 'Сейчас прогулки нет. Прогулка начинается с маршрута.',
    'profile.title': 'Профиль',
    'profile.empty': 'Здесь будут темп, интересы и запреты.',
    'profile.openSettings': 'Настройки',
    'settings.title': 'Настройки',
    'settings.language': 'Язык интерфейса',
    'settings.language.device': 'Как на этом устройстве',
    'settings.back': 'Назад к профилю',
    'settings.deviceData': 'Данные на этом устройстве',
    'settings.deviceData.opening': 'Открываем данные на этом устройстве…',
    'settings.deviceData.ready': 'Готово, версия структуры — {version}.',
    'settings.deviceData.failed': 'Данные на этом устройстве не открылись.',
    'settings.deviceData.absent': 'Браузер не хранит данные прогулок: прогулки идут в приложении.',

    'update.required.app':
      'Эта версия Promenade слишком старая для сервера. Установите новую версию, чтобы продолжить.',
    'update.required.page': 'Эта страница устарела. Обновите её, чтобы получить новую версию.',

    'count.places': '{count, plural, one {# место} few {# места} many {# мест} other {# места}}',
    'count.minutes':
      '{count, plural, one {# минута} few {# минуты} many {# минут} other {# минуты}}',

    'error.unknown': 'Что-то пошло не так. Попробуйте ещё раз.',
    'error.request.invalid':
      'Сервер не понял этот запрос. Проверьте, что вы ввели, и попробуйте ещё раз.',
    'error.request.not-found': 'По этому адресу ничего нет. Возможно, это уже удалили.',
    'error.request.too-large':
      'Это слишком много для одной отправки. Сократите и попробуйте ещё раз.',
    'error.client.version-missing':
      'Приложение не сообщило свою версию. Обновите Promenade и попробуйте ещё раз.',
    'error.client.version-invalid':
      'Сервер не смог прочитать версию приложения. Обновите Promenade и попробуйте ещё раз.',
    'error.client.update-required':
      'Эта версия Promenade больше не обслуживается. Установите новую версию или обновите страницу.',
    'error.access.unauthenticated': 'Войдите, чтобы продолжить.',
    'error.access.refused': 'У вас нет доступа к этому.',
    'error.server.unexpected':
      'На сервере произошёл сбой, и дело не в вас. Попробуйте ещё раз через минуту.',
    'error.server.busy': 'Планировщик сейчас занят. Попробуйте ещё раз через минуту.',
    'error.planning.invalid-request':
      'Такой запрос маршрута спланировать нельзя. Проверьте время, начало и конец и попробуйте ещё раз.',
    'error.planning.travel-mode-not-offered':
      'Пока маршруты строятся только для прогулки пешком. Выберите «пешком» и попробуйте ещё раз.',
    'error.planning.city-not-published':
      'Этот город ещё не готов. Выберите город, в котором уже есть маршруты.',
    'error.planning.outside-any-city':
      'Эта точка за пределами городов, которые знает Promenade. Выберите начало в одном из них.',
    'error.planning.unknown-place':
      'Одного из мест этого запроса больше нет в данных города. Уберите его и попробуйте ещё раз.',
    'error.places.city-unknown': 'Такого города здесь нет.',
    'error.places.city-not-published': 'В этом городе маршруты пока не строятся.',

    'console.title': 'Promenade — внутренняя консоль',
    'console.language': 'Язык консоли',
    'console.api.checking': 'Проверяем API…',
    'console.api.ok': 'API отвечает, база данных готова.',
    'console.api.versions': 'Postgres {postgres}, PostGIS {postgis}.',
    'console.api.unavailable': 'API или его база данных недоступны.',
  },
};
