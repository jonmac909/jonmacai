// Dashboard 3 Gemini page (card t_0ee83229d3e644dd): renders the gemini_usage feed
// (GET /dashboard/api/v1/feeds/gemini_usage) with per-account 5h and weekly limits in America/Vancouver.
import { esc } from './util.js';
import { headerOnly } from './goals.js';

const TZ = 'America/Vancouver';
const num = (v) => typeof v === 'number' && Number.isFinite(v);

function fmtTime(iso, withDate = false) {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  return new Intl.DateTimeFormat('en-US', {
    timeZone: TZ,
    ...(withDate ? { month: 'short', day: 'numeric' } : {}),
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(t));
}

function statusPill(status) {
  const raw = String(status || 'unknown').trim();
  const s = raw.toLowerCase();
  const cls = s === 'ok' || s === 'ready' || s === 'active' ? 'ok'
    : s === 'error' || s === 'failed' || s === 'expired' ? 'bad'
      : s === 'limited' || s === 'rate_limited' || s === 'warn' || s === 'quota' ? 'warn' : '';
  return `<span class="pill${cls ? ` ${cls}` : ''}">${esc(raw)}</span>`;
}

function barTone(pct) {
  if (pct >= 90) return ' bad';
  if (pct >= 75) return ' warn';
  return '';
}

function limitCell(win, withDate) {
  if (!win || typeof win !== 'object') return '<span class="mut">—</span>';
  const reset = fmtTime(win.resetsAt, withDate);
  if (!num(win.usedPct)) {
    return reset ? `<span class="mut">Reset ${esc(reset)}</span>` : '<span class="mut">—</span>';
  }
  const used = Math.round(win.usedPct);
  const fill = Math.min(100, Math.max(0, used));
  return `<div class="gmcell">
<div class="gmtop"><b>${used}%</b>${reset ? `<span class="mut">Reset ${esc(reset)}</span>` : ''}</div>
<span class="bar gmbar"><i class="${barTone(used).trim()}" style="width: ${fill}%"></i></span>
</div>`;
}

function accountRow(a, updatedLabel) {
  const email = a.email || a.id || '—';
  const sub = a.email && a.id && !String(a.email).startsWith(String(a.id)) ? `<span class="mut">${esc(a.id)}</span>` : '';
  const err = a.error ? `<span class="gmerr">${esc(a.error)}</span>` : '';
  const active = a.active === true ? '<span class="pill ok gmact">Active</span>' : '<span class="mut">—</span>';
  const src = String(a.source || '').trim().toLowerCase();
  const srcHtml = src === 'fallback'
    ? '<span class="pill gmfb">fallback</span>'
    : updatedLabel
      ? `<span class="mut">${esc(updatedLabel)}</span>`
      : src ? `<span class="mut">${esc(a.source)}</span>` : '<span class="mut">—</span>';
  return `<tr${a.active === true ? ' class="is-active"' : ''}>
<td><div class="stack"><b class="ell" title="${esc(email)}">${esc(email)}</b>${sub}${err}</div></td>
<td>${statusPill(a.status)}</td>
<td>${active}</td>
<td>${limitCell(a.fiveHour, false)}</td>
<td>${limitCell(a.weekly, true)}</td>
<td>${srcHtml}</td>
</tr>`;
}

export function renderGemini(d2resp, resp) {
  if (resp === undefined) {
    return `${headerOnly(d2resp, 'Gemini', 'Gemini account usage')}<section class="card"><p class="mut">Loading</p></section>`;
  }
  if (!resp || resp.error || resp.ok === false) {
    const msg = resp?.error ? ` (${esc(resp.error)})` : '';
    return `${headerOnly(d2resp, 'Gemini', 'Gemini account usage')}<section class="card"><p class="mut">Could not load Gemini usage${msg}.</p></section>`;
  }
  const feed = resp.feed;
  if (!feed || !feed.data) {
    return `${headerOnly(d2resp, 'Gemini', 'Gemini account usage')}<section class="card"><p class="mut">No Gemini usage feed posted yet.</p></section>`;
  }
  const data = feed.data;
  const accounts = Array.isArray(data.accounts) ? data.accounts : [];
  const updatedIso = data.updatedAt || feed.createdAt || null;
  const updatedLabel = fmtTime(updatedIso, true);
  const countLabel = `${accounts.length} account${accounts.length === 1 ? '' : 's'}`;
  const sub = updatedLabel ? `${countLabel} · Last updated ${updatedLabel} PT` : countLabel;
  const pill = `<span class="pill sp">${esc(countLabel)}</span>`;
  const head = headerOnly(d2resp, 'Gemini', sub, pill);

  if (!accounts.length) {
    return `${head}<section class="card"><p class="mut">No Gemini accounts in the latest feed.</p></section>`;
  }

  return `${head}
<section class="card gmcard">
<div class="gmtblwrap">
<table class="gmtbl">
<thead><tr><th>Account</th><th>Status</th><th>Active</th><th>5h</th><th>Weekly</th><th>Updated</th></tr></thead>
<tbody>${accounts.map((a) => accountRow(a, updatedLabel)).join('\n')}</tbody>
</table>
</div>
</section>`;
}
