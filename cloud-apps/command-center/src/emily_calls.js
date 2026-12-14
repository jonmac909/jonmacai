// Read-only "Emily calls" view (card t_9baf55adf19d4fa8, Jon 2026-12-14: "one place for Emily's call attempts, calls
// connected and recordings"). Signed-in only (same dashboard session as /dash). Routes, all GET or HEAD:
//   /dash/emily-calls                              the page (public/d3/emily-calls.html; signed out gets the sign-in page)
//   /dash/api/emily-calls?window=today|7d|30d|90d  JSON: recording ON/OFF, totals, one row per call leg
//   /dash/api/emily-calls/recording/<uuid>         the mp3, streamed through the Worker (the Telnyx key never leaves it)
// Strictly read-only: every Telnyx request below is a GET (tget), the D1 reads are SELECTs, and there is no route here
// that places a call, sends anything or changes a setting. Recording is reported as Telnyx has it, never changed.
// Sources (Telnyx v2): GET /ai/assistants/{id} (telephony_settings.recording_settings.enabled), GET /detail_records
// (record_type sip-trunking: direction, connected, call_sec, hangup_cause, voicemail), GET /ai/conversations (Emily's
// conversations, joined by call_session_id), GET /ai/conversations/{id}/conversations-insights (outcome + summary),
// GET /recordings (joined by call_session_id). Lead names come from D1 b2b_leads by phone.
import { readSession } from './auth.js';
import { TELNYX_API, e164, phoneVariants, normalizeOutcome, parseCaptureText, localMidnight } from './telnyx_setter.js';

export const PAGE_PATH = '/emily-calls'; // under /dash
export const API_PATH = '/api/emily-calls'; // under /dash
const REC_RE = /^\/recording\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;
export const WINDOWS = { today: 0, '7d': 7, '30d': 30, '90d': 90 };
const TZ = 'America/Vancouver';
const DAY = 864e5;
const MAX_INSIGHTS = 30; // insight lookups per request (one subrequest each), newest calls first
const MAX_PAGES = 4; // detail record pages of 250
const NOINDEX = 'noindex, nofollow';
const PRIVATE = { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': NOINDEX };
const json = (body, status = 200, extra = {}) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...PRIVATE, ...extra } });

// The only way this module talks to Telnyx: GET, key in the header, 10 s timeout. Never throws.
async function tget(env, path) {
  const ac = new AbortController(); const t = setTimeout(() => ac.abort(), 10000);
  try {
    const res = await fetch(`${TELNYX_API}${path}`, { method: 'GET', headers: { Authorization: `Bearer ${env.TELNYX_API_KEY}`, Accept: 'application/json' }, signal: ac.signal });
    let body = null; try { body = await res.json(); } catch { body = null; }
    return { ok: res.ok, status: res.status, body };
  } catch (err) {
    return { ok: false, status: 0, body: null, error: String(err?.name === 'AbortError' ? 'timeout' : err?.message || err).slice(0, 80) };
  } finally { clearTimeout(t); }
}
const tdata = (r) => (r.ok && Array.isArray(r.body?.data) ? r.body.data : []);

async function cfg(db) {
  const out = { TELNYX_ASSISTANT_ID: '', TELNYX_FROM: '' };
  if (!db) return out;
  try {
    const { results } = await db.prepare("SELECT key, value FROM b2b_config WHERE key IN ('TELNYX_ASSISTANT_ID', 'TELNYX_FROM')").all();
    for (const r of results || []) out[r.key] = String(r.value || '').trim();
  } catch { /* no config table: treated as not set */ }
  return out;
}

export function sinceFor(win, nowMs = Date.now()) {
  const today = localMidnight(nowMs, TZ);
  return win === 'today' ? today : today - WINDOWS[win] * DAY;
}

// recording_settings.enabled exactly as Telnyx returns it
export function recordingStatus(assistant) {
  const rs = assistant?.telephony_settings?.recording_settings;
  if (!rs || typeof rs !== 'object') return { status: 'unknown' };
  const status = rs.enabled === true ? 'on' : rs.enabled === false ? 'off' : 'unknown';
  return { status, channels: rs.channels || null, format: rs.format || null };
}

