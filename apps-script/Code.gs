/**
 * ============================================================
 *  ТАЙНЫЙ САНТА · ВОЛОНТЁРЫ БРЯНСКОГО ГАУ
 *  Бэкенд на Google Apps Script
 * ------------------------------------------------------------
 *  Что умеет:
 *   • принимает заявки с сайта и пишет их в лист «Заявки»;
 *   • проводит жеребьёвку без «себе» и без взаимных пар;
 *   • рассылает каждому его подопечного в Telegram;
 *   • работает как Telegram-бот (привязка по /start <токен>);
 *   • отдаёт данные на страницу pair.html по личному токену;
 *   • имеет админку с кнопками (см. doGet → action=admin).
 *
 *  Порядок первого запуска — в README.md.
 * ============================================================
 */

/* ==================== НАСТРОЙКИ ==================== */

var SHEET_APPS = 'Заявки';
var SHEET_PAIRS = 'Пары';
var SHEET_LOG = 'Лог';
var SHEET_REVIEWS = 'Отзывы';

var APPS_HEADERS = [
  'ID', 'Токен', 'Дата', 'ФИО', 'Telegram', 'Chat ID',
  'О себе', 'Что хочет', 'Чего не дарить', 'Согласие', 'Статус'
];

var PAIRS_HEADERS = [
  'ID', 'Токен дарителя', 'Даритель', 'Telegram дарителя',
  'Токен получателя', 'Получатель', 'Отправлено', 'Когда отправлено'
];

var REVIEWS_HEADERS = [
  'ID', 'Дата', 'Имя', 'Оценка', 'Подарок', 'Текст отзыва', 'Фото', 'Статус'
];

/* Статусы отзыва: «скрыт» — отзыв не показывается на сайте (модерация в таблице). */
var REVIEW_STATUS_OK = 'опубликован';
var REVIEW_STATUS_HIDE = 'скрыт';
var REVIEW_MAX_PHOTOS = 4;
var REVIEW_MAX_PHOTO_BYTES = 3 * 1024 * 1024;

/* Индексы колонок (0-based) — чтобы не путаться в буквах */
var A = {
  ID: 0, TOKEN: 1, DATE: 2, NAME: 3, TG: 4, CHAT: 5,
  ABOUT: 6, WISH: 7, NOGIFT: 8, CONSENT: 9, STATUS: 10
};
var P = {
  ID: 0, SANTA_TOKEN: 1, SANTA_NAME: 2, SANTA_TG: 3, RECEIVER_TOKEN: 4,
  RECEIVER_NAME: 5, SENT: 6, SENT_AT: 7
};
var R = {
  ID: 0, DATE: 1, NAME: 2, RATING: 3, GIFT: 4, TEXT: 5, PHOTOS: 6, STATUS: 7
};

var STATUS_OK = 'новая';
var STATUS_DENY = 'отказ';

/* Значения по умолчанию. Меняются в «Настройки проекта → Свойства скрипта». */
var DEFAULTS = {
  BOT_USERNAME: 'bgau_santa',
  START: '2026-12-14T00:00:00+03:00',
  DEADLINE: '2026-12-25T23:59:59+03:00',
  BUDGET: 'до 1000 ₽',
  EVENT_DATE: '28 декабря 2026',
  EVENT_PLACE: 'актовый зал, корпус № 1',
  ORG_CONTACT: '@volunteer_bgau',
  MIN_PARTICIPANTS: '3',
  REVIEWS_FOLDER: 'АгроЧудо · Фото отзывов',
  ADMIN_TOKEN: ''
};

/* ==================== МЕНЮ В ТАБЛИЦЕ ==================== */

function onOpen() {
  try {
    SpreadsheetApp.getUi()
      .createMenu('🎅 Тайный Санта')
      .addItem('1. Первичная настройка', 'setup')
      .addItem('Проверить настройки', 'diagnose')
      .addSeparator()
      .addItem('2. Провести жеребьёвку', 'menuDraw')
      .addItem('3. Разослать пары в Telegram', 'menuSend')
      .addSeparator()
      .addItem('Ссылка на админку', 'menuAdminLink')
      .addItem('Папка с фото отзывов', 'menuReviewsFolder')
      .addItem('Сохранить токен бота', 'setBotToken')
      .addItem('Подключить бота (setWebhook)', 'setWebhook')
      .addItem('Статус бота (webhookInfo)', 'webhookInfo')
      .addItem('Самодиагностика (бот)', 'selfTest')
      .addSeparator()
      .addItem('Включить опрос (без вебхука)', 'startPolling')
      .addItem('Выключить опрос', 'stopPolling')
      .addToUi();
  } catch (e) {
    /* не роняем открытие таблицы, если UI недоступен */
    Logger.log('onOpen: ' + message_(e));
  }
}

function menuDraw() {
  var ui = SpreadsheetApp.getUi();
  var res = ui.alert('Жеребьёвка', 'Перемешать всех участников и создать пары?', ui.ButtonSet.YES_NO);
  if (res !== ui.Button.YES) return;
  try {
    var r = drawPairs(false);
    ui.alert('Готово: ' + r.pairs + ' пар. Взаимных: ' + r.mutual +
      '. Теперь можно разослать пары.');
  } catch (e) {
    ui.alert('Ошибка: ' + message_(e));
  }
}

function menuSend() {
  var ui = SpreadsheetApp.getUi();
  var res = ui.alert('Рассылка', 'Отправить каждому его подопечного в Telegram?', ui.ButtonSet.YES_NO);
  if (res !== ui.Button.YES) return;
  try {
    var r = sendPairs();
    ui.alert('Отправлено: ' + r.sent + '.\nБез Telegram: ' + r.skipped + '.\nОшибок: ' + r.failed);
  } catch (e) {
    ui.alert('Ошибка: ' + message_(e));
  }
}

function menuAdminLink() {
  var url = ScriptApp.getService().getUrl();
  var key = getProp_('ADMIN_TOKEN');
  var text = url
    ? 'Админка:\n' + url + '?action=admin&key=' + encodeURIComponent(key)
    : 'Веб-приложение ещё не развёрнуто. Сделай: Развернуть → Новое развёртывание → Веб-приложение.';
  SpreadsheetApp.getUi().alert(text);
}

function menuReviewsFolder() {
  try {
    var folder = reviewsFolder_();
    SpreadsheetApp.getUi().alert('Папка с фото отзывов:\n' + folder.getUrl());
  } catch (e) {
    SpreadsheetApp.getUi().alert('Ошибка: ' + message_(e));
  }
}

/* ==================== ПЕРВИЧНАЯ НАСТРОЙКА ==================== */

