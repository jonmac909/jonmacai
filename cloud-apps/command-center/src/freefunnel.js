// The YouTube description funnel per video (card t_59b5938ff9ed49e0, Jon 2026-12-17 "tracking is 100%"):
// - jonmac.ai/<word>?p=desc and ?p=email0..email7: word clicks in skool_clicks, placement from ?p= (src/trackfilter.js PLACEMENTS).
// - jonmac.ai/free-<word> page views: optin_visits page 'freeword', v = <word> (src/optinvisits.js, logged by the router).
// - free-<word> sign-ups: skool_leads slug 'free-<word>', v = <word> (saveFreeWordSignup below, called by Olivia's form handler).
// Track credits all of it to the piece that owns the word (tr_slug_pieces, src/trackv2_api.js linkOwners): funnelSplit.
// Same filters as every Track count: team, bots, ?qc tests (src/trackfilter.js clickFilter, isTeamRow, rowBotReason, hiddenLead).
import { readVid } from './trackv2.js';
import { cleanWord } from './guides.js';
import { clickFilter, uniqueCols, uniqueClicks, isTeamRow, rowBotReason, hiddenLead, PLACEMENTS } from './trackfilter.js';

export const FREE_LEAD_PREFIX = 'free-';
export const freeLeadSlug = (word) => { const w = cleanWord(word); return w ? `${FREE_LEAD_PREFIX}${w}` : null; };
// The word of a free-<word> lead slug, else null.
export const freeLeadWord = (slug) => (String(slug || '').startsWith(FREE_LEAD_PREFIX) ? cleanWord(String(slug).slice(FREE_LEAD_PREFIX.length)) : null);

const iso = (ms) => new Date(ms).toISOString();
// Store one free-<word> sign-up. The caller (the free page's form handler) has already checked the email (src/skoolcheck.js
// checkEmail: pass its .check) and its bot gate. One row per word and email: a repeat moves last_at only, like /free.
// Never logs the email. Returns { ok, slug } or { ok: false, error }.
export async function saveFreeWordSignup(request, env, { word, email, check = null } = {}, nowMs = Date.now()) {
  const slug = freeLeadSlug(word);
  const mail = String(email || '').trim().toLowerCase().slice(0, 254);
  if (!slug) return { ok: false, error: 'bad word' };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) return { ok: false, error: 'bad email' };
  if (!env?.DB) return { ok: false, error: 'no database' };
  const at = iso(nowMs);
  const ip = (request.headers.get('CF-Connecting-IP') || '').slice(0, 64) || null;
  const ua = (request.headers.get('User-Agent') || '').slice(0, 300) || null;
  try {
    await env.DB.prepare(`INSERT INTO skool_leads (slug, email, at, email_check, last_at, ip, ua, v) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(slug, email) DO UPDATE SET last_at = excluded.last_at, email_check = COALESCE(excluded.email_check, skool_leads.email_check)`)
      .bind(slug, mail, at, check, at, ip, ua, slug.slice(FREE_LEAD_PREFIX.length)).run();
  } catch {
    console.error('free signup save failed', slug); // never the email
    return { ok: false, error: 'save failed' };
  }
  // The visitor's jm_vid cookie (set by the page view) tied to the email, so a later Skool join matches their clicks (as /free).
  const vid = readVid(request);
  if (vid) {
    try {
      await env.DB.prepare(`INSERT INTO tr_visitors (visitor_id, email, updated_at) VALUES (?, ?, ?)
        ON CONFLICT(visitor_id) DO UPDATE SET email = COALESCE(excluded.email, email), updated_at = excluded.updated_at`).bind(vid, mail, at).run();
    } catch { /* tr_visitors absent in older schemas */ }
  }
  return { ok: true, slug };
}

