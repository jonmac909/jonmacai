// Standalone multi-video synchronized comparison: pure logic shared by Worker and client.
// No DOM, no network. Covered by test/multi-compare.test.mjs.

export const MAX_COMPARE_VIDEOS = 4;
export const DRIFT_THRESHOLD_SEC = 0.15;
export const PLAYBACK_RATES = [0.5, 1, 1.25, 1.5, 2];
export const SAFE_COMPARE_PARAMS = new Set(["v", "add", "l", "labels", "title"]);
const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{0,78}[a-z0-9])?$/;
const COMPARE_PATH_RE = /^\/review\/compare(?:\/([a-z0-9](?:[a-z0-9-]{0,78}[a-z0-9])?))?$/;

export const COMPARE_PRESETS = Object.freeze({
  "google-free-ai-agent": Object.freeze({
    slug: "google-free-ai-agent",
    title: "Google Just Released a FREE AI Agent",
    defaults: Object.freeze([
      Object.freeze({
        slug: "v3-google-just-released-a-free-ai-agent-and-its-2-v4",
        label: "MacFrames V3 · Claude Opus 5.5 High",
      }),
      Object.freeze({
        slug: "v3-google-just-released-a-free-ai-agent-neon-high-v1",
        label: "MacFrames V3 · Gemini 4 Neon High",
      }),
    ]),
    candidates: Object.freeze([
      Object.freeze({
        slug: "google-free-ai-agent-v1-opus-high",
        label: "MacFrames V1 · Claude Opus 5.5 High",
      }),
      Object.freeze({
        slug: "v3-google-just-released-a-free-ai-agent-blackbox-opus-v1",
        label: "MacFrames V3 · Blackbox Opus",
      }),
    ]),
  }),
});

export function isCompareSlug(value) {
  return typeof value === "string" && SLUG_RE.test(value);
}

