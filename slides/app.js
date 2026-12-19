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
  const chromeDots = document.getElementById("chrome-dots");

  let current = 0;
  const cleanups = new Map();

  function findSlideIndex(label) {
    return slides.findIndex(s => s.dataset.label === label);
  }

  /* ---------- 1. Responsive 16:9 Scaling & HiDPI Canvas Helper ---------- */
  function fitStage() {
    const scale = Math.min(window.innerWidth / STAGE_W, window.innerHeight / STAGE_H);
    stage.style.transform = `scale(${scale})`;
    if (slides[current].dataset.label === "Training Curve") drawS11();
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
  slides.forEach((s, i) => {
    const dot = document.createElement("button");
    dot.className = "chrome-dot";
    dot.title = `${String(i + 1).padStart(2, "0")} · ${s.dataset.label}`;
    dot.addEventListener("click", () => goTo(i));
    chromeDots.appendChild(dot);
  });
  const dotEls = Array.from(chromeDots.children);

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
    dotEls.forEach((d, i) => d.classList.toggle("active", i === current));
    stage.classList.toggle("on-dark", slides[current].dataset.theme === "dark");
    stage.classList.toggle("on-slide-1", current === 0);

    chromeCounter.textContent = `${String(current + 1).padStart(2, "0")} / ${String(slides.length).padStart(2, "0")}`;
    history.replaceState(null, "", `#slide-${current + 1}`);
    syncCommentsForSlide();

    const enterFn = slideControllers[slides[current].dataset.label];
    if (enterFn) {
      const cleanup = enterFn();
      if (typeof cleanup === "function") cleanups.set(current, cleanup);
    }
  }

  document.getElementById("btn-prev").addEventListener("click", () => goTo(current - 1));
  document.getElementById("btn-next").addEventListener("click", () => goTo(current + 1));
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
  document.getElementById("s2-toggle-modal").addEventListener("click", () => s2Modal.classList.toggle("open"));

  /* =========================================================
     SLIDE 03: ON-GLASSES WORKFLOW
     ========================================================= */
  const s3Steps = Array.from(document.querySelectorAll(".s3-step-btn"));
  const s3Cards = Array.from(document.querySelectorAll(".s3-card"));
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
    s3Timer = setInterval(() => {
      idx = (idx + 1) % 5;
      setS3Step(idx);
    }, 1800);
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
    grid.innerHTML = colHtml(d.rows.slice(0, 5)) + colHtml(d.rows.slice(5, 10));
    void grid.offsetWidth;
    grid.querySelectorAll(".lb-fill").forEach(el => {
      el.style.width = `${el.dataset.pct}%`;
    });
  }
  document.getElementById("s5-btn-local").addEventListener("click", () => renderLeaderboard("local"));
  document.getElementById("s5-btn-global").addEventListener("click", () => renderLeaderboard("global"));

  /* =========================================================
     SLIDE 06: 10-SECOND SAMPLED DEMO VIDEO
     ========================================================= */
  const s6Video = document.getElementById("s6-video");
  const s6Clock = document.getElementById("s6-clock");
  const s6Prog = document.getElementById("s6-prog-fill");
  const s6Phases = Array.from(document.querySelectorAll(".s6-phase"));

  document.getElementById("s6-play-btn").addEventListener("click", () => {
    if (s6Video.paused) safePlay(s6Video);
    else s6Video.pause();
  });
  document.getElementById("s6-restart-btn").addEventListener("click", () => {
    s6Video.currentTime = 0;
    safePlay(s6Video);
  });

  function syncS6() {
    const t = s6Video.currentTime;
    const hasDur = Number.isFinite(s6Video.duration) && s6Video.duration > 0;
    s6Clock.textContent = hasDur ? `32× · ${t.toFixed(1)}s / ${s6Video.duration.toFixed(1)}s` : `32× · ${t.toFixed(1)}s`;
    s6Prog.style.width = hasDur ? `${Math.min(100, (t / s6Video.duration) * 100)}%` : "0%";
    s6Phases.forEach(item => {
      const [a, b] = item.dataset.range.split(",").map(Number);
      item.classList.toggle("active", t >= a && t < b);
    });
  }
  s6Video.addEventListener("timeupdate", syncS6);
  s6Video.addEventListener("loadedmetadata", syncS6);

  /* ---------- Slide 06: Live 3D Scene & Hand Reconstruction Canvas ---------- */
  function startS6Recon() {
    const canvas = document.getElementById("s6-recon-canvas");
    const ctx = canvas.getContext("2d");
    let rafId = 0;

    // 3D metric point cloud of kitchen counter + sink + pot silhouette
    const cloud = [];
    for (let x = -2.2; x <= 2.2; x += 0.32) {
      for (let z = -1.2; z <= 1.2; z += 0.32) {
        const inSink = Math.abs(x) < 0.75 && Math.abs(z) < 0.55;
        const y = inSink ? -0.32 : 0.0;
        cloud.push({ x, y, z, c: inSink ? "#3b82f6" : "#94a3b8" });
      }
    }
    // 3D cylindrical pot / plate cluster rising on counter
    for (let a = 0; a < Math.PI * 2; a += 0.42) {
      for (let h = 0.05; h <= 0.52; h += 0.16) {
        cloud.push({ x: 1.15 + Math.cos(a) * 0.38, y: h, z: Math.sin(a) * 0.38, c: "#10b981" });
      }
    }

    // Articulated 3D hand skeleton template (wrist + 5 fingers)
    const handLocal = [
      [0, 0, 0],
      [-0.26, -0.08, 0.18], [-0.42, -0.18, 0.32],
      [-0.14, -0.05, 0.34], [-0.18, -0.16, 0.52],
      [0.0, -0.04, 0.38], [0.0, -0.16, 0.56],
      [0.14, -0.05, 0.34], [0.16, -0.15, 0.50],
      [0.25, -0.07, 0.25], [0.30, -0.15, 0.38]
    ];
    const handEdges = [[0,1],[1,2],[0,3],[3,4],[0,5],[5,6],[0,7],[7,8],[0,9],[9,10]];

    function proj(x, y, z, yaw, cx, cy, sc) {
      const rx = x * Math.cos(yaw) - z * Math.sin(yaw);
      const rz = x * Math.sin(yaw) + z * Math.cos(yaw);
      const pitch = 0.46;
      const ry = y * Math.cos(pitch) + rz * Math.sin(pitch);
      const depth = -y * Math.sin(pitch) + rz * Math.cos(pitch) + 5.2;
      const persp = sc / depth;
      return { x: cx + rx * persp, y: cy - ry * persp };
    }

    function draw(now) {
      const { W, H } = sizeCanvas(canvas, ctx);
      ctx.clearRect(0, 0, W, H);
      const t = now * 0.001;
      const yaw = Math.sin(t * 0.55) * 0.52 - 0.32;
      const cx = W * 0.52, cy = H * 0.52, sc = Math.min(W, H) * 1.15;

      // Ground metric wireframe grid
      ctx.strokeStyle = "rgba(148, 163, 184, 0.26)";
      ctx.lineWidth = 1;
      for (let g = -2.2; g <= 2.21; g += 0.55) {
        const a = proj(g, 0, -1.2, yaw, cx, cy, sc);
        const b = proj(g, 0, 1.2, yaw, cx, cy, sc);
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      }
      for (let g = -1.2; g <= 1.21; g += 0.6) {
        const a = proj(-2.2, 0, g, yaw, cx, cy, sc);
        const b = proj(2.2, 0, g, yaw, cx, cy, sc);
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      }

      // Reconstructed 3D scene point cloud
      cloud.forEach(pt => {
        const p = proj(pt.x, pt.y, pt.z, yaw, cx, cy, sc);
        ctx.fillStyle = pt.c;
        ctx.beginPath();
        ctx.arc(p.x, p.y, pt.c === "#10b981" ? 2.6 : 2.0, 0, Math.PI * 2);
        ctx.fill();
      });

      // 6-DoF Rokid Glasses Camera Frustum hovering above scene
      const camPos = { x: -1.1 + Math.sin(t * 0.9) * 0.25, y: 1.25, z: -0.95 };
      const frustumPts = [
        camPos,
        { x: camPos.x + 0.32, y: camPos.y - 0.35, z: camPos.z + 0.52 },
        { x: camPos.x - 0.10, y: camPos.y - 0.35, z: camPos.z + 0.62 },
        { x: camPos.x - 0.10, y: camPos.y - 0.08, z: camPos.z + 0.62 },
        { x: camPos.x + 0.32, y: camPos.y - 0.08, z: camPos.z + 0.52 }
      ].map(v => proj(v.x, v.y, v.z, yaw, cx, cy, sc));

      ctx.strokeStyle = "#2563eb";
      ctx.lineWidth = 1.5;
      for (let i = 1; i <= 4; i++) {
        ctx.beginPath(); ctx.moveTo(frustumPts[0].x, frustumPts[0].y); ctx.lineTo(frustumPts[i].x, frustumPts[i].y); ctx.stroke();
      }
      ctx.beginPath();
      ctx.moveTo(frustumPts[1].x, frustumPts[1].y);
      for (let i = 2; i <= 4; i++) ctx.lineTo(frustumPts[i].x, frustumPts[i].y);
      ctx.closePath();
      ctx.stroke();

      // Animated 3D wrist trajectory arc + articulated hand mesh
      ctx.strokeStyle = "#10b981";
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      for (let k = 0; k <= 24; k++) {
        const u = k / 24;
        const tx = -0.65 + u * 1.75;
        const ty = 0.28 + Math.sin(u * Math.PI) * 0.46;
        const tz = -0.15 + Math.sin(u * Math.PI * 2) * 0.22;
        const p = proj(tx, ty, tz, yaw, cx, cy, sc);
        if (k === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y);
      }
      ctx.stroke();
      ctx.setLineDash([]);

      const phaseU = (Math.sin(t * 1.1) + 1) * 0.5;
      const hx = -0.65 + phaseU * 1.75;
      const hy = 0.28 + Math.sin(phaseU * Math.PI) * 0.46;
      const hz = -0.15 + Math.sin(phaseU * Math.PI * 2) * 0.22;
      const joints = handLocal.map(([lx, ly, lz]) => proj(hx + lx, hy + ly, hz + lz, yaw, cx, cy, sc));

      ctx.strokeStyle = "#059669";
      ctx.lineWidth = 2.2;
      handEdges.forEach(([a, b]) => {
        ctx.beginPath(); ctx.moveTo(joints[a].x, joints[a].y); ctx.lineTo(joints[b].x, joints[b].y); ctx.stroke();
      });
      joints.forEach((j, idx) => {
        ctx.fillStyle = idx === 0 ? "#2563eb" : "#10b981";
        ctx.beginPath(); ctx.arc(j.x, j.y, idx === 0 ? 4 : 2.6, 0, Math.PI * 2); ctx.fill();
      });

      // Subtle legend tags inside canvas corners
      ctx.fillStyle = "#2563eb";
      ctx.font = "700 10.5px 'JetBrains Mono', monospace";
      ctx.fillText("CAM 6-DoF", frustumPts[0].x - 36, frustumPts[0].y - 10);
      ctx.fillStyle = "#059669";
      ctx.fillText("3D HAND TRAJECTORY", 14, H - 12);

      rafId = requestAnimationFrame(draw);
    }

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }

  /* =========================================================
     SLIDE 08: ADMIN 02 DETAIL (SKILL EXTRACTION)
     ========================================================= */
  const S8_SLICES = [
    {
      start: 0.0, end: 2.5, skill: "rinse_and_scrub",
      pre: "Ceramic plate sits in the sink basin under the faucet while left hand grasps the outer rim.",
      act: "Left hand tilts the plate ~35° under running water while right hand sweeps a sponge across the surface.",
      post: "Residue is cleared; both hands lift the clean plate out of the water stream for racking.",
      claims: ["Contact: sponge ↔ plate", "Affordance: outer-rim pinch", "Constraint: keep inside basin"]
    },
    {
      start: 2.5, end: 5.0, skill: "reorient",
      pre: "Wet cutting board and dark wok rest upright on the sink edge awaiting full-surface rinsing.",
      act: "Both hands grip opposite edges to rotate the board and tilt the wok concave-side toward the stream.",
      post: "Both vessels drain cleanly into the sink and rest flat on the countertop.",
      claims: ["Contact: opposite-edge grip", "Relation: clears faucet neck", "Constraint: drain pooled water"]
    },
    {
      start: 5.0, end: 7.5, skill: "insert_and_seat",
      pre: "Lower dishwasher rack is pulled out, exposing open vertical tines and utensil compartments.",
      act: "Hands align utensils vertically above basket slots and lower axially until handles rest flush.",
      post: "Utensils remain upright and mechanically supported inside rack slots after release.",
      claims: ["Affordance: vertical tines", "Constraint: axial downward path", "Relation: seated flush in slot"]
    },
    {
      start: 7.5, end: 10.0, skill: "relocate",
      pre: "Large stainless-steel pot rests on the prep counter while the stovetop burner grate is clear.",
      act: "Both hands grasp symmetric side handles, lift over counter items, transport level, and seat onto burner.",
      post: "Pot sits level and self-supported on the stove grate; hands release and adjust stove dial.",
      claims: ["Contact: bimanual handles", "Constraint: keep vessel level", "Relation: flat on burner grate"]
    }
  ];

  const s8Video = document.getElementById("s8-video");
  const s8Segs = Array.from(document.querySelectorAll(".s8-seg"));
  const s8Playhead = document.getElementById("s8-playhead");
  let s8ActiveIdx = -1;

  function renderS8Slice(idx, phaseLabel = "Action") {
    const s = S8_SLICES[idx];
    if (idx !== s8ActiveIdx) {
      s8ActiveIdx = idx;
      s8Segs.forEach((el, i) => el.classList.toggle("active", i === idx));
      document.getElementById("s8-meta").textContent = `SLICE 0${idx + 1} / 04 · ${s.start.toFixed(1)}s → ${s.end.toFixed(1)}s`;
      document.getElementById("s8-title").textContent = s.skill;
      document.getElementById("s8-pre").textContent = s.pre;
      document.getElementById("s8-act").textContent = s.act;
      document.getElementById("s8-post").textContent = s.post;
      document.getElementById("s8-claims").innerHTML = s.claims.map(c => `<span class="claim-pill">${c}</span>`).join("");
    }
    document.getElementById("s8-live-pill").textContent = `${s.skill} · ${phaseLabel}`;
  }

  s8Segs.forEach(seg => {
    seg.addEventListener("click", () => {
      const idx = Number(seg.dataset.slice);
      s8Video.currentTime = S8_SLICES[idx].start + 0.05;
      renderS8Slice(idx, "Pre-State");
    });
  });

  s8Video.addEventListener("timeupdate", () => {
    if (!Number.isFinite(s8Video.duration) || s8Video.duration <= 0) return;
    const t = s8Video.currentTime;
    s8Playhead.style.left = `${Math.min(99.5, (t / s8Video.duration) * 100)}%`;
    let idx = S8_SLICES.findIndex(s => t >= s.start && t < s.end);
    if (idx < 0) idx = S8_SLICES.length - 1;
    const s = S8_SLICES[idx];
    const frac = (t - s.start) / (s.end - s.start);
    const phase = frac < 0.24 ? "Pre-State" : (frac > 0.78 ? "Post-State" : "Action");
    renderS8Slice(idx, phase);
  });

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
     SLIDE 10: AI LAB MODEL TRAINING PIPELINE (LIGHT CANVAS)
     ========================================================= */
  function startS10() {
    const canvas = document.getElementById("s10-canvas");
    const ctx = canvas.getContext("2d");
    let rafId = 0;
    const t0 = performance.now();

    const packets = Array.from({ length: 30 }, (_, i) => ({
      lane: i % 3,
      p: Math.random(),
      speed: 0.0042 + (i % 4) * 0.0009,
      side: i < 18 ? "in" : "out",
      color: i < 18 ? (i % 3 === 1 ? "#10b981" : "#2563eb") : "#10b981"
    }));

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

      const lx = 52, lw = 304;
      const mx = W * 0.5, my = H * 0.5;
      const rx = W - 360, rw = 308;

      const inputs = [
        { y: H * 0.24, title: "Egocentric Video", sub: "Collected by Rokid Glass users", color: "#2563eb" },
        { y: H * 0.50, title: "Grounded Transitions", sub: "Processed by our data pipeline", color: "#10b981" },
        { y: H * 0.76, title: "Distilled Data Library", sub: "Constraints, contacts & affordances", color: "#7c3aed" }
      ];

      const outputs = [
        { y: H * 0.33, title: "Stronger Robot Policies", sub: "Trained on verified human data", color: "#10b981" },
        { y: H * 0.67, title: "Better VLM Reasoning", sub: "Higher success · Fewer turns · Lower cost", color: "#2563eb" }
      ];

      // Column headers
      ctx.fillStyle = "#64748b";
      ctx.font = "700 11.5px 'JetBrains Mono', monospace";
      ctx.fillText("OUR DATA SUPPLY", lx, 38);
      ctx.fillText("MODEL GAINS FOR BUYERS", rx, 38);

      // Conduits
      inputs.forEach(s => {
        ctx.strokeStyle = "#cbd5e1";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(lx + lw, s.y);
        ctx.bezierCurveTo(lx + lw + 120, s.y, mx - 175, my, mx - 134, my);
        ctx.stroke();
      });

      // Return revenue arrow (AI Labs pay us -> data supply)
      const revY = H - 58;
      const revEndX = lx + lw + 6;
      ctx.strokeStyle = "rgba(16, 185, 129, 0.72)";
      ctx.lineWidth = 2.2;
      ctx.setLineDash([6, 5]);
      ctx.beginPath();
      ctx.moveTo(mx - 64, my + 150);
      ctx.quadraticCurveTo((revEndX + mx - 64) * 0.5, revY + 4, revEndX, revY);
      ctx.stroke();
      ctx.setLineDash([]);
      // Left-pointing arrowhead at curve end
      ctx.fillStyle = "#10b981";
      ctx.beginPath();
      ctx.moveTo(revEndX - 8, revY);
      ctx.lineTo(revEndX + 2, revY - 5);
      ctx.lineTo(revEndX + 2, revY + 5);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = "#059669";
      ctx.font = "700 12.5px 'JetBrains Mono', monospace";
      ctx.fillText("$$ AI Labs Pay Us for Data", revEndX + 16, revY + 26);

      outputs.forEach(o => {
        ctx.strokeStyle = "rgba(16, 185, 129, 0.45)";
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(mx + 134, my);
        ctx.bezierCurveTo(mx + 175, my, rx - 120, o.y, rx, o.y);
        ctx.stroke();
      });

      // Flowing packets
      packets.forEach(pk => {
        pk.p = (pk.p + pk.speed) % 1;
        let pt;
        if (pk.side === "in") {
          const s = inputs[pk.lane];
          pt = bezierPt({ x: lx + lw, y: s.y }, { x: lx + lw + 120, y: s.y }, { x: mx - 175, y: my }, { x: mx - 134, y: my }, pk.p);
        } else {
          const o = outputs[pk.lane % 2];
          pt = bezierPt({ x: mx + 134, y: my }, { x: mx + 175, y: my }, { x: rx - 120, y: o.y }, { x: rx, y: o.y }, pk.p);
        }
        ctx.fillStyle = pk.color;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pk.side === "in" ? 4.5 : 5.2, 0, Math.PI * 2);
        ctx.fill();
      });

      // Left cards
      inputs.forEach(s => {
        const h = 88, y = s.y - h / 2;
        ctx.fillStyle = "#ffffff";
        ctx.strokeStyle = "#e2e8f0";
        ctx.lineWidth = 1.5;
        drawRoundRect(lx, y, lw, h, 16);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = s.color;
        ctx.beginPath();
        ctx.arc(lx + 24, y + 32, 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#0f172a";
        ctx.font = "700 16px 'Plus Jakarta Sans', sans-serif";
        ctx.fillText(s.title, lx + 40, y + 37);
        ctx.fillStyle = "#64748b";
        ctx.font = "500 13px 'Plus Jakarta Sans', sans-serif";
        ctx.fillText(s.sub, lx + 40, y + 60);
      });

      // Center AI Lab Foundation Model
      const cw = 268, ch = 300;
      const cx = mx - cw / 2, cy = my - ch / 2;
      const pulse = 0.5 + 0.5 * Math.sin(elapsed * 3);

      const halo = ctx.createRadialGradient(mx, my, 40, mx, my, 220);
      halo.addColorStop(0, `rgba(37, 99, 235, ${0.14 + pulse * 0.06})`);
      halo.addColorStop(1, "rgba(37, 99, 235, 0)");
      ctx.fillStyle = halo;
      ctx.beginPath(); ctx.arc(mx, my, 220, 0, Math.PI * 2); ctx.fill();

      ctx.fillStyle = "#0f172a";
      ctx.strokeStyle = "#2563eb";
      ctx.lineWidth = 2;
      drawRoundRect(cx, cy, cw, ch, 24);
      ctx.fill();
      ctx.stroke();

      ctx.textAlign = "center";
      ctx.fillStyle = "#60a5fa";
      ctx.font = "700 12px 'JetBrains Mono', monospace";
      ctx.fillText("B2B BUYER · AI LABS", mx, cy + 36);
      ctx.fillStyle = "#ffffff";
      ctx.font = "700 21px 'Plus Jakarta Sans', sans-serif";
      ctx.fillText("Foundation Model", mx, cy + 64);

      // Animated Neural Network inside core
      const nodes = [];
      for (let c = 0; c < 4; c++) {
        for (let r = 0; r < 4; r++) {
          nodes.push({ c, r, x: cx + 48 + c * 57, y: cy + 102 + r * 38 });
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
        ctx.beginPath(); ctx.arc(n.x, n.y, 4 + g * 2.4, 0, Math.PI * 2); ctx.fill();
      });

      const ep = 1 + Math.floor((elapsed * 48) % 400);
      const loss = (2.45 * Math.exp(-ep / 130) + 0.18).toFixed(2);
      ctx.fillStyle = "#34d399";
      ctx.font = "700 13px 'JetBrains Mono', monospace";
      ctx.fillText(`Epoch ${String(ep).padStart(3, "0")}  ·  Loss ${loss} ↓`, mx, cy + ch - 26);
      ctx.textAlign = "left";

      // Right cards
      outputs.forEach(o => {
        const h = 104, y = o.y - h / 2;
        ctx.fillStyle = "#ffffff";
        ctx.strokeStyle = o.color;
        ctx.lineWidth = 1.8;
        drawRoundRect(rx, y, rw, h, 18);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "#0f172a";
        ctx.font = "700 17px 'Plus Jakarta Sans', sans-serif";
        ctx.fillText(o.title, rx + 24, y + 44);
        ctx.fillStyle = "#64748b";
        ctx.font = "500 12.5px 'Plus Jakarta Sans', sans-serif";
        ctx.fillText(o.sub, rx + 22, y + 70);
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
    goTo(findSlideIndex("Training Curve"), true);
  });
  document.getElementById("s11-replay").addEventListener("click", () => goTo(findSlideIndex("Training Curve"), true));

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

    // Point 1: Baseline (Hydrogen)
    out += `
      <g id="s12-pt1" opacity="0">
        <circle cx="${x1}" cy="${y1}" r="8.5" fill="#94a3b8" stroke="#ffffff" stroke-width="2.5"/>
        <text x="${x1}" y="${y1 + 26}" text-anchor="middle" fill="#64748b" font-family="Plus Jakarta Sans" font-size="12" font-weight="700">Baseline (Hydrogen)</text>
        <text x="${x1}" y="${y1 + 43}" text-anchor="middle" fill="#64748b" font-family="JetBrains Mono" font-size="11.5">(67%, $5.15)</text>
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
  document.getElementById("s12-replay").addEventListener("click", () => goTo(findSlideIndex("RoboCasa Impact"), true));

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
    let capability = 68.4;
    const sparkHistory = Array.from({ length: 44 }, (_, i) => 52 + i * 0.36 + Math.sin(i * 0.45) * 1.1);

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

    function drawSpark() {
      const { W, H } = sizeCanvas(sparkCanvas, sctx);
      sctx.clearRect(0, 0, W, H);
      const minV = 48, maxV = 100;

      sctx.lineWidth = 1;
      sctx.strokeStyle = "#e2e8f0";
      [0.25, 0.5, 0.75].forEach(f => {
        sctx.beginPath(); sctx.moveTo(0, H * f); sctx.lineTo(W, H * f); sctx.stroke();
      });

      const grad = sctx.createLinearGradient(0, 0, 0, H);
      grad.addColorStop(0, "rgba(16, 185, 129, 0.25)");
      grad.addColorStop(1, "rgba(16, 185, 129, 0.0)");

      sctx.beginPath();
      sparkHistory.forEach((v, i) => {
        const x = (i / (sparkHistory.length - 1)) * (W - 8);
        const y = H - ((Math.min(maxV, Math.max(minV, v)) - minV) / (maxV - minV)) * (H - 14) - 6;
        if (i === 0) sctx.moveTo(x, y); else sctx.lineTo(x, y);
      });
      sctx.strokeStyle = "#059669";
      sctx.lineWidth = 2.6;
      sctx.stroke();

      sctx.lineTo(W - 8, H);
      sctx.lineTo(0, H);
      sctx.closePath();
      sctx.fillStyle = grad;
      sctx.fill();

      const lastV = sparkHistory[sparkHistory.length - 1];
      const ly = H - ((Math.min(maxV, Math.max(minV, lastV)) - minV) / (maxV - minV)) * (H - 14) - 6;
      sctx.fillStyle = "#2563eb";
      sctx.beginPath(); sctx.arc(W - 8, ly, 4.5, 0, Math.PI * 2); sctx.fill();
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
        capability = Math.min(96.8, capability + 0.18);
        sparkHistory.shift();
        sparkHistory.push(capability);
        payEl.textContent = `$${Math.round(globalPayout).toLocaleString("en-US")}`;
        glassEl.textContent = activeGlasses.toLocaleString("en-US");
        capEl.textContent = `+${capability.toFixed(1)}% ↑`;
        drawSpark();
      }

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

    drawSpark();
    rafId = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(rafId);
  }

  /* =========================================================
     PER-SLIDE CONTROLLERS (KEYED BY data-label)
     ========================================================= */
  const slideControllers = {
    "Feed & Claim": () => {
      s2Modal.classList.remove("open");
      const timer = setTimeout(() => s2Modal.classList.add("open"), 800);
      return () => clearTimeout(timer);
    },
    "On-Glasses Flow": () => {
      startS3Loop();
      return () => { if (s3Timer) clearInterval(s3Timer); };
    },
    "My Status": () => {
      const c1 = animateNumber(document.getElementById("s4-kpi-earned"), 0, 27.60, 1000, x => `$${x.toFixed(2)}`);
      const c2 = animateNumber(document.getElementById("s4-kpi-clips"), 0, 4, 800, x => `${Math.round(x)}`);
      const c3 = animateNumber(document.getElementById("s4-kpi-score"), 0, 95, 950, x => `${Math.round(x)}%`);
      return () => { c1(); c2(); c3(); };
    },
    "Leaderboard": () => {
      renderLeaderboard(lbMode);
    },
    "32x Glasses Video": () => {
      s6Video.currentTime = 0;
      safePlay(s6Video);
      syncS6();
      const stopRecon = startS6Recon();
      return () => {
        s6Video.pause();
        stopRecon();
      };
    },
    "Admin 02 Detail": () => {
      s8Video.currentTime = 0;
      s8Playhead.style.left = "0%";
      s8ActiveIdx = -1;
      renderS8Slice(0, "Pre-State");
      safePlay(s8Video);
      return () => s8Video.pause();
    },
    "Admin 04 Distillation": () => {
      renderS9("relocate");
      return () => { document.getElementById("s9-sankey").innerHTML = ""; };
    },
    "B2B Data Marketplace": () => startS10(),
    "Training Curve": () => animateS11Sweep(),
    "RoboCasa Impact": () => animateS12(),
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
    dotEls.forEach((d, i) => d.classList.toggle("has-comments", slidesWithComments.has(i + 1)));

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
  const hashMatch = location.hash.match(/^#slide-(\d+)$/);
  const startIdx = hashMatch ? Math.max(0, Math.min(slides.length - 1, Number(hashMatch[1]) - 1)) : 0;
  current = -1;
  goTo(startIdx, true);
  loadComments();
})();
