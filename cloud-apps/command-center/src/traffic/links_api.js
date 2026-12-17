// Callix / traffic part links: API endpoints (TDD 15.1, F6-F8) on p0's router (src/traffic/registry.js).
// Paths are under /traffic/api and its alias /api/tt. R = signed in or bot; W = writes (bot token, or session + X-CC: 1).
import { HttpError } from './auth.js';
import { createLink, updateLink, deleteLink, listLinks, LinkError, META_UTM_TEMPLATE, MEDIUMS, PLACEMENTS, LINK_HOST } from './links.js';

async function body(request) {
  try { const b = await request.json(); if (b && typeof b === 'object' && !Array.isArray(b)) return b; } catch { /* fall through */ }
  throw new HttpError(400, 'Body must be a JSON object');
}

// LinkError (bad input, path taken, link missing) is the caller's fault: 400 with the message the page shows.
const guard = (fn) => async (...args) => {
  try { return await fn(...args); } catch (err) {
    if (err instanceof LinkError) throw new HttpError(/not found/i.test(err.message) ? 404 : 400, err.message);
    throw err;
  }
};

// GET /links?q=&cursor=&limit= : saved links, newest first, clean clicks, uniques, last click and the total (F8).
async function getLinks(request, env) {
  const u = new URL(request.url);
  return listLinks(env.DB, { q: u.searchParams.get('q') || '', offset: u.searchParams.get('cursor') || 0, limit: u.searchParams.get('limit') || 50 });
}

async function postLink(request, env, ctx) {
  const out = await createLink(env.DB, await body(request), { user: ctx?.actor?.id || null });
  return new Response(JSON.stringify(out), { status: 201, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
}

async function patchLink(request, env, ctx, { id }) {
  const out = await updateLink(env.DB, id, await body(request));
  if (!out) throw new HttpError(404, 'Link not found');
  return out;
}
async function removeLink(request, env, ctx, { id }) {
  if (!(await deleteLink(env.DB, id))) throw new HttpError(404, 'Link not found');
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
