// WhatsApp welcome (card t_b9b675e27feb49b6): intake from the Skool answer zap, number cleanup, the off-by-default sender,
// the Meta webhook and the /dash/whatsapp list. No real request leaves the test: graph.facebook.com is stubbed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import worker from '../src/worker.js';
import { normalizeWhatsApp, waAnswer, trySend } from '../src/whatsapp.js';
import { signSession, COOKIE } from '../src/auth.js';
import { sqliteD1 } from './sqlited1.mjs';
import './dnsstub.mjs';

const SECRET = 'test-session-secret-32-bytes-ok!';
const TOKEN = 'zap-token-for-tests';
const env = (extra = {}) => ({ DB: sqliteD1(), SESSION_SECRET: SECRET, SKOOL_ZAP_TOKEN: TOKEN, ...extra });
const META = { WA_TOKEN: 'fake-wa-token', WA_PHONE_NUMBER_ID: '1234567890' };

// graph.facebook.com stub: each test sets `meta.reply` (a function returning [status, json]); calls are recorded.
const meta = { calls: [], reply: () => [200, { messages: [{ id: `wamid.${meta.calls.length}` }] }] };
const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = new URL(typeof input === 'string' ? input : input.url);
  if (url.hostname !== 'graph.facebook.com') return realFetch(input, init);
  meta.calls.push({ url: url.href, init, body: JSON.parse(init.body) });
  const [status, j] = meta.reply();
  return new Response(JSON.stringify(j), { status, headers: { 'Content-Type': 'application/json' } });
};
const resetMeta = (reply) => { meta.calls.length = 0; meta.reply = reply || (() => [200, { messages: [{ id: `wamid.${meta.calls.length}` }] }]); };

async function go(e, path, { method = 'GET', body, raw, jon, headers = {} } = {}) {
  const h = new Headers(headers);
  if (jon) h.set('Cookie', `${COOKIE}=${await signSession(SECRET, Math.floor(Date.now() / 1000) + 3600)}`);
  if (body !== undefined) h.set('Content-Type', 'application/json');
  const waits = [];
  const r = await worker.fetch(new Request(`https://jonmac.ai${path}`, { method, headers: h, body: raw ?? (body === undefined ? undefined : JSON.stringify(body)), redirect: 'manual' }), e, { waitUntil: (p) => waits.push(p) });
  await Promise.all(waits);
  return r;
}
const answer = (e, body) => go(e, '/track/api/answer', { method: 'POST', headers: { 'X-Track-Token': TOKEN }, body });
const rows = async (e) => (await e.DB.prepare('SELECT * FROM wa_contacts ORDER BY id').all()).results;
const setting = (e, k, v) => e.DB.prepare('INSERT OR REPLACE INTO skool_settings (key, value, updated_at) VALUES (?, ?, ?)').bind(k, v, '2026-12-10T00:00:00Z').run();
const goLive = async (e) => { await setting(e, 'wa_autosend', 'on'); await setting(e, 'wa_template', 'jon_welcome'); };

test('normalizeWhatsApp: US 10-digit, +1, punctuation, foreign with code, junk, empty', () => {
  assert.deepEqual(normalizeWhatsApp('7606982033', 'United States'), { number: '+17606982033', reason: null });
  assert.equal(normalizeWhatsApp('7606982033', '').number, '+17606982033'); // no country: US/Canada
  assert.equal(normalizeWhatsApp('7606982033', 'Canada').number, '+17606982033');
  assert.equal(normalizeWhatsApp('+1 760 698 2033', 'Australia').number, '+17606982033'); // the + wins over the country
  assert.equal(normalizeWhatsApp('17606982033', 'USA').number, '+17606982033');
  assert.equal(normalizeWhatsApp('(760) 698-2033', 'US').number, '+17606982033');
  assert.equal(normalizeWhatsApp('760.698.2033', '').number, '+17606982033');
  assert.equal(normalizeWhatsApp('+44 7911 123456', 'United Kingdom').number, '+447911123456');
  assert.equal(normalizeWhatsApp('0061 412 345 678', 'Australia').number, '+61412345678');
  assert.equal(normalizeWhatsApp('+91-98765-43210', 'India').number, '+919876543210');
  for (const junk of ['call me', 'n/a', '12345', '0412345678', '07911 123456', '1234567890', '+1 123 456 7890', '+12345', 'abc7606982033', '760698203312345678']) {
    assert.deepEqual(normalizeWhatsApp(junk, 'Australia'), { number: null, reason: 'needs a look' }, junk);
  }
  assert.deepEqual(normalizeWhatsApp('7606982033', 'Australia'), { number: null, reason: 'needs a look' }); // 10 digits, not US/Canada
  assert.deepEqual(normalizeWhatsApp('', 'US'), { number: null, reason: 'empty' });
  assert.deepEqual(normalizeWhatsApp(undefined), { number: null, reason: 'empty' });
});

