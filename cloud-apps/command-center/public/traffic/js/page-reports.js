// Callix Reports (P1a): templates 9 Total sales and 12 Lead journeys from GET /report-templates, run through
// POST /reports/run; sales pages by 100 (Next page). Pure renderers are shared with the tests.
import { esc } from './shell.js';
import { money } from './format.js';

const cash = (cents, cur) => (cents == null ? '-' : `${money((Number(cents) || 0) / 100)} ${esc(cur || '')}`.trim());
const tbl = (head, rows) => `<table class="tt-table"><thead><tr>${head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${
  rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`;

export const templatesHtml = (list) => `<h1>Reports</h1><div class="tt-kpis">${list.map((t) => `<div class="tt-kpi">
<div class="tt-kpi-l">${esc(t.n)}. ${esc(t.name)}</div><div class="tt-kpi-s">${esc(t.grouping)}</div>
<button class="tt-btn" data-run="${esc(t.type)}"${t.built ? '' : ' disabled'}>Run</button></div>`).join('')}</div><div id="rp-out"></div>`;

export function resultHtml(r) {
  const totals = (r.totals || []);
  if (r.type === 'sales') {
    const rows = r.rows.map((x) => [esc(x.day_local), esc(x.buyer || x.email || '-'), esc(x.product || '-'), cash(x.amount_cents, x.currency), esc(x.source)]);
    for (const t of totals) rows.push(['<b>Total</b>', '', `${esc(t.sales)} sales`, cash(t.amount_cents, t.currency), '']);
    for (const u of r.unassigned_refunds || []) rows.push([esc(u.label), '', `${esc(u.n)} refunds`, cash(u.net_cents, u.currency), '']);
    return `<h2>Total sales</h2>${tbl(['Date', 'Buyer', 'Product', 'Amount paid', 'Source'], rows)}${
      r.more ? `<button class="tt-btn" id="rp-next" data-page="${r.page + 1}">Next page</button>` : ''}`;
  }
  const row = (x) => [esc(x.path), esc(x.buyers), esc(x.sales), cash(x.net_cents, x.currency), cash(x.rev_per_customer_cents, x.currency),
    esc(x.clicks_per_buyer ?? '-'), esc(x.days_to_buy ?? '-')];
  return `<h2>Lead journeys</h2>${tbl(['Path', 'Buyers', 'Sales', 'Net revenue', 'Revenue per customer', 'Clicks per buyer', 'Days to buy'],
    [...r.rows, ...totals].map(row))}`;
}

export async function render(main, api) {
  try {
    const { templates } = await api('/report-templates');
    main.innerHTML = templatesHtml(templates);
  } catch (err) { main.innerHTML = `<h1>Reports</h1><p class="tt-later">${esc(err.message)}</p>`; return; }
  const out = main.querySelector('#rp-out');
  const run = async (spec) => {
    out.textContent = 'Loading...';
    try {
      out.innerHTML = resultHtml(await api('/reports/run', { method: 'POST', body: { spec } }));
      out.querySelector('#rp-next')?.addEventListener('click', (e) => run({ ...spec, page: Number(e.target.dataset.page) }));
    } catch (err) { out.innerHTML = `<p class="tt-later">${esc(err.message)}</p>`; }
  };
  main.addEventListener('click', (e) => { const b = e.target.closest('[data-run]'); if (b) run({ type: b.dataset.run }); });
}
