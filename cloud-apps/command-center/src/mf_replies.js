// macframes.io "Form replies" (batch 2, 2026-12-12): every application popup answer, newest first, for the Track page's
// macframes section (jonmac.ai/dash/#track/macframes). Dashboard auth only: served through src/trackv2_api.js
// handleTrackApi (Jon's session or a bot token; anything else is 401).
//   GET /dashboard/api/track2/macframes/replies?range=...            JSON rows (the page filters, sums and expands them)
//   GET /dashboard/api/track2/macframes/replies.csv?range=...&status=&variant=&test=1   CSV download
// Rows: one per popup session (mf_app_sessions, migrations/0078: every answer from screen 1), joined to its lead; plus the
// older popup leads from before the session table (b2b_leads with app_page set). Old rows keep their v1 answers
// (platforms, presence, blocker, show-up); answers a row does not have are an empty CSV cell (the dashboard shows "-").
// b2b.js and b2b_pages.js import each other; entering the pair through b2b.js (as every other module does) lets
// b2b_pages.js finish first, so b2b.js can read APP_QUESTIONS at load. Keep this import first.
import { isNotFit, notFitLabel } from './b2b.js';
import { APP_QUESTIONS } from './b2b_pages.js';
import { kelowna } from './mftrack.js';

export const REPLY_FIELDS = [
  ['role', 'What best describes you?'], ['revenue', 'Monthly revenue'], ['offer', 'What they sell, and at what price'], ['position', 'Their role'],
  ['link', 'Channel or website link'], ['invest', 'Ready to invest'], ['timeline', 'First videos live'],
  ['platforms', 'Where they post (old form)'], ['presence', 'How they show up (old form)'], ['blocker', 'Biggest blocker (old form)'], ['showup', 'Show-up promise (old form)'],
  ['sms_consent', 'SMS consent'],
];
// A function, not a constant: b2b_pages.js sits in an import cycle with this module, so APP_QUESTIONS is read at call time.
export const replyQuestions = () => APP_QUESTIONS.map((q, i) => ({ n: i + 1, step: q.step, label: q.q }));
const ROW_CAP = 2000;
const DASH = ''; // an empty cell: a "-" would get the formula guard's quote mark
const kTime = (at) => (at ? kelowna(at).time : null);
const parse = (s) => { try { const j = JSON.parse(s || '{}'); return j && typeof j === 'object' && !Array.isArray(j) ? j : {}; } catch { return {}; } };
const QUALIFIED_STAGES = new Set(['Applied', 'Call Booked', 'Confirmed', 'Showed', 'Closed Won', 'Closed Lost', 'Cancelled']);

function fromSession(s) {
  const a = parse(s.answers);
  const hasLead = !!s.l_id;
  const answers = { ...a };
  if (hasLead) {
    if (s.l_social_url) answers.link = s.l_social_url;
    answers.sms_consent = s.l_sms_consent_at ? 'Yes' : 'No';
  }
  // any not_fit / not_fit_* outcome is "Not a fit"; the specific reason stays in not_fit_reason ("Not a fit (role)")
  const status = hasLead ? s.l_stage : isNotFit(s.outcome) ? 'Not a fit' : 'Partial';
  return {
    id: s.id, kind: 'session', at: s.created_at, time: kTime(s.created_at), updated_at: s.updated_at,
    name: (hasLead && s.l_name) || s.name || null, email: (hasLead && s.l_email) || s.email || null, phone: (hasLead && s.l_phone) || s.phone || null,
    status, score: hasLead && s.l_app_score != null ? s.l_app_score : s.score ?? null, variant: s.variant || null, path: s.page || null,
    utm_source: s.utm_source || (hasLead ? s.l_utm_source : null) || null, utm_campaign: s.utm_campaign || (hasLead ? s.l_utm_campaign : null) || null,
    booked: !!(hasLead && s.l_booked_at), confirmed: hasLead && s.l_booked_at ? !!s.l_confirmed_at : null, booked_at: hasLead ? s.l_booked_at || null : null, call_at: hasLead ? s.l_call_at || null : null, call_time: hasLead ? kTime(s.l_call_at) : null,
    qualified: s.outcome === 'qualified' || (hasLead && QUALIFIED_STAGES.has(s.l_stage)), not_fit: status === 'Not a fit',
    not_fit_reason: notFitLabel(s.outcome) || (status === 'Not a fit' ? 'Not a fit' : null),
    contact: !!((hasLead && s.l_phone) || s.phone), lead_id: s.l_id || null, max_q: Number(s.max_q) || 0, last_step: s.last_step || null, done: !!s.done_at,
    test: !!(Number(s.is_test) || Number(s.team) || (hasLead && Number(s.l_is_test))), answers,
  };
}
function fromLead(l) {
  const answers = { role: l.app_role, revenue: l.app_revenue, offer: l.app_offer, position: l.app_position, link: l.social_url, invest: l.app_invest, timeline: l.app_timeline,
    platforms: l.app_platforms, presence: l.app_presence, blocker: l.app_blocker, showup: l.app_showup_at ? `Ticked ${kTime(l.app_showup_at)}` : null, sms_consent: l.sms_consent_at ? 'Yes' : 'No' };
  for (const k of Object.keys(answers)) if (answers[k] == null || answers[k] === '') delete answers[k];
  return {
    id: l.id, kind: 'lead', at: l.created_at, time: kTime(l.created_at), updated_at: l.updated_at, name: l.name || null, email: l.email || null, phone: l.phone || null,
    status: l.stage, score: l.app_score ?? null, variant: l.app_variant || null, path: l.app_page || null, utm_source: l.utm_source || null, utm_campaign: l.utm_campaign || null,
    booked: !!l.booked_at, confirmed: l.booked_at ? !!l.confirmed_at : null, booked_at: l.booked_at || null, call_at: l.call_at || null, call_time: kTime(l.call_at),
    qualified: l.tier === 'qualified' || QUALIFIED_STAGES.has(l.stage), not_fit: l.stage === 'Not a fit', not_fit_reason: l.stage === 'Not a fit' ? 'Not a fit' : null, contact: !!l.phone, lead_id: l.id,
    max_q: null, last_step: l.app_step || null, done: !!l.app_done_at, test: !!Number(l.is_test), answers,
  };
}

