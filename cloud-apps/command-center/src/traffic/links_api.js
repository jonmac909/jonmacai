// Callix / traffic part links: API endpoints (TDD 15.1, F6-F8) on p0's router (src/traffic/registry.js).
// Paths are under /traffic/api and its alias /api/tt. R = signed in or bot; W = writes (bot token, or session + X-CC: 1).
import { HttpError } from './auth.js';
import { body } from './api_core.js';
import { ensureSlugRoute, removeSlugRoute, vanityPattern } from '../skoolroutes.js';
import { createLink, updateLink, deleteLink, listLinks, LinkError, META_UTM_TEMPLATE, MEDIUMS, PLACEMENTS, LINK_HOST } from './links.js';


// LinkError (bad input, path taken, link missing) is the caller's fault: 400 with the message the page shows.
const guard = (fn) => async (...args) => {
  try { return await fn(...args); } catch (err) {
    if (err instanceof LinkError) throw new HttpError(/not found/i.test(err.message) ? 404 : 400, err.message);
    throw err;
  }
};

// GET /links?q=&cursor=&limit= : saved links, newest first, clean clicks, uniques, last click and the total (F8).
async function getLinks(request, env, ctx) {
  const u = new URL(request.url);
  return listLinks(env.DB, { ws: ctx.ws, q: u.searchParams.get('q') || '', offset: u.searchParams.get('cursor') || 0, limit: u.searchParams.get('limit') || 50 });
}

// A vanity path reaches this worker only through its own route jonmac.ai/<path>* (vanityPattern), made and removed with
// the Skool slug routes' API (src/skoolroutes.js: production only, dry run elsewhere; the cron and a new version re-create
// them). The short /l/<code> URL always works, so a route that could not be made is a warning, never a failed save.
const addRoute = (env, path) => ensureSlugRoute(env, path, null, vanityPattern(path));
// Only a path change drops the old route; a one-word link with the same name shares the pattern, so its route stays.
async function removeRoute(env, path) {
  try {
    if (await env.DB.prepare('SELECT 1 FROM skool_words WHERE word = ?').bind(path).first().catch(() => null)) return { route: 'kept', warning: 'route kept: a word link uses it' };
    return await removeSlugRoute(env, path, vanityPattern(path));
  } catch (err) { return { route: 'none', warning: `route not removed: ${err.message}` }; }
}

async function postLink(request, env, ctx) {
  const out = await createLink(env.DB, await body(request), { user: ctx?.actor?.id || null, ws: ctx.ws, env });
  if (out.link.path) out.route = await addRoute(env, out.link.path);
  return new Response(JSON.stringify(out), { status: 201, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
}

async function patchLink(request, env, ctx, { id }) {
  const before = await env.DB.prepare('SELECT path FROM tt_links WHERE id = ? AND ws = ?').bind(id, ctx.ws).first();
  const out = await updateLink(env.DB, id, await body(request), { ws: ctx.ws, env });
  if (!out) throw new HttpError(404, 'Link not found');
  if (before?.path !== out.path) {
    if (before?.path) await removeRoute(env, before.path);
    if (out.path) return { ...out, route: await addRoute(env, out.path) };
  }
  return out;
}
// Archive keeps the vanity route: the redirect keeps working so old posts and descriptions do not break (TDD 4.3).
async function removeLink(request, env, ctx, { id }) {
  const link = await deleteLink(env.DB, id, { ws: ctx.ws });
  if (!link) throw new HttpError(404, 'Link not found');
  return { ok: true, id, archived: true };
}

// The F6 Meta ads URL-parameter string (JC-05: Jon approves putting it on the ads) and the builder's option lists.
const meta = async () => ({ meta_url_params: META_UTM_TEMPLATE, mediums: MEDIUMS, placements: PLACEMENTS, host: LINK_HOST });

export const LINK_ROUTES = [
  { method: 'GET', path: '/links', auth: 'R', handler: getLinks },
  { method: 'POST', path: '/links', auth: 'W', handler: guard(postLink) },
  { method: 'GET', path: '/links/meta-template', auth: 'R', handler: meta },
  { method: 'PATCH', path: '/links/:id', auth: 'W', handler: guard(patchLink) },
  { method: 'DELETE', path: '/links/:id', auth: 'W', handler: guard(removeLink) },
];
