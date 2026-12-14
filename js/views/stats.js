/* Статистика: итоги, динамика за 7 дней, сложные слова, успешные уроки, история экзаменов. */
(function () {
  'use strict';
  const HC = window.HC;
  const U = HC.util;
  HC.views = HC.views || {};

  HC.views.stats = {
    title: 'Статистика',
    render(root) {
      const db = HC.store.db;
      const words = db.words;
      const c = HC.srs.counts(words);
      const acc = HC.srs.accuracy(words);
      const streak = HC.srs.streakDays();

      // Последние 7 дней
      const days = [];
      for (let i = 6; i >= 0; i--) {
        const d = new Date(Date.now() - i * U.DAY);
        const s = db.stats.daily[U.dayKey(d)] || { reviews: 0, correct: 0, wrong: 0, newSeen: 0 };
        days.push({ d, s });
      }
      const week = days.reduce((a, x) => ({ r: a.r + x.s.reviews, c: a.c + x.s.correct, w: a.w + x.s.wrong, n: a.n + x.s.newSeen }), { r: 0, c: 0, w: 0, n: 0 });
      const chart = HC.charts.stackedBars(days.map(({ d, s }) => ({
        label: U.weekday(d),
        sub: d.getDate() + '.' + U.pad(d.getMonth() + 1),
        parts: [
          { v: s.correct, color: 'var(--ok)', name: 'верно' },
          { v: s.wrong, color: 'var(--bad)', name: 'ошибки' },
        ],
      })));

      // Сложные слова
      const hard = words
        .filter((w) => w.stats.wrong > 0)
        .map((w) => ({ w, score: w.stats.wrong * 2 - w.stats.correct * 0.5 + w.srs.lapses, rate: U.pct(w.stats.wrong, w.stats.wrong + w.stats.correct) }))
        .sort((a, b) => b.score - a.score || b.rate - a.rate)
        .slice(0, 10);

      // Уроки
      const lessonMap = new Map();
      words.forEach((w) => {
        const k = w.lesson == null ? 'none' : w.lesson;
        const L = lessonMap.get(k) || { n: w.lesson, c: 0, t: 0, total: 0, learned: 0 };
        L.c += w.stats.correct;
        L.t += w.stats.correct + w.stats.wrong;
        L.total++;
        if (HC.srs.status(w) === 'learned') L.learned++;
        lessonMap.set(k, L);
      });
      const lessons = Array.from(lessonMap.values());
      const best = lessons.filter((l) => l.t >= 5).map((l) => Object.assign(l, { pct: U.pct(l.c, l.t) })).sort((a, b) => b.pct - a.pct || b.t - a.t).slice(0, 8);
      const coverage = lessons.sort((a, b) => (a.n ?? 999) - (b.n ?? 999));

      root.innerHTML =
        HC.ui.pageHead({ eyebrow: 'Статистика', title: 'Ваш прогресс', lead: 'Все показатели считаются по ответам в тренировках. Ошибки на экзамене тоже отправляют слово на повторение.' }) +
        '<div class="kpis">' +
        k('Выучено слов', c.learned, 'из ' + c.total, 'var(--c-learned)') +
        k('Всего повторений', db.stats.totalReviews, 'ответов за всё время', 'var(--info)') +
        k('Правильных ответов', acc.pct == null ? '—' : acc.pct + '%', acc.total ? acc.correct + ' из ' + acc.total : 'пока нет данных', 'var(--ok)') +
        k('Повторить сегодня', c.due, U.plural(c.due, 'слово', 'слова', 'слов'), 'var(--c-due)') +
        k('Дней подряд', streak, streak ? 'не прерывайте серию' : 'начните сегодня', 'var(--warn)') +
        '</div>' +

        '<div class="grid grid-3" style="margin-top:16px">' +
        '<section class="card span-2"><div class="card-head"><div><h2>Последние 7 дней</h2><p>Ответов: ' + week.r + ' · верно ' + U.pct(week.c, week.c + week.w) + '% · новых слов: ' + week.n + '</p></div>' +
        '<div class="legend" style="margin:0"><span><i style="background:var(--ok)"></i>верно</span><span><i style="background:var(--bad)"></i>ошибки</span></div></div>' +
        (week.r ? chart : '<div class="empty"><div class="empty-glyph">练</div><p>За неделю ещё нет ответов — начните тренировку.</p></div>') +
        '</section>' +
        '<section class="card"><h2 style="margin-bottom:14px">Распределение слов</h2>' + HC.charts.statusBar(c) +
        '<div style="display:flex;justify-content:center;margin-top:18px">' + HC.ui.ring(U.pct(c.learned, c.total), 140, 12, 'var(--c-learned)', U.pct(c.learned, c.total) + '%', 'выучено') + '</div></section>' +
        '</div>' +

        '<div class="grid grid-2" style="margin-top:16px">' +
        '<section class="card"><div class="card-head"><div><h2>Самые сложные слова</h2><p>Больше всего ошибок</p></div>' +
        (hard.length ? '<button class="btn btn-sm btn-soft" id="drill">' + HC.icon('target', 'ic-sm') + 'Тренировать</button>' : '') + '</div>' +
        (hard.length
          ? '<div class="hard-list">' + hard.map(({ w, rate }) => '<div class="hard-item"><span class="hz">' + U.esc(w.hanzi) + '</span><div style="min-width:0"><b style="color:var(--accent)">' + U.esc(w.pinyin) + '</b><div class="small" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + U.esc(w.ru) + '</div></div>' +
              '<div style="text-align:right" class="small"><span class="badge bad plain">✗ ' + w.stats.wrong + '</span><div class="muted" style="margin-top:4px">ошибок ' + rate + '%</div></div></div>').join('') + '</div>'
          : '<p class="muted small">Пока нет слов с ошибками.</p>') +
        '</section>' +
        '<section class="card"><div class="card-head"><div><h2>Самые успешные уроки</h2><p>Доля верных ответов (от 5 ответов)</p></div></div>' +
        (best.length ? HC.charts.hbars(best.map((l) => ({ name: HC.ui.lessonShort(l.n), title: HC.ui.lessonLabel(l.n), value: l.pct, label: l.pct + '%', ok: l.pct >= 75 }))) : '<p class="muted small">Ответьте хотя бы на 5 вопросов по уроку.</p>') +
        '</section></div>' +

        '<section class="card" style="margin-top:16px"><div class="card-head"><div><h2>Прогресс по урокам</h2><p>Доля выученных слов в каждом уроке</p></div></div>' +
        HC.charts.hbars(coverage.map((l) => ({ name: HC.ui.lessonShort(l.n), title: HC.ui.lessonLabel(l.n), value: U.pct(l.learned, l.total), label: l.learned + '/' + l.total, color: 'var(--c-learned)' }))) +
        '</section>' +

        '<section class="card" style="margin-top:16px"><div class="card-head"><div><h2>История экзаменов</h2><p>' + (db.exams.length ? 'Попыток: ' + db.exams.length : 'Пока нет попыток') + '</p></div><a class="btn btn-sm" href="#/exam">' + HC.icon('timer', 'ic-sm') + 'Пройти экзамен</a></div>' +
        (db.exams.length ? HC.charts.stackedBars(db.exams.slice(-10).map((e) => ({ label: e.pct + '%', sub: new Date(e.date).getDate() + '.' + U.pad(new Date(e.date).getMonth() + 1), parts: [{ v: e.correct, color: 'var(--ok)', name: 'верно' }, { v: e.total - e.correct, color: 'var(--bad)', name: 'ошибки' }] })), { height: 200 }) : '') +
        '</section>';

      const drill = U.$('#drill', root);
      if (drill) drill.addEventListener('click', () => {
        // Сложные слова отправляются в ближайшее повторение и сразу открывается тренировка.
        hard.forEach(({ w }) => { if (w.srs.state !== 'new') w.srs.due = Math.min(w.srs.due, Date.now()); });
        HC.store.save();
        location.hash = '#/study?start=review';
      });
    },
  };

  function k(label, value, sub, color) {
    return '<div class="kpi"><span class="kpi-label"><span class="swatch" style="--c:' + color + '"></span>' + label + '</span><span class="kpi-value">' + value + '</span><span class="kpi-sub">' + sub + '</span></div>';
  }
})();
