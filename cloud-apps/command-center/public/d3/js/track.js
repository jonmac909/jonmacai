// Dashboard 3 Track page v2 (spec t_b186ff189c6741d1, "Page layout"): every platform's pieces, their tracking links and
// sales. Routes: #track (home), #track/<platform> (yt, ig, tt, li, fb, x, th or any code in the data), #track/piece/<id>,
// #track/insights, #track/competitors. Plain ES module: the shell (app.js) loads the data with trackLoad and draws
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
};

export const PLATFORMS = [['yt', 'YouTube'], ['ig', 'Instagram'], ['tt', 'TikTok'], ['li', 'LinkedIn'], ['fb', 'Facebook'], ['x', 'X'], ['th', 'Threads']];
const LABEL = Object.fromEntries(PLATFORMS);
const ALIAS = { youtube: 'yt', instagram: 'ig', tiktok: 'tt', linkedin: 'li', facebook: 'fb', twitter: 'x', threads: 'th' };
export const SEED = ['Jay', 'Nick', 'Duncan', 'Jack', 'Chase', 'Joseph', 'Zane', 'Robo'];
export const RANGES = [['7d', '7 days'], ['30d', '30 days'], ['90d', '90 days'], ['all', 'All time'], ['custom', 'Custom']];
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
export function trackRoute(hash) {
  const parts = String(hash || '').replace(/^#\/?/, '').split('/').map((p) => { try { return decodeURIComponent(p); } catch { return ''; } });
  if (String(parts[0] || '').toLowerCase() !== 'track') return { view: 'home' };
  const a = String(parts[1] || '').toLowerCase();
  if (!a) return { view: 'home' };
  if (a === 'insights' || a === 'competitors') return { view: a };
  if (a === 'piece') return /^[\w-]{1,64}$/.test(parts[2] || '') ? { view: 'piece', id: parts[2] } : { view: 'home' };
  const code = codeOf(a);
  return code ? { view: 'platform', id: code } : { view: 'home' };
}

// ---- UI state (kept in S.ui.tk so a redraw keeps it) ----
export const tkState = (ui) => (ui.tk ||= { range: '7d', from: '', to: '', sort: '', dir: 'desc', ftag: '', fformat: '', fposted: '', comp: { name: '', platform: 'yt', channel_url: '' }, tags: null, msg: '' });

export function rangeQuery(tk) {
  if (tk.range === 'custom' && /^\d{4}-\d{2}-\d{2}$/.test(tk.from) && /^\d{4}-\d{2}-\d{2}$/.test(tk.to)) return `range=custom&from=${tk.from}&to=${tk.to}`;
  return `range=${tk.range === 'custom' ? '7d' : encodeURIComponent(tk.range || '7d')}`;
}

// What one load reads: the key changes when the view, the range or a server-side filter changes.
export function trackPaths(route, tk) {
  const q = rangeQuery(tk);
  if (route.view === 'platform') {
    const f = [q, tk.ftag ? `tag=${encodeURIComponent(tk.ftag)}` : '', tk.fformat ? `format=${encodeURIComponent(tk.fformat)}` : ''].filter(Boolean).join('&');
    return { main: `${API.platform(route.id)}?${f}` };
  }
  if (route.view === 'piece') return { main: `${API.piece(route.id)}?${q}` };
  if (route.view === 'insights') return { main: API.insights, outliers: API.outliers, collectors: API.collectors };
  if (route.view === 'competitors') return { main: API.competitors, outliers: API.outliers };
  return { main: `${API.home}?${q}` };
}
export const trackKey = (route, tk) => JSON.stringify(trackPaths(route, tk));

// Reads every path of the view at once. Answers: { key, main, outliers?, collectors? }, { failed } on a failed main read,
// { signedOut } when the session ended. A failed side read (outliers, collectors) reads as { failed: true } in its slot.
export async function trackLoad(route, tk, getJson) {
  const paths = trackPaths(route, tk);
  const out = { key: trackKey(route, tk) };
  await Promise.all(Object.entries(paths).map(async ([slot, path]) => {
    try {
      const r = await getJson(`${API_BASE}${path}`);
      if (r.signedOut) out.signedOut = true;
      else out[slot] = r.body && r.body.ok !== false ? r.body : { failed: true, error: r.body?.error || '' };
    } catch (err) {
      out[slot] = { failed: true, error: err.message };
    }
  }));
  if (out.main?.failed) out.failed = true;
  return out;
}

// ---- numbers ----
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const n0 = (v) => (isNum(v) ? v : Number(v) || 0);
export const int = (v) => new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(n0(v));
export const money = (v) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: n0(v) % 1 ? 2 : 0, maximumFractionDigits: 2 }).format(n0(v));
export const pct = (v) => (isNum(v) ? `${Math.round(v * 10) / 10}%` : 'n/a');
export const dur = (s) => (isNum(s) && s >= 0 ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}` : 'n/a');
export const rpm = (rev, views) => (n0(views) > 0 ? money(Math.round((n0(rev) / n0(views)) * 100000) / 100) : 'n/a');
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
    if (k === 'rpm') return n0(p.views) > 0 ? n0(p.revenue) / n0(p.views) : -1;
    if (k === 'ctr' || k === 'avd') return isNum(p[k]) ? p[k] : -1;
    return n0(p[k]);
  };
  const keys = ['revenue', 'clicks', 'views'];
  const order = sort && sort !== 'rank' ? [sort, ...keys.filter((k) => k !== sort)] : keys;
  return [...(rows || [])].sort((a, b) => {
    for (const [i, k] of order.entries()) {
      const x = val(a, k); const y = val(b, k);
      if (x === y) continue;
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
const totalsRow = (t = {}) => `<div class="tkstats">${stat('Views', int(t.views))}${stat('Clicks', int(t.clicks))}${stat('Joins', int(t.joins))}${stat('Upsells', int(t.upsells))}${stat('Revenue', money(t.revenue))}</div>`;
const card = (title, body, extra = '') => `<section class="card tkcard">${title ? `<div class="hd"><h2>${esc(title)}</h2>${extra ? `<span class="sp">${extra}</span>` : ''}</div>` : ''}${body}</section>`;
const empty = (text = 'No data yet') => `<p class="mut tkempty">${esc(text)}</p>`;
const arr = (v) => (Array.isArray(v) ? v : []);
const textOf = (x) => (typeof x === 'string' ? x : x?.text || x?.issue || x?.summary || x?.note || x?.title || '');

// ---- header: tabs and the date range ----
function header(route, tk) {
  const tab = (href, label, on) => `<a class="btn sm${on ? ' on' : ''}" href="${href}"${on ? ' aria-current="page"' : ''}>${esc(label)}</a>`;
  const home = route.view === 'home' || route.view === 'platform' || route.view === 'piece';
  const usesRange = home;
  const ranges = RANGES.map(([k, l]) => `<button type="button" data-tkrange="${k}" aria-pressed="${tk.range === k}">${esc(l)}</button>`).join('');
  const custom = usesRange && tk.range === 'custom'
    ? `<div class="tkcustom"><label>From <input type="date" data-tkfrom value="${esc(tk.from)}"></label><label>To <input type="date" data-tkto value="${esc(tk.to)}"></label><button type="button" class="btn sm" data-tkapply>Apply</button></div>`
    : '';
  return `<div class="tkhead"><h1>Track</h1><p class="mut">Views, clicks, joins, upsells and revenue for every piece, on every platform. <a href="#track-old">Old Track page</a></p></div>