function setup() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) {
    throw new Error('Скрипт не привязан к таблице. Открой таблицу → Расширения → Apps Script и запусти setup уже оттуда.');
  }

  ss.setSpreadsheetTimeZone('Europe/Moscow');

  var apps = ensureSheet_(ss, SHEET_APPS, APPS_HEADERS);
  ensureSheet_(ss, SHEET_PAIRS, PAIRS_HEADERS);
  ensureSheet_(ss, SHEET_LOG, ['Когда', 'Тип', 'Сообщение']);
  var reviews = ensureSheet_(ss, SHEET_REVIEWS, REVIEWS_HEADERS);
  reviews.setColumnWidth(R.DATE + 1, 140);
  reviews.setColumnWidth(R.GIFT + 1, 180);
  reviews.setColumnWidth(R.TEXT + 1, 420);
  reviews.setColumnWidth(R.PHOTOS + 1, 360);
  reviews.getRange(2, R.DATE + 1, Math.max(reviews.getMaxRows() - 1, 1), 1)
    .setNumberFormat('dd.MM.yyyy HH:mm');
  var reviewStatus = reviews.getRange(2, R.STATUS + 1, Math.max(reviews.getMaxRows() - 1, 1), 1);
  var reviewRule = SpreadsheetApp.newDataValidation()
    .requireValueInList([REVIEW_STATUS_OK, REVIEW_STATUS_HIDE], true)
    .setAllowInvalid(false)
    .build();
  reviewStatus.setDataValidation(reviewRule);

  apps.setColumnWidth(A.TOKEN + 1, 130);
  apps.setColumnWidth(A.TG + 1, 130);
  apps.setColumnWidth(A.CHAT + 1, 120);
  apps.setColumnWidth(A.ABOUT + 1, 320);
  apps.setColumnWidth(A.WISH + 1, 320);
  apps.setColumnWidth(A.NOGIFT + 1, 240);
  apps.getRange(2, A.DATE + 1, Math.max(apps.getMaxRows() - 1, 1), 1)
    .setNumberFormat('dd.MM.yyyy HH:mm');

  var statusRange = apps.getRange(2, A.STATUS + 1, Math.max(apps.getMaxRows() - 1, 1), 1);
  var rule = SpreadsheetApp.newDataValidation()
    .requireValueInList([STATUS_OK, STATUS_DENY], true)
    .setAllowInvalid(false)
    .build();
  statusRange.setDataValidation(rule);

  /* значения по умолчанию */
  var props = PropertiesService.getScriptProperties();
  Object.keys(DEFAULTS).forEach(function (k) {
    if (k === 'ADMIN_TOKEN') return;
    if (!props.getProperty(k)) props.setProperty(k, DEFAULTS[k]);
  });
  if (!props.getProperty('ADMIN_TOKEN')) {
    props.setProperty('ADMIN_TOKEN', Utilities.getUuid().replace(/-/g, '').slice(0, 24));
  }

  /* Папка для фото отзывов: создаётся сразу, чтобы Google запросил доступ к Диску */
  var reviewsFolderUrl = '';
  try {
    reviewsFolderUrl = reviewsFolder_().getUrl();
  } catch (e) {
    log_('SETUP', 'Папка отзывов: ' + message_(e));
  }

  var url = '';
  try {
    url = ScriptApp.getService().getUrl() || '';
  } catch (e) { /* ещё не развёрнуто */ }

  var summary = [
    'Готово ✅',
    '',
    'Таблица: ' + ss.getName(),
    'Листы «Заявки», «Пары», «Лог» и «Отзывы» созданы.',
    'Папка фото отзывов: ' + (reviewsFolderUrl || 'создастся при первом фото'),
    'Ключ админки: ' + props.getProperty('ADMIN_TOKEN'),
    '',
    'Дальше:',
    '1. Обнови вкладку таблицы — появится меню «🎅 Тайный Санта».',
    '2. В меню: «Сохранить токен бота».',
    '3. Развернуть → Новое развёртывание → Веб-приложение (доступ: Все).',
    '4. В меню: «Подключить бота (setWebhook)».',
    '',
    'URL веб-приложения: ' + (url || 'появится после развёртывания')
  ].join('\n');

  Logger.log(summary);

  /* Из редактора UI недоступен — setup не должен падать из-за всплывающего окна */
  try {
    SpreadsheetApp.getUi().alert(summary);
  } catch (e) { /* запуск из редактора: всё уже в журнале */ }

  return summary;
}

/**
 * Проверка «всё ли на месте»: привязка к таблице, листы, настройки, деплой.
 * Запускай из редактора — результат будет в «Журнале выполнения».
 */
function diagnose() {
  var lines = [];
  var ss = SpreadsheetApp.getActiveSpreadsheet();

  lines.push('Привязан к таблице: ' + (ss ? 'да — ' + ss.getName() : 'НЕТ (открой скрипт через Расширения → Apps Script)'));
  if (ss) {
    [SHEET_APPS, SHEET_PAIRS, SHEET_LOG, SHEET_REVIEWS].forEach(function (name) {
      var sh = ss.getSheetByName(name);
      lines.push('Лист «' + name + '»: ' + (sh ? 'есть, строк ' + sh.getLastRow() : 'НЕТ'));
    });
  }

  var props = PropertiesService.getScriptProperties();
  ['BOT_USERNAME', 'START', 'DEADLINE', 'ADMIN_TOKEN', 'BOT_TOKEN'].forEach(function (key) {
    var v = props.getProperty(key);
    var shown = (key === 'ADMIN_TOKEN' || key === 'BOT_TOKEN')
      ? (v ? 'задан' : 'не задан')
      : (v || 'не задан');
    lines.push(key + ': ' + shown);
  });

  var url = '';
  try {
    url = ScriptApp.getService().getUrl() || '';
  } catch (e) { /* не развёрнуто */ }
  lines.push('URL веб-приложения: ' + (url || 'не развёрнуто'));

  var text = lines.join('\n');
  Logger.log(text);
  try {
    SpreadsheetApp.getUi().alert(text);
  } catch (e) { /* запуск из редактора */ }

  return text;
}

function ensureSheet_(ss, name, headers) {
  var sh = ss.getSheetByName(name);
  if (!sh) sh = ss.insertSheet(name);

  var head = sh.getRange(1, 1, 1, headers.length);
  var needWrite = sh.getLastRow() === 0 || String(sh.getRange(1, 1).getValue()) !== String(headers[0]);
  if (needWrite) {
    sh.getRange(1, 1, 1, headers.length).setValues([headers]);
  }

  sh.getRange(1, 1, 1, headers.length)
    .setFontWeight('bold')
    .setFontColor('#ffffff')
    .setBackground('#1f2a4a')
    .setVerticalAlignment('middle');
  sh.setFrozenRows(1);
  sh.setRowHeight(1, 34);
  return sh;
}

/* ==================== HTTP: GET ==================== */

function doGet(e) {
  var p = (e && e.parameter) || {};
  var action = String(p.action || '').toLowerCase();

  /* админка — это HTML, её не оборачиваем */
  if (action === 'admin') {
    try {
      return adminPage_(p.key);
    } catch (err) {
      return json_({ ok: false, error: message_(err) });
    }
  }

  var result;
  try {
    if (action === 'pair') result = getPair_(p.token || p.t);
    else if (action === 'status') result = getStatus_();
    else if (action === 'config') result = publicConfig_();
    else if (action === 'reviews') result = listReviews_();
    else if (action === 'photo') result = getReviewPhoto_(p.id);
    else result = { ok: true, service: 'secret-santa-bgau', actions: ['pair', 'status', 'config', 'reviews', 'photo', 'admin'] };
  } catch (err) {
    log_('GET', message_(err));
    result = { ok: false, error: message_(err) };
  }
  return output_(result, p.callback);
}

/**
 * Отдаёт JSON. Если пришёл callback — оборачивает в JSONP:
 * это спасает страницу пары в браузерах, где ответ Apps Script
 * приходит без CORS-заголовков.
 */
function output_(obj, callback) {
  var cb = String(callback || '');
  if (/^[A-Za-z_$][A-Za-z0-9_$]{0,40}$/.test(cb)) {
    return ContentService
      .createTextOutput(cb + '(' + JSON.stringify(obj) + ')')
      .setMimeType(ContentService.MimeType.JAVASCRIPT);
  }
  return json_(obj);
}

/* ==================== HTTP: POST ==================== */

function doPost(e) {
  var body = {};
  try {
    body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
  } catch (err) {
    return json_({ ok: false, error: 'Некорректный запрос' });
  }

  /* Telegram присылает update с полем update_id */
  if (body && body.update_id != null) {
    try {
      if (!telegramSecretOk_(e)) return json_({ ok: false });
      handleTelegram_(body);
    } catch (err) {
      log_('TELEGRAM', message_(err));
    }
    return json_({ ok: true });
  }

  var action = String(body.action || '').toLowerCase();
  try {
    if (action === 'submit') return json_(submitApplication_(body));
    if (action === 'pair') return json_(getPair_(body.token));
    if (action === 'status') return json_(getStatus_());
    if (action === 'reviews') return json_(listReviews_());
    if (action === 'addreview') return json_(addReview_(body));
    if (action === 'photo') return json_(getReviewPhoto_(body.id));
    return json_({ ok: false, error: 'Неизвестное действие' });
  } catch (err) {
    log_('POST:' + action, message_(err));
    return json_({ ok: false, error: 'Внутренняя ошибка сервера. Попробуй ещё раз.' });
  }
}

/* ==================== ПРИЁМ ЗАЯВОК ==================== */

