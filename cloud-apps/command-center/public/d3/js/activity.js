// Dashboard 3 Team activity page (card t_607e90c017a04cc8): renders the team_activity feed
// (GET /dashboard/api/v1/feeds/team_activity, posted by D:\AgentTeam\tools\team_activity.py). Per bot and per
// Vancouver day: manual (Jon or a teammate asked), routine (scheduled) and automation (script or webhook wake).
// A missing source is null in the feed and shows as "Gap: reason", never as 0. Pure: data in, HTML out.
import { esc } from './util.js';
import { headerOnly } from './goals.js';

const TITLE = 'Team activity';
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const KINDS = [
  ['manual', 'Manual', 'ta-man'],
  ['routine', 'Routine', 'ta-rou'],
  ['automation', 'Automation', 'ta-aut'],
  ['unclassified', 'Unclassified', 'ta-unc'],
];

const gapHtml = (reason) => `<span class="mut tagap" title="${esc(reason || 'no data')}">Gap: ${esc(reason || 'no data')}</span>`;
const n = (v, reason) => (num(v) ? esc(v.toLocaleString('en-US')) : gapHtml(reason));
const manualOf = (r) => (num(r?.manual) ? r.manual : num(r?.manualJon) && num(r?.manualTeam) ? r.manualJon + r.manualTeam : null);
const valOf = (r, k) => (k === 'manual' ? manualOf(r) : num(r?.[k]) ? r[k] : null);
const totalOf = (r) => KINDS.reduce((s, [k]) => s + (valOf(r, k) || 0), 0);
const hasGap = (r) => !r || KINDS.some(([k]) => valOf(r, k) == null);

function dayLabel(ymd) {
  const t = Date.parse(`${ymd}T12:00:00Z`);
  if (!Number.isFinite(t)) return esc(ymd);
  return new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' }).format(new Date(t));
}

// One stacked bar: segment widths are shares of `max` (the biggest day/bot in the chart).
function bar(r, max) {
  if (hasGap(r)) return gapHtml(r?.gap);
  const segs = KINDS.map(([k, label, cls]) => {
    const v = valOf(r, k);
    if (!v || !max) return '';
    return `<i class="${cls}" style="width:${((v / max) * 100).toFixed(2)}%" title="${esc(label)} ${esc(v)}"></i>`;
  }).join('');
  return `<span class="tabar" role="img" aria-label="${esc(KINDS.map(([k, l]) => `${l} ${valOf(r, k)}`).join(', '))}">${segs}</span>`;
}

const legend = () => `<div class="talegend">${KINDS.map(([, l, c]) => `<span><i class="${c}"></i>${esc(l)}</span>`).join('')}</div>`;

function dayChart(days, partialDay) {
  if (!days.length) return '<p class="mut">No days in the feed.</p>';
  const max = Math.max(1, ...days.map((d) => (hasGap(d) ? 0 : totalOf(d))));
  return `<div class="tadays">${days.map((d) => `<div class="taday"><span class="talbl">${dayLabel(d.date)}${d.date === partialDay ? ' <span class="mut">(so far)</span>' : ''}</span>${bar(d, max)}<span class="tanum">${hasGap(d) ? '' : esc(totalOf(d))}</span></div>`).join('')}</div>`;
}

function sumRows(rows) {
  const out = {};
  for (const k of ['manualJon', 'manualTeam', 'manual', 'routine', 'automation', 'unclassified', 'helpers']) {
    const vals = rows.map((r) => (k === 'manual' ? manualOf(r) : r?.[k]));
    out[k] = vals.length && vals.every(num) ? vals.reduce((a, b) => a + b, 0) : null;
  }
  return out;
}

function topList(items, max = 12) {
  const all = [...items.entries()].sort((a, b) => b[1].n - a[1].n || a[0].localeCompare(b[0]));
  const shown = all.slice(0, max);
  const rest = all.slice(max).reduce((s, [, v]) => s + v.n, 0);
  return { shown, rest, more: all.length - shown.length };
}

function merge(bots, key) {
  const m = new Map();
  for (const b of bots) {
    for (const x of Array.isArray(b[key]) ? b[key] : []) {
      if (!x?.name || !num(x.n)) continue;
      const id = `${x.kind || ''}\u0000${x.name}`;
      const cur = m.get(id) || { name: x.name, kind: x.kind || '', n: 0, bots: new Set() };
      cur.n += x.n;
      cur.bots.add(b.name);
      m.set(id, cur);
    }
  }
  return m;
}

