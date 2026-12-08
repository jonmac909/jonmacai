// Synchronized multi-video comparison engine (/review/compare and /review/compare/<preset>).
// Drives 2-4 HTML5 video players with unified transport, 250ms drift lock, buffering lock,
// instant solo audio switching, speed control, fullscreen, and collapsible version drawer.
import {
  DRIFT_THRESHOLD_SEC,
  MAX_COMPARE_VIDEOS,
  PLAYBACK_RATES,
  buildCompareUrl,
  clampTime,
  computeDriftActions,
  extractSlugInput,
  formatClock,
  isCompareSlug,
  pickMasterIndex,
  resolveSoloAudio,
} from "./multi-compare-core.js";

const dataEl = document.getElementById("mc-data");
if (!dataEl) throw new Error("Missing #mc-data payload");
const initial = JSON.parse(dataEl.textContent);

const gridEl = document.getElementById("mc-grid");
const countPillEl = document.getElementById("mc-count");
const playBtn = document.getElementById("mc-play");
const scrubEl = document.getElementById("mc-scrub");
const timeEl = document.getElementById("mc-time");
const muteAllBtn = document.getElementById("mc-mute-all");
const statusEl = document.getElementById("mc-status");
const drawerBtn = document.getElementById("mc-drawer-toggle");
const drawerEl = document.getElementById("mc-drawer");
const copyLinkBtn = document.getElementById("mc-copy-link");
const presetChipsEl = document.getElementById("mc-preset-chips");
const slotListEl = document.getElementById("mc-slot-list");
const addFormEl = document.getElementById("mc-add-form");
const addSlugEl = document.getElementById("mc-add-slug");
const addLabelEl = document.getElementById("mc-add-label");
const drawerMsgEl = document.getElementById("mc-drawer-msg");
const speedBtns = [...document.querySelectorAll("[data-speed]")];
const jumpBtns = [...document.querySelectorAll("[data-jump]")];

const state = {
  title: initial.title || "Side-by-side compare",
  preset: initial.preset || null,
  basePath: initial.basePath || "/review",
  apiBase: initial.apiBase || "/api/review",
  items: Array.isArray(initial.videos) ? initial.videos.map((v) => ({ ...v })) : [],
  candidates: Array.isArray(initial.candidates) ? initial.candidates.map((c) => ({ ...c })) : [],
  players: [],
  soloIndex: -1,
  lastSoloIndex: 0,
  rate: 1,
  wantPlaying: false,
  bufferingPause: false,
  seeking: false,
  scrubbing: false,
  playToken: 0,
  syncTimer: null,
  rafId: null,
  resyncCount: 0,
};

function safePath(url) {
  return typeof url === "string" && url.startsWith("/") && !url.startsWith("//") && !url.startsWith("/\\") ? url : "";
}

function playablePlayers() {
  return state.players.filter((p) => p.video && !p.errored);
}

function snapshots() {
  return state.players.map((p) => ({
    playable: Boolean(p.video && !p.errored),
    duration: p.video ? p.video.duration : NaN,
    currentTime: p.video ? p.video.currentTime : 0,
    readyState: p.video ? p.video.readyState : 0,
    paused: p.video ? p.video.paused : true,
    ended: p.video ? p.video.ended : false,
  }));
}

function maxDuration() {
  let max = 0;
  for (const p of playablePlayers()) {
    const d = Number.isFinite(p.video.duration) && p.video.duration > 0 ? p.video.duration : Number(p.item.duration);
    if (Number.isFinite(d) && d > max) max = d;
  }
  return max;
}

function masterPlayer() {
  const idx = pickMasterIndex(snapshots(), state.soloIndex);
  return idx >= 0 ? state.players[idx] : null;
}

function currentMasterTime() {
  const m = masterPlayer();
  return m?.video ? Math.max(0, m.video.currentTime || 0) : 0;
}

function setStatus(text) {
  if (statusEl) statusEl.textContent = text;
}

function setDrawerMessage(text, isError = false) {
  if (!drawerMsgEl) return;
  drawerMsgEl.textContent = text;
  drawerMsgEl.classList.toggle("is-error", Boolean(isError));
}

function updatePlayButton() {
  if (!playBtn) return;
  const playing = state.wantPlaying;
  playBtn.textContent = playing ? "Pause together" : "Play together";
  playBtn.setAttribute("aria-pressed", String(playing));
  playBtn.disabled = playablePlayers().length === 0;
}

