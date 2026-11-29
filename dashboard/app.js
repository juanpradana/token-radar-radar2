// Token Radar's dashboard. It reads window.RADAR (written beside dashboard/ by main.ts) and renders
// the ranked board, the calibration the model derived from the snapshot's own live peers, the method
// page and a per-protocol detail drawer with the farm plan. No network, no framework, no tracker:
// every byte it shows is already in data.js.
(function () {
  'use strict';

  var D = window.RADAR;
  if (!D) return;
  var WATCH = {};
  (D.watchlist || []).forEach(function (s) { WATCH[s] = true; });

  var state = { q: '', cat: 'all', chain: 'all', minTvl: 0, watch: false, sort: 'implied_value_usd', dir: -1, view: 'board' };

  /* ---------- formatting ---------- */
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return '—';
    var a = Math.abs(n);
    if (a >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (a >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (a >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return '$' + Math.round(n);
  }
  function fmtNum(n) { return (Math.round(n * 1000) / 1000).toString(); }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return '—';
    return (n > 0 ? '+' : '') + n.toFixed(1) + '%';
  }
  function fmtAge(d) {
    if (d === null || d === undefined) return '—';
    if (d >= 730) return (d / 365).toFixed(1) + 'y';
    if (d >= 60) return Math.round(d / 30) + 'mo';
    return Math.max(0, Math.round(d)) + 'd';
  }
  function fmtDate(s) { return s || '—'; }
  function fmtMult(m) { return (m >= 10 ? m.toFixed(1) : m.toFixed(3)) + '×'; }
  function el(tag, attrs) {
    var node = document.createElement(tag), i, k, kids;
    if (attrs) for (k in attrs) if (attrs.hasOwnProperty(k)) {
      if (k === 'class') node.className = attrs[k];
      else if (k === 'text') node.textContent = attrs[k];
      else if (k === 'html') node.innerHTML = attrs[k];
      else if (k.indexOf('on') === 0) node.addEventListener(k.slice(2), attrs[k]);
      else if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, attrs[k]);
    }
    for (i = 2; i < arguments.length; i++) {
      kids = arguments[i];
      if (kids === null || kids === undefined) continue;
      if (Array.isArray(kids)) kids.forEach(function (c) { if (c) node.appendChild(c); });
      else if (typeof kids === 'string') node.appendChild(document.createTextNode(kids));
      else node.appendChild(kids);
    }
    return node;
  }
  function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); }

  /* ---------- header ---------- */
  function renderStats() {
    var host = document.getElementById('stats');
    var top = D.rows[0] || {};
    var facts = [
      ['Board', D.board_size + ' rows', true],
      ['Watchlist', D.watchlist_size + ' named', false],
      ['Early', D.early_size + ' below floor', false],
      ['Peers', D.calibration.curve.peers + ' live', false],
      ['Snapshot', fmtDate(D.as_of), false]
    ];
    clear(host);
    facts.forEach(function (f) {
      host.appendChild(el('div', null,
        el('dt', { text: f[0] }),
        el('dd', { class: f[2] ? 'accent' : '', text: f[1] })
      ));
    });
  }

  /* ---------- board ---------- */
  function categories() {
    var seen = {}, out = [];
    D.rows.forEach(function (r) { var c = r.category || 'None'; if (!seen[c]) { seen[c] = 1; out.push(c); } });
    return out.sort();
  }
  function chains() {
    var seen = {}, out = [];
    D.rows.forEach(function (r) { (r.chains || []).forEach(function (c) { if (!seen[c]) { seen[c] = 1; out.push(c); } }); });
    return out.sort();
  }
  function matches(r) {
    if (state.cat !== 'all' && (r.category || 'None') !== state.cat) return false;
    if (state.chain !== 'all' && (r.chains || []).indexOf(state.chain) < 0) return false;
    if (state.minTvl && r.tvl_usd < state.minTvl) return false;
    if (state.watch && !WATCH[r.slug]) return false;
    if (!state.q) return true;
    var q = state.q.toLowerCase();
    return (r.name + ' ' + r.slug + ' ' + (r.category || '') + ' ' + (r.chains || []).join(' ')).toLowerCase().indexOf(q) >= 0;
  }
  function visible() {
    var out = D.rows.filter(matches);
    var key = state.sort, dir = state.dir;
    out.sort(function (a, b) {
      var x = a[key], y = b[key];
      if (typeof x === 'string' || typeof y === 'string') {
        x = (x || '').toString().toLowerCase(); y = (y || '').toString().toLowerCase();
        return x < y ? -dir : x > y ? dir : 0;
      }
      if (x === null || x === undefined) x = -Infinity;
      if (y === null || y === undefined) y = -Infinity;
      return (x - y) * dir;
    });
    return out;
  }
  function renderTable() {
    var rows = visible(), body = document.getElementById('rows');
    clear(body);
    rows.forEach(function (r, i) {
      var tr = el('tr', { class: r.rank <= 3 ? 'top3' : '', onclick: function () { openDetail(r); } },
        el('td', { class: 'rank num', text: '#' + r.rank }),
        el('td', { class: 'name' },
          r.name,
          el('span', { class: 'chains', text: (r.chains || []).slice(0, 4).join(' · ') + (WATCH[r.slug] ? ' · watchlist' : '') })
        ),
        el('td', null, el('span', { class: 'chip' + (WATCH[r.slug] ? ' watch' : ''), text: r.category || 'None' })),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num' }, el('span', { class: 'imp', text: fmtUsd(r.implied_value_usd) })),
        el('td', { class: 'num ' + (r.change_7d > 0 ? 'pos' : r.change_7d < 0 ? 'negv' : ''), text: fmtPct(r.change_7d) }),
        el('td', { class: 'num', text: fmtAge(r.age_days) }),
        el('td', { class: 'num' }, el('span', { class: 'mult', text: fmtMult(r.implied_value_usd / r.tvl_usd) }))
      );
      body.appendChild(tr);
    });
    var empty = document.getElementById('empty');
    empty.hidden = rows.length > 0;
    document.getElementById('count').innerHTML = 'Showing <b>' + rows.length + '</b> of <b>' + D.rows.length +
          '</b> ranked protocols · ranked by implied launch value · admission floor ' + fmtUsd(D.floor_usd) +
          ' (above it: watchlist only) · model ' + D.model_version;
  }
  function renderFilters() {
    var catSel = document.getElementById('category'), chainSel = document.getElementById('chain');
    clear(catSel); clear(chainSel);
    catSel.appendChild(el('option', { value: 'all', text: 'all categories' }));
    categories().forEach(function (c) { catSel.appendChild(el('option', { value: c, text: c })); });
    chainSel.appendChild(el('option', { value: 'all', text: 'all chains' }));
    chains().forEach(function (c) { chainSel.appendChild(el('option', { value: c, text: c })); });
    catSel.addEventListener('change', function () { state.cat = catSel.value; renderTable(); });
    chainSel.addEventListener('change', function () { state.chain = chainSel.value; renderTable(); });
    document.getElementById('minTvl').addEventListener('change', function (e) { state.minTvl = Number(e.target.value) || 0; renderTable(); });
    document.getElementById('watchOnly').addEventListener('change', function (e) { state.watch = e.target.checked; renderTable(); });
    document.getElementById('q').addEventListener('input', function (e) { state.q = e.target.value.trim(); renderTable(); });
    document.getElementById('reset').addEventListener('click', function () {
      state.q = ''; state.cat = 'all'; state.chain = 'all'; state.minTvl = 0; state.watch = false;
      document.getElementById('q').value = ''; catSel.value = 'all'; chainSel.value = 'all';
      document.getElementById('minTvl').value = '0'; document.getElementById('watchOnly').checked = false;
      renderTable();
    });
    Array.prototype.forEach.call(document.querySelectorAll('th[data-sort]'), function (th) {
      th.addEventListener('click', function () {
        var key = th.getAttribute('data-sort');
        if (state.sort === key) state.dir *= -1; else { state.sort = key; state.dir = key === 'name' || key === 'category' ? 1 : -1; }
        renderTable();
      });
    });
  }

  /* ---------- detail ---------- */
  function openDetail(r) {
    var host = document.getElementById('detail');
    clear(host);
    var model = D.model;
    var growthMult = r.growth_multiplier, maturityMult = r.maturity_multiplier;
    var bars = [
          ['fitted base', r.base_multiple, 3],
          ['category factor', r.category_factor, 2],
          ['growth tilt', growthMult, 1.2],
          ['maturity tilt', maturityMult, 1.2]
        ];
    var maxBar = 0;
    bars.forEach(function (b) { maxBar = Math.max(maxBar, b[1]); });
    host.appendChild(el('button', { class: 'ghost close', onclick: closeDetail, text: 'Close' }));
    host.appendChild(el('p', { class: 'kicker', text: 'Rank #' + r.rank + ' of ' + D.board_size + (WATCH[r.slug] ? ' · on the watchlist' : ' · below the floor, found by the radar') }));
    host.appendChild(el('h2', { text: r.name }));
    host.appendChild(el('p', { class: 'bigsub', text: (r.category || 'None') + ' · ' + (r.chains || []).join(', ') + ' · listed ' + fmtDate(r.listed_at) }));
    host.appendChild(el('p', { class: 'bigval', text: fmtUsd(r.implied_value_usd) }));
    host.appendChild(el('p', { class: 'bigsub', text: 'implied launch value, from ' + fmtUsd(r.tvl_usd) + ' of TVL today' }));

    var kv = el('dl', { class: 'kv' },
      el('div', null, el('dt', { text: 'TVL now' }), el('dd', { text: fmtUsd(r.tvl_usd) })),
      el('div', null, el('dt', { text: '7-day change' }), el('dd', { text: fmtPct(r.change_7d) })),
      el('div', null, el('dt', { text: 'Age' }), el('dd', { text: fmtAge(r.age_days) + (r.age_days === null ? '' : ' (' + r.age_days + 'd)') })),
      el('div', null, el('dt', { text: 'Token' }), el('dd', { text: 'none recorded' })),
      el('div', null, el('dt', { text: 'Size band' }), el('dd', { text: r.band + ' (' + r.band_n + ' peers)' })),
      el('div', null, el('dt', { text: 'Category peers' }), el('dd', { text: r.category_n + '' })),
      el('div', null, el('dt', { text: 'Slug' }), el('dd', { text: r.slug })),
      el('div', null, el('dt', { text: 'Model' }), el('dd', { text: D.model_version }))
    );
    host.appendChild(kv);

    host.appendChild(el('h3', { text: 'Why this value' }));
    var barsHost = el('div', { class: 'bars' });
    bars.forEach(function (b) {
      barsHost.appendChild(el('div', { class: 'bar-row' },
        el('span', { text: b[0] }),
        el('div', { class: 'bar-track' }, el('div', { class: 'bar-fill', style: 'width:' + Math.max(3, Math.min(100, (b[1] / maxBar) * 100)) + '%' })),
        el('b', { text: fmtMult(b[1]) })
      ));
    });
    host.appendChild(barsHost);
    host.appendChild(el('p', { class: 'formula mini-f', text: fmtUsd(r.tvl_usd) + ' × ' + fmtMult(r.base_multiple) + ' × ' + fmtMult(r.category_factor) + ' × ' + fmtMult(growthMult) + ' × ' + fmtMult(maturityMult) + ' = ' + fmtUsd(r.implied_value_usd) }));

    host.appendChild(el('h3', { text: 'Farm plan' }));
    var ol = el('ol', { class: 'steps' });
    (r.farm_steps || []).forEach(function (s) { ol.appendChild(el('li', { text: s })); });
    host.appendChild(ol);
    host.hidden = false;
    document.documentElement.style.overflow = 'hidden';
  }
  function closeDetail() {
    var host = document.getElementById('detail');
    host.hidden = true;
    clear(host);
    document.documentElement.style.overflow = '';
  }

  /* ---------- calibration ---------- */
  function renderCalibration() {
    var c = D.calibration, curve = c.curve;
    document.getElementById('curve-formula').textContent =
      'M(TVL) = exp(' + curve.intercept.toFixed(3) + ' + (' + curve.slope.toFixed(3) + ') × ln TVL)';
    document.getElementById('curve-note').textContent =
      'Fitted by Theil–Sen over the snapshot\'s ' + curve.peers + ' live-token protocols, in log space. ' +
      'Residual spread ' + curve.rsd_log.toFixed(2) + ' in logs: the market\'s own dispersion, which the board does not pretend to remove.';

    var bands = document.getElementById('bands');
    clear(bands);
    bands.appendChild(el('tr', null, el('th', { text: 'TVL band' }), el('th', { text: 'Peers' }), el('th', { text: 'Multiple' })));
    c.bands.forEach(function (b) {
      var lo = b.lo === 0 ? '0' : fmtUsd(b.lo), hi = b.hi === Infinity ? '∞' : fmtUsd(b.hi);
      bands.appendChild(el('tr', null,
        el('td', { text: lo + ' – ' + hi }),
        el('td', { text: b.n + '' }),
        el('td', null, fmtMult(b.ratio))
      ));
    });

    var cats = document.getElementById('cats');
    clear(cats);
    cats.appendChild(el('tr', null, el('th', { text: 'Category' }), el('th', { text: 'Peers' }), el('th', { text: 'Factor' }), el('th', { text: '' })));
    c.categories.slice(0, 40).forEach(function (k) {
      var pct = Math.max(2, Math.min(100, (k.factor / 1.8) * 100));
      cats.appendChild(el('tr', null,
        el('td', { text: k.name }),
        el('td', { text: k.n + (k.source === 'fallback' ? ' (none)' : '') }),
        el('td', { text: k.factor.toFixed(2) + '×' }),
        el('td', null, el('span', { class: 'bar', style: 'width:' + pct + '%' }))
      ));
    });

    drawChart();
  }
  function drawChart() {
    // Log-log scatter of every live peer, with the fitted line. Pure SVG, no library.
    var host = document.getElementById('chart');
    clear(host);
    var pts = [];
    D.rows.forEach(function () {});
    var live = window.RADAR.live || [];
    // the peers used for the fit: the snapshot's live protocols with TVL >= 1e5
    (D.peers || []).forEach(function (p) { pts.push(p); });
    if (!pts.length) {
      // fall back to the published live table when the full peer list is absent
      live.forEach(function (p) { pts.push({ tvl: p.tvl_usd, ratio: p.mcap_over_tvl }); });
    }
    var W = 760, H = 330, pad = { l: 62, r: 16, t: 14, b: 34 };
    var xs = pts.map(function (p) { return p.tvl; }).filter(function (v) { return v > 0; });
    var ys = pts.map(function (p) { return p.ratio; }).filter(function (v) { return v > 0; });
    if (!xs.length || !ys.length) return;
    var x0 = Math.log(Math.min.apply(null, xs)), x1 = Math.log(Math.max.apply(null, xs));
    var y0 = Math.log(Math.min.apply(null, ys)), y1 = Math.log(Math.max.apply(null, ys));
    function sx(v) { return pad.l + (Math.log(v) - x0) / (x1 - x0) * (W - pad.l - pad.r); }
    function sy(v) { return H - pad.b - (Math.log(v) - y0) / (y1 - y0) * (H - pad.t - pad.b); }
    var ns = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', 'Market cap over TVL against TVL, for every live-token protocol in the snapshot, with the fitted power curve');
    function line(x1_, y1_, x2_, y2_, cls) {
      var l = document.createElementNS(ns, 'line');
      l.setAttribute('x1', x1_); l.setAttribute('y1', y1_); l.setAttribute('x2', x2_); l.setAttribute('y2', y2_);
      l.setAttribute('class', cls || 'gridline');
      svg.appendChild(l);
    }
    function label(x, y, t, anchor) {
      var e = document.createElementNS(ns, 'text');
      e.setAttribute('x', x); e.setAttribute('y', y); e.textContent = t;
      if (anchor) e.setAttribute('text-anchor', anchor);
      svg.appendChild(e);
    }
    var decades = [1e5, 1e6, 1e7, 1e8, 1e9, 1e10];
    decades.forEach(function (d) {
      if (d < Math.exp(x0) || d > Math.exp(x1)) return;
      line(sx(d), pad.t, sx(d), H - pad.b);
      label(sx(d), H - pad.b + 14, fmtUsd(d), 'middle');
    });
    [0.01, 0.1, 1, 10].forEach(function (v) {
      if (v < Math.exp(y0) || v > Math.exp(y1)) return;
      line(pad.l, sy(v), W - pad.r, sy(v));
      label(pad.l - 8, sy(v) + 3, v + '×', 'end');
    });
    pts.forEach(function (p) {
      if (!(p.tvl > 0) || !(p.ratio > 0)) return;
      var dot = document.createElementNS(ns, 'circle');
      dot.setAttribute('cx', sx(p.tvl)); dot.setAttribute('cy', sy(p.ratio)); dot.setAttribute('r', 2.6);
      dot.setAttribute('fill', '#3e8f74'); dot.setAttribute('opacity', '0.72');
      svg.appendChild(dot);
    });
    var curve = D.calibration.curve;
    var fx1 = Math.exp(x0), fx2 = Math.exp(x1);
    var fy1 = Math.exp(curve.intercept + curve.slope * Math.log(fx1));
    var fy2 = Math.exp(curve.intercept + curve.slope * Math.log(fx2));
    var fit = document.createElementNS(ns, 'line');
    fit.setAttribute('x1', sx(fx1)); fit.setAttribute('y1', sy(fy1));
    fit.setAttribute('x2', sx(fx2)); fit.setAttribute('y2', sy(fy2));
    fit.setAttribute('stroke', '#2fbf8f'); fit.setAttribute('stroke-width', '2');
    svg.appendChild(fit);
    label(sx(fx1) + 6, sy(fy1) - 8, 'fit', 'start');
    host.appendChild(svg);
    document.getElementById('chart-caption').textContent =
      pts.length + ' live-token peers · market cap over TVL, against TVL';
  }

  /* ---------- method ---------- */
  function renderMethod() {
    document.getElementById('m-early').textContent = D.early_size.toLocaleString();
    document.getElementById('m-board').textContent = D.board_size.toLocaleString();
    var host = document.getElementById('excluded');
    clear(host);
    host.appendChild(el('tr', null, el('th', { text: 'Protocol' }), el('th', { text: 'Category' }), el('th', { text: 'TVL' }), el('th', { text: 'Why it is not ranked' })));
    (D.excluded || []).slice(0, 60).forEach(function (e) {
      host.appendChild(el('tr', null,
        el('td', { text: e.name }),
        el('td', { text: e.category || 'None' }),
        el('td', { text: fmtUsd(e.tvl_usd) }),
        el('td', { text: e.reason })
      ));
    });
  }

  /* ---------- tabs, provenance, boot ---------- */
  function setView(v) {
    state.view = v;
    ['board', 'calibration', 'method'].forEach(function (name) {
      var tab = document.getElementById('tab-' + (name === 'board' ? 'board' : name === 'calibration' ? 'cal' : 'method'));
      var panel = document.getElementById('panel-' + (name === 'board' ? 'board' : name === 'calibration' ? 'cal' : 'method'));
      var on = name === v;
      tab.setAttribute('aria-selected', on ? 'true' : 'false');
      panel.hidden = !on;
    });
    if (v === 'calibration') renderCalibration();
    if (v === 'method') renderMethod();
  }
  document.getElementById('tab-board').addEventListener('click', function () { setView('board'); });
  document.getElementById('tab-cal').addEventListener('click', function () { setView('calibration'); });
  document.getElementById('tab-method').addEventListener('click', function () { setView('method'); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeDetail(); });

  // Deep links, so a screenshot and a colleague's link open the same view: #view=calibration,
  // #q=borrow, #cat=Lending, #chain=Base, #minTvl=1000000, #watch=1 and #detail=<slug>.
  function readHash() {
    var h = window.location.hash.slice(1);
    if (!h) return;
    var p = {};
    h.split('&').forEach(function (kv) { var i = kv.indexOf('='); if (i > 0) p[decodeURIComponent(kv.slice(0, i))] = decodeURIComponent(kv.slice(i + 1)); });
    if (p.q) { state.q = p.q; document.getElementById('q').value = p.q; }
    if (p.cat) { state.cat = p.cat; document.getElementById('category').value = p.cat; }
    if (p.chain) { state.chain = p.chain; document.getElementById('chain').value = p.chain; }
    if (p.minTvl) { state.minTvl = Number(p.minTvl) || 0; document.getElementById('minTvl').value = String(state.minTvl); }
    if (p.watch === '1') { state.watch = true; document.getElementById('watchOnly').checked = true; }
    if (p.view === 'calibration' || p.view === 'method') state.view = p.view;
    if (p.detail) state.wantDetail = p.detail;
  }

  document.getElementById('provenance').textContent =
      'Snapshot ' + D.as_of + ' from ' + D.source + ' · admission floor ' + fmtUsd(D.floor_usd) +
      ' (above it: watchlist only) · model ' + D.model_version + ' · ' + D.calibration.curve.peers + ' live-token peers, ' +
      D.board_size + ' rows ranked, ' + (D.excluded || []).length + ' set aside.';
  renderStats();
  renderFilters();
  readHash();
  renderTable();
  setView(state.view || 'board');
  if (state.wantDetail) {
    var hit = D.rows.filter(function (r) { return r.slug === state.wantDetail; })[0];
    if (hit) openDetail(hit);
  }
})();