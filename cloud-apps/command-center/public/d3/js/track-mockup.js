// Track mock-up (#track-mockup, card t_b35664e7bb4f4dd5): a preview of the RevTrack parts Track lacks, drawn on Track's
// real numbers. Read-only: it only GETs the same /dashboard/api/track2/* paths Track reads, and it writes nothing.
// Anything that is not real data carries an "Example" pill. The live Track page (track.js) is not touched.

import { esc } from './util.js';
import { API, API_BASE, int, money, crPct, platformLabel, codeOf, sparkline } from './track.js';

export const MOCK_RANGES = [['7d', '7 days'], ['30d', '30 days'], ['90d', '90 days']];
// Example targets for each funnel step (not measured yet): a step under its target is a leak.
export const TARGETS = { click: 1, sale: 3, upsell: 20 };
export const mockState = (ui) => (ui.tm ||= { range: '30d', ask: '', answer: null });

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const n0 = (v) => (isNum(v) ? v : Number(v) || 0);
const arr = (v) => (Array.isArray(v) ? v : []);
const rate = (a, b) => (n0(b) > 0 ? (n0(a) / n0(b)) * 100 : null);
const p1 = (v) => (isNum(v) ? `${v.toFixed(v < 1 ? 2 : 1)}%` : 'n/a');
const EX = '<span class="pill warn tkex">Example</span>';
const REAL = '<span class="pill ok">Real</span>';
const EXT = '<span class="pill warn tkex">Example target</span>';
const card = (title, tag, body, sub = '') => `<section class="card tkcard"><div class="hd"><h2>${esc(title)}</h2><span class="sp">${tag}</span></div>${sub ? `<p class="mut">${sub}</p>` : ''}${body}</section>`;
const stat = (label, value) => `<div class="tkstat"><span class="mut">${esc(label)}</span><b>${value}</b></div>`;

// ---- reads: Track's home, then each platform's pieces (for the revenue ranking) ----
export function mockPaths(tm) {
  const q = `range=${encodeURIComponent(tm.range)}`;
  return { home: `${API.home}?${q}`, platform: (code) => `${API.platform(code)}?${q}&sort=revenue` };
}
export async function mockLoad(tm, getJson) {
  const paths = mockPaths(tm);
  const out = { range: tm.range, pieces: [] };
  try {
    const h = await getJson(`${API_BASE}${paths.home}`);
    if (h.signedOut) return { signedOut: true };
    if (!h.body || h.body.ok === false) return { failed: true };
    out.home = h.body;
  } catch { return { failed: true }; }
  const codes = arr(out.home.platforms).map((p) => p.code || codeOf(p.platform)).filter((c) => c && c !== 'other');
  await Promise.all(codes.map(async (c) => {
    try {
      const r = await getJson(`${API_BASE}${paths.platform(c)}`);
      if (r.body?.ok !== false) out.pieces.push(...arr(r.body?.pieces).map((p) => ({ ...p, platform: p.platform || c })));
    } catch { /* a platform that fails just drops out of the ranking */ }
  }));
  return out;
}