<div class="tkbarrow"><nav class="tktabs" aria-label="Track">${tab('#track', 'Overview', home)}${tab('#track/insights', 'Insights', route.view === 'insights')}${tab('#track/competitors', 'Competitors', route.view === 'competitors')}</nav>${usesRange ? `<div class="seg tkrange" role="group" aria-label="Date range">${ranges}</div>` : ''}</div>${custom}`;
}

// ---- views ----
function homeView(body) {
  const rows = arr(body.platforms);
  const seen = new Map(rows.map((p) => [codeOf(p.platform || p.code), p]));
  const codes = [...PLATFORMS.map(([c]) => c), ...[...seen.keys()].filter((c) => c && !LABEL[c])];
  const tiles = codes.map((c) => {
    const p = seen.get(c) || {};
    const name = p.name || platformLabel(c);
    return `<button type="button" class="card tktile" data-tkgo="track/${esc(c)}" aria-label="Open ${esc(name)}">
<span class="hd"><h2>${esc(name)}</h2><span class="sp mut">${p.pieces != null ? `${int(p.pieces)} pieces` : ''}</span></span>
<span class="tkmini"><span><b>${int(p.views)}</b> views</span><span><b>${int(p.clicks)}</b> clicks</span><span><b>${int(p.joins)}</b> joins</span><span><b>${int(p.upsells)}</b> upsells</span><span><b>${money(p.revenue)}</b> revenue</span></span>
${sparkline(p.trend)}</button>`;
  }).join('');
  return `${card('All platforms', totalsRow(body.totals))}<div class="tktiles">${tiles}</div>`;
}

function platformView(code, body, tk, now) {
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
  const cols = [['title', 'Piece'], ['posted', 'Posted'], ['', 'Tags'], ['views', 'Views'], ...(yt ? [['ctr', 'CTR'], ['avd', 'AVD']] : []), ['clicks', 'Clicks'], ['joins', 'Joins'], ['upsells', 'Upsells'], ['revenue', 'Revenue'], ['rpm', 'Rev / 1K views']];
  const th = cols.map(([k, l]) => {
    if (!k) return `<th>${l}</th>`;
    const on = tk.sort === k;
    const arrow = on ? (tk.dir === 'asc' ? ' &#9650;' : ' &#9660;') : '';
    return `<th class="${k === 'title' || k === 'posted' ? '' : 'r'}"${on ? ` aria-sort="${tk.dir === 'asc' ? 'ascending' : 'descending'}"` : ''}><button type="button" class="tksort" data-tksort="${k}">${esc(l)}${arrow}</button></th>`;
  }).join('');
  const rows = shown.map((p) => {
    const thumb = safeUrl(p.thumbnail || p.thumb);
    return `<tr data-tkgo="track/piece/${esc(p.id)}">