const NO_ANSWER = new Set(['NO_ANSWER', 'NO_USER_RESPONSE', 'ORIGINATOR_CANCEL', 'ALLOTTED_TIMEOUT', 'RECOVERY_ON_TIMER_EXPIRE']);
const BUSY = new Set(['USER_BUSY', 'CALL_REJECTED']);
// One sip-trunking detail record (+ its insight outcome) -> Connected | No Answer | Busy | Voicemail | Failed
export function attemptStatus(cdr, outcome) {
  const connected = cdr.connected === true || cdr.connected === 1 || cdr.connected === '1' || cdr.connected === 'true';
  if (cdr.telnyx_voicemail === true || outcome === 'Voicemail') return 'Voicemail';
  if (connected && Number(cdr.call_sec || cdr.billed_sec || 0) > 0) return 'Connected';
  if (outcome === 'No Answer') return 'No Answer';
  const cause = String(cdr.hangup_cause || '').toUpperCase();
  if (BUSY.has(cause)) return 'Busy';
  if (NO_ANSWER.has(cause) || (!connected && /^(?:408|480|487)$/.test(String(cdr.sip_invite_failure_status || '')))) return 'No Answer';
  if (connected) return 'Connected';
  return 'Failed';
}

// Insight results -> { outcome, summary } (the same split as the insights webhook in telnyx_setter.js)
export function insightOutcome(results) {
  const all = (results || []).map((r) => (typeof r?.result === 'string' ? r.result : r?.result == null ? '' : JSON.stringify(r.result))).filter(Boolean);
  if (!all.length) return { outcome: null, summary: null };
  const rest = all.filter((r) => !parseCaptureText(r));
  const outRaw = rest.find((r) => normalizeOutcome(r) !== 'Other');
  const outcome = outRaw ? normalizeOutcome(outRaw) : 'Other';
  const summary = rest.filter((r) => r !== outRaw && normalizeOutcome(r) === 'Other' && r.trim().length > 12).sort((a, b) => b.length - a.length)[0] || null;
  return { outcome, summary: summary ? summary.replace(/\s+/g, ' ').trim().slice(0, 280) : null };
}

const isoQ = (ms) => encodeURIComponent(new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z'));

// Up to MAX_PAGES pages of 250; a failed or cut-off read becomes a warning on the page, never silent.
async function pages(env, path, label, warnings) {
  const out = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const r = await tget(env, `${path}&page[size]=250&page[number]=${page}`);
    if (!r.ok) { warnings.push(`${label} unavailable (${r.status || r.error})`); return { ok: page > 1, data: out }; }
    const d = tdata(r); out.push(...d);
    const total = Number(r.body?.meta?.total_pages || 1);
    if (page >= total || d.length < 250) break;
    if (page === MAX_PAGES) warnings.push(`${label} truncated: pick a shorter window`);
  }
  return { ok: true, data: out };
}

