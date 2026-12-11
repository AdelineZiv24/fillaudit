const $ = (s) => document.querySelector(s);
const fmtUsd = (n, d = 2) => n == null || !isFinite(n) ? '—'
  : (n < 0 ? '-$' : '$') + Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const fmtBps = (n) => n == null || !isFinite(n) ? '—' : `${n > 0 ? '+' : ''}${n.toFixed(1)} bps`;
const fmtPct = (n) => n == null || !isFinite(n) ? '—' : `${n.toFixed(1)}%`;
const fmtPrice = (n) => {
  if (n == null || !isFinite(n)) return '—';
  if (n >= 1) return '$' + n.toFixed(4);
  if (n >= 0.01) return '$' + n.toFixed(5);
  return '$' + n.toPrecision(3);
};
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const short = (a) => a && a.length > 12 ? `${a.slice(0, 6)}…${a.slice(-4)}` : a;
const fmtTime = (iso) => new Date(iso).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' });
const fmtRange = (r) => {
  const a = new Date(r.from), b = new Date(r.to);
  const day = (d) => d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', timeZone: 'UTC' });
  const hm = (d) => d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' });
  return day(a) === day(b) ? `${day(a)} ${hm(a)}→${hm(b)}` : `${day(a)}→${day(b)}`;
};

