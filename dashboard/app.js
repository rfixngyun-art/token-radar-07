// Token Radar, model radar-8: the board you can check.
//
// Renders window.RADAR: the trust cover, the split-luck chart, the sortable
// and filterable board, and a detail view per protocol with its derivation
// (every number recomputable by hand), its counterfactuals (what would move
// it) and a what-if simulator that re-runs the model's own arithmetic live.
//
// Nothing here invents a number: every figure on the page comes from the
// data the model wrote. The what-if simulator is the one place the page
// computes, and it uses the fitted curve's own coefficients, shown beside it.

const D = window.RADAR;
const $ = (id) => document.getElementById(id);
const fmt$ = (n) => '$' + Math.round(n).toLocaleString('en-US');
const fmtM = (n) => n >= 1e6 ? '$' + (n / 1e6).toFixed(1) + 'M' : fmt$(n);
const fmtPct = (x) => (x * 100).toFixed(1) + '%';
const fmtX = (x) => 'x' + x.toFixed(2);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/** The state of the board's sort and filters. */
const state = { sort: 'rank', dir: 1, q: '', verdict: '', chain: '', category: '', watch: false, top50: false };

function renderMeta() {
  $('meta').innerHTML =
    'snapshot ' + esc(D.snapshotAsOf) + '<br>' +
    'source ' + esc(D.snapshotSource) + '<br>' +
    'floor ' + fmt$(D.floorUsd) + ' TVL<br>' +
    'model ' + esc(D.model) + ' · ' + D.counts.total + ' protocols';
}

function trustCell(k, v, d) {
  return '<div class="trust-cell"><div class="k">' + k + '</div><div class="v">' + v + '</div><div class="d">' + d + '</div></div>';
}

function renderTrust() {
  const v = D.value;
  const o = D.odds;
  $('trustGrid').innerHTML =
    trustCell('Value blind miss · leave-one-out', fmtX(v.loo), 'median factor the curve is off by, on a token it never saw') +
    trustCell('Value blind miss · walk-forward', fmtX(v.walkForward), 'fit the older half, predict the newer half') +
    trustCell('Value blind miss · 5-fold', fmtX(v.cv5), 'by slug hash, for stability') +
    trustCell('Starter flat multiple', fmtX(v.starterLoo) + ' / ' + fmtX(v.starterWalkForward), 'leave-one-out / walk-forward — the curve beats it on both') +
    trustCell('Launch odds · held-out Brier', o.brierHeldOut.toFixed(3), 'base rate ' + o.brierBase.toFixed(3) + ' · splits B ' + o.brierSplitB.toFixed(3) + ' / C ' + o.brierSplitC.toFixed(3)) +
    trustCell('Value interval · held-out coverage', (v.coverage.coverage * 100).toFixed(1) + '%', v.coverage.covered + ' of ' + v.coverage.n + ' traded tokens held inside their own P10–P90 interval, each left out in turn') +
    trustCell('Coverage', D.counts.ranked + ' ranked', D.counts.total + ' protocols in the snapshot · ' + D.counts.livePriced + ' live priced · ' + D.counts.setAside + ' set aside') +
    trustCell('Farm verdicts', D.verdictCounts.farm + ' farm', D.verdictCounts.thin + ' thin · ' + D.verdictCounts.skip + ' skip · gas-doubling tested');
  $('honestLine').textContent =
    'What this board is not: the fitted value is off by a factor of x' + v.loo.toFixed(2) +
    ' on the typical traded token when tested leave-one-out, and the odds are a cross-sectional propensity — how often protocols that look like this one have a token — not a forecast that a token will launch. ' +
    'The split-luck audit below shows how much of the headline number is one split’s luck. A rank is a sorting of expected values, not a promise.';
}

