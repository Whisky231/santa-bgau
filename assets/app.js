/* ============================================================
   Тайный Санта · логика формы
   ============================================================ */
(function () {
  'use strict';

  var CFG = Object.assign({
    API_URL: '',
    BOT_USERNAME: 'bgau_santa',
    START: '2026-12-14T00:00:00+03:00',
    DEADLINE: '2026-12-25T23:59:59+03:00',
    EVENT_DATE: '28 декабря 2026',
    EVENT_PLACE: 'актовый зал, корпус № 1',
    BUDGET: 'до 1000 ₽',
    ORG_CONTACT: 'vk.ru/valeria.korzunowa',
    SUPPORT_CONTACT: 'vk.ru/wengardium',
    MIN_PARTICIPANTS: 3
  }, window.SANTA_CONFIG || {});

  var DEMO = !CFG.API_URL;
  var DEMO_KEY = 'santa.demo.apps.v1';

  var startAt = 0;
  var deadline = 0;
  var isClosed = false;
  var notStarted = false;
  var countdownTimer = null;
  var defaultNote = '';

  function computeWindow() {
    startAt = new Date(CFG.START).getTime();
    deadline = new Date(CFG.DEADLINE).getTime();
    isClosed = isNaN(deadline) ? false : Date.now() >= deadline;
    notStarted = !DEMO && !isNaN(startAt) && Date.now() < startAt;
  }
  computeWindow();

  /* ---------------- утилиты ---------------- */
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  function normalizeTg(raw) {
    var v = String(raw || '').trim();
    v = v.replace(/^https?:\/\//i, '').replace(/^www\./i, '');
    v = v.replace(/^telegram\.me\//i, '').replace(/^t\.me\//i, '');
    v = v.replace(/^@/, '');
    v = v.replace(/\/+$/, '');
    return v ? '@' + v : '';
  }

  function tgUsernameOk(tg) {
    return /^@[A-Za-z][A-Za-z0-9_]{3,31}$/.test(tg);
  }

  function firstWord(s) {
    var parts = String(s || '').trim().split(/\s+/);
    return parts.length > 1 ? parts[1] : parts[0] || '';
  }

  function fmtDate(iso) {
    var d = new Date(iso);
    if (isNaN(d)) return '';
    try {
      return d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });
    } catch (e) {
      return '';
    }
  }

  function fmtDay(ts) {
    var d = new Date(ts);
    if (isNaN(d)) return '';
    try {
      return d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });
    } catch (e) {
      return '';
    }
  }

  function fmtTime(ts) {
    var d = new Date(ts);
    if (isNaN(d)) return '';
    try {
      return d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
    } catch (e) {
      return '';
    }
  }

  /* «14–25 декабря» или «28 декабря — 5 января» */
  function rangeText() {
    var a = new Date(startAt);
    var b = new Date(deadline);
    if (isNaN(a) || isNaN(b)) return '';
    if (a.getMonth() === b.getMonth() && a.getFullYear() === b.getFullYear()) {
      return a.getDate() + '–' + fmtDay(deadline);
    }
    return fmtDay(startAt) + ' — ' + fmtDay(deadline);
  }

  function toast(msg) {
    var el = $('#toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('is-visible');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { el.classList.remove('is-visible'); }, 2600);
  }

  /* ---------------- параллакс фона героя ---------------- */
  function initHeroParallax() {
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    var img = $('.hero-photo img');
    var hero = $('.hero');
    if (!img || !hero) return;

    var ticking = false;

    function update() {
      ticking = false;
      var y = window.scrollY || window.pageYOffset || 0;
      var h = hero.offsetHeight || 1;
      if (y > h + 260) return;
      var shift = Math.min(y * 0.16, h * 0.22);
      img.style.transform = 'translate3d(0,' + shift.toFixed(1) + 'px,0) scale(1.06)';
    }

    window.addEventListener('scroll', function () {
      if (ticking) return;
      ticking = true;
      window.requestAnimationFrame(update);
    }, { passive: true });

    update();
  }

  /* ---------------- конфиг в разметке ---------------- */
  function toHref(value) {
    var s = String(value || '').trim();
    if (!s) return '';
    if (/^https?:\/\//i.test(s)) return s;
    return 'https://' + s.replace(/^\/+/, '');
  }

  function applyConfigText() {
    var map = {
      budget: CFG.BUDGET,
      eventDate: CFG.EVENT_DATE,
      eventPlace: CFG.EVENT_PLACE,
      orgContact: CFG.ORG_CONTACT,
      supportContact: CFG.SUPPORT_CONTACT,
      startShort: fmtDay(startAt),
      deadlineShort: fmtDay(deadline) + (fmtTime(deadline) ? ', ' + fmtTime(deadline) : ''),
      rangeText: rangeText(),
      drawDate: fmtDay(deadline + 86400000)
    };

    $$('[data-cfg]').forEach(function (el) {
      var val = map[el.getAttribute('data-cfg')];
      if (!val) return;

      if (el.tagName === 'A') {
        el.setAttribute('href', toHref(val));
        el.textContent = String(val).replace(/^https?:\/\//i, '');
      } else {
        el.textContent = val;
      }
    });
  }

  /* ---------------- обратный отсчёт ---------------- */
  function pad(n) { return (n < 10 ? '0' : '') + n; }

  var CLOSED_MARKUP = '<div class="countdown-closed">Приём заявок закрыт — спасибо, что были с нами 🎄</div>';

  function initCountdown() {
    var root = $('#countdown');
    if (!root) return;

    if (countdownTimer) {
      clearInterval(countdownTimer);
      countdownTimer = null;
    }

    var label = $('#countdownLabel');
    var mode = notStarted ? 'soon' : 'open';

    /* сервер не отдал дат — оставляем то, что показали при инициализации */
    if (!startAt || !deadline) return;

    if (isClosed) {
      root.innerHTML = CLOSED_MARKUP;
      if (label) label.textContent = 'Заявки закрыты ' + fmtDate(CFG.DEADLINE);
      lockForm('closed', true);
      return;
    }

    if (label) {
      label.textContent = mode === 'soon'
        ? 'До старта приёма заявок · ' + fmtDate(CFG.START)
        : 'До конца приёма заявок · ' + fmtDate(CFG.DEADLINE);
    }

    if (mode === 'soon') lockForm('soon', true);
    else unlockForm(true);

    var cells = {
      d: $('[data-unit="d"]', root),
      h: $('[data-unit="h"]', root),
      m: $('[data-unit="m"]', root),
      s: $('[data-unit="s"]', root)
    };

    function tick() {
      var now = Date.now();

      /* Наступил старт — перезагружаем страницу, чтобы форма ожила */
      if (mode === 'soon' && now >= startAt) {
        window.location.reload();
        return;
      }

      var target = mode === 'soon' ? startAt : deadline;
      var left = target - now;

      if (left <= 0) {
        isClosed = true;
        root.innerHTML = CLOSED_MARKUP;
        if (label) label.textContent = 'Заявки закрыты ' + fmtDate(CFG.DEADLINE);
        lockForm('closed');
        return;
      }

      var sec = Math.floor(left / 1000);
      if (cells.d) cells.d.textContent = Math.floor(sec / 86400);
      if (cells.h) cells.h.textContent = pad(Math.floor((sec % 86400) / 3600));
      if (cells.m) cells.m.textContent = pad(Math.floor((sec % 3600) / 60));
      if (cells.s) cells.s.textContent = pad(sec % 60);
    }

    tick();
    countdownTimer = setInterval(tick, 1000);
  }

  function unlockForm(forced) {
    var form = $('#santaForm');
    if (!form) return;
    if (!forced && isClosed) return;
    $$('input, textarea, button', form).forEach(function (el) {
      el.disabled = false;
    });
    var note = $('#formNote');
    if (note) {
      note.textContent = defaultNote;
      note.classList.remove('is-error');
    }
    document.documentElement.classList.remove('is-closed');
  }

  function lockForm(reason, silent) {
    var form = $('#santaForm');
    if (!form) return;
    $$('input, textarea, button', form).forEach(function (el) {
      el.disabled = true;
    });

    var note = $('#formNote');
    if (note) {
      note.textContent = reason === 'soon'
        ? 'Приём заявок откроется ' + fmtDate(CFG.START) + '. Загляни тогда — форма станет доступной.'
        : 'Приём заявок закрыт ' + fmtDate(CFG.DEADLINE) + '. Если очень хочется участвовать — напиши организатору ' + CFG.ORG_CONTACT + '.';
      note.classList.remove('is-error');
    }

    if (!silent) {
      var badge = $('#modeBadge');
      if (badge) {
        badge.textContent = reason === 'soon'
          ? 'Приём заявок с ' + fmtDate(CFG.START)
          : 'Приём заявок закрыт';
      }
    }

    document.documentElement.classList.add('is-closed');
  }

  /* ---------------- демо-режим ---------------- */
  function readDemo() {
    try {
      var raw = localStorage.getItem(DEMO_KEY);
      var arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr : [];
    } catch (e) { return []; }
  }

  function writeDemo(arr) {
    try { localStorage.setItem(DEMO_KEY, JSON.stringify(arr)); } catch (e) { /* приватный режим */ }
  }

  function seedDemo() {
    var url = new URL(window.location.href);
    if (url.searchParams.get('demo') !== '1') return;
    if (readDemo().length) return;
    var seeded = [
      { token: 'demo0001', fullname: 'Мария Соколова', telegram: '@maria_sokol', about: 'Учусь на агронома, обожаю кофе, собак и всё, что растёт. Летом работаю в теплице.', wish: 'Кружка, книга про растения, плед, гирлянда', noGift: 'Сладости — держу сахар под контролем' },
      { token: 'demo0002', fullname: 'Пётр Кузнецов', telegram: '@petr_kuz', about: 'Собираю настолки и играю на гитаре. Могу научить трем аккордам.', wish: 'Настолка, струны, термокружка', noGift: 'Не дарить носки' },
      { token: 'demo0003', fullname: 'Анна Лебедева', telegram: '@anya_leb', about: 'Волонтёрю в приюте для животных. Люблю всё пушистое и мятный чай.', wish: 'Плед, свечи, блокнот, какао', noGift: '' },
      { token: 'demo0004', fullname: 'Илья Морозов', telegram: '@ilya_moroz', about: 'Пишу тексты, фотографирую, постоянно мёрзну.', wish: 'Шарф, перчатки, термос, плёнка для камеры', noGift: 'Никакой парфюмерии' }
    ];
    seeded.forEach(function (s) {
      s.createdAt = new Date().toISOString();
    });
    writeDemo(seeded);
  }

  function demoSubmit(data) {
    var apps = readDemo();
    var tg = normalizeTg(data.telegram);
    var nameKey = data.fullname.toLowerCase().replace(/\s+/g, ' ');
    var dup = apps.filter(function (a) {
      return a.token === data.token ||
        a.telegram === tg ||
        String(a.fullname).toLowerCase().replace(/\s+/g, ' ') === nameKey;
    })[0];
    if (dup) return { ok: true, duplicate: true, token: dup.token };

    var token = data.token || ('demo' + Math.random().toString(36).slice(2, 8));
    apps.push({
      token: token,
      fullname: data.fullname,
      telegram: tg,
      about: data.about,
      wish: data.wish,
      noGift: data.noGift || '',
      createdAt: new Date().toISOString()
    });
    writeDemo(apps);
    return { ok: true, token: token, name: data.fullname };
  }

  /* ---------------- API ---------------- */
  function api(payload) {
    var ctrl = new AbortController();
    var timer = setTimeout(function () { ctrl.abort(); }, 25000);

    function apiNoCors() {
      /* Резерв: Apps Script иногда отдаёт ответ без CORS-заголовков.
         Тогда отправляем «вслепую» — заявка всё равно сохранится,
         а ссылку собираем по токену, который сгенерировали сами. */
      return fetch(CFG.API_URL, {
        method: 'POST',
        mode: 'no-cors',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(payload),
        redirect: 'follow'
      }).then(function () {
        return { ok: true, token: payload.token, fallback: true };
      });
    }

    return fetch(CFG.API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload),
      redirect: 'follow',
      signal: ctrl.signal
    }).then(function (res) {
      clearTimeout(timer);
      if (!res.ok) {
        var httpErr = new Error('Сервер ответил ' + res.status);
        httpErr.server = true;
        throw httpErr;
      }
      return res.text();
    }).then(function (text) {
      try { return JSON.parse(text); }
      catch (e) {
        var parseErr = new Error('Сервер вернул неожиданный ответ');
        parseErr.server = true;
        throw parseErr;
      }
    }).catch(function (err) {
      clearTimeout(timer);
      if (err && (err.server || err.name === 'AbortError')) throw err;
      return apiNoCors(); // сеть/CORS — пробуем резервный канал
    });
  }

  function genToken() {
    var bytes = new Uint8Array(10);
    var c = window.crypto || window.msCrypto;
    if (c && c.getRandomValues) c.getRandomValues(bytes);
    else for (var i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
    return Array.prototype.map.call(bytes, function (b) {
      return ('0' + b.toString(16)).slice(-2);
    }).join('');
  }

  /* ---------------- валидация ---------------- */
  var FIELDS = ['fullname', 'telegram', 'about', 'wish', 'noGift', 'consent'];

  function validate(data) {
    var errors = {};

    var name = data.fullname.trim().replace(/\s+/g, ' ');
    if (!name) errors.fullname = 'Напиши фамилию и имя — без них не получится.';
    else if (name.length < 5) errors.fullname = 'Слишком коротко. Нужны и фамилия, и имя.';
    else if (/\d/.test(name)) errors.fullname = 'Цифры тут ни к чему — только фамилия и имя.';
    else if (name.split(' ').length < 2) errors.fullname = 'Укажи и фамилию, и имя: «Иванов Иван».';

    var tgRaw = data.telegram.trim();
    var tg = normalizeTg(tgRaw);
    if (!tgRaw) errors.telegram = 'Без Telegram бот не сможет прислать тебе пару.';
    else if (/[А-Яа-яЁё]/.test(tgRaw)) errors.telegram = 'Ник в Telegram — латиницей: «@ivan_petrov».';
    else if (/\s/.test(tgRaw.replace(/^https?:\/\/t\.me\//, ''))) errors.telegram = 'Похоже на опечатку — ник без пробелов.';
    else if (!tgUsernameOk(tg)) errors.telegram = 'Проверь ник: латиница, 4–32 символа, можно с «@»: @ivan_petrov.';

    var about = data.about.trim();
    if (!about) errors.about = 'Пара слов о себе — и Санте будет проще.';
    else if (about.length < 20) errors.about = 'Хотя бы 20 символов: чем больше, тем интереснее подарок.';

    var wish = data.wish.trim();
    if (!wish) errors.wish = 'Напиши, что обрадует, — иначе Санта будет гадать.';
    else if (wish.length < 10) errors.wish = 'Добавь конкретики: 2–5 идей.';

    if (!data.consent) errors.consent = 'Нужно согласие на обработку данных — без него не можем принять заявку.';

    return { errors: errors, tg: tg };
  }

  function setError(field, msg) {
    var el = $('[data-error-for="' + field + '"]');
    if (el) el.textContent = msg || '';

    var input = document.getElementById(field);
    var wrap = field === 'consent'
      ? $('#consentWrap')
      : (input && input.closest ? input.closest('.field') : null);

    if (wrap) wrap.classList.toggle('is-invalid', !!msg);
    if (input) input.setAttribute('aria-invalid', msg ? 'true' : 'false');
  }

  function clearErrors() {
    FIELDS.forEach(function (f) { setError(f, ''); });
    var note = $('#formNote');
    if (note) note.classList.remove('is-error');
  }

  function showErrors(errors) {
    var first = null;
    Object.keys(errors).forEach(function (f) {
      setError(f, errors[f]);
      if (!first) first = f;
    });
    var target = document.getElementById(first);
    if (target) {
      target.focus({ preventScroll: true });
      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    toast('Проверь выделенные поля');
  }

  /* ---------------- состояние кнопки ---------------- */
  function setLoading(loading) {
    var btn = $('#submitBtn');
    if (!btn) return;
    btn.disabled = loading;
    btn.classList.toggle('is-loading', loading);
    $('.btn-label', btn).textContent = loading ? 'Отправляем…' : 'Отправить заявку';
  }

  /* ---------------- успех ---------------- */
  function showSuccess(res, data) {
    var form = $('#santaForm');
    var success = $('#success');
    if (!form || !success) return;

    form.hidden = true;
    success.hidden = false;

    var token = res.token || '';
    var name = firstWord(data.fullname);
    var title = $('#successTitle');
    if (title) {
      title.textContent = res.duplicate
        ? 'Ты уже в игре!'
        : (name ? 'Ты в игре, ' + name + '!' : 'Ты в игре!');
    }

    var pairUrl = new URL('pair.html?t=' + encodeURIComponent(token), window.location.href).href;
    var linkEl = $('#myLink');
    if (linkEl) linkEl.textContent = pairUrl;

    var botLink = $('#botLink');
    if (botLink) {
      botLink.href = 'https://t.me/' + CFG.BOT_USERNAME + '?start=' + encodeURIComponent(token);
      botLink.textContent = 'Открыть @' + CFG.BOT_USERNAME + ' и нажать Start';
    }

    var copyBtn = $('#copyLink');
    if (copyBtn) {
      copyBtn.onclick = function () {
        copyText(pairUrl).then(function () {
          toast('Ссылка скопирована');
        }).catch(function () {
          toast('Не удалось скопировать — выдели ссылку вручную');
        });
      };
    }

    success.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text);
    }
    return new Promise(function (resolve, reject) {
      try {
        var ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.cssText = 'position:fixed;top:-9999px;opacity:0';
        document.body.appendChild(ta);
        ta.select();
        var ok = document.execCommand('copy');
        document.body.removeChild(ta);
        ok ? resolve() : reject(new Error('copy failed'));
      } catch (e) { reject(e); }
    });
  }

  /* ---------------- отправка ---------------- */
  function onSubmit(e) {
    e.preventDefault();
    if (isClosed) { toast('Приём заявок закрыт'); return; }

    clearErrors();

    var form = e.currentTarget;
    var data = {
      fullname: $('#fullname').value,
      telegram: $('#telegram').value,
      about: $('#about').value,
      wish: $('#wish').value,
      noGift: $('#noGift').value,
      consent: $('#consent').checked,
      website: $('#website').value
    };

    var v = validate(data);
    if (Object.keys(v.errors).length) { showErrors(v.errors); return; }

    data.telegram = v.tg;
    setLoading(true);

    var payload = {
      action: 'submit',
      token: genToken(),
      fullname: data.fullname.trim().replace(/\s+/g, ' '),
      telegram: v.tg,
      about: data.about.trim(),
      wish: data.wish.trim(),
      noGift: data.noGift.trim(),
      consent: true,
      website: data.website
    };

    var request = DEMO
      ? Promise.resolve(demoSubmit(payload))
      : api(payload);

    request.then(function (res) {
      if (!res || res.ok !== true) {
        throw new Error((res && res.error) || 'Не удалось отправить заявку');
      }
      showSuccess(res, data);
      if (res.duplicate) toast('Заявка уже была — открыли твою ссылку');
    }).catch(function (err) {
      var msg = err && err.name === 'AbortError'
        ? 'Сервер долго не отвечает. Проверь интернет и попробуй ещё раз.'
        : (err && err.message) || 'Что-то пошло не так. Попробуй ещё раз.';
      var note = $('#formNote');
      if (note) {
        note.textContent = msg + ' Если не получится — напиши организатору ' + CFG.ORG_CONTACT + '.';
        note.classList.add('is-error');
      }
      toast(msg);
    }).finally(function () {
      setLoading(false);
    });
  }

  /* ---------------- мелочи ---------------- */
  function initCounters() {
    $$('[data-counter-for]').forEach(function (el) {
      var id = el.getAttribute('data-counter-for');
      var input = document.getElementById(id);
      if (!input) return;
      var max = input.getAttribute('maxlength') || 300;
      var update = function () {
        el.textContent = input.value.length + ' / ' + max;
        el.style.color = input.value.length >= max * 0.95 ? '#ffb547' : '';
      };
      input.addEventListener('input', update);
      update();
    });
  }

  function initLiveValidation() {
    FIELDS.forEach(function (f) {
      var input = document.getElementById(f);
      if (!input) return;
      input.addEventListener('input', function () {
        setError(f, '');
        var note = $('#formNote');
        if (note) note.classList.remove('is-error');
      });
      input.addEventListener('blur', function () {
        if (!input.value || f === 'consent') return;
        var data = {
          fullname: $('#fullname').value,
          telegram: $('#telegram').value,
          about: $('#about').value,
          wish: $('#wish').value,
          noGift: $('#noGift').value,
          consent: $('#consent').checked
        };
        var errors = validate(data).errors;
        if (errors[f]) setError(f, errors[f]);
      });
    });
  }

  function initNav() {
    var nav = $('#nav');
    if (!nav) return;
    var onScroll = function () {
      nav.classList.toggle('is-stuck', window.scrollY > 12);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
  }

  function badgeText() {
    if (isClosed) return 'Приём заявок закрыт';
    if (notStarted) return 'Приём заявок с ' + fmtDate(CFG.START);
    if (DEMO) return 'Демо-режим: заявки сохраняются только в этом браузере';
    return 'Заявки принимаются · до ' + fmtDate(CFG.DEADLINE);
  }

  function initModeBadge() {
    var badge = $('#modeBadge');
    if (badge) badge.textContent = badgeText();
  }

  /* ---------------- настройки с сервера ----------------
     Даты и бюджет хранятся в свойствах скрипта. Сайт забирает их
     при загрузке, поэтому менять даты нужно только в Apps Script. */

  function loadServerConfig() {
    if (!CFG.API_URL) return Promise.resolve(null);

    var url = CFG.API_URL +
      (CFG.API_URL.indexOf('?') === -1 ? '?' : '&') +
      'action=config&_=' + Date.now();

    return fetch(url, { cache: 'no-store' })
      .then(function (res) { return res.ok ? res.text() : ''; })
      .then(function (text) {
        if (!text) return null;
        try { return JSON.parse(text); } catch (e) { return null; }
      })
      .catch(function () { return null; });
  }

  function applyServerConfig(data) {
    if (!data || data.ok !== true) return;

    if (data.start) CFG.START = data.start;
    if (data.deadline) CFG.DEADLINE = data.deadline;
    if (data.budget) CFG.BUDGET = data.budget;
    if (data.eventDate) CFG.EVENT_DATE = data.eventDate;

    computeWindow();
    if (data.notStarted === true) notStarted = true;
    if (data.closed === true) isClosed = true;

    applyConfigText();
    initCountdown();
    initModeBadge();
  }

  /* ---------------- старт ---------------- */
  function init() {
    var noteEl = $('#formNote');
    defaultNote = noteEl ? noteEl.textContent.trim() : '';

    applyConfigText();
    initHeroParallax();
    initCountdown();
    initCounters();
    initLiveValidation();
    initNav();
    initModeBadge();
    seedDemo();

    var form = $('#santaForm');
    if (form) form.addEventListener('submit', onSubmit);

    /* подтягиваем даты и бюджет из свойств скрипта; ждём ответ, чтобы не мигало «ждём старта» */
    loadServerConfig()
      .then(applyServerConfig)
      .then(function () {
        if (window.__santaReady !== true) {
          window.__santaReady = true;
          document.documentElement.setAttribute('data-ready', '1');
        }
      });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
