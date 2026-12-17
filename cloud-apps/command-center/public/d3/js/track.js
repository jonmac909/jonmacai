// Dashboard 3 Track page v2 (spec t_b186ff189c6741d1, "Page layout"): every platform's pieces, their tracking links and
// sales. Routes: #track (home), #track/<platform> (yt, ig, tt, li, fb, x, th or any code in the data), #track/piece/<id>,
// #track/insights, #track/competitors, #track/links and #track/leads (the Skool link tracker, jonmac.ai/track). Plain ES module: the shell (app.js) loads the data with trackLoad and draws
// renderTrack; clicks, changes, typing and forms go through trackClick, trackChange, trackInput and trackSubmit.

import { esc } from './util.js';

// ---- the API (one block, so the paths are easy to remap). Reads use the session cookie; writes add X-CC (app.js send). ----
export const API_BASE = '/dashboard/api';
export const API = {
  home: '/track2/home', // GET ?range= (src/trackv2_api.js)
  platform: (code) => `/track2/platforms/${encodeURIComponent(code)}`, // GET ?range=&tag=&format= (sorting is client-side)
  piece: (id) => `/track2/pieces/${encodeURIComponent(id)}`, // GET ?range=
  pieceTags: (id) => `/track2/pieces/${encodeURIComponent(id)}/tags`, // PATCH { tags }
  competitors: '/track2/competitors', // GET; POST { name, platform, channel_url }
  competitor: (id) => `/track2/competitors/${encodeURIComponent(id)}`, // DELETE
  outliers: '/track2/outliers', // GET
  insights: '/track2/insights', // GET
  collectors: '/track2/collectors', // GET
  audit: '/track2/audit', // GET ?range= : stored clicks, removed by reason, kept
  mrr: '/track2/mrr', // GET Skool and Viral View MRR (src/mrr.js)
  recentSales: '/track2/sales/recent', // GET ?range=&limit= : newest sales, matched or not
  landing: '/track2/landing', // GET ?range= : clicks, leads and sales per landing page type (src/tracklanding.js)
  macframes: '/track2/macframes', // GET ?range=&source=&bots=1&team=1 : macframes.io visits, sources, funnel (src/mftrack.js)
  macframesReplies: '/track2/macframes/replies', // GET ?range= : the application popup's Form replies (src/mf_replies.js)
  macframesRepliesCsv: '/track2/macframes/replies.csv', // GET ?range=&status=&variant=&test=1 : the same rows as CSV
  filters: '/track2/filters', // GET the Platform and Channel/account filter lists
};
// The Skool link tracker (jonmac.ai/track, src/skool.js): the same reads /track draws from, so every count matches it.
// Absolute paths (no API_BASE). Only the email-step toggle writes here; add a link, reset and the sequence stay on /track.
export const SKOOL = {
  data: '/track/api/data', // GET trackerData + group per row, groups, seq
  leads: '/track/api/leads', // GET leadsData
  capture: '/track/api/capture', // POST { slug, capture }
  page: '/track', leadsPage: '/track/leads', leadsCsv: '/track/leads.csv', emails: '/track/emails',
};
export const SHORT_HOST = 'jonmac.ai';

export const PLATFORMS = [['yt', 'YouTube'], ['ig', 'Instagram'], ['tt', 'TikTok'], ['li', 'LinkedIn'], ['fb', 'Facebook'], ['x', 'X'], ['th', 'Threads']];
const LABEL = Object.fromEntries(PLATFORMS);
const ALIAS = { youtube: 'yt', instagram: 'ig', tiktok: 'tt', linkedin: 'li', facebook: 'fb', twitter: 'x', threads: 'th' };
export const SEED = ['Jay', 'Nick', 'Duncan', 'Jack', 'Chase', 'Joseph', 'Zane', 'Robo'];
export const RANGES = [['today', 'Today'], ['yesterday', 'Yesterday'], ['this_month', 'This month'], ['last_month', 'Last month'], ['7d', '7 days'], ['30d', '30 days'], ['90d', '90 days'], ['all', 'All time'], ['custom', 'Custom']];
export const TAG_KEYS = ['topic', 'hook', 'format', 'length', 'cta'];
const TAG_LABEL = { topic: 'Topic', hook: 'Hook', format: 'Format', length: 'Length', cta: 'CTA' };
const FORMATS = ['long', 'short', 'carousel', 'post'];
const POSTED = [['', 'Any date'], ['7', 'Last 7 days'], ['30', 'Last 30 days'], ['90', 'Last 90 days']];

export const platformLabel = (code) => LABEL[code] || (code ? code.toUpperCase() : '');
export const codeOf = (p) => {
  const s = String(p || '').trim().toLowerCase();
  if (ALIAS[s]) return ALIAS[s];
  return /^[a-z]{1,8}$/.test(s) ? s : '';
};

// ---- route ----
// Filters (t_2fc16a7e94424c35) live in the hash query, so a refresh or a shared link keeps them: #track/landing?plat=yt&acct=yt:jon-mac.
// acct = <platform>:<account> and sets plat to its platform.
const ACCT_RE = /^[a-z]{1,8}:[a-z0-9._-]{1,80}$/; // same account pattern as the API (src/trackv2_api.js ACCOUNT_RE)
export function trackFilters(hash) {
  const q = String(hash || '').split('?')[1] || '';
  const sp = new URLSearchParams(q);
  let plat = codeOf(sp.get('plat') || '');
  const a = String(sp.get('acct') || '').trim().toLowerCase();
  const acct = ACCT_RE.test(a) ? a : '';
  if (acct) plat = acct.split(':')[0];
  return { plat, acct, ...hashRangeOf(sp) };
}
// The date range rides in the same query (card t_2fc16a7e94424c35, 12-13): range=<pill key>, and from/to for custom.
// A missing or bad range is left out, so old links keep working and open on the page's own range (7 days by default).
const RANGE_KEYS = new Set(RANGES.map(([k]) => k));
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
function hashRangeOf(sp) {
  const range = String(sp.get('range') || '').trim().toLowerCase();
  if (!RANGE_KEYS.has(range)) return { range: '', from: '', to: '' };
  if (range !== 'custom') return { range, from: '', to: '' };
  const from = sp.get('from') || '', to = sp.get('to') || '';
  return DATE_RE.test(from) && DATE_RE.test(to) ? { range, from, to } : { range: '', from: '', to: '' };
}
// The range part of the state, for links: tabs, tiles, piece rows and crumbs carry it like plat/acct. 7 days, the default,
// stays out of the link (filterQs), so default links look as before.
export const rangeOf = (tk = {}) => (tk.range === 'custom' ? (DATE_RE.test(tk.from || '') && DATE_RE.test(tk.to || '') ? { range: 'custom', from: tk.from, to: tk.to } : {}) : RANGE_KEYS.has(tk.range) ? { range: tk.range } : {});
// A range in the hash wins over the remembered one (a refresh or a shared link opens on it); none = keep the page's range
// (a fresh page with none opens on 7 days, as before).
// Applied once per new hash range, so a redraw after picking Custom (hash not changed yet) does not undo the pick.
export function hashRange(tk, route) {
  if (!tk) return tk;
  const seen = route?.range ? [route.range, route.from, route.to].join('|') : '';
  if (seen === (tk.hashRange || '')) return tk;
  tk.hashRange = seen;
  if (!seen) return tk; // a link with no range (nav, Short links, old links) keeps the page's range, as before
  tk.range = route.range;
  if (route.range === 'custom') { tk.from = route.from; tk.to = route.to; }
  return tk;
}
export const filterQs = (f = {}) => {
  const rg = f.range === 'custom' ? (f.from && f.to ? `range=custom&from=${f.from}&to=${f.to}` : '') : f.range && f.range !== '7d' ? `range=${encodeURIComponent(f.range)}` : '';
  const q = [f.plat && !f.acct ? `plat=${encodeURIComponent(f.plat)}` : '', f.acct ? `acct=${encodeURIComponent(f.acct)}` : '', rg].filter(Boolean).join('&');
  return q ? `?${q}` : '';
};
export function trackRoute(hash) {
  const [path] = String(hash || '').split('?');
  const f = Object.fromEntries(Object.entries(trackFilters(hash)).filter(([, v]) => v)); // only the filters that are set
  const parts = path.replace(/^#\/?/, '').split('/').map((p) => { try { return decodeURIComponent(p); } catch { return ''; } });
  if (String(parts[0] || '').toLowerCase() !== 'track') return { view: 'home', ...f };
  const a = String(parts[1] || '').toLowerCase();
  if (!a) return { view: 'home', ...f };
  if (a === 'insights' || a === 'competitors' || a === 'links' || a === 'leads' || a === 'macframes' || a === 'landing') return { view: a, ...f };
  if (a === 'piece') return /^[\w-]{1,64}$/.test(parts[2] || '') ? { view: 'piece', id: parts[2], ...f } : { view: 'home', ...f };
  const code = codeOf(a);
  if (code && f.acct && f.acct.split(':')[0] !== code) { delete f.acct; delete f.plat; } // an account of another platform never shows over this page's numbers
  return code ? { view: 'platform', id: code, ...f } : { view: 'home', ...f };
}
// Where the filters apply: every tab (Overview, Landing pages, Short links, Leads, Insights, Competitors, macframes.io;
// QC 12-13) and a platform page (account only, its own platform). Not the piece page (one piece).
export const FILTER_VIEWS = ['home', 'landing', 'platform', 'links', 'leads', 'insights', 'competitors', 'macframes'];
export const filtersOn = (route) => !!(route?.plat || route?.acct);
export function scopeQuery(route) {
  if (!filtersOn(route)) return '';
  if (route.view === 'platform') return route.acct && route.acct.split(':')[0] === route.id ? `&account=${encodeURIComponent(route.acct)}` : '';
  return route.acct ? `&account=${encodeURIComponent(route.acct)}` : `&platform=${encodeURIComponent(route.plat)}`;
}

// ---- UI state (kept in S.ui.tk so a redraw keeps it) ----
export const tkState = (ui) => (ui.tk ||= { range: '7d', from: '', to: '', sort: '', dir: 'desc', ftag: '', fformat: '', fposted: '', comp: { name: '', platform: 'yt', channel_url: '' }, tags: null, msg: '' });

export function rangeQuery(tk) {
  if (tk.range === 'custom' && /^\d{4}-\d{2}-\d{2}$/.test(tk.from) && /^\d{4}-\d{2}-\d{2}$/.test(tk.to)) return `range=custom&from=${tk.from}&to=${tk.to}`;
  return `range=${tk.range === 'custom' ? '7d' : encodeURIComponent(tk.range || '7d')}`;
}

// macframes.io section (#track/macframes, src/mftrack.js): the page's date pills and range= (QC 12-13: one date control),
// plus its own source and bots/team filters.
// fr*: the Form replies filters (status, variant, test rows), page-side only.
export const mfState = (tk) => (tk.mf ||= { source: '', bots: false, team: false, frstatus: '', frvariant: '', frtest: false });
export const mfRangeQuery = (tk) => rangeQuery(tk);
export function mfQuery(tk) {
  const m = mfState(tk);
  return [mfRangeQuery(tk), m.source ? `source=${encodeURIComponent(m.source)}` : '', m.bots ? 'bots=1' : '', m.team ? 'team=1' : ''].filter(Boolean).join('&');
}

// What one load reads: the key changes when the view, the range or a server-side filter changes.
export function trackPaths(route, tk) {
  const q = rangeQuery(tk);
  const sq = scopeQuery(route);
  if (route.view === 'platform') {
    const f = [q + sq, tk.ftag ? `tag=${encodeURIComponent(tk.ftag)}` : '', tk.fformat ? `format=${encodeURIComponent(tk.fformat)}` : ''].filter(Boolean).join('&');
    return { main: `${API.platform(route.id)}?${f}` };
  }
  if (route.view === 'piece') return { main: `${API.piece(route.id)}?${q}`, skool: SKOOL.data };
  if (route.view === 'landing') return { main: `${API.landing}?${q}${sq}` };
  const qs = sq ? `?${sq.slice(1)}` : ''; // the filters alone (these reads take no Track range)
  if (route.view === 'macframes') return { main: `${API.macframes}?${mfQuery(tk)}${sq}`, replies: `${API.macframesReplies}?${mfRangeQuery(tk)}${sq}` };
  if (route.view === 'links') return { main: `${SKOOL.data}${qs}` };
  if (route.view === 'leads') return { main: `${SKOOL.leads}${qs}` };
  if (route.view === 'insights') return { main: `${API.insights}${qs}`, outliers: `${API.outliers}${qs}`, collectors: `${API.collectors}${qs}` };
  if (route.view === 'competitors') return { main: `${API.competitors}${qs}`, outliers: `${API.outliers}${qs}` };
  if (sq) return { main: `${API.home}?${q}${sq}`, skool: SKOOL.data, recent: `${API.recentSales}?${q}${sq}` }; // MRR and the click audit have no platform or account split
  return { main: `${API.home}?${q}`, skool: SKOOL.data, audit: `${API.audit}?${q}`, mrr: API.mrr, recent: `${API.recentSales}?${q}` };
}
export const trackKey = (route, tk) => JSON.stringify(trackPaths(route, tk));

// Reads every path of the view at once. Answers: { key, main, outliers?, collectors? }, { failed } on a failed main read,
// { signedOut } when the session ended. A failed side read (outliers, collectors) reads as { failed: true } in its slot.
export async function trackLoad(route, tk, getJson) {
  const paths = { ...trackPaths(route, tk), ...(tk.filterLists ? {} : { filters: API.filters }) }; // + the filter lists, read once (kept in tk)
  const out = { key: trackKey(route, tk) };
  await Promise.all(Object.entries(paths).map(async ([slot, path]) => {
    try {
      const r = await getJson(path.startsWith('/track/') ? path : `${API_BASE}${path}`);
      if (r.signedOut) out.signedOut = true;
      else out[slot] = r.body && r.body.ok !== false ? r.body : { failed: true, error: r.body?.error || '' };
    } catch (err) {
      out[slot] = { failed: true, error: err.message };
    }
  }));
  if (out.filters && !out.filters.failed) tk.filterLists = out.filters;
  if (out.main?.failed) out.failed = true;
  return out;
}

// ---- numbers ----
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const n0 = (v) => (isNum(v) ? v : Number(v) || 0);
export const int = (v) => new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(n0(v));
export const money = (v) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: n0(v) % 1 ? 2 : 0, maximumFractionDigits: 2 }).format(n0(v));
export const pct = (v) => (isNum(v) ? `${Math.round(v * 10) / 10}%` : 'n/a');
// YouTube Studio columns (t_084b33d2b8324c0c): a number when Track has one, else an empty cell, never 0 or n/a.
export const ytVal = (v, fmt) => (isNum(v) ? fmt(v) : '');
const ytCells = (p) => [ytVal(p.impressions, int), ytVal(p.ctr, pct), ytVal(p.avd, dur), ytVal(p.avp, pct)].map((v) => `<td class="r">${v}</td>`).join('');
export const dur = (s) =>(isNum(s) && s >= 0 ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}` : 'n/a');
// Rev / 1K views: n/a when views are missing, partial (tracking began inside the range) or under 100 (too few to mean anything).
const MIN_RPM_VIEWS = 100;
const rpmVal = (rev, views, partial) => (!partial && isNum(views) && views >= MIN_RPM_VIEWS ? n0(rev) / views : null);
export const rpm = (rev, views, partial = false) => { const v = rpmVal(rev, views, partial); return v == null ? 'n/a' : money(Math.round(v * 100000) / 100); };
// Views cell: n/a with no view data; a partial count gets a * and says when tracking began.
export const viewsCell = (p, star = true) => (p.views == null ? 'n/a' : p.views_partial ? `<span title="Partial: views tracked from ${esc(day(`${p.views_since}T12:00:00Z`))}">${int(p.views)}${star ? '*' : ''}</span>` : int(p.views));
const day = (iso) => {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  return new Intl.DateTimeFormat('en-US', { timeZone: 'America/Vancouver', month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(t));
};
const safeUrl = (u) => (/^https?:\/\//i.test(String(u || '')) ? String(u) : '');

// Tags arrive as the stored object { topic, hook, format, length, cta } (or a plain list): shown as value pills.
export function tagsOf(tags) {
  if (Array.isArray(tags)) return tags.filter((t) => t != null && String(t).trim()).map((t) => ({ key: '', value: String(t) }));
  if (tags && typeof tags === 'object') return TAG_KEYS.concat(Object.keys(tags).filter((k) => !TAG_KEYS.includes(k))).filter((k) => tags[k] != null && String(tags[k]).trim()).map((k) => ({ key: k, value: String(tags[k]) }));
  return [];
}
const tagToken = (t) => (t.key ? `${t.key}:${t.value}` : t.value);
const tagPills = (tags) => tagsOf(tags).map((t) => `<span class="pill tktag" title="${esc(TAG_LABEL[t.key] || 'Tag')}">${esc(t.value)}</span>`).join('');

// Rank: revenue, then link clicks, then views (spec "Ranking content"). A column sort puts its key first, in its direction;
// ties still fall back to revenue, clicks, views, highest first.
export function rankPieces(rows, sort = '', dir = 'desc') {
  const val = (p, k) => {
    if (k === 'title') return String(p.title || '').toLowerCase();
    if (k === 'posted') return Date.parse(p.posted_at) || 0;
    if (k === 'cr') return n0(p.clicks) > 0 ? n0(p.joins) / n0(p.clicks) : -1;
    if (k === 'vcr') return n0(p.views) > 0 ? n0(p.clicks) / n0(p.views) : -1;
    if (k === 'rpm') return rpmVal(p.revenue, p.views, p.views_partial);
    if (k === 'ctr' || k === 'avd' || k === 'avp' || k === 'impressions') return isNum(p[k]) ? p[k] : -1;
    return n0(p[k]);
  };
  const keys = ['revenue', 'clicks', 'views'];
  const order = sort && sort !== 'rank' ? [sort, ...keys.filter((k) => k !== sort)] : keys;
  return [...(rows || [])].sort((a, b) => {
    for (const [i, k] of order.entries()) {
      const x = val(a, k); const y = val(b, k);
      if (x === y) continue;
      if (x == null || y == null) return x == null ? 1 : -1; // Rev / 1K n/a last either way
      const up = x < y ? -1 : 1;
      return i === 0 && dir === 'asc' ? up : -up;
    }
    return 0;
  });
}

// Client-side filters (the server gets tags and format too; this keeps the view right either way).
export function filterPieces(rows, tk, now = Date.now()) {
  return (rows || []).filter((p) => {
    if (tk.ftag && !tagsOf(p.tags).some((t) => tagToken(t) === tk.ftag || t.value === tk.ftag)) return false;
    const fmt = p.format || (p.tags && !Array.isArray(p.tags) ? p.tags.format : '');
    if (tk.fformat && String(fmt || '').toLowerCase() !== tk.fformat) return false;
    if (tk.fposted) {
      const t = Date.parse(p.posted_at);
      if (!Number.isFinite(t) || now - t > Number(tk.fposted) * 86400000) return false;
    }
    return true;
  });
}

// ---- small drawings ----
const trendNums = (trend) => (Array.isArray(trend) ? trend.map((d) => (isNum(d) ? d : n0(d?.views ?? d?.value))) : []);
export function sparkline(trend) {
  const v = trendNums(trend);
  if (v.length < 2) return '<span class="mut tksparkno">No trend yet</span>';
  const max = Math.max(...v, 1); const w = 120; const h = 32;
  const pts = v.map((y, i) => `${Math.round((i / (v.length - 1)) * w)},${Math.round(h - 2 - (y / max) * (h - 4))}`).join(' ');
  return `<svg class="tkspark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-label="7 day trend" role="img"><polyline points="${pts}"></polyline></svg>`;
}
function dayChart(daily) {
  const rows = Array.isArray(daily) ? daily.filter((d) => d && d.date) : [];
  if (!rows.length) return '<p class="mut tkempty">No daily numbers yet</p>';
  const max = Math.max(...rows.map((d) => n0(d.views)), 1);
  const bars = rows.map((d) => {
    const h = Math.max(2, Math.round((n0(d.views) / max) * 100));
    const tip = `${d.date}: ${int(d.views)} views, ${int(d.clicks)} clicks${d.revenue ? `, ${money(d.revenue)}` : ''}`;
    return `<span class="tkbar" style="height:${h}%" title="${esc(tip)}"></span>`;
  }).join('');
  return `<div class="tkchart" role="img" aria-label="Views by day">${bars}</div><div class="tkaxis mut"><span>${esc(rows[0].date)}</span><span>${esc(rows[rows.length - 1].date)}</span></div>`;
}
const stat = (label, value) => `<div class="tkstat"><span class="mut">${esc(label)}</span><b>${value}</b></div>`;
// Sales = Skool joins. Sales CR C->S = sales / clicks ("n/a" when no clicks). Upsells (Commas Clone funnel) read "not connected" until the Commas collector is live; their $ is inside Revenue, not in CR.
export const crPct = (sales, clicks) => (n0(clicks) > 0 ? `${((n0(sales) / n0(clicks)) * 100).toFixed(1)}%` : 'n/a');
// Click Rate V->C in the Pieces table (t_4e68c68a24c444f7): views to clicks, one decimal; n/a with no views.
export const viewCr = (clicks, views) => crPct(clicks, views);
// Renewals are revenue with no sale; say so under the Revenue cell.
export const renewalNote = (p) => (p.renewal_revenue > 0 ? `<br><small class="mut">incl. ${money(p.renewal_revenue)} renewals</small>` : '');
export const upsellsOf = (v, wired) => (wired?.upsells ? int(v) : 'not connected');
// Upsell count and its $ (Commas Clone funnel, already inside Revenue): "3 &middot; $1,291".
export const upsellsMoney = (n, usd, wired) => (wired?.upsells ? `${int(n)} &middot; ${money(usd)}` : 'not connected');
// YouTube platform KPIs (t_6753680821b64fa7): Impressions, CTR (weighted by impressions), AVD and AVP (weighted by views)
// over the pieces that have them, mostly YouTube Studio lifetime snapshots: the note says as of which day and for how many.
export const ytKpiRow = (k = {}) => `<div class="tkstats">${stat('Impressions', ytVal(k.impressions || null, int))}${stat('CTR', ytVal(k.ctr, pct))}${stat('AVD', ytVal(k.avd, dur))}${stat('AVP', ytVal(k.avp, pct))}</div>`
  + (k.studio_pieces ? `<p class="mut tknote">YouTube Studio, since published, as of ${esc(k.studio_as_of || '')}: ${int(k.studio_pieces)} videos</p>` : '');
