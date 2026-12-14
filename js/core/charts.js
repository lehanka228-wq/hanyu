/* Простые SVG-графики без внешних библиотек (работают офлайн). */
(function () {
  'use strict';
  const HC = window.HC;
  const U = HC.util;
  const C = (HC.charts = {});

  /** Столбчатая диаграмма с накоплением: data = [{label, sub, parts:[{v, color, name}]}] */
  C.stackedBars = (data, { height = 220 } = {}) => {
    const W = 460;
    const H = Math.round(height * 0.85);
    const padL = 28, padR = 6, padT = 22, padB = 40;
    const innerW = W - padL - padR;
    const innerH = H - padT - padB;
    const totals = data.map((d) => d.parts.reduce((s, p) => s + p.v, 0));
    const max = Math.max(4, ...totals);
    const niceMax = Math.ceil(max / 4) * 4;
    const slot = innerW / data.length;
    const bw = Math.min(46, slot * 0.56);
    let svg = '<svg class="chart" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="График активности">';
    for (let i = 0; i <= 4; i++) {
      const y = padT + innerH - (innerH * i) / 4;
      svg += '<line class="grid-line" x1="' + padL + '" x2="' + (W - padR) + '" y1="' + y + '" y2="' + y + '"/>';
      svg += '<text x="' + (padL - 8) + '" y="' + (y + 4) + '" text-anchor="end">' + Math.round((niceMax * i) / 4) + '</text>';
    }
    data.forEach((d, i) => {
      const x = padL + slot * i + (slot - bw) / 2;
      let y = padT + innerH;
      d.parts.forEach((p, pi) => {
        if (!p.v) return;
        const h = (innerH * p.v) / niceMax;
        y -= h;
        const isTop = pi === d.parts.length - 1 || d.parts.slice(pi + 1).every((q) => !q.v);
        svg += '<rect x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + Math.max(0, h - (isTop ? 0 : 1.5)).toFixed(1) + '" rx="' + (isTop ? 6 : 2) + '" fill="' + p.color + '"><title>' + U.esc(d.label + ': ' + p.name + ' — ' + p.v) + '</title></rect>';
      });
      if (totals[i]) svg += '<text class="val" x="' + (x + bw / 2) + '" y="' + (y - 6) + '" text-anchor="middle">' + totals[i] + '</text>';
      svg += '<text x="' + (x + bw / 2) + '" y="' + (H - 22) + '" text-anchor="middle" style="font-weight:700">' + U.esc(d.label) + '</text>';
      if (d.sub) svg += '<text x="' + (x + bw / 2) + '" y="' + (H - 7) + '" text-anchor="middle">' + U.esc(d.sub) + '</text>';
    });
    return svg + '</svg>';
  };

  /** Горизонтальные полосы: items = [{name, value (0..100), label, color}] */
  C.hbars = (items) =>
    '<div class="hbars">' +
    items
      .map(
        (it) =>
          '<div class="hbar"><span class="hbar-name" title="' + U.esc(it.title || it.name) + '">' + U.esc(it.name) + '</span>' +
          '<div class="bar' + (it.ok ? ' ok' : '') + '"><span style="width:' + U.clamp(it.value, 0, 100) + '%' + (it.color ? ';background:' + it.color : '') + '"></span></div>' +
          '<span class="hbar-val">' + U.esc(it.label != null ? it.label : it.value + '%') + '</span></div>'
      )
      .join('') +
    '</div>';

  /** Полоса распределения по статусам. */
  C.statusBar = (counts) => {
    const parts = [
      ['learned', 'Выучено', 'var(--c-learned)'],
      ['learning', 'Изучается', 'var(--c-learning)'],
      ['due', 'Требует повторения', 'var(--c-due)'],
      ['new', 'Новые', 'var(--c-new)'],
    ];
    const total = counts.total || 1;
    return (
      '<div class="stackbar">' +
      parts.filter(([k]) => counts[k]).map(([k, n, c]) => '<span style="width:' + (counts[k] / total) * 100 + '%;background:' + c + '" title="' + n + ': ' + counts[k] + '"></span>').join('') +
      '</div><div class="legend">' +
      parts.map(([k, n, c]) => '<span><i style="background:' + c + '"></i>' + n + ': <b>' + counts[k] + '</b></span>').join('') +
      '</div>'
    );
  };
})();
