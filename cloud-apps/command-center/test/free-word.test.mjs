// jonmac.ai/free-<word> pages + their emails (card t_a7c0ca69a1a64e77). Planted tests: each fails on the code before this card.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import worker from '../src/worker.js';
import { sqliteD1 } from './sqlited1.mjs';
import './dnsstub.mjs';
import { FREE_EMAILS, renderFreeEmail } from '../src/freemail.js';
import { sendFree, sendEmailZero, runFreeSequence, setFreeOn, freeGate, closeStale, idemKey, FREE_MAX_CHECK } from '../src/freeseq.js';
import { unsubUrl } from '../src/skoolseq.js';
import { sentCounts, capCheck } from '../src/resendcap.js';
import { parseContent, upsertStatements, NO_ROUTE } from '../scripts/free-content-sync.mjs';
import { freeWordRoute } from '../src/freeword.js';
import { loadFreeWord } from '../src/freeseq.js';

const SECRET = 'test-session-secret-32-bytes-ok!';
const KEY = 're_test_key_do_not_print_123456';
const T0 = Date.parse('2026-12-18T14:00:00Z'); // 07:00 Kelowna, the send hour
const DAY = 864e5;
const iso = (ms) => new Date(ms).toISOString();
const ITEM = (word, extra = {}) => ({ word, videoId: 'abcDEF12345', channel: 'Jon Mac', title: `Video ${word}`, topic: 'Claude agent', prompt: `You are my ${word} agent. Do the thing.`, checklist: ['one', 'two', 'three', 'four', 'five'], ...extra });
const WH = `whsec_${Buffer.from('webhook-test-secret').toString('base64')}`;
const mkenv = (extra = {}) => ({ DB: sqliteD1(), SESSION_SECRET: SECRET, RESEND_WEBHOOK_SECRET: WH, RESEND_API_KEY_SKOOLSEQ: KEY, SKOOL_ADDRESS: '1 Test Street, Kelowna BC', ...extra });
async function sync(e, json, { register = true } = {}) { // register: the word's Skool word link (/track words, skool_words)
  const { items } = parseContent(json);
  for (const s of upsertStatements(items, T0)) await e.DB.prepare(s.sql).bind(...s.args).run();
  if (register) for (const it of items) await e.DB.prepare('INSERT OR IGNORE INTO skool_words (word, title, created_at) VALUES (?, ?, ?)').bind(it.word, `Video ${it.word}`, iso(T0)).run();
  return items.length;
}
async function allOn(e) {
  await e.DB.prepare("INSERT INTO skool_settings (key, value, updated_at) VALUES ('skool_sequence_on', '1', ?) ON CONFLICT(key) DO UPDATE SET value = '1'").bind(iso(T0)).run();
  await setFreeOn(e.DB, true, T0);
}
function resendMock({ status = 200 } = {}) {
  const calls = []; let n = 0;
  const fn = async (url, init) => { calls.push(JSON.parse(init.body)); return status === 200 ? new Response(JSON.stringify({ id: `re-${++n}` })) : new Response(JSON.stringify({ message: 'daily quota exceeded' }), { status }); };
  fn.calls = calls;
  return fn;
}
async function go(e, path, { method = 'GET', form, raw, headers = {} } = {}) {
  const waits = [];
  const h = new Headers(headers);
  let body = raw;
  if (form) { h.set('Content-Type', 'application/x-www-form-urlencoded'); body = new URLSearchParams(form).toString(); }
  const r = await worker.fetch(new Request(`https://jonmac.ai${path}`, { method, headers: h, body, redirect: 'manual' }), e, { waitUntil: (p) => waits.push(p) });
  await Promise.all(waits);
  return { status: r.status, text: await r.text() };
}
const rows = async (e, sql, ...b) => (await e.DB.prepare(sql).bind(...b).all()).results;

test('unknown word is a real 404 page; a synced word is a 200 page with headline, thumbnail, form, no price', async () => {
  const e = mkenv();
  await sync(e, { claude: ITEM('claude') });
  const miss = await go(e, '/free-nosuchword');
  assert.equal(miss.status, 404);
  assert.match(miss.text, /Page not found/);
  const ok = await go(e, '/free-claude');
  assert.equal(ok.status, 200);
  assert.match(ok.text, /Free Claude agent starter prompt \+ checklist/);
  assert.match(ok.text, /i\.ytimg\.com\/vi\/abcDEF12345\/hqdefault\.jpg/);
  assert.match(ok.text, /name="first_name"/);
  assert.match(ok.text, /name="website"/); // honeypot
  assert.match(ok.text, /viewport/);
  assert.doesNotMatch(ok.text, /\$\s?\d/);
  assert.doesNotMatch(ok.text, /You are my claude agent/); // the prompt only after sign-up
});

