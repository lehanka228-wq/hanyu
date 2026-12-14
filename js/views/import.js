/* Импорт слов: фото страниц учебника → вставка распознанного текста/JSON → предпросмотр → подтверждение.
   Распознавание иероглифов в браузере не имитируется. Для подключения OCR в будущем
   зарегистрируйте провайдера: HC.ocr.register({ name, recognize: async (file) => 'текст' }).
   Тогда у фотографий появится кнопка «Распознать», а результат попадёт в поле текста. */
(function () {
  'use strict';
  const HC = window.HC;
  const U = HC.util;
  HC.views = HC.views || {};

  /* ---------- Точка расширения OCR ---------- */
  HC.ocr = HC.ocr || {
    providers: [],
    register(p) {
      if (!p || typeof p.recognize !== 'function') throw new Error('OCR-провайдер должен иметь метод recognize(file)');
      this.providers.push(p);
    },
    get active() { return this.providers[0] || null; },
  };

  /* ---------- Разбор входных данных ---------- */
  const IMP = (HC.importer = {});
  const pick = (o, keys) => { for (const k of keys) if (o[k] != null && o[k] !== '') return o[k]; return ''; };

  IMP.fromJson = (data) => {
    let arr = Array.isArray(data) ? data : data && Array.isArray(data.words) ? data.words : null;
    if (!arr && data && Array.isArray(data.lessons)) {
      // Формат набора: { lessons: [{ n, words: [[hanzi, pinyin, ru, ex, exRu]] }] }
      arr = [];
      data.lessons.forEach((l) => (l.words || []).forEach((r) => arr.push(Array.isArray(r) ? { hanzi: r[0], pinyin: r[1], ru: r[2], example: r[3], exampleRu: r[4], lesson: l.n } : Object.assign({ lesson: l.n }, r))));
    }
    if (!arr) return [];
    return arr
      .map((o) => {
        if (Array.isArray(o)) return { hanzi: o[0], pinyin: o[1], ru: o[2], lesson: o[3], example: o[4], exampleRu: o[5] };
        if (!o || typeof o !== 'object') return null;
        const lessonRaw = pick(o, ['lesson', 'урок', 'lessonNumber', 'unit']);
        return {
          hanzi: String(pick(o, ['hanzi', 'chinese', 'zh', 'word', 'characters', 'иероглифы', '汉字'])).trim(),
          pinyin: U.numToTone(String(pick(o, ['pinyin', 'py', 'пиньинь', '拼音'])).trim()),
          ru: String(pick(o, ['ru', 'russian', 'translation', 'meaning', 'перевод'])).trim(),
          lesson: lessonRaw === '' ? null : Number(String(lessonRaw).replace(/\D/g, '')) || null,
          example: String(pick(o, ['example', 'sentence', 'пример'])).trim(),
          exampleRu: String(pick(o, ['exampleRu', 'example_ru', 'sentenceRu', 'переводПримера'])).trim(),
          alt: Array.isArray(o.alt) ? o.alt : [],
        };
      })
      .filter((r) => r && (r.hanzi || r.ru));
  };

  const LESSON_RE = /^\s*(?:#+\s*)?(?:урок|lesson|第)\s*(\d+)\s*(?:课)?\s*[:.\-—]?\s*$/i;
  const PY_CHARS = "a-zA-ZāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜüÜĀÁǍÀĒÉĚÈĪÍǏÌŌÓǑÒŪÚǓÙ'’0-9·\\s";

  /** Разбор текста: строки «汉字 | pinyin | перевод | урок | пример | перевод примера», табуляция или «汉字 pinyin — перевод». */
  IMP.parseText = (text, defaultLesson) => {
    const trimmed = String(text || '').trim();
    if (!trimmed) return [];
    if (/^[\[{]/.test(trimmed)) {
      try {
        return IMP.fromJson(JSON.parse(trimmed)).map((r) => Object.assign({ lesson: defaultLesson }, r, { lesson: r.lesson ?? defaultLesson }));
      } catch (e) {
        throw new Error('Похоже на JSON, но в нём ошибка: ' + e.message);
      }
    }
    let lesson = defaultLesson;
    const rows = [];
    trimmed.split(/\r?\n/).forEach((line) => {
      const l = line.trim();
      if (!l) return;
      const lm = l.match(LESSON_RE);
      if (lm) { lesson = Number(lm[1]); return; }
      let parts = null;
      if (l.includes('|')) parts = l.split('|');
      else if (l.includes('\t')) parts = l.split('\t');
      else if ((l.match(/;/g) || []).length >= 2 && U.hasHanzi(l.split(';')[0])) parts = l.split(';');
      if (parts) {
        parts = parts.map((p) => p.trim());
        rows.push({
          hanzi: parts[0] || '', pinyin: U.numToTone(parts[1] || ''), ru: parts[2] || '',
          lesson: parts[3] && /\d/.test(parts[3]) ? Number(parts[3].replace(/\D/g, '')) : lesson,
          example: parts[4] || '', exampleRu: parts[5] || '',
        });
        return;
      }
      // Свободный формат: 1. 你好 nǐ hǎo — здравствуйте   /   你好 (nǐ hǎo) здравствуйте
      const s = l.replace(/^\d+[.)、]\s*/, '');
      const re = new RegExp('^([\\u3400-\\u9fff…·]+)\\s*[（(\\[]?\\s*([' + PY_CHARS + ']+)\\s*[）)\\]]?\\s*(?:[-–—:=]\\s*)?([^\\u3400-\\u9fff].*)$');
      const m = s.match(re);
      if (m && /[a-zA-Zāáǎàēéěèīíǐìōóǒòūúǔù]/.test(m[2])) {
        rows.push({ hanzi: m[1].trim(), pinyin: U.numToTone(m[2].trim()), ru: m[3].trim().replace(/^[-–—:=]\s*/, ''), lesson, example: '', exampleRu: '' });
        return;
      }
      const hz = s.match(/^([㐀-鿿…·]+)\s*(.*)$/);
      rows.push({ hanzi: hz ? hz[1] : s, pinyin: '', ru: hz ? hz[2].trim() : '', lesson, example: '', exampleRu: '' });
    });
    return rows;
  };

  /** Переход к предпросмотру из других разделов (например, импорт JSON в словаре). */
  IMP.openPreview = (rows) => {
    IMP.pendingRows = rows;
    if (HC.app.current === 'import') HC.app.refresh();
    else location.hash = '#/import?step=3';
  };

  /* ---------- Состояние раздела ---------- */
  let root = null;
  const st = { step: 1, photos: [], viewIdx: 0, zoom: 1, text: '', defaultLesson: '', rows: [] };

  function render(el, params = {}) {
    root = el;
    if (IMP.pendingRows) {
      st.rows = classify(IMP.pendingRows.map((r) => Object.assign({ include: true }, r)));
      IMP.pendingRows = null;
      st.step = 3;
    } else if (params.step === '3' && !st.rows.length) st.step = 1;
    draw();
  }

  function stepsHtml() {
    const names = ['Фото страниц', 'Текст или JSON', 'Проверка', 'Готово'];
    return '<div class="steps">' + names.map((n, i) => {
      const k = i + 1;
      return '<div class="step ' + (k === st.step ? 'active' : k < st.step ? 'done' : '') + '"><i>' + (k < st.step ? '✓' : k) + '</i>' + n + '</div>';
    }).join('') + '</div>';
  }

  function draw() {
    if (!root) return;
    const head = HC.ui.pageHead({ eyebrow: 'Импорт слов', title: 'Слова из учебника', lead: 'Загрузите фото страниц со словарём урока, перепишите или вставьте распознанный текст, проверьте список и подтвердите импорт. Дубликаты отмечаются автоматически.' });
    let body = '';
    if (st.step === 1) body = step1();
    else if (st.step === 2) body = step2();
    else if (st.step === 3) body = step3();
    else body = step4();
    root.innerHTML = head + stepsHtml() + body;
    bind();
  }

  /* Шаг 1 — фотографии */
  function step1() {
    return '<section class="card"><div class="card-head"><div><h2>1. Фотографии страниц</h2><p>Снимки остаются только на этом устройстве и не отправляются в интернет. Они нужны, чтобы удобно сверять текст на следующем шаге.</p></div></div>' +
      '<label class="dropzone" id="drop"><input type="file" id="files" accept="image/*" multiple hidden>' + HC.icon('image', 'ic-lg') +
      '<div><b>Нажмите, чтобы выбрать фото</b> или перетащите их сюда</div><div class="muted small">JPG, PNG, HEIC (если поддерживает браузер). На телефоне можно сразу сфотографировать страницу.</div></label>' +
      thumbsHtml() +
      '<div class="notice" style="margin-top:16px">' + HC.icon('info') + '<div class="small"><b>Как быстро получить текст с фото</b>' +
      'Встроенного распознавания иероглифов нет — браузерное OCR даёт слишком много ошибок в китайском. Практичные способы: «Скопировать текст» с фото на iPhone/Android, Google Объектив (Google Lens), ' +
      'или попросите ИИ-ассистента: «Перепиши таблицу слов с фото в формате: иероглифы | пиньинь | перевод на русский | номер урока». Результат вставьте на следующем шаге.</div></div>' +
      '<div class="row-between" style="margin-top:18px"><span class="muted small">' + (st.photos.length ? 'Фото: ' + st.photos.length : 'Фото можно не добавлять, если текст уже есть') + '</span>' +
      '<button class="btn btn-primary" data-go="2">Далее: вставить текст ' + HC.icon('arrow') + '</button></div></section>';
  }
  function thumbsHtml() {
    if (!st.photos.length) return '';
    return '<div class="thumbs">' + st.photos.map((p, i) =>
      '<div class="thumb" role="button" tabindex="0" data-view="' + i + '" title="' + U.esc(p.name) + '"><img src="' + p.url + '" alt="Фото ' + (i + 1) + '">' +
      '<span class="thumb-n">' + (i + 1) + '</span><button type="button" class="thumb-x" data-rm="' + i + '" aria-label="Удалить фото">' + HC.icon('x', 'ic-sm') + '</button></div>'
    ).join('') + '</div>';
  }

  /* Шаг 2 — текст */
  function step2() {
    const lessons = HC.ui.lessonsInDb().map((l) => l.n).filter((n) => n != null && n > 0);
    const ph = 'Урок 31\n你好 | nǐ hǎo | здравствуйте\n老师 | lao3shi1 | учитель | 31 | 她是老师。 | Она учитель.\n\nили свободно:\n朋友 péngyou — друг';
    const viewer = st.photos.length
      ? '<div class="photo-viewer"><div class="pv-stage" id="pvStage"><img id="pvImg" src="' + st.photos[st.viewIdx].url + '" alt="Фото страницы" style="width:' + st.zoom * 100 + '%"></div>' +
        '<div class="pv-bar"><button class="icon-btn" id="pvPrev" aria-label="Предыдущее фото">' + HC.icon('back') + '</button>' +
        '<span class="small">' + (st.viewIdx + 1) + ' / ' + st.photos.length + '</span>' +
        '<div class="row" style="gap:2px"><button class="icon-btn" id="pvOut" aria-label="Уменьшить">' + HC.icon('zoomOut') + '</button><button class="icon-btn" id="pvIn" aria-label="Увеличить">' + HC.icon('zoomIn') + '</button>' +
        (HC.ocr.active ? '<button class="btn btn-sm" id="ocr">' + HC.icon('sparkle', 'ic-sm') + 'Распознать (' + U.esc(HC.ocr.active.name) + ')</button>' : '') +
        '<button class="icon-btn" id="pvNext" aria-label="Следующее фото">' + HC.icon('arrow') + '</button></div></div></div>'
      : '';
    const editor = '<section class="card"><div class="card-head"><div><h2>2. Текст или JSON</h2><p>Одна строка — одно слово. Строка «Урок 12» задаёт номер урока для следующих строк.</p></div></div>' +
      '<div class="field"><label for="txt">Распознанный текст</label><textarea class="input" id="txt" rows="12" placeholder="' + U.esc(ph) + '">' + U.esc(st.text) + '</textarea></div>' +
      '<div class="row" style="margin-top:12px"><div class="field" style="width:160px"><label for="defL">Урок по умолчанию</label><input class="input" id="defL" type="number" min="0" placeholder="' + (lessons.length ? Math.max(...lessons) + 1 : 1) + '" value="' + U.esc(st.defaultLesson) + '"></div>' +
      '<button class="btn" id="loadFile" style="align-self:flex-end">' + HC.icon('file') + 'Загрузить .txt / .json</button></div>' +
      '<details style="margin-top:14px"><summary class="small" style="cursor:pointer;font-weight:650">Поддерживаемые форматы</summary><div class="stack" style="gap:8px;margin-top:10px">' +
      '<pre class="code">汉字 | пиньинь | перевод | урок | пример | перевод примера\n你好 | nǐ hǎo | здравствуйте | 1</pre>' +
      '<pre class="code">[{"hanzi":"你好","pinyin":"nǐ hǎo","ru":"здравствуйте","lesson":1,\n  "example":"你好！","exampleRu":"Здравствуй!"}]</pre>' +
      '<p class="small muted">Пиньинь можно писать цифрами (ni3 hao3) — тоны расставятся автоматически. Подходит табуляция (копирование из Excel/Google Таблиц).</p></div></details>' +
      '<p id="parseErr" class="small" style="color:var(--bad);margin-top:10px"></p>' +
      '<div class="row-between" style="margin-top:8px"><button class="btn btn-ghost" data-go="1">' + HC.icon('back') + 'Назад</button>' +
      '<button class="btn btn-primary" id="toPreview">Проверить список ' + HC.icon('arrow') + '</button></div></section>';
    return viewer ? '<div class="split">' + viewer + editor + '</div>' : editor;
  }

  /* Шаг 3 — предпросмотр */
  function classify(rows) {
    const seen = [];
    return rows.map((r) => {
      const row = Object.assign({}, r);
      row.pinyin = U.numToTone(row.pinyin || '');
      const errs = HC.store.validateWord(row);
      row.errors = errs;
      const dup = errs.length ? null : HC.store.findDuplicate(row) || seen.find((x) => HC.store.isSameWord(x, row));
      row.dup = dup ? (dup.id ? 'в базе: ' + dup.ru : 'повтор в списке') : '';
      row.maybeDup = !dup && !errs.length && HC.store.findByHanzi(row.hanzi).length ? 'есть ' + row.hanzi + ' с другим пиньинем' : '';
      if (row.include == null || errs.length || dup) row.include = !errs.length && !dup && !row.maybeDup;
      if (!errs.length && !dup) seen.push(row);
      return row;
    });
  }
  function step3() {
    const rows = st.rows;
    const ok = rows.filter((r) => r.include).length;
    const dups = rows.filter((r) => r.dup).length;
    const bad = rows.filter((r) => r.errors.length).length;
    return '<section class="card"><div class="card-head"><div><h2>3. Проверьте слова</h2><p>Исправьте ошибки прямо в таблице. Отмеченные галочкой строки будут добавлены.</p></div>' +
      '<div class="row"><span class="badge ok">к импорту: ' + ok + '</span>' + (dups ? '<span class="badge warn">дубликаты: ' + dups + '</span>' : '') + (bad ? '<span class="badge bad">с ошибками: ' + bad + '</span>' : '') + '</div></div>' +
      '<div class="table-wrap"><table class="preview"><thead><tr><th style="width:36px"><input type="checkbox" id="all" aria-label="Выбрать все"' + (ok && ok === rows.filter((r) => !r.errors.length && !r.dup).length ? ' checked' : '') + '></th><th>Статус</th><th>Иероглифы</th><th>Пиньинь</th><th>Перевод</th><th style="width:70px">Урок</th><th>Пример</th></tr></thead><tbody>' +
      rows.map((r, i) =>
        '<tr class="' + (r.errors.length ? 'row-bad' : r.dup ? 'row-dup' : '') + (r.include ? '' : ' row-off') + '" data-i="' + i + '">' +
        '<td><input type="checkbox" data-f="include"' + (r.include ? ' checked' : '') + (r.errors.length || r.dup ? ' disabled' : '') + ' aria-label="Импортировать строку"></td>' +
        '<td class="small">' + (r.errors.length ? '<span class="badge bad plain">' + U.esc(r.errors.join(', ')) + '</span>' : r.dup ? '<span class="badge warn plain" title="' + U.esc(r.dup) + '">дубликат</span>' : r.maybeDup ? '<span class="badge info plain" title="' + U.esc(r.maybeDup) + '">проверьте</span>' : '<span class="badge ok plain">новое</span>') + '</td>' +
        '<td class="hzcell"><input type="text" data-f="hanzi" value="' + U.esc(r.hanzi) + '"></td>' +
        '<td><input type="text" data-f="pinyin" value="' + U.esc(r.pinyin) + '"></td>' +
        '<td><input type="text" data-f="ru" value="' + U.esc(r.ru) + '"></td>' +
        '<td><input type="number" data-f="lesson" value="' + (r.lesson == null ? '' : r.lesson) + '"></td>' +
        '<td><input type="text" data-f="example" value="' + U.esc(r.example || '') + '" class="hz"></td></tr>'
      ).join('') +
      '</tbody></table></div>' +
      '<div class="row-between" style="margin-top:16px"><button class="btn btn-ghost" data-go="2">' + HC.icon('back') + 'Назад к тексту</button>' +
      '<button class="btn btn-primary" id="doImport"' + (ok ? '' : ' disabled') + '>' + HC.icon('check') + 'Импортировать ' + U.words(ok) + '</button></div></section>';
  }

  /* Шаг 4 — итог */
  function step4() {
    const r = st.result || { added: [], dupes: [], invalid: [] };
    return '<section class="card summary"><div class="empty-glyph" style="font:700 54px/1 var(--font-kai);color:var(--ok)">好</div>' +
      '<div class="grade">Добавлено ' + U.words(r.added.length) + '</div>' +
      '<p class="muted" style="margin-top:6px">' + (r.dupes.length ? 'Пропущено дубликатов: ' + r.dupes.length + '. ' : '') + (r.invalid.length ? 'Пропущено с ошибками: ' + r.invalid.length + '.' : '') + '</p>' +
      '<div class="row" style="justify-content:center;margin-top:20px"><a class="btn btn-primary" href="#/study?start=new">' + HC.icon('play') + 'Учить новые слова</a>' +
      '<a class="btn" href="#/dict?status=new">Открыть в словаре</a><button class="btn btn-ghost" id="restart">Импортировать ещё</button></div></section>';
  }

  /* ---------- Обработчики ---------- */
  function addFiles(files) {
    const imgs = Array.from(files || []).filter((f) => /^image\//.test(f.type) || /\.(jpe?g|png|webp|heic|heif|gif|bmp)$/i.test(f.name));
    if (!imgs.length) { U.toast('Выберите файлы изображений', 'warn'); return; }
    imgs.forEach((f) => st.photos.push({ name: f.name, url: URL.createObjectURL(f), file: f }));
    U.toast('Добавлено фото: ' + imgs.length, 'ok');
    draw();
  }

  function bind() {
    U.$$('[data-go]', root).forEach((b) => b.addEventListener('click', () => {
      saveText();
      st.step = Number(b.dataset.go);
      draw();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }));

    if (st.step === 1) {
      const inp = U.$('#files', root);
      inp.addEventListener('change', () => addFiles(inp.files));
      const drop = U.$('#drop', root);
      ['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('drag'); }));
      ['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('drag'); }));
      drop.addEventListener('drop', (e) => addFiles(e.dataTransfer.files));
      U.$$('[data-rm]', root).forEach((b) => b.addEventListener('click', (e) => {
        e.stopPropagation();
        const i = Number(b.dataset.rm);
        URL.revokeObjectURL(st.photos[i].url);
        st.photos.splice(i, 1);
        st.viewIdx = 0;
        draw();
      }));
      U.$$('[data-view]', root).forEach((t) => t.addEventListener('click', () => { st.viewIdx = Number(t.dataset.view); st.step = 2; draw(); }));
    }

    if (st.step === 2) {
      const txt = U.$('#txt', root);
      txt.addEventListener('input', () => (st.text = txt.value));
      U.$('#defL', root).addEventListener('input', (e) => (st.defaultLesson = e.target.value));
      U.$('#loadFile', root).addEventListener('click', async () => {
        const f = await U.pickFile('.txt,.json,.csv,.tsv,text/plain,application/json');
        if (!f) return;
        try { st.text = await U.readFileText(f); draw(); } catch (e) { U.toast(e.message, 'bad'); }
      });
      U.$('#toPreview', root).addEventListener('click', () => {
        saveText();
        const errEl = U.$('#parseErr', root);
        let rows;
        try {
          const def = st.defaultLesson === '' ? null : Number(st.defaultLesson);
          rows = IMP.parseText(st.text, def);
        } catch (e) {
          errEl.textContent = e.message;
          return;
        }
        if (!rows.length) { errEl.textContent = 'Вставьте хотя бы одну строку со словом.'; return; }
        st.rows = classify(rows.map((r) => Object.assign({ include: null }, r)));
        st.step = 3;
        draw();
      });
      if (st.photos.length) {
        const setZoom = (z) => { st.zoom = U.clamp(z, 0.5, 4); const img = U.$('#pvImg', root); if (img) img.style.width = st.zoom * 100 + '%'; };
        U.$('#pvIn', root).addEventListener('click', () => setZoom(st.zoom + 0.5));
        U.$('#pvOut', root).addEventListener('click', () => setZoom(st.zoom - 0.5));
        U.$('#pvPrev', root).addEventListener('click', () => { st.viewIdx = (st.viewIdx - 1 + st.photos.length) % st.photos.length; saveText(); draw(); });
        U.$('#pvNext', root).addEventListener('click', () => { st.viewIdx = (st.viewIdx + 1) % st.photos.length; saveText(); draw(); });
        const ocrBtn = U.$('#ocr', root);
        if (ocrBtn) ocrBtn.addEventListener('click', async () => {
          ocrBtn.disabled = true;
          ocrBtn.textContent = 'Распознаю…';
          try {
            const text = await HC.ocr.active.recognize(st.photos[st.viewIdx].file);
            st.text = (st.text ? st.text.trim() + '\n' : '') + String(text || '').trim();
            draw();
          } catch (e) {
            U.toast('Ошибка распознавания: ' + e.message, 'bad', 6000);
            ocrBtn.disabled = false;
          }
        });
      }
    }

    if (st.step === 3) {
      const tbody = U.$('tbody', root);
      tbody.addEventListener('change', (e) => {
        const tr = e.target.closest('tr');
        const i = Number(tr.dataset.i);
        const f = e.target.dataset.f;
        const r = st.rows[i];
        if (f === 'include') r.include = e.target.checked;
        else if (f === 'lesson') r.lesson = e.target.value === '' ? null : Number(e.target.value);
        else if (f === 'pinyin') r.pinyin = U.numToTone(e.target.value);
        else r[f] = e.target.value;
        if (f !== 'include' && f !== 'lesson' && f !== 'example') {
          st.rows = classify(st.rows.map((x, j) => Object.assign({}, x, { include: j === i ? null : x.include })));
        }
        draw();
      });
      U.$('#all', root).addEventListener('change', (e) => {
        st.rows.forEach((r) => { if (!r.errors.length && !r.dup) r.include = e.target.checked; });
        draw();
      });
      U.$('#doImport', root).addEventListener('click', () => {
        const chosen = st.rows.filter((r) => r.include && !r.errors.length && !r.dup).map((r) => ({
          hanzi: r.hanzi, pinyin: r.pinyin, ru: r.ru, lesson: r.lesson, example: r.example || '', exampleRu: r.exampleRu || '', alt: r.alt || [],
        }));
        st.result = HC.store.addWords(chosen, 'import');
        HC.store.flush();
        st.step = 4;
        st.text = '';
        st.rows = [];
        draw();
      });
    }

    if (st.step === 4) {
      U.$('#restart', root).addEventListener('click', () => { st.step = 1; draw(); });
    }
  }

  function saveText() {
    const t = U.$('#txt', root);
    if (t) st.text = t.value;
  }

  HC.views.import = { title: 'Импорт слов', render, destroy() { saveText(); root = null; } };
})();
