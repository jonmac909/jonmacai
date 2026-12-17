// Jon 12-10 (relayed by Neon, msg fac93a67): /apply uses his offer doc but never mentions the price, and every CTA is
// "Book a Call". Covers /apply, /apply/booked, /apply/spec and /demo/* (page + sample thumbnails).
// The only money figure allowed is Jon's track record ("$500M+" / "over $500 million"), plus (card 4164a222) the
// application popup's Q2 "What's your business's monthly revenue?" answer labels, which ask about the visitor's revenue and
// are not a price. Nothing else in the popup may carry a figure.
import test from 'node:test';
import assert from 'node:assert/strict';
import { sqliteD1 } from './sqlited1.mjs';
import { routeB2B, sampleSvg, Q5 } from '../src/b2b.js';
import { demoPage, APP_QUESTIONS, SPEC_COST } from '../src/b2b_pages.js';

const BASE = 'https://jonmac.ai';
import { b2bCall } from './mfsite.mjs';
const get = (env, path) => b2bCall(BASE, path, undefined, env);
const BANNED = ['7,800', '7800', '15,000', '25,000', '997', '1,500', '39/mo', '39/month', '250/mo', '5/video', '18k', '10k-', '10k–', '/mo', 'per month', 'checkout'];

const REVENUE_Q = APP_QUESTIONS.find((q) => q.id === 'revenue');
const reEsc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const REVENUE_RE = new RegExp(REVENUE_Q.opts.flatMap(([v, l]) => [`data-v="${v}"`, `<span>${l}</span>`]).map(reEsc).join('|'), 'g');
// Batch 2 (2026-12-12): Q6 "What do you sell, and at what price?" shows an example of the VISITOR's price in its helper line.
// It is not a MacFrames price, so that one exact helper is allowed; any other figure in the popup still fails.
const OFFER_HELP = APP_QUESTIONS.find((q) => q.id === 'offer').help;
export function priceProblems(html) {
  const out = [];
  const t = html.replace(/\$500M\+|over \$500 million/g, '').replace(REVENUE_RE, '').split(OFFER_HELP).join('');
  for (const m of t.matchAll(/(\$|USD|US\$|€|£)\s?\d[\d,.]*\s*[kKmM]?/g)) out.push(`money ${m[0]}`);
  for (const b of BANNED) if (t.includes(b)) out.push(`banned ${b}`);
  if (/\d+(\.\d+)?\s?k\b/i.test(t.replace(/<style>[\s\S]*?<\/style>/g, ''))) out.push('k-figure');
  return out;
}

