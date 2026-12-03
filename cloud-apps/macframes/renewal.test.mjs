// Session renewal, sign-in return and the asset cache: node --test renewal.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import worker from "./worker.js";

const HOST = "https://macframes.jonmac.ai";
const SECRET = "test-secret";
const now = () => Math.floor(Date.now() / 1000);
const cookie = (exp, prefix = "macframes-gate.", secret = SECRET) =>
  `__Host-macframes=${exp}.${createHmac("sha256", secret).update(`${prefix}${exp}`).digest("hex")}`;
const env = (seen = [], headers = { "Content-Type": "text/plain" }, status = 200) => ({
  GATE_SECRET: SECRET,
  MACFRAMES_GATE_KEY: "k",
  MACFRAMES_ACCESS_PASSWORD: "made-up",
  TRIES: {},
  DASH: { fetch: async () => Response.json({ ok: true }) },
  MACFRAMES: {
    fetch: async (r) => {
      seen.push(r.url);
      return new Response("app", { status, headers });
    },
  },
});
const call = (path, headers, e = env()) =>
  worker.fetch(new Request(`${HOST}${path}`, { headers }), e);
const ticket = () => `${now() + 30}.${"a".repeat(64)}`;

test("renewal: under half life left gets a new 12 h cookie; a fresh cookie gets none", async () => {
  const old = await call("/api/projects", { Cookie: cookie(now() + 3 * 3600) });
  assert.equal(old.status, 200);
  const exp = Number((/__Host-macframes=(\d+)\./.exec(old.headers.get("Set-Cookie")) || [])[1]);
  assert.ok(exp >= now() + 12 * 3600 - 5);
  const fresh = await call("/api/projects", { Cookie: cookie(now() + 11 * 3600) });
  assert.equal(fresh.headers.get("Set-Cookie"), null);
});

test("expired or forged cookie: API gets 401 JSON, page gets the password form, the app is never reached", async () => {
  const seen = [];
  const soon = now() + 3600;
  for (const c of [
    "",
    cookie(now() - 10),
    cookie(soon, "hyper-gate."), // the Hyper gate's text
    cookie(soon, "macframes."), // a ticket's text
    cookie(soon, "macframes-gate.", "another-secret"),
    `__Host-macframes=${soon}.${"a".repeat(64)}`,
    cookie(soon).replace("__Host-macframes", "__Host-hyper"),
    cookie(soon).replace(String(soon), String(soon + 999)),
  ]) {
    const api = await call("/api/projects", { Cookie: c }, env(seen));
    assert.equal(api.status, 401, c);
    assert.match(api.headers.get("Content-Type"), /^application\/json/);
    assert.deepEqual(await api.json(), {
      code: "signin_expired",
      signin: "https://jonmac.ai/dash/#macframes",
    });
    const nav = await call("/media/a?x=1", { Accept: "text/html", Cookie: c }, env(seen));
    assert.equal(nav.status, 200);
    assert.match(await nav.text(), /action="\/__login"[^]*href="https:\/\/jonmac\.ai\/dash\/#macframes"/);
    assert.match(nav.headers.get("Set-Cookie"), /^__Host-macframes-back=%2Fmedia%2Fa%3Fx%3D1; /);
  }
  assert.equal(seen.length, 0);
});

test("sign-in returns to the saved path on this host only, and never back to /__enter", async () => {
  const to = async (saved) =>
    (await call(`/__enter?t=${ticket()}`, { Cookie: `__Host-macframes-back=${saved}` })).headers.get("Location");
  assert.equal(await to("%2Fmedia%2Fa%3Fx%3D1"), `${HOST}/media/a?x=1`);
  for (const bad of [
    "%2F%2Fevil.com",
    "%2F%5Cevil.com",
    "%2F%09%2Fevil.com",
    "https%3A%2F%2Fevil.com",
    "javascript%3Aalert(1)",
    "%2F__enter%3Ft%3D1",
    "%2Fx%2F..%2F__enter",
    "%E0%A4%A",
  ])
    assert.equal(await to(bad), `${HOST}/`, bad);
});

test("hashed assets: edge cache only behind the gate, only for real names, only when safe to keep", async () => {
  const store = new Map();
  globalThis.caches = {
    default: {
      match: async (k) => store.get(k.url)?.clone(),
      put: async (k, r) => void store.set(k.url, r),
    },
  };
  try {
    const keep = { "Cache-Control": "public, max-age=31536000, immutable" };
    const c = { Cookie: cookie(now() + 2 * 3600) };
    const path = "/assets/main-tg1ycag9.js"; // a real name from the app's build
    for (const [headers, status] of [
      [{ ...keep, "Set-Cookie": "mf_a=1" }, 200],
      [{ "Cache-Control": "no-store" }, 200],
      [keep, 206],
      [keep, 404],
    ])
      await call(path, c, env([], headers, status));
    for (const p of ["/", "/api/projects", "/assets/main.js", "/media/a/main-tg1ycag9.js"])
      await call(p, c, env([], keep));
    assert.equal(store.size, 0);
    const seen = [];
    await call(path, c, env(seen, keep));
    const again = await call(path, c, env(seen, keep));
    assert.equal(seen.length, 1);
    assert.equal(await again.text(), "app");
    assert.equal(again.headers.get("Cache-Control"), keep["Cache-Control"]);
    assert.match(again.headers.get("Set-Cookie"), /^__Host-macframes=\d+\./);
    assert.equal([...store.values()][0].headers.get("Set-Cookie"), null); // the renewed cookie is never kept
    assert.equal((await call(path)).status, 401);
  } finally {
    delete globalThis.caches;
  }
});
