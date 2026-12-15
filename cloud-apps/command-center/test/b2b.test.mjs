// MacFrames B2B funnel (src/b2b.js): publish API auth, webhook signatures, revenue gate, noindex, view tracking, CRM.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { sqliteD1 } from './sqlited1.mjs';
import { routeB2B, bookingUrl, videoEmbed, sendDueReminders, verifyTimestamped, verifyCalcom, forwardStage, checkConfig } from '../src/b2b.js';
import { signSession, COOKIE } from '../src/auth.js';

const TOKEN = 'test-token-0123456789abcdef0123456789abcdef';
const SECRETS = { CALCOM_WEBHOOK_SECRET: 'cal-secret', CALENDLY_SIGNING_KEY: 'calendly-secret', STRIPE_WEBHOOK_SECRET: 'whsec_test' };
const HUMAN_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36';
const BASE = 'https://jonmac.ai';

import { b2bCall } from './mfsite.mjs';
function makeEnv(extra = {}) { return { DB: sqliteD1(), B2B_PUBLISH_TOKEN: TOKEN, SESSION_SECRET: 'sess', ...SECRETS, ...extra }; }
async function call(env, path, init = {}, ctx = undefined) {
  return b2bCall(BASE, path, init, env, ctx); // the /apply pages are fetched on macframes.io (test/mfsite.mjs)
}
const post = (body, headers = {}) => ({ method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.9', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) });
const rows = async (env, sql, ...a) => (await env.DB.prepare(sql).bind(...a).all()).results;
const DEMO = {
  name: 'Mike Example', company: 'Acme Founders', email: 'mike@acme.test', revenue_band: '30k_100k',
  outlier: { title: 'How we 10x our leads', channel: 'Rival Channel', views: '1.2M', url: 'https://www.youtube.com/watch?v=abcdefghijk', why: 'Strong hook' },
  thumbnails: [{ url: 'https://example.com/1.png', title: 'A' }, { url: 'https://example.com/2.png' }, { url: 'https://example.com/3.png' }],
  hook: 'Stop filming. Start shipping.', bullets: ['one', 'two', 'three', 'four', 'five'],
};
const auth = { Authorization: `Bearer ${TOKEN}` };

test('publish API: unset token 503, no/bad token 401, good token 201 then idempotent 200', async () => {
  const env = makeEnv({ B2B_PUBLISH_TOKEN: '' });
  assert.equal((await call(env, '/api/b2b/demos', post(DEMO, auth))).status, 503);
  const env2 = makeEnv();
  assert.equal((await call(env2, '/api/b2b/demos', post(DEMO))).status, 401);
  assert.equal((await call(env2, '/api/b2b/demos', post(DEMO, { Authorization: 'Bearer wrong' }))).status, 401);
  assert.equal((await call(env2, '/api/b2b/demos', post(DEMO, { Authorization: `Bearer ${TOKEN}x` }))).status, 401);
  assert.equal((await rows(env2, 'SELECT * FROM b2b_leads')).length, 0, 'a refused publish writes nothing');
  const r = await call(env2, '/api/b2b/demos', post(DEMO, auth));
  assert.equal(r.status, 201);
  const j = await r.json();
  assert.match(j.slug, /^acme-founders-[a-z0-9]{8}$/, 'API slugs get a random suffix');
  assert.equal(j.url, `${BASE}/demo/${j.slug}`);
  assert.match(j.lead_id, /^l_[0-9a-f]{16}$/);
  const lead = (await rows(env2, 'SELECT * FROM b2b_leads'))[0];
  assert.equal(lead.stage, 'Demo Sent');
  // same email again: same page and lead, 200
  const r2 = await call(env2, '/api/b2b/demos', post({ ...DEMO, hook: 'New hook' }, auth));
  assert.equal(r2.status, 200);
  const j2 = await r2.json();
  assert.equal(j2.slug, j.slug); assert.equal(j2.lead_id, j.lead_id);
  assert.equal((await rows(env2, 'SELECT * FROM b2b_demo_pages')).length, 1);
  // same slug again (no email): same page
  const r3 = await call(env2, '/api/b2b/demos', post({ ...DEMO, email: undefined, slug: j.slug }, auth));
  assert.equal((await r3.json()).slug, j.slug);
  // GET status
  const g = await call(env2, `/api/b2b/demos/${j.slug}`, { headers: auth });
  assert.equal(g.status, 200); assert.equal((await g.json()).stage, 'Demo Sent');
  assert.equal((await call(env2, `/api/b2b/demos/${j.slug}`)).status, 401);
  // invalid body
  const bad = await call(env2, '/api/b2b/demos', post({ ...DEMO, bullets: ['x'], thumbnails: [{ url: 'http://insecure.test/a.png' }] }, auth));
  assert.equal(bad.status, 400);
  assert.deepEqual((await bad.json()).fields.sort(), ['bullets', 'thumbnails[0]']);
  // sample slug is kept exactly
  const s = await call(env2, '/api/b2b/demos', post({ ...DEMO, email: 'sample@example.com', slug: 'sample-preview', is_test: true }, auth));
  assert.equal((await s.json()).slug, 'sample-preview');
});

test('demo page: noindex header + meta, unknown slug 404, human view logs once, bots and team skipped, alert at most hourly', async () => {
  const alerts = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => { alerts.push({ url, body: JSON.parse(init.body) }); return new Response('ok'); };
  try {
    const env = makeEnv({ B2B_VIEW_ALERT_URL: 'https://hooks.example.test/x' });
    const { slug, lead_id } = await (await call(env, '/api/b2b/demos', post(DEMO, auth))).json();
    const bot = await call(env, `/demo/${slug}`, { headers: { 'User-Agent': 'Mozilla/5.0 HeadlessChrome/142 Playwright' } });
    assert.equal(bot.status, 200);
    assert.match(bot.headers.get('X-Robots-Tag'), /noindex/);
    const page = await bot.text();
    assert.match(page, /<meta name="robots" content="noindex, nofollow">/);
    assert.match(page, /Built for Mike @ Acme Founders/);
    assert.match(page, /Book a Call/);
    assert.ok(page.includes(`lead=${lead_id}`), 'CTA carries the lead id (no booking URL set)');
    assert.equal((await rows(env, 'SELECT * FROM b2b_demo_views')).length, 0, 'bot view not logged');
    await call(env, `/demo/${slug}`, { headers: { 'User-Agent': HUMAN_UA, Cookie: 'jm_team=1' } });
    assert.equal((await rows(env, 'SELECT * FROM b2b_demo_views')).length, 0, 'team view not logged');
    await call(env, `/demo/${slug}`, { headers: { 'User-Agent': HUMAN_UA } });
    await call(env, `/demo/${slug}`, { headers: { 'User-Agent': HUMAN_UA } });
    assert.equal((await rows(env, 'SELECT * FROM b2b_demo_views')).length, 2);
    assert.equal((await rows(env, 'SELECT stage FROM b2b_leads'))[0].stage, 'Demo Viewed');
    assert.equal(alerts.length, 1, 'one alert per slug per hour');
    assert.equal(alerts[0].body.slug, slug); assert.equal(alerts[0].body.first_view, true);
    const nf = await call(env, '/demo/not-a-real-page');
    assert.equal(nf.status, 404); assert.match(nf.headers.get('X-Robots-Tag'), /noindex/);
    // alert off when unset
    const env2 = makeEnv();
    const p2 = await (await call(env2, '/api/b2b/demos', post(DEMO, auth))).json();
    alerts.length = 0;
    await call(env2, `/demo/${p2.slug}`, { headers: { 'User-Agent': HUMAN_UA } });
    assert.equal(alerts.length, 0);
  } finally { globalThis.fetch = realFetch; }
});

test('apply: revenue gate routes all 4 bands, saves every submit, booking URL carries lead id, utm, ref and click id', async () => {
  const env = makeEnv();
  const base = { step: 'start', name: 'Ann Lee', company: 'https://ann.test', social_url: 'https://youtube.com/@ann', utm_source: 'youtube', utm_campaign: 'vid42', ref: 'PartnerOne', v: 'studio' };
  const expect = { under_15k: ['downsell', 'downsell'], '15k_30k': ['waitlist', 'waitlist'], '30k_100k': ['qualified', 'questions'], '100k_plus': ['qualified', 'questions'] };
  let i = 0;
  for (const [band, [tier, screen]] of Object.entries(expect)) {
    const r = await call(env, '/api/b2b/apply', post({ ...base, email: `ann${i++}@ann.test`, revenue: band }, { 'CF-Connecting-IP': `198.51.100.${i}` }));
    assert.equal(r.status, 200, band);
    const j = await r.json();
    assert.equal(j.tier, tier, band); assert.equal(j.next.screen, screen, band);
    if (tier === 'downsell') assert.equal(j.next.skool_url, 'https://www.skool.com/jonmac');
    assert.equal(j.edit_key === undefined, tier !== 'qualified');
  }
  const saved = await rows(env, 'SELECT tier, stage, ref, utm_source, v FROM b2b_leads ORDER BY email');
  assert.deepEqual(saved.map((x) => x.tier), ['downsell', 'waitlist', 'qualified', 'qualified']);
  assert.ok(saved.every((x) => x.stage === 'Applied' && x.ref === 'partnerone' && x.utm_source === 'youtube' && x.v === 'studio'));
  // finish with Cal.com booking link + Track visitor cookie as the click id
  await env.DB.prepare("INSERT INTO b2b_config (key, value, updated_at) VALUES ('BOOKING_URL', 'https://cal.com/jonmac/demo', 'x')").run();
  const vid = 'a'.repeat(32);
  const s = await (await call(env, '/api/b2b/apply', post({ ...base, email: 'q@ann.test', revenue: '100k_plus' }, { Cookie: `jm_vid=${vid}`, 'CF-Connecting-IP': '198.51.100.50' }))).json();
  const bad = await call(env, '/api/b2b/apply', post({ step: 'finish', lead_id: s.lead_id, edit_key: 'f'.repeat(32), video_spend: '$0', bottleneck: 'No time to film', readiness: 'Within 30 days', phone: '+16045551234' }));
  assert.equal(bad.status, 404, 'wrong edit key cannot update a lead');
  const f = await (await call(env, '/api/b2b/apply', post({ step: 'finish', lead_id: s.lead_id, edit_key: s.edit_key, video_spend: '$5k-$15k', bottleneck: 'No time to film', readiness: 'Within 30 days', phone: '+1 604 555 1234' }))).json();
  assert.equal(f.screen, 'booking');
  const u = new URL(f.booking_url);
  assert.equal(u.searchParams.get('metadata[lead_id]'), s.lead_id);
  assert.equal(u.searchParams.get('metadata[ref]'), 'partnerone');
  assert.equal(u.searchParams.get('metadata[click_id]'), vid);
  assert.equal(u.searchParams.get('utm_source'), 'youtube');
  assert.equal(u.searchParams.get('email'), 'q@ann.test');
  const row = (await rows(env, 'SELECT * FROM b2b_leads WHERE id = ?', s.lead_id))[0];
  assert.equal(row.phone, '+16045551234'); assert.equal(row.video_spend, '$5k-$15k'); assert.equal(row.click_id, vid); assert.equal(row.visitor_id, vid);
  // empty booking URL: still a calendar, the MacFrames Demo (never "we will text you", Jon 2026-12-10; Demo only since 2026-12-13)
  await env.DB.prepare("UPDATE b2b_config SET value = '' WHERE key = 'BOOKING_URL'").run();
  const f2 = await (await call(env, '/api/b2b/apply', post({ step: 'finish', lead_id: s.lead_id, edit_key: s.edit_key, video_spend: '$0', bottleneck: 'No time to film', readiness: 'Within 30 days', phone: '6045551234' }))).json();
  assert.equal(f2.screen, 'booking'); assert.match(f2.booking_url, /^https:\/\/cal\.com\/jon-mac-7tvk9z\/macframes-demo\?/);
});

test('apply: honeypot saves nothing, bad input 400, rate limit 429', async () => {
  const env = makeEnv();
  const hp = await call(env, '/api/b2b/apply', post({ step: 'start', name: 'B', email: 'b@b.test', company: 'B', revenue: '30k_100k', website_hp: 'spam' }));
  assert.equal(hp.status, 200);
  assert.equal((await rows(env, 'SELECT * FROM b2b_leads')).length, 0);
  const bad = await call(env, '/api/b2b/apply', post({ step: 'start', name: '', email: 'nope', company: 'B', revenue: 'lots' }));
  assert.equal(bad.status, 400);
  assert.deepEqual((await bad.json()).fields, ['name', 'email', 'revenue']);
  for (let i = 0; i < 5; i++) assert.equal((await call(env, '/api/b2b/apply', post({ step: 'start', name: 'B', email: `b${i}@b.test`, company: 'B', revenue: 'under_15k' }))).status, 200);
  assert.equal((await call(env, '/api/b2b/apply', post({ step: 'start', name: 'B', email: 'b9@b.test', company: 'B', revenue: 'under_15k' }))).status, 429);
});

const calSig = (secret, raw) => createHmac('sha256', secret).update(raw).digest('hex');
const tsSig = (secret, raw, t = Math.floor(Date.now() / 1000)) => `t=${t},v1=${createHmac('sha256', secret).update(`${t}.${raw}`).digest('hex')}`;
const HOOKS = {
  calcom: { header: 'X-Cal-Signature-256', sign: (raw) => calSig(SECRETS.CALCOM_WEBHOOK_SECRET, raw), env: 'CALCOM_WEBHOOK_SECRET' },
  calendly: { header: 'Calendly-Webhook-Signature', sign: (raw) => tsSig(SECRETS.CALENDLY_SIGNING_KEY, raw), env: 'CALENDLY_SIGNING_KEY' },
  stripe: { header: 'Stripe-Signature', sign: (raw) => tsSig(SECRETS.STRIPE_WEBHOOK_SECRET, raw), env: 'STRIPE_WEBHOOK_SECRET' },
};
async function seedLead(env) {
  const s = await (await call(env, '/api/b2b/apply', post({ step: 'start', name: 'Cara Doe', email: 'cara@corp.test', company: 'Corp', revenue: '30k_100k', ref: 'pal' }))).json();
  return s.lead_id;
}
function payload(provider, leadId, start) {
  if (provider === 'calcom') return { triggerEvent: 'BOOKING_CREATED', payload: { uid: 'bk1', startTime: start, attendees: [{ name: 'Cara Doe', email: 'cara@corp.test' }], metadata: { lead_id: leadId } } };
  if (provider === 'calendly') return { event: 'invitee.created', payload: { uri: 'https://api.calendly.com/inv/1', email: 'cara@corp.test', name: 'Cara Doe', scheduled_event: { start_time: start }, tracking: { salesforce_uuid: leadId } } };
  return { id: 'evt_1', type: 'checkout.session.completed', data: { object: { id: 'cs_1', client_reference_id: leadId, amount_total: 1000000, currency: 'usd', customer_details: { email: 'cara@corp.test' } } } };
}

for (const provider of Object.keys(HOOKS)) {
  test(`webhook ${provider}: unset secret 503 no writes, bad signature 401, good 200, retry is a no-op`, async () => {
    const h = HOOKS[provider];
    const off = makeEnv({ [h.env]: '' });
    const leadOff = await seedLead(off);
    const raw0 = JSON.stringify(payload(provider, leadOff, new Date(Date.now() + 3 * 86400e3).toISOString()));
    const r0 = await call(off, `/api/b2b/webhooks/${provider}`, { method: 'POST', headers: { [h.header]: h.sign(raw0) }, body: raw0 });
    assert.equal(r0.status, 503); assert.equal((await r0.json()).error, 'not_configured');
    assert.equal((await rows(off, 'SELECT * FROM b2b_webhook_log')).length, 0);

    const env = makeEnv();
    const leadId = await seedLead(env);
    await env.DB.prepare('UPDATE b2b_leads SET sms_consent_at = ? WHERE id = ?').bind('2026-12-10', leadId).run(); // /apply SMS consent: the T-2h SMS row needs it
    const raw = JSON.stringify(payload(provider, leadId, new Date(Date.now() + 3 * 86400e3).toISOString()));
    for (const badHeader of [undefined, 'garbage', h.sign(`${raw} `), provider === 'calcom' ? calSig('wrong', raw) : tsSig('wrong', raw), provider === 'calcom' ? null : tsSig(SECRETS[h.env], raw, Math.floor(Date.now() / 1000) - 3600)]) {
      if (badHeader === null) continue;
      const r = await call(env, `/api/b2b/webhooks/${provider}`, { method: 'POST', headers: badHeader ? { [h.header]: badHeader } : {}, body: raw });
      assert.equal(r.status, 401, `bad signature ${badHeader}`);
    }
    assert.equal((await rows(env, 'SELECT * FROM b2b_webhook_log')).length, 0, 'bad signatures write nothing');
    const ok = await call(env, `/api/b2b/webhooks/${provider}`, { method: 'POST', headers: { [h.header]: h.sign(raw) }, body: raw });
    assert.equal(ok.status, 200);
    const lead = (await rows(env, 'SELECT * FROM b2b_leads WHERE id = ?', leadId))[0];
    if (provider === 'stripe') {
      assert.equal(lead.stage, 'Closed Won');
      const deals = await rows(env, 'SELECT * FROM b2b_deals');
      assert.equal(deals.length, 1); assert.equal(deals[0].amount_cents, 1000000); assert.equal(deals[0].ref, 'pal');
      assert.equal((await rows(env, "SELECT * FROM b2b_onboarding WHERE day = 'Day-0'")).length, 1);
    } else {
      assert.equal(lead.stage, 'Call Booked');
      // the old T+0 / T-24h "reply YES" emails and the Twilio T-2h text are retired (src/b2b_followup.js replaces them)
      assert.equal((await rows(env, 'SELECT * FROM b2b_reminders')).length, 0);
      if (provider === 'calcom') {
        const fu = await rows(env, 'SELECT kind FROM b2b_followup ORDER BY id');
        assert.ok(fu.some((x) => x.kind === 'email1'), 'Email 1 queued');
      }
    }
    const again = await call(env, `/api/b2b/webhooks/${provider}`, { method: 'POST', headers: { [h.header]: h.sign(raw) }, body: raw });
    assert.equal(again.status, 200); assert.equal((await again.json()).duplicate, true);
    assert.equal((await rows(env, 'SELECT * FROM b2b_webhook_log')).length, 1);
    assert.equal((await rows(env, 'SELECT * FROM b2b_reminders')).length, 0);
    assert.equal((await rows(env, 'SELECT * FROM b2b_deals')).length, provider === 'stripe' ? 1 : 0);
  });
}

test('signature helpers reject stale, tampered and empty', async () => {
  const raw = '{"a":1}';
  assert.equal(await verifyCalcom('s', raw, calSig('s', raw)), true);
  assert.equal(await verifyCalcom('s', raw, ''), false);
  assert.equal(await verifyTimestamped('s', raw, tsSig('s', raw)), true);
  assert.equal(await verifyTimestamped('s', raw, tsSig('s', raw, 1000000000)), false);
  assert.equal(await verifyTimestamped('s', '{"a":2}', tsSig('s', raw)), false);
});

test('old reminders: off while SEND_ENABLED is off; on, a due email goes and an old Twilio SMS row is retired, never sent', async () => {
  const env = makeEnv({ RESEND_API_KEY: 'k', TWILIO_ACCOUNT_SID: 'AC1', TWILIO_AUTH_TOKEN: 't' });
  const leadId = await seedLead(env);
  await env.DB.prepare("UPDATE b2b_leads SET phone = '+16045551234', sms_consent_at = 'x' WHERE id = ?").bind(leadId).run(); // SMS consent from /apply
  const call0 = new Date(Date.now() + 3 * 86400e3).toISOString();
  // rows left from before the follow-up funnel (a booking no longer queues any)
  for (const [kind, ch, due, to] of [['T+0', 'email', new Date().toISOString(), 'cara@corp.test'], ['T-24h', 'email', new Date(Date.now() + 2 * 86400e3).toISOString(), 'cara@corp.test'], ['T-2h', 'sms', new Date().toISOString(), '+16045551234']]) {
    await env.DB.prepare("INSERT INTO b2b_reminders (lead_id, booking_uid, kind, channel, due_at, call_at, to_addr, subject, body, status, created_at, is_test) VALUES (?, 'calcom:bk1', ?, ?, ?, ?, ?, 's', 'b', 'queued', 'x', 0)").bind(leadId, kind, ch, due, call0, to).run();
  }
  const calls = [];
  const fake = async (url) => { calls.push(url); return new Response('{}'); };
  assert.deepEqual(await sendDueReminders(env, Date.now(), fake), { sent: 0, skipped: 'off' });
  await env.DB.prepare("INSERT INTO b2b_config (key, value, updated_at) VALUES ('SEND_ENABLED', '1', 'x')").run();
  await env.DB.prepare("INSERT INTO b2b_config (key, value, updated_at) VALUES ('TWILIO_FROM', '+15550001111', 'x')").run();
  const r0 = await sendDueReminders(env, Date.now(), fake);
  assert.equal(r0.sent, 0); assert.equal(calls.length, 0, 'Twilio is never called');
  assert.equal((await rows(env, "SELECT status FROM b2b_reminders WHERE kind = 'T-2h'"))[0].status, 'cancelled');
  await env.DB.prepare("INSERT INTO b2b_config (key, value, updated_at) VALUES ('RESEND_FROM', 'Jon <jon@x.test>', 'x')").run();
  const r = await sendDueReminders(env, Date.now(), fake);
  assert.equal(r.sent, 1); assert.equal(calls.length, 1); assert.match(calls[0], /api\.resend\.com/);
  assert.equal((await rows(env, "SELECT * FROM b2b_reminders WHERE status = 'queued'")).length, 1, 'T-24h waits for its time');
});

test('CRM API: signed out 401; signed in reads pipeline, moves stage, marks showed, validates config', async () => {
  const env = makeEnv();
  assert.equal((await call(env, '/api/b2b/crm')).status, 401);
  const cookie = `${COOKIE}=${await signSession('sess', Math.floor(Date.now() / 1000) + 3600)}`;
  const leadId = await seedLead(env);
  const d = await (await call(env, '/api/b2b/crm', { headers: { Cookie: cookie } })).json();
  assert.equal(d.counts.Applied, 1); assert.equal(d.leads[0].edit_key, undefined); assert.equal(d.leads[0].ip_hash, undefined);
  assert.equal(d.attribution.ref[0].key, 'pal');
  const h = { Cookie: cookie, 'Content-Type': 'application/json' };
  assert.equal((await call(env, '/api/b2b/crm/lead', { method: 'POST', headers: { Cookie: cookie }, body: JSON.stringify({ id: leadId, showed: true }) })).status, 415);
  const s = await (await call(env, '/api/b2b/crm/lead', { method: 'POST', headers: h, body: JSON.stringify({ id: leadId, showed: true }) })).json();
  assert.equal(s.lead.stage, 'Showed'); assert.ok(s.lead.showed_at);
  const m = await (await call(env, '/api/b2b/crm/lead', { method: 'POST', headers: h, body: JSON.stringify({ id: leadId, stage: 'Closed Lost' }) })).json();
  assert.equal(m.lead.stage, 'Closed Lost');
  const bad = await call(env, '/api/b2b/crm/config', { method: 'POST', headers: h, body: JSON.stringify({ values: { BOOKING_URL: 'javascript:alert(1)', SEND_ENABLED: 'yes' } }) });
  assert.equal(bad.status, 400); assert.deepEqual((await bad.json()).fields, ['BOOKING_URL', 'SEND_ENABLED']);
  const good = await (await call(env, '/api/b2b/crm/config', { method: 'POST', headers: h, body: JSON.stringify({ values: { VSL_URL: 'https://youtu.be/abcdefghijk', STRIPE_PAYMENT_LINKS: 'Founding | https://buy.stripe.com/test_1' } }) })).json();
  assert.equal(good.config.VSL_URL, 'https://youtu.be/abcdefghijk');
  const page = await (await call(env, '/apply')).text();
  // The hero is the fixed YouTube constant (VSL_YOUTUBE_ID, 2026-12-12); VSL_URL in config is the fallback only.
  assert.match(page, /youtube-nocookie\.com\/embed\/4irf__IJNHc\?/, '/apply shows the YouTube hero (new VSL, 2026-12-15)');
  assert.doesNotMatch(page, /embed\/abcdefghijk/, 'config VSL_URL is ignored while the constant is set');
});

test('pages: /apply placeholder when no VSL, booked + spec render, other paths are not ours', async () => {
  const env = makeEnv({ APEX: { fetch: async () => new Response('User-agent: *\nAllow: /\n', { headers: { 'Content-Type': 'text/plain' } }) } });
  const a = await call(env, '/apply');
  assert.equal(a.status, 200);
  const t = await a.text();
  assert.match(t, /data-vsl="youtube"/); assert.doesNotMatch(t, /data-showcase/); assert.doesNotMatch(t, /coming soon/i); assert.equal((t.match(/<iframe src=/g) || []).length, 1, 'only the YouTube hero iframe');
  assert.match(t, /<h1>Install My AI Content Machine Inside Your Business<\/h1>/);
  assert.match(await (await call(env, '/apply/booked')).text(), /Add this call to your calendar/);
  assert.match(await (await call(env, '/apply/spec')).text(), /MacFrames 1-page spec/);
  assert.equal((await call(env, '/apply/nope')).status, 404);
  assert.equal(await routeB2B(new Request(`${BASE}/robots.txt`), env, undefined, new URL(`${BASE}/robots.txt`)), null, 'robots.txt stays the main site file');
  assert.equal(await routeB2B(new Request(`${BASE}/dash/`), env, undefined, new URL(`${BASE}/dash/`)), null, 'other paths are not ours');
});

test('helpers: video embeds, booking URLs, forward-only stages, config checks', () => {
  assert.equal(videoEmbed('https://www.youtube.com/watch?v=abcdefghijk').src, 'https://www.youtube-nocookie.com/embed/abcdefghijk?rel=0&modestbranding=1');
  assert.equal(videoEmbed('https://youtu.be/abcdefghijk').kind, 'iframe');
  assert.equal(videoEmbed('https://www.loom.com/share/0123456789abcdef0123456789abcdef').src, 'https://www.loom.com/embed/0123456789abcdef0123456789abcdef');
  assert.equal(videoEmbed('https://cdn.test/v.mp4').kind, 'video');
  assert.equal(videoEmbed('http://cdn.test/v.mp4'), null);
  assert.equal(videoEmbed('nonsense'), null);
  const lead = { id: 'l_0123456789abcdef', name: 'A', email: 'a@a.test', utm_source: 'yt', ref: 'p1', click_id: 'c1' };
  const cl = new URL(bookingUrl('https://calendly.com/jon/20min', lead));
  assert.equal(cl.searchParams.get('salesforce_uuid'), lead.id); assert.equal(cl.searchParams.get('utm_source'), 'yt'); assert.match(cl.searchParams.get('utm_content'), /ref:p1\|cid:c1/);
  const other = new URL(bookingUrl('https://book.example.com/x', lead));
  assert.equal(other.searchParams.get('lead_id'), lead.id); assert.equal(other.searchParams.get('click_id'), 'c1');
  assert.equal(bookingUrl('', lead), null);
  assert.equal(forwardStage('Call Booked', 'Demo Viewed'), 'Call Booked');
  assert.equal(forwardStage('Demo Sent', 'Applied'), 'Applied');
  assert.equal(forwardStage('Closed Lost', 'Demo Viewed'), 'Closed Lost');
  assert.deepEqual(checkConfig('TWILIO_FROM', '+16045551234'), [true, '+16045551234']);
  assert.equal(checkConfig('NOT_A_KEY', 'x')[0], false);
});

test('publish API: base64 thumbnails go to R2 and are served under /demo/i/; without storage they are refused', async () => {
  const store = new Map();
  const UPLOADS = { put: async (k, v, o) => { store.set(k, { v, o }); }, get: async (k) => (store.has(k) ? { body: store.get(k).v, httpMetadata: store.get(k).o.httpMetadata } : null) };
  const png = `data:image/png;base64,${Buffer.from('fakepng').toString('base64')}`;
  const body = { ...DEMO, thumbnails: [{ data: png, title: 'B64' }, { url: 'https://example.com/2.png' }, { url: 'https://example.com/3.png' }] };
  const none = await call(makeEnv(), '/api/b2b/demos', post(body, auth));
  assert.equal(none.status, 400);
  const env = makeEnv({ UPLOADS });
  const j = await (await call(env, '/api/b2b/demos', post(body, auth))).json();
  assert.equal(store.size, 1);
  const key = [...store.keys()][0];
  assert.match(key, new RegExp(`^b2b/demo/${j.slug}/1-[a-z0-9]{6}\.png$`));
  const page = await (await call(env, `/demo/${j.slug}`, { headers: { 'User-Agent': 'curl/8' } })).text();
  const src = `/demo/i/${key.slice('b2b/demo/'.length)}`;
  assert.ok(page.includes(`src="${src}"`));
  const img = await call(env, src);
  assert.equal(img.status, 200); assert.equal(img.headers.get('Content-Type'), 'image/png');
  assert.equal((await call(env, '/demo/i/a%2F..%2F..%2Fsecret.png')).status, 404);
});

test('sample thumbnails: /demo/s/1..3.svg are plain labelled SVGs; others 404', async () => {
  const env = makeEnv();
  const r = await call(env, '/demo/s/2.svg');
  assert.equal(r.status, 200); assert.equal(r.headers.get('Content-Type'), 'image/svg+xml');
  assert.match(await r.text(), /Sample concept 2 \(example\)/);
  assert.equal((await call(env, '/demo/s/4.svg')).status, 404);
});

test('apply never edits an existing lead: a second submit with the same email is a new row; a demo lead only moves to Applied', async () => {
  const env = makeEnv();
  const { lead_id: demoLead } = await (await call(env, '/api/b2b/demos', post(DEMO, auth))).json();
  const first = (await rows(env, 'SELECT * FROM b2b_leads WHERE id = ?', demoLead))[0];
  const r = await (await call(env, '/api/b2b/apply', post({ step: 'start', name: 'Attacker', email: DEMO.email, company: 'Evil', revenue: 'under_15k' }))).json();
  assert.notEqual(r.lead_id, demoLead);
  const after = (await rows(env, 'SELECT * FROM b2b_leads WHERE id = ?', demoLead))[0];
  assert.equal(after.name, first.name); assert.equal(after.company, first.company); assert.equal(after.tier, first.tier); assert.equal(after.edit_key, null);
  assert.equal(after.stage, 'Applied');
  const q = await (await call(env, '/api/b2b/apply', post({ step: 'start', name: 'A', email: 'z@z.test', company: 'Z', revenue: '30k_100k' }, { 'CF-Connecting-IP': '198.51.100.77' }))).json();
  await call(env, '/api/b2b/apply', post({ step: 'finish', lead_id: q.lead_id, edit_key: q.edit_key, video_spend: '$0', bottleneck: 'No time to film', readiness: 'Within 30 days', phone: '+16045550000' }));
  const q2 = await (await call(env, '/api/b2b/apply', post({ step: 'start', name: 'B', email: 'z@z.test', company: 'Z2', revenue: '30k_100k' }, { 'CF-Connecting-IP': '198.51.100.78' }))).json();
  assert.notEqual(q2.lead_id, q.lead_id);
  assert.equal((await rows(env, 'SELECT phone, company FROM b2b_leads WHERE id = ?', q.lead_id))[0].phone, '+16045550000');
  assert.equal((await call(env, '/api/b2b/demos/%E0%A4%A', { headers: auth })).status, 404);
});

test('views: team visits count only on is_test pages (the labelled sample); bots never', async () => {
  const env = makeEnv();
  const team = { 'User-Agent': HUMAN_UA, Cookie: 'jm_team=1' };
  const real = await (await call(env, '/api/b2b/demos', post(DEMO, auth))).json();
  const sample = await (await call(env, '/api/b2b/demos', post({ ...DEMO, email: 's@example.com', slug: 'sample-preview', is_test: true }, auth))).json();
  await call(env, `/demo/${real.slug}`, { headers: team });
  await call(env, `/demo/${sample.slug}`, { headers: team });
  await call(env, `/demo/${sample.slug}`, { headers: { 'User-Agent': 'Mozilla/5.0 HeadlessChrome/142' } });
  assert.deepEqual((await rows(env, 'SELECT slug FROM b2b_demo_views')).map((r) => r.slug), ['sample-preview']);
});

test('B2B pages name the Skool group AI Video Lab, never AI Income (Jon 2026-12-09)', async () => {
  const env = makeEnv();
  const r = await call(env, '/apply');
  assert.equal(r.status, 200);
  const h = await r.text();
  assert.ok(h.includes('>Join AI Video Lab</a>'), 'the popup\'s not-a-fit screen links AI Video Lab');
  assert.ok(h.includes('AI Video Lab on Skool'), 'the FAQ names it too');
  assert.match(h, /skool\.com\/jonmac/);
  assert.doesNotMatch(h, /AI Income/i);
  const { CONFIG_KEYS } = await import('../src/b2b.js');
  assert.match(CONFIG_KEYS.find((k) => k.key === 'SKOOL_URL').label, /AI Video Lab/);
});
