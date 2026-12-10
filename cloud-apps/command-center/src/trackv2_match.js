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
  answer: { confidence: 'high', how: "The buyer named this video in Skool's join answer (which video sent you here)" },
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
// A piece the buyer named in Skool's join answer (x.answer_piece, src/trackv2_api.js applyAnswerMatches) comes first.
export const loosePiece = (x, own) => (x.kind === 'cancel' ? null : x.answer_piece ?? (!x.slug ? null : own.get(x.slug) ?? null));
export const looseMethod = (x) => (x.by === 'answer' ? 'answer' : x.by === 'email' ? 'email' :x.by === 'click' ? 'click' : x.click?.rule === 'yt_most' ? (x.click.geo ? `yt_most_${x.click.geo}` : 'yt_most') : x.click?.geo ? `joined_geo_${x.click.geo}` : 'joined_click');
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

// ---- Skool join answer -> video (t_9b49ff6678c14243) ----
// Skool Q3 "Which video or topic brought you here? (e.g. Gemini Neon, OpenBot, or link word)". matchAnswer (src/skool.js)
// tries the sure signs first (a jonmac.ai/<slug> link, a video id, the whole answer being a link word or one video's full
// title), then this score: case, punctuation and plurals normalized, a letter or two of misspelling forgiven, each answer
// word weighted by how rare it is across the video titles. Only one clear winner counts; vague answers and ties stay unmatched.
const ANSWER_STOP = new Set(('a an the one ones that this these it its i im ive my me we us you your yours from on in of for to and or but about with by at '
  + 'is was were be been are via saw seen see watch watched watching video videos vid vids clip clips channel youtube yt tube link links word '
  + 'short shorts reel reels jonmac jon mac ai com www http https net org think guess maybe probably not sure dont know just some any '
  + 'friend friends recommended recommendation found came here there through algorithm feed online internet search searched lol thing stuff').split(' '));
const SURE_MIN = 0.5; // the answer's weight a video must cover
const SCORE_MIN = 0.75; // coverage plus the link-word bonus
const GAP = 0.2; // ahead of the next different video by at least this much
const WORD_BONUS = 0.3; // the answer names the video's link word
const VIDEO_ID = /(?:youtube\.com\/(?:watch\?v=|shorts\/|live\/)|youtu\.be\/)([\w-]{11})/i;

// One video, however many links name it: its YouTube id, else its title (a word's /track title ends in " - YouTube").
// A link with no URL takes the id of a link with the same title that has one.
const titleKey = (l) => answerNorm(l.title).replace(/ youtube$/, '');
export function videoKeys(links) {
  const idOfTitle = new Map();
  for (const l of links) { const id = VIDEO_ID.exec(l.youtube_url || '')?.[1]; if (id && titleKey(l)) idOfTitle.set(titleKey(l), id); }
  return (l) => VIDEO_ID.exec(l.youtube_url || '')?.[1] || idOfTitle.get(titleKey(l)) || titleKey(l) || l.slug;
}
export const answerNorm = (s) => String(s || '').toLowerCase().replace(/['’`]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const singular = (t) => (t.length > 4 && t.endsWith('ies') ? `${t.slice(0, -3)}y` : t.length > 3 && t.endsWith('s') && !t.endsWith('ss') ? t.slice(0, -1) : t);
export const answerTokens = (s) => [...new Set(answerNorm(s).split(' ').filter((t) => t.length >= 2 && !ANSWER_STOP.has(t)).map(singular).filter((t) => !ANSWER_STOP.has(t)))];

// Optimal string alignment distance, stopped early past max.
function closeTo(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return false;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    let low = Infinity;
    for (let j = 1; j <= b.length; j++) {
      const c = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + c);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      low = Math.min(low, d[i][j]);
    }
    if (low > max) return false;
  }
  return d[a.length][b.length] <= max;
}
// Same word: equal after plurals, or a misspelling (1 letter from 5 letters on, 2 from 8 on, same first letter).
export function sameToken(a, b) {
  if (a === b) return true;
  const n = Math.min(a.length, b.length);
  if (n < 5 || a[0] !== b[0]) return false;
  return closeTo(a, b, n >= 8 ? 2 : 1);
}

// links: /track rows { slug, title, youtube_url, platform? }. Candidates: video links (skool_links rows and the YouTube link
// of each one-word video), never the social bio links or a word's X/LinkedIn/... variants. Returns the slug or null.
export function fuzzyAnswer(answer, links, { isSocial = () => false } = {}) {
  const A = answerTokens(answer);
  if (!A.length) return null;
  const videos = links.filter((l) => l?.slug && !isSocial(l.slug) && (!l.platform || l.platform === 'youtube'));
  const videoKey = videoKeys(videos);
  const cands = videos.map((l) => {
    const word = /^[a-z][a-z0-9]*$/.test(l.slug) ? singular(l.slug) : null;
    const toks = new Set(answerTokens(l.title));
    if (word) toks.add(word);
    return { slug: l.slug, word, toks, key: videoKey(l) };
  });
  if (!cands.length) return null;
  const keys = new Map(); // video key -> its tokens, so one video listed twice counts once in the rarity weights
  for (const c of cands) keys.set(c.key, new Set([...(keys.get(c.key) || []), ...c.toks]));
  const N = keys.size;
  const df = (t) => { let n = 0; for (const s of keys.values()) if ([...s].some((x) => sameToken(t, x))) n++; return n; };
  const w = new Map(A.map((t) => [t, Math.log(1 + N / (1 + df(t)))]));
  const total = A.reduce((s, t) => s + w.get(t), 0);
  const scored = cands.map((c) => {
    const found = A.filter((t) => [...c.toks].some((x) => sameToken(t, x)));
    const cov = found.reduce((s, t) => s + w.get(t), 0) / total;
    const hit = !!c.word && A.some((t) => sameToken(t, c.word));
    return { ...c, cov, hit, found: found.length, score: cov + (hit ? WORD_BONUS : 0) };
  }).sort((a, b) => b.score - a.score);
  // A short answer that names exactly one video's link word is that video: a one-word answer may be plural or misspelt
  // ("obsidain"); in a sentence ("the openbot one", "minimax is cheap") only the exact word of 6+ letters counts, so
  // "build an AI avatar" is not jonmac.ai/builds.
  const raw = new Set(answerNorm(answer).split(' '));
  const names = (c) => (A.length === 1 ? c.hit : c.slug.length >= 6 && raw.has(c.slug));
  const named = [...new Set(scored.filter(names).map((c) => c.key))];
  if (A.length <= 3 && named.length === 1) return scored.find(names).slug;
  const best = scored[0];
  const next = scored.find((c) => c.key !== best.key);
  if (best.cov < SURE_MIN || best.score < SCORE_MIN) return null;
  if (!best.hit && best.found < 2) return null; // one title word alone ("never", "all") is not a video; its link word is
  if (next && best.score - next.score < GAP) return null;
  return best.slug;
}

// The join answer to the video question in a Skool member's survey (tr_skool_members.survey_json), or ''.
const VIDEO_Q = /(which|what)\s+(video|topic)|brought you|sent you|link word/i;
export function surveyVideoAnswer(surveyJson) {
  let d;
  try { d = typeof surveyJson === 'string' ? JSON.parse(surveyJson) : surveyJson; } catch { return ''; }
  const list = Array.isArray(d) ? d : Array.isArray(d?.survey) ? d.survey : [];
  const hit = list.find((x) => x && typeof x === 'object' && VIDEO_Q.test(String(x.question ?? x.label ?? '')));
  return hit ? String(hit.answer ?? hit.value ?? '').trim().slice(0, 500) : '';
}
