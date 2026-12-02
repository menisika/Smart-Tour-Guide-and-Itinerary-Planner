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
    // The lists of the Profile (`PRF-2…4`): the themes of Interests, the Dealbreakers and the paces, by identifier of `contracts`.
    'theme.history': 'История',
    'theme.architecture': 'Архитектура',
    'theme.art': 'Искусство и стрит-арт',
    'theme.nature': 'Природа и парки',
    'theme.food': 'Еда и кофе',
    'theme.nightlife': 'Бары и ночная жизнь',
    'theme.legends': 'Легенды и курьёзы',
    'theme.views': 'Виды и фототочки',
    'theme.soviet-heritage': 'Советское наследие',
    'theme.religion': 'Религия и святыни',
    'theme.science': 'Наука и техника',
    'theme.markets': 'Рынки и покупки',
    'dealbreaker.no-alcohol': 'Без заведений с алкоголем',
    'dealbreaker.no-inside': 'Не заходить внутрь',
    'dealbreaker.no-stairs': 'Без лестниц и крутых подъёмов',
    'dealbreaker.no-paid-entry': 'Без платного входа',
    'dealbreaker.no-religious': 'Без религиозных мест',
    'dealbreaker.no-cemeteries-or-memorials': 'Без кладбищ и мемориалов',
    'pace.relaxed': 'Неспешный',
    'pace.normal': 'Обычный',
    'pace.brisk': 'Быстрый',
    // The set-up of the first launch, the Route request, its options and the map
    // (S1.1-09): the lanes of the step add their texts under these areas.
    'setup.welcome.title': 'Прогулка по городу, собранная под вас',
    'request.when': 'Когда',
    'options.another': 'Другой вариант',
    'map.label': 'Карта',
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
    'error.request.too-many':
      'Слишком много запросов за короткое время. Подождите немного и попробуйте ещё раз.',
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

    'planning.character.classic': 'Классический',
    'planning.character.unusual': 'Необычный',
    'planning.character.relaxed': 'Неспешный',

    'planning.why.theme': 'Совпадает с вашим интересом: {theme}',
    'planning.why.popular': 'Одно из самых известных мест поблизости',
    'planning.why.off-the-beaten-path':
      'В стороне от привычных маршрутов: об этом месте мало кто знает',
    'planning.why.pinned': 'Вы сами добавили это место в маршрут',

    'planning.infeasible.no-path':
      'От начала до конца маршрута нет пути. Выберите другое начало или другой конец.',
    'planning.infeasible.budget-below-travel':
      'Одна только дорога от начала до конца занимает больше времени, чем у вас есть. Добавьте время или выберите конец ближе к началу.',
    'planning.infeasible.all-closed':
      'Все места поблизости в это время закрыты. Начните в другое время.',
    'planning.infeasible.pinned-do-not-fit':
      'Закреплённые вами места не помещаются в маршрут. Добавьте время, начните в другое время или открепите одно из них.',
    'planning.infeasible.nothing-fits':
      'Под этот запрос не получается ни одного маршрута. Добавьте время или смягчите одно из условий.',

    'planning.relax.time-budget':
      'Добавить {minutes, plural, one {# минуту} few {# минуты} many {# минут} other {# минуты}}',
    'planning.relax.start-later': 'Начать позже, в {time}',
    'planning.relax.start-earlier': 'Начать раньше, в {time}',
    'planning.relax.allow-inside': 'Разрешить заходить внутрь',
    'planning.relax.include-unknown-hours': 'Включить места с неизвестными часами работы',
    'planning.relax.pinned-place': 'Открепить место «{place}»',
    'planning.relax.break': 'Спланировать без паузы',
    'planning.relax.dealbreaker.no-alcohol': 'Снять ваш запрет «без алкоголя» для этого запроса',
    'planning.relax.dealbreaker.no-inside':
      'Снять ваш запрет «не заходить внутрь» для этого запроса',
    'planning.relax.dealbreaker.no-stairs': 'Снять ваш запрет «без лестниц» для этого запроса',
    'planning.relax.dealbreaker.no-paid-entry':
      'Снять ваш запрет «без платного входа» для этого запроса',
    'planning.relax.dealbreaker.no-religious':
      'Снять ваш запрет «без религиозных мест» для этого запроса',
    'planning.relax.dealbreaker.no-cemeteries-or-memorials':
      'Снять ваш запрет «без кладбищ и мемориалов» для этого запроса',

    'planning.no-further-option':
      'Больше нет маршрутов, которые заметно отличаются от уже показанных.',

    'planning.notice.wish-not-understood':
      'Не удалось понять это пожелание, поэтому маршрут построен только по вашему профилю. Сформулируйте пожелание иначе или продолжайте без него.',
    'planning.notice.location-permission-missing':
      'У Promenade нет доступа к вашему местоположению, поэтому маршрут «рядом со мной» построить нельзя. Выберите начало на карте.',

    'console.title': 'Promenade — внутренняя консоль',
    'console.language': 'Язык консоли',
    'console.api.checking': 'Проверяем API…',
    'console.api.ok': 'API отвечает, база данных готова.',
    'console.api.versions': 'Postgres {postgres}, PostGIS {postgis}.',
    'console.api.unavailable': 'API или его база данных недоступны.',
  },
};