<td class="tkpiece">${thumb ? `<img class="tkthumb" src="${esc(thumb)}" alt="" loading="lazy">` : '<span class="tkthumb none"></span>'}<span class="tkt">${esc(p.title || 'Untitled')}</span></td>
<td class="nowrap">${esc(day(p.posted_at))}</td><td>${tagPills(p.tags)}</td><td class="r">${int(p.views)}</td>
${yt ? `<td class="r">${pct(p.ctr)}</td><td class="r">${dur(p.avd)}</td>` : ''}
<td class="r">${int(p.clicks)}</td><td class="r">${int(p.joins)}</td><td class="r">${int(p.upsells)}</td><td class="r">${money(p.revenue)}</td><td class="r">${rpm(p.revenue, p.views)}</td></tr>`;
  }).join('');
  const table = shown.length
    ? `<div class="tkwrap"><table class="tktable"><thead><tr>${th}</tr></thead><tbody>${rows}</tbody></table></div>`
    : empty(all.length ? 'No pieces match these filters' : 'No data yet');
  const name = body.platform?.name || body.name || platformLabel(code);
  return `<p class="tkcrumb"><a href="#track">All platforms</a> / ${esc(name)}</p>${card(name, totalsRow(body.kpis || body.totals))}${card('Pieces', `${filters}${table}`, `<span class="mut">${int(shown.length)} of ${int(all.length)}</span>`)}`;
}

function pieceView(body, tk) {
  const p = body.piece || {};
  const f = body.funnel || p;
  const plat = codeOf(p.platform);
  const yt = plat === 'yt';
  const link = safeUrl(p.link?.url || body.link?.url || (typeof p.link === 'string' ? p.link : '') || p.short_url || (p.short_code ? `https://jonmac.ai/go/${p.short_code}` : ''));
  const funnel = [['Views', int(f.views)], ...(yt || isNum(f.ctr) ? [['CTR', pct(f.ctr)]] : []), ...(yt || isNum(f.avd) ? [['AVD', dur(f.avd)]] : []), ['Clicks', int(f.clicks)], ['Joins', int(f.joins)], ['Upsells', int(f.upsells)], ['Revenue', money(f.revenue)]];
  const steps = funnel.map(([l, v]) => `<div class="tkstep"><span class="mut">${l}</span><b>${v}</b></div>`).join('<span class="tkarrow" aria-hidden="true">&#8250;</span>');
  const tags = tk.tags || Object.fromEntries(TAG_KEYS.map((k) => [k, tagsOf(p.tags).find((t) => t.key === k)?.value || '']));
  const tagForm = `<form class="tktagform" data-tktagform="${esc(p.id)}">${TAG_KEYS.map((k) => `<label>${TAG_LABEL[k]} <input name="${k}" data-tktag="${k}" value="${esc(tags[k] || '')}" maxlength="60"></label>`).join('')}<button type="submit" class="btn sm pri">Save tags</button>${tk.msg ? `<span class="mut tkmsg">${esc(tk.msg)}</span>` : ''}</form>`;
  const url = safeUrl(p.url);
  const linkBox = link
    ? `<div class="tklink"><code>${esc(link)}</code><button type="button" class="btn sm" data-tkcopy="${esc(link)}">Copy</button></div>`
    : empty('No tracking link yet');
  const meta = [platformLabel(plat), day(p.posted_at), p.format].filter(Boolean).join(', ');
  return `<p class="tkcrumb"><a href="#track">All platforms</a>${plat ? ` / <a href="#track/${esc(plat)}">${esc(platformLabel(plat))}</a>` : ''} / ${esc(p.title || 'Piece')}</p>
${card(p.title || 'Piece', `<p class="mut">${esc(meta)}${url ? ` <a href="${esc(url)}" target="_blank" rel="noopener">Open post</a>` : ''}</p><div class="tkfunnel">${steps}</div>`)}
${card('Day by day', dayChart(body.daily))}
${card('Tracking link', linkBox)}
${card('Tags', tagForm)}`;
}

