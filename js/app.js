/* Точка входа: маршрутизация, навигация, тема, первый запуск, офлайн-режим. */
(function () {
  'use strict';
  const HC = window.HC;
  const U = HC.util;

  const ROUTES = [
    { id: 'home', label: 'Главная', icon: 'home' },
    { id: 'study', label: 'Учить', icon: 'cards' },
    { id: 'dict', label: 'Словарь', icon: 'book' },
    { id: 'exam', label: 'Экзамен', icon: 'timer' },
    { id: 'stats', label: 'Статистика', icon: 'chart' },
    { id: 'import', label: 'Импорт слов', icon: 'upload' },
    { id: 'settings', label: 'Настройки', icon: 'gear' },
  ];
  const TAB_IDS = ['home', 'study', 'dict', 'exam'];

  const app = (HC.app = { current: null, guard: null, view: null });
  const main = document.getElementById('main');
  let lastHash = location.hash;
  let ignoreNext = false;

  function parseHash() {
    const h = location.hash.replace(/^#\/?/, '');
    const [path, query] = h.split('?');
    const params = {};
    new URLSearchParams(query || '').forEach((v, k) => (params[k] = v));
    const id = ROUTES.some((r) => r.id === path) ? path : 'home';
    return { id, params };
  }

  /* ---------- Навигация ---------- */
  function drawNav() {
    const due = HC.store.db ? HC.srs.dueWords(HC.store.db.words).length : 0;
    const nav = document.getElementById('nav');
    nav.innerHTML = ROUTES.map((r) =>
      '<a href="#/' + r.id + '" data-route="' + r.id + '"' + (app.current === r.id ? ' class="active" aria-current="page"' : '') + '>' + HC.icon(r.icon) + '<span>' + r.label + '</span>' +
      (r.id === 'study' && due ? '<span class="count">' + due + '</span>' : '') + '</a>').join('');
    const tab = document.getElementById('tabbar');
    const moreActive = !TAB_IDS.includes(app.current);
    tab.innerHTML = TAB_IDS.map((id) => {
      const r = ROUTES.find((x) => x.id === id);
      return '<a href="#/' + id + '"' + (app.current === id ? ' class="active" aria-current="page"' : '') + '>' + HC.icon(r.icon) + '<span>' + r.label + '</span>' +
        (id === 'study' && due ? '<span class="dot">' + (due > 99 ? '99+' : due) + '</span>' : '') + '</a>';
    }).join('') + '<button type="button" id="moreBtn"' + (moreActive ? ' class="active"' : '') + '>' + HC.icon('more') + '<span>Ещё</span></button>';
    document.getElementById('moreBtn').addEventListener('click', openMore);

    const foot = document.getElementById('sidebarFoot');
    const days = HC.store.db ? U.daysUntil(HC.store.db.settings.examDate) : null;
    foot.innerHTML = (days != null && days >= 0
      ? '<a class="exam-countdown" href="#/settings" style="text-decoration:none;color:inherit"><span class="muted small">До экзамена</span><b>' + days + ' ' + U.plural(days, 'день', 'дня', 'дней') + '</b><span class="faint small">' + U.fmtDate(U.parseDayKey(HC.store.db.settings.examDate), true) + '</span></a>'
      : '') +
      '<button class="btn btn-ghost btn-sm" id="themeToggle" style="justify-content:flex-start">' + HC.icon(isDark() ? 'sun' : 'moon') + (isDark() ? 'Светлая тема' : 'Тёмная тема') + '</button>';
    document.getElementById('themeToggle').addEventListener('click', () => app.applyTheme(isDark() ? 'light' : 'dark'));
  }

  function openMore() {
    const m = U.modal({
      title: 'Ещё',
      body: '<div class="sheet-list">' + ROUTES.filter((r) => !TAB_IDS.includes(r.id)).map((r) => '<a href="#/' + r.id + '">' + HC.icon(r.icon) + r.label + '</a>').join('') +
        '<a href="#" id="sheetTheme">' + HC.icon(isDark() ? 'sun' : 'moon') + (isDark() ? 'Светлая тема' : 'Тёмная тема') + '</a></div>',
    });
    m.el.addEventListener('click', (e) => {
      const a = e.target.closest('a');
      if (!a) return;
      if (a.id === 'sheetTheme') { e.preventDefault(); app.applyTheme(isDark() ? 'light' : 'dark'); }
      m.close();
    });
  }

  /* ---------- Тема ---------- */
  function isDark() {
    const t = HC.store.db ? HC.store.db.settings.theme : 'auto';
    if (t === 'dark') return true;
    if (t === 'light') return false;
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  }
  app.applyTheme = (theme) => {
    HC.store.setTheme(theme);
    if (theme === 'light' || theme === 'dark') document.documentElement.setAttribute('data-theme', theme);
    else document.documentElement.removeAttribute('data-theme');
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', isDark() ? '#13110f' : '#c8402a');
    drawNav();
  };

  /* ---------- Роутер ---------- */
  function route() {
    const { id, params } = parseHash();
    if (app.view && app.view.destroy) {
      try { app.view.destroy(); } catch (e) { console.error(e); }
    }
    app.current = id;
    app.params = params;
    app.view = HC.views[id];
    main.innerHTML = '';
    main.classList.remove('view-enter');
    void main.offsetWidth;
    main.classList.add('view-enter');
    try {
      app.view.render(main, params);
    } catch (e) {
      console.error(e);
      main.innerHTML = '<div class="notice bad">' + HC.icon('alert') + '<div><b>Ошибка в разделе</b>' + U.esc(e.message) + '<div style="margin-top:8px"><a class="btn btn-sm" href="#/home">На главную</a></div></div></div>';
    }
    document.title = (ROUTES.find((r) => r.id === id) || ROUTES[0]).label + ' · 汉语冲刺';
    drawNav();
    window.scrollTo(0, 0);
  }

  app.refresh = () => route();
  app.go = (hash) => { location.hash = hash; };
  app.onExternalChange = () => {
    if (app.guard) {
      U.toast('Данные изменены в другой вкладке. Не работайте в нескольких вкладках одновременно.', 'warn', 6000);
      return;
    }
    U.toast('Данные обновлены из другой вкладки', 'info');
    route();
  };

  window.addEventListener('hashchange', () => {
    if (ignoreNext) { ignoreNext = false; lastHash = location.hash; return; }
    if (app.guard) {
      const ok = window.confirm(app.guard);
      if (!ok) {
        ignoreNext = true;
        location.hash = lastHash;
        return;
      }
      app.guard = null;
    }
    lastHash = location.hash;
    route();
  });
  window.addEventListener('beforeunload', (e) => {
    if (app.guard) { e.preventDefault(); e.returnValue = ''; }
  });

  // Озвучка по клику на любую кнопку с data-speak
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-speak]');
    if (!b) return;
    e.preventDefault();
    e.stopPropagation();
    HC.ui.speak(b.dataset.speak, { explicit: true });
  });

  /* ---------- Первый запуск ---------- */
  app.onboarding = () => {
    const s = HC.store.db.settings;
    if (s.onboarded) return;
    const total = HC.store.packWords(HC.DC1).length;
    const body = U.html(
      '<div class="stack" style="gap:14px">' +
      '<p>汉语冲刺 поможет быстро выучить слова к экзамену: интервальное повторение, 4 режима тренировки и пробный экзамен. Всё работает без интернета и хранится в этом браузере.</p>' +
      '<label class="check"><input type="checkbox" id="obPack" checked> Загрузить словарь учебника Developing Chinese 1 (' + total + ' слов, 30 уроков)</label>' +
      '<label class="check"><input type="checkbox" id="obDemo"> Добавить демо-набор (' + HC.DEMO.words.length + ' слов, удаляется одной кнопкой)</label>' +
      '<div class="field"><label for="obDate">Дата экзамена</label><input class="input" type="date" id="obDate" value="' + U.esc(s.examDate) + '"></div>' +
      '<p class="small muted">Часть уроков словаря восстановлена по теме урока и помечена «сверить» — проверьте их по своему учебнику.</p></div>'
    );
    U.modal({
      title: 'Добро пожаловать!',
      body,
      closable: false,
      actions: [{
        label: 'Начать', cls: 'btn-primary',
        onClick: () => {
          if (body.querySelector('#obPack').checked) HC.store.installPack(HC.DC1);
          if (body.querySelector('#obDemo').checked) HC.store.installPack(HC.DEMO);
          const d = body.querySelector('#obDate').value;
          if (d) s.examDate = d;
          s.onboarded = true;
          HC.store.flush();
          HC.store.requestPersistence();
          route();
          U.toast('Готово! В базе ' + U.words(HC.store.db.words.length), 'ok');
        },
      }],
    });
  };

  /* ---------- Запуск ---------- */
  function boot() {
    if (!HC.store.storageAvailable) {
      main.innerHTML = '<div class="notice bad">' + HC.icon('alert') + '<div><b>Хранилище браузера недоступно</b>Прогресс не будет сохраняться. Отключите режим «инкогнито» или разрешите сайту хранить данные.</div></div>';
    }
    HC.store.load();
    HC.store.syncPack(HC.DC1);
    HC.speech.init();
    const t = HC.store.db.settings.theme;
    if (t === 'light' || t === 'dark') document.documentElement.setAttribute('data-theme', t);
    if (window.matchMedia) {
      const mq = window.matchMedia('(prefers-color-scheme: dark)');
      const onChange = () => drawNav();
      if (mq.addEventListener) mq.addEventListener('change', onChange);
    }
    HC.store.on(U.debounce(() => drawNav(), 300));
    route();
    if (HC.store.recovered) U.toast('Основные данные были повреждены — восстановлена резервная копия.', 'warn', 8000);
    if (HC.store.db.settings.onboarded) HC.store.requestPersistence();
    app.onboarding();

    // Офлайн-режим (работает при открытии через http://localhost или https://)
    if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
      navigator.serviceWorker.register('sw.js').catch((e) => console.warn('Service worker:', e));
    }
  }

  window.addEventListener('error', (e) => {
    if (e && e.message && !/ResizeObserver/.test(e.message)) console.error(e.error || e.message);
  });

  boot();
})();
