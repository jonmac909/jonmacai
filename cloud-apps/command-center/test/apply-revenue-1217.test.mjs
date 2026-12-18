// macframes.io/apply (Jon 2026-12-17, card t_bbccd230c2b549d3): new monthly revenue options (Under $10K / $10K to $25K /
// $25K to $100K / $100K+, scored 5/15/30/40), old answers still accepted, labelled and scored as before (no migration),
// and the /apply community named AI Agents Lab (not-a-fit message, its button, the trust stat). The popup keeps its copy.
// Planted: on the old code the new labels, the new keys and the AI Agents Lab strings fail.
// Isolated: fetch is a stub that refuses unknown hosts; no real network, no SMS or email.
import test from 'node:test';
import assert from 'node:assert/strict';
import { sqliteD1 } from './sqlited1.mjs';
import './dnsstub.mjs';
import worker from '../src/worker.js';
import { resetDemoSlotsCache } from '../src/b2b.js';
import { APP_QUESTIONS, APP_LABELS, APP_SCORE, appScore, appModal } from '../src/b2b_pages.js';

let slotsN = 4;
globalThis.fetch = async (url) => {
  const u = String(url);
  if (u.startsWith('https://api.cal.com/v2/slots')) {
    const data = {}; for (let i = 0; i < slotsN; i++) (data[`2026-12-${18 + (i % 3)}`] ||= []).push({ start: `2026-12-${18 + (i % 3)}T1${i}:00:00.000Z` });
    return Response.json({ status: 'success', data });
  }
  if (u.startsWith('https://cloudflare-dns.com/')) return new Response(JSON.stringify({ Status: 0, Answer: [{ type: 15, data: '10 mx.example.com.' }] }), { headers: { 'Content-Type': 'application/dns-json' } });
  throw new Error(`unexpected real request: ${u}`);
};
const ASSETS = { fetch: async () => new Response('missing', { status: 404 }) };
const envOf = (extra = {}) => ({ DB: sqliteD1(), ASSETS, SESSION_SECRET: 'sess', ...extra });
async function call(env, path, init = {}) {
  const waits = [];
  const r = await worker.fetch(new Request(`https://macframes.io${path}`, init), env, { waitUntil: (p) => waits.push(p) });
  await Promise.all(waits);
  return r;
}
const post = (env, body, ip) => call(env, '/api/b2b/apply', { method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip }, body: JSON.stringify(body) });
const BASE = { step: 'app', final: true, page: '/apply', variant: '', last_step: 'q10_timeline', first_name: 'Qc', last_name: 'Revenue', social_url: 'youtube.com/@qc', phone: '+16045550123', sms_consent: false, tz: 'America/Vancouver',
  answers: { role: 'business', revenue: '25k_100k', offer: 'Coaching program, $3,000', position: 'owner', invest: 'ready', timeline: '30_days' } };
const NEW = [['under_10k', 'Under $10K/mo', 5], ['10k_25k', '$10K to $25K/mo', 15], ['25k_100k', '$25K to $100K/mo', 30], ['100k_plus', '$100K+/mo', 40]];
const OLD = [['10k_50k', '$10K to $50K/mo', 15], ['50k_250k', '$50K to $250K/mo', 30], ['250k_plus', '$250K+/mo', 40]];

test('revenue: the 4 new options in order, scored 5/15/30/40; the 3 old keys stay labelled and scored as before', () => {
  const q = APP_QUESTIONS.find((x) => x.id === 'revenue');
  assert.deepEqual(q.opts, NEW.map(([k, l]) => [k, l]), 'shown options');
  for (const [k, l, s] of [...NEW, ...OLD]) { assert.equal(APP_LABELS.revenue[k], l, k); assert.equal(APP_SCORE.revenue[k], s, k); }
  assert.equal(appScore({ revenue: '100k_plus', invest: 'ready', timeline: 'this_week', position: 'owner' }), 100);
  assert.equal(appScore({ revenue: '250k_plus', invest: 'ready', timeline: 'this_week', position: 'owner' }), 100, 'old key, same score as before');
  assert.equal(appScore({ revenue: '10k_25k', invest: 'free_up', timeline: '30_days' }), 53);
});

