// jonmac.ai/free-<word> pages + their emails (card t_a7c0ca69a1a64e77). Planted tests: each fails on the code before this card.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import worker from '../src/worker.js';
import { sqliteD1 } from './sqlited1.mjs';
import './dnsstub.mjs';
import { FREE_EMAILS, renderFreeEmail } from '../src/freemail.js';
import { sendFree, sendEmailZero, runFreeSequence, setFreeOn, freeGate } from '../src/freeseq.js';
import { parseContent, upsertStatements } from '../scripts/free-content-sync.mjs';

const SECRET = 'test-session-secret-32-bytes-ok!';
const KEY = 're_test_key_do_not_print_123456';
const T0 = Date.parse('2026-12-18T14:00:00Z'); // 07:00 Kelowna, the send hour
const DAY = 864e5;
const iso = (ms) => new Date(ms).toISOString();
const ITEM = (word, extra = {}) => ({ word, videoId: 'abcDEF12345', channel: 'Jon Mac', title: `Video ${word}`, topic: 'Claude agent', prompt: `You are my ${word} agent. Do the thing.`, checklist: ['one', 'two', 'three', 'four', 'five'], ...extra });
const mkenv = (extra = {}) => ({ DB: sqliteD1(), SESSION_SECRET: SECRET, RESEND_API_KEY_SKOOLSEQ: KEY, SKOOL_ADDRESS: '1 Test Street, Kelowna BC', ...extra });
async function sync(e, json) {
  const { items } = parseContent(json);
  for (const s of upsertStatements(items, T0)) await e.DB.prepare(s.sql).bind(...s.args).run();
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
async function go(e, path, { method = 'GET', form, headers = {} } = {}) {
  const waits = [];
  const h = new Headers(headers);
  let body;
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

test('email copy: AI Agents Lab only, never AI Video Lab / AI Income Lab', () => {
  assert.equal(FREE_EMAILS.length, 8);
  let agents = 0;
  for (let d = 0; d < FREE_EMAILS.length; d++) {
    const m = renderFreeEmail(d, { word: 'claude', topic: 'Claude agent', prompt: 'P', checklist: ['a', 'b', 'c', 'd', 'e'], unsubUrl: 'https://jonmac.ai/u/x', business: 'Jon Mac' });
    const all = `${m.subject}\n${m.text}\n${m.html}`;
    assert.doesNotMatch(all, /AI Video Lab|AI Income Lab/i, `day ${d}`);
    if (/AI Agents Lab/.test(all)) agents++;
  }
  assert.ok(agents >= 7, `AI Agents Lab named in ${agents} of 8`);
  assert.doesNotMatch(readFileSync(new URL('../src/freemail.js', import.meta.url), 'utf8'), /AI Video Lab|AI Income Lab/);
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
