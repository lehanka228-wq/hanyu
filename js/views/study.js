/* Режимы обучения: китайский→русский, русский→китайский, написание иероглифов, аудирование, смешанный. */
(function () {
  'use strict';
  const HC = window.HC;
  const U = HC.util;
  HC.views = HC.views || {};

  const MODES = [
    { id: 'zh-ru', title: 'Китайский → русский', desc: 'Иероглифы и пиньинь, выберите перевод из 4 вариантов', icon: 'cards' },
    { id: 'ru-zh', title: 'Русский → китайский', desc: 'Напишите иероглифы по переводу; синонимы засчитываются', icon: 'keyboard' },
    { id: 'write', title: 'Написание иероглифов', desc: 'По пиньиню и переводу введите точное написание', icon: 'pen' },
    { id: 'listen', title: 'Аудирование', desc: 'Прослушайте слово и выберите значение', icon: 'headphones' },
    { id: 'mixed', title: 'Смешанный', desc: 'Режимы чередуются — лучший вариант для повторения', icon: 'shuffle' },
  ];
  const TYPES = [
    { id: 'smart', label: 'Повторение + новые' },
    { id: 'review', label: 'Только повторение' },
    { id: 'new', label: 'Только новые' },
    { id: 'practice', label: 'Практика всех слов' },
  ];
  const MODE_LABEL = { 'zh-ru': 'Китайский → русский', 'ru-zh': 'Русский → китайский', write: 'Написание', listen: 'Аудирование' };

  let root = null;
  let S = null; // текущая сессия
  let keyHandler = null;
  let speechSub = false;

  const db = () => HC.store.db;
  const word = (id) => HC.store.getWord(id);

  function defaultCfg() {
    return { mode: 'zh-ru', type: 'smart', lessons: [], size: db().settings.sessionSize || 20 };
  }

  function listenOk() { return HC.speech.hasChinese(); }

  /* ---------- Построение очереди ---------- */
  function pool(cfg) {
    const set = new Set(cfg.lessons || []);
    return db().words.filter((w) => !set.size || set.has(w.lesson));
  }
  function plan(cfg) {
    const p = pool(cfg);
    const end = U.endOfDay();
    const due = p.filter((w) => w.srs.state !== 'new' && w.srs.due <= end).sort((a, b) => a.srs.due - b.srs.due);
    const fresh = p.filter((w) => w.srs.state === 'new').sort((a, b) => (a.lesson ?? 999) - (b.lesson ?? 999) || a.order - b.order);
    const newLeft = Math.max(0, db().settings.newPerDay - HC.srs.todayStats().newSeen);
    let items = [];
    if (cfg.type === 'smart') {
      items = due.slice(0, cfg.size);
      const room = cfg.size - items.length;
      if (room > 0) items = items.concat(fresh.slice(0, Math.min(room, newLeft)));
    } else if (cfg.type === 'review') items = due.slice(0, cfg.size);
    else if (cfg.type === 'new') items = fresh.slice(0, cfg.size);
    else if (cfg.type === 'practice') items = U.shuffle(p).slice(0, cfg.size);
    else if (cfg.type === 'custom') items = (cfg.ids || []).map(word).filter(Boolean);
    return { items, due: due.length, fresh: fresh.length, newLeft, pool: p.length };
  }

  function pickMode(cfg, w) {
    if (cfg.mode !== 'mixed') return cfg.mode;
    const modes = ['zh-ru', 'ru-zh', 'write'].concat(listenOk() ? ['listen'] : []);
    if (w.srs.state === 'new' || w.srs.state === 'learning') return Math.random() < 0.6 ? 'zh-ru' : modes[Math.floor(Math.random() * modes.length)];
    return modes[Math.floor(Math.random() * modes.length)];
  }

  function buildQueue(cfg, items) {
    const q = [];
    let pending = null;
    items.forEach((w) => {
      if (w.srs.state === 'new') {
        q.push({ id: w.id, kind: 'intro' });
        if (pending) q.push(pending);
        pending = { id: w.id, kind: 'quiz', mode: cfg.mode === 'mixed' ? 'zh-ru' : cfg.mode };
      } else {
        q.push({ id: w.id, kind: 'quiz', mode: pickMode(cfg, w) });
        if (pending) { q.push(pending); pending = null; }
      }
    });
    if (pending) q.push(pending);
    return q;
  }

  function startSession(cfg) {
    if (cfg.mode === 'listen' && !listenOk()) {
      U.toast(HC.speech.unavailableReason(), 'warn', 7000);
      return false;
    }
    const pl = plan(cfg);
    if (!pl.items.length) return false;
    if (cfg.type !== 'custom') {
      db().settings.lastStudy = { mode: cfg.mode, type: cfg.type, lessons: cfg.lessons, size: cfg.size };
      HC.store.save();
    }
    S = { cfg, queue: buildQueue(cfg, pl.items), idx: 0, results: [], repeats: {}, answered: false, startedAt: Date.now(), wrongIds: new Set() };
    HC.app.guard = 'Прервать текущую тренировку? Прогресс по уже отвеченным словам сохранён.';
    renderCard();
    return true;
  }

  /* ---------- Экран настройки ---------- */
  function renderSetup(params = {}) {
    S = null;
    HC.app.guard = null;
    const cfg = Object.assign(defaultCfg(), db().settings.lastStudy || {});
    if (params.mode && MODES.some((m) => m.id === params.mode)) cfg.mode = params.mode;
    if (params.lesson) cfg.lessons = [Number(params.lesson)];
    if (cfg.mode === 'listen' && !listenOk()) cfg.mode = 'zh-ru';
    const selected = new Set(cfg.lessons);

    if (!db().words.length) {
      root.innerHTML = HC.ui.pageHead({ eyebrow: 'Обучение', title: 'Учить слова' }) +
        '<div class="card empty"><div class="empty-glyph">学</div><h3>Нет слов для обучения</h3><p>Сначала загрузите словарь или добавьте слова.</p>' +
        '<div class="row" style="justify-content:center;margin-top:14px"><a class="btn btn-primary" href="#/settings">Загрузить словарь учебника</a><a class="btn" href="#/import">Импорт слов</a></div></div>';
      return;
    }

    root.innerHTML =
      HC.ui.pageHead({ eyebrow: 'Обучение', title: 'Учить слова', lead: 'Выберите режим, уроки и тип занятия. Новые слова сначала показываются с переводом и примером, затем проверяются.' }) +
      '<section class="card"><div class="card-head"><h2>Режим</h2></div><div class="mode-grid" id="modes"></div>' +
      (listenOk() ? '' : '<div class="notice warn" style="margin-top:14px">' + HC.icon('alert') + '<div><b>Аудирование недоступно</b><span class="small">' + U.esc(HC.speech.unavailableReason()) + '</span></div></div>') +
      '</section>' +
      '<section class="card"><div class="card-head"><h2>Что повторяем</h2></div>' +
      '<div class="seg" id="types">' + TYPES.map((t) => '<button type="button" data-t="' + t.id + '">' + t.label + '</button>').join('') + '</div>' +
      '<div class="label" style="margin:18px 0 8px">Уроки</div><div class="chips" id="lessons"></div>' +
      '<div class="row" style="margin-top:18px"><label class="label" for="size">Карточек за раунд</label>' +
      '<select class="input" id="size" style="width:auto;min-height:38px">' + [10, 15, 20, 30, 50].map((n) => '<option' + (n === cfg.size ? ' selected' : '') + '>' + n + '</option>').join('') + '</select></div>' +
      '</section>' +
      '<section class="card"><div class="row-between"><div id="planInfo" class="muted"></div>' +
      '<button class="btn btn-primary btn-lg" id="start">' + HC.icon('play') + 'Начать</button></div></section>';

    const modesEl = U.$('#modes', root);
    const drawModes = () => {
      modesEl.innerHTML = MODES.map((m) => {
        const dis = m.id === 'listen' && !listenOk();
        return '<button type="button" class="mode-card" data-m="' + m.id + '" aria-pressed="' + (cfg.mode === m.id) + '"' + (dis ? ' disabled title="Нет китайского голоса"' : '') + '>' +
          '<span class="mode-ic">' + HC.icon(m.icon) + '</span><b>' + m.title + '</b><span>' + m.desc + '</span></button>';
      }).join('');
    };
    drawModes();
    modesEl.addEventListener('click', (e) => {
      const b = e.target.closest('[data-m]');
      if (!b || b.disabled) return;
      cfg.mode = b.dataset.m;
      drawModes();
    });

    const typesEl = U.$('#types', root);
    const drawTypes = () => U.$$('button', typesEl).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.t === cfg.type)));
    drawTypes();
    typesEl.addEventListener('click', (e) => {
      const b = e.target.closest('[data-t]');
      if (!b) return;
      cfg.type = b.dataset.t;
      drawTypes();
      updatePlan();
    });

    HC.ui.lessonChips(U.$('#lessons', root), selected, () => { cfg.lessons = Array.from(selected); updatePlan(); });
    U.$('#size', root).addEventListener('change', (e) => { cfg.size = Number(e.target.value); updatePlan(); });

    function updatePlan() {
      cfg.lessons = Array.from(selected);
      const pl = plan(cfg);
      const info = U.$('#planInfo', root);
      const startBtn = U.$('#start', root);
      let txt = 'В выбранных уроках: ' + U.words(pl.pool) + '. На повторение: <b>' + pl.due + '</b>. Новых: <b>' + pl.fresh + '</b>';
      if (cfg.type === 'smart') txt += ' (сегодня можно ещё ' + pl.newLeft + ')';
      txt += '.<br>В раунде: <b>' + U.words(pl.items.length) + '</b>.';
      if (!pl.items.length) {
        if (cfg.type === 'review') txt += ' Сейчас нечего повторять — выберите «Только новые» или «Практика».';
        else if (cfg.type === 'smart' && pl.fresh && !pl.newLeft) txt += ' Дневной лимит новых слов исчерпан — выберите «Только новые» или «Практика».';
        else if (cfg.type === 'smart') txt += ' Нечего повторять и нет новых слов — выберите «Практика всех слов».';
      }
      info.innerHTML = txt;
      startBtn.disabled = !pl.items.length;
    }
    updatePlan();

    U.$('#start', root).addEventListener('click', () => {
      cfg.lessons = Array.from(selected);
      if (!startSession(cfg)) U.toast('Нет слов для этого раунда', 'warn');
    });
  }

  /* ---------- Карточка ---------- */
  function topBar() {
    const total = S.queue.length;
    const pos = Math.min(S.idx + 1, total);
    return '<div class="study-top"><button class="icon-btn" id="quit" title="Завершить раунд" aria-label="Завершить раунд">' + HC.icon('x') + '</button>' +
      '<div class="bar"><span style="width:' + U.pct(S.idx, total) + '%"></span></div><span class="counter">' + pos + ' / ' + total + '</span></div>';
  }

  function renderCard() {
    if (!S) return;
    if (S.idx >= S.queue.length) return renderSummary();
    const item = S.queue[S.idx];
    const w = word(item.id);
    if (!w) { S.idx++; return renderCard(); }
    S.answered = false;
    S.hint = false;
    S.current = { item, w };
    let body = '';
    if (item.kind === 'intro') body = introHtml(w);
    else if (item.mode === 'zh-ru') body = choiceHtml(w, 'zh-ru');
    else if (item.mode === 'listen') body = choiceHtml(w, 'listen');
    else body = inputHtml(w, item.mode);
    root.innerHTML = '<div class="study-wrap view-enter">' + topBar() + body + '<div id="fb"></div></div>';
    U.$('#quit', root).addEventListener('click', () => { HC.app.guard = null; renderSummary(true); });
    bindCard(w, item);
  }

  function hzClass(t) { return Array.from(t).length > 3 ? 'q-hanzi long' : 'q-hanzi'; }

  function introHtml(w) {
    return '<div class="q-card intro-card"><div class="corner-left"><span class="new-flag">' + HC.icon('sparkle', 'ic-sm') + 'Новое слово</span></div>' +
      '<div class="corner">' + HC.ui.speakBtn(w.hanzi) + '</div>' +
      '<div class="q-label">' + U.esc(HC.ui.lessonShort(w.lesson)) + '</div>' +
      '<div class="' + hzClass(w.hanzi) + '">' + U.esc(w.hanzi) + '</div>' +
      '<div class="q-pinyin">' + U.esc(w.pinyin) + '</div>' +
      '<div class="q-ru">' + U.esc(w.ru) + '</div>' +
      (w.example ? '<div style="max-width:520px;margin:16px auto 0;text-align:left">' + HC.ui.exampleHtml(w) + '</div>' : '') +
      '</div><div class="answer-row" style="margin-top:16px"><button class="btn btn-primary btn-lg" id="next">Запомнил(а), проверить ' + HC.icon('arrow') + '</button></div>' +
      '<p class="hint-line" style="text-align:center"><span class="kbd">Enter</span> — дальше</p>';
  }

  function choiceHtml(w, mode) {
    const { options, correctIndex } = HC.quiz.choiceOptions(w, 'ru');
    S.current.options = options;
    S.current.correctIndex = correctIndex;
    let prompt;
    if (mode === 'listen') {
      prompt = '<div class="q-card"><div class="q-label">' + HC.icon('headphones', 'ic-sm') + 'Прослушайте и выберите значение</div>' +
        '<button class="big-play" id="play" aria-label="Прослушать">' + HC.icon('speaker') + '</button>' +
        '<div class="answer-row"><button class="btn btn-sm" id="replay">' + HC.icon('refresh', 'ic-sm') + 'Ещё раз <span class="kbd">Пробел</span></button>' +
        '<button class="btn btn-sm" id="slow">' + HC.icon('snail', 'ic-sm') + 'Медленно</button></div>' +
        '<div id="reveal" class="q-sub"></div></div>';
    } else {
      prompt = '<div class="q-card"><div class="corner">' + HC.ui.speakBtn(w.hanzi) + '</div>' +
        '<div class="q-label">Выберите перевод</div>' +
        '<div class="' + hzClass(w.hanzi) + '">' + U.esc(w.hanzi) + '</div>' +
        '<div class="q-pinyin">' + U.esc(w.pinyin) + '</div></div>';
    }
    return prompt + '<div class="options" id="opts">' +
      options.map((o, i) => '<button class="opt" data-i="' + i + '"><span class="kbd">' + (i + 1) + '</span><span class="opt-text">' + U.esc(o.text) + '</span></button>').join('') +
      '</div>';
  }

  function inputHtml(w, mode) {
    const isWrite = mode === 'write';
    return '<div class="q-card"><div class="q-label">' + (isWrite ? HC.icon('pen', 'ic-sm') + 'Напишите иероглифами' : HC.icon('keyboard', 'ic-sm') + 'Как это по-китайски?') + '</div>' +
      (isWrite ? '<div class="q-pinyin" style="font-size:30px;margin-bottom:6px">' + U.esc(w.pinyin) + '</div>' : '') +
      '<div class="q-ru">' + U.esc(w.ru) + '</div>' +
      '<div class="q-sub small">' + U.esc(HC.ui.lessonShort(w.lesson)) + '</div></div>' +
      '<div class="answer-box"><input class="input" id="ans" lang="zh-CN" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" placeholder="汉字" aria-label="Ваш ответ иероглифами"></div>' +
      '<div class="answer-row">' +
      '<button class="btn btn-primary" id="check">' + HC.icon('check') + 'Проверить</button>' +
      (isWrite ? '' : '<button class="btn" id="hint">' + HC.icon('lightbulb') + 'Подсказка</button>') +
      '<button class="btn btn-ghost" id="dunno">Не знаю</button></div>' +
      '<p class="hint-line" id="hintLine" style="text-align:center">Нужна китайская раскладка (пиньинь-ввод). <span class="kbd">Enter</span> — проверить</p>';
  }

  function bindCard(w, item) {
    if (item.kind === 'intro') {
      HC.srs.introduce(w);
      HC.store.save();
      if (db().settings.autoSpeak) HC.speech.speak(w.hanzi);
      U.$('#next', root).addEventListener('click', next);
      U.$('#next', root).focus();
      return;
    }
    if (item.mode === 'zh-ru' || item.mode === 'listen') {
      U.$('#opts', root).addEventListener('click', (e) => {
        const b = e.target.closest('.opt');
        if (b && !S.answered) chooseOption(Number(b.dataset.i));
      });
      if (item.mode === 'listen') {
        const play = (rate) => {
          const btn = U.$('#play', root);
          if (btn) btn.classList.add('playing');
          HC.ui.speak(w.hanzi, { rate, explicit: true }).then(() => { const b2 = U.$('#play', root); if (b2) b2.classList.remove('playing'); });
        };
        U.$('#play', root).addEventListener('click', () => play());
        U.$('#replay', root).addEventListener('click', () => play());
        U.$('#slow', root).addEventListener('click', () => play(0.5));
        setTimeout(() => play(), 250);
      }
    } else {
      const inp = U.$('#ans', root);
      inp.focus();
      U.$('#check', root).addEventListener('click', submitInput);
      U.$('#dunno', root).addEventListener('click', () => finishInput(false, ''));
      const h = U.$('#hint', root);
      if (h) h.addEventListener('click', () => {
        S.hint = true;
        U.$('#hintLine', root).innerHTML = 'Подсказка: <b style="color:var(--accent);font-size:18px">' + U.esc(w.pinyin) + '</b> (ответ с подсказкой засчитывается частично)';
        inp.focus();
      });
    }
  }

  /* ---------- Ответы ---------- */
  function chooseOption(i) {
    const { w, item, options, correctIndex } = S.current;
    S.answered = true;
    const ok = i === correctIndex;
    U.$$('.opt', root).forEach((b, bi) => {
      b.disabled = true;
      if (bi === correctIndex) b.classList.add('is-correct');
      else if (bi === i) b.classList.add('is-wrong');
      else b.classList.add('is-dim');
    });
    if (item.mode === 'listen') {
      const r = U.$('#reveal', root);
      if (r) r.innerHTML = '<div class="q-hanzi long" style="margin-top:6px">' + U.esc(w.hanzi) + '</div><div class="q-pinyin">' + U.esc(w.pinyin) + '</div>';
    }
    let explain = '';
    if (!ok) {
      const chosen = word(options[i].wordId);
      explain = '<p class="fb-explain">Вы выбрали «<b>' + U.esc(options[i].text) + '</b>»' +
        (chosen ? ' — это перевод слова <span class="hz" style="font-size:18px">' + U.esc(chosen.hanzi) + '</span> (' + U.esc(chosen.pinyin) + ')' : '') + '.</p>' +
        '<p class="fb-explain">Правильно: <span class="hz" style="font-size:18px">' + U.esc(w.hanzi) + '</span> — <b>' + U.esc(w.ru) + '</b>. Слово вернётся ещё раз в этом раунде.</p>';
    }
    grade(ok, explain);
  }

  function submitInput() {
    if (S.answered) return;
    const { w, item } = S.current;
    const inp = U.$('#ans', root);
    const val = inp.value;
    const res = HC.quiz.checkHanzi(w, val, { strict: item.mode === 'write' });
    const line = U.$('#hintLine', root);
    if (res.empty) {
      inp.classList.add('invalid');
      inp.focus();
      setTimeout(() => inp.classList.remove('invalid'), 600);
      return;
    }
    if (res.noHanzi) {
      line.innerHTML = res.pinyinTyped
        ? '<b style="color:var(--warn)">Вы ввели пиньинь.</b> Нужны иероглифы — выберите их в китайской раскладке.'
        : '<b style="color:var(--warn)">Ответ должен быть иероглифами.</b> Включите китайскую раскладку (пиньинь-ввод).';
      inp.focus();
      return;
    }
    finishInput(res.ok, val, res);
  }

  function finishInput(ok, val, res = {}) {
    const { w, item } = S.current;
    S.answered = true;
    const inp = U.$('#ans', root);
    if (inp) inp.disabled = true;
    U.$$('.answer-row button', root).forEach((b) => (b.disabled = true));
    let explain = '';
    if (ok && res.synonym) {
      explain = '<p class="fb-explain">Тоже верно: <span class="hz" style="font-size:18px">' + U.esc(res.synonym.hanzi) + '</span> (' + U.esc(res.synonym.pinyin) + ') имеет то же значение. В этой карточке ожидалось слово ниже.</p>';
    }
    if (!ok) {
      if (val) {
        explain += '<p class="fb-explain">Ваш ответ: ' + HC.quiz.diffHtml(w.hanzi, val) + '</p>';
        if (res.other) explain += '<p class="fb-explain"><span class="hz" style="font-size:18px">' + U.esc(res.other.hanzi) + '</span> (' + U.esc(res.other.pinyin) + ') означает «' + U.esc(res.other.ru) + '».</p>';
      }
      explain += '<p class="fb-explain">Правильное написание: <span class="hz" style="font-size:22px">' + U.esc(w.hanzi) + '</span>' + ((w.alt || []).length ? ' (также: ' + U.esc(w.alt.join(', ')) + ')' : '') + '</p>';
    }
    grade(ok, explain);
  }

  function grade(ok, explain) {
    const { w, item } = S.current;
    const g = ok ? (S.hint ? 'hard' : 'good') : 'again';
    HC.srs.answer(w, g);
    S.results.push({ id: w.id, ok, mode: item.mode });
    if (!ok) {
      S.wrongIds.add(w.id);
      const n = S.repeats[w.id] || 0;
      if (n < 2) {
        S.repeats[w.id] = n + 1;
        S.queue.splice(Math.min(S.idx + 4, S.queue.length), 0, { id: w.id, kind: 'quiz', mode: item.mode, retry: true });
      }
    }
    if (db().settings.autoSpeak && item.mode !== 'listen') HC.speech.speak(w.hanzi);
    const fb = U.$('#fb', root);
    fb.innerHTML = '<div class="feedback ' + (ok ? 'ok' : 'bad') + '">' +
      '<div class="fb-title">' + HC.icon(ok ? 'check' : 'x') + (ok ? (S.hint ? 'Верно, с подсказкой' : 'Верно!') : 'Ошибка') + '</div>' +
      '<div class="fb-word"><span class="hz">' + U.esc(w.hanzi) + '</span><span class="py">' + U.esc(w.pinyin) + '</span><span class="ru">' + U.esc(w.ru) + '</span>' + HC.ui.speakBtn(w.hanzi) + '</div>' +
      explain + HC.ui.exampleHtml(w) +
      '<div class="fb-actions"><button class="btn btn-primary" id="next">Дальше ' + HC.icon('arrow') + ' <span class="kbd" style="margin-left:4px">Enter</span></button></div></div>';
    U.$('#next', root).addEventListener('click', next);
    setTimeout(() => { const n = U.$('#next', root); if (n) n.focus({ preventScroll: true }); fb.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }, 30);
  }

  function next() {
    if (!S) return;
    HC.speech.stop();
    S.idx++;
    renderCard();
  }

  /* ---------- Итоги ---------- */
  function renderSummary(early) {
    HC.app.guard = null;
    HC.store.flush();
    if (!S) return renderSetup();
    const first = new Map();
    S.results.forEach((r) => { if (!first.has(r.id)) first.set(r.id, r.ok); });
    const total = first.size;
    const right = Array.from(first.values()).filter(Boolean).length;
    const pct = U.pct(right, total);
    const wrong = Array.from(S.wrongIds).map(word).filter(Boolean);
    const cfg = S.cfg;
    const dueLeft = HC.srs.dueWords(db().words).length;
    const title = !total ? 'Раунд прерван' : pct >= 90 ? 'Отлично!' : pct >= 70 ? 'Хороший результат' : pct >= 50 ? 'Неплохо, но есть над чем поработать' : 'Эти слова стоит повторить';
    root.innerHTML = '<div class="study-wrap view-enter"><div class="card summary">' +
      '<p class="eyebrow">' + (early ? 'Раунд завершён досрочно' : 'Раунд завершён') + '</p>' +
      (total ? '<div class="big" style="color:' + (pct >= 70 ? 'var(--ok)' : pct >= 50 ? 'var(--warn)' : 'var(--bad)') + '">' + pct + '%</div>' : '') +
      '<div class="grade">' + title + '</div>' +
      (total ? '<p class="muted" style="margin-top:6px">С первой попытки: ' + right + ' из ' + total + '. Осталось на повторение сегодня: ' + dueLeft + '.</p>' : '') +
      (wrong.length ? '<div style="margin-top:20px;text-align:left"><div class="label" style="margin-bottom:8px">Ошибки в этом раунде</div><div class="word-chips">' +
        wrong.map((w) => '<span class="word-chip" title="' + U.esc(w.ru) + '"><span class="hz">' + U.esc(w.hanzi) + '</span><small>' + U.esc(w.pinyin) + ' · ' + U.esc(w.ru.length > 18 ? w.ru.slice(0, 18) + '…' : w.ru) + '</small></span>').join('') +
        '</div></div>' : '') +
      '<div class="row" style="justify-content:center;margin-top:24px">' +
      '<button class="btn btn-primary" id="again">' + HC.icon('refresh') + 'Ещё раунд</button>' +
      (wrong.length ? '<button class="btn" id="redo">' + HC.icon('target') + 'Повторить ошибки</button>' : '') +
      '<button class="btn btn-ghost" id="setup">Настройки раунда</button>' +
      '<a class="btn btn-ghost" href="#/home">На главную</a></div></div></div>';
    U.$('#again', root).addEventListener('click', () => {
      const c = cfg.type === 'custom' ? Object.assign({}, cfg, { type: 'smart' }) : cfg;
      if (!startSession(Object.assign({}, c))) {
        U.toast('Сейчас нечего повторять. Выберите «Только новые» или «Практика».', 'warn');
        renderSetup();
      }
    });
    const redo = U.$('#redo', root);
    if (redo) redo.addEventListener('click', () => startSession({ mode: cfg.mode, type: 'custom', ids: wrong.map((w) => w.id), lessons: [], size: wrong.length }));
    U.$('#setup', root).addEventListener('click', () => renderSetup());
    S = null;
  }

  /* ---------- Клавиатура ---------- */
  function onKey(e) {
    if (!S || !S.current || U.anyModalOpen()) return;
    const tag = (e.target.tagName || '').toLowerCase();
    const inInput = tag === 'input' || tag === 'textarea';
    const { item } = S.current;
    if (e.key === 'Enter') {
      if (inInput && !S.answered) { e.preventDefault(); submitInput(); return; }
      const n = U.$('#next', root);
      if (n && (S.answered || item.kind === 'intro')) { e.preventDefault(); n.click(); }
      return;
    }
    if (inInput) return;
    if (!S.answered && item.kind === 'quiz' && (item.mode === 'zh-ru' || item.mode === 'listen') && /^[1-4]$/.test(e.key)) {
      e.preventDefault();
      chooseOption(Number(e.key) - 1);
      return;
    }
    if (e.key === ' ' && item.kind === 'quiz' && item.mode === 'listen') {
      e.preventDefault();
      const r = U.$('#replay', root);
      if (r) r.click();
    }
  }

  HC.views.study = {
    title: 'Учить',
    render(el, params) {
      root = el;
      keyHandler = onKey;
      document.addEventListener('keydown', keyHandler);
      if (!speechSub) {
        speechSub = true;
        let had = listenOk();
        let wasReady = HC.speech.ready;
        // Перерисовываем экран настройки, только если доступность китайского голоса изменилась.
        HC.speech.onChange(() => {
          const has = listenOk();
          if (has === had && wasReady === HC.speech.ready) return;
          had = has;
          wasReady = HC.speech.ready;
          if (root && !S && HC.app.current === 'study') renderSetup();
        });
      }
      if (params.start) {
        const cfg = Object.assign(defaultCfg(), db().settings.lastStudy || {}, { type: params.start });
        if (params.start === 'smart' || params.start === 'review') cfg.lessons = [];
        if (cfg.mode === 'listen' && !listenOk()) cfg.mode = 'zh-ru';
        if (startSession(cfg)) return;
        U.toast(params.start === 'review' ? 'Сейчас нет слов на повторение' : 'Нет слов для раунда — выберите другой тип занятия', 'warn');
      }
      renderSetup(params);
    },
    destroy() {
      document.removeEventListener('keydown', keyHandler);
      HC.speech.stop();
      S = null;
      root = null;
    },
  };
})();
