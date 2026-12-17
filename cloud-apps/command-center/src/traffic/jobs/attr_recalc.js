// ATTR-RECALC (TDD v3 14.9, 7.5): credit each payment under Last click, First click and Linear (P1a) over the buyer's
// touches. Nightly full pass, chunked by payment id; also called inline after a new payment (onNewPayment) and
// re-run in full after RULES-APPLY (afterRulesApply resets the cursor). OFF by default: needs tt_settings
// jobs_enabled = 1 and job.ATTR-RECALC = 1 (Jon's click, JC-06). Run once: POST /traffic/api/jobs/ATTR-RECALC/run.
import { registerJob } from '../jobs.js';
import { recalcPerson, onNewPayment } from '../attribution.js';
import { linkPayment } from '../identity.js';
import { paymentHooks } from '../payments.js';

export const ATTR_CHUNK = 200;
// Payments tied to a person per invocation (inline hook or one ATTR-RECALC run). Each costs about 20 D1 queries
// (identify + recalcPerson), so a large Commas / Skool back-fill stays under D1's per-invocation query limit; the rest
// wait for ATTR-RECALC, which also retries any payment whose link failed.
export const LINK_CHUNK = 25;
const DONE = '~'; // a step's cursor once it has finished this pass

registerJob('ATTR-RECALC', {
  slot: '0 10 * * *', // nightly (10:00 UTC = 03:00 PDT)
  note: 'links payments with no person (LINK_CHUNK a run), then tt_credits from frozen tt_order_credits; Last/First click + Linear (traced %)',
  async run({ env, db, cursor, dryRun, nowMs }) {
    // Each step keeps its own place in the pass; a step that is DONE waits until the other one finishes too.
    // 1. payments with an email and no person yet: a back-fill past LINK_CHUNK, or a link that failed before.
    const linkAfter = cursor?.link || '';
    const open = linkAfter === DONE ? [] : (await db.prepare('SELECT id, email, source, person_id, is_test FROM tt_payments WHERE id > ? AND person_id IS NULL AND email IS NOT NULL AND is_test = 0 ORDER BY id LIMIT ?')
      .bind(linkAfter, LINK_CHUNK).all()).results;
    const link = dryRun ? { linked: 0, failed: 0 } : await linkNewPayments(env, open, { nowMs });
    const linkNext = open.length < LINK_CHUNK ? DONE : open[open.length - 1].id;
    // 2. credits, chunked by payment id
    const after = cursor?.after || '';
    const pays = after === DONE ? [] : (await db.prepare('SELECT id, person_id FROM tt_payments WHERE id > ? AND person_id IS NOT NULL ORDER BY id LIMIT ?')
      .bind(after, ATTR_CHUNK).all()).results;
    const people = [...new Set(pays.map((p) => p.person_id))];
    let rows = 0;
    let frozen = 0;
    for (const pid of people) {
      const r = await recalcPerson(db, pid, { nowMs, dryRun });
      rows += r.rows;
      frozen += r.frozen;
    }
    const next = pays.length < ATTR_CHUNK ? DONE : pays[pays.length - 1].id;
    return { items: rows, counts: { unlinked: open.length, linked: link.linked, link_failed: link.failed, people: people.length, rows, frozen },
      cursor: next === DONE && linkNext === DONE ? null : { after: next, link: linkNext } };
  },
});

// Integration (P1a): pay -> identity -> attribution. Each new payment with a buyer email is tied to a person
// (linkPayment, TDD v3 6 / 14.3) and credited inline (onNewPayment); without this no payment gets a person_id and
// ATTR-RECALC credits nothing. Payments with no email wait for a later identify / RULES-APPLY. One failed payment
// never stops the others (it stays unlinked and ATTR-RECALC retries it).
export async function linkNewPayments(env, rows, { nowMs = Date.now(), max = Infinity } = {}) {
  let linked = 0;
  let failed = 0;
  let tried = 0;
  for (const r of rows) {
    if (r.person_id || !r.email || r.is_test) continue;
    if (tried++ >= max) break;
    try {
      const res = await linkPayment(env.DB, r.id, { email: r.email, source: r.source || 'commas' });
      if (!res.person_id) continue;
      linked += 1;
      await onNewPayment(env.DB, r.id, { nowMs });
    } catch (err) {
      failed += 1;
      console.error('payment link', r.id, String(err?.message || err).slice(0, 160));
    }
  }
  return { linked, failed };
}
paymentHooks.push((env, rows) => linkNewPayments(env, rows, { max: LINK_CHUNK }));