export const totalsRow = (t = {}, w, star = true) => `<div class="tkstats">${stat('Views', viewsCell(t, star))}${stat('Total Clicks', int(t.clicks))}${stat('Unique Clicks', int(t.unique_clicks))}${stat('Leads', int(t.leads))}${stat('Sales', int(t.joins))}${stat('Sales CR C\u2192S', crPct(t.joins, t.clicks))}${stat('Upsells', upsellsMoney(t.upsells, t.upsell_revenue, w))}${stat('Revenue', money(t.revenue))}</div>`;
const card = (title, body, extra = '') => `<section class="card tkcard">${title ? `<div class="hd"><h2>${esc(title)}</h2>${extra ? `<span class="sp">${extra}</span>` : ''}</div>` : ''}${body}</section>`;
const empty = (text = 'No data yet') => `<p class="mut tkempty">${esc(text)}</p>`;
const arr = (v) => (Array.isArray(v) ? v : []);
const textOf = (x) => (typeof x === 'string' ? x : x?.text || x?.issue || x?.summary || x?.note || x?.title || '');

// ---- header: tabs and the date range ----
// The filter row under the tabs, left-aligned: the date pills, then Platform and Channel/account (t_2fc16a7e94424c35).
// lists = GET track2/filters. On a tab with no platform or account split the filters stay set but a short note says so.
// The one line each tab shows with a filter on: what counts under All only, and what has no split there (QC 12-13).
export const TAB_NOTE = {
  links: 'Links no piece owns count under All only; a sale with no link counts under the platform Skool names.',
  leads: 'A lead counts under the link it first came from (a /free or /waitlist lead: its v= word); leads with no such link count under All only.',
  insights: 'Notes, health lines and collectors with no platform count under All only. Not split by platform or account: the daily insights doc, the Skool reconcile and the lead capture line.',
  competitors: 'Competitors are filtered by the platform they are watched on.',
  macframes: 'A visit counts under its video word\'s piece, else under the platform its source names; visits with neither count under All only.',
};
// With an account on: what the data cannot split by account (named, never shown as the account's own numbers).
export const TAB_ACCT_NOTE = {
  competitors: 'Track does not store which of our accounts a competitor is watched for, so these are every competitor on that platform.',
  insights: 'Collectors and trend notes have no account: they count under All accounts only.',
  macframes: 'Under an account only visits from its video words count.',
};
export function filterBar(route, lists) {
  const L = lists && !lists.failed ? lists : {};
  const plats = arr(L.platforms).length ? arr(L.platforms) : [...PLATFORMS, ['web', 'Web']].map(([code, name]) => ({ code, name }));
  const plat = route.view === 'platform' ? route.id : route.plat || '';
  const accts = arr(L.accounts).filter((a) => !plat || a.platform === plat);
  const pname = (c) => plats.find((p) => p.code === c)?.name || platformLabel(c);
  const opt = (v, l, on) => `<option value="${esc(v)}"${on ? ' selected' : ''}>${esc(l)}</option>`;
  const acctOpts = accts.map((a) => opt(a.value, `${plat ? '' : `${pname(a.platform)}: `}${a.platform === 'ig' || a.platform === 'tt' || a.platform === 'x' ? '@' : ''}${a.account}`, a.value === route.acct));
  if (route.acct && !accts.some((a) => a.value === route.acct)) acctOpts.push(opt(route.acct, route.acct, true));
  const sel = `<label>Platform <select data-tkplat>${opt('', 'All', !plat)}${plats.map((p) => opt(p.code, p.name, p.code === plat)).join('')}</select></label>
<label>Channel/account <select data-tkacct>${opt('', 'All', !route.acct)}${acctOpts.join('')}</select></label>`;
  const on = filtersOn(route);
  const applies = FILTER_VIEWS.includes(route.view);
  const note = !on ? '' : !applies ? '<span class="mut tkfnote">Platform and account filters do not apply on this tab: it has no platform or account split.</span>'
    : TAB_NOTE[route.view] ? `<span class="mut tkfnote">${esc(TAB_NOTE[route.view])}${route.acct && TAB_ACCT_NOTE[route.view] ? ` ${esc(TAB_ACCT_NOTE[route.view])}` : ''}</span>`
    : route.view === 'platform' && !route.acct ? '' : route.acct ? '<span class="mut tkfnote">Pieces and links with no account set count under All accounts only.</span>' : '';
  return `<div class="tkfilt">${sel}${note}</div>`;
}
function header(route, tk, lists) {
  const fq = filterQs(route);
  const tab = (href, label, on) => `<a class="btn sm${on ? ' on' : ''}" href="${href}${fq}"${on ? ' aria-current="page"' : ''}>${esc(label)}</a>`;
  const home = route.view === 'home' || route.view === 'platform' || route.view === 'piece';
  const usesRange = home || route.view === 'landing' || route.view === 'macframes'; // Landing pages and macframes.io use Overview's date range
  const ranges = RANGES.map(([k, l]) => `<button type="button" data-tkrange="${k}" aria-pressed="${tk.range === k}">${esc(l)}</button>`).join('');
  const custom = usesRange && tk.range === 'custom'
    ? `<div class="tkcustom"><label>From <input type="date" data-tkfrom value="${esc(tk.from)}"></label><label>To <input type="date" data-tkto value="${esc(tk.to)}"></label><button type="button" class="btn sm" data-tkapply>Apply</button></div>`
    : '';
  return `<div class="tkhead"><h1>Track</h1><p class="mut">Views, clicks, sales, upsells and revenue for every piece, on every platform. <a href="#track-old">Old Track page</a></p></div>
<div class="tkbarrow"><nav class="tktabs" aria-label="Track">${tab('#track', 'Overview', home)}${tab('#track/landing', 'Landing pages', route.view === 'landing')}${tab('#track/links', 'Short links', route.view === 'links')}${tab('#track/leads', 'Leads', route.view === 'leads')}${tab('#track/insights', 'Insights', route.view === 'insights')}${tab('#track/competitors', 'Competitors', route.view === 'competitors')}${tab('#track/macframes', 'macframes.io', route.view === 'macframes')}</nav></div>
<div class="tkfiltrow">${usesRange ? `<div class="seg tkrange" role="group" aria-label="Date range">${ranges}</div>` : ''}${filterBar(route, lists)}</div>${custom}`;
}