function updateClockUI() {
  const dur = maxDuration();
  const cur = currentMasterTime();
  if (scrubEl) {
    scrubEl.max = String(dur > 0 ? dur : 1);
    scrubEl.disabled = playablePlayers().length === 0;
    if (!state.scrubbing) scrubEl.value = String(Math.min(cur, dur > 0 ? dur : 1));
  }
  if (timeEl) {
    timeEl.textContent = `${formatClock(cur)} / ${formatClock(dur)}`;
  }
}

function applyRate() {
  for (const p of playablePlayers()) {
    if (p.video.defaultPlaybackRate !== state.rate) p.video.defaultPlaybackRate = state.rate;
    if (p.video.playbackRate !== state.rate) p.video.playbackRate = state.rate;
  }
  for (const btn of speedBtns) {
    const val = Number(btn.dataset.speed);
    btn.setAttribute("aria-pressed", String(val === state.rate));
  }
}

function applyAudio() {
  // Ensure soloIndex points to a playable player or -1.
  if (state.soloIndex >= 0 && (!state.players[state.soloIndex]?.video || state.players[state.soloIndex]?.errored)) {
    state.soloIndex = state.players.findIndex((p) => p.video && !p.errored);
  }
  const { soloIndex, muted } = resolveSoloAudio(state.players.length, state.soloIndex);
  state.soloIndex = soloIndex;
  if (soloIndex >= 0) state.lastSoloIndex = soloIndex;

  for (let i = 0; i < state.players.length; i++) {
    const p = state.players[i];
    const isSolo = i === soloIndex && Boolean(p.video && !p.errored);
    if (p.video) {
      p.video.muted = muted[i];
    }
    p.card.classList.toggle("is-audio-solo", isSolo);
    if (p.audioBtn) {
      p.audioBtn.setAttribute("aria-pressed", String(isSolo));
      p.audioBtn.classList.toggle("mc-audio-active", isSolo);
      p.audioBtn.textContent = isSolo ? `Audio ON · ${i + 1}` : `Audio · ${i + 1}`;
      p.audioBtn.disabled = !p.video || p.errored;
    }
  }

  if (muteAllBtn) {
    const allMuted = soloIndex < 0;
    muteAllBtn.setAttribute("aria-pressed", String(allMuted));
    if (allMuted) {
      muteAllBtn.textContent = "Unmute (M)";
    } else {
      const label = state.items[soloIndex]?.label || `Video ${soloIndex + 1}`;
      const shortLabel = label.length > 26 ? `${label.slice(0, 25)}…` : label;
      muteAllBtn.textContent = `Mute all (M) · #${soloIndex + 1} ${shortLabel}`;
    }
  }
}

function soloVideo(index) {
  if (index < 0 || index >= state.players.length) return;
  const target = state.players[index];
  if (!target?.video || target.errored) return;
  state.soloIndex = index;
  applyAudio();
  if (state.wantPlaying && !state.bufferingPause) {
    runDriftCheck();
  }
}

function toggleMuteAll() {
  if (state.soloIndex >= 0) {
    state.lastSoloIndex = state.soloIndex;
    state.soloIndex = -1;
  } else {
    const candidate = state.players[state.lastSoloIndex]?.video && !state.players[state.lastSoloIndex]?.errored
      ? state.lastSoloIndex
      : state.players.findIndex((p) => p.video && !p.errored);
    state.soloIndex = candidate;
  }
  applyAudio();
}

function setBadge(slot, stateName, text) {
  if (!slot?.syncBadge) return;
  slot.syncBadge.dataset.state = stateName;
  slot.syncBadge.textContent = text;
}

function stopLoops() {
  if (state.syncTimer !== null) {
    clearInterval(state.syncTimer);
    state.syncTimer = null;
  }
  if (state.rafId !== null) {
    cancelAnimationFrame(state.rafId);
    state.rafId = null;
  }
}

function startLoops() {
  stopLoops();
  state.syncTimer = setInterval(() => {
    if (state.wantPlaying && !state.bufferingPause && !state.scrubbing) {
      runDriftCheck();
    }
  }, 250);
  const tick = () => {
    updateClockUI();
    if (state.wantPlaying) {
      state.rafId = requestAnimationFrame(tick);
    } else {
      state.rafId = null;
    }
  };
  state.rafId = requestAnimationFrame(tick);
}

