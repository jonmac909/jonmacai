// Review page upgrades (Jon via Neon, 2026-12-10): (1) Ours only for a QC-only version or one with no distinct
// original, keyed on data (never the slug); (2) draw/annotate saves the vector strokes plus the annotated frame
// (paused frame + drawing) to R2 with its key in D1, and the API gives agents both. Dummy slugs only.
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { Response as MFResponse } from "miniflare";
import { SECRETS, startRuntime } from "./harness.mjs";
import { oursOnly } from "../pages.js";

const agent = { Authorization: `Bearer ${SECRETS.REVIEW_API_TOKEN}`, "Content-Type": "application/json" };
let runtime, cookie;
const passed = new Set(); // the versions QC passed on the fake dashboard; every other one is QC-only
const fetchApp = (path, init = {}) => runtime.mf.dispatchFetch(`${runtime.url}${path}`, { redirect: "manual", ...init });
const page = async (path) => (await fetchApp(path, { headers: { Cookie: cookie } })).text();
const dashboardPage = async (path) => (await fetchApp(path, { headers: { ...agent, "X-Review-Via": "dashboard" } })).text();

async function publish(slug) {
  const key = `review/${slug}/video-test.mp4`;
  await runtime.bucket.put(key, new Uint8Array([0, 0, 0, 24]));
  const [, video, version] = /^(.*)-(v\d+)$/.exec(slug);
  const res = await fetchApp(`/api/review/${slug}/publish`, { method: "POST", headers: agent,
    body: JSON.stringify({ channel: "test", video, version, title: `Title ${slug}`, video_key: key, duration: 60 }) });
  assert.ok(res.status === 200 || res.status === 201, await res.text());
}
async function addSource(slug) {
  const up = await (await fetchApp(`/api/review/${slug}/uploads`, { method: "POST", headers: agent, body: JSON.stringify({ kind: "source" }) })).json();
  await runtime.bucket.put(up.key, new Uint8Array([0, 0, 0, 24]));
  const res = await fetchApp(`/api/review/${slug}/source`, { method: "POST", headers: agent, body: JSON.stringify({ source_key: up.key }) });
  assert.equal(res.status, 200, await res.text());
}

before(async () => {
  runtime = await startRuntime({
    dashboard: async (request) => {
      const reply = (body) => new MFResponse(JSON.stringify(body), { headers: { "Content-Type": "application/json" } });
      if (!new URL(request.url).pathname.endsWith("/qc")) return reply({ ok: true, result: "no_card" });
      return reply({ ok: true, passes: Object.fromEntries([...passed].map((s) => [s, "9999-12-31T00:00:00.000Z"])) });
    },
  });
  const login = await fetchApp("/review/login", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ passcode: SECRETS.REVIEW_PASSCODE, next: "/review" }).toString() });
  cookie = login.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  for (const slug of ["solo-cut-v1", "remake-qc-v1", "remake-ok-v1", "nosrc-ok-v1"]) await publish(slug);
  for (const slug of ["remake-qc-v1", "remake-ok-v1"]) await addSource(slug);
  for (const slug of ["remake-ok-v1", "nosrc-ok-v1"]) passed.add(slug);
});
after(async () => { await runtime?.mf.dispose(); });

test("oursOnly rule: single (QC-only, no original, original = our own file) vs dual (a distinct original)", () => {
  // Single: Ours only.
  assert.equal(oursOnly({ qcOnly: true, sourceKey: "review/a/source-1.mp4", videoKey: "review/a/video-1.mp4" }), true, "QC-only with an original");
  assert.equal(oursOnly({ qcOnly: false, sourceKey: null, videoKey: "review/a/video-1.mp4" }), true, "no original at all");
  assert.equal(oursOnly({ qcOnly: false, sourceKey: "review/a/video-1.mp4", videoKey: "review/a/video-1.mp4" }), true, "the original is our own file");
  assert.equal(oursOnly({ qcOnly: true, sourceKey: "review/a/video-1.mp4", videoKey: "review/a/video-1.mp4", showOriginal: true }), true, "?original=1 never shows ours twice");
  // Dual: a normal remake with a real original keeps side by side; a text original keeps its panel.
  assert.equal(oursOnly({ qcOnly: false, sourceKey: "review/a/source-1.mp4", videoKey: "review/a/video-1.mp4" }), false);
  assert.equal(oursOnly({ qcOnly: false, sourceKey: null, videoKey: "review/a/video-1.mp4", sourceText: "<p>lesson</p>" }), false);
  assert.equal(oursOnly({ qcOnly: true, sourceKey: "review/a/source-1.mp4", videoKey: "review/a/video-1.mp4", showOriginal: true }), false, "?original=1 for a QC check");
  assert.equal(oursOnly({ qcOnly: true, sourceText: "<p>lesson</p>", videoKey: "review/a/video-1.mp4", showOriginal: true }), false, "?original=1 brings a text original back too");
  // The slug never matters: no slug goes in.
  assert.equal(oursOnly.length <= 1, true);
});

