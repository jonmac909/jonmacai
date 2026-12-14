// The call/SMS consent box is required to book a call (Jon 2026-12-14, Option C, card t_8c295619a1da4912): never
// pre-ticked, but the popup wizard (phone screen) and the /apply form will not finish without it, the error sits right
// under the box, /api/b2b/apply answers 400 before any write, and no text calls consent optional.
// Planted: fails on main before this change (box not required, API books without consent, "not a condition of purchase").
import test from 'node:test';
import assert from 'node:assert/strict';
import { sqliteD1 } from './sqlited1.mjs';
import worker from '../src/worker.js';
import './dnsstub.mjs';
import * as pages from '../src/b2b_pages.js';
import * as vca from '../src/mfapply.js';

const ASSETS = { fetch: async () => new Response('missing', { status: 404 }) };
const APEX = { fetch: async () => new Response('apex', { status: 404 }) };
const envOf = () => ({ DB: sqliteD1(), ASSETS, APEX, SESSION_SECRET: 'sess' });
async function mf(env, path, init = {}) {
  const waits = [];
  const r = await worker.fetch(new Request(`https://macframes.io${path}`, init), env, { waitUntil: (p) => waits.push(p) });
  await Promise.all(waits);
  return r;
}
const post = (env, body, ip) => mf(env, '/api/b2b/apply', { method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip }, body: JSON.stringify(body) });
const ERR = 'Please tick this box to book your call.';
const BOX = /<input type="checkbox" name="sms_consent"[^>]*>/g;
const FINAL = { step: 'app', final: true, page: '/apply', variant: '', last_step: 'q10_timeline', first_name: 'Qc', last_name: 'Tester', email: 'qc+consent@example.com',
  social_url: 'youtube.com/@qc', phone: '+16045550123', tz: 'America/Vancouver',
  answers: { role: 'business', revenue: '50k_250k', offer: 'Coaching program, $3,000', position: 'owner', invest: 'ready', timeline: '30_days' } };
const count = async (env, t) => (await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${t}`).first()).n;

test('both booking forms: the box is unticked by default, required, with its own error right under it', async () => {
  const env = envOf();
  for (const path of ['/', '/apply']) {
    const html = await (await mf(env, path)).text();
    const boxes = html.match(BOX) || [];
    assert.ok(boxes.length >= 1, `${path}: consent box`);
    for (const b of boxes) {
      assert.doesNotMatch(b, /\bchecked\b/, `${path}: never pre-ticked`);
      assert.match(b, /\brequired\b/, `${path}: required`);
      const err = b.match(/aria-describedby="([^" ]+)/)[1];
      const after = html.slice(html.indexOf(b) + b.length);
      // the error element comes straight after the box's label, is announced (role=alert) and is described by the box
      assert.match(after, new RegExp(`^<span>[^<]*</span></label>\\s*<p class="[^"]*" id="${err}" role="alert"></p>`), `${path}: inline error next to box`);
    }
  }
});

test('the browser code blocks finishing without the box and shows the error at the box', () => {
  const wiz = pages.appClient.toString();
  assert.match(wiz, /type === 'phone' && !v\.consent\) \{ cbad\(q, true\)/, 'wizard: phone screen stops on an unticked box');
  assert.match(wiz, /setAttribute\('aria-invalid', 'true'\)/);
  assert.match(wiz, /name === 'sms_consent' && t\.checked\) cbad\(t\.closest\('\.aq'\), false\)/, 'wizard: ticking clears the error');
  assert.match(wiz, /consent_required/, 'wizard: a server 400 goes back to the box');
  const form = vca.vcaClient.toString();
  assert.match(form, /\['sms_consent', el\('sms_consent'\)\.checked \? '' :/, '/apply: the box is a checked rule');
  assert.equal(pages.CONSENT_ERR, ERR);
  assert.ok(pages.appScript({}).includes(JSON.stringify(ERR)), 'wizard gets the error text');
});

test('API: a booking without consent is 400 before any write; with consent it books and saves v4', async () => {
  const env = envOf();
  const before = [await count(env, 'b2b_leads'), await count(env, 'mf_app_sessions')];
  for (const [i, c] of [false, undefined, 'true', 1].entries()) {
    const body = { ...FINAL, email: `qc+no${i}@example.com` }; if (c !== undefined) body.sms_consent = c;
    const r = await post(env, body, `203.0.113.${40 + i}`);
    assert.equal(r.status, 400, `sms_consent ${JSON.stringify(c)}`);
    const j = await r.json();
    assert.equal(j.error, 'consent_required'); assert.deepEqual(j.fields, ['sms_consent']); assert.equal(j.message, ERR);
  }
  assert.deepEqual([await count(env, 'b2b_leads'), await count(env, 'mf_app_sessions')], before, 'nothing written');
  const ok = await post(env, { ...FINAL, sms_consent: true }, '203.0.113.60');
  assert.equal(ok.status, 200);
  const j = await ok.json(); assert.equal(j.tier, 'qualified');
  const row = await env.DB.prepare('SELECT sms_consent_at, sms_consent_version FROM b2b_leads WHERE id = ?').bind(j.lead_id).first();
  assert.ok(row.sms_consent_at); assert.equal(row.sms_consent_version, 'sms-call-v4-2026-12-14');
  assert.equal(pages.CONSENT_VERSION, 'sms-call-v4-2026-12-14');
});

test('API: early saves and not-a-fit endings still work without the box', async () => {
  const env = envOf();
  const early = await post(env, { ...FINAL, final: false, last_step: 'q04_phone', email: 'qc+early@example.com', sms_consent: false, answers: { role: 'business' } }, '203.0.113.70');
  assert.equal(early.status, 200); assert.equal((await early.json()).ok, true);
  const nf = await post(env, { ...FINAL, email: 'qc+nf@example.com', sms_consent: false, answers: { ...FINAL.answers, invest: 'no' } }, '203.0.113.71');
  assert.equal(nf.status, 200); assert.equal((await nf.json()).tier, 'downsell');
  const nophone = await post(env, { ...FINAL, final: false, last_step: 'q01_role', first_name: '', last_name: '', email: '', phone: undefined, answers: { role: 'business' } }, '203.0.113.72');
  assert.equal(nophone.status, 200);
});

test('the fine print, /privacy and /terms say the box is required to book, never "not a condition of purchase"', async () => {
  const env = envOf();
  const fine = pages.CONSENT_FINE;
  assert.match(fine, /^Ticking this box is required to book a call, so we can confirm and remind you by text and phone\./);
  for (const k of ['Msg & data rates may apply.', 'Msg frequency varies.', 'Reply STOP to opt out, HELP for help.', 'Calls may use an AI assistant.']) assert.ok(fine.includes(k), k);
  for (const path of ['/', '/apply', '/privacy', '/terms']) {
    const html = await (await mf(env, path)).text();
    assert.doesNotMatch(html, /condition of purchase/i, path);
    assert.doesNotMatch(html, /never required|consent is optional/i, path);
    if (path === '/privacy' || path === '/terms') { assert.match(html, /never pre-ticked/, path); assert.match(html, /required to book a call/, path); }
  }
});
