// ATTR-RECALC (TDD v3 14.9, 7.5): credit each payment under Last click, First click and Linear (P1a) over the buyer's
// touches. Nightly full pass, chunked by payment id; also called inline after a new payment (onNewPayment) and
// re-run in full after RULES-APPLY (afterRulesApply resets the cursor). OFF by default: needs tt_settings
// jobs_enabled = 1 and job.ATTR-RECALC = 1 (Jon's click, JC-06). Run once: POST /traffic/api/jobs/ATTR-RECALC/run.
import { registerJob } from '../jobs.js';
import { recalcPerson, onNewPayment } from '../attribution.js';
import { linkPayment } from '../identity.js';
import { paymentHooks } from '../payments.js';

export const ATTR_CHUNK = 200;

registerJob('ATTR-RECALC', {
  slot: '0 10 * * *', // nightly (10:00 UTC = 03:00 PDT)
  note: 'tt_credits from frozen tt_order_credits; Last/First click + Linear (traced %)',
  async run({ db, cursor, dryRun, nowMs }) {
    const after = cursor?.after || '';
    const pays = (await db.prepare('SELECT id, person_id FROM tt_payments WHERE id > ? AND person_id IS NOT NULL ORDER BY id LIMIT ?')
      .bind(after, ATTR_CHUNK).all()).results;
    const people = [...new Set(pays.map((p) => p.person_id))];
    let rows = 0;
    let frozen = 0;
    for (const pid of people) {
      const r = await recalcPerson(db, pid, { nowMs, dryRun });
      rows += r.rows;
      frozen += r.frozen;
    }
    const done = pays.length < ATTR_CHUNK;
    return { items: rows, counts: { people: people.length, rows, frozen }, cursor: done ? null : { after: pays[pays.length - 1].id } };
  },
});

// Integration (P1a): pay -> identity -> attribution. Each new payment with a buyer email is tied to a person
// (linkPayment, TDD v3 6 / 14.3) and credited inline (onNewPayment); without this no payment gets a person_id and
// ATTR-RECALC credits nothing. Payments with no email wait for a later identify / RULES-APPLY.
export async function linkNewPayments(env, rows, { nowMs = Date.now() } = {}) {
  let linked = 0;
  for (const r of rows) {
    if (r.person_id || !r.email || r.is_test) continue;
    const res = await linkPayment(env.DB, r.id, { email: r.email, source: r.source || 'commas' });
    if (!res.person_id) continue;
    linked += 1;
    await onNewPayment(env.DB, r.id, { nowMs });
  }
  return { linked };
}
paymentHooks.push((env, rows) => linkNewPayments(env, rows));