const isLive = (c) => ['live', 'ok', 'ready', 'running', 'connected'].includes(String(c.status || (c.live ? 'live' : '')).toLowerCase());
const isBad = (kind) => /not|bad|weak|fail/.test(String(kind || ''));
// API health is counts ({ pieces_without_link, sales_no_source }) or a list of { text, severity }: both read as a list.
function healthList(h) {
  if (Array.isArray(h)) return h;
  if (!h || typeof h !== 'object') return [];
  const out = [];
  if (n0(h.pieces_without_link) > 0) out.push({ text: `${int(h.pieces_without_link)} pieces have no tracking link`, severity: 'high' });
  if (n0(h.sales_no_source) > 0) out.push({ text: `${int(h.sales_no_source)} sales have no source`, severity: 'warn' });
  return out;
}
function insightsView(d) {
  const body = d.main || {};
  const ins = arr(body.insights).filter((x) => !['health', 'trend', 'outlier'].includes(x?.kind)).map((x) => ({ text: textOf(x), kind: x?.kind || '' })).filter((x) => x.text);
  const insHtml = ins.length ? `<ul class="tklist">${ins.map((x) => `<li>${x.kind ? `<span class="pill ${isBad(x.kind) ? 'bad' : 'ok'}">${isBad(x.kind) ? 'Not working' : 'Works'}</span> ` : ''}${esc(x.text)}</li>`).join('')}</ul>` : empty('No insights yet');
  const health = [...healthList(body.health), ...arr(body.insights).filter((x) => x?.kind === 'health')].map((x) => ({ text: textOf(x), sev: x?.severity || '' })).filter((x) => x.text);
  const hard = (s) => s === 'high' || s === 'bad';
  const healthHtml = health.length ? `<ul class="tklist">${health.map((x) => `<li><span class="pill ${hard(x.sev) ? 'bad' : 'warn'}">${hard(x.sev) ? 'Fix' : 'Check'}</span> ${esc(x.text)}</li>`).join('')}</ul>` : empty('No tracking issues');
  const col = d.collectors || {};
  const cols = arr(col.collectors);
  const colHtml = col.failed ? empty('Could not read the collectors') : cols.length
    ? `<ul class="tklist">${cols.map((c) => `<li><span class="pill ${isLive(c) ? 'ok' : 'bad'}">${isLive(c) ? 'Live' : 'Blocked'}</span> <b>${esc(c.name || platformLabel(codeOf(c.platform)) || 'Collector')}</b>${!isLive(c) && c.reason ? ` <span class="mut">${esc(c.reason)}</span>` : ''}${c.last_run ? ` <span class="mut">Last run ${esc(day(c.last_run))}</span>` : ''}</li>`).join('')}</ul>`
    : empty('No collectors yet');
  return `${card('Daily insights', insHtml, body.date ? `<span class="mut">${esc(body.date)}</span>` : '')}${card('Tracking health', healthHtml)}${outlierCards(d.outliers)}${card('Collectors', colHtml)}`;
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

function competitorsView(d, tk) {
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
${missing.length ? `<p class="mut tkseeds">Starting list, not added yet: ${missing.map((s) => `<button type="button" class="btn sm" data-tkseed="${esc(s)}">${esc(s)}</button>`).join(' ')}</p>` : ''}`;
  return `${card('Watch list', `${watch}${form}`, `<span class="mut">${int(rows.length)} creators</span>`)}${outlierCards(d.outliers)}`;
}

// data: the trackLoad answer for this route (null while it loads). ui: S.ui. now: for the Posted filter.
export function renderTrack(data, route, ui = {}, now = Date.now()) {
  const tk = tkState(ui);
  const r = route || { view: 'home' };
  let body;
  if (!data) body = card('', '<p class="mut">Loading Track</p>');
  else if (data.failed || data.signedOut) body = card('', `<p class="mut">${data.signedOut ? 'You are signed out.' : 'Could not load Track. It tries again when you open this page.'}</p>`);
  else if (r.view === 'platform') body = platformView(r.id, data.main || {}, tk, now);
  else if (r.view === 'piece') body = pieceView(data.main || {}, tk);
  else if (r.view === 'insights') body = insightsView(data);
  else if (r.view === 'competitors') body = competitorsView(data, tk);
  else body = homeView(data.main || {});
  return `<div class="tkv2">${header(r, tk)}${body}</div>`;
}

// ---- events. reload(): re-read the view (after a range, filter or write); render(): redraw only. ----
export function trackClick(e, ui, { render, reload, send, go, copy }) {
  const tk = tkState(ui);
  const t = e.target;
  const range = t.closest('[data-tkrange]');
  if (range) { tk.range = range.dataset.tkrange; if (tk.range !== 'custom') reload(); else render(); return true; }
  if (t.closest('[data-tkapply]')) { if (tk.from && tk.to) reload(); return true; }
  const sort = t.closest('[data-tksort]');
  if (sort) {
    const k = sort.dataset.tksort;
    if (tk.sort === k) tk.dir = tk.dir === 'asc' ? 'desc' : 'asc'; else { tk.sort = k; tk.dir = k === 'title' ? 'asc' : 'desc'; }
    render(); return true;
  }
  const cp = t.closest('[data-tkcopy]');
  if (cp) {
    const say = (text) => { cp.textContent = text; setTimeout(() => { if (cp.isConnected) cp.textContent = 'Copy'; }, 1500); };
    copy(cp.dataset.tkcopy).then(() => say('Copied'), () => say('Could not copy'));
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

export function trackChange(e, ui, { reload, render }) {
  const tk = tkState(ui);
  const t = e.target;
  if (t.matches('[data-tkftag]')) { tk.ftag = t.value; reload(); return true; }
  if (t.matches('[data-tkfformat]')) { tk.fformat = t.value; reload(); return true; }
  if (t.matches('[data-tkfposted]')) { tk.fposted = t.value; render(); return true; }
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
