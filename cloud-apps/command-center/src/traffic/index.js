// Callix / traffic module (TDD phase P0): app UI at /traffic/*, API at /traffic/api/* (alias /api/tt/*, TDD section 15).
// worker.js calls handleTraffic once, before the root-slug block; everything else for the module lives in src/traffic/.
import { readSession } from '../auth.js';
import { botOf } from '../bots.js';
import { withTeamCookie } from '../trackfilter.js';
import { contextOf, requireRole, HttpError } from './auth.js';
import { ROUTES } from './registry.js';
import { json } from './api_core.js';

export const APP = '/traffic';
export const API = '/traffic/api';
export const API_ALIAS = '/api/tt';
const FILE = /^\/(css\/[\w-]+\.css|js\/[\w-]+\.js)$/;
const PRIVATE = { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' };

export function isTrafficPath(p) {
  return p === APP || p.startsWith(`${APP}/`) || p === API_ALIAS || p.startsWith(`${API_ALIAS}/`);
}

function sameKey(a, b) {
  const x = new TextEncoder().encode(a), y = new TextEncoder().encode(b);
  if (x.byteLength !== y.byteLength) return false;
  let d = 0;
  for (let i = 0; i < x.length; i++) d |= x[i] ^ y[i];
  return d === 0;
}

// Match a route path like '/jobs/:name/run' against the API sub-path.
function match(pattern, path) {
  const a = pattern.split('/'), b = path.split('/');
  if (a.length !== b.length) return null;
  const params = {};
  for (let i = 0; i < a.length; i++) {
    if (a[i].startsWith(':')) { if (!b[i]) return null; try { params[a[i].slice(1)] = decodeURIComponent(b[i]); } catch { return null; } }
    else if (a[i] !== b[i]) return null;
  }
  return params;
}

export async function handleApiRoute(request, env, sub) {
  const path = sub.replace(/\/+$/, '') || '/';
  let allowed = false;
  for (const r of ROUTES) {
    const params = match(r.path, path);
    if (!params) continue;
    allowed = true;
    if (r.method !== request.method) continue;
    try {
      let ctx = null;
      if (r.auth === 'BOT') {
        const internal = env.SESSION_SECRET && sameKey(request.headers.get('x-collect-key') || '', env.SESSION_SECRET);
        const bot = internal ? 'cron' : await botOf(request, env.DB);
        if (!bot) {
          const signedIn = env.SESSION_SECRET && (await readSession(request, env));
          throw new HttpError(signedIn ? 403 : 401, signedIn ? 'Bot token only' : 'Sign in');
        }
        ctx = { actor: { kind: 'bot', id: bot } };
      } else {
        ctx = await contextOf(request, env, { write: r.auth !== 'R' });
        if (r.auth === 'OA') requireRole(ctx);
      }
      const out = await r.handler(request, env, ctx, params);
      return out instanceof Response ? out : json(out);
    } catch (err) {
      if (err instanceof HttpError) return json({ error: err.message, ...(err.extra || {}) }, err.status);
      console.error('traffic api', r.method, r.path, String(err?.message || err).slice(0, 160));
      return json({ error: 'Server error' }, 500);
    }
  }
  return json({ error: allowed ? 'Method not allowed' : 'Not found' }, allowed ? 405 : 404);
}

async function asset(request, env, path) {
  const u = new URL(request.url);
  u.pathname = path;
  const res = await env.ASSETS.fetch(new Request(u, request));
  const headers = new Headers(res.headers);
  headers.set('X-Robots-Tag', 'noindex, nofollow');
  headers.set('Cache-Control', 'no-cache');
  return new Response(res.body, { status: res.status, headers });
}

export async function handleTraffic(request, env, ctx, url) {
  const p = url.pathname;
  if (p === API_ALIAS || p.startsWith(`${API_ALIAS}/`)) return handleApiRoute(request, env, p.slice(API_ALIAS.length));
  if (p === API || p.startsWith(`${API}/`)) return handleApiRoute(request, env, p.slice(API.length));
  if (p === APP) { url.pathname = `${APP}/`; return Response.redirect(url.toString(), 308); }
  const sub = p.slice(APP.length);
  if (FILE.test(sub)) return asset(request, env, `${APP}${sub}`);
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method not allowed', { status: 405 });
  // Every app page is the one shell (client-side page registry); signed out goes to the hub sign-in.
  if (!(env.SESSION_SECRET && (await readSession(request, env)))) {
    return new Response(null, { status: 302, headers: { Location: new URL('/dash/', request.url).toString(), ...PRIVATE } });
  }
  return withTeamCookie(request, await asset(request, env, `${APP}/index.html`));
}