function submitApplication_(d) {
  /* ловушка для ботов: поле скрыто от людей */
  if (txt_(d.website, 50)) {
    return { ok: true, dropped: true, token: '' };
  }
  if (isNotStarted_()) {
    return { ok: false, error: 'Приём заявок откроется 14 декабря' };
  }
  if (isClosed_()) {
    return { ok: false, error: 'Приём заявок закрыт 25 декабря' };
  }

  var c = {
    fullname: txt_(d.fullname, 80),
    telegram: normTg_(d.telegram),
    about: txt_(d.about, 300),
    wish: txt_(d.wish, 300),
    noGift: txt_(d.noGift, 200),
    consent: d.consent === true || d.consent === 'true' || d.consent === 'on'
  };

  var bad = validateApp_(c);
  if (bad) return { ok: false, error: bad };

  var lock = LockService.getScriptLock();
  if (!lock.tryLock(25000)) return { ok: false, error: 'Сейчас много желающих — попробуй через минуту.' };

  try {
    var apps = readApps_();

    /* дубль по Telegram или по ФИО — отдаём ссылку от прошлой заявки */
    var dup = null;
    for (var i = 0; i < apps.length; i++) {
      var a = apps[i];
      if (a.status === STATUS_DENY) continue;
      var sameTg = a.telegram && String(a.telegram).toLowerCase() === c.telegram.toLowerCase();
      var sameName = String(a.name).toLowerCase().replace(/\s+/g, ' ').trim() ===
        c.fullname.toLowerCase().replace(/\s+/g, ' ').trim();
      if (sameTg || sameName) { dup = a; break; }
    }
    if (dup) {
      return { ok: true, duplicate: true, token: dup.token, name: dup.name, botUrl: botLink_(dup.token) };
    }

    var token = clientToken_(d.token, apps);
    var row = [];
    row[A.ID] = Utilities.getUuid();
    row[A.TOKEN] = token;
    row[A.DATE] = new Date();
    row[A.NAME] = c.fullname;
    row[A.TG] = c.telegram;
    row[A.CHAT] = '';
    row[A.ABOUT] = c.about;
    row[A.WISH] = c.wish;
    row[A.NOGIFT] = c.noGift;
    row[A.CONSENT] = 'да';
    row[A.STATUS] = STATUS_OK;

    var sh = sheet_(SHEET_APPS);
    sh.appendRow(row);
    log_('SUBMIT', c.fullname);

    return { ok: true, token: token, name: c.fullname, botUrl: botLink_(token) };
  } finally {
    lock.releaseLock();
  }
}

function validateApp_(c) {
  if (!c.fullname || c.fullname.length < 5) return 'Укажи фамилию и имя';
  if (c.fullname.replace(/[^A-Za-zА-Яа-яЁё]/g, '').length < 4) return 'Фамилия и имя — буквами';
  if (c.fullname.split(/\s+/).length < 2) return 'Нужны и фамилия, и имя';
  if (!c.telegram) return 'Укажи ник в Telegram';
  if (!/^@[A-Za-z][A-Za-z0-9_]{3,31}$/.test(c.telegram)) return 'Проверь ник в Telegram: @ivan_petrov';
  if (!c.about || c.about.length < 20) return 'Добавь пару слов о себе (минимум 20 символов)';
  if (!c.wish || c.wish.length < 10) return 'Опиши пожелания (минимум 10 символов)';
  if (!c.consent) return 'Нужно согласие на обработку персональных данных';
  return '';
}

/* ==================== ЖЕРЕБЬЁВКА ==================== */

function drawPairs(force) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) throw new Error('Подожди пару секунд и попробуй снова.');

  try {
    var apps = readApps_().filter(function (a) {
      return a.status !== STATUS_DENY && a.name && a.token;
    });

    var min = num_(getProp_('MIN_PARTICIPANTS'), 3);
    if (apps.length < min) {
      throw new Error('Участников ' + apps.length + ', а нужно минимум ' + min + '.');
    }

    var pairsSheet = sheet_(SHEET_PAIRS);
    var hasPairs = pairsSheet.getLastRow() > 1;
    if (hasPairs && !force) {
      throw new Error('Жеребьёвка уже проведена. Чтобы пересобрать, поставь галочку «пересобрать» в админке.');
    }

    var people = apps.map(function (a) {
      return {
        token: a.token,
        name: a.name,
        tg: a.telegram,
        chatId: a.chatId
      };
    });

    var built = buildDerangement_(people);

    if (built.mutual > 0 && people.length > 3) {
      log_('DRAW', 'Остались взаимные пары: ' + built.mutual);
    }

    /* перезаписываем лист «Пары» */
    if (pairsSheet.getLastRow() > 1) {
      pairsSheet.getRange(2, 1, pairsSheet.getLastRow() - 1, PAIRS_HEADERS.length).clearContent();
    }

    var rows = [];
    for (var i = 0; i < people.length; i++) {
      var santa = people[i];
      var receiver = people[built.receivers[i]];
      rows.push([
        Utilities.getUuid(),
        santa.token,
        santa.name,
        santa.tg,
        receiver.token,
        receiver.name,
        '',
        ''
      ]);
    }

    pairsSheet.getRange(2, 1, rows.length, PAIRS_HEADERS.length).setValues(rows);
    log_('DRAW', 'Пар: ' + rows.length + ', взаимных: ' + built.mutual);

    return {
      ok: true,
      pairs: rows.length,
      mutual: built.mutual
    };
  } finally {
    lock.releaseLock();
  }
}

/**
 * Случайная перестановка без неподвижных точек (никто не дарит себе)
 * и, по возможности, без взаимных пар (А→Б и Б→А).
 */
function buildDerangement_(people) {
  var n = people.length;
  if (n < 2) throw new Error('Нужно хотя бы два участника.');

  var best = null;
  var bestScore = Infinity;
  var attempts = 4000;

  for (var t = 0; t < attempts; t++) {
    var receivers = shuffle_(range_(n));
    var score = 0;
    var fixed = false;

    for (var i = 0; i < n; i++) {
      var r = receivers[i];
      if (r === i) { fixed = true; break; }
      if (receivers[r] === i) score += 1000;                 // взаимная пара
    }

    if (fixed) continue;
    if (score < bestScore) { bestScore = score; best = receivers.slice(); }
    if (bestScore === 0) break;
  }

  if (!best) {
    best = range_(n).map(function (i) { return (i + 1) % n; });
    bestScore = 1;
  }

  var mutual = countMutual_(best);
  if (mutual > 0 && n > 3) {
    var repaired = repairMutual_(best);
    if (repaired) best = repaired;
  }

  return {
    receivers: best,
    mutual: countMutual_(best)
  };
}

function repairMutual_(receivers) {
  var n = receivers.length;
  var best = receivers.slice();
  var fixedAny = true;

  for (var pass = 0; pass < 40 && fixedAny; pass++) {
    fixedAny = false;

    for (var i = 0; i < n; i++) {
      if (best[best[i]] !== i) continue;

      for (var j = 0; j < n; j++) {
        if (j === i) continue;
        var cand = best.slice();
        var tmp = cand[i]; cand[i] = cand[j]; cand[j] = tmp;

        var ok = true;
        for (var k = 0; k < n; k++) {
          if (cand[k] === k) { ok = false; break; }
        }
        if (!ok) continue;

        if (countMutual_(cand) < countMutual_(best)) {
          best = cand;
          fixedAny = true;
          break;
        }
      }
    }
  }
  return best;
}

function countMutual_(receivers) {
  var c = 0;
  for (var i = 0; i < receivers.length; i++) {
    if (receivers[receivers[i]] === i) c++;
  }
  return c / 2;
}

/* ==================== РАССЫЛКА ==================== */