// ---- the numbers each part needs, from the real reads ----
export function rankByRevenue(pieces, n = 10) {
  return arr(pieces).filter((p) => n0(p.revenue) > 0).sort((a, b) => n0(b.revenue) - n0(a.revenue) || n0(b.joins) - n0(a.joins)).slice(0, n);
}
export function sources(home) {
  const rows = arr(home?.platforms).map((p) => ({ code: p.code || codeOf(p.platform), name: p.name || platformLabel(p.code || codeOf(p.platform)), views: p.views, clicks: n0(p.clicks), joins: n0(p.joins), revenue: n0(p.revenue), trend: p.trend }));
  const total = rows.reduce((s, r) => s + r.revenue, 0);
  return rows.map((r) => ({ ...r, share: total > 0 ? (r.revenue / total) * 100 : 0 })).sort((a, b) => b.revenue - a.revenue || b.joins - a.joins || b.clicks - a.clicks);
}
// Views > clicks > sales > upsells. The leak is the step furthest under its example target.
export function funnel(t = {}, wired = {}) {
  const steps = [
    { key: 'click', label: 'Views to clicks', from: 'Views', to: 'Clicks', a: n0(t.clicks), b: t.views },
    { key: 'sale', label: 'Clicks to sales', from: 'Clicks', to: 'Sales', a: n0(t.joins), b: n0(t.clicks) },
    { key: 'upsell', label: 'Sales to upsells', from: 'Sales', to: 'Upsells', a: n0(t.upsells), b: n0(t.joins), off: !wired?.upsells },
  ].map((s) => ({ ...s, rate: s.off ? null : rate(s.a, s.b), target: TARGETS[s.key] }));
  const scored = steps.filter((s) => isNum(s.rate));
  const leak = scored.length ? scored.reduce((w, s) => (s.rate / s.target < w.rate / w.target ? s : w)) : null;
  return steps.map((s) => ({ ...s, leak: !!leak && s === leak && s.rate < s.target, under: isNum(s.rate) && s.rate < s.target }));
}

// ---- parts ----
function header(tm) {
  const btn = MOCK_RANGES.map(([k, l]) => `<button type="button" data-tmrange="${k}" aria-pressed="${tm.range === k}">${esc(l)}</button>`).join('');
  return `<div class="tkhead"><h1>Track mock-up</h1>
<p class="mut">A preview of what Track could add. Numbers marked ${REAL} come from Track right now. Anything marked ${EX} is made up, just to show you the idea. Nothing on this page saves or changes anything. <a href="#track">Back to Track</a></p></div>
<div class="tkbarrow"><div class="seg tkrange" role="group" aria-label="Date range">${btn}</div></div>`;
}

function keptPart(home) {
  const t = home.totals || {};
  const tiles = sources(home).filter((s) => s.code !== 'other').map((s) => `<div class="tmtile"><b>${esc(s.name)}</b><span class="mut">${s.views == null ? 'n/a' : int(s.views)} views, ${int(s.clicks)} clicks, ${int(s.joins)} sales, ${money(s.revenue)}</span>${sparkline(s.trend)}</div>`).join('');
  return card('What Track shows today', REAL, `<div class="tkstats">${stat('Views', t.views == null ? 'n/a' : int(t.views))}${stat('Clicks', int(t.clicks))}${stat('Leads', int(t.leads))}${stat('Sales', int(t.joins))}${stat('Sales CR', crPct(t.joins, t.clicks))}${stat('Revenue', money(t.revenue))}</div>${tiles ? `<div class="tmtiles">${tiles}</div>` : ''}`,
    'Same totals and platform tiles you see on the Track overview. These stay as they are.');
}

const EX_PIECES = [
  { title: 'I let AI run my business for 30 days', platform: 'yt', views: 41200, clicks: 610, joins: 14, revenue: 1260 },
  { title: '3 agents that save me 10 hours a week', platform: 'yt', views: 18800, clicks: 240, joins: 6, revenue: 540 },
  { title: 'Reel: the one prompt I use every day', platform: 'ig', views: 92000, clicks: 130, joins: 2, revenue: 18 },
];
function contentPart(pieces) {
  const real = rankByRevenue(pieces);
  const rows = real.length ? real : EX_PIECES;
  const per1k = (p) => (n0(p.views) > 0 ? money(Math.round((n0(p.revenue) / n0(p.views)) * 100000) / 100) : 'n/a');
  const body = `<div class="tkwrap"><table class="tktable tkstatic"><thead><tr><th>#</th><th>Piece</th><th>Where</th><th class="r">Views</th><th class="r">Clicks</th><th class="r">Sales</th><th class="r">Revenue</th><th class="r">$ per 1k views</th></tr></thead><tbody>
${rows.map((p, i) => `<tr><td>${i + 1}</td><td class="tkpiece">${p.id != null ? `<a href="#track/piece/${encodeURIComponent(p.id)}">${esc(p.title || 'Untitled')}</a>` : esc(p.title)}</td><td>${esc(platformLabel(p.platform))}</td><td class="r">${p.views == null ? 'n/a' : int(p.views)}</td><td class="r">${int(p.clicks)}</td><td class="r">${int(p.joins)}</td><td class="r"><b>${money(p.revenue)}</b></td><td class="r">${per1k(p)}</td></tr>`).join('')}
</tbody></table></div>`;
  return card('Content ranked by money made', real.length ? REAL : EX, body,
    real.length ? 'Every piece with a sale tied to it, most money first, so you can see what actually pays.' : 'No piece has a sale tied to it in this range yet, so these rows are made up to show you the layout.');
}

