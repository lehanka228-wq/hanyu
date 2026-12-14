/* Общие утилиты: даты, пиньинь, нормализация, DOM, модальные окна, уведомления. */
(function () {
  'use strict';
  const HC = (window.HC = window.HC || {});
  const DAY = 86400000;
  const U = (HC.util = { DAY });

  /* ---------- DOM ---------- */
  U.$ = (sel, root = document) => root.querySelector(sel);
  U.$$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  U.esc = (s) =>
    String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  U.html = (str) => {
    const t = document.createElement('template');
    t.innerHTML = str.trim();
    return t.content.firstElementChild;
  };

  /* ---------- Числа и массивы ---------- */
  U.uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 9);
  U.clamp = (n, a, b) => Math.min(b, Math.max(a, n));
  U.shuffle = (arr) => {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };
  U.sample = (arr, n) => U.shuffle(arr).slice(0, n);
  U.pct = (a, b) => (b > 0 ? Math.round((a / b) * 100) : 0);
  U.debounce = (fn, ms) => {
    let t;
    const d = (...args) => {
      clearTimeout(t);
      t = setTimeout(() => fn(...args), ms);
    };
    d.cancel = () => clearTimeout(t);
    return d;
  };
  U.plural = (n, one, few, many) => {
    const a = Math.abs(n) % 100;
    const b = a % 10;
    if (a > 10 && a < 20) return many;
    if (b > 1 && b < 5) return few;
    if (b === 1) return one;
    return many;
  };
  U.words = (n) => n + ' ' + U.plural(n, 'слово', 'слова', 'слов');

  /* ---------- Даты ---------- */
  U.pad = (n) => String(n).padStart(2, '0');
  U.dayKey = (d = new Date()) => {
    const x = new Date(d);
    return x.getFullYear() + '-' + U.pad(x.getMonth() + 1) + '-' + U.pad(x.getDate());
  };
  U.parseDayKey = (k) => {
    const [y, m, d] = String(k).split('-').map(Number);
    return new Date(y, (m || 1) - 1, d || 1);
  };
  U.startOfDay = (d = new Date()) => {
    const x = new Date(d);
    x.setHours(0, 0, 0, 0);
    return x.getTime();
  };
  U.endOfDay = (d = new Date()) => {
    const x = new Date(d);
    x.setHours(23, 59, 59, 999);
    return x.getTime();
  };
  U.daysUntil = (key) => {
    if (!key) return null;
    return Math.round((U.startOfDay(U.parseDayKey(key)) - U.startOfDay()) / DAY);
  };
  const MONTHS = ['янв.', 'февр.', 'марта', 'апр.', 'мая', 'июня', 'июля', 'авг.', 'сент.', 'окт.', 'нояб.', 'дек.'];
  const MONTHS_FULL = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
  const WD = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];
  U.weekday = (d) => WD[new Date(d).getDay()];
  U.fmtDate = (ts, full) => {
    const d = new Date(ts);
    return d.getDate() + ' ' + (full ? MONTHS_FULL : MONTHS)[d.getMonth()] + (d.getFullYear() !== new Date().getFullYear() ? ' ' + d.getFullYear() : '');
  };
  U.fmtDateTime = (ts) => U.fmtDate(ts) + ', ' + U.pad(new Date(ts).getHours()) + ':' + U.pad(new Date(ts).getMinutes());
  /** Человекочитаемая дата следующего повторения. */
  U.fmtDue = (ts) => {
    if (!ts) return '—';
    const now = Date.now();
    if (ts <= now) return 'сейчас';
    const diffDays = Math.round((U.startOfDay(ts) - U.startOfDay(now)) / DAY);
    if (diffDays === 0) {
      const mins = Math.max(1, Math.round((ts - now) / 60000));
      return mins < 60 ? 'через ' + mins + ' мин' : 'сегодня';
    }
    if (diffDays === 1) return 'завтра';
    if (diffDays === 2) return 'послезавтра';
    if (diffDays < 7) return 'через ' + diffDays + ' ' + U.plural(diffDays, 'день', 'дня', 'дней');
    return U.fmtDate(ts);
  };
  U.fmtDuration = (sec) => {
    sec = Math.max(0, Math.round(sec));
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return m + ':' + U.pad(s);
  };

  /* ---------- Пиньинь ---------- */
  const TONES = { a: 'āáǎà', e: 'ēéěè', i: 'īíǐì', o: 'ōóǒò', u: 'ūúǔù', 'ü': 'ǖǘǚǜ' };
  /** Убирает тоновые знаки (и умляут ü → u). */
  U.stripTones = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').normalize('NFC');
  /** Ключ для нечёткого поиска: без тонов, пробелов и апострофов. */
  U.pinyinLoose = (s) => U.stripTones(U.numToTone(s)).toLowerCase().replace(/v/g, 'u').replace(/[^a-z]/g, '');
  /** Ключ для точного сравнения (тоны сохраняются). */
  U.pinyinKey = (s) =>
    U.numToTone(String(s || ''))
      .normalize('NFC')
      .toLowerCase()
      .replace(/[^a-zāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜü]/g, '');
  U.hasToneMarks = (s) => /[āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]/i.test(String(s || ''));
  /** «ni3 hao3» → «nǐ hǎo». Слоги без цифры не меняются. */
  U.numToTone = (s) =>
    String(s || '').replace(/([a-zA-ZüÜ:]+?)([1-5])(?![0-9])/g, (m, syl, tone) => {
      let x = syl.replace(/u:/g, 'ü').replace(/U:/g, 'Ü').replace(/v/g, 'ü').replace(/V/g, 'Ü');
      const t = Number(tone);
      if (t === 5) return x;
      const low = x.toLowerCase();
      let idx = -1;
      if (low.includes('a')) idx = low.indexOf('a');
      else if (low.includes('e')) idx = low.indexOf('e');
      else if (low.includes('ou')) idx = low.indexOf('o');
      else {
        for (let i = low.length - 1; i >= 0; i--) {
          if ('aeiouü'.includes(low[i])) {
            idx = i;
            break;
          }
        }
      }
      if (idx < 0) return x;
      const ch = low[idx];
      const marked = TONES[ch][t - 1];
      const out = x[idx] === ch ? marked : marked.toUpperCase();
      return x.slice(0, idx) + out + x.slice(idx + 1);
    });

  /* ---------- Иероглифы и русский текст ---------- */
  U.hasHanzi = (s) => /[\u3400-\u9fff\uf900-\ufaff]/.test(String(s || ''));
  /** Нормализация китайского ответа: полуширинные символы, без пробелов и пунктуации. */
  U.normHanzi = (s) =>
    String(s || '')
      .normalize('NFKC')
      .replace(/[\s.,!?;:'"()\[\]{}…·・、，。！？；：“”‘’（）《》〈〉【】—–\-~～\/|*＊]/g, '');
  U.normRu = (s) =>
    String(s || '')
      .toLowerCase()
      .replace(/ё/g, 'е')
      .replace(/\([^)]*\)/g, ' ')
      .replace(/[«»"'.!?…]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  /** Разбивает перевод на отдельные значения: «утро; утром» → ['утро', 'утром']. */
  U.meanings = (ru) =>
    String(ru || '')
      .replace(/\([^)]*\)/g, ' ')
      .split(/[;,/]/)
      .map(U.normRu)
      .filter((m) => m.length > 1);

  /* ---------- Файлы ---------- */
  U.download = (filename, text, mime = 'application/json') => {
    const blob = new Blob([text], { type: mime + ';charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  };
  U.readFileText = (file) =>
    new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result || ''));
      r.onerror = () => reject(r.error || new Error('Не удалось прочитать файл'));
      r.readAsText(file, 'utf-8');
    });
  U.pickFile = (accept) =>
    new Promise((resolve) => {
      const inp = document.createElement('input');
      inp.type = 'file';
      inp.accept = accept || '';
      inp.style.display = 'none';
      inp.addEventListener('change', () => {
        resolve(inp.files && inp.files[0] ? inp.files[0] : null);
        inp.remove();
      });
      document.body.appendChild(inp);
      inp.click();
    });

  /* ---------- Уведомления ---------- */
  U.toast = (msg, type = 'info', ms = 3400) => {
    const root = document.getElementById('toasts');
    if (!root) return;
    const t = document.createElement('div');
    t.className = 'toast toast-' + type;
    t.setAttribute('role', type === 'bad' ? 'alert' : 'status');
    t.textContent = msg;
    root.appendChild(t);
    requestAnimationFrame(() => t.classList.add('show'));
    setTimeout(() => {
      t.classList.remove('show');
      setTimeout(() => t.remove(), 300);
    }, ms);
  };

  /* ---------- Модальные окна ---------- */
  const openModals = [];
  U.modal = ({ title, body, actions = [], wide = false, onClose, closable = true } = {}) => {
    const root = document.getElementById('modalRoot');
    const wrap = document.createElement('div');
    wrap.className = 'modal-backdrop';
    wrap.innerHTML =
      '<div class="modal' + (wide ? ' modal-wide' : '') + '" role="dialog" aria-modal="true">' +
      '<header class="modal-head"><h2>' + U.esc(title || '') + '</h2>' +
      (closable ? '<button class="icon-btn" data-close aria-label="Закрыть">' + HC.icon('x') + '</button>' : '') +
      '</header><div class="modal-body"></div><footer class="modal-foot"></footer></div>';
    const bodyEl = wrap.querySelector('.modal-body');
    if (typeof body === 'string') bodyEl.innerHTML = body;
    else if (body) bodyEl.appendChild(body);
    const prevFocus = document.activeElement;
    let closed = false;
    const close = (result) => {
      if (closed) return;
      closed = true;
      wrap.remove();
      const i = openModals.indexOf(api);
      if (i >= 0) openModals.splice(i, 1);
      document.removeEventListener('keydown', onKey, true);
      if (prevFocus && prevFocus.focus) prevFocus.focus();
      if (onClose) onClose(result);
    };
    const foot = wrap.querySelector('.modal-foot');
    actions.forEach((a) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn ' + (a.cls || '');
      b.innerHTML = a.html || U.esc(a.label);
      b.addEventListener('click', async () => {
        if (a.onClick) {
          const r = await a.onClick(close, wrap);
          if (r === false) return;
        }
        if (a.close !== false) close(a.value);
      });
      foot.appendChild(b);
    });
    const onKey = (e) => {
      if (openModals[openModals.length - 1] !== api) return;
      if (e.key === 'Escape' && closable) {
        e.stopPropagation();
        close();
      }
    };
    document.addEventListener('keydown', onKey, true);
    if (closable) {
      wrap.addEventListener('mousedown', (e) => {
        if (e.target === wrap) close();
      });
      wrap.querySelector('[data-close]').addEventListener('click', () => close());
    }
    root.appendChild(wrap);
    const api = { el: wrap, body: bodyEl, close };
    openModals.push(api);
    setTimeout(() => {
      const f = wrap.querySelector('[autofocus]') || wrap.querySelector('.modal-foot .btn-primary') || wrap.querySelector('.modal-foot .btn');
      if (f) f.focus();
    }, 30);
    return api;
  };
  U.anyModalOpen = () => openModals.length > 0;

  U.confirm = (title, text, { okLabel = 'Подтвердить', danger = false, cancelLabel = 'Отмена' } = {}) =>
    new Promise((resolve) => {
      let result = false;
      U.modal({
        title,
        body: '<p class="muted" style="font-size:15px">' + text + '</p>',
        actions: [
          { label: cancelLabel, cls: 'btn-ghost' },
          { label: okLabel, cls: danger ? 'btn-danger' : 'btn-primary', onClick: () => { result = true; } },
        ],
        onClose: () => resolve(result),
      });
    });
})();