function sendPairs() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) throw new Error('Подожди пару секунд.');

  try {
    var pairsSheet = sheet_(SHEET_PAIRS);
    var values = pairsSheet.getDataRange().getValues();
    if (values.length < 2) throw new Error('Пар ещё нет — сначала проведи жеребьёвку.');

    var apps = readApps_();
    var byToken = {};
    apps.forEach(function (a) { byToken[a.token] = a; });

    var sent = 0, skipped = 0, failed = 0;

    for (var r = 1; r < values.length; r++) {
      var row = values[r];
      if (!row[P.SANTA_TOKEN]) continue;
      if (String(row[P.SENT]).toLowerCase() === 'да') continue;

      var santa = byToken[row[P.SANTA_TOKEN]];
      var receiver = byToken[row[P.RECEIVER_TOKEN]];
      if (!santa || !santa.chatId) { skipped++; continue; }

      try {
        sendTelegram_(santa.chatId, pairMessage_(receiver));
        pairsSheet.getRange(r + 1, P.SENT + 1).setValue('да');
        pairsSheet.getRange(r + 1, P.SENT_AT + 1).setValue(new Date());
        sent++;
      } catch (err) {
        failed++;
        log_('SEND', (santa.name || '?') + ': ' + message_(err));
      }
      Utilities.sleep(45); // 20 сообщений в секунду — с запасом под лимит Telegram
    }

    return { ok: true, sent: sent, skipped: skipped, failed: failed };
  } finally {
    lock.releaseLock();
  }
}

function pairMessage_(receiver) {
  if (!receiver) return 'Не удалось найти данные получателя. Напиши организатору.';

  var lines = [];
  lines.push('🎁 <b>Твой подопечный</b>');
  lines.push('');
  lines.push('<b>' + esc_(receiver.name) + '</b>');
  lines.push('');
  lines.push('<i>О себе</i>');
  lines.push(esc_(receiver.about || 'Не рассказал — придётся знакомиться лично.'));
  lines.push('');
  lines.push('<i>Что хочет получить</i>');
  lines.push(esc_(receiver.wish || 'Пожеланий нет, доверься интуиции.'));
  if (receiver.noGift) {
    lines.push('');
    lines.push('<i>Чего точно не дарить</i>');
    lines.push(esc_(receiver.noGift));
  }
  lines.push('');
  if (receiver.telegram) {
    lines.push('Telegram: <a href="https://t.me/' + encodeURIComponent(String(receiver.telegram).replace(/^@/, '')) +
      '">' + esc_(receiver.telegram) + '</a>');
  }
  lines.push('Бюджет: ' + esc_(getProp_('BUDGET')));
  lines.push('Вручение: ' + esc_(getProp_('EVENT_DATE')) + '.');
  lines.push('');
  lines.push('🤫 Не раскрывай себя раньше времени — интрига половина подарка.');

  var text = lines.join('\n');
  return text.length > 4000 ? text.slice(0, 3990) + '…' : text;
}

/* ==================== TELEGRAM-БОТ ==================== */

function handleTelegram_(update) {
  var msg = update.message || update.edited_message;
  if (!msg || !msg.chat) return;

  var chatId = msg.chat.id;
  var text = String(msg.text || '').trim();
  log_('TG', 'chat ' + chatId + ': ' + text.slice(0, 60));
  var apps = readApps_();

  var me = null;
  for (var i = 0; i < apps.length; i++) {
    if (String(apps[i].chatId) === String(chatId)) { me = apps[i]; break; }
  }

  if (/^\/start/i.test(text)) {
    var parts = text.split(/\s+/);
    var token = parts[1] || '';

    /* deep-link: t.me/bot?start=TOKEN */
    if (token) {
      var app = null;
      for (var j = 0; j < apps.length; j++) {
        if (apps[j].token === token) { app = apps[j]; break; }
      }
      if (app) {
        bindChat_(app, chatId);
        sendTelegram_(chatId, greeting_(app));
        var pair = findPair_(app.token);
        if (pair) {
          sendTelegram_(chatId, pairMessage_(pair.receiver));
        } else {
          sendTelegram_(chatId, 'Жеребьёвка ещё впереди. Как только пары появятся — пришлю твоего подопечного сюда 👌');
        }
        return;
      }
      sendTelegram_(chatId, 'Код из ссылки не сработал. Открой ссылку ещё раз с сайта или напиши организатору.');
      return;
    }

    if (me) {
      sendTelegram_(chatId, 'Привет, ' + esc_(firstName_(me.name)) + '! Твоя заявка уже привязана. Напиши /me — пришлю пару.');
      return;
    }
    sendTelegram_(chatId, 'Привет! Я бот Тайного Санты Брянского ГАУ 🎅\n\n' +
      'Чтобы привязать заявку, открой личную ссылку с сайта (кнопка «Открыть бота» после отправки формы) — ' +
      'ничего вводить не нужно.');
    return;
  }

  if (/^\/(me|my|пара)/i.test(text)) {
    if (!me) {
      sendTelegram_(chatId, 'Не вижу твою заявку. Нажми Start по личной ссылке с сайта — и всё появится.');
      return;
    }
    var myPair = findPair_(me.token);
    if (myPair) {
      sendTelegram_(chatId, pairMessage_(myPair.receiver));
    } else {
      sendTelegram_(chatId, 'Жеребьёвка ещё не прошла. Загляни позже — пара придёт сюда автоматически.');
    }
    return;
  }

  if (/^\/help/i.test(text)) {
    sendTelegram_(chatId, '<b>Что я умею</b>\n/me — прислать твоего подопечного\n' +
      '/help — эта справка\n\nВопросы организатору: ' + esc_(getProp_('ORG_CONTACT') || '@volunteer_bgau'));
    return;
  }

  sendTelegram_(chatId, 'Напиши /me, чтобы получить пару, или /help для подсказки.');
}

function bindChat_(app, chatId) {
  if (String(app.chatId) === String(chatId)) return;
  sheet_(SHEET_APPS).getRange(app.row, A.CHAT + 1).setValue(chatId);
  log_('BIND', app.name + ' → ' + chatId);
}

function greeting_(app) {
  return 'Привет, ' + esc_(firstName_(app.name)) + '! Ты в игре 🎁';
}

function findPair_(token) {
  var pairs = readPairs_();
  for (var i = 0; i < pairs.length; i++) {
    if (pairs[i].santaToken === token) {
      var receiver = null;
      var apps = readApps_();
      for (var j = 0; j < apps.length; j++) {
        if (apps[j].token === pairs[i].receiverToken) { receiver = apps[j]; break; }
      }
      return { pair: pairs[i], receiver: receiver };
    }
  }
  return null;
}

function tgApi_(method, payload) {
  var token = PropertiesService.getScriptProperties().getProperty('BOT_TOKEN');
  if (!token) throw new Error('Не задан BOT_TOKEN. Меню: «Сохранить токен бота».');

  var res = UrlFetchApp.fetch('https://api.telegram.org/bot' + token + '/' + method, {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify(payload || {}),
    muteHttpExceptions: true
  });

  var body = {};
  try { body = JSON.parse(res.getContentText()); } catch (e) { body = {}; }
  if (!body.ok) throw new Error('Telegram: ' + (body.description || ('HTTP ' + res.getResponseCode())));
  return body.result;
}

function sendTelegram_(chatId, text) {
  return tgApi_('sendMessage', {
    chat_id: chatId,
    text: text,
    parse_mode: 'HTML',
    disable_web_page_preview: true
  });
}

function setBotToken() {
  var ui = SpreadsheetApp.getUi();
  var res = ui.prompt('Токен бота', 'Вставь токен от @BotFather (вида 123456789:AA...):', ui.ButtonSet.OK_CANCEL);
  if (res.getSelectedButton() !== ui.Button.OK) return;

  var token = String(res.getResponseText() || '').trim();
  if (!/^\d{6,}:[A-Za-z0-9_-]{30,}$/.test(token)) {
    ui.alert('Это не похоже на токен. Скопируй его у @BotFather целиком.');
    return;
  }
  PropertiesService.getScriptProperties().setProperty('BOT_TOKEN', token);
  ui.alert('Токен сохранён ✅\nТеперь разверни веб-приложение и выполни «Подключить бота (setWebhook)».');
}