test("pages: single shows only Ours (both routes); a normal remake keeps both videos", async () => {
  for (const get of [page, dashboardPage]) {
    for (const slug of ["solo-cut-v1", "remake-qc-v1", "nosrc-ok-v1"]) {
      const html = await get(`/review/${slug}`);
      assert.match(html, /id="ours-solo" data-ours-only="1"/, `${slug}: Ours only`);
      assert.doesNotMatch(html, /id="source-player"|id="duo"|id="play-both"|>Source</, `${slug}: no Original pane or tab`);
      assert.match(html, /<video id="player"[\s\S]*?<canvas id="ink"/);
      assert.match(html, /"oursOnly":true/);
    }
    const dual = await get("/review/remake-ok-v1");
    assert.match(dual, /<div class="duo" id="duo">[\s\S]*id="source-player"[\s\S]*id="player"/, "remake with an original: side by side");
    assert.match(dual, /id="play-both"/);
    assert.doesNotMatch(dual, /id="ours-solo"/);
    const check = await get("/review/remake-qc-v1?original=1");
    assert.match(check, /id="source-player"/, "QC can still open the original with ?original=1");
  }
});

test("toolbar: Pen, Arrow, Rectangle, red/yellow/green/white (red first), Undo, Clear, Done, Cancel", async () => {
  const html = await page("/review/solo-cut-v1");
  const tools = /<span class="ink-tools" id="ink-tools" hidden>[\s\S]*?<\/span>\s*<button type="button" id="voice"/.exec(html)?.[0] || "";
  assert.deepEqual([...tools.matchAll(/data-tool="(\w+)"[^>]*>(\w+)</g)].map((m) => `${m[1]}:${m[2]}`), ["pen:Pen", "arrow:Arrow", "box:Rectangle"]);
  assert.deepEqual([...tools.matchAll(/data-color="(#[0-9a-f]{6})"/g)].map((m) => m[1]), ["#ef4444", "#facc15", "#22c55e", "#ffffff"]);
  assert.match(tools, /data-color="#ef4444"[^>]*aria-pressed="true"/);
  for (const id of ["ink-undo", "ink-clear", "ink-done", "ink-cancel"]) assert.match(tools, new RegExp(`id="${id}"`));
  const js = await (await fetchApp("/review/_/app.js", { headers: { Cookie: cookie } })).text();
  assert.match(js, /color = "#ef4444"/, "red is the default");
  assert.match(js, /addEventListener\("pointerdown"/, "PointerEvents (mouse, trackpad, touch, stylus)");
  assert.match(js, /addEventListener\("play", \(\) => \{ if \(drawMode\) setDrawMode\(false\); overlay = null; paint\(\); \}\)/, "playback hides the overlay");
});

const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, ...new Array(400).fill(7), 0xff, 0xd9]);
const DRAWING = JSON.stringify({ v: 1, shapes: [{ tool: "pen", color: "#ef4444", points: [[0.1, 0.1], [0.2, 0.25], [0.3, 0.2]] }] });
async function post(slug, fields, image) {
  const form = new FormData();
  for (const [k, v] of Object.entries({ author: "QC", t: "12.4", text: "", ...fields })) form.append(k, v);
  if (image) form.append("image", new Blob([image.bytes], { type: image.type }), "frame.jpg");
  const encoded = new Response(form);
  return fetchApp(`/api/review/${slug}/comments`, { method: "POST",
    headers: { Cookie: cookie, Origin: runtime.url, "Content-Type": encoded.headers.get("content-type") }, body: new Uint8Array(await encoded.arrayBuffer()) });
}

