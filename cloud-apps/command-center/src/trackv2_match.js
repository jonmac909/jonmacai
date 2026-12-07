// How each sale on a platform was tied to a piece, and which of the platform's sales no piece claims (Jon, 11-30: the
// YouTube tile showed more sales than its videos added up to). Read time only: tr_sales rows are never changed.
// Inputs come from src/trackv2_api.js (salesExplained): tr_sales rows a click matched (matched_piece) and the loose sales
// (looseSales: Skool "Joined from" plus /track's 24 h last-click estimate, whose click can be anyone's).
import { PLATFORM_LABEL } from './trackv2.js';

// One method per way a sale lands on a piece. Confidence, in plain words:
// high = the buyer's own click on this piece's tracked link; medium = two signals agree but the click may be someone
// else's; low = one weak signal only.
export const METHODS = {
  visitor: { confidence: 'high', how: "Buyer clicked this piece's tracked link (same browser) in the 30 days before" },
  email: { confidence: 'high', how: "A visitor with the buyer's email clicked this piece's tracked link in the 30 days before" },
  ig: { confidence: 'high', how: "A visitor with the buyer's IG handle clicked this piece's tracked link in the 30 days before" },
  stored: { confidence: 'medium', how: "Matched to this piece's tracked link; the click's details are no longer on file" },
  yt_most_city: { confidence: 'medium', estimated: true, how: "Estimated: Skool says joined from YouTube, and this piece's short link had the most YouTube clicks from the buyer's city (Skool location) in the 24 h before" },
  yt_most_country: { confidence: 'medium', estimated: true, how: "Estimated: Skool says joined from YouTube, and this piece's short link had the most YouTube clicks from the buyer's country (Skool location) in the 24 h before" },
  yt_most: { confidence: 'medium', estimated: true, how: "Estimated: Skool says joined from YouTube, and this piece's short link had the most YouTube clicks (by anyone) in the 24 h before" },
  joined_geo_city: { confidence: 'medium', how: "Skool says joined from {platform}, and this piece's short link was the last one clicked from the buyer's city (Skool location) in the 24 h before" },
  joined_geo_country: { confidence: 'medium', how: "Skool says joined from {platform}, and this piece's short link was the last one clicked from the buyer's country (Skool location) in the 24 h before" },
  joined_click: { confidence: 'medium', how: "Skool says joined from {platform}, and this piece's short link was the last one clicked (by anyone) in the 24 h before" },
  click: { confidence: 'low', how: "Skool names no platform; this piece's short link was the last one clicked (by anyone) in the 24 h before" },
};
export const CONFIDENCE = { high: "The buyer's own click", medium: 'Two signals agree, but the click may be someone else', low: 'One weak signal only' };

const PRODUCT = { join: 'Skool membership', renewal: 'Skool renewal', upsell: 'Clone upsell', cancel: 'Cancel' };
const low = (s) => String(s || '').trim().toLowerCase().replace(/^@/, '');
const r2 = (n) => Math.round(n * 100) / 100;
const label = (code) => PLATFORM_LABEL[code] || code;
const countryName = (cc) => { try { return new Intl.DisplayNames(['en'], { type: 'region' }).of(cc); } catch { return cc; } };

// Which key matchSale used, from the stored click: its visitor id, else the email or IG handle tr_visitors ties to it.
export function matchedBy(s) {
  if (s.click_vid && s.visitor_id && s.click_vid === s.visitor_id) return 'visitor';
  if (s.click_email && low(s.click_email) === low(s.email) && low(s.email)) return 'email';
  if (s.click_ig && low(s.click_ig) === low(s.ig_handle) && low(s.ig_handle)) return 'ig';
  return 'stored';
}