function setWebhook() {
  var url = ScriptApp.getService().getUrl();
  if (!url) throw new Error('Сначала разверни веб-приложение: Развернуть → Новое развёртывание.');

  /* вебхук и опрос одновременно не работают — выключаем опрос */
  removePollTriggers_();

  var me = tgApi_('getMe', {});
  var secret = Utilities.getUuid().replace(/-/g, '');
  var props = PropertiesService.getScriptProperties();
  props.setProperty('BOT_WEBHOOK_SECRET', secret);
  if (me && me.username) props.setProperty('BOT_USERNAME', me.username);

  tgApi_('setWebhook', {
    url: url,
    secret_token: secret,
    allowed_updates: ['message'],
    drop_pending_updates: true
  });

  var info = tgApi_('getWebhookInfo', {});
  uiAlert_(
    'Бот подключён ✅\n\n' +
    'Бот: @' + ((me && me.username) || '?') + '\n' +
    'Webhook: ' + (info.url || '—') + '\n' +
    'Ожидает обновлений: ' + (info.pending_update_count || 0) + '\n' +
    'Ошибка: ' + (info.last_error_message || 'нет') + '\n\n' +
    'Теперь открой @' + ((me && me.username) || 'бота') + ' и напиши /start.'
  );
}

function webhookInfo() {
  var lines = [];
  var me = null;
  var info = null;

  try {
    me = tgApi_('getMe', {});
  } catch (e) {
    lines.push('getMe: ОШИБКА — ' + message_(e));
  }
  if (me) lines.push('Бот: @' + me.username + ' (' + me.first_name + ')');

  try {
    info = tgApi_('getWebhookInfo', {});
  } catch (e) {
    lines.push('getWebhookInfo: ОШИБКА — ' + message_(e));
  }

  var url = '';
  try {
    url = ScriptApp.getService().getUrl() || '';
  } catch (e) { /* не развёрнуто */ }

  if (info) {
    lines.push('Webhook URL: ' + (info.url || '— НЕ ЗАДАН'));
    if (url && info.url) {
      lines.push('Совпадает с нашим /exec: ' + (info.url === url ? 'да' : 'НЕТ'));
    }
    lines.push('Ожидает обновлений: ' + (info.pending_update_count || 0));
    lines.push('Последняя ошибка: ' + (info.last_error_message || 'нет'));
  }

  lines.push('Наш /exec: ' + (url || 'не развёрнуто'));

  var text = lines.join('\n');
  uiAlert_(text);
}

function deleteWebhook() {
  tgApi_('deleteWebhook', { drop_pending_updates: true });
  uiAlert_('Webhook удалён.');
}

/**
 * Полная самодиагностика бота: токен, деплой, вебхук, доступность doPost.
 * Запускай из редактора — отчёт в «Журнале выполнения».
 */
function selfTest() {
  var lines = [];
  var props = PropertiesService.getScriptProperties();

  lines.push('1. Токен бота: ' + (props.getProperty('BOT_TOKEN') ? 'задан' : 'НЕ ЗАДАН (меню «Сохранить токен бота»)'));

  var url = '';
  try {
    url = ScriptApp.getService().getUrl() || '';
  } catch (e) { /* нет деплоя */ }
  lines.push('2. Развёртывание: ' + (url || 'НЕТ (Развернуть → Новое развёртывание)'));

  var me = null;
  try {
    me = tgApi_('getMe', {});
    lines.push('   Бот: @' + (me && me.username) + ' (' + (me && me.first_name) + ')');
  } catch (e) {
    lines.push('   getMe: ОШИБКА — ' + message_(e));
  }

  if (url) {
    try {
      var info = tgApi_('getWebhookInfo', {});
      lines.push('3. Webhook: ' + (info.url || '— НЕ ЗАДАН'));
      if (info.url) {
        lines.push('   Совпадает с /exec: ' + (info.url === url ? 'да' : 'НЕТ! нажми «Подключить бота» ещё раз'));
      }
      lines.push('   Ожидает обновлений: ' + (info.pending_update_count || 0));
      lines.push('   Последняя ошибка: ' + (info.last_error_message || 'нет'));
    } catch (e) {
      lines.push('3. getWebhookInfo: ОШИБКА — ' + message_(e));
    }

    /* Проверяем, что наш doPost вообще принимает запросы */
    try {
      var probe = UrlFetchApp.fetch(url, {
        method: 'post',
        contentType: 'application/json',
        payload: JSON.stringify({ update_id: 999999 }),
        muteHttpExceptions: true,
        followRedirects: true
      });
      lines.push('4. Наш endpoint: HTTP ' + probe.getResponseCode() +
        ' · ' + String(probe.getContentText() || '').slice(0, 80));
    } catch (e) {
      lines.push('4. Наш endpoint недоступен: ' + message_(e));
    }
  }

  lines.push('');
  lines.push('Если 1–4 в порядке, а бот молчит:');
  lines.push('• открой Apps Script → «Выполнения» — есть ли там запуски doPost;');
  lines.push('• проверь, что развёртывание «У кого есть доступ: Все»;');
  lines.push('• напиши боту /start ещё раз (старые сообщения могли быть отброшены).');

  var text = lines.join('\n');
  uiAlert_(text);
}

function telegramSecretOk_(e) {
  var secret = PropertiesService.getScriptProperties().getProperty('BOT_WEBHOOK_SECRET');
  if (!secret) return true; // вебхук ещё не настроен

  var headers = (e && e.headers) || {};
  var found = null;
  Object.keys(headers).forEach(function (h) {
    if (h.toLowerCase() === 'x-telegram-bot-api-secret-token') found = headers[h];
  });

  /* Apps Script иногда не отдаёт заголовки — тогда не блокируем обновления */
  if (found === null) return true;

  return String(found) === String(secret);
}

function uiAlert_(text) {
  try {
    SpreadsheetApp.getUi().alert(text);
  } catch (e) {
    Logger.log(text);
  }
}

/* ==================== РЕЖИМ ОПРОСА (БЕЗ ВЕБХУКА) ====================
 * Если вебхук не доходит (Telegram получает 404/302 от Google),
 * бот может сам забирать сообщения через getUpdates раз в минуту.
 * Медленнее (ответ до 60 секунд), зато работает всегда.
 */

function startPolling() {
  var ui = null;
  try {
    ui = SpreadsheetApp.getUi();
  } catch (e) { /* запуск из редактора */ }

  if (ui) {
    var res = ui.alert(
      'Режим опроса',
      'Бот будет сам проверять новые сообщения раз в минуту (ответ с задержкой до 60 секунд), ' +
      'зато вебхук и редиректы Google больше не нужны.\n\nВключить?',
      ui.ButtonSet.YES_NO
    );
    if (res !== ui.Button.YES) return;
  }

  try {
    tgApi_('deleteWebhook', { drop_pending_updates: false });
  } catch (e) {
    log_('POLL', 'deleteWebhook: ' + message_(e));
  }

  removePollTriggers_();

  ScriptApp.newTrigger('pollUpdates')
    .timeBased()
    .everyMinutes(1)
    .create();

  var props = PropertiesService.getScriptProperties();
  props.setProperty('TG_MODE', 'polling');
  props.deleteProperty('TG_OFFSET');

  uiAlert_(
    'Опрос включён ✅\n\n' +
    'Бот проверяет сообщения раз в минуту.\n' +
    'Напиши ему /start — ответ придёт в течение минуты.\n\n' +
    'Выключить: меню → «Выключить опрос».'
  );
}

function stopPolling() {
  removePollTriggers_();
  PropertiesService.getScriptProperties().setProperty('TG_MODE', 'webhook');
  uiAlert_('Опрос выключен.\nЕсли хочешь вернуться к вебхуку — выполни «Подключить бота (setWebhook)».');
}

function pollUpdates() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return;

  try {
    var props = PropertiesService.getScriptProperties();
    var offset = Number(props.getProperty('TG_OFFSET') || 0);

    var updates = tgApi_('getUpdates', {
      offset: offset,
      timeout: 0,
      allowed_updates: ['message']
    });

    if (!updates || !updates.length) return;

    for (var i = 0; i < updates.length; i++) {
      var u = updates[i];
      try {
        handleTelegram_(u);
      } catch (e) {
        log_('POLL', 'update ' + u.update_id + ': ' + message_(e));
      }
      props.setProperty('TG_OFFSET', String(Number(u.update_id) + 1));
    }
  } catch (e) {
    log_('POLL', message_(e));
  } finally {
    lock.releaseLock();
  }
}

