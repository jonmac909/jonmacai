// WhatsApp welcome (Jon, 2026-12-10, card t_b9b675e27feb49b6): every new Skool member who gives a WhatsApp number in the join
// questions gets ONE template message from Jon's WhatsApp Business number (Meta WhatsApp Cloud API):
// "Hi {{1}}, Jon here, welcome to the community! Quick question: Are you here to learn AI, or to get AI agents doing real work
// in your business and life?"
// - Intake: the Skool "Answered Membership Questions" zap -> /track/api/answer (src/skool.js) -> waIntake: one wa_contacts row
//   per normalized number (migration 0070).
// - Send: from the intake request via ctx.waitUntil, no cron. Only when skool_settings wa_autosend = 'on', wa_template is set and
//   the secrets WA_TOKEN + WA_PHONE_NUMBER_ID exist. Default OFF: rows stay pending. wa_test_numbers (optional, comma list):
//   when set, only those numbers are sent to. One message per person ever (same email or number; atomic claim); a failure
//   is retried once, then marked failed. A row stuck in 'sending' past STUCK_MS is swept to failed, never resent.
// - Webhook /track/api/wa-webhook: Meta's verify handshake (WA_VERIFY_TOKEN), X-Hub-Signature-256 (WA_APP_SECRET required:
//   unset means every POST is refused, 403),
//   delivery status by wamid, STOP/unsubscribe -> opted_out (never messaged again).
// - /dash/whatsapp: the signed-in daily list. Rows marked existing (members from before) are listed only, never sent to.
import { readSession, timingSafeEqualString } from './auth.js';
import { BASE_CSS } from './skoolcrm.js';

