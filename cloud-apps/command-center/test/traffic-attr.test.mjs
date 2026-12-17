// Callix / traffic, part attr: identity (TDD v3 6) and attribution (TDD v3 7). Tests named by TDD TST ids.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sqliteD1 } from './sqlited1.mjs';
import { normEmail, normPhone, normIg, normaliseIdentifiers, identify, mergePeople, linkPayment, livePerson } from '../src/traffic/identity.js';
import {
  modelWeights, allocateCents, buildTouches, creditRows, isTouchSession, touchLabels, isTraced, recalcPerson, onNewPayment, loadTouches,
  afterRulesApply, PENDING_MODELS, MODELS, NO_TOUCH, NO_TOUCH_LABEL,
} from '../src/traffic/attribution.js';
import { JOBS } from '../src/traffic/jobs.js';
import '../src/traffic/jobs/attr_recalc.js';

const FIXTURE = readFileSync(new URL('./fixtures/attr-other-parts.sql', import.meta.url), 'utf8');
const H = 3600e3;
const T0 = Date.UTC(2026, 11, 1, 18); // 2026-12-01 10:00 PST

function freshDb() {
  const db = sqliteD1();
  db.sqlite.exec(FIXTURE);
  return db;
}
const day = (ms) => new Date(ms - 8 * H).toISOString().slice(0, 10);
function visitor(db, id, at, personId = null) {
  db.sqlite.prepare("INSERT INTO tt_visitors (id, reg_domain, person_id, first_seen_at, last_seen_at) VALUES (?, 'jonmac.ai', ?, ?, ?)").run(id, personId, at, at);
}
function session(db, s) {
  const r = { ws: 'jonmac', person_id: null, utm_source: null, utm_medium: null, click_id_kind: null, click_id: null, cx: null, link_id: null, referrer_host: null, ...s };
  db.sqlite.prepare(`INSERT INTO tt_sessions (id, ws, visitor_id, person_id, started_at, last_at, day_local, landing_url, referrer_host, utm_source, utm_medium,
    click_id_kind, click_id, cx, link_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(r.id, r.ws, r.visitor_id, r.person_id, r.started_at, r.started_at, day(r.started_at), r.landing_url, r.referrer_host, r.utm_source, r.utm_medium,
      r.click_id_kind, r.click_id, r.cx, r.link_id);
}
function payment(db, p) {
  const r = { ws: 'jonmac', person_id: null, first_purchase_id: null, refund_of: null, business: null, kind: 'purchase', ...p };
  db.sqlite.prepare(`INSERT INTO tt_payments (id, ws, person_id, source, external_id, kind, at, day_local, gross_cents, cash_cents, net_cents, first_purchase_id, refund_of, business)
    VALUES (?, ?, ?, 'commas', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(r.id, r.ws, r.person_id, r.id, r.kind, r.at, day(r.at), r.net_cents, r.net_cents, r.net_cents, r.first_purchase_id, r.refund_of, r.business);
}
const credits = (db, where = '1 = 1') => db.sqlite.prepare(`SELECT * FROM tt_credits WHERE ${where} ORDER BY conversion_id, model, touch_session_id`).all().map((r) => ({ ...r }));
const frozen = (db) => db.sqlite.prepare('SELECT order_id, model, touch_session_id, weight, frozen_at FROM tt_order_credits ORDER BY order_id, model, touch_session_id').all().map((r) => ({ ...r }));

const META_URL = 'https://jonmac.ai/apply?utm_source=facebook&utm_medium=paid&utm_id=c1&tt_adset_id=as1&tt_ad_id=ad1&fbclid=x';
const YT_URL = 'https://jonmac.ai/apply?utm_source=youtube&utm_medium=organic';

// Buyer: Meta click session, first payment, YouTube click, installment of the same order.
async function installmentScenario(db) {
  visitor(db, 'v1', T0);
  const { person_id: pid } = await identify(db, { visitorId: 'v1', identifiers: { email: 'Buyer@Example.com' }, at: T0 + H });
  session(db, { id: 's_meta', visitor_id: 'v1', person_id: pid, started_at: T0, landing_url: META_URL, utm_source: 'facebook', utm_medium: 'paid', click_id_kind: 'fbclid', click_id: 'x' });
  payment(db, { id: 'pay1', person_id: pid, at: T0 + 2 * H, net_cents: 4700 });
  return pid;
}

// ---- TST-16: frozen order credits ----
test('TST-16: an installment copies the order weights on its own day; the later YouTube click gets nothing; a 2nd recalc changes no frozen row', async () => {
  const db = freshDb();
  const pid = await installmentScenario(db);
  await onNewPayment(db, 'pay1', { nowMs: T0 + 2 * H });
  const before = frozen(db);
  assert.equal(before.length, 3);
  assert.ok(before.every((r) => r.order_id === 'pay1' && r.touch_session_id === 's_meta' && r.weight === 1));

  session(db, { id: 's_yt', visitor_id: 'v1', person_id: pid, started_at: T0 + 5 * 24 * H, landing_url: YT_URL, utm_source: 'youtube', utm_medium: 'organic' });
  payment(db, { id: 'pay2', person_id: pid, kind: 'rebill', first_purchase_id: 'pay1', at: T0 + 30 * 24 * H, net_cents: 5000 });
  const r = await onNewPayment(db, 'pay2', { nowMs: T0 + 30 * 24 * H });
  assert.equal(r.frozen, 0);

  const inst = credits(db, "conversion_id = 'pay2'");
  assert.equal(inst.length, 3);
  for (const c of inst) {
    assert.equal(c.touch_session_id, 's_meta');
    assert.equal(c.value_cents, 5000);
    assert.equal(c.conv_day_local, day(T0 + 30 * 24 * H));
    assert.equal(c.ad_id, 'ad1');
  }
  assert.equal(credits(db, "touch_session_id = 's_yt'").length, 0);

  await recalcPerson(db, pid, { nowMs: T0 + 40 * 24 * H });
  assert.deepEqual(frozen(db), before);
  assert.equal(credits(db).length, 6);
});

test('TST-16 planted: weights recomputed from current touches would credit the YouTube click (the fault frozen credits fix)', async () => {
  const db = freshDb();
  const pid = await installmentScenario(db);
  session(db, { id: 's_yt', visitor_id: 'v1', person_id: pid, started_at: T0 + 5 * 24 * H, landing_url: YT_URL, utm_source: 'youtube', utm_medium: 'organic' });
  payment(db, { id: 'pay2', person_id: pid, kind: 'rebill', first_purchase_id: 'pay1', at: T0 + 30 * 24 * H, net_cents: 5000 });
  const touches = [{ id: 's_meta', at: T0 }, { id: 's_yt', at: T0 + 5 * 24 * H }];
  assert.equal(modelWeights('last_click', touches, T0 + 30 * 24 * H)[0].id, 's_yt'); // old fault: weights at the installment's time
  // first ever recalc after both payments: still frozen at pay1, so s_yt gets nothing
  await recalcPerson(db, pid, { nowMs: T0 + 31 * 24 * H });
  assert.equal(credits(db, "touch_session_id = 's_yt'").length, 0);
  assert.equal(credits(db, "conversion_id = 'pay2' AND model = 'last_click'")[0].touch_session_id, 's_meta');
});

test('TST-16: a refund is credited on its original order with negative cents', async () => {
  const db = freshDb();
  const pid = await installmentScenario(db);
  payment(db, { id: 'ref1', person_id: pid, kind: 'refund', refund_of: 'pay1', at: T0 + 3 * 24 * H, net_cents: -4700 });
  await recalcPerson(db, pid, { nowMs: T0 + 4 * 24 * H });
  const rows = credits(db, "conversion_id = 'ref1'");
  assert.equal(rows.length, 3);
  assert.ok(rows.every((c) => c.value_cents === -4700 && c.touch_session_id === 's_meta'));
  assert.equal(frozen(db).length, 3); // one order
});

// ---- TST-18 (attr side) ----
test('TST-18: a macframes Commas payment credits the buyer\'s mf session ad (tt_ad_id) under last click', async () => {
  const db = freshDb();
  visitor(db, 'v_mf', T0);
  const { person_id: pid } = await identify(db, { visitorId: 'v_mf', identifiers: { email: 'mf@example.com' }, at: T0 });
  session(db, { id: 's_mf', visitor_id: 'v_mf', started_at: T0 + H, landing_url: 'https://macframes.io/?utm_source=fb&tt_ad_id=ad9&tt_adset_id=as9', utm_source: 'fb' });
  payment(db, { id: 'pmf', business: 'macframes', at: T0 + 2 * H, net_cents: 9700 });
  await linkPayment(db, 'pmf', { email: 'MF@example.com' });
  assert.equal(db.sqlite.prepare("SELECT person_id FROM tt_payments WHERE id = 'pmf'").get().person_id, pid);
  await onNewPayment(db, 'pmf', { nowMs: T0 + 3 * H });
  const lc = credits(db, "model = 'last_click'");
  assert.equal(lc.length, 1);
  assert.equal(lc[0].ad_id, 'ad9');
  assert.equal(lc[0].adset_id, 'as9');
  assert.equal(lc[0].platform, 'meta');
  assert.ok(isTraced(credits(db, "model = 'linear'")));
});

// ---- TST-19 ----
test('TST-19: a visitor touch is high confidence, an evidence touch medium', () => {
  const sessions = [{ id: 's1', visitor_id: 'v', started_at: T0, day_local: '2026-12-01', utm_source: 'youtube' }];
  const clicks = [{ id: 'c9', at: T0 + 2 * H, day_local: '2026-12-01', confidence: 'medium', dest_url: 'https://www.skool.com/jonmac' }];
  const touches = buildTouches({ sessions, clicks });
  const tm = new Map(touches.map((t) => [t.id, t]));
  assert.equal(tm.get('s1').confidence, 'high');
  assert.equal(tm.get('clk:c9').confidence, 'medium');
  const weights = modelWeights('linear', touches, T0 + 3 * H).map((w) => ({ model: 'linear', touch_session_id: w.id, weight: w.weight }));
  const rows = creditRows({ ws: 'jonmac', personId: 'p', conv: { id: 'x', kind: 'purchase', at: T0 + 3 * H, day_local: '2026-12-01', value_cents: 100 }, weights, touchMap: tm, nowMs: 1 });
  assert.deepEqual(rows.map((r) => [r.touch_session_id, r.confidence, r.value_cents]), [['s1', 'high', 50], ['clk:c9', 'medium', 50]]);
});

// ---- TST-F53: models ----
test('TST-F53: 2 touches + 9700 cents: every model sums to 9700; last/first all on one touch; linear even', () => {
  const touches = [{ id: 'a', at: T0 }, { id: 'b', at: T0 + 24 * H }];
  const conv = T0 + 48 * H;
  for (const m of MODELS) {
    const w = modelWeights(m, touches, conv);
    assert.ok(Math.abs(w.reduce((s, x) => s + x.weight, 0) - 1) < 1e-9, m);
    assert.equal(allocateCents(9700, w.map((x) => x.weight)).reduce((s, x) => s + x, 0), 9700, m);
  }
  assert.deepEqual(modelWeights('last_click', touches, conv), [{ id: 'b', weight: 1 }]);
  assert.deepEqual(modelWeights('first_click', touches, conv), [{ id: 'a', weight: 1 }]);
  assert.deepEqual(allocateCents(9700, modelWeights('linear', touches, conv).map((x) => x.weight)), [4850, 4850]);
  const td = modelWeights('time_decay', touches, conv);
  assert.ok(td[1].weight > td[0].weight); // the newer touch weighs more (7-day half-life)
  assert.ok(Math.abs(td[0].weight / td[1].weight - 2 ** (-1 / 7)) < 1e-9);
  assert.deepEqual(modelWeights('u_shaped', touches, conv).map((x) => x.weight), [0.5, 0.5]);
  const three = [...touches, { id: 'c', at: T0 + 30 * H }];
  assert.deepEqual(modelWeights('u_shaped', three, conv).map((x) => +x.weight.toFixed(4)), [0.4, 0.2, 0.4]);
  assert.deepEqual(Object.keys(PENDING_MODELS).sort(), ['depreciation', 'scientific']);
  assert.deepEqual(allocateCents(100, [1 / 3, 1 / 3, 1 / 3]), [34, 33, 33]);
  assert.deepEqual(allocateCents(-100, [0.5, 0.5]), [-50, -50]);
});

test('TST-F53: no touches -> one "none" row, source "No tracked clicks", not traced', async () => {
  assert.deepEqual(modelWeights('linear', [{ id: 'late', at: T0 + H }], T0), [{ id: NO_TOUCH, weight: 1 }]);
  const db = freshDb();
  const { person_id: pid } = await identify(db, { identifiers: { email: 'none@example.com' }, at: T0 });
  payment(db, { id: 'pn', person_id: pid, at: T0, net_cents: 1000 });
  await recalcPerson(db, pid, { nowMs: T0 });
  const rows = credits(db);
  assert.equal(rows.length, 3);
  assert.ok(rows.every((r) => r.touch_session_id === NO_TOUCH && r.source === NO_TOUCH_LABEL && r.confidence === null && r.value_cents === 1000));
  assert.equal(isTraced(rows), false);
});

// ---- touches (7.1) ----
test('touches: bot/team/test and same-site sessions are not touches; external referrer and UTMs are', () => {
  assert.equal(isTouchSession({ utm_source: 'x', is_bot: 1 }), false);
  assert.equal(isTouchSession({ utm_source: 'x', team: 1 }), false);
  assert.equal(isTouchSession({ referrer_host: 'www.jonmac.ai' }), false);
  assert.equal(isTouchSession({ referrer_host: 'checkout.commas.io' }), false);
  assert.equal(isTouchSession({ referrer_host: 'chatgpt.com' }), true);
  assert.equal(isTouchSession({ utm_medium: 'email' }), true);
  assert.equal(isTouchSession({}), false);
});

test('touches: a click joins its landing session within 30 min; an unjoined click is touch clk:<id>; organic video link -> piece ad', () => {
  const links = new Map([['L1', { id: 'L1', piece_id: 'yt-200' }]]);
  const sessions = [{ id: 's1', visitor_id: 'v', started_at: T0 + 10 * 60e3, day_local: 'd' }]; // no UTMs: a touch only through the click
  const clicks = [
    { id: 'c1', visitor_id: 'v', link_id: 'L1', at: T0, day_local: 'd' },
    { id: 'c2', visitor_id: 'v', link_id: 'L1', at: T0 + 5 * H, day_local: 'd' },
    { id: 'c3', visitor_id: 'v', at: T0, is_bot: 1, day_local: 'd' },
  ];
  const t = buildTouches({ sessions, clicks, links });
  assert.deepEqual(t.map((x) => x.id), ['s1', 'clk:c2']);
  assert.equal(t[0].labels.ad_id, 'piece:yt-200');
  assert.equal(t[0].labels.platform, 'youtube');
  assert.equal(t[1].labels.ad_id, 'piece:yt-200');
  assert.equal(touchLabels({ session: { landing_url: META_URL, click_id_kind: 'fbclid', click_id: 'x' } }).campaign_id, 'c1');
});

test('labels refresh after a tt_session_class change; weights stay frozen', async () => {
  const db = freshDb();
  const pid = await installmentScenario(db);
  await recalcPerson(db, pid, { nowMs: T0 + 3 * H });
  const before = frozen(db);
  assert.equal(credits(db, "model = 'last_click'")[0].source, 'facebook');
  db.sqlite.prepare("INSERT INTO tt_session_class (session_id, rules_version, channel, platform, source, classified_at) VALUES ('s_meta', 2, 'paid_social', 'meta', 'Meta Ads', ?)").run(T0);
  await recalcPerson(db, pid, { nowMs: T0 + 4 * H });
  const lc = credits(db, "model = 'last_click'");
  assert.equal(lc.length, 1);
  assert.equal(lc[0].source, 'Meta Ads');
  assert.equal(lc[0].channel, 'paid_social');
  assert.equal(lc[0].computed_at, T0 + 4 * H);
  assert.deepEqual(frozen(db), before);
});

// ---- identity (6.3 - 6.5) ----
test('identity: normalisers', () => {
  assert.equal(normEmail('  Jon.Mac+x@Gmail.COM '), 'jon.mac+x@gmail.com');
  assert.equal(normEmail('bad@'), null);
  assert.equal(normEmail('a b@x.com'), null);
  assert.equal(normPhone('(250) 555-0100'), '+12505550100');
  assert.equal(normPhone('1-250-555-0100'), '+12505550100');
  assert.equal(normPhone('+44 20 7946 0958'), '+442079460958');
  assert.equal(normPhone('0044 20 7946 0958'), '+442079460958');
  assert.equal(normPhone('555-0100'), null);
  assert.equal(normIg('https://www.instagram.com/Jon.Mac/?hl=en'), 'jon.mac');
  assert.equal(normIg('@jon_mac'), 'jon_mac');
  assert.deepEqual(normaliseIdentifiers({ email: 'A@x.com', phone: 'nope', external: { commas: ' c_1 ' } }),
    [{ kind: 'email', value: 'a@x.com' }, { kind: 'external:commas', value: 'c_1' }]);
});

test('identity: identify creates a person and links the visitor and its earlier sessions; a 2nd call finds the same person', async () => {
  const db = freshDb();
  visitor(db, 'v1', T0 - 24 * H);
  session(db, { id: 's1', visitor_id: 'v1', started_at: T0 - 24 * H, landing_url: YT_URL });
  const a = await identify(db, { visitorId: 'v1', identifiers: { email: 'X@example.com', phone: '250 555 0100' }, at: T0 });
  assert.equal(a.created, true);
  const p = db.sqlite.prepare('SELECT * FROM tt_people WHERE id = ?').get(a.person_id);
  assert.equal(p.first_seen_at, T0 - 24 * H);
  assert.equal(p.email, 'x@example.com');
  assert.equal(p.phone, '+12505550100');
  assert.equal(db.sqlite.prepare("SELECT person_id FROM tt_sessions WHERE id = 's1'").get().person_id, a.person_id);
  assert.equal(db.sqlite.prepare("SELECT person_id FROM tt_visitors WHERE id = 'v1'").get().person_id, a.person_id);
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS n FROM tt_identities').get().n, 2);
  const b = await identify(db, { identifiers: { email: 'x@EXAMPLE.com' }, at: T0 + H });
  assert.deepEqual([b.person_id, b.created], [a.person_id, false]);
});

test('identity: one form with two known people merges into the older; loser marked, rows re-pointed, merge logged', async () => {
  const db = freshDb();
  const old = await identify(db, { identifiers: { email: 'old@example.com' }, at: T0 });
  const neu = await identify(db, { identifiers: { phone: '2505550199' }, at: T0 + 24 * H, name: 'New Name' });
  payment(db, { id: 'pz', person_id: neu.person_id, at: T0 + 25 * H, net_cents: 100 });
  const r = await identify(db, { identifiers: { email: 'old@example.com', phone: '+1 250 555 0199' }, at: T0 + 48 * H });
  assert.equal(r.person_id, old.person_id);
  assert.deepEqual(r.merged, [neu.person_id]);
  assert.equal(db.sqlite.prepare('SELECT merged_into FROM tt_people WHERE id = ?').get(neu.person_id).merged_into, old.person_id);
  assert.equal(db.sqlite.prepare('SELECT name FROM tt_people WHERE id = ?').get(old.person_id).name, 'New Name');
  assert.equal(db.sqlite.prepare("SELECT person_id FROM tt_payments WHERE id = 'pz'").get().person_id, old.person_id);
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS n FROM tt_identities WHERE person_id = ?').get(old.person_id).n, 2);
  const log = db.sqlite.prepare('SELECT * FROM tt_person_merges').all();
  assert.equal(log.length, 1);
  assert.deepEqual([log[0].winner_id, log[0].loser_id, log[0].matched_kind], [old.person_id, neu.person_id, 'phone']);
  assert.equal((await livePerson(db, neu.person_id)).id, old.person_id);
  assert.equal(await mergePeople(db, old.person_id, neu.person_id), old.person_id); // already merged: no-op
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS n FROM tt_person_merges').get().n, 1);
});

test('identity: linkPayment by an aliased visitor id sets person_id and first_purchase_at', async () => {
  const db = freshDb();
  visitor(db, 'v1', T0);
  db.sqlite.prepare("INSERT INTO tt_visitor_aliases (kind, value, visitor_id, created_at) VALUES ('mf_vid', 'old-mf-1', 'v1', ?)").run(T0);
  payment(db, { id: 'pa', at: T0 + H, net_cents: 500 });
  const r = await linkPayment(db, 'pa', { visitorId: 'old-mf-1' });
  assert.ok(r.person_id);
  assert.equal(db.sqlite.prepare("SELECT person_id FROM tt_payments WHERE id = 'pa'").get().person_id, r.person_id);
  const p = db.sqlite.prepare('SELECT created_via, first_purchase_at FROM tt_people WHERE id = ?').get(r.person_id);
  assert.deepEqual([p.created_via, p.first_purchase_at], ['payment', T0 + H]);
  assert.deepEqual(await linkPayment(db, 'missing', {}), { person_id: null, error: 'no payment' });
});

// ---- ATTR-RECALC job ----
test('ATTR-RECALC: dry run writes nothing; a real run writes credits; afterRulesApply resets the cursor', async () => {
  const db = freshDb();
  await installmentScenario(db);
  const job = JOBS.get('ATTR-RECALC');
  assert.ok(job);
  const dry = await job.run({ db, cursor: null, dryRun: true, nowMs: T0 + 3 * H });
  assert.equal(dry.counts.rows, 3);
  assert.equal(dry.cursor, null);
  assert.equal(credits(db).length, 0);
  assert.equal(frozen(db).length, 0);
  await job.run({ db, cursor: null, dryRun: false, nowMs: T0 + 3 * H });
  assert.equal(credits(db).length, 3);
  db.sqlite.prepare("INSERT OR REPLACE INTO tr_collectors (name, status, updated_at, cursor) VALUES ('ATTR-RECALC', 'live', 'x', 'pay1')").run();
  await afterRulesApply(db);
  assert.equal(db.sqlite.prepare("SELECT cursor FROM tr_collectors WHERE name = 'ATTR-RECALC'").get().cursor, null);
});

// Planted (review b4007bcc): D1 allows at most 100 bound parameters per statement, so a person with more than 100
// visitors or linked clicks must still load (IN lists split into chunks).
test('planted: loadTouches with 150 visitors and 150 link clicks stays under the D1 100-parameter limit', async () => {
  const db = freshDb();
  const pid = (await identify(db, { identifiers: { email: 'many@example.com' }, at: T0 })).person_id;
  for (let i = 0; i < 150; i++) {
    visitor(db, `vm${i}`, T0, pid);
    session(db, { id: `sm${i}`, visitor_id: `vm${i}`, started_at: T0 + i, landing_url: YT_URL, utm_source: 'youtube', utm_medium: 'organic', link_id: `lm${i}` });
    db.sqlite.prepare("INSERT INTO tt_clicks (id, link_id, origin, origin_id, at, day_local, visitor_id) VALUES (?, ?, 'tt', ?, ?, ?, ?)").run(`cm${i}`, `lm${i}`, `cm${i}`, T0 + i, day(T0), `vm${i}`);
  }
  const d1 = { ...db, prepare: (sql) => {
    const st = db.prepare(sql);
    return { ...st, bind: (...a) => { if (a.length > 100) throw new Error(`too many SQL variables (${a.length})`); return st.bind(...a); } };
  } };
  const touches = await loadTouches(d1, pid);
  assert.equal(touches.filter((t) => t.id.startsWith('sm')).length, 150);
});
