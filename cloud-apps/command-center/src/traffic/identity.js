// Callix / traffic, part attr: identity (TDD v3 section 6). Pure normalisers + identify() / mergePeople() / linkPayment().
// A person (tt_people) owns many visitors (tt_visitors.person_id); tt_identities maps a normalised key to one person.
// Nothing is ever deleted: a merge marks the loser (merged_into) and re-points rows (6.5).
import { writeBatches } from './jobs.js';
import { hasTable } from './time.js';

export const HOME_WS = 'jonmac';
export const CREATED_VIA = ['pixel', 'form', 'import', 'crm_sync', 'call_attendee', 'dial', 'payment'];

// ---- 6.3 normalising (pure) ----
export function normEmail(v) {
  if (v == null) return null;
  const e = String(v).trim().toLowerCase();
  const at = e.split('@');
  if (at.length !== 2 || !at[0] || !at[1] || !at[1].includes('.') || at[1].startsWith('.') || at[1].endsWith('.') || /\s/.test(e)) return null;
  return e; // no Gmail dot / plus stripping (Our default)
}

// E.164, default region CA (+1) when no country code. Invalid -> null (kept on the person, not used as identity).
export function normPhone(v) {
  if (v == null) return null;
  const raw = String(v).trim();
  if (!raw) return null;
  const plus = raw.startsWith('+') || raw.startsWith('00');
  let d = raw.replace(/\D/g, '');
  if (raw.startsWith('00')) d = d.slice(2);
  if (!plus) {
    if (d.length === 10) d = `1${d}`;
    else if (!(d.length === 11 && d.startsWith('1'))) return null;
  }
  if (d.length < 8 || d.length > 15 || d.startsWith('0')) return null;
  if (d.startsWith('1') && d.length !== 11) return null; // NANP is exactly +1 + 10 digits
  return `+${d}`;
}