// The one rule for a sale no stored click claims (a looseSales row): the piece that owns the link of its 24 h last click,
// on the platform the sale counts on (own = linkOwners of that platform). Cancels never take a 24 h click guess. Used by the platform view, recent sales and Home.
export const loosePiece = (x, own) => (x.kind === 'cancel' || !x.slug ? null : own.get(x.slug) ?? null);
export const looseMethod = (x) => (x.by === 'email' ? 'email' : x.by === 'click' ? 'click' : x.click?.rule === 'yt_most' ? (x.click.geo ? `yt_most_${x.click.geo}` : 'yt_most') : x.click?.geo ? `joined_geo_${x.click.geo}` : 'joined_click');
export const howText = (method, code) => METHODS[method].how.replace('{platform}', label(code));

const row = (x, method, code, extra = {}) => ({
  at: x.at, amount: x.kind === 'cancel' ? 0 : r2(Number(x.amount ?? x.amt) || 0), kind: x.kind, product: PRODUCT[x.kind] || x.kind,
  method, confidence: METHODS[method].confidence, how: howText(method, code), ...(METHODS[method].estimated ? { estimated: true } : {}), ...extra,
});

// Why a sale counted on the platform tile reached no piece.
function reason(x, code, own) {
  if (x.by === 'email') return x.slug ? `Buyer's email matched jonmac.ai/${x.slug}, which is not tied to any piece.` : "Buyer's email matched a link not tied to any piece.";
  const said = x.by === 'click' ? 'Skool names no platform' : `Skool says joined from ${label(code)}`;
  const c = x.click;
  const where = x.cc ? ` from ${countryName(x.cc)}` : ''; // geo estimate: only clicks from the buyer's country count
  if (!c) return `${said}. No short link was clicked${where} in the 24 h before.`;
  if (c.code !== code) return `${said}. The last short link clicked${where} in the 24 h before was ${c.code ? `a ${label(c.code)}` : 'a non-platform'} link (jonmac.ai/${c.slug}).`;
  if (!own.has(c.slug)) return `${said}. The last short link clicked in the 24 h before (jonmac.ai/${c.slug}) is not tied to any piece.`;
  return `${said}. Not tied to a piece.`;
}

// code: the platform; pieceIds: all its pieces; own: slug -> piece id (linkOwners); matched: tr_sales rows with matched_piece
// on this platform (+ click_vid, click_email, click_ig); loose: looseSales rows. Returns per-piece sale rows, the unmatched
// list and the check that the tile = pieces + unmatched (sales = joins, as the tiles count them).
export function explainSales({ code, pieceIds, own, matched = [], loose = [] }) {
  const ids = new Set(pieceIds);
  const byPiece = new Map();
  const put = (id, r) => { if (!byPiece.has(id)) byPiece.set(id, []); byPiece.get(id).push(r); };
  for (const s of matched) if (ids.has(s.matched_piece) && s.kind !== 'cancel') put(s.matched_piece, row(s, matchedBy(s), code));
  const unmatched = [];
  for (const x of loose) {
    if (x.code !== code || x.kind === 'cancel') continue; // a cancel is not a sale: it has no row to explain
    const id = loosePiece(x, own);
    if (id != null && ids.has(id)) put(id, row(x, looseMethod(x), code, { link: x.slug }));
    else unmatched.push({ at: x.at, amount: x.kind === 'cancel' ? 0 : r2(x.amt || 0), kind: x.kind, product: PRODUCT[x.kind] || x.kind, reason: reason(x, code, own) });
  }
  for (const list of byPiece.values()) list.sort((a, b) => (a.at < b.at ? 1 : -1));
  unmatched.sort((a, b) => (a.at < b.at ? 1 : -1));
  const sum = (list) => ({ sales: list.filter((r) => r.kind === 'join').length, revenue: r2(list.reduce((t, r) => t + r.amount, 0)) });
  const onPieces = [...byPiece.values()].flat();
  const pieces = sum(onPieces), off = sum(unmatched);
  return { byPiece, unmatched, totals: { tile: { sales: pieces.sales + off.sales, revenue: r2(pieces.revenue + off.revenue) }, pieces, unmatched: off } };
}