export async function emilyCallsData(env, win, nowMs = Date.now()) {
  const c = await cfg(env.DB);
  const aid = c.TELNYX_ASSISTANT_ID; const ours = e164(c.TELNYX_FROM);
  const since = sinceFor(win, nowMs);
  const base = { ok: true, window: win, since: new Date(since).toISOString(), generated_at: new Date(nowMs).toISOString(), tz: TZ, read_only: true };
  if (!env.TELNYX_API_KEY) return { ...base, ok: false, error: 'telnyx_key_missing', recording: { status: 'unknown' }, totals: null, rows: [] };
  if (!aid) return { ...base, ok: false, error: 'assistant_not_set', recording: { status: 'unknown' }, totals: null, rows: [] };
  const warnings = [];
  const [asst, cdrP, convR, recP] = await Promise.all([
    tget(env, `/ai/assistants/${encodeURIComponent(aid)}`),
    pages(env, `/detail_records?filter[record_type]=sip-trunking&filter[started_at][gte]=${isoQ(since)}`, 'call log', warnings),
    tget(env, `/ai/conversations?metadata->assistant_id=eq.${encodeURIComponent(aid)}&created_at=gte.${isoQ(since)}&limit=500`),
    pages(env, `/recordings?filter[created_at][gte]=${isoQ(since)}`, 'recordings', warnings),
  ]);
  const cdrs = cdrP.data;
  if (!asst.ok) warnings.push(`assistant settings unavailable (${asst.status || asst.error})`);
  if (!convR.ok) warnings.push(`conversations unavailable (${convR.status || convR.error})`);
  const a = asst.body?.data && !asst.body?.id ? asst.body.data : asst.body;
  const recording = asst.ok ? recordingStatus(a) : { status: 'unknown' };

  // Emily's voice conversations by call session; the session ids are what tie her calls together
  const convs = tdata(convR).filter((x) => x?.metadata?.assistant_id === aid && (x.metadata.telnyx_conversation_channel || 'phone_call') === 'phone_call');
  const convBySession = new Map(convs.filter((x) => x.metadata.call_session_id).map((x) => [x.metadata.call_session_id, x]));
  const emilyConn = (name) => typeof name === 'string' && name.includes(aid);
  const mine = cdrs.filter((r) => convBySession.has(r.telnyx_session_id) || emilyConn(r.connection_name) || (ours && (e164(r.cli) === ours || e164(r.cld) === ours)));
  const sessions = new Set([...mine.map((r) => r.telnyx_session_id), ...convBySession.keys()].filter(Boolean));
  const recBySession = new Map();
  for (const r of recP.data) if (r?.call_session_id && sessions.has(r.call_session_id) && r.status !== 'deleted' && !recBySession.has(r.call_session_id)) recBySession.set(r.call_session_id, r);

  // insights for the newest conversations (one GET each)
  const newest = [...convs].sort((x, y) => String(y.created_at).localeCompare(String(x.created_at))).slice(0, MAX_INSIGHTS);
  const ins = new Map();
  await Promise.all(newest.map(async (cv) => {
    const r = await tget(env, `/ai/conversations/${encodeURIComponent(cv.id)}/conversations-insights`);
    const results = tdata(r).flatMap((x) => (Array.isArray(x?.conversation_insights) ? x.conversation_insights : []));
    ins.set(cv.id, r.ok ? insightOutcome(results) : { outcome: null, summary: null });
  }));

  const rows = [];
  const rowFor = ({ id, startedAt, direction, from, to, cdr, conv }) => {
    const other = direction === 'inbound' ? from : to;
    const io = conv ? ins.get(conv.id) || { outcome: null, summary: null } : { outcome: null, summary: null };
    const rec = recBySession.get(cdr?.telnyx_session_id || conv?.metadata?.call_session_id);
    const status = cdr ? attemptStatus(cdr, io.outcome) : 'Not in call log yet';
    const dur = cdr ? Number(cdr.call_sec || cdr.billed_sec || 0) : rec ? Math.round(Number(rec.duration_millis || 0) / 1000) : null;
    return {
      id, started_at: startedAt, direction, phone: e164(other) || (other ? String(other).slice(0, 20) : null), lead: null,
      status, duration_s: Number.isFinite(dur) ? dur : null,
      outcome: io.outcome || (status === 'Connected' ? 'No insight yet' : status === 'Not in call log yet' ? null : status),
      summary: io.summary, hangup_cause: cdr?.hangup_cause || null, conversation_id: conv?.id || null,
      recording: rec ? { id: rec.id, duration_s: Math.round(Number(rec.duration_millis || 0) / 1000), url: `/dash${API_PATH}/recording/${rec.id}` } : null,
    };
  };
  const seen = new Set();
  for (const cdr of mine) {
    const conv = convBySession.get(cdr.telnyx_session_id) || null;
    seen.add(cdr.telnyx_session_id);
    const direction = String(cdr.direction || '').toLowerCase() === 'inbound' ? 'inbound' : 'outbound';
    rows.push(rowFor({ id: String(cdr.id || cdr.telnyx_session_id || rows.length), startedAt: cdr.started_at || null, direction, from: cdr.cli, to: cdr.cld, cdr, conv }));
  }
  // conversations whose call log line has not landed yet (Telnyx writes detail records a few minutes after the call)
  for (const [sess, conv] of convBySession) {
    if (seen.has(sess)) continue;
    const md = conv.metadata; const direction = e164(md.from) === ours ? 'outbound' : 'inbound';
    rows.push(rowFor({ id: `conv:${conv.id}`, startedAt: conv.created_at || null, direction, from: md.from, to: md.to, cdr: null, conv }));
  }
  rows.sort((x, y) => String(y.started_at).localeCompare(String(x.started_at)));

  // lead names from D1 by phone (read only)
  const phones = [...new Set(rows.map((r) => r.phone).filter((p) => p && /^\+\d+$/.test(p) && p !== ours))].slice(0, 30);
  if (phones.length && env.DB) {
    try {
      const vars = phones.flatMap(phoneVariants);
      const { results } = await env.DB.prepare(`SELECT name, phone, stage FROM b2b_leads WHERE phone IN (${vars.map(() => '?').join(', ')}) ORDER BY created_at DESC`).bind(...vars).all();
      const byPhone = new Map();
      for (const l of results || []) { const n = e164(l.phone); if (n && !byPhone.has(n)) byPhone.set(n, { name: l.name || null, stage: l.stage || null }); }
      for (const r of rows) if (byPhone.has(r.phone)) r.lead = byPhone.get(r.phone);
    } catch { warnings.push('lead names unavailable'); }
  }
  for (const r of rows) if (!r.lead && r.phone && r.phone === ours) r.lead = { name: "Emily's own number", stage: null };

  const n = (f) => rows.filter(f).length;
  const totals = {
    calls: rows.length, outbound: n((r) => r.direction === 'outbound'), inbound: n((r) => r.direction === 'inbound'),
    connected: n((r) => r.status === 'Connected'), no_answer: n((r) => r.status === 'No Answer' || r.status === 'Busy'),
    voicemail: n((r) => r.status === 'Voicemail'), failed: n((r) => r.status === 'Failed'), recordings: n((r) => !!r.recording),
  };
  return { ...base, recording, assistant: { name: a?.name || null }, number_last4: ours ? ours.slice(-4) : null, totals, rows, warnings };
}