function sourcePart(home) {
  const rows = sources(home);
  if (!rows.length) return card('Sales by source', REAL, '<p class="mut tkempty">No sources in this range.</p>');
  const body = `<div class="tkwrap"><table class="tktable tkstatic"><thead><tr><th>Source</th><th class="r">Clicks</th><th class="r">Sales</th><th class="r">Sales CR</th><th class="r">Revenue</th><th>Share of revenue</th></tr></thead><tbody>
${rows.map((r) => `<tr><td>${esc(r.name)}</td><td class="r">${int(r.clicks)}</td><td class="r">${int(r.joins)}</td><td class="r">${crPct(r.joins, r.clicks)}</td><td class="r">${money(r.revenue)}</td><td><span class="tmbar"><i style="width:${Math.round(r.share)}%"></i></span> <small class="mut">${Math.round(r.share)}%</small></td></tr>`).join('')}
</tbody></table></div>`;
  return card('Sales by source', REAL, body, "Where your buyers came from. Other means a sale we couldn't tie to a link.");
}

function funnelPart(home) {
  const steps = funnel(home.totals, home.wired);
  const t = home.totals || {};
  const box = (label, v) => `<div class="tmstep"><span class="mut">${esc(label)}</span><b>${v == null ? 'n/a' : int(v)}</b></div>`;
  const arrow = (s) => `<div class="tmarrow${s.leak ? ' leak' : ''}"><b>${s.off ? 'not connected' : p1(s.rate)}</b><small class="mut">target ${s.target}%</small>${EXT}${s.leak ? '<span class="pill bad">Leak</span>' : s.under ? '<span class="pill warn">Under</span>' : isNum(s.rate) ? '<span class="pill ok">OK</span>' : ''}</div>`;
  const flow = `<div class="tmfunnel">${box('Views', t.views)}${arrow(steps[0])}${box('Clicks', t.clicks)}${arrow(steps[1])}${box('Sales', t.joins)}${arrow(steps[2])}${box('Upsells', home.wired?.upsells ? t.upsells : null)}</div>`;
  const leak = steps.find((s) => s.leak);
  const say = leak ? `<p><b>Biggest leak: ${esc(leak.label.toLowerCase())}.</b> ${p1(leak.rate)} against a ${leak.target}% target. Fix this step first, before you make more content.</p>` : '<p>No step is under its target in this range.</p>';
  const per = sources(home).filter((r) => r.code !== 'other' && (r.clicks || n0(r.views))).map((r) => {
    const fs = funnel({ views: r.views, clicks: r.clicks, joins: r.joins }, {}).slice(0, 2);
    const l = fs.find((s) => s.leak);
    return `<tr><td>${esc(r.name)}</td><td class="r">${p1(fs[0].rate)}</td><td class="r">${p1(fs[1].rate)}</td><td>${l ? `<span class="pill bad">${esc(l.label)}</span>` : '<span class="pill ok">OK</span>'}</td></tr>`;
  }).join('');
  const table = per ? `<div class="tkwrap"><table class="tktable tkstatic"><thead><tr><th>Source</th><th class="r">Views to clicks</th><th class="r">Clicks to sales</th><th>Leak ${EXT}</th></tr></thead><tbody>${per}</tbody></table></div>` : '';
  return card('Funnel and leaks', `${REAL} ${EX}`, `${flow}${say}${table}`, `Real counts. The targets (${TARGETS.click}% click, ${TARGETS.sale}% sale, ${TARGETS.upsell}% upsell) are examples until you set your own.`);
}

