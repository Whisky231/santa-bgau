/* ============================================================
   Снегопад на canvas · Тайный Санта БГАУ
   Три плана глубины, порывы ветра, «боке» у камеры.
   Идёт всегда: при системном «уменьшить движение» — реже и тише,
   но не замирает (иначе на RDP/Windows без анимаций сайт выглядит
   статичной картинкой). Есть кнопка «снег вкл/выкл».
   ============================================================ */
(function () {
  'use strict';

  var canvas = document.getElementById('snowCanvas');
  if (!canvas || !canvas.getContext) return;

  var ctx = canvas.getContext('2d');
  var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* «Уменьшенное движение» = меньше и медленнее, но не стоп-кадр */
  var density = reduceMotion ? 0.5 : 1;
  var speed = reduceMotion ? 0.65 : 1;

  var W = 0;
  var H = 0;
  var dpr = Math.min(window.devicePixelRatio || 1, 2);
  var flakes = [];
  var raf = null;
  var last = 0;
  var resizeTimer = null;
  var paused = false;

  try {
    paused = window.localStorage.getItem('santa.snow') === 'off';
  } catch (e) { /* приватный режим */ }

  function rnd(a, b) {
    return a + Math.random() * (b - a);
  }

  function makeFlake(initial) {
    var depth = Math.random();                        // 0 — далеко, 1 — у самого стекла
    var radius = 0.8 + Math.pow(depth, 1.7) * 3.1 + rnd(0, 0.7);

    return {
      x: rnd(-40, W + 40),
      y: initial ? rnd(-H * 0.2, H) : rnd(-H * 0.3, -10),
      r: radius,
      d: depth,
      vy: (12 + depth * 34 + rnd(0, 12)) * speed,
      swayAmp: rnd(6, 18) + depth * 28,
      swaySpeed: rnd(0.35, 0.95) * speed,
      phase: rnd(0, Math.PI * 2),
      alpha: 0.22 + depth * 0.62,
      bokeh: depth > 0.7 && Math.random() > 0.4
    };
  }

  function targetCount() {
    var n = Math.round((W * H) / 10500 * density);
    return Math.max(36, Math.min(190, n));
  }

  function build() {
    flakes = [];
    var n = targetCount();
    for (var i = 0; i < n; i++) flakes.push(makeFlake(true));
  }

  function resize() {
    W = window.innerWidth;
    H = window.innerHeight;
    dpr = Math.min(window.devicePixelRatio || 1, 2);

    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    canvas.style.width = W + 'px';
    canvas.style.height = H + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    build();

    if (paused) ctx.clearRect(0, 0, W, H);
  }

  function drawFlake(f) {
    if (f.bokeh) {
      var glowRadius = f.r * 2.8;
      var g = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, glowRadius);
      g.addColorStop(0, 'rgba(255, 255, 255, ' + (f.alpha * 0.95) + ')');
      g.addColorStop(0.45, 'rgba(255, 255, 255, ' + (f.alpha * 0.4) + ')');
      g.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(f.x, f.y, glowRadius, 0, Math.PI * 2);
      ctx.fill();
      return;
    }

    ctx.beginPath();
    ctx.fillStyle = 'rgba(255, 255, 255, ' + f.alpha + ')';
    ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
    ctx.fill();
  }

  function step(t) {
    if (!last) last = t;
    var dt = Math.min((t - last) / 1000, 0.05);        // защита от скачков после сна вкладки
    last = t;

    ctx.clearRect(0, 0, W, H);

    var time = t / 1000;
    var wind = Math.sin(time * 0.11) * 11 + Math.sin(time * 0.37) * 5;

    for (var i = 0; i < flakes.length; i++) {
      var f = flakes[i];
      f.phase += f.swaySpeed * dt;

      f.x += (wind * (0.35 + f.d * 1.15) + Math.sin(f.phase) * f.swayAmp) * dt;
      f.y += f.vy * dt;

      if (f.y - f.r > H + 6) {
        f.y = -12;
        f.x = rnd(-40, W + 40);
      }
      if (f.x > W + 60) f.x = -45;
      if (f.x < -60) f.x = W + 45;

      drawFlake(f);
    }

    raf = window.requestAnimationFrame(step);
  }

  function start() {
    if (paused || raf !== null) return;
    last = 0;
    raf = window.requestAnimationFrame(step);
  }

  function stop() {
    if (raf === null) return;
    window.cancelAnimationFrame(raf);
    raf = null;
  }

  /* ---------- кнопка «снег вкл/выкл» ---------- */
  var btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'snow-toggle';
  btn.innerHTML = '<span aria-hidden="true">❄</span>';
  btn.addEventListener('click', toggle);
  document.body.appendChild(btn);

  function syncBtn() {
    btn.classList.toggle('is-off', paused);
    btn.setAttribute('aria-pressed', paused ? 'false' : 'true');
    btn.setAttribute('aria-label', paused ? 'Включить снегопад' : 'Выключить снегопад');
    btn.title = paused ? 'Включить снегопад' : 'Выключить снегопад';
  }

  function toggle() {
    paused = !paused;
    try {
      window.localStorage.setItem('santa.snow', paused ? 'off' : 'on');
    } catch (e) { /* приватный режим */ }

    syncBtn();

    if (paused) {
      stop();
      ctx.clearRect(0, 0, W, H);
    } else {
      start();
    }
  }

  /* ---------- запуск ---------- */
  syncBtn();
  resize();

  if (!paused) start();

  window.addEventListener('resize', function () {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(resize, 160);
  });

  document.addEventListener('visibilitychange', function () {
    if (document.hidden) stop();
    else if (!paused) start();
  });

  /* для отладки и тестов */
  window.__snow = {
    get count() { return flakes.length; },
    get paused() { return paused; },
    get reduced() { return reduceMotion; },
    toggle: toggle
  };
})();
