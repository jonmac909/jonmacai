// Standalone multi-video compare (/review/compare and /review/compare/<preset>):
// pure logic, safeNext security, passcode gate, preset resolution, lookup API, and non-regression.
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import {
  COMPARE_PRESETS,
  DRIFT_THRESHOLD_SEC,
  buildCompareUrl,
  clampTime,
  computeDriftActions,
  extractSlugInput,
  formatClock,
  pickMasterIndex,
  resolveCompareRequest,
  resolveSoloAudio,
  sanitizeCompareNext,
} from "../public/multi-compare-core.js";
import { safeNext, validSlug } from "../worker.js";
import { SECRETS, allPassed, startRuntime } from "./harness.mjs";

const OPUS_V3 = "v3-google-just-released-a-free-ai-agent-and-its-2-v4";
const GEMINI_V3 = "v3-google-just-released-a-free-ai-agent-neon-high-v1";
const OPUS_V1 = "google-free-ai-agent-v1-opus-high";
const BLACKBOX_V4 = "v3-google-just-released-a-free-ai-agent-blackbox-opus-v1";

describe("multi-compare pure logic", () => {
  test("google-free-ai-agent preset resolves defaults and expansion candidates", () => {
    const res = resolveCompareRequest({ presetName: "google-free-ai-agent" });
    assert.equal(res.unknownPreset, false);
    assert.equal(res.entries.length, 2);
    assert.deepEqual(res.entries, [
      { slug: OPUS_V3, label: "MacFrames V3 · Claude Opus 5.5 High" },
      { slug: GEMINI_V3, label: "MacFrames V3 · Gemini 4 Neon High" },
    ]);
    assert.deepEqual(res.pool.map((c) => c.slug), [OPUS_V3, GEMINI_V3, OPUS_V1, BLACKBOX_V4]);

    const expanded = resolveCompareRequest({
      presetName: "google-free-ai-agent",
      searchParams: new URLSearchParams(`add=${OPUS_V1},${BLACKBOX_V4}`),
    });
    assert.equal(expanded.entries.length, 4);
    assert.equal(expanded.entries[2].label, "MacFrames V1 · Claude Opus 5.5 High");
    assert.equal(expanded.entries[3].label, "MacFrames V3 · Blackbox Opus");
  });

  test("query override deduplicates, caps at 4, and supports custom labels and title", () => {
    const res = resolveCompareRequest({
      searchParams: new URLSearchParams("v=a-1,b-2,a-1,c-3,d-4,e-5&l=One,Two,Three,Four&title=My+Showdown"),
    });
    assert.equal(res.title, "My Showdown");
    assert.deepEqual(res.entries, [
      { slug: "a-1", label: "One" },
      { slug: "b-2", label: "Two" },
      { slug: "c-3", label: "Three" },
      { slug: "d-4", label: "Four" },
    ]);

    const altLabels = resolveCompareRequest({
      searchParams: new URLSearchParams("v=a-1,b-2&labels=Alpha,Beta"),
    });
    assert.deepEqual(altLabels.entries.map((e) => e.label), ["Alpha", "Beta"]);

    const unknown = resolveCompareRequest({ presetName: "not-a-preset" });
    assert.equal(unknown.unknownPreset, true);
  });

  test("safeNext and sanitizeCompareNext allow valid compare paths/queries and block open redirects", () => {
    const allowed = [
      "/review/compare",
      "/review/compare/google-free-ai-agent",
      `/review/compare/google-free-ai-agent?add=${OPUS_V1}`,
      `/review/compare?v=${OPUS_V3}%2C${GEMINI_V3}`,
      "/review/compare?v=a-1,b-2&l=Left,Right&title=Check",
    ];
    for (const url of allowed) {
      assert.ok(sanitizeCompareNext(url), `expected allowed: ${url}`);
      assert.ok(safeNext(url).startsWith("/review/compare"), `safeNext allowed: ${url}`);
    }
    // Existing paths continue working
    assert.equal(safeNext("/review"), "/review");
    assert.equal(safeNext("/review/abc-v1"), "/review/abc-v1");
    assert.equal(safeNext("/review/g/reels"), "/review/g/reels");
    assert.equal(safeNext("/review/abc-v2/compare"), "/review/abc-v2/compare");

    const blocked = [
      "//evil.example/review/compare",
      "https://evil.example/review/compare",
      "http://evil.example/review/compare",
      "javascript:alert(1)",
      "/review/compare/../../etc/passwd",
      "/review/compare\\evil",
      "/review/compare?v=a-1,b-2#frag",
      "/review/compare?evil=1",
      "/review/compare?v=a-1,b-2&k=secret",
      "/review/compare?v=NOT_VALID",
      "/review/compare?v=a-1&title=<script>alert(1)</script>",
      "/review/compare?v=a-1\r\nX-Inject: 1",
      "/review/compare/" + "a".repeat(90),
      "/review/compare?v=" + "a-1,".repeat(300),
    ];
    for (const bad of blocked) {
      assert.equal(sanitizeCompareNext(bad), null, `sanitizeCompareNext must reject: ${bad}`);
      assert.equal(safeNext(bad), "/review", `safeNext must reject: ${bad}`);
    }
  });

  test("buildCompareUrl produces clean preset and query URLs", () => {
    const preset = COMPARE_PRESETS["google-free-ai-agent"];
    assert.equal(
      buildCompareUrl({ preset, entries: [...preset.defaults], title: preset.title }),
      "/review/compare/google-free-ai-agent",
    );
    assert.equal(
      buildCompareUrl({ preset, entries: [...preset.defaults, preset.candidates[0]], title: preset.title }),
      `/review/compare/google-free-ai-agent?add=${encodeURIComponent(OPUS_V1)}`,
    );
    assert.equal(
      buildCompareUrl({ entries: [{ slug: "alpha-1" }, { slug: "beta-2" }] }),
      "/review/compare?v=alpha-1%2Cbeta-2",
    );
    // Non-preset extra with a comma in its default DB title keeps clean ?add= and does not serialize l=
    assert.equal(
      buildCompareUrl({
        preset,
        entries: [...preset.defaults, { slug: "extra-v4", title: "Alpha, Beta", label: "Alpha, Beta" }],
        title: preset.title,
      }),
      "/review/compare/google-free-ai-agent?add=extra-v4",
    );
    // Only genuinely custom labels serialize into l=
    assert.equal(
      buildCompareUrl({
        entries: [
          { slug: "alpha-1", title: "A, Title", label: "A, Title" },
          { slug: "beta-2", title: "B", label: "Custom Right" },
        ],
      }),
      "/review/compare?v=alpha-1%2Cbeta-2&l=%2CCustom+Right",
    );
  });

  test("sync helpers enforce solo audio, master selection, clamping, and 0.15s drift threshold", () => {
    const solo0 = resolveSoloAudio(4, 0);
    assert.deepEqual(solo0, { soloIndex: 0, muted: [false, true, true, true] });
    const solo2 = resolveSoloAudio(4, 2);
    assert.deepEqual(solo2, { soloIndex: 2, muted: [true, true, false, true] });
    const mutedAll = resolveSoloAudio(4, -1);
    assert.deepEqual(mutedAll, { soloIndex: -1, muted: [true, true, true, true] });

    assert.equal(formatClock(0), "00:00");
    assert.equal(formatClock(65.9), "01:05");
    assert.equal(formatClock(3725), "1:02:05");
    assert.equal(clampTime(50, 30), 30);
    assert.equal(clampTime(-5, 30), 0);

    const players = [
      { playable: true, duration: 100, currentTime: 20, ended: false },
      { playable: true, duration: 100, currentTime: 20.05, ended: false },
      { playable: true, duration: 100, currentTime: 20.4, ended: false },
      { playable: true, duration: 15, currentTime: 15, ended: true },
    ];
    assert.equal(pickMasterIndex(players, 0), 0);
    assert.equal(pickMasterIndex(players, 3), 0, "falls back when solo video ended");

    const actions = computeDriftActions({ players, masterIndex: 0, threshold: DRIFT_THRESHOLD_SEC });
    assert.equal(actions[0].role, "master");
    assert.equal(actions[1].role, "synced");
    assert.equal(actions[1].resync, false);
    assert.equal(actions[2].role, "resync");
    assert.equal(actions[2].resync, true);
    assert.equal(actions[2].target, 20);
    assert.equal(actions[3].role, "ended");
    assert.equal(actions[3].resync, false);

    assert.equal(extractSlugInput("https://jonmac.ai/review/google-free-ai-agent-v1-opus-high?k=abc"), OPUS_V1);
    assert.equal(extractSlugInput("  /review/alpha-v2  "), "alpha-v2");
    assert.equal(validSlug("compare"), false, "'compare' is reserved");
  });
});