// The recording, streamed: Telnyx gives a short-lived signed URL; the Worker fetches it (Range passed on, for Safari).
async function recordingProxy(request, env, id) {
  if (!env.TELNYX_API_KEY) return json({ ok: false, error: 'telnyx_key_missing' }, 503);
  const c = await cfg(env.DB);
  const r = await tget(env, `/recordings/${id}`);
  if (!r.ok) return json({ ok: false, error: r.status === 404 ? 'not_found' : 'telnyx_unavailable' }, r.status === 404 ? 404 : 502);
  const rec = r.body?.data || r.body || {};
  // Emily's only: her number on either end, or her conversation for that call
  const ours = e164(c.TELNYX_FROM);
  let mine = !!ours && (e164(rec.from) === ours || e164(rec.to) === ours);
  if (!mine && c.TELNYX_ASSISTANT_ID && rec.call_session_id) {
    // the filter narrows the list; each row is still checked here, so a filter Telnyx ignores can never let one through
    const aid = c.TELNYX_ASSISTANT_ID;
    const cv = await tget(env, `/ai/conversations?metadata->assistant_id=eq.${encodeURIComponent(aid)}&metadata->call_session_id=eq.${encodeURIComponent(rec.call_session_id)}&limit=50`);
    mine = tdata(cv).some((x) => x?.metadata?.assistant_id === aid && x.metadata.call_session_id === rec.call_session_id);
  }
  if (!mine) return json({ ok: false, error: 'not_found' }, 404);
  const url = rec.download_urls?.mp3 || rec.download_urls?.wav;
  let u; try { u = new URL(url); } catch { return json({ ok: false, error: 'no_file' }, 404); }
  if (u.protocol !== 'https:') return json({ ok: false, error: 'no_file' }, 404);
  const fwd = {}; const range = request.headers.get('Range'); if (range && /^bytes=\d*-\d*$/.test(range)) fwd.Range = range;
  let up;
  try { up = await fetch(u.toString(), { method: 'GET', headers: fwd }); } catch { return json({ ok: false, error: 'file_unavailable' }, 502); }
  if (!up.ok && up.status !== 206) return json({ ok: false, error: 'file_unavailable' }, 502);
  const h = new Headers({ ...PRIVATE, 'Content-Type': url === rec.download_urls?.mp3 ? 'audio/mpeg' : 'audio/wav', 'Content-Disposition': `inline; filename="emily-${id.slice(0, 8)}.${url === rec.download_urls?.mp3 ? 'mp3' : 'wav'}"`, 'Accept-Ranges': 'bytes' });
  for (const k of ['Content-Length', 'Content-Range']) { const v = up.headers.get(k); if (v) h.set(k, v); }
  return new Response(request.method === 'HEAD' ? null : up.body, { status: up.status, headers: h });
}

// /dash/api/emily-calls*: signed in first, then GET or HEAD only. path = the part after /dash.
export async function emilyCallsApi(request, env, path) {
  if (!(await readSession(request, env))) return json({ ok: false, error: 'signed_out' }, 401);
  if (request.method !== 'GET' && request.method !== 'HEAD') return json({ ok: false, error: 'read_only' }, 405, { Allow: 'GET, HEAD' });
  const rest = path.slice(API_PATH.length);
  if (rest === '' || rest === '/') {
    const w = new URL(request.url).searchParams.get('window') || '7d';
    if (!Object.hasOwn(WINDOWS, w)) return json({ ok: false, error: 'bad_window', windows: Object.keys(WINDOWS) }, 400);
    const data = await emilyCallsData(env, w);
    return json(data, data.ok || data.error === 'telnyx_key_missing' || data.error === 'assistant_not_set' ? 200 : 502);
  }
  const m = REC_RE.exec(rest);
  if (m) return recordingProxy(request, env, m[1]);
  return json({ ok: false, error: 'not_found' }, 404);
}