function runDriftCheck() {
  const snaps = snapshots();
  const masterIdx = pickMasterIndex(snaps, state.soloIndex);
  if (masterIdx < 0) return;

  const actions = computeDriftActions({ players: snaps, masterIndex: masterIdx, threshold: DRIFT_THRESHOLD_SEC });
  let anyResync = false;

  for (const act of actions) {
    const slot = state.players[act.index];
    if (!slot) continue;
    if (act.role === "unavailable") {
      setBadge(slot, "unavailable", "Unavailable");
    } else if (slot.waiting && state.bufferingPause) {
      setBadge(slot, "buffering", "Buffering");
    } else if (act.role === "master") {
      setBadge(slot, "master", "Master");
    } else if (act.role === "ended") {
      setBadge(slot, "ended", "Ended");
    } else if (act.role === "resync") {
      anyResync = true;
      if (slot.video && !slot.video.seeking) {
        try {
          slot.video.currentTime = act.target;
        } catch {}
        state.resyncCount += 1;
        if (gridEl) gridEl.dataset.resyncs = String(state.resyncCount);
        if (state.wantPlaying && !state.bufferingPause && slot.video.paused && !slot.video.ended) {
          slot.video.play().catch(() => {});
        }
      }
      setBadge(slot, "resync", "Resyncing");
    } else {
      const text = Math.abs(act.delta) < 0.03 ? "Synced" : `${act.delta >= 0 ? "+" : ""}${act.delta.toFixed(2)}s`;
      setBadge(slot, "synced", text);
    }
  }

  if (state.wantPlaying && !state.bufferingPause) {
    setStatus(anyResync ? "Re-locking sync…" : "Playing · Synced");
  }
}

function waitForReady(slots, token, timeoutMs = 4000) {
  const pending = slots.filter((p) => p.video && !p.errored && p.video.readyState < 2);
  if (!pending.length) return Promise.resolve();
  return new Promise((resolve) => {
    let done = false;
    const cleanups = [];
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      for (const fn of cleanups) fn();
      resolve();
    };
    const check = () => {
      if (token !== state.playToken || !state.wantPlaying) return finish();
      if (pending.every((p) => !p.video || p.errored || p.video.readyState >= 2)) finish();
    };
    for (const p of pending) {
      const onEvent = () => check();
      p.video.addEventListener("loadeddata", onEvent);
      p.video.addEventListener("canplay", onEvent);
      p.video.addEventListener("error", onEvent);
      cleanups.push(() => {
        p.video?.removeEventListener("loadeddata", onEvent);
        p.video?.removeEventListener("canplay", onEvent);
        p.video?.removeEventListener("error", onEvent);
      });
    }
    const timer = setTimeout(finish, timeoutMs);
    check();
  });
}

function pauseAll({ keepWantPlaying = false, statusText = "Paused" } = {}) {
  if (!keepWantPlaying) {
    state.playToken += 1;
    state.wantPlaying = false;
    state.bufferingPause = false;
  }
  stopLoops();
  for (const p of playablePlayers()) {
    if (!p.video.paused) p.video.pause();
  }
  updatePlayButton();
  updateClockUI();
  setStatus(statusText);
}

async function playAll() {
  const playable = playablePlayers();
  if (!playable.length) return;

  const token = ++state.playToken;
  state.wantPlaying = true;
  state.bufferingPause = false;
  updatePlayButton();
  applyAudio();
  applyRate();

  // If every playable video is at its end, restart from 0 together.
  const allEnded = playable.every((p) => p.video.ended || (Number.isFinite(p.video.duration) && p.video.duration > 0 && p.video.currentTime >= p.video.duration - 0.1));
  if (allEnded) {
    for (const p of playable) {
      try { p.video.currentTime = 0; } catch {}
    }
  }

  if (playable.some((p) => p.video.readyState < 2)) {
    setStatus("Loading frames…");
    await waitForReady(playable, token);
  }
  if (token !== state.playToken || !state.wantPlaying) return;

  // Align every follower to the master timestamp before calling play() together.
  const targetTime = currentMasterTime();
  state.seeking = true;
  for (const p of playable) {
    const clamped = clampTime(targetTime, p.video.duration);
    if (Math.abs((p.video.currentTime || 0) - clamped) > 0.04) {
      try { p.video.currentTime = clamped; } catch {}
    }
  }
  state.seeking = false;

  const targets = playable.filter((p) => !(Number.isFinite(p.video.duration) && p.video.duration > 0 && targetTime >= p.video.duration - 0.08));
  const toStart = targets.length ? targets : playable;

  const results = await Promise.allSettled(toStart.map((p) => p.video.play()));
  if (token !== state.playToken || !state.wantPlaying) return;

  const blocked = results.some((r) => r.status === "rejected" && r.reason?.name === "NotAllowedError");
  if (blocked && state.soloIndex >= 0) {
    // Autoplay policy blocked unmuted play: mute all cleanly and start together without error.
    state.soloIndex = -1;
    applyAudio();
    const retry = await Promise.allSettled(toStart.map((p) => p.video.play()));
    if (token !== state.playToken || !state.wantPlaying) return;
    if (retry.some((r) => r.status === "fulfilled")) {
      startLoops();
      runDriftCheck();
      setStatus("Autoplay muted: click an Audio button to unmute");
      return;
    }
  }

  if (results.every((r) => r.status === "rejected")) {
    pauseAll({ statusText: "Playback could not start" });
    return;
  }

  startLoops();
  runDriftCheck();
  setStatus("Playing · Synced");
}