// 14 days, oldest first. v = view, c = click, e = email, j = joined Skool, u = upsell.
const EX_LEADS = [
  { who: 'Lead 1 (YouTube)', heat: 'hot', days: '......v.c.ce.j.' },
  { who: 'Lead 2 (Instagram)', heat: 'hot', days: '.........cc.ec.' },
  { who: 'Lead 3 (YouTube)', heat: 'warm', days: '..c....e......' },
  { who: 'Lead 4 (TikTok)', heat: 'cold', days: 'c.............' },
];
const MARK = { v: ['Viewed', 'v'], c: ['Clicked a link', 'c'], e: ['Gave email', 'e'], j: ['Joined Skool', 'j'], u: ['Upsell', 'u'] };
function leadPart() {
  const heat = { hot: 'bad', warm: 'warn', cold: '' };
  const rows = EX_LEADS.map((l) => `<div class="tmlead"><div class="tmwho"><b>${esc(l.who)}</b> <span class="pill ${heat[l.heat]}">${l.heat[0].toUpperCase()}${l.heat.slice(1)}</span></div>
<div class="tmdays">${[...l.days.slice(0, 14)].map((d) => `<i class="tmd ${MARK[d] ? `on ${MARK[d][1]}` : ''}" title="${MARK[d] ? esc(MARK[d][0]) : 'Nothing'}">${MARK[d] ? MARK[d][1] : ''}</i>`).join('')}</div></div>`).join('');
  const key = Object.values(MARK).map(([l, k]) => `<span><i class="tmd on ${k}">${k}</i> ${esc(l)}</span>`).join('');
  return card('Lead heat', EX, `<div class="tmleads">${rows}</div><p class="tmkey mut">${key}</p>`,
    "Last 14 days per lead, oldest on the left. Hot means they clicked or gave an email in the last 3 days and haven't bought yet, so those are the people to DM. This needs a visitor cookie on jonmac.ai pages first, and no names show on this page.");
}

export function nextCards(home, pieces) {
  const out = [];
  const top = rankByRevenue(pieces, 1)[0];
  if (top) out.push({ real: true, head: 'Make another one like your top earner', text: `"${top.title || 'Untitled'}" made ${money(top.revenue)} from ${int(top.clicks)} clicks. Keep the topic and the hook and try a new angle.` });
  const leak = funnel(home.totals, home.wired).find((s) => s.leak);
  if (leak) out.push({ real: true, head: `Fix ${leak.label.toLowerCase()}`, text: `It runs at ${p1(leak.rate)}. ${leak.key === 'click' ? 'Say the link out loud and pin it in the first comment.' : leak.key === 'sale' ? 'People drop off on the page after the click, so test a shorter Skool page.' : 'Offer the upsell on the thank-you page.'}` });
  const best = sources(home).filter((s) => s.code !== 'other' && s.clicks >= 10).sort((a, b) => b.joins / b.clicks - a.joins / a.clicks)[0];
  if (best && best.joins > 0) out.push({ real: true, head: `Post more on ${best.name}`, text: `Its clicks turn into sales at ${crPct(best.joins, best.clicks)}, which is the best of any source.` });
  const loose = n0(arr(home.platforms).find((p) => (p.code || codeOf(p.platform)) === 'other')?.joins);
  if (loose > 0) out.push({ real: true, head: 'Put a tracked link on everything', text: `${int(loose)} sales had no source this range. Without a link you can't tell which piece sold.` });
  out.push({ real: false, head: 'Why sales moved this week', text: 'Sales up 40% since Tuesday. Most came from the agents video and its pinned comment.' });
  return out;
}
function nextPart(home, pieces) {
  const cards = nextCards(home, pieces).map((c) => `<div class="tmnext"><div class="hd"><b>${esc(c.head)}</b><span class="sp">${c.real ? REAL : EX}</span></div><p>${esc(c.text)}</p></div>`).join('');
  return card('What to make next', `${REAL} ${EX}`, `<div class="tmnexts">${cards}</div>`, 'Ideas pulled from the numbers above. The real version comes from the 7 AM insights job.');
}

