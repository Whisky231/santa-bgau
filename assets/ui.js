/* ============================================================
   «АгроЧудо» · мелкие интерфейсные штрихи
   Прогресс прокрутки, появление блоков и лёгкий параллакс.
   ============================================================ */
(function () {
  'use strict';

  var reduce = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  /* ---------- прогресс прокрутки ---------- */
  var progress = document.createElement('div');
  progress.className = 'scroll-progress';
  progress.setAttribute('aria-hidden', 'true');
  document.body.appendChild(progress);

  var hero = document.querySelector('.hero');
  var heroCopy = document.querySelector('.hero-copy');
  var heroPhoto = document.querySelector('.hero-photo');
  var stamp = document.querySelector('.hero-stamp');
  var footerWord = document.querySelector('.footer-word');

  var ticking = false;
  var viewportH = window.innerHeight;
  var heroH = hero ? hero.offsetHeight : 0;

  function measure() {
    viewportH = window.innerHeight;
    heroH = hero ? hero.offsetHeight : 0;
  }

  function update() {
    ticking = false;

    var doc = document.documentElement;
    var y = window.scrollY || window.pageYOffset || 0;
    var max = doc.scrollHeight - window.innerHeight;
    var value = max > 0 ? y / max : 0;

    progress.style.transform = 'scaleX(' + Math.min(1, Math.max(0, value)).toFixed(4) + ')';

    if (reduce) return;

    /* герой: фото отстаёт, текст уходит чуть быстрее, печать поворачивается */
    if (heroH && y < heroH * 1.45) {
      if (heroPhoto) {
        heroPhoto.style.transform = 'translate3d(0,' + (y * 0.07).toFixed(1) + 'px,0)';
      }
      if (heroCopy) {
        heroCopy.style.transform = 'translate3d(0,' + (-y * 0.035).toFixed(1) + 'px,0)';
      }
      if (stamp) {
        stamp.style.transform = 'rotate(' + (-9 + y * 0.02).toFixed(2) + 'deg)';
      }
    }

    /* вордмарк в футере плывёт навстречу */
    if (footerWord) {
      var box = footerWord.getBoundingClientRect();
      if (box.bottom > -140 && box.top < viewportH + 260) {
        var p = (viewportH - box.top) / (viewportH + box.height);
        p = Math.min(1, Math.max(0, p));
        footerWord.style.transform = 'translate3d(0,' + ((0.5 - p) * 46).toFixed(1) + 'px,0)';
      }
    }

    highlightStep();
  }

  function onScroll() {
    if (ticking) return;
    ticking = true;
    window.requestAnimationFrame(update);
  }

  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', function () {
    measure();
    if (typeof measureSteps === 'function') measureSteps();
    onScroll();
  });

  measure();
  update();

  /* ---------- появление при прокрутке ---------- */
  var items = Array.prototype.slice.call(document.querySelectorAll('[data-reveal]'));

  if (reduce || !('IntersectionObserver' in window)) {
    items.forEach(function (el) { el.classList.add('is-in'); });
  } else {
    var observer = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        entry.target.classList.add('is-in');
        observer.unobserve(entry.target);
      });
    }, {
      rootMargin: '0px 0px -7% 0px',
      threshold: 0.08
    });

    items.forEach(function (el) { observer.observe(el); });
  }

  /* ---------- подсветка шага, который сейчас по центру экрана ---------- */
  var steps = Array.prototype.slice.call(document.querySelectorAll('.step'));
  var stepBounds = [];

  function measureSteps() {
    var offset = window.scrollY || window.pageYOffset || 0;
    stepBounds = steps.map(function (el) {
      var box = el.getBoundingClientRect();
      return { el: el, top: box.top + offset, bottom: box.top + box.height + offset };
    });
  }

  function highlightStep() {
    if (!stepBounds || !stepBounds.length) return;
    var center = (window.scrollY || window.pageYOffset || 0) + viewportH / 2;
    var active = null;
    for (var i = 0; i < stepBounds.length; i++) {
      if (center >= stepBounds[i].top && center < stepBounds[i].bottom) {
        active = stepBounds[i].el;
        break;
      }
    }
    steps.forEach(function (el) {
      el.classList.toggle('is-current', el === active);
    });
  }

  measureSteps();
  highlightStep();
  window.addEventListener('load', measureSteps);
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(measureSteps);
  }
})();
