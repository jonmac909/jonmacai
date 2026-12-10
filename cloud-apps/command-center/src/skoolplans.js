// Skool stop-gap (card t_3e346234dc2f4791, 2026-12-10): www.skool.com/jonmac/about answers CloudFront 403 "Request blocked"
// to everyone, so every jonmac.ai redirect that ends there (Skool slugs, /s/, /skool, one-word links, /go codes whose D1
// target is /about) goes to the public /jonmac/plans page instead, with the same query string. Applied once, at redirect
// time, in src/worker.js fetch; D1 rows, click logging and every page body are untouched.
// revert to /about when Skool fixes the 403 (drop the toSkoolPlans call in src/worker.js fetch, then this file).
export const SKOOL_PLANS = 'https://www.skool.com/jonmac/plans';
const ABOUT_RE = /^https?:\/\/(www\.)?skool\.com\/jonmac\/about\/?$/i;

// The /plans URL for a Location that points at skool.com/jonmac/about (with or without www, trailing slash, query), else null.
export function plansTarget(location) {
  let u;
  try { u = new URL(location); } catch { return null; }
  return ABOUT_RE.test(`${u.protocol}//${u.host}${u.pathname}`) ? `${SKOOL_PLANS}${u.search}${u.hash}` : null;
}

// A 3xx whose Location is the about page gets the /plans Location, same status and every other header; anything else unchanged.
export function toSkoolPlans(res) {
  if (!(res instanceof Response) || res.status < 300 || res.status > 399) return res;
  const to = plansTarget(res.headers.get('Location') || '');
  if (!to) return res;
  const out = new Response(res.body, res); // a copy: Response.redirect() and fetched responses have immutable headers
  out.headers.set('Location', to);
  return out;
}
