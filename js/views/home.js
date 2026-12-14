/* Главная страница: сводка, обратный отсчёт, «Сегодня нужно повторить». */
(function () {
  'use strict';
  const HC = window.HC;
  const U = HC.util;
  HC.views = HC.views || {};

  function greeting() {
    const h = new Date().getHours();
    if (h < 5) return 'Доброй ночи';
    if (h < 12) return 'Доброе утро';
    if (h < 18) return 'Добрый день';
    return 'Добрый вечер';
  }

  function daysText(days) {
    if (days == null) return { big: '—', small: 'дата экзамена не задана' };
    if (days > 0) return { big: days, small: U.plural(days, 'день', 'дня', 'дней') + ' до экзамена' };
    if (days === 0) return { big: '0', small: 'экзамен сегодня — удачи!' };
    return { big: '✓', small: 'экзамен прошёл ' + Math.abs(days) + ' ' + U.plural(Math.abs(days), 'день', 'дня', 'дней') + ' назад' };
  }

  HC.views.home = {
    title: 'Главная',
    render(root) {
      const db = HC.store.db;
      const words = db.words;
      const c = HC.srs.counts(words);
      const acc = HC.srs.accuracy(words);
      const ready = HC.srs.readiness(words);
      const days = U.daysUntil(db.settings.examDate);
      const dt = daysText(days);
      const due = HC.srs.dueWords(words);
      const today = HC.srs.todayStats();
      const streak = HC.srs.streakDays();
      const newLeftToday = Math.max(0, db.settings.newPerDay - today.newSeen);
      const neededPerDay = days > 0 ? Math.ceil(c.new / days) : c.new;
      const backupDays = db.settings.lastBackup ? Math.floor((Date.now() - db.settings.lastBackup) / U.DAY) : null;

      if (!words.length) {
        root.innerHTML =
          HC.ui.pageHead({ eyebrow: 'Подготовка к экзамену', title: greeting() + '!' }) +
          '<div class="card empty"><div class="empty-glyph">词</div><h3>База слов пуста</h3>' +
          '<p>Загрузите словарь учебника Developing Chinese 1 или добавьте свои слова.</p>' +
          '<div class="row" style="justify-content:center;margin-top:16px">' +
          '<button class="btn btn-primary" data-act="pack">' + HC.icon('download') + 'Загрузить словарь учебника</button>' +
          '<a class="btn" href="#/import">' + HC.icon('upload') + 'Импорт слов</a>' +
          '<a class="btn btn-ghost" href="#/dict?add=1">' + HC.icon('plus') + 'Добавить вручную</a></div></div>';
        root.querySelector('[data-act="pack"]').addEventListener('click', () => {
          const r = HC.store.installPack(HC.DC1);
          U.toast('Добавлено ' + U.words(r.added.length), 'ok');
          HC.app.refresh();
        });
        return;
      }

      const dueChips = due
        .slice(0, 18)
        .map((w) => '<a class="word-chip" href="#/dict?q=' + encodeURIComponent(w.hanzi) + '" title="' + U.esc(w.ru) + '"><span class="hz">' + U.esc(w.hanzi) + '</span><small>' + U.esc(w.pinyin) + '</small></a>')
        .join('');

      root.innerHTML =
        HC.ui.pageHead({ eyebrow: U.fmtDate(Date.now(), true) + ', ' + U.weekday(Date.now()).toLowerCase(), title: greeting() + '!' }) +
        '<section class="hero">' +
        '<div><h1>' + (due.length ? 'Сегодня ' + U.words(due.length) + ' на повторение' : c.new ? 'Пора выучить новые слова' : 'Всё повторено — отличная работа!') + '</h1>' +
        '<p class="lead">' +
        (days > 0 ? 'Чтобы успеть до экзамена, учите примерно <b>' + U.words(neededPerDay) + '</b> в день и не пропускайте повторения.' : 'Повторяйте слова каждый день — интервалы подстроятся под вашу память.') +
        '</p><div class="hero-actions">' +
        '<a class="btn btn-primary btn-lg" href="#/study?start=smart">' + HC.icon('play') + 'Начать обучение</a>' +
        '<a class="btn btn-lg" href="#/study">' + HC.icon('cards') + 'Выбрать режим</a>' +
        '</div></div>' +
        '<a class="countdown" href="#/settings" title="Изменить дату экзамена" style="text-decoration:none;color:inherit"><b>' + dt.big + '</b><span>' + dt.small + '</span></a>' +
        '</section>' +

        '<div class="kpis" style="margin-top:18px">' +
        kpi('Всего слов', c.total, U.plural(c.total, 'слово', 'слова', 'слов') + ' в базе', '#/dict', 'var(--muted)') +
        kpi('Выучено', c.learned, U.pct(c.learned, c.total) + '% базы', '#/dict?status=learned', 'var(--c-learned)') +
        kpi('На повторение', c.due, 'сегодня', '#/study?start=review', 'var(--c-due)') +
        kpi('Новые', c.new, 'ещё не изучались', '#/dict?status=new', 'var(--c-new)') +
        kpi('Изучаются', c.learning, 'в процессе', '#/dict?status=learning', 'var(--c-learning)') +
        kpi('Точность', acc.pct == null ? '—' : acc.pct + '%', acc.total ? acc.correct + ' из ' + acc.total + ' ответов' : 'пока нет ответов', '#/stats', 'var(--info)') +
        '</div>' +

        '<div class="grid grid-3" style="margin-top:16px">' +
        '<section class="card span-2"><div class="card-head"><div><h2>Сегодня нужно повторить</h2><p>' +
        (due.length ? 'Слова, срок повторения которых наступил' : 'Нет слов, ожидающих повторения') + '</p></div>' +
        (due.length ? '<a class="btn btn-soft" href="#/study?start=review">' + HC.icon('refresh') + 'Повторить ' + due.length + '</a>' : '') +
        '</div>' +
        (due.length
          ? '<div class="word-chips">' + dueChips + (due.length > 18 ? '<a class="word-chip" href="#/study?start=review"><span class="hz">+' + (due.length - 18) + '</span><small>ещё</small></a>' : '') + '</div>'
          : '<div class="empty" style="padding:18px"><div class="empty-glyph">好</div><p>' + (c.new ? 'Возьмите новые слова — их ещё ' + c.new + '.' : 'Все слова повторены.') + '</p>' +
            (c.new ? '<a class="btn btn-primary" style="margin-top:12px" href="#/study?start=new">' + HC.icon('plus') + 'Учить новые слова</a>' : '') + '</div>') +
        '</section>' +

        '<section class="card" style="display:flex;flex-direction:column;align-items:center;text-align:center;gap:12px">' +
        '<h2 style="align-self:flex-start">Готовность к экзамену</h2>' +
        HC.ui.ring(ready, 150, 13, 'var(--accent)', ready + '%', 'прогресс') +
        '<p class="muted small">Учитывает уровень знания каждого слова: «выучено» = 3 успешных повторения подряд в разные дни.</p>' +
        '<div style="width:100%">' + HC.charts.statusBar(c) + '</div>' +
        '</section>' +
        '</div>' +

        '<div class="grid grid-2" style="margin-top:16px">' +
        '<section class="card"><div class="card-head"><div><h2>План на сегодня</h2><p>Лимит новых слов: ' + db.settings.newPerDay + ' в день</p></div>' +
        (streak ? '<span class="badge warn plain">' + HC.icon('flame', 'ic-sm') + ' ' + streak + ' ' + U.plural(streak, 'день', 'дня', 'дней') + ' подряд</span>' : '') + '</div>' +
        planRow('Новые слова', today.newSeen, db.settings.newPerDay) +
        planRow('Ответы сегодня (сделано / вместе с оставшимися повторениями)', today.reviews, Math.max(1, today.reviews + due.length)) +
        '<p class="muted small" style="margin-top:12px">' +
        (newLeftToday > 0 && c.new ? 'Сегодня можно взять ещё <b>' + U.words(Math.min(newLeftToday, c.new)) + '</b>.' : c.new ? 'Лимит новых слов на сегодня выполнен. Можно увеличить его в настройках.' : 'Новых слов не осталось — повторяйте и проходите экзамены.') +
        '</p></section>' +

        '<section class="card"><div class="card-head"><div><h2>Проверьте себя</h2><p>Тест без подсказок и пиньиня, с таймером</p></div></div>' +
        '<div class="stack" style="gap:10px">' +
        '<a class="btn btn-block" href="#/exam">' + HC.icon('timer') + 'Пробный экзамен</a>' +
        '<a class="btn btn-block btn-ghost" href="#/stats">' + HC.icon('chart') + 'Статистика и сложные слова</a>' +
        '</div>' +
        (backupDays == null || backupDays >= 7
          ? '<div class="notice warn" style="margin-top:14px">' + HC.icon('shield') + '<div><b>Сделайте резервную копию</b><span class="small">' + (backupDays == null ? 'Копия ещё ни разу не сохранялась.' : 'Последняя копия — ' + backupDays + ' дн. назад.') + ' Данные хранятся только в этом браузере.</span>' +
            '<div style="margin-top:8px"><button class="btn btn-sm" data-act="backup">' + HC.icon('download', 'ic-sm') + 'Скачать копию</button></div></div></div>'
          : '') +
        '</section></div>';

      const b = root.querySelector('[data-act="backup"]');
      if (b) b.addEventListener('click', () => {
        U.download('hanyu-chongci-backup-' + U.dayKey() + '.json', HC.store.exportData());
        U.toast('Резервная копия сохранена', 'ok');
        HC.app.refresh();
      });
    },
  };

  function kpi(label, value, sub, href, color) {
    return '<a class="kpi" href="' + href + '"><span class="kpi-label"><span class="swatch" style="--c:' + color + '"></span>' + label + '</span>' +
      '<span class="kpi-value">' + value + '</span><span class="kpi-sub">' + sub + '</span></a>';
  }
  function planRow(label, done, total) {
    const p = U.pct(Math.min(done, total), total);
    return '<div style="margin-top:10px"><div class="row-between small"><span>' + label + '</span><b class="tnum">' + done + ' / ' + total + '</b></div>' +
      '<div class="bar' + (p >= 100 ? ' ok' : '') + '" style="margin-top:6px"><span style="width:' + p + '%"></span></div></div>';
  }
})();
