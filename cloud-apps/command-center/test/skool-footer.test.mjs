import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderEmail } from '../src/skoolmail.js';

const opts = { title: 'Vid', unsubUrl: 'https://jonmac.ai/u', business: 'B', address: 'A' };

test('footer: custom slug shows no /s/ path, root slug keeps its link', () => {
  const m = renderEmail(0, { ...opts, slug: 'astra' });
  assert.ok(!m.text.includes('/s/'), 'text must not show /s/');
  assert.ok(!m.html.includes('/s/'), 'html must not show /s/');
  assert.match(m.text, /entered your email on jonmac\.ai to get/);
  const ig = renderEmail(0, { ...opts, slug: 'ig' });
  assert.match(ig.text, /on jonmac\.ai\/ig to get/);
});