function togglePlay() {
  if (state.wantPlaying) pauseAll();
  else playAll();
}

function seekAll(targetTime) {
  const playable = playablePlayers();
  if (!playable.length) return;
  const dur = maxDuration();
  const clampedGlobal = clampTime(targetTime, dur);

  state.seeking = true;
  for (const p of playable) {
    const t = clampTime(clampedGlobal, p.video.duration);
    try {
      p.video.currentTime = t;
    } catch {}
    if (state.wantPlaying && !state.bufferingPause && p.video.paused && (!Number.isFinite(p.video.duration) || t < p.video.duration - 0.1)) {
      p.video.play().catch(() => {});
    }
  }
  state.seeking = false;
  updateClockUI();
  if (state.wantPlaying && !state.bufferingPause) {
    runDriftCheck();
  } else {
    const snaps = snapshots();
    const masterIdx = pickMasterIndex(snaps, state.soloIndex);
    for (const p of state.players) {
      if (!p.video || p.errored) continue;
      setBadge(p, p.index === masterIdx ? "master" : "synced", p.index === masterIdx ? "Master" : "Synced");
    }
  }
}

function handleWaiting(slot) {
  if (!state.wantPlaying || state.seeking || slot.video.seeking || slot.video.ended) return;
  // Genuine network stall means the player has run out of buffered future frames (readyState < 3).
  if (slot.video.readyState >= 3) return;
  slot.waiting = true;
  setBadge(slot, "buffering", "Buffering");
  if (!state.bufferingPause) {
    state.bufferingPause = true;
    stopLoops();
    for (const p of playablePlayers()) {
      if (p !== slot && !p.video.paused) p.video.pause();
    }
    setStatus("Buffering…");
  }
}

function handleBufferReady(slot) {
  if (slot.video.readyState >= 3) {
    slot.waiting = false;
  }
  if (!state.wantPlaying || !state.bufferingPause) return;
  const active = playablePlayers().filter((p) => !p.video.ended);
  if (active.length && active.every((p) => p.video.readyState >= 3 && !p.waiting)) {
    state.bufferingPause = false;
    const target = currentMasterTime();
    state.seeking = true;
    for (const p of active) {
      const clamped = clampTime(target, p.video.duration);
      if (Math.abs((p.video.currentTime || 0) - clamped) > 0.05) {
        try { p.video.currentTime = clamped; } catch {}
      }
    }
    state.seeking = false;
    applyAudio();
    applyRate();
    Promise.allSettled(active.map((p) => p.video.play())).then(() => {
      if (!state.wantPlaying || state.bufferingPause) return;
      startLoops();
      runDriftCheck();
      setStatus("Playing · Synced");
    });
  }
}

function requestCardFullscreen(slot) {
  const video = slot.video;
  const stage = slot.stage;
  if (!video && !stage) return;
  if (document.fullscreenElement && (document.fullscreenElement === video || document.fullscreenElement === stage)) {
    document.exitFullscreen?.().catch(() => {});
    return;
  }
  if (video?.requestFullscreen) {
    video.requestFullscreen().catch(() => stage?.requestFullscreen?.().catch(() => {}));
  } else if (stage?.requestFullscreen) {
    stage.requestFullscreen().catch(() => {});
  } else if (video?.webkitEnterFullscreen) {
    video.webkitEnterFullscreen();
  }
}

