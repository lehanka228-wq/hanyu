/* Экзаменационный режим: случайные слова, без подсказок и пиньиня, разные типы вопросов, таймер, разбор ошибок. */
(function () {
  'use strict';
  const HC = window.HC;
  const U = HC.util;
  HC.views = HC.views || {};

  const TYPES = [
    { id: 'zh-ru', title: 'Иероглифы → перевод', desc: 'выбор из 4 вариантов' },
    { id: 'ru-zh', title: 'Перевод → иероглифы', desc: 'выбор из 4 вариантов' },
    { id: 'write', title: 'Написать иероглифы', desc: 'ввод с клавиатуры' },
    { id: 'listen', title: 'Аудирование', desc: 'на слух, выбор перевода' },
  ];
  const TYPE_NAME = { 'zh-ru': 'Иероглифы → перевод', 'ru-zh': 'Перевод → иероглифы', write: 'Написание', listen: 'Аудирование' };

  let root = null;
  let E = null; // текущий экзамен
  let timerId = null;
  let keyHandler = null;
  let lastResult = null;
  let speechSub = false;
  let speechReady = false;
  let lastShown = false; // показаны результаты — не перерисовывать экран

  const db = () => HC.store.db;
  const word = (id) => HC.store.getWord(id);

  function defaultCfg() {
    return { count: 20, minutes: 10, lessons: [], types: ['zh-ru', 'ru-zh', 'write'].concat(HC.speech.hasChinese() ? ['listen'] : []) };
  }

  /* ---------- Настройка ---------- */
  function renderSetup() {
    stopTimer();
    E = null;
    lastShown = false;
    HC.app.guard = null;
    const cfg = Object.assign(defaultCfg(), db().settings.lastExam || {});
    cfg.types = cfg.types.filter((t) => t !== 'listen' || HC.speech.hasChinese());
    if (!cfg.types.length) cfg.types = ['zh-ru'];
    const selected = new Set(cfg.lessons);
    const hist = db().exams.slice(-5).reverse();

    root.innerHTML =
      HC.ui.pageHead({ eyebrow: 'Экзамен', title: 'Пробный экзамен', lead: 'Слова выбираются случайно из всей базы или выбранных уроков. Пиньинь и подсказки не показываются, ответы проверяются после завершения.' }) +
      (db().words.length < 4 ? '<div class="notice warn">' + HC.icon('alert') + '<div><b>Слишком мало слов</b>Для экзамена нужно минимум 4 слова в базе.</div></div>' : '') +
      '<div class="grid grid-3"><section class="card span-2">' +
      '<div class="form-grid">' +
      '<div class="field"><label for="cnt">Количество вопросов</label><select class="input" id="cnt">' + [10, 20, 30, 40, 50, 100].map((n) => '<option' + (n === cfg.count ? ' selected' : '') + '>' + n + '</option>').join('') + '</select></div>' +
      '<div class="field"><label for="min">Время, минут</label><select class="input" id="min">' + [3, 5, 10, 15, 20, 30, 45, 60].map((n) => '<option' + (n === cfg.minutes ? ' selected' : '') + '>' + n + '</option>').join('') + '</select></div>' +
      '</div>' +
      '<div class="label" style="margin:18px 0 8px">Типы вопросов</div><div class="mode-grid" id="types"></div>' +
      (HC.speech.hasChinese() ? '' : '<p class="small muted" style="margin-top:8px">Аудирование недоступно: ' + U.esc(HC.speech.unavailableReason()) + '</p>') +
      '<div class="label" style="margin:18px 0 8px">Уроки</div><div class="chips" id="lessons"></div>' +
      '<div class="row-between" style="margin-top:22px"><span class="muted small" id="info"></span><button class="btn btn-primary btn-lg" id="go">' + HC.icon('timer') + 'Начать экзамен</button></div>' +
      '</section>' +
      '<section class="card"><h2 style="margin-bottom:12px">Последние попытки</h2>' +
      (hist.length
        ? '<div class="stack" style="gap:8px">' + hist.map((h) => '<div class="row-between" style="padding:10px 12px;border-radius:12px;background:var(--surface-2)"><span class="small">' + U.fmtDateTime(h.date) + '<br><span class="muted">' + h.total + ' вопр. · ' + U.fmtDuration(h.duration) + '</span></span><b style="font-size:20px;color:' + (h.pct >= 75 ? 'var(--ok)' : h.pct >= 50 ? 'var(--warn)' : 'var(--bad)') + '">' + h.pct + '%</b></div>').join('') + '</div>'
        : '<p class="muted small">Здесь появятся результаты ваших экзаменов.</p>') +
      (lastResult ? '<button class="btn btn-block" style="margin-top:12px" id="showLast">Разбор последней попытки</button>' : '') +
      '</section></div>';

    const typesEl = U.$('#types', root);
    const drawTypes = () => {
      typesEl.innerHTML = TYPES.map((t) => {
        const dis = t.id === 'listen' && !HC.speech.hasChinese();
        return '<button type="button" class="mode-card" data-t="' + t.id + '" aria-pressed="' + cfg.types.includes(t.id) + '"' + (dis ? ' disabled' : '') + '><b>' + t.title + '</b><span>' + t.desc + '</span></button>';
      }).join('');
    };
    drawTypes();
    typesEl.addEventListener('click', (e) => {
      const b = e.target.closest('[data-t]');
      if (!b || b.disabled) return;
      const t = b.dataset.t;
      if (cfg.types.includes(t)) { if (cfg.types.length > 1) cfg.types = cfg.types.filter((x) => x !== t); else U.toast('Нужен хотя бы один тип вопросов', 'warn'); }
      else cfg.types.push(t);
      drawTypes();
    });
    const info = () => {
      const p = poolFor(Array.from(selected));
      U.$('#info', root).textContent = 'Доступно слов: ' + p.length + (p.length < cfg.count ? ' — вопросов будет ' + p.length : '');
      U.$('#go', root).disabled = p.length < 4;
    };
    HC.ui.lessonChips(U.$('#lessons', root), selected, info);
    U.$('#cnt', root).addEventListener('change', (e) => { cfg.count = Number(e.target.value); info(); });
    U.$('#min', root).addEventListener('change', (e) => (cfg.minutes = Number(e.target.value)));
    info();
    U.$('#go', root).addEventListener('click', () => {
      cfg.lessons = Array.from(selected);
      db().settings.lastExam = { count: cfg.count, minutes: cfg.minutes, lessons: cfg.lessons, types: cfg.types };
      HC.store.save();
      const words = U.sample(poolFor(cfg.lessons), cfg.count);
      start(words.map((w) => ({ wordId: w.id, type: cfg.types[Math.floor(Math.random() * cfg.types.length)] })), cfg.minutes * 60, cfg);
    });
    const sl = U.$('#showLast', root);
    if (sl) sl.addEventListener('click', () => renderResults(lastResult));
  }

  function poolFor(lessons) {
    const set = new Set(lessons || []);
    return db().words.filter((w) => !set.size || set.has(w.lesson));
  }

  /* ---------- Проведение ---------- */
  function start(specs, seconds, cfg) {
    if (specs.length < 1) { U.toast('Нет слов для экзамена', 'warn'); return; }
    const questions = specs.map((s) => {
      const w = word(s.wordId);
      const q = { wordId: s.wordId, type: s.type, answer: null, correct: false, answered: false };
      if (s.type === 'zh-ru' || s.type === 'listen') Object.assign(q, HC.quiz.choiceOptions(w, 'ru'));
      if (s.type === 'ru-zh') Object.assign(q, HC.quiz.choiceOptions(w, 'hanzi'));
      return q;
    });
    E = { questions, idx: 0, seconds, startedAt: Date.now(), endAt: Date.now() + seconds * 1000, cfg };
    HC.app.guard = 'Экзамен ещё идёт. Выйти? Результат не будет сохранён.';
    startTimer();
    drawQuestion();
  }

  function startTimer() {
    stopTimer();
    timerId = setInterval(() => {
      if (!E) return stopTimer();
      const left = Math.max(0, Math.round((E.endAt - Date.now()) / 1000));
      const t = U.$('#timer', root);
      if (t) {
        t.querySelector('span').textContent = U.fmtDuration(left);
        t.classList.toggle('low', left <= 30);
      }
      if (left <= 0) {
        U.toast('Время вышло', 'warn');
        finish(true);
      }
    }, 250);
  }
  function stopTimer() { if (timerId) clearInterval(timerId); timerId = null; }

  function drawQuestion() {
    if (!E) return;
    if (E.idx >= E.questions.length) return finish(false);
    const q = E.questions[E.idx];
    const w = word(q.wordId);
    if (!w) { E.idx++; return drawQuestion(); }
    const left = Math.max(0, Math.round((E.endAt - Date.now()) / 1000));
    const dots = E.questions.map((x, i) => '<i class="' + (i === E.idx ? 'cur' : x.answered ? 'done' : '') + '"></i>').join('');
    let body = '';
    if (q.type === 'zh-ru') {
      body = '<div class="q-card"><div class="q-label">Выберите перевод</div><div class="q-hanzi' + (Array.from(w.hanzi).length > 3 ? ' long' : '') + '">' + U.esc(w.hanzi) + '</div></div>' + optionsHtml(q, false);
    } else if (q.type === 'ru-zh') {
      body = '<div class="q-card"><div class="q-label">Выберите иероглифы</div><div class="q-ru">' + U.esc(w.ru) + '</div></div>' + optionsHtml(q, true);
    } else if (q.type === 'listen') {
      body = '<div class="q-card"><div class="q-label">Прослушайте и выберите перевод</div><button class="big-play" id="play" aria-label="Прослушать">' + HC.icon('speaker') + '</button>' +
        '<div class="answer-row"><button class="btn btn-sm" id="replay">' + HC.icon('refresh', 'ic-sm') + 'Ещё раз</button></div></div>' + optionsHtml(q, false);
    } else {
      body = '<div class="q-card"><div class="q-label">Напишите иероглифами</div><div class="q-ru">' + U.esc(w.ru) + '</div></div>' +
        '<div class="answer-box"><input class="input" id="ans" lang="zh-CN" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" placeholder="汉字" aria-label="Ответ"></div>' +
        '<div class="answer-row"><button class="btn btn-primary" id="submit">' + HC.icon('check') + 'Ответить</button></div>' +
        '<p class="hint-line" id="hintLine" style="text-align:center"></p>';
    }
    root.innerHTML = '<div class="study-wrap view-enter"><div class="exam-top">' +
      '<span class="timer" id="timer">' + HC.icon('timer') + '<span>' + U.fmtDuration(left) + '</span></span>' +
      '<div class="qdots">' + dots + '</div>' +
      '<span class="counter muted small tnum">' + (E.idx + 1) + ' / ' + E.questions.length + '</span></div>' +
      body +
      '<div class="row-between" style="margin-top:18px"><button class="btn btn-ghost btn-sm" id="finish">Завершить досрочно</button>' +
      '<button class="btn btn-sm" id="skip">Пропустить ' + HC.icon('arrow', 'ic-sm') + '</button></div></div>';

    U.$('#finish', root).addEventListener('click', async () => {
      const unanswered = E.questions.filter((x) => !x.answered).length;
      if (await U.confirm('Завершить экзамен?', 'Без ответа осталось вопросов: ' + unanswered + '. Они будут засчитаны как ошибки.', { okLabel: 'Завершить' })) finish(false);
    });
    U.$('#skip', root).addEventListener('click', () => answer(null));
    const opts = U.$('#opts', root);
    if (opts) opts.addEventListener('click', (e) => {
      const b = e.target.closest('.opt');
      if (b) answer(Number(b.dataset.i));
    });
    if (q.type === 'listen') {
      const play = () => HC.ui.speak(w.hanzi, { explicit: true });
      U.$('#play', root).addEventListener('click', play);
      U.$('#replay', root).addEventListener('click', play);
      setTimeout(play, 250);
    }
    if (q.type === 'write') {
      const inp = U.$('#ans', root);
      inp.focus();
      U.$('#submit', root).addEventListener('click', () => submitWrite());
    }
  }

  function optionsHtml(q, hz) {
    return '<div class="options" id="opts">' + q.options.map((o, i) =>
      '<button class="opt" data-i="' + i + '"><span class="kbd">' + (i + 1) + '</span><span class="opt-text' + (hz ? ' hz' : '') + '">' + U.esc(o.text) + '</span></button>').join('') + '</div>';
  }

  function submitWrite() {
    const inp = U.$('#ans', root);
    const val = inp.value.trim();
    if (!val) { inp.focus(); return; }
    if (!U.hasHanzi(val)) {
      U.$('#hintLine', root).innerHTML = '<b style="color:var(--warn)">Ответ должен быть иероглифами.</b> Включите китайскую раскладку.';
      inp.focus();
      return;
    }
    answer(val);
  }

  function answer(val) {
    if (!E) return;
    const q = E.questions[E.idx];
    if (!q || q.answered) return;
    const w = word(q.wordId);
    q.answered = true;
    q.answer = val;
    if (val == null) q.correct = false;
    else if (q.type === 'write') q.correct = !!(w && HC.quiz.checkHanzi(w, val, { strict: false }).ok);
    else q.correct = val === q.correctIndex;
    if (q.type !== 'write' && val != null) {
      const btn = U.$('.opt[data-i="' + val + '"]', root);
      if (btn) btn.style.borderColor = 'var(--accent)';
      setTimeout(() => { E && (E.idx++, drawQuestion()); }, 160);
    } else {
      E.idx++;
      drawQuestion();
    }
  }

  function finish(timeout) {
    if (!E) return;
    stopTimer();
    HC.speech.stop();
    HC.app.guard = null;
    const qs = E.questions;
    const correct = qs.filter((q) => q.correct).length;
    const duration = Math.min(E.seconds, Math.round((Date.now() - E.startedAt) / 1000));
    const pct = U.pct(correct, qs.length);
    // Ошибочные слова отправляются в ближайшее повторение.
    const wrongIds = Array.from(new Set(qs.filter((q) => !q.correct).map((q) => q.wordId)));
    wrongIds.forEach((id) => { const w = word(id); if (w) HC.srs.answer(w, 'again'); });
    db().exams.push({ date: Date.now(), total: qs.length, correct, pct, duration, timeout: !!timeout, lessons: E.cfg.lessons || [] });
    if (db().exams.length > 100) db().exams = db().exams.slice(-100);
    HC.store.flush();
    lastResult = { questions: qs, correct, pct, duration, timeout, seconds: E.seconds, cfg: E.cfg };
    E = null;
    renderResults(lastResult);
  }

  /* ---------- Результаты ---------- */
  function answerText(q, w) {
    if (q.answer == null) return '<span class="muted">нет ответа</span>';
    if (q.type === 'write') return '<span class="hz yours">' + U.esc(q.answer) + '</span>';
    const o = q.options[q.answer];
    return '<span class="yours' + (q.type === 'ru-zh' ? ' hz' : '') + '">' + U.esc(o ? o.text : '') + '</span>';
  }

  function renderResults(r) {
    lastShown = true;
    const grade = r.pct >= 90 ? 'Отлично' : r.pct >= 75 ? 'Хорошо' : r.pct >= 60 ? 'Удовлетворительно' : 'Нужно повторить';
    const color = r.pct >= 75 ? 'var(--ok)' : r.pct >= 60 ? 'var(--warn)' : 'var(--bad)';
    const wrong = r.questions.filter((q) => !q.correct);
    const byType = {};
    r.questions.forEach((q) => { const t = (byType[q.type] = byType[q.type] || { c: 0, n: 0 }); t.n++; if (q.correct) t.c++; });
    root.innerHTML = HC.ui.pageHead({ eyebrow: 'Экзамен', title: 'Результаты' }) +
      '<div class="grid grid-3"><section class="card summary span-2" style="padding:28px">' +
      '<div class="big" style="color:' + color + '">' + r.pct + '%</div><div class="grade">' + grade + '</div>' +
      '<p class="muted" style="margin-top:6px">Верно ' + r.correct + ' из ' + r.questions.length + ' · время ' + U.fmtDuration(r.duration) + ' из ' + U.fmtDuration(r.seconds) + (r.timeout ? ' · время истекло' : '') + '</p>' +
      '<div class="row" style="justify-content:center;margin-top:20px">' +
      (wrong.length ? '<button class="btn btn-primary" id="retry">' + HC.icon('refresh') + 'Пройти ошибки заново (' + wrong.length + ')</button>' : '') +
      '<button class="btn" id="new">Новый экзамен</button>' +
      (wrong.length ? '<a class="btn btn-ghost" href="#/study?start=review">Повторить в тренировке</a>' : '') + '</div>' +
      (wrong.length ? '<p class="small muted" style="margin-top:12px">Слова с ошибками добавлены в ближайшее повторение.</p>' : '') +
      '</section><section class="card"><h2 style="margin-bottom:12px">По типам вопросов</h2>' +
      HC.charts.hbars(Object.keys(byType).map((t) => ({ name: TYPE_NAME[t], value: U.pct(byType[t].c, byType[t].n), label: byType[t].c + '/' + byType[t].n, ok: U.pct(byType[t].c, byType[t].n) >= 75 }))) +
      '</section></div>' +
      '<section class="card" style="margin-top:16px"><div class="card-head"><div><h2>Список ошибок</h2><p>' + (wrong.length ? 'Ваш ответ зачёркнут, правильный — справа' : 'Ошибок нет — превосходно!') + '</p></div></div>' +
      (wrong.length ? '<div class="err-list">' + wrong.map((q) => {
        const w = word(q.wordId);
        if (!w) return '';
        return '<div class="err-item"><div><div class="small muted">' + TYPE_NAME[q.type] + ' · ' + U.esc(HC.ui.lessonShort(w.lesson)) + '</div>' +
          '<div>Ваш ответ: ' + answerText(q, w) + '</div></div>' +
          '<div style="text-align:right"><span class="hz">' + U.esc(w.hanzi) + '</span> ' + HC.ui.speakBtn(w.hanzi) + '<div class="small"><b style="color:var(--accent)">' + U.esc(w.pinyin) + '</b> · ' + U.esc(w.ru) + '</div></div></div>';
      }).join('') + '</div>' : '') +
      '</section>';
    const rt = U.$('#retry', root);
    if (rt) rt.addEventListener('click', () => {
      const secs = Math.max(60, Math.round((r.seconds * wrong.length) / r.questions.length));
      start(wrong.map((q) => ({ wordId: q.wordId, type: q.type })), secs, Object.assign({}, r.cfg));
    });
    U.$('#new', root).addEventListener('click', renderSetup);
  }

  function onKey(e) {
    if (!E || U.anyModalOpen()) return;
    const tag = (e.target.tagName || '').toLowerCase();
    if (tag === 'input') {
      if (e.key === 'Enter') { e.preventDefault(); submitWrite(); }
      return;
    }
    const q = E.questions[E.idx];
    if (q && q.type !== 'write' && /^[1-4]$/.test(e.key)) { e.preventDefault(); answer(Number(e.key) - 1); }
  }

  HC.views.exam = {
    title: 'Экзамен',
    render(el) {
      root = el;
      keyHandler = onKey;
      document.addEventListener('keydown', keyHandler);
      if (!speechSub) {
        speechSub = true;
        let had = HC.speech.hasChinese();
        HC.speech.onChange(() => {
          const has = HC.speech.hasChinese();
          const wasReady = speechReady;
          speechReady = HC.speech.ready;
          if (has === had && wasReady === speechReady) return;
          had = has;
          if (root && !E && !lastShown && HC.app.current === 'exam') renderSetup();
        });
      }
      lastShown = false;
      speechReady = HC.speech.ready;
      renderSetup();
    },
    destroy() {
      stopTimer();
      document.removeEventListener('keydown', keyHandler);
      HC.speech.stop();
      E = null;
      root = null;
    },
  };
})();