function chips(map, label) {
  const { shown, rest, more } = topList(map, 20);
  if (!shown.length) return `<p class="mut">No ${esc(label)} recorded.</p>`;
  return `<div class="tachips">${shown.map(([, v]) => `<span class="tachip" title="${esc([...v.bots].join(', '))}">${esc(v.name)}${v.kind ? ` <span class="mut">${esc(v.kind)}</span>` : ''} <b>${esc(v.n)}</b></span>`).join('')}${more ? `<span class="tachip mut">${esc(more)} more <b>${esc(rest)}</b></span>` : ''}</div>`;
}

function botDetail(b, partialDay) {
  const routines = Array.isArray(b.routines) ? b.routines : [];
  const gaps = Array.isArray(b.gaps) ? b.gaps : [];
  const line = (arr) => (arr.length ? arr.map((x) => `${esc(x.name)}${x.kind ? ` <span class="mut">(${esc(x.kind)})</span>` : ''} ${esc(x.n)}`).join(' · ') : '<span class="mut">none recorded</span>');
  const toolGap = gaps.find((g) => g.what === 'tools');
  return `<details class="tadet"><summary>${esc(b.name)} by day, routines, skills and tools</summary>
${dayChart(Array.isArray(b.days) ? b.days : [], partialDay)}
<p><b>Skills:</b> ${line(Array.isArray(b.skills) ? b.skills : [])}</p>
<p><b>Tools:</b> ${line(Array.isArray(b.tools) ? b.tools : [])}${toolGap ? ` ${gapHtml(toolGap.reason)}` : ''}</p>
<p><b>MCPs:</b> ${line(Array.isArray(b.mcps) ? b.mcps : [])}</p>
${routines.length ? `<p><b>Routines:</b> ${routines.map((r) => `${esc(r.name)} <span class="mut">${esc(r.schedule || '')}</span> ${n(r.runs)} runs`).join(' · ')}</p>` : ''}
${gaps.length ? `<ul class="tagaps">${gaps.map((g) => `<li>${esc(g.what)}: ${gapHtml(g.reason)}</li>`).join('')}</ul>` : ''}
</details>`;
}