test('/apply and the popup show only the new revenue options (radio values and labels), never the old ones', async () => {
  const t = await (await call(envOf(), '/apply')).text();
  const g = t.slice(t.indexOf('id="g-revenue"'), t.indexOf('</fieldset>', t.indexOf('id="g-revenue"')));
  assert.deepEqual([...g.matchAll(/value="([^"]+)"/g)].map((m) => m[1]), NEW.map((x) => x[0]));
  assert.deepEqual([...g.matchAll(/<span>([^<]+)<\/span>/g)].map((m) => m[1]), NEW.map((x) => x[1]));
  const popup = appModal({});
  for (const [k, l] of NEW) { assert.ok(popup.includes(`data-v="${k}"`), k); assert.ok(popup.includes(`<span>${l}</span>`), l); }
  for (const [k, l] of OLD) { assert.ok(!t.includes(`value="${k}"`) && !popup.includes(`data-v="${k}"`), `${k} hidden`); assert.ok(!t.includes(l) && !popup.includes(l), `${l} hidden`); }
});

test('server: a new answer saves its label and score; an old open tab sending an old key is still accepted, labelled and scored', async () => {
  resetDemoSlotsCache();
  const env = envOf();
  const row = async (j) => ({ ...(await env.DB.prepare('SELECT app_revenue, app_score, stage FROM b2b_leads WHERE id = ?').bind(j.lead_id).first()) });
  let i = 0;
  for (const [k, l, s] of [...NEW, ...OLD]) {
    i += 1;
    const r = await post(env, { ...BASE, email: `qc+rev${i}@example.com`, answers: { ...BASE.answers, revenue: k } }, `203.0.113.${40 + i}`);
    assert.equal(r.status, 200, k);
    const j = await r.json();
    assert.equal(j.tier, 'qualified', k);
    assert.deepEqual(await row(j), { app_revenue: l, app_score: s + 35 + 18 + 5, stage: 'Applied' }, k);
  }
  const bad = await post(env, { ...BASE, email: 'qc+revbad@example.com', answers: { ...BASE.answers, revenue: '100k_250k' } }, '203.0.113.60');
  assert.equal(bad.status, 400, 'an unknown key is still refused');
});

test('/apply: no open Demo times (mocked Cal.com, 0 slots) returns demo_slots 0 and the page swaps the calendar for "No times left"', async () => {
  resetDemoSlotsCache(); slotsN = 0;
  const j = await (await post(envOf({ CALCOM_API_KEY: 'cal' }), { ...BASE, email: 'qc+none@example.com' }, '203.0.113.70')).json();
  assert.equal(j.tier, 'qualified'); assert.equal(j.demo_slots, 0);
  resetDemoSlotsCache(); slotsN = 3;
  const j3 = await (await post(envOf({ CALCOM_API_KEY: 'cal' }), { ...BASE, email: 'qc+three@example.com' }, '203.0.113.71')).json();
  assert.equal(j3.demo_slots, 3);
  resetDemoSlotsCache();
  const t = await (await call(envOf(), '/apply')).text();
  assert.match(t, /<p class="calnone" id="calNoTimes" hidden>No times left this week/);
  assert.match(t, /noTimes: j\.demo_slots === 0/);
  assert.match(t, /if \(s\.noTimes\) \{ D\.getElementById\('calInline'\)\.hidden = true;[^}]*D\.getElementById\('calNoTimes'\)\.hidden = false;/);
});

test('/apply names AI Agents Lab (not-a-fit message, its button, the trust stat); 1,000+ and skool.com/jonmac kept; the popup is unchanged', async () => {
  const t = await (await call(envOf(), '/apply')).text();
  assert.ok(t.includes('<p>MacFrames is built for businesses ready to install it now. The best place to start is AI Agents Lab, Jon’s community.</p>'), 'not-a-fit message');
  assert.match(t, /<a class="vbtn" id="skoolLink" href="https:\/\/www\.skool\.com\/jonmac" rel="noopener">Join AI Agents Lab<\/a>/, 'button, same link');
  assert.match(t, /1,000\+<\/[^>]+>[\s\S]{0,120}Members in AI Agents Lab, Jon&rsquo;s Skool community/, 'trust stat');
  const end = t.slice(t.indexOf('data-end="not_fit"'), t.indexOf('</div>', t.indexOf('data-end="not_fit"')));
  assert.doesNotMatch(end, /AI Video Lab/);
  assert.doesNotMatch(t.slice(t.indexOf('class="vstats"'), t.indexOf('id="how-it-works"')), /AI Video Lab/);
  const popup = appModal({});
  assert.ok(popup.includes('>Join AI Video Lab</a>'), 'popup not changed (not asked)');
});