test('waAnswer finds the WhatsApp answer by key, numbered answer or question text', () => {
  assert.deepEqual(waAnswer({ email: 'a@b.co', whatsapp: '7606982033', country: 'US' }), { raw: '7606982033', country: 'US' });
  assert.equal(waAnswer({ 'What\'s your WhatsApp?': '760 698 2033' }).raw, '760 698 2033');
  assert.equal(waAnswer({ phone_number: '+44 7911 123456' }).raw, '+44 7911 123456');
  assert.deepEqual(waAnswer({ 'Answer 1': 'the claude video', 'Answer 2': '(760) 698-2033', 'Answer 3': 'Canada' }), { raw: '(760) 698-2033', country: 'Canada' });
  assert.equal(waAnswer({ answers: "Which video? claude | What's your WhatsApp? +61 412 345 678 | Country: Australia" }).raw, '+61 412 345 678');
  assert.equal(waAnswer({ answer: 'United States', date: '2026-12-10T10:00:00Z' }).raw, ''); // country-only answer: no number
});

test('planted: the answer zap stores the WhatsApp answer, name and country as one pending row; nothing is sent', async () => {
  resetMeta();
  const e = env(META); // keys present, but wa_autosend is not on
  const r = await answer(e, { email: 'Ann@Mail.co', first_name: 'Ann', last_name: 'Lee', whatsapp: '(760) 555-0142', country: 'United States' });
  assert.equal(r.status, 200);
  const [row, ...more] = await rows(e);
  assert.equal(more.length, 0);
  assert.equal(row.number, '+17605550142');
  assert.equal(row.raw, '(760) 555-0142');
  assert.equal(row.name, 'Ann Lee');
  assert.equal(row.email, 'ann@mail.co');
  assert.equal(row.country, 'United States');
  assert.equal(row.status, 'pending');
  assert.equal(row.attempts, 0);
  await answer(e, { email: 'ann@mail.co', first_name: 'Ann', whatsapp: '760-555-0142', country: 'US' }); // same member again
  assert.equal((await rows(e)).length, 1);
  assert.equal(meta.calls.length, 0);
});

test('the which-video answer still works next to the WhatsApp answer; a country-only answer stores no row', async () => {
  const e = env();
  assert.equal((await answer(e, { email: 'x@y.co', answer: 'United States' })).status, 200);
  assert.equal((await e.DB.prepare('SELECT answer FROM skool_answers WHERE email = ?').bind('x@y.co').first()).answer, 'United States');
  assert.equal((await rows(e)).length, 0);
  assert.equal((await answer(e, { email: 'w@y.co', whatsapp: '+447911123456' })).status, 200); // a WhatsApp-only answer is enough
  assert.equal((await rows(e)).length, 1);
  assert.equal((await answer(e, { email: 'z@y.co' })).status, 400);
  assert.equal((await go(e, '/track/api/answer', { method: 'POST', body: { email: 'q@y.co', whatsapp: '7605550142' } })).status, 401);
  assert.equal((await rows(e)).length, 1);
});

test('an unclear number is kept once as needs_look and never sent', async () => {
  resetMeta();
  const e = env(META); await goLive(e);
  await answer(e, { email: 'j@y.co', whatsapp: 'call me maybe', country: 'Brazil' });
  await answer(e, { email: 'j@y.co', whatsapp: 'call me maybe', country: 'Brazil' });
  const rs = await rows(e);
  assert.equal(rs.length, 1);
  assert.equal(rs[0].status, 'needs_look');
  assert.equal(rs[0].number, null);
  assert.equal(meta.calls.length, 0);
});

test('auto-send off by default: no keys, no setting or no template means no request to Meta', async () => {
  for (const [extra, s] of [[{}, true], [META, false], [{ WA_TOKEN: 'x' }, true]]) {
    resetMeta();
    const e = env(extra);
    if (s) await goLive(e); else await setting(e, 'wa_autosend', 'on'); // template missing
    await answer(e, { email: 'k@y.co', whatsapp: '7605550143' });
    assert.equal(meta.calls.length, 0);
    assert.equal((await rows(e))[0].status, 'pending');
  }
});

