/* Общие элементы интерфейса и логика вопросов (варианты ответов, проверка иероглифов). */
(function () {
  'use strict';
  const HC = window.HC;
  const U = HC.util;

  const UI = (HC.ui = {});

  UI.lessonTitle = (n) => {
    if (n === 0) return 'Демо-набор';
    if (n == null) return 'Без урока';
    const l = HC.DC1 && HC.DC1.lessons.find((x) => x.n === n);
    return l ? l.title : '';
  };
  UI.lessonLabel = (n) => {
    if (n === 0) return 'Демо-набор';
    if (n == null) return 'Без урока';
    const t = UI.lessonTitle(n);
    return 'Урок ' + n + (t ? ' · ' + t : '');
  };
  UI.lessonShort = (n) => (n === 0 ? 'Демо' : n == null ? 'Без урока' : 'Урок ' + n);

  /** Список уроков, которые есть в базе: [{n, count}] */
  UI.lessonsInDb = () => {
    const map = new Map();
    HC.store.db.words.forEach((w) => {
      const k = w.lesson == null ? -1 : w.lesson;
      map.set(k, (map.get(k) || 0) + 1);
    });
    return Array.from(map.entries())
      .map(([n, count]) => ({ n: n === -1 ? null : n, count }))
      .sort((a, b) => (a.n == null ? 9999 : a.n) - (b.n == null ? 9999 : b.n));
  };

  UI.lessonOptions = (selected, { all = 'Все уроки' } = {}) =>
    '<option value="">' + U.esc(all) + '</option>' +
    UI.lessonsInDb()
      .map((l) => {
        const v = l.n == null ? 'none' : String(l.n);
        return '<option value="' + v + '"' + (String(selected) === v ? ' selected' : '') + '>' + U.esc(UI.lessonLabel(l.n)) + ' (' + l.count + ')</option>';
      })
      .join('');

  UI.statusBadge = (w) => {
    const st = HC.srs.status(w);
    return '<span class="badge st-' + st + '">' + HC.srs.SHORT[st] + '</span>';
  };

  UI.speakBtn = (text, extra = '') =>
    '<button type="button" class="icon-btn ' + extra + '" data-speak="' + U.esc(text) + '" aria-label="Озвучить" title="Озвучить">' + HC.icon('speaker') + '</button>';

  let speechWarned = false;
  UI.speak = (text, opts) => {
    if (!HC.speech.hasChinese()) {
      if (!speechWarned || (opts && opts.explicit)) {
        speechWarned = true;
        U.toast(HC.speech.unavailableReason(), 'warn', 7000);
      }
      return Promise.resolve(false);
    }
    return HC.speech.speak(text, opts);
  };

  UI.pageHead = ({ eyebrow = '', title = '', lead = '', actions = '' }) =>
    '<div class="mobile-brand"><span class="seal">冲</span><b class="hz">汉语冲刺</b></div>' +
    '<header class="page-head"><div>' +
    (eyebrow ? '<p class="eyebrow">' + eyebrow + '</p>' : '') +
    '<h1>' + title + '</h1>' +
    (lead ? '<p class="lead">' + lead + '</p>' : '') +
    '</div>' +
    (actions ? '<div class="page-actions">' + actions + '</div>' : '') +
    '</header>';

  /** Чипы выбора уроков. selected — Set номеров (пустой = все). */
  UI.lessonChips = (container, selected, onChange) => {
    const lessons = UI.lessonsInDb();
    const draw = () => {
      container.innerHTML =
        '<button type="button" class="chip" data-l="all" aria-pressed="' + (selected.size === 0) + '">Все уроки</button>' +
        lessons
          .map((l) => {
            const key = l.n == null ? 'none' : String(l.n);
            const on = selected.has(l.n);
            return '<button type="button" class="chip" data-l="' + key + '" aria-pressed="' + on + '" title="' + U.esc(UI.lessonLabel(l.n)) + '">' +
              U.esc(l.n === 0 ? 'Демо' : l.n == null ? 'Без урока' : String(l.n)) + ' <small>' + l.count + '</small></button>';
          })
          .join('');
    };
    container.addEventListener('click', (e) => {
      const b = e.target.closest('[data-l]');
      if (!b) return;
      const v = b.dataset.l;
      if (v === 'all') selected.clear();
      else {
        const n = v === 'none' ? null : Number(v);
        if (selected.has(n)) selected.delete(n);
        else selected.add(n);
      }
      draw();
      onChange && onChange(selected);
    });
    draw();
  };

  UI.ring = (pct, size = 120, stroke = 11, color = 'var(--accent)', label = '', sub = '') => {
    const r = (size - stroke) / 2;
    const c = 2 * Math.PI * r;
    const off = c * (1 - U.clamp(pct, 0, 100) / 100);
    return (
      '<div class="ring" style="width:' + size + 'px;height:' + size + 'px">' +
      '<svg width="' + size + '" height="' + size + '" viewBox="0 0 ' + size + ' ' + size + '">' +
      '<circle cx="' + size / 2 + '" cy="' + size / 2 + '" r="' + r + '" fill="none" stroke="var(--surface-3)" stroke-width="' + stroke + '"/>' +
      '<circle cx="' + size / 2 + '" cy="' + size / 2 + '" r="' + r + '" fill="none" stroke="' + color + '" stroke-width="' + stroke + '" stroke-linecap="round" stroke-dasharray="' + c.toFixed(1) + '" stroke-dashoffset="' + off.toFixed(1) + '" style="transition:stroke-dashoffset .8s cubic-bezier(.2,.8,.2,1)"/>' +
      '</svg><div class="ring-label"><b>' + (label || pct + '%') + '</b>' + (sub ? '<small>' + sub + '</small>' : '') + '</div></div>'
    );
  };

  UI.exampleHtml = (w) =>
    w.example
      ? '<div class="example"><span class="hz">' + U.esc(w.example) + '</span> ' + UI.speakBtn(w.example, 'btn-sm') + (w.exampleRu ? '<span class="muted">' + U.esc(w.exampleRu) + '</span>' : '') + '</div>'
      : '';

  /* =========================================================
     Генерация и проверка вопросов
     ========================================================= */
  const Q = (HC.quiz = {});

  const overlaps = (a, b) => a.some((m) => b.includes(m));

  /** Подбор «отвлекающих» слов: сначала из того же и соседних уроков. */
  Q.distractors = (word, kind, n = 3, pool) => {
    pool = pool || HC.store.db.words;
    const wm = U.meanings(word.ru);
    const wRu = U.normRu(word.ru);
    const wHz = U.normHanzi(word.hanzi);
    const usedText = new Set([kind === 'hanzi' ? wHz : wRu]);
    const ok = (x) => {
      if (x.id === word.id) return false;
      if (U.normHanzi(x.hanzi) === wHz) return false;
      if (U.normRu(x.ru) === wRu) return false;
      if (overlaps(U.meanings(x.ru), wm)) return false;
      return true;
    };
    const cands = pool.filter(ok);
    const near = cands.filter((x) => word.lesson != null && x.lesson != null && Math.abs(x.lesson - word.lesson) <= 2);
    const sameLen = kind === 'hanzi' ? near.filter((x) => x.hanzi.length === word.hanzi.length) : [];
    const ordered = U.shuffle(sameLen).concat(U.shuffle(near), U.shuffle(cands));
    const out = [];
    for (const x of ordered) {
      const t = kind === 'hanzi' ? U.normHanzi(x.hanzi) : U.normRu(x.ru);
      if (usedText.has(t)) continue;
      usedText.add(t);
      out.push(x);
      if (out.length >= n) break;
    }
    return out;
  };

  /** Варианты ответа: kind 'ru' (переводы) или 'hanzi' (иероглифы). */
  Q.choiceOptions = (word, kind) => {
    const ds = Q.distractors(word, kind, 3);
    const all = U.shuffle([word].concat(ds));
    return {
      options: all.map((x) => ({ text: kind === 'hanzi' ? x.hanzi : x.ru, wordId: x.id })),
      correctIndex: all.findIndex((x) => x.id === word.id),
    };
  };

  /**
   * Проверка введённых иероглифов.
   * strict=false: принимаются и другие слова базы с тем же значением (синонимы).
   */
  Q.checkHanzi = (word, input, { strict = false } = {}) => {
    const raw = String(input || '').trim();
    const ans = U.normHanzi(raw);
    if (!ans) return { empty: true };
    if (!U.hasHanzi(ans)) {
      const loose = U.pinyinLoose(raw);
      return { noHanzi: true, pinyinTyped: loose && loose === U.pinyinLoose(word.pinyin) };
    }
    const targets = [word.hanzi].concat(word.alt || []).map(U.normHanzi);
    if (targets.includes(ans)) return { ok: true, exact: true };
    if (!strict) {
      const wm = U.meanings(word.ru);
      const syn = HC.store.db.words.find(
        (x) => x.id !== word.id && [x.hanzi].concat(x.alt || []).map(U.normHanzi).includes(ans) && overlaps(U.meanings(x.ru), wm)
      );
      if (syn) return { ok: true, exact: false, synonym: syn };
    }
    const other = HC.store.db.words.find((x) => x.id !== word.id && U.normHanzi(x.hanzi) === ans);
    return { ok: false, other };
  };

  /** Посимвольное сравнение для показа ошибки в написании. */
  Q.diffHtml = (expected, given) => {
    const e = Array.from(U.normHanzi(expected));
    const g = Array.from(U.normHanzi(given));
    let html = '';
    const n = Math.max(e.length, g.length);
    for (let i = 0; i < n; i++) {
      if (g[i] && g[i] === e[i]) html += '<span class="d-ok">' + U.esc(g[i]) + '</span>';
      else if (g[i]) html += '<span class="d-bad">' + U.esc(g[i]) + '</span>';
      else html += '<span class="d-miss">?</span>';
    }
    return '<span class="diff">' + html + '</span>';
  };
})();