function removePollTriggers_() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'pollUpdates') ScriptApp.deleteTrigger(t);
  });
}

/* ==================== АДМИНКА ==================== */

function adminStatus(key) {
  assertAdmin_(key);
  var apps = readApps_();
  var pairs = readPairs_();
  return {
    applications: apps.length,
    active: apps.filter(function (a) { return a.status !== STATUS_DENY; }).length,
    noChat: apps.filter(function (a) { return a.status !== STATUS_DENY && !a.chatId; }).length,
    pairs: pairs.length,
    sent: pairs.filter(function (p) { return String(p.sent).toLowerCase() === 'да'; }).length,
    closed: isClosed_(),
    notStarted: isNotStarted_(),
    deadline: getProp_('DEADLINE'),
    eventDate: getProp_('EVENT_DATE'),
    list: pairs.map(function (p) {
      return {
        santa: p.santaName,
        receiver: p.receiverName,
        sent: String(p.sent).toLowerCase() === 'да'
      };
    })
  };
}

function adminDraw(key, force) {
  assertAdmin_(key);
  var r = drawPairs(!!force);
  return { message: 'Готово: ' + r.pairs + ' пар. Взаимных: ' + r.mutual };
}

function adminSend(key) {
  assertAdmin_(key);
  var r = sendPairs();
  return { message: 'Отправлено: ' + r.sent + ', без Telegram: ' + r.skipped + ', ошибок: ' + r.failed };
}

function assertAdmin_(key) {
  var expected = getProp_('ADMIN_TOKEN');
  if (!expected) throw new Error('ADMIN_TOKEN не задан. Запусти setup().');
  if (String(key || '') !== String(expected)) throw new Error('Неверный ключ админки.');
}

