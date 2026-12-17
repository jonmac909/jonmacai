// Callix Dashboard, default view "Day-one sales" (F93): traced % of sales vs the 90% target per currency, untraced
// sales with their reason, organic vs paid, per video and per ad (spend, ROAS), model switch Last / First.
// Pure renderers (dashboardHtml) are shared with the tests; render(main, api) wires the page.
import { esc } from './shell.js';
import { money, roas, relTime } from './format.js';

export const MODELS = [['last_click', 'Last click'], ['first_click', 'First click']];
const cash = (cents, cur) => `${money((Number(cents) || 0) / 100)} ${esc(cur || '')}`.trim();
const pctTxt = (p) => (p == null ? '-' : `${p}%`);
const KIND = { organic: 'Organic', paid: 'Paid', other: 'Other', none: 'No tracked clicks' };

function table(cols, rows, empty) {
  if (!rows.length) return `<p class="tt-later">${esc(empty)}</p>`;
  return `<table class="tt-table"><thead><tr>${cols.map(([, h]) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${
    rows.map((r) => `<tr>${cols.map(([f]) => `<td>${f(r)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
}

export function headerHtml(h) {
  const pass = h.status === 'Pass';
  return `<div class="tt-kpi" data-currency="${esc(h.currency)}"><div class="tt-kpi-l">Traced sales (${esc(h.currency)})</div>
<div class="tt-kpi-v">${pctTxt(h.traced_pct)} <span class="tt-badge ${pass ? 'ok' : 'bad'}">${pass ? 'Pass' : 'Below 90%'}</span></div>
<div class="tt-kpi-s">${esc(h.traced_sales)} of ${esc(h.sales)} sales, target ${esc(h.target_pct)}%</div>
<div class="tt-kpi-s">Traced net revenue ${pctTxt(h.traced_net_pct)} (${cash(h.traced_net_cents, h.currency)} of ${cash(h.net_cents, h.currency)})</div></div>`;
}

export function dashboardHtml(d, nowMs = Date.now()) {
  const sel = MODELS.map(([v, l]) => `<option value="${v}"${d.model === v ? ' selected' : ''}>${l}</option>`).join('');
  const upd = d.updated_at ? `Updated ${relTime(d.updated_at, nowMs)}` : 'Not refreshed yet';
  const traced = (r) => pctTxt(r.traced_pct);
  const base = [[(r) => esc(r.sales), 'Sales'], [(r) => cash(r.net_cents, r.currency), 'Net revenue'], [traced, 'Traced %']];
  return `<h1>Dashboard</h1><p class="tt-kpi-s">Day-one sales</p>
<form class="tt-bar" id="dv-form"><label>From <input type="date" name="from" value="${esc(d.from)}"></label>
<label>To <input type="date" name="to" value="${esc(d.to)}"></label>
<label>Model <select name="model">${sel}</select></label>
<button class="tt-btn" type="submit">Apply</button><button class="tt-btn" type="button" id="dv-refresh">Refresh</button>
<span class="tt-kpi-s" id="dv-upd">${esc(upd)}</span></form>
<div class="tt-kpis">${d.header.length ? d.header.map(headerHtml).join('') : '<p class="tt-later">No sales in this range.</p>'}</div>
<h2>Untraced sales</h2>${table([[(r) => esc(r.day_local), 'Date'], [(r) => esc(r.buyer || r.email || '-'), 'Buyer'], [(r) => esc(r.product || '-'), 'Product'],
    [(r) => cash(r.net_cents, r.currency), 'Net'], [(r) => esc(r.reason), 'Reason']], d.untraced, 'Every sale in this range is traced.')}
<h2>Organic vs paid</h2>${table([[(r) => esc(r.label || KIND[r.kind] || r.kind), 'Source'], ...base], d.split, 'No sales in this range.')}
<h2>Per video</h2>${table([[(r) => esc(r.video_id), 'Video'], [(r) => esc(r.platform || r.source || '-'), 'Platform'], ...base], d.videos, 'No sales credited to a video.')}
<h2>Per ad</h2>${table([[(r) => esc(r.name || r.ad_id), 'Ad'], [(r) => esc(r.platform || '-'), 'Platform'], ...base,
    [(r) => cash(r.spend_cents, r.currency), 'Spend'], [(r) => (r.roas == null ? '-' : roas(r.roas)), 'ROAS']], d.ads, 'No sales or spend on an ad.')}`;
}

const VIEW = '/views/day-one';
export async function render(main, api) {
  let q = {};
  const qs = () => new URLSearchParams(Object.entries(q).filter(([, v]) => v)).toString();
  const show = (d) => {
    main.innerHTML = dashboardHtml(d);
    const f = main.querySelector('#dv-form');
    f.addEventListener('submit', (e) => { e.preventDefault(); q = Object.fromEntries(new FormData(f)); load(`${VIEW}/data?${qs()}`); });
    main.querySelector('#dv-refresh').addEventListener('click', () => { q = Object.fromEntries(new FormData(f)); load(`${VIEW}/refresh?${qs()}`, 'POST'); });
  };
  const load = async (path, method = 'GET') => {
    try { show(await api(path, { method })); } catch (err) { main.innerHTML = `<h1>Dashboard</h1><p class="tt-later">${esc(err.message)}</p>`; }
  };
  await load(`${VIEW}/data`);
}