// CTA texts on a page: every link/button styled as a CTA (a.btn, nav pill) and the form's final button.
export function ctaTexts(html) {
  const out = [];
  for (const m of html.matchAll(/<a class="(btn[^"]*|pill|hb)"[^>]*>([\s\S]*?)<\/a>/g)) out.push(m[2].replace(/<[^>]+>/g, '').trim());
  for (const m of html.matchAll(/<button type="(?:button|submit)" class="btn[^"]*"(?: data-go="finish")?>([^<]*)<\/button>/g)) out.push(m[1].trim());
  return out;
}

const DEMO = { slug: 'sample-preview', first_name: 'Mike', company: 'Acme', outlier_json: '{"title":"T","views":"1.2M"}', thumbs_json: '[]', bullets_json: '["a"]', hook: 'h' };

async function pages(cfg) {
  const db = sqliteD1();
  const env = { DB: db };
  if (cfg) for (const [k, v] of Object.entries(cfg)) await db.prepare('INSERT INTO b2b_config (key, value, updated_at) VALUES (?, ?, ?)').bind(k, v, 'x').run().catch(() => {});
  return {
    apply: await (await get(env, '/apply')).text(),
    booked: await (await get(env, '/apply/booked')).text(),
    spec: await (await get(env, '/apply/spec')).text(),
    demo: demoPage(DEMO, cfg?.BOOKING_URL || '/apply?lead=x'),
    svg: [1, 2, 3].map(sampleSvg).join('\n'),
  };
}

test('planted: the old priced page fails the price check and the CTA check', () => {
  const old = '<a class="btn lg" href="#apply">See if you qualify</a><div class="price">$15,000</div><p>~$250/mo vs $15k/mo, $997/mo care plan, $18k–$30k/mo</p>';
  const p = priceProblems(old);
  for (const w of ['money $15,000', 'banned 997', 'banned 250/mo', 'banned 18k']) assert.ok(p.includes(w), `old page should fail: ${w} (${p})`);
  assert.deepEqual(ctaTexts(old), ['See if you qualify']);
});

test('the $500M+ track record and "10,000+ people" are allowed', () => {
  assert.deepEqual(priceProblems('<li>Software &amp; systems helped 10,000+ people generate $500M+ online</li>'), []);
});

for (const [label, cfg] of [['default config', null], ['BOOKING_URL set', { BOOKING_URL: 'https://cal.com/jon/call', PRECALL_VIDEO_URL: 'https://youtu.be/abcdefghijk' }]]) {
  test(`no price on /apply, /apply/booked, /apply/spec, /demo/* (${label})`, async () => {
    const all = await pages(cfg);
    // No prices on any page including /spec (optional $500/month retainer removed 2026-12-17).
    for (const [k, h] of Object.entries(all)) {
      assert.deepEqual(priceProblems(h), [], `${k} has no price`);
      assert.doesNotMatch(h, /\$500\/month|optional support|support and tuning|mandatory monthly fee/i, `${k} has no optional retainer`);
    }
    assert.doesNotMatch(SPEC_COST, /\$500|\$0\/mo|optional|tuning/i);
    assert.ok(all.apply.includes('$500M+'), 'track record kept');
  });
}

test('every CTA says Book a Call; every button opens the application popup (#qualify)', async () => {
  const d = await pages(null);
  const a = ctaTexts(d.apply.replace(/<div class="app" id="mfApp"[\s\S]*$/, '')); // the popup's own OK button is not a CTA
  assert.ok(a.length >= 4, `nav + hero + mid + bottom (${a.length})`);
  for (const t of a) assert.equal(t, 'Book a Call');
  assert.ok((d.apply.match(/<a class="(btn[^"]*|hb)" href="#qualify"( data-app-open)?>/g) || []).length >= 4);
  assert.match(d.apply, /scroll-behavior:smooth/);
  for (const t of ctaTexts(d.demo)) assert.equal(t, 'Book a Call');
  assert.equal(ctaTexts(d.demo).length, 2);
  const env = { DB: sqliteD1(), B2B_PUBLISH_TOKEN: 't'.repeat(32) };
  const pub = await routeB2B(new Request(`${BASE}/api/b2b/demos`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${'t'.repeat(32)}` }, body: JSON.stringify({ slug: 'acme-demo', name: 'Mike', company: 'Acme', email: 'm@acme.test', outlier: { title: 'T' }, thumbnails: [{ url: 'https://example.com/1.png' }, { url: 'https://example.com/2.png' }, { url: 'https://example.com/3.png' }], hook: 'h', bullets: ['a', 'b', 'c', 'd', 'e'] }) }), env, undefined, new URL(`${BASE}/api/b2b/demos`));
  assert.equal(pub.status, 201, await pub.clone().text());
  const { slug } = await pub.json();
  const demo = await (await routeB2B(new Request(`${BASE}/demo/${slug}`, { headers: { 'User-Agent': 'curl/8' } }), env, undefined, new URL(`${BASE}/demo/${slug}`))).text();
  const dl = [...demo.matchAll(/<a class="btn[^"]*" href="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(dl.length, 2); for (const l of dl) assert.match(l, /^https:\/\/macframes\.io\/\?lead=.*#apply$/, 'demo CTA lands on the booking card on macframes.io');
  const s = await pages({ BOOKING_URL: 'https://cal.com/jon/call' });
  const links = [...s.apply.matchAll(/<a class="(btn[^"]*|hb)" href="([^"]+)"/g)].map((m) => m[2]);
  assert.ok(links.length >= 4); for (const l of links) assert.equal(l, '#qualify', 'the form comes first even with BOOKING_URL set');
  assert.doesNotMatch(d.apply + d.spec + d.booked, /Skool DMs|I&#39;m in|I'm in/);
});

test('page: no budget step outside the popup; the Who is this for FAQ links DIYers to AI Video Lab with no price', async () => {
  const { apply: full } = await pages(null);
  const apply = full.replace(/<div class="app" id="mfApp"[\s\S]*$/, '');
  assert.doesNotMatch(apply, /budget|investment|invest\b|revenue<|video spend/i);
  assert.equal(Q5.filter((v) => apply.includes(`value="${v}"`)).length, 0, 'the readiness step is gone');
  assert.match(apply, /Who is this for\?[\s\S]*?<a href="https:\/\/www\.skool\.com\/jonmac"[^>]*>AI Video Lab on Skool<\/a>/);
  for (const s of ['No monthly retainer to us', 'Zero markup', 'keep the studio, templates, SOPs and accounts', 'We don’t promise views or income']) assert.ok(apply.includes(s), s);
});

test('form API: fit answers gate like the doc, video spend optional, readiness uses the new question', async () => {
  const env = { DB: sqliteD1() };
  const post = (body) => routeB2B(new Request(`${BASE}/api/b2b/apply`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }), env, undefined, new URL(`${BASE}/api/b2b/apply`));
  const base = { step: 'start', name: 'A', email: 'a@example.com', company: 'Acme' };
  assert.equal((await (await post({ ...base, revenue: 'fit_diy' })).json()).tier, 'downsell');
  assert.equal((await (await post({ ...base, email: 'c@example.com', revenue: 'fit_custom' })).json()).tier, 'downsell');
  const q = await (await post({ ...base, email: 'b@example.com', revenue: 'fit_system' })).json();
  assert.equal(q.tier, 'qualified');
  const f = await (await post({ step: 'finish', lead_id: q.lead_id, edit_key: q.edit_key, bottleneck: 'No time to film', readiness: 'Within 30 days', phone: '+15551234567' })).json();
  assert.equal(f.ok, true, JSON.stringify(f));
});
