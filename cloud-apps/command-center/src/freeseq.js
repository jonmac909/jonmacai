// The jonmac.ai/free-<word> emails (card t_a7c0ca69a1a64e77): email 0 at sign-up (the prompt + checklist they asked for), then
// days 1-7, one a day, at the 7-day Skool sequence's 7am Kelowna hour, from the same */15 cron (worker.js scheduled, SEQ_CRON).
// Same gates, sender, unsubscribe and stop rules as src/skoolseq.js: nothing goes out unless the free switch
// (free_sequence_on, default off) and Jon's 7-day switch (skool_sequence_on) are on, the RESEND_API_KEY_SKOOLSEQ secret is set and SKOOL_ADDRESS is real; a lead stops on unsubscribe,
// bounce, complaint (skool_seq_stops) or a Skool join (skool_sales). Every send passes the Resend cap guard (src/resendcap.js)
// first: at the cap it stays queued for a later run, never dropped. One row per email + word + day in free_sends is claimed
// before sending: no double sends with overlapping runs.
// One daily series per email: the earliest free-<word> sign-up owns days 1-7; a later word gets its email 0 only. A lead who
// also has a live /free or /waitlist (or video) series gets email 0 only (src/skoolseq.js skips free-* leads, so never both).
import { seqOn, seqKey, addressIsPlaceholder, unsubUrl, resendSend, vanDate, vanHour, SEND_HOUR, SEQ_KEY_NAME, DEFAULT_FROM, DEFAULT_REPLY_TO, DEFAULT_BUSINESS } from './skoolseq.js';
import { SEQUENCE_DAYS } from './skoolmail.js';
import { renderFreeEmail, FREE_LAST_DAY } from './freemail.js';
import { capCheck, isQuotaError, logHold } from './resendcap.js';

export const FREE_PREFIX = 'free-';
export const FREE_MAX_PER_RUN = 20; // 4 runs in the 7am hour: up to 80 dailies, under the 85/day guard
export const FREE_MAX_AGE_MS = 21 * 864e5; // leads older than this are left out of the daily query
export const ZERO_MAX_AGE_MS = 7 * 864e5; // a queued email 0 older than this is not sent late
const MAX_ATTEMPTS = 3;
// A run that dies mid-send (Worker killed, waitUntil timeout) leaves its row 'sending'. After STALE_SENDING_MS the claim is
// taken again: the retry reuses the same Resend Idempotency-Key, which Resend honours for 24 h, so a mail that did go out is
// not sent twice. Past RETRY_WINDOW_MS a second try could double-send, so the row is closed as failed ('stale-sending').
export const STALE_SENDING_MS = 30 * 60e3;
export const RETRY_WINDOW_MS = 20 * 3600e3;
export const STALE_ERROR = 'stale-sending';
const iso = (ms) => new Date(ms).toISOString();
const ACCOUNT = SEQ_KEY_NAME;

const sender = (env) => ({ from: env.SKOOL_FROM || DEFAULT_FROM, replyTo: env.SKOOL_REPLY_TO || DEFAULT_REPLY_TO, business: env.SKOOL_BUSINESS || DEFAULT_BUSINESS });

// The page/email content of one word, or null.
export async function loadFreeWord(db, word) {
  if (!db || !word) return null;
  let r = null;
  try { r = await db.prepare('SELECT word, video_id, channel, title, topic, prompt, checklist FROM free_words WHERE word = ?').bind(String(word).toLowerCase()).first(); } catch { return null; }
  if (!r) return null;
  let checklist = [];
  try { checklist = JSON.parse(r.checklist); } catch { /* bad row */ }
  return { ...r, checklist: Array.isArray(checklist) ? checklist.map(String) : [] };
}

