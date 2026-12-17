// Callix / traffic auth (TDD section 1.4), reusing the hub's: reads = Jon's session cookie or a bot token;
// writes = bot token, or session plus the X-CC same-origin header. Roles from tt_members (owner, admin, member):
// Jon = owner, bots are members unless a row says otherwise. Every row carries ws (default 'jonmac').
import { readSession, hmacHex, timingSafeEqualString } from '../auth.js';
import { botOf } from '../bots.js';

export const HOME_WS = 'jonmac';
export const JON_ID = 'jon'; // the hub's one signed-in human (the session cookie has no user id)
export const VIEW_COOKIE = '__Host-tt_view';
export const VIEW_HOURS = 12;
// F22: the refusal text, word for word from the video (08:16.25).
export const ROLE_REFUSAL = 'However, creating or modifying Conversion Events requires account owner or admin permissions, which your current user role does not have.';

export class HttpError extends Error {
  constructor(status, message, extra = null) { super(message); this.status = status; this.extra = extra; }
}

// Who is calling: { kind: 'bot'|'human', id } or null.
export async function actorOf(request, env) {
  const bot = await botOf(request, env.DB);
  if (bot) return { kind: 'bot', id: bot };
  if (env.SESSION_SECRET && (await readSession(request, env))) return { kind: 'human', id: JON_ID };
  return null;
}

// Throws 401 for no auth; for writes, 403 unless bot token or session + X-CC.
export async function authenticate(request, env, { write = false } = {}) {
  const actor = await actorOf(request, env);
  if (!actor) throw new HttpError(401, 'Sign in');
  if (write && actor.kind === 'human' && request.headers.get('X-CC') !== '1') throw new HttpError(403, 'Missing header');
  return actor;
}

export async function memberRow(db, ws, id) {
  return db.prepare('SELECT ws, id, kind, name, first_name, last_name, image_key, email, role, created_at, disabled_at FROM tt_members WHERE ws = ? AND id = ?')
    .bind(ws, id).first();
}

// The actor's role in a workspace: its tt_members row; a bot with no row is a member of the home workspace.
export async function roleIn(db, ws, actor) {
  const row = await memberRow(db, ws, actor.id);
  if (row) return row.disabled_at ? null : row.role;
  return actor.kind === 'bot' && ws === HOME_WS ? 'member' : null;
}

// View-as claim (F78): ws, actor and expiry signed with SESSION_SECRET, in its own cookie next to the session.
async function viewSig(env, actorId, ws, exp) {
  return hmacHex(env.SESSION_SECRET, `tt-view-as:${actorId}:${ws}:${exp}`);
}
export async function viewCookie(env, actorId, ws, nowMs = Date.now()) {
  const exp = nowMs + VIEW_HOURS * 3600e3;
  const value = `${encodeURIComponent(ws)}.${exp}.${await viewSig(env, actorId, ws, exp)}`;
  return `${VIEW_COOKIE}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${VIEW_HOURS * 3600}`;
}
export const clearViewCookie = () => `${VIEW_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;

async function readViewWs(request, env, actorId, nowMs) {
  const raw = (request.headers.get('Cookie') || '').split(/;\s*/).find((c) => c.startsWith(`${VIEW_COOKIE}=`));
  if (!raw || !env.SESSION_SECRET) return null;
  const [wsEnc, expStr, sig] = raw.slice(VIEW_COOKIE.length + 1).split('.');
  const exp = Number(expStr);
  if (!wsEnc || !sig || !Number.isFinite(exp) || exp < nowMs) return null;
  const ws = decodeURIComponent(wsEnc);
  return timingSafeEqualString(sig, await viewSig(env, actorId, ws, exp)) ? ws : null;
}

// The request context: actor, home workspace and role, the workspace in use (switcher header or view-as) and the role there.
export async function contextOf(request, env, { write = false, nowMs = Date.now() } = {}) {
  const actor = await authenticate(request, env, { write });
  const db = env.DB;
  const homeRole = await roleIn(db, HOME_WS, actor);
  const ctx = { actor, homeWs: HOME_WS, homeRole, ws: HOME_WS, role: homeRole, viewWs: null };
  // Workspace switcher (F79): X-TT-WS picks one of the caller's own workspaces.
  const asked = request.headers.get('X-TT-WS');
  if (asked && asked !== HOME_WS) {
    const role = await roleIn(db, asked, actor);
    if (!role) throw new HttpError(403, 'Not a member of that workspace');
    Object.assign(ctx, { ws: asked, role });
  }
  // View-as (F78): owner and admin only; inside the viewed workspace they act with member rights.
  const view = await readViewWs(request, env, actor.id, nowMs);
  if (view && (homeRole === 'owner' || homeRole === 'admin')) {
    const exists = await db.prepare('SELECT id FROM tt_workspaces WHERE id = ?').bind(view).first();
    if (exists && view !== ctx.ws) Object.assign(ctx, { ws: view, viewWs: view, role: 'member' });
  }
  if (!ctx.role) throw new HttpError(403, 'Not a member of this workspace');
  return ctx;
}

// F22 gate: owner or admin only; anyone else gets the video's refusal.
export function requireRole(ctx, roles = ['owner', 'admin']) {
  if (!roles.includes(ctx.role)) throw new HttpError(403, ROLE_REFUSAL, { code: 'role' });
}
