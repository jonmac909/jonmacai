// Callix Payments page (part pay): log a payment by hand (ING-PAY-MANUAL, F48 "any payments logged by hand"), the
// payment list with one total per currency (never summed across currencies, TST-17), and the Commas products with no
// business tag for the team to map (14.3). render(main, api): api(path, init) -> parsed JSON (app.js passes its own;
// the fallback below sends X-CC: 1 on writes like the rest of the shell). Text only through textContent.
import { money } from './format.js';

const BUSINESSES = ['', 'macframes', 'viralview', 'hgp', 'clone', 'untagged'];
const defaultApi = async (path, init = {}) => {
  const write = init.method && init.method !== 'GET';
  const res = await fetch(`/traffic/api${path}`, { credentials: 'same-origin', ...init,
    headers: { ...(write ? { 'X-CC': '1', 'Content-Type': 'application/json' } : {}), ...(init.headers || {}) } });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
};
const el = (tag, attrs = {}, ...kids) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) (k === 'text' ? (n.textContent = v) : n.setAttribute(k, v));
  for (const c of kids) if (c != null) n.append(c);
  return n;
};
const cash = (c, cur) => `${money(c / 100)} ${cur}`;
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Vancouver' }).format(new Date());

export async function render(main, api = defaultApi) {
  main.replaceChildren(el('p', { text: 'Loading...' }));
  const form = el('form', { class: 'tt-card tt-pay-form' },
    el('h2', { text: 'Log a payment' }),
    el('label', { text: 'Date ' }, el('input', { name: 'date', type: 'date', value: today(), required: '' })),
    el('label', { text: 'Amount ' }, el('input', { name: 'amount', inputmode: 'decimal', placeholder: '500.00', required: '' })),
    el('label', { text: 'Currency ' }, el('input', { name: 'currency', value: 'USD', maxlength: '3', size: '4' })),
    el('label', { text: 'Product ' }, el('input', { name: 'product' })),
    el('label', { text: 'Buyer email ' }, el('input', { name: 'email', type: 'email' })),
    el('label', { text: 'Method ' }, el('input', { name: 'method', placeholder: 'e-transfer, wire, cash' })),
    el('label', { text: 'Business ' }, el('select', { name: 'business' }, ...BUSINESSES.map((b) => el('option', { value: b, text: b || '-' })))),
    el('button', { type: 'submit', text: 'Save' }),
    el('p', { class: 'tt-pay-msg', role: 'status' }));
  const totals = el('div', { class: 'tt-pay-totals' });
  const list = el('table', { class: 'tt-table' });
  const untagged = el('div', { class: 'tt-card' });

  async function load() {
    const [p, u] = await Promise.all([api('/payments?limit=100'), api('/payments/untagged')]);
    totals.replaceChildren(...(p.totals.length ? p.totals.map((t) => el('div', { class: 'tt-stat' },
      el('b', { text: cash(t.net_cents, t.currency) }), el('span', { text: ` net · ${t.sales} sales · refunds ${cash(t.refund_cents, t.currency)}` })))
      : [el('p', { text: 'No payments yet.' })]));
    list.replaceChildren(el('tr', {}, ...['Date', 'Source', 'Kind', 'Product', 'Business', 'Amount', 'Method'].map((h) => el('th', { text: h }))),
      ...p.payments.map((r) => el('tr', {}, ...[r.day_local, r.source, r.kind, r.product || '', r.business || '', cash(r.gross_cents, r.currency), r.method || '']
        .map((v) => el('td', { text: String(v) })))));
    untagged.replaceChildren(el('h2', { text: 'Commas products with no business' }),
      ...(u.untagged.length ? u.untagged.map((x) => el('p', { text: `${x.product || x.product_id} (${x.product_id || 'no id'}): ${x.payments} payments, ${cash(x.gross_cents, x.currency)}` }))
        : [el('p', { text: 'All Commas products are tagged.' })]));
  }
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = new FormData(form);
    const msg = form.querySelector('.tt-pay-msg');
    const body = { client_id: crypto.randomUUID(), ...Object.fromEntries([...f.entries()].filter(([, v]) => v !== '')) };
    try {
      await api('/payments', { method: 'POST', body: JSON.stringify(body) });
      msg.textContent = 'Saved.';
      form.amount.value = '';
      await load();
    } catch (err) { msg.textContent = err.message; }
  });
  try { await load(); } catch (err) { main.replaceChildren(el('p', { text: `Could not load payments: ${err.message}` })); return; }
  main.replaceChildren(el('h1', { text: 'Payments' }), totals, form, el('h2', { text: 'Recent payments' }), list, untagged);
}