export function renderActivity(d2resp, resp) {
  if (resp === undefined) return `${headerOnly(d2resp, TITLE)}<section class="card"><p class="mut">Loading</p></section>`;
  if (resp?.error) return `${headerOnly(d2resp, TITLE)}<section class="card"><p class="mut">Could not load team activity: ${esc(resp.error)}.</p></section>`;
  const feed = resp?.feed;
  const data = feed?.data;
  if (!data || typeof data !== 'object') return `${headerOnly(d2resp, TITLE)}<section class="card"><p class="mut">No team activity feed posted yet.</p></section>`;

  const w = data.window || {};
  const bots = Array.isArray(data.bots) ? data.bots : [];
  const teamDays = Array.isArray(data.team?.days) ? data.team.days : [];
  const range = w.from && w.to ? `${dayLabel(w.from)} to ${dayLabel(w.to)}` : 'Dates unknown';
  const asOf = w.asOf ? ` · as of ${String(w.asOf).replace('T', ' ').slice(0, 16)} PT` : '';
  const head = headerOnly(d2resp, TITLE, `${range}${asOf}`, `<span class="pill sp">${esc(bots.length)} bots</span>`);

  const T = sumRows(teamDays);
  const autoN = num(T.routine) && num(T.automation) ? T.routine + T.automation : null;
  const allN = num(autoN) && num(T.manual) ? autoN + T.manual + (T.unclassified || 0) : null;
  const pct = num(allN) && allN > 0 ? `${Math.round((autoN / allN) * 100)}%` : null;
  const stat = (label, v, sub = '') => `<div class="stat"><span>${esc(label)}</span><b class="tastat">${v}</b>${sub ? `<span class="mut">${sub}</span>` : ''}</div>`;
  const totals = `<section class="card"><div class="tastats">
${stat('Manual', n(T.manual), `Jon ${n(T.manualJon)} · teammate ${n(T.manualTeam)}`)}
${stat('Routine (scheduled)', n(T.routine))}
${stat('Automation (script or webhook)', n(T.automation))}
${stat('Automatic share', pct ? esc(pct) : gapHtml('totals incomplete'), 'routine + automation of all turns')}
${stat('Unclassified', n(T.unclassified))}
${stat('Helper jobs (delegated)', n(T.helpers))}
</div><p class="mut">Counts are agent turns. Manual = Jon or a teammate asked; routine = a scheduled run; automation = a script or webhook woke the bot. Helper jobs are counted on their own.</p></section>`;

  const team = `<section class="card"><div class="cardhd"><b>Team per day</b></div>${legend()}${dayChart(teamDays, w.partialDay)}</section>`;

  const botRows = bots.map((b) => ({ b, t: b.totals || sumRows(Array.isArray(b.days) ? b.days : []) }));
  botRows.sort((x, y) => totalOf(y.t) - totalOf(x.t) || String(x.b.name).localeCompare(String(y.b.name)));
  const botMax = Math.max(1, ...botRows.map(({ t }) => (hasGap(t) ? 0 : totalOf(t))));
  const cardGap = (b) => (Array.isArray(b.gaps) ? b.gaps.find((g) => g.what === 'cards') : null);
  const botTable = `<section class="card tacard"><div class="cardhd"><b>By bot</b></div>${legend()}<div class="tablwrap"><table class="tatbl">
<thead><tr><th>Bot</th><th>Split</th><th>Manual</th><th>Routine</th><th>Automation</th><th>Unclass.</th><th>Helpers</th><th>Cards</th></tr></thead><tbody>
${botRows.map(({ b, t }) => {
    const cg = cardGap(b);
    return `<tr><td><b>${esc(b.name)}</b>${b.model ? `<div class="mut">${esc(b.model)}</div>` : ''}</td><td class="tabarcell">${bar(t, botMax)}</td><td>${n(manualOf(t))}</td><td>${n(t.routine)}</td><td>${n(t.automation)}</td><td>${n(t.unclassified)}</td><td>${n(t.helpers)}</td><td>${n(b.cards?.count, 'no card source')}${cg ? ' <span class="mut" title="' + esc(cg.reason) + '">*</span>' : ''}</td></tr>`;
  }).join('')}
</tbody></table></div><p class="mut">* cards only from the bot's own tool calls (no dashboard name). Open a bot for its days, skills and tools.</p>
${botRows.map(({ b }) => botDetail(b, w.partialDay)).join('')}</section>`;

  const routines = bots.flatMap((b) => (Array.isArray(b.routines) ? b.routines : []).map((r) => ({ bot: b.name, ...r })));
  routines.sort((a, b) => (b.runs || 0) - (a.runs || 0) || String(a.bot).localeCompare(String(b.bot)));
  const routineTable = `<section class="card tacard"><div class="cardhd"><b>Routines</b> <span class="mut">${esc(routines.length)}</span></div><div class="tablwrap"><table class="tatbl">
<thead><tr><th>Bot</th><th>Routine</th><th>Schedule</th><th>Runs</th><th>OK</th><th>Failed</th></tr></thead><tbody>
${routines.map((r) => `<tr${r.active ? '' : ' class="taoff"'}><td>${esc(r.bot)}</td><td>${esc(r.name)}${r.active ? '' : ' <span class="mut">(paused)</span>'}</td><td>${esc(r.schedule || '')}</td><td>${n(r.runs)}</td><td>${n(r.ok)}</td><td>${num(r.failed) && r.failed > 0 ? `<span class="pill bad">${esc(r.failed)}</span>` : n(r.failed)}</td></tr>`).join('') || '<tr><td colspan="6" class="mut">No routines in the feed.</td></tr>'}
</tbody></table></div></section>`;

  const skills = `<section class="card"><div class="cardhd"><b>Skills used</b></div>${chips(merge(bots, 'skills'), 'skills')}<p class="mut">openbot = skill loaded in OpenBot; team = a rules\\skills SKILL.md read in a tool call.</p></section>`;
  const tools = `<section class="card"><div class="cardhd"><b>Top tools and MCPs</b></div><p><b>Tools</b></p>${chips(merge(bots, 'tools'), 'tools')}<p><b>MCPs</b></p>${chips(merge(bots, 'mcps'), 'MCPs')}</section>`;

  const allGaps = [...(Array.isArray(data.gaps) ? data.gaps.map((g) => ({ bot: 'Team', ...g })) : []), ...bots.flatMap((b) => (Array.isArray(b.gaps) ? b.gaps : []).map((g) => ({ bot: b.name, ...g })))];
  const gaps = `<section class="card"><div class="cardhd"><b>Gaps</b> <span class="mut">${esc(allGaps.length)}</span></div>${allGaps.length ? `<ul class="tagaps">${allGaps.map((g) => `<li><b>${esc(g.bot)}</b> ${esc(g.what)}: ${gapHtml(g.reason)}</li>`).join('')}</ul>` : '<p class="mut">No gaps reported.</p>'}</section>`;

  return `${head}${totals}${team}${botTable}${routineTable}${skills}${tools}${gaps}`;
}