test('email copy: AI Agents Lab only, never the two old group names', () => {
  assert.equal(FREE_EMAILS.length, 8);
  let agents = 0;
  for (let d = 0; d < FREE_EMAILS.length; d++) {
    const m = renderFreeEmail(d, { word: 'claude', topic: 'Claude agent', prompt: 'P', checklist: ['a', 'b', 'c', 'd', 'e'], unsubUrl: 'https://jonmac.ai/u/x', business: 'Jon Mac' });
    const all = `${m.subject}\n${m.text}\n${m.html}`;
    assert.doesNotMatch(all, /AI (Video|Income) Lab/i, `day ${d}`);
    if (/AI Agents Lab/.test(all)) agents++;
  }
  assert.ok(agents >= 7, `AI Agents Lab named in ${agents} of 8`);
  assert.doesNotMatch(readFileSync(new URL('../src/freemail.js', import.meta.url), 'utf8'), /AI (Video|Income) Lab/);
});

test('no bare skool.com link in any free email; every link is the tracked jonmac.ai/<word>?p=emailN', () => {
  for (let d = 0; d < FREE_EMAILS.length; d++) {
    const m = renderFreeEmail(d, { word: 'claude', topic: 'Claude agent', prompt: 'P', checklist: ['a', 'b', 'c', 'd', 'e'], unsubUrl: 'https://jonmac.ai/u/x', business: 'Jon Mac' });
    const all = `${m.text}\n${m.html}`;
    assert.doesNotMatch(all, /skool\.com/i, `day ${d}`);
    assert.ok(all.includes(`https://jonmac.ai/claude?p=email${d}`), `day ${d} tracked link`);
    for (const u of all.match(/https?:\/\/[^\s"'<>)]+/g) || []) assert.ok(u.startsWith('https://jonmac.ai/'), `day ${d}: ${u}`);
  }
});

test('cap guard: at 85 sends today the email is queued and logged, not sent or dropped; a Resend 429 queues too', async () => {
  const e = mkenv();
  await sync(e, { claude: ITEM('claude') });
  await allOn(e);
  for (let i = 0; i < 85; i++) await e.DB.prepare("INSERT INTO free_sends (email, word, day, status, attempts, sent_at, created_at) VALUES (?, 'claude', 0, 'sent', 1, ?, ?)").bind(`p${i}@example.com`, iso(T0 - 3600e3), iso(T0 - 3600e3)).run();
  const content = { word: 'claude', topic: 'Claude agent', prompt: 'P', checklist: ['a', 'b', 'c', 'd', 'e'] };
  const f = resendMock();
  assert.equal(await sendFree(e, { email: 'new@example.com', day: 0, content }, T0, f), 'held');
  assert.equal(f.calls.length, 0);
  assert.deepEqual(await rows(e, "SELECT status FROM free_sends WHERE email = 'new@example.com'"), [{ status: 'queued' }]);
  assert.equal((await rows(e, "SELECT reason FROM resend_cap_holds WHERE email = 'new@example.com'"))[0].reason, 'daily-cap');
  // Next UTC day: the cap is fresh, the queued email 0 goes out from the cron.
  const f2 = resendMock();
  const out = await runFreeSequence(e, T0 + DAY, f2);
  assert.equal(out.sent, 1);
  assert.equal(f2.calls[0].to[0], 'new@example.com');
  // Resend says quota: back to queued, attempt not counted.
  const e2 = mkenv();
  await allOn(e2);
  const q = resendMock({ status: 429 });
  assert.equal(await sendFree(e2, { email: 'q@example.com', day: 0, content }, T0, q), 'held');
  assert.deepEqual(await rows(e2, "SELECT status, attempts FROM free_sends WHERE email = 'q@example.com'"), [{ status: 'queued', attempts: 0 }]);
});

test('free send switch off (default): sign-up works, no Resend call, email 0 queued; switch on sends it', async () => {
  const e = mkenv();
  await sync(e, { claude: ITEM('claude') });
  await e.DB.prepare("INSERT INTO skool_settings (key, value, updated_at) VALUES ('skool_sequence_on', '1', ?)").bind(iso(T0)).run();
  assert.equal(await freeGate(e), 'free-off');
  const f = resendMock();
  assert.equal(await sendEmailZero(e, { email: 'a@example.com', word: 'claude', check: 'valid' }, T0, f), 'queued');
  assert.equal(f.calls.length, 0);
  assert.equal((await runFreeSequence(e, T0, f)).skipped, 'free-off');
  assert.equal(f.calls.length, 0);
  assert.deepEqual(await rows(e, 'SELECT day, status FROM free_sends'), [{ day: 0, status: 'queued' }]);
  await setFreeOn(e.DB, true, T0);
  const out = await runFreeSequence(e, T0 + 900e3, f);
  assert.equal(out.sent, 1);
  assert.equal(f.calls.length, 1);
});

test('sign-up: lead stored as free-<word> with v, first name, video, utm; prompt + checklist shown at once', async () => {
  const e = mkenv();
  await sync(e, { claude: ITEM('claude') });
  const r = await go(e, '/free-claude', { method: 'POST', form: { first_name: 'Ana', email: 'reader@example.com', utm_source: 'yt', website: '' }, headers: { 'CF-Connecting-IP': '203.0.113.9' } });
  assert.equal(r.status, 200);
  assert.match(r.text, /You are my claude agent/);
  assert.match(r.text, /<li>five<\/li>/);
  const [lead] = await rows(e, 'SELECT slug, v, first_name, video_id, channel, utm FROM skool_leads');
  assert.deepEqual({ ...lead }, { slug: 'free-claude', v: 'claude', first_name: 'Ana', video_id: 'abcDEF12345', channel: 'Jon Mac', utm: '{"utm_source":"yt"}' });
  assert.deepEqual(await rows(e, 'SELECT word, day, status FROM free_sends'), [{ word: 'claude', day: 0, status: 'queued' }]); // switch off: queued
});

test('bot submit rejected: honeypot stores and sends nothing, oversize body 413, bad email 400, 6th per IP 429', async () => {
  const e = mkenv();
  await sync(e, { claude: ITEM('claude') });
  const bot = await go(e, '/free-claude', { method: 'POST', form: { email: 'bot@example.com', website: 'http://spam' } });
  assert.equal(bot.status, 200);
  assert.equal((await rows(e, 'SELECT * FROM skool_leads')).length, 0);
  assert.equal((await rows(e, 'SELECT * FROM free_sends')).length, 0);
  assert.equal((await go(e, '/free-claude', { method: 'POST', form: { email: 'x@example.com', first_name: 'x'.repeat(3000) } })).status, 413);
  assert.equal((await go(e, '/free-claude', { method: 'POST', form: { email: 'not-an-email' } })).status, 400);
  const ip = { 'CF-Connecting-IP': '198.51.100.7' };
  for (let i = 0; i < 5; i++) assert.equal((await go(e, '/free-claude', { method: 'POST', form: { email: `r${i}@example.com` }, headers: ip })).status, 200);
  assert.equal((await go(e, '/free-claude', { method: 'POST', form: { email: 'r9@example.com' }, headers: ip })).status, 429);
});

test('re-sync adds a new word without code change, never deletes, skips bad items with a reason', async () => {
  const e = mkenv();
  assert.equal(await sync(e, { claude: ITEM('claude') }), 1);
  assert.equal((await go(e, '/free-gemini')).status, 404);
  const { items, skipped } = parseContent([ITEM('gemini'), ITEM('bad', { videoId: 'x' }), ITEM('short', { checklist: ['a'] })]);
  assert.equal(items.length, 1);
  assert.deepEqual(skipped.map((s) => s.reason), ['bad videoId', 'checklist not 5-8 steps']);
  await sync(e, [ITEM('gemini')]);
  assert.equal((await go(e, '/free-gemini')).status, 200);
  assert.equal((await go(e, '/free-claude')).status, 200); // still there
});

test('dedupe: one daily series per email; a live /free series means email 0 only, the earliest free word owns days 1-7', async () => {
  const e = mkenv();
  await sync(e, { claude: ITEM('claude'), gemini: ITEM('gemini') });
  await allOn(e);
  const lead = (slug, email, at) => e.DB.prepare("INSERT INTO skool_leads (slug, email, at, last_at, email_check, v) VALUES (?, ?, ?, ?, 'valid', ?)").bind(slug, email, iso(at), iso(at), slug.replace(/^free-/, '')).run();
  const sent0 = (email, word) => e.DB.prepare("INSERT INTO free_sends (email, word, day, status, attempts, sent_at, created_at) VALUES (?, ?, 0, 'sent', 1, ?, ?)").bind(email, word, iso(T0 - DAY), iso(T0 - DAY)).run();
  await lead('free', 'both@example.com', T0 - 2 * DAY); // in the existing /free series, not finished
  await lead('free-claude', 'both@example.com', T0 - DAY);
  await sent0('both@example.com', 'claude');
  await lead('free-claude', 'two@example.com', T0 - DAY);
  await lead('free-gemini', 'two@example.com', T0 - DAY + 60e3);
  await sent0('two@example.com', 'claude');
  await sent0('two@example.com', 'gemini');
  const f = resendMock();
  const out = await runFreeSequence(e, T0, f);
  assert.equal(out.sent, 1);
  assert.deepEqual(f.calls.map((c) => [c.to[0], c.tags.find((t) => t.name === 'word').value, c.tags.find((t) => t.name === 'day').value]), [['two@example.com', 'claude', '1']]);
  // Same Kelowna day again: nothing more (one email per day).
  assert.equal((await runFreeSequence(e, T0 + 900e3, f)).sent, 0);
});

// A Resend mock that keeps the Idempotency-Key header of each call.
function keyMock() {
  const keys = []; let n = 0;
  const fn = async (url, init) => { keys.push(new Headers(init.headers).get('Idempotency-Key')); return new Response(JSON.stringify({ id: `re-${++n}` })); };
  fn.keys = keys;
  return fn;
}
const sending = (e, email, claimedMs, attempts = 1) => e.DB.prepare("INSERT INTO free_sends (email, word, day, status, attempts, created_at, claimed_at) VALUES (?, 'claude', 0, 'sending', ?, ?, ?)").bind(email, attempts, iso(claimedMs), iso(claimedMs)).run();

test('stale sending row (claimed 31 min ago) is retried and sent exactly once with the same Idempotency-Key', async () => {
  const e = mkenv();
  await sync(e, { claude: ITEM('claude') });
  await allOn(e);
  await sending(e, 'cut@example.com', T0 - 31 * 60e3);
  const f = keyMock();
  assert.equal((await runFreeSequence(e, T0, f)).sent, 1);
  assert.deepEqual(f.keys, [await idemKey('cut@example.com', 'claude', 0)]);
  assert.doesNotMatch(f.keys[0], /@/);
  assert.deepEqual(await rows(e, "SELECT status, attempts FROM free_sends WHERE email = 'cut@example.com'"), [{ status: 'sent', attempts: 2 }]);
  assert.equal((await runFreeSequence(e, T0 + 900e3, f)).sent, 0);
  assert.equal(f.keys.length, 1);
});

test('fresh sending row (claimed 5 min ago) is not retried, a 31 min one next to it is', async () => {
  const e = mkenv();
  await sync(e, { claude: ITEM('claude') });
  await allOn(e);
  await sending(e, 'busy@example.com', T0 - 5 * 60e3);
  await sending(e, 'cut@example.com', T0 - 31 * 60e3);
  const f = keyMock();
  assert.equal((await runFreeSequence(e, T0, f)).sent, 1);
  assert.deepEqual(f.keys, [await idemKey('cut@example.com', 'claude', 0)]);
  assert.doesNotMatch(f.keys[0], /@/);
  assert.deepEqual(await rows(e, "SELECT status FROM free_sends WHERE email = 'busy@example.com'"), [{ status: 'sending' }]);
});

test('sending row claimed 21 h ago is closed (stale-sending, email 0 then gave-up) and never sent', async () => {
  const e = mkenv();
  await sync(e, { claude: ITEM('claude') });
  await allOn(e);
  await sending(e, 'old@example.com', T0 - 21 * 3600e3);
  const f = keyMock();
  assert.equal((await runFreeSequence(e, T0, f)).sent, 0);
  assert.equal(f.keys.length, 0);
  assert.deepEqual(await rows(e, "SELECT status, error FROM free_sends WHERE email = 'old@example.com'"), [{ status: 'skipped', error: 'gave-up: stale-sending' }]);
  assert.equal((await runFreeSequence(e, T0 + 3600e3, f)).sent, 0);
  assert.equal(f.keys.length, 0);
});

test('cap count: a stale sending row claimed yesterday (UTC) is not in today\'s count; one claimed today is', async () => {
  const e = mkenv();
  await sending(e, 'y@example.com', T0 - 15 * 3600e3); // 23:00 UTC the day before
  await closeStale(e.DB, T0);
  assert.equal((await sentCounts(e.DB, 'RESEND_API_KEY_SKOOLSEQ', T0)).day, 0);
  assert.equal((await capCheck(e, 'RESEND_API_KEY_SKOOLSEQ', T0)).used.day, 0);
  const e2 = mkenv();
  await sending(e2, 'y@example.com', T0 - 15 * 3600e3); // still 'sending' (never closed): yesterday's, not today's
  assert.equal((await capCheck(e2, 'RESEND_API_KEY_SKOOLSEQ', T0)).used.day, 0);
  await sending(e2, 't@example.com', T0 - 3600e3);
  assert.equal((await capCheck(e2, 'RESEND_API_KEY_SKOOLSEQ', T0)).used.day, 1);
});

test('page copy promises daily emails only when sending is on (GET page and thanks page)', async () => {
  const MAIL = /one email a day|inbox/i;
  const off = mkenv();
  await sync(off, { claude: ITEM('claude') });
  const offPage = await go(off, '/free-claude');
  assert.equal(offPage.status, 200);
  assert.doesNotMatch(offPage.text, MAIL);
  assert.match(offPage.text, /We may email you tips/);
  const offThanks = await go(off, '/free-claude', { method: 'POST', form: { email: 'off@example.com', website: '' } });
  assert.equal(offThanks.status, 200);
  assert.doesNotMatch(offThanks.text, MAIL);
  const on = mkenv();
  await sync(on, { claude: ITEM('claude') });
  await allOn(on);
  const onPage = await go(on, '/free-claude');
  assert.match(onPage.text, /Up to one email a day/);
  assert.match(onPage.text, /inbox/);
  const onThanks = await go(on, '/free-claude', { method: 'POST', form: { email: 'on@example.com', website: '' } });
  assert.equal(onThanks.status, 200);
  assert.match(onThanks.text, /email you a copy/);
});

// build7 (review-606): planted tests for the stale-series, query-cost, late-switch-on and stop-rule findings.
const addLead = (e, slug, email, at) => e.DB.prepare("INSERT INTO skool_leads (slug, email, at, last_at, email_check, v) VALUES (?, ?, ?, ?, 'valid', ?)").bind(slug, email, iso(at), iso(at), slug.replace(/^free-/, '')).run();
const addSend = (e, email, word, day, status, atMs, attempts = 1, error = null) => e.DB.prepare('INSERT INTO free_sends (email, word, day, status, attempts, error, sent_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
  .bind(email, word, day, status, attempts, error, status === 'sent' ? iso(atMs) : null, iso(atMs)).run();
const dayOf = (c) => c.tags.find((t) => t.name === 'day').value;

test('an old /free lead (30 days, never mailed) is not a live series: free day 1 still sends', async () => {
  const e = mkenv();
  await sync(e, { claude: ITEM('claude') });
  await allOn(e);
  await addLead(e, 'free', 'old@example.com', T0 - 30 * DAY);
  await addLead(e, 'free-claude', 'old@example.com', T0 - DAY);
  await addSend(e, 'old@example.com', 'claude', 0, 'sent', T0 - DAY);
  const f = resendMock();
  assert.equal((await runFreeSequence(e, T0, f)).sent, 1);
  assert.deepEqual(f.calls.map((c) => [c.to[0], dayOf(c)]), [['old@example.com', '1']]);
});

test('daily run: finished and blocked leads are filtered in SQL, so a due lead behind many of them still sends, in few queries', async () => {
  const e = mkenv();
  await sync(e, { claude: ITEM('claude') });
  await allOn(e);
  for (let i = 0; i < FREE_MAX_CHECK + 10; i++) {
    const a = `done${i}@example.com`;
    await addLead(e, 'free-claude', a, T0 - 10 * DAY + i);
    for (let d = 0; d <= 7; d++) await addSend(e, a, 'claude', d, 'sent', T0 - (9 - d) * DAY);
  }
  await addLead(e, 'free-claude', 'blocked@example.com', T0 - 9 * DAY);
  await addSend(e, 'blocked@example.com', 'claude', 0, 'sent', T0 - 9 * DAY);
  await addSend(e, 'blocked@example.com', 'claude', 1, 'failed', T0 - 8 * DAY, 3, 'boom');
  await addLead(e, 'free-claude', 'due@example.com', T0 - 2 * DAY);
  await addSend(e, 'due@example.com', 'claude', 0, 'sent', T0 - 2 * DAY);
  const db = e.DB; let n = 0;
  e.DB = { prepare: (sql) => { n++; return db.prepare(sql); } };
  const f = resendMock();
  assert.equal((await runFreeSequence(e, T0, f)).sent, 1);
  assert.deepEqual(f.calls.map((c) => [c.to[0], dayOf(c)]), [['due@example.com', '1']]);
  assert.ok(n < 30, `queries: ${n}`);
});

test('late switch-on: a 10-day-old queued email 0 is closed aged-out, days 1-7 start; out-of-attempts email 0 closes with a reason', async () => {
  const e = mkenv();
  await sync(e, { claude: ITEM('claude') });
  await addLead(e, 'free-claude', 'late@example.com', T0 - 10 * DAY);
  await addSend(e, 'late@example.com', 'claude', 0, 'queued', T0 - 10 * DAY, 0, 'free-off');
  await addLead(e, 'free-claude', 'gave@example.com', T0 - 2 * DAY);
  await addSend(e, 'gave@example.com', 'claude', 0, 'failed', T0 - 2 * DAY, 3, 'bad thing');
  const f = resendMock();
  assert.equal((await runFreeSequence(e, T0 - 3600e3, f)).skipped, 'free-off'); // closing happens while switched off too
  assert.deepEqual(await rows(e, 'SELECT email, status, error FROM free_sends ORDER BY email'), [
    { email: 'gave@example.com', status: 'skipped', error: 'gave-up: bad thing' }, { email: 'late@example.com', status: 'skipped', error: 'aged-out' }]);
  await allOn(e);
  const out = await runFreeSequence(e, T0, f);
  assert.equal(out.sent, 2);
  assert.deepEqual(f.calls.map((c) => [c.to[0], dayOf(c)]).sort(), [['gave@example.com', '1'], ['late@example.com', '1']]);
});

test('stop rules on free mail: unsubscribe link, bounce and complaint webhooks on a free_sends resend_id stop the next day', async () => {
  const e = mkenv();
  await sync(e, { claude: ITEM('claude') });
  await allOn(e);
  for (const a of ['un@example.com', 'bounce@example.com', 'spam@example.com', 'keep@example.com']) await addLead(e, 'free-claude', a, T0 - 2 * DAY);
  for (const a of ['un@example.com', 'bounce@example.com', 'spam@example.com', 'keep@example.com']) await e.DB.prepare("INSERT INTO free_sends (email, word, day, status, attempts, resend_id, sent_at, created_at) VALUES (?, 'claude', 0, 'sent', 1, ?, ?, ?)").bind(a, `rid-${a}`, iso(T0 - 2 * DAY), iso(T0 - 2 * DAY)).run();
  const un = new URL(await unsubUrl(e, 'un@example.com'));
  assert.equal((await go(e, `${un.pathname}${un.search}`)).status, 200);
  const sig = async (raw) => {
    const key = await crypto.subtle.importKey('raw', Buffer.from(WH.replace('whsec_', ''), 'base64'), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const ts = Math.floor(Date.now() / 1000);
    const s = Buffer.from(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`msg_1.${ts}.${raw}`))).toString('base64');
    return { 'Content-Type': 'application/json', 'svix-id': 'msg_1', 'svix-timestamp': String(ts), 'svix-signature': `v1,${s}` };
  };
  for (const [type, a, extra] of [['email.bounced', 'bounce@example.com', { bounce: { type: 'Permanent' } }], ['email.complained', 'spam@example.com', {}]]) {
    const raw = JSON.stringify({ type, data: { email_id: `rid-${a}`, ...extra } });
    assert.equal((await go(e, '/track/api/resend', { method: 'POST', raw, headers: await sig(raw) })).status, 200);
  }
  assert.deepEqual(await rows(e, 'SELECT email, reason FROM skool_seq_stops ORDER BY email'), [
    { email: 'bounce@example.com', reason: 'bounced' }, { email: 'spam@example.com', reason: 'complained' }, { email: 'un@example.com', reason: 'unsubscribed' }]);
  const f = resendMock();
  await runFreeSequence(e, T0, f);
  assert.deepEqual(f.calls.map((c) => c.to[0]), ['keep@example.com']);
});

test('a Skool join between claim and send: the email is skipped (stopped), never sent', async () => {
  const e = mkenv();
  await allOn(e);
  const db = e.DB;
  e.DB = { prepare: (sql) => {
    const st = db.prepare(sql);
    if (!sql.includes("'sending', 1")) return st;
    return { bind: (...a) => { const b = st.bind(...a); return { run: async () => { const r = await b.run(); await db.prepare("INSERT INTO skool_sales (id, email, name, at, created_at) VALUES ('s1', 'join@example.com', 'J', ?, ?)").bind(iso(T0), iso(T0)).run(); return r; } }; } };
  } };
  const content = { word: 'claude', topic: 'Claude agent', prompt: 'P', checklist: ['a', 'b', 'c', 'd', 'e'] };
  const f = resendMock();
  assert.equal(await sendFree(e, { email: 'join@example.com', day: 0, content }, T0, f), 'skipped');
  assert.equal(f.calls.length, 0);
  assert.deepEqual(await rows({ DB: db }, "SELECT status, error FROM free_sends WHERE email = 'join@example.com'"), [{ status: 'skipped', error: 'stopped' }]);
});

test('two overlapping cron runs send a queued email 0 once', async () => {
  const e = mkenv();
  await sync(e, { claude: ITEM('claude') });
  await allOn(e);
  await addSend(e, 'twice@example.com', 'claude', 0, 'queued', T0 - 3600e3, 0);
  const f = resendMock();
  const [a, b] = await Promise.all([runFreeSequence(e, T0, f), runFreeSequence(e, T0, f)]);
  assert.equal(a.sent + b.sent, 1);
  assert.equal(f.calls.length, 1);
});

test('free-<word> GET page is never cached and the route is case-insensitive', async () => {
  const e = mkenv();
  await sync(e, { claude: ITEM('claude') });
  const r = await worker.fetch(new Request('https://jonmac.ai/FREE-Claude'), e, { waitUntil() {} });
  assert.equal(r.status, 200);
  assert.match(r.headers.get('Cache-Control') || '', /no-store/);
});

// ---- build8: review-606b #1, #4, #6 and the tracking contract (Sydney, card t_59b5938ff9ed49e0) ----

test('a word with no Skool word link: sync flags it, page and form 404, no email; skool_links slug and code seed count', async () => {
  const { items, skipped } = parseContent([ITEM('claude'), ITEM('orphan'), ITEM('neon'), ITEM('linked')], { routed: new Set(['claude', 'linked']) });
  assert.deepEqual(items.map((i) => i.word), ['claude', 'neon', 'linked']);
  assert.deepEqual(skipped, [{ word: 'orphan', reason: NO_ROUTE }]);
  const e = mkenv();
  await sync(e, { orphan: ITEM('orphan'), neon: ITEM('neon'), linked: ITEM('linked') }, { register: false });
  await e.DB.prepare("INSERT INTO skool_links (slug, title, created_at, capture) VALUES ('linked', 'L', ?, 1)").bind(iso(T0)).run();
  assert.equal((await go(e, '/free-orphan')).status, 404);
  assert.equal((await go(e, '/free-orphan', { method: 'POST', form: { email: 'o@example.com' } })).status, 404);
  assert.equal((await rows(e, 'SELECT * FROM skool_leads')).length, 0);
  assert.equal(await loadFreeWord(e.DB, 'orphan'), null);
  await allOn(e);
  const f = resendMock();
  assert.equal(await sendEmailZero(e, { email: 'o@example.com', word: 'orphan', check: 'valid' }, T0, f), 'skipped');
  assert.equal(f.calls.length, 0);
  assert.equal((await go(e, '/free-neon')).status, 200); // code seed
  assert.equal((await go(e, '/free-linked')).status, 200); // skool_links slug
});

test('tracking: the router logs one page view per 200 GET on /free-<word>; 404, POST and HEAD log none; our code never logs one', async () => {
  const e = mkenv();
  await sync(e, { claude: ITEM('claude') });
  const views = async () => (await rows(e, "SELECT page, path, v, placement FROM optin_visits")).map((r) => ({ ...r }));
  await go(e, '/free-claude?p=desc', { headers: { 'User-Agent': 'Mozilla/5.0' } });
  assert.deepEqual(await views(), [{ page: 'freeword', path: '/free-claude', v: 'claude', placement: 'desc' }]);
  await go(e, '/free-nosuchword');
  await go(e, '/free-claude', { method: 'HEAD' });
  await go(e, '/free-claude', { method: 'POST', form: { email: 'v@example.com' } });
  assert.equal((await views()).length, 1);
  const src = readFileSync(new URL('../src/freeword.js', import.meta.url), 'utf8') + readFileSync(new URL('../src/freeseq.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /\b(saveOptinVisit|withOptinVisit|withFreeWordVisit)\s*\(|from '\.\/optinvisits\.js'|INSERT INTO optin_visits/);
});

test('tracking: saveFreeWordSignup is called exactly once per good sign-up with { word, email, check }; never for bad, bot or rate-limited', async () => {
  const e = mkenv();
  await sync(e, { claude: ITEM('claude') });
  const calls = [];
  const deps = { now: T0, save: async (req, env, o) => { calls.push(o); return { ok: true, slug: `free-${o.word}` }; }, sendZero: async () => 'queued',
    checkEmail: async (x) => (/@/.test(x) ? { ok: true, email: x, check: 'valid' } : { ok: false, message: 'bad' }) };
  const post = (form, ip = '192.0.2.1') => freeWordRoute(new Request('https://jonmac.ai/free-claude', { method: 'POST', body: new URLSearchParams(form), headers: { 'CF-Connecting-IP': ip } }), e, null, deps);
  assert.equal((await post({ email: 'Good@Example.com' })).status, 200);
  assert.deepEqual(calls, [{ word: 'claude', email: 'good@example.com', check: 'valid' }]);
  assert.equal((await post({ email: 'nope' })).status, 400);
  assert.equal((await post({ email: 'bot@example.com', website: 'x' })).status, 200);
  assert.equal(calls.length, 1);
  for (let i = 0; i < 5; i++) await e.DB.prepare("INSERT INTO skool_leads (slug, email, at, ip) VALUES ('free-claude', ?, ?, '192.0.2.9')").bind(`ip${i}@example.com`, iso(T0)).run();
  assert.equal((await post({ email: 'late@example.com' }, '192.0.2.9')).status, 429);
  assert.equal(calls.length, 1);
  // The real saver: a repeat sign-up keeps one lead row (moves last_at), as the contract says.
  for (let i = 0; i < 2; i++) await go(e, '/free-claude', { method: 'POST', form: { email: 'twice@example.com' }, headers: { 'CF-Connecting-IP': `198.51.100.${i + 1}` } });
  assert.equal((await rows(e, "SELECT * FROM skool_leads WHERE email = 'twice@example.com'")).length, 1);
});

test('tracking: every free email links jonmac.ai/<word>?p=emailN directly; the Resend payload has no tracking or link-rewrite option', async () => {
  const e = mkenv();
  await sync(e, { claude: ITEM('claude') });
  await allOn(e);
  const content = await loadFreeWord(e.DB, 'claude');
  for (let d = 0; d <= 7; d++) {
    const f = resendMock();
    assert.equal(await sendFree(e, { email: `t${d}@example.com`, day: d, content }, T0, f), 'sent');
    const p = f.calls[0];
    assert.deepEqual(Object.keys(p).sort(), ['from', 'headers', 'html', 'reply_to', 'subject', 'tags', 'text', 'to']);
    assert.deepEqual(Object.keys(p.headers).sort(), ['List-Unsubscribe', 'List-Unsubscribe-Post']);
    const links = (p.html.match(/href="([^"]+)"/g) || []).map((h) => h.slice(6, -1)).filter((u) => !u.includes('/u/') && !u.includes('unsub'));
    assert.ok(links.length >= 1, `day ${d}`);
    for (const u of links) assert.equal(u, `https://jonmac.ai/claude?p=email${d}`, `day ${d}`);
  }
});

test('series word is the earliest valid/risky free sign-up; at most one free email a day across words (review-606b #4, #6)', async () => {
  const e = mkenv();
  await sync(e, { claude: ITEM('claude'), gemini: ITEM('gemini') });
  await allOn(e);
  const lead = (slug, at, check) => e.DB.prepare('INSERT INTO skool_leads (slug, email, at, email_check, v) VALUES (?, ?, ?, ?, ?)').bind(slug, 'r@example.com', iso(at), check, slug.slice(5)).run();
  await lead('free-claude', T0 - 3 * DAY, 'invalid'); // earliest, but never got email 0
  await lead('free-gemini', T0 - 2 * DAY, 'valid');
  await e.DB.prepare("INSERT INTO free_sends (email, word, day, status, attempts, sent_at, created_at) VALUES ('r@example.com', 'gemini', 0, 'sent', 1, ?, ?)").bind(iso(T0 - 2 * DAY), iso(T0 - 2 * DAY)).run();
  const f = resendMock();
  assert.equal((await runFreeSequence(e, T0, f)).sent, 1);
  assert.deepEqual([f.calls[0].tags.find((t) => t.name === 'word').value, f.calls[0].tags.find((t) => t.name === 'day').value], ['gemini', '1']);
  // #6: an email 0 for another word went out today (Kelowna date) -> no daily today.
  const e2 = mkenv();
  await sync(e2, { claude: ITEM('claude'), gemini: ITEM('gemini') });
  await allOn(e2);
  await e2.DB.prepare("INSERT INTO skool_leads (slug, email, at, email_check, v) VALUES ('free-claude', 'm@example.com', ?, 'valid', 'claude'), ('free-gemini', 'm@example.com', ?, 'valid', 'gemini')").bind(iso(T0 - 2 * DAY), iso(T0 - 3600e3)).run();
  await e2.DB.prepare("INSERT INTO free_sends (email, word, day, status, attempts, sent_at, created_at) VALUES ('m@example.com', 'claude', 0, 'sent', 1, ?1, ?1), ('m@example.com', 'gemini', 0, 'sent', 1, ?2, ?2)").bind(iso(T0 - 2 * DAY), iso(T0 - 1800e3)).run();
  const f2 = resendMock();
  assert.equal((await runFreeSequence(e2, T0, f2)).sent, 0);
  assert.equal((await runFreeSequence(e2, T0 + DAY, f2)).sent, 1); // next day it goes
});
