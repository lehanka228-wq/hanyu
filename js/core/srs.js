/* Интервальное повторение — упрощённый SM-2 (как в Anki).
   Состояния: new → learning (шаги 1 мин и 10 мин) → review (интервалы в днях).
   Статусы для интерфейса:
   - «Новое»               — слово ещё ни разу не проверялось;
   - «Изучается»           — в процессе запоминания;
   - «Требует повторения»  — срок повторения наступил (сегодня или раньше);
   - «Выучено»             — минимум 3 успешных повторения подряд в разные дни (уровень ≥ 3).
   Одного правильного ответа для статуса «Выучено» недостаточно. */
(function () {
  'use strict';
  const HC = window.HC;
  const U = HC.util;
  const MIN = 60000;
  const STEPS = [1 * MIN, 10 * MIN];
  const MAX_INTERVAL = 60;
  const LEARNED_LEVEL = 3;

  const SRS = (HC.srs = {});
  SRS.LEARNED_LEVEL = LEARNED_LEVEL;

  SRS.LABELS = { new: 'Новое', learning: 'Изучается', due: 'Требует повторения', learned: 'Выучено' };
  SRS.SHORT = { new: 'Новое', learning: 'Изучается', due: 'Повторить', learned: 'Выучено' };

  SRS.status = (w, now = Date.now()) => {
    const s = w.srs;
    if (!s || s.state === 'new') return 'new';
    if (s.due <= U.endOfDay(now)) return 'due';
    if (s.state === 'review' && s.level >= LEARNED_LEVEL && s.streak >= 3) return 'learned';
    return 'learning';
  };

  SRS.isDue = (w, now = Date.now()) => w.srs.state !== 'new' && w.srs.due <= U.endOfDay(now);

  SRS.counts = (words) => {
    const c = { total: words.length, new: 0, learning: 0, due: 0, learned: 0 };
    const now = Date.now();
    words.forEach((w) => c[SRS.status(w, now)]++);
    return c;
  };

  SRS.dueWords = (words) => {
    const end = U.endOfDay();
    return words.filter((w) => w.srs.state !== 'new' && w.srs.due <= end).sort((a, b) => a.srs.due - b.srs.due);
  };

  SRS.accuracy = (words) => {
    let c = 0, t = 0;
    words.forEach((w) => { c += w.stats.correct; t += w.stats.correct + w.stats.wrong; });
    return { correct: c, total: t, pct: t ? Math.round((c / t) * 100) : null };
  };

  /** Готовность к экзамену: средняя доля уровня (до «выучено») по всем словам. */
  SRS.readiness = (words) => {
    if (!words.length) return 0;
    let sum = 0;
    words.forEach((w) => {
      const s = w.srs;
      if (s.state === 'new') return;
      const lvl = Math.min(s.level, LEARNED_LEVEL) + (s.state === 'learning' ? 0.3 : 0);
      sum += Math.min(1, lvl / LEARNED_LEVEL);
    });
    return Math.round((sum / words.length) * 100);
  };

  /* ---------- Дневная статистика ---------- */
  SRS.today = () => {
    const db = HC.store.db;
    const k = U.dayKey();
    if (!db.stats.daily[k]) db.stats.daily[k] = { reviews: 0, correct: 0, wrong: 0, newSeen: 0 };
    return db.stats.daily[k];
  };
  SRS.todayStats = () => HC.store.db.stats.daily[U.dayKey()] || { reviews: 0, correct: 0, wrong: 0, newSeen: 0 };
  SRS.streakDays = () => {
    const daily = HC.store.db.stats.daily;
    let d = new Date();
    let n = 0;
    if (!(daily[U.dayKey(d)] && daily[U.dayKey(d)].reviews)) d = new Date(Date.now() - U.DAY);
    while (daily[U.dayKey(d)] && daily[U.dayKey(d)].reviews > 0) {
      n++;
      d = new Date(d.getTime() - U.DAY);
    }
    return n;
  };

  /** Учитывает показ нового слова (для дневного лимита новых слов). */
  SRS.introduce = (w) => {
    if (w.srs.state !== 'new' || w._introduced) return;
    w._introduced = true;
    SRS.today().newSeen++;
  };

  /** Ограничение интервала, чтобы слово успело повториться до экзамена. */
  function examCap() {
    const days = U.daysUntil(HC.store.db.settings.examDate);
    if (days == null || days <= 0) return MAX_INTERVAL;
    return Math.max(1, Math.min(MAX_INTERVAL, Math.floor(days / 2)));
  }

  /**
   * Обрабатывает ответ.
   * grade: 'again' — ошибка, 'hard' — верно с подсказкой, 'good' — верно.
   */
  SRS.answer = (w, grade, opts = {}) => {
    const s = w.srs;
    const now = Date.now();
    const wasNew = s.state === 'new';
    const wasDue = s.due <= U.endOfDay(now);
    const day = SRS.today();
    if (wasNew && !w._introduced) day.newSeen++;
    delete w._introduced;

    day.reviews++;
    HC.store.db.stats.totalReviews++;
    s.reps++;
    s.lastReview = now;

    if (grade === 'again') {
      day.wrong++;
      w.stats.wrong++;
      s.lapses++;
      s.streak = 0;
      s.level = Math.max(0, s.level - 2);
      s.ease = Math.max(1.3, +(s.ease - 0.2).toFixed(2));
      s.state = 'learning';
      s.step = 0;
      s.interval = 0;
      s.due = now + STEPS[0];
    } else {
      day.correct++;
      w.stats.correct++;
      if (s.state === 'new' || s.state === 'learning') {
        if (grade === 'hard') {
          s.state = 'learning';
          s.due = now + 5 * MIN;
        } else {
          s.step = (wasNew ? 0 : s.step) + 1;
          if (s.step < STEPS.length) {
            s.state = 'learning';
            s.due = now + STEPS[s.step];
          } else {
            // Слово «выпускается» из изучения: первое повторение завтра.
            s.state = 'review';
            s.step = 0;
            s.interval = Math.max(1, s.interval || 1);
            s.level = Math.max(1, s.level + 1);
            s.streak++;
            s.due = now + s.interval * U.DAY;
          }
        }
      } else {
        // Повторение выученного слова.
        if (wasDue || opts.force) {
          const factor = grade === 'hard' ? 1.2 : s.ease;
          let next = Math.max(s.interval + 1, Math.round(s.interval * factor));
          next = Math.min(next, examCap());
          s.interval = Math.max(1, next);
          s.ease = grade === 'hard' ? Math.max(1.3, +(s.ease - 0.15).toFixed(2)) : Math.min(3, +(s.ease + 0.03).toFixed(2));
          if (grade !== 'hard') s.level++;
          s.streak++;
          s.due = now + s.interval * U.DAY;
        }
        // Досрочная практика правильного слова не сдвигает расписание.
      }
    }
    HC.store.save();
    return { wasNew, status: SRS.status(w, now) };
  };
})();
