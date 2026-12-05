// macframes.jonmac.ai: the gate in front of the MacFrames app that runs on GPU1 (README.md). Copied from cloud-apps/hyper.
//
//   1. The dashboard's MacFrames page (jonmac.ai/dash/#macframes) gets a 60-second ticket from the dashboard Worker
//      and sends the whole tab to /__enter?t=<ticket> here.
//   2. This Worker asks the dashboard Worker whether the ticket is real (service binding DASH), then sets its own
//      12-hour cookie, signed with GATE_SECRET.
//      Or, on any device: the password page here (/__login) sets the same cookie. The password is short, so one Durable
//      Object (binding TRIES) counts the tries for the whole world.
//   3. Every other request needs that cookie. It goes to the app over a private tunnel (binding MACFRAMES, a Workers
//      VPC service) with the header X-MacFrames-Gate, which the app checks. The PC has no public address.
const ORIGIN = "https://macframes.jonmac.ai";
const APP = "http://macframes.internal"; // the Host the app expects from this gate
const DASH_ORIGIN = "https://jonmac.ai";
const DASH_PAGE = `${DASH_ORIGIN}/dash/#macframes`;
const COOKIE = "__Host-macframes";
const BACK = "__Host-macframes-back"; // where a signed-out page navigation was going, for /__enter to return to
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