/** A bar chart of the split-luck deciles: the curve against the starter, per decile. */
function renderLuck() {
  const luck = D.value.luck;
  $('luckDraws').textContent = luck.draws;
  const max = Math.max(...luck.deciles.map((d) => Math.max(d.bend, d.starter)));
  let html = '';
  for (const d of luck.deciles) {
    const bh = Math.round((d.bend / max) * 110);
    const sh = Math.round((d.starter / max) * 110);
    html += '<div class="bar"><span>x' + d.bend.toFixed(2) + '</span><i style="height:' + bh + 'px"></i><b>D' + d.decile + '</b></div>' +
      '<div class="bar s"><span>x' + d.starter.toFixed(2) + '</span><i style="height:' + sh + 'px"></i><b>starter</b></div>';
  }
  $('luckChart').innerHTML = html;
  $('luckNote').innerHTML =
    'Curve over ' + luck.draws + ' splits: min ' + fmtX(luck.bendMin) + ' · 10th percentile ' + fmtX(luck.bendP10) +
    ' · median ' + fmtX(luck.bendMedian) + ' · 90th percentile ' + fmtX(luck.bendP90) + ' · max ' + fmtX(luck.bendMax) +
    '. <b>' + (luck.bendShareLe234 * 100).toFixed(1) + '% of random splits read x2.34 or better</b> — a single split can look far better than the curve really is, which is why the board reports the distribution instead of one split’s luck. ' +
    'Starter over the same splits: min ' + fmtX(luck.starterMin) + ' · median ' + fmtX(luck.starterMedian) + ' · max ' + fmtX(luck.starterMax) + '.' +
    '<br><span class="legend"><i style="background:#58a6ff"></i>curve <i style="background:#7d8590"></i>starter flat multiple</span>';
}

/** The coverage audit panel: the interval's actual hold rate, its width, its method. */
function renderCoverageAudit() {
  const c = D.value.coverage;
  const width = Math.pow(10, c.q90 - c.q10);
  $('coverageAudit').innerHTML =
    '<div class="cover-cell"><div class="k">Coverage</div><div class="v">' + (c.coverage * 100).toFixed(1) + '%</div><p>' + c.covered + ' of ' + c.n + ' traded tokens held their actual market cap inside their own P10–P90 interval. A P10–P90 interval should hold about 80% by construction; this one holds ' + (c.coverage * 100).toFixed(1) + '% — reported as measured, not rounded up to the target.</p></div>' +
    '<div class="cover-cell"><div class="k">Interval width</div><div class="v">×' + width.toFixed(2) + '</div><p>The leave-one-out residuals run from ' + c.q10.toFixed(3) + ' (10th percentile) to ' + c.q90.toFixed(3) + ' (90th percentile) in log10, so the interval spans about ×' + width.toFixed(2) + ' from its low end to its high end.</p></div>' +
    '<div class="cover-cell"><div class="k">Method</div><div class="v">leave-one-out</div><p>Each token left out in turn; its interval built from the other ' + (c.n - 1) + ' tokens’ leave-one-out errors — never from the token’s own error.</p></div>';
}

/** The watchlist as a view of its own: the 40, ranked by implied value. */
function renderWatchlist() {
  const bySlug = new Map(D.rows.map((r) => [r.slug, r]));
  const rows = D.watchlist
    .map((w) => bySlug.get(w.slug))
    .filter(Boolean)
    .sort((a, b) => a.rank - b.rank);
  $('watchTable').querySelector('tbody').innerHTML = rows.map((r) =>
    '<tr data-slug="' + esc(r.slug) + '"><td class="num">' + r.rank + '</td>' +
    '<td>' + esc(r.name) + ' <span class="watch">★ watchlist</span><br><span class="note">' + esc(r.slug) + '</span></td>' +
    '<td class="num">' + fmt$(r.implied) + '</td>' +
    '<td class="num">' + fmtM(r.impliedLo) + '–' + fmtM(r.impliedHi) + '</td>' +
    '<td><span class="verdict ' + r.verdict + '">' + r.verdict + '</span></td></tr>',
  ).join('');
}

/** The nearest priced peers of a row, as a table with the market's own multiple. */
function peersHtml(r) {
  const fmtRatio = (x) => x >= 0.1 ? x.toFixed(2) : x >= 0.01 ? x.toFixed(3) : x >= 0.001 ? x.toFixed(4) : x.toExponential(2);
  const rows = r.peers.map((p) =>
    '<tr><td>' + esc(p.name) + '<br><span class="note">' + esc(p.slug) + '</span></td>' +
    '<td class="num">' + fmt$(p.tvl) + '</td>' +
    '<td class="num">' + fmt$(p.mcap) + '</td>' +
    '<td class="num">' + fmtRatio(p.ratio) + '×</td></tr>',
  ).join('');
  return '<table class="report"><thead><tr><th>Protocol</th><th>TVL</th><th>Market cap</th><th>Mcap / TVL</th></tr></thead><tbody>' + rows + '</tbody></table>' +
    '<p class="note">The five traded protocols nearest this one in size — same category first, then closest TVL. The value curve learns from these ' + D.value.poolSize + ' priced tokens; the fitted value is what the curve says a protocol of this size is worth, and these are the actual priced protocols nearest that size. The mcap / TVL column is the market’s own multiple at that size — compare it with this row’s fitted multiple of ' + fmtRatio(r.fitted / r.tvl) + '×.</p>';
}