// range: src/trackv2_api.js parseRange ({ fromUtc, toUtc }).
export async function formReplies(db, range) {
  const lo = range.fromUtc || ''; const hi = range.toUtc;
  const L = ['id', 'stage', 'name', 'email', 'phone', 'app_score', 'booked_at', 'call_at', 'confirmed_at', 'is_test', 'social_url', 'sms_consent_at', 'utm_source', 'utm_campaign'];
  const [s, l] = await Promise.all([
    db.prepare(`SELECT s.*, ${L.map((k) => `l.${k} AS l_${k}`).join(', ')} FROM mf_app_sessions s LEFT JOIN b2b_leads l ON l.id = s.lead_id
      WHERE s.created_at >= ? AND s.created_at < ? ORDER BY s.created_at DESC LIMIT ${ROW_CAP}`).bind(lo, hi).all().catch(() => ({ results: [] })),
    db.prepare(`SELECT * FROM b2b_leads l WHERE l.app_page IS NOT NULL AND l.created_at >= ? AND l.created_at < ?
      AND NOT EXISTS (SELECT 1 FROM mf_app_sessions s WHERE s.lead_id = l.id) ORDER BY l.created_at DESC LIMIT ${ROW_CAP}`).bind(lo, hi).all(),
  ]);
  const rows = [...(s.results || []).map(fromSession), ...(l.results || []).map(fromLead)].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
  return { ok: true, range: { range: range.range, from: range.from, to: range.to }, fields: REPLY_FIELDS, questions: replyQuestions(), rows, capped: (s.results || []).length >= ROW_CAP };
}

// The page's filters: status, variant, test rows (hidden unless test is on). The date is the range.
export function filterReplies(rows, f = {}) {
  return rows.filter((r) => (f.test || !r.test) && (!f.status || r.status === f.status) && (!f.variant || (r.variant || 'none') === f.variant));
}

// CSV: every cell quoted; a cell starting with = + - @ (or a tab / carriage return) gets a leading ' so a spreadsheet
// never runs it as a formula (CSV injection).
export function csvCell(v) {
  let s = v == null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}
export function repliesCsv(rows) {
  const head = ['Time (Kelowna)', 'Name', 'Email', 'Phone', 'Status', 'Score (0-100)', 'Variant', 'Page', 'utm_source', 'utm_campaign', 'Booked', 'Call time (Kelowna)', 'Test', 'Last question', ...REPLY_FIELDS.map(([, label]) => label)];
  const lines = [head.map(csvCell).join(',')];
  for (const r of rows) {
    lines.push([r.time, r.name, r.email, r.phone, r.status, r.score, r.variant, r.path, r.utm_source, r.utm_campaign, r.booked ? 'Yes' : 'No', r.call_time, r.test ? 'Yes' : 'No', r.last_step,
      ...REPLY_FIELDS.map(([k]) => (r.answers[k] == null || r.answers[k] === '' ? DASH : r.answers[k]))].map(csvCell).join(','));
  }
  return `${lines.join('\r\n')}\r\n`;
}
// scope(data): Track's Platform / Account filter on the replies (src/trackv2_api.js scopeReplies), or null.
export async function formRepliesCsv(db, range, sp, scope = null) {
  const d = scope ? await scope(await formReplies(db, range)) : await formReplies(db, range);
  const rows = filterReplies(d.rows, { status: sp.get('status') || '', variant: sp.get('variant') || '', test: sp.get('test') === '1' });
  const name = `macframes-form-replies-${range.from || 'all'}-to-${range.to}.csv`.replace(/[^\w.-]/g, '');
  return new Response(repliesCsv(rows), { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${name}"`, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
}
