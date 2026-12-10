// macframes.io light theme + footer Light/Dark switch (Jon via Neon, 2026-12-10, card t_a22587f7cc79496c).
// Default (no saved choice) stays dark, prefers-color-scheme is ignored; the switch saves one localStorage key for every
// page; a tiny <head> script sets data-theme before the CSS paints; the light theme is only token overrides.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { sqliteD1 } from './sqlited1.mjs';
import { b2bCall } from './mfsite.mjs';
import * as pages from '../src/b2b_pages.js';

const PAGES = { home: '/apply', booked: '/apply/booked', spec: '/apply/spec' }; // served on macframes.io as /, /booked, /spec
const get = async (p) => (await b2bCall('https://jonmac.ai', p, undefined, { DB: sqliteD1() })).text();
const docs = async () => Object.fromEntries(await Promise.all(Object.entries(PAGES).map(async ([k, p]) => [k, await get(p)])));

// A tiny fake DOM: enough for the head script and the switch script (no browser needed).
function fakePage(store = {}, { prefersLight = false } = {}) {
  const attrs = {}; const meta = { content: '#0A0A0A' }; const listeners = {}; const winListeners = {}; const events = [];
  const mkBtn = (t) => { const a = { 'data-theme-set': t, 'aria-pressed': String(t === 'dark') }; return { getAttribute: (k) => a[k] ?? null, setAttribute: (k, v) => { a[k] = String(v); }, closest(sel) { return sel === '[data-theme-set]' ? this : null; } }; };
  const buttons = [mkBtn('light'), mkBtn('dark')];
  const root = { getAttribute: (k) => attrs[k] ?? null, setAttribute: (k, v) => { attrs[k] = String(v); } };
  const localStorage = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } };
  const document = { documentElement: root, querySelector: (s) => (s === 'meta[name=theme-color]' ? meta : null), querySelectorAll: (s) => (s === '[data-theme-set]' ? buttons : []), addEventListener: (t, f) => { listeners[t] = f; } };
  const window = { addEventListener: (t, f) => { winListeners[t] = f; }, dispatchEvent: (e) => { events.push(e.detail); return true; }, matchMedia: () => ({ matches: prefersLight }) };
  class CustomEvent { constructor(type, o) { this.type = type; this.detail = o?.detail; } }
  const ctx = vm.createContext({ document, window, localStorage, CustomEvent });
  window.document = document;
  return { ctx, attrs, meta, store, buttons, listeners, winListeners, events, run: (src) => vm.runInContext(src, ctx), click: (b) => listeners.click({ target: b }) };
}

test('default with no saved choice is dark, even when the OS prefers light', async () => {
  const d = await docs();
  for (const [k, h] of Object.entries(d)) assert.match(h, /<html lang="en" data-theme="dark">/, `${k}: server renders dark`);
  const p = fakePage({}, { prefersLight: true });
  p.run(pages.THEME_HEAD);
  assert.equal(p.attrs['data-theme'], 'dark');
  assert.equal(p.meta.content, '#0A0A0A');
  assert.doesNotMatch(pages.THEME_HEAD + pages.THEME_JS, /prefers-color-scheme/);
  const bad = fakePage({ 'mf-theme': 'purple' }); bad.run(pages.THEME_HEAD); assert.equal(bad.attrs['data-theme'], 'dark', 'junk value = dark');
});