test('auto-send on: one template message, first name as {{1}}, then never again for that number', async () => {
  resetMeta();
  const e = env(META); await goLive(e);
  await answer(e, { email: 'ann@mail.co', first_name: 'Ann', last_name: 'Lee', whatsapp: '760 555 0142', country: 'US' });
  assert.equal(meta.calls.length, 1);
  const c = meta.calls[0];
  assert.match(c.url, /^https:\/\/graph\.facebook\.com\/v\d+\.\d\/1234567890\/messages$/);
  assert.equal(c.init.headers.Authorization, 'Bearer fake-wa-token');
  assert.equal(c.body.to, '17605550142');
  assert.equal(c.body.type, 'template');
  assert.equal(c.body.template.name, 'jon_welcome');
  assert.equal(c.body.template.language.code, 'en');
  assert.deepEqual(c.body.template.components, [{ type: 'body', parameters: [{ type: 'text', text: 'Ann' }] }]);
  let [row] = await rows(e);
  assert.equal(row.status, 'sent');
  assert.equal(row.wamid, 'wamid.1');
  assert.equal(row.attempts, 1);
  await answer(e, { email: 'ann@mail.co', whatsapp: '+17605550142' }); // same number again
  await answer(e, { email: 'ann@mail.co', whatsapp: '+447911123456' }); // same member, other number: already messaged
  assert.equal(meta.calls.length, 1);
  assert.equal((await rows(e)).length, 1);
  resetMeta();
  await answer(e, { email: 'nobody@mail.co', whatsapp: '7605550144' }); // no name -> "there"
  assert.equal(meta.calls[0].body.template.components[0].parameters[0].text, 'there');
});

test('wa_test_numbers: only those numbers are sent to; others stay pending', async () => {
  resetMeta();
  const e = env(META); await goLive(e); await setting(e, 'wa_test_numbers', '+1 760 555 0199, 7605550198');
  await answer(e, { email: 'a@y.co', whatsapp: '7605550142' });
  await answer(e, { email: 'b@y.co', whatsapp: '(760) 555-0198' });
  const rs = await rows(e);
  assert.deepEqual(rs.map((r) => r.status), ['pending', 'sent']);
  assert.equal(meta.calls.length, 1);
});

test('a failed send is retried once, then marked failed; a second success is kept', async () => {
  const e = env(META); await goLive(e);
  const id = async (n) => (await e.DB.prepare("INSERT INTO wa_contacts (number, status, created_at, updated_at) VALUES (?, 'pending', 'x', 'x') RETURNING id").bind(n).first()).id;
  const sleeps = [];
  const opts = { sleep: async (ms) => { sleeps.push(ms); }, retryMs: 5 };
  resetMeta(() => [500, { error: { message: 'boom' } }]);
  const a = await id('+17605550150');
  assert.equal(await trySend(e, a, Date.now(), opts), 'failed');
  let r = await e.DB.prepare('SELECT * FROM wa_contacts WHERE id = ?').bind(a).first();
  assert.equal(r.status, 'failed'); assert.equal(r.attempts, 2); assert.match(r.last_error, /500 boom/);
  assert.equal(meta.calls.length, 2); assert.deepEqual(sleeps, [5]);
  assert.equal(await trySend(e, a, Date.now(), opts), 'skip'); // failed rows are not sent again
  resetMeta(() => (meta.calls.length === 1 ? [400, { error: { message: 'x' } }] : [200, { messages: [{ id: 'wamid.ok' }] }]));
  const b = await id('+17605550151');
  assert.equal(await trySend(e, b, Date.now(), opts), 'sent');
  r = await e.DB.prepare('SELECT * FROM wa_contacts WHERE id = ?').bind(b).first();
  assert.equal(r.status, 'sent'); assert.equal(r.attempts, 2); assert.equal(r.wamid, 'wamid.ok'); assert.equal(r.last_error, null);
});

