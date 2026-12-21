/* =========================================================
   ROKID GLASS — MINIMALIST LIGHT KEYNOTE DECK ENGINE
   ========================================================= */

(() => {
  "use strict";

  const STAGE_W = 1440;
  const STAGE_H = 810;

  const stage = document.getElementById("stage");
  const slides = Array.from(document.querySelectorAll(".slide"));
  const chromeCounter = document.getElementById("chrome-counter");
  const chapters = document.getElementById("chapters");
  const prevButton = document.getElementById("btn-prev");
  const nextButton = document.getElementById("btn-next");

  let current = 0;
  const cleanups = new Map();

  function findSlideIndex(label) {
    const idx = slides.findIndex(s => s.dataset.label === label);
    if (idx < 0) throw new Error(`Slide not found: ${label}`);
    return idx;
  }

  /* ---------- 1. Responsive 16:9 Scaling & HiDPI Canvas Helper ---------- */
  function fitStage() {
    const scale = Math.min(window.innerWidth / STAGE_W, window.innerHeight / STAGE_H);
    stage.style.transform = `scale(${scale})`;
    if (slides[current].dataset.label === "Model Training") drawS11();
  }
  window.addEventListener("resize", fitStage);
  fitStage();

  function sizeCanvas(canvas, ctx) {
    const W = canvas.clientWidth;
    const H = canvas.clientHeight;
    const rect = canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const bw = Math.max(1, Math.round(rect.width * dpr));
    const bh = Math.max(1, Math.round(rect.height * dpr));
    if (canvas.width !== bw || canvas.height !== bh) {
      canvas.width = bw;
      canvas.height = bh;
    }
    ctx.setTransform(bw / W, 0, 0, bh / H, 0, 0);
    return { W, H };
  }

  function safePlay(video) {
    video.play().catch(err => {
      if (err.name !== "AbortError") console.error("Video playback failed:", err);
    });
  }

  /* ---------- 2. Navigation ---------- */
  const chapterButtons = slides.map((slide, i) => {
    const button = document.createElement("button");
    button.className = "chapter";
    const number = document.createElement("span");
    number.className = "mono";
    number.textContent = String(i + 1).padStart(2, "0");
    button.append(number, slide.dataset.chapter ?? slide.dataset.label);
    button.addEventListener("click", () => goTo(i));
    chapters.append(button);
    return button;
  });

  function goTo(idx, forceReplay = false) {
    const target = Math.max(0, Math.min(slides.length - 1, idx));
    if (target === current && !forceReplay) return;

    const prevCleanup = cleanups.get(current);
    if (prevCleanup) {
      prevCleanup();
      cleanups.delete(current);
    }

    current = target;
    slides.forEach((s, i) => {
      s.classList.toggle("is-active", i === current);
      s.classList.toggle("is-prev", i < current);
    });
    chapterButtons.forEach((button, i) => {
      if (i === current) button.setAttribute("aria-current", "page");
      else button.removeAttribute("aria-current");
    });
    prevButton.disabled = current === 0;
    nextButton.disabled = current === slides.length - 1;
    stage.classList.toggle("on-dark", slides[current].dataset.theme === "dark");

    chromeCounter.textContent = `${String(current + 1).padStart(2, "0")} / ${String(slides.length).padStart(2, "0")}`;
    history.replaceState(null, "", current === 0 ? location.pathname + location.search : `#slide-${current + 1}`);
    if (!cdBtn.hidden) syncCommentsForSlide();

    const enterFn = slideControllers[slides[current].dataset.label];
    if (enterFn) {
      const cleanup = enterFn();
      if (typeof cleanup === "function") cleanups.set(current, cleanup);
    }
  }

  prevButton.addEventListener("click", () => goTo(current - 1));
  nextButton.addEventListener("click", () => goTo(current + 1));
  document.getElementById("btn-fs").addEventListener("click", toggleFullscreen);

  document.querySelectorAll("[data-goto]").forEach(el => {
    el.addEventListener("click", () => goTo(Number(el.dataset.goto)));
  });

  function toggleFullscreen() {
    const p = !document.fullscreenElement
      ? document.documentElement.requestFullscreen()
      : document.exitFullscreen();
    p.catch(err => console.error("Fullscreen toggle failed:", err));
  }

  window.addEventListener("keydown", e => {
    if (e.target && e.target.closest("input, textarea")) {
      if (e.key === "Escape") closeCommentsDrawer();
      return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === "ArrowRight" || e.key === " " || e.key === "PageDown") {
      e.preventDefault();
      goTo(current + 1);
    } else if (e.key === "ArrowLeft" || e.key === "PageUp") {
      e.preventDefault();
      goTo(current - 1);
    } else if (e.key === "Home") {
      goTo(0);
    } else if (e.key === "End") {
      goTo(slides.length - 1);
    } else if (e.key === "f" || e.key === "F") {
      toggleFullscreen();
    } else if (e.key === "r" || e.key === "R") {
      goTo(current, true);
    } else if (e.key === "c" || e.key === "C") {
      toggleCommentsDrawer();
    } else if (e.key === "Escape") {
      closeCommentsDrawer();
    }
  });

  function animateNumber(el, from, to, durationMs, fmt) {
    const start = performance.now();
    let rafId = 0;
    function tick(now) {
      const t = Math.max(0, Math.min(1, (now - start) / durationMs));
      const eased = 1 - Math.pow(1 - t, 3);
      el.textContent = fmt(from + (to - from) * eased);
      if (t < 1) rafId = requestAnimationFrame(tick);
    }
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }

  /* =========================================================
     SLIDE 02: QR CODE & MODAL
     ========================================================= */
  (function buildQR() {
    const svg = document.getElementById("s2-qr-svg");
    const size = 21;
    const grid = Array.from({ length: size }, () => Array(size).fill(0));
    function finder(ox, oy) {
      for (let y = 0; y < 7; y++) {
        for (let x = 0; x < 7; x++) {
          const border = x === 0 || x === 6 || y === 0 || y === 6;
          const inner = x >= 2 && x <= 4 && y >= 2 && y <= 4;
          grid[oy + y][ox + x] = (border || inner) ? 1 : 0;
        }
      }
    }
    finder(0, 0);
    finder(size - 7, 0);
    finder(0, size - 7);
    let seed = 4219;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        if ((x < 8 && y < 8) || (x >= size - 8 && y < 8) || (x < 8 && y >= size - 8)) continue;
        seed = (seed * 1103515245 + 12345) & 0x7fffffff;
        grid[y][x] = (seed >> 16) % 2;
      }
    }
    let rects = "";
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        if (grid[y][x]) rects += `<rect x="${x}" y="${y}" width="1" height="1" fill="#0f172a"/>`;
      }
    }
    svg.innerHTML = rects;
  })();

  const s2Modal = document.getElementById("s2-modal");
  document.getElementById("s2-claim-btn").addEventListener("click", () => s2Modal.classList.add("open"));

  /* =========================================================
     SLIDE 03: ON-GLASSES WORKFLOW
     ========================================================= */
  const s3Steps = Array.from(document.querySelectorAll(".s3-step-btn"));
  const s3Cards = Array.from(document.querySelectorAll(".s3-card"));
  const s3Videos = Array.from(document.querySelectorAll(".s3-vid"));
  const s3Fill = document.getElementById("s3-rail-fill");
  let s3Timer = null;

  function setS3Step(stepIdx) {
    s3Steps.forEach((n, i) => {
      n.classList.toggle("active", i === stepIdx);
      n.classList.toggle("done", i < stepIdx);
    });
    s3Cards.forEach((c, i) => {
      c.classList.toggle("active", i === stepIdx);
      c.classList.toggle("done", i < stepIdx);
    });
    s3Fill.style.width = `${(stepIdx / 4) * 100}%`;
  }

  function startS3Loop() {
    if (s3Timer) clearInterval(s3Timer);
    let idx = 0;
    setS3Step(idx);
    s3Videos.forEach(v => {
      v.currentTime = 0;
      safePlay(v);
    });
    s3Timer = setInterval(() => {
      idx = (idx + 1) % 5;
      setS3Step(idx);
    }, 3000);
  }

  s3Steps.forEach(n => n.addEventListener("click", () => {
    if (s3Timer) clearInterval(s3Timer);
    setS3Step(Number(n.dataset.step));
  }));
  s3Cards.forEach(c => c.addEventListener("click", () => {
    if (s3Timer) clearInterval(s3Timer);
    setS3Step(Number(c.dataset.step));
  }));
  document.getElementById("s3-replay").addEventListener("click", () => goTo(findSlideIndex("On-Glasses Flow"), true));

  /* =========================================================
     SLIDE 05: CORRECTED LEADERBOARD (LOCAL TOP 10 & GLOBAL TOP 10)
     ========================================================= */
  const LB_DATA = {
    local: {
      region: "San Francisco Bay Area · Monthly Top 10",
      pool: "1,284 local collectors · $84,620 paid this month",
      rows: [
        { rank: 1, handle: "@chloe.chen", city: "San Francisco", clips: 248, amt: 1842.50 },
        { rank: 2, handle: "@marcus.lin", city: "Oakland", clips: 221, amt: 1624.80 },
        { rank: 3, handle: "@hana.sato", city: "Palo Alto", clips: 198, amt: 1490.20 },
        { rank: 4, handle: "@devon.k", city: "San Jose", clips: 176, amt: 1318.40 },
        { rank: 5, handle: "@priya.nair", city: "Berkeley", clips: 162, amt: 1205.00 },
        { rank: 6, handle: "@mateo.ruiz", city: "Daly City", clips: 149, amt: 1094.60 },
        { rank: 7, handle: "@haowen.sun (You)", city: "San Francisco", clips: 138, amt: 988.40, isYou: true },
        { rank: 8, handle: "@iris.wang", city: "Mountain View", clips: 124, amt: 874.10 },
        { rank: 9, handle: "@noah.park", city: "Fremont", clips: 112, amt: 768.90 },
        { rank: 10, handle: "@elena.g", city: "San Mateo", clips: 98, amt: 642.50 }
      ]
    },
    global: {
      region: "Global · Monthly Top 10 Across 42 Regions",
      pool: "18,420 active collectors · $1.42M paid this month",
      rows: [
        { rank: 1, handle: "@kenji.takahashi", city: "Tokyo, JP", clips: 642, amt: 4920.00 },
        { rank: 2, handle: "@lin.wei", city: "Shenzhen, CN", clips: 604, amt: 4588.40 },
        { rank: 3, handle: "@sofia.m", city: "Berlin, DE", clips: 541, amt: 4112.90 },
        { rank: 4, handle: "@jihoon.lee", city: "Seoul, KR", clips: 518, amt: 3890.50 },
        { rank: 5, handle: "@oliver.b", city: "London, UK", clips: 472, amt: 3542.00 },
        { rank: 6, handle: "@lucas.silva", city: "São Paulo, BR", clips: 446, amt: 3284.60 },
        { rank: 7, handle: "@ananya.r", city: "Bengaluru, IN", clips: 421, amt: 3095.20 },
        { rank: 8, handle: "@maya.patel", city: "New York, US", clips: 398, amt: 2918.70 },
        { rank: 9, handle: "@chloe.chen", city: "San Francisco, US", clips: 248, amt: 1842.50 },
        { rank: 10, handle: "@liam.o", city: "Sydney, AU", clips: 231, amt: 1710.80 }
      ]
    }
  };

  let lbMode = "local";
  function renderLeaderboard(mode) {
    lbMode = mode;
    const d = LB_DATA[mode];
    document.getElementById("s5-btn-local").classList.toggle("active", mode === "local");
    document.getElementById("s5-btn-global").classList.toggle("active", mode === "global");
    document.getElementById("s5-region-label").textContent = d.region;
    document.getElementById("s5-pool-label").textContent = d.pool;

    const maxAmt = d.rows[0].amt;
    const colHtml = items => `<div class="s5-col">${items.map(r => {
      const pct = Math.round((r.amt / maxAmt) * 100);
      const cls = `lb-row${r.rank === 1 ? " rank-1" : ""}${r.isYou ? " is-you" : ""}`;
      return `
        <div class="${cls}">
          <div class="lb-rank mono">#${r.rank}</div>
          <div>
            <div class="lb-name">${r.handle}</div>
            <div class="lb-city">${r.city} · ${r.clips} clips</div>
          </div>
          <div class="lb-track"><div class="lb-fill" data-pct="${pct}"></div></div>
          <div class="lb-amt mono">$${r.amt.toLocaleString("en-US", { minimumFractionDigits: 2 })}</div>
        </div>
      `;
    }).join("")}</div>`;

    const grid = document.getElementById("s5-grid");
    grid.innerHTML = colHtml(d.rows);
    void grid.offsetWidth;
    grid.querySelectorAll(".lb-fill").forEach(el => {
      el.style.width = `${el.dataset.pct}%`;
    });
  }
  document.getElementById("s5-btn-local").addEventListener("click", () => renderLeaderboard("local"));
  document.getElementById("s5-btn-global").addEventListener("click", () => renderLeaderboard("global"));

  /* =========================================================
     SLIDE 08: 3X ORANGE VIDEO & PIPELINE OVERVIEW
     ========================================================= */
  const s6Video = document.getElementById("s6-video");
  const s6Clock = document.getElementById("s6-clock");
  const s6Prog = document.getElementById("s6-prog-fill");
  const s6Phases = Array.from(document.querySelectorAll(".s6-phase"));
  const s6SpeedLabel = s6Video.dataset.speed;

  // Both views share a single decoded frame: portrait RGB on the left, square cloud on the right.
  const s6Source = document.getElementById("s6-source").getContext("2d");
  const s6Cloud = document.getElementById("s6-recon-canvas").getContext("2d");

  function syncS6(t) {
    const { videoWidth, videoHeight: h, duration } = s6Video;
    const w = videoWidth - h;
    s6Source.drawImage(s6Video, 0, 0, w, h, 0, 0, s6Source.canvas.width, s6Source.canvas.height);
    s6Cloud.drawImage(s6Video, w, 0, h, h, 0, 0, s6Cloud.canvas.width, s6Cloud.canvas.height);

    s6Clock.textContent = `${s6SpeedLabel} · ${t.toFixed(1)}s / ${duration.toFixed(1)}s`;
    s6Prog.style.width = `${Math.min(100, (t / duration) * 100)}%`;
    s6Phases.forEach(item => {
      const [a, b] = item.dataset.range.split(",").map(Number);
      item.classList.toggle("active", t >= a && t < b);
    });
  }
  /* =========================================================
     SLIDE 09: SKILL EXTRACTION (PROPORTIONAL SCRUBBER)
     ========================================================= */
  const s8Video = document.getElementById("s8-video");
  const s8Playhead = document.getElementById("s8-playhead");
  const s8ScrubberTrack = document.getElementById("s8-scrubber-track");

  if (!window.ORANGE_EXTRACTION) {
    throw new Error("Slide 09 requires orange_data.js (window.ORANGE_EXTRACTION is missing)");
  }
  const EX = window.ORANGE_EXTRACTION;
  const RAW_DUR = EX.rawDuration;
  const EVENTS = EX.events.map(ev => {
    const span = ev.end - ev.start;
    const preFrac = Math.max(0.16, Math.min(0.42, (ev.actT - ev.start) / span));
    const postFrac = Math.max(preFrac + 0.30, Math.min(0.82, (ev.postT - ev.start) / span));
    return { ...ev, preFrac, postFrac };
  });
  const SKILL_MAP = Object.fromEntries(EX.skills.map(s => [s.id, s]));

  const blocksLayer = document.getElementById("s8-blocks-layer");
  const livePill = document.getElementById("s8-live-pill");
  const phasePill = document.getElementById("s8-phase-pill");
  const timeReadout = document.getElementById("s8-time-readout");
  const playBtn = document.getElementById("s8-play-btn");
  const cardPre = document.getElementById("s8-card-pre");
  const cardAct = document.getElementById("s8-card-act");
  const cardPost = document.getElementById("s8-card-post");
  const groundingEl = document.getElementById("s8-grounding");
  const spotlightEl = document.getElementById("s8-spotlight");

  const PROP_LABELS = {
    contact_region: "CONTACT REGION",
    affordance: "AFFORDANCE",
    constraint: "CONSTRAINT",
    relation: "RELATION"
  };

  blocksLayer.innerHTML = EVENTS.map((ev, idx) => {
    const leftPct = (ev.start / RAW_DUR) * 100;
    const widthPct = Math.max(0.9, ((ev.end - ev.start) / RAW_DUR) * 100);
    const preW = ev.preFrac * 100;
    const actW = (ev.postFrac - ev.preFrac) * 100;
    const postW = (1 - ev.postFrac) * 100;
    const cls = `s8-blk${ev.choice === "CREATE" ? " is-create" : ""}`;
    return `
      <div class="${cls}" data-ev-idx="${idx}" title="#${idx + 1} ${ev.skill} (${ev.start.toFixed(1)}s–${ev.end.toFixed(1)}s)" style="left:${leftPct.toFixed(3)}%;width:${widthPct.toFixed(3)}%;">
        <span class="s8-sub pre" style="left:0%;width:${preW.toFixed(2)}%;"></span>
        <span class="s8-sub act" style="left:${preW.toFixed(2)}%;width:${actW.toFixed(2)}%;"></span>
        <span class="s8-sub post" style="left:${(preW + actW).toFixed(2)}%;width:${postW.toFixed(2)}%;"></span>
      </div>
    `;
  }).join("");
  const blkEls = Array.from(blocksLayer.querySelectorAll(".s8-blk"));

  let lastRenderedEvIdx = -1;

  function getCurrentRawTime() {
    if (!Number.isFinite(s8Video.duration) || s8Video.duration <= 0) return null;
    return Math.max(0, Math.min(1, s8Video.currentTime / s8Video.duration)) * RAW_DUR;
  }

  function seekToEvent(idx) {
    if (!Number.isFinite(s8Video.duration) || s8Video.duration <= 0) return;
    const clamped = Math.max(0, Math.min(EVENTS.length - 1, idx));
    const ev = EVENTS[clamped];
    s8Video.currentTime = Math.min(s8Video.duration - 0.02, (ev.start / RAW_DUR) * s8Video.duration + 0.015);
    if (s8Video.paused) safePlay(s8Video);
    syncS8();
  }

  function getActiveEventIndex(rawT) {
    for (let i = 0; i < EVENTS.length; i++) {
      const ev = EVENTS[i];
      const isLast = i === EVENTS.length - 1;
      if (rawT >= ev.start && (rawT < ev.end || (isLast && rawT <= RAW_DUR + 0.05))) {
        return i;
      }
    }
    return -1;
  }

  function renderEventDetails(idx) {
    const ev = EVENTS[idx];
    const sk = SKILL_MAP[ev.skill];
    const isCreate = ev.choice === "CREATE";

    document.getElementById("s8-pre-t").textContent = `${ev.preT.toFixed(1)}s`;
    document.getElementById("s8-act-t").textContent = `${ev.actT.toFixed(1)}s`;
    document.getElementById("s8-post-t").textContent = `${ev.postT.toFixed(1)}s`;
    document.getElementById("s8-pre").textContent = ev.pre;
    document.getElementById("s8-act").textContent = ev.act;
    document.getElementById("s8-post").textContent = ev.post;

    groundingEl.innerHTML = ev.props.map(p => `
      <div class="s8-gprop">
        <span class="s8-pbadge b-${p.kind}">${PROP_LABELS[p.kind]}</span>
        <span>${p.text}<span class="s8-ep-tag">· ${p.epistemic}</span></span>
      </div>
    `).join("");

    spotlightEl.classList.toggle("is-create", isCreate);
    document.getElementById("s8-spot-name").textContent = sk.id;
    const choiceEl = document.getElementById("s8-spot-choice");
    choiceEl.textContent = isCreate ? "★ NEW SKILL CREATED" : "● LIVE REUSE";
    choiceEl.className = `s8-sbadge mono ${isCreate ? "create" : "reuse"}`;
    const originEl = document.getElementById("s8-spot-origin");
    originEl.textContent = sk.origin === "seed" ? "SEED" : "DISCOVERED";
    originEl.className = `s8-sbadge mono ${sk.origin === "seed" ? "seed" : "discovered"}`;
    document.getElementById("s8-spot-desc").textContent = sk.desc;
    document.getElementById("s8-spot-pre").textContent = sk.pre;
    document.getElementById("s8-spot-eff").textContent = sk.eff;
    document.getElementById("s8-spot-meta").textContent =
      `Observed ×${sk.clipCount} in this clip · ${sk.corpusCount} events across ${sk.videoCount} ${sk.videoCount === 1 ? "video" : "videos"}`;
  }

  function syncS8() {
    playBtn.textContent = s8Video.paused ? "▶ Play" : "⏸ Pause";
    const rawT = getCurrentRawTime();
    if (rawT === null) return;
    const frac = rawT / RAW_DUR;

    s8Playhead.style.left = `${(frac * 100).toFixed(3)}%`;

    const activeIdx = getActiveEventIndex(rawT);

    blkEls.forEach((b, i) => b.classList.toggle("active", i === activeIdx));

    if (activeIdx >= 0) {
      const ev = EVENTS[activeIdx];
      const isCreate = ev.choice === "CREATE";
      if (activeIdx !== lastRenderedEvIdx) {
        lastRenderedEvIdx = activeIdx;
        renderEventDetails(activeIdx);
      }

      const u = Math.max(0, Math.min(1, (rawT - ev.start) / (ev.end - ev.start)));
      const phase = u < ev.preFrac ? "pre" : (u < ev.postFrac ? "act" : "post");
      const phaseText = phase === "pre" ? "PRE-STATE" : (phase === "act" ? "ACTION" : "POST-STATE");

      livePill.className = `s8-live-pill${isCreate ? " is-create" : ""}`;
      livePill.querySelector("span").textContent = ev.skill;
      phasePill.className = `s8-phase-pill mono is-${phase}`;
      phasePill.querySelector("span").textContent = phaseText;
      timeReadout.textContent = `${rawT.toFixed(1)}s / ${RAW_DUR.toFixed(1)}s · Event ${String(activeIdx + 1).padStart(2, "0")} / ${EVENTS.length}`;

      cardPre.className = `s8-tphase pre${phase === "pre" ? " lit" : " done"}`;
      cardAct.className = `s8-tphase act${phase === "act" ? " lit" : (phase === "post" ? " done" : "")}`;
      cardPost.className = `s8-tphase post${phase === "post" ? " lit" : ""}`;
    } else {
      let prevIdx = 0;
      for (let i = EVENTS.length - 1; i >= 0; i--) {
        if (EVENTS[i].start <= rawT) { prevIdx = i; break; }
      }
      if (prevIdx !== lastRenderedEvIdx) {
        lastRenderedEvIdx = prevIdx;
        renderEventDetails(prevIdx);
      }

      livePill.className = "s8-live-pill is-idle";
      livePill.querySelector("span").textContent = "Observing";
      phasePill.className = "s8-phase-pill mono is-idle";
      phasePill.querySelector("span").textContent = "IDLE";
      timeReadout.textContent = `${rawT.toFixed(1)}s / ${RAW_DUR.toFixed(1)}s · Observing`;

      cardPre.className = "s8-tphase pre done";
      cardAct.className = "s8-tphase act done";
      cardPost.className = "s8-tphase post done";
    }
  }

  blkEls.forEach(blk => {
    blk.addEventListener("click", e => {
      e.stopPropagation();
      seekToEvent(Number(blk.dataset.evIdx));
    });
  });

  s8ScrubberTrack.addEventListener("click", e => {
    if (!Number.isFinite(s8Video.duration) || s8Video.duration <= 0) return;
    const rect = s8ScrubberTrack.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    s8Video.currentTime = ratio * s8Video.duration;
    syncS8();
  });

  playBtn.addEventListener("click", () => {
    if (s8Video.paused) safePlay(s8Video);
    else s8Video.pause();
    syncS8();
  });
  document.getElementById("s8-prev-btn").addEventListener("click", () => {
    const rawT = getCurrentRawTime();
    if (rawT === null) return;
    const activeIdx = getActiveEventIndex(rawT);
    if (activeIdx >= 0) {
      seekToEvent(activeIdx - 1);
      return;
    }
    let prevIdx = 0;
    for (let i = EVENTS.length - 1; i >= 0; i--) {
      if (EVENTS[i].start < rawT) { prevIdx = i; break; }
    }
    seekToEvent(prevIdx);
  });
  document.getElementById("s8-next-btn").addEventListener("click", () => {
    const rawT = getCurrentRawTime();
    if (rawT === null) return;
    const activeIdx = getActiveEventIndex(rawT);
    if (activeIdx >= 0) {
      seekToEvent(activeIdx + 1);
      return;
    }
    const nextIdx = EVENTS.findIndex(ev => ev.start > rawT);
    seekToEvent(nextIdx >= 0 ? nextIdx : EVENTS.length - 1);
  });

  s8Video.addEventListener("loadedmetadata", syncS8);
  s8Video.addEventListener("seeked", syncS8);

  /* =========================================================
     SLIDE 09: ADMIN 04 CONSOLIDATION & DISTILLATION (LIGHT SANKEY)
     ========================================================= */
  const DISTILLED = {
    relocate: {
      badge: "CONSOLIDATED CANONICAL SKILL",
      summary: "Grasp an object from a source support or container, lift cleanly over rims or dividers, and release stably at the target.",
      rules: [
        { label: "Invariant", color: "#2563eb", text: "Destination surface is unobstructed before transport; hand releases only once self-supported." },
        { label: "Physical Constraint", color: "#e11d48", text: "Lift high enough to clear container rims or drawer edges; tuck laterally under counter overhangs." },
        { label: "Affordance & Strategy", color: "#059669", text: "Pots afford side-handle carry; delicate foods afford tongs clamp; small utensils afford batch transfer." }
      ]
    },
    insert_and_seat: {
      badge: "CONSOLIDATED CANONICAL SKILL",
      summary: "Align an object with an empty fitted recess, molded slot, or rack hole and lower axially until flush and supported.",
      rules: [
        { label: "Invariant", color: "#2563eb", text: "Target slot is empty prior to insertion; object stays seated without external hand support." },
        { label: "Physical Constraint", color: "#e11d48", text: "Asymmetric tools must be rotated to match slot geometry and sit below the rim for lid closure." },
        { label: "Affordance & Strategy", color: "#059669", text: "Shafted tools afford vertical axial insertion; stabilize unanchored cases with the free hand." }
      ]
    },
    reorient: {
      badge: "CONSOLIDATED CANONICAL SKILL",
      summary: "Rotate, invert, or flip an object in-hand or on a support surface to achieve the target functional pose.",
      rules: [
        { label: "Invariant", color: "#2563eb", text: "Object orientation progresses smoothly toward target upright or aligned pose without slipping." },
        { label: "Physical Constraint", color: "#e11d48", text: "Keep clearance above tabletop during wrist rotation so rims and handles avoid neighboring objects." },
        { label: "Affordance & Strategy", color: "#059669", text: "Mugs afford rim-pinch wrist inversion; flat plates afford bimanual edge-flip transfer." }
      ]
    },
    slide_open: {
      badge: "ATOMIC MECHANISM SKILL",
      summary: "Grasp a drawer or rack handle and pull linearly along the constrained rail axis until contents are accessible.",
      rules: [
        { label: "Invariant", color: "#2563eb", text: "Drawer starts flush/closed; linear translation exposes interior cavity along one prismatic axis." },
        { label: "Physical Constraint", color: "#e11d48", text: "Pull vector stays parallel to slide rails — lateral shear or upward torque binds the track." },
        { label: "Verification Cue", color: "#059669", text: "Side rails extend outward and the interior compartment floor becomes visible from overhead POV." }
      ]
    }
  };

  function renderS9(key) {
    const sk = DISTILLED[key];
    document.querySelectorAll("#s9-tabs button").forEach(b => b.classList.toggle("active", b.dataset.skill === key));
    document.getElementById("s9-badge").textContent = sk.badge;
    document.getElementById("s9-name").textContent = key;
    document.getElementById("s9-summary").textContent = sk.summary;
    document.getElementById("s9-rules").innerHTML = sk.rules.map(r => `
      <div class="s9-rule">
        <div class="s9-rule-label" style="color:${r.color}">${r.label}</div>
        <div class="s9-rule-text">${r.text}</div>
      </div>
    `).join("");

    const svg = document.getElementById("s9-sankey");
    const raw = [
      { label: "relocate", y: 34, to: "relocate", c: "#2563eb" },
      { label: "relocate_into", y: 74, to: "relocate", c: "#2563eb" },
      { label: "relocate_from", y: 114, to: "relocate", c: "#2563eb" },
      { label: "relocate_seat", y: 160, to: "insert_and_seat", c: "#7c3aed" },
      { label: "insert_seat", y: 200, to: "insert_and_seat", c: "#7c3aed" },
      { label: "reorient variants", y: 246, to: "reorient", c: "#d97706" },
      { label: "slide_open", y: 292, to: "slide_open", c: "#059669" },
      { label: "+ more raw skills", y: 338, to: "other", c: "#94a3b8" }
    ];
    const canon = [
      { id: "relocate", label: "relocate", y: 62, h: 56, c: "#2563eb", dom: "d1" },
      { id: "insert_and_seat", label: "insert_and_seat", y: 164, h: 44, c: "#7c3aed", dom: "d2" },
      { id: "reorient", label: "reorient", y: 234, h: 38, c: "#d97706", dom: "d1" },
      { id: "slide_open", label: "slide_open", y: 288, h: 34, c: "#059669", dom: "d3" },
      { id: "other", label: "+ more canonical", y: 336, h: 32, c: "#94a3b8", dom: "d4" }
    ];
    const doms = [
      { id: "d1", label: "Kitchen & Dining", y: 68, h: 60, c: "#2563eb" },
      { id: "d2", label: "Tooling & Slots", y: 158, h: 48, c: "#7c3aed" },
      { id: "d3", label: "Drawers & Doors", y: 234, h: 48, c: "#059669" },
      { id: "d4", label: "Controls & More", y: 310, h: 48, c: "#64748b" }
    ];

    const cMap = Object.fromEntries(canon.map(c => [c.id, c]));
    const dMap = Object.fromEntries(doms.map(d => [d.id, d]));
    const hiStroke = "#2563eb";
    const outStroke = "#10b981";
    const nodeFill = "#ffffff";
    const nodeHiFill = "#eff6ff";
    const nodeBorder = "#cbd5e1";
    const textInk = "#0f172a";
    const textMuted = "#64748b";
    const textHi = "#1d4ed8";

    let out = `
      <text x="14" y="18" fill="${textMuted}" font-family="Plus Jakarta Sans" font-size="11.5" font-weight="700">Raw Skills</text>
      <text x="258" y="18" fill="${hiStroke}" font-family="Plus Jakarta Sans" font-size="11.5" font-weight="700">Distilled Skills</text>
      <text x="516" y="18" fill="${textMuted}" font-family="Plus Jakarta Sans" font-size="11.5" font-weight="700">Scene Domains</text>
    `;

    raw.forEach((r, idx) => {
      const t = cMap[r.to];
      const hi = r.to === key;
      const d = `M 168 ${r.y + 13} C 210 ${r.y + 13}, 214 ${t.y + t.h / 2}, 256 ${t.y + t.h / 2}`;
      out += `<path d="${d}" fill="none" stroke="${hi ? hiStroke : r.c}" stroke-width="${hi ? 3.2 : 1.8}" stroke-opacity="${hi ? 0.88 : 0.28}"/>`;
      if (hi) {
        out += `<circle r="4" fill="${hiStroke}"><animateMotion dur="${1.4 + idx * 0.2}s" repeatCount="indefinite" path="${d}"/></circle>`;
      }
    });

    canon.forEach(c => {
      const dm = dMap[c.dom];
      const hi = c.id === key;
      const d = `M 434 ${c.y + c.h / 2} C 474 ${c.y + c.h / 2}, 476 ${dm.y + dm.h / 2}, 514 ${dm.y + dm.h / 2}`;
      out += `<path d="${d}" fill="none" stroke="${hi ? outStroke : c.c}" stroke-width="${hi ? 3.5 : 2}" stroke-opacity="${hi ? 0.88 : 0.28}"/>`;
      if (hi) {
        out += `<circle r="4.5" fill="${outStroke}"><animateMotion dur="1.5s" repeatCount="indefinite" path="${d}"/></circle>`;
      }
    });

    raw.forEach(r => {
      const hi = r.to === key;
      out += `<rect x="12" y="${r.y}" width="156" height="26" rx="7" fill="${nodeFill}" stroke="${hi ? hiStroke : nodeBorder}" stroke-width="${hi ? 1.6 : 1}"/>`;
      out += `<text x="22" y="${r.y + 17}" fill="${hi ? textInk : textMuted}" font-family="JetBrains Mono" font-size="10.5" font-weight="${hi ? 700 : 500}">${r.label}</text>`;
    });

    canon.forEach(c => {
      const hi = c.id === key;
      out += `<rect x="256" y="${c.y}" width="178" height="${c.h}" rx="10" fill="${hi ? nodeHiFill : nodeFill}" stroke="${hi ? hiStroke : nodeBorder}" stroke-width="${hi ? 2 : 1}"/>`;
      out += `<text x="270" y="${c.y + c.h / 2 + 4}" fill="${hi ? textHi : textInk}" font-family="JetBrains Mono" font-size="11.5" font-weight="700">${c.label}</text>`;
    });

    doms.forEach(dm => {
      out += `<rect x="514" y="${dm.y}" width="154" height="${dm.h}" rx="10" fill="${nodeFill}" stroke="${nodeBorder}" stroke-width="1"/>`;
      out += `<text x="528" y="${dm.y + dm.h / 2 + 4}" fill="${textInk}" font-family="Plus Jakarta Sans" font-size="12.5" font-weight="700">${dm.label}</text>`;
    });

    svg.innerHTML = out;
  }

  document.getElementById("s9-tabs").addEventListener("click", e => {
    const btn = e.target.closest("button[data-skill]");
    if (btn) renderS9(btn.dataset.skill);
  });

  /* =========================================================
     SLIDE 11: DATA DELIVERY — SOURCE → FORK TOPOLOGY (LIGHT CANVAS)
     ========================================================= */
  function startS10() {
    const canvas = document.getElementById("s10-canvas");
    const ctx = canvas.getContext("2d");
    let rafId = 0;
    const t0 = performance.now();

    const packets = [
      ...Array.from({ length: 10 }, (_, i) => ({
        stage: "srcToFork",
        lane: i % 2,
        p: i / 10,
        speed: 0.0052 + (i % 3) * 0.0007,
        color: i % 2 === 0 ? "#2563eb" : "#7c3aed"
      })),
      ...Array.from({ length: 12 }, (_, i) => ({
        stage: "forkToModel",
        lane: i % 2,
        p: i / 12,
        speed: 0.0046 + (i % 3) * 0.0008,
        color: i % 2 === 0 ? "#2563eb" : "#7c3aed"
      })),
      ...Array.from({ length: 10 }, (_, i) => ({
        stage: "modelToOut",
        lane: i % 2,
        p: i / 10,
        speed: 0.0048 + (i % 3) * 0.0007,
        color: "#10b981"
      }))
    ];

    function drawRoundRect(x, y, w, h, r) {
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, r);
    }

    function bezierPt(p0, p1, p2, p3, t) {
      const u = 1 - t;
      return {
        x: u*u*u*p0.x + 3*u*u*t*p1.x + 3*u*t*t*p2.x + t*t*t*p3.x,
        y: u*u*u*p0.y + 3*u*u*t*p1.y + 3*u*t*t*p2.y + t*t*t*p3.y
      };
    }

    function draw(now) {
      const { W, H } = sizeCanvas(canvas, ctx);
      ctx.clearRect(0, 0, W, H);
      const elapsed = Math.max(0, (now - t0) / 1000);

      const sx = 20, sw = 190, sh = 112, sy = H * 0.45;
      const fw = 218, fh = 96, cw = 238, ch = 282, rw = 224;
      const gap = (W - 2 * sx - sw - fw - cw - rw) / 3;
      const fx = sx + sw + gap;
      const cx = fx + fw + gap, cy = sy - ch / 2;
      const mx = cx + cw / 2, my = sy;
      const rx = cx + cw + gap;

      const forks = [
        { y: H * 0.27, title: "3D Reconstruction", sub: "Metric scenes & 3D hands", color: "#2563eb" },
        { y: H * 0.63, title: "Distilled Skill Library", sub: "Constraints & affordances", color: "#7c3aed" }
      ];

      const outputs = [
        { y: H * 0.30, title: "Stronger Robot Policies", sub: "Trained on verified human data", color: "#10b981" },
        { y: H * 0.60, title: "Better VLM Reasoning", sub: "Higher success · Fewer turns", color: "#2563eb" }
      ];

      // Column headers
      ctx.fillStyle = "#64748b";
      ctx.font = "700 11px 'JetBrains Mono', monospace";
      ctx.fillText("RAW CAPTURE", sx, 36);
      ctx.fillText("PARALLEL PIPELINE", fx, 36);
      ctx.fillText("MODEL GAINS FOR BUYERS", rx, 36);

      // Conduits: Source -> 2 Forks
      forks.forEach(f => {
        ctx.strokeStyle = "#cbd5e1";
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(sx + sw, sy);
        ctx.bezierCurveTo(sx + sw + gap / 2, sy, fx - gap / 2, f.y, fx, f.y);
        ctx.stroke();
      });

      // Conduits: 2 Forks -> Center Foundation Model
      forks.forEach(f => {
        ctx.strokeStyle = "#cbd5e1";
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(fx + fw, f.y);
        ctx.bezierCurveTo(fx + fw + gap / 2, f.y, cx - gap / 2, my, cx, my);
        ctx.stroke();
      });

      // Conduits: Center Foundation Model -> 2 Outputs
      outputs.forEach(o => {
        ctx.strokeStyle = "rgba(16, 185, 129, 0.45)";
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(cx + cw, my);
        ctx.bezierCurveTo(cx + cw + gap / 2, my, rx - gap / 2, o.y, rx, o.y);
        ctx.stroke();
      });

      // Return revenue arrow (AI Labs pay us -> back to Rokid users / capture)
      const revY = H - 54;
      const revStartX = mx;
      const revStartY = cy + ch + 8;
      const revEndX = sx + sw * 0.5;
      const revEndY = sy + sh / 2 + 12;

      ctx.strokeStyle = "rgba(16, 185, 129, 0.78)";
      ctx.lineWidth = 2.4;
      ctx.setLineDash([7, 5]);
      ctx.beginPath();
      ctx.moveTo(revStartX, revStartY);
      ctx.bezierCurveTo(revStartX, revY + 12, revEndX, revY + 18, revEndX, revEndY);
      ctx.stroke();
      ctx.setLineDash([]);

      // Upward arrowhead pointing into Egocentric Videos
      ctx.fillStyle = "#10b981";
      ctx.beginPath();
      ctx.moveTo(revEndX, revEndY - 6);
      ctx.lineTo(revEndX - 5.5, revEndY + 5);
      ctx.lineTo(revEndX + 5.5, revEndY + 5);
      ctx.closePath();
      ctx.fill();

      // Clean pill label centered on return revenue arrow
      const pillText = "$$ AI Labs Pay Us for Data";
      ctx.font = "700 12px 'JetBrains Mono', monospace";
      const pillW = ctx.measureText(pillText).width + 28;
      const pillX = (revStartX + revEndX) * 0.5 - pillW / 2;
      const pillY = revY - 12;
      ctx.fillStyle = "#ecfdf5";
      ctx.strokeStyle = "rgba(16, 185, 129, 0.4)";
      ctx.lineWidth = 1.4;
      drawRoundRect(pillX, pillY, pillW, 28, 14);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#059669";
      ctx.textAlign = "center";
      ctx.fillText(pillText, pillX + pillW / 2, pillY + 18);
      ctx.textAlign = "left";

      // Flowing packets
      packets.forEach(pk => {
        pk.p = (pk.p + pk.speed) % 1;
        let pt;
        if (pk.stage === "srcToFork") {
          const f = forks[pk.lane];
          pt = bezierPt({ x: sx + sw, y: sy }, { x: sx + sw + gap / 2, y: sy }, { x: fx - gap / 2, y: f.y }, { x: fx, y: f.y }, pk.p);
        } else if (pk.stage === "forkToModel") {
          const f = forks[pk.lane];
          pt = bezierPt({ x: fx + fw, y: f.y }, { x: fx + fw + gap / 2, y: f.y }, { x: cx - gap / 2, y: my }, { x: cx, y: my }, pk.p);
        } else {
          const o = outputs[pk.lane];
          pt = bezierPt({ x: cx + cw, y: my }, { x: cx + cw + gap / 2, y: my }, { x: rx - gap / 2, y: o.y }, { x: rx, y: o.y }, pk.p);
        }
        ctx.fillStyle = pk.color;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pk.stage === "modelToOut" ? 5 : 4.2, 0, Math.PI * 2);
        ctx.fill();
      });

      // Far-left source card: Egocentric Videos
      const sTop = sy - sh / 2;
      ctx.fillStyle = "#ffffff";
      ctx.strokeStyle = "#2563eb";
      ctx.lineWidth = 1.8;
      drawRoundRect(sx, sTop, sw, sh, 16);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#2563eb";
      ctx.beginPath();
      ctx.arc(sx + 20, sTop + 34, 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#0f172a";
      ctx.font = "700 15.5px 'Plus Jakarta Sans', sans-serif";
      ctx.fillText("Egocentric Videos", sx + 34, sTop + 39);
      ctx.fillStyle = "#64748b";
      ctx.font = "500 12.5px 'Plus Jakarta Sans', sans-serif";
      ctx.fillText("Rokid Glass captures", sx + 34, sTop + 64);
      ctx.fillStyle = "#2563eb";
      ctx.font = "700 11px 'JetBrains Mono', monospace";
      ctx.fillText("1 SOURCE → 2 TRACKS", sx + 34, sTop + 90);

      // Middle-left fork cards: 3D Reconstruction & Distilled Skill Library
      forks.forEach(f => {
        const y = f.y - fh / 2;
        ctx.fillStyle = "#ffffff";
        ctx.strokeStyle = "#e2e8f0";
        ctx.lineWidth = 1.5;
        drawRoundRect(fx, y, fw, fh, 16);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = f.color;
        ctx.beginPath();
        ctx.arc(fx + 20, y + 34, 5.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#0f172a";
        ctx.font = "700 15.5px 'Plus Jakarta Sans', sans-serif";
        ctx.fillText(f.title, fx + 34, y + 39);
        ctx.fillStyle = "#64748b";
        ctx.font = "500 12.5px 'Plus Jakarta Sans', sans-serif";
        ctx.fillText(f.sub, fx + 34, y + 66);
      });

      // Center AI Lab Foundation Model (KEEP B2B BUYER)
      const pulse = 0.5 + 0.5 * Math.sin(elapsed * 3);
      const halo = ctx.createRadialGradient(mx, my, 36, mx, my, 200);
      halo.addColorStop(0, `rgba(37, 99, 235, ${0.14 + pulse * 0.06})`);
      halo.addColorStop(1, "rgba(37, 99, 235, 0)");
      ctx.fillStyle = halo;
      ctx.beginPath(); ctx.arc(mx, my, 200, 0, Math.PI * 2); ctx.fill();

      ctx.fillStyle = "#0f172a";
      ctx.strokeStyle = "#2563eb";
      ctx.lineWidth = 2;
      drawRoundRect(cx, cy, cw, ch, 22);
      ctx.fill();
      ctx.stroke();

      ctx.textAlign = "center";
      ctx.fillStyle = "#60a5fa";
      ctx.font = "700 11.5px 'JetBrains Mono', monospace";
      ctx.fillText("B2B BUYER · AI LABS", mx, cy + 34);
      ctx.fillStyle = "#ffffff";
      ctx.font = "700 20px 'Plus Jakarta Sans', sans-serif";
      ctx.fillText("Foundation Model", mx, cy + 61);

      // Animated Neural Network inside core
      const nodes = [];
      for (let c = 0; c < 4; c++) {
        for (let r = 0; r < 4; r++) {
          nodes.push({ c, r, x: cx + 40 + c * 52, y: cy + 96 + r * 36 });
        }
      }
      nodes.forEach(a => {
        nodes.forEach(b => {
          if (b.c === a.c + 1) {
            const act = 0.14 + 0.34 * Math.max(0, Math.sin(elapsed * 4 - a.c + a.r));
            ctx.strokeStyle = `rgba(96, 165, 250, ${act})`;
            ctx.lineWidth = 1.2;
            ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
          }
        });
      });
      nodes.forEach(n => {
        const g = 0.35 + 0.65 * Math.max(0, Math.sin(elapsed * 4.2 - n.c * 0.8 + n.r * 0.6));
        ctx.fillStyle = g > 0.78 ? "#34d399" : "#60a5fa";
        ctx.beginPath(); ctx.arc(n.x, n.y, 3.8 + g * 2.2, 0, Math.PI * 2); ctx.fill();
      });

      const ep = 1 + Math.floor((elapsed * 48) % 400);
      const loss = (2.45 * Math.exp(-ep / 130) + 0.18).toFixed(2);
      ctx.fillStyle = "#34d399";
      ctx.font = "700 12.5px 'JetBrains Mono', monospace";
      ctx.fillText(`Epoch ${String(ep).padStart(3, "0")}  ·  Loss ${loss} ↓`, mx, cy + ch - 24);
      ctx.textAlign = "left";

      // Right cards
      outputs.forEach(o => {
        const h = 100, y = o.y - h / 2;
        ctx.fillStyle = "#ffffff";
        ctx.strokeStyle = o.color;
        ctx.lineWidth = 1.8;
        drawRoundRect(rx, y, rw, h, 18);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "#0f172a";
        ctx.font = "700 16px 'Plus Jakarta Sans', sans-serif";
        ctx.fillText(o.title, rx + 20, y + 42);
        ctx.fillStyle = "#64748b";
        ctx.font = "500 12px 'Plus Jakarta Sans', sans-serif";
        ctx.fillText(o.sub, rx + 20, y + 68);
      });

      rafId = requestAnimationFrame(draw);
    }

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }

  /* =========================================================
     SLIDE 11: DYNAMIC TRAINING CURVE (EXACT DATA FROM training_curves.html)
     ========================================================= */
  const TRAIN_DATA = [
    [1,71.99,74.02,16.4,84.4,90.9],[4,17.42,23.7,5.52,91.8,90.9],[8,10.75,17.96,4.57,90.7,90.9],[12,8.84,16.29,3.85,89.7,90.9],
    [16,7.62,15.34,3.34,89.4,90.9],[20,6.96,14.92,2.87,88.5,90.9],[24,6.58,14.44,2.58,88.7,90.9],[28,5.98,13.76,2.41,88.1,90.9],
    [32,5.67,13.56,2.17,88.0,90.9],[36,5.37,13.36,1.95,88.2,90.9],[40,5.37,13.46,1.97,88.6,97.0],[44,4.85,13.25,1.8,88.0,95.3],
    [48,4.84,13.23,1.61,87.3,95.5],[52,4.51,13.54,1.58,87.8,95.5],[56,4.38,13.44,1.49,88.0,95.5],[60,4.14,13.66,1.41,86.7,95.5],
    [64,4.37,13.7,1.35,88.1,95.7],[68,4.11,13.8,1.33,87.6,95.7],[72,3.88,13.59,1.34,90.3,95.9],[76,3.81,13.65,1.29,90.0,95.8],
    [80,3.97,13.79,1.33,87.8,96.1],[84,3.58,13.77,1.22,87.7,96.2],[88,3.58,13.51,1.22,88.6,96.4],[92,3.55,13.61,1.17,88.9,96.4],
    [96,3.64,13.82,1.12,87.8,96.4],[100,3.4,13.75,1.13,89.5,96.5],[104,3.24,13.63,1.09,89.2,96.8],[108,3.39,13.71,1.06,89.4,96.9],
    [112,3.15,13.73,1.11,89.7,96.9],[116,3.19,13.85,1.05,90.0,97.0],[120,3.18,13.75,1.08,90.0,96.9],[124,3.34,14.0,1.04,88.6,97.0],
    [128,3.03,13.55,1.05,89.8,97.1],[132,3.1,13.48,1.05,90.3,97.0],[136,3.27,13.83,1.06,89.1,97.1],[140,3.23,13.73,1.0,90.5,97.1],
    [144,3.12,13.62,0.93,91.1,97.1],[148,3.01,13.67,0.99,91.5,97.1],[152,2.87,13.75,0.92,89.4,97.1],[156,2.84,13.62,0.9,90.5,97.1],
    [160,2.74,13.74,0.92,89.2,97.2],[164,2.67,13.77,0.96,91.4,97.3],[168,2.89,13.82,0.87,90.8,97.3],[172,2.77,13.78,0.89,90.3,97.3],
    [176,2.69,13.64,0.85,90.6,97.3],[180,2.58,13.71,0.92,89.5,97.3],[184,2.58,14.08,0.87,91.9,97.3],[188,2.48,13.8,0.85,90.0,97.3],
    [192,2.56,13.91,0.84,90.9,97.3],[196,2.82,14.56,1.03,89.4,97.3],[200,2.56,13.94,0.85,89.3,97.5],[204,2.34,13.79,0.82,90.1,97.3],
    [208,2.64,14.31,0.83,89.6,97.5],[212,2.39,13.97,0.83,88.1,97.3],[216,2.36,13.86,0.85,89.9,97.5],[220,2.28,13.92,0.86,88.7,97.6],
    [224,2.27,13.96,0.8,90.6,97.3],[228,2.27,13.81,0.74,90.2,97.3],[232,2.3,13.83,0.79,89.1,97.5],[236,2.22,13.92,0.82,93.0,97.5],
    [240,2.27,13.92,0.8,90.5,97.1],[244,2.25,13.88,0.77,90.1,97.6],[248,2.25,14.03,0.85,88.8,97.6],[252,2.27,14.05,0.81,90.4,97.6],
    [256,2.19,13.99,0.77,89.0,97.3],[260,2.86,14.63,0.84,89.4,97.3],[264,2.18,13.9,0.79,88.4,97.3],[268,2.27,13.88,0.77,88.7,97.3],
    [272,2.51,14.23,0.82,86.6,97.3],[276,2.22,13.97,0.75,87.2,97.1],[280,2.16,14.06,0.75,89.8,97.1],[284,2.34,14.17,0.74,87.4,97.3],
    [288,2.41,14.27,0.76,86.4,97.3],[292,2.08,13.89,0.72,90.0,97.1],[296,2.36,14.29,0.78,88.0,97.3],[300,2.13,14.14,0.76,89.8,97.3],
    [304,2.13,13.98,0.76,89.3,97.2],[308,2.07,14.0,0.76,87.2,97.1],[312,2.07,13.89,0.74,88.6,97.1],[316,1.98,13.9,0.75,90.0,97.1],
    [320,2.46,14.27,0.76,87.6,97.1],[324,1.99,13.98,0.73,88.2,97.1],[328,2.07,14.03,0.77,90.7,97.1],[332,2.82,14.93,0.92,88.4,97.1],
    [336,1.95,14.07,0.69,86.6,97.1],[340,2.04,13.92,0.73,88.0,97.1],[344,2.01,14.06,0.71,87.3,97.1],[348,2.02,14.06,0.75,88.6,97.1],
    [352,2.1,14.2,0.72,89.7,97.1],[356,1.98,14.04,0.72,87.5,97.1],[360,2.36,14.46,0.75,90.6,97.1],[364,1.98,14.04,0.73,87.6,97.1],
    [368,1.96,14.01,0.72,87.3,97.1],[372,2.33,14.44,0.8,88.9,97.1],[376,2.06,14.11,0.74,90.9,97.1],[380,2.06,14.15,0.7,88.7,97.1],
    [384,2.0,14.14,0.74,88.9,97.1],[388,2.0,14.06,0.74,90.0,97.1],[392,2.02,14.15,0.72,90.2,97.1],[396,2.06,14.19,0.73,86.5,97.2],
    [400,2.4,14.48,0.77,89.1,97.1]
  ];

  let s11Mode = "pos";
  let s11LegendMode = "";
  let s11HoverIdx = TRAIN_DATA.length - 1;
  let s11Progress = 1;
  let s11Raf = 0;

  const s11Canvas = document.getElementById("s11-canvas");
  const s11Ctx = s11Canvas.getContext("2d");
  const s11Readout = document.getElementById("s11-readout");
  const s11Footer = document.getElementById("s11-footer");

  function drawS11() {
    const { W, H } = sizeCanvas(s11Canvas, s11Ctx);
    s11Ctx.clearRect(0, 0, W, H);

    const pad = { l: 64, r: 52, t: 20, b: 38 };
    const pw = W - pad.l - pad.r, ph = H - pad.t - pad.b;
    let series = [], yMin = 0, yMax = 100, logScale = false, unit = "";

    if (s11Mode === "pos") {
      logScale = true; yMin = 1.5; yMax = 80; unit = " mm";
      series = [
        { name: "Step k=1 Position Error (mm)", idx: 1, color: "#059669" },
        { name: "50-Step Horizon Mean Error (mm)", idx: 2, color: "#2563eb" }
      ];
    } else if (s11Mode === "rot") {
      yMin = 0; yMax = 17; unit = "°";
      series = [{ name: "Step k=1 Geodesic Rotation Error (°)", idx: 3, color: "#d97706" }];
    } else {
      yMin = 82; yMax = 100; unit = "%";
      series = [
        { name: "Task Completion Accuracy (%)", idx: 5, color: "#2563eb" },
        { name: "Grasp State F1 @ k=1 (%)", idx: 4, color: "#7c3aed" }
      ];
    }

    const mapX = ep => pad.l + ((ep - 1) / 399) * pw;
    const mapY = val => {
      const v = Math.max(yMin, Math.min(yMax, val));
      if (logScale) {
        const t = (Math.log10(v) - Math.log10(yMin)) / (Math.log10(yMax) - Math.log10(yMin));
        return pad.t + ph * (1 - t);
      }
      return pad.t + ph * (1 - (v - yMin) / (yMax - yMin));
    };

    // Gridlines
    s11Ctx.lineWidth = 1;
    s11Ctx.font = "12.5px 'JetBrains Mono', monospace";
    s11Ctx.textAlign = "right";
    s11Ctx.textBaseline = "middle";
    const ticks = logScale ? [2, 5, 10, 20, 40, 75] : (s11Mode === "rot" ? [0, 4, 8, 12, 16] : [84, 88, 92, 96, 100]);
    ticks.forEach(tk => {
      const y = mapY(tk);
      s11Ctx.strokeStyle = "#e2e8f0";
      s11Ctx.beginPath(); s11Ctx.moveTo(pad.l, y); s11Ctx.lineTo(W - pad.r, y); s11Ctx.stroke();
      s11Ctx.fillStyle = "#64748b";
      s11Ctx.fillText(`${tk}${unit}`, pad.l - 10, y);
    });

    // X-axis epoch ticks
    s11Ctx.textAlign = "center";
    s11Ctx.textBaseline = "top";
    [1, 100, 200, 300, 400].forEach(ep => {
      s11Ctx.fillStyle = "#64748b";
      s11Ctx.fillText(`Epoch ${ep}`, mapX(ep), pad.t + ph + 12);
    });

    const maxIdx = Math.max(1, Math.min(TRAIN_DATA.length - 1, Math.floor(s11Progress * (TRAIN_DATA.length - 1))));

    series.forEach(s => {
      s11Ctx.strokeStyle = s.color;
      s11Ctx.lineWidth = 3;
      s11Ctx.beginPath();
      for (let i = 0; i <= maxIdx; i++) {
        const r = TRAIN_DATA[i];
        const x = mapX(r[0]), y = mapY(r[s.idx]);
        if (i === 0) s11Ctx.moveTo(x, y); else s11Ctx.lineTo(x, y);
      }
      s11Ctx.stroke();
    });

    const activeIdx = s11Progress < 1 ? maxIdx : Math.max(0, Math.min(TRAIN_DATA.length - 1, s11HoverIdx));
    const hr = TRAIN_DATA[activeIdx];
    const hx = mapX(hr[0]);

    s11Ctx.strokeStyle = "#94a3b8";
    s11Ctx.lineWidth = 1;
    s11Ctx.setLineDash([4, 4]);
    s11Ctx.beginPath(); s11Ctx.moveTo(hx, pad.t); s11Ctx.lineTo(hx, pad.t + ph); s11Ctx.stroke();
    s11Ctx.setLineDash([]);

    series.forEach(s => {
      const hy = mapY(hr[s.idx]);
      s11Ctx.fillStyle = s.color;
      s11Ctx.beginPath(); s11Ctx.arc(hx, hy, 5.5, 0, Math.PI * 2); s11Ctx.fill();
      s11Ctx.strokeStyle = "#ffffff";
      s11Ctx.lineWidth = 2;
      s11Ctx.stroke();
    });

    if (s11Mode === "pos") {
      s11Readout.textContent = `Epoch ${hr[0]} · k=1: ${hr[1].toFixed(2)} mm · 50-Step: ${hr[2].toFixed(2)} mm`;
    } else if (s11Mode === "rot") {
      s11Readout.textContent = `Epoch ${hr[0]} · Rotation Error: ${hr[3].toFixed(2)}°`;
    } else {
      s11Readout.textContent = `Epoch ${hr[0]} · Grasp F1: ${hr[4].toFixed(1)}% · Done: ${hr[5].toFixed(1)}%`;
    }

    if (s11LegendMode !== s11Mode) {
      s11LegendMode = s11Mode;
      s11Footer.innerHTML = `
        <div class="s11-legend-items">
          ${series.map(s => `<span class="s11-legend-item"><span class="s11-dot" style="background:${s.color}"></span>${s.name}</span>`).join("")}
        </div>
        <span>Hover across epochs to inspect${logScale ? " (log Y-axis)" : ""}</span>
      `;
    }
  }

  function animateS11Sweep() {
    cancelAnimationFrame(s11Raf);
    s11Progress = 0;
    s11HoverIdx = TRAIN_DATA.length - 1;
    const start = performance.now();
    const dur = 2400;
    function tick(now) {
      const t = Math.max(0, Math.min(1, (now - start) / dur));
      s11Progress = 1 - Math.pow(1 - t, 2.2);
      drawS11();
      if (t < 1) s11Raf = requestAnimationFrame(tick);
    }
    s11Raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(s11Raf);
  }

  s11Canvas.addEventListener("mousemove", e => {
    if (s11Progress < 0.99) return;
    const rect = s11Canvas.getBoundingClientRect();
    const localX = (e.clientX - rect.left) * (s11Canvas.clientWidth / rect.width);
    const ratio = Math.max(0, Math.min(1, (localX - 64) / Math.max(1, s11Canvas.clientWidth - 116)));
    const targetEp = 1 + ratio * 399;
    let best = 0, bestDist = Infinity;
    TRAIN_DATA.forEach((r, i) => {
      const d = Math.abs(r[0] - targetEp);
      if (d < bestDist) { bestDist = d; best = i; }
    });
    if (best !== s11HoverIdx) { s11HoverIdx = best; drawS11(); }
  });

  document.getElementById("s11-tabs").addEventListener("click", e => {
    const btn = e.target.closest("button[data-mode]");
    if (!btn) return;
    s11Mode = btn.dataset.mode;
    document.querySelectorAll("#s11-tabs button").forEach(b => b.classList.toggle("active", b === btn));
    goTo(findSlideIndex("Model Training"), true);
  });
  document.getElementById("s11-replay").addEventListener("click", () => goTo(findSlideIndex("Model Training"), true));

  /* =========================================================
     SLIDE 12: BENCHMARK IMPACT BAR CHARTS + ANIMATED DASHED COST LINE
     ========================================================= */
  function renderS12CostChart() {
    const svg = document.getElementById("s12-cost-svg");
    const pad = { l: 46, r: 16, t: 24, b: 46 };
    const W = 360, H = 350;
    const pw = W - pad.l - pad.r, ph = H - pad.t - pad.b;

    const mapX = cost => pad.l + ((cost - 3.5) / 2.5) * pw;
    const mapY = acc => pad.t + (1 - (acc - 55) / 25) * ph;

    // Baseline (Hydrogen): ($5.15, 67%) -> + Rokid Data: ($4.50, 70%)
    const x1 = mapX(5.15), y1 = mapY(67);
    const x2 = mapX(4.50), y2 = mapY(70);

    let out = "";
    [55, 60, 65, 70, 75, 80].forEach(acc => {
      const y = mapY(acc);
      out += `<line x1="${pad.l}" y1="${y}" x2="${W - pad.r}" y2="${y}" stroke="#e2e8f0" stroke-dasharray="3 3"/>`;
      out += `<text x="${pad.l - 9}" y="${y + 4}" text-anchor="end" fill="#64748b" font-family="JetBrains Mono" font-size="11.5">${acc}%</text>`;
    });
    [3.5, 4.0, 4.5, 5.0, 5.5, 6.0].forEach(c => {
      const x = mapX(c);
      out += `<line x1="${x}" y1="${pad.t}" x2="${x}" y2="${H - pad.b}" stroke="#f1f5f9"/>`;
      out += `<text x="${x}" y="${H - pad.b + 19}" text-anchor="middle" fill="#64748b" font-family="JetBrains Mono" font-size="11">$${c.toFixed(1)}</text>`;
    });

    // Axes
    out += `<line x1="${pad.l}" y1="${pad.t}" x2="${pad.l}" y2="${H - pad.b}" stroke="#cbd5e1" stroke-width="1.6"/>`;
    out += `<line x1="${pad.l}" y1="${H - pad.b}" x2="${W - pad.r}" y2="${H - pad.b}" stroke="#cbd5e1" stroke-width="1.6"/>`;
    out += `<text x="${pad.l + pw / 2}" y="${H - 6}" text-anchor="middle" fill="#64748b" font-family="Plus Jakarta Sans" font-size="12" font-weight="600">Est. Inference Cost (USD)</text>`;

    // Animated dashed line connecting Baseline (Hydrogen) -> + Rokid Data
    out += `
      <defs>
        <clipPath id="s12-line-clip">
          <rect id="s12-clip-rect" x="${x1}" y="0" width="0" height="${H}"/>
        </clipPath>
      </defs>
      <g clip-path="url(#s12-line-clip)">
        <line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#2563eb" stroke-width="3.4" stroke-dasharray="8 6" stroke-linecap="round"/>
      </g>
      <circle id="s12-travel-dot" cx="${x1}" cy="${y1}" r="5" fill="#2563eb" opacity="0"/>
    `;

    // Point 1: Baseline (gemini-4-hydrogen)
    out += `
      <g id="s12-pt1" opacity="0">
        <circle cx="${x1}" cy="${y1}" r="8.5" fill="#94a3b8" stroke="#ffffff" stroke-width="2.5"/>
        <text x="${x1 - 8}" y="${y1 + 26}" text-anchor="middle" fill="#64748b" font-family="Plus Jakarta Sans" font-size="10.8" font-weight="700">Baseline (gemini-4-hydrogen)</text>
        <text x="${x1 - 8}" y="${y1 + 43}" text-anchor="middle" fill="#64748b" font-family="JetBrains Mono" font-size="11.5">(67%, $5.15)</text>
      </g>
    `;

    // Point 2: + Rokid Data
    out += `
      <g id="s12-pt2" opacity="0">
        <circle cx="${x2}" cy="${y2}" r="16" fill="rgba(37, 99, 235, 0.14)"/>
        <circle cx="${x2}" cy="${y2}" r="9" fill="#2563eb" stroke="#ffffff" stroke-width="2.5"/>
        <text x="${x2}" y="${y2 - 34}" text-anchor="middle" fill="#2563eb" font-family="Plus Jakarta Sans" font-size="12.5" font-weight="700">+ Rokid Data</text>
        <text x="${x2}" y="${y2 - 17}" text-anchor="middle" fill="#2563eb" font-family="JetBrains Mono" font-size="12" font-weight="700">(70%, $4.50)</text>
      </g>
    `;

    svg.innerHTML = out;
    return { x1, y1, x2, y2 };
  }

  function animateS12() {
    const bars = Array.from(document.querySelectorAll(".s12-bar"));
    const vals = Array.from(document.querySelectorAll(".s12-val"));
    const cancels = [];

    bars.forEach(b => {
      b.style.transition = "none";
      b.style.height = "0%";
    });

    const { x1, y1, x2, y2 } = renderS12CostChart();
    const clipRect = document.getElementById("s12-clip-rect");
    const travelDot = document.getElementById("s12-travel-dot");
    const pt1 = document.getElementById("s12-pt1");
    const pt2 = document.getElementById("s12-pt2");

    let lineRaf = 0;

    const timer = setTimeout(() => {
      bars.forEach((b, i) => {
        b.style.transition = `height 0.95s cubic-bezier(0.22, 1, 0.36, 1) ${i * 80}ms`;
        b.style.height = b.dataset.height;
      });
      vals.forEach(v => {
        const target = Number(v.dataset.counter);
        const dec = Number(v.dataset.decimals || 0);
        const suf = v.dataset.suffix || "";
        cancels.push(animateNumber(v, 0, target, 1000, x => `${x.toFixed(dec)}${suf}`));
      });

      // Animate dashed cost trajectory from Baseline (Hydrogen) ($5.15, 67%) -> + Rokid Data ($4.50, 70%)
      pt1.setAttribute("opacity", "1");
      const start = performance.now();
      const dur = 1050;
      function tickLine(now) {
        const t = Math.max(0, Math.min(1, (now - start) / dur));
        const eased = 1 - Math.pow(1 - t, 2.6);
        const curX = x1 + (x2 - x1) * eased;
        const curY = y1 + (y2 - y1) * eased;
        clipRect.setAttribute("x", String(curX));
        clipRect.setAttribute("width", String(x1 - curX + 2));
        travelDot.setAttribute("cx", String(curX));
        travelDot.setAttribute("cy", String(curY));
        travelDot.setAttribute("opacity", t < 0.98 ? "1" : "0");
        if (t >= 0.85) {
          pt2.setAttribute("opacity", String(Math.min(1, (t - 0.85) / 0.15)));
        }
        if (t < 1) {
          lineRaf = requestAnimationFrame(tickLine);
        } else {
          pt2.setAttribute("opacity", "1");
        }
      }
      lineRaf = requestAnimationFrame(tickLine);
    }, 80);

    return () => {
      clearTimeout(timer);
      cancelAnimationFrame(lineRaf);
      cancels.forEach(fn => fn());
    };
  }
  document.getElementById("s12-replay").addEventListener("click", () => goTo(findSlideIndex("Customer Impact"), true));

  /* =========================================================
     SLIDE 13: LIGHT-MODE INTERACTIVE 3D GLOBE
     ========================================================= */
  const CITIES = [
    { name: "San Francisco", lat: 37.77, lon: -122.42, pay: "+$8.50" },
    { name: "New York", lat: 40.71, lon: -74.01, pay: "+$7.20" },
    { name: "London", lat: 51.51, lon: -0.13, pay: "+$6.80" },
    { name: "Berlin", lat: 52.52, lon: 13.40, pay: "+$7.50" },
    { name: "Shenzhen", lat: 22.54, lon: 114.06, pay: "+$8.00" },
    { name: "Tokyo", lat: 35.68, lon: 139.69, pay: "+$8.50" },
    { name: "Singapore", lat: 1.35, lon: 103.82, pay: "+$6.20" },
    { name: "Sydney", lat: -33.87, lon: 151.21, pay: "+$5.80" },
    { name: "São Paulo", lat: -23.55, lon: -46.63, pay: "+$5.50" },
    { name: "Bengaluru", lat: 12.97, lon: 77.59, pay: "+$6.80" },
    { name: "Dubai", lat: 25.20, lon: 55.27, pay: "+$7.50" }
  ];

  const LAND_BOXES = [
    [15, 68, -165, -58], [-54, 12, -80, -35], [36, 70, -10, 45],
    [-35, 36, -17, 50], [8, 68, 45, 146], [-40, -11, 113, 154], [30, 45, 129, 146]
  ];

  const LAND_DOTS = [];
  for (let lat = -60; lat <= 72; lat += 6) {
    const stepLon = Math.max(6, Math.round(6 / Math.max(0.25, Math.cos(lat * Math.PI / 180))));
    for (let lon = -180; lon < 180; lon += stepLon) {
      const hit = LAND_BOXES.some(([la1, la2, lo1, lo2]) => {
        if (lat < la1 || lat > la2 || lon < lo1 || lon > lo2) return false;
        const n = Math.sin(lat * 0.19) * Math.cos(lon * 0.14);
        return Math.min(lat - la1, la2 - lat, lon - lo1, lo2 - lon) > 4 || n > -0.25;
      });
      if (hit) LAND_DOTS.push({ lat, lon });
    }
  }

  function startS13Globe() {
    const canvas = document.getElementById("s13-globe");
    const ctx = canvas.getContext("2d");
    const sparkCanvas = document.getElementById("s13-spark");
    const sctx = sparkCanvas.getContext("2d");
    const capEl = document.getElementById("s13-cap-val");
    const payEl = document.getElementById("s13-payout-val");
    const glassEl = document.getElementById("s13-glasses-val");

    let rafId = 0;
    let rotLon = -1.6;
    const tilt = 0.28;
    let globalPayout = 142810;
    let activeGlasses = 18420;

    // Progressive variable-slope capability curve (alternating gradual accumulation & fast surges)
    const CAP_POINTS = 140;
    const capCurve = [];
    let capAcc = 14;
    for (let i = 0; i < CAP_POINTS; i++) {
      const u = i / (CAP_POINTS - 1);
      const surge1 = 1.65 * Math.exp(-Math.pow((u - 0.22) / 0.062, 2));
      const surge2 = 2.15 * Math.exp(-Math.pow((u - 0.54) / 0.072, 2));
      const surge3 = 1.90 * Math.exp(-Math.pow((u - 0.83) / 0.068, 2));
      const baseSlope = 0.20 + 0.07 * Math.sin(u * Math.PI * 5);
      if (i > 0) capAcc += baseSlope + surge1 + surge2 + surge3;
      capCurve.push(capAcc);
    }
    const capMinRaw = capCurve[0];
    const capMaxRaw = capCurve[CAP_POINTS - 1];
    for (let i = 0; i < CAP_POINTS; i++) {
      capCurve[i] = 14 + ((capCurve[i] - capMinRaw) / (capMaxRaw - capMinRaw)) * (94.6 - 14);
    }
    const sparkStart = performance.now();

    const arcs = [
      { from: 0, to: 5, t: 0.1 }, { from: 2, to: 0, t: 0.45 }, { from: 4, to: 1, t: 0.72 },
      { from: 9, to: 3, t: 0.25 }, { from: 8, to: 1, t: 0.6 }, { from: 7, to: 6, t: 0.85 }
    ];
    const pops = [];
    let lastPopTime = 0;

    function project(latDeg, lonDeg, cx, cy, R, rLon) {
      const lat = latDeg * Math.PI / 180;
      const lon = lonDeg * Math.PI / 180 + rLon;
      const x0 = Math.cos(lat) * Math.sin(lon);
      const y0 = Math.sin(lat);
      const z0 = Math.cos(lat) * Math.cos(lon);
      const y = y0 * Math.cos(tilt) - z0 * Math.sin(tilt);
      const z = y0 * Math.sin(tilt) + z0 * Math.cos(tilt);
      return { x: cx + x0 * R, y: cy - y * R, z };
    }

    function drawSpark(now) {
      const { W, H } = sizeCanvas(sparkCanvas, sctx);
      sctx.clearRect(0, 0, W, H);
      const minV = 8, maxV = 100;
      const padL = 6, padR = 10, padT = 10, padB = 8;
      const pw = W - padL - padR;
      const ph = H - padT - padB;
      const mapX = u => padL + u * pw;
      const mapY = v => padT + (1 - (Math.min(maxV, Math.max(minV, v)) - minV) / (maxV - minV)) * ph;

      sctx.lineWidth = 1;
      sctx.strokeStyle = "#e2e8f0";
      [0.25, 0.5, 0.75].forEach(f => {
        sctx.beginPath(); sctx.moveTo(padL, padT + ph * f); sctx.lineTo(W - padR, padT + ph * f); sctx.stroke();
      });

      // Cycle: 5.8s progressive climb left-to-right + 2.4s peak hold, then repeat
      const elapsedSec = Math.max(0, (now - sparkStart) / 1000);
      const climbDur = 5.8, holdDur = 2.4;
      const cyc = elapsedSec % (climbDur + holdDur);
      const prog = Math.min(1, cyc / climbDur);
      const fIdx = Math.max(0.01, prog * (CAP_POINTS - 1));
      const fullIdx = Math.floor(fIdx);
      const frac = fIdx - fullIdx;
      const vA = capCurve[fullIdx];
      const vB = capCurve[Math.min(CAP_POINTS - 1, fullIdx + 1)];
      const curV = vA + (vB - vA) * frac;
      const tipX = mapX(prog);
      const tipY = mapY(curV);

      const grad = sctx.createLinearGradient(0, padT, 0, H);
      grad.addColorStop(0, "rgba(16, 185, 129, 0.28)");
      grad.addColorStop(1, "rgba(16, 185, 129, 0.0)");

      sctx.beginPath();
      for (let i = 0; i <= fullIdx; i++) {
        const x = mapX(i / (CAP_POINTS - 1));
        const y = mapY(capCurve[i]);
        if (i === 0) sctx.moveTo(x, y); else sctx.lineTo(x, y);
      }
      sctx.lineTo(tipX, tipY);
      sctx.strokeStyle = "#059669";
      sctx.lineWidth = 2.8;
      sctx.lineCap = "round";
      sctx.lineJoin = "round";
      sctx.stroke();

      sctx.lineTo(tipX, H - padB);
      sctx.lineTo(padL, H - padB);
      sctx.closePath();
      sctx.fillStyle = grad;
      sctx.fill();

      const pulse = 0.5 + 0.5 * Math.sin(now * 0.008);
      sctx.fillStyle = `rgba(37, 99, 235, ${0.14 + pulse * 0.16})`;
      sctx.beginPath(); sctx.arc(tipX, tipY, 7 + pulse * 3.5, 0, Math.PI * 2); sctx.fill();
      sctx.fillStyle = "#2563eb";
      sctx.beginPath(); sctx.arc(tipX, tipY, 4.3, 0, Math.PI * 2); sctx.fill();
      sctx.strokeStyle = "#ffffff";
      sctx.lineWidth = 1.8;
      sctx.stroke();

      capEl.textContent = `+${curV.toFixed(1)}% ↑`;
    }

    function frame(now) {
      const { W, H } = sizeCanvas(canvas, ctx);
      ctx.clearRect(0, 0, W, H);

      rotLon += 0.004;
      const cx = W * 0.5, cy = H * 0.52;
      const R = Math.min(W, H) * 0.41;

      // Soft airy sphere shadow & globe disc
      const sph = ctx.createRadialGradient(cx - R * 0.25, cy - R * 0.25, R * 0.1, cx, cy, R);
      sph.addColorStop(0, "#ffffff");
      sph.addColorStop(1, "#eff6ff");
      ctx.fillStyle = sph;
      ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = "#cbd5e1";
      ctx.lineWidth = 1.4;
      ctx.stroke();

      // Subtle wireframe
      ctx.strokeStyle = "rgba(148, 163, 184, 0.24)";
      ctx.lineWidth = 1;
      for (let lat = -60; lat <= 60; lat += 30) {
        ctx.beginPath();
        let started = false;
        for (let lon = -180; lon <= 180; lon += 8) {
          const p = project(lat, lon, cx, cy, R, rotLon);
          if (p.z > 0) {
            if (!started) { ctx.moveTo(p.x, p.y); started = true; }
            else ctx.lineTo(p.x, p.y);
          } else started = false;
        }
        ctx.stroke();
      }
      for (let lon = -180; lon < 180; lon += 30) {
        ctx.beginPath();
        let started = false;
        for (let lat = -84; lat <= 84; lat += 6) {
          const p = project(lat, lon, cx, cy, R, rotLon);
          if (p.z > 0) {
            if (!started) { ctx.moveTo(p.x, p.y); started = true; }
            else ctx.lineTo(p.x, p.y);
          } else started = false;
        }
        ctx.stroke();
      }

      // Dotted landmasses
      LAND_DOTS.forEach(d => {
        const p = project(d.lat, d.lon, cx, cy, R, rotLon);
        if (p.z <= 0) return;
        ctx.fillStyle = `rgba(37, 99, 235, ${0.18 + p.z * 0.42})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 1.8 + p.z * 0.9, 0, Math.PI * 2);
        ctx.fill();
      });

      // Data arcs
      arcs.forEach(a => {
        a.t = (a.t + 0.0085) % 1;
        const c1 = CITIES[a.from], c2 = CITIES[a.to];
        const p1 = project(c1.lat, c1.lon, cx, cy, R, rotLon);
        const p2 = project(c2.lat, c2.lon, cx, cy, R, rotLon);
        if (p1.z < -0.15 && p2.z < -0.15) return;
        const mx = (p1.x + p2.x) * 0.5;
        const my = (p1.y + p2.y) * 0.5 - 56;
        ctx.strokeStyle = "rgba(37, 99, 235, 0.35)";
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.quadraticCurveTo(mx, my, p2.x, p2.y);
        ctx.stroke();

        const t = a.t, u = 1 - t;
        const px = u*u*p1.x + 2*u*t*mx + t*t*p2.x;
        const py = u*u*p1.y + 2*u*t*my + t*t*p2.y;
        ctx.fillStyle = "#10b981";
        ctx.beginPath(); ctx.arc(px, py, 4, 0, Math.PI * 2); ctx.fill();
      });

      // City pins (front-to-back with label collision guard)
      const visibleCities = [];
      const placed = [];
      CITIES.forEach((c, idx) => {
        const p = project(c.lat, c.lon, cx, cy, R, rotLon);
        if (p.z <= 0.06) return;
        visibleCities.push({ c, p, idx });
      });
      visibleCities.sort((a, b) => b.p.z - a.p.z);

      visibleCities.forEach(({ c, p, idx }) => {
        const pulse = (Math.sin(now * 0.005 + idx) + 1) * 0.5;
        ctx.strokeStyle = `rgba(37, 99, 235, ${0.22 + pulse * 0.4})`;
        ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.arc(p.x, p.y, 5 + pulse * 7, 0, Math.PI * 2); ctx.stroke();

        ctx.fillStyle = "#2563eb";
        ctx.beginPath(); ctx.arc(p.x, p.y, 3.8, 0, Math.PI * 2); ctx.fill();

        const lx = p.x + 8, ly = p.y + 4;
        if (!placed.some(pl => Math.abs(pl.x - lx) < 80 && Math.abs(pl.y - ly) < 16)) {
          placed.push({ x: lx, y: ly });
          ctx.fillStyle = "#0f172a";
          ctx.font = "600 11.5px 'Plus Jakarta Sans', sans-serif";
          ctx.fillText(c.name, lx, ly);
        }
      });

      // Floating +$ payout pills
      if (now - lastPopTime > 650 && visibleCities.length > 0) {
        lastPopTime = now;
        const pick = visibleCities[Math.floor(Math.random() * visibleCities.length)];
        pops.push({ x: pick.p.x, y: pick.p.y - 12, text: pick.c.pay, born: now });
        globalPayout += Number(pick.c.pay.replace(/[^0-9.]/g, "")) * 12;
        activeGlasses += Math.floor(Math.random() * 5) + 1;
        payEl.textContent = `$${Math.round(globalPayout).toLocaleString("en-US")}`;
        glassEl.textContent = activeGlasses.toLocaleString("en-US");
      }

      drawSpark(now);

      for (let i = pops.length - 1; i >= 0; i--) {
        const pop = pops[i];
        const age = (now - pop.born) / 1700;
        if (age >= 1) { pops.splice(i, 1); continue; }
        const alpha = age < 0.2 ? age / 0.2 : 1 - (age - 0.2) / 0.8;
        const py = pop.y - age * 40;
        ctx.save();
        ctx.globalAlpha = Math.max(0, alpha);
        ctx.fillStyle = "#10b981";
        ctx.beginPath();
        ctx.roundRect(pop.x - 30, py - 12, 64, 22, 11);
        ctx.fill();
        ctx.fillStyle = "#ffffff";
        ctx.font = "700 11.5px 'JetBrains Mono', monospace";
        ctx.fillText(pop.text, pop.x - 21, py + 3);
        ctx.restore();
      }

      rafId = requestAnimationFrame(frame);
    }

    drawSpark(sparkStart);
    rafId = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(rafId);
  }

  /* =========================================================
     PER-SLIDE CONTROLLERS (KEYED BY data-label)
     ========================================================= */
  function enterPipelineOverview() {
    s6Video.currentTime = 0;
    let frameId;
    function showFrame(now, { mediaTime }) {
      syncS6(mediaTime);
      frameId = s6Video.requestVideoFrameCallback(showFrame);
    }
    frameId = s6Video.requestVideoFrameCallback(showFrame);
    safePlay(s6Video);
    return () => {
      s6Video.cancelVideoFrameCallback(frameId);
      s6Video.pause();
    };
  }

  function enterSkillExtraction() {
    s8Video.currentTime = 0;
    s8Playhead.style.left = "0%";
    lastRenderedEvIdx = -1;
    if (getCurrentRawTime() === null) renderEventDetails(0);
    syncS8();
    safePlay(s8Video);
    let progRaf = 0;
    function tickProg() {
      syncS8();
      progRaf = requestAnimationFrame(tickProg);
    }
    progRaf = requestAnimationFrame(tickProg);
    return () => {
      cancelAnimationFrame(progRaf);
      s8Video.pause();
    };
  }

  function enterSkillDistillation() {
    renderS9("relocate");
    return () => { document.getElementById("s9-sankey").innerHTML = ""; };
  }

  const slideControllers = {
    "Feed & Claim": () => {
      s2Modal.classList.remove("open");
      const timer = setTimeout(() => s2Modal.classList.add("open"), 800);
      return () => clearTimeout(timer);
    },
    "On-Glasses Flow": () => {
      startS3Loop();
      return () => {
        if (s3Timer) clearInterval(s3Timer);
        s3Videos.forEach(v => v.pause());
      };
    },
    "My Status": () => {
      const c1 = animateNumber(document.getElementById("s4-kpi-earned"), 0, 28.45, 1000, x => `$${x.toFixed(2)}`);
      const c2 = animateNumber(document.getElementById("s4-kpi-clips"), 0, 4, 800, x => `${Math.round(x)}`);
      const c3 = animateNumber(document.getElementById("s4-kpi-score"), 0, 95, 950, x => `${Math.round(x)}%`);
      return () => { c1(); c2(); c3(); };
    },
    "Leaderboard": () => {
      renderLeaderboard(lbMode);
      const tierVid = document.getElementById("s5-tier-video");
      tierVid.currentTime = 0;
      safePlay(tierVid);
      return () => tierVid.pause();
    },
    "Processing Pipeline Overview": enterPipelineOverview,
    "Skill Extraction": enterSkillExtraction,
    "Skill Distillation": enterSkillDistillation,
    "Data Delivery": () => startS10(),
    "Model Training": () => animateS11Sweep(),
    "Customer Impact": () => animateS12(),
    "Global Flywheel": () => startS13Globe()
  };

  /* =========================================================
     SLIDE-OVER TEAM COMMENTS DRAWER (/api/comments)
     ========================================================= */
  const deckVersion = document.body.dataset.deckVersion;
  const cdDrawer = document.getElementById("comments-drawer");
  const cdBtn = document.getElementById("btn-comments");
  const cdBadge = document.getElementById("comment-badge");
  const cdTitle = document.getElementById("cd-title");
  const cdFilterSlide = document.getElementById("cd-filter-slide");
  const cdFilterAll = document.getElementById("cd-filter-all");
  const cdList = document.getElementById("cd-list");
  const cdForm = document.getElementById("cd-form");
  const cdAuthor = document.getElementById("cd-author");
  const cdText = document.getElementById("cd-text");
  const cdSubmit = document.getElementById("cd-submit");

  let allComments = [];
  let cdScope = "slide";
  let cdError = "";
  let cdLoaded = false;
  let loadSeq = 0;

  const savedAuthor = localStorage.getItem("rokid_slides_author");
  if (savedAuthor) cdAuthor.value = savedAuthor;

  function openCommentsDrawer() {
    cdDrawer.classList.add("open");
    cdBtn.classList.add("open");
    loadComments();
  }

  function closeCommentsDrawer() {
    if (document.activeElement && cdDrawer.contains(document.activeElement)) {
      document.activeElement.blur();
    }
    cdDrawer.classList.remove("open");
    cdBtn.classList.remove("open");
  }

  function toggleCommentsDrawer() {
    if (cdBtn.hidden) return;
    if (cdDrawer.classList.contains("open")) closeCommentsDrawer();
    else openCommentsDrawer();
  }

  function formatRelTime(iso) {
    const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
    if (diffSec < 45) return "Just now";
    if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
    if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
    return `${Math.floor(diffSec / 86400)}d ago`;
  }

  function syncCommentsForSlide(clearTransientError = true) {
    if (clearTransientError && cdLoaded && allComments.length > 0) cdError = "";
    const slideNum = current + 1;
    const label = slides[current].dataset.label;
    const slideComments = allComments.filter(c => c.slide === slideNum);

    cdTitle.textContent = `Slide ${String(slideNum).padStart(2, "0")} · ${label}`;
    cdFilterSlide.textContent = `This Slide (${slideComments.length})`;
    cdFilterAll.textContent = `All Slides (${allComments.length})`;
    cdBadge.textContent = slideComments.length > 0 ? String(slideComments.length) : "";
    cdText.placeholder = `Leave feedback on Slide ${String(slideNum).padStart(2, "0")}…`;

    const slidesWithComments = new Set(allComments.map(c => c.slide));
    chapterButtons.forEach((d, i) => d.classList.toggle("has-comments", slidesWithComments.has(i + 1)));

    renderCommentsList();
  }

  function renderCommentsList() {
    cdList.textContent = "";
    if (cdError) {
      const errEl = document.createElement("div");
      errEl.className = "cd-error";
      errEl.textContent = cdError;
      cdList.appendChild(errEl);
    }
    if (!cdLoaded) {
      const empty = document.createElement("div");
      empty.className = "cd-empty";
      empty.textContent = "Loading comments…";
      cdList.appendChild(empty);
      return;
    }

    const slideNum = current + 1;
    const items = cdScope === "slide" ? allComments.filter(c => c.slide === slideNum) : allComments;
    if (items.length === 0) {
      if (cdError) return;
      const empty = document.createElement("div");
      empty.className = "cd-empty";
      empty.textContent = cdScope === "slide"
        ? `No comments on Slide ${String(slideNum).padStart(2, "0")} yet. Leave feedback for the team below.`
        : "No comments yet. Pick any slide and leave the first note below.";
      cdList.appendChild(empty);
      return;
    }

    items.forEach(c => {
      const card = document.createElement("div");
      card.className = "cd-item";

      const top = document.createElement("div");
      top.className = "cd-item-top";

      const authorWrap = document.createElement("div");
      authorWrap.className = "cd-author-wrap";

      const avatar = document.createElement("span");
      avatar.className = "cd-avatar";
      avatar.textContent = c.author.trim().slice(0, 1).toUpperCase();

      const author = document.createElement("span");
      author.className = "cd-author";
      author.textContent = c.author;

      authorWrap.append(avatar, author);

      const meta = document.createElement("div");
      meta.className = "cd-meta";

      if (cdScope === "all") {
        const jump = document.createElement("button");
        jump.type = "button";
        jump.className = "cd-slide-jump";
        jump.textContent = `S${String(c.slide).padStart(2, "0")}`;
        jump.addEventListener("click", () => goTo(c.slide - 1));
        meta.appendChild(jump);
      }

      const ver = document.createElement("span");
      ver.textContent = `${c.version.toUpperCase()} · ${formatRelTime(c.createdAt)}`;
      meta.appendChild(ver);

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "cd-del";
      delBtn.title = "Delete comment";
      delBtn.textContent = "×";
      delBtn.addEventListener("click", () => deleteComment(c.pathname, delBtn));
      meta.appendChild(delBtn);

      top.append(authorWrap, meta);

      const body = document.createElement("div");
      body.className = "cd-body";
      body.textContent = c.text;

      card.append(top, body);
      cdList.appendChild(card);
    });
  }

  async function loadComments() {
    const seq = ++loadSeq;
    try {
      const res = await fetch(`/api/comments?version=${encodeURIComponent(deckVersion)}`, { cache: "no-store" });
      if (!res.ok) {
        if (res.status === 404) {
          throw new Error("Live comments require the Vercel deployment (/api/comments returned 404).");
        }
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || `HTTP ${res.status}`);
      }
      const data = await res.json();
      if (seq !== loadSeq) return;
      allComments = data.comments;
      cdError = "";
      cdLoaded = true;
    } catch (err) {
      if (seq !== loadSeq) return;
      console.error("Failed to load comments:", err);
      cdError = `Could not load comments: ${err.message}`;
      cdLoaded = true;
    }
    syncCommentsForSlide(false);
  }

  async function deleteComment(pathname, btn) {
    btn.disabled = true;
    loadSeq += 1;
    try {
      const res = await fetch(`/api/comments?pathname=${encodeURIComponent(pathname)}`, { method: "DELETE" });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || `HTTP ${res.status}`);
      }
      allComments = allComments.filter(c => c.pathname !== pathname);
      cdError = "";
      syncCommentsForSlide(false);
    } catch (err) {
      console.error("Failed to delete comment:", err);
      cdError = `Could not delete comment: ${err.message}`;
      renderCommentsList();
    }
  }

  cdBtn.addEventListener("click", toggleCommentsDrawer);
  document.getElementById("cd-close").addEventListener("click", closeCommentsDrawer);
  document.getElementById("cd-refresh").addEventListener("click", loadComments);

  cdFilterSlide.addEventListener("click", () => {
    cdScope = "slide";
    cdError = "";
    cdFilterSlide.classList.add("active");
    cdFilterAll.classList.remove("active");
    renderCommentsList();
  });
  cdFilterAll.addEventListener("click", () => {
    cdScope = "all";
    cdError = "";
    cdFilterAll.classList.add("active");
    cdFilterSlide.classList.remove("active");
    renderCommentsList();
  });

  cdText.addEventListener("keydown", e => {
    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
      e.preventDefault();
      cdForm.requestSubmit(cdSubmit);
    }
  });

  cdForm.addEventListener("submit", async e => {
    e.preventDefault();
    if (cdSubmit.disabled) return;
    const author = cdAuthor.value.trim();
    const text = cdText.value.trim();
    if (!author || !text) return;

    localStorage.setItem("rokid_slides_author", author);
    loadSeq += 1;
    cdSubmit.disabled = true;
    cdSubmit.textContent = "Posting…";
    try {
      const res = await fetch("/api/comments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ version: deckVersion, slide: current + 1, author, text })
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || `HTTP ${res.status}`);
      }
      const { comment } = await res.json();
      allComments.push(comment);
      cdText.value = "";
      cdError = "";
      cdLoaded = true;
      syncCommentsForSlide(false);
      cdList.scrollTop = cdList.scrollHeight;
    } catch (err) {
      console.error("Failed to post comment:", err);
      cdError = `Failed to post comment: ${err.message}`;
      renderCommentsList();
    } finally {
      cdSubmit.disabled = false;
      cdSubmit.textContent = "Post Comment";
    }
  });

  /* ---------- Init ---------- */
  function navigateFromHash() {
    const match = location.hash.match(/^#slide-(\d+)$/);
    goTo(match ? Number(match[1]) - 1 : 0);
  }
  window.addEventListener("hashchange", navigateFromHash);
  current = -1;
  navigateFromHash();
  if (!cdBtn.hidden) loadComments();
})();