export const QUESTIONS = ['Which piece made the most money?', 'Where do my buyers come from?', 'Where is the funnel leaking?', 'Why did sales drop this week?'];
export function answer(q, home, pieces) {
  const top = rankByRevenue(pieces, 1)[0];
  const src = sources(home).filter((s) => s.revenue > 0)[0];
  const leak = funnel(home?.totals, home?.wired).find((s) => s.leak);
  if (q === QUESTIONS[0]) return { real: true, text: top ? `"${top.title || 'Untitled'}" on ${platformLabel(top.platform)}: ${money(top.revenue)} from ${int(top.joins)} sales.` : 'No piece has a sale tied to it in this range.' };
  if (q === QUESTIONS[1]) return { real: true, text: src ? `${src.name}: ${money(src.revenue)}, ${Math.round(src.share)}% of revenue this range.` : 'No revenue in this range yet.' };
  if (q === QUESTIONS[2]) return { real: true, text: leak ? `${leak.label}: ${p1(leak.rate)} against a ${leak.target}% example target.` : 'No step is under its target.' };
  return { real: false, text: 'Fewer clicks from YouTube after Monday. The two new videos have no link in the first line of the description.' };
}
function askPart(tm) {
  const chips = QUESTIONS.map((q) => `<button type="button" class="btn sm" data-tmask="${esc(q)}">${esc(q)}</button>`).join('');
  const a = tm.answer;
  const out = a ? `<div class="tmanswer"><div class="hd"><b>${esc(a.q)}</b><span class="sp">${a.real ? REAL : EX}</span></div><p>${esc(a.text)}</p></div>` : '';
  return card('Ask Claude about your numbers', EX, `<form class="tmask" data-tmform><input type="text" name="q" placeholder="Ask anything about your sales" value="${esc(tm.ask)}" aria-label="Your question"><button type="submit" class="btn sm">Ask</button></form><div class="tmchips">${chips}</div>${out}`,
    'Not hooked up yet. Right now it answers the first three questions from this page\'s numbers and shows a made-up answer for anything else. The real one reads Track only, with no buyer names, once you pick the access level.');
}

export function renderMockup(data, ui = {}) {
  const tm = mockState(ui);
  let body;
  if (!data) body = '<section class="card tkcard"><p class="mut">Loading the mock-up</p></section>';
  else if (data.signedOut || data.failed) body = `<section class="card tkcard"><p class="mut">${data.signedOut ? 'You are signed out.' : 'Could not read Track. Open the page again to retry.'}</p></section>`;
  else {
    const home = data.home || {};
    body = `${keptPart(home)}${nextPart(home, data.pieces)}${contentPart(data.pieces)}${sourcePart(home)}${funnelPart(home)}${leadPart()}${askPart(tm)}`;
  }
  return `<div class="tkv2 tkmock">${header(tm)}${body}</div>`;
}

// ---- events: range (re-read), a suggested question, the ask box. reload() re-reads, render() redraws. ----
export function mockClick(e, ui, data, { render, reload }) {
  const tm = mockState(ui);
  const r = e.target.closest?.('[data-tmrange]');
  if (r) { if (tm.range !== r.dataset.tmrange) { tm.range = r.dataset.tmrange; tm.answer = null; reload(); } return true; }
  const q = e.target.closest?.('[data-tmask]');
  if (q) { tm.ask = q.dataset.tmask; tm.answer = { q: tm.ask, ...answer(tm.ask, data?.home, data?.pieces) }; render(); return true; }
  return false;
}
export function mockSubmit(e, ui, data, { render }) {
  if (!e.target.closest?.('[data-tmform]')) return false;
  e.preventDefault();
  const tm = mockState(ui);
  tm.ask = String(e.target.querySelector?.('input[name=q]')?.value || '').trim();
  if (tm.ask) tm.answer = { q: tm.ask, ...answer(tm.ask, data?.home, data?.pieces) };
  render();
  return true;
}
