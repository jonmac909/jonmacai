// Headless Playwright check for standalone synchronized multi-video compare (/review/compare).
// Verifies passcode gate, 2-col vs 2x2 grid, master play/pause + Space, scrub + jump keys,
// automatic >0.15s drift lock, solo audio switcher (1/2/M + click, never 2 unmuted),
// speed toggle, fullscreen button, review links, collapsible version drawer, mobile stack,
// zero console/page errors, and existing /review/<slug> unaffected.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chromium } from "playwright";
import { SECRETS, allPassed, startRuntime } from "./harness.mjs";

const OPUS_V3 = "v3-google-just-released-a-free-ai-agent-and-its-2-v4";
const GEMINI_V3 = "v3-google-just-released-a-free-ai-agent-neon-high-v1";
const OPUS_V1 = "google-free-ai-agent-v1-opus-high";
const EXTRA_V4 = "google-free-ai-agent-extra-v4";

const agent = { Authorization: `Bearer ${SECRETS.REVIEW_API_TOKEN}`, "Content-Type": "application/json" };
const clip = readFileSync(new URL("./fixtures/clip.mp4", import.meta.url));
const runtime = await startRuntime({ listen: true, https: false, dashboard: allPassed(() => runtime) });
const base = runtime.url;
const errors = [];
let browser;

async function seed(slug, title) {
  const key = `review/${slug}/video-test.mp4`;
  await runtime.bucket.put(key, clip, { httpMetadata: { contentType: "video/mp4" } });
  const res = await fetch(`${base}/api/review/${slug}/publish`, {
    method: "POST",
    headers: agent,
    body: JSON.stringify({
      channel: "jon-mac-main",
      video: slug,
      version: "v1",
      title,
      video_key: key,
      video_w: 1280,
      video_h: 720,
    }),
  });
  assert.equal(res.status, 201, await res.text());
}