function fillSelects() {
  const chains = [...new Set(D.rows.flatMap((r) => r.chains))].sort();
  const cats = [...new Set(D.rows.map((r) => r.category).filter(Boolean))].sort();
  $('chain').innerHTML = '<option value="">all chains</option>' + chains.map((c) => '<option>' + esc(c) + '</option>').join('');
  $('category').innerHTML = '<option value="">all categories</option>' + cats.map((c) => '<option>' + esc(c) + '</option>').join('');
}

function visibleRows() {
  const q = state.q.toLowerCase();
  let rows = D.rows.filter((r) => {
    if (state.verdict && r.verdict !== state.verdict) return false;
    if (state.chain && !r.chains.includes(state.chain)) return false;
    if (state.category && r.category !== state.category) return false;
    if (state.watch && !r.watch) return false;
    if (state.top50 && r.rank > 50) return false;
    if (q && !(r.name.toLowerCase().includes(q) || r.slug.includes(q))) return false;
    return true;
  });
  const key = state.sort;
  const dir = state.dir;
  rows = [...rows].sort((a, b) => {
    let d = 0;
    if (key === 'name') d = a.name.localeCompare(b.name);
    else if (key === 'category') d = (a.category || '').localeCompare(b.category || '');
    else if (key === 'verdict') d = a.verdict.localeCompare(b.verdict);
    else if (key === 'rankHi') d = a.rankHi - b.rankHi;
    else d = a[key] - b[key];
    return d * dir;
  });
  return rows;
}

function renderTable() {
  const rows = visibleRows();
  $('count').textContent = rows.length + ' of ' + D.rows.length + ' rows';
  $('rows').innerHTML = rows.map((r) =>
    '<tr data-slug="' + esc(r.slug) + '"' + (state.sel === r.slug ? ' class="sel"' : '') + '>' +
    '<td class="num">' + r.rank + '</td>' +
    '<td>' + esc(r.name) + (r.watch ? ' <span class="watch">★ watchlist</span>' : '') + '<br><span class="note">' + esc(r.slug) + '</span></td>' +
    '<td>' + esc(r.category || '—') + '</td>' +
    '<td class="num">' + fmt$(r.tvl) + '</td>' +
    '<td class="num">' + fmt$(r.fitted) + '</td>' +
    '<td class="num">' + fmtPct(r.odds) + '</td>' +
    '<td class="num">' + fmt$(r.implied) + '</td>' +
    '<td class="num">' + fmtM(r.impliedLo) + '–' + fmtM(r.impliedHi) + '</td>' +
    '<td class="num">$' + r.expected.toFixed(2) + '</td>' +
    '<td><span class="verdict ' + r.verdict + '">' + r.verdict + '</span></td>' +
    '<td class="num">#' + r.rankLo + '–#' + r.rankHi + '</td>' +
    '</tr>',
  ).join('');
}

/** The counterfactuals of a row, as plain sentences with the numbers. */
function counterHtml(r) {
  const c = r.counterfactuals;
  const mult = (x) => x === null ? null : '×' + x.toFixed(2);
  const pts = (x) => x === null ? null : '+' + x.toFixed(1) + ' points';
  const months = (x) => x === null ? null : x.toFixed(1) + ' months older';
  const lines = [];
  const reach = (label, tvl, odds, age) => {
    const parts = [];
    if (tvl !== null) parts.push('TVL ' + mult(tvl));
    if (odds !== null) parts.push('odds ' + pts(odds));
    if (age !== null) parts.push('age ' + months(age));
    if (parts.length === 0) return null;
    return '<div>To reach the <b>' + label + '</b>: ' + parts.join(' <i>or</i> ') + '.</div>';
  };
  const r10 = reach('top 10', c.tvlToTop10, c.oddsToTop10, c.monthsToTop10);
  const r50 = reach('top 50', c.tvlToTop50, c.oddsToTop50, c.monthsToTop50);
  if (r10) lines.push(r10);
  if (r50) lines.push(r50);
  if (c.tvlOutOfTop50 !== null || c.oddsOutOfTop50 !== null) {
    const parts = [];
    if (c.tvlOutOfTop50 !== null) parts.push('TVL falls to ' + mult(c.tvlOutOfTop50) + ' of today’s');
    if (c.oddsOutOfTop50 !== null) parts.push('odds fall ' + c.oddsOutOfTop50.toFixed(1) + ' points');
    lines.push('<div class="down">To fall out of the <b>top 50</b>: ' + parts.join(' <i>or</i> ') + '.</div>');
  }
  if (c.tvlFloorToTop10 !== null) lines.push('<div>TVL floor for the top 10 at these odds: <b>' + fmt$(c.tvlFloorToTop10) + '</b>.</div>');
  if (c.tvlFloorToTop50 !== null) lines.push('<div>TVL floor for the top 50 at these odds: <b>' + fmt$(c.tvlFloorToTop50) + '</b>.</div>');
  if (lines.length === 0) lines.push('<div>Already in the top 10: nothing in the model moves it higher by TVL, odds or age alone.</div>');
  lines.push('<div class="note">Each move holds the other inputs fixed and re-runs the model’s own arithmetic — the curve for TVL, the logistic predictor for odds and age. Nothing here is fitted to the board.</div>');
  return '<div class="counter">' + lines.join('') + '</div>';
}

