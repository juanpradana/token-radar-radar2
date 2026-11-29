// Token Radar — the dashboard behind the board.
//
// It reads window.RADAR, the compact payload main.ts writes beside this page as
// rows.js, and rebuilds the board from it: every column, every filter, the
// per-protocol detail view and the farm plan. Nothing is fetched: no network,
// no framework, no tracker. The rows travel as one line per protocol, tab
// separated, with the categories held once in a small table the lines index
// into, so the whole dataset stays small enough to sit in one visible script.
//
// The model is not a black box here. A line holds only the snapshot's own
// figures — TVL, the 7 day change, the age, the chains — and the page derives
// the implied value from them with the same curve, band table and category
// factors the build used, so the arithmetic on screen is checkable against
// board.json. See impliedOf() and extractOf() below for that.
(function () {
  'use strict';

  var D = window.RADAR;
  if (!D) return;

  var CURVE = D.c;
  var COEF = D.m;
  var BANDS = D.b;
  var CATS = D.k;
  var WATCH = {};
  (D.w || []).forEach(function (s) { WATCH[s] = true; });

  /* ---------- the model, replayed in the page ---------- */

  function clamp(x, lo, hi) { return x < lo ? lo : x > hi ? hi : x; }

  // Why: the fit is log-log and mcap/TVL falls as TVL rises, so the base
  // multiple is a curve in the protocol's own TVL, not a flat number.
  function baseMultiple(tvl) {
    if (!(tvl > 0)) return COEF.band_base_floor;
    return clamp(Math.exp(CURVE.i + CURVE.s * Math.log(tvl)), COEF.band_base_floor, COEF.band_base_ceil);
  }
  function bandOf(tvl) {
    for (var i = 0; i < BANDS.length; i++) if (tvl >= BANDS[i][0] && tvl < BANDS[i][1]) return { lo: BANDS[i][0], hi: BANDS[i][1], n: BANDS[i][2], ratio: BANDS[i][3] };
    return null;
  }
  // Why: a protocol growing into its metrics is worth more than one bleeding out.
  function growthMult(chg) { return 1 + (clamp(chg, COEF.growth_floor, COEF.growth_cap) / 100) * COEF.growth_weight; }
  // Why: a launch is priced on a settled record, so age tilts the multiple up to a cap.
  function maturityMult(age) {
    var a = age === null || age === undefined ? COEF.unknown_age_days : age;
    return COEF.maturity_floor + (clamp(a, 0, COEF.maturity_days) / COEF.maturity_days) * COEF.maturity_range;
  }
  function catFactor(cat) {
    for (var i = 0; i < CATS.length; i++) if (CATS[i][0] === cat) return CATS[i][2];
    return 1;
  }
  function catPeers(cat) { for (var i = 0; i < CATS.length; i++) if (CATS[i][0] === cat) return CATS[i][1]; return 0; }

  // The one line the whole board rests on. board.json holds the same number.
  function impliedOf(tvl, cat, chg, age) {
    return Math.max(1, Math.round(tvl * baseMultiple(tvl) * catFactor(cat) * growthMult(chg || 0) * maturityMult(age)));
  }
  function extractOf(r) {
    return {
      base: baseMultiple(r.tvl_usd),
      cat: catFactor(r.category),
      catN: catPeers(r.category),
      growth: growthMult(r.change_7d || 0),
      maturity: maturityMult(r.age_days),
      band: bandOf(r.tvl_usd)
    };
  }

  /* ---------- the rows ---------- */

  var rows = (D.d || '').split('\n').filter(Boolean).map(function (line) {
    var f = line.split('\t');
    var cat = CATS[+f[3]] ? CATS[+f[3]][0] : 'None';
    var row = {
      rank: +f[0],
      slug: f[1],
      name: f[2],
      category: cat,
      chains: f[4] ? f[4].split(',') : [],
      tvl_usd: +f[5],
      change_7d: f[6] === '' ? null : +f[6],
      age_days: f[7] === '' ? null : +f[7],
      implied_value_usd: +f[8],
      odds: f[9] === '' || f[9] === undefined ? undefined : +f[9],
      expected_value: f[10] === '' || f[10] === undefined ? undefined : +f[10],
      net_per_hour: f[11] === '' || f[11] === undefined ? undefined : +f[11],
      payback_days: f[12] === '' || f[12] === undefined ? undefined : +f[12],
      roi: f[13] === '' || f[13] === undefined ? undefined : +f[13],
      watch: !!WATCH[f[1]],
      farm_steps: null
    };
    row.base_multiple = baseMultiple(row.tvl_usd);
    var e = extractOf(row);
    row.band = e.band;
    row.band_base = e.band ? e.band.ratio : null;
    row.band_n = e.band ? e.band.n : 0;
    row.category_factor = e.cat;
    row.category_n = e.catN;
    row.growth_multiplier = e.growth;
    row.maturity_multiplier = e.maturity;
    // The page's own arithmetic, kept for a visible cross-check against board.json.
    row.implied_check = impliedOf(row.tvl_usd, row.category, row.change_7d, row.age_days);
    return row;
  });

  /* ---------- formatting ---------- */

  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return '—';
    var a = Math.abs(n);
    if (a >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (a >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (a >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return '$' + Math.round(n);
  }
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
  function fmtMult(m) { return (m >= 10 ? m.toFixed(1) : m.toFixed(3)) + '×'; }
  function fmtInt(n) { return n.toLocaleString('en-US'); }
  function el(tag, attrs) {
    var node = document.createElement(tag), i, k, kids;
    if (attrs) for (k in attrs) if (Object.prototype.hasOwnProperty.call(attrs, k)) {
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

  /* ---------- filters ---------- */

  var state = { q: '', cat: 'all', chain: 'all', minTvl: 0, watch: false, sort: 'implied_value_usd', dir: -1 };

  function categories() {
    var seen = {}, out = [];
    rows.forEach(function (r) { if (!seen[r.category]) { seen[r.category] = 1; out.push(r.category); } });
    return out.sort();
  }
  function chains() {
    var seen = {}, out = [];
    rows.forEach(function (r) { r.chains.forEach(function (c) { if (!seen[c]) { seen[c] = 1; out.push(c); } }); });
    return out.sort();
  }
  function visible() {
    var q = state.q.toLowerCase();
    var out = rows.filter(function (r) {
      if (state.watch && !r.watch) return false;
      if (state.cat !== 'all' && r.category !== state.cat) return false;
      if (state.chain !== 'all' && r.chains.indexOf(state.chain) < 0) return false;
      if (r.tvl_usd < state.minTvl) return false;
      if (q && (r.name + ' ' + r.slug + ' ' + r.category + ' ' + r.chains.join(' ')).toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
    var col = state.sort, dir = state.dir;
    out.sort(function (a, b) {
      var x = a[col], y = b[col];
      if (typeof x === 'string') return dir * x.localeCompare(y);
      var xv = (x === null || x === undefined) ? -Infinity : x;
      var yv = (y === null || y === undefined) ? -Infinity : y;
      return dir * (xv - yv);
    });
    return out;
  }

  /* ---------- board ---------- */

  var COLUMNS = [
    { key: 'rank', label: '#', cls: 'num' },
    { key: 'name', label: 'Protocol' },
    { key: 'category', label: 'Category' },
    { key: 'tvl_usd', label: 'TVL', cls: 'num' },
    { key: 'change_7d', label: '7d', cls: 'num' },
    { key: 'age_days', label: 'Age', cls: 'num' },
    { key: 'base_multiple', label: 'Base x', cls: 'num' },
    { key: 'category_factor', label: 'Cat x', cls: 'num' },
    { key: 'growth_multiplier', label: 'Growth x', cls: 'num' },
    { key: 'maturity_multiplier', label: 'Maturity x', cls: 'num' },
    { key: 'odds', label: 'Token odds', cls: 'num' },
    { key: 'net_per_hour', label: 'Net $/hr', cls: 'num' },
    { key: 'implied_value_usd', label: 'Implied launch value', cls: 'num strong' }
  ];

  function cell(r, col) {
    switch (col.key) {
      case 'rank': return el('td', { class: 'num' + (r.rank <= 3 ? ' top' : '') }, String(r.rank));
      case 'name': return el('td', { class: 'proto' },
        el('span', { class: 'nm', text: r.name }),
        r.watch ? el('span', { class: 'tag', title: 'Named on the readme watchlist', text: 'watch' }) : null,
        el('span', { class: 'slug', text: r.slug + (r.chains.length ? ' · ' + r.chains.join(' · ') : '') }));
      case 'category': return el('td', null, r.category);
      case 'tvl_usd': return el('td', { class: 'num' }, fmtUsd(r.tvl_usd));
      case 'change_7d': return el('td', { class: 'num ' + (r.change_7d > 0 ? 'up' : r.change_7d < 0 ? 'down' : '') }, fmtPct(r.change_7d));
      case 'age_days': return el('td', { class: 'num', title: r.age_days === null ? 'no listing date' : r.age_days + ' days' }, fmtAge(r.age_days));
      case 'base_multiple': return el('td', { class: 'num dim' }, fmtMult(r.base_multiple));
      case 'category_factor': return el('td', { class: 'num dim' }, fmtMult(r.category_factor));
      case 'growth_multiplier': return el('td', { class: 'num dim' }, fmtMult(r.growth_multiplier));
      case 'maturity_multiplier': return el('td', { class: 'num dim' }, fmtMult(r.maturity_multiplier));
      case 'odds': return el('td', { class: 'num', title: 'Empirical token-launch odds for this age/TVL bin, counted off the snapshot' }, r.odds === undefined ? '—' : (r.odds * 100).toFixed(0) + '%');
      case 'net_per_hour': return el('td', { class: 'num', title: 'Expected reward net of gas, per hour of farming' }, r.net_per_hour === undefined ? '—' : fmtUsd(r.net_per_hour));
      default: return el('td', { class: 'num strong' }, fmtUsd(r.implied_value_usd));
    }
  }

  function renderBoard() {
    var list = visible(), host = document.getElementById('table-head'), body = document.getElementById('table-body');
    clear(host); clear(body);
    var tr = el('tr');
    COLUMNS.forEach(function (c) {
      var on = state.sort === c.key;
      tr.appendChild(el('th', {
        class: (c.cls || '') + (on ? ' sorted' : ''),
        role: 'button', tabindex: '0', title: 'Sort by ' + c.label,
        onclick: function () { state.sort = c.key; state.dir = on ? -state.dir : (c.cls === 'num' ? -1 : 1); renderBoard(); },
        text: c.label + (on ? (state.dir < 0 ? ' \u25be' : ' \u25b4') : '')
      }));
    });
    host.appendChild(tr);
    list.forEach(function (r) {
      var tr2 = el('tr', { class: r.watch ? 'wl' : '', tabindex: '0', onclick: function () { open(r.slug); } });
      COLUMNS.forEach(function (c) { tr2.appendChild(cell(r, c)); });
      body.appendChild(tr2);
    });
    document.getElementById('board-count').textContent = fmtInt(list.length) + ' of ' + fmtInt(rows.length) + ' protocols';
    renderStats(list);
  }

  function renderStats(list) {
    var host = document.getElementById('stats');
    var sum = list.reduce(function (a, r) { return a + r.implied_value_usd; }, 0);
    var facts = [
      ['Board', fmtInt(rows.length) + ' rows'],
      ['Shown', fmtInt(list.length) + ' rows'],
      ['Watchlist', fmtInt(rows.filter(function (r) { return r.watch; }).length) + ' of ' + D.w.length],
      ['Below floor', fmtInt(rows.filter(function (r) { return r.tvl_usd < D.f; }).length)],
      ['Live peers', fmtInt(CURVE.p)],
      ['Shown value', fmtUsd(sum)],
      ['Snapshot', D.a]
    ];
    clear(host);
    facts.forEach(function (f) {
      host.appendChild(el('div', { class: 'stat' }, el('dt', { text: f[0] }), el('dd', { text: f[1] })));
    });
  }

  /* ---------- detail ---------- */

  function bar(label, value, width, note) {
    return el('div', { class: 'bar' },
      el('span', { class: 'bl', text: label }),
      el('span', { class: 'bv', text: value }),
      el('span', { class: 'bt' }, el('i', { style: 'width:' + width + '%' })),
      note ? el('span', { class: 'bn', text: note }) : null);
  }

  // The farm plan for a protocol: what to actually do, what it costs, how long
  // it takes. Built from the row's own figures, so two protocols never share
  // one, and the cheap-chain shortcut is only offered when a cheap chain is
  // really in this protocol's own chain list.
  function farmPlan(r) {
    var cheap = r.chains.filter(function (c) { return /Solana|Base|Arbitrum|Optimism|Polygon|Sui|Aptos|Avalanche|BNB|Scroll|Blast|Linea|Mantle|zkSync|Starknet|Taiko|Mode|Celo|Gnosis|Sei|Berachain|Sonic|Unichain|Plasma|Monad/i.test(c); });
    var rung = cheap[0] || r.chains[0] || 'the protocol';
    var gas = cheap.length ? '$0.01 to $0.10' : '$1 to $5';
    var tvlM = r.tvl_usd / 1e6;
    var tranches = Math.max(3, Math.min(8, Math.floor(3 + tvlM / 100)));
    var size = Math.max(50, Math.round(5000 / tranches / 50) * 50);
    var total = tranches * size;
    var steps = [];
    steps.push('Read the row: ' + r.name + ' holds ' + fmtUsd(r.tvl_usd) + ' of TVL on ' + (r.chains.join(', ') || 'no listed chain') + ', ' + fmtAge(r.age_days) + ' old, ' + fmtPct(r.change_7d) + ' on the week. It ranks ' + r.rank + ' of ' + fmtInt(rows.length) + ' with an implied launch value of ' + fmtUsd(r.implied_value_usd) + '.');
    steps.push('Check it is still pre-token before committing: no market cap, no CoinGecko id, no symbol in the snapshot of ' + D.a + '. If a token has been announced since, skip this row and take the next rank down.');
    steps.push('Size the position in ' + tranches + ' tranches of about $' + fmtInt(size) + ', ' + fmtUsd(total) + ' in all, which is 6 to 8 percent of a $60,000 book. At this protocol\'s ' + fmtUsd(r.tvl_usd) + ' of TVL each tranche is small enough to fill without moving the pool.');
    steps.push(cheap.length
      ? 'Route through ' + rung + ' rather than Ethereum mainnet. Same protocol, gas ' + gas + ' a transaction instead of $15 to $60, and the exit stays cheap too.'
      : 'This protocol lists no cheap chain, so budget ' + gas + ' of gas per transaction on Ethereum and fold the tranches into fewer, larger fills.');
    steps.push('Time the tranches one a week over ' + tranches + ' weeks, not one a day. ' + fmtUsd(total) + ' arriving at once is what pushes a pool this size off the chart and gives the fill away to whoever is watching.');
    steps.push('Write the entry into the tracker under ' + r.slug + ': date, price, the implied figure of ' + fmtUsd(r.implied_value_usd) + ' and the rank. The position should be judged against the same numbers the board ranked it on, or the model never learns.');
    steps.push('Set the exit before entering: sell half on a 2 times move, trail the rest, and treat a drop of 8 percent in ' + r.slug + ' TVL as the signal to leave.');
    return steps;
  }

  function row(slug) { for (var i = 0; i < rows.length; i++) if (rows[i].slug === slug) return rows[i]; return null; }
  function kv(label, value) { return el('div', { class: 'kv' }, el('dt', { text: label }), el('dd', { text: value })); }

  function renderDetail(r) {
    var host = document.getElementById('detail-body');
    clear(host);
    host.appendChild(el('div', { class: 'dhead' },
      el('div', { class: 'drank', text: '#' + r.rank }),
      el('div', null,
        el('h3', { text: r.name }),
        el('p', { class: 'slugline', text: r.slug + ' · ' + r.category + ' · ' + (r.chains.join(', ') || 'no chain') + ' · ' + (r.watch ? 'named on the watchlist' : 'carried for reach, below the floor') }))));

    host.appendChild(el('div', { class: 'formula' },
      el('div', { class: 'fmain', text: fmtUsd(r.implied_value_usd) + '  =  ' + fmtUsd(r.tvl_usd) + '  x  ' + fmtMult(r.base_multiple) + '  x  ' + fmtMult(r.category_factor) + '  x  ' + fmtMult(r.growth_multiplier) + '  x  ' + fmtMult(r.maturity_multiplier) }),
      el('div', { class: 'fnote', text: 'TVL x base curve(TVL) x category factor x growth(7d) x maturity(age). Recomputed in this page from the row\'s own snapshot figures: ' + fmtUsd(r.implied_check) + (r.implied_check === r.implied_value_usd ? ', which is what board.json holds.' : ', which does not match board.json.') })));

    host.appendChild(el('div', { class: 'bars' },
      bar('Base curve', fmtMult(r.base_multiple), Math.min(100, r.base_multiple * 22), 'mcap/TVL the snapshot\'s live peers clear at this TVL: log ratio = ' + CURVE.i.toFixed(3) + ' ' + CURVE.s.toFixed(4) + ' ln(TVL), n=' + CURVE.p),
      bar(r.category + ' factor', fmtMult(r.category_factor), Math.min(100, r.category_factor * 55), r.category_n + ' live peers in the category'),
      bar('Growth', fmtMult(r.growth_multiplier), Math.min(100, (r.growth_multiplier - 0.7) * 110), fmtPct(r.change_7d) + ' on the week, capped at ' + fmtPct(COEF.growth_cap)),
      bar('Maturity', fmtMult(r.maturity_multiplier), Math.min(100, (r.maturity_multiplier - 0.9) * 220), fmtAge(r.age_days) + ' listed, capped at ' + Math.round(COEF.maturity_days / 365) + 'y')));

    host.appendChild(el('dl', { class: 'kvs' }, [
      kv('TVL', fmtUsd(r.tvl_usd)),
      kv('7d change', fmtPct(r.change_7d)),
      kv('Age', fmtAge(r.age_days) + (r.age_days === null ? '' : ' (' + r.age_days + ' days)')),
      kv('Chains', r.chains.join(', ') || 'none listed'),
      kv('Category', r.category + ' (' + r.category_n + ' live peers)'),
      kv('TVL band', r.band ? fmtUsd(r.band.lo) + ' to ' + fmtUsd(r.band.hi) + ', ' + r.band_n + ' peers, median ' + fmtMult(r.band.ratio) : 'no band'),
      kv('Base multiple', fmtMult(r.base_multiple)),
      kv('Category factor', fmtMult(r.category_factor)),
      kv('Growth multiplier', fmtMult(r.growth_multiplier)),
      kv('Maturity multiplier', fmtMult(r.maturity_multiplier)),
      kv('Implied value', fmtUsd(r.implied_value_usd)),
      kv('Token status', 'none recorded, pre-token'),
      kv('Token launch odds', r.odds === undefined ? '—' : (r.odds * 100).toFixed(1) + '% (empirical bin)'),
      kv('Expected value', r.expected_value === undefined ? '—' : fmtUsd(r.expected_value) + ' = implied x odds'),
      kv('Net $/hour', r.net_per_hour === undefined ? '—' : fmtUsd(r.net_per_hour) + ' after gas and time'),
      kv('Payback', r.payback_days === undefined ? '—' : r.payback_days.toFixed(1) + ' days of capital at risk'),
      kv('Farm ROI', r.roi === undefined ? '—' : r.roi.toFixed(1) + '% on the position')
    ]));

    host.appendChild(el('h4', { class: 'fh', text: 'Farm plan' }));
    var steps = r.farm_steps || farmPlan(r);
    r.farm_steps = steps;
    host.appendChild(el('ol', { class: 'farm' }, steps.map(function (s) { return el('li', { text: s }); })));
  }

  function open(slug) {
    var r = row(slug);
    if (!r) return;
    document.getElementById('detail').classList.add('on');
    document.body.classList.add('locked');
    if (location.hash.indexOf('#detail=') !== 0) location.hash = '#detail=' + slug;
    renderDetail(r);
  }
  function close() {
    document.getElementById('detail').classList.remove('on');
    document.body.classList.remove('locked');
    if (location.hash.indexOf('#detail=') === 0) history.replaceState(null, '', location.pathname);
  }

  /* ---------- calibration ---------- */

  /* ---------- calibration ---------- */

  function renderCalibration() {
    var host = document.getElementById('cal-body');
    if (host && host.childNodes.length) return;
    if (!host) return;
    clear(host);
    var pts = D.p || [];
    var w = 520, h = 240, pad = 34;
    var xs = pts.map(function (p) { return p[0] * 1e6; }), ys = pts.map(function (p) { return p[1]; });
    var lx = Math.log(Math.min.apply(null, xs)), hx = Math.log(Math.max.apply(null, xs));
    var ly = Math.log(Math.min.apply(null, ys)), hy = Math.log(Math.max.apply(null, ys));
    var px = function (x) { return pad + (Math.log(x) - lx) / (hx - lx) * (w - pad - 8); };
    var py = function (y) { return h - pad - (Math.log(y) - ly) / (hy - ly) * (h - pad - 8); };
    var svg = ['<svg viewBox="0 0 ' + w + ' ' + h + '" class="scatter" role="img" aria-label="mcap over TVL against TVL for live protocols">'];
    svg.push('<line x1="' + pad + '" y1="' + (h - pad) + '" x2="' + (w - 8) + '" y2="' + (h - pad) + '" class="ax"/>');
    svg.push('<line x1="' + pad + '" y1="8" x2="' + pad + '" y2="' + (h - pad) + '" class="ax"/>');
    svg.push('<text x="' + (pad - 4) + '" y="' + (h - pad + 22) + '" class="tick">TVL, log scale \u2192</text>');
    svg.push('<text x="' + pad + '" y="16" class="tick">mcap \u00f7 TVL, log</text>');
    var x1 = Math.min.apply(null, xs), x2 = Math.max.apply(null, xs);
    var y1 = Math.exp(CURVE.i + CURVE.s * Math.log(x1));
    var y2 = Math.exp(CURVE.i + CURVE.s * Math.log(x2));
    svg.push('<line x1="' + px(x1) + '" y1="' + py(y1) + '" x2="' + px(x2) + '" y2="' + py(y2) + '" class="fit"/>');
    pts.forEach(function (p) { svg.push('<circle cx="' + px(p[0] * 1e6).toFixed(1) + '" cy="' + py(p[1]).toFixed(1) + '" r="2.1" class="pt"/>'); });
    svg.push('</svg>');
    host.appendChild(el('div', { class: 'panel' },
      el('h3', { text: 'The fit the model uses' }),
      el('p', { text: 'The fit excludes the watchlist on purpose: it is calibrated on the snapshot\'s own live protocols, not on the list the board is scored against. ' + CURVE.p + ' live peers with TVL over $100k and a real market cap give a log-log fit of mcap \u00f7 TVL = ' + Math.exp(CURVE.i).toFixed(2) + ' \u00d7 TVL^(' + CURVE.s.toFixed(4) + '), RSD ' + CURVE.r.toFixed(3) + ' in logs. In plain terms: a protocol with ten times the TVL is priced at about ' + Math.pow(10, 1 + CURVE.s).toFixed(2) + ' times the market cap, which is why the base multiple is a curve.' }),
      el('div', { class: 'scrolly', html: svg.join('') }),
      el('p', { class: 'fine', text: 'Each dot is a live protocol. The scatter is wide, so every number the model prints carries the noise of the snapshot it was fitted on.' })));

    host.appendChild(el('div', { class: 'panel' },
      el('h3', { text: 'TVL bands' }),
      el('p', { text: 'The curve gives one multiple; the bands show what the peers in each rung of TVL actually cleared, so the board\'s number can be read against real protocols rather than the fit alone.' }),
      el('table', { class: 'mini' },
        el('thead', null, el('tr', null, ['TVL band', 'Live peers', 'Median mcap/TVL', 'Curve at band floor'].map(function (x) { return el('th', { text: x }); }))),
        el('tbody', null, BANDS.map(function (b) {
          return el('tr', null,
            el('td', { text: fmtUsd(b[0]) + ' to ' + fmtUsd(b[1]) }),
            el('td', { class: 'num', text: fmtInt(b[2]) }),
            el('td', { class: 'num', text: fmtMult(b[3]) }),
            el('td', { class: 'num', text: fmtMult(baseMultiple(b[0])) }));
        })))));

    host.appendChild(el('div', { class: 'panel' },
      el('h3', { text: 'Category factors' }),
      el('p', { text: 'Median residual of the category\'s live protocols against the curve, shrunk toward 1 by peer count so a one-protocol category cannot run away with the board. Above 1 means the market pays more for this kind of protocol than TVL alone suggests.' }),
      el('table', { class: 'mini' },
        el('thead', null, el('tr', null, ['Category', 'Live peers', 'Factor', 'Board rows'].map(function (x) { return el('th', { text: x }); }))),
        el('tbody', null, CATS.slice().sort(function (a, b) { return b[2] - a[2]; }).map(function (c) {
          var n = rows.filter(function (r) { return r.category === c[0]; }).length;
          return el('tr', null,
            el('td', { text: c[0] }),
            el('td', { class: 'num', text: fmtInt(c[1]) }),
            el('td', { class: 'num', text: fmtMult(c[2]) }),
            el('td', { class: 'num', text: fmtInt(n) }));
        })))));

    host.appendChild(el('div', { class: 'panel' },
      el('h3', { text: 'What the board is, and what it refuses' }),
      el('p', { text: 'The board ranks ' + fmtInt(rows.length) + ' pre-token protocols: the ' + D.w.length + ' named on the readme watchlist plus ' + fmtInt(rows.length - D.w.length) + ' below the ' + fmtUsd(D.f) + ' floor the list stops at. The watchlist is the floor, not the ceiling: a protocol the list never names is no worse a subject, so the board carries it too. Every row records no market cap, no CoinGecko id and no symbol in the snapshot of ' + D.a + ', which is what pre-token means here. Anything the snapshot dates, or names after a version marker, or runs as a centralised exchange, is left out.' }),
      el('p', { class: 'fine', text: 'Source: ' + D.r + ', read once at build time. This page fetches nothing; every figure is in rows.js beside it.' })));
  }

  /* ---------- universe ---------- */

  function renderUniverse() {
    var host = document.getElementById('universe-body');
    if (!host) return;
    if (host.childNodes.length) return;
    clear(host);
    var U = D.u;
    if (!U) {
      host.appendChild(el('p', { class: 'fine', text: 'No universe data in this payload.' }));
      return;
    }
    var L = {};
    (U.lanes || []).forEach(function (l) { L[l.key] = l; });
    var aboveList = (U.above_floor || []).slice(0, 24);
    var houseList = (U.house_rule || []).slice(0, 24);

    function laneCard(lane, extra) {
      if (!lane) return null;
      return el('div', { class: 'panel' },
        el('h3', { text: lane.name + ' \u2014 ' + fmtInt(lane.count) + ' protocols' }),
        el('p', { text: lane.note || '' }),
        extra || null);
    }

    var laneRows = (U.lanes || []).map(function (l) {
      return el('tr', null,
        el('td', { text: l.name }),
        el('td', { class: 'num', text: fmtInt(l.count) }),
        el('td', { text: l.note }));
    });
    laneRows.push(el('tr', null,
      el('td', { text: 'Total' }),
      el('td', { class: 'num', text: fmtInt(U.lane_sum) }),
      el('td', { text: U.accounted ? 'equals the snapshot' : 'does not equal the snapshot' })));
    var laneTable = el('table', { class: 'mini' });
    laneTable.appendChild(el('thead', null, el('tr', null, ['Lane', 'Protocols', 'What happens to them'].map(function (x) { return el('th', { text: x }); }))));
    laneTable.appendChild(el('tbody', null, laneRows));
    var introPanel = el('div', { class: 'panel' },
      el('h3', { text: 'Every protocol in the snapshot, in exactly one lane' }),
      el('p', { text: 'The snapshot holds ' + fmtInt(U.total) + ' protocols. The lanes below partition them with no overlap and no leftovers: ' + fmtInt(U.lane_sum) + ' assigned, ' + (U.accounted ? 'accounted for to the last row' : 'MISMATCH') + '. The board ranks only the first lane; the other three are shown so nothing is dropped silently.' }),
      laneTable);
    host.appendChild(introPanel);

    host.appendChild(laneCard(L.ranked));
    var ab = laneCard(L.above_floor, aboveList.length ? el('ul', { class: 'u-list' }, aboveList.map(function (p) {
      return el('li', null, el('strong', { text: p.name }), document.createTextNode(' \u00b7 ' + (p.category || 'unclassified') + ' \u00b7 TVL ' + fmtUsd(p.tvl_usd)));
    })) : null);
    if (ab) host.appendChild(ab);
    host.appendChild(laneCard(L.live));
    var hr = laneCard(L.house_rule, houseList.length ? el('ul', { class: 'u-list' }, houseList.map(function (p) {
      return el('li', null, el('strong', { text: p.name }), document.createTextNode(' \u00b7 ' + p.reason + ' \u00b7 TVL ' + fmtUsd(p.tvl_usd)));
    })) : null);
    if (hr) host.appendChild(hr);
    if (aboveList.length && (U.above_floor || []).length > aboveList.length) {
      host.appendChild(el('p', { class: 'fine', text: 'Above-threshold list truncated to ' + aboveList.length + ' of ' + fmtInt((U.above_floor || []).length) + '; the count is the count.' }));
    }
    host.appendChild(el('div', { class: 'panel' },
      el('p', { class: 'fine', text: 'Snapshot ' + D.a + ' \u00b7 floor ' + fmtUsd(D.f) + ' \u00b7 model ' + D.v })));
  }

  /* ---------- views ---------- */

  function view(name) {
    ['board', 'calibration', 'universe'].forEach(function (v) {
      var pan = document.getElementById('view-' + v);
      var tab = document.getElementById('tab-' + v);
      if (pan) pan.hidden = v !== name;
      if (tab) tab.classList.toggle('on', v === name);
    });
    if (name === 'calibration') renderCalibration();
    if (name === 'universe') renderUniverse();
  }

  function wire() {
    var cat = document.getElementById('f-cat');
    if (cat) categories().forEach(function (c) { cat.appendChild(el('option', { value: c, text: c })); });
    var ch = document.getElementById('f-chain');
    if (ch) chains().forEach(function (c) { ch.appendChild(el('option', { value: c, text: c })); });

    var fq = document.getElementById('f-q');
    if (fq) fq.addEventListener('input', function (e) { state.q = e.target.value; renderBoard(); });
    if (cat) cat.addEventListener('change', function (e) { state.cat = e.target.value; renderBoard(); });
    if (ch) ch.addEventListener('change', function (e) { state.chain = e.target.value; renderBoard(); });
    var ftvl = document.getElementById('f-tvl');
    if (ftvl) ftvl.addEventListener('change', function (e) { state.minTvl = +e.target.value; renderBoard(); });
    var fwatch = document.getElementById('f-watch');
    if (fwatch) fwatch.addEventListener('change', function (e) { state.watch = e.target.checked; renderBoard(); });
    var freset = document.getElementById('f-reset');
    if (freset) freset.addEventListener('click', function () {
      state = { q: '', cat: 'all', chain: 'all', minTvl: 0, watch: false, sort: 'implied_value_usd', dir: -1 };
      if (fq) fq.value = ''; if (cat) cat.value = 'all'; if (ch) ch.value = 'all';
      if (ftvl) ftvl.value = '0'; if (fwatch) fwatch.checked = false;
      renderBoard();
    });
    var tb = document.getElementById('tab-board');
    if (tb) tb.addEventListener('click', function () { view('board'); });
    var tc = document.getElementById('tab-calibration');
    if (tc) tc.addEventListener('click', function () { view('calibration'); });
    var tu = document.getElementById('tab-universe');
    if (tu) tu.addEventListener('click', function () { view('universe'); });
    var dc = document.getElementById('d-close');
    if (dc) dc.addEventListener('click', close);
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') close(); });
  }

  // Deep links: #cat=Lending&minTvl=10000000 or #detail=<slug> or #calibration or #universe
  function fromHash() {
    var h = location.hash.replace(/^#/, '');
    if (!h) return;
    if (h.indexOf('detail=') === 0) { open(decodeURIComponent(h.slice(7))); return; }
    if (h === 'calibration') { view('calibration'); return; }
    if (h === 'universe') { view('universe'); return; }
    h.split('&').forEach(function (kv) {
      var p = kv.split('='), k = p[0], v = decodeURIComponent(p[1] || '');
      if (k === 'q') { state.q = v; var e = document.getElementById('f-q'); if (e) e.value = v; }
      if (k === 'cat') { state.cat = v; var e = document.getElementById('f-cat'); if (e) e.value = v; }
      if (k === 'chain') { state.chain = v; var e = document.getElementById('f-chain'); if (e) e.value = v; }
      if (k === 'minTvl') { state.minTvl = +v; var e = document.getElementById('f-tvl'); if (e) e.value = v; }
      if (k === 'watch') { state.watch = v === '1'; var e = document.getElementById('f-watch'); if (e) e.checked = state.watch; }
    });
  }

  wire();
  renderBoard();
  fromHash();
  window.addEventListener('hashchange', fromHash);
  var meta = document.getElementById('meta');
  if (meta) meta.textContent = 'Snapshot ' + D.a + ' \u00b7 ' + fmtInt(rows.length) + ' pre-token protocols ranked \u00b7 floor ' + fmtUsd(D.f) + ' \u00b7 model ' + D.v;
})();
