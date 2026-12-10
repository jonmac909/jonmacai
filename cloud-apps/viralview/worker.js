// viralview.jonmac.ai: the gate in front of the redesigned MacFrames UI preview that runs on GPU1 (README.md).
// Copied from cloud-apps/macframes, without the password page: the only way in is a dashboard ticket.
//
//   1. The dashboard's ViralView page (jonmac.ai/dash/#viralview) gets a 60-second ticket from the dashboard Worker
//      and sends the whole tab to /__enter?t=<ticket> here.
//   2. This Worker asks the dashboard Worker whether the ticket is real (service binding DASH), then sets its own
//      12-hour cookie, signed with GATE_SECRET.
//   3. Every other request needs that cookie. It goes to the app over a private tunnel (binding VIRALVIEW, a Workers
//      VPC service, 127.0.0.1:5210) with the header X-MacFrames-Gate, which the app checks. The preview is a MacFrames
//      server, so it gets the same Host and gate header as MacFrames. The PC has no public address.
const ORIGIN = "https://viralview.jonmac.ai";
const APP = "http://macframes.internal"; // the Host a MacFrames server expects from its gate
const DASH_ORIGIN = "https://jonmac.ai";
const DASH_PAGE = `${DASH_ORIGIN}/dash/#viralview`;
const COOKIE = "__Host-viralview";
const BACK = "__Host-viralview-back"; // where a signed-out page navigation was going, for /__enter to return to
const GATE_HEADER = "X-MacFrames-Gate";
const SESSION_S = 12 * 3600;
const FRAME_RULE = "frame-ancestors 'self'";

const enc = new TextEncoder();

function sameText(a, b) {
  const aa = enc.encode(String(a));
  const bb = enc.encode(String(b));
  let diff = aa.length ^ bb.length;
  for (let i = 0; i < Math.max(aa.length, bb.length); i++) diff |= (aa[i] || 0) ^ (bb[i] || 0);
  return diff === 0;
}