// ---- views ----
// Click audit line (t_track-click-audit): every stored click in the range, what was not counted and why, and what counts.
const AUDIT_LABEL = [['country', 'India'], ['team_ip', 'team IP'], ['team_cookie', 'team browser'], ['bot_ua', 'bots and our tools'], ['team_referrer', 'Studio and dashboard'], ['sweep', 'link checks'], ['datacenter', 'datacenter networks'], ['scanner', 'publish-time scanners'], ['flagged', 'flagged bots and scanners']];
export function auditLine(a) {
  if (!a || a.failed || a.total == null) return '';
  const parts = AUDIT_LABEL.filter(([k]) => k !== 'country' || a.removed?.[k]).map(([k, l]) => `${int(a.removed?.[k])} ${l}`).join(', ');
  return `<p class="mut tkaudit">Click audit: ${int(a.total)} clicks stored, ${int(a.removed_total)} not counted (${parts}), <b>${int(a.kept)}</b> counted as real outside visitors${a.unique_kept != null ? ` (${int(a.unique_kept)} unique: one per person per link per day)` : ''}.</p>`;
}
// Skool cash card (t_4e68c68a24c444f7): subscription payments minus Skool fees in the range, as on Skool's Cashflow page.
export function skoolCashCard(c) {
  if (!c) return '';
  if (c.ok === false) return card('Skool cash', empty(`Not available: ${c.error || 'no data'}`));
  if (c.source === 'skool') { // Skool's own Cashflow numbers (whole months)
    const opt = [['1-time', c.one_time], ['Refunds', c.refunds], ['Disputes', c.disputes]].filter(([, v]) => n0(v)).map(([l, v]) => stat(l, money(v))).join('');
    return card('Skool cash', `<div class="tkstats">${stat('Subscriptions', money(c.subs))}${opt}${stat('Affiliates', money(c.affiliates))}${stat('Fees', money(c.fees))}${stat('Net cash', money(c.net))}</div><p class="mut">From Skool's Cashflow page${c.months > 1 ? ` (${int(c.months)} months)` : ''}: annual ${money(c.annual)}, monthly ${money(c.monthly)}. Revenue above counts only sales Track ties to content.</p>`);
  }
  return card('Skool cash', `<div class="tkstats">${stat('Subscriptions', money(c.subs))}${stat('Skool fees (est.)', money(-n0(c.fees)))}${stat('Net before affiliates', money(c.net))}${stat('Payments', int(c.payments))}</div><p class="mut">${int(c.joins)} new, ${int(c.renewals)} renewals. Fees are 2.9% + 30c a payment. Estimate: affiliate payouts are not taken off. Pick a whole month (This month, Last month) for Skool's own Cashflow figures. Revenue above counts only sales Track ties to content.</p>`);
}
// MRR cards at the top of Overview: the amount, and the change against 30 days ago.
function mrrCard(title, c) {
  if (!c || c.failed || c.ok === false) return card(title, empty(c?.error ? `Not available: ${c.error}` : 'Not available'));
  const ch = n0(c.change);
  const delta = ch === 0 ? 'No change in 30 days' : `${ch > 0 ? 'Up' : 'Down'} ${money(Math.abs(ch))} vs 30 days ago (${money(c.prev)})`;
  const who = `${int(c.active)} paying${c.cancelling ? `, ${int(c.cancelling)} cancelling` : ''}`;
  return card(title, `<div class="tkstat"><b>${money(c.mrr)}</b><span class="mut">${esc(delta)}</span><span class="mut">${esc(who)}. ${esc(c.note || '')}</span></div>`);
}
// Total MRR card (t_35d45842f9864082): Skool + Viral View in cents. A missing source is named, never counted as $0.
export function mrrTotal(skool, viral) {
  const parts = [['Skool', skool], ['Viral View', viral]];
  const has = parts.filter(([, c]) => c && !c.failed && c.ok !== false && isNum(c.mrr));
  const missing = parts.filter((p) => !has.includes(p)).map(([n]) => n);
  if (!has.length) return { ok: false, error: `${missing.join(' and ')} missing`, missing };
  const cents = (k) => has.reduce((s, [, c]) => s + Math.round(n0(c[k]) * 100), 0);
  const mrr = cents('mrr'), prev = cents('prev');
  const cancelling = has.reduce((s, [, c]) => s + n0(c.cancelling), 0);
  return { ok: true, mrr: mrr / 100, prev: prev / 100, change: (mrr - prev) / 100, active: has.reduce((s, [, c]) => s + n0(c.active), 0),
    ...(cancelling ? { cancelling } : {}), missing,
    note: missing.length ? `Partial: ${missing.join(' and ')} missing, total is ${has.map(([n]) => n).join(' and ')} only` : 'Skool + Viral View' };
}
const mrrRow = (m) => (m ? `<div class="tktiles">${mrrCard('Skool MRR', m.failed ? m : m.skool)}${mrrCard('Viral View MRR', m.failed ? m : m.viral)}${mrrCard('Total MRR', m.failed ? mrrTotal() : mrrTotal(m.skool, m.viral))}</div>` : '');

// Weekly scorecard (t_4aa9d1b07c5c4708): main IG reel median (last 30 days, fixed window) and clicks per account on the
// resources links jonmac.ai/r/<code> (same range as the top row). Honest "no data" when nothing is stored.
export function scorecardCard(body) {
  const m = body?.ig_reel_median, rs = arr(body?.resources);
  if (!m && !rs.length) return '';
  const has = m && m.median != null;
  const med = `${stat('Main IG reel median', has ? int(m.median) : 'no data')}`;
  const note = m ? (has ? `Median views of ${int(m.reels)} main IG reels posted ${esc(String(m.from).slice(5))} to ${esc(String(m.to).slice(5))} (last ${int(m.days)} days).`
    : `No main IG reel views stored for the last ${int(m.days)} days. Comes from the Instagram collector; see Insights.`) : '';
  const links = rs.map((r) => stat(`${r.label} ${r.path}`, r.clicks == null ? 'not set up' : int(r.clicks))).join('');
  return card('Weekly scorecard', `<div class="tkstats">${med}</div><p class="mut">${note}</p>${rs.length ? `<div class="tkstats">${links}</div><p class="mut">Resources page clicks per account, same date range as the top row.</p>` : ''}`);
}
// Matched + Unmatched (Skool says <Joined from>) rows = the totals (GET track2/home sales_check, unmatched).
export function salesCheckCard(body) {
  const c = body?.sales_check;
  if (!c) return '';
  const row = (label, x) => `<tr><td>${esc(label)}</td><td class="r">${int(x.sales)}</td><td class="r">${money(x.revenue)}</td></tr>`;
  const rows = [row('Matched to a piece', c.matched), ...arr(body.unmatched).map((b) => row(b.label, b)), `<tr><td><b>Total</b></td><td class="r"><b>${int(c.total.sales)}</b></td><td class="r"><b>${money(c.total.revenue)}</b></td></tr>`].join('');
  return card('Sales by source', `<div class="tkwrap"><table class="tktable"><thead><tr><th>Where</th><th class="r">Sales</th><th class="r">Revenue</th></tr></thead><tbody>${rows}</tbody></table></div>`,
    c.equal ? '<span class="mut">Adds up</span>' : '<span class="pill bad">Does not add up</span>');
}
// Newest sales, matched or not (GET track2/sales/recent). Times are Kelowna (America/Vancouver).
const KIND_LABEL = { join: 'Join', renewal: 'Renewal', upsell: 'Upsell', cancel: 'Cancel' };
export function recentSalesCard(d) {
  if (!d || d.failed) return '';
  const rows = arr(d.sales).map((s) => `<tr><td class="nowrap">${esc(s.time || '')}</td><td>${esc(KIND_LABEL[s.kind] || s.kind || '')}</td><td class="r">${s.amount == null ? '' : money(s.amount)}</td><td>${esc([s.source, s.joined_from].filter(Boolean).join(': '))}</td><td>${esc(s.piece?.title || s.unmatched || '')}</td><td>${esc(CONF_LABEL[s.confidence] || s.confidence || '')}${s.match && s.match !== 'no source' ? `<div class="mut" style="font-size: 12px">${esc(s.match)}</div>` : ''}</td></tr>`).join('');
  return card('Recent sales', rows ? `<div class="tkwrap"><table class="tktable"><thead><tr><th>Time (Kelowna)</th><th>Kind</th><th class="r">Amount</th><th>Source</th><th>Piece</th><th>Match</th></tr></thead><tbody>${rows}</tbody></table></div>` : empty('No sales in this range'));
}
// Filters on: what has no platform or account split (MRR, the scorecard, Skool cash) is named, not shown with business totals.
export function scopeNote(scope, route = {}) {
  const what = route.acct ? `the ${route.acct.replace(':', ' account ')}` : `${platformLabel(route.plat)}`;
  return card('Filtered', `<p class="mut">Numbers below are for ${esc(what)} only. Not applicable with these filters (no platform or account split): MRR, Weekly scorecard, Skool cash${scope?.not_applicable?.includes('audit') ? ', click audit' : ''}. <a href="#track">Clear filters</a></p>`);
}
function homeView(body, skool, audit, mrr, recent, route = null) {
  const rows = arr(body.platforms);
  const seen = new Map(rows.map((p) => [codeOf(p.platform || p.code), p]));
  const scoped = filtersOn(route);
  const codes = scoped ? [...seen.keys()].filter(Boolean) : [...PLATFORMS.map(([c]) => c), ...[...seen.keys()].filter((c) => c && !LABEL[c])];
  const fq = filterQs(route || {});
  const tiles = codes.map((c) => {
    const p = seen.get(c) || {};
    const name = p.name || platformLabel(c);
    return `<button type="button" class="card tktile" data-tkgo="track/${esc(c)}${esc(fq)}" aria-label="Open ${esc(name)}">
<span class="hd"><h2>${esc(name)}</h2><span class="sp mut">${p.pieces != null ? `${int(p.pieces)} pieces` : ''}</span></span>
${seen.has(c) ? `<span class="tkmini"><span><b>${viewsCell(p)}</b> views</span><span><b>${int(p.clicks)}</b> clicks</span><span><b>${int(p.leads)}</b> leads</span><span><b>${int(p.joins)}</b> sales</span><span><b>${crPct(p.joins, p.clicks)}</b> sales CR</span><span><b>${upsellsMoney(p.upsells, p.upsell_revenue, body.wired)}</b> upsells</span>${p.renewals > 0 ? `<span><b>${int(p.renewals)}</b> renewals &middot; ${money(p.renewal_revenue)}</span>` : ''}<span><b>${money(p.revenue)}</b> revenue</span></span>
${sparkline(p.trend)}` : '<span class="mut">No posts tracked. Why: see Insights.</span>'}</button>`;
  }).join('');
  if (scoped) return `${scopeNote(body.scope, route)}${card(route.acct ? 'This account' : platformLabel(route.plat), `${totalsRow(body.totals, body.wired, false)}`)}${salesCheckCard(body)}${recentSalesCard(recent)}<div class="tktiles">${tiles || empty('No pieces for these filters')}</div>${homeLinks(body, skool)}`;
  return `${mrrRow(mrr)}${scorecardCard(body)}${card('All platforms', `${totalsRow(body.totals, body.wired, false)}`)}${salesCheckCard(body)}${recentSalesCard(recent)}${skoolCashCard(body.skool_cash)}<div class="tktiles">${tiles}</div>${homeLinks(body, skool)}`;
}

// How each sale was matched (GET track2/pieces/<id> sales, track2/platforms/<code> unmatched; src/trackv2_match.js).
// No buyer names or emails: the API never sends them.
export const CONF_LABEL = { high: 'High', medium: 'Medium', low: 'Low' };
const CONF_NOTE = "High: the buyer's own click. Medium: Skool's source and a click agree, but the click may be someone else's. Low: one weak signal only.";
export function howMatchedTable(list) {
  const rows = arr(list);
  if (!rows.length) return empty('No sales in this range');
  const tr = rows.map((s) => `<tr><td class="nowrap">${esc(day(s.at))}</td><td class="r">${money(s.amount)}</td><td>${esc(s.product || '')}</td><td>${esc(s.how || '')}</td><td>${esc(CONF_LABEL[s.confidence] || s.confidence || '')}</td></tr>`).join('');
  return `<p class="mut">${esc(CONF_NOTE)}</p><div class="tkwrap"><table class="tktable"><thead><tr><th>Date</th><th class="r">Amount</th><th>Product</th><th>How matched</th><th>Confidence</th></tr></thead><tbody>${tr}</tbody></table></div>`;
}
export function unmatchedCard(code, body, filtered) {
  if (!Array.isArray(body?.unmatched) || filtered || body.filtered) return ''; // the list is platform-wide: hidden while tag/format/posted filters narrow the header
  const joins = body.unmatched.filter((s) => s.kind === 'join').length, other = body.unmatched.length - joins;
  const what = code === 'yt' ? 'video' : 'piece';
  const c = body.sales_check;
  const sum = c ? `<p class="mut">${esc(platformLabel(code))} joins: ${int(c.tile.sales)} = ${int(c.pieces.sales)} on ${what}s + ${int(c.unmatched.sales)} not matched.</p>` : '';
  const rows = body.unmatched.map((s) => `<tr><td class="nowrap">${esc(day(s.at))}</td><td class="r">${money(s.amount)}</td><td>${esc(s.product || '')}</td><td>${esc(s.reason || '')}</td></tr>`).join('');
  const table = rows ? `<div class="tkwrap"><table class="tktable"><thead><tr><th>Date</th><th class="r">Amount</th><th>Product</th><th>Why</th></tr></thead><tbody>${rows}</tbody></table></div>` : empty('Every sale is matched');
  return card(`Not matched to a ${what}`, `${sum}${table}`, `<span class="mut">${int(joins)} joins${other ? ` + ${int(other)} renewals/upsells` : ''}</span>`);
}

