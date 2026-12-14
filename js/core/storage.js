/* Хранилище: база слов, прогресс, настройки и статистика в localStorage.
   Защита от потери данных:
   - сохранение после каждого ответа (с задержкой 250 мс) и принудительно при закрытии вкладки;
   - резервная копия последнего корректного состояния (hc.db.v1.bak);
   - повреждённые данные не перезаписываются, а откладываются в отдельный ключ;
   - синхронизация между вкладками через событие storage. */
(function () {
  'use strict';
  const HC = window.HC;
  const U = HC.util;
  const KEY = 'hc.db.v1';
  const BAK = 'hc.db.v1.bak';
  const THEME_KEY = 'hc.theme';
  const FORMAT = 1;

  const S = (HC.store = { db: null, lastSaved: 0, dirty: false, listeners: [] });

  const defaultSettings = () => ({
    examDate: U.dayKey(Date.now() + 20 * U.DAY),
    newPerDay: 30,
    sessionSize: 20,
    theme: 'auto',
    voiceURI: '',
    rate: 0.85,
    autoSpeak: true,
    onboarded: false,
    lastStudy: null,
    lastExam: null,
    lastBackup: 0,
  });

  const emptyDB = () => ({
    format: FORMAT,
    createdAt: Date.now(),
    words: [],
    settings: defaultSettings(),
    stats: { daily: {}, totalReviews: 0 },
    exams: [],
    packs: {},
  });

  const valid = (db) => db && typeof db === 'object' && Array.isArray(db.words) && db.settings && typeof db.settings === 'object';

  S.newSrs = () => ({ state: 'new', step: 0, level: 0, ease: 2.5, interval: 0, due: 0, reps: 0, lapses: 0, streak: 0, lastReview: 0 });

  /** Приводит слово к полной структуре (для старых и импортированных данных). */
  S.normalizeWord = (w) => {
    const now = Date.now();
    const out = {
      id: w.id || U.uid(),
      hanzi: String(w.hanzi || '').trim(),
      pinyin: U.numToTone(String(w.pinyin || '').trim()),
      ru: String(w.ru || '').trim(),
      lesson: Number.isFinite(Number(w.lesson)) && w.lesson !== '' && w.lesson != null ? Number(w.lesson) : null,
      example: String(w.example || '').trim(),
      exampleRu: String(w.exampleRu || '').trim(),
      alt: Array.isArray(w.alt) ? w.alt.map((a) => String(a).trim()).filter(Boolean) : [],
      source: w.source || 'user',
      checked: w.checked !== false,
      order: Number.isFinite(w.order) ? w.order : 0,
      createdAt: w.createdAt || now,
      updatedAt: w.updatedAt || now,
      stats: { correct: (w.stats && +w.stats.correct) || 0, wrong: (w.stats && +w.stats.wrong) || 0 },
      srs: Object.assign(S.newSrs(), w.srs || {}),
    };
    return out;
  };

  function migrate(db) {
    const base = emptyDB();
    db.format = FORMAT;
    db.settings = Object.assign(defaultSettings(), db.settings || {});
    db.stats = Object.assign(base.stats, db.stats || {});
    db.stats.daily = db.stats.daily || {};
    db.exams = Array.isArray(db.exams) ? db.exams : [];
    db.packs = db.packs || {};
    db.words = db.words.filter((w) => w && w.hanzi).map(S.normalizeWord);
    return db;
  }

  function readRaw(key) {
    try {
      return localStorage.getItem(key);
    } catch (e) {
      return null;
    }
  }

  S.storageAvailable = (() => {
    try {
      const k = '__hc_test__';
      localStorage.setItem(k, '1');
      localStorage.removeItem(k);
      return true;
    } catch (e) {
      return false;
    }
  })();

  S.load = function () {
    S.recovered = false;
    let raw = readRaw(KEY);
    let db = null;
    if (raw) {
      try {
        db = JSON.parse(raw);
      } catch (e) {
        db = null;
      }
      if (!valid(db)) {
        // Основная копия повреждена: сохраняем её отдельно и пробуем резервную.
        try {
          localStorage.setItem('hc.db.corrupt.' + Date.now(), raw);
        } catch (e) { /* нет места — пропускаем */ }
        try {
          const b = JSON.parse(readRaw(BAK) || 'null');
          if (valid(b)) {
            db = b;
            S.recovered = true;
          }
        } catch (e) { db = null; }
      }
    }
    if (!valid(db)) db = emptyDB();
    else if (!S.recovered && raw) {
      // Обновляем резервную копию последним корректным состоянием.
      try {
        localStorage.setItem(BAK, raw);
      } catch (e) { /* ignore */ }
    }
    S.db = migrate(db);
    return S.db;
  };

  let quotaWarned = false;
  S.flush = function () {
    if (!S.db) return false;
    S._debounced.cancel();
    try {
      localStorage.setItem(KEY, JSON.stringify(S.db));
      S.lastSaved = Date.now();
      S.dirty = false;
      S.saveError = null;
      return true;
    } catch (e) {
      S.saveError = e;
      if (!quotaWarned) {
        quotaWarned = true;
        U.toast('Не удалось сохранить данные: хранилище браузера переполнено или недоступно. Сделайте резервную копию в «Настройках».', 'bad', 8000);
      }
      return false;
    }
  };
  S._debounced = U.debounce(() => S.flush(), 250);
  S.save = function () {
    S.dirty = true;
    S._debounced();
    S.emit();
  };
  S.on = (fn) => S.listeners.push(fn);
  S.emit = () => S.listeners.forEach((fn) => { try { fn(); } catch (e) { console.error(e); } });

  window.addEventListener('pagehide', () => S.dirty && S.flush());
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && S.dirty) S.flush(); });
  window.addEventListener('beforeunload', () => S.dirty && S.flush());

  // Изменения из другой вкладки: перечитываем базу.
  window.addEventListener('storage', (e) => {
    if (e.key !== KEY || !e.newValue) return;
    try {
      const db = JSON.parse(e.newValue);
      if (valid(db)) {
        S.db = migrate(db);
        S.emit();
        if (HC.app && HC.app.onExternalChange) HC.app.onExternalChange();
      }
    } catch (err) { /* ignore */ }
  });

  /* ---------- Тема ---------- */
  S.setTheme = (theme) => {
    S.db.settings.theme = theme;
    try {
      if (theme === 'light' || theme === 'dark') localStorage.setItem(THEME_KEY, theme);
      else localStorage.removeItem(THEME_KEY);
    } catch (e) { /* ignore */ }
    S.save();
  };

  /* ---------- Слова ---------- */
  S.wordKey = (w) => U.normHanzi(w.hanzi) + '|' + U.pinyinKey(w.pinyin);
  S.getWord = (id) => S.db.words.find((w) => w.id === id) || null;
  S.findByHanzi = (hanzi) => {
    const k = U.normHanzi(hanzi);
    return S.db.words.filter((w) => U.normHanzi(w.hanzi) === k);
  };
  /** Проверка дубликата: тот же иероглиф и тот же пиньинь (если у одного пиньинь без тонов — сравнение без тонов). */
  S.isSameWord = (a, b) => {
    if (U.normHanzi(a.hanzi) !== U.normHanzi(b.hanzi)) return false;
    if (!a.pinyin || !b.pinyin) return true;
    if (U.hasToneMarks(U.numToTone(a.pinyin)) && U.hasToneMarks(U.numToTone(b.pinyin))) return U.pinyinKey(a.pinyin) === U.pinyinKey(b.pinyin);
    return U.pinyinLoose(a.pinyin) === U.pinyinLoose(b.pinyin);
  };
  S.findDuplicate = (w, exceptId) => S.db.words.find((x) => x.id !== exceptId && S.isSameWord(x, w)) || null;

  S.validateWord = (w) => {
    const errors = [];
    if (!w.hanzi || !U.hasHanzi(w.hanzi)) errors.push('нет иероглифов');
    if (!w.ru) errors.push('нет перевода');
    if (!w.pinyin) errors.push('нет пиньиня');
    return errors;
  };

  /**
   * Добавляет слова без дублей. Возвращает { added, dupes, invalid }.
   * opts.allowNoPinyin — разрешить слова без пиньиня (например, при ручной проверке).
   */
  S.addWords = (list, source, opts = {}) => {
    const added = [];
    const dupes = [];
    const invalid = [];
    const now = Date.now();
    list.forEach((raw, i) => {
      const w = S.normalizeWord(Object.assign({}, raw, { id: null, source: raw.source || source || 'user', createdAt: now, updatedAt: now, srs: null, stats: null, order: Number.isFinite(raw.order) ? raw.order : i }));
      w.srs = S.newSrs();
      w.stats = { correct: 0, wrong: 0 };
      const errs = S.validateWord(w).filter((e) => !(opts.allowNoPinyin && e === 'нет пиньиня'));
      if (errs.length) {
        invalid.push({ word: w, errors: errs });
        return;
      }
      const dup = S.findDuplicate(w) || added.find((x) => S.isSameWord(x, w));
      if (dup) {
        dupes.push({ word: w, existing: dup });
        return;
      }
      added.push(w);
    });
    S.db.words.push(...added);
    if (added.length) S.save();
    return { added, dupes, invalid };
  };

  S.updateWord = (id, patch) => {
    const w = S.getWord(id);
    if (!w) throw new Error('Слово не найдено');
    const next = Object.assign({}, w, patch);
    next.pinyin = U.numToTone(String(next.pinyin || '').trim());
    const errs = S.validateWord(next);
    if (errs.length) throw new Error('Проверьте поля: ' + errs.join(', '));
    const dup = S.findDuplicate(next, id);
    if (dup) throw new Error('Такое слово уже есть в базе: ' + dup.hanzi + ' (' + dup.pinyin + ')');
    Object.assign(w, patch, { pinyin: next.pinyin, updatedAt: Date.now() });
    S.save();
    return w;
  };

  S.deleteWords = (ids) => {
    const set = new Set(ids);
    const before = S.db.words.length;
    S.db.words = S.db.words.filter((w) => !set.has(w.id));
    S.save();
    return before - S.db.words.length;
  };

  S.removeBySource = (source) => {
    const before = S.db.words.length;
    S.db.words = S.db.words.filter((w) => w.source !== source);
    if (source === 'dc1') delete S.db.packs.dc1;
    if (source === 'demo') delete S.db.packs.demo;
    S.save();
    return before - S.db.words.length;
  };

  S.countBySource = (source) => S.db.words.filter((w) => w.source === source).length;

  S.resetProgress = (ids) => {
    const set = ids ? new Set(ids) : null;
    S.db.words.forEach((w) => {
      if (set && !set.has(w.id)) return;
      w.srs = S.newSrs();
      w.stats = { correct: 0, wrong: 0 };
    });
    if (!set) {
      S.db.stats = { daily: {}, totalReviews: 0 };
      S.db.exams = [];
    }
    S.save();
  };

  /* ---------- Встроенные наборы ---------- */
  S.packWords = (pack) => {
    const out = [];
    pack.lessons.forEach((lesson) => {
      lesson.words.forEach((row, i) => {
        const [hanzi, pinyin, ru, example, exampleRu, alt] = row;
        out.push({
          hanzi, pinyin, ru, example: example || '', exampleRu: exampleRu || '',
          alt: alt || [], lesson: lesson.n, source: pack.id, checked: !!lesson.verified, order: lesson.n * 1000 + i,
        });
      });
    });
    return out;
  };
  /** Обновляет тексты слов набора после выхода новой версии словаря.
      Слова, которые пользователь редактировал, не трогаются; прогресс сохраняется. */
  S.syncPack = (pack) => {
    const info = S.db.packs[pack.id];
    if (!info || info.version >= pack.version) return 0;
    let n = 0;
    S.packWords(pack).forEach((p) => {
      const w = S.db.words.find((x) => x.source === pack.id && S.isSameWord(x, p));
      if (!w || w.updatedAt !== w.createdAt) return;
      Object.assign(w, { ru: p.ru, example: p.example, exampleRu: p.exampleRu, alt: p.alt, lesson: p.lesson, checked: p.checked, order: p.order });
      n++;
    });
    info.version = pack.version;
    S.save();
    return n;
  };
  S.installPack = (pack) => {
    const res = S.addWords(S.packWords(pack), pack.id);
    S.db.packs[pack.id] = { version: pack.version, installedAt: Date.now() };
    S.save();
    return res;
  };

  /* ---------- Резервные копии ---------- */
  S.exportData = () => {
    S.db.settings.lastBackup = Date.now();
    S.flush();
    return JSON.stringify({ app: 'hanyu-chongci', format: FORMAT, exportedAt: new Date().toISOString(), db: S.db }, null, 2);
  };
  S.exportWordsOnly = (words) =>
    JSON.stringify(
      words.map((w) => ({ hanzi: w.hanzi, pinyin: w.pinyin, ru: w.ru, lesson: w.lesson, example: w.example, exampleRu: w.exampleRu, alt: w.alt })),
      null,
      2
    );
  /** Полная замена базы из резервной копии. */
  S.restore = (obj) => {
    const db = obj && obj.db ? obj.db : obj;
    if (!valid(db)) throw new Error('Файл не похож на резервную копию 汉语冲刺 (нет списка слов и настроек).');
    try { localStorage.setItem(BAK, JSON.stringify(S.db)); } catch (e) { /* ignore */ }
    S.db = migrate(JSON.parse(JSON.stringify(db)));
    S.db.settings.onboarded = true;
    S.setTheme(S.db.settings.theme);
    S.flush();
    S.emit();
    return S.db.words.length;
  };
  S.wipe = () => {
    try { localStorage.setItem(BAK, JSON.stringify(S.db)); } catch (e) { /* ignore */ }
    S.db = emptyDB();
    S.setTheme('auto');
    S.flush();
    S.emit();
  };
  S.sizeKB = () => {
    try {
      return Math.round(((localStorage.getItem(KEY) || '').length * 2) / 1024);
    } catch (e) {
      return 0;
    }
  };
  S.requestPersistence = async () => {
    try {
      if (navigator.storage && navigator.storage.persist) {
        const already = await navigator.storage.persisted();
        S.persisted = already || (await navigator.storage.persist());
      }
    } catch (e) { /* ignore */ }
    return S.persisted;
  };
})();