try {
  await seed(OPUS_V3, "Google Just Released a FREE AI Agent (Opus V3)");
  await seed(GEMINI_V3, "Google Just Released a FREE AI Agent (Gemini V3)");
  await seed(OPUS_V1, "Google Just Released a FREE AI Agent (Opus V1)");
  await seed(EXTRA_V4, "Google Just Released a FREE AI Agent (Extra V4)");

  browser = await chromium.launch({ channel: "chrome", chromiumSandbox: process.env.CHROME_NO_SANDBOX !== "1" });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  page.on("console", (m) => { if (m.type() === "error") errors.push(`console: ${m.text()}`); });
  page.on("pageerror", (e) => errors.push(`pageerror: ${e}`));

  // 1) Passcode gate -> login -> redirect back to preset URL
  await page.goto(`${base}/review/compare/google-free-ai-agent`);
  assert.ok(page.url().includes("/review/login?next="), `Expected login gate, got ${page.url()}`);
  await page.fill("#passcode", SECRETS.REVIEW_PASSCODE);
  await Promise.all([
    page.waitForURL(`${base}/review/compare/google-free-ai-agent`),
    page.click("button[type=submit]"),
  ]);

  // 2) Wait for both videos to load metadata/frames, check 2-col layout and default solo audio
  await page.waitForFunction(
    () => {
      const vids = [...document.querySelectorAll("#mc-grid video")];
      return vids.length === 2 && vids.every((v) => v.readyState >= 2);
    },
    null,
    { timeout: 15000 },
  );

  const twoBoxes = await Promise.all([0, 1].map((i) => page.locator(`.mc-card[data-index="${i}"]`).boundingBox()));
  assert.ok(twoBoxes[1].x > twoBoxes[0].x + twoBoxes[0].width * 0.8, `Expected side-by-side 2-col layout: ${JSON.stringify(twoBoxes)}`);
  assert.equal(await page.locator("#mc-drawer").isHidden(), true, "drawer collapsed by default");

  const initialMuted = await page.evaluate(() => [...document.querySelectorAll("#mc-grid video")].map((v) => v.muted));
  assert.deepEqual(initialMuted, [false, true], "Video 1 audio ON, Video 2 muted by default");

  // 3) Check review links & fullscreen buttons
  const links = await page.evaluate(() => [...document.querySelectorAll(".mc-review-link")].map((a) => ({ href: a.getAttribute("href"), target: a.target })));
  assert.deepEqual(links, [
    { href: `/review/${OPUS_V3}`, target: "_blank" },
    { href: `/review/${GEMINI_V3}`, target: "_blank" },
  ]);
  assert.equal(await page.locator(".mc-fs-btn:not([disabled])").count(), 2);

  // 4) Master play/pause + Spacebar shortcut + Drift Lock (>0.15s auto-corrected)
  await page.click("#mc-play");
  await page.waitForFunction(() => [...document.querySelectorAll("#mc-grid video")].every((v) => !v.paused), null, { timeout: 6000 });

  // Inject > 0.15s drift on video 2 (while keeping within clip duration) and verify 250ms monitor pulls it back
  await page.evaluate(() => {
    const vids = [...document.querySelectorAll("#mc-grid video")];
    vids[0].currentTime = 0.2;
    vids[1].currentTime = Math.min((vids[1].duration || 2) - 0.1, 1.1);
  });
  await page.waitForFunction(
    () => Number(document.getElementById("mc-grid").dataset.resyncs) >= 1,
    null,
    { timeout: 4000 },
  );
  const driftAfter = await page.evaluate(() => {
    const [a, b] = [...document.querySelectorAll("#mc-grid video")];
    return Math.abs(a.currentTime - b.currentTime);
  });
  assert.ok(driftAfter <= 0.25, `Expected drift re-locked <= 0.25s, got ${driftAfter}`);

  // Blur button, use Space to pause and Space again to play
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press("Space");
  await page.waitForFunction(() => [...document.querySelectorAll("#mc-grid video")].every((v) => v.paused), null, { timeout: 4000 });
  await page.keyboard.press("Space");
  await page.waitForFunction(() => [...document.querySelectorAll("#mc-grid video")].every((v) => !v.paused), null, { timeout: 4000 });
  await page.keyboard.press("Space");
  await page.waitForFunction(() => [...document.querySelectorAll("#mc-grid video")].every((v) => v.paused), null, { timeout: 4000 });

  // 5) Scrubber + nudge/jump buttons (+1s, -1s, ArrowRight, ArrowLeft)
  await page.click("#mc-fwd-1");
  const afterPlus1 = await page.evaluate(() => [...document.querySelectorAll("#mc-grid video")].map((v) => v.currentTime));
  assert.ok(Math.abs(afterPlus1[0] - afterPlus1[1]) < 0.15 && afterPlus1[0] >= 0.8, `Expected +1s jump synced: ${afterPlus1}`);
  await page.click("#mc-back-1");
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press("ArrowRight");
  const afterArrow = await page.evaluate(() => [...document.querySelectorAll("#mc-grid video")].map((v) => v.currentTime));
  assert.ok(Math.abs(afterArrow[0] - afterArrow[1]) < 0.15, `ArrowRight synced: ${afterArrow}`);
  await page.keyboard.press("ArrowLeft");

  // 6) Solo audio switching (click + keys 1/2/M, invariant: <= 1 unmuted at all times)
  const checkAudio = async (expected) => {
    const actual = await page.evaluate(() => [...document.querySelectorAll("#mc-grid video")].map((v) => v.muted));
    assert.deepEqual(actual, expected);
    assert.ok(actual.filter((m) => !m).length <= 1, `Never two unmuted: ${actual}`);
  };
  await page.click('.mc-card[data-index="1"] .mc-audio-btn');
  await checkAudio([true, false]);
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press("1");
  await checkAudio([false, true]);
  await page.keyboard.press("2");
  await checkAudio([true, false]);
  await page.keyboard.press("m");
  await checkAudio([true, true]);
  await page.keyboard.press("m");
  await checkAudio([true, false]);

  // 7) Speed toggle applies to all videos together
  for (const speed of ["0.5", "1.25", "1.5", "2", "1"]) {
    await page.click(`[data-speed="${speed}"]`);
    const rates = await page.evaluate(() => [...document.querySelectorAll("#mc-grid video")].map((v) => v.playbackRate));
    assert.deepEqual(rates, [Number(speed), Number(speed)], `Speed ${speed}x`);
  }

  // 8) Collapsible version drawer: Space inside input must NOT toggle playback; 1-click add V1 Opus -> 3-up 2x2; form add V4 -> 4-up 2x2
  await page.click("#mc-drawer-toggle");
  assert.equal(await page.locator("#mc-drawer").isHidden(), false);
  await page.focus("#mc-add-slug");
  await page.keyboard.press("Space");
  const stillPaused = await page.evaluate(() => [...document.querySelectorAll("#mc-grid video")].every((v) => v.paused));
  assert.equal(stillPaused, true, "Space in text input must not trigger playback");

  // Click Building candidate (Blackbox V4) -> graceful status message, no crash
  await page.click('[data-candidate-slug="v3-google-just-released-a-free-ai-agent-blackbox-opus-v1"]');
  await page.waitForFunction(() => /still building/i.test(document.getElementById("mc-drawer-msg").textContent), null, { timeout: 5000 });

  // 1-click add V1 Opus -> 3 videos in 2x2 grid
  await page.click(`[data-candidate-slug="${OPUS_V1}"]`);
  await page.waitForFunction(() => document.querySelectorAll("#mc-grid video").length === 3, null, { timeout: 5000 });
  assert.ok(page.url().includes(`add=${OPUS_V1}`), `URL updated with add=: ${page.url()}`);

  // Add 4th video via form -> 4 videos in 2x2 grid
  await page.fill("#mc-add-slug", EXTRA_V4);
  await page.fill("#mc-add-label", "Extra V4");
  await page.click("#mc-add-form button[type=submit]");
  await page.waitForFunction(
    () => {
      const vids = [...document.querySelectorAll("#mc-grid video")];
      return vids.length === 4 && vids.every((v) => v.readyState >= 1);
    },
    null,
    { timeout: 10000 },
  );
  const fourBoxes = await Promise.all([0, 1, 2, 3].map((i) => page.locator(`.mc-card[data-index="${i}"]`).boundingBox()));
  assert.ok(fourBoxes[1].x > fourBoxes[0].x + 100, "Row 1 col 2 right of col 1");
  assert.ok(fourBoxes[2].y > fourBoxes[0].y + fourBoxes[0].height * 0.7, "Row 2 below Row 1");
  assert.ok(fourBoxes[3].x > fourBoxes[2].x + 100, "Row 2 col 2 right of col 1");

  // Solo audio key 3 and 4 in 4-up mode
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press("3");
  await checkAudio([true, true, false, true]);
  await page.keyboard.press("4");
  await checkAudio([true, true, true, false]);

  // 9) Mobile viewport stacks cleanly in 1 column
  await page.setViewportSize({ width: 390, height: 844 });
  await page.click("#mc-drawer-toggle"); // collapse drawer
  const mobBoxes = await Promise.all([0, 1].map((i) => page.locator(`.mc-card[data-index="${i}"]`).boundingBox()));
  assert.ok(mobBoxes[1].y >= mobBoxes[0].y + mobBoxes[0].height - 2, `Mobile stacked: ${JSON.stringify(mobBoxes)}`);

  // 10) Existing single review page unaffected
  await page.goto(`${base}/review/${OPUS_V3}`);
  await page.waitForSelector("#player");

  assert.deepEqual(errors, [], `Console/page errors: ${errors.join("; ")}`);
  console.log("multi-compare-browser: ok");
} finally {
  await browser?.close();
  await runtime.mf.dispose();
}