async function sign(env, text) {
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(env.GATE_SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(`viralview-gate.${text}`));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const cookieOf = (request, name) =>
  (request.headers.get("Cookie") || "").match(new RegExp(`(?:^|;\\s*)${name}=([^;]*)`))?.[1] || "";

// The cookie's expiry (seconds) when it is real and not expired, else 0.
async function passExp(request, env) {
  const m = /^(\d{1,12})\.([0-9a-f]{64})$/.exec(cookieOf(request, COOKIE));
  if (!m || !sameText(m[2], await sign(env, m[1]))) return 0;
  return Date.now() < Number(m[1]) * 1000 ? Number(m[1]) : 0;
}

async function passCookie(env) {
  const exp = Math.floor(Date.now() / 1000) + SESSION_S;
  // Lax, not Strict (as macframes): iOS Safari withholds a Strict cookie from the script and style requests of a page
  // opened from another app or site. Writes and sockets still need this host's Origin (fromOwnPage).
  return `${COOKIE}=${exp}.${await sign(env, exp)}; Path=/; Max-Age=${SESSION_S}; HttpOnly; Secure; SameSite=Lax`;
}

// Sliding session: an open tab in use never hits the 12-hour wall.
function withCookie(res, cookie) {
  if (!cookie || res.status === 101) return res;
  const out = new Response(res.body, res);
  out.headers.append("Set-Cookie", cookie);
  return out;
}

const plain = (status, text) =>
  new Response(text, { status, headers: { "Cache-Control": "no-store" } });

function page(status, title, body, frame = FRAME_RULE) {
  const nonce = crypto.randomUUID();
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow"><title>${title}</title>
<style nonce="${nonce}">body{margin:0;min-height:100vh;display:grid;place-items:center;background:#eef0f3;color:#101216;font:15px/1.5 system-ui,sans-serif}
main{box-sizing:border-box;width:calc(100% - 32px);max-width:440px;padding:28px;border:1px solid #e1e4ea;border-radius:22px;background:#fff}h1{margin:0 0 8px;font-size:20px;font-weight:600}
p{margin:0 0 14px;color:#474c56}a{display:inline-block;padding:8px 16px;border-radius:999px;background:#2563eb;color:#fff;font-weight:600;text-decoration:none}
@media(prefers-color-scheme:dark){body{background:#101216;color:#f2f4f7}main{border-color:#30353f;background:#1a1d23}p{color:#b6bcc8}}</style>
</head><body><main><h1>${title}</h1>${body}</main></body></html>`;
  return new Response(html, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Content-Security-Policy": `default-src 'none'; style-src 'nonce-${nonce}'; form-action 'none'; base-uri 'none'; ${frame}`,
      "X-Robots-Tag": "noindex, nofollow",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
    },
  });
}

const wantsPage = (request) =>
  request.method === "GET" && (request.headers.get("Accept") || "").includes("text/html");

// Signed out: a page gets a 401 page with a link to the dashboard, which comes back here; an API call gets JSON the
// app can act on. Never a redirect: the dashboard page comes straight back here, so a redirect could loop.
function signedOut(request, url) {
  const path = url.pathname.replace(/%([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
  if (!wantsPage(request) || /^[/\\]+api([/\\;]|$)/i.test(path)) {
    return Response.json(
      { code: "signin_expired", signin: DASH_PAGE },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
  }
  const back = encodeURIComponent(`${url.pathname}${url.search}`);
  return withCookie(
    page(
      401,
      "ViralView preview",
      `<p>Open the ViralView preview from your dashboard.</p><a href="${DASH_PAGE}" target="_top">Go to the dashboard</a>`,
      "frame-ancestors 'none'",
    ),
    `${BACK}=${back}; Path=/; Max-Age=600; HttpOnly; Secure; SameSite=Lax`,
  );
}

function offline(request) {
  if (!wantsPage(request)) return plain(502, "The app is not reachable");
  return page(
    502,
    "The ViralView preview is not reachable",
    '<p>The preview runs on GPU1. That PC is off or asleep, or the preview server or its tunnel is not running there.</p><a href="">Try again</a>',
  );
}

// Whether the dashboard Worker vouches for this ticket.
async function ticketOk(env, ticket) {
  if (!/^\d{1,12}\.[0-9a-f]{64}$/.test(ticket)) return false;
  try {
    const res = await env.DASH.fetch(`${DASH_ORIGIN}/dashboard/api/viralview/check?t=${ticket}`);
    return res.ok && (await res.json()).ok === true;
  } catch {
    return false;
  }
}

// Where to return after sign-in: the saved path on this host, else "/".
function backUrl(saved) {
  try {
    const to = new URL(decodeURIComponent(saved), ORIGIN);
    if (to.origin === ORIGIN && to.pathname !== "/__enter") return to.href;
  } catch {
    /* not an address */
  }
  return `${ORIGIN}/`;
}

// /__enter?t=<ticket>: trade a dashboard ticket for this host's own cookie.
async function enter(request, env, url) {
  if (request.method !== "GET") return plain(405, "Method not allowed");
  if (!(await ticketOk(env, url.searchParams.get("t") || ""))) {
    // A link, never a redirect: the dashboard page comes straight back here, so a redirect could loop for ever.
    return page(
      401,
      "Open the ViralView preview from the dashboard",
      `<p>This link did not work or has expired. Open it from your dashboard again.</p><a href="${DASH_PAGE}" target="_top">Go to the dashboard</a>`,
    );
  }
  const saved = cookieOf(request, BACK);
  const headers = new Headers({
    Location: backUrl(saved),
    "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer",
  });
  headers.append("Set-Cookie", await passCookie(env));
  if (saved)
    headers.append("Set-Cookie", `${BACK}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`);
  return new Response(null, { status: 302, headers });
}

// A write or a socket must come from this host's own pages: another site (or another jonmac.ai app) cannot drive it.
function fromOwnPage(request) {
  const socket = (request.headers.get("Upgrade") || "").toLowerCase() === "websocket";
  if (!socket && ["GET", "HEAD"].includes(request.method)) return true;
  return request.headers.get("Origin") === ORIGIN;
}

// What the app is sent: its own mf_* cookies only (jonmac.ai sets a tracking cookie for every subdomain), no visitor
// or proxy headers, no Origin (this Worker checked it), and the real gate key in place of anything the visitor sent.
const DROP =
  /^(cf-.*|x-forwarded-.*|sec-fetch-.*|forwarded|x-real-ip|true-client-ip|cdn-loop|origin|host|referer|cookie|x-macframes-gate)$/i;
function appHeaders(request, env) {
  const headers = new Headers(request.headers);
  for (const name of [...headers.keys()]) if (DROP.test(name)) headers.delete(name);
  const own = (request.headers.get("Cookie") || "")
    .split(/;\s*/)
    .filter((c) => /^mf_[\w-]*=/.test(c));
  if (own.length) headers.set("Cookie", own.join("; "));
  headers.set(GATE_HEADER, env.MACFRAMES_GATE_KEY);
  return headers;
}

async function pass(request, env, url) {
  const init = { method: request.method, headers: appHeaders(request, env), redirect: "manual" };
  if (request.body) Object.assign(init, { body: request.body, duplex: "half" });
  let res;
  try {
    res = await env.VIRALVIEW.fetch(new Request(`${APP}${url.pathname}${url.search}`, init));
  } catch {
    return offline(request);
  }
  // An open socket goes straight back; its headers cannot be cleaned, so one that sets a cookie is refused.
  if (res.status === 101)
    return res.headers.has("Set-Cookie") ? plain(502, "The app sent a bad answer") : res;
  const out = new Response(res.body, res); // streamed: live updates and video ranges go through as they are
  const to = res.headers.get("Location");
  if (to !== null) {
    let next = null;
    try {
      next = new URL(to, `${APP}${url.pathname}${url.search}`);
    } catch {
      /* not an address */
    }
    if (!next || ![APP, ORIGIN].includes(next.origin))
      return plain(502, "The app sent a redirect to another site");
    out.headers.set("Location", `${ORIGIN}${next.pathname}${next.search}${next.hash}`);
  }
  // The app may set its own mf_* cookies for this host, never this gate's cookie or one for all of jonmac.ai.
  out.headers.delete("Set-Cookie");
  for (const c of res.headers.getSetCookie())
    if (/^mf_[\w-]*=/.test(c) && !/;\s*domain\s*=/i.test(c)) out.headers.append("Set-Cookie", c);
  out.headers.delete(GATE_HEADER);
  out.headers.append("Content-Security-Policy", FRAME_RULE);
  out.headers.set("X-Robots-Tag", "noindex, nofollow");
  return out;
}

// Build files are named <name>-<8 character hash>.js or .css and never change, so after the gate passed they come
// from Cloudflare's cache (keyed on this host, apart from macframes'). Kept only when the app says immutable.
const HASHED = /^\/assets\/[\w-]+-[a-z0-9]{8}\.(js|css)$/;

async function passHashed(request, env, url, cache) {
  const key = new Request(`${ORIGIN}${url.pathname}`);
  const hit = await cache.match(key).catch(() => null);
  if (hit) return hit;
  const res = await pass(request, env, url);
  const safe =
    res.status === 200 &&
    !res.headers.has("Set-Cookie") &&
    /\bimmutable\b/.test(res.headers.get("Cache-Control") || "");
  if (safe) await cache.put(key, res.clone()).catch(() => {});
  return res;
}

export default {
  async fetch(request, env) {
    // Fail closed: with any part missing nobody gets in and nothing reaches the app.
    if (![env.GATE_SECRET, env.DASH, env.MACFRAMES_GATE_KEY, env.VIRALVIEW].every(Boolean))
      return plain(503, "The gate is not set up");
    const url = new URL(request.url);
    if (url.pathname === "/__enter") return enter(request, env, url);
    const exp = await passExp(request, env);
    if (!exp) return signedOut(request, url);
    if (!fromOwnPage(request)) return plain(403, "Forbidden");
    const renew = exp * 1000 - Date.now() < (SESSION_S * 1000) / 2 ? await passCookie(env) : "";
    const cache = globalThis.caches?.default;
    const hashed = request.method === "GET" && cache && HASHED.test(url.pathname);
    return withCookie(
      await (hashed ? passHashed(request, env, url, cache) : pass(request, env, url)),
      renew,
    );
  },
};
