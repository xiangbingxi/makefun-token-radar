/* Token Radar — the page.
 *
 * Data comes from data.js (window.TOKEN_RADAR), written by main.ts from the
 * same sealed snapshot as board.json: `rows` is the ranked board (pre-token
 * protocols, eligible), `excluded` the pre-token protocols the exclusion rule
 * set aside, `launched` every token-bearing protocol, shown only as
 * reference. The three lists together account for all 758 protocols in the
 * snapshot: 198 ranked, 144 set aside, 416 launched.
 *
 * The value model, stated here so a reader can check it against the numbers
 * on the page: implied = TVL x size-curve multiple x growth x age x chains.
 * The multiple is the fitted size curve's market-cap/TVL at the protocol's
 * own TVL: log10(market-cap/TVL) = 2.48 - 0.41 x log10(TVL), fitted by least
 * squares on the winsorized log ratios of the launched protocols, clamped to
 * 0.01-1.50. Growth is 1 + 0.25 of the 7-day TVL change. Age is 1 + 0.10 per
 * year tracked with no token recorded, up to 1.40. Chains add 0.02 per extra
 * chain, up to 1.10. Every factor is stored on the row, so the detail view
 * can show the arithmetic instead of asserting it. The previous version
 * layered a category residual on the curve and halved the growth and chains
 * weights; on the same backtest folds those terms won some splits and lost
 * others, with Top 10 overlap tied in five of six, so this version prices
 * with the plain curve and spends its complexity where a reader can check
 * it: every detail view carries a peer check (the median market-cap/TVL of
 * launched peers of similar size, and the value it prices) and a sensitivity
 * band (the implied value at a multiple a quarter lower and a quarter
 * higher). Token odds are the shrunk share of the row's category that
 * already records a token (weight 10 toward the snapshot-wide 54.9%). The
 * farm score is implied value x token odds per dollar of gas spent; each
 * plan's transaction count and span follow its category (trading venues
 * 12-14 transactions over 6-8 weeks, deposit venues 8 over 10-12), and the
 * verdict follows the score: 10M and up Farm first, 1M and up Farm, 100K
 * and up Farm small, below that Watch. Each detail view also lists the 3-5
 * launched protocols closest in size (same category first) with the
 * category's launched sample count, and splits the farm plan into facts the
 * snapshot confirms and conditions to check before starting. The detail
 * view also states the range honestly: the backtest's median error is 3.7x,
 * so half the launched protocols land within 3.7x of a prediction either
 * way. The backtest numbers in the strip above the board are computed by
 * main.ts on every run: leave-one-out over the 128 launched protocols that
 * report a positive market cap (Spearman 0.414, median error 3.7x, 29.7%
 * within twofold), held out twice (0.447 / 3.7x / 31.3% and 0.405 / 3.3x /
 * 28.1%), walk-forward (0.398 / 4.2x / 20.3%) and a hash split (0.428 /
 * 4.0x / 28.1%) — each also run for the previous version and the bare size
 * curve on the same folds.
 *
 * Deep links: #/detail/<slug> opens a protocol, #/filter/chain/<chain> and
 * #/filter/category/<category> open the board pre-filtered, #/tab/<board |
 * excluded | launched> opens a list. The filter link takes any combination
 * of segments — chain, category, plan (the plan chain), deposit (a maximum
 * deposit), gas (a gas budget) and samples (a minimum same-category sample
 * count) — and the address updates as the filters change, so a filtered
 * view is shareable. The board also carries the deposit, gas and sample
 * count as columns, plus the plan chain each row's farm plan runs on, so
 * the reason a row survives a filter is visible without opening it. The
 * chain filter checks whether a protocol supports that chain; the gas and
 * deposit on a row are the plan chain's numbers, so to cap the budget by
 * chain, filter by plan chain. The detail view breaks the implied value
 * into its parts (the curve value, then growth x age x chains), states the
 * sensitivity band and the peer check next to the number, marks every
 * cross-category comparable, and opens the farm plan with two lines: what
 * the snapshot confirms, and what to verify before depositing.
 */