test('the footer switch sets and persists one shared key, updates aria-pressed and fires mf-theme', async () => {
  assert.equal(pages.THEME_KEY, 'mf-theme');
  const d = await docs();
  for (const [k, h] of Object.entries(d)) {
    const foot = h.slice(h.lastIndexOf('<footer'));
    assert.match(foot, /<span class="thm" role="group" aria-label="Color theme"><button type="button" data-theme-set="light" aria-pressed="false">Light<\/button><button type="button" data-theme-set="dark" aria-pressed="true">Dark<\/button><\/span>/, `${k}: switch in the footer`);
    assert.ok(h.includes(pages.THEME_JS), `${k}: switch script on the page`);
    assert.match(h, /\.thm button:focus-visible\{outline:2px solid var\(--blue-text\)/, `${k}: visible keyboard focus`);
  }
  const p = fakePage(); p.run(pages.THEME_HEAD); p.run(pages.THEME_JS);
  p.click(p.buttons[0]);
  assert.equal(p.store['mf-theme'], 'light'); assert.equal(p.attrs['data-theme'], 'light'); assert.equal(p.meta.content, '#F5F6F8');
  assert.deepEqual(p.buttons.map((b) => b.getAttribute('aria-pressed')), ['true', 'false']);
  assert.deepEqual(p.events, ['light']);
  // the next page load (any page: same key) starts light
  const next = fakePage({ ...p.store }); next.run(pages.THEME_HEAD); assert.equal(next.attrs['data-theme'], 'light');
  next.run(pages.THEME_JS); assert.deepEqual(next.buttons.map((b) => b.getAttribute('aria-pressed')), ['true', 'false'], 'switch shows the saved choice');
  p.click(p.buttons[1]); assert.equal(p.store['mf-theme'], 'dark'); assert.equal(p.attrs['data-theme'], 'dark'); assert.deepEqual(p.events, ['light', 'dark']);
  // another tab changed it
  p.winListeners.storage({ key: 'mf-theme', newValue: 'light' }); assert.equal(p.attrs['data-theme'], 'light');
});

test('the head script applies the saved theme before first paint (inside <head>, before the stylesheet and body)', async () => {
  const d = await docs();
  for (const [k, h] of Object.entries(d)) {
    const head = h.slice(0, h.indexOf('</head>'));
    const at = head.indexOf('<script id="mf-theme-boot">');
    assert.ok(at > 0, `${k}: boot script in head`);
    assert.ok(at < head.indexOf('<style>'), `${k}: boot script before the CSS`);
    assert.ok(head.includes(pages.THEME_HEAD), `${k}: boot script body`);
    assert.doesNotMatch(head.slice(at, head.indexOf('</script>', at)), /\b(async|defer|src=)/, `${k}: inline and blocking`);
  }
});

test('light tokens cover every color token and the main components use tokens, not dark literals', async () => {
  const h = (await docs()).home;
  const css = h.slice(h.indexOf('<style>'), h.indexOf('</style>'));
  const rootBlock = /:root\{([^}]*)\}/.exec(css)[1];
  const lightBlock = /html\[data-theme=light\]\{([^}]*)\}/.exec(css)?.[1] || '';
  const colorTokens = [...rootBlock.matchAll(/(--[\w-]+):([^;]+)/g)].filter(([, , v]) => /#|rgba?\(|shadow|^0 /.test(v)).map(([, n]) => n);
  assert.ok(colorTokens.length >= 25, `color tokens found: ${colorTokens.length}`);
  for (const t of colorTokens) assert.match(lightBlock, new RegExp(`${t}:`), `light value for ${t}`);
  assert.match(lightBlock, /color-scheme:light/);
  assert.match(lightBlock, /--ink:#111318/); assert.match(lightBlock, /--surface:#FFFFFF/);
  // components that used dark literals now read tokens (header bar, inputs, errors, success box, FAQ/cards via --card)
  for (const re of [/\.hdr\{[^}]*background:var\(--hdr-bg\)/, /input::placeholder\{color:var\(--ph\)/, /\.ferr\{color:var\(--err\)/, /\.err\{color:var\(--err\)/, /input\[aria-invalid=true\]\{border-color:var\(--err\)/,
    /\.done\{background:var\(--ok-bg\)/, /\.opt:hover\{border-color:var\(--opt-hover\)/, /\.frame\{[^}]*box-shadow:var\(--frame-shadow\)/, /html\[data-theme=light\] \.vsl\{border-color:var\(--line\)\}/,
    /html\[data-theme=light\] body\{background:radial-gradient/, /html\[data-theme=light\] \.lg-l\{display:block!important\}/]) assert.match(css, re);
  assert.doesNotMatch(css.replace(rootBlock, ''), /rgba\(10,10,10,0\.88\)/, 'no hard-coded dark header');
  assert.doesNotMatch(css.replace(rootBlock, ''), /#F87171/i, 'no hard-coded light-red error text (unreadable on white)');
  // dark stays exactly as before
  assert.match(rootBlock, /--bg:#0A0A0A;--surface:#111113;--card:#1D1D21;--bubble:#26262B;--line:#34343B;--ink:#F5F5F7;--muted:#A1A1AA/);
  assert.match(rootBlock, /--hdr-bg:rgba\(10,10,10,0\.88\);--ph:#8B8B94;--err:#F87171/);
});

// Inline Cal.com calendar (mf-booked Part A): opens in the page theme and follows the switch while open. Never books.
function calHarness(theme) {
  const el = (extra = {}) => ({ hidden: false, href: '', innerHTML: '', children: [], appendChild(c) { this.children.push(c); return c; }, querySelector: () => null, addEventListener() {}, ...extra });
  const ids = { calInline: el(), calFallback: el({ hidden: true }), calFallbackLink: el() };
  const calls = []; const winL = {};
  const root = { getAttribute: (k) => (k === 'data-theme' ? theme.v : null) };
  const W = { location: { href: 'https://macframes.io/', hostname: 'macframes.io' }, setTimeout() {}, URL, addEventListener: (n, f) => { winL[n] = f; } };
  W.document = { documentElement: root, getElementById: (id) => ids[id], head: el(), createElement: (t) => el({ tag: t }), querySelector: () => null };
  const Cal = function (...a) { if (a[0] === 'init') Cal.ns[a[1]] = (...b) => calls.push(b); }; Cal.ns = {}; Cal.loaded = true; W.Cal = Cal;
  const ctx = { URL, window: {} }; vm.runInNewContext(pages.BOOK_JS, ctx);
  ctx.window.mfBook('https://cal.com/jon-mac-7tvk9z/jonmac?name=QC+Test', 'l_0123456789abcdef', { win: W });
  return { calls, fire: () => winL['mf-theme'] && winL['mf-theme']({ detail: theme.v }) };
}

test('the inline Cal.com calendar gets theme light or dark from the saved choice, with the brand blue, and follows the switch', () => {
  for (const v of ['light', 'dark']) {
    const h = calHarness({ v });
    assert.equal(h.calls.find((c) => c[0] === 'inline')[1].config.theme, v, `inline config ${v}`);
    const ui = h.calls.find((c) => c[0] === 'ui')[1];
    assert.equal(ui.theme, v, `ui ${v}`);
    assert.equal(ui.cssVarsPerTheme[v]['cal-brand'], '#2563EB');
  }
  assert.equal(calHarness({ v: null }).calls.find((c) => c[0] === 'ui')[1].theme, 'dark', 'no data-theme = dark');
  const th = { v: 'dark' }; const h = calHarness(th);
  th.v = 'light'; h.fire();
  assert.deepEqual(h.calls.filter((c) => c[0] === 'ui').map((c) => c[1].theme), ['dark', 'light'], 're-themes while open');
  const inl = h.calls.filter((c) => c[0] === 'inline').map((c) => c[1]);
  assert.deepEqual(inl.map((c) => c.config.theme), ['dark', 'light'], 're-renders the inline calendar in the new theme');
  const uis = h.calls.filter((c) => c[0] === 'ui').map((c) => c[1]);
  assert.equal(JSON.stringify(uis[1]), JSON.stringify({ ...uis[0], theme: 'light' }), 'the re-render gets the full ui (brand colors), only the theme differs');
  assert.equal(inl[1].config.name, 'QC Test', 'prefill kept'); assert.equal(inl[1].elementOrSelector, '#calInline');
  h.fire(); assert.equal(h.calls.filter((c) => c[0] === 'ui').length, 2, 'no repeat for the same theme');
});
test('/booked (4-step page): its own components read the theme tokens, and the video placeholder turns light', async () => {
  const h = (await docs()).booked;
  const css = h.slice(h.indexOf('<style>'), h.indexOf('</style>'));
  // v2 layout (Jon's reference, 2026-12-10): .ecard / .gopt tiles / .pcard read the elevated-surface tokens
  for (const re of [/\.ecard input::placeholder\{color:var\(--ph\)\}/, /\.gopt:hover\{border-color:var\(--opt-hover\)\}/, /\.err\{color:var\(--err\)/, /\.okbox\{background:var\(--ok-bg\);border:1px solid var\(--ok-line\)/,
    /html\[data-theme=light\] \.tph\{background:radial-gradient/, /\.ecard\{[^}]*background:var\(--el\)/, /\.gopt\{[^}]*background:var\(--tile\)/, /html\[data-theme=light\]\{--el:#FFFFFF;/]) assert.match(css, re);
  for (const lit of ['#F87171', '#8B8B94', '#52525B', 'rgba(74,222,128']) assert.ok(!css.replace(/:root\{[^}]*\}/, '').replace(/html\[data-theme=light\]\{[^}]*\}/, '').includes(lit), `no dark literal ${lit}`);
});