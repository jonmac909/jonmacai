// ATTR-RECALC (TDD v3 14.9, 7.5): credit each payment under Last click, First click and Linear (P1a) over the buyer's
// touches. Nightly full pass, chunked by payment id; also called inline after a new payment (onNewPayment) and
// re-run in full after RULES-APPLY (afterRulesApply resets the cursor). OFF by default: needs tt_settings
// jobs_enabled = 1 and job.ATTR-RECALC = 1 (Jon's click, JC-06). Run once: POST /traffic/api/jobs/ATTR-RECALC/run.
import { registerJob } from '../jobs.js';
import { recalcPerson } from '../attribution.js';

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