function wireSlotEvents(slot, savedTime = 0) {
  const { video, stage, audioBtn, fsBtn } = slot;
  if (audioBtn) {
    audioBtn.addEventListener("click", () => soloVideo(slot.index));
  }
  if (fsBtn) {
    fsBtn.addEventListener("click", () => requestCardFullscreen(slot));
  }
  if (!video) return;

  video.addEventListener("click", () => togglePlay());
  const applyMeta = () => {
    if (stage && video.videoWidth > 0 && video.videoHeight > 0) {
      stage.style.setProperty("--ar", String(Math.round((video.videoWidth / video.videoHeight) * 1e5) / 1e5));
    }
    applyRate();
    if (savedTime > 0 && !state.wantPlaying && Math.abs((video.currentTime || 0) - clampTime(savedTime, video.duration)) > 0.1) {
      try { video.currentTime = clampTime(savedTime, video.duration); } catch {}
    }
    updateClockUI();
    updatePlayButton();
  };
  video.addEventListener("loadedmetadata", applyMeta);
  if (video.readyState >= 1) applyMeta();
  video.addEventListener("waiting", () => handleWaiting(slot));
  video.addEventListener("stalled", () => {
    if (video.readyState < 3) handleWaiting(slot);
  });
  video.addEventListener("canplay", () => handleBufferReady(slot));
  video.addEventListener("canplaythrough", () => handleBufferReady(slot));
  video.addEventListener("playing", () => handleBufferReady(slot));
  video.addEventListener("seeked", () => handleBufferReady(slot));
  video.addEventListener("ended", () => {
    setBadge(slot, "ended", "Ended");
    const playable = playablePlayers();
    if (state.wantPlaying && playable.length && playable.every((p) => p.video.ended)) {
      pauseAll({ statusText: "Finished" });
    }
  });
  const onError = () => {
    slot.errored = true;
    slot.waiting = false;
    setBadge(slot, "unavailable", "Load error");
    applyAudio();
    updatePlayButton();
    if (playablePlayers().length === 0) {
      if (state.wantPlaying) pauseAll({ statusText: "Load error" });
    } else {
      handleBufferReady(slot);
    }
  };
  video.addEventListener("error", onError);
  if (video.error) onError();
}

function createCardElement(item, index, isSolo) {
  const card = document.createElement("article");
  card.className = `mc-card${isSolo ? " is-audio-solo" : ""}`;
  card.dataset.index = String(index);
  card.dataset.slug = item.slug;

  const head = document.createElement("header");
  head.className = "mc-card-head";

  const idWrap = document.createElement("div");
  idWrap.className = "mc-card-id";

  const numBadge = document.createElement("span");
  numBadge.className = "mc-slot-num";
  numBadge.textContent = String(index + 1);

  const titleEl = document.createElement("span");
  titleEl.className = "mc-card-title";
  titleEl.textContent = item.label || item.title || item.slug;
  titleEl.title = item.label || item.title || item.slug;

  idWrap.append(numBadge, titleEl);

  const syncBadge = document.createElement("span");
  syncBadge.className = "mc-sync-badge";
  const playable = Boolean(item.exists && safePath(item.video_url));
  syncBadge.dataset.state = playable ? (isSolo ? "master" : "synced") : "unavailable";
  syncBadge.textContent = playable ? (isSolo ? "Master" : "Ready") : "Unavailable";

  head.append(idWrap, syncBadge);

  const stage = document.createElement("div");
  stage.className = "mc-stage";
  if (Number(item.video_w) > 0 && Number(item.video_h) > 0) {
    stage.style.setProperty("--ar", String(Math.round((Number(item.video_w) / Number(item.video_h)) * 1e5) / 1e5));
  }

  let video = null;
  if (playable) {
    video = document.createElement("video");
    video.playsInline = true;
    video.setAttribute("webkit-playsinline", "");
    video.preload = "metadata";
    video.muted = !isSolo;
    if (!isSolo) video.setAttribute("muted", "");
    video.playbackRate = state.rate;
    video.src = `${safePath(item.video_url)}#t=0.001`;
    video.setAttribute("aria-label", item.label || item.title || item.slug);
    stage.append(video);
  } else {
    const missing = document.createElement("div");
    missing.className = "mc-missing";
    const strong = document.createElement("strong");
    strong.textContent = item.reason || "Not published yet";
    const code = document.createElement("code");
    code.textContent = item.slug;
    missing.append(strong, code);
    stage.append(missing);
  }

  const foot = document.createElement("footer");
  foot.className = "mc-card-foot";

  const controls = document.createElement("div");
  controls.className = "mc-card-controls";

  const audioBtn = document.createElement("button");
  audioBtn.type = "button";
  audioBtn.className = `mc-btn mc-audio-btn${isSolo ? " mc-audio-active" : ""}`;
  audioBtn.setAttribute("aria-pressed", String(isSolo));
  audioBtn.textContent = isSolo ? `Audio ON · ${index + 1}` : `Audio · ${index + 1}`;
  audioBtn.disabled = !playable;

  const fsBtn = document.createElement("button");
  fsBtn.type = "button";
  fsBtn.className = "mc-btn mc-fs-btn";
  fsBtn.textContent = "Fullscreen";
  fsBtn.disabled = !playable;

  controls.append(audioBtn, fsBtn);
  foot.append(controls);

  if (playable && safePath(item.review_url)) {
    const link = document.createElement("a");
    link.className = "mc-review-link";
    link.href = safePath(item.review_url);
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = "Review & comment ↗";
    foot.append(link);
  }

  card.append(head, stage, foot);
  return { index, item, card, stage, video, syncBadge, audioBtn, fsBtn, waiting: false, errored: !playable };
}

