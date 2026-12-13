// B2B pipeline CRM view. Plain ES module; pure helpers are exported for node tests.

const BANDS = {
  fit_system: 'Fit: wants a system their team runs',
  fit_diy: 'Not a fit: builds it themselves',
  fit_custom: 'Not a fit: needs custom software',
  est_yes: 'Established business: yes',
  est_no: 'Established business: no',
  under_15k: 'Under $15k/mo',
  '15k_30k': '$15k-$30k/mo',
  '30k_100k': '$30k-$100k/mo',
  '100k_plus': '$100k+/mo',
};

export function esc(s) {
  if (s === null || s === undefined) return '';
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function bandLabel(b) {
  if (b === null || b === undefined || b === '') return '';
  return BANDS[b] || String(b);
}

export function money(cents) {
  const n = Math.round(Number(cents) || 0) / 100;
  const whole = Number.isInteger(n);
  return '$' + n.toLocaleString('en-US', {
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: whole ? 0 : 2,
  });
}

export function age(iso, nowMs = Date.now()) {
  if (!iso) return '';
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return '';
  const s = Math.max(0, Math.floor((nowMs - t) / 1000));
  if (s < 60) return 'now';
  const m = Math.floor(s / 60);
  if (m < 60) return m + 'm';
  const h = Math.floor(m / 60);
  if (h < 24) return h + 'h';
  const d = Math.floor(h / 24);
  if (d < 60) return d + 'd';
  const mo = Math.floor(d / 30);
  if (mo < 24) return mo + 'mo';
  return Math.floor(d / 365) + 'y';
}

export function payLink(url, lead) {
  const u = String(url || '');
  const l = lead || {};
  return u + (u.includes('?') ? '&' : '?') + 'client_reference_id=' + encodeURIComponent(l.id ?? '') +
    (l.email ? '&prefilled_email=' + encodeURIComponent(l.email) : '');
}

function pct(p) {
  return p === null || p === undefined || Number.isNaN(Number(p)) ? '— ' : Number(p).toFixed(1).replace(/\.0$/, '') + '%';
}

function fmtDate(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleString('en-US', { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

function safeHref(u) {
  const s = String(u || '').trim();
  return /^https?:\/\//i.test(s) ? s : '';
}

function extLink(u) {
  const h = safeHref(u);
  if (!h) return esc(u);
  return `<a href="${esc(h)}" target="_blank" rel="noopener noreferrer">${esc(u)}</a>`;
}

function leadCard(l, nowMs, selectedId) {
  const chips = [];
  if (l.source) chips.push(`<span class="chip" title="source">${esc(l.source)}</span>`);
  if (l.ref) chips.push(`<span class="chip" title="partner ref">ref: ${esc(l.ref)}</span>`);
  if (l.v) chips.push(`<span class="chip" title="video word">v: ${esc(l.v)}</span>`);
  if (l.app_score != null) chips.push(`<span class="chip" title="application score (0-100)">score ${esc(l.app_score)}</span>`);
  if (l.app_page === '/' && l.app_variant) chips.push(`<span class="chip" title="Landing page and headline variant">/ ${esc(String(l.app_variant).toUpperCase())}</span>`);
  else if (l.app_page === '/go') chips.push(`<span class="chip" title="/go headline variant">/go ${esc(String(l.app_variant || '?').toUpperCase())}</span>`);
  if (l.not_fit_reason && l.not_fit_reason !== 'Not a fit') chips.push(`<span class="chip" title="why the application ended">${esc(l.not_fit_reason)}</span>`);
  if (l.call_outcome) chips.push(`<span class="chip" title="AI call outcome">call: ${esc(l.call_outcome)}</span>`);
  else if (Array.isArray(l.calls) && l.calls.length) chips.push(`<span class="chip" title="Emily's call">call: ${esc(callState(l.calls[l.calls.length - 1]))}</span>`);
  if (l.confirmed_at) chips.push(`<span class="chip" title="Confirmed by ${esc(l.confirmed_via || '?')}">confirmed${l.confirmed_via ? ' (' + esc(l.confirmed_via) + ')' : ''}</span>`);
  if (l.is_test) chips.push('<span class="chip test">test</span>');
  const sm = l.sms || null;
  if (sm && sm.needs_jon_at) chips.push('<span class="chip warn" title="SMS needs Jon">SMS: needs Jon</span>');
  if (Array.isArray(l.followup) && l.followup.some((r) => r.status === 'failed' || r.status === 'unknown')) chips.push('<span class="chip warn" title="A booking email or text failed">follow-up failed</span>');
  if (sm && sm.dup && Array.isArray(sm.dup.others) && sm.dup.others.length) chips.push('<span class="chip warn" title="Duplicate Cal.com booking">dup booking</span>');
  const sel = selectedId != null && String(selectedId) === String(l.id) ? ' sel' : '';
  return `<button type="button" class="lc${sel}" data-id="${esc(l.id)}">` +
    `<div class="nm">${esc(l.name || l.email || 'Unnamed lead')}</div>` +
    (l.company ? `<div class="co">${esc(l.company)}</div>` : '') +
    (l.revenue_band ? `<div class="bd">${esc(bandLabel(l.revenue_band))}</div>` : '') +
    `<div class="meta">${chips.join('')}<span class="ag" title="${esc(l.created_at)}">${esc(age(l.created_at, nowMs))}</span></div>` +
    `</button>`;
}

export function renderPipeline(data, opts = {}) {
  const d = data || {};
  const nowMs = opts.nowMs ?? Date.now();
  const leads = Array.isArray(d.leads) ? d.leads : [];
  if (!leads.length) {
    return '<h2>Pipeline</h2><div class="card empty"><p>No leads yet. They appear here when someone applies at /apply or a demo page is published.</p></div>';
  }
  const stages = Array.isArray(d.stages) ? d.stages : [];
  const counts = d.counts || {};
  const conv = Array.isArray(d.conversion) ? d.conversion : [];
  const cols = stages.map((st, i) => {
    const inStage = leads.filter((l) => l.stage === st);
    const n = counts[st] ?? inStage.length;
    let sub = '';
    if (i > 0) {
      const c = conv.find((x) => x && x.to === st) || conv[i - 1];
      sub = `<div class="col-p">${esc(pct(c ? c.pct : null))} from ${esc(stages[i - 1])}</div>`;
    } else {
      sub = '<div class="col-p">&nbsp;</div>';
    }
    const cards = inStage.length
      ? inStage.map((l) => leadCard(l, nowMs, opts.selectedId)).join('')
      : '<div class="empty-col">None</div>';
    return `<div class="col"><div class="col-h"><span>${esc(st)}</span><span class="col-c">${esc(n)}</span></div>${sub}${cards}</div>`;
  }).join('');
  const known = new Set(stages);
  // Off-pipeline stages get their own lists: half-finished applications, not-a-fit answers, cancelled bookings.
  const off = Array.isArray(d.off_stages) ? d.off_stages : ['Started', 'Not a fit', 'Cancelled'];
  const offNote = { Started: 'half-finished applications (email given, never contacted automatically)', 'Not a fit': 'sent to AI Video Lab, never contacted automatically', Cancelled: 'booking cancelled in Cal.com; a new booking moves them back to Call Booked' };
  const offHtml = off.map((st) => {
    const ls = leads.filter((l) => l.stage === st);
    return ls.length ? `<details class="lost"><summary>${esc(st)} (${esc(ls.length)}): ${esc(offNote[st] || '')}</summary><div class="list">${ls.map((l) => leadCard(l, nowMs, opts.selectedId)).join('')}</div></details>` : '';
  }).join('');
  const lost = leads.filter((l) => !known.has(l.stage) && !off.includes(l.stage));
  const lostHtml = lost.length
    ? `<details class="lost"><summary>Closed Lost and other (${esc(lost.length)})</summary><div class="list">${lost.map((l) => leadCard(l, nowMs, opts.selectedId)).join('')}</div></details>`
    : '';
  return `<h2>Pipeline</h2><div class="pipe-scroll"><div class="pipe">${cols}</div></div>${offHtml}${lostHtml}`;
}

export function renderKpis(data) {
  const t = (data && data.totals) || {};
  const k = (label, n, extra = '') =>
    `<div class="card kpi"><div class="l">${esc(label)}</div><div class="n">${esc(n ?? 0)}</div>${extra}</div>`;
  return k('Leads', t.leads) + k('Qualified', t.qualified) + k('Calls booked', t.booked) +
    k('Closed won', t.won, `<div class="x">${esc(money(t.won_cents))}</div>`) +
    (t.started != null ? k('Started (partial)', t.started) + k('Not a fit', t.not_fit) : '');
}

export function renderAttribution(data) {
  const a = (data && data.attribution) || {};
  const table = (title, rows) => {
    const r = Array.isArray(rows) ? rows : [];
    const body = r.length
      ? r.map((x) => `<tr><td>${esc(x.key ?? '(none)')}</td><td class="num">${esc(x.leads ?? 0)}</td><td class="num">${esc(x.qualified ?? 0)}</td><td class="num">${esc(x.booked ?? 0)}</td><td class="num">${esc(x.won ?? 0)}</td></tr>`).join('')
      : '<tr><td colspan="5" class="muted">No data</td></tr>';
    return `<div class="card"><h3>${esc(title)}</h3><div class="tw"><table><thead><tr><th>Key</th><th class="num">Leads</th><th class="num">Qual.</th><th class="num">Booked</th><th class="num">Won</th></tr></thead><tbody>${body}</tbody></table></div></div>`;
  };
  return `<h2>Attribution</h2><div class="attr">${table('Source', a.source)}${table('Video word', a.v)}${table('Partner ref', a.ref)}</div>${renderGoFunnel(data)}`;
}

// /go headline test (card 6176a161): views -> video plays -> CTA clicks -> started -> applications -> qualified -> booked per
// variant (views/plays/clicks = distinct sessions without bots or the team), and how many sessions answered each popup question.
export function renderGoFunnel(data) {
  const f = data && data.go_funnel;
  if (!f || !Array.isArray(f.rows)) return '';
  const cols = Array.isArray(f.cols) ? f.cols : [];
  const head = `<tr><th>Page</th><th>Variant</th>${cols.map(([, l]) => `<th class="num">${esc(l)}</th>`).join('')}</tr>`;
  const rate = (a, b) => (b ? `<span class="muted"> ${esc(Math.round((a / b) * 1000) / 10)}%</span>` : '');
  const body = f.rows.map((r) => `<tr><td>${esc(r.path || '/go')}</td><td>${esc(String(r.variant).toUpperCase())}</td>${cols.map(([k], i) => `<td class="num">${esc(r[k] ?? 0)}${i ? rate(r[k] || 0, r[cols[i - 1][0]] || 0) : ''}</td>`).join('')}</tr>`).join('');
  const steps = Array.isArray(data.app_steps) ? data.app_steps : [];
  const stepRows = steps.length
    ? steps.map((s) => `<tr><td>${esc(s.label)}</td><td class="num">${esc(s.n ?? 0)}</td></tr>`).join('')
    : '<tr><td colspan="2" class="muted">No data</td></tr>';
  return `<h2>/go funnel by headline</h2><div class="card"><div class="tw"><table><thead>${head}</thead><tbody>${body}</tbody></table></div></div>` +
    `<h2>Application popup: sessions per question</h2><div class="card"><div class="tw"><table><thead><tr><th>Step</th><th class="num">Sessions</th></tr></thead><tbody>${stepRows}</tbody></table></div></div>`;
}

const FIELD_ORDER = [
  ['id', 'ID'], ['stage', 'Stage'], ['not_fit_reason', 'Why not a fit'], ['stage_at', 'Stage since', 'date'], ['name', 'Name'], ['email', 'Email', 'mail'],
  ['phone', 'Phone'], ['company', 'Company'], ['website', 'Website', 'link'], ['social_url', 'Social', 'link'],
  ['revenue_band', 'Revenue', 'band'], ['tier', 'Tier'], ['video_spend', 'Video spend'], ['bottleneck', 'Bottleneck'],
  ['readiness', 'Readiness'], ['sms_consent_at', 'Call/SMS consent', 'date'], ['sms_consent_version', 'Consent text'], ['tz', 'Time zone'], ['source', 'Source'], ['ref', 'Partner ref'], ['v', 'Video word'],
  ['demo_slug', 'Demo slug'], ['demo_url', 'Demo', 'link'], ['demo_views', 'Demo views'],
  ['deal_cents', 'Deal', 'money'], ['is_test', 'Test row', 'bool'], ['updated_at', 'Updated', 'date'],
  ['sms_consent_at', 'Call/SMS consent', 'date'], ['sms_consent_version', 'Consent text'], ['sms_opt_out_at', 'Opted out (STOP)', 'date'], ['tz', 'Time zone'],
  ['call_outcome', 'AI call outcome'], ['call_summary', 'AI call summary'], ['call_duration_s', 'AI call seconds'],
  ['call_recording_url', 'AI call recording', 'link'], ['call_insight_at', 'AI call result at', 'date'],
  ['voice_opt_out_at', 'AI calls off (STOP)', 'date'],
  ['call_goal', 'AI call: main goal'], ['call_channels', 'AI call: channels / links'], ['call_decision', 'AI call: partner / decision-maker'],
  ['call_heard', 'AI call: how they heard'], ['call_questions', 'AI call: questions'],
  ['app_role', 'App: describes them'], ['app_revenue', 'App: monthly revenue'], ['app_offer', 'App: what they sell, price'], ['app_position', 'App: their role'],
  ['app_platforms', 'App: posts on'], ['app_presence', 'App: how they show up'],
  ['app_blocker', 'App: biggest blocker'], ['app_invest', 'App: ready to invest'], ['app_timeline', 'App: first videos live'],
  ['app_showup_at', 'App: show-up promise', 'date'], ['app_score', 'App: score (0-100)'], ['app_step', 'App: last step'],
  ['app_done_at', 'App: finished', 'date'], ['app_page', 'App: page'], ['app_variant', 'App: /go variant'],
];

// Two-way SMS thread (src/sms_flow.js). Every value escaped; bodies as text only.
const SMS_STATUS = { dry_run: 'dry run', queued: 'queued', sending: 'sending', sent: 'sent', failed: 'failed', cancelled: 'cancelled', skipped: 'skipped', received: '' };
function fmtTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit' });
}
function fmtBooking(b, tz) {
  const t = b && Number(b.startMs);
  if (b && typeof b.label === 'string' && b.label) return b.label + ' (lead time)';
  if (!Number.isFinite(t)) return '';
  try { return new Date(t).toLocaleString('en-US', { timeZone: tz || undefined, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }); } catch { return new Date(t).toISOString(); }
}
// Booking follow-ups (src/b2b_followup.js): every email and text with its status and real delivery status.
const FU_LABEL = { email1: 'Email 1 (booked)', email_resend: 'Email 1 again (asked on the call)', email2: 'Email 2 (day of call)', email2_test: 'Email 2 (test copy)', email_moved: 'Email (call moved)', sms1: 'SMS 1', sms2: 'SMS 2 (reply YES)', sms_nudge: 'SMS nudge (no reply)', sms2a: 'SMS 2a', sms2b: 'SMS 2b', sms3: 'SMS 3', sms4: 'SMS 4', daybefore: 'SMS day before', sms_moved: 'SMS (call moved)', jon_notify: 'Note to Jon', forward: 'Reply forwarded to Jon' };
// Emily's calls (src/telnyx_setter.js b2b_setter_jobs, kind ai_call): call 1 / the retry, status, outcome and her notes.
export function callState(r) {
  if (r.status === 'queued' || (r.status === 'scheduled' && Date.parse(r.due_at) > Date.now())) return 'scheduled';
  if (r.outcome === 'Voicemail') return 'voicemail';
  if (r.status === 'missed' || r.outcome === 'No Answer') return 'no answer';
  if (r.status === 'done' || r.notes) return 'answered';
  if (r.status === 'scheduled') return 'calling';
  return r.status; // cancelled / skipped / failed / expired
}
export function renderCalls(rows) {
  const list = Array.isArray(rows) ? rows : [];
  if (!list.length) return '';
  const item = (r) => {
    const st = callState(r);
    // "Not confirmed (call ended)": the call ended without Emily's result (src/b2b_followup.js demoCallEnded)
    const ended = /^Not confirmed \(call ended\)/m.test(r.notes || '') && !/^Confirmed: yes/m.test(r.notes || '') && r.outcome !== 'Confirmed';
    const conf = /^Confirmed: yes/m.test(r.notes || '') || r.outcome === 'Confirmed' ? 'yes' : st === 'answered' ? 'no' : null;
    const notes = String(r.notes || '').split('\n').filter((x) => !/^Confirmed:/.test(x) && !(ended && /^Not confirmed \(call ended\)/.test(x)));
    const endWhy = ended ? (/^Not confirmed \(call ended\): (.+)$/m.exec(r.notes || '') || [])[1] : null;
    return `<li class="${r.status === 'failed' ? 'warn' : ''}"><b>Call ${esc(r.attempt || 1)}</b> · ${esc(st)} · ${esc(fmtDate(r.due_at))}${ended ? ` · Not confirmed (call ended)${endWhy ? ` <span class="muted">(${esc(endWhy)})</span>` : ''}` : conf ? ` · Confirmed: ${esc(conf)}` : ''}${r.error ? ` <span class="muted">(${esc(r.error)})</span>` : ''}` +
      (notes.length ? `<div class="muted">${notes.map(esc).join('<br>')}</div>` : '') + '</li>';
  };
  return `<div class="blk"><h3>Emily's calls</h3><ul class="fu">${list.map(item).join('')}</ul></div>`;
}
export function renderFollowups(rows) {
  const list = Array.isArray(rows) ? rows : [];
  if (!list.length) return '';
  const item = (r) => {
    const label = FU_LABEL[r.kind] || (String(r.kind).startsWith('reply') ? 'Emily reply' : r.kind);
    const when = r.sent_at ? 'sent ' + fmtDate(r.sent_at) : 'due ' + fmtDate(r.due_at);
    const bad = r.status === 'failed' || r.status === 'unknown';
    return `<li class="${bad ? 'warn' : ''}"><b>${esc(label)}</b> · ${esc(r.status)}${r.delivery ? ' · ' + esc(r.delivery) : ''} · ${esc(when)}${r.error ? ` <span class="muted">(${esc(r.error)})</span>` : ''}` +
      (bad ? ` <button type="button" class="btn ghost" data-act="fu-retry" data-id="${esc(r.id)}">Retry</button>` : '') + '</li>';
  };
  return `<div class="blk"><h3>Booking emails and texts</h3><ul class="fu">${list.map(item).join('')}</ul></div>`;
}

export function renderSmsThread(sms, lead) {
  const s = sms || {};
  const rows = Array.isArray(s.thread) ? s.thread : [];
  const flags = [];
  if (s.needs_jon_at) flags.push(`<div class="smsflag warn"><b>Needs Jon</b> · ${esc(s.needs_jon_why || '')} · ${esc(fmtDate(s.needs_jon_at))}${s.needs_jon_text ? `<div class="q">“${esc(s.needs_jon_text)}”</div>` : ''}</div>`);
  const dup = s.dup && Array.isArray(s.dup.others) && s.dup.others.length ? s.dup : null;
  if (dup) {
    flags.push(dup.keep
      ? `<div class="smsflag warn"><b>Duplicate booking</b> · lead picked ${esc(fmtBooking(dup.keep, s.tz))}. Cancel by hand in Cal.com (not done automatically): ${dup.others.map((b) => esc(fmtBooking(b, s.tz) + (b.uid ? ' (' + b.uid + ')' : ''))).join(', ')}</div>`
      : `<div class="smsflag warn"><b>Duplicate bookings</b> · waiting for the lead to pick: ${dup.others.map((b) => esc(fmtBooking(b, s.tz))).join(', ')}</div>`);
  }
  const meta = [s.state ? 'state ' + s.state : '', s.turns != null ? 'auto replies ' + s.turns + '/3' : '', s.tz ? s.tz : ''].filter(Boolean).join(' · ');
  const bubbles = rows.map((r) => {
    const st = SMS_STATUS[r.status] ?? r.status;
    const dry = r.mode === 'dry_run' || r.status === 'dry_run';
    const when = fmtTime(r.sent_at || r.send_at || r.created_at);
    const tag = [dry && r.direction === 'out' ? 'dry run' : '', st && st !== 'dry run' ? st : ''].filter(Boolean).join(' · ');
    return `<div class="bub ${r.direction === 'in' ? 'in' : 'out'}${dry ? ' dry' : ''}${r.status === 'failed' || r.status === 'cancelled' ? ' off' : ''}">` +
      `<div class="bt">${esc(r.body)}</div><div class="bm">${esc(when)}${tag ? ' · ' + esc(tag) : ''}</div></div>`;
  }).join('');
  const sim = lead && lead.is_test
    ? `<div class="simbox"><label for="sim-text" class="muted sm">Simulate inbound (dry run, test lead only)</label>` +
      `<div class="row"><input type="text" id="sim-text" maxlength="640" placeholder="e.g. that's it"><button type="button" class="btn ghost" data-act="sim-in">Send as lead</button>` +
      `<button type="button" class="btn ghost" data-act="sim-burst">Simulate booking burst</button></div>` +
      `<div class="help">Nothing is sent: bubbles are recorded as dry run.</div></div>`
    : '';
  if (!rows.length && !flags.length && !sim) return '';
  return `<div class="blk"><h3>SMS thread</h3>${meta ? `<p class="muted sm">${esc(meta)}</p>` : ''}${flags.join('')}` +
    `<div class="thread">${bubbles || '<p class="muted">No texts yet.</p>'}</div>${sim}</div>`;
}
// Leads whose SMS needs Jon (unclear reply, cap, duplicate booking), newest first.
export function renderSmsFlags(data) {
  const leads = Array.isArray(data && data.leads) ? data.leads : [];
  const hit = leads.filter((l) => l.sms && (l.sms.needs_jon_at || (l.sms.dup && Array.isArray(l.sms.dup.others) && l.sms.dup.others.length)));
  if (!hit.length) return '';
  return `<h2>SMS: needs Jon (${esc(hit.length)})</h2><div class="card"><ul class="smslist">${hit.map((l) => `<li><button type="button" class="linkbtn" data-open="${esc(l.id)}">${esc(l.name || l.email || l.id)}</button> · ` +
    `${esc(l.sms.needs_jon_at ? (l.sms.needs_jon_why || 'needs Jon') : 'duplicate booking')}${l.sms.needs_jon_text ? ` · “${esc(l.sms.needs_jon_text)}”` : ''}</li>`).join('')}</ul></div>`;
}

// macframes.io/booked pre-call prep (Step 3 answers + links). Every value escaped; links only as http(s) hrefs.
const AREAS = [['publishing', 'Publishing consistency'], ['hours', 'Hours spent filming & editing'], ['calls', 'Turning views into booked calls'], ['topics', 'Knowing what topics will perform']];
const LEVELS = { good: 'Good', ok: 'OK', needs_work: 'Needs work' };
export function renderPrecall(rec) {
  const r = rec || {};
  const qs = (Array.isArray(r.questions) ? r.questions : []).filter((q) => q);
  const g = r.grades && typeof r.grades === 'object' ? r.grades : {};
  const links = (Array.isArray(r.links) ? r.links : []).filter((u) => u);
  const parts = [];
  if (qs.length) parts.push(`<div class="pc-q"><b>Questions</b><ol>${qs.map((q) => `<li>${esc(q)}</li>`).join('')}</ol></div>`);
  const gr = AREAS.filter(([k]) => g[k]).map(([k, lab]) => `<dt>${esc(lab)}</dt><dd>${esc(LEVELS[g[k]] || g[k])}</dd>`).join('');
  if (gr) parts.push(`<div class="pc-g"><b>Content system grades</b><dl class="fields">${gr}</dl></div>`);
  if (links.length) parts.push(`<div class="pc-l"><b>Links</b><ul>${links.map((u) => `<li>${extLink(u)}</li>`).join('')}</ul></div>`);
  const when = [r.answers_at ? 'answers ' + fmtDate(r.answers_at) : '', r.links_at ? 'links ' + fmtDate(r.links_at) : ''].filter(Boolean).join(' · ');
  return `<div class="precall">${parts.join('') || '<p class="muted">Nothing sent yet.</p>'}${when ? `<p class="muted sm">${esc(when)}</p>` : ''}</div>`;
}
export function renderPrecallList(data) {
  const rows = Array.isArray(data && data.precall_standalone) ? data.precall_standalone : [];
  const body = rows.length
    ? rows.map((r) => `<div class="card"><h3>${esc(r.email || 'No email')}${r.is_test ? ' <span class="chip test">test</span>' : ''}</h3>` +
      `<p class="muted sm">${esc(r.id)}${r.booking_ref ? ' · booking ' + esc(r.booking_ref) : ''} · ${esc(fmtDate(r.created_at))}</p>${renderPrecall(r)}</div>`).join('')
    : '<div class="card empty"><p>None yet. Answers and links sent on macframes.io/booked without a known lead show here.</p></div>';
  return `<h2>Pre-call prep (no matching lead)</h2>${body}`;
}

function present(v) {
  return v !== null && v !== undefined && v !== '';
}

export function renderLead(lead, data, opts = {}) {
  const l = lead || {};
  const d = data || {};
  const allStages = Array.isArray(d.all_stages) && d.all_stages.length ? d.all_stages : (d.stages || []);
  const dl = (pairs) => pairs.length
    ? `<dl class="fields">${pairs.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${v}</dd>`).join('')}</dl>`
    : '<p class="muted">None</p>';

  const main = [];
  for (const [key, label, kind] of FIELD_ORDER) {
    const v = l[key];
    if (!present(v)) continue;
    if (kind === 'bool' && !v) continue;
    let html;
    if (kind === 'link') html = extLink(v);
    else if (kind === 'mail') html = `<a href="mailto:${esc(v)}">${esc(v)}</a>`;
    else if (kind === 'band') html = esc(bandLabel(v));
    else if (kind === 'money') html = esc(money(v));
    else if (kind === 'date') html = esc(fmtDate(v));
    else if (kind === 'bool') html = 'Yes';
    else html = esc(v);
    main.push([label, html]);
  }

  const utm = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'click_id']
    .filter((k) => present(l[k]))
    .map((k) => [k === 'click_id' ? 'Click ID' : k, esc(l[k])]);

  const tl = [['Created', 'created_at'], ['Booked', 'booked_at'], ['Confirmed', 'confirmed_at'], ['Cancelled', 'cancelled_at'], ['Call', 'call_at'], ['Showed', 'showed_at'], ['Won', 'won_at']]
    .filter(([, k]) => present(l[k]))
    .map(([lab, k]) => [lab, esc(fmtDate(l[k]))]);

  const opts2 = allStages.map((s) => `<option value="${esc(s)}"${s === l.stage ? ' selected' : ''}>${esc(s)}</option>`).join('');
  const links = Array.isArray(d.payment_links) ? d.payment_links : [];
  const pay = links.length
    ? links.map((p, i) => `<div class="pay"><span>${esc(p.label || p.url)}</span><button type="button" class="btn ghost" data-act="copy" data-i="${esc(i)}">Copy link for this lead</button></div>`).join('')
    : '<p class="muted">No payment links set. Add them in Settings (STRIPE_PAYMENT_LINKS).</p>';
  const msg = opts.msg ? `<p class="msg ${opts.msgKind === 'err' ? 'err' : 'ok'}">${esc(opts.msg)}</p>` : '<p class="msg"></p>';

  return `<div class="card">` +
    `<div class="lp-head"><div><h2>${esc(l.name || l.email || 'Lead')}</h2>` +
    (l.company ? `<div class="sub">${esc(l.company)}</div>` : '') +
    `</div><button type="button" class="btn ghost" data-act="close" aria-label="Close lead">Close</button></div>` +
    `<div data-role="msg">${msg}</div>` +
    `<div class="blk"><div class="row"><button type="button" class="btn" data-act="showed"${l.showed_at ? ' disabled' : ''}>Mark showed</button></div>` +
    `<div class="row"><label for="lp-stage" class="muted">Stage</label><select id="lp-stage">${opts2}</select><button type="button" class="btn" data-act="move">Move</button></div></div>` +
    `<div class="blk"><h3>Details</h3>${dl(main)}</div>` +
    (utm.length ? `<div class="blk"><h3>UTM</h3>${dl(utm)}</div>` : '') +
    `<div class="blk"><h3>Timeline</h3>${dl(tl)}</div>` +
    (Array.isArray(l.precall) && l.precall.length ? `<div class="blk"><h3>Pre-call prep (macframes.io/booked)</h3>${l.precall.map(renderPrecall).join('')}</div>` : '') +
    renderSmsThread(l.sms, l) +
    renderCalls(l.calls) +
    renderFollowups(l.followup) +
    `<div class="blk"><h3><label for="lp-notes">Notes</label></h3><textarea id="lp-notes">${esc(l.notes || '')}</textarea>` +
    `<div class="row"><button type="button" class="btn" data-act="notes">Save notes</button></div></div>` +
    `<div class="blk"><h3>Payment links</h3>${pay}</div>` +
    `</div>`;
}

export function renderSettings(data, opts = {}) {
  const d = data || {};
  const cfg = d.config || {};
  const keys = Array.isArray(d.config_keys) ? d.config_keys : [];
  const bad = new Set(opts.badFields || []);
  const send = d.send || {};
  const fields = keys.map((k) => {
    const id = 'cfg-' + String(k.key).replace(/[^\w-]/g, '_');
    const v = cfg[k.key] ?? '';
    const help = k.help ? `<div class="help">${esc(k.help)}</div>` : '';
    const cls = 'field' + (bad.has(k.key) ? ' bad' : '');
    let input;
    if (k.kind === 'bool') {
      input = `<label class="chk"><input type="checkbox" id="${esc(id)}" data-key="${esc(k.key)}" data-kind="bool"${String(v) === '1' ? ' checked' : ''}> ${esc(k.label || k.key)}</label>`;
      let extra = '';
      if (k.key === 'SEND_ENABLED') {
        extra = `<p class="sendnote">Email sending: <span class="${send.email_ready ? 'ok' : 'muted'}">${send.email_ready ? 'ready' : 'not ready'}</span>, SMS: <span class="${send.sms_ready ? 'ok' : 'muted'}">${send.sms_ready ? 'ready' : 'not ready'}</span>${send.enabled ? ' (sending is on)' : ''}</p>` +
          '<p class="sendnote warn">Turning this on sends real reminder emails and SMS to leads.</p>';
      }
      return `<div class="${cls}">${input}${help}${extra}</div>`;
    }
    const lab = `<label for="${esc(id)}">${esc(k.label || k.key)}</label>`;
    if (k.kind === 'choice') {
      const opts = (Array.isArray(k.options) ? k.options : []).map((o) => `<option value="${esc(o)}"${String(v) === String(o) ? ' selected' : ''}>${esc(o)}</option>`).join('');
      return `<div class="${cls}">${lab}<select id="${esc(id)}" data-key="${esc(k.key)}" data-kind="choice">${opts}</select>${help}</div>`;
    }
    if (k.kind === 'lines') input = `<textarea id="${esc(id)}" data-key="${esc(k.key)}" data-kind="lines">${esc(v)}</textarea>`;
    else input = `<input type="${k.kind === 'url' ? 'url' : 'text'}" id="${esc(id)}" data-key="${esc(k.key)}" data-kind="${esc(k.kind || 'text')}" value="${esc(v)}">`;
    return `<div class="${cls}">${lab}${input}${help}</div>`;
  }).join('');
  const msg = opts.msg ? `<p class="msg ${opts.msgKind === 'err' ? 'err' : 'ok'}">${esc(opts.msg)}</p>` : '<p class="msg"></p>';
  return `<details class="settings card"${opts.open ? ' open' : ''}><summary>Settings</summary>` +
    `<form data-role="cfg" novalidate>${fields || '<p class="muted">No settings available.</p>'}` +
    `<div class="row"><button type="submit" class="btn">Save</button></div><div data-role="cfgmsg">${msg}</div></form></details>`;
}

// Telnyx AI Setter section (src/telnyx_setter.js). Never shows a key value, only set / not set.
export const E164_RE = /^\+[1-9]\d{7,14}$/;
export function renderSetter(data, opts = {}) {
  const s = (data && data.setter) || {};
  const yes = (b) => `<span class="${b ? 'ok' : 'muted'}">${b ? 'set' : 'not set'}</span>`;
  const msg = opts.msg ? `<p class="msg ${opts.msgKind === 'err' ? 'err' : 'ok'}">${esc(opts.msg)}</p>` : '<p class="msg"></p>';
  const num = s.number ? esc(s.number) : 'No number yet';
  const noNum = !s.number;
  return `<details class="settings card setter"${opts.open ? ' open' : ''}><summary>Telnyx AI Setter</summary>` +
    `<form data-role="setter" novalidate>` +
    `<div class="field"><label class="chk"><input type="checkbox" id="st-enabled"${s.enabled ? ' checked' : ''}> Master toggle: AI calls and texts to leads</label>` +
    `<div class="help">Off by default. On: leads who ticked the consent box and book a demo get Emily's demo call about 2 min after booking, 8am to 9pm their time (one retry 2 hours later if no answer).</div>` +
    `<p class="sendnote">Status: <b data-role="st-state">${s.enabled ? 'ON' : 'OFF'}</b></p></div>` +
    `<dl class="fields"><dt>Telnyx key</dt><dd>${yes(s.key_set)}</dd><dt>Tool secret</dt><dd>${yes(s.tool_secret_set)}</dd><dt>Webhook public key</dt><dd>${yes(s.public_key_set)}</dd>` +
    `<dt>Cal.com key</dt><dd>${yes(s.calcom_key_set)}</dd><dt>Number</dt><dd data-role="st-number">${num}</dd><dt>Voice</dt><dd data-role="st-voice">${esc(s.voice || '')}${s.voice_source === 'telnyx' ? ' <span class="muted">(live on the Telnyx assistant)</span>' : s.voice ? ' <span class="muted">(stored setting; Telnyx not read)</span>' : ''}</dd></dl>` +
    `<div class="field"><label for="st-persona">Persona name</label><input type="text" id="st-persona" maxlength="30" value="${esc(s.persona || 'Emily')}"><div class="help">Saving a new name updates the assistant's greeting and instructions in Telnyx.</div></div>` +
    (s.script ? `<details class="field" data-role="st-script"><summary>Emily's script (setter template, same text as the Telnyx assistant)</summary>` +
      `<p class="help">SHA-256 <code data-role="st-sha">${esc(String(s.script.sha256 || '').slice(0, 12))}</code>. Inbound greeting: ${esc(s.script.inbound_greeting || '')}</p>` +
      `<p class="help">Demo call opening: ${esc(s.script.demo_opening || '')}</p>` +
      `<pre class="script" style="white-space:pre-wrap">${esc(s.script.instructions || '')}</pre></details>` : '') +
    `<div class="field"><label for="st-assistant">Assistant ID</label><input type="text" id="st-assistant" value="${esc(s.assistant_id || '')}"></div>` +
    `<div class="field"><label for="st-number">Assigned number (E.164)</label><input type="text" id="st-number" placeholder="No number yet" value="${esc(s.number || '')}"></div>` +
    `<div class="field"><label for="st-mp">Messaging profile ID</label><input type="text" id="st-mp" value="${esc(s.messaging_profile_id || '')}"></div>` +
    `<div class="field"><label for="st-cal">Cal.com event type ID</label><input type="text" id="st-cal" inputmode="numeric" value="${esc(s.calcom_event_type_id || '')}"></div>` +
    `<div class="row"><button type="submit" class="btn">Save setter</button></div>` +
    `<div class="field"><label for="st-test">Run Test Call (your own phone)</label><input type="tel" id="st-test" placeholder="+15551234567"${noNum ? ' disabled' : ''}>` +
    `<div class="help">${noNum ? 'No number yet: buy and assign a Telnyx number first.' : 'Calls this number in about 1 minute. Max 3 per 10 minutes.'}</div></div>` +
    `<div class="row"><button type="button" class="btn ghost" data-act="testcall"${noNum ? ' disabled' : ''}>${noNum ? 'No number yet' : 'Run Test Call'}</button></div>` +
    `<div data-role="stmsg">${msg}</div></form></details>`;
}

/* ---------------- DOM ---------------- */

const state = { data: null, selectedId: null, showTest: false, leadMsg: null, cfgMsg: null };

function $(id) { return document.getElementById(id); }

function setStatus(html, isErr) {
  const el = $('status');
  if (!el) return;
  el.className = 'status' + (isErr ? ' err' : '');
  el.innerHTML = html; // only static or escaped strings are passed here
}

async function api(path, body) {
  const init = { credentials: 'same-origin', headers: { Accept: 'application/json' } };
  if (body !== undefined) {
    init.method = 'POST';
    init.headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(body);
  }
  let res;
  try {
    res = await fetch(path, init);
  } catch (e) {
    return { status: 0, json: { ok: false, error: 'network' } };
  }
  let json = null;
  try { json = await res.json(); } catch { json = { ok: false, error: 'bad_response' }; }
  return { status: res.status, json: json || { ok: false } };
}

function signedOut() {
  setStatus('You are signed out. <a href="/dash/">Sign in</a>', true);
  for (const id of ['kpis', 'pipeline', 'attribution', 'precall', 'settings', 'setter']) { const el = $(id); if (el) el.innerHTML = ''; }
  const lp = $('lead'); if (lp) { lp.hidden = true; lp.innerHTML = ''; }
}

async function load() {
  const r = await api('/api/b2b/crm' + (state.showTest ? '?test=1' : ''));
  if (r.status === 401 || (r.json && r.json.error === 'signed_out')) return signedOut();
  if (!r.json || !r.json.ok) {
    setStatus('Could not load the pipeline (' + esc((r.json && r.json.error) || r.status) + '). Try reloading.', true);
    return;
  }
  state.data = r.json;
  setStatus('', false);
  render();
}

function render() {
  const d = state.data;
  if (!d) return;
  $('kpis').innerHTML = renderKpis(d);
  $('pipeline').innerHTML = renderPipeline(d, { selectedId: state.selectedId });
  $('attribution').innerHTML = renderAttribution(d);
  if ($('precall')) $('precall').innerHTML = renderSmsFlags(d) + renderPrecallList(d);
  const det = document.querySelector('details.settings');
  const wasOpen = det ? det.open : false;
  if (!document.querySelector('[data-role="cfg"]') || state.cfgMsg) {
    $('settings').innerHTML = renderSettings(d, { open: wasOpen || !!state.cfgMsg, ...(state.cfgMsg || {}) });
    state.cfgMsg = null;
  }
  const sd = document.querySelector('details.setter');
  if (!document.querySelector('[data-role="setter"]') || state.stMsg) {
    $('setter').innerHTML = renderSetter(d, { open: (sd ? sd.open : false) || !!state.stMsg, ...(state.stMsg || {}) });
    state.stMsg = null;
  }
  renderLeadPanel();
}

function currentLead() {
  const d = state.data;
  if (!d || state.selectedId == null) return null;
  return (d.leads || []).find((l) => String(l.id) === String(state.selectedId)) || null;
}

function renderLeadPanel() {
  const lp = $('lead');
  const lead = currentLead();
  if (!lead) { lp.hidden = true; lp.innerHTML = ''; return; }
  lp.innerHTML = renderLead(lead, state.data, state.leadMsg || {});
  lp.hidden = false;
}

function leadMsg(text, kind) {
  const box = document.querySelector('#lead [data-role="msg"]');
  if (!box) return;
  box.innerHTML = `<p class="msg ${kind === 'err' ? 'err' : 'ok'}">${esc(text)}</p>`;
}

function openLead(id) {
  state.selectedId = id;
  state.leadMsg = null;
  render();
  const lp = $('lead');
  if (lp && lp.scrollIntoView) lp.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

async function postLead(body, okText) {
  const lead = currentLead();
  if (!lead) return;
  leadMsg('Saving…', 'ok');
  const r = await api('/api/b2b/crm/lead', { id: lead.id, ...body });
  if (r.status === 401) return signedOut();
  if (!r.json.ok) {
    leadMsg('Could not save: ' + (r.json.error || 'error ' + r.status), 'err');
    return;
  }
  state.leadMsg = { msg: okText, msgKind: 'ok' };
  await load();
  state.leadMsg = null;
}

async function copyText(text) {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch { /* fall through */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch { return false; }
}

async function onLeadClick(e) {
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const act = b.dataset.act;
  const lead = currentLead();
  if (!lead) return;
  if (act === 'close') {
    state.selectedId = null;
    render();
  } else if (act === 'showed') {
    await postLead({ showed: true }, 'Marked as showed.');
  } else if (act === 'move') {
    const stage = $('lp-stage').value;
    await postLead({ stage }, 'Moved to ' + stage + '.');
  } else if (act === 'notes') {
    await postLead({ notes: $('lp-notes').value }, 'Notes saved.');
  } else if (act === 'sim-in' || act === 'sim-burst') {
    const text = act === 'sim-in' ? ($('sim-text') ? $('sim-text').value.trim() : '') : '';
    if (act === 'sim-in' && !text) { leadMsg('Type the lead text first.', 'err'); return; }
    leadMsg('Simulating (dry run)…', 'ok');
    const r = await api('/api/b2b/crm/sms/simulate', act === 'sim-in' ? { action: 'inbound', lead_id: lead.id, text } : { action: 'booked', lead_id: lead.id });
    if (r.status === 401) return signedOut();
    if (!r.json.ok) { leadMsg('Could not simulate: ' + (r.json.error || 'error ' + r.status), 'err'); return; }
    state.leadMsg = { msg: 'Dry run recorded. Nothing was sent.', msgKind: 'ok' };
    await load();
    state.leadMsg = null;
  } else if (act === 'fu-retry') {
    const r = await api('/api/b2b/crm/followup/retry', { id: Number(b.dataset.id) });
    if (r.status === 401) return signedOut();
    if (!r.json.ok) { leadMsg('Could not retry: ' + (r.json.error || 'error ' + r.status), 'err'); return; }
    state.leadMsg = { msg: 'Queued again: it goes out within a minute if the booking is still on.', msgKind: 'ok' };
    await load();
    state.leadMsg = null;
  } else if (act === 'copy') {
    const p = (state.data.payment_links || [])[Number(b.dataset.i)];
    if (!p) return;
    const link = payLink(p.url, lead);
    const ok = await copyText(link);
    leadMsg(ok ? 'Copied: ' + link : 'Could not copy. Link: ' + link, ok ? 'ok' : 'err');
  }
}

async function onSetter(e) {
  const form = e.target.closest('[data-role="setter"]');
  if (!form) return;
  const isTest = e.type === 'click';
  if (isTest && !e.target.closest('[data-act="testcall"]')) return;
  e.preventDefault();
  const box = form.querySelector('[data-role="stmsg"]');
  let r;
  if (isTest) {
    const phone = $('st-test').value.trim();
    if (!E164_RE.test(phone)) { box.innerHTML = '<p class="msg err">Use E.164 form, e.g. +15551234567.</p>'; return; }
    box.innerHTML = '<p class="msg muted">Scheduling…</p>';
    r = await api('/api/b2b/crm/setter/test-call', { phone });
  } else {
    box.innerHTML = '<p class="msg muted">Saving…</p>';
    r = await api('/api/b2b/crm/setter', { enabled: $('st-enabled').checked, persona: $('st-persona').value, assistant_id: $('st-assistant').value,
      number: $('st-number').value, messaging_profile_id: $('st-mp').value, calcom_event_type_id: $('st-cal').value });
  }
  if (r.status === 401) return signedOut();
  const err = { no_number: 'No number yet.', rate_limited: 'Too many test calls: wait 10 minutes.', assistant_not_ready: 'Assistant or Telnyx key not set.', invalid: 'Check: ' + ((r.json.fields || []).join(', ')) };
  if (!r.json.ok) { box.innerHTML = `<p class="msg err">${esc(err[r.json.error] || ('Could not save (' + (r.json.error || r.status) + ').'))}</p>`; return; }
  state.stMsg = { msg: isTest ? 'Test call scheduled.' : 'Saved', msgKind: 'ok' };
  await load();
}

async function onCfgSubmit(e) {
  const form = e.target.closest('[data-role="cfg"]');
  if (!form) return;
  e.preventDefault();
  const values = {};
  form.querySelectorAll('[data-key]').forEach((el) => {
    values[el.dataset.key] = el.dataset.kind === 'bool' ? (el.checked ? '1' : '0') : el.value;
  });
  const box = form.querySelector('[data-role="cfgmsg"]');
  if (box) box.innerHTML = '<p class="msg muted">Saving…</p>';
  const r = await api('/api/b2b/crm/config', { values });
  if (r.status === 401) return signedOut();
  if (!r.json.ok) {
    const f = Array.isArray(r.json.fields) && r.json.fields.length ? 'Check these fields: ' + r.json.fields.join(', ') : 'Could not save (' + (r.json.error || r.status) + ').';
    state.cfgMsg = { msg: f, msgKind: 'err', badFields: r.json.fields || [] };
    // Re-render settings keeping the typed values.
    const d = { ...state.data, config: { ...(state.data.config || {}), ...values } };
    $('settings').innerHTML = renderSettings(d, { open: true, ...state.cfgMsg });
    state.cfgMsg = null;
    return;
  }
  state.cfgMsg = { msg: 'Saved', msgKind: 'ok' };
  await load();
}

function init() {
  const t = $('showTest');
  if (t) {
    t.addEventListener('change', () => { state.showTest = t.checked; load(); });
  }
  $('pipeline').addEventListener('click', (e) => {
    const c = e.target.closest('.lc[data-id]');
    if (c) openLead(c.dataset.id);
  });
  $('lead').addEventListener('click', onLeadClick);
  $('precall').addEventListener('click', (e) => { const b = e.target.closest('[data-open]'); if (b) openLead(b.dataset.open); });
  $('settings').addEventListener('submit', onCfgSubmit);
  $('setter').addEventListener('submit', onSetter);
  $('setter').addEventListener('click', onSetter);
  load();
}

if (typeof document !== 'undefined' && typeof window !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
}
