// Planted test (card t_0e8981d2bf164aaf, Jon 2026-12-10): every lead email footer carries the postal address,
// in both the HTML and the plain-text part: all 7 Skool days, for video, social, short, /free and /waitlist leads.
// Sends here go to a mock fetch only; nothing reaches Resend.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { EMAILS, renderEmail } from '../src/skoolmail.js';
import { runSequence, sendTest } from '../src/skoolseq.js';
import { emailsPage } from '../src/skoolcrm.js';
import { SOCIAL_SLUGS, SHORT_SLUGS } from '../src/skoolroutes.js';
import { sqliteD1 } from './sqlited1.mjs';
import './dnsstub.mjs';

const ADDR = '2475 Dobbin Rd, West Kelowna, BC V4T 2E9';
const OLD_LIVE = '2475 Dobbin Road, West Kelowna, BC, Canada'; // the SKOOL_ADDRESS var before this change
const SLUGS = ['vid-one', '', 'yt', SOCIAL_SLUGS[0], 'youtube', SHORT_SLUGS[0], 'free', 'waitlist'];
const T0 = Date.parse('2026-11-20T14:00:00Z'); // 07:00 Kelowna
const iso = (ms) => new Date(ms).toISOString();

// The address sits in the footer: after the "--" sign-off in text, after the <hr> in HTML, before the unsubscribe line.
function assertFooter(m, label) {
  const t = m.text.split('\n\n--\n\n')[1] || '';
  assert.ok(t.includes(ADDR), `${label}: text footer has the address`);
  assert.ok(t.indexOf(ADDR) < t.indexOf('Unsubscribe in one click'), `${label}: text address before unsubscribe`);
  const h = m.html.split('<hr')[1] || '';
  assert.ok(h.includes(ADDR), `${label}: html footer has the address`);
  assert.ok(h.indexOf(ADDR) < h.indexOf('Unsubscribe in one click'), `${label}: html address before unsubscribe`);
}

test('postal footer: all 7 days x every lead kind, HTML and text', () => {
  assert.equal(EMAILS.length, 7);
  for (let d = 0; d < 7; d++) {
    for (const slug of SLUGS) {
      for (const address of [undefined, 'A', '[ADDRESS]', OLD_LIVE]) {
        assertFooter(renderEmail(d, { title: 'Vid', slug, unsubUrl: 'https://jonmac.ai/track/unsub?e=a&t=b', business: 'Ecomm House Inc.', address }), `day ${d} slug "${slug}" address ${address}`);
      }
    }
  }
});

function mock() {
  const calls = [];
  const fn = async (url, init) => { calls.push(JSON.parse(init.body)); return new Response(JSON.stringify({ id: `re-${calls.length}` }), { status: 200 }); };
  fn.calls = calls;
  return fn;
}
const mkenv = (address) => ({ DB: sqliteD1(), SESSION_SECRET: 'test-session-secret-32-bytes-ok!', RESEND_API_KEY_SKOOLSEQ: 're_test_key', SKOOL_ADDRESS: address });

test('postal footer: the cron path (mock Resend) puts it in /free, /waitlist and video leads\' mail, even with the old var', async () => {
  for (const address of [ADDR, OLD_LIVE]) {
    const e = mkenv(address);
    for (const [slug, email] of [['vid-one', 'a@gmail.com'], ['free', 'b@gmail.com'], ['waitlist', 'c@gmail.com']]) {
      await e.DB.prepare('INSERT OR IGNORE INTO skool_links (slug, title, created_at, capture) VALUES (?, ?, ?, 1)').bind(slug, 'My Video', iso(T0 - 864e5)).run();
      await e.DB.prepare("INSERT INTO skool_leads (slug, email, at, last_at, email_check) VALUES (?, ?, ?, ?, 'valid')").bind(slug, email, iso(T0), iso(T0)).run();
    }
    await e.DB.prepare("INSERT INTO skool_settings (key, value, updated_at) VALUES ('skool_sequence_on', '1', ?)").bind(iso(T0)).run();
    const fx = mock();
    const r = await runSequence(e, T0 + 60e3, fx);
    assert.equal(r.sent, 3);
    fx.calls.forEach((b) => assertFooter(b, `cron ${b.to} (${address})`));
  }
});

test('postal footer: the 7-email test path (mock Resend) has it on every day', async () => {
  const e = mkenv(OLD_LIVE);
  const fx = mock();
  const r = await sendTest(e, T0, fx, 0);
  assert.equal(r.status, 200);
  assert.equal(fx.calls.length, 7);
  fx.calls.forEach((b, d) => assertFooter(b, `test day ${d}`));
});

test('postal footer: the Emails preview page shows it and the Worker var holds the exact address', () => {
  const page = emailsPage({ on: true, keySet: true, addressSet: true, business: 'Ecomm House Inc.', sample: { title: 'T', slug: 'vid-one' }, origin: 'https://jonmac.ai' });
  assert.ok(page.split(ADDR).length - 1 >= 7, 'preview shows the address in all 7 emails');
  const cfg = readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8');
  assert.match(cfg, /"SKOOL_ADDRESS":\s*"2475 Dobbin Rd, West Kelowna, BC V4T 2E9"/);
});
