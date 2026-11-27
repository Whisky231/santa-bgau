/* ============================================================
   Тайный Санта · личная страница участника
   ============================================================ */
(function () {
  'use strict';

  var CFG = Object.assign({
    API_URL: '',
    EVENT_DATE: '28 декабря 2026',
    BUDGET: 'до 1000 ₽'
  }, window.SANTA_CONFIG || {});

  var DEMO = !CFG.API_URL;
  var DEMO_KEY = 'santa.demo.apps.v1';
  var area = document.getElementById('pairArea');

  /* ---------------- утилиты ---------------- */
  function el(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    return node;
  }

  function getToken() {
    var params = new URLSearchParams(window.location.search);
    var t = params.get('t') || params.get('token');
    if (!t && window.location.hash) {
      var m = window.location.hash.match(/[#&]?t(?:oken)?=([A-Za-z0-9_-]+)/);
      if (m) t = m[1];
    }
    return (t || '').trim();
  }

  /* ---------------- демо-данные ---------------- */
  function readDemo() {
    try {
      var raw = localStorage.getItem(DEMO_KEY);
      var arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr : [];
    } catch (e) { return []; }
  }

  function demoPair(token) {
    var apps = readDemo();
    if (!apps.length) {
      return { ok: false, error: 'В этом браузере ещё нет ни одной заявки. Заполни форму на главной — и демо-пара появится.', notFound: true };
    }
    var idx = -1;
    for (var i = 0; i < apps.length; i++) {
      if (apps[i].token === token) { idx = i; break; }
    }
    if (idx === -1) {
      return { ok: false, error: 'Такой заявки не нашлось. Проверь ссылку или заполни форму заново.', notFound: true };
    }
    if (apps.length < 2) {
      return { ok: false, error: 'Жеребьёвка ещё не прошла: нужен хотя бы второй участник.', notDrawn: true };
    }
    var receiver = apps[(idx + 1) % apps.length];
    return {
      ok: true,
      pair: {
        name: receiver.fullname,
        about: receiver.about,
        wish: receiver.wish,
        noGift: receiver.noGift,
        telegram: receiver.telegram
      }
    };
  }

  /* ---------------- API ---------------- */
  function apiPair(token) {
    var ctrl = new AbortController();
    var timer = setTimeout(function () { ctrl.abort(); }, 20000);
    return fetch(CFG.API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action: 'pair', token: token }),
      redirect: 'follow',
      signal: ctrl.signal
    }).then(function (res) {
      clearTimeout(timer);
      if (!res.ok) throw new Error('Сервер ответил ' + res.status);
      return res.text();
    }).then(function (text) {
      try { return JSON.parse(text); }
      catch (e) { throw new Error('Сервер вернул неожиданный ответ'); }
    });
  }

  /* Резервный канал: JSONP через <script>. Работает даже без CORS. */
  function jsonpPair(token) {
    return new Promise(function (resolve, reject) {
      var cb = 'santaCb' + Date.now().toString(36) + Math.floor(Math.random() * 1e6).toString(36);
      var script = document.createElement('script');
      var done = false;

      var timer = setTimeout(function () {
        finish(new Error('Сервер долго не отвечает'));
      }, 15000);

      function finish(err, data) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        try { delete window[cb]; } catch (e) { window[cb] = undefined; }
        if (script.parentNode) script.parentNode.removeChild(script);
        err ? reject(err) : resolve(data);
      }

      window[cb] = function (data) { finish(null, data); };
      script.onerror = function () { finish(new Error('Не удалось связаться с сервером')); };
      script.src = CFG.API_URL +
        (CFG.API_URL.indexOf('?') === -1 ? '?' : '&') +
        'action=pair&token=' + encodeURIComponent(token) +
        '&callback=' + encodeURIComponent(cb);
      document.head.appendChild(script);
    });
  }

  /* ---------------- рендер ---------------- */
  function render(node) {
    area.innerHTML = '';
    area.appendChild(node);
  }

  function renderState(icon, title, text, action) {
    var box = el('div', 'state');
    box.appendChild(el('div', 'state-ico', icon));
    box.appendChild(el('h2', null, title));
    if (text) box.appendChild(el('p', null, text));
    if (action) box.appendChild(action);
    render(box);
  }

  function actionLink(href, label, cls) {
    var a = el('a', 'btn ' + (cls || 'btn--primary'), label);
    a.href = href;
    return a;
  }

  function renderPair(pair) {
    var card = el('div', 'pair-card');
    card.appendChild(el('div', 'pair-label', 'Твой подопечный'));

    var name = el('h1', 'pair-name', pair.name || 'Без имени');
    card.appendChild(name);

    var chips = el('div', 'pair-chips');
    chips.appendChild(el('span', 'chip chip--gold', 'Бюджет ' + CFG.BUDGET));
    chips.appendChild(el('span', 'chip', CFG.EVENT_DATE));
    card.appendChild(chips);

    var blocks = el('div', 'pair-blocks');

    function block(title, value, emptyText) {
      var wrap = el('div', 'pair-block');
      wrap.appendChild(el('h5', null, title));
      var p = el('p', value ? null : 'is-empty', value || emptyText);
      wrap.appendChild(p);
      blocks.appendChild(wrap);
    }

    block('О себе', pair.about, 'Скрыл подробности — придётся знакомиться лично.');
    block('Что хочет получить', pair.wish, 'Пожеланий нет. Доверься интуиции.');
    block('Чего точно не дарить', pair.noGift, 'Ограничений нет — можно всё в рамках бюджета.');

    card.appendChild(blocks);

    var actions = el('div', 'pair-actions');
    if (pair.telegram) {
      var tgName = String(pair.telegram).replace(/^@/, '');
      var tg = el('a', 'btn btn--tg', 'Написать в Telegram');
      tg.href = 'https://t.me/' + encodeURIComponent(tgName);
      tg.target = '_blank';
      tg.rel = 'noopener';
      actions.appendChild(tg);
    } else {
      actions.appendChild(el('div', 'pair-block', 'Telegram не указан — ищи по фамилии в чате волонтёров.'));
    }
    var home = el('a', 'btn btn--ghost', 'На главную');
    home.href = 'index.html';
    actions.appendChild(home);
    card.appendChild(actions);

    var warn = el('div', 'pair-warn');
    warn.innerHTML = '<span aria-hidden="true">🤫</span><span><b>Секрет.</b> Эту страницу видишь только ты. ' +
      'Не пересылай ссылку и не публикуй скриншот: интрига — половина подарка.</span>';
    card.appendChild(warn);

    var foot = el('div', 'pair-foot');
    foot.textContent = 'Подари что-то в рамках бюджета и не забудь про ' + CFG.EVENT_DATE + ' 🎄';
    card.appendChild(foot);

    render(card);
  }

  /* ---------------- запуск ---------------- */
  function start() {
    var token = getToken();

    if (!token) {
      renderState(
        '🔑',
        'Ссылка неполная',
        'В адресе нет токена участника. Открой личную ссылку, которую показали после заявки, или заполни форму заново.',
        actionLink('index.html#form', 'К форме заявки')
      );
      return;
    }

    if (!/^[A-Za-z0-9_-]{4,64}$/.test(token)) {
      renderState(
        '🔗',
        'Токен не распознан',
        'Похоже, ссылка скопировалась частично. Попробуй открыть её ещё раз целиком.',
        actionLink('index.html', 'На главную')
      );
      return;
    }

    var request = DEMO
      ? Promise.resolve(demoPair(token))
      : apiPair(token).catch(function () { return jsonpPair(token); });

    request.then(function (res) {
      if (res && res.ok && res.pair) {
        renderPair(res.pair);
        return;
      }
      if (res && res.notDrawn) {
        renderState(
          '🎲',
          'Жеребьёвка ещё не прошла',
          res.error || 'Пары появятся сразу после жеребьёвки. Загляни сюда позже — ссылка останется рабочей.',
          actionLink('index.html', 'На главную')
        );
        return;
      }
      if (res && res.notFound) {
        renderState('🤔', 'Заявка не найдена', res.error || 'Проверь ссылку.', actionLink('index.html#form', 'К форме заявки'));
        return;
      }
      renderState(
        '⚠️',
        'Не получилось загрузить',
        (res && res.error) || 'Обнови страницу через минуту. Если не поможет — напиши организатору.',
        actionLink('index.html', 'На главную')
      );
    }).catch(function (err) {
      var msg = err && err.name === 'AbortError'
        ? 'Сервер долго не отвечает.'
        : (err && err.message) || 'Проверь интернет и обнови страницу.';
      renderState('⚠️', 'Нет связи', msg, actionLink('index.html', 'На главную'));
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
})();