test("save: strokes JSON + annotated frame to R2, keys in D1, API gives image_url and strokes; delete removes the frame", async () => {
  const res = await post("solo-cut-v1", { drawing: DRAWING, text: "[QC test] drawing" }, { bytes: JPEG, type: "image/jpeg" });
  assert.equal(res.status, 201, await res.clone().text());
  const { comment } = await res.json();
  assert.equal(comment.image_url, `${runtime.url}/api/review/solo-cut-v1/comments/${comment.id}/image`);
  assert.deepEqual([comment.at_sec, comment.at, comment.drawing.shapes.length, comment.drawing.shapes[0].color], [12.4, "0:12", 1, "#ef4444"]);
  const row = await runtime.db.prepare("SELECT image_key, image_type, drawing FROM comments WHERE id = ?").bind(comment.id).first();
  assert.deepEqual([row.image_key, row.image_type], [`review/solo-cut-v1/frames/${comment.id}.jpg`, "image/jpeg"]);
  assert.ok(JSON.parse(row.drawing).shapes.length === 1, "vector strokes stored next to the image");
  assert.ok(await runtime.bucket.head(row.image_key), "frame in R2");

  const listed = (await (await fetchApp("/api/review/solo-cut-v1/comments", { headers: agent })).json()).comments.find((c) => c.id === comment.id);
  assert.ok(listed.image_url && listed.drawing.shapes[0].points.length === 3, "agents read the image URL and the strokes");
  const shot = await fetchApp(new URL(listed.image_url).pathname, { headers: { Cookie: cookie } });
  assert.deepEqual([shot.status, shot.headers.get("content-type")], [200, "image/jpeg"]);
  assert.deepEqual([...new Uint8Array(await shot.arrayBuffer())].slice(0, 3), [0xff, 0xd8, 0xff]);
  const viaDashboard = await fetchApp(`/api/review/solo-cut-v1/comments`, { headers: { ...agent, "X-Review-Via": "dashboard" } });
  assert.match((await viaDashboard.json()).comments.find((c) => c.id === comment.id).image_url, /\/dashboard\/api\/review\/solo-cut-v1\/comments\/.+\/image$/);
  assert.equal((await fetchApp(new URL(listed.image_url).pathname)).status, 401, "signed out: no frame");

  // Vector-only fallback (a tainted canvas sends no image): still saved, image_url null.
  const vector = await (await post("solo-cut-v1", { drawing: DRAWING })).json();
  assert.equal(vector.comment.image_url, null);
  assert.equal(vector.comment.drawing.shapes.length, 1);

  const deleted = await fetchApp(`/api/review/solo-cut-v1/comments/${comment.id}`, { method: "DELETE", headers: agent });
  assert.equal(deleted.status, 200);
  assert.equal(await runtime.bucket.head(row.image_key), null, "frame removed with its comment");
  assert.equal((await fetchApp(new URL(listed.image_url).pathname, { headers: { Cookie: cookie } })).status, 404);
});

test("save refuses: an image with no drawing, a non-image, bytes that lie, over 3 MB", async () => {
  for (const [fields, image, status, why] of [
    [{ text: "x" }, { bytes: JPEG, type: "image/jpeg" }, 400, "image without drawing"],
    [{ drawing: DRAWING }, { bytes: JPEG, type: "image/gif" }, 415, "not jpeg or png"],
    [{ drawing: DRAWING }, { bytes: new TextEncoder().encode("<svg onload=alert(1)>"), type: "image/png" }, 415, "SVG claiming png"],
    [{ drawing: DRAWING }, { bytes: Uint8Array.from([0xff, 0xd8, 0xff, ...new Array(3 * 1024 * 1024).fill(1)]), type: "image/jpeg" }, 413, "over 3 MB"],
  ]) {
    const res = await post("solo-cut-v1", fields, image);
    assert.equal(res.status, status, why);
    await res.arrayBuffer();
  }
  const keys = (await runtime.bucket.list({ prefix: "review/solo-cut-v1/frames/" })).objects;
  assert.equal(keys.length, 0, "nothing refused reached R2");
});
