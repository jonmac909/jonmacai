// Resend cap guard (card t_a7c0ca69a1a64e77). The free plan allows 100 emails per UTC day and 3,000 per month per account;
// at the cap Resend answers 429 and neither queues nor retries. So before each free-<word> email we count what this Worker
// already sent on the same Resend account since 00:00 UTC (not Kelowna midnight) and since the 1st of the UTC month, and hold
// the send (it stays queued for the next run) once either count reaches the guard. A 429 / quota answer also holds, never drops.
// Every hold is logged in resend_cap_holds. Our D1 log cannot see the account's other senders (MacFrames notes, tests), so
// the guard sits below the plan cap: 85/day and 2,700/month by default (resend-numbers.md, 12-17). Override with the Worker
// vars RESEND_CAP_DAILY / RESEND_CAP_MONTHLY (a paid plan with no daily cap: set RESEND_CAP_DAILY high). No key is ever read here.
// The check is not atomic: the cron runs runSequence and runFreeSequence side by side (worker.js scheduled), so sends in flight
// can pass the guard by a few. The 15-email margin under the plan cap (85 of 100) covers that; no lock needed now (review-606b #8).

export const CAP_DAILY = 85;
export const CAP_MONTHLY = 2700;
const iso = (ms) => new Date(ms).toISOString();
const posInt = (v, d) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? Math.floor(n) : d; };

export const capConfig = (env) => ({ daily: posInt(env?.RESEND_CAP_DAILY, CAP_DAILY), monthly: posInt(env?.RESEND_CAP_MONTHLY, CAP_MONTHLY) });
export const utcDayStart = (ms) => { const d = new Date(ms); return iso(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())); };
export const utcMonthStart = (ms) => { const d = new Date(ms); return iso(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)); };

// The sends this Worker logs per Resend account (by the secret's name). partners@ (RESEND_API_KEY_SKOOLSEQ) carries the
// 7-day Skool sequence, the free-<word> emails and the MacFrames booking emails (b2b_followup).
export const ACCOUNT_LOGS = {
  RESEND_API_KEY_SKOOLSEQ: [
    "SELECT COUNT(*) AS n FROM skool_seq_sends WHERE sent_at >= ?",
    // 'sending' and closed stale sends may have gone out: they count for the period they were claimed in, not forever.
    "SELECT COUNT(*) AS n FROM free_sends WHERE (status = 'sent' AND sent_at >= ?1) OR ((status = 'sending' OR error LIKE '%stale-sending') AND claimed_at >= ?1)",
    "SELECT COUNT(*) AS n FROM b2b_followup WHERE channel = 'email' AND sent_at >= ? AND COALESCE(is_test, 0) = 0",
  ],
};

async function countSince(db, account, since) {
  let n = 0;
  for (const sql of ACCOUNT_LOGS[account] || []) {
    try { n += Number((await db.prepare(sql).bind(since).first())?.n || 0); } catch { /* a table this schema lacks */ }
  }
  return n;
}

export async function sentCounts(db, account, nowMs = Date.now()) {
  return { day: await countSince(db, account, utcDayStart(nowMs)), month: await countSince(db, account, utcMonthStart(nowMs)) };
}

// { ok: true } or { ok: false, reason: 'daily-cap' | 'monthly-cap' }, plus the counts and the config used.
export async function capCheck(env, account, nowMs = Date.now()) {
  const cfg = capConfig(env);
  const used = await sentCounts(env.DB, account, nowMs);
  if (used.month >= cfg.monthly) return { ok: false, reason: 'monthly-cap', used, cfg };
  if (used.day >= cfg.daily) return { ok: false, reason: 'daily-cap', used, cfg };
  return { ok: true, used, cfg };
}

// A Resend answer that means "account at its cap": queue, do not count as a failed attempt.
export const isQuotaError = (error) => /^resend 429\b/.test(String(error || '')) || /quota/i.test(String(error || ''));

export async function logHold(db, { account, email = null, word = null, day = null, reason }, nowMs = Date.now()) {
  try {
    await db.prepare('INSERT INTO resend_cap_holds (at, account, email, word, day, reason) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(iso(nowMs), account, email, word, day, reason).run();
  } catch { console.error('resend cap hold log failed', reason); }
}