function hydrateExistingCards() {
  const cards = [...gridEl.querySelectorAll(".mc-card")];
  if (cards.length !== state.items.length || !cards.length) {
    renderGrid(0);
    return;
  }
  state.players = cards.map((card, index) => {
    const item = state.items[index];
    const video = card.querySelector("video");
    const stage = card.querySelector(".mc-stage");
    const syncBadge = card.querySelector(".mc-sync-badge");
    const audioBtn = card.querySelector(".mc-audio-btn");
    const fsBtn = card.querySelector(".mc-fs-btn");
    const slot = { index, item, card, stage, video, syncBadge, audioBtn, fsBtn, waiting: false, errored: !video || Boolean(video.error) };
    wireSlotEvents(slot, 0);
    return slot;
  });
  state.soloIndex = state.players.findIndex((p) => p.video && !p.errored);
  if (state.soloIndex >= 0) state.lastSoloIndex = state.soloIndex;
  updateCountPill();
  applyAudio();
  applyRate();
  updatePlayButton();
  updateClockUI();
}

function renderGrid(savedTime = 0) {
  pauseAll({ statusText: "Ready" });
  for (const p of state.players) {
    if (p.video) {
      p.video.pause();
      p.video.removeAttribute("src");
      p.video.load();
    }
  }
  gridEl.replaceChildren();
  gridEl.dataset.count = String(state.items.length);

  if (!state.items.length) {
    const empty = document.createElement("div");
    empty.className = "mc-empty";
    const strong = document.createElement("strong");
    strong.textContent = initial.notFoundPreset
      ? `Preset "${initial.notFoundPreset}" was not found.`
      : "No videos selected yet.";
    const p = document.createElement("p");
    p.className = "muted";
    p.textContent = "Open Versions above to pick or paste 2 to 4 review slugs.";
    empty.append(strong, p);
    gridEl.append(empty);
    state.players = [];
    state.soloIndex = -1;
    updateCountPill();
    applyAudio();
    updatePlayButton();
    updateClockUI();
    return;
  }

  // Keep previous solo video selected if still present, else first playable video.
  const firstPlayable = state.items.findIndex((it) => it.exists && safePath(it.video_url));
  if (state.soloIndex < 0 || state.soloIndex >= state.items.length || !state.items[state.soloIndex]?.exists) {
    state.soloIndex = firstPlayable;
  }

  state.players = state.items.map((item, index) => {
    const isSolo = index === state.soloIndex && Boolean(item.exists && safePath(item.video_url));
    const slot = createCardElement(item, index, isSolo);
    gridEl.append(slot.card);
    wireSlotEvents(slot, savedTime);
    return slot;
  });

  updateCountPill();
  applyAudio();
  applyRate();
  updatePlayButton();
  updateClockUI();
}

function updateCountPill() {
  if (!countPillEl) return;
  const n = state.items.length;
  countPillEl.textContent = `${n} video${n === 1 ? "" : "s"}`;
}

function syncBrowserUrl() {
  const nextUrl = buildCompareUrl({
    basePath: state.basePath,
    preset: state.preset,
    entries: state.items,
    title: state.title,
  });
  try {
    window.history.replaceState(null, "", nextUrl);
  } catch {}
  return nextUrl;
}

async function lookupSlug(slug) {
  const res = await fetch(`${state.apiBase}/compare/lookup?slugs=${encodeURIComponent(slug)}`, { credentials: "same-origin" });
  if (!res.ok) throw new Error(`Lookup failed (${res.status})`);
  const body = await res.json();
  return body.videos?.[0] || null;
}

