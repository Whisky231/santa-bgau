/* ============================================================
   Тайный Санта · Брянский ГАУ
   ЕДИНСТВЕННЫЙ ФАЙЛ, КОТОРЫЙ НУЖНО ПРАВИТЬ ПЕРЕД ПУБЛИКАЦИЕЙ.
   ============================================================ */

window.SANTA_CONFIG = {
  /* URL веб-приложения Google Apps Script (заканчивается на /exec). */
  API_URL: 'https://script.google.com/macros/s/AKfycbztrCmDtACCPi9RXFWaYfaf5_-hdy2dqprwjq8GC6fKiUpIJq2AAPM6XCPRwjHyILDwCg/exec',

  /* Юзернейм бота БЕЗ собаки. */
  BOT_USERNAME: 'bgau_santa_bot',

  /* Когда открывается и закрывается приём заявок.
     ВНИМАНИЕ: даты пока предварительные — поменять можно здесь и в Code.gs. */
  START: '2026-12-14T00:00:00+03:00',
  DEADLINE: '2026-12-25T23:59:59+03:00',

  /* Что показываем на витрине. */
  EVENT_DATE: '28 декабря 2026',
  EVENT_PLACE: 'актовый зал, корпус № 1',
  BUDGET: 'до 1000 ₽',

  /* Контакты */
  ORG_CONTACT: 'vk.ru/valeria.korzunowa',
  SUPPORT_CONTACT: 'vk.ru/wengardium',

  /* Минимум участников, иначе жеребьёвка запрещена (дублируется в Code.gs). */
  MIN_PARTICIPANTS: 3
};
