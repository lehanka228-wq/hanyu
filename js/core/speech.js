/* Озвучивание через Web Speech API (zh-CN). Работает только если в системе/браузере есть китайский голос. */
(function () {
  'use strict';
  const HC = window.HC;
  const SP = (HC.speech = {
    supported: typeof window !== 'undefined' && 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window,
    voices: [],
    zhVoices: [],
    ready: false,
    listeners: [],
  });

  function rank(v) {
    let r = 0;
    if (/^zh[-_]CN/i.test(v.lang) || /^cmn/i.test(v.lang)) r += 10;
    else if (/^zh[-_](TW|HK)/i.test(v.lang)) r += 4;
    if (v.localService) r += 2;
    if (/xiaoxiao|yunxi|huihui|yaoyao|kangkang|ting-ting|tingting|google/i.test(v.name)) r += 1;
    return r;
  }

  function load() {
    if (!SP.supported) return;
    SP.voices = window.speechSynthesis.getVoices() || [];
    SP.zhVoices = SP.voices.filter((v) => /^(zh|cmn|yue)/i.test(v.lang) || /chinese|中文|普通话|國語|粵語/i.test(v.name)).sort((a, b) => rank(b) - rank(a));
    if (SP.voices.length) SP.ready = true;
    SP.listeners.forEach((fn) => fn());
  }

  SP.init = () => {
    if (!SP.supported) {
      SP.ready = true;
      return;
    }
    load();
    if (window.speechSynthesis.addEventListener) window.speechSynthesis.addEventListener('voiceschanged', load);
    else window.speechSynthesis.onvoiceschanged = load;
    // Некоторые браузеры отдают голоса с задержкой.
    setTimeout(() => { SP.ready = true; load(); }, 1500);
  };
  SP.onChange = (fn) => SP.listeners.push(fn);
  SP.hasChinese = () => SP.supported && SP.zhVoices.length > 0;

  SP.voice = () => {
    const pref = HC.store.db && HC.store.db.settings.voiceURI;
    return (pref && SP.zhVoices.find((v) => v.voiceURI === pref)) || SP.zhVoices[0] || null;
  };

  SP.unavailableReason = () => {
    if (!SP.supported) return 'Ваш браузер не поддерживает синтез речи (Web Speech API). Попробуйте Chrome, Edge или Safari.';
    if (!SP.ready) return 'Голоса ещё загружаются, попробуйте через секунду.';
    return 'В системе не найден китайский голос (zh-CN). Установите китайский языковой пакет с речью (Windows: Параметры → Время и язык → Язык → добавить «Китайский (упрощённое письмо)» с функцией «Речь»; Android: настройки синтеза речи Google → китайский) или откройте приложение в Chrome/Edge.';
  };

  /** Произносит текст. Возвращает Promise<boolean> — удалось ли запустить озвучку. */
  SP.speak = (text, opts = {}) => {
    if (!SP.hasChinese() || !text) return Promise.resolve(false);
    const synth = window.speechSynthesis;
    try {
      synth.cancel();
      const u = new SpeechSynthesisUtterance(String(text).replace(/[…·]/g, ' '));
      const v = SP.voice();
      if (v) u.voice = v;
      u.lang = v ? v.lang : 'zh-CN';
      const base = (HC.store.db && HC.store.db.settings.rate) || 0.85;
      u.rate = opts.rate || base;
      u.pitch = 1;
      return new Promise((resolve) => {
        let done = false;
        const fin = (ok) => { if (!done) { done = true; resolve(ok); } };
        u.onend = () => fin(true);
        u.onerror = () => fin(false);
        synth.speak(u);
        if (synth.paused) synth.resume();
        setTimeout(() => fin(true), 6000);
      });
    } catch (e) {
      return Promise.resolve(false);
    }
  };
  SP.stop = () => { if (SP.supported) try { window.speechSynthesis.cancel(); } catch (e) { /* ignore */ } };
})();