// The free emails' own send switch (Olivia's card, 12-17): skool_settings 'free_sequence_on' = '1', default OFF. With it off
// the page, sign-up, on-screen prompt + checklist and tracking all work; every send is recorded as queued in free_sends and
// goes out once Jon turns it on (and the 7-day switch, key and address allow). Nobody but Jon turns it on.
export const FREE_SWITCH_KEY = 'free_sequence_on';
export async function freeOn(db) {
  try { return (await db.prepare('SELECT value FROM skool_settings WHERE key = ?').bind(FREE_SWITCH_KEY).first())?.value === '1'; } catch { return false; }
}
export async function setFreeOn(db, on, nowMs = Date.now()) {
  await db.prepare('INSERT INTO skool_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at')
    .bind(FREE_SWITCH_KEY, on ? '1' : '0', iso(nowMs)).run();
}

// '' when sending may go ahead, else why not.
export async function freeGate(env) {
  if (!env?.DB || !(await freeOn(env.DB))) return 'free-off';
  if (!(await seqOn(env.DB))) return 'off';
  if (!seqKey(env)) return 'no-key';
  if (addressIsPlaceholder(env)) return 'no-address';
  return '';
}

async function message(env, email, day, content) {
  const s = sender(env);
  const un = await unsubUrl(env, email);
  const mail = renderFreeEmail(day, { word: content.word, topic: content.topic, prompt: content.prompt, checklist: content.checklist, unsubUrl: un, business: s.business });
  return {
    from: s.from, to: [email], reply_to: s.replyTo, subject: mail.subject, html: mail.html, text: mail.text,
    headers: { 'List-Unsubscribe': `<${un}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
    tags: [{ name: 'sequence', value: 'free' }, { name: 'word', value: content.word.replace(/[^a-z0-9_-]/g, '_') }, { name: 'day', value: String(day) }],
  };
}

const queueRow = (db, email, word, day, nowMs, error = null) => db.prepare(`INSERT INTO free_sends (email, word, day, status, attempts, error, created_at) VALUES (?, ?, ?, 'queued', 0, ?, ?)
  ON CONFLICT(email, word, day) DO UPDATE SET status = 'queued', error = excluded.error
    WHERE free_sends.status = 'queued' OR (free_sends.status = 'failed' AND free_sends.attempts < ${MAX_ATTEMPTS})`).bind(email, word, day, error, iso(nowMs)).run();

// Claim one send: a new row, a queued one, a failed one under the attempt limit, or a stale 'sending' one inside the
// retry window (see STALE_SENDING_MS). Only one claimer wins.
async function claim(db, email, word, day, nowMs) {
  const ins = await db.prepare("INSERT OR IGNORE INTO free_sends (email, word, day, status, attempts, created_at, claimed_at) VALUES (?, ?, ?, 'sending', 1, ?, ?)").bind(email, word, day, iso(nowMs), iso(nowMs)).run();
  if (ins.meta?.changes) return true;
  const up = await db.prepare(`UPDATE free_sends SET status = 'sending', attempts = attempts + 1, error = NULL, claimed_at = ? WHERE email = ? AND word = ? AND day = ?
    AND (status = 'queued' OR (status = 'failed' AND attempts < ${MAX_ATTEMPTS})
      OR (status = 'sending' AND attempts < ${MAX_ATTEMPTS} AND claimed_at < ? AND claimed_at >= ?))`)
    .bind(iso(nowMs), email, word, day, iso(nowMs - STALE_SENDING_MS), iso(nowMs - RETRY_WINDOW_MS)).run();
  return !!up.meta?.changes;
}

// Close 'sending' rows that can no longer be retried safely: out of the retry window, out of attempts, or with no claim time.
// They stay counted against the cap for the day they were claimed (they may have gone out).
export async function closeStale(db, nowMs = Date.now()) {
  await db.prepare(`UPDATE free_sends SET status = 'failed', attempts = MAX(attempts, ${MAX_ATTEMPTS}), error = '${STALE_ERROR}'
    WHERE status = 'sending' AND (claimed_at IS NULL OR claimed_at < ? OR (attempts >= ${MAX_ATTEMPTS} AND claimed_at < ?))`)
    .bind(iso(nowMs - RETRY_WINDOW_MS), iso(nowMs - STALE_SENDING_MS)).run();
}
const reclaimable = (row, nowMs) => row?.status === 'sending' && row.attempts < MAX_ATTEMPTS && !!row.claimed_at
  && Date.parse(row.claimed_at) < nowMs - STALE_SENDING_MS && Date.parse(row.claimed_at) >= nowMs - RETRY_WINDOW_MS;

const stopped = async (db, email) => !!(await db.prepare('SELECT (SELECT COUNT(*) FROM skool_sales WHERE email = ?1) + (SELECT COUNT(*) FROM skool_seq_stops WHERE email = ?1) AS n').bind(email).first())?.n;

// Cap guard, claim, last stop check, send, record. Returns 'sent' | 'held' | 'failed' | 'skipped' | 'busy'.
export async function sendFree(env, { email, day, content }, nowMs = Date.now(), fetchImpl = fetch) {
  const db = env.DB;
  const word = content.word;
  const cap = await capCheck(env, ACCOUNT, nowMs);
  if (!cap.ok) { await queueRow(db, email, word, day, nowMs, cap.reason); await logHold(db, { account: ACCOUNT, email, word, day, reason: cap.reason }, nowMs); return 'held'; }
  if (!(await claim(db, email, word, day, nowMs))) return 'busy';
  if (await stopped(db, email)) { await db.prepare("UPDATE free_sends SET status = 'skipped', error = 'stopped' WHERE email = ? AND word = ? AND day = ?").bind(email, word, day).run(); return 'skipped'; }
  const res = await resendSend(env, await message(env, email, day, content), fetchImpl, `free-seq/${email}/${word}/${day}`);
  if (res.ok) {
    await db.prepare("UPDATE free_sends SET status = 'sent', resend_id = ?, sent_at = ?, error = NULL WHERE email = ? AND word = ? AND day = ?").bind(res.id, iso(nowMs), email, word, day).run();
    return 'sent';
  }
  if (isQuotaError(res.error)) { // the account is at its cap: back in the queue, the attempt does not count
    await db.prepare("UPDATE free_sends SET status = 'queued', attempts = MAX(attempts - 1, 0), error = 'resend-429' WHERE email = ? AND word = ? AND day = ?").bind(email, word, day).run();
    await logHold(db, { account: ACCOUNT, email, word, day, reason: 'resend-429' }, nowMs);
    return 'held';
  }
  await db.prepare("UPDATE free_sends SET status = 'failed', error = ? WHERE email = ? AND word = ? AND day = ?").bind(res.error, email, word, day).run();
  console.error('free email send failed', day, res.error); // never the email or key
  return 'failed';
}

// Email 0, right after a good sign-up (called through ctx.waitUntil). With the switch off or no key/address it is queued,
// and the cron sends it once sending is allowed (within ZERO_MAX_AGE_MS). Never throws.
export async function sendEmailZero(env, { email, word, check = null }, nowMs = Date.now(), fetchImpl = fetch) {
  try {
    if (!['valid', 'risky'].includes(check)) return 'skipped';
    const content = await loadFreeWord(env.DB, word);
    if (!content) return 'skipped';
    const mail = String(email).toLowerCase();
    const gate = await freeGate(env);
    if (gate) {
      await env.DB.prepare("INSERT OR IGNORE INTO free_sends (email, word, day, status, attempts, error, created_at) VALUES (?, ?, 0, 'queued', 0, ?, ?)").bind(mail, content.word, gate, iso(nowMs)).run();
      return 'queued';
    }
    return await sendFree(env, { email: mail, day: 0, content }, nowMs, fetchImpl);
  } catch (err) { console.error('free email 0', err?.message || err); return 'error'; }
}

// Has this email a live series in the 7-day Skool sequence (a /free, /waitlist or video lead it has not finished)?
async function inOtherSeries(db, email) {
  const r = await db.prepare(`SELECT
      (SELECT COUNT(*) FROM skool_leads WHERE email = ?1 AND slug NOT LIKE 'free-%' AND email_check IN ('valid', 'risky')) AS other,
      (SELECT COUNT(*) FROM skool_seq_sends WHERE email = ?1 AND status = 'sent') AS done`).bind(email).first();
  return (r?.other || 0) > 0 && (r?.done || 0) < SEQUENCE_DAYS;
}

// The cron part (every 15 minutes): queued email 0s at any hour, days 1-7 in the 7am Kelowna hour. Never throws.
export async function runFreeSequence(env, nowMs = Date.now(), fetchImpl = fetch) {
  const out = { sent: 0, failed: 0, held: 0, skipped: '' };
  const count = (r) => { if (r === 'sent') out.sent++; else if (r === 'failed') out.failed++; else if (r === 'held') out.held++; };
  try {
    const gate = await freeGate(env);
    if (gate) { out.skipped = gate; return out; }
    const db = env.DB;
    await closeStale(db, nowMs);
    // 1. Email 0s waiting (switch was off, cap, Resend 429, a failed try, or a send cut off mid-way).
    const zeros = (await db.prepare(`SELECT email, word FROM free_sends WHERE day = 0 AND created_at >= ?
      AND (status = 'queued' OR (status = 'failed' AND attempts < ${MAX_ATTEMPTS})
        OR (status = 'sending' AND attempts < ${MAX_ATTEMPTS} AND claimed_at < ? AND claimed_at >= ?)) ORDER BY created_at LIMIT ${FREE_MAX_PER_RUN}`)
      .bind(iso(nowMs - ZERO_MAX_AGE_MS), iso(nowMs - STALE_SENDING_MS), iso(nowMs - RETRY_WINDOW_MS)).all()).results || [];
    for (const z of zeros) {
      const content = await loadFreeWord(db, z.word);
      if (!content) continue;
      const r = await sendFree(env, { email: z.email, day: 0, content }, nowMs, fetchImpl);
      count(r);
      if (r === 'held') return out; // at the cap: the rest wait too
    }
    if (vanHour(nowMs) !== SEND_HOUR) { out.skipped = 'not-7am'; return out; }
    // 2. Days 1-7, one per lead per Kelowna date, the day after the one before.
    const today = vanDate(nowMs);
    const leads = (await db.prepare(`SELECT l.email AS email, MIN(l.at) AS first_at FROM skool_leads l
      WHERE l.slug LIKE 'free-%' AND l.email_check IN ('valid', 'risky')
        AND NOT EXISTS (SELECT 1 FROM skool_seq_stops s WHERE s.email = l.email)
        AND NOT EXISTS (SELECT 1 FROM skool_sales b WHERE b.email = l.email)
      GROUP BY l.email HAVING MIN(l.at) >= ? ORDER BY MIN(l.at) LIMIT 2000`).bind(iso(nowMs - FREE_MAX_AGE_MS)).all()).results || [];
    let done = 0;
    for (const lead of leads) {
      if (done >= FREE_MAX_PER_RUN) break;
      const owner = await db.prepare("SELECT slug FROM skool_leads WHERE email = ? AND slug LIKE 'free-%' ORDER BY at LIMIT 1").bind(lead.email).first();
      const word = String(owner?.slug || '').slice(FREE_PREFIX.length);
      if (!word) continue;
      const rows = new Map(((await db.prepare('SELECT day, status, attempts, sent_at, claimed_at FROM free_sends WHERE email = ? AND word = ?').bind(lead.email, word).all()).results || []).map((r) => [r.day, r]));
      let day = 1;
      while (day <= FREE_LAST_DAY && ['sent', 'skipped'].includes(rows.get(day)?.status)) day++;
      if (day > FREE_LAST_DAY) continue; // finished
      const row = rows.get(day);
      if ((row?.status === 'sending' && !reclaimable(row, nowMs)) || (row?.status === 'failed' && row.attempts >= MAX_ATTEMPTS)) continue;
      const prev = rows.get(day - 1);
      if (prev?.status !== 'sent' || !prev.sent_at || vanDate(Date.parse(prev.sent_at)) >= today) continue; // not due yet
      if (await inOtherSeries(db, lead.email)) continue; // dedupe: the other series is still running; email 0 was theirs
      const content = await loadFreeWord(db, word);
      if (!content) continue;
      const r = await sendFree(env, { email: lead.email, day, content }, nowMs, fetchImpl);
      count(r);
      if (r === 'held') break;
      if (r !== 'busy') done++;
    }
  } catch (err) { console.error('free sequence', err?.message || err); out.skipped = 'error'; }
  return out;
}