async function runAudit(wallet) {
  const status = $('#status');
  const btn = $('#run');
  btn.disabled = true;
  status.className = 'status';
  status.textContent = 'Pulling wallet trades and pool candles from CoinGecko…';
  $('#results').hidden = true;
  try {
    const pages = $('#pages').value;
    const res = await fetch(`/api/audit?wallet=${encodeURIComponent(wallet)}&pages=${pages}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    render(data);
    status.textContent = data.summary.trades
      ? data.recorded
        ? `Recorded demo: ${data.summary.trades} trades across ${data.summary.pools} pools · captured ${fmtTime(data.recordedAt || data.generatedAt)} UTC`
        : `Audited ${data.summary.trades} trades across ${data.summary.pools} pools · generated ${fmtTime(data.generatedAt)} UTC`
      : 'No swap trades found for this wallet in the CoinGecko onchain index.';
  } catch (e) {
    status.className = 'status err';
    status.textContent = `Audit failed: ${e.message}`;
  } finally {
    btn.disabled = false;
  }
}

let lastAudit = null;

function render(d) {
  lastAudit = d;
  const s = d.summary;
  $('#results').hidden = false;

  const banner = $('#recorded-banner');
  if (d.recorded) {
    banner.hidden = false;
    banner.textContent = `Recorded demo — real CoinGecko API responses captured ${fmtTime(d.recordedAt || d.generatedAt)} UTC, ` +
      (d.recordedReason === 'live-failed'
        ? 'shown because the live API request failed (key or outage). Numbers are genuine, just not live.'
        : 'shown because no Analyst-plan key is configured on this server. Numbers are genuine, just not live.');
  } else banner.hidden = true;

  const cost = s.totalHiddenCostUsd;
  const verdict = s.benchmarked === 0
    ? `Found <span class="big">${s.trades}</span> trades, but none could be benchmarked against pool candles.`
    : cost > 0
      ? `This wallet paid an estimated <span class="big pos">${fmtUsd(cost)}</span> in hidden execution cost
         across <span class="big">${s.benchmarked}</span> benchmarked trades
         (<span class="big">${fmtBps(s.weightedAvgBps)}</span> volume-weighted vs arrival price).`
      : `This wallet came out <span class="big neg">${fmtUsd(-cost)}</span> ahead of arrival prices
         across <span class="big">${s.benchmarked}</span> benchmarked trades
         (<span class="big">${fmtBps(s.weightedAvgBps)}</span> volume-weighted) — favourable drift, not a DEX refund.`;
  $('#verdict').innerHTML = verdict +
    (s.sandwichFlagged ? ` <strong>${s.sandwichFlagged}</strong> trade(s) match a sandwich pattern.` : '');

  const stats = [
    ['Hidden cost (total)', fmtUsd(cost), `${fmtBps(s.weightedAvgBps)} of benchmarked volume`],
    ['Vs same-bucket typical', fmtUsd(s.totalCostVsTypicalUsd), `${fmtBps(s.weightedAvgVsTypicalBps)} — drift stripped out`],
    ['Median trade', fmtBps(s.medianBps), 'vs arrival price'],
    ['Worse than arrival', fmtPct(s.worseThanArrivalPct), 'of benchmarked trades'],
    ['Volume audited', fmtUsd(s.totalVolumeUsd, 0), `${s.trades} trades · ${s.pools} pools`],
    ['Benchmark coverage', fmtPct(s.coveragePct), `${s.benchmarked}/${s.trades} trades scored`],
    ['Sandwich patterns', String(s.sandwichFlagged), `${s.sandwichAssessable} trades assessable`],
    ['Anomalous trades', String(s.anomalous), 'CoinGecko is_anomalous flag'],
    ['Window', s.range ? fmtRange(s.range) : '—', 'trade history span (UTC)'],
    ['Benchmark candles', s.benchmarkTimeframes
      ? Object.entries(s.benchmarkTimeframes).map(([tf, n]) => `${tf} ×${n}`).join(' · ') || '—'
      : '—', 'arrival-price candle size per trade'],
  ];
  $('#stats').innerHTML = stats.map(([k, v, sub]) =>
    `<div class="stat"><div class="k">${esc(k)}</div><div class="v">${esc(v)}</div><div class="s">${esc(sub)}</div></div>`).join('');

  renderChart(d);
  renderByAsset(d);
  drawShareCard(d);

  const maxBucket = Math.max(1, ...d.buckets.map((b) => b.count));
  $('#buckets').innerHTML = d.buckets.map((b) => {
    const cls = b.label.startsWith('<') || b.label.startsWith('-100') ? 'good'
      : b.label.includes('200') || b.label.includes('+50') ? 'bad' : '';
    return `<div class="bucket ${cls}"><span>${esc(b.label)}</span>
      <div class="bar"><div class="fill" style="width:${(b.count / maxBucket) * 100}%"></div></div>
      <span class="n">${b.count}</span></div>`;
  }).join('');

  $('#bydex').innerHTML = d.byDex.length ? d.byDex.map((x) =>
    `<div class="kv"><span>${esc(x.dex)} · ${x.trades} trades</span>
     <span class="v">${fmtUsd(x.volumeUsd, 0)} vol · <span class="${x.costUsd > 0 ? 'pos' : 'neg'}">${fmtUsd(x.costUsd)}</span></span></div>`).join('')
    : '<p class="note">No benchmarked trades.</p>';

  const ctx = [];
  if (d.balances) ctx.push(['Holdings value (Solana)', fmtUsd(Number(d.balances.total_value_usd))]);
  if (d.pnl) {
    ctx.push(['Realized PnL (CoinGecko)', fmtUsd(Number(d.pnl.total_realized_pnl_usd))]);
    ctx.push(['Unrealized PnL (CoinGecko)', fmtUsd(Number(d.pnl.total_unrealized_pnl_usd))]);
    ctx.push(['Tokens traded', String(d.pnl.total_tokens ?? '—')]);
  }
  $('#context').innerHTML = ctx.length
    ? ctx.map(([k, v]) => `<div class="kv"><span>${esc(k)}</span><span class="v">${esc(v)}</span></div>`).join('')
    : '<p class="note">Balance/PnL unavailable for this wallet.</p>';

  const tradeRow = (t) => `<tr>
    <td>${fmtTime(t.time)}</td>
    <td><span class="pill ${esc(t.side || t.kind)}">${esc(t.side || t.kind)}</span> ${esc(t.riskSymbol || t.toSymbol)}</td>
    <td>${esc(t.dex)}</td>
    <td class="num">${fmtUsd(t.volumeUsd)}</td>
    <td class="num">${t.benchmarked ? fmtPrice(t.fillPrice) : '—'}</td>
    <td class="num">${t.benchmarked ? fmtPrice(t.arrivalPrice) : '—'}</td>
    <td class="num ${t.benchmarked ? (t.costUsd > 0 ? 'pos' : 'neg') : ''}">${t.benchmarked ? fmtUsd(t.costUsd) : esc(t.reason || 'unbenchmarked')}</td>
    <td class="num ${t.benchmarked ? (t.costBps > 0 ? 'pos' : 'neg') : ''}">${t.benchmarked ? fmtBps(t.costBps) : '—'}</td>
    <td>${t.tokenized ? '<span class="pill tok">tokenized stock</span> ' : ''}${t.sandwich ? '<span class="pill warn">sandwich pattern</span>' : ''}${t.anomalous ? ' <span class="pill warn">anomalous</span>' : ''}
        <a class="mono" href="https://solscan.io/tx/${esc(t.tx)}" target="_blank" rel="noopener">${short(t.tx)}</a></td>
  </tr>`;
  const head = `<thead><tr><th>Time</th><th>Side · token</th><th>DEX</th><th class="num">Volume</th>
    <th class="num">Fill</th><th class="num">Arrival</th><th class="num">Hidden cost</th>
    <th class="num">Cost</th><th>Flags · tx</th></tr></thead>`;
  $('#worst').innerHTML = head + '<tbody>' + d.worst.map(tradeRow).join('') + '</tbody>';
  $('#trades').innerHTML = head + '<tbody>' + d.trades.map(tradeRow).join('') + '</tbody>';
}

// --- chart: cumulative hidden cost + per-trade bps scatter (inline SVG) ---
function renderChart(d) {
  const el = $('#chart');
  const trades = d.trades.filter((t) => t.benchmarked).slice().sort((a, b) => a.ts - b.ts);
  if (!trades.length) { el.innerHTML = '<p class="note">No benchmarked trades to chart.</p>'; return; }

  const W = 1040, H = 362, L = 64, R = 16;
  const topY = 34, topH = 112, botY = 214, botH = 100;
  const t0 = trades[0].ts, t1 = trades[trades.length - 1].ts;
  const x = (ts) => L + (t1 === t0 ? 0.5 : (ts - t0) / (t1 - t0)) * (W - L - R);

  // cumulative cost
  let cum = 0;
  const pts = trades.map((t) => { cum += t.costUsd; return { ts: t.ts, cum }; });
  const cumVals = [0, ...pts.map((p) => p.cum)];
  let cMin = Math.min(...cumVals), cMax = Math.max(...cumVals);
  if (cMax - cMin < 0.01) { cMax += 0.005; cMin -= 0.005; }
  const cy = (v) => topY + (1 - (v - cMin) / (cMax - cMin)) * topH;
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${x(p.ts).toFixed(1)},${cy(p.cum).toFixed(1)}`).join(' ');
  const area = `${line} L${x(t1).toFixed(1)},${cy(0).toFixed(1)} L${x(t0).toFixed(1)},${cy(0).toFixed(1)} Z`;

  // per-trade bps, axis clipped at 98th percentile of |bps|
  const abs = trades.map((t) => Math.abs(t.costBps)).sort((a, b) => a - b);
  const clip = Math.max(25, abs[Math.min(abs.length - 1, Math.floor(abs.length * 0.9))]);
  const by = (bps) => botY + (1 - (Math.max(-clip, Math.min(clip, bps)) + clip) / (2 * clip)) * botH;
  const maxVol = Math.max(...trades.map((t) => t.volumeUsd));
  const dots = trades.map((t) => {
    const r = 2.2 + 4.3 * Math.sqrt(t.volumeUsd / maxVol);
    const cls = t.tokenized ? 'tok' : t.costUsd > 0 ? 'pos' : 'neg';
    const clipped = Math.abs(t.costBps) > clip ? ' (off-scale)' : '';
    return `<circle class="dot ${cls}" cx="${x(t.ts).toFixed(1)}" cy="${by(t.costBps).toFixed(1)}" r="${r.toFixed(1)}">` +
      `<title>${esc(fmtTime(t.time))} UTC · ${esc(t.side)} ${esc(t.riskSymbol)} · ${fmtUsd(t.volumeUsd)} · ${fmtBps(t.costBps)}${clipped} · ${fmtUsd(t.costUsd)}</title></circle>`;
  }).join('');

  const day = (ts) => new Date(ts * 1000).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' });
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Hidden cost over time chart">
    <line x1="${L}" y1="${cy(0)}" x2="${W - R}" y2="${cy(0)}" class="axis"/>
    <path d="${area}" class="cumarea"/><path d="${line}" class="cumline"/>
    <text x="${L - 8}" y="${cy(cMax) + 4}" class="ylab">${fmtUsd(cMax, cMax < 10 ? 2 : 0)}</text>
    <text x="${L - 8}" y="${cy(cMin) + 4}" class="ylab">${fmtUsd(cMin, cMin > -10 ? 2 : 0)}</text>
    <text x="${L}" y="${topY - 12}" class="tlab">cumulative hidden cost (USD)</text>
    <line x1="${L}" y1="${by(0)}" x2="${W - R}" y2="${by(0)}" class="axis"/>
    <text x="${L - 8}" y="${by(clip) + 4}" class="ylab">+${Math.round(clip)}</text>
    <text x="${L - 8}" y="${by(0) + 4}" class="ylab">0</text>
    <text x="${L - 8}" y="${by(-clip) + 4}" class="ylab">-${Math.round(clip)}</text>
    <text x="${L}" y="${botY - 8}" class="tlab">per-trade cost (bps vs arrival)</text>
    ${dots}
    <text x="${L}" y="${H - 8}" class="xlab">${day(t0)} UTC</text>
    <text x="${W - R}" y="${H - 8}" class="xlab end">${day(t1)} UTC</text>
  </svg>`;
}

// --- per-asset panel --------------------------------------------------------
function renderByAsset(d) {
  const el = $('#byasset');
  const assets = d.byAsset || [];
  if (!assets.length) { el.innerHTML = '<p class="note">No benchmarked trades.</p>'; $('#asset-note').textContent = ''; return; }
  const maxBps = Math.max(10, ...assets.map((a) => Math.abs(a.weightedBps || 0)));
  el.innerHTML = assets.slice(0, 8).map((a) => {
    const w = Math.min(100, (Math.abs(a.weightedBps || 0) / maxBps) * 100);
    const cls = (a.weightedBps || 0) > 0 ? 'pos' : 'neg';
    return `<div class="assetrow">
      <span class="asym">${esc(a.symbol)}${a.tokenized ? ' <span class="pill tok">tokenized stock</span>' : ''}
        <span class="asub">${esc(a.name || '')} · ${a.trades} trades · ${fmtUsd(a.volumeUsd, 0)} vol</span></span>
      <div class="bar"><div class="fill ${cls}" style="width:${w}%"></div></div>
      <span class="aval ${cls}">${fmtBps(a.weightedBps)}<span class="asub">median ${fmtBps(a.medianBps)} · ${fmtUsd(a.costUsd)}</span></span>
    </div>`;
  }).join('');

  const tok = assets.filter((a) => a.tokenized && a.trades >= 5);
  const plain = assets.filter((a) => !a.tokenized && a.trades >= 5);
  const note = $('#asset-note');
  if (tok.length && plain.length) {
    const t = tok[0], p = plain[0];
    note.textContent = `Same wallet, same window: ${t.symbol} (${t.name}) filled at ${fmtBps(t.weightedBps)} volume-weighted ` +
      `while ${p.symbol} cost ${fmtBps(p.weightedBps)}. Tokenized-stock pools on Solana are deep and tight; ` +
      'long-tail memecoin pools are where execution quietly leaks.';
  } else if (tok.length) {
    note.textContent = `${tok[0].symbol} is a tokenized stock trading on Solana — audited against its pool arrival price like any other asset.`;
  } else note.textContent = 'Weighted by USD volume; median shown alongside so one illiquid fill cannot tell the whole story.';
}

// --- share card (canvas 1200×630) -------------------------------------------
function drawShareCard(d) {
  const cv = $('#sharecard'); if (!cv) return;
  const ctx = cv.getContext('2d');
  const s = d.summary;
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, 1200, 630);
  ctx.fillStyle = '#1d4ed8'; ctx.fillRect(0, 0, 1200, 10);
  ctx.fillStyle = '#0f172a'; ctx.font = '700 44px Inter, system-ui, sans-serif';
  ctx.fillText('FillAudit', 56, 84);
  ctx.font = '400 25px Inter, system-ui, sans-serif'; ctx.fillStyle = '#64748b';
  ctx.fillText('What did your Solana swaps really cost you?', 56, 122);
  ctx.font = '500 24px ui-monospace, monospace'; ctx.fillStyle = '#334155';
  ctx.fillText(`Wallet ${short(d.wallet)} · ${s.benchmarked} trades audited`, 56, 176);

  const cost = s.totalHiddenCostUsd;
  ctx.font = '700 92px ui-monospace, monospace';
  ctx.fillStyle = cost > 0 ? '#dc2626' : '#059669';
  ctx.fillText(fmtUsd(cost), 56, 292);
  ctx.font = '400 27px Inter, system-ui, sans-serif'; ctx.fillStyle = '#0f172a';
  ctx.fillText(cost > 0 ? 'estimated hidden execution cost' : 'ahead of arrival prices (favourable drift)', 56, 336);

  const rows = [
    [`${fmtBps(s.weightedAvgBps)}`, 'weighted vs arrival'],
    [`${fmtBps(s.medianBps)}`, 'median trade'],
    [`${fmtUsd(s.totalVolumeUsd, 0)}`, 'volume audited'],
    [`${fmtPct(s.coveragePct)}`, 'coverage'],
  ];
  rows.forEach(([v, k], i) => {
    const x0 = 56 + i * 278;
    ctx.font = '700 38px ui-monospace, monospace'; ctx.fillStyle = '#0f172a';
    ctx.fillText(v, x0, 440);
    ctx.font = '400 20px Inter, system-ui, sans-serif'; ctx.fillStyle = '#64748b';
    ctx.fillText(k, x0, 474);
  });

  const tok = (d.byAsset || []).find((a) => a.tokenized && a.trades >= 5);
  const plain = (d.byAsset || []).find((a) => !a.tokenized && a.trades >= 5);
  if (tok && plain) {
    ctx.font = '600 23px Inter, system-ui, sans-serif'; ctx.fillStyle = '#7c3aed';
    ctx.fillText(`${tok.symbol} (tokenized stock) filled at ${fmtBps(tok.weightedBps)} · ${plain.symbol} cost ${fmtBps(plain.weightedBps)}`, 56, 516);
  }

  // cumulative sparkline
  const trades = d.trades.filter((t) => t.benchmarked).slice().sort((a, b) => a.ts - b.ts);
  if (trades.length > 1) {
    let cum = 0; const pts = trades.map((t) => { cum += t.costUsd; return cum; });
    const lo = Math.min(0, ...pts), hi = Math.max(0, ...pts), span = (hi - lo) || 1;
    ctx.strokeStyle = '#1d4ed8'; ctx.lineWidth = 3; ctx.beginPath();
    pts.forEach((v, i) => {
      const px = 56 + (i / (pts.length - 1)) * 1088;
      const py = 560 - ((v - lo) / span) * 52;
      i ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
    });
    ctx.stroke();
  }
  ctx.font = '400 21px Inter, system-ui, sans-serif'; ctx.fillStyle = '#64748b';
  ctx.fillText(d.recorded ? `Recorded demo · ${fmtTime(d.recordedAt || d.generatedAt)} UTC · Data by CoinGecko API`
    : 'Data by CoinGecko API', 56, 606);
}

$('#download-card').addEventListener('click', () => {
  if (!lastAudit) return;
  const a = document.createElement('a');
  a.download = `fillaudit-${lastAudit.wallet.slice(0, 6)}.png`;
  a.href = $('#sharecard').toDataURL('image/png');
  a.click();
});
$('#copy-summary').addEventListener('click', async () => {
  if (!lastAudit) return;
  const s = lastAudit.summary;
  const text = `FillAudit: wallet ${short(lastAudit.wallet)} paid an estimated ${fmtUsd(s.totalHiddenCostUsd)} ` +
    `in hidden execution cost across ${s.benchmarked} Solana swaps (${fmtBps(s.weightedAvgBps)} volume-weighted ` +
    `vs arrival price, median ${fmtBps(s.medianBps)}). Data by CoinGecko API.`;
  try { await navigator.clipboard.writeText(text); $('#copy-status').textContent = 'Copied.'; }
  catch { $('#copy-status').textContent = text; }
});

// If the server has no Analyst key, say so up front: demo wallets run from
// labelled recordings, other wallets need a key.
fetch('/api/health').then((r) => r.json()).then((h) => {
  if (!h.keyConfigured) {
    const n = $('#keynote');
    n.hidden = false;
    n.textContent = 'No CoinGecko Analyst key is configured on this server, so the demo wallets above run from ' +
      'recordings of real API responses (labelled with their capture date). Auditing any other wallet needs a key — see the README.';
  }
}).catch(() => {});

$('#run').addEventListener('click', () => {
  const w = $('#wallet').value.trim();
  if (w) runAudit(w);
});
$('#wallet').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#run').click(); });
document.querySelectorAll('[data-demo]').forEach((b) => b.addEventListener('click', () => {
  $('#wallet').value = b.dataset.demo;
  runAudit(b.dataset.demo);
}));

// Shareable links: /?wallet=<address> runs the audit on load.
const initial = new URLSearchParams(location.search).get('wallet');
if (initial) { $('#wallet').value = initial; runAudit(initial); }
