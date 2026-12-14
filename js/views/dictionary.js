/* Словарь: поиск, фильтры, добавление/редактирование/удаление, импорт и экспорт JSON. */
(function () {
  'use strict';
  const HC = window.HC;
  const U = HC.util;
  HC.views = HC.views || {};

  const PAGE = 80;
  let root = null;
  let state = { q: '', lesson: '', status: '', sort: 'lesson', limit: PAGE };

  function filtered() {
    const db = HC.store.db;
    const q = state.q.trim();
    const qLow = U.normRu(q);
    const qHz = U.normHanzi(q);
    const qPy = U.pinyinLoose(q);
    const qHasHz = U.hasHanzi(q);
    let list = db.words.filter((w) => {
      if (state.lesson !== '') {
        if (state.lesson === 'none' ? w.lesson != null : w.lesson !== Number(state.lesson)) return false;
      }
      if (state.status) {
        if (state.status === 'unchecked') { if (w.checked) return false; }
        else if (HC.srs.status(w) !== state.status) return false;
      }
      if (!q) return true;
      if (qHasHz) return U.normHanzi(w.hanzi).includes(qHz) || U.normHanzi(w.example).includes(qHz) || (w.alt || []).some((a) => U.normHanzi(a).includes(qHz));
      if (U.normRu(w.ru).includes(qLow)) return true;
      if (qPy && /^[a-z\s'0-9āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜü]+$/i.test(q) && U.pinyinLoose(w.pinyin).includes(qPy)) return true;
      return false;
    });
    const by = {
      lesson: (a, b) => (a.lesson ?? 999) - (b.lesson ?? 999) || a.order - b.order || a.createdAt - b.createdAt,
      new: (a, b) => b.createdAt - a.createdAt,
      hard: (a, b) => b.stats.wrong - a.stats.wrong || a.stats.correct - b.stats.correct,
      due: (a, b) => (a.srs.state === 'new' ? 1 : 0) - (b.srs.state === 'new' ? 1 : 0) || a.srs.due - b.srs.due,
      pinyin: (a, b) => U.pinyinLoose(a.pinyin).localeCompare(U.pinyinLoose(b.pinyin)),
    };
    return list.sort(by[state.sort] || by.lesson);
  }

  function rowHtml(w) {
    const st = HC.srs.status(w);
    return '<div class="word-row" data-id="' + w.id + '">' +
      '<div class="w-hz">' + U.esc(w.hanzi) + '</div>' +
      '<div class="w-main"><div><span class="w-py">' + U.esc(w.pinyin) + '</span> · <span class="w-ru">' + U.esc(w.ru) + '</span></div>' +
      (w.example ? '<div class="w-ex"><span class="hz">' + U.esc(w.example) + '</span>' + (w.exampleRu ? ' — ' + U.esc(w.exampleRu) : '') + '</div>' : '') + '</div>' +
      '<div class="w-meta"><span class="badge st-' + st + '">' + HC.srs.SHORT[st] + '</span>' +
      '<span>' + U.esc(HC.ui.lessonShort(w.lesson)) + (w.checked ? '' : ' · <span class="badge warn plain" title="Слово из урока, восстановленного по теме. Сверьте с учебником.">сверить</span>') + '</span>' +
      '<span class="tnum" title="Правильно / ошибок">✓ ' + w.stats.correct + ' · ✗ ' + w.stats.wrong + '</span>' +
      (w.srs.state !== 'new' ? '<span title="Следующее повторение">↻ ' + U.fmtDue(w.srs.due) + '</span>' : '') + '</div>' +
      '<div class="w-actions">' + HC.ui.speakBtn(w.hanzi) +
      '<button class="icon-btn" data-act="edit" aria-label="Редактировать" title="Редактировать">' + HC.icon('edit') + '</button>' +
      '<button class="icon-btn danger" data-act="del" aria-label="Удалить" title="Удалить">' + HC.icon('trash') + '</button></div></div>';
  }

  function drawList() {
    const list = filtered();
    const shown = list.slice(0, state.limit);
    U.$('#count', root).textContent = 'Найдено: ' + U.words(list.length) + (list.length > shown.length ? ' (показано ' + shown.length + ')' : '');
    const el = U.$('#list', root);
    el.innerHTML = shown.length
      ? shown.map(rowHtml).join('')
      : '<div class="card empty"><div class="empty-glyph">无</div><h3>Ничего не найдено</h3><p>Измените запрос или фильтры.</p></div>';
    U.$('#more', root).innerHTML = list.length > shown.length ? '<button class="btn" id="moreBtn">Показать ещё ' + Math.min(PAGE, list.length - shown.length) + '</button>' : '';
    const mb = U.$('#moreBtn', root);
    if (mb) mb.addEventListener('click', () => { state.limit += PAGE; drawList(); });
  }

  function render(el, params = {}) {
    root = el;
    if (params.q != null) state.q = params.q;
    if (params.status != null) state.status = params.status;
    if (params.lesson != null) state.lesson = params.lesson;
    state.limit = PAGE;
    const statuses = [['', 'Все статусы'], ['new', 'Новые'], ['learning', 'Изучаются'], ['due', 'Требуют повторения'], ['learned', 'Выучены'], ['unchecked', 'Нужно сверить с учебником']];
    root.innerHTML =
      HC.ui.pageHead({
        eyebrow: 'Словарь', title: 'Мои слова',
        lead: 'Все слова базы с прогрессом. Ищите по иероглифам, пиньиню (можно без тонов) или переводу.',
        actions: '<button class="btn btn-primary" id="add">' + HC.icon('plus') + 'Добавить</button>' +
          '<button class="btn" id="exp">' + HC.icon('download') + 'Экспорт</button>' +
          '<button class="btn" id="imp">' + HC.icon('upload') + 'Импорт JSON</button>',
      }) +
      '<div class="toolbar">' +
      '<div class="input-icon">' + HC.icon('search') + '<input class="input" id="q" type="search" placeholder="Поиск: 你好, nihao, привет…" value="' + U.esc(state.q) + '" aria-label="Поиск"></div>' +
      '<select class="input" id="lesson" aria-label="Урок">' + HC.ui.lessonOptions(state.lesson) + '</select>' +
      '<select class="input" id="status" aria-label="Статус">' + statuses.map(([v, l]) => '<option value="' + v + '"' + (state.status === v ? ' selected' : '') + '>' + l + '</option>').join('') + '</select>' +
      '<select class="input" id="sort" aria-label="Сортировка">' +
      [['lesson', 'По урокам'], ['due', 'По дате повторения'], ['hard', 'Сначала сложные'], ['new', 'Недавно добавленные'], ['pinyin', 'По пиньиню']].map(([v, l]) => '<option value="' + v + '"' + (state.sort === v ? ' selected' : '') + '>' + l + '</option>').join('') +
      '</select></div>' +
      '<div class="row-between"><p class="count-line" id="count"></p>' +
      '<div class="row" id="bulk"></div></div>' +
      '<div class="word-list" id="list"></div><div class="list-foot" id="more"></div>';

    const deb = U.debounce(() => { state.limit = PAGE; drawList(); drawBulk(); }, 150);
    U.$('#q', root).addEventListener('input', (e) => { state.q = e.target.value; deb(); });
    U.$('#lesson', root).addEventListener('change', (e) => { state.lesson = e.target.value; state.limit = PAGE; drawList(); drawBulk(); });
    U.$('#status', root).addEventListener('change', (e) => { state.status = e.target.value; state.limit = PAGE; drawList(); drawBulk(); });
    U.$('#sort', root).addEventListener('change', (e) => { state.sort = e.target.value; drawList(); });
    U.$('#add', root).addEventListener('click', () => openEditor(null));
    U.$('#exp', root).addEventListener('click', exportDialog);
    U.$('#imp', root).addEventListener('click', importJsonFile);
    U.$('#list', root).addEventListener('click', (e) => {
      const btn = e.target.closest('[data-act]');
      if (!btn) return;
      const id = btn.closest('.word-row').dataset.id;
      if (btn.dataset.act === 'edit') openEditor(id);
      if (btn.dataset.act === 'del') deleteWord(id);
    });
    drawList();
    drawBulk();
    if (params.add) openEditor(null);
  }

  function drawBulk() {
    const el = U.$('#bulk', root);
    const n = filtered().length;
    const active = state.q || state.lesson !== '' || state.status;
    el.innerHTML = active && n
      ? '<a class="btn btn-sm btn-soft" href="#/study" id="studyThese">' + HC.icon('play', 'ic-sm') + 'Учить урок</a>'
      : '';
    const s = U.$('#studyThese', root);
    if (s) {
      if (state.lesson !== '' && state.lesson !== 'none') s.href = '#/study?lesson=' + state.lesson;
      else s.remove();
    }
  }

  /* ---------- Редактор ---------- */
  function openEditor(id) {
    const w = id ? HC.store.getWord(id) : null;
    const lessons = HC.ui.lessonsInDb().map((l) => l.n).filter((n) => n != null);
    const defLesson = w ? w.lesson : state.lesson && state.lesson !== 'none' ? Number(state.lesson) : lessons.length ? Math.max(...lessons) : 1;
    const form = U.html(
      '<form class="form-grid" novalidate>' +
      field('hanzi', 'Иероглифы *', w ? w.hanzi : '', 'hz', 'например: 你好', true) +
      field('pinyin', 'Пиньинь с тонами *', w ? w.pinyin : '', '', 'nǐ hǎo или ni3 hao3') +
      '<div class="field full"><label for="f-ru">Перевод на русский *</label><input class="input" id="f-ru" name="ru" value="' + U.esc(w ? w.ru : '') + '" placeholder="Несколько значений — через точку с запятой: утро; утром"><span class="hint">Значения через «;» — в режиме «русский → китайский» засчитываются слова с любым из этих значений.</span></div>' +
      field('lesson', 'Номер урока', defLesson == null ? '' : defLesson, '', '1–30', false, 'number') +
      field('alt', 'Другие написания', w ? (w.alt || []).join(', ') : '', 'hz', 'через запятую: 星期天') +
      '<div class="field full"><label for="f-example">Пример на китайском</label><input class="input hz" id="f-example" name="example" value="' + U.esc(w ? w.example : '') + '" placeholder="我很高兴。"></div>' +
      '<div class="field full"><label for="f-exampleRu">Перевод примера</label><input class="input" id="f-exampleRu" name="exampleRu" value="' + U.esc(w ? w.exampleRu : '') + '" placeholder="Я очень рад."></div>' +
      '<label class="check full"><input type="checkbox" name="checked"' + (!w || w.checked ? ' checked' : '') + '> Сверено с учебником</label>' +
      (w ? '<div class="full notice" style="margin-top:4px">' + HC.icon('info') + '<div class="small"><b>Прогресс</b>Статус: ' + HC.srs.LABELS[HC.srs.status(w)] + ' · верно ' + w.stats.correct + ', ошибок ' + w.stats.wrong +
        (w.srs.state !== 'new' ? ' · следующее повторение: ' + U.fmtDue(w.srs.due) + ' (' + U.fmtDateTime(w.srs.due) + ')' : '') +
        '<div style="margin-top:8px"><button type="button" class="btn btn-sm" id="resetW">' + HC.icon('refresh', 'ic-sm') + 'Сбросить прогресс слова</button></div></div></div>' : '') +
      '<p class="full small" id="formErr" style="color:var(--bad);min-height:20px"></p>' +
      '</form>'
    );
    const py = form.querySelector('[name="pinyin"]');
    py.addEventListener('blur', () => { py.value = U.numToTone(py.value); });
    const m = U.modal({
      title: w ? 'Редактировать слово' : 'Новое слово',
      body: form,
      wide: true,
      actions: [
        { label: 'Отмена', cls: 'btn-ghost' },
        {
          label: w ? 'Сохранить' : 'Добавить', cls: 'btn-primary',
          onClick: () => {
            const fd = new FormData(form);
            const data = {
              hanzi: String(fd.get('hanzi') || '').trim(),
              pinyin: U.numToTone(String(fd.get('pinyin') || '').trim()),
              ru: String(fd.get('ru') || '').trim(),
              lesson: fd.get('lesson') === '' ? null : Number(fd.get('lesson')),
              alt: String(fd.get('alt') || '').split(/[,，;；]/).map((s) => s.trim()).filter(Boolean),
              example: String(fd.get('example') || '').trim(),
              exampleRu: String(fd.get('exampleRu') || '').trim(),
              checked: !!fd.get('checked'),
            };
            const err = form.querySelector('#formErr');
            const errs = HC.store.validateWord(data);
            if (errs.length) { err.textContent = 'Заполните: ' + errs.join(', ') + '.'; return false; }
            try {
              if (w) {
                HC.store.updateWord(w.id, data);
                U.toast('Сохранено', 'ok');
              } else {
                const r = HC.store.addWords([data], 'user');
                if (r.dupes.length) { err.textContent = 'Такое слово уже есть: ' + r.dupes[0].existing.hanzi + ' (' + r.dupes[0].existing.pinyin + ') — ' + r.dupes[0].existing.ru; return false; }
                if (r.invalid.length) { err.textContent = 'Проверьте поля: ' + r.invalid[0].errors.join(', '); return false; }
                U.toast('Слово добавлено', 'ok');
              }
            } catch (e) {
              err.textContent = e.message;
              return false;
            }
            if (root) { drawList(); }
            return true;
          },
        },
      ],
    });
    const rb = form.querySelector('#resetW');
    if (rb) rb.addEventListener('click', async () => {
      if (await U.confirm('Сбросить прогресс?', 'Слово «' + U.esc(w.hanzi) + '» снова станет новым, счётчики обнулятся.', { okLabel: 'Сбросить', danger: true })) {
        HC.store.resetProgress([w.id]);
        m.close();
        U.toast('Прогресс слова сброшен', 'ok');
        if (root) drawList();
      }
    });
    form.addEventListener('submit', (e) => { e.preventDefault(); m.el.querySelector('.modal-foot .btn-primary').click(); });
    setTimeout(() => form.querySelector('[name="hanzi"]').focus(), 40);
  }

  function field(name, label, value, cls, ph, autofocus, type) {
    return '<div class="field"><label for="f-' + name + '">' + label + '</label><input class="input ' + (cls || '') + '" id="f-' + name + '" name="' + name + '" type="' + (type || 'text') + '" value="' + U.esc(value) + '" placeholder="' + U.esc(ph || '') + '"' + (autofocus ? ' autofocus' : '') + (type === 'number' ? ' min="0" max="999"' : '') + '></div>';
  }

  async function deleteWord(id) {
    const w = HC.store.getWord(id);
    if (!w) return;
    const ok = await U.confirm('Удалить слово?', '«' + U.esc(w.hanzi) + '» (' + U.esc(w.pinyin) + ') — ' + U.esc(w.ru) + '. Прогресс по слову будет удалён. Действие нельзя отменить (кроме восстановления из резервной копии).', { okLabel: 'Удалить', danger: true });
    if (!ok) return;
    HC.store.deleteWords([id]);
    U.toast('Слово удалено', 'ok');
    drawList();
  }

  /* ---------- Экспорт / импорт ---------- */
  function exportDialog() {
    const list = filtered();
    U.modal({
      title: 'Экспорт',
      body: '<div class="stack" style="gap:10px"><p class="muted">Полная резервная копия содержит все слова, прогресс, статистику и настройки — её можно восстановить в «Настройках».</p></div>',
      actions: [
        { label: 'Только слова (' + list.length + ', по фильтру)', cls: '', onClick: () => { U.download('hanyu-words-' + U.dayKey() + '.json', HC.store.exportWordsOnly(list)); U.toast('Файл со словами сохранён', 'ok'); } },
        { label: 'Полная резервная копия', cls: 'btn-primary', onClick: () => { U.download('hanyu-chongci-backup-' + U.dayKey() + '.json', HC.store.exportData()); U.toast('Резервная копия сохранена', 'ok'); } },
      ],
    });
  }

  async function importJsonFile() {
    const file = await U.pickFile('.json,application/json');
    if (!file) return;
    let data;
    try {
      data = JSON.parse(await U.readFileText(file));
    } catch (e) {
      U.toast('Не удалось прочитать JSON: ' + e.message, 'bad', 6000);
      return;
    }
    if (data && (data.db || (data.words && data.settings))) {
      const ok = await U.confirm('Это полная резервная копия', 'Восстановить её? Текущая база будет заменена (предыдущее состояние сохранится как внутренняя резервная копия).', { okLabel: 'Восстановить', danger: true });
      if (!ok) return;
      try {
        const n = HC.store.restore(data);
        U.toast('Восстановлено: ' + U.words(n), 'ok');
        HC.app.refresh();
      } catch (e) { U.toast(e.message, 'bad', 6000); }
      return;
    }
    const rows = HC.importer.fromJson(data);
    if (!rows.length) { U.toast('В файле не найдено слов. Ожидается массив объектов с полями hanzi, pinyin, ru.', 'bad', 6000); return; }
    HC.importer.openPreview(rows);
  }

  HC.views.dict = { title: 'Словарь', render, destroy() { root = null; } };
})();
