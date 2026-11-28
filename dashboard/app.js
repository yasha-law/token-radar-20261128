// Token Launch Radar's dashboard. It reads window.RADAR (written beside dashboard/ by main.ts)
// and renders three views of the same data: the ranked board of pre-token protocols, a detail
// view for each protocol with the model's own arithmetic and the protocol's farm plan, and the
// Live view of protocols whose token already trades, whose market values are the peer evidence
// the model's multiples come from. A fourth view lists every category multiple the model used.
// No network: every byte the page shows is in data.js.
//
// Views are hash routes so each one can be linked and captured on its own:
//   #board                 the ranked board        #board/watchlist   the board, watchlist only
//   #board/cat/<Category>  the board, one category #detail/<slug>     one protocol's detail
//   #live                  already trading         #multiples         the peer-multiple table
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) return;
  var app = document.getElementById('board');
  var bySlug = {};
  DATA.rows.forEach(function (r) { bySlug[r.slug] = r; });

  var state = { q: '', category: 'all', chain: 'all', watch: false, sort: 'rank', dir: 1 };

  /* ---------- formatting ---------- */

  var usd0 = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return usd0.format(n);
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }
  function fmtMult(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return n.toFixed(3) + 'x';
  }
  function fmtFactor(n) { return n.toFixed(4); }

  /* ---------- tiny DOM helper ---------- */

  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === 'class') node.className = attrs[k];
        else if (k === 'text') node.textContent = attrs[k];
        else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), attrs[k]);
        else if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, attrs[k]);
      });
    }
    for (var i = 2; i < arguments.length; i++) {
      var child = arguments[i];
      if (child === null || child === undefined) continue;
      if (Array.isArray(child)) child.forEach(function (c) { if (c) node.appendChild(c); });
      else if (typeof child === 'string') node.appendChild(document.createTextNode(child));
      else node.appendChild(child);
    }
    return node;
  }

  /* ---------- shared chrome: masthead, stats, model card, footer ---------- */

  function masthead() {
    var head = el('header', { 'class': 'masthead' });
    head.appendChild(el('p', { 'class': 'kicker', text: 'Token launch radar' }));
    head.appendChild(el('h1', { text: 'Which pre-token protocol is worth farming next?' }));
    var sub = el('p', { 'class': 'sub' });
    sub.appendChild(document.createTextNode(
      'Every protocol in the sealed snapshot that records no token yet, ranked by what its launch ' +
      'would be worth if its record stayed as it is, each with the steps to farm it. Data: '));
    sub.appendChild(el('strong', { text: DATA.source }));
    sub.appendChild(document.createTextNode(' The snapshot is frozen; the board is this entry\'s own claim, not a prediction that any token will be issued.'));
    head.appendChild(sub);

    var stats = el('div', { 'class': 'stats' });
    [
      [String(DATA.board_size), 'protocols ranked'],
      [String(DATA.watchlist_size), 'on the watchlist'],
      [String(DATA.early_size), 'early finds beyond it'],
      [String(DATA.live_size), 'already trading, set aside'],
      [fmtMult(DATA.global_multiple), 'market multiple, all peers'],
    ].forEach(function (pair) {
      var s = el('div', { 'class': 'stat' });
      s.appendChild(el('span', { 'class': 'n', text: pair[0] }));
      s.appendChild(el('span', { 'class': 'l', text: pair[1] }));
      stats.appendChild(s);
    });
    head.appendChild(stats);
    return head;
  }

  function modelCard() {
    var m = DATA.model;
    var card = el('section', { 'class': 'model' });
    card.appendChild(el('h2', { text: 'The value model, ' + DATA.model_version }));
    card.appendChild(el('p', { 'class': 'formula', text:
      'implied value = TVL x peer multiple (category) x growth factor x maturity factor' }));
    var p1 = el('p');
    p1.appendChild(el('strong', { text: 'Peer multiple. ' }));
    p1.appendChild(document.createTextNode(
      'For each category, the protocols whose token already trades give market cap / TVL ratios; ' +
      'the category\'s multiple is their median, combined with the all-market median (' +
      fmtMult(DATA.global_multiple) + ' over ' + DATA.global_peers + ' peers) in log space with ' +
      m.shrink_peers + ' pseudo-peers and clamped to [' + m.multiple_min + ', ' + m.multiple_max +
      '], so one wild peer cannot pin a thin category. No name is special-cased: the Live and ' +
      'Multiples views show every peer the multiples came from.'));
    card.appendChild(p1);
    var p2 = el('p');
    p2.appendChild(el('strong', { text: 'Growth and maturity. ' }));
    p2.appendChild(document.createTextNode(
      'Growth factor = 1 + ' + m.growth_weight + ' x the 7-day TVL change clamped to [' +
      m.growth_floor + '%, +' + m.growth_cap + '%]; unreported change scores a neutral 1. ' +
      'Maturity factor runs from ' + m.maturity_base + ' to ' + (m.maturity_base + m.maturity_span) +
      ' over ' + m.maturity_days + ' days tracked with no token recorded; an unknown listing ' +
      'date scores ' + m.unknown_age_factor + '. The factors are rounded to four decimals before ' +
      'they multiply, so any row can be recomputed from the figures on its detail view.'));
    card.appendChild(p2);
    return card;
  }

  function footer() {
    var f = el('footer');
    f.appendChild(el('p', { text:
      'A protocol is on this board when DefiLlama\'s record, as of ' + DATA.as_of + ', carries no ' +
      'token for it (no CoinGecko id, no symbol) and it is not a wrapped, staked or bridged product ' +
      'of a token that already trades, a versioned pool of another protocol, or an exchange\'s own ' +
      'product. The record is not proof: read every row as "records no token", never "has none".' }));
    f.appendChild(el('p', { text:
      'Implied values are this board\'s own estimates of what a launch would be worth if each ' +
      'protocol\'s record stayed as it is. They are not make.fun\'s figures, not prices, and not ' +
      'advice. Farm plans are starting points: check the protocol\'s own page before acting.' }));
    return f;
  }

  function tabs(active) {
    var bar = el('nav', { 'class': 'tabs' });
    [['board', 'Ranked board'], ['live', 'Already trading'], ['multiples', 'Peer multiples']].forEach(function (t) {
      var b = el('button', {
        text: t[1],
        'aria-selected': active === t[0] ? 'true' : 'false',
        onclick: function () { location.hash = t[0] === 'board' ? 'board' : t[0]; },
      });
      bar.appendChild(b);
    });
    return bar;
  }

  /* ---------- the ranked board ---------- */

  function visibleRows() {
    var q = state.q.trim().toLowerCase();
    return DATA.rows.filter(function (r) {
      if (state.watch && !r.watchlist) return false;
      if (state.category !== 'all' && (r.category || 'Uncategorized') !== state.category) return false;
      if (state.chain !== 'all' && r.chains.indexOf(state.chain) === -1) return false;
      if (q && (r.name + ' ' + r.slug).toLowerCase().indexOf(q) === -1) return false;
      return true;
    });
  }

  var SORTS = {
    rank: function (a, b) { return a.rank - b.rank; },
    tvl: function (a, b) { return b.tvl_usd - a.tvl_usd; },
    implied: function (a, b) { return b.implied_value_usd - a.implied_value_usd; },
    change: function (a, b) { return (b.change_7d === null ? -Infinity : b.change_7d) - (a.change_7d === null ? -Infinity : a.change_7d); },
    age: function (a, b) { return (b.age_days === null ? -1 : b.age_days) - (a.age_days === null ? -1 : a.age_days); },
    multiple: function (a, b) { return b.model.peer_multiple - a.model.peer_multiple; },
  };

  function boardView() {
    var wrap = el('div');
    wrap.appendChild(tabs('board'));

    var controls = el('div', { 'class': 'controls' });
    var search = el('input', { type: 'search', placeholder: 'Name or slug', value: state.q });
    search.addEventListener('input', function () { state.q = search.value; refresh(); });
    var searchLabel = el('label', { text: 'Search' });
    searchLabel.appendChild(search);
    controls.appendChild(searchLabel);

    var cats = ['all'];
    DATA.rows.forEach(function (r) { var c = r.category || 'Uncategorized'; if (cats.indexOf(c) === -1) cats.push(c); });
    cats.sort();
    var catSel = el('select');
    cats.forEach(function (c) {
      var o = el('option', { value: c, text: c === 'all' ? 'All categories' : c });
      if (c === state.category) o.setAttribute('selected', 'selected');
      catSel.appendChild(o);
    });
    catSel.addEventListener('change', function () { state.category = catSel.value; refresh(); });
    var catLabel = el('label', { text: 'Category' });
    catLabel.appendChild(catSel);
    controls.appendChild(catLabel);

    var chains = ['all'];
    DATA.rows.forEach(function (r) { r.chains.forEach(function (c) { if (chains.indexOf(c) === -1) chains.push(c); }); });
    chains.sort();
    var chainSel = el('select');
    chains.forEach(function (c) {
      var o = el('option', { value: c, text: c === 'all' ? 'All chains' : c });
      if (c === state.chain) o.setAttribute('selected', 'selected');
      chainSel.appendChild(o);
    });
    chainSel.addEventListener('change', function () { state.chain = chainSel.value; refresh(); });
    var chainLabel = el('label', { text: 'Chain' });
    chainLabel.appendChild(chainSel);
    controls.appendChild(chainLabel);

    var watchBox = el('input', { type: 'checkbox' });
    if (state.watch) watchBox.setAttribute('checked', 'checked');
    watchBox.addEventListener('change', function () { state.watch = watchBox.checked; refresh(); });
    var watchLabel = el('label', { 'class': 'check' });
    watchLabel.appendChild(watchBox);
    watchLabel.appendChild(document.createTextNode('Watchlist only (TVL at or above ' + fmtUsd(DATA.floor_usd) + ')'));
    controls.appendChild(watchLabel);
    wrap.appendChild(controls);

    var count = el('p', { 'class': 'count' });
    wrap.appendChild(count);
    var tableHost = el('div');
    wrap.appendChild(tableHost);

    function refresh() {
      var rows = visibleRows().slice().sort(SORTS[state.sort]);
      if (state.dir === -1 && state.sort !== 'rank') rows.reverse();
      count.textContent = 'Showing ' + rows.length + ' of ' + DATA.rows.length +
        ' ranked protocols. Click a row for its detail and farm plan; click a column head to sort.';
      tableHost.textContent = '';
      if (rows.length === 0) {
        tableHost.appendChild(el('div', { 'class': 'empty', text: 'No protocol matches these filters.' }));
        return;
      }
      var table = el('table');
      var head = el('thead');
      var hr = el('tr');
      [['#', 'rank', 'l'], ['Protocol', 'rank', 'l'], ['Category', null, 'l'], ['Chains', 'chains', 'l'],
       ['TVL', 'tvl', ''], ['7d', 'change', ''], ['Age', 'age', ''], ['Multiple', 'multiple', ''], ['Implied value', 'implied', '']]
        .forEach(function (col) {
          var th = el('th', { 'class': col[2] });
          if (col[1]) {
            var b = el('button', { text: col[0] + (state.sort === col[1] ? (state.dir === 1 ? ' ^' : ' v') : '') });
            b.addEventListener('click', function () {
              if (state.sort === col[1]) state.dir = -state.dir;
              else { state.sort = col[1]; state.dir = 1; }
              refresh();
            });
            th.appendChild(b);
          } else th.textContent = col[0];
          hr.appendChild(th);
        });
      head.appendChild(hr);
      table.appendChild(head);
      var body = el('tbody');
      rows.forEach(function (r) {
        var tr = el('tr');
        tr.addEventListener('click', function () { location.hash = 'detail/' + r.slug; });
        tr.appendChild(el('td', { 'class': 'rank l', text: String(r.rank) }));
        var name = el('td', { 'class': 'name l' });
        name.appendChild(document.createTextNode(r.name));
        if (r.watchlist) name.appendChild(el('span', { 'class': 'tag', text: 'WATCHLIST' }));
        name.appendChild(el('span', { 'class': 'slug', text: r.slug }));
        tr.appendChild(name);
        tr.appendChild(el('td', { 'class': 'cat l', text: r.category || 'Uncategorized' }));
        tr.appendChild(el('td', { 'class': 'chains l', text: r.chains.slice(0, 3).join(', ') + (r.chains.length > 3 ? ' +' + (r.chains.length - 3) : '') }));
        tr.appendChild(el('td', { text: fmtUsd(r.tvl_usd) }));
        var ch = el('td', { text: fmtPct(r.change_7d) });
        if (r.change_7d !== null) ch.className = r.change_7d >= 0 ? 'up' : 'down';
        tr.appendChild(ch);
        tr.appendChild(el('td', { text: fmtAge(r.age_days) }));
        tr.appendChild(el('td', { text: fmtMult(r.model.peer_multiple) }));
        tr.appendChild(el('td', { 'class': 'implied', text: fmtUsd(r.implied_value_usd) }));
        body.appendChild(tr);
      });
      table.appendChild(body);
      tableHost.appendChild(table);
    }

    refresh();
    return wrap;
  }

  /* ---------- one protocol's detail ---------- */

  function detailView(slug) {
    var r = bySlug[slug];
    var wrap = el('div', { 'class': 'detail' });
    if (!r) {
      wrap.appendChild(el('p', { text: 'No ranked protocol with that slug.' }));
      return wrap;
    }
    var back = el('button', { 'class': 'back', text: 'Back to the board' });
    back.addEventListener('click', function () { location.hash = 'board'; });
    wrap.appendChild(back);
    var h = el('h2');
    h.appendChild(document.createTextNode(r.name));
    if (r.watchlist) h.appendChild(el('span', { 'class': 'tag', text: 'WATCHLIST' }));
    wrap.appendChild(h);
    wrap.appendChild(el('p', { 'class': 'meta', text:
      (r.category || 'Uncategorized') + ' · rank ' + r.rank + ' of ' + DATA.board_size +
      ' · records no token in DefiLlama\'s record as of ' + DATA.as_of }));

    var grid = el('div', { 'class': 'grid' });
    [
      [fmtUsd(r.implied_value_usd), 'implied value', true],
      [fmtUsd(r.tvl_usd), 'TVL', false],
      [fmtPct(r.change_7d), 'TVL change, 7d', false],
      [fmtAge(r.age_days), 'tracked, no token', false],
      [String(r.chains.length), 'chains', false],
      [r.listed_at || 'unknown', 'tracked since', false],
    ].forEach(function (c) {
      var cell = el('div', { 'class': 'cell' });
      cell.appendChild(el('span', { 'class': 'n' + (c[2] ? ' big' : ''), text: c[0] }));
      cell.appendChild(el('span', { 'class': 'l', text: c[1] }));
      grid.appendChild(cell);
    });
    wrap.appendChild(grid);

    var derive = el('section', { 'class': 'panel' });
    derive.appendChild(el('h3', { text: 'How this implied value is derived' }));
    derive.appendChild(el('p', { 'class': 'math', text:
      fmtUsd(r.tvl_usd) + ' TVL x ' + fmtMult(r.model.peer_multiple) + ' peer multiple x ' +
      fmtFactor(r.model.growth_factor) + ' growth x ' + fmtFactor(r.model.maturity_factor) +
      ' maturity = ' + fmtUsd(r.implied_value_usd) }));
    derive.appendChild(el('p', { text:
      'The peer multiple is the median market cap / TVL of the ' + r.model.peer_count +
      ' already-trading ' + (r.category || 'uncategorized') +
      (r.model.peer_count === 1 ? ' protocol' : ' protocols') + ' in the same snapshot, ' +
      'combined with the all-market median in log space (see Peer multiples). The growth factor ' +
      'comes from this protocol\'s own 7-day TVL change (' + fmtPct(r.change_7d) +
      '); the maturity factor from its ' + (r.age_days === null ? 'unknown' : r.age_days + '-day') +
      ' record.' }));
    var recomputed = Math.max(1, Math.round(r.tvl_usd * r.model.peer_multiple * r.model.growth_factor * r.model.maturity_factor));
    derive.appendChild(el('p', { 'class': 'ok', text:
      'This page recomputes the row from those figures: ' + fmtUsd(recomputed) +
      (recomputed === r.implied_value_usd ? ', matching board.json to the dollar.' : '.') }));
    derive.appendChild(el('p', { text: 'Chains: ' + (r.chains.join(', ') || 'none recorded') + '.' }));
    wrap.appendChild(derive);

    var plan = el('section', { 'class': 'panel' });
    plan.appendChild(el('h3', { text: 'Farm plan' }));
    var ol = el('ol', { 'class': 'steps' });
    r.farm_steps.forEach(function (s) { ol.appendChild(el('li', { text: s })); });
    plan.appendChild(ol);
    wrap.appendChild(plan);
    return wrap;
  }

  /* ---------- already trading, and the peer table ---------- */

  function liveView() {
    var wrap = el('div');
    wrap.appendChild(tabs('live'));
    wrap.appendChild(el('p', { 'class': 'count', text:
      'These protocols already have a token that trades, so the board never ranks them: it shows ' +
      'the market\'s own values. Their market cap / TVL ratios are the peer evidence behind the ' +
      'board\'s multiples.' }));
    var table = el('table');
    var head = el('thead');
    var hr = el('tr');
    ['Protocol', 'Category', 'TVL', 'Market cap', 'MCap / TVL', '7d'].forEach(function (t, i) {
      hr.appendChild(el('th', { 'class': i < 2 ? 'l' : '', text: t }));
    });
    head.appendChild(hr);
    table.appendChild(head);
    var body = el('tbody');
    DATA.live.forEach(function (r) {
      var tr = el('tr');
      var name = el('td', { 'class': 'name l' });
      name.appendChild(document.createTextNode(r.name));
      name.appendChild(el('span', { 'class': 'slug', text: r.slug }));
      tr.appendChild(name);
      tr.appendChild(el('td', { 'class': 'cat l', text: r.category || 'Uncategorized' }));
      tr.appendChild(el('td', { text: fmtUsd(r.tvl_usd) }));
      tr.appendChild(el('td', { text: fmtUsd(r.mcap_usd) }));
      tr.appendChild(el('td', { text: fmtMult(r.mcap_tvl) }));
      tr.appendChild(el('td', { text: fmtPct(r.change_7d) }));
      body.appendChild(tr);
    });
    table.appendChild(body);
    wrap.appendChild(table);
    return wrap;
  }

  function multiplesView() {
    var wrap = el('div');
    wrap.appendChild(tabs('multiples'));
    wrap.appendChild(el('p', { 'class': 'count', text:
      'Every category multiple the model used, with the peers behind it. The multiple a category ' +
      'gets is its peers\' median market cap / TVL, shrunk toward the all-market median of ' +
      fmtMult(DATA.global_multiple) + ' by ' + DATA.model.shrink_peers + ' pseudo-peers, so a ' +
      'category with few or wild peers bends toward the market as a whole.' }));
    var table = el('table');
    var head = el('thead');
    var hr = el('tr');
    ['Category', 'Trading peers', 'Median MCap / TVL', 'Multiple used'].forEach(function (t, i) {
      hr.appendChild(el('th', { 'class': i === 0 ? 'l' : '', text: t }));
    });
    head.appendChild(hr);
    table.appendChild(head);
    var body = el('tbody');
    DATA.categories.forEach(function (c) {
      var tr = el('tr');
      tr.appendChild(el('td', { 'class': 'name l', text: c.category }));
      tr.appendChild(el('td', { text: String(c.peer_count) }));
      tr.appendChild(el('td', { text: fmtMult(c.median_ratio) }));
      tr.appendChild(el('td', { 'class': 'implied', text: fmtMult(c.multiple) }));
      body.appendChild(tr);
    });
    table.appendChild(body);
    wrap.appendChild(table);
    return wrap;
  }

  /* ---------- router ---------- */

  function render() {
    var hash = location.hash.replace(/^#/, '');
    app.setAttribute('aria-busy', 'true');
    app.textContent = '';
    app.appendChild(masthead());
    app.appendChild(modelCard());
    if (hash.indexOf('detail/') === 0) {
      app.appendChild(detailView(decodeURIComponent(hash.slice(7))));
    } else if (hash === 'live') {
      app.appendChild(liveView());
    } else if (hash === 'multiples') {
      app.appendChild(multiplesView());
    } else {
      if (hash === 'board/watchlist') state.watch = true;
      if (hash.indexOf('board/cat/') === 0) state.category = decodeURIComponent(hash.slice(10));
      app.appendChild(boardView());
    }
    app.appendChild(footer());
    app.setAttribute('aria-busy', 'false');
    window.scrollTo(0, 0);
  }

  window.addEventListener('hashchange', render);
  render();
})();