/** The what-if simulator: two sliders, the model's own arithmetic, live. */
function whatifHtml(r) {
  return '<div class="whatif">' +
    '<label>TVL multiplier — <b id="wTvlLab">×1.00</b></label>' +
    '<input id="wTvl" type="range" min="-1" max="1" step="0.01" value="0">' +
    '<label>Launch odds — <b id="wOddsLab">+' + '0.0 points</b></label>' +
    '<input id="wOdds" type="range" min="-20" max="50" step="0.5" value="0">' +
    '<div class="out" id="wOut"></div>' +
    '<p class="note">TVL moves the fitted value through the curve log10(mcap) = ' + D.value.intercept.toFixed(6) + ' + ' + D.value.slope.toFixed(6) + ' × log10(TVL) + ' + D.value.bend.toFixed(6) + ' × (log10(TVL) − 7.5)². Odds move the implied value directly. The rank counts how many rows the new implied value passes.</p>' +
    '</div>';
}

function recomputeWhatif(r) {
  const tvlLog = parseFloat($('wTvl').value);
  const mult = Math.pow(10, tvlLog);
  const oddsPts = parseFloat($('wOdds').value);
  $('wTvlLab').textContent = '×' + mult.toFixed(2);
  $('wOddsLab').textContent = (oddsPts >= 0 ? '+' : '') + oddsPts.toFixed(1) + ' points';
  const v = D.value;
  const newTvl = r.tvl * mult;
  const lt = Math.log10(Math.max(1, newTvl));
  const newFitted = Math.max(1, Math.round(Math.pow(10, v.intercept + v.slope * lt + v.bend * Math.pow(lt - 7.5, 2))));
  const newOdds = Math.min(0.99, Math.max(0.01, r.odds + oddsPts / 100));
  const newImplied = Math.max(1, Math.round(newFitted * newOdds));
  const newRank = 1 + D.rows.filter((o) => o.slug !== r.slug && o.implied > newImplied).length;
  const move = newRank < r.rank ? ' up ' + (r.rank - newRank) + ' places' : newRank > r.rank ? ' down ' + (newRank - r.rank) + ' places' : ' — no move';
  $('wOut').innerHTML =
    'TVL ' + fmt$(newTvl) + ' → fitted ' + fmt$(newFitted) + '<br>' +
    'odds ' + fmtPct(newOdds) + ' → implied ' + fmt$(newImplied) + '<br>' +
    'rank #' + newRank + ' (was #' + r.rank + ')' + move;
}

