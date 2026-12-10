// Planted test (card t_b9b675e27feb49b6): fails on the code before the WhatsApp welcome (answer zap dropped the WhatsApp
// answer; no number cleanup), passes after.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { sqliteD1 } from './sqlited1.mjs';
import './dnsstub.mjs';

test('planted: a join answer with a WhatsApp number is stored, cleaned up and left pending', async () => {
  const e = { DB: sqliteD1(), SESSION_SECRET: 'test-session-secret-32-bytes-ok!', SKOOL_ZAP_TOKEN: 'zap-token-for-tests' };
  const r = await worker.fetch(new Request('https://jonmac.ai/track/api/answer', { method: 'POST', headers: { 'X-Track-Token': 'zap-token-for-tests', 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'p@x.co', first_name: 'Pat', 'Answer 2': '760-555-0142', 'Answer 3': 'United States' }) }), e, { waitUntil() {} });
  assert.equal(r.status, 200);
  const row = await e.DB.prepare('SELECT number, name, country, status FROM wa_contacts').first().catch(() => null);
  assert.deepEqual({ ...row }, { number: '+17605550142', name: 'Pat', country: 'United States', status: 'pending' });
});

test('planted: normalizeWhatsApp turns a 10-digit US answer into +1 and junk into needs a look', async () => {
  const m = await import('../src/whatsapp.js').catch(() => ({}));
  assert.equal(typeof m.normalizeWhatsApp, 'function');
  assert.equal(m.normalizeWhatsApp('7606982033', 'United States').number, '+17606982033');
  assert.equal(m.normalizeWhatsApp('junk', '').reason, 'needs a look');
});