function platformView(code, body, tk, now, route = {}) {
  const fq = filterQs(route);
  const all = arr(body.pieces);
  const yt = code === 'yt';
  const shown = rankPieces(filterPieces(all, tk, now), tk.sort, tk.dir);
  const tagOpts = [...new Map(all.flatMap((p) => tagsOf(p.tags)).map((t) => [tagToken(t), t])).values()];
  const fmts = [...new Set([...FORMATS, ...all.map((p) => String(p.format || '').toLowerCase()).filter(Boolean)])];
  const sel = (attr, cur, opts) => `<select data-${attr}>${opts.map(([v, l]) => `<option value="${esc(v)}"${v === cur ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
  const filters = `<div class="tkfilters">
<label>Tag ${sel('tkftag', tk.ftag, [['', 'All tags'], ...tagOpts.map((t) => [tagToken(t), t.key ? `${TAG_LABEL[t.key] || t.key}: ${t.value}` : t.value])])}</label>
<label>Posted ${sel('tkfposted', tk.fposted, POSTED)}</label>
<label>Format ${sel('tkfformat', tk.fformat, [['', 'All formats'], ...fmts.map((f) => [f, f[0].toUpperCase() + f.slice(1)])])}</label></div>`;
  const cols = [['title', 'Piece'], ['posted', 'Posted'], ['', 'Tags'], ['views', 'Views'], ...(yt ? [['impressions', 'Impressions'], ['ctr', 'CTR'], ['avd', 'AVD'], ['avp', 'AVP']] : []), ['clicks', 'Total Clicks'], ['unique_clicks', 'Unique Clicks'], ...(yt ? FUNNEL_COLS : []), ['vcr', 'Click Rate V\u2192C'], ['joins', 'Sales'], ['cr', 'Sales CR C\u2192S'], ['upsells', 'Upsells'], ['revenue', 'Revenue'], ['rpm', 'Rev / 1K views']];
  const th = cols.map(([k, l]) => {
    if (!k) return `<th>${l}</th>`;
    const on = tk.sort === k;
    const arrow = on ? (tk.dir === 'asc' ? ' &#9650;' : ' &#9660;') : '';
    return `<th class="${k === 'title' || k === 'posted' ? '' : 'r'}"${on ? ` aria-sort="${tk.dir === 'asc' ? 'ascending' : 'descending'}"` : ''}><button type="button" class="tksort" data-tksort="${k}">${esc(l)}${arrow}</button></th>`;
  }).join('');
  const rows = shown.map((p) => {
    const thumb = safeUrl(p.thumbnail || p.thumb);
    return `<tr data-tkgo="track/piece/${esc(p.id)}${esc(fq)}">
<td class="tkpiece">${thumb ? `<img class="tkthumb" src="${esc(thumb)}" alt="" loading="lazy">` : '<span class="tkthumb none"></span>'}<span class="tkt">${esc(p.title || 'Untitled')}</span></td>
<td class="nowrap">${esc(day(p.posted_at))}</td><td>${tagPills(p.tags)}</td><td class="r">${viewsCell(p)}</td>
${yt ? ytCells(p) : ''}
<td class="r">${int(p.clicks)}</td><td class="r">${int(p.unique_clicks)}</td>${yt ? `<td class="r">${int(p.email_clicks)}</td><td class="r">${int(p.free_signups)}</td>` : ''}<td class="r">${viewCr(p.clicks, p.views)}</td><td class="r">${int(p.joins)}</td><td class="r">${crPct(p.joins, p.clicks)}</td><td class="r">${upsellsOf(p.upsells, body.wired)}</td><td class="r">${money(p.revenue)}${renewalNote(p)}</td><td class="r">${rpm(p.revenue, p.views, p.views_partial)}</td></tr>`;
  }).join('');
  // IG: clicks and sales no post owns (bio link, unmapped DM links), so piece rows plus this row equal the tile. Unfiltered only.
  const sh = body.shared && !tk.ftag && !tk.fposted && !tk.fformat ? body.shared : null;
  const shRow = sh ? `<tr class="tkshared"><td class="tkpiece"><span class="tkthumb none"></span><span class="tkt">${esc(sh.title)}</span>${arr(sh.links).length ? `<span class="mut"> ${esc(arr(sh.links).map((l) => `${l.slug} ${int(l.clicks)}`).join(', '))}</span>` : ''}</td>
<td></td><td></td><td class="r"></td>${yt ? '<td></td><td></td><td></td><td></td>' : ''}<td class="r">${int(sh.clicks)}</td><td class="r">${int(sh.unique_clicks)}</td><td class="r"></td><td class="r">${int(sh.joins)}</td><td class="r">${crPct(sh.joins, sh.clicks)}</td><td class="r">${upsellsOf(sh.upsells, body.wired)}</td><td class="r">${money(sh.revenue)}</td><td class="r"></td></tr>` : '';
  const table = shown.length || sh
    ? `<div class="tkwrap"><table class="tktable"><thead><tr>${th}</tr></thead><tbody>${rows}${shRow}</tbody></table></div>`
    : empty(all.length ? 'No pieces match these filters' : 'No data yet');
  const name = body.platform?.name || body.name || platformLabel(code);
  return `<p class="tkcrumb"><a href="#track${esc(fq)}">All platforms</a> / ${esc(name)}</p>${card(name, `${totalsRow(body.kpis || body.totals, body.wired)}${yt ? ytKpiRow(body.kpis || body.totals) : ''}`)}${card('Pieces', `${filters}${table}`, `<span class="mut">${int(shown.length)} of ${int(all.length)}</span>`)}${unmatchedCard(code, body, !!(tk.ftag || tk.fformat || tk.fposted))}`;
}

// The description funnel (card t_59b5938ff9ed49e0): word clicks by ?p= (description, the 7-day emails, pin, DM, bio, no tag)
// and the free-<word> starter page. YouTube list columns: email clicks (email0..7) and free page sign-ups.
const FUNNEL_COLS = [['email_clicks', 'Email Clicks'], ['free_signups', 'Free Sign-ups']];
const PLACEMENT_LABEL = { desc: 'Description', pin: 'Pinned comment', dm: 'DM', bio: 'Bio', none: 'No ?p= tag' };
const placementLabel = (k) => PLACEMENT_LABEL[k] || (/^email[0-7]$/.test(k) ? `Email ${k.slice(5)}${k === 'email0' ? ' (instant)' : ''}` : k);
export function placementCard(pl) {
  if (!pl || !Array.isArray(pl.keys)) return '';
  const c = pl.clicks || {}, u = pl.unique_clicks || {};
  const rows = pl.keys.map((k) => `<tr><td>${esc(placementLabel(k))}</td><td class="r">${int(c[k] || 0)}</td><td class="r">${int(u[k] || 0)}</td></tr>`).join('');
  const free = `<tr><td>Free page views (jonmac.ai/free-&lt;word&gt;)</td><td class="r">${int(pl.free_views)}</td><td class="r">${int(pl.free_unique_views)}</td></tr>
<tr><td>Free page sign-ups</td><td class="r">${int(pl.free_signups)}</td><td class="r"></td></tr>`;
  const words = arr(pl.words).length ? `<p class="mut">Words: ${esc(arr(pl.words).join(', '))}. Team, bots and tests left out.</p>` : '<p class="mut">No word link owned by this piece.</p>';
  return card('Clicks by link', `${words}<div class="tkwrap"><table class="tktable"><thead><tr><th>Where</th><th class="r">Total Clicks</th><th class="r">Unique</th></tr></thead><tbody>${rows}${free}</tbody></table></div>`);
}

function pieceView(body, tk, skool, rg = {}) {
  const p = body.piece || {};
  const f = body.funnel || p;
  const plat = codeOf(p.platform);
  const yt = plat === 'yt';
  const link = safeUrl(p.link?.url || body.link?.url || (typeof p.link === 'string' ? p.link : '') || p.short_url || (p.short_code ? `https://jonmac.ai/go/${p.short_code}` : ''));
  const funnel = [['Views', viewsCell(f)], ...(yt || isNum(f.impressions) ? [['Impressions', ytVal(f.impressions, int)]] : []), ...(yt || isNum(f.ctr) ? [['CTR', ytVal(f.ctr, pct)]] : []),
    ...(yt || isNum(f.avd) ? [['AVD', ytVal(f.avd, dur)]] : []), ...(yt || isNum(f.avp) ? [['AVP', ytVal(f.avp, pct)]] : []), ['Total Clicks', int(f.clicks)], ['Unique Clicks', int(f.unique_clicks)], ['Leads', int(f.leads)], ['Sales', int(f.joins)], ['Sales CR C\u2192S', crPct(f.joins, f.clicks)], ['Upsells', upsellsOf(f.upsells, body.wired)], ['Revenue', money(f.revenue)]];
  const steps = funnel.map(([l, v]) => `<div class="tkstep"><span class="mut">${l}</span><b>${v}</b></div>`).join('<span class="tkarrow" aria-hidden="true">&#8250;</span>');
  const tags = tk.tags || Object.fromEntries(TAG_KEYS.map((k) => [k, tagsOf(p.tags).find((t) => t.key === k)?.value || '']));
  const tagForm = `<form class="tktagform" data-tktagform="${esc(p.id)}">${TAG_KEYS.map((k) => `<label>${TAG_LABEL[k]} <input name="${k}" data-tktag="${k}" value="${esc(tags[k] || '')}" maxlength="60"></label>`).join('')}<button type="submit" class="btn sm pri">Save tags</button>${tk.msg ? `<span class="mut tkmsg">${esc(tk.msg)}</span>` : ''}</form>`;
  const url = safeUrl(p.url);
  const linkBox = link
    ? `<div class="tklink"><code>${esc(link)}</code><button type="button" class="btn sm" data-tkcopy="${esc(link)}">Copy</button></div>`
    : empty('No tracking link yet');
  const meta = [platformLabel(plat), day(p.posted_at), p.format].filter(Boolean).join(', ');
  const lt = body.lifetime;
  const life = lt ? `<p class="mut">All time: ${[[lt.views, 'views'], [lt.likes, 'likes'], [lt.comments, 'comments']].filter(([v]) => isNum(v)).map(([v, l]) => `${int(v)} ${l}`).join(', ')} (read ${esc(day(`${lt.as_of}T12:00:00Z`))})</p>` : '';
  const rq = filterQs(rg);
  return `<p class="tkcrumb"><a href="#track${esc(rq)}">All platforms</a>${plat ? ` / <a href="#track/${esc(plat)}${esc(rq)}">${esc(platformLabel(plat))}</a>` : ''} / ${esc(p.title || 'Piece')}</p>
${card(p.title || 'Piece', `<p class="mut">${esc(meta)}${url ? ` <a href="${esc(url)}" target="_blank" rel="noopener">Open post</a>` : ''}</p>${life}<div class="tkfunnel">${steps}</div>`)}
${placementCard(body.placements)}
${card('Day by day', dayChart(body.daily))}
${Array.isArray(body.sales) ? card('How matched', howMatchedTable(body.sales)) : ''}
${card('Tracking link', linkBox)}
${pieceLinks(p, skool)}
${card('Tags', tagForm)}`;
}

const isLive = (c) => ['live', 'ok', 'ready', 'running', 'connected'].includes(String(c.status || (c.live ? 'live' : '')).toLowerCase());
const isBad = (kind) => /not|bad|weak|fail/.test(String(kind || ''));
// API health is counts ({ pieces_without_link, sales_no_source }) or a list of { text, severity }: both read as a list.
function healthList(h) {
  if (Array.isArray(h)) return h;
  if (!h || typeof h !== 'object') return [];
  const out = [];
  const rec = h.sales_reconcile; // { ok, stale, day, text, at } (or an older string: a gap)
  if (rec && typeof rec === 'object') { if (rec.text) out.push({ text: String(rec.text), severity: rec.ok ? 'ok' : rec.stale ? 'warn' : 'high' }); } else if (rec) out.push({ text: String(rec), severity: 'high' });
  if (n0(h.pieces_without_link) > 0) out.push({ text: `${int(h.pieces_without_link)} pieces have no tracking link`, severity: 'high' });
  if (h.untracked_check) out.push({ text: String(h.untracked_check), severity: 'high' });
  if (n0(h.untracked_links) > 0) out.push({ text: `${int(h.untracked_links)} short links are not tracked: ${(h.untracked_slugs || []).slice(0, 8).map((s) => `jonmac.ai/${s}`).join(', ')}`, severity: 'high' });
  if (n0(h.sales_no_source) > 0) out.push({ text: `${int(h.sales_no_source)} sales unmatched (no piece, same as Home)`, severity: 'warn' });
  if (h.lead_capture) out.push({ text: String(h.lead_capture), severity: 'warn' });
  return out;
}
// The daily insights doc (markdown from Sydney): every line is escaped first, then only headings, bullets, tables,
// **bold** and `code` become tags, so no HTML in the doc ever runs.
export function mdLite(md) {
  const inline = (t) => esc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '<code>$1</code>');
  const out = [];
  let list = null;
  let table = null;
  const flush = () => {
    if (list) out.push(`<ul class="tklist">${list.join('')}</ul>`);
    if (table) out.push(`<div class="tkwrap"><table class="tktable tkstatic">${table.join('')}</table></div>`);
    list = null; table = null;
  };
  for (const raw of String(md ?? '').split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith('|')) {
      if (list) flush();
      const cells = line.replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
      if (cells.every((c) => /^:?-{2,}:?$/.test(c))) continue; // the |---|---| row
      const tag = table ? 'td' : 'th';
      (table ??= []).push(`<tr>${cells.map((c) => `<${tag}>${inline(c)}</${tag}>`).join('')}</tr>`);
      continue;
    }
    const li = line.match(/^[-*]\s+(.*)$/);
    if (li) { if (table) flush(); (list ??= []).push(`<li>${inline(li[1])}</li>`); continue; }
    flush();
    const h = line.match(/^(#{1,6})\s+(.*)$/);
    if (h) out.push(h[1].length <= 2 ? `<h3>${inline(h[2])}</h3>` : `<h4>${inline(h[2])}</h4>`);
    else if (line) out.push(`<p>${inline(line)}</p>`);
  }
  flush();
  return out.join('');
}

function insightsView(d, route = {}) {
  const body = d.main || {};
  const scoped = filtersOn(route);
  // Filtered: the doc and the whole-business health lines (Skool reconcile, lead capture) have no split, so they are left out.
  const doc = !scoped && body.doc && typeof body.doc.text === 'string' ? body.doc : null;
  const ins = arr(body.insights).filter((x) => !['health', 'trend', 'outlier'].includes(x?.kind)).map((x) => ({ text: textOf(x), kind: x?.kind || '' })).filter((x) => x.text);
  const insHtml = ins.length ? `<ul class="tklist">${ins.map((x) => `<li>${x.kind ? `<span class="pill ${isBad(x.kind) ? 'bad' : 'ok'}">${isBad(x.kind) ? 'Not working' : 'Works'}</span> ` : ''}${esc(x.text)}</li>`).join('')}</ul>` : empty('No insights yet');
  const health = [...healthList(scoped && body.health && !Array.isArray(body.health) ? { ...body.health, sales_reconcile: null, lead_capture: null } : body.health), ...arr(body.insights).filter((x) => x?.kind === 'health')].map((x) => ({ text: textOf(x), sev: x?.severity || '' })).filter((x) => x.text);
  const hard = (s) => s === 'high' || s === 'bad';
  const pill = (s) => (s === 'ok' ? ['ok', 'OK'] : hard(s) ? ['bad', 'Fix'] : ['warn', 'Check']);
  const healthHtml = health.length ? `<ul class="tklist">${health.map((x) => `<li><span class="pill ${pill(x.sev)[0]}">${pill(x.sev)[1]}</span> ${esc(x.text)}</li>`).join('')}</ul>` : empty('No tracking issues');
  const col = d.collectors || {};
  const cols = arr(col.collectors);
  const colHtml = col.failed ? empty('Could not read the collectors') : cols.length
    ? `<ul class="tklist">${cols.map((c) => `<li><span class="pill ${isLive(c) ? 'ok' : 'bad'}">${isLive(c) ? 'Live' : 'Blocked'}</span> <b>${esc(c.name || platformLabel(codeOf(c.platform)) || 'Collector')}</b>${!isLive(c) && c.reason ? ` <span class="mut">${esc(c.reason)}</span>` : ''}${c.last_run ? ` <span class="mut">Last run ${esc(day(c.last_run))}</span>` : ''}</li>`).join('')}</ul>`
    : empty('No collectors yet');
  const docHtml = scoped ? card('Daily insights', '<p class="mut">The daily insights doc covers every platform: clear the filters to read it.</p>') : doc ? card('Daily insights', `<div class="tkmd">${mdLite(doc.text)}</div>`, `<span class="mut">${esc(doc.date)}</span>`) : '';
  const notes = !doc || ins.length ? card(doc ? 'More notes' : scoped ? 'Notes' : 'Daily insights', insHtml, body.date ? `<span class="mut">${esc(body.date)}</span>` : '') : '';
  return `${docHtml}${notes}${card('Tracking health', healthHtml)}${outlierCards(d.outliers)}${card('Collectors', colHtml)}`;
}

function outlierCards(o = {}) {
  if (o.failed) return card('Competitor outliers', empty('Could not read the outliers'));
  const rows = arr(o.outliers);
  const html = rows.length ? `<ul class="tklist">${rows.map((x) => {
    const url = safeUrl(x.url);
    const ratio = isNum(x.ratio) ? `${Math.round(x.ratio * 10) / 10}x the median` : '';
    const title = esc(x.title || 'Untitled');
    const bits = [`${int(x.views)} views`, ratio, day(x.posted_at)].filter(Boolean).join(', ');
    return `<li><b>${esc(x.creator || x.name || x.competitor || '')}</b> ${url ? `<a href="${esc(url)}" target="_blank" rel="noopener">${title}</a>` : title} <span class="mut">${esc(bits)}</span></li>`;
  }).join('')}</ul>` : empty('No outliers yet');
  const trends = arr(o.trends).map(textOf).filter(Boolean);
  const tHtml = trends.length ? `<ul class="tklist">${trends.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : empty('No trend notes yet');
  return `${card('Competitor outliers', html)}${card('Trend notes', tHtml)}`;
}

function competitorsView(d, tk, route = {}) {
  const body = d.main || {};
  const rows = arr(body.competitors);
  const names = new Set(rows.map((c) => String(c.name || '').toLowerCase()));
  const missing = SEED.filter((s) => !names.has(s.toLowerCase()));
  const watch = rows.length ? `<ul class="tklist">${rows.map((c) => {
    const url = safeUrl(c.channel_url);
    return `<li><b>${esc(c.name)}</b> <span class="mut">${esc(platformLabel(codeOf(c.platform)))}</span>${url ? ` <a href="${esc(url)}" target="_blank" rel="noopener">Channel</a>` : ''} <button type="button" class="btn sm dis" data-tkdel="${esc(c.id)}" aria-label="Remove ${esc(c.name)}">Remove</button></li>`;
  }).join('')}</ul>` : empty('No creators on the watch list yet');
  const c = tk.comp;
  const form = `<form class="tkcompform" data-tkcompform>
<label>Name <input data-tkcomp="name" value="${esc(c.name)}" maxlength="60" required></label>
<label>Platform <select data-tkcomp="platform">${PLATFORMS.map(([k, l]) => `<option value="${k}"${k === c.platform ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
<label>Channel link <input data-tkcomp="channel_url" value="${esc(c.channel_url)}" type="url" placeholder="https://" maxlength="300"></label>
<button type="submit" class="btn sm pri">Add</button>${tk.msg ? `<span class="mut tkmsg">${esc(tk.msg)}</span>` : ''}</form>
${missing.length && !filtersOn(route) ? `<p class="mut tkseeds">Starting list, not added yet: ${missing.map((s) => `<button type="button" class="btn sm" data-tkseed="${esc(s)}">${esc(s)}</button>`).join(' ')}</p>` : ''}`;
  return `${card('Watch list', `${watch}${form}`, `<span class="mut">${int(rows.length)} creators</span>`)}${outlierCards(d.outliers)}`;
}

// data: the trackLoad answer for this route (null while it loads). ui: S.ui. now: for the Posted filter.
// ---- Skool short links (jonmac.ai/track): every link, lead and sale, read live from the tracker's own API ----
const dayOf = (iso) => String(iso || '').slice(0, 10);
const whenUtc = (iso) => `${String(iso || '').slice(0, 16).replace('T', ' ')} UTC`;
export const convPct = (x) => (isNum(x) ? `${(x * 100).toFixed(1)}%` : 'n/a');
export const HOW = { email: 'Exact: email match', answer: 'Exact: their answer', estimate: 'Est.: last click within 24 h', source: 'Est.: Skool says joined from', none: 'Unknown' };
// The totals the page shows, summed from the same rows /track lists (contract-tested against trackerData).
export function skoolTotals(d) {
  const rows = arr(d?.rows);
  const sum = (f) => rows.reduce((s, r) => s + n0(f(r)), 0);
  return { links: rows.length, d7: sum((r) => r.clicks?.d7), d30: sum((r) => r.clicks?.d30), clicks: sum((r) => r.clicks?.all), leads: sum((r) => r.emails),
    exact: sum((r) => r.sales), est: sum((r) => r.estimated), unattributed: n0(d?.unattributed), sales: arr(d?.sales).length, revenue: arr(d?.sales).reduce((t, s) => t + n0(s.amount), 0) };
}
const skoolStats = (t) => `<div class="tkstats">${stat('Short links', int(t.links))}${stat('Clicks 7d', int(t.d7))}${stat('Clicks 30d', int(t.d30))}${stat('Clicks all', int(t.clicks))}${stat('Leads', int(t.leads))}${stat('Sales', int(t.sales))}${stat('Revenue', money(t.revenue))}${stat('Exact', int(t.exact))}${stat('Est.', int(t.est))}${stat('Not tied to a video', int(t.unattributed))}</div>`;
const sinceNote = (d) => (d?.since ? `Since the reset at ${esc(whenUtc(d.since))}.` : 'All stats since the start.');
// No source = the Other / no source tile's sales, so the panel and the tile always match on every range.
export const noSourceSales = (body) => { const o = arr(body?.platforms).find((p) => p.code === 'other'); return o ? n0(o.joins) : n0(body?.totals?.no_source); };
// Home "Skool short links" panel: the same API, sales source and date range as the top row (home.links + home.totals).
function homeLinks(body, skool) {
  if (!body.links) return skoolSummary(skool);
  const l = body.links, t = body.totals || {};
  const stats = `<div class="tkstats">${stat('Short links', int(l.count))}${stat('Total Clicks', int(l.clicks))}${stat('Unique Clicks', int(l.unique_clicks))}${stat('Leads', int(l.leads))}${stat('Sales', int(t.joins))}${stat('Sales CR C\u2192S', crPct(t.joins, l.clicks))}${stat('Revenue', money(t.revenue))}${stat('No source', int(noSourceSales(body)))}</div>`;
  return card('Skool short links', `${stats}<p class="mut">Same date range as the top row${l.since ? `; clicks and leads since ${esc(String(l.since).slice(5))} reset` : ''}. <a href="#track/links">Every link and sale</a></p>`, `<a href="${SKOOL.page}">Open /track</a>`);
}
function skoolSummary(d) {
  if (!d) return '';
  if (d.failed) return card('Skool short links', empty('Could not read the Skool tracker.'));
  return card('Skool short links', `${skoolStats(skoolTotals(d))}<p class="mut">${sinceNote(d)} <a href="#track/links">Every link and sale</a></p>`, `<a href="${SKOOL.page}">Open /track</a>`);
}
const LINK_HEAD = '<tr><th>Video</th><th>Added</th><th>Slug</th><th>Short link</th><th class="r">Clicks 7d</th><th class="r">30d</th><th class="r">All</th><th class="r">Leads</th><th class="r">Sales</th><th class="r">Conversion</th><th>Email step</th></tr>';
function linkRow(r) {
  const yt = safeUrl(r.youtube_url), url = `https://${SHORT_HOST}/${r.slug}`;
  const sales = `${int(r.sales)}${n0(r.estimated) ? ` <span class="mut" title="estimated from the last click">+${int(r.estimated)} est.</span>` : ''}`;
  // Only a skool_links row (it has an Added date) can switch; the bio and one-word links always ask for an email.
  const capBtn = r.created_at
    ? `<button type="button" class="btn sm${r.capture ? ' on' : ''}" data-tkcap="${esc(r.slug)}" data-on="${r.capture ? 1 : 0}" aria-pressed="${!!r.capture}">${r.capture ? 'On' : 'Off'}</button>`
    : `<span class="mut">${r.capture ? 'On' : 'Off'} (built in)</span>`;
  return `<tr><td class="tkpiece"><span class="tkt">${yt ? `<a href="${esc(yt)}" target="_blank" rel="noopener">${esc(r.title || r.slug)}</a>` : esc(r.title || r.slug)}</span></td>
<td class="nowrap">${esc(dayOf(r.created_at)) || 'n/a'}</td><td>${esc(r.slug)}</td><td class="nowrap"><button type="button" class="btn sm" data-tkcopy="${esc(url)}" title="Copy ${esc(url)}">${esc(`${SHORT_HOST}/${r.slug}`)}</button></td>
<td class="r">${int(r.clicks?.d7)}</td><td class="r">${int(r.clicks?.d30)}</td><td class="r">${int(r.clicks?.all)}</td><td class="r">${int(r.emails)}</td><td class="r">${sales}</td><td class="r">${convPct(r.conversion)}</td><td>${capBtn}</td></tr>`;
}
const linkTable = (rows) => `<div class="tkwrap"><table class="tktable tkstatic"><thead>${LINK_HEAD}</thead><tbody>${rows.map(linkRow).join('')}</tbody></table></div>`;
function salesTable(list) {
  if (!list.length) return empty('No sales yet');
  return `<div class="tkwrap"><table class="tktable tkstatic"><thead><tr><th>When</th><th>Member</th><th>Video</th><th>How we know</th><th>Amount</th><th>Their answer</th></tr></thead><tbody>${list.slice(0, 50).map((s) => `<tr><td class="nowrap">${esc(whenUtc(s.at))}</td><td>${esc(s.name || '')}</td><td>${esc(s.slug || 'Not tied')}</td><td>${esc(HOW[s.how] || s.how || '')}${s.how === 'source' && s.source ? ` ${esc(s.source)}` : ''}</td><td>${isNum(s.amount) ? money(s.amount) : ''}</td><td>${esc(s.answer || '')}</td></tr>`).join('')}</tbody></table></div>`;
}
// The crumb on a tab (QC 12-13): All platforms / <picked platform> / <picked account> / tab, like the platform page's.
export function tabCrumb(route = {}, label = '') {
  const rq = filterQs(route); // All platforms keeps the filters, as before (#550)
  const plat = route.acct ? route.acct.split(':')[0] : route.plat || '';
  const acct = route.acct ? route.acct.split(':').slice(1).join(':') : '';
  const at = plat === 'ig' || plat === 'tt' || plat === 'x' ? '@' : '';
  return `<p class="tkcrumb"><a href="#track${esc(rq)}">All platforms</a>${plat ? ` / <a href="#track/${esc(plat)}${esc(filterQs({ ...rangeOf(route), acct: route.acct }))}">${esc(platformLabel(plat))}</a>` : ''}${acct ? ` / ${esc(at + acct)}` : ''} / ${esc(label)}</p>`;
}
function linksView(d, route = {}) {
  const rows = arr(d.rows);
  const groups = (arr(d.groups).length ? arr(d.groups) : [['youtube', 'YouTube'], ['instagram', 'Instagram'], ['tiktok', 'TikTok'], ['x', 'X'], ['linkedin', 'LinkedIn'], ['facebook', 'Facebook'], ['other', 'Other']])
    .map(([k, name]) => [name, rows.filter((r) => (r.group || 'other') === k)]).filter(([, rs]) => rs.length);
  const seq = d.seq || {};
  const tools = `<p class="mut">${sinceNote(d)} Every short link forwards to skool.com/jonmac. Sales come from Zapier. Exact means the buyer's email was captured on the link, or they named the video in their answer; est. means neither, so the sale goes to the last link clicked in the 24 hours before it.</p>
<p class="mut">Add a link, reset stats or undo a reset on <a href="${SKOOL.page}">the Skool tracker (/track)</a>. Nothing here changes a count.</p>`;
  return `${tabCrumb(route, 'Short links')}
${card('Skool short links', `${skoolStats(skoolTotals(d))}${tools}`, `<a href="${SKOOL.page}">Open /track</a>`)}
${groups.length ? groups.map(([name, rs]) => card(`${name} (${rs.length})`, linkTable(rs))).join('') : card('Links', empty('No links yet'))}
${card('Email sequence', `<p><span class="pill ${seq.on ? 'ok' : 'warn'}">${seq.on ? 'On' : 'Off'}</span> ${seq.on ? 'Leads get the 7-day emails as they come due.' : 'Nothing is sent to anyone.'}${seq.on && seq.key === false ? ' Blocked: Resend key is missing.' : ''} <a href="${SKOOL.emails}">Read the 7 emails</a>. Switch it on <a href="${SKOOL.page}">/track</a>.</p>
<p class="mut">Email step: when On, the short link first asks for an email in a pop-over, then forwards to Skool.</p>`)}
${card('Sales not tied to any video', `<p><b>${int(d.unattributed)}</b></p>`)}
${card('Latest sales', salesTable(arr(d.sales)))}`;
}
function leadsView(d, route = {}) {
  const rows = arr(d.rows);
  const table = rows.length
    ? `<div class="tkwrap"><table class="tktable tkstatic"><thead><tr><th>Email</th><th>First video</th><th>Videos</th><th>First seen</th><th>Last seen</th><th>Bought</th><th>Emails</th></tr></thead><tbody>${rows.map((r) => `<tr><td>${esc(r.email)}</td><td>${esc(r.first_title || r.first_slug)}</td><td>${esc(arr(r.videos).join(', '))}</td><td class="nowrap">${esc(dayOf(r.first_seen))}</td><td class="nowrap">${esc(dayOf(r.last_seen))}</td><td>${r.bought ? `Yes${isNum(r.amount) ? ` (${money(r.amount)})` : ''}` : 'No'}</td><td>${esc(r.seq || '')}</td></tr>`).join('')}</tbody></table></div>`
    : empty('No leads yet');
  return `${tabCrumb(route, 'Leads')}
${card(`Leads (${int(n0(d.total) || rows.length)})`, table, `<a href="${SKOOL.leadsPage}">Search on /track/leads</a> <a href="${SKOOL.leadsCsv}">CSV</a>`)}`;
}
// The /track links for the same video as a piece: same YouTube video id, or the same title.
const ytId = (u) => (String(u || '').match(/(?:youtube\.com\/(?:watch\?v=|shorts\/|live\/)|youtu\.be\/)([\w-]{11})/i) || [])[1] || '';
const normTitle = (t) => String(t || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
export function linksForPiece(p, rows) {
  const id = ytId(p?.url), title = normTitle(p?.title);
  return arr(rows).filter((r) => (id && ytId(r.youtube_url) === id) || (title && normTitle(r.title) === title));
}
function pieceLinks(p, skool) {
  if (!skool || skool.failed) return '';
  const mine = linksForPiece(p, skool.rows);
  return mine.length ? card(`Skool short links (${mine.length})`, linkTable(mine), '<a href="#track/links">All short links</a>') : '';
}

// ---- macframes.io (src/mftrack.js mfAggregate). Visits = sessions (30 min); times are Kelowna. ----
const MF_EVENT_LABEL = { vsl_play: 'played video', vsl_25: 'watched 25%', vsl_50: 'watched 50%', vsl_75: 'watched 75%', vsl_95: 'watched 95%', vsl_unmute: 'unmuted', form_start: 'started form', form_submit: 'sent form', cta_click: 'clicked Book a Call', cal_shown: 'saw calendar', book_click: 'opened booking link', cal_booked: 'finished the Cal.com screen', booked_view: 'opened the thank-you page', lead: 'became a lead', out_skool: 'went to Skool', out_whatsapp: 'went to WhatsApp', out_other: 'outside link' };
const COUNTRY = (() => { try { return new Intl.DisplayNames(['en'], { type: 'region' }); } catch { return null; } })();
export const countryName = (c) => { if (!c || c === '??') return 'Unknown'; try { return `${COUNTRY?.of(c) || c} (${c})`; } catch { return c; } };
const pctTxt = (v) => (isNum(v) ? `${v}%` : '');
// Time on site as "2m 14s" (null = "no data": a visit with no time row, e.g. from before time counting started).
export function fmtDur(ms) {
  if (ms == null || !isNum(Number(ms))) return 'no data';
  const s = Math.round(Number(ms) / 1000);
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m ${s % 60}s`;
  return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`;
}
const sinceTxt = (iso) => { try { return new Date(iso).toLocaleDateString('en-US', { timeZone: 'America/Vancouver', month: 'short', day: 'numeric', year: 'numeric' }); } catch { return String(iso).slice(0, 10); } };
function mfTable(title, rows, keyLabel, fmt = (k) => esc(k)) {
  const body = arr(rows).length ? `<div class="tkwrap"><table class="tktable"><thead><tr><th>${esc(keyLabel)}</th><th class="r">Visits</th><th class="r">Visitors</th><th class="r">Leads</th><th class="r">Booked</th><th class="r">With time</th><th class="r">Avg time</th><th class="r">Median time</th></tr></thead><tbody>${arr(rows).map((r) => `<tr><td>${fmt(r.key)}</td><td class="r">${int(r.visits)}</td><td class="r">${int(r.visitors)}</td><td class="r">${int(r.leads)}</td><td class="r">${int(r.booked)}</td><td class="r">${int(r.timed)}</td><td class="r">${esc(fmtDur(r.avg_ms))}</td><td class="r">${esc(fmtDur(r.median_ms))}</td></tr>`).join('')}</tbody></table></div>` : '<p class="mut tkempty">No visits yet</p>';
  return card(title, body);
}
// YouTube video links (macframes.io/<word>, src/mftrack.js by_word): clicks per word and video, next to the old
// jonmac.ai/<word> (Skool) clicks of the same word, then visits, leads and booked calls that came from it (first touch).
function mfWordCard(d) {
  const rows = arr(d.by_word);
  const body = rows.length ? `<div class="tkwrap"><table class="tktable"><thead><tr><th>Link</th><th>Video</th><th class="r">macframes.io clicks</th><th class="r">jonmac.ai clicks</th><th class="r">Visits</th><th class="r">Leads</th><th class="r">Booked</th></tr></thead><tbody>${rows.map((r) => `<tr><td>${r.word == null ? `Other words (${int(r.other)})` : `macframes.io/${esc(r.word)}`}</td><td>${r.title ? esc(r.title) : '<span class="mut">No video</span>'}</td><td class="r">${int(r.mf_clicks)}</td><td class="r">${int(r.jm_clicks)}</td><td class="r">${int(r.visits)}</td><td class="r">${int(r.leads)}</td><td class="r">${int(r.booked)}</td></tr>`).join('')}</tbody></table></div><p class="mut">A click on macframes.io/&lt;word&gt; in a video description opens this page. jonmac.ai clicks = the same word's link to Skool. Leads and booked calls count for the first video link the person came from. Clicks are not split by the Source filter. Other words = links with no video and no lead (typos, scanners).</p>`
    : '<p class="mut tkempty">No macframes.io/&lt;word&gt; clicks in this range yet</p>';
  return card('YouTube video links', body);
}
function mfBars(values, labels, aria, unit = 'visits') {
  const max = Math.max(...values.map(n0), 1);
  return `<div class="tkchart mfbars" role="img" aria-label="${esc(aria)}">${values.map((v, i) => `<span class="tkbar" style="height:${Math.max(2, Math.round((n0(v) / max) * 100))}%" title="${esc(unit === 'visits' ? `${labels[i]}: ${int(v)} visits` : labels[i])}"></span>`).join('')}</div>`;
}
function mfFilters(d, tk) {
  const m = mfState(tk);
  const opt = (v, l, on) => `<option value="${esc(v)}"${on ? ' selected' : ''}>${esc(l)}</option>`;
  const sources = [...new Set([...arr(d.sources), m.source].filter(Boolean))];
  return `<div class="mffilters"><label>Source <select data-mfsource>${opt('', 'All sources', !m.source)}${sources.map((x) => opt(x, x, m.source === x)).join('')}</select></label>
<label><input type="checkbox" data-mfbots${m.bots ? ' checked' : ''}> Include bots</label><label><input type="checkbox" data-mfteam${m.team ? ' checked' : ''}> Include team</label></div>`;
}
// Top card row of macframes.io: CR = part / base as a percent with 1 decimal, "-" when the base is 0.
const mfCr = (n, base) => (n0(base) > 0 ? `${((n0(n) / n0(base)) * 100).toFixed(1)}%` : '-');
const hintStat = (label, value, hint) => `<div class="tkstat"><span class="mut">${esc(label)}</span><b>${value}</b><small class="mut tkhint">${esc(hint)}</small></div>`;
// "Booked 2026-12-12 14:05" (Kelowna, the time the call was booked) / "Cancelled" / "No".
// A live booking also says whether the lead confirmed it (YES by text or on Emily's call): Confirmed / Not confirmed.
const mfConfTxt = (c) => (c === true ? '<br><small class="ok">Confirmed</small>' : c === false ? '<br><small class="mut">Not confirmed</small>' : '');
const mfBookedTxt = (r) => (r.booked === 'booked' ? `<b>Booked${r.booked_time ? ` ${esc(r.booked_time)}` : ''}</b>${mfConfTxt(r.confirmed)}` : r.booked === 'cancelled' ? '<span class="mut">Cancelled</span>' : '<span class="mut">No</span>');
// ---- Form replies: the application popup's answers (src/mf_replies.js), newest first, times Kelowna ----
export const FR_STATUS = ['Partial', 'Started', 'Applied', 'Call Booked', 'Confirmed', 'Showed', 'Closed Won', 'Closed Lost', 'Cancelled', 'Not a fit'];
// A missing answer reads as a plain hyphen: the Track page never shows an em dash (test/d3-track.test.mjs).
const DASH = '-';
// Same rule as the server's CSV (filterReplies): test rows only when "Show test" is on.
export function frFilter(rows, m = {}) {
  return arr(rows).filter((r) => (m.frtest || !r.test) && (!m.frstatus || r.status === m.frstatus) && (!m.frvariant || (r.variant || 'none') === m.frvariant));
}
export function frSummary(rows) {
  const n = arr(rows).length;
  const c = (f) => arr(rows).filter(f).length;
  const s = { replies: n, partial: c((r) => r.status === 'Partial'), contact: c((r) => r.contact), qualified: c((r) => r.qualified), not_fit: c((r) => r.not_fit), booked: c((r) => r.booked) };
  s.contact_rate = pctOf(s.contact, n); s.qualified_rate = pctOf(s.qualified, n); s.booked_rate = pctOf(s.booked, s.qualified);
  return s;
}
const pctOf = (a, b) => (b > 0 ? Math.round((a / b) * 1000) / 10 : null);
// Drop-off by question: popup sessions only (the old form saved nothing before the email, so its rows have no max_q).
// Answered = got past it; Stopped here = answered it, never answered the next one and never finished.
export function frDropoff(rows, questions) {
  const ss = arr(rows).filter((r) => r.kind === 'session' && r.max_q != null);
  return arr(questions).map((q) => {
    const answered = ss.filter((r) => r.max_q >= q.n).length;
    const stopped = ss.filter((r) => r.max_q === q.n && !r.done && !r.not_fit).length; // a Not a fit end (any reason) is not stopping
    return { n: q.n, label: q.label, answered, stopped, of_starts: pctOf(answered, ss.length) };
  });
}
// Form replies table: one row per reply, every question its own column (Jon 2026-12-13: scroll right per lead).
// The old form's 4 questions only get a column when a shown row answered them.
const FR_OLD = /\(old form\)$/;
export const frCols = (fields, rows) => arr(fields).filter(([k, label]) => !FR_OLD.test(String(label)) || arr(rows).some((r) => frHas(r, k)));
const frHas = (r, k) => !!(r && r.answers && r.answers[k] != null && String(r.answers[k]).trim() !== '');
const frDash = `<span class="mut">${DASH}</span>`;
// An answer cell: escaped text; the link question becomes a link only for http(s) URLs (never javascript: or data:).
export function frAnswer(r, k) {
  if (!frHas(r, k)) return frDash;
  const v = String(r.answers[k]).trim();
  const url = k === 'link' && !/\s/.test(v) ? safeUrl(v) : '';
  return url ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(v)}</a>` : esc(v);
}
const FR_WIDE = new Set(['offer', 'link', 'platforms', 'presence', 'blocker', 'showup']);
// Each text cell's content sits in a div.frc: max-width works on a div, not on a table cell, so long answers wrap.
const frc = (html) => `<div class="frc">${html}</div>`;
function frRow(r, cols) {
  const who = [r.name, r.email, r.phone].filter(Boolean).map(esc).join('<br>') || frDash;
  const src = [r.utm_source, r.utm_campaign].filter(Boolean).map(esc).join(' / ') || frDash;
  const booked = r.booked ? `Yes${r.call_time ? `<br><small class="mut">${esc(r.call_time)}</small>` : ''}${mfConfTxt(r.confirmed)}` : 'No';
  const last = [r.not_fit_reason ? `Ended: ${esc(r.not_fit_reason)}` : '', r.last_step ? `Last: ${esc(r.last_step)}` : '', r.lead_id ? `<small class="mut">lead ${esc(r.lead_id)}</small>` : ''].filter(Boolean).join('<br>') || frDash;
  const answers = cols.map(([k]) => `<td class="frq${FR_WIDE.has(k) ? ' frwide' : ''}">${frc(frAnswer(r, k))}</td>`).join('');
  return `<tr class="frrow${r.test ? ' frtest' : ''}"><th scope="row" class="frlead">${frc(`${who}${r.test ? ' <small class="mut">test</small>' : ''}`)}</th>
<td class="nowrap">${esc(r.time || DASH)}</td><td>${esc(r.status || DASH)}</td><td>${booked}</td><td class="r">${r.score == null ? DASH : `${int(r.score)}/100`}</td>${answers}
<td class="frwide">${frc(last)}</td><td>${esc(r.variant ? r.variant.toUpperCase() : DASH)}</td><td>${frc(esc(r.path || DASH))}</td><td>${frc(src)}</td></tr>`;
}
export function frView(d, tk = {}, route = {}) {
  if (!d) return card('Form replies', '<p class="mut">Loading form replies</p>');
  if (d.failed) return card('Form replies', '<p class="mut">Could not load the form replies. They load again when you open this page.</p>');
  const m = mfState(tk);
  const all = arr(d.rows);
  const rows = frFilter(all, m);
  const s = frSummary(rows);
  const opt = (v, l, on) => `<option value="${esc(v)}"${on ? ' selected' : ''}>${esc(l)}</option>`;
  const statuses = [...new Set([...FR_STATUS.filter((x) => all.some((r) => r.status === x)), ...all.map((r) => r.status).filter((x) => x && !FR_STATUS.includes(x)), m.frstatus].filter(Boolean))];
  const variants = [...new Set([...all.map((r) => r.variant || 'none'), m.frvariant].filter(Boolean))].sort();
  const tests = all.filter((r) => r.test).length;
  const csvQ = [mfRangeQuery(tk), scopeQuery(route).slice(1), m.frstatus ? `status=${encodeURIComponent(m.frstatus)}` : '', m.frvariant ? `variant=${encodeURIComponent(m.frvariant)}` : '', m.frtest ? 'test=1' : ''].filter(Boolean).join('&');
  const filters = `<div class="mffilters"><label>Status <select data-frstatus>${opt('', 'All statuses', !m.frstatus)}${statuses.map((x) => opt(x, x, m.frstatus === x)).join('')}</select></label>
<label>Variant <select data-frvariant>${opt('', 'All variants', !m.frvariant)}${variants.map((x) => opt(x, x === 'none' ? 'None (/home)' : x.toUpperCase(), m.frvariant === x)).join('')}</select></label>
<label><input type="checkbox" data-frtest${m.frtest ? ' checked' : ''}> Show test${tests ? ` (${int(tests)})` : ''}</label>
<a class="btn sm" href="${esc(`${API_BASE}${API.macframesRepliesCsv}?${csvQ}`)}" download>Download CSV</a></div>`;
  const stats = `<div class="tkstats">${stat('Replies', int(s.replies))}${stat('Gave contact details', `${int(s.contact)}${s.contact_rate == null ? '' : ` <small class="mut">${s.contact_rate}%</small>`}`)}${stat('Qualified', `${int(s.qualified)}${s.qualified_rate == null ? '' : ` <small class="mut">${s.qualified_rate}%</small>`}`)}${stat('Not a fit', int(s.not_fit))}${stat('Booked', `${int(s.booked)}${s.booked_rate == null ? '' : ` <small class="mut">${s.booked_rate}% of qualified</small>`}`)}${stat('Partial (no contact yet)', int(s.partial))}</div>`;
  const cols = frCols(d.fields, rows);
  const table = rows.length ? `<div class="tkwrap frwrap"><table class="tktable tkstatic frtable"><thead><tr><th class="frlead">${frc('Name / email / phone')}</th><th>Time (Kelowna)</th><th>Status</th><th>Booked</th><th class="r">Score</th>${cols.map(([k, label]) => `<th class="frq${FR_WIDE.has(k) ? ' frwide' : ''}">${frc(esc(label))}</th>`).join('')}<th class="frwide">${frc('Last step / Ended')}</th><th>Variant</th><th>Page</th><th>Source / campaign</th></tr></thead><tbody>${rows.map((r) => frRow(r, cols)).join('')}</tbody></table></div>` : `<p class="mut tkempty">No form replies${all.length ? ' match these filters' : ' in this range'}${!m.frtest && tests ? ` (${int(tests)} test ${tests === 1 ? 'reply is' : 'replies are'} hidden)` : ''}</p>`;
  const drop = frDropoff(rows, d.questions);
  const dropCard = `<details class="frdrop"><summary>Drop-off by question</summary><div class="tkwrap"><table class="tktable"><thead><tr><th>Question</th><th class="r">Answered</th><th class="r">Stopped here</th><th class="r">% of starts</th></tr></thead><tbody>${drop.map((q) => `<tr><td>${q.n}. ${esc(q.label)}</td><td class="r">${int(q.answered)}</td><td class="r">${int(q.stopped)}</td><td class="r">${q.of_starts == null ? '' : `${q.of_starts}%`}</td></tr>`).join('')}</tbody></table></div><p class="mut">From the popup's saved sessions (every answer is saved from question 1). Not a fit ends on question 1 or 9 by design and is not counted as stopping.</p></details>`;
  return card('Form replies', `${filters}${stats}${table}${dropCard}<p class="mut">Every answer from the application popup, newest first. Times are Kelowna time. Scroll right to see every question's answer; a question a reply never had (old form or new) shows a dash. Test replies (test leads and Jon's own browsers) are hidden unless Show test is on.${d.capped ? ' This range has more replies than one read holds: pick a shorter range.' : ''}</p>`, `${int(rows.length)} of ${int(all.length)}`);
}

export function mfView(d = {}, tk = {}, replies = null, route = {}) {
  const t = d.totals || {};
  const ex = d.excluded || {};
  const left = [!d.filters?.bots && n0(ex.bots) ? `${int(ex.bots)} bot visits` : '', !d.filters?.team && n0(ex.team) ? `${int(ex.team)} team visits` : ''].filter(Boolean);
  const head = card('macframes.io visits', `${mfFilters(d, tk)}<div class="tkstats mftop">${stat('Clicks', int(t.visits))}${stat('Leads', int(t.leads))}${hintStat('CR', mfCr(t.leads, t.visits), 'leads / clicks')}${stat('Booked calls', int(t.booked))}${hintStat('CR', mfCr(t.booked, t.leads), 'booked / leads')}</div>
<p class="mut">Clicks = visits: one sitting (a new one after 30 minutes away). Times are Kelowna time. A lead sent the form. Booked = the lead really booked a call in Cal.com (Cal.com tells us); opening the thank-you page is not enough. A cancelled call is not booked${n0(t.cancelled) ? ` (cancelled in this range: ${int(t.cancelled)})` : ''}. ${left.length ? `Not counted: ${left.join(', ')}.` : 'Bots and team visits are not counted.'}${d.note ? ` ${esc(d.note)}` : ''}${n0(d.log_errors) ? ` Logging errors in this range: ${int(d.log_errors)}.` : ''}${d.capped ? ' This range has more visits than one read holds: the oldest are left out. Pick a shorter range.' : ''}</p>`);
  const daily = arr(d.daily);
  const days = card('Visits per day', daily.length ? `${mfBars(daily.map((x) => x.visits), daily.map((x) => `${x.date} (${int(x.visitors)} unique visitors)`), 'Visits per day')}<div class="tkaxis mut"><span>${esc(daily[0].date)}</span><span>${esc(daily[daily.length - 1].date)}</span></div>
<details><summary>Day by day numbers</summary><div class="tkwrap"><table class="tktable"><thead><tr><th>Day</th><th class="r">Visits</th><th class="r">Unique visitors</th></tr></thead><tbody>${[...daily].reverse().map((x) => `<tr><td>${esc(x.date)}</td><td class="r">${int(x.visits)}</td><td class="r">${int(x.visitors)}</td></tr>`).join('')}</tbody></table></div></details>` : '<p class="mut tkempty">No visits yet</p>');
  const bookDays = card('Leads and booked calls per day', daily.length ? `${mfBars(daily.map((x) => x.booked), daily.map((x) => `${x.date}: ${int(x.leads)} leads, ${int(x.booked)} booked`), 'Booked per day', 'booked')}<div class="tkaxis mut"><span>${esc(daily[0].date)}</span><span>${esc(daily[daily.length - 1].date)}</span></div>
<details><summary>Day by day numbers</summary><div class="tkwrap"><table class="tktable"><thead><tr><th>Day</th><th class="r">Leads</th><th class="r">Booked</th></tr></thead><tbody>${[...daily].reverse().map((x) => `<tr><td>${esc(x.date)}</td><td class="r">${int(x.leads)}</td><td class="r">${int(x.booked)}</td></tr>`).join('')}</tbody></table></div></details><p class="mut">Bars: Booked per day (the day the call was booked in Cal.com), for the leads of this range. Leads by the day they sent the form.${n0(d.booked_outside) ? ` ${int(d.booked_outside)} booked call${n0(d.booked_outside) === 1 ? ' was' : 's were'} booked outside the days shown (counted in the Booked tile).` : ''}</p>` : '<p class="mut tkempty">No visits yet</p>');
  const tm = d.time || {};
  const since = tm.since ? `Time on site is counted from ${esc(sinceTxt(tm.since))}: visits before that show "no data".` : 'Time on site is counted from the day it went live: visits before that show "no data".';
  // Each time tile says how many visits it is based on: only visits with time data count (no time row = "no data", never 0s).
  const based = (n, m) => `<small class="mut">${n0(m) ? `based on ${int(n)} of ${int(m)} visit${n0(m) === 1 ? '' : 's'}` : 'no visits'}</small>`;
  const tstat = (label, value, n, m) => `<div class="tkstat"><span class="mut">${esc(label)}</span><b>${value}</b>${based(n, m)}</div>`;
  const buckets = arr(tm.buckets);
  const timeCard = card('Time on site', `<div class="tkstats">${tstat('Average time on site', esc(fmtDur(tm.avg_ms)), tm.known, tm.visits)}${tstat('Median time on site', esc(fmtDur(tm.median_ms)), tm.known, tm.visits)}${tstat('Visits under 10 s', isNum(tm.under10_pct) ? `${tm.under10_pct}%` : 'no data', tm.known, tm.visits)}${tstat('Leads (median)', esc(fmtDur(tm.leads_median_ms)), tm.leads_known, tm.leads_visits)}${tstat('Not leads (median)', esc(fmtDur(tm.nonleads_median_ms)), tm.nonleads_known, tm.nonleads_visits)}</div>
<div class="tkwrap"><table class="tktable"><thead><tr><th>How long they stayed</th><th class="r">Visits</th><th class="r">Share</th></tr></thead><tbody>${buckets.map((b) => `<tr><td>${esc(b.label)}</td><td class="r">${int(b.n)}</td><td class="r">${n0(tm.known) ? `${Math.round((n0(b.n) / n0(tm.known)) * 1000) / 10}%` : ''}</td></tr>`).join('')}</tbody></table></div>
<p class="mut">Time on site = how long the page was open and on screen, added up over the pages of one visit (each page stops at 60 minutes). ${since} A visit whose page never sent its time (it closed at once, or no JavaScript ran) also shows "no data" and is left out of these numbers.</p>`);
  const timeDays = card('Time on site per day', daily.length ? `${mfBars(daily.map((x) => (x.avg_ms == null ? 0 : Math.round(x.avg_ms / 1000))), daily.map((x) => `${x.date}: average ${fmtDur(x.avg_ms)}, median ${fmtDur(x.median_ms)}`), 'Average time on site per day', 'seconds')}<div class="tkaxis mut"><span>${esc(daily[0].date)}</span><span>${esc(daily[daily.length - 1].date)}</span></div>
<details><summary>Day by day</summary><div class="tkwrap"><table class="tktable"><thead><tr><th>Day</th><th class="r">Visits</th><th class="r">With time</th><th class="r">Average</th><th class="r">Median</th></tr></thead><tbody>${[...daily].reverse().map((x) => `<tr><td>${esc(x.date)}</td><td class="r">${int(x.visits)}</td><td class="r">${int(x.timed)}</td><td class="r">${esc(fmtDur(x.avg_ms))}</td><td class="r">${esc(fmtDur(x.median_ms))}</td></tr>`).join('')}</tbody></table></div></details>` : '<p class="mut tkempty">No visits yet</p>');
  const funnel = card('Funnel', `<div class="tkwrap"><table class="tktable"><thead><tr><th>Step</th><th class="r">People</th><th class="r">vs step before</th><th class="r">vs visitors</th></tr></thead><tbody>${arr(d.funnel).map((s) => `<tr><td>${esc(s.label)}</td><td class="r">${int(s.n)}</td><td class="r">${pctTxt(s.rate)}</td><td class="r">${pctTxt(s.of_first)}</td></tr>`).join('')}</tbody></table></div><p class="mut">People = different visitors in the range. Video steps count the video at the top of the page. Lead and Booked here count people; the tiles above count leads (one person can send the form twice). Steps can be skipped (someone can fill in the form without watching), so a step can be bigger than the one before it.</p>`);
  const hours = arr(d.by_hour).length === 24 ? d.by_hour : Array(24).fill(0);
  const hourCard = card('Hour of day (Kelowna)', `${mfBars(hours, hours.map((_, h) => `${h}:00`), 'Visits by hour of day, Kelowna time')}<div class="tkaxis mut"><span>0:00</span><span>12:00</span><span>23:00</span></div>`);
  const wd = arr(d.by_weekday);
  const wdCard = card('Day of week', `<div class="tkwrap"><table class="tktable"><thead><tr>${wd.map((x) => `<th class="r">${esc(x.day)}</th>`).join('')}</tr></thead><tbody><tr>${wd.map((x) => `<td class="r">${int(x.visits)}</td>`).join('')}</tr></tbody></table></div><p class="mut">Visits by weekday, Kelowna time.</p>`);
  const recentRows = arr(d.recent).map((r) => `<tr><td>${esc(r.time)}</td><td>${esc(r.source)}${r.is_bot ? ' <small class="mut">bot</small>' : ''}${r.team ? ' <small class="mut">team</small>' : ''}</td><td>${esc(r.campaign || '')}</td><td>${esc([r.city, r.country].filter(Boolean).join(', ') || 'Unknown')}</td><td>${esc([r.device, r.browser, r.os].filter(Boolean).join(', '))}${r.new_visitor ? '' : ' <small class="mut">return</small>'}</td><td>${esc(arr(r.pages).join(' '))}</td><td class="r">${esc(fmtDur(r.time_ms))}</td><td>${esc([...new Set(arr(r.events))].map((e) => MF_EVENT_LABEL[e] || e).join(', '))}</td><td>${r.lead ? 'Yes' : 'No'}</td><td>${mfBookedTxt(r)}</td></tr>`).join('');
  const recent = card('Recent visits', recentRows ? `<div class="tkwrap"><table class="tktable"><thead><tr><th>Time (Kelowna)</th><th>Source</th><th>Campaign</th><th>Where</th><th>Device</th><th>Pages</th><th class="r">Time on site</th><th>What they did</th><th>Lead</th><th>Booked</th></tr></thead><tbody>${recentRows}</tbody></table></div><p class="mut">Newest 50 visits.</p>` : '<p class="mut tkempty">No visits yet</p>');
  const leadRows = arr(d.leads_list).map((l) => `<tr><td>${esc(l.time)}</td><td>${mfBookedTxt(l)}</td><td>${esc(l.source)}</td><td>${esc(l.campaign || '')}</td><td>${l.word ? `macframes.io/${esc(l.word)}` : ''}</td><td>${esc([l.city, l.country].filter(Boolean).join(', ') || 'Unknown')}</td></tr>`).join('');
  const leadsCard = card('Leads', leadRows ? `<div class="tkwrap"><table class="tktable"><thead><tr><th>Sent the form (Kelowna)</th><th>Booked</th><th>Source</th><th>Campaign</th><th>Video link</th><th>Where</th></tr></thead><tbody>${leadRows}</tbody></table></div><p class="mut">Newest 50 leads in the range. Names and emails are in the CRM.</p>` : '<p class="mut tkempty">No leads yet</p>');
  return `${head}${frView(replies, tk, route)}${leadsCard}${mfWordCard(d)}${bookDays}${timeCard}${days}${timeDays}${funnel}<div class="mfgrid">${mfTable('By source', d.by_source, 'Source')}${mfTable('By campaign', d.by_campaign, 'Campaign')}${mfTable('By country', d.by_country, 'Country (top 15)', (k) => esc(countryName(k)))}${mfTable('By device', d.by_device, 'Device')}${hourCard}${wdCard}</div>${recent}`;
}

// ---- Landing pages (#track/landing, src/tracklanding.js): clicks, leads and sales per landing page type ----
// "no data" (with the reason on hover) where Track has no source for a number, never 0. A type row opens to its links.
const LP_COLS = [['clicks', 'Clicks'], ['leads', 'Leads'], ['sales', 'Sales'], ['revenue', 'Sales $'], ['lead_pct', 'Click\u2192lead'], ['sale_pct', 'Click\u2192sale'], ['per_click', '$ per click']];
const lpNoData = (why) => `<span class="mut lpnodata" title="${esc(why || 'Track has no source for this number')}">no data</span>`;
export function lpCell(x, k, why = {}) {
  const v = x[k];
  if (v == null) {
    const base = k === 'lead_pct' ? ['leads', 'clicks'] : k === 'sale_pct' || k === 'per_click' ? ['sales', 'clicks'] : [k];
    const gone = base.find((b) => x[b] == null);
    if (gone || ['clicks', 'leads', 'sales', 'revenue'].includes(k)) return lpNoData(why[gone || k]);
    return 'n/a'; // no clicks to divide by
  }
  if (k === 'revenue' || k === 'per_click') return money(v);
  if (k === 'lead_pct' || k === 'sale_pct') return pct(v);
  return int(v);
}
function lpChart(types) {
  const shown = types.filter((t) => t.type !== 'none');
  const block = ([k, label]) => {
    const max = Math.max(...shown.map((t) => n0(t[k])), 1);
    const bars = shown.map((t) => `<div class="lpbar"><span class="lpname">${esc(t.label)}</span><span class="lptrack">${t[k] == null ? '' : `<span class="lpfill" style="width:${Math.max(1, Math.round((n0(t[k]) / max) * 100))}%"></span>`}</span><span class="lpval">${t[k] == null ? lpNoData(t.no_data?.[k]) : int(t[k])}</span></div>`).join('');
    return `<div class="lpblock" role="img" aria-label="${esc(label)} by landing page type"><h3>${esc(label)}</h3>${bars}</div>`;
  };
  return `<div class="lpchart">${[['clicks', 'Clicks'], ['leads', 'Leads'], ['sales', 'Sales']].map(block).join('')}</div>`;
}
// The no-link row (renewals and sales Track could not tie to a link, t_2fc16a7e94424c35) is pinned last with its own label
// and a line above it, and the header splits the total into "on links" + that row, so the rows add up to the header.
export const LP_NONE_LABEL = 'Renewals and sales with no tracked link';
export function lpSplit(types) {
  const r2 = (n) => Math.round(n * 100) / 100;
  const on = { sales: 0, revenue: 0 }, none = { sales: 0, revenue: 0 };
  for (const t of arr(types)) { const x = t.type === 'none' ? none : on; x.sales += n0(t.sales); x.revenue += n0(t.revenue); }
  on.revenue = r2(on.revenue); none.revenue = r2(none.revenue);
  return { on, none };
}
export function landingView(d = {}, tk = {}) {
  const all = arr(d.types);
  const types = [...all.filter((t) => t.type !== 'none'), ...all.filter((t) => t.type === 'none').map((t) => ({ ...t, label: LP_NONE_LABEL }))];
  if (!types.length) return card('Landing pages', empty('No clicks, leads or sales in this range'));
  const open = tk.lpopen || {};
  const head = `<tr><th>Landing page</th>${LP_COLS.map(([, l]) => `<th class="r">${esc(l)}</th>`).join('')}</tr>`;
  const rows = types.map((t) => {
    const on = !!open[t.type];
    const links = arr(t.links);
    const top = `<tr class="lptype${t.type === 'none' ? ' lpnone' : ''}" data-lptoggle="${esc(t.type)}"><td><button type="button" class="btn sm lpopen" data-lptoggle="${esc(t.type)}" aria-expanded="${on}">${on ? '\u25BE' : '\u25B8'} ${esc(t.label)}</button> <small class="mut">${int(links.length)} link${links.length === 1 ? '' : 's'}</small>${t.note ? `<br><small class="mut">${esc(t.note)}</small>` : ''}</td>${LP_COLS.map(([k]) => `<td class="r">${lpCell(t, k, t.no_data)}</td>`).join('')}</tr>`;
    if (!on) return top;
    const sub = links.map((l) => `<tr class="lplink"><td>${esc(l.label)}${l.title ? `<br><small class="mut">${esc(l.title)}</small>` : ''}${l.in_track === false ? '<br><small class="mut">not in Overview totals</small>' : ''}${l.note ? `<br><small class="mut">${esc(l.note)}</small>` : ''}</td>${LP_COLS.map(([k]) => `<td class="r">${lpCell(l, k, { ...t.no_data, ...(l.why || {}) })}</td>`).join('')}</tr>`).join('');
    return top + (sub || `<tr class="lplink"><td colspan="${LP_COLS.length + 1}" class="mut">No links in this range</td></tr>`);
  }).join('');
  const t = d.totals || {};
  const split = lpSplit(types);
  const na = arr(d.scope?.not_applicable);
  // Filters on: the same "not applicable" line on the chart as on the table (t_2fc16a7e94424c35, 12-13).
  const naText = na.length ? `Filtered: not applicable here (no platform or account): ${esc(na.join(', '))}; left out.` : '';
  const note = `Kept clicks only (team, bots and link checks left out, as on Overview). Sales use Track's attribution (last click, else the email lead or the buyer's own answer). Cancels are not sales. Click a type to see its links.${d.mf_note ? ` ${esc(d.mf_note)}` : ''}${naText ? ` ${naText}` : ''}`;
  return `${card('Landing pages compared', `${lpChart(types)}${naText ? `<p class="mut lpna">${naText}</p>` : ''}`)}${card('Landing pages', `<p class="mut">${note}</p><div class="tkwrap"><table class="tktable lptable"><thead>${head}</thead><tbody>${rows}</tbody></table></div>`,
    `<span class="mut">${int(t.track_clicks)} clicks as on Overview${n0(t.optin_visits) > 0 ? ` + ${int(t.optin_visits)} sign-up page visitors` : ''}${n0(t.clicks) - n0(t.optin_visits) > n0(t.track_clicks) ? ` + ${int(n0(t.clicks) - n0(t.optin_visits) - n0(t.track_clicks))} macframes.io` : ''} &middot; ${int(t.leads)} leads &middot; ${int(t.sales)} sales &middot; ${money(t.revenue)}${split.none.sales ? ` <span class="lpsplit">(On links ${int(split.on.sales)} sales / ${money(split.on.revenue)} + No tracked link ${int(split.none.sales)} / ${money(split.none.revenue)} (renewals, no source))</span>` : ''}</span>`)}`;
}

export function renderTrack(data, route, ui = {}, now = Date.now()) {
  const tk = tkState(ui);
  const r0 = route || { view: 'home' };
  const rg = rangeOf(tk.range === 'custom' ? r0 : tk); // Custom picked but not applied yet: links keep the applied (hash) range
  const r = { ...r0, ...rg }; // links keep the range like plat/acct
  let body;
  if (!data) body = card('', '<p class="mut">Loading Track</p>');
  else if (data.failed || data.signedOut) body = card('', `<p class="mut">${data.signedOut ? 'You are signed out.' : 'Could not load Track. It tries again when you open this page.'}</p>`);
  else if (r.view === 'platform') body = platformView(r.id, data.main || {}, tk, now, r);
  else if (r.view === 'piece') body = pieceView(data.main || {}, tk, data.skool, rg);
  else if (r.view === 'links') body = linksView(data.main || {}, r);
  else if (r.view === 'leads') body = leadsView(data.main || {}, r);
  else if (r.view === 'landing') body = landingView(data.main || {}, tk);
  else if (r.view === 'home' && filtersOn(r)) body = homeView(data.main || {}, data.skool, null, null, data.recent, r);
  else if (r.view === 'macframes') body = `${filtersOn(r) ? tabCrumb(r, 'macframes.io') : ''}${mfView(data.main || {}, tk, data.replies || { failed: true }, r)}`;
  else if (r.view === 'insights') body = `${filtersOn(r) ? tabCrumb(r, 'Insights') : ''}${insightsView(data, r)}`;
  else if (r.view === 'competitors') body = `${filtersOn(r) ? tabCrumb(r, 'Competitors') : ''}${competitorsView(data, tk, r)}`;
  else body = homeView(data.main || {}, data.skool, data.audit, data.mrr, data.recent, r);
  return `<div class="tkv2">${header(r, tk, data?.filters || tk.filterLists)}${body}</div>`;
}

// ---- events. reload(): re-read the view (after a range, filter or write); render(): redraw only. ----
export function trackClick(e, ui, { render, reload, send, go, copy }) {
  const tk = tkState(ui);
  const t = e.target;
  const range = t.closest('[data-tkrange]');
  const toHash = (next) => { const h = filterHash(globalThis.location?.hash || '#track', next); if (go && h !== globalThis.location?.hash) go(h); else reload(); }; // the range goes in the link
  if (range) { tk.range = range.dataset.tkrange; if (tk.range !== 'custom') toHash({ range: tk.range, from: '', to: '' }); else render(); return true; }
  if (t.closest('[data-tkapply]')) { if (tk.from && tk.to) toHash({ range: 'custom', from: tk.from, to: tk.to }); return true; }
  const lpt = t.closest('[data-lptoggle]');
  if (lpt) { tk.lpopen ||= {}; const k = lpt.dataset.lptoggle; tk.lpopen[k] = !tk.lpopen[k]; render(); return true; }
  const sort = t.closest('[data-tksort]');
  if (sort) {
    const k = sort.dataset.tksort;
    if (tk.sort === k) tk.dir = tk.dir === 'asc' ? 'desc' : 'asc'; else { tk.sort = k; tk.dir = k === 'title' ? 'asc' : 'desc'; }
    render(); return true;
  }
  const cp = t.closest('[data-tkcopy]');
  if (cp) {
    const was = cp.textContent || 'Copy';
    const say = (text) => { cp.textContent = text; setTimeout(() => { if (cp.isConnected) cp.textContent = was; }, 1500); };
    copy(cp.dataset.tkcopy).then(() => say('Copied'), () => say('Could not copy'));
    return true;
  }
  const cap = t.closest('[data-tkcap]');
  if (cap) {
    const slug = cap.dataset.tkcap, on = cap.dataset.on !== '1';
    const ask = typeof confirm === 'function' ? confirm : () => true;
    if (on && !ask(`Turn the email step ON for ${slug}? Visitors will be asked for an email before they reach Skool.`)) return true;
    cap.disabled = true;
    send('POST', SKOOL.capture, { slug, capture: on }).then((r) => { tk.msg = r.ok ? '' : `Could not save: ${r.error}`; reload(); });
    return true;
  }
  const seed = t.closest('[data-tkseed]');
  if (seed) { tk.comp.name = seed.dataset.tkseed; render(); return true; }
  const del = t.closest('[data-tkdel]');
  if (del) {
    const id = del.dataset.tkdel;
    del.disabled = true;
    send('DELETE', API.competitor(id)).then((r) => { tk.msg = r.ok ? '' : `Could not remove: ${r.error}`; reload(); });
    return true;
  }
  if (t.closest('a')) return true; // a link opens on its own
  const goEl = t.closest('[data-tkgo]');
  if (goEl) { go(goEl.dataset.tkgo); return true; }
  return false;
}

// The hash after a filter change: same tab, new query. A platform page or a piece opened under another platform goes
// back to Overview (the tab is one platform); an account opens its platform's page there.
export function filterHash(hash, next) {
  const r = trackRoute(hash);
  const f = { plat: r.plat, acct: r.acct, range: r.range, from: r.from, to: r.to, ...next };
  if (f.acct) f.plat = f.acct.split(':')[0];
  let base = String(hash || '').split('?')[0].replace(/^#\/?/, '') || 'track';
  if (r.view === 'piece' || (r.view === 'platform' && f.plat && f.plat !== r.id) || (r.view === 'platform' && 'plat' in next && !f.plat)) base = 'track';
  return `#${base}${filterQs(f)}`;
}
export function trackChange(e, ui, { reload, render, go }) {
  const tk = tkState(ui);
  const t = e.target;
  if (t.matches('[data-tkplat]') || t.matches('[data-tkacct]')) { if (go) go(filterHash(globalThis.location?.hash || '#track', { ...(tk.range === 'custom' ? {} : rangeOf(tk)), ...(t.matches('[data-tkplat]') ? { plat: t.value, acct: '' } : { acct: t.value }) })); return true; }
  if (t.matches('[data-tkftag]')) { tk.ftag = t.value; reload(); return true; }
  if (t.matches('[data-tkfformat]')) { tk.fformat = t.value; reload(); return true; }
  if (t.matches('[data-tkfposted]')) { tk.fposted = t.value; render(); return true; }
  if (t.matches('[data-mfsource]')) { mfState(tk).source = t.value; reload(); return true; }
  if (t.matches('[data-mfbots]')) { mfState(tk).bots = !!t.checked; reload(); return true; }
  if (t.matches('[data-mfteam]')) { mfState(tk).team = !!t.checked; reload(); return true; }
  if (t.matches('[data-frstatus]')) { mfState(tk).frstatus = t.value; render(); return true; }
  if (t.matches('[data-frvariant]')) { mfState(tk).frvariant = t.value; render(); return true; }
  if (t.matches('[data-frtest]')) { mfState(tk).frtest = !!t.checked; render(); return true; }
  return trackInput(e, ui);
}

// Typing in the date, tag or watch list fields lives in ui.tk, so a redraw keeps it.
export function trackInput(e, ui, piece) {
  const tk = tkState(ui);
  const t = e.target;
  if (t.matches('[data-tktag]')) {
    tk.tags ||= Object.fromEntries(TAG_KEYS.map((k) => [k, tagsOf(piece?.tags).find((x) => x.key === k)?.value || '']));
    tk.tags[t.dataset.tktag] = t.value;
    return true;
  }
  if (t.matches('[data-tkcomp]')) { tk.comp[t.dataset.tkcomp] = t.value; return true; }
  if (t.matches('[data-tkfrom]')) { tk.from = t.value; return true; }
  if (t.matches('[data-tkto]')) { tk.to = t.value; return true; }
  return false;
}

export function trackSubmit(e, ui, { send, reload, render }) {
  const tk = tkState(ui);
  const f = e.target;
  if (f.matches('[data-tktagform]')) {
    e.preventDefault();
    const tags = Object.fromEntries(TAG_KEYS.map((k) => [k, String(f.elements?.[k]?.value ?? tk.tags?.[k] ?? '').trim()]).filter(([, v]) => v));
    tk.msg = 'Saving';
    render();
    send('PATCH', API.pieceTags(f.dataset.tktagform), { tags }).then((r) => { tk.msg = r.ok ? 'Saved' : `Could not save: ${r.error}`; if (r.ok) tk.tags = null; reload(); });
    return true;
  }
  if (f.matches('[data-tkcompform]')) {
    e.preventDefault();
    const c = { name: tk.comp.name.trim(), platform: tk.comp.platform, channel_url: tk.comp.channel_url.trim() };
    if (!c.name) return true;
    send('POST', API.competitors, c).then((r) => {
      tk.msg = r.ok ? `Added ${c.name}` : `Could not add: ${r.error}`;
      if (r.ok) tk.comp = { name: '', platform: c.platform, channel_url: '' };
      reload();
    });
    return true;
  }
  return false;
}

// The no em dash check (UI copy rule), shared with the test: how many U+2014 characters a text has.
export const emDashes = (s) => String(s).split(String.fromCharCode(0x2014)).length - 1;