function adminPage_(key) {
  if (String(key || '') !== String(getProp_('ADMIN_TOKEN'))) {
    return HtmlService.createHtmlOutput(
      '<div style="font:16px/1.6 system-ui;padding:40px;background:#0b1026;color:#fff;min-height:100vh">' +
      '<h1>Доступ закрыт</h1><p>Нужен ключ админки. Он хранится в свойствах скрипта (ADMIN_TOKEN).</p></div>'
    ).setTitle('Админка · доступ закрыт');
  }

  var sheetUrl = SpreadsheetApp.getActiveSpreadsheet().getUrl();
  var html = '<!doctype html><html lang="ru"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>Админка · Тайный Санта</title><style>' +
    '*{box-sizing:border-box}body{margin:0;background:#070b1c;color:#eef2ff;' +
    'font:15px/1.55 Inter,-apple-system,Segoe UI,system-ui,sans-serif;padding:22px}' +
    'h1{font-size:20px;margin:0}h1 span{color:#8f9bc0;font-weight:400;font-size:14px}' +
    'h2{font-size:15px;margin:26px 0 10px;color:#c9d2ee}' +
    'header{display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap;margin-bottom:20px}' +
    'a{color:#ffd479}' +
    '.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:10px}' +
    '.card{border:1px solid rgba(255,255,255,.1);border-radius:14px;padding:14px 16px;background:rgba(255,255,255,.04)}' +
    '.card span{display:block;font-size:11px;letter-spacing:.12em;text-transform:uppercase;color:#8f9bc0}' +
    '.card b{display:block;font-size:24px;margin-top:6px}' +
    '.card b.sm{font-size:13px;font-weight:500;margin-top:10px;color:#c9d2ee}' +
    '.actions{display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-top:16px}' +
    'button{border:0;border-radius:999px;padding:12px 20px;font:600 13px Inter,system-ui;cursor:pointer;' +
    'background:linear-gradient(135deg,#ffe9b8,#ffb547);color:#1a1206}' +
    'button.ghost{background:transparent;border:1px solid rgba(255,255,255,.2);color:#eef2ff}' +
    'button[disabled]{opacity:.5;cursor:default}' +
    '.redraw{font-size:12.5px;color:#9aa6c8;display:flex;gap:7px;align-items:center}' +
    '.msg{margin-top:14px;font-size:13.5px;min-height:20px}' +
    '.msg.ok{color:#5eead4}.msg.err{color:#ff8f9c}' +
    'table{width:100%;border-collapse:collapse;font-size:13.5px}' +
    'th,td{text-align:left;padding:9px 10px;border-bottom:1px solid rgba(255,255,255,.08)}' +
    'th{color:#8f9bc0;font-weight:500;font-size:11px;letter-spacing:.1em;text-transform:uppercase}' +
    '.yes{color:#5eead4}.no{color:#ff8f9c}' +
    '.empty{color:#8f9bc0;font-size:13px}' +
    '</style></head><body>' +
    '<header><h1>🎅 Тайный Санта <span>· админка</span></h1>' +
    '<a href="' + sheetUrl + '" target="_blank" rel="noopener">Открыть таблицу ↗</a></header>' +
    '<section class="cards">' +
    '<div class="card"><span>Заявок</span><b id="cApps">—</b></div>' +
    '<div class="card"><span>Пар</span><b id="cPairs">—</b></div>' +
    '<div class="card"><span>Отправлено</span><b id="cSent">—</b></div>' +
    '<div class="card"><span>Без Telegram</span><b id="cNoChat">—</b></div>' +
    '<div class="card"><span>Дедлайн</span><b class="sm" id="cDead">—</b></div>' +
    '</section>' +
    '<section class="actions">' +
    '<button id="btnDraw">Провести жеребьёвку</button>' +
    '<button id="btnSend" class="ghost">Разослать пары</button>' +
    '<label class="redraw"><input type="checkbox" id="force"> пересобрать существующие пары</label>' +
    '</section>' +
    '<div class="msg" id="msg"></div>' +
    '<h2>Пары</h2>' +
    '<div id="pairs"><div class="empty">Загружаю…</div></div>' +
    '<script>' +
    'var KEY = ' + JSON.stringify(String(key)) + ';' +
    'function q(id){return document.getElementById(id)}' +
    'function msg(t,ok){var m=q("msg");m.textContent=t||"";m.className="msg "+(ok?"ok":"err")}' +
    'function load(){google.script.run.withSuccessHandler(render).withFailureHandler(function(e){msg(e.message,false)}).adminStatus(KEY)}' +
    'function render(s){' +
    'q("cApps").textContent=s.active+(s.applications!==s.active?" / "+s.applications:"");' +
    'q("cPairs").textContent=s.pairs;q("cSent").textContent=s.sent;q("cNoChat").textContent=s.noChat;' +
    'q("cDead").textContent=s.deadline+(s.closed?" · закрыт":"");' +
    'var host=q("pairs");host.innerHTML="";' +
    'if(!s.list.length){var d=document.createElement("div");d.className="empty";' +
    'd.textContent="Пар пока нет. Нажми «Провести жеребьёвку».";host.appendChild(d);return}' +
    'var t=document.createElement("table");' +
    'var thead=document.createElement("thead");' +
    'var hr=document.createElement("tr");' +
    '["Даритель","Получатель","Отправлено"].forEach(function(x){var th=document.createElement("th");th.textContent=x;hr.appendChild(th)});' +
    'thead.appendChild(hr);t.appendChild(thead);' +
    'var tb=document.createElement("tbody");' +
    's.list.forEach(function(p){var tr=document.createElement("tr");' +
    '[p.santa,p.receiver].forEach(function(x){var td=document.createElement("td");td.textContent=x;tr.appendChild(td)});' +
    'var td=document.createElement("td");td.className=p.sent?"yes":"no";td.textContent=p.sent?"да":"нет";tr.appendChild(td);' +
    'tb.appendChild(tr)});' +
    't.appendChild(tb);host.appendChild(t)}' +
    'q("btnDraw").onclick=function(){' +
    'if(!confirm("Провести жеребьёвку?"))return;' +
    'q("btnDraw").disabled=true;msg("Перемешиваю…",true);' +
    'google.script.run.withSuccessHandler(function(r){q("btnDraw").disabled=false;msg(r.message,true);load()})' +
    '.withFailureHandler(function(e){q("btnDraw").disabled=false;msg(e.message,false)})' +
    '.adminDraw(KEY,q("force").checked)};' +
    'q("btnSend").onclick=function(){' +
    'if(!confirm("Разослать пары всем, кто нажал Start?"))return;' +
    'q("btnSend").disabled=true;msg("Отправляю…",true);' +
    'google.script.run.withSuccessHandler(function(r){q("btnSend").disabled=false;msg(r.message,true);load()})' +
    '.withFailureHandler(function(e){q("btnSend").disabled=false;msg(e.message,false)})' +
    '.adminSend(KEY)};' +
    'load();' +
    '</script></body></html>';

  return HtmlService.createHtmlOutput(html)
    .setTitle('Админка · Тайный Санта')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/* ==================== ЧТЕНИЕ ЛИСТОВ ==================== */

function readApps_() {
  var sh = sheet_(SHEET_APPS);
  var values = sh.getDataRange().getValues();
  var out = [];

  for (var r = 1; r < values.length; r++) {
    var row = values[r];
    if (!row[A.TOKEN] && !row[A.NAME]) continue;
    out.push({
      row: r + 1,
      id: row[A.ID],
      token: String(row[A.TOKEN] || ''),
      date: row[A.DATE],
      name: String(row[A.NAME] || ''),
      telegram: String(row[A.TG] || ''),
      chatId: row[A.CHAT] ? String(row[A.CHAT]) : '',
      about: String(row[A.ABOUT] || ''),
      wish: String(row[A.WISH] || ''),
      noGift: String(row[A.NOGIFT] || ''),
      status: String(row[A.STATUS] || STATUS_OK)
    });
  }
  return out;
}

function readPairs_() {
  var sh = sheet_(SHEET_PAIRS);
  var values = sh.getDataRange().getValues();
  var out = [];

  for (var r = 1; r < values.length; r++) {
    var row = values[r];
    if (!row[P.SANTA_TOKEN]) continue;
    out.push({
      row: r + 1,
      santaToken: String(row[P.SANTA_TOKEN] || ''),
      santaName: String(row[P.SANTA_NAME] || ''),
      santaTg: String(row[P.SANTA_TG] || ''),
      receiverToken: String(row[P.RECEIVER_TOKEN] || ''),
      receiverName: String(row[P.RECEIVER_NAME] || ''),
      sent: row[P.SENT],
      sentAt: row[P.SENT_AT]
    });
  }
  return out;
}

/* ==================== ПУБЛИЧНЫЕ ДАННЫЕ ==================== */

function getPair_(token) {
  var t = String(token || '').trim();
  if (!t) return { ok: false, notFound: true, error: 'В ссылке нет токена участника' };
  if (!/^[A-Za-z0-9_-]{4,64}$/.test(t)) return { ok: false, notFound: true, error: 'Токен не распознан' };

  var apps = readApps_();
  var me = null;
  for (var i = 0; i < apps.length; i++) {
    if (apps[i].token === t) { me = apps[i]; break; }
  }
  if (!me) return { ok: false, notFound: true, error: 'Заявка не найдена. Проверь ссылку.' };

  var pairs = readPairs_();
  var pair = null;
  for (var j = 0; j < pairs.length; j++) {
    if (pairs[j].santaToken === t) { pair = pairs[j]; break; }
  }
  if (!pair) {
    return { ok: false, notDrawn: true, error: 'Жеребьёвка ещё не прошла' };
  }

  var receiver = null;
  for (var k = 0; k < apps.length; k++) {
    if (apps[k].token === pair.receiverToken) { receiver = apps[k]; break; }
  }

  return {
    ok: true,
    pair: {
      name: receiver ? receiver.name : pair.receiverName,
      about: receiver ? receiver.about : '',
      wish: receiver ? receiver.wish : '',
      noGift: receiver ? receiver.noGift : '',
      telegram: receiver ? receiver.telegram : ''
    }
  };
}

function getStatus_() {
  var apps = readApps_();
  var pairs = readPairs_();
  return {
    ok: true,
    applications: apps.length,
    active: apps.filter(function (a) { return a.status !== STATUS_DENY; }).length,
    pairs: pairs.length,
    sent: pairs.filter(function (p) { return String(p.sent).toLowerCase() === 'да'; }).length,
    closed: isClosed_(),
    notStarted: isNotStarted_(),
    deadline: getProp_('DEADLINE')
  };
}

function publicConfig_() {
  return {
    ok: true,
    start: getProp_('START'),
    deadline: getProp_('DEADLINE'),
    budget: getProp_('BUDGET'),
    eventDate: getProp_('EVENT_DATE'),
    botUsername: getProp_('BOT_USERNAME'),
    closed: isClosed_(),
    notStarted: isNotStarted_()
  };
}

/* ==================== ОТЗЫВЫ И ФОТО ==================== */

/**
 * Публичная стена отзывов. Скрытые (Статус = «скрыт») не отдаются.
 * Фото лежат на Google Диске, в ответе — ссылки на превью.
 */
function listReviews_() {
  var sh = sheet_(SHEET_REVIEWS);
  if (sh.getLastRow() < 2) return { ok: true, reviews: [], total: 0 };

  var values = sh.getRange(2, 1, sh.getLastRow() - 1, REVIEWS_HEADERS.length).getValues();
  var out = [];

  for (var i = 0; i < values.length; i++) {
    var row = values[i];
    if (!row[R.ID] && !row[R.TEXT]) continue;
    if (String(row[R.STATUS] || '').trim().toLowerCase() === REVIEW_STATUS_HIDE) continue;

    var text = String(row[R.TEXT] || '').trim();
    if (!text && !row[R.PHOTOS]) continue;

    var photos = String(row[R.PHOTOS] || '')
      .split(/[\n,]+/)
      .map(function (s) { return String(s || '').trim(); })
      .filter(function (s) { return /^https?:\/\//i.test(s); });

    var rating = Math.round(num_(row[R.RATING], 5));
    if (rating < 1) rating = 1;
    if (rating > 5) rating = 5;

    out.push({
      id: String(row[R.ID] || ('r' + i)),
      date: reviewTs_(row[R.DATE]),
      name: String(row[R.NAME] || 'Участник').trim(),
      rating: rating,
      gift: String(row[R.GIFT] || '').trim(),
      text: text,
      photos: photos
    });
  }

  out.sort(function (a, b) { return b.date - a.date; });
  if (out.length > 400) out = out.slice(0, 400);
  return { ok: true, reviews: out, total: out.length };
}

function reviewTs_(v) {
  if (v instanceof Date) return v.getTime();
  var ts = Date.parse(String(v || ''));
  return isNaN(ts) ? 0 : ts;
}

/**
 * Принимает отзыв: имя, оценка 1–5, подарок (необязательно), текст,
 * до 4 фото в base64 (data:image/...). Фото сохраняются в папку на Диске.
 */
function addReview_(d) {
  /* ловушка для ботов: поле скрыто от людей */
  if (txt_(d.website, 50)) return { ok: true, dropped: true };

  var name = txt_(d.name, 40);
  var text = txt_(d.text, 700);
  var gift = txt_(d.gift, 60);
  var rating = Math.round(num_(d.rating, 5));
  if (rating < 1) rating = 1;
  if (rating > 5) rating = 5;

  if (name.length < 2) return { ok: false, error: 'Подпиши отзыв именем — хотя бы 2 символа.' };
  if (name.replace(/[^A-Za-zА-Яа-яЁё]/g, '').length < 2) {
    return { ok: false, error: 'В имени нужны хотя бы две буквы.' };
  }
  if (!text || text.length < 10) return { ok: false, error: 'Расскажи чуть подробнее — минимум 10 символов.' };
  if (d.consent !== true && d.consent !== 'true' && d.consent !== 'on') {
    return { ok: false, error: 'Нужно согласие на публикацию отзыва на сайте.' };
  }

  var incoming = [];
  if (Object.prototype.toString.call(d.photos) === '[object Array]') {
    incoming = d.photos.slice(0, REVIEW_MAX_PHOTOS);
  }

  var decoded = [];
  for (var i = 0; i < incoming.length; i++) {
    var raw = typeof incoming[i] === 'string' ? incoming[i] : (incoming[i] && incoming[i].data) || '';
    var m = String(raw).match(/^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/i);
    if (!m) continue;
    var mime = m[1].toLowerCase().replace('image/jpg', 'image/jpeg');
    var b64 = m[2].replace(/\s+/g, '');
    var bytes = Math.floor(b64.length * 3 / 4);
    if (bytes > REVIEW_MAX_PHOTO_BYTES) {
      return { ok: false, error: 'Одно из фото слишком большое (больше 3 МБ).' };
    }
    decoded.push({ mime: mime, b64: b64 });
  }

  /* сначала сохраняем фото, потом пишем строку в таблицу */
  var urls = [];
  if (decoded.length) {
    var folder = reviewsFolder_();
    for (var j = 0; j < decoded.length; j++) {
      try {
        urls.push(uploadReviewPhoto_(folder, decoded[j], j));
      } catch (err) {
        log_('REVIEW_PHOTO', message_(err));
      }
    }
  }

  var lock = LockService.getScriptLock();
  if (!lock.tryLock(25000)) return { ok: false, error: 'Сейчас много отзывов — попробуй ещё раз через минуту.' };
  try {
    var row = [];
    row[R.ID] = Utilities.getUuid();
    row[R.DATE] = new Date();
    row[R.NAME] = name;
    row[R.RATING] = rating;
    row[R.GIFT] = gift;
    row[R.TEXT] = text;
    row[R.PHOTOS] = urls.join('\n');
    row[R.STATUS] = REVIEW_STATUS_OK;

    sheet_(SHEET_REVIEWS).appendRow(row);
    log_('REVIEW', name + ' · ' + rating + '★ · фото: ' + urls.length);

    var out = {
      id: row[R.ID],
      date: row[R.DATE].getTime(),
      name: name,
      rating: rating,
      gift: gift,
      text: text,
      photos: urls
    };
    return { ok: true, review: out };
  } finally {
    lock.releaseLock();
  }
}

function reviewsFolder_() {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty('REVIEWS_FOLDER_ID');
  if (id) {
    try { return DriveApp.getFolderById(id); } catch (e) { /* папку удалили — создадим заново */ }
  }
  var name = getProp_('REVIEWS_FOLDER') || 'АгроЧудо · Фото отзывов';
  var it = DriveApp.getFoldersByName(name);
  var folder = it.hasNext() ? it.next() : DriveApp.createFolder(name);
  try {
    folder.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  } catch (err) {
    log_('REVIEW_FOLDER', message_(err));
  }
  props.setProperty('REVIEWS_FOLDER_ID', folder.getId());
  return folder;
}

function uploadReviewPhoto_(folder, photo, index) {
  var ext = photo.mime === 'image/png' ? 'png' : (photo.mime === 'image/webp' ? 'webp' : 'jpg');
  var stamp = Utilities.formatDate(new Date(), 'GMT', 'yyyyMMdd-HHmmss');
  var fileName = 'review-' + stamp + '-' + (index + 1) + '-' + Math.floor(Math.random() * 1e6) + '.' + ext;
  var blob = Utilities.newBlob(Utilities.base64Decode(photo.b64), photo.mime, fileName);
  var file = folder.createFile(blob);
  try {
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  } catch (err) {
    log_('REVIEW_SHARE', message_(err));
  }
  return 'https://drive.google.com/thumbnail?id=' + file.getId() + '&sz=w1600';
}

/**
 * Резервный канал для фото: отдаёт картинку в base64 через сам Apps Script.
 * Нужен, если Google Диск недоступен напрямую (например, замедлен или заблокирован).
 * Отдаём только файлы из папки отзывов.
 */
function getReviewPhoto_(fileId) {
  var id = String(fileId || '').trim();
  if (!/^[A-Za-z0-9_-]{10,}$/.test(id)) return { ok: false, error: 'Некорректный id фото' };

  var folderId = PropertiesService.getScriptProperties().getProperty('REVIEWS_FOLDER_ID');
  if (!folderId) return { ok: false, error: 'Папка отзывов ещё не создана' };

  var file;
  try { file = DriveApp.getFileById(id); } catch (e) { return { ok: false, error: 'Фото не найдено' }; }

  var allowed = false;
  var parents = file.getParents();
  while (parents.hasNext()) {
    if (parents.next().getId() === folderId) { allowed = true; break; }
  }
  if (!allowed) return { ok: false, error: 'Фото не найдено' };

  var blob = file.getBlob();
  return {
    ok: true,
    mime: blob.getContentType() || 'image/jpeg',
    base64: Utilities.base64Encode(blob.getBytes())
  };
}

/* ==================== СЛУЖЕБНОЕ ==================== */

function getProp_(key) {
  var v = PropertiesService.getScriptProperties().getProperty(key);
  if (v !== null && v !== '') return v;
  return DEFAULTS[key] !== undefined ? DEFAULTS[key] : '';
}

function sheet_(name) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error('Нет активной таблицы.');
  var sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    var headers = name === SHEET_APPS ? APPS_HEADERS
      : (name === SHEET_PAIRS ? PAIRS_HEADERS
      : (name === SHEET_REVIEWS ? REVIEWS_HEADERS : ['Когда', 'Тип', 'Сообщение']));
    sh.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  return sh;
}

function log_(type, message) {
  try {
    var sh = sheet_(SHEET_LOG);
    sh.appendRow([new Date(), type, String(message || '').slice(0, 500)]);
    if (sh.getLastRow() > 1200) {
      sh.deleteRows(2, sh.getLastRow() - 1000);
    }
  } catch (e) {
    /* лог не должен ломать основную логику */
  }
}

function isClosed_() {
  var deadline = Date.parse(getProp_('DEADLINE'));
  if (isNaN(deadline)) return false;
  return Date.now() >= deadline;
}

function isNotStarted_() {
  var start = Date.parse(getProp_('START'));
  if (isNaN(start)) return false;
  return Date.now() < start;
}

function json_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function txt_(v, max) {
  var s = String(v == null ? '' : v)
    .replace(/\r\n/g, '\n')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
  return max ? s.slice(0, max) : s;
}

function normTg_(v) {
  var s = String(v || '').trim();
  s = s.replace(/^https?:\/\//i, '').replace(/^www\./i, '');
  s = s.replace(/^telegram\.me\//i, '').replace(/^t\.me\//i, '');
  s = s.replace(/^@/, '').replace(/\/+$/, '');
  return s ? '@' + s : '';
}

/**
 * Токен участника. Клиент присылает свой (нужен для резервной отправки
 * без чтения ответа) — используем его, если он валиден и не занят.
 */
function clientToken_(candidate, apps) {
  var t = String(candidate || '').trim();
  if (/^[A-Za-z0-9_-]{6,40}$/.test(t)) {
    for (var i = 0; i < apps.length; i++) {
      if (apps[i].token === t) return uniqueToken_(apps);
    }
    return t;
  }
  return uniqueToken_(apps);
}

function uniqueToken_(apps) {
  var used = {};
  apps.forEach(function (a) { used[a.token] = true; });
  for (var i = 0; i < 20; i++) {
    var t = Utilities.getUuid().replace(/-/g, '').slice(0, 10);
    if (!used[t]) return t;
  }
  throw new Error('Не удалось создать уникальный токен');
}

function botLink_(token) {
  return 'https://t.me/' + getProp_('BOT_USERNAME') + '?start=' + encodeURIComponent(token);
}

function firstName_(name) {
  var parts = String(name || '').trim().split(/\s+/);
  return parts.length > 1 ? parts[1] : (parts[0] || 'друг');
}

function esc_(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function num_(v, def) {
  var n = parseInt(v, 10);
  return isNaN(n) ? def : n;
}

function range_(n) {
  var out = [];
  for (var i = 0; i < n; i++) out.push(i);
  return out;
}

function shuffle_(arr) {
  for (var i = arr.length - 1; i > 0; i--) {
    var j = Math.floor(Math.random() * (i + 1));
    var tmp = arr[i]; arr[i] = arr[j]; arr[j] = tmp;
  }
  return arr;
}

function message_(err) {
  return String((err && err.message) || err || 'Неизвестная ошибка');
}
