/* Настройки: дата экзамена, лимиты, тема, голос, наборы слов, резервные копии, сброс. */
(function () {
  'use strict';
  const HC = window.HC;
  const U = HC.util;
  HC.views = HC.views || {};

  let root = null;
  let speechSub = false;

  function render(el) {
    root = el;
    if (!speechSub) {
      speechSub = true;
      let sig = '';
      HC.speech.onChange(() => {
        const s = HC.speech.ready + ':' + HC.speech.zhVoices.length;
        if (s === sig) return;
        sig = s;
        const active = document.activeElement;
        // Перерисовываем, только если пользователь не редактирует поле.
        if (root && HC.app.current === 'settings' && !(active && root.contains(active) && /INPUT|SELECT/.test(active.tagName))) render(root);
      });
    }
    const db = HC.store.db;
    const s = db.settings;
    const days = U.daysUntil(s.examDate);
    const c = HC.srs.counts(db.words);
    const recommended = days > 0 ? Math.ceil(c.new / days) : null;
    const dcCount = HC.store.countBySource('dc1');
    const dcTotal = HC.store.packWords(HC.DC1).length;
    const demoCount = HC.store.countBySource('demo');
    const zh = HC.speech.zhVoices;
    const verified = HC.DC1.lessons.filter((l) => l.verified).map((l) => l.n);

    root.innerHTML =
      HC.ui.pageHead({ eyebrow: 'Настройки', title: 'Настройки и данные' }) +
      '<div class="grid grid-2">' +

      '<section class="card"><h2 style="margin-bottom:14px">Подготовка к экзамену</h2><div class="stack" style="gap:14px">' +
      '<div class="field"><label for="exam">Дата экзамена</label><input class="input" type="date" id="exam" value="' + U.esc(s.examDate || '') + '">' +
      '<span class="hint">' + (days == null ? 'Не задана' : days > 0 ? 'Осталось ' + days + ' ' + U.plural(days, 'день', 'дня', 'дней') + '. Интервалы повторения ограничиваются так, чтобы слова успели повториться до экзамена.' : days === 0 ? 'Экзамен сегодня' : 'Дата прошла') + '</span></div>' +
      '<div class="field"><label for="npd">Новых слов в день</label><input class="input" type="number" id="npd" min="1" max="300" value="' + s.newPerDay + '">' +
      '<span class="hint">' + (recommended != null ? 'Рекомендуется не меньше <b>' + recommended + '</b>, чтобы пройти все ' + c.new + ' новых слов до экзамена.' : '') + '</span></div>' +
      '<div class="field"><label for="ssz">Карточек в раунде по умолчанию</label><select class="input" id="ssz">' + [10, 15, 20, 30, 50].map((n) => '<option' + (n === s.sessionSize ? ' selected' : '') + '>' + n + '</option>').join('') + '</select></div>' +
      '</div></section>' +

      '<section class="card"><h2 style="margin-bottom:14px">Внешний вид и звук</h2><div class="stack" style="gap:14px">' +
      '<div class="field"><span class="label">Тема</span><div class="seg" id="theme">' +
      [['auto', 'Как в системе'], ['light', 'Светлая'], ['dark', 'Тёмная']].map(([v, l]) => '<button type="button" data-v="' + v + '" aria-pressed="' + (s.theme === v) + '">' + l + '</button>').join('') + '</div></div>' +
      '<div class="field"><label for="voice">Китайский голос</label>' +
      (zh.length
        ? '<select class="input" id="voice">' + zh.map((v) => '<option value="' + U.esc(v.voiceURI) + '"' + (v.voiceURI === (HC.speech.voice() || {}).voiceURI ? ' selected' : '') + '>' + U.esc(v.name + ' (' + v.lang + ')' + (v.localService ? '' : ' · онлайн')) + '</option>').join('') + '</select>'
        : '<div class="notice warn">' + HC.icon('alert') + '<div class="small"><b>Китайский голос не найден</b>' + U.esc(HC.speech.unavailableReason()) + '</div></div>') +
      '</div>' +
      '<div class="field"><label for="rate">Скорость речи: <b id="rateVal">' + s.rate.toFixed(2) + '</b></label><input type="range" id="rate" min="0.5" max="1.3" step="0.05" value="' + s.rate + '"></div>' +
      '<label class="check"><input type="checkbox" id="autoSpeak"' + (s.autoSpeak ? ' checked' : '') + '> Автоматически озвучивать слово после ответа</label>' +
      '<div><button class="btn btn-sm" id="testVoice"' + (zh.length ? '' : ' disabled') + '>' + HC.icon('speaker', 'ic-sm') + 'Проверить: 你好，我是学生</button></div>' +
      '</div></section>' +

      '<section class="card"><h2 style="margin-bottom:6px">Словарь учебника</h2>' +
      '<p class="muted small" style="margin-bottom:14px">Developing Chinese. Elementary Comprehensive Course I (发展汉语·初级综合 I, 2-е изд.), 30 уроков, ' + dcTotal + ' слов. В базе сейчас: <b>' + dcCount + '</b>.</p>' +
      '<div class="notice warn" style="margin-bottom:14px">' + HC.icon('info') + '<div class="small"><b>Проверка по учебнику</b>Списки уроков ' + rangeText(verified) + ' сверены с открытыми списками слов к учебнику. Остальные уроки составлены по теме и тексту урока — такие слова отмечены «сверить». Если в вашем учебнике список отличается, исправьте слова в словаре или добавьте недостающие через «Импорт слов».</div></div>' +
      '<div class="row"><button class="btn btn-primary" id="packAdd">' + HC.icon('download') + (dcCount ? 'Добавить недостающие' : 'Загрузить словарь') + '</button>' +
      (dcCount ? '<button class="btn btn-danger" id="packDel">' + HC.icon('trash') + 'Удалить слова учебника</button>' : '') + '</div></section>' +

      '<section class="card"><h2 style="margin-bottom:6px">Демо-набор</h2>' +
      '<p class="muted small" style="margin-bottom:14px">' + HC.DEMO.words.length + ' слов для знакомства с приложением (урок «Демо»). Хранятся отдельно и удаляются одной кнопкой вместе с прогрессом. В базе сейчас: <b>' + demoCount + '</b>.</p>' +
      '<div class="row">' + (demoCount ? '<button class="btn btn-danger" id="demoDel">' + HC.icon('trash') + 'Удалить демо-слова</button>' : '<button class="btn" id="demoAdd">' + HC.icon('plus') + 'Добавить демо-набор</button>') + '</div></section>' +

      '<section class="card span-2"><h2 style="margin-bottom:6px">Резервные копии</h2>' +
      '<p class="muted small" style="margin-bottom:14px">Все данные хранятся только в этом браузере (' + HC.store.sizeKB() + ' КБ). Регулярно скачивайте копию — так прогресс не потеряется при очистке браузера и его можно перенести на другое устройство.' +
      (s.lastBackup ? ' Последняя копия: ' + U.fmtDateTime(s.lastBackup) + '.' : ' Копия ещё не создавалась.') +
      (HC.store.persisted ? ' Браузер разрешил постоянное хранение.' : '') + '</p>' +
      '<div class="row"><button class="btn btn-primary" id="backup">' + HC.icon('download') + 'Скачать резервную копию</button>' +
      '<button class="btn" id="restore">' + HC.icon('upload') + 'Восстановить из файла</button>' +
      '<button class="btn" id="exportWords">' + HC.icon('file') + 'Экспорт только слов (JSON)</button></div>' +
      '<hr class="divider"><h3 style="margin-bottom:10px">Сброс</h3><div class="row">' +
      '<button class="btn btn-danger" id="resetProgress">' + HC.icon('refresh') + 'Сбросить весь прогресс</button>' +
      '<button class="btn btn-danger" id="wipe">' + HC.icon('trash') + 'Удалить все данные</button></div>' +
      '<p class="small muted" style="margin-top:10px">Перед сбросом приложение сохраняет внутреннюю копию предыдущего состояния, но надёжнее сначала скачать резервную копию.</p></section>' +

      '</div>';

    bind();
  }

  function rangeText(nums) {
    if (!nums.length) return '—';
    const parts = [];
    let a = nums[0], b = nums[0];
    for (let i = 1; i <= nums.length; i++) {
      if (nums[i] === b + 1) b = nums[i];
      else { parts.push(a === b ? String(a) : a + '–' + b); a = b = nums[i]; }
    }
    return parts.join(', ');
  }

  function bind() {
    const s = HC.store.db.settings;
    U.$('#exam', root).addEventListener('change', (e) => { s.examDate = e.target.value || null; HC.store.save(); U.toast('Дата экзамена сохранена', 'ok'); HC.app.refresh(); });
    U.$('#npd', root).addEventListener('change', (e) => { s.newPerDay = U.clamp(Number(e.target.value) || 1, 1, 300); e.target.value = s.newPerDay; HC.store.save(); U.toast('Сохранено', 'ok'); });
    U.$('#ssz', root).addEventListener('change', (e) => { s.sessionSize = Number(e.target.value); if (s.lastStudy) s.lastStudy.size = s.sessionSize; HC.store.save(); U.toast('Сохранено', 'ok'); });
    U.$('#theme', root).addEventListener('click', (e) => {
      const b = e.target.closest('[data-v]');
      if (!b) return;
      HC.app.applyTheme(b.dataset.v);
      U.$$('#theme button', root).forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    });
    const v = U.$('#voice', root);
    if (v) v.addEventListener('change', () => { s.voiceURI = v.value; HC.store.save(); HC.speech.speak('你好'); });
    const rate = U.$('#rate', root);
    rate.addEventListener('input', () => { U.$('#rateVal', root).textContent = Number(rate.value).toFixed(2); });
    rate.addEventListener('change', () => { s.rate = Number(rate.value); HC.store.save(); HC.speech.speak('谢谢'); });
    U.$('#autoSpeak', root).addEventListener('change', (e) => { s.autoSpeak = e.target.checked; HC.store.save(); });
    U.$('#testVoice', root).addEventListener('click', () => HC.ui.speak('你好，我是学生。', { explicit: true }));

    U.$('#packAdd', root).addEventListener('click', () => {
      const r = HC.store.installPack(HC.DC1);
      U.toast(r.added.length ? 'Добавлено ' + U.words(r.added.length) : 'Все слова учебника уже есть в базе', r.added.length ? 'ok' : 'info');
      render(root);
    });
    const pd = U.$('#packDel', root);
    if (pd) pd.addEventListener('click', async () => {
      if (await U.confirm('Удалить слова учебника?', 'Будут удалены ' + U.words(HC.store.countBySource('dc1')) + ' из встроенного словаря вместе с прогрессом. Ваши собственные и импортированные слова останутся.', { okLabel: 'Удалить', danger: true })) {
        const n = HC.store.removeBySource('dc1');
        U.toast('Удалено ' + U.words(n), 'ok');
        render(root);
      }
    });
    const da = U.$('#demoAdd', root);
    if (da) da.addEventListener('click', () => {
      const r = HC.store.installPack(HC.DEMO);
      U.toast('Добавлено демо-слов: ' + r.added.length, 'ok');
      render(root);
    });
    const dd = U.$('#demoDel', root);
    if (dd) dd.addEventListener('click', async () => {
      if (await U.confirm('Удалить демо-набор?', 'Будут удалены все демо-слова (' + HC.store.countBySource('demo') + ') и их прогресс.', { okLabel: 'Удалить', danger: true })) {
        const n = HC.store.removeBySource('demo');
        U.toast('Удалено ' + U.words(n), 'ok');
        render(root);
      }
    });

    U.$('#backup', root).addEventListener('click', () => {
      U.download('hanyu-chongci-backup-' + U.dayKey() + '.json', HC.store.exportData());
      U.toast('Резервная копия сохранена', 'ok');
      render(root);
    });
    U.$('#exportWords', root).addEventListener('click', () => {
      U.download('hanyu-words-' + U.dayKey() + '.json', HC.store.exportWordsOnly(HC.store.db.words));
      U.toast('Список слов сохранён', 'ok');
    });
    U.$('#restore', root).addEventListener('click', async () => {
      const f = await U.pickFile('.json,application/json');
      if (!f) return;
      let data;
      try { data = JSON.parse(await U.readFileText(f)); } catch (e) { U.toast('Файл не является корректным JSON: ' + e.message, 'bad', 6000); return; }
      if (!(data && (data.db || (data.words && data.settings)))) {
        U.toast('Это не резервная копия. Чтобы добавить слова из файла, используйте «Словарь → Импорт JSON».', 'warn', 7000);
        return;
      }
      const n = (data.db || data).words.length;
      if (!(await U.confirm('Восстановить копию?', 'Текущая база будет заменена копией (' + U.words(n) + '). Предыдущее состояние сохранится во внутренней резервной копии.', { okLabel: 'Восстановить', danger: true }))) return;
      try {
        HC.store.restore(data);
        HC.app.applyTheme(HC.store.db.settings.theme);
        U.toast('Восстановлено: ' + U.words(n), 'ok');
        HC.app.refresh();
      } catch (e) { U.toast(e.message, 'bad', 6000); }
    });
    U.$('#resetProgress', root).addEventListener('click', async () => {
      if (await U.confirm('Сбросить весь прогресс?', 'Все слова снова станут новыми, статистика и история экзаменов будут очищены. Сами слова останутся.', { okLabel: 'Сбросить', danger: true })) {
        HC.store.resetProgress();
        U.toast('Прогресс сброшен', 'ok');
        render(root);
      }
    });
    U.$('#wipe', root).addEventListener('click', async () => {
      if (await U.confirm('Удалить все данные?', 'Будут удалены все слова, прогресс, статистика и настройки. Скачайте резервную копию, если она может понадобиться.', { okLabel: 'Удалить всё', danger: true })) {
        HC.store.wipe();
        HC.app.applyTheme('auto');
        U.toast('Данные удалены', 'ok');
        location.hash = '#/home';
        HC.app.refresh();
        HC.app.onboarding();
      }
    });
  }

  HC.views.settings = { title: 'Настройки', render, destroy() { root = null; } };
})();
