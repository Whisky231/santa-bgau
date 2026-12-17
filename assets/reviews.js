/* ============================================================
   «АгроЧудо» · Отзывы участников: форма, стена, фото, лайтбокс
   ============================================================ */
(function () {
  'use strict';

  var CFG = Object.assign({
    API_URL: '',
    ORG_CONTACT: 'vk.ru/valeria.korzunowa',
    SUPPORT_CONTACT: 'vk.ru/wengardium'
  }, window.SANTA_CONFIG || {});

  var DEMO_KEY = 'santa.demo.reviews.v1';
  var DEMO = !CFG.API_URL || /[?&]demo=1(?:&|$)/.test(window.location.search);
  var MAX_PHOTOS = 4;
  var MAX_TEXT = 600;

  var RATING_WORDS = {
    1: 'Обидно 😢',
    2: 'Так себе…',
    3: 'Нормально 🙂',
    4: 'Здорово! 😍',
    5: 'Волшебно! ✨'
  };

  var state = {
    reviews: [],
    filter: 'all',
    loading: true,
    error: '',
    freshId: ''
  };

  var photos = [];        // { id, name, objectUrl, dataUrl, status }
  var photoSeq = 0;
  var photoCache = {};    // Drive fileId -> data URL (резервная загрузка через API)
  var rating = 5;
  var submitting = false;
  var defaultNote = 'Отзыв появится на стене сразу после отправки.';

  var els = {};
  var lb = { el: null, img: null, caption: null, prev: null, next: null, close: null,
             list: [], index: 0, name: '', open: false, currentUrl: '' };

  /* ---------------- утилиты ---------------- */
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  function el(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    return node;
  }

  function toast(msg) {
    var node = $('#toast');
    if (!node) return;
    node.textContent = msg;
    node.classList.add('is-visible');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { node.classList.remove('is-visible'); }, 2800);
  }

  function firstWord(s) {
    var parts = String(s || '').trim().split(/\s+/);
    return parts[0] || '';
  }

  function firstLetter(name) {
    var s = String(name || '').trim();
    return s ? s.charAt(0).toUpperCase() : '?';
  }

  function avatarTone(name) {
    var s = String(name || '');
    var n = 0;
    for (var i = 0; i < s.length; i++) n = (n * 31 + s.charCodeAt(i)) % 9973;
    return n % 4;
  }

  function formatDate(ts) {
    var d = new Date(Number(ts) || 0);
    if (isNaN(d.getTime()) || !ts) return '';
    var now = new Date();
    var time = '';
    try {
      time = d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
    } catch (e) { time = ''; }
    var date = '';
    try {
      var opts = { day: 'numeric', month: 'long' };
      if (d.getFullYear() !== now.getFullYear()) opts.year = 'numeric';
      date = d.toLocaleDateString('ru-RU', opts);
    } catch (e) {
      date = d.toLocaleDateString ? d.toLocaleDateString() : '';
    }
    return date + (time ? ', ' + time : '');
  }

  function normalizeReview(r) {
    r = r || {};
    return {
      id: String(r.id || ('r' + Math.random().toString(36).slice(2, 9))),
      date: Number(r.date) || Date.parse(r.date) || Date.now(),
      name: String(r.name || 'Участник').trim() || 'Участник',
      rating: Math.max(1, Math.min(5, Math.round(Number(r.rating) || 5))),
      gift: String(r.gift || '').trim(),
      text: String(r.text || '').trim(),
      photos: Array.isArray(r.photos) ? r.photos.filter(function (u) { return typeof u === 'string' && u; }) : []
    };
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

  function demoReviews() {
    var arr = readDemo();
    if (arr.length) return arr;
    var now = Date.now();
    arr = [
      {
        id: 'demo1', date: now - 1000 * 60 * 46, name: 'Аня С.', rating: 5,
        gift: 'Кружка с котиком и какао',
        text: 'Я весь день ходила и улыбалась! В коробке лежала кружка с котиком, какао и тёплая записка от Санты. Это было так внимательно — как будто меня правда услышали. Спасибо огромное! 🥹❤️',
        photos: ['images/bg-800.webp']
      },
      {
        id: 'demo2', date: now - 1000 * 60 * 60 * 3, name: 'Пётр К.', rating: 5,
        gift: 'Настольная игра и термос',
        text: 'Мой Санта попал в самое яблочко: настолка, в которую мы вчера же сыграли всей компанией, и термос — теперь на парах с горячим чаем. Огонь! 🔥',
        photos: []
      },
      {
        id: 'demo3', date: now - 1000 * 60 * 60 * 20, name: 'Мария Л.', rating: 4,
        gift: 'Плед и гирлянда',
        text: 'Очень тёплый плед, в прямом и переносном смысле. Единственное — гирлянда оказалась с европейской вилкой, но это мелочи, настроение всё равно новогоднее ✨',
        photos: ['images/BGAUSNOW.png']
      },
      {
        id: 'demo4', date: now - 1000 * 60 * 60 * 26, name: 'Илья М.', rating: 5,
        gift: 'Блокнот и набор гелевых ручек',
        text: 'Давно хотел начать вести планы на бумаге. Подарок оказался неожиданно точным — Санта явно читал мою заявку между строк 😄 Спасибо!',
        photos: []
      }
    ];
    writeDemo(arr);
    return arr;
  }

  function demoAdd(payload) {
    var review = {
      id: 'demo' + Date.now().toString(36),
      date: Date.now(),
      name: payload.name,
      rating: payload.rating,
      gift: payload.gift,
      text: payload.text,
      photos: (payload.photos || []).slice()
    };
    var arr = demoReviews();
    arr.unshift(review);
    writeDemo(arr);
    return { ok: true, review: review };
  }

  /* ---------------- API ---------------- */
  function jsonp(action, params) {
    return new Promise(function (resolve, reject) {
      var cb = 'santaRv' + Date.now().toString(36) + Math.floor(Math.random() * 1e6).toString(36);
      var script = document.createElement('script');
      var done = false;

      var timer = setTimeout(function () {
        finish(new Error('Сервер долго не отвечает'));
      }, 20000);

      function finish(err, data) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        try { delete window[cb]; } catch (e) { window[cb] = undefined; }
        if (script.parentNode) script.parentNode.removeChild(script);
        if (err) reject(err); else resolve(data);
      }

      window[cb] = function (data) { finish(null, data); };
      script.onerror = function () { finish(new Error('Не удалось связаться с сервером')); };

      var q = 'action=' + encodeURIComponent(action);
      Object.keys(params || {}).forEach(function (k) {
        q += '&' + encodeURIComponent(k) + '=' + encodeURIComponent(params[k]);
      });
      script.src = CFG.API_URL + (CFG.API_URL.indexOf('?') === -1 ? '?' : '&') + q +
        '&callback=' + encodeURIComponent(cb);
      document.head.appendChild(script);
    });
  }

  function apiList() {
    var url = CFG.API_URL + (CFG.API_URL.indexOf('?') === -1 ? '?' : '&') +
      'action=reviews&_=' + Date.now();

    var ctrl = new AbortController();
    var timer = setTimeout(function () { ctrl.abort(); }, 18000);

    return fetch(url, { cache: 'no-store', signal: ctrl.signal })
      .then(function (res) {
        clearTimeout(timer);
        if (!res.ok) throw new Error('Сервер ответил ' + res.status);
        return res.text();
      })
      .then(function (text) {
        try { return JSON.parse(text); }
        catch (e) { return jsonp('reviews', {}); }
      })
      .catch(function () {
        clearTimeout(timer);
        return jsonp('reviews', {});
      });
  }

  function apiAddReview(payload) {
    var ctrl = new AbortController();
    var timer = setTimeout(function () { ctrl.abort(); }, 60000);

    function blindFallback() {
      /* Резерв: если браузер не отдал ответ из-за CORS — отправляем «вслепую»
         и через пару секунд просто перечитываем стену. */
      return fetch(CFG.API_URL, {
        method: 'POST',
        mode: 'no-cors',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(payload),
        redirect: 'follow'
      }).then(function () { return { ok: true, pending: true }; });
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
      return blindFallback();
    });
  }

  function extractDriveId(url) {
    var m = String(url || '').match(/[?&]id=([A-Za-z0-9_-]+)/);
    return m ? m[1] : '';
  }

  function loadPhotoViaApi(fileId) {
    if (photoCache[fileId]) return Promise.resolve(photoCache[fileId]);
    return jsonp('photo', { id: fileId }).then(function (data) {
      if (!data || data.ok !== true || !data.base64) throw new Error('Фото недоступно');
      var dataUrl = 'data:' + (data.mime || 'image/jpeg') + ';base64,' + data.base64;
      photoCache[fileId] = dataUrl;
      return dataUrl;
    });
  }

  /* Если Google Диск не открылся напрямую — тянем фото через Apps Script */
  function attachPhotoFallback(img, getUrl) {
    img.addEventListener('error', function () {
      var url = getUrl();
      if (!url || url.indexOf('data:') === 0) return;
      if (img.getAttribute('data-fb-tried') === '1') return;
      var id = extractDriveId(url);
      if (!id) return;
      img.setAttribute('data-fb-tried', '1');
      loadPhotoViaApi(id).then(function (dataUrl) {
        img.classList.remove('is-broken');
        img.src = dataUrl;
      }).catch(function () {
        img.classList.add('is-broken');
      });
    });
  }

  /* ---------------- загрузка и отрисовка ---------------- */
  function loadReviews(silent) {
    if (!silent) {
      state.loading = true;
      state.error = '';
      renderWall();
    }

    var request = DEMO
      ? Promise.resolve({ ok: true, reviews: demoReviews() })
      : apiList();

    return request.then(function (res) {
      if (!res || res.ok !== true) throw new Error((res && res.error) || 'Сервер не отдал отзывы');
      if (!Array.isArray(res.reviews)) throw new Error('Стена отзывов пока не открылась — загляни чуть позже.');
      state.reviews = res.reviews.map(normalizeReview);
      state.loading = false;
      state.error = '';
      renderStats();
      renderWall();
    }).catch(function (err) {
      if (silent && state.reviews.length) return;
      state.loading = false;
      state.error = (err && err.message) || 'Не удалось загрузить отзывы';
      if (/неизвестное действие/i.test(state.error)) {
        state.error = 'Стена отзывов пока не открылась — загляни чуть позже.';
      }
      renderStats();
      renderWall();
    });
  }

  function renderStats() {
    var total = state.reviews.length;
    var photoCount = 0;
    var sum = 0;
    state.reviews.forEach(function (r) {
      photoCount += r.photos.length;
      sum += r.rating;
    });
    els.statReviews.textContent = String(total);
    els.statPhotos.textContent = String(photoCount);
    els.statRating.textContent = total ? (sum / total).toFixed(1).replace('.', ',') : '—';
  }

  function renderSkeletons() {
    for (var i = 0; i < 3; i++) {
      var card = el('div', 'review-card review-skeleton');
      var head = el('div', 'review-skel-head');
      head.appendChild(el('span', 'review-skel review-skel--avatar'));
      var meta = el('div', 'review-skel-meta');
      meta.appendChild(el('span', 'review-skel review-skel--name'));
      meta.appendChild(el('span', 'review-skel review-skel--date'));
      head.appendChild(meta);
      card.appendChild(head);
      card.appendChild(el('span', 'review-skel review-skel--line'));
      card.appendChild(el('span', 'review-skel review-skel--line review-skel--w80'));
      card.appendChild(el('span', 'review-skel review-skel--line review-skel--w60'));
      if (i === 0) card.appendChild(el('span', 'review-skel review-skel--photo'));
      els.wall.appendChild(card);
    }
  }

  function renderWall() {
    var wall = els.wall;
    wall.innerHTML = '';
    wall.hidden = false;
    els.empty.hidden = true;
    els.error.hidden = true;
    els.count.textContent = '';

    if (state.loading && !state.reviews.length) {
      wall.classList.add('is-loading');
      renderSkeletons();
      return;
    }
    wall.classList.remove('is-loading');

    if (state.error && !state.reviews.length) {
      wall.hidden = true;
      els.error.hidden = false;
      els.errorText.textContent = state.error;
      return;
    }

    var list = state.filter === 'photo'
      ? state.reviews.filter(function (r) { return r.photos.length > 0; })
      : state.reviews.slice();

    if (!list.length) {
      wall.hidden = true;
      els.empty.hidden = false;
      if (state.filter === 'photo' && state.reviews.length) {
        els.emptyTitle.textContent = 'Фото пока нет';
        els.emptyText.textContent = 'Стань первым, кто покажет свой подарок — добавь фото к отзыву.';
      } else {
        els.emptyTitle.textContent = 'Пока здесь тихо';
        els.emptyText.textContent = 'Стань первым, кто поделится впечатлениями о подарке.';
      }
      return;
    }

    els.count.textContent = String(list.length);
    els.count.setAttribute('aria-label', 'Отзывов: ' + list.length);
    list.forEach(function (review) {
      wall.appendChild(buildCard(review));
    });
  }

  function buildCard(review) {
    var card = el('article', 'review-card');
    card.setAttribute('data-id', review.id);
    if (state.freshId && review.id === state.freshId) card.classList.add('is-fresh');

    var head = el('header', 'review-head');
    head.appendChild(el('span', 'review-avatar review-avatar--' + avatarTone(review.name), firstLetter(review.name)));

    var meta = el('div', 'review-meta');
    meta.appendChild(el('b', 'review-name', review.name));
    meta.appendChild(el('span', 'review-date', formatDate(review.date)));
    head.appendChild(meta);

    var stars = el('span', 'review-stars');
    stars.setAttribute('role', 'img');
    stars.setAttribute('aria-label', 'Оценка ' + review.rating + ' из 5');
    for (var s = 1; s <= 5; s++) {
      stars.appendChild(el('span', 'review-star' + (s <= review.rating ? ' is-on' : ''), '★'));
    }
    head.appendChild(stars);
    card.appendChild(head);

    if (review.text) card.appendChild(el('p', 'review-text', review.text));

    if (review.gift) {
      var gift = el('div', 'review-gift');
      var giftIco = el('span', 'review-gift-ico', '🎁');
      giftIco.setAttribute('aria-hidden', 'true');
      gift.appendChild(giftIco);
      gift.appendChild(el('span', '', review.gift));
      card.appendChild(gift);
    }

    if (review.photos.length) {
      var n = Math.min(review.photos.length, 4);
      var gal = el('div', 'review-photos review-photos--' + n);
      review.photos.slice(0, 4).forEach(function (url, idx) {
        var btn = el('button', 'review-photo');
        btn.type = 'button';
        btn.setAttribute('aria-label', 'Открыть фото ' + (idx + 1) + ' из ' + review.photos.length);
        var img = document.createElement('img');
        img.alt = 'Фото подарка от ' + review.name;
        img.loading = 'lazy';
        img.decoding = 'async';
        img.src = url;
        attachPhotoFallback(img, function () { return img.src; });
        btn.appendChild(img);
        btn.addEventListener('click', function () { openLightbox(review, idx); });
        gal.appendChild(btn);
      });
      card.appendChild(gal);
    }

    return card;
  }

  /* ---------------- лайтбокс ---------------- */
  function updateLightbox() {
    var url = lb.list[lb.index] || '';
    lb.currentUrl = url;
    lb.img.classList.remove('is-broken');
    lb.img.removeAttribute('data-fb-tried');
    lb.img.src = url;
    lb.img.alt = 'Фото подарка от ' + lb.name;
    lb.caption.textContent = 'Фото от ' + lb.name +
      (lb.list.length > 1 ? ' · ' + (lb.index + 1) + ' из ' + lb.list.length : '');
    lb.prev.hidden = lb.list.length < 2;
    lb.next.hidden = lb.list.length < 2;
  }

  function openLightbox(review, index) {
    lb.list = review.photos.slice();
    lb.index = Math.max(0, Math.min(index || 0, lb.list.length - 1));
    lb.name = review.name;
    lb.open = true;
    lb.el.hidden = false;
    document.body.classList.add('lb-open');
    updateLightbox();
    try { lb.close.focus({ preventScroll: true }); } catch (e) { lb.close.focus(); }
  }

  function closeLightbox() {
    if (!lb.open) return;
    lb.open = false;
    lb.el.hidden = true;
    document.body.classList.remove('lb-open');
  }

  function stepLightbox(dir) {
    if (!lb.open || lb.list.length < 2) return;
    lb.index = (lb.index + dir + lb.list.length) % lb.list.length;
    updateLightbox();
  }

  function initLightbox() {
    lb.el = $('#lightbox');
    lb.img = $('#lbImg');
    lb.caption = $('#lbCaption');
    lb.prev = $('#lbPrev');
    lb.next = $('#lbNext');
    lb.close = $('#lbClose');
    if (!lb.el) return;

    lb.close.addEventListener('click', closeLightbox);
    lb.prev.addEventListener('click', function () { stepLightbox(-1); });
    lb.next.addEventListener('click', function () { stepLightbox(1); });
    lb.el.addEventListener('click', function (e) { if (e.target === lb.el) closeLightbox(); });
    attachPhotoFallback(lb.img, function () { return lb.currentUrl; });

    document.addEventListener('keydown', function (e) {
      if (!lb.open) return;
      if (e.key === 'Escape') { closeLightbox(); return; }
      if (e.key === 'ArrowLeft') { e.preventDefault(); stepLightbox(-1); return; }
      if (e.key === 'ArrowRight') { e.preventDefault(); stepLightbox(1); }
    });
  }

  /* ---------------- фото: сжатие и превью ---------------- */
  function revokeUrl(url) {
    if (url && url.indexOf('blob:') === 0) {
      try { URL.revokeObjectURL(url); } catch (e) { /* ignore */ }
    }
  }

  function compressImage(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var img = new Image();

      img.onload = function () {
        try {
          var w = img.naturalWidth || img.width;
          var h = img.naturalHeight || img.height;
          if (!w || !h) throw new Error('empty image');

          var maxSide = 1400;
          var scale = Math.min(1, maxSide / Math.max(w, h));
          var baseW = Math.max(1, Math.round(w * scale));
          var baseH = Math.max(1, Math.round(h * scale));

          var canvas = document.createElement('canvas');
          var ctx = canvas.getContext('2d');
          var dataUrl = '';
          var quality = 0.82;

          for (var attempt = 0; attempt < 4; attempt++) {
            var k = Math.pow(0.85, attempt);
            canvas.width = Math.max(1, Math.round(baseW * k));
            canvas.height = Math.max(1, Math.round(baseH * k));
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
            dataUrl = canvas.toDataURL('image/jpeg', quality);
            if (dataUrl.length < 900 * 1024) break;
            quality = Math.max(0.62, quality - 0.07);
          }

          revokeUrl(url);
          resolve(dataUrl);
        } catch (e) {
          revokeUrl(url);
          reject(e);
        }
      };
      img.onerror = function () {
        revokeUrl(url);
        reject(new Error('decode'));
      };
      img.src = url;
    });
  }

  function renderPhotos() {
    var host = els.photoPreviews;
    host.innerHTML = '';
    host.hidden = photos.length === 0;

    photos.forEach(function (item) {
      var tile = el('div', 'photo-tile' + (item.status === 'processing' ? ' is-processing' : ''));
      var img = document.createElement('img');
      img.alt = item.name || 'Фото';
      img.src = item.dataUrl || item.objectUrl;
      tile.appendChild(img);

      if (item.status === 'processing') {
        tile.appendChild(el('span', 'photo-tile-state', 'Обрабатываю…'));
      }

      var rm = el('button', 'photo-tile-remove', '✕');
      rm.type = 'button';
      rm.setAttribute('aria-label', 'Убрать фото ' + (item.name || ''));
      rm.addEventListener('click', function () {
        photos = photos.filter(function (p) { return p.id !== item.id; });
        revokeUrl(item.objectUrl);
        renderPhotos();
      });
      tile.appendChild(rm);
      host.appendChild(tile);
    });

    if (photos.length < MAX_PHOTOS) {
      var add = el('button', 'photo-add-tile');
      add.type = 'button';
      add.setAttribute('aria-label', 'Добавить ещё фото');
      add.appendChild(el('span', 'photo-add-plus', '＋'));
      add.appendChild(el('span', 'photo-add-text', 'Ещё фото'));
      add.addEventListener('click', function () { els.photoInput.click(); });
      host.appendChild(add);
    }

    els.photoDrop.hidden = photos.length >= MAX_PHOTOS;
  }

  function addFiles(fileList) {
    var incoming = Array.prototype.slice.call(fileList || []);
    if (!incoming.length) return;

    var room = MAX_PHOTOS - photos.length;
    if (room <= 0) {
      toast('Уже добавлено 4 фото — больше нельзя');
      return;
    }
    if (incoming.length > room) {
      toast('Можно добавить не больше 4 фото — лишние не взяли');
      incoming = incoming.slice(0, room);
    }

    incoming.forEach(function (file) {
      if (!/^image\//i.test(file.type || '')) {
        toast('«' + (file.name || 'файл') + '» — не картинка');
        return;
      }
      if (file.size > 25 * 1024 * 1024) {
        toast('Фото больше 25 МБ — выбери файл поменьше');
        return;
      }

      var item = {
        id: 'p' + (++photoSeq),
        name: file.name || 'photo',
        objectUrl: URL.createObjectURL(file),
        dataUrl: '',
        status: 'processing'
      };
      photos.push(item);
      renderPhotos();

      compressImage(file).then(function (dataUrl) {
        item.dataUrl = dataUrl;
        item.status = 'ready';
        renderPhotos();
      }).catch(function () {
        photos = photos.filter(function (p) { return p.id !== item.id; });
        revokeUrl(item.objectUrl);
        toast('Не удалось обработать «' + item.name + '» — попробуй JPG или PNG');
        renderPhotos();
      });
    });
  }

  function clearPhotos() {
    photos.forEach(function (p) { revokeUrl(p.objectUrl); });
    photos = [];
    renderPhotos();
  }

  function initPhotoUpload() {
    els.photoDrop = $('#photoDrop');
    els.photoInput = $('#reviewPhotos');
    els.photoPreviews = $('#photoPreviews');
    els.photoHint = $('#photoHint');
    if (!els.photoDrop || !els.photoInput) return;

    els.photoDrop.addEventListener('click', function () { els.photoInput.click(); });
    els.photoDrop.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        els.photoInput.click();
      }
    });

    els.photoInput.addEventListener('change', function () {
      addFiles(els.photoInput.files);
      els.photoInput.value = '';
    });

    ['dragenter', 'dragover'].forEach(function (evt) {
      els.photoDrop.addEventListener(evt, function (e) {
        e.preventDefault();
        e.stopPropagation();
        els.photoDrop.classList.add('is-drag');
      });
    });
    ['dragleave', 'dragend'].forEach(function (evt) {
      els.photoDrop.addEventListener(evt, function (e) {
        e.preventDefault();
        els.photoDrop.classList.remove('is-drag');
      });
    });
    els.photoDrop.addEventListener('drop', function (e) {
      e.preventDefault();
      e.stopPropagation();
      els.photoDrop.classList.remove('is-drag');
      if (e.dataTransfer && e.dataTransfer.files) addFiles(e.dataTransfer.files);
    });

    /* вставка из буфера (Ctrl+V) — если фокус не в поле ввода */
    document.addEventListener('paste', function (e) {
      if (!e.clipboardData || !e.clipboardData.files || !e.clipboardData.files.length) return;
      var tag = (e.target && e.target.tagName) || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (!els.form || els.form.hidden) return;
      e.preventDefault();
      addFiles(e.clipboardData.files);
    });
  }

  /* ---------------- форма: оценка, валидация, отправка ---------------- */
  function paintStars(n) {
    $$('.star-btn', els.ratingInput).forEach(function (b, idx) {
      b.classList.toggle('is-on', idx < n);
    });
    els.ratingWord.textContent = RATING_WORDS[n] || RATING_WORDS[5];
  }

  function setRating(v) {
    rating = Math.max(1, Math.min(5, Number(v) || 5));
    els.ratingInput.setAttribute('data-rating', String(rating));
    paintStars(rating);
    $$('.star-btn', els.ratingInput).forEach(function (b, idx) {
      var checked = idx === rating - 1;
      b.setAttribute('aria-checked', checked ? 'true' : 'false');
      b.tabIndex = checked ? 0 : -1;
    });
  }

  function initRating() {
    els.ratingInput = $('#ratingInput');
    els.ratingWord = $('#ratingWord');
    if (!els.ratingInput) return;
    var btns = $$('.star-btn', els.ratingInput);

    btns.forEach(function (b) {
      var val = Number(b.getAttribute('data-value'));
      b.addEventListener('click', function () { setRating(val); });
      b.addEventListener('mouseenter', function () { paintStars(val); });
      b.addEventListener('mouseleave', function () { paintStars(rating); });
      b.addEventListener('keydown', function (e) {
        if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
          e.preventDefault();
          setRating(Math.min(5, rating + 1));
          btns[rating - 1].focus();
        } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
          e.preventDefault();
          setRating(Math.max(1, rating - 1));
          btns[rating - 1].focus();
        } else if (e.key === 'Home') {
          e.preventDefault();
          setRating(1);
          btns[0].focus();
        } else if (e.key === 'End') {
          e.preventDefault();
          setRating(5);
          btns[4].focus();
        }
      });
    });
    setRating(5);
  }

  function fieldWrap(input) {
    if (!input) return null;
    return input.closest ? input.closest('.field') : null;
  }

  function setError(field, msg) {
    var input = document.getElementById(field);
    var err = $('[data-error-for="' + field + '"]');
    if (err) err.textContent = msg || '';

    var wrap = field === 'reviewConsent' ? els.consentWrap : fieldWrap(input);
    if (wrap) wrap.classList.toggle('is-invalid', !!msg);
    if (input) input.setAttribute('aria-invalid', msg ? 'true' : 'false');
  }

  function clearErrors() {
    ['reviewName', 'reviewText', 'reviewConsent'].forEach(function (f) { setError(f, ''); });
  }

  function validate(data) {
    var errors = {};
    var name = data.name.trim().replace(/\s+/g, ' ');
    if (!name) errors.reviewName = 'Подпиши отзыв — хотя бы пара букв.';
    else if (name.length < 2) errors.reviewName = 'Слишком коротко — минимум 2 символа.';
    else if (name.replace(/[^A-Za-zА-Яа-яЁё]/g, '').length < 2) errors.reviewName = 'В имени нужны хотя бы две буквы.';

    var text = data.text.trim();
    if (!text) errors.reviewText = 'Расскажи, как всё прошло, — без текста отзыв не опубликовать.';
    else if (text.length < 10) errors.reviewText = 'Расскажи чуть подробнее — минимум 10 символов.';

    if (!data.consent) errors.reviewConsent = 'Нужно согласие на публикацию — без него отзыв не покажем.';
    return errors;
  }

  function showErrors(errors) {
    var first = '';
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

  function setSubmitting(flag) {
    submitting = flag;
    var btn = els.submit;
    if (!btn) return;
    btn.disabled = flag;
    btn.classList.toggle('is-loading', flag);
    $('.btn-label', btn).textContent = flag ? 'Публикуем…' : 'Опубликовать отзыв';
  }

  function setNote(msg, isError) {
    els.note.textContent = msg || defaultNote;
    els.note.classList.toggle('is-error', !!isError);
  }

  function showSuccess(name) {
    els.form.hidden = true;
    els.success.hidden = false;
    var word = firstWord(name);
    els.successTitle.textContent = word ? 'Спасибо, ' + word + '!' : 'Спасибо за отзыв!';
  }

  function resetForm() {
    els.form.reset();
    clearErrors();
    setRating(5);
    clearPhotos();
    els.textCounter.textContent = '0 / ' + MAX_TEXT;
    els.textCounter.style.color = '';
    setNote(defaultNote, false);
  }

  function handleSubmit(e) {
    e.preventDefault();
    if (submitting) return;

    if (photos.some(function (p) { return p.status === 'processing'; })) {
      toast('Секунду — фото ещё обрабатывается');
      return;
    }

    clearErrors();
    var data = {
      name: els.name.value,
      gift: els.gift.value,
      text: els.text.value,
      consent: els.consent.checked,
      website: els.website.value
    };

    var errors = validate(data);
    if (Object.keys(errors).length) { showErrors(errors); return; }

    setSubmitting(true);
    setNote('Отправляем отзыв…', false);

    var payload = {
      action: 'addReview',
      name: data.name.trim().replace(/\s+/g, ' '),
      rating: rating,
      gift: data.gift.trim().replace(/\s+/g, ' '),
      text: data.text.trim(),
      consent: true,
      website: data.website,
      photos: photos.filter(function (p) { return p.status === 'ready' && p.dataUrl; })
        .map(function (p) { return p.dataUrl; })
    };

    var request = DEMO ? Promise.resolve(demoAdd(payload)) : apiAddReview(payload);

    request.then(function (res) {
      if (!res || res.ok !== true) {
        throw new Error((res && res.error) || 'Не удалось отправить отзыв. Попробуй ещё раз.');
      }

      if (res.dropped) {
        showSuccess(payload.name);
        resetForm();
        return null;
      }

      var added = res.review ? normalizeReview(res.review) : null;
      if (added) {
        state.freshId = added.id;
        state.filter = 'all';
        updateFilterButtons();
        state.reviews = [added].concat(state.reviews.filter(function (r) { return r.id !== added.id; }));
        state.loading = false;
        state.error = '';
        renderStats();
        renderWall();
      }

      showSuccess(payload.name);
      resetForm();
      toast(added ? 'Отзыв опубликован — спасибо!' : 'Спасибо! Отзыв отправлен.');

      if (res.pending) {
        return new Promise(function (resolve) {
          setTimeout(function () {
            loadReviews(true).then(resolve, resolve);
          }, 3000);
        });
      }
      return loadReviews(true);
    }).catch(function (err) {
      var msg = err && err.name === 'AbortError'
        ? 'Сервер долго не отвечает. Проверь интернет и попробуй ещё раз.'
        : (err && err.message) || 'Что-то пошло не так. Попробуй ещё раз.';
      if (/неизвестное действие/i.test(msg)) {
        msg = 'Стена отзывов ещё не открылась — попробуй чуть позже.';
      }
      setNote(msg, true);
      toast(msg);
    }).then(function () {
      setSubmitting(false);
    });
  }

  function initForm() {
    els.form = $('#reviewForm');
    els.card = $('#reviewCard');
    els.success = $('#reviewSuccess');
    els.successTitle = $('#reviewSuccessTitle');
    els.submit = $('#reviewSubmit');
    els.note = $('#reviewNote');
    els.name = $('#reviewName');
    els.text = $('#reviewText');
    els.gift = $('#reviewGift');
    els.consent = $('#reviewConsent');
    els.website = $('#reviewWebsite');
    els.consentWrap = $('#consentWrap');
    els.textCounter = $('#reviewTextCounter');
    els.success = $('#reviewSuccess');
    if (!els.form) return;

    defaultNote = els.note.textContent;

    els.form.addEventListener('submit', handleSubmit);

    els.name.addEventListener('input', function () { setError('reviewName', ''); setNote(defaultNote, false); });
    els.text.addEventListener('input', function () {
      setError('reviewText', '');
      setNote(defaultNote, false);
      var len = els.text.value.length;
      els.textCounter.textContent = len + ' / ' + MAX_TEXT;
      els.textCounter.style.color = len >= MAX_TEXT * 0.95 ? '#ffb547' : '';
    });
    els.consent.addEventListener('change', function () { setError('reviewConsent', ''); });

    $('#reviewAgain').addEventListener('click', function () {
      els.success.hidden = true;
      els.form.hidden = false;
      resetForm();
      try { els.name.focus({ preventScroll: true }); } catch (e) { els.name.focus(); }
      if (els.card && els.card.scrollIntoView) els.card.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });

    $('#reviewSeeWall').addEventListener('click', function () {
      var head = $('#wallHead');
      if (head) head.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }

  /* ---------------- фильтры, конфиг, меню ---------------- */
  function updateFilterButtons() {
    $$('.rv-filter').forEach(function (b) {
      var active = b.getAttribute('data-filter') === state.filter;
      b.classList.toggle('is-active', active);
      b.setAttribute('aria-selected', active ? 'true' : 'false');
    });
  }

  function initFilters() {
    $$('.rv-filter').forEach(function (b) {
      b.addEventListener('click', function () {
        var f = b.getAttribute('data-filter') || 'all';
        if (f === state.filter) return;
        state.filter = f;
        updateFilterButtons();
        renderWall();
      });
    });
  }

  function toHref(value) {
    var s = String(value || '').trim();
    if (!s) return '';
    if (/^https?:\/\//i.test(s)) return s;
    return 'https://' + s.replace(/^\/+/, '');
  }

  function applyTextConfig() {
    var map = { orgContact: CFG.ORG_CONTACT, supportContact: CFG.SUPPORT_CONTACT };
    $$('[data-cfg]').forEach(function (node) {
      var val = map[node.getAttribute('data-cfg')];
      if (!val) return;
      if (node.tagName === 'A') {
        node.setAttribute('href', toHref(val));
        node.textContent = String(val).replace(/^https?:\/\//i, '');
      } else {
        node.textContent = val;
      }
    });
  }

  function initNav() {
    var nav = $('#nav');
    if (!nav) return;
    var onScroll = function () { nav.classList.toggle('is-stuck', window.scrollY > 12); };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
  }

  function init() {
    els.wall = $('#reviewsWall');
    els.count = $('#wallCount');
    els.empty = $('#wallEmpty');
    els.emptyTitle = $('#wallEmptyTitle');
    els.emptyText = $('#wallEmptyText');
    els.error = $('#wallError');
    els.errorText = $('#wallErrorText');
    els.statReviews = $('#statReviews');
    els.statPhotos = $('#statPhotos');
    els.statRating = $('#statRating');
    els.demoNote = $('#demoNote');

    initNav();
    applyTextConfig();
    initLightbox();
    initForm();
    initRating();
    initPhotoUpload();
    initFilters();

    if (els.demoNote) els.demoNote.hidden = !DEMO;

    var retry = $('#wallRetry');
    if (retry) retry.addEventListener('click', function () { loadReviews(false); });

    loadReviews(false);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