function renderDrawer() {
  if (presetChipsEl) {
    presetChipsEl.replaceChildren();
    if (!state.candidates.length) {
      presetChipsEl.closest(".mc-drawer-section")?.setAttribute("hidden", "");
    } else {
      presetChipsEl.closest(".mc-drawer-section")?.removeAttribute("hidden");
      const activeSlugs = new Set(state.items.map((it) => it.slug));
      for (const cand of state.candidates) {
        const isActive = activeSlugs.has(cand.slug);
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = `mc-chip-btn${isActive ? " is-active" : ""}${cand.exists ? "" : " is-pending"}`;
        btn.dataset.candidateSlug = cand.slug;
        btn.setAttribute("aria-pressed", String(isActive));

        const dot = document.createElement("span");
        dot.className = `mc-dot ${cand.exists ? "mc-dot-ready" : "mc-dot-building"}`;

        const text = document.createElement("span");
        text.textContent = cand.label || cand.slug;

        const tag = document.createElement("span");
        tag.className = "mc-chip-tag";
        tag.textContent = isActive ? "Shown" : cand.exists ? "Add" : "Building";

        btn.append(dot, text, tag);
        btn.addEventListener("click", () => toggleCandidate(cand));
        presetChipsEl.append(btn);
      }
    }
  }

  if (slotListEl) {
    slotListEl.replaceChildren();
    state.items.forEach((item, index) => {
      const pill = document.createElement("div");
      pill.className = "mc-slot-pill";

      const label = document.createElement("span");
      label.textContent = `${index + 1}. ${item.label || item.title || item.slug}`;

      const leftBtn = document.createElement("button");
      leftBtn.type = "button";
      leftBtn.textContent = "←";
      leftBtn.title = "Move earlier";
      leftBtn.disabled = index === 0;
      leftBtn.addEventListener("click", () => moveItem(index, index - 1));

      const rightBtn = document.createElement("button");
      rightBtn.type = "button";
      rightBtn.textContent = "→";
      rightBtn.title = "Move later";
      rightBtn.disabled = index === state.items.length - 1;
      rightBtn.addEventListener("click", () => moveItem(index, index + 1));

      const rmBtn = document.createElement("button");
      rmBtn.type = "button";
      rmBtn.textContent = "×";
      rmBtn.title = "Remove video";
      rmBtn.setAttribute("aria-label", `Remove ${item.label || item.slug}`);
      rmBtn.addEventListener("click", () => removeItem(index));

      pill.append(label, leftBtn, rightBtn, rmBtn);
      slotListEl.append(pill);
    });
  }
}

async function toggleCandidate(cand) {
  setDrawerMessage("");
  const idx = state.items.findIndex((it) => it.slug === cand.slug);
  if (idx >= 0) {
    removeItem(idx);
    return;
  }
  if (state.items.length >= MAX_COMPARE_VIDEOS) {
    setDrawerMessage(`Up to ${MAX_COMPARE_VIDEOS} videos can be compared at once. Remove one first.`, true);
    return;
  }
  const savedTime = currentMasterTime();
  let item = cand;
  if (!cand.exists || !cand.video_url) {
    setDrawerMessage(`Checking ${cand.label || cand.slug}…`);
    try {
      const fresh = await lookupSlug(cand.slug);
      if (fresh?.exists && fresh.video_url) {
        Object.assign(cand, fresh, { label: cand.label || fresh.title || cand.slug });
        item = cand;
        setDrawerMessage(`${cand.label} is live and added.`);
      } else {
        setDrawerMessage(`${cand.label || cand.slug} is still building (not published yet).`);
        return;
      }
    } catch {
      setDrawerMessage("Could not check video status right now.", true);
      return;
    }
    if (state.items.some((it) => it.slug === cand.slug) || state.items.length >= MAX_COMPARE_VIDEOS) return;
  }
  state.items.push({ ...item, label: cand.label || item.title || item.slug });
  renderGrid(savedTime);
  renderDrawer();
  syncBrowserUrl();
}

function moveItem(from, to) {
  if (to < 0 || to >= state.items.length || from === to) return;
  const savedTime = currentMasterTime();
  const soloSlug = state.soloIndex >= 0 ? state.items[state.soloIndex]?.slug : null;
  const [moved] = state.items.splice(from, 1);
  state.items.splice(to, 0, moved);
  state.soloIndex = soloSlug ? state.items.findIndex((it) => it.slug === soloSlug) : -1;
  renderGrid(savedTime);
  renderDrawer();
  syncBrowserUrl();
}

function removeItem(index) {
  if (index < 0 || index >= state.items.length) return;
  const savedTime = currentMasterTime();
  const soloSlug = state.soloIndex >= 0 ? state.items[state.soloIndex]?.slug : null;
  state.items.splice(index, 1);
  state.soloIndex = soloSlug ? state.items.findIndex((it) => it.slug === soloSlug) : -1;
  renderGrid(savedTime);
  renderDrawer();
  syncBrowserUrl();
}

