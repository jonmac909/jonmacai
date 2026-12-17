// Callix / traffic test harness (TDD section 19): a real-SQLite D1 with every migration, bot tokens, Jon's session
// cookie, fake ASSETS (serves public/) and UPLOADS (R2 in a Map), and call() through the module's router.
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sqliteD1 } from './sqlited1.mjs';
import { sha256Hex } from '../src/bots.js';
import { signSession, COOKIE } from '../src/auth.js';
import { handleTraffic } from '../src/traffic/index.js';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const SECRET = 'test-session-secret-32-bytes-ok!';
// member M = ana (no tt_members row: member of jonmac), admin A = qc (admin row).
export const TOKENS = { ana: `ccb_${'a'.repeat(43)}`, qc: `ccb_${'q'.repeat(43)}` };

export function fakeR2() {
  const store = new Map();
  return {
    store,
    async put(key, buf, opts) { store.set(key, { body: new Uint8Array(buf), httpMetadata: opts?.httpMetadata || {} }); },
    async get(key) { return store.get(key) || null; },
  };
}

export function fakeAssets() {
  return {
    async fetch(req) {
      const p = join(ROOT, 'public', new URL(req.url).pathname);
      if (!existsSync(p)) return new Response('Not found', { status: 404 });
      return new Response(readFileSync(p), { status: 200, headers: { 'Content-Type': p.endsWith('.html') ? 'text/html' : 'text/plain' } });
    },
  };
}

export async function makeEnv({ affiliate = null } = {}) {
  const db = sqliteD1();
  const at = '2026-12-01T00:00:00.000Z';
  for (const [bot, token] of Object.entries(TOKENS)) {
    await db.prepare('INSERT INTO bot_tokens (token_hash, bot, created_at) VALUES (?, ?, ?)').bind(await sha256Hex(token), bot, at).run();
  }
  const now = Date.now();
  await db.prepare("INSERT INTO tt_members (ws, id, kind, name, role, created_at) VALUES ('jonmac', 'qc', 'bot', 'QC', 'admin', ?)").bind(now).run();
  await db.prepare("INSERT INTO tt_workspaces (id, name, created_at) VALUES ('demo', 'Demo', ?), ('other', 'Other', ?)").bind(now, now).run();
  if (affiliate) {
    await db.prepare("UPDATE tt_settings SET value = ? WHERE ws = 'jonmac' AND key = 'affiliate_url'").bind(affiliate.url).run();
    await db.prepare("UPDATE tt_settings SET value = ? WHERE ws = 'jonmac' AND key = 'affiliate_subtitle'").bind(affiliate.subtitle).run();
  }
  return { db, env: { DB: db, SESSION_SECRET: SECRET, UPLOADS: fakeR2(), ASSETS: fakeAssets() } };
}

export async function jonCookie() {
  return `${COOKIE}=${await signSession(SECRET, Math.floor(Date.now() / 1000) + 3600)}`;
}

// call(env, 'GET', '/traffic/api/me', { as: 'jon'|'ana'|'qc', xcc, body, headers, cookie })
export async function call(env, method, path, { as = null, xcc = false, body, headers = {}, cookie = '' } = {}) {
  const h = new Headers(headers);
  const cookies = [cookie];
  if (as === 'jon') cookies.push(await jonCookie());
  else if (as) h.set('Authorization', `Bearer ${TOKENS[as]}`);
  if (cookies.join('')) h.set('Cookie', cookies.filter(Boolean).join('; '));
  if (xcc) h.set('X-CC', '1');
  let payload = body;
  if (body !== undefined && !(body instanceof Uint8Array)) { h.set('Content-Type', 'application/json'); payload = JSON.stringify(body); }
  const url = new URL(`https://jonmac.ai${path}`);
  const res = await handleTraffic(new Request(url, { method, headers: h, body: payload, redirect: 'manual' }), env, { waitUntil() {} }, url);
  const type = res.headers.get('Content-Type') || '';
  return { status: res.status, headers: res.headers, body: type.includes('json') ? await res.json() : await res.text() };
}

export const read = (rel) => readFileSync(join(ROOT, rel), 'utf8');