(function () {
  'use strict';
  var DATA = window.TOKEN_RADAR;
  if (!DATA) {
    document.getElementById('tbody').innerHTML =
      '<tr><td class="empty" colspan="15">No data loaded.</td></tr>';
    return;
  }
  var ROWS = DATA.rows;
  var EXCLUDED = DATA.excluded;
  var LAUNCHED = DATA.launched;
  var META = DATA.meta;

  var state = { tab: 'board', q: '', chain: '', planChain: '', category: '', depositMax: '', gasMax: '', minSamples: '', sort: 'value', selected: null };

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function money(n) {
    if (n === null || n === undefined) return '<span class="cat">—</span>';
    if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (n >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (n >= 1e3) return '$' + (n / 1e3).toFixed(1) + 'K';
    return '$' + Math.round(n);
  }
  function pct(v) {
    if (v === null || v === undefined) return '<span class="cat">—</span>';
    var cls = v >= 0 ? 'up' : 'down';
    return '<span class="' + cls + '">' + (v >= 0 ? '+' : '') + v.toFixed(1) + '%</span>';
  }
  function age(v) {
    if (v === null || v === undefined) return '<span class="cat">—</span>';
    return v.toFixed(1) + 'y';
  }
  function verdictClass(v) {
    if (v === 'Farm first') return 'v-first';
    if (v === 'Farm') return 'v-farm';
    if (v === 'Farm small') return 'v-small';
    return 'v-watch';
  }

  /* ---- header ---- */
  $('meta').innerHTML =
    'Snapshot <b>' + esc(META.as_of) + '</b> · ' +
    '<b>' + META.protocols_scanned + '</b> protocols scanned · ' +
    '<b>' + META.watchlist + '</b> on the watchlist · ' +
    '<b>' + META.board_rows + '</b> ranked · ' +
    '<b>' + META.set_aside + '</b> set aside · ' +
    '<b>' + META.launched_shown + '</b> launched';
  $('asof').textContent = META.as_of;

  /* ---- KPI strip: coverage and the backtest, from the run's own numbers ---- */
  var loo = META.backtest.leave_one_out;
  $('kpiScanned').textContent = META.protocols_scanned;
  $('kpiRanked').textContent = META.board_rows;
  $('kpiSetAside').textContent = META.set_aside;
  $('kpiLaunched').textContent = META.launched_shown;
  $('kpiWatchlist').textContent = META.watchlist + '/' + META.watchlist;
  $('kpiSpearman').textContent = loo.spearman.toFixed(3);
  $('kpiError').textContent = loo.median_error_x.toFixed(1) + '×';
  $('kpiWithin').textContent = Math.round(loo.within_twofold_pct) + '%';

  /* ---- filter options ---- */
  var chains = {};
  var cats = {};
  ROWS.forEach(function (r) {
    r.chains.forEach(function (c) { chains[c] = true; });
    if (r.category) cats[r.category] = true;
  });
  Object.keys(chains).sort().forEach(function (c) {
    var o = document.createElement('option');
    o.value = c; o.textContent = c;
    $('chain').appendChild(o);
  });
  Object.keys(cats).sort().forEach(function (c) {
    var o = document.createElement('option');
    o.value = c; o.textContent = c;
    $('category').appendChild(o);
  });
  /* Plan-chain options come from the plan chains actually on the board. */
  var planChains = {};
  ROWS.forEach(function (r) { planChains[r.plan_chain] = true; });
  Object.keys(planChains).sort().forEach(function (c) {
    var o = document.createElement('option');
    o.value = c; o.textContent = c;
    $('planChain').appendChild(o);
  });
  /* Cost and evidence filters: options are the values actually on the board. */
  function distinctNums(key) {
    var seen = {};
    ROWS.forEach(function (r) { seen[r[key]] = true; });
    return Object.keys(seen).map(Number).sort(function (a, b) { return a - b; });
  }
  distinctNums('farm_deposit_usd').forEach(function (v) {
    var o = document.createElement('option');
    o.value = String(v); o.textContent = 'Up to $' + v.toLocaleString('en-US');
    $('depositMax').appendChild(o);
  });
  distinctNums('farm_gas_usd').forEach(function (v) {
    var o = document.createElement('option');
    o.value = String(v); o.textContent = 'Up to $' + v.toFixed(2);
    $('gasMax').appendChild(o);
  });
  distinctNums('category_qualified_count').forEach(function (v) {
    var o = document.createElement('option');
    o.value = String(v); o.textContent = 'At least ' + v;
    $('minSamples').appendChild(o);
  });

  /* ---- tabs ---- */
  var tabButtons = Array.prototype.slice.call(document.querySelectorAll('#tabs button'));
  function setTab(tab) {
    state.tab = tab;
    state.selected = null;
    tabButtons.forEach(function (b) { b.classList.toggle('active', b.getAttribute('data-tab') === tab); });
    $('controls').style.display = tab === 'board' ? '' : 'none';
    render();
  }
  tabButtons.forEach(function (b) {
    b.addEventListener('click', function () { setTab(b.getAttribute('data-tab')); });
  });

  /* ---- controls ---- */
  $('q').addEventListener('input', function () { state.q = $('q').value.trim().toLowerCase(); render(); });
  $('chain').addEventListener('change', function () { state.chain = $('chain').value; syncHash(); render(); });
  $('planChain').addEventListener('change', function () { state.planChain = $('planChain').value; syncHash(); render(); });
  $('category').addEventListener('change', function () { state.category = $('category').value; syncHash(); render(); });
  $('depositMax').addEventListener('change', function () { state.depositMax = $('depositMax').value; syncHash(); render(); });
  $('gasMax').addEventListener('change', function () { state.gasMax = $('gasMax').value; syncHash(); render(); });
  $('minSamples').addEventListener('change', function () { state.minSamples = $('minSamples').value; syncHash(); render(); });
  $('sort').addEventListener('change', function () { state.sort = $('sort').value; render(); });

  /* Keep the address in step with the filters, so a filtered view has a link
   * that reopens it. replaceState writes the address without firing another
   * hashchange, so this cannot loop. */
  function syncHash() {
    var parts = [];
    if (state.chain) parts.push('chain', encodeURIComponent(state.chain));
    if (state.planChain) parts.push('plan', encodeURIComponent(state.planChain));
    if (state.category) parts.push('category', encodeURIComponent(state.category));
    if (state.depositMax) parts.push('deposit', state.depositMax);
    if (state.gasMax) parts.push('gas', state.gasMax);
    if (state.minSamples) parts.push('samples', state.minSamples);
    var hash = parts.length ? '#/filter/' + parts.join('/') : '';
    if (window.location.hash !== hash) {
      try { history.replaceState(null, '', hash || window.location.pathname); }
      catch (e) { window.location.hash = hash; }
    }
  }

  /* ---- filtering + sorting ---- */
  function visibleRows() {
    var list = ROWS.filter(function (r) {
      if (state.q && (r.name + ' ' + r.slug).toLowerCase().indexOf(state.q) < 0) return false;
      if (state.chain && r.chains.indexOf(state.chain) < 0) return false;
      if (state.planChain && r.plan_chain !== state.planChain) return false;
      if (state.category && r.category !== state.category) return false;
      if (state.depositMax !== '' && r.farm_deposit_usd > Number(state.depositMax)) return false;
      if (state.gasMax !== '' && r.farm_gas_usd > Number(state.gasMax)) return false;
      if (state.minSamples !== '' && r.category_qualified_count < Number(state.minSamples)) return false;
      return true;
    });
    var by = {
      value: function (a, b) { return b.implied_value_usd - a.implied_value_usd; },
      tvl: function (a, b) { return b.tvl_usd - a.tvl_usd; },
      growth: function (a, b) { return (b.change_7d === null ? -1e9 : b.change_7d) - (a.change_7d === null ? -1e9 : a.change_7d); },
      age: function (a, b) { return (b.age_years === null ? -1 : b.age_years) - (a.age_years === null ? -1 : a.age_years); },
      odds: function (a, b) { return b.token_odds - a.token_odds; },
      score: function (a, b) { return b.farm_score - a.farm_score; },
    }[state.sort];
    return list.slice().sort(by);
  }

  /* ---- table ---- */
  function headFor(tab) {
    if (tab === 'board') {
      return '<tr><th>#</th><th>Protocol</th><th>Category</th><th>Chains</th><th>Plan chain</th>' +
        '<th class="num">TVL</th><th class="num">7d</th><th class="num">Age</th>' +
        '<th class="num">Token odds</th><th class="num">Implied value</th>' +
        '<th class="num">Deposit<br>(est.)</th><th class="num">Gas<br>(est.)</th><th class="num">Samples</th>' +
        '<th>Farm verdict</th><th></th></tr>';
    }
    if (tab === 'excluded') {
      return '<tr><th>Protocol</th><th>Category</th>' +
        '<th class="num">TVL</th><th>Why it is set aside</th></tr>';
    }
    return '<tr><th>Protocol</th><th>Category</th>' +
      '<th class="num">Market cap</th><th class="num">TVL</th><th class="num">MCap / TVL</th></tr>';
  }

  function rowHtml(r) {
    var watch = r.watchlist ? '<span class="badge">WATCHLIST</span>' : '';
    return '<tr data-slug="' + esc(r.slug) + '"' + (state.selected === r.slug ? ' class="selected"' : '') + '>' +
      '<td class="rank">' + r.rank + '</td>' +
      '<td><span class="name">' + esc(r.name) + '</span>' + watch +
      '<br><span class="slug">' + esc(r.slug) + '</span></td>' +
      '<td class="cat">' + esc(r.category || '—') + '</td>' +
      '<td class="chains">' + esc(r.chains.slice(0, 2).join(', ')) + (r.chains.length > 2 ? ' +' + (r.chains.length - 2) : '') + '</td>' +
      '<td class="chains">' + esc(r.plan_chain) + '</td>' +
      '<td class="num">' + money(r.tvl_usd) + '</td>' +
      '<td class="num">' + pct(r.change_7d) + '</td>' +
      '<td class="num">' + age(r.age_years) + '</td>' +
      '<td class="num">' + Math.round(r.token_odds * 100) + '%</td>' +
      '<td class="num"><b>' + money(r.implied_value_usd) + '</b></td>' +
      '<td class="num">$' + r.farm_deposit_usd.toLocaleString('en-US') + '</td>' +
      '<td class="num">$' + r.farm_gas_usd.toFixed(2) + '</td>' +
      '<td class="num">' + r.category_qualified_count + '</td>' +
      '<td><span class="verdict ' + verdictClass(r.farm_verdict) + '">' + esc(r.farm_verdict) + '</span></td>' +
      '<td><button class="farmbtn" data-farm="' + esc(r.slug) + '">Farm plan</button></td></tr>';
  }

  function excludedHtml(e) {
    return '<tr><td><span class="name">' + esc(e.name) + '</span><br><span class="slug">' + esc(e.slug) + '</span></td>' +
      '<td class="cat">' + esc(e.category || '—') + '</td>' +
      '<td class="num">' + money(e.tvl_usd) + '</td>' +
      '<td>' + esc(e.reason) + '</td></tr>';
  }

  function launchedHtml(l) {
    return '<tr><td><span class="name">' + esc(l.name) + '</span><br><span class="slug">' + esc(l.slug) + '</span></td>' +
      '<td class="cat">' + esc(l.category || '—') + '</td>' +
      '<td class="num">' + money(l.mcap_usd) + '</td>' +
      '<td class="num">' + money(l.tvl_usd) + '</td>' +
      '<td class="num">' + (l.ratio === null ? '<span class="cat">—</span>' : l.ratio.toFixed(2) + 'x') + '</td></tr>';
  }

  function render() {
    $('board').className = state.tab === 'board' ? 'board-table' : '';
    $('thead').innerHTML = headFor(state.tab);
    var body = $('tbody');
    var hint = '';
    if (state.tab === 'board') {
      var list = visibleRows();
      body.innerHTML = list.length
        ? list.map(rowHtml).join('')
        : '<tr><td class="empty" colspan="15">Nothing matches these filters.</td></tr>';
      $('count').textContent = list.length + ' of ' + ROWS.length + ' protocols';
      hint = 'Click a row for the detail view: the value math, the token odds and the costed farm plan. ' +
        'Ranks are by implied value; sorting re-orders the table without changing ranks.';
    } else if (state.tab === 'excluded') {
      body.innerHTML = EXCLUDED.map(excludedHtml).join('');
      $('count').textContent = EXCLUDED.length + ' protocols set aside';
      hint = 'These record no token too, but the exclusion rule sets them aside: exchanges, ' +
        'bridges, liquid staking and wrapped or versioned products are not launches of their own. ' +
        'The biggest ones by TVL are exchanges and bridges — that is why a TVL table alone misleads.';
    } else {
      body.innerHTML = LAUNCHED.map(launchedHtml).join('');
      $('count').textContent = LAUNCHED.length + ' launched protocols — every one accounted for';
      hint = 'Reference only: these already trade, so they are not on the board. Their ' +
        'market-cap/TVL ratios are what the board’s size curve is fitted on. Rows with no ' +
        'market cap record a token but report none.';
    }
    $('hint').textContent = hint;
    renderDetail();
  }

  /* ---- detail ---- */
  function findRow(slug) {
    for (var i = 0; i < ROWS.length; i++) if (ROWS[i].slug === slug) return ROWS[i];
    return null;
  }

  function renderDetail() {
    var box = $('detail');
    var r = state.selected ? findRow(state.selected) : null;
    if (!r) { box.hidden = true; box.innerHTML = ''; return; }
    var facts = r.farm_facts.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('');
    var conditions = r.farm_conditions.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('');
    var comps = r.comparables.map(function (c) {
      return '<tr><td><span class="name">' + esc(c.name) + '</span>' +
        (c.cross_category ? '<span class="badge cross">cross-category</span>' : '') +
        '<br><span class="slug">' + esc(c.slug) + '</span></td>' +
        '<td class="cat">' + esc(c.category || '—') + '</td>' +
        '<td class="num">' + money(c.tvl_usd) + '</td>' +
        '<td class="num">' + money(c.mcap_usd) + '</td>' +
        '<td class="num">' + c.mcap_tvl.toFixed(2) + 'x</td></tr>';
    }).join('');
    box.hidden = false;
    box.innerHTML =
      '<button class="close" id="detailClose">Close</button>' +
      '<h2>' + esc(r.name) + ' <span class="slug">' + esc(r.slug) + '</span>' +
      (r.watchlist ? '<span class="badge">WATCHLIST</span>' : '') +
      '<span class="verdict ' + verdictClass(r.farm_verdict) + '">' + esc(r.farm_verdict) + '</span></h2>' +
      '<p class="thesis">' + esc(r.thesis) + '</p>' +
      '<h3>Implied value — the math</h3>' +
      '<div class="math">' +
      '<span class="pill">TVL <b>' + money(r.tvl_usd) + '</b></span><span class="eq">×</span>' +
      '<span class="pill">multiple <b>' + r.multiple.toFixed(2) + 'x</b></span><span class="eq">×</span>' +
      '<span class="pill">growth <b>' + r.growth_factor.toFixed(2) + 'x</b></span><span class="eq">×</span>' +
      '<span class="pill">age <b>' + r.age_factor.toFixed(2) + 'x</b></span><span class="eq">×</span>' +
      '<span class="pill">chains <b>' + r.chain_factor.toFixed(2) + 'x</b></span><span class="eq">=</span>' +
      '<span class="pill">implied <b>' + money(r.implied_value_usd) + '</b></span>' +
      '</div>' +
      '<p class="decomp">Why it ranks here: the size curve alone gives <b>' + money(r.curve_value_usd) + '</b> ' +
      '(TVL × the curve multiple of <b>' + r.multiple.toFixed(4) + 'x</b> for a protocol this big); ' +
      'growth, age and chains together multiply it by <b>' + r.factor_product.toFixed(3) + 'x</b> ' +
      '(' + r.growth_factor.toFixed(3) + ' × ' + r.age_factor.toFixed(3) + ' × ' + r.chain_factor.toFixed(3) + '). ' +
      'Multiply the two parts and you land approximately on the implied value above.' +
      (r.multiple_capped ? ' The multiple hit its 0.01–1.50 guard, so the parts use the guarded multiple.' : '') + '</p>' +
      '<p class="range-line">Sensitivity: a multiple a quarter lower or higher would put the launch at <b>' +
      money(r.sensitivity_low_usd) + '–' + money(r.sensitivity_high_usd) + '</b>. ' +
      'Range, honestly: the backtest’s median error is <b>' + META.backtest.leave_one_out.median_error_x.toFixed(1) + '×</b>, ' +
      'so half the launched protocols land within that of a prediction either way — a launch near ' +
      money(r.implied_value_usd) + ' would be unsurprising anywhere from ' +
      money(r.implied_value_usd / META.backtest.leave_one_out.median_error_x) + ' to ' +
      money(r.implied_value_usd * META.backtest.leave_one_out.median_error_x) + '. Treat it as an order of ' +
      'magnitude, not a price. That ' + META.backtest.leave_one_out.median_error_x.toFixed(1) + '× is the median error on the 128 launched protocols in this snapshot — a historical reference from tokens that already launched, not a promise about this one.</p>' +
      '<h3>Comparable launched protocols — check the price against</h3>' +
      '<p class="odds-line">The launched protocols closest to ' + esc(r.name) + ' in size' +
      (r.category ? ', same category first' : '') + ': ' + r.comparables.length + ' peers. ' +
      (r.comps_median_multiple !== null
        ? 'Peer check: ' +
          (r.peer_basis === 'same_category_size_band'
            ? 'the <b>' + r.peer_count + '</b> same-category launched peers within a decade of this TVL'
            : 'the launched protocols closest in size (the same-category sample in this size band is under 3, so the peer set mixes categories)') +
          ' trade at a median <b>' + r.comps_median_multiple.toFixed(2) + 'x</b> market-cap/TVL, which would price this row at <b>' +
          money(r.comps_median_value_usd) + '</b> — ' +
          (r.peer_flag === 'above'
            ? 'well below the curve’s number. <b>Flagged:</b> the curve prices this row above what its own peers trade at; that gap is the number to distrust first.'
            : r.peer_flag === 'below'
              ? 'well above the curve’s number. <b>Flagged:</b> the curve prices this row below what its own peers trade at.'
              : r.peer_gap > 2
                ? 'well below the curve’s number, so the curve prices this row above its closest peers in size — read it as a size check, not a verdict.'
                : r.peer_gap < 0.5
                  ? 'well above the curve’s number, so the curve prices this row well below its closest peers in size — read it as a size check, not a verdict.'
                  : r.peer_gap > 1.5
                    ? 'somewhat below the curve’s number, so the curve prices this row richer than its peers.'
                    : r.peer_gap < 0.67
                      ? 'somewhat above the curve’s number, so the curve prices this row cheaper than its peers.'
                      : 'close to the curve’s number.')
        : 'No launched peers to check against.') +
      ' This category has <b>' + r.category_qualified_count + '</b> launched protocols in the snapshot.</p>' +
      (r.category_qualified_count < 4
        ? '<p class="odds-line">Thin sample — same-category evidence is limited (同类证据有限): only ' + r.category_qualified_count + ' launched comps in this category, so this row’s multiple comes from the overall size curve and the peer check above leans on size, not category. And the ' + META.backtest.leave_one_out.median_error_x.toFixed(1) + '× next to the number is the median error across all 128 launched protocols, a historical reference for the whole board — not a confidence interval for this one protocol.</p>'
        : '') +
      '<div class="tablewrap"><table><tr><th>Protocol</th><th>Category</th>' +
      '<th class="num">TVL</th><th class="num">Market cap</th><th class="num">MCap / TVL</th></tr>' +
      comps + '</table></div>' +
      '<h3>Token odds — from the peers’ record</h3>' +
      '<p class="odds-line">Protocols in <b>' + esc(r.category || 'this category') + '</b> have recorded a token ' +
      '<b>' + Math.round(r.token_odds * 100) + '%</b> of the time (shrunk toward the snapshot-wide ' +
      Math.round(META.global_launch_rate * 100) + '%). That is the category’s record, not a promise about ' +
      esc(r.name) + '.</p>' +
      '<h3>Farm plan — what to do, and what it costs</h3>' +
      '<p class="farm-summary">' + esc(r.farm_summary_confirmed || '') + '</p>' +
      '<p class="farm-summary">' + esc(r.farm_summary_unconfirmed || '') + '</p>' +
      '<div class="farm-cost">' +
      '<span>Gas, ' + r.farm_tx_count + ' transactions <b>$' + r.farm_gas_usd.toFixed(2) + '</b> <span class="est">estimate</span></span>' +
      '<span>Estimated capital required <b>$' + r.farm_deposit_usd.toLocaleString('en-US') + '</b> <span class="est">estimate</span></span>' +
      '<span>Time <b>' + esc(r.farm_weeks) + ' weeks</b> <span class="est">estimate</span></span>' +
      '<span>Active time, about ' + r.farm_tx_count + ' × 5 min <b>~' + (r.farm_tx_count * 5) + ' min</b> <span class="est">estimate</span></span>' +
      '<span>Farm score <b>' + r.farm_score.toLocaleString('en-US') + '</b></span>' +
      '<span>Launch opportunity score <b>' + r.farm_opportunity_score.toLocaleString('en-US') + '</b></span>' +
      '<span>Verdict <b>' + esc(r.farm_verdict) + '</b></span>' +
      '</div>' +
      '<h3>Farm plan — facts the snapshot confirms</h3>' +
      '<ul class="steps">' + facts + '</ul>' +
      '<h3>Farm plan — check before you start</h3>' +
      '<ul class="steps">' + conditions + '</ul>' +
      '<h3>Facts</h3>' +
      '<div class="facts">' +
      '<span>Category <b>' + esc(r.category || '—') + '</b></span>' +
      '<span>Chains <b>' + esc(r.chains.slice(0, 5).join(', ')) + (r.chains.length > 5 ? ' +' + (r.chains.length - 5) : '') + '</b></span>' +
      '<span>Plan chain <b>' + esc(r.plan_chain) + '</b></span>' +
      '<span>TVL <b>' + money(r.tvl_usd) + '</b></span>' +
      '<span>7-day <b>' + (r.change_7d === null ? '—' : (r.change_7d >= 0 ? '+' : '') + r.change_7d.toFixed(1) + '%') + '</b></span>' +
      '<span>Tracked since <b>' + esc(r.listed_at || '—') + '</b></span>' +
      '<span>Token recorded <b>none</b></span>' +
      '</div>';
    $('detailClose').addEventListener('click', function () {
      state.selected = null;
      render();
    });
  }

  /* ---- row clicks (event delegation) ---- */
  $('tbody').addEventListener('click', function (ev) {
    var btn = ev.target.closest ? ev.target.closest('[data-farm]') : null;
    var tr = ev.target.closest ? ev.target.closest('tr[data-slug]') : null;
    var slug = btn ? btn.getAttribute('data-farm') : (tr ? tr.getAttribute('data-slug') : null);
    if (!slug) return;
    state.selected = slug;
    render();
    var box = $('detail');
    if (!box.hidden) box.scrollIntoView({ block: 'nearest' });
  });

  /* ---- deep links ---- */
  function readHash() {
    var h = window.location.hash || '';
    var m = h.match(/^#\/tab\/(board|excluded|launched)$/);
    if (m) {
      setTab(m[1]);
      return;
    }
    m = h.match(/^#\/detail\/([A-Za-z0-9._-]+)$/);
    if (m) {
      state.tab = 'board';
      state.selected = m[1];
      tabButtons.forEach(function (b) { b.classList.toggle('active', b.getAttribute('data-tab') === 'board'); });
      $('controls').style.display = '';
      return;
    }
    m = h.match(/^#\/filter\/(.+)$/);
    if (m) {
      /* Any combination of segments, in any order: chain, category, plan
       * (the plan chain), deposit (a maximum deposit), gas (a gas budget),
       * samples (a minimum same-category sample count). Filters the link
       * does not name are off. */
      state.tab = 'board';
      state.selected = null;
      tabButtons.forEach(function (b) { b.classList.toggle('active', b.getAttribute('data-tab') === 'board'); });
      $('controls').style.display = '';
      state.chain = '';
      state.planChain = '';
      state.category = '';
      state.depositMax = '';
      state.gasMax = '';
      state.minSamples = '';
      var segs = m[1].split('/');
      for (var i = 0; i + 1 < segs.length; i += 2) {
        var val = decodeURIComponent(segs[i + 1]);
        if (segs[i] === 'chain') state.chain = val;
        else if (segs[i] === 'plan') state.planChain = val;
        else if (segs[i] === 'category') state.category = val;
        else if (segs[i] === 'deposit') state.depositMax = val;
        else if (segs[i] === 'gas') state.gasMax = val;
        else if (segs[i] === 'samples') state.minSamples = val;
      }
      $('chain').value = state.chain;
      $('planChain').value = state.planChain;
      $('category').value = state.category;
      $('depositMax').value = state.depositMax;
      $('gasMax').value = state.gasMax;
      $('minSamples').value = state.minSamples;
    }
  }
  window.addEventListener('hashchange', function () { readHash(); render(); });

  readHash();
  render();
})();
