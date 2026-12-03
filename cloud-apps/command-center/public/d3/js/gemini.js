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

// A reset time already past means the % is from before that reset (stale snapshot): say so instead of showing the old number.
function limitCell(win, withDate, now) {
  if (!win || typeof win !== 'object') return '<span class="mut">—</span>';
  const resetAt = Date.parse(win.resetsAt);
  if (Number.isFinite(resetAt) && resetAt <= now) return '<span class="pill warn gmpast">Reset, refresh pending</span>';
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

// At limit: a 5h or weekly window at 100% whose reset is still ahead (a past reset means the % is stale).
function atLimit(win, now) {
  if (!win || typeof win !== 'object' || !num(win.usedPct) || win.usedPct < 100) return false;
  const resetAt = Date.parse(win.resetsAt);
  return !(Number.isFinite(resetAt) && resetAt <= now);
}

function accountRow(a, updatedLabel, now) {
  const email = a.email || a.id || '—';
  const sub = a.email && a.id && !String(a.email).startsWith(String(a.id)) ? `<span class="mut">${esc(a.id)}</span>` : '';
  const err = a.error ? `<span class="gmerr">${esc(a.error)}</span>` : '';
  // The active account at 100% on either limit (Jon, 2026-12-03: weekly 100% with 5h blank looked fine) goes red.
  const down = a.active === true && (atLimit(a.fiveHour, now) || atLimit(a.weekly, now));
  const active = down ? '<span class="pill bad gmact gmdown">Active · limit hit</span>'
    : a.active === true ? '<span class="pill ok gmact">Active</span>' : '<span class="mut">—</span>';
  const src = String(a.source || '').trim().toLowerCase();
  const srcHtml = src === 'fallback'
    ? '<span class="pill gmfb">fallback</span>'
    : updatedLabel
      ? `<span class="mut">${esc(updatedLabel)}</span>`
      : src ? `<span class="mut">${esc(a.source)}</span>` : '<span class="mut">—</span>';
  return `<tr${down ? ' class="is-active gmdown"' : a.active === true ? ' class="is-active"' : ''}>
<td><div class="stack"><b class="ell" title="${esc(email)}">${esc(email)}</b>${sub}${err}</div></td>
<td>${statusPill(a.status)}</td>
<td>${active}</td>
<td>${limitCell(a.fiveHour, false, now)}</td>
<td>${limitCell(a.weekly, true, now)}</td>
<td>${srcHtml}</td>
</tr>`;
}

// The Refresh button (POST /dashboard/api/actions kind gemini.refresh -> GPU1 claimer runs gemini_usage.py). refresh.state:
// '' idle, 'busy' waiting for a newer feed, 'done' a newer feed arrived, 'fail' the request or the wait failed (refresh.msg says why).
function refreshButton(refresh, lead = '') {
  const busy = refresh.state === 'busy';
  const btn = `<button type="button" class="btn gmrefresh" data-gmrefresh${busy ? ' disabled aria-busy="true"' : ''}>${busy ? '<span class="gmspin" aria-hidden="true"></span>Refreshing…' : 'Refresh'}</button>`;
  const say = refresh.state === 'done' ? '<span class="gmsay ok">Updated</span>'
    : refresh.state === 'fail' ? `<span class="gmsay bad">${esc(refresh.msg || 'Refresh failed')}</span>` : '';
  return `<div class="gmhd">${lead}${say}${btn}</div>`;
}

export function renderGemini(d2resp, resp, opts = {}) {
  const now = num(opts.now) ? opts.now : Date.now();
  const refresh = opts.refresh || {};
  const title = 'Gemini account usage';
  if (resp === undefined) {
    return `${headerOnly(d2resp, 'Gemini', title)}<section class="card"><p class="mut">Loading</p></section>`;
  }
  if (!resp || resp.error || resp.ok === false) {
    const msg = resp?.error ? ` (${esc(resp.error)})` : '';
    return `${headerOnly(d2resp, 'Gemini', title, refreshButton(refresh))}<section class="card"><p class="mut">Could not load Gemini usage${msg}.</p></section>`;
  }
  const feed = resp.feed;
  if (!feed || !feed.data) {
    return `${headerOnly(d2resp, 'Gemini', title, refreshButton(refresh))}<section class="card"><p class="mut">No Gemini usage feed posted yet.</p></section>`;
  }
  const data = feed.data;
  const accounts = Array.isArray(data.accounts) ? data.accounts : [];
  const updatedIso = data.updatedAt || feed.createdAt || null;
  const updatedLabel = fmtTime(updatedIso, true);
  const countLabel = `${accounts.length} account${accounts.length === 1 ? '' : 's'}`;
  const sub = updatedLabel ? `${countLabel} · Data from ${updatedLabel}` : `${countLabel} · Data time unknown`;
  const pill = refreshButton(refresh, `<span class="pill sp">${esc(countLabel)}</span>`);
  const head = headerOnly(d2resp, 'Gemini', sub, pill);

  if (!accounts.length) {
    return `${head}<section class="card"><p class="mut">No Gemini accounts in the latest feed.</p></section>`;
  }

  return `${head}
<section class="card gmcard">
<div class="gmtblwrap">
<table class="gmtbl">
<thead><tr><th>Account</th><th>Status</th><th>Active</th><th>5h</th><th>Weekly</th><th>Updated</th></tr></thead>
<tbody>${accounts.map((a) => accountRow(a, updatedLabel, now)).join('\n')}</tbody>
</table>
</div>
</section>`;
}

// The feed's own time, to tell a fresh post from the one already shown (createdAt moves on every PUT).
export function feedStamp(resp) {
  const f = resp && resp.feed;
  return f ? String(f.createdAt || f.data?.updatedAt || '') : '';
}
