// The 7-day lead sequence sends From Jon Mac <jon@thejonmac.com> on RESEND_API_KEY (the jon@thejonmac.com account; one
// Resend account for all mail, card t_9a7a472fe4bb43bf). The partners@ key RESEND_API_KEY_SKOOLSEQ is never used.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { runSequence, sendTest, DEFAULT_FROM, DEFAULT_REPLY_TO, TEST_TO } from '../src/skoolseq.js';
import { seqStatus } from '../src/skool.js';
import { mfMail } from '../src/mfmail.js';
import { signSession, COOKIE } from '../src/auth.js';
import { sqliteD1 } from './sqlited1.mjs';
import './dnsstub.mjs';

const SECRET = 'test-session-secret-32-bytes-ok!';
const OLD = 're_old_shared_key_not_real_0001';
const NEW = 're_new_skoolseq_key_not_real_02';
const T0 = Date.parse('2026-11-20T14:00:00Z'); // 07:00 Kelowna
const iso = (ms) => new Date(ms).toISOString();
const mkenv = (extra = {}) => ({ DB: sqliteD1(), SESSION_SECRET: SECRET, RESEND_API_KEY: OLD, RESEND_API_KEY_SKOOLSEQ: NEW, RESEND_WEBHOOK_SECRET: 'whsec_eA==', SKOOL_ADDRESS: '1 Test Street, Kelowna BC', SKOOL_ZAP_TOKEN: 'zap', ...extra });
function resendMock() {
  const calls = []; let n = 0;
  const fn = async (url, init) => { calls.push({ url, headers: init.headers, body: JSON.parse(init.body) }); return new Response(JSON.stringify({ id: `re-${++n}` }), { status: 200 }); };
  fn.calls = calls;
  return fn;
}
async function addLead(e, email) {
  await e.DB.prepare('INSERT OR IGNORE INTO skool_links (slug, title, created_at, capture) VALUES (?, ?, ?, 1)').bind('vid-one', 'My First Video', iso(T0 - 864e5)).run();
  await e.DB.prepare('INSERT INTO skool_leads (slug, email, at, last_at, email_check) VALUES (?, ?, ?, ?, ?)').bind('vid-one', email, iso(T0), iso(T0), 'valid').run();
}
const on = (e) => e.DB.prepare("INSERT INTO skool_settings (key, value, updated_at) VALUES ('skool_sequence_on', '1', ?) ON CONFLICT(key) DO UPDATE SET value = '1'").bind(iso(T0)).run();

test('sequence mail goes From Jon Mac <jon@thejonmac.com>, reply-to jon@, on the RESEND_API_KEY (jon@ account) key', async () => {
  assert.equal(DEFAULT_FROM, 'Jon Mac <jon@thejonmac.com>');
  assert.equal(DEFAULT_REPLY_TO, 'jon@thejonmac.com');
  const e = mkenv(); const fx = resendMock();
  await addLead(e, 'lead@gmail.com'); await on(e);
  const r = await runSequence(e, T0 + 60e3, fx);
  assert.equal(r.sent, 1);
  assert.equal(fx.calls.length, 1);
  const c = fx.calls[0];
  assert.equal(c.headers.Authorization, `Bearer ${OLD}`);
  assert.equal(c.body.from, 'Jon Mac <jon@thejonmac.com>');
  assert.equal(c.body.reply_to, 'jon@thejonmac.com');
});

test('the test send uses the jon@ key and sender too, to TEST_TO only', async () => {
  const e = mkenv(); const fx = resendMock();
  const r = await sendTest(e, T0, fx, 0);
  assert.equal(r.status, 200);
  assert.equal(fx.calls.length, 7);
  for (const c of fx.calls) {
    assert.equal(c.headers.Authorization, `Bearer ${OLD}`);
    assert.equal(c.body.from, 'Jon Mac <jon@thejonmac.com>');
    assert.deepEqual(c.body.to, [TEST_TO]);
  }
});

test('missing RESEND_API_KEY: clear error, never falls back to the partners@ key RESEND_API_KEY_SKOOLSEQ', async () => {
  const e = mkenv({ RESEND_API_KEY: undefined }); const fx = resendMock();
  await addLead(e, 'lead@gmail.com'); await on(e);
  assert.equal((await runSequence(e, T0 + 60e3, fx)).skipped, 'no-key');
  const t = await sendTest(e, T0, fx, 0);
  assert.equal(t.status, 503);
  assert.match(t.body.error, /no RESEND_API_KEY secret/);
  assert.equal(fx.calls.length, 0);
  assert.equal((await seqStatus(e)).key, false);
  assert.equal((await seqStatus(mkenv({ RESEND_API_KEY_SKOOLSEQ: undefined }))).key, true);
  const h = new Headers({ Cookie: `${COOKIE}=${await signSession(SECRET, Math.floor(Date.now() / 1000) + 3600)}`, 'X-CC': '1' });
  const html = await (await worker.fetch(new Request('https://jonmac.ai/track/emails', { headers: h, redirect: 'manual' }), e, { waitUntil() {} })).text();
  assert.match(html, /Blocked: Resend key[^<]*the RESEND_API_KEY secret/);
});

test('other senders keep their key and From: MacFrames/b2b mail never uses the sequence key', () => {
  const shared = mfMail({ RESEND_API_KEY: OLD, RESEND_API_KEY_SKOOLSEQ: NEW }, {}, { from: 'X <x@viralview.io>' });
  assert.equal(shared.key, OLD);
  assert.equal(shared.from, 'X <x@viralview.io>');
  assert.equal(shared.account, 'shared');
  const none = mfMail({ RESEND_API_KEY_SKOOLSEQ: NEW });
  assert.equal(none.key, null);
});