test('webhook: verify handshake, signature check, delivery status by wamid, STOP -> opted_out and never messaged', async () => {
  resetMeta();
  const e = env({ ...META, WA_VERIFY_TOKEN: 'verify-me', WA_APP_SECRET: 'app-secret' }); await goLive(e);
  const ok = await go(e, '/track/api/wa-webhook?hub.mode=subscribe&hub.verify_token=verify-me&hub.challenge=42');
  assert.equal(ok.status, 200); assert.equal(await ok.text(), '42');
  assert.equal((await go(e, '/track/api/wa-webhook?hub.mode=subscribe&hub.verify_token=nope&hub.challenge=42')).status, 403);
  assert.equal((await go(env(), '/track/api/wa-webhook?hub.mode=subscribe&hub.verify_token=&hub.challenge=42')).status, 403); // no token set
  await answer(e, { email: 'ann@mail.co', first_name: 'Ann', whatsapp: '7605550142' });
  const post = (obj, sig) => { const raw = JSON.stringify(obj); return go(e, '/track/api/wa-webhook', { method: 'POST', raw, headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': sig ?? `sha256=${createHmac('sha256', 'app-secret').update(raw).digest('hex')}` } }); };
  const wrap = (value) => ({ object: 'whatsapp_business_account', entry: [{ changes: [{ field: 'messages', value }] }] });
  assert.equal((await post(wrap({ statuses: [{ id: 'wamid.1', status: 'delivered' }] }), 'sha256=00')).status, 403);
  assert.equal((await rows(e))[0].delivery, null);
  assert.equal((await post(wrap({ statuses: [{ id: 'wamid.1', status: 'delivered' }] }))).status, 200);
  assert.equal((await rows(e))[0].delivery, 'delivered');
  await post(wrap({ messages: [{ from: '447911123456', type: 'text', text: { body: 'STOP' } }] })); // opted out before ever joining
  await post(wrap({ messages: [{ from: '17605550142', type: 'text', text: { body: 'Unsubscribe' } }] }));
  await post(wrap({ messages: [{ from: '17605550145', type: 'text', text: { body: 'stop sending me videos?' } }] })); // not an opt-out
  const rs = await rows(e);
  assert.deepEqual(rs.map((r) => [r.number, r.status]), [['+17605550142', 'opted_out'], ['+447911123456', 'opted_out']]);
  await answer(e, { email: 'uk@mail.co', whatsapp: '+44 7911 123456' });
  assert.equal(meta.calls.length, 1); // only Ann's first welcome
  assert.equal((await rows(e)).find((r) => r.number === '+447911123456').status, 'opted_out');
  await post(wrap({ statuses: [{ id: 'wamid.1', status: 'failed', errors: [{ title: 'Re-engagement' }] }] })); // a late failure keeps the opt-out
  const ann = (await rows(e)).find((r) => r.number === '+17605550142');
  assert.equal(ann.status, 'opted_out'); assert.equal(ann.delivery, 'failed');
});

test('/dash/whatsapp: signed out goes to sign-in; signed in lists members by day, hides @example.com, shows existing apart', async () => {
  const e = env();
  const r0 = await go(e, '/dash/whatsapp');
  assert.equal(r0.status, 302); assert.equal(r0.headers.get('Location'), 'https://jonmac.ai/dash/');
  await answer(e, { email: 'ann@mail.co', first_name: 'Ann', whatsapp: '7605550142' });
  await answer(e, { email: 'wa-test@example.com', first_name: 'TEST hidden', whatsapp: '7605550143' });
  await answer(e, { email: 'bo@mail.co', first_name: 'Bo', whatsapp: 'nope' });
  await e.DB.prepare("INSERT INTO wa_contacts (raw, email, name, status, created_at, updated_at) VALUES ('0400 000 000', 'old@mail.co', 'Olde', 'existing', '2026-12-01T00:00:00Z', 'x')").run();
  const r = await go(e, '/dash/whatsapp', { jon: true });
  assert.equal(r.status, 200);
  const html = await r.text();
  assert.match(html, /Ann/); assert.match(html, /\+17605550142/); assert.match(html, /pending/);
  assert.match(html, /Bo<\/td><td>nope<\/td><td><\/td><td class="s-needs_look">needs a look/);
  assert.doesNotMatch(html, /TEST hidden|example\.com/);
  assert.match(html, /Auto-send: <b>OFF<\/b>/);
  assert.match(html, /Existing members with a number \(1\)[\s\S]*Olde/);
  assert.doesNotMatch(html.split('Existing members')[0], /Olde/);
});

test('migration backfill marks WhatsApp-looking stored answers as existing, skips links and countries', async () => {
  const { readFileSync } = await import('node:fs');
  const e = env();
  const sql = readFileSync(new URL('../migrations/0070_wa_welcome.sql', import.meta.url), 'utf8');
  for (const [email, ans] of [['a@x.co', '7606982033'], ['b@x.co', 'United States'], ['c@x.co', 'https://youtu.be/HH3A8PgYpwU?t=1234567']]) {
    await e.DB.prepare('INSERT INTO skool_answers (email, answer, at) VALUES (?, ?, ?)').bind(email, ans, '2026-12-09T00:00:00Z').run();
  }
  const insert = sql.slice(sql.indexOf('INSERT OR IGNORE INTO wa_contacts'));
  await e.DB.prepare(insert).run();
  await e.DB.prepare(insert).run(); // running it again adds nothing
  const rs = await rows(e);
  assert.deepEqual(rs.map((r) => [r.email, r.status]), [['a@x.co', 'existing']]);
  resetMeta();
  const live = env(META); await goLive(live);
  await live.DB.prepare("INSERT INTO wa_contacts (raw, email, status, created_at, updated_at) VALUES ('7606982033', 'a@x.co', 'existing', 'x', 'x')").run();
  await answer(live, { email: 'a@x.co', whatsapp: '7606982033' }); // an existing member answering again is never messaged
  assert.equal(meta.calls.length, 0);
  assert.equal((await rows(live)).length, 1);
});