export function normIg(v) {
  if (v == null) return null;
  let s = String(v).trim().toLowerCase();
  s = s.replace(/^https?:\/\//, '').replace(/^(www\.)?instagram\.com\//, '').replace(/^@/, '').replace(/[/?#].*$/, '');
  return /^[a-z0-9._]{1,30}$/.test(s) ? s : null;
}

// identifiers: [{kind, value}] or an object {email, phone, ig, external: {source: id}}. Returns unique normalised keys.
export function normaliseIdentifiers(ids) {
  const list = [];
  if (Array.isArray(ids)) list.push(...ids);
  else if (ids && typeof ids === 'object') {
    for (const k of ['email', 'phone', 'ig']) if (ids[k] != null) list.push({ kind: k, value: ids[k] });
    for (const [src, id] of Object.entries(ids.external || {})) if (id != null) list.push({ kind: `external:${src}`, value: id });
  }
  const out = [];
  const seen = new Set();
  for (const { kind, value } of list) {
    let v = null;
    if (kind === 'email') v = normEmail(value);
    else if (kind === 'phone') v = normPhone(value);
    else if (kind === 'ig') v = normIg(value);
    else if (kind && value != null && String(value).trim()) v = String(value).trim();
    if (!v) continue;
    const key = `${kind}\u0000${v}`;
    if (!seen.has(key)) { seen.add(key); out.push({ kind, value: v }); }
  }
  return out;
}

// 6.5: the older person wins (lower first_seen_at, tie: lower id).
export function pickWinner(a, b) {
  if (a.first_seen_at !== b.first_seen_at) return a.first_seen_at < b.first_seen_at ? a : b;
  return a.id < b.id ? a : b;
}

const newId = (p) => `${p}_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;

// follow merged_into to the live person
export async function livePerson(db, id) {
  let cur = id;
  for (let i = 0; cur && i < 10; i++) {
    const p = await db.prepare('SELECT * FROM tt_people WHERE id = ?').bind(cur).first();
    if (!p) return null;
    if (!p.merged_into) return p;
    cur = p.merged_into;
  }
  return null;
}

// A visitor id may be a tt_visitors.id or an old id in tt_visitor_aliases (jm_vid, vv_vid, mf_vid ...).
export async function resolveVisitor(db, ws, vid) {
  if (!vid) return null;
  const v = await db.prepare('SELECT id, person_id, first_seen_at FROM tt_visitors WHERE id = ?').bind(vid).first();
  if (v) return v;
  const a = await db.prepare('SELECT visitor_id FROM tt_visitor_aliases WHERE ws = ? AND value = ? LIMIT 1').bind(ws, vid).first();
  if (!a) return null;
  return db.prepare('SELECT id, person_id, first_seen_at FROM tt_visitors WHERE id = ?').bind(a.visitor_id).first();
}

// 6.5 merge: plain UPDATEs in one batch. Returns the winner id.
export async function mergePeople(db, aId, bId, { kind = 'manual', value = '', at = Date.now() } = {}) {
  const a = await livePerson(db, aId);
  const b = await livePerson(db, bId);
  if (!a || !b || a.id === b.id) return a?.id || b?.id || null;
  const win = pickWinner(a, b);
  const lose = win.id === a.id ? b : a;
  const fill = ['lead_at', 'name', 'first_name', 'last_name', 'email', 'phone', 'ig', 'company', 'stage', 'stage_set_by', 'first_purchase_at', 'buyer_type', 'buyer_type_by', 'buyer_type_at'];
  const sets = [];
  const vals = [];
  for (const f of fill) if (win[f] == null && lose[f] != null) { sets.push(`${f} = ?`); vals.push(lose[f]); }
  // lead_at / first_purchase_at: earliest of both
  for (const f of ['lead_at', 'first_purchase_at']) {
    if (win[f] != null && lose[f] != null && lose[f] < win[f]) { sets.push(`${f} = ?`); vals.push(lose[f]); }
  }
  const stmts = [];
  if (sets.length) stmts.push(db.prepare(`UPDATE tt_people SET ${sets.join(', ')}, updated_at = ? WHERE id = ?`).bind(...vals, at, win.id));
  stmts.push(db.prepare('UPDATE tt_people SET merged_into = ?, updated_at = ? WHERE id = ?').bind(win.id, at, lose.id));
  const head = stmts.length;
  stmts.push(db.prepare('UPDATE tt_identities SET person_id = ? WHERE person_id = ?').bind(win.id, lose.id));
  const repoint = ['tt_visitors', 'tt_sessions', 'tt_events', 'tt_payments', 'tt_calls', 'tt_credits'];
  for (const t of repoint) if (await hasTable(db, t)) stmts.push(db.prepare(`UPDATE ${t} SET person_id = ? WHERE person_id = ?`).bind(win.id, lose.id));
  // tags (tt_person_tags) belong to the tags part: it copies them with INSERT OR IGNORE on merge (6.5).
  const res = await db.batch(stmts);
  const moved = res.slice(head).reduce((n, r) => n + (r.meta?.changes || 0), 0);
  await db.prepare('INSERT INTO tt_person_merges (id, ws, winner_id, loser_id, matched_kind, matched_value, repointed_rows, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(newId('pm'), win.ws || HOME_WS, win.id, lose.id, kind, String(value), moved, at).run();
  return win.id;
}

// 6.4 identify(visitor_id?, identifiers[], source, at). Returns { person_id, created, merged: [loser ids] }.
// opts: { ws, visitorId, identifiers, source, at, createdVia, name, firstName, lastName }
export async function identify(db, opts) {
  const ws = opts.ws || HOME_WS;
  const at = Number(opts.at ?? Date.now());
  const source = opts.source || 'form';
  const ids = normaliseIdentifiers(opts.identifiers);
  const visitor = await resolveVisitor(db, ws, opts.visitorId);
  if (!ids.length && !visitor) return { person_id: null, created: false, merged: [] };

  // 1. look up each identifier (live person)
  const found = new Map();
  for (const k of ids) {
    const r = await db.prepare('SELECT person_id FROM tt_identities WHERE ws = ? AND kind = ? AND value = ?').bind(ws, k.kind, k.value).first();
    if (r) { const p = await livePerson(db, r.person_id); if (p) found.set(p.id, { p, k }); }
  }
  if (visitor?.person_id) { const p = await livePerson(db, visitor.person_id); if (p) found.set(p.id, { p, k: { kind: 'visitor', value: visitor.id } }); }

  let personId;
  let created = false;
  const merged = [];
  if (!found.size) {
    // 2. create
    let first = at;
    if (visitor) {
      const r = await db.prepare(`SELECT MIN(first_seen_at) AS f FROM tt_visitors WHERE id = ? OR id IN (SELECT visitor_id FROM tt_visitor_aliases WHERE visitor_id = ?)`).bind(visitor.id, visitor.id).first();
      if (r?.f != null && r.f < first) first = r.f;
    }
    const via = CREATED_VIA.includes(opts.createdVia) ? opts.createdVia : 'form';
    const pick = (kind) => ids.find((k) => k.kind === kind)?.value ?? null;
    personId = newId('p');
    await db.prepare(`INSERT INTO tt_people (id, ws, first_seen_at, lead_at, created_via, name, first_name, last_name, email, phone, ig, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(personId, ws, first, at, via, opts.name ?? null, opts.firstName ?? null, opts.lastName ?? null, pick('email'), pick('phone'), pick('ig'), at).run();
    created = true;
  } else {
    // 3./4. one person, or merge all into the oldest
    const people = [...found.values()];
    let winner = people[0].p;
    for (const { p } of people.slice(1)) winner = pickWinner(winner, p);
    personId = winner.id;
    for (const { p, k } of people) {
      if (p.id === winner.id) continue;
      personId = await mergePeople(db, personId, p.id, { kind: k.kind, value: k.value, at });
      merged.push(p.id);
    }
  }

  // add missing identities (race-safe: INSERT OR IGNORE then re-read is done by the caller's next lookup)
  const stmts = ids.map((k) => db.prepare('INSERT OR IGNORE INTO tt_identities (ws, kind, value, person_id, source, first_seen_at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(ws, k.kind, k.value, personId, source, at));
  // fill empty display fields
  stmts.push(db.prepare(`UPDATE tt_people SET
      email = COALESCE(email, ?), phone = COALESCE(phone, ?), ig = COALESCE(ig, ?), name = COALESCE(name, ?),
      first_name = COALESCE(first_name, ?), last_name = COALESCE(last_name, ?), lead_at = COALESCE(lead_at, ?), updated_at = ? WHERE id = ?`)
    .bind(ids.find((k) => k.kind === 'email')?.value ?? null, ids.find((k) => k.kind === 'phone')?.value ?? null, ids.find((k) => k.kind === 'ig')?.value ?? null,
      opts.name ?? null, opts.firstName ?? null, opts.lastName ?? null, at, at, personId));
  // 5. link the visitor (and visitors it aliases) and its earlier sessions
  if (visitor) {
    stmts.push(db.prepare('UPDATE tt_visitors SET person_id = ? WHERE id = ?').bind(personId, visitor.id));
    stmts.push(db.prepare('UPDATE tt_sessions SET person_id = ? WHERE visitor_id = ? AND person_id IS NULL').bind(personId, visitor.id));
  }
  await writeBatches(db, stmts);
  return { person_id: personId, created, merged };
}

// 6.2 hub forms that take an email next to the visitor cookie (the jonmac.ai /free lander and Skool capture pages ->
// skool_leads, the MacFrames application -> b2b_leads): identify(visitor, email) for each visitor cookie on the request,
// so the person's earlier link clicks and sessions become their touches. tt_vid / jm_vid are .jonmac.ai visitors;
// mf_vid is the macframes.io visitor, which ING-INT-MF stores as tt_visitors 'mf_<id>'. A visitor seen only in clicks
// gets its tt_visitors row here. Never throws, never logs the email.
const FORM_VIDS = [['tt_vid', 'jonmac.ai', ''], ['jm_vid', 'jonmac.ai', ''], ['mf_vid', 'macframes.io', 'mf_']];
const VID_RE = /^[A-Za-z0-9_-]{16,64}$/;
export async function identifyForm(db, request, email, { at = Date.now(), source = 'form' } = {}) {
  try {
    if (!db || !normEmail(email)) return;
    const cookie = request.headers.get('Cookie') || '';
    const vids = [];
    for (const [name, domain, prefix] of FORM_VIDS) {
      const m = new RegExp(`(?:^|;\\s*)${name}=([^;]*)`).exec(cookie);
      if (m && VID_RE.test(m[1]) && !vids.some((v) => v.id === prefix + m[1])) vids.push({ id: prefix + m[1], domain });
    }
    for (const v of vids) {
      if (await resolveVisitor(db, HOME_WS, v.id)) continue;
      const seen = await db.prepare('SELECT MIN(at) AS f FROM tt_clicks WHERE visitor_id = ?').bind(v.id).first();
      const first = Math.min(seen?.f ?? at, at);
      await db.prepare("INSERT OR IGNORE INTO tt_visitors (id, ws, reg_domain, first_seen_at, last_seen_at, origin) VALUES (?, ?, ?, ?, ?, 'form')")
        .bind(v.id, HOME_WS, v.domain, first, at).run();
    }
    if (!vids.length) vids.push({ id: null });
    for (const v of vids) await identify(db, { visitorId: v.id, identifiers: { email }, source, at, createdVia: 'form' });
  } catch (err) {
    const msg = String(err?.message || err);
    if (!/no such table/i.test(msg)) console.error('tt identify form', msg.slice(0, 160));
  }
}

// Join a payment to its buyer (email / phone / visitor) and set tt_payments.person_id. Used by the pay part (ING-PAY-*).
export async function linkPayment(db, paymentId, { email = null, phone = null, ig = null, visitorId = null, external = null, name = null, source = 'commas' } = {}) {
  const pay = await db.prepare('SELECT id, ws, at FROM tt_payments WHERE id = ?').bind(paymentId).first();
  if (!pay) return { person_id: null, error: 'no payment' };
  const r = await identify(db, {
    ws: pay.ws, visitorId, identifiers: { email, phone, ig, external: external || {} }, source, at: pay.at, createdVia: 'payment', name,
  });
  if (r.person_id) {
    await db.prepare('UPDATE tt_payments SET person_id = ? WHERE id = ?').bind(r.person_id, pay.id).run();
    await db.prepare('UPDATE tt_people SET first_purchase_at = MIN(COALESCE(first_purchase_at, ?), ?) WHERE id = ?').bind(pay.at, pay.at, r.person_id).run();
  }
  return r;
}