async function sign(env, text, kind = "gate") {
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(env.GATE_SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(`macframes-${kind}.${text}`));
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
  // Lax, not Strict: iOS Safari withholds a Strict cookie from the script and style requests of a page opened from
  // another app or site, so the page loads but its JS gets a 401 and stays white. Writes and sockets still need
  // this host's Origin (fromOwnPage), so Lax lets nothing new in.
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
label{display:block;margin:0 0 6px;font-weight:600}input,button{box-sizing:border-box;width:100%;min-height:48px;margin:0 0 14px;border-radius:12px;font:16px system-ui,sans-serif}
input{padding:0 14px;border:1px solid #868d9a;background:#fff;color:#101216}button{border:0;background:#2563eb;color:#fff;font-weight:600}
.bad{color:#b42318}.small{padding:8px 0;background:none;color:#2563eb;font-size:14px;font-weight:400;text-decoration:underline}
@media(prefers-color-scheme:dark){body{background:#101216;color:#f2f4f7}main{border-color:#30353f;background:#1a1d23}p{color:#b6bcc8}
input{background:#101216;color:#f2f4f7}.bad{color:#ff9b8f}.small{color:#8ab4ff}}</style>
</head><body><main><h1>${title}</h1>${body}</main></body></html>`;
  return new Response(html, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Content-Security-Policy": `default-src 'none'; style-src 'nonce-${nonce}'; form-action 'self'; base-uri 'none'; ${frame}`,
      "X-Robots-Tag": "noindex, nofollow",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "same-origin", // "no-referrer" would make the password form send "Origin: null"
    },
  });
}

const wantsPage = (request) =>
  request.method === "GET" && (request.headers.get("Accept") || "").includes("text/html");

const passwordPage = (status, message = "") =>
  page(
    status,
    "MacFrames",
    `${message && `<p class="bad" role="alert">${message}</p>`}<form method="post" action="/__login"><label for="password">Password</label>
<input id="password" name="password" type="password" autocomplete="current-password" required autofocus><button>Unlock</button></form>
<a class="small" href="${DASH_PAGE}">Open from the dashboard instead</a>`,
    "frame-ancestors 'none'",
  );

// Signed out: a page gets the password form, and its dashboard link comes back here; an API call gets JSON the app can
// act on.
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
    passwordPage(200),
    `${BACK}=${back}; Path=/; Max-Age=600; HttpOnly; Secure; SameSite=Lax`,
  );
}

function offline(request) {
  if (!wantsPage(request)) return plain(502, "The app is not reachable");
  return page(
    502,
    "MacFrames is not reachable",
    '<p>The app runs on GPU1. That PC is off or asleep, or the app or its tunnel is not running there.</p><a href="">Try again</a>',
  );
}

// Whether the dashboard Worker vouches for this ticket.
async function ticketOk(env, ticket) {
  if (!/^\d{1,12}\.[0-9a-f]{64}$/.test(ticket)) return false;
  try {
    const res = await env.DASH.fetch(`${DASH_ORIGIN}/dashboard/api/macframes/check?t=${ticket}`);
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
      "Open MacFrames from the dashboard",
      `<p>This link did not work or has expired. Open MacFrames from your dashboard again.</p><a href="${DASH_PAGE}" target="_top">Go to the dashboard</a>`,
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

const IP_TRIES = 5;
const IP_MS = 15 * 60_000;
const IP_DAY_TRIES = 15; // so one address cannot use up ALL_TRIES
const ALL_TRIES = 60;
const ALL_MS = 24 * 3600_000;

// The password tries of the last 24 hours, for everyone: one instance. Nothing awaits between the count and the insert, so
// parallel guesses cannot get past a limit. {ip} asks for a try: {id} or, when blocked, {wait} in ms. {ip, good: id}
// gives that try back and clears the address (its wrong tries still count towards the overall limit).
export class Tries {
  constructor(state) {
    this.sql = state.storage.sql;
    this.sql.exec(
      "CREATE TABLE IF NOT EXISTS tries (id INTEGER PRIMARY KEY AUTOINCREMENT, ip TEXT, at INTEGER NOT NULL)",
    );
  }
  async fetch(request) {
    const { ip, good } = await request.json();
    const now = Date.now();
    if (good) {
      this.sql.exec("DELETE FROM tries WHERE id = ?", good);
      this.sql.exec("UPDATE tries SET ip = NULL WHERE ip = ?", ip);
      return Response.json({});
    }
    this.sql.exec("DELETE FROM tries WHERE at <= ?", now - ALL_MS);
    const all = this.sql.exec("SELECT ip, at FROM tries ORDER BY at DESC").toArray();
    const day = all.filter((t) => t.ip === ip);
    const own = day.filter((t) => t.at > now - IP_MS);
    const wait = Math.max(
      own.length < IP_TRIES ? 0 : own[IP_TRIES - 1].at + IP_MS - now,
      day.length < IP_DAY_TRIES ? 0 : day[IP_DAY_TRIES - 1].at + ALL_MS - now,
      all.length < ALL_TRIES ? 0 : all[ALL_TRIES - 1].at + ALL_MS - now,
    );
    if (wait > 0) return Response.json({ wait });
    return Response.json(
      this.sql.exec("INSERT INTO tries (ip, at) VALUES (?, ?) RETURNING id", ip, now).toArray()[0],
    );
  }
}

// Who a try counts for: the IPv4 address, or the IPv6 /64 (one home or phone has all of it).
function ipKey(ip) {
  if (!ip.includes(":")) return ip;
  const [head, tail] = ip.split("::").map((s) => (s ? s.split(":") : []));
  const gap = tail ? Array(Math.max(0, 8 - head.length - tail.length)).fill("0") : [];
  const net = [...head, ...gap, ...(tail || [])].slice(0, 4);
  return `${net.map((g) => parseInt(g, 16).toString(16)).join(":")}::/64`;
}

// The body as text, or null when it is over the cap, whatever Content-Length says.
async function smallBody(request, cap = 1024) {
  const reader = request.body?.getReader();
  const decoder = new TextDecoder();
  let text = "";
  for (let size = 0; reader; ) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > cap) {
      await reader.cancel().catch(() => {});
      return null;
    }
    text += decoder.decode(value, { stream: true });
  }
  return text + decoder.decode();
}

// /__login: trade the password for this host's own cookie. Never forwarded to the app; the password is never logged.
async function login(request, env) {
  if (request.method === "GET") {
    if (!(await passExp(request, env))) return passwordPage(200);
    return new Response(null, {
      status: 303,
      headers: { Location: `${ORIGIN}/`, "Cache-Control": "no-store" },
    });
  }
  if (request.method !== "POST") return plain(405, "Method not allowed");
  if (request.headers.get("Origin") !== ORIGIN) return plain(403, "Forbidden");
  const type = (request.headers.get("Content-Type") || "").split(";")[0].trim().toLowerCase();
  if (type !== "application/x-www-form-urlencoded") return plain(415, "Send the form");
  let body;
  try {
    body = await smallBody(request);
  } catch {
    return plain(400, "The form did not arrive");
  }
  if (body === null) return plain(413, "Too long");

  const ip = ipKey(request.headers.get("CF-Connecting-IP") || "none");
  const ask = async (what) => {
    const stub = env.TRIES.get(env.TRIES.idFromName("all"));
    const init = { method: "POST", body: JSON.stringify({ ip, ...what }) };
    return (await stub.fetch("http://tries/", init)).json();
  };
  let turn;
  try {
    turn = await ask();
    if (!turn.id && !turn.wait) throw new Error("no answer");
  } catch {
    return page(
      503,
      "The password cannot be checked right now",
      `<p>Try again in a minute, or open MacFrames from the dashboard.</p><a href="${DASH_PAGE}">Go to the dashboard</a>`,
    );
  }
  if (!turn.id) {
    const min = Math.ceil(turn.wait / 60_000);
    const time = min > 120 ? `${Math.ceil(min / 60)} hours` : `${min} minute${min === 1 ? "" : "s"}`;
    const res = passwordPage(
      429,
      `Too many tries. Try again in ${time}. The dashboard link below still works.`,
    );
    res.headers.set("Retry-After", String(Math.ceil(turn.wait / 1000)));
    return res;
  }
  const typed = new URLSearchParams(body).get("password") || "";
  // Same-length hashes are compared, so the time taken says nothing about the password or its length.
  const right = await sign(env, env.MACFRAMES_ACCESS_PASSWORD, "password");
  if (!sameText(await sign(env, typed, "password"), right)) return passwordPage(401, "Wrong password");
  await ask({ good: turn.id }).catch(() => {}); // the password was right: at worst the try stays counted
  const headers = new Headers({ Location: `${ORIGIN}/`, "Cache-Control": "no-store" });
  headers.append("Set-Cookie", await passCookie(env));
  headers.append("Set-Cookie", `${BACK}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`);
  return new Response(null, { status: 303, headers });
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
    res = await env.MACFRAMES.fetch(new Request(`${APP}${url.pathname}${url.search}`, init));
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
// from Cloudflare's cache. Kept only when the app itself says immutable and sets no cookie.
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
    const parts = [env.GATE_SECRET, env.DASH, env.MACFRAMES_GATE_KEY, env.MACFRAMES];
    if (![...parts, env.MACFRAMES_ACCESS_PASSWORD, env.TRIES].every(Boolean))
      return plain(503, "The gate is not set up");
    const url = new URL(request.url);
    if (url.pathname === "/__enter") return enter(request, env, url);
    if (url.pathname === "/__login") return login(request, env);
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
