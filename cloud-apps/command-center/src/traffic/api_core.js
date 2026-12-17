// Callix / traffic P0 endpoints (TDD 15.7, PQ-1, PQ-16): me, profile image, workspaces, view-as, jobs.
import { HttpError, requireRole, viewCookie, clearViewCookie, memberRow, HOME_WS } from './auth.js';
import { JOBS, runJob } from './jobs.js';

const MAX_IMAGE = 2 * 1024 * 1024;
const IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const NAME_RE = /^[\p{L}\p{M}' .-]{0,60}$/u;

async function settingsOf(db, ws, keys) {
  const marks = keys.map(() => '?').join(',');
  const { results } = await db.prepare(`SELECT key, value FROM tt_settings WHERE ws = ? AND key IN (${marks})`).bind(ws, ...keys).all();
  return Object.fromEntries(results.map((r) => [r.key, r.value]));
}

export async function body(request) {
  try { const b = await request.json(); if (b && typeof b === 'object' && !Array.isArray(b)) return b; } catch { /* fall through */ }
  throw new HttpError(400, 'Body must be a JSON object');
}

// GET /me: the signed-in member (PQ-16 query), the workspace in use, view-as state and the chrome's settings.
async function getMe(request, env, ctx) {
  const db = env.DB;
  const row = (await memberRow(db, ctx.homeWs, ctx.actor.id)) || { id: ctx.actor.id, kind: ctx.actor.kind, name: ctx.actor.id, role: ctx.homeRole };
  const ws = await db.prepare('SELECT id, name FROM tt_workspaces WHERE id = ?').bind(ctx.ws).first();
  const s = await settingsOf(db, HOME_WS, ['affiliate_url', 'affiliate_subtitle', 'docs_url', 'timezone']);
  return {
    id: row.id, kind: row.kind, name: row.name, first_name: row.first_name || null, last_name: row.last_name || null,
    email: row.email || null, role: row.role, image_url: row.image_key ? '/traffic/api/me/image' : null,
    ws: ctx.ws, ws_name: ws?.name || ctx.ws, role_here: ctx.role, home_ws: ctx.homeWs,
    view_as: ctx.viewWs ? { ws: ctx.viewWs, name: ws?.name || ctx.viewWs } : null,
    can_view_as: ctx.homeRole === 'owner' || ctx.homeRole === 'admin',
    affiliate: s.affiliate_url ? { url: s.affiliate_url, subtitle: s.affiliate_subtitle || '' } : null,
    docs_url: s.docs_url || '/traffic/docs', timezone: s.timezone || 'America/Vancouver',
  };
}

// PATCH /me {first_name, last_name}: name = first + last (F73).
async function patchMe(request, env, ctx) {
  const b = await body(request);
  const first = String(b.first_name ?? '').trim(), last = String(b.last_name ?? '').trim();
  if (!first || !NAME_RE.test(first) || !NAME_RE.test(last)) throw new HttpError(400, 'First name required; names up to 60 letters');
  const name = `${first} ${last}`.trim();
  await env.DB.prepare(`INSERT INTO tt_members (ws, id, kind, name, first_name, last_name, role, created_at) VALUES (?, ?, ?, ?, ?, ?, 'member', ?)
    ON CONFLICT(ws, id) DO UPDATE SET name = excluded.name, first_name = excluded.first_name, last_name = excluded.last_name`)
    .bind(ctx.homeWs, ctx.actor.id, ctx.actor.kind, name, first, last || null, Date.now()).run();
  return getMe(request, env, ctx);
}

// POST /me/image: raw image body to R2 profiles/<user_id> (F73 "Change image").
async function postImage(request, env, ctx) {
  const type = (request.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase();
  if (!IMAGE_TYPES.has(type)) throw new HttpError(415, 'PNG, JPEG or WebP only');
  if (Number(request.headers.get('Content-Length') || 0) > MAX_IMAGE) throw new HttpError(413, 'Image over 2 MB');
  const buf = await request.arrayBuffer();
  if (!buf.byteLength || buf.byteLength > MAX_IMAGE) throw new HttpError(413, 'Image empty or over 2 MB');
  if (!env.UPLOADS) throw new HttpError(503, 'Storage not bound');
  const key = `profiles/${ctx.actor.id}`;
  await env.UPLOADS.put(key, buf, { httpMetadata: { contentType: type } });
  const res = await env.DB.prepare('UPDATE tt_members SET image_key = ? WHERE ws = ? AND id = ?').bind(key, ctx.homeWs, ctx.actor.id).run();
  if (!res.meta?.changes) throw new HttpError(409, 'Save your name first');
  return { ok: true, image_url: '/traffic/api/me/image' };
}

async function getImage(request, env, ctx) {
  const row = await memberRow(env.DB, ctx.homeWs, ctx.actor.id);
  const obj = row?.image_key && env.UPLOADS ? await env.UPLOADS.get(row.image_key) : null;
  if (!obj) return new Response('Not found', { status: 404 });
  return new Response(obj.body, { headers: { 'Content-Type': obj.httpMetadata?.contentType || 'image/png', 'Cache-Control': 'private, max-age=60' } });
}

// GET /workspaces: the account switcher list (PQ-1). Owner/admin also see every workspace they may view as.
async function getWorkspaces(request, env, ctx) {
  const db = env.DB;
  const { results: mine } = await db.prepare('SELECT w.id, w.name, m.role FROM tt_members m JOIN tt_workspaces w ON w.id = m.ws WHERE m.id = ? AND m.disabled_at IS NULL ORDER BY w.name')
    .bind(ctx.actor.id).all();
  if (!mine.some((w) => w.id === HOME_WS) && ctx.homeRole) {
    const home = await db.prepare('SELECT id, name FROM tt_workspaces WHERE id = ?').bind(HOME_WS).first();
    if (home) mine.unshift({ ...home, role: ctx.homeRole });
  }
  let viewable = [];
  if (ctx.homeRole === 'owner' || ctx.homeRole === 'admin') {
    const { results } = await db.prepare('SELECT id, name FROM tt_workspaces ORDER BY name').all();
    viewable = results.filter((w) => !mine.some((m) => m.id === w.id));
  }
  return { current: ctx.ws, view_as: ctx.viewWs, workspaces: mine, viewable };
}

// POST /view-as {ws}: owner/admin only (F78). DELETE /view-as: stop viewing.
async function postViewAs(request, env, ctx) {
  if (!(ctx.homeRole === 'owner' || ctx.homeRole === 'admin')) requireRole({ role: ctx.homeRole });
  const { ws } = await body(request);
  const row = typeof ws === 'string' ? await env.DB.prepare('SELECT id, name FROM tt_workspaces WHERE id = ?').bind(ws).first() : null;
  if (!row) throw new HttpError(404, 'No such workspace');
  return json({ ok: true, view_as: { ws: row.id, name: row.name } }, 200, { 'Set-Cookie': await viewCookie(env, ctx.actor.id, row.id) });
}
async function deleteViewAs() {
  return json({ ok: true, view_as: null }, 200, { 'Set-Cookie': clearViewCookie() });
}

async function listJobs(request, env) {
  const { results } = await env.DB.prepare("SELECT name, status, reason, last_ok_at, last_error, last_run_at, items, fail_streak FROM tr_collectors WHERE name LIKE 'TT-%' OR name LIKE 'ING-%' OR name LIKE 'TAG-%'").all();
  const rows = Object.fromEntries(results.map((r) => [r.name, r]));
  return { jobs: [...JOBS.values()].map((j) => ({ name: j.name, slot: j.slot, note: j.note, state: rows[j.name] || null })) };
}

// POST /jobs/<name>/run?dry_run=1&backfill_from=YYYY-MM-DD: run once (bot token or the cron's internal key).
async function runOnce(request, env, ctx, params) {
  const url = new URL(request.url);
  const dryRun = url.searchParams.get('dry_run') === '1';
  const backfill = url.searchParams.get('backfill_from');
  if (backfill && !/^\d{4}-\d{2}-\d{2}$/.test(backfill)) throw new HttpError(400, 'backfill_from must be YYYY-MM-DD');
  const out = await runJob(env, params.name, { dryRun, backfillFrom: backfill || null });
  return json(out, out.status || 200);
}

export function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow', ...headers } });
}

// auth: R = read (session or bot), W = write (bot, or session + X-CC), OA = write by owner/admin, BOT = bot token or internal key.
export const CORE_ROUTES = [
  { method: 'GET', path: '/me', auth: 'R', handler: getMe },
  { method: 'PATCH', path: '/me', auth: 'W', handler: patchMe },
  { method: 'POST', path: '/me/image', auth: 'W', handler: postImage },
  { method: 'GET', path: '/me/image', auth: 'R', handler: getImage },
  { method: 'GET', path: '/workspaces', auth: 'R', handler: getWorkspaces },
  { method: 'POST', path: '/view-as', auth: 'W', handler: postViewAs },
  { method: 'DELETE', path: '/view-as', auth: 'W', handler: deleteViewAs },
  { method: 'GET', path: '/jobs', auth: 'R', handler: listJobs },
  { method: 'POST', path: '/jobs/:name/run', auth: 'BOT', handler: runOnce },
];