describe("multi-compare worker routes", () => {
  const agent = { Authorization: `Bearer ${SECRETS.REVIEW_API_TOKEN}` };
  let runtime, cookie;
  const fetchApp = (path, init = {}) => runtime.mf.dispatchFetch(`${runtime.url}${path}`, { redirect: "manual", ...init });
  const publish = async (slug, title) => {
    const key = `review/${slug}/video-test.mp4`;
    await runtime.bucket.put(key, new Uint8Array([0, 0, 0, 24, 102, 116, 121, 112]), { httpMetadata: { contentType: "video/mp4" } });
    const res = await fetchApp(`/api/review/${slug}/publish`, {
      method: "POST",
      headers: { ...agent, "Content-Type": "application/json" },
      body: JSON.stringify({ channel: "jon-mac-main", video: slug, version: "v1", title, video_key: key, duration: 60, video_w: 1920, video_h: 1080 }),
    });
    assert.equal(res.status, 201, await res.text());
  };

  before(async () => {
    runtime = await startRuntime({ dashboard: allPassed(() => runtime) });
    await publish(OPUS_V3, "Google Just Released a FREE AI Agent (Opus)");
    await publish(GEMINI_V3, "Google Just Released a FREE AI Agent (Gemini)");
    await publish(OPUS_V1, "Google Just Released a FREE AI Agent (V1 Opus)");
    // Intentionally do NOT publish BLACKBOX_V4 to verify missing/building behavior.
    const loginRes = await fetchApp("/review/login", {
      method: "POST",
      body: new URLSearchParams({ passcode: SECRETS.REVIEW_PASSCODE, next: "/review/compare/google-free-ai-agent" }),
    });
    assert.equal(loginRes.status, 303);
    assert.equal(loginRes.headers.get("location"), "/review/compare/google-free-ai-agent");
    cookie = loginRes.headers.get("set-cookie").split(";")[0];
  });

  after(async () => {
    await runtime.mf.dispose();
  });

  test("unauthenticated GET returns 302 to login with preserved safe next and leaks nothing", async () => {
    for (const [path, expectedNext] of [
      ["/review/compare/google-free-ai-agent", "/review/compare/google-free-ai-agent"],
      [`/review/compare/google-free-ai-agent?add=${OPUS_V1}`, `/review/compare/google-free-ai-agent?add=${OPUS_V1}`],
      [`/review/compare?v=${OPUS_V3},${GEMINI_V3}`, `/review/compare?v=${OPUS_V3}%2C${GEMINI_V3}`],
      ["/review/compare/unknown-secret-preset", "/review/compare/unknown-secret-preset"],
    ]) {
      const res = await fetchApp(path);
      assert.equal(res.status, 302, path);
      assert.equal(res.headers.get("x-robots-tag"), "noindex, nofollow");
      assert.equal(res.headers.get("cache-control"), "no-store");
      const loc = new URL(res.headers.get("location"), runtime.url);
      assert.equal(loc.pathname, "/review/login");
      assert.equal(loc.searchParams.get("next"), expectedNext);
      const body = await res.text();
      assert.equal(body, "", "redirect response leaks zero content");
      assert.ok(!body.includes(OPUS_V3) && !body.includes("video.mp4"));
    }
  });

  const dashboardCookie = { Cookie: "__Host-cc_session=present" };

  test("signed out with the dashboard cookie, the multi-compare page opens in the dashboard with its safe query", async () => {
    const pair = `v=${OPUS_V3}%2C${GEMINI_V3}`;
    for (const [path, location] of [
      ["/review/compare/google-free-ai-agent", "/dashboard/review/compare/google-free-ai-agent"],
      [`/review/compare/google-free-ai-agent?add=${OPUS_V1}`, `/dashboard/review/compare/google-free-ai-agent?add=${OPUS_V1}`],
      [`/review/compare?v=${OPUS_V3},${GEMINI_V3}`, `/dashboard/review/compare?${pair}`],
      [`/review/compare/google-free-ai-agent?k=${SECRETS.REVIEW_SHARE_KEY}`, "/dashboard/review/compare/google-free-ai-agent"],
      [`/review/compare?v=${OPUS_V3},${GEMINI_V3}&k=${SECRETS.REVIEW_SHARE_KEY}`, `/dashboard/review/compare?${pair}`],
    ]) {
      const res = await fetchApp(path, { headers: dashboardCookie });
      assert.equal(res.status, 303, path);
      assert.equal(res.headers.get("location"), location, path);
      assert.ok(!res.headers.get("location").includes(SECRETS.REVIEW_SHARE_KEY), `${path}: share key dropped`);
      assert.equal(await res.text(), "", "the redirect leaks nothing");
    }
  });

  test("signed out with the dashboard cookie, an unsafe compare address falls back to /dashboard/review", async () => {
    for (const path of [
      "/review/compare/google-free-ai-agent?evil=1",
      "/review/compare?next=https://evil.example/",
      "/review/compare?v=//evil.example",
      "/review/compare//evil.example",
      "/review/compare/google-free-ai-agent?title=%5Cevil.example",
      "/review/compare/%5Cevil.example",
    ]) {
      const res = await fetchApp(path, { headers: dashboardCookie });
      assert.equal(res.status, 303, path);
      const location = res.headers.get("location");
      const resolved = new URL(location, runtime.url);
      assert.equal(resolved.origin, new URL(runtime.url).origin, `${path}: stays on this site`);
      assert.ok(resolved.pathname.startsWith("/dashboard/review"), `${path}: stays in /dashboard/review`);
      assert.equal(location, "/dashboard/review", path);
      await res.arrayBuffer();
    }
  });

  test("signed out with the dashboard cookie, group and per-video compare pages still go to the passcode page", async () => {
    for (const path of ["/review/g/x", `/review/${OPUS_V3}/compare`]) {
      const res = await fetchApp(path, { headers: dashboardCookie });
      assert.match(res.headers.get("location"), /^\/review\/login\?next=/, path);
      await res.arrayBuffer();
    }
  });

  test("login POST preserves compare query next and rejects open redirects", async () => {
    const qNext = `/review/compare?v=${OPUS_V3},${GEMINI_V3}&l=Opus,Gemini`;
    const ok = await fetchApp("/review/login", {
      method: "POST",
      body: new URLSearchParams({ passcode: SECRETS.REVIEW_PASSCODE, next: qNext }),
    });
    assert.equal(ok.status, 303);
    assert.ok(ok.headers.get("location").startsWith("/review/compare?"));

    const evil = await fetchApp("/review/login", {
      method: "POST",
      body: new URLSearchParams({ passcode: SECRETS.REVIEW_PASSCODE, next: "//attacker.example/review/compare" }),
    });
    assert.equal(evil.status, 303);
    assert.equal(evil.headers.get("location"), "/review");

    // Signed-in visitor with ?k= strips k while preserving ?v=
    const withKey = await fetchApp(`/review/compare?v=${OPUS_V3},${GEMINI_V3}&k=${SECRETS.REVIEW_SHARE_KEY}`, {
      headers: { Cookie: cookie },
    });
    assert.equal(withKey.status, 303);
    const dest = withKey.headers.get("location");
    assert.ok(dest.startsWith("/review/compare?v="), dest);
    assert.ok(!dest.includes("k="), dest);
  });

  test("authenticated preset page renders both videos, candidate readiness, noindex headers, and solo default", async () => {
    const res = await fetchApp("/review/compare/google-free-ai-agent", { headers: { Cookie: cookie } });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("x-robots-tag"), "noindex, nofollow");
    assert.match(res.headers.get("cache-control"), /no-store/);
    const html = await res.text();
    assert.match(html, /<meta name="robots" content="noindex,nofollow">/);
    assert.match(html, /\/review\/_\/multi-compare\.js/);
    assert.match(html, /\/review\/_\/multi-compare\.css/);

    const payload = JSON.parse(/<script type="application\/json" id="mc-data">([^<]*)<\/script>/.exec(html)[1]);
    assert.equal(payload.videos.length, 2);
    assert.equal(payload.videos[0].slug, OPUS_V3);
    assert.equal(payload.videos[0].exists, true);
    assert.match(payload.videos[0].video_url, /^\/review\/media\/.+\/video\.mp4\?v=/);
    assert.equal(payload.videos[1].slug, GEMINI_V3);
    assert.equal(payload.videos[1].exists, true);

    const v3Cand = payload.candidates.find((c) => c.slug === OPUS_V1);
    const v4Cand = payload.candidates.find((c) => c.slug === BLACKBOX_V4);
    assert.equal(v3Cand?.exists, true, "V1 Opus exists in D1");
    assert.equal(v4Cand?.exists, false, "Blackbox V4 marked as not published yet");

    // SSR HTML: first video unmuted, second muted
    const videoTags = [...html.matchAll(/<video\b[^>]*>/g)].map((m) => m[0]);
    assert.equal(videoTags.length, 2);
    assert.ok(!/\bmuted\b/.test(videoTags[0]), "Video 1 unmuted by default");
    assert.ok(/\bmuted\b/.test(videoTags[1]), "Video 2 muted by default");
  });

  test("missing/unpublished slugs render gracefully alongside live videos, and unknown preset returns 404", async () => {
    const res = await fetchApp(`/review/compare/google-free-ai-agent?add=${OPUS_V1},${BLACKBOX_V4}`, {
      headers: { Cookie: cookie },
    });
    assert.equal(res.status, 200);
    const html = await res.text();
    const payload = JSON.parse(/<script type="application\/json" id="mc-data">([^<]*)<\/script>/.exec(html)[1]);
    assert.equal(payload.videos.length, 4);
    assert.equal(payload.videos[2].exists, true);
    assert.equal(payload.videos[3].exists, false);
    assert.match(html, /Not published yet/);

    const badPreset = await fetchApp("/review/compare/does-not-exist", { headers: { Cookie: cookie } });
    assert.equal(badPreset.status, 404);

    // XSS regression: </script> in title or label MUST be escaped as \u003c inside #mc-data JSON script tag
    const xssRes = await fetchApp(
      `/review/compare?v=${OPUS_V3},${GEMINI_V3}&title=${encodeURIComponent("</script><img src=x onerror=alert(1)>")}&l=${encodeURIComponent("</script><b>A</b>")},Right`,
      { headers: { Cookie: cookie } },
    );
    assert.equal(xssRes.status, 200);
    const xssHtml = await xssRes.text();
    const mcDataMatch = /<script type="application\/json" id="mc-data">([\s\S]*?)<\/script>/.exec(xssHtml);
    assert.ok(mcDataMatch, "mc-data script intact");
    assert.ok(!mcDataMatch[1].includes("<"), "no raw < inside #mc-data JSON script tag");
    const parsed = JSON.parse(mcDataMatch[1]);
    assert.equal(parsed.title, "</script><img src=x onerror=alert(1)>");
    assert.equal(parsed.videos[0].label, "</script><b>A</b>");
    assert.ok(!xssHtml.includes("<img src=x onerror=alert(1)>"), "no injected HTML in SSR body");
  });

  test("compare lookup API requires auth, returns accurate metadata, and static assets serve", async () => {
    const unauth = await fetchApp(`/api/review/compare/lookup?slugs=${OPUS_V3}`);
    assert.equal(unauth.status, 401);

    const ok = await fetchApp(`/api/review/compare/lookup?slugs=${OPUS_V3},${BLACKBOX_V4}`, {
      headers: { Cookie: cookie },
    });
    assert.equal(ok.status, 200);
    const data = await ok.json();
    assert.equal(data.videos.length, 2);
    assert.equal(data.videos[0].exists, true);
    assert.match(data.videos[0].video_url, /^\/review\/media\//);
    assert.equal(data.videos[1].exists, false);

    for (const asset of ["multi-compare.js", "multi-compare-core.js", "multi-compare.css"]) {
      const a = await fetchApp(`/review/_/${asset}`);
      assert.equal(a.status, 200, asset);
      assert.ok((await a.text()).length > 100, asset);
    }

    // Existing single-video review page unaffected
    const single = await fetchApp(`/review/${OPUS_V3}`, { headers: { Cookie: cookie } });
    assert.equal(single.status, 200);
  });
});