const GRAPH_VERSION = 'v24.0'; // override with skool_settings wa_graph_version
const RETRY_MS = 10_000; // waitUntil keeps the request alive ~30 s after the response
const NO_STORE = { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const key = (k) => String(k).toLowerCase().replace(/[^a-z0-9]/g, '');
const iso = (ms) => new Date(ms).toISOString();

const NANP = new Set(['us', 'usa', 'us of a', 'united states', 'united states of america', 'america', 'canada', 'ca', 'can']);
const isNanpCountry = (c) => NANP.has(String(c || '').toLowerCase().replace(/[^a-z ]+/g, ' ').replace(/\s+/g, ' ').trim());
const nanpOk = (ten) => /^[2-9]\d{2}[2-9]\d{6}$/.test(ten); // area code and exchange never start with 0 or 1

// raw answer + country answer -> { number: '+<digits>' | null, reason: null | 'empty' | 'needs a look' }.
// Digits only; 10 digits with US/Canada or no country -> +1; 11 digits starting 1 -> +1; a leading + or 00 is international
// as given (8-15 digits). Anything else (letters, other lengths, a 10-digit number with another country) needs a look.
export function normalizeWhatsApp(raw, country) {
  const s = String(raw ?? '').trim();
  if (!s) return { number: null, reason: 'empty' };
  const look = { number: null, reason: 'needs a look' };
  if (/[a-z]/i.test(s) || !/^[+\d\s().\-/]+$/.test(s)) return look;
  const digits = s.replace(/\D/g, '');
  if (s.startsWith('+') || digits.startsWith('00')) {
    const d = s.startsWith('+') ? digits : digits.slice(2);
    if (d.length < 8 || d.length > 15 || d.startsWith('0')) return look;
    if (d.startsWith('1') && !(d.length === 11 && nanpOk(d.slice(1)))) return look;
    return { number: `+${d}`, reason: null };
  }
  const nanp = !String(country ?? '').trim() || isNanpCountry(country);
  if (digits.length === 10 && nanp && nanpOk(digits)) return { number: `+1${digits}`, reason: null };
  if (digits.length === 11 && digits.startsWith('1') && nanpOk(digits.slice(1))) return { number: `+${digits}`, reason: null };
  return look;
}

// The WhatsApp and country answers in a zap body: a key holding "whatsapp"/"phone"/"mobile", else a phone-looking numbered
// answer ("answer_2", "Answer 2"), else "WhatsApp...: <number>" inside a combined answers text.
const PHONEISH = (v) => /^\+?[\d\s().\-/]{7,25}$/.test(v) && !/^\d{4}-\d{2}-\d{2}/.test(v) && (v.match(/\d/g) || []).length >= 7 && (v.match(/\d/g) || []).length <= 16;
const ANSWER_KEY = /^(answers?\d*|questionanswers?\d*|membershipanswers?\d*)$/;
export function waAnswer(b) {
  const scalars = Object.entries(b || {}).filter(([, v]) => v != null && typeof v !== 'object' && String(v).trim()).map(([k, v]) => [key(k), String(v).trim()]);
  let raw = scalars.find(([k]) => /whatsapp|phone|mobile/.test(k))?.[1] || scalars.find(([k, v]) => ANSWER_KEY.test(k) && PHONEISH(v))?.[1] || '';
  if (!raw) for (const [, v] of scalars) { const m = /whats\s*app[^0-9+]{0,40}(\+?\(?\d[\d\s().-]{5,22}\d)/i.exec(v); if (m) { raw = m[1]; break; } }
  const a3 = scalars.find(([k]) => k === 'answer3')?.[1];
  const country = scalars.find(([k]) => /country/.test(k))?.[1] || (a3 && !PHONEISH(a3) && a3.length <= 60 ? a3 : '');
  return { raw: raw.slice(0, 60), country: country.slice(0, 80) };
}

async function settings(env) {
  try {
    const r = await env.DB.prepare("SELECT key, value FROM skool_settings WHERE key LIKE 'wa\\_%' ESCAPE '\\'").all();
    return Object.fromEntries((r.results || []).map((x) => [x.key, x.value]));
  } catch { return {}; }
}
export function sendState(env, s) {
  const tests = String(s.wa_test_numbers || '').split(/[,;\n]+/).map((x) => normalizeWhatsApp(x, '').number).filter(Boolean);
  const secrets = Boolean(env.WA_TOKEN && env.WA_PHONE_NUMBER_ID);
  const on = String(s.wa_autosend || '').toLowerCase() === 'on';
  return { on, secrets, template: s.wa_template || '', lang: s.wa_template_lang || 'en', version: s.wa_graph_version || GRAPH_VERSION, tests, live: on && secrets && Boolean(s.wa_template) };
}

// One person = same email (any case) or same number. BLOCK: a row in one of these states means the person was (or may have
// been) messaged, opted out or is from before.
const BLOCK = "('existing', 'sent', 'opted_out', 'sending', 'failed')";
function samePerson(email, number) {
  const sql = `((?1 <> '' AND lower(o.email) = lower(?1)) OR (?2 <> '' AND o.number = ?2))`;
  return { sql, binds: [String(email || ''), number || ''] };
}
// Rows from before keep only the raw answer text (number NULL), e.g. "WhatsApp: (760) 555-0142" or "+44 (0)7911 123456".
// Each phone-looking run in it, digits only (a "(0)" trunk and leading 00/0 dropped), matches +<d> when it equals d or is
// its last 9+ digits (the national number). These rows are static, so a check before the atomic claim is enough.
export function rawMatchesNumber(raw, number) {
  const d = String(number || '').slice(1);
  if (!d) return false;
  for (const run of String(raw || '').replace(/\(0\)/g, '').split(/\s*[/,;|]\s*|\s{2,}|or/i).flatMap((part) => part.match(/\+?\d[\d\s().\-]{5,}\d/g) || [])) {
    const all = run.replace(/\D/g, '');
    for (const x of new Set([all, all.replace(/^00/, ''), all.replace(/^0+/, '')])) if (x.length >= 7 && (x === d || (x.length >= 9 && d.endsWith(x)))) return true;
  }
  return false;
}
async function rawOnlySeen(env, number) {
  if (!number) return null;
  const r = await env.DB.prepare(`SELECT id, status, raw FROM wa_contacts WHERE number IS NULL AND raw IS NOT NULL AND status IN ${BLOCK}`).all(); // all of them: a cap could miss an old member
  const hit = (r.results || []).find((x) => rawMatchesNumber(x.raw, number));
  return hit ? { id: hit.id, status: hit.status } : null;
}

// A row left in 'sending' (the worker died mid-send) is swept to 'failed' after STUCK_MS, never back to pending: Meta may
// already have delivered the message before the worker died, so a retry could message the person twice. Failed rows are
// listed on /dash/whatsapp for a look. A live send keeps updated_at fresh (each attempt) and ends well inside a minute.
export const STUCK_MS = 10 * 60_000;
export async function sweepStuck(env, nowMs) {
  try {
    const r = await env.DB.prepare("UPDATE wa_contacts SET status = 'failed', last_error = 'stuck in sending (worker stopped); not resent, may have been delivered', updated_at = ? WHERE status = 'sending' AND updated_at < ?")
      .bind(iso(nowMs), iso(nowMs - STUCK_MS)).run();
    return r.meta?.changes || 0;
  } catch (err) { console.error('wa sweep', err.message); return 0; }
}

// Store one intake. Returns { id, status } of the row, or null when nothing is stored. Schedules the send (if allowed).
export async function waIntake(env, ctx, { raw, country, name, email, nowMs }) {
  if (!raw) return null;
  const { number } = normalizeWhatsApp(raw, country);
  const at = iso(nowMs);
  await sweepStuck(env, nowMs);
  if (email || number) { // one message per person: by email or by number, a person already handled is never added again
    const p = samePerson(email, number);
    const seen = await env.DB.prepare(`SELECT o.id, o.status FROM wa_contacts o WHERE o.status IN ${BLOCK} AND ${p.sql} LIMIT 1`).bind(...p.binds).first()
      || await rawOnlySeen(env, number);
    if (seen) return seen;
  }
  await env.DB.prepare('INSERT OR IGNORE INTO wa_contacts (number, raw, name, email, country, status, attempts, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)')
    .bind(number, raw, name || null, email || null, country || null, number ? 'pending' : 'needs_look', at, at).run();
  const row = number
    ? await env.DB.prepare('SELECT id, status FROM wa_contacts WHERE number = ?').bind(number).first()
    : await env.DB.prepare('SELECT id, status FROM wa_contacts WHERE number IS NULL AND email IS ? AND raw = ?').bind(email || null, raw).first();
  if (row?.status === 'pending') {
    const p = trySend(env, row.id, nowMs).catch((err) => console.error('wa send', err.message));
    if (ctx?.waitUntil) ctx.waitUntil(p);
  }
  return row;
}

const firstName = (n) => (String(n || '').trim().split(/\s+/)[0] || '').slice(0, 40) || 'there';
async function postTemplate(env, st, row) {
  try {
    const r = await fetch(`https://graph.facebook.com/${st.version}/${env.WA_PHONE_NUMBER_ID}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.WA_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', to: row.number.slice(1), type: 'template',
        template: { name: st.template, language: { code: st.lang }, components: [{ type: 'body', parameters: [{ type: 'text', text: firstName(row.name) }] }] } }),
    });
    const j = await r.json().catch(() => ({}));
    const wamid = j?.messages?.[0]?.id;
    if (r.ok && wamid) return { wamid };
    return { error: `${r.status} ${String(j?.error?.message || 'no message id').slice(0, 200)}` };
  } catch (err) { return { error: `network ${String(err.message).slice(0, 200)}` }; }
}

// Send the welcome to one pending row: claim it (pending -> sending, so two requests never both send), try, retry once.
export async function trySend(env, id, nowMs, { sleep = (ms) => new Promise((r) => setTimeout(r, ms)), retryMs = RETRY_MS } = {}) {
  const st = sendState(env, await settings(env));
  if (!st.live) return 'off';
  await sweepStuck(env, nowMs);
  const row = await env.DB.prepare('SELECT id, number, name, email, status FROM wa_contacts WHERE id = ?').bind(id).first();
  if (!row || row.status !== 'pending' || !row.number) return 'skip';
  if (st.tests.length && !st.tests.includes(row.number)) return 'not-test';
  // Atomic per-person claim: one conditional UPDATE (D1 runs statements one at a time), so of two same-moment sends for one
  // person (same row, or two rows with the same email or number) only the first flips to 'sending'; the other changes 0 rows.
  if (await rawOnlySeen(env, row.number)) return 'skip';
  const p = samePerson(row.email, row.number);
  const claim = await env.DB.prepare(`UPDATE wa_contacts SET status = 'sending', updated_at = ?3 WHERE id = ?4 AND status = 'pending' AND NOT EXISTS (SELECT 1 FROM wa_contacts o WHERE o.id <> ?4 AND o.status IN ${BLOCK} AND ${p.sql})`)
    .bind(...p.binds, iso(nowMs), id).run();
  if (!claim.meta?.changes) return 'skip';
  let res;
  for (let i = 0; i < 2; i++) {
    if (i) await sleep(retryMs);
    res = await postTemplate(env, st, row);
    await env.DB.prepare('UPDATE wa_contacts SET attempts = attempts + 1, last_error = ?, updated_at = ? WHERE id = ?').bind(res.error || null, iso(Date.now()), id).run();
    if (res.wamid) break;
  }
  if (res.wamid) {
    await env.DB.prepare("UPDATE wa_contacts SET status = 'sent', wamid = ?, sent_at = ?, updated_at = ? WHERE id = ?").bind(res.wamid, iso(Date.now()), iso(Date.now()), id).run();
    return 'sent';
  }
  await env.DB.prepare("UPDATE wa_contacts SET status = 'failed', updated_at = ? WHERE id = ?").bind(iso(Date.now()), id).run();
  return 'failed';
}

async function hmacHex(secret, text) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return [...new Uint8Array(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(text)))].map((b) => b.toString(16).padStart(2, '0')).join('');
}
const STOP = /^\s*(stop|stop all|unsubscribe|cancel|end|quit|opt[\s-]?out)\s*[.!]*\s*$/i;

// GET/POST /track/api/wa-webhook (Meta). Public; GET needs the verify token, POST a valid app signature (WA_APP_SECRET).
export async function handleWaWebhook(request, env, nowMs) {
  const plain = (body, status = 200) => new Response(body, { status, headers: { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' } });
  if (request.method === 'GET') {
    const u = new URL(request.url).searchParams;
    const ok = u.get('hub.mode') === 'subscribe' && env.WA_VERIFY_TOKEN && u.get('hub.verify_token') && timingSafeEqualString(u.get('hub.verify_token'), env.WA_VERIFY_TOKEN);
    return ok ? plain(u.get('hub.challenge') || '') : plain('Forbidden', 403);
  }
  if (request.method !== 'POST') return plain('Method not allowed', 405);
  const text = await request.text().catch(() => '');
  // Fail closed: without WA_APP_SECRET no POST can be verified, so every POST is refused (403), as is a missing or bad signature.
  if (!env.WA_APP_SECRET) return plain('Forbidden', 403);
  const sig = request.headers.get('X-Hub-Signature-256') || '';
  if (!sig.startsWith('sha256=') || !timingSafeEqualString(sig.slice(7).toLowerCase(), await hmacHex(env.WA_APP_SECRET, text))) return plain('Forbidden', 403);
  let b; try { b = JSON.parse(text); } catch { return plain('Bad JSON', 400); }
  const at = iso(nowMs);
  for (const e of Array.isArray(b?.entry) ? b.entry : []) for (const c of Array.isArray(e?.changes) ? e.changes : []) {
    const v = c?.value || {};
    for (const s of Array.isArray(v.statuses) ? v.statuses : []) {
      if (!s?.id || !s?.status) continue;
      const err = s.status === 'failed' ? String(s.errors?.[0]?.title || s.errors?.[0]?.message || s.errors?.[0]?.code || 'failed').slice(0, 200) : null;
      await env.DB.prepare(`UPDATE wa_contacts SET delivery = ?, updated_at = ?${err ? ", status = CASE WHEN status = 'opted_out' THEN status ELSE 'failed' END, last_error = ?" : ''} WHERE wamid = ?`)
        .bind(...(err ? [String(s.status).slice(0, 20), at, err, String(s.id)] : [String(s.status).slice(0, 20), at, String(s.id)])).run();
    }
    for (const m of Array.isArray(v.messages) ? v.messages : []) {
      const body = m?.text?.body ?? m?.button?.text ?? m?.interactive?.button_reply?.title ?? '';
      const from = String(m?.from || '').replace(/\D/g, '');
      if (!from || !STOP.test(String(body))) continue;
      await env.DB.prepare("INSERT INTO wa_contacts (number, raw, status, attempts, created_at, updated_at) VALUES (?, ?, 'opted_out', 0, ?, ?) ON CONFLICT(number) DO UPDATE SET status = 'opted_out', updated_at = excluded.updated_at")
        .bind(`+${from}`, `+${from}`, at, at).run();
    }
  }
  return plain('ok');
}

const LABEL = { pending: 'pending', sending: 'sending', sent: 'sent', failed: 'failed', needs_look: 'needs a look', opted_out: 'opted out', existing: 'existing (list only)' };
// GET /dash/whatsapp: signed in only. One line per member per day; @example.com test rows hidden.
export async function waDashPage(request, env) {
  if (!(await readSession(request, env))) return new Response(null, { status: 302, headers: { Location: new URL('/dash/', request.url).toString(), ...NO_STORE } });
  if (!['GET', 'HEAD'].includes(request.method)) return new Response('Method not allowed', { status: 405, headers: NO_STORE });
  let rows = [];
  try {
    rows = (await env.DB.prepare("SELECT * FROM wa_contacts WHERE email IS NULL OR lower(email) NOT LIKE '%@example.com' ORDER BY created_at DESC, id DESC LIMIT 2000").all()).results || [];
  } catch { rows = []; }
  const st = sendState(env, await settings(env));
  const line = (r) => `<tr><td>${esc(r.created_at?.slice(11, 16))}</td><td>${esc(r.name || '')}</td><td>${esc(r.number || r.raw || '')}</td><td>${esc(r.country || '')}</td><td class="s-${esc(r.status)}">${esc(LABEL[r.status] || r.status)}${r.delivery ? ` (${esc(r.delivery)})` : ''}</td><td>${esc(r.last_error || '')}</td></tr>`;
  const head = '<tr><th>Time (UTC)</th><th>Name</th><th>Number</th><th>Country</th><th>Status</th><th>Last error</th></tr>';
  const days = new Map();
  for (const r of rows.filter((x) => x.status !== 'existing')) { const d = String(r.created_at || '').slice(0, 10); if (!days.has(d)) days.set(d, []); days.get(d).push(r); }
  const existing = rows.filter((x) => x.status === 'existing');
  const daysHtml = [...days].map(([d, rs]) => `<h2>${esc(d)} (${rs.length})</h2><table>${head}${rs.map(line).join('')}</table>`).join('') || '<p>No new members with a WhatsApp number yet.</p>';
  const state = `Auto-send: <b>${st.live ? 'ON' : 'OFF'}</b> (setting ${st.on ? 'on' : 'off'}; template ${st.template ? esc(st.template) : 'not set'}; Meta keys ${st.secrets ? 'set' : 'not set'}${st.tests.length ? `; test numbers only: ${st.tests.length}` : ''}). Read-only here.`;
  const page = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>WhatsApp welcome</title>
<style>${BASE_CSS}table{border-collapse:collapse;width:100%;margin-bottom:1rem}th,td{text-align:left;padding:.3rem .5rem;border-bottom:1px solid #2a2d35;font-size:.9rem}.s-failed,.s-needs_look{color:#ff8a8a}.s-sent{color:#7ee2a8}</style></head>
<body><h1>WhatsApp welcome: new Skool members</h1><p>${state}</p>${daysHtml}<h2>Existing members with a number (${existing.length})</h2><p>Listed only. Nothing is ever sent to them.</p>${existing.length ? `<table>${head}${existing.map(line).join('')}</table>` : '<p>None.</p>'}</body></html>`;
  return new Response(request.method === 'HEAD' ? null : page, { headers: { 'Content-Type': 'text/html; charset=utf-8', ...NO_STORE } });
}