// The split keys, in the order Track shows them: every placement, then 'none' (no or unknown ?p=).
export const SPLIT_KEYS = [...PLACEMENTS, 'none'];
const blankSplit = () => ({
  clicks: Object.fromEntries(SPLIT_KEYS.map((k) => [k, 0])), unique: Object.fromEntries(SPLIT_KEYS.map((k) => [k, 0])),
  email_clicks: 0, email_unique: 0, free_views: 0, free_unique_views: 0, free_signups: 0,
});
const isEmail = (k) => /^email[0-7]$/.test(k);

// Per owner (piece id): the funnel split over [fromUtc, toUtc) of the words it owns. owners: Map(word -> piece id).
// Returns Map(piece id -> { clicks: {desc, email0..7, pin, dm, bio, none}, unique: {...}, email_clicks, email_unique,
// free_views, free_unique_views, free_signups }). Clicks: as linkStats counts them (clickFilter; unique = one per person per
// day per placement). Views: unique per person per day too (free_views = all kept rows). Sign-ups: visible leads (hiddenLead out).
export async function funnelSplit(db, owners, fromUtc, toUtc) {
  const out = new Map();
  const words = [...owners.keys()].map((w) => String(w).toLowerCase());
  if (!words.length) return out;
  const get = (id) => out.get(id) || out.set(id, blankSplit()).get(id);
  const W = JSON.stringify(words);
  const F = await clickFilter(db);
  const [clicks, visits, leads] = await Promise.all([
    db.prepare(`SELECT slug, placement, ${uniqueCols()} FROM skool_clicks WHERE slug IN (SELECT value FROM json_each(?)) AND at >= ? AND at < ? AND ${F.clause}`)
      .bind(W, fromUtc, toUtc, ...F.params).all().then((r) => r.results || []),
    db.prepare(`SELECT v, at, ip, ua, visitor_id, team, referrer, asn, as_org FROM optin_visits WHERE page = 'freeword' AND v IN (SELECT value FROM json_each(?))
      AND at >= ? AND at < ? AND COALESCE(is_test, 0) = 0 AND COALESCE(is_bot, 0) = 0 AND COALESCE(team, 0) = 0`)
      .bind(W, fromUtc, toUtc).all().then((r) => (r.results || []).filter((x) => !isTeamRow(x) && !rowBotReason(x)), () => []), // before migration 0082
    db.prepare(`SELECT slug, email, ip, ua FROM skool_leads WHERE slug IN (SELECT value FROM json_each(?)) AND at >= ? AND at < ?`)
      .bind(JSON.stringify(words.map((w) => `${FREE_LEAD_PREFIX}${w}`)), fromUtc, toUtc).all().then((r) => r.results || [], () => []),
  ]);
  for (const c of clicks) {
    const id = owners.get(c.slug);
    if (id == null) continue;
    const k = SPLIT_KEYS.includes(c.placement) ? c.placement : 'none';
    const m = get(id); m.clicks[k] += 1; if (isEmail(k)) m.email_clicks += 1;
  }
  for (const u of uniqueClicks(clicks.map((c) => ({ ...c, link: `${c.slug}|${SPLIT_KEYS.includes(c.placement) ? c.placement : 'none'}` })))) {
    const [slug, k] = u.link.split('|');
    const id = owners.get(slug);
    if (id == null) continue;
    const m = get(id); m.unique[k] += 1; if (isEmail(k)) m.email_unique += 1;
  }
  for (const v of visits) { const id = owners.get(v.v); if (id != null) get(id).free_views += 1; }
  const vu = uniqueClicks(visits.map((v) => ({ link: v.v, vid: v.visitor_id || null, ipua: v.ip != null && v.ua != null ? `${v.ip}|${String(v.ua).slice(0, 120)}` : null, uat: v.at })));
  for (const u of vu) { const id = owners.get(u.link); if (id != null) get(id).free_unique_views += 1; }
  for (const l of leads) { if (hiddenLead(l)) continue; const id = owners.get(freeLeadWord(l.slug)); if (id != null) get(id).free_signups += 1; }
  return out;
}
export const emptySplit = blankSplit;