export function extractSlugInput(raw) {
  const s = String(raw || "").trim();
  if (!s) return "";
  // Accept a pasted /review/<slug> path or full URL as well as a bare slug.
  const urlMatch = /(?:^|\/)review\/([a-z0-9-]+)(?:[/?#]|$)/i.exec(s);
  const candidate = (urlMatch ? urlMatch[1] : s).toLowerCase().trim();
  return candidate;
}

export function parseCsvTokens(raw) {
  if (!raw) return [];
  return String(raw).split(",").map((s) => s.trim()).filter(Boolean);
}

export function parseLabels(raw) {
  if (raw == null || raw === "") return [];
  return String(raw).split(",").map((s) => s.replace(/[\x00-\x1f\x7f]/g, "").trim().slice(0, 80));
}

export function cleanText(raw, max = 140) {
  return String(raw || "").replace(/[\x00-\x1f\x7f]/g, "").replace(/\s+/g, " ").trim().slice(0, max);
}

export function presetPool(preset) {
  if (!preset) return [];
  return [...preset.defaults, ...preset.candidates];
}

// Resolve a /review/compare or /review/compare/<preset> request into ordered slots (max 4) + preset candidate list.
export function resolveCompareRequest({ presetName = null, searchParams = new URLSearchParams() } = {}) {
  const params = searchParams instanceof URLSearchParams ? searchParams : new URLSearchParams(searchParams || "");
  const preset = presetName ? COMPARE_PRESETS[presetName] || null : null;
  if (presetName && !preset) {
    return { unknownPreset: true, presetName, preset: null, title: "Unknown compare preset", entries: [], pool: [] };
  }

  const pool = presetPool(preset);
  const knownLabels = new Map(pool.map((item) => [item.slug, item.label]));

  const explicitSlugs = parseCsvTokens(params.get("v"));
  const addSlugs = parseCsvTokens(params.get("add"));
  const labels = parseLabels(params.get("l") ?? params.get("labels"));

  const seen = new Set();
  const slugs = [];
  const pushUnique = (slug) => {
    const clean = String(slug || "").trim().toLowerCase();
    if (!clean || seen.has(clean) || slugs.length >= MAX_COMPARE_VIDEOS) return;
    seen.add(clean);
    slugs.push(clean);
  };

  if (explicitSlugs.length) {
    for (const s of explicitSlugs) pushUnique(s);
  } else if (preset) {
    for (const d of preset.defaults) pushUnique(d.slug);
  }
  for (const s of addSlugs) pushUnique(s);

  const entries = slugs.map((slug, index) => ({
    slug,
    label: labels[index] || knownLabels.get(slug) || "",
  }));

  const title = cleanText(params.get("title"), 140) || preset?.title || "Side-by-side compare";
  return { unknownPreset: false, presetName: preset?.slug || null, preset, title, entries, pool };
}

// Strict validator for safeNext on /review/compare and /review/compare/<preset> (with safe query string).
// Returns a normalized relative path+query string, or null if invalid / unsafe.
export function sanitizeCompareNext(value) {
  if (typeof value !== "string" || !value || value.length > 1024) return null;
  if (!value.startsWith("/review/compare")) return null;
  if (value.startsWith("//") || /[\\#\x00-\x1f\x7f]/.test(value)) return null;

  const qIdx = value.indexOf("?");
  const pathPart = qIdx === -1 ? value : value.slice(0, qIdx);
  const queryPart = qIdx === -1 ? "" : value.slice(qIdx + 1);
  if (pathPart.includes("//") || !COMPARE_PATH_RE.test(pathPart)) return null;

  if (!queryPart) return pathPart;
  if (queryPart.includes("?")) return null;

  const rawParams = new URLSearchParams(queryPart);
  const safe = new URLSearchParams();
  for (const [k, v] of rawParams.entries()) {
    if (!SAFE_COMPARE_PARAMS.has(k)) return null;
    if (v.length > 400 || /[<>\\\x00-\x1f\x7f]/.test(v)) return null;
    if (k === "v" || k === "add") {
      const tokens = parseCsvTokens(v);
      if (!tokens.length || tokens.length > MAX_COMPARE_VIDEOS || !tokens.every((t) => isCompareSlug(t))) return null;
      safe.set(k, tokens.join(","));
    } else {
      safe.set(k, v);
    }
  }

  const rebuilt = safe.toString() ? `${pathPart}?${safe.toString()}` : pathPart;
  try {
    const parsed = new URL(rebuilt, "https://jonmac.ai");
    if (parsed.origin !== "https://jonmac.ai" || parsed.pathname !== pathPart) return null;
  } catch {
    return null;
  }
  return rebuilt;
}

// Build the cleanest shareable URL for the current compare state.
export function buildCompareUrl({ basePath = "/review", preset = null, entries = [], title = "" } = {}) {
  const active = entries.slice(0, MAX_COMPARE_VIDEOS);
  const pool = presetPool(preset);
  const knownLabels = new Map(pool.map((x) => [x.slug, x.label]));
  const isCustomLabel = (e) => {
    if (!e?.label) return false;
    const def = knownLabels.get(e.slug) || e.title || e.slug;
    return e.label !== def;
  };
  const customLabelsParam = () => active.map((e) => (isCustomLabel(e) ? e.label : "")).join(",");

  if (preset) {
    const defaultSlugs = preset.defaults.map((d) => d.slug);
    const activeSlugs = active.map((e) => e.slug);
    const sameLabels = active.every((e) => !isCustomLabel(e));
    const customTitle = title && title !== preset.title ? title : "";

    const startsWithDefaults =
      activeSlugs.length >= defaultSlugs.length &&
      defaultSlugs.every((s, i) => activeSlugs[i] === s);

    if (startsWithDefaults && sameLabels) {
      const extras = activeSlugs.slice(defaultSlugs.length);
      const params = new URLSearchParams();
      if (extras.length) params.set("add", extras.join(","));
      if (customTitle) params.set("title", customTitle);
      const qs = params.toString();
      return `${basePath}/compare/${preset.slug}${qs ? `?${qs}` : ""}`;
    }

    const params = new URLSearchParams();
    if (activeSlugs.length) params.set("v", activeSlugs.join(","));
    if (!sameLabels) params.set("l", customLabelsParam());
    if (customTitle) params.set("title", customTitle);
    const qs = params.toString();
    return `${basePath}/compare/${preset.slug}${qs ? `?${qs}` : ""}`;
  }

  const params = new URLSearchParams();
  if (active.length) params.set("v", active.map((e) => e.slug).join(","));
  if (active.some(isCustomLabel)) params.set("l", customLabelsParam());
  if (title && title !== "Side-by-side compare") params.set("title", title);
  const qs = params.toString();
  return `${basePath}/compare${qs ? `?${qs}` : ""}`;
}

export function clampTime(seconds, duration) {
  const t = Math.max(0, Number(seconds) || 0);
  const d = Number(duration);
  if (Number.isFinite(d) && d > 0) return Math.min(t, d);
  return t;
}

export function formatClock(seconds) {
  const s = Math.max(0, Number(seconds) || 0);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = Math.floor(s % 60);
  const mm = String(m).padStart(2, "0");
  const ss = String(sec).padStart(2, "0");
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function resolveSoloAudio(count, requestedIndex) {
  const n = Math.max(0, Number(count) || 0);
  const active = Number.isInteger(requestedIndex) && requestedIndex >= 0 && requestedIndex < n ? requestedIndex : -1;
  return {
    soloIndex: active,
    muted: Array.from({ length: n }, (_, i) => i !== active),
  };
}

// Pick the clock master among playable videos: active solo audio player if playable and not ended,
// else first playable non-ended player, else first playable player.
export function pickMasterIndex(players, soloIndex = -1) {
  if (!Array.isArray(players) || !players.length) return -1;
  if (soloIndex >= 0 && soloIndex < players.length && players[soloIndex]?.playable && !players[soloIndex]?.ended) {
    return soloIndex;
  }
  const active = players.findIndex((p) => p?.playable && !p?.ended);
  if (active >= 0) return active;
  return players.findIndex((p) => p?.playable);
}

// Compute drift correction actions for all playable videos relative to masterIndex.
export function computeDriftActions({ players, masterIndex, threshold = DRIFT_THRESHOLD_SEC } = {}) {
  if (!Array.isArray(players) || masterIndex < 0 || !players[masterIndex]?.playable) return [];
  const masterTime = Math.max(0, Number(players[masterIndex].currentTime) || 0);
  return players.map((p, index) => {
    if (!p?.playable) return { index, role: "unavailable", delta: 0, resync: false, target: 0 };
    const duration = Number(p.duration);
    const target = clampTime(masterTime, duration);
    if (index === masterIndex) {
      return { index, role: "master", delta: 0, resync: false, target: masterTime };
    }
    const atEnd = Boolean(p.ended) && Number.isFinite(duration) && duration > 0 && masterTime >= duration - 0.15;
    if (atEnd) {
      return { index, role: "ended", delta: 0, resync: false, target: duration };
    }
    const delta = (Number(p.currentTime) || 0) - target;
    const resync = Math.abs(delta) > threshold;
    return {
      index,
      role: resync ? "resync" : "synced",
      delta: Math.round(delta * 1000) / 1000,
      resync,
      target,
    };
  });
}