async function handleAddForm(event) {
  event.preventDefault();
  setDrawerMessage("");
  if (state.items.length >= MAX_COMPARE_VIDEOS) {
    setDrawerMessage(`Maximum ${MAX_COMPARE_VIDEOS} videos reached. Remove one first.`, true);
    return;
  }
  const slug = extractSlugInput(addSlugEl?.value);
  const customLabel = (addLabelEl?.value || "").trim().slice(0, 80);
  if (!isCompareSlug(slug)) {
    setDrawerMessage("Enter a valid review slug (lowercase letters, numbers, and dashes).", true);
    return;
  }
  if (state.items.some((it) => it.slug === slug)) {
    setDrawerMessage("That video is already in the grid.", true);
    return;
  }
  setDrawerMessage(`Loading ${slug}…`);
  try {
    const found = await lookupSlug(slug);
    if (!found || !found.exists) {
      setDrawerMessage(`No published review video found for "${slug}".`, true);
      return;
    }
    if (state.items.some((it) => it.slug === slug)) {
      setDrawerMessage("That video is already in the grid.", true);
      return;
    }
    if (state.items.length >= MAX_COMPARE_VIDEOS) {
      setDrawerMessage(`Maximum ${MAX_COMPARE_VIDEOS} videos reached. Remove one first.`, true);
      return;
    }
    const savedTime = currentMasterTime();
    state.items.push({ ...found, label: customLabel || found.title || found.slug });
    if (addSlugEl) addSlugEl.value = "";
    if (addLabelEl) addLabelEl.value = "";
    renderGrid(savedTime);
    renderDrawer();
    syncBrowserUrl();
    setDrawerMessage(`Added ${found.title || found.slug}.`);
  } catch {
    setDrawerMessage("Lookup failed. Check your connection and try again.", true);
  }
}

function toggleDrawer(force) {
  if (!drawerEl || !drawerBtn) return;
  const open = typeof force === "boolean" ? force : drawerEl.hidden;
  drawerEl.hidden = !open;
  drawerBtn.setAttribute("aria-expanded", String(open));
}

async function copyShareLink() {
  const rel = syncBrowserUrl();
  const full = new URL(rel, window.location.origin).href;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(full);
    } else {
      const ta = document.createElement("textarea");
      ta.value = full;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.append(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
    }
    if (copyLinkBtn) {
      copyLinkBtn.textContent = "Copied";
      setTimeout(() => { copyLinkBtn.textContent = "Copy link"; }, 1800);
    }
  } catch {
    setStatus("Copy link failed. Copy from the address bar.");
  }
}

// Event wiring
playBtn?.addEventListener("click", () => togglePlay());
muteAllBtn?.addEventListener("click", () => toggleMuteAll());
drawerBtn?.addEventListener("click", () => toggleDrawer());
copyLinkBtn?.addEventListener("click", () => copyShareLink());
addFormEl?.addEventListener("submit", handleAddForm);

for (const btn of jumpBtns) {
  btn.addEventListener("click", () => {
    const delta = Number(btn.dataset.jump) || 0;
    seekAll(currentMasterTime() + delta);
  });
}

for (const btn of speedBtns) {
  btn.addEventListener("click", () => {
    const rate = Number(btn.dataset.speed);
    if (!PLAYBACK_RATES.includes(rate)) return;
    state.rate = rate;
    applyRate();
  });
}

scrubEl?.addEventListener("pointerdown", () => { state.scrubbing = true; });
const endScrub = () => { state.scrubbing = false; };
scrubEl?.addEventListener("pointerup", endScrub);
window.addEventListener("pointerup", endScrub);
window.addEventListener("pointercancel", endScrub);
scrubEl?.addEventListener("input", () => {
  seekAll(Number(scrubEl.value) || 0);
});
scrubEl?.addEventListener("change", () => {
  state.scrubbing = false;
  seekAll(Number(scrubEl.value) || 0);
});

document.addEventListener("keydown", (event) => {
  if (event.metaKey || event.ctrlKey || event.altKey) return;
  const target = event.target instanceof Element ? event.target : null;
  if (target?.closest("input, textarea, select, [contenteditable]")) return;

  if (event.code === "Space") {
    // Do not double-trigger Space when a button or link already has keyboard focus.
    if (event.repeat || target?.closest("button, a")) return;
    event.preventDefault();
    togglePlay();
    return;
  }
  if (event.key === "ArrowLeft") {
    event.preventDefault();
    seekAll(currentMasterTime() - 5);
    return;
  }
  if (event.key === "ArrowRight") {
    event.preventDefault();
    seekAll(currentMasterTime() + 5);
    return;
  }
  if (event.key >= "1" && event.key <= "4") {
    const idx = Number(event.key) - 1;
    if (idx < state.players.length && state.players[idx]?.video && !state.players[idx]?.errored) {
      event.preventDefault();
      soloVideo(idx);
    }
    return;
  }
  if (event.key === "m" || event.key === "M") {
    if (event.repeat) return;
    event.preventDefault();
    toggleMuteAll();
  }
});

// Boot cleanly from server-rendered cards; open drawer automatically only if empty.
hydrateExistingCards();
renderDrawer();
if (!state.items.length) toggleDrawer(true);
