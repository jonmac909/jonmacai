// Headless browser check of Ours only + draw/annotate on local Miniflare (Jon via Neon, 2026-12-10): a single video shows
// only Ours, a remake with an original keeps both; Draw pauses at the exact time; a stroke saves as vector JSON plus the
// annotated frame (image); the card shows the thumbnail; clicking it seeks and shows the drawing; playing hides it;
// works at 1440 and 390 wide; no console errors.   node test/draw-browser.mjs
// PW_CHROMIUM=<path to a Chromium or headless shell> uses that browser instead of installed Chrome. SHOTS=<dir> saves screenshots.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chromium } from "playwright";
import { SECRETS, allPassed, startRuntime } from "./harness.mjs";

const agent = { Authorization: `Bearer ${SECRETS.REVIEW_API_TOKEN}`, "Content-Type": "application/json" };
const clip = readFileSync(new URL("./fixtures/clip.mp4", import.meta.url));
const runtime = await startRuntime({ listen: true, https: false, dashboard: allPassed(() => runtime) });
const base = runtime.url;
const errors = [];
const inked = () => {
  const c = document.getElementById("ink");
  const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
  let n = 0;
  for (let i = 3; i < d.length; i += 4) if (d[i]) n++;
  return n;
};
let browser;
try {
  for (const slug of ["drawb-v1", "duob-v1"]) {
    const key = `review/${slug}/video-test.mp4`;
    await runtime.bucket.put(key, clip, { httpMetadata: { contentType: "video/mp4" } });
    const res = await fetch(`${base}/api/review/${slug}/publish`, { method: "POST", headers: agent,
      body: JSON.stringify({ channel: "test", video: slug.slice(0, -3), version: "v1", title: "Draw proof", video_key: key }) });
    assert.equal(res.status, 201, await res.text());
  }
  const up = await (await fetch(`${base}/api/review/duob-v1/uploads`, { method: "POST", headers: agent, body: JSON.stringify({ kind: "source" }) })).json();
  await runtime.bucket.put(up.key, clip, { httpMetadata: { contentType: "video/mp4" } });
  assert.equal((await fetch(`${base}/api/review/duob-v1/source`, { method: "POST", headers: agent, body: JSON.stringify({ source_key: up.key }) })).status, 200);

  browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : { channel: "chrome" });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(`${base}/review/duob-v1?k=${encodeURIComponent(SECRETS.REVIEW_SHARE_KEY)}`);
  await page.fill("#passcode", SECRETS.REVIEW_PASSCODE);
  await Promise.all([page.waitForURL(`${base}/review/duob-v1`), page.click("button[type=submit]")]);
  assert.equal(await page.locator("#source-player").count(), 1, "remake with an original: both videos");
  assert.equal(await page.locator("#ours-solo").count(), 0);

  await page.goto(`${base}/review/drawb-v1`);
  assert.equal(await page.locator("#source-player, #duo").count(), 0, "single: no Original");
  await page.locator("#ours-solo").waitFor();
  await page.waitForFunction(() => document.getElementById("player").readyState >= 2, null, { timeout: 15000 });
  await page.evaluate(() => document.getElementById("player").play());
  await page.waitForFunction(() => document.getElementById("player").currentTime > 1.2, null, { timeout: 10000 });
  await page.click("#draw");
  const held = await page.evaluate(() => ({ paused: player.paused, t: player.currentTime, stamp: document.getElementById("stamp").textContent }));
  assert.ok(held.paused, "Draw pauses the video");
  const box = await page.locator("#ink").boundingBox();
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.3);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(box.x + box.width * (0.3 + i * 0.03), box.y + box.height * (0.3 + i * 0.02));
  await page.mouse.up();
  assert.ok(await page.evaluate(inked) > 50, "stroke shows on the paused frame");
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/local-1440-draw.png` });
  await page.click("#ink-done");
  await page.fill("#author", "QC");
  await page.fill("#note", "[QC test] local drawing");
  await page.click("#submit");
  await page.waitForFunction(() => document.querySelector("#comments .shot img")?.naturalWidth > 0, null, { timeout: 10000 });
  const saved = await (await page.request.get(`${base}/api/review/drawb-v1/comments`)).json();
  const c = saved.comments[0];
  assert.ok(Math.abs(c.t - held.t) < 0.01, `comment at the paused time: ${c.t} vs ${held.t}`);
  assert.equal(c.drawing.shapes[0].tool, "pen");
  const img = await page.request.get(c.image_url);
  assert.deepEqual([img.status(), img.headers()["content-type"]], [200, "image/jpeg"]);
  assert.ok((await img.body()).length > 1000, "a real frame image");

  await page.evaluate(() => player.play());
  await page.waitForFunction(() => !player.paused, null, { timeout: 5000 });
  await page.waitForTimeout(200);
  assert.equal(await page.evaluate(inked), 0, "playback hides the drawing");
  await page.click("#comments .shot");
  await page.waitForFunction((t) => player.paused && Math.abs(player.currentTime - t) < 0.05, c.t, { timeout: 5000 });
  await page.waitForTimeout(200);
  assert.ok(await page.evaluate(inked) > 50, "clicking the thumbnail shows the saved drawing");
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/local-1440-card.png`, fullPage: true });

  // A drawing keeps its own time: draw at ~3 s, play on, pause later, save: the comment and its frame stay at ~3 s.
  await page.evaluate(() => { player.currentTime = 3; });
  await page.waitForFunction(() => player.paused && Math.abs(player.currentTime - 3) < 0.05 && !player.seeking, null, { timeout: 5000 });
  await page.click("#draw");
  const t2 = await page.evaluate(() => player.currentTime);
  await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.6);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.8, box.y + box.height * 0.7);
  await page.mouse.up();
  await page.click("#ink-done");
  await page.evaluate(() => player.play());
  await page.waitForFunction((t) => player.currentTime > t + 1, t2, { timeout: 5000 });
  await page.evaluate(() => player.pause());
  assert.equal(await page.evaluate(inked), 0, "the draft does not sit on another frame");
  await page.fill("#note", "[QC test] drawn earlier");
  await page.click("#submit");
  await page.waitForFunction(() => document.querySelectorAll("#comments .shot img").length === 2, null, { timeout: 10000 });
  const second = (await (await page.request.get(`${base}/api/review/drawb-v1/comments`)).json()).comments.find((x) => /drawn earlier/.test(x.text));
  assert.ok(Math.abs(second.t - t2) < 0.01 && second.image_url, `saved at the drawing's time: ${second.t} vs ${t2}`);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.click("#draw");
  assert.equal(await page.locator("#ink-tools").isVisible(), true);
  const tools = await page.locator("#ink-tools").boundingBox();
  assert.ok(tools.x >= 0 && tools.x + tools.width <= 391, "toolbar fits at 390");
  const ours = await page.locator("#player").boundingBox();
  assert.ok(ours.width > 340 && ours.x >= 0, "ours full width at 390");
  await page.click("#ink-cancel");
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/local-390.png`, fullPage: true });
  assert.deepEqual(errors, []);
  console.log("draw-browser: ok");
} finally {
  await browser?.close();
  await runtime.mf.dispose();
}