function showDetail(slug) {
  const r = D.rows.find((o) => o.slug === slug);
  if (!r) return;
  state.sel = slug;
  renderTable();
  $('detail').hidden = false;
  $('dName').textContent = '#' + r.rank + ' ' + r.name + ' — implied ' + fmt$(r.implied) + ' (P10–P90 ' + fmtM(r.impliedLo) + '–' + fmtM(r.impliedHi) + ') · rank range #' + r.rankLo + '–#' + r.rankHi +
    ' · top 10 in ' + Math.round(r.probTop10 * 100) + '% of bootstraps · top 50 in ' + Math.round(r.probTop50 * 100) + '%';
  $('dDerive').innerHTML = r.derivation.map((d) => '<li><b>' + esc(d.label) + '</b>' + esc(d.text) + '</li>').join('');
  $('dCounter').innerHTML = counterHtml(r);
  $('dWhatif').innerHTML = whatifHtml(r);
  $('dSteps').innerHTML = r.steps.map((s) => '<li>' + esc(s) + '</li>').join('');
  $('dPeers').innerHTML = peersHtml(r);
  const tierRows = r.tiers.map((t) =>
    '<tr><td class="num">$' + t.capitalUsd + '</td><td class="num">$' + t.tbillUsd.toFixed(2) + '</td><td class="num">$' + t.netUsd.toFixed(2) + '</td><td class="num">$' + t.netPerHourUsd.toFixed(2) + '</td><td>' + (t.beatsTbill ? 'yes' : 'no') + '</td></tr>',
  ).join('');
  $('dFarm').innerHTML = 'Verdict <b>' + r.verdict.toUpperCase() + '</b>: expected airdrop $' + r.expected.toFixed(2) +
    ' against gas $' + r.gasUsd.toFixed(2) + ' and time $' + r.timeUsd.toFixed(2) + ' (' + Math.round(r.timeUsd / D.farm.timeValueUsdPerHour * 60) +
    ' min at $' + D.farm.timeValueUsdPerHour + '/h), capital $' + r.capitalUsd + ' held ' + r.holdDays + ' days, T-bill $' + r.tbillUsd.toFixed(2) +
    ' — net $' + r.netUsd.toFixed(2) + ', $' + r.netPerHourUsd.toFixed(2) + '/h. ' +
    (r.gasStable ? 'The verdict survives gas doubling.' : 'The verdict flips if gas doubles.') +
    ' Farmer allocation ' + (D.farm.farmerAllocation * 100) + '% over ' + D.farm.assumedWallets.toLocaleString() + ' wallets.' +
    '<br><br><b>Waterfall.</b> ' + esc(r.waterfall) +
    '<br><br><b>At three deposits.</b> The expected airdrop, the gas and the time do not move with the deposit, so the net is the same at every tier — what rises is the T-bill return, the bar the plan has to beat.' +
    '<table class="report"><thead><tr><th>Deposit</th><th>T-bill</th><th>Net</th><th>Net/h</th><th>Beats T-bill?</th></tr></thead><tbody>' + tierRows + '</tbody></table>' +
    (r.minCapitalUsd !== null
      ? 'Cheapest deposit that still beats the T-bill return: <b>$' + r.minCapitalUsd + '</b>.'
      : 'No deposit tier beats the T-bill return — this plan earns less than parking the capital.');
  $('wTvl').addEventListener('input', () => recomputeWhatif(r));
  $('wOdds').addEventListener('input', () => recomputeWhatif(r));
  recomputeWhatif(r);
  $('detail').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function renderFit() {
  const v = D.value;
  $('valueTerms').querySelector('tbody').innerHTML = v.terms.map((t) =>
    '<tr><td>' + esc(t.term) + '</td><td class="num">' + fmtX(t.loo) + '</td><td class="num">' + fmtX(t.walkForward) + '</td><td class="num">' + fmtX(t.cv5) + '</td>' +
    '<td class="' + (t.kept ? 'kept' : 'dropped') + '">' + (t.kept ? 'kept' : 'dropped') + '</td><td>' + esc(t.why) + '</td></tr>',
  ).join('');
  $('oddsSets').querySelector('tbody').innerHTML = D.odds.reports.map((s) =>
    '<tr><td>' + esc(s.label) + '</td><td class="num">' + s.brierA.toFixed(4) + '</td><td class="num">' + s.brierB.toFixed(4) + '</td><td class="num">' + s.brierC.toFixed(4) + '</td>' +
    '<td class="' + (s.kept ? 'kept' : 'dropped') + '">' + (s.kept ? 'kept' : 'dropped') + '</td><td>' + esc(s.note) + '</td></tr>',
  ).join('');
  const cal = D.odds.calibration;
  const maxP = Math.max(...cal.map((c) => Math.max(c.predicted, c.actual)));
  $('calChart').innerHTML = cal.map((c) =>
    '<div class="bar"><span>' + (c.actual * 100).toFixed(0) + '%</span><i style="height:' + Math.round((c.actual / maxP) * 110) + 'px"></i><b>D' + c.decile + '</b></div>' +
    '<div class="bar s"><span>' + (c.predicted * 100).toFixed(0) + '%</span><i style="height:' + Math.round((c.predicted / maxP) * 110) + 'px"></i><b>pred</b></div>',
  ).join('') +
    '<br><span class="legend"><i style="background:#58a6ff"></i>actual share with a token <i style="background:#7d8590"></i>mean predicted odds</span>';
  $('oddsWeights').querySelector('tbody').innerHTML = D.odds.weights.map((w) =>
    '<tr><td>' + esc(w.name) + '</td><td class="num">' + w.weight.toFixed(4) + '</td></tr>',
  ).join('');
}

function renderCoverage() {
  const totalFarmable = D.lanes.reduce((s, l) => s + l.farmable, 0);
  $('coverGrid').innerHTML = D.lanes.map((l) =>
    '<div class="cover-cell"><div class="k">' + esc(l.name) + '</div><div class="v">' + l.count + '</div><p>' + esc(l.note) + '</p><p><b>' + l.farmable + ' farmable</b>' + (l.farmable === 0 ? ' — no farm plan in this lane.' : ' — rows whose farm verdict is farm.') + '</p></div>',
  ).join('') +
    '<div class="cover-cell"><div class="k">Farmable in total</div><div class="v">' + totalFarmable + '</div><p>Of the ' + D.counts.total + ' protocols in the snapshot, ' + totalFarmable + ' carry a farm verdict. The other lanes already have a token or are derivatives of one — there is nothing to farm there, so their farmable count is 0, stated plainly.</p></div>';
}

function renderIntegrity() {
  $('integrity').innerHTML =
    '<b>Integrity.</b> Board sha256 <b>' + esc(D.boardSha256) + '</b> · dossier <b>' + D.dossierBytes.toLocaleString() + '</b> bytes · ' +
    'snapshot ' + esc(D.snapshotAsOf) + ' · model ' + esc(D.model) + ' · deterministic: the program runs twice and writes identical bytes. ' +
    'Every number on this page comes from the snapshot alone; nothing is fetched live, nothing is hardcoded by name.';
}

function bind() {
  $('q').addEventListener('input', (e) => { state.q = e.target.value; renderTable(); });
  $('verdict').addEventListener('change', (e) => { state.verdict = e.target.value; renderTable(); });
  $('chain').addEventListener('change', (e) => { state.chain = e.target.value; renderTable(); });
  $('category').addEventListener('change', (e) => { state.category = e.target.value; renderTable(); });
  $('watchOnly').addEventListener('change', (e) => { state.watch = e.target.checked; renderTable(); });
  $('top50Only').addEventListener('change', (e) => { state.top50 = e.target.checked; renderTable(); });
  document.querySelectorAll('#board th').forEach((th) => {
    th.addEventListener('click', () => {
      const key = th.getAttribute('data-sort');
      if (state.sort === key) state.dir = -state.dir;
      else { state.sort = key; state.dir = key === 'name' || key === 'category' || key === 'verdict' ? 1 : -1; }
      renderTable();
    });
  });
  $('rows').addEventListener('click', (e) => {
    const tr = e.target.closest('tr');
    if (tr) showDetail(tr.getAttribute('data-slug'));
  });
  $('watchTable').querySelector('tbody').addEventListener('click', (e) => {
    const tr = e.target.closest('tr');
    if (tr) showDetail(tr.getAttribute('data-slug'));
  });
  $('dClose').addEventListener('click', () => { $('detail').hidden = true; state.sel = null; renderTable(); });
}

renderMeta();
renderTrust();
renderLuck();
renderCoverageAudit();
renderWatchlist();
fillSelects();
renderTable();
renderFit();
renderCoverage();
renderIntegrity();
bind();

// Deep links: #p=<slug> opens a protocol's detail view; #verdict=farm|thin|skip
// filters the board; #watch=1 shows the watchlist only; #watchlist scrolls to
// the watchlist view. Screenshots and shared links use these, so a view is a
// URL, not a click sequence. The same function runs on load and on hash
// changes, so the back and forward buttons move between views too.
function applyHash() {
  const h = new URLSearchParams(location.hash.slice(1));
  state.verdict = h.get('verdict') || '';
  $('verdict').value = state.verdict;
  state.watch = h.has('watch');
  $('watchOnly').checked = state.watch;
  state.top50 = h.has('top50');
  $('top50Only').checked = state.top50;
  state.q = '';
  $('q').value = '';
  renderTable();
  if (h.get('p')) showDetail(h.get('p'));
  else if (!$('detail').hidden) { $('detail').hidden = true; state.sel = null; renderTable(); }
  if (h.has('watchlist')) {
    const el = document.getElementById('watchlistPanel');
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}
window.addEventListener('hashchange', applyHash);
applyHash();
