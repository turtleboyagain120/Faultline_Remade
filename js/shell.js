/* ==========================================================================
   FAULTLINE: REMADE 1.0.0 - shell.js
   The interface layer: boot handoff, intro cinematic, main menu (with its
   animated city backdrop), the Experimental Lab selector with its
   disclaimer/acknowledge flow and per-mode launch panels, the shared
   settings screen (schema-driven, live-applied, key rebinding), records,
   credits, the pause menu (a distinct overlay - resume keeps the session),
   death / intermission / crash screens, the game loop wiring and the
   canvas scaling for the resolution-scale setting.
   Exposed as window.FAULTLINE.shell.
   ========================================================================== */
"use strict";

(function () {
  const NS = (window.FAULTLINE = window.FAULTLINE || {});
  const clamp = NS.engine.clamp;
  const lerp = NS.engine.lerp;
  const E = () => NS.engine;
  const G = () => NS.game;
  const VIEW_W = 960, VIEW_H = 540;

  const state = {
    booted: false,
    screen: "boot",
    experimentAckSeen: false,
    pendingMode: null,
    menuTime: 0,
    introTime: 0,
    introBeat: 0,
    loop: null,
    started: false,
    trollTimers: [],
    trollMoves: 0,
    autoRetryTimer: 0,
    autoNextTimer: 0
  };

  const el = (id) => document.getElementById(id);
  const escapeText = (s) => String(s === undefined || s === null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  function show(id) {
    const node = el(id);
    if (node) node.classList.remove("hidden");
  }
  function hide(id) {
    const node = el(id);
    if (node) node.classList.add("hidden");
  }
  /* The 2D HUD is owned by js/hud.js; this keeps its cache in sync. */
  function hudVisible(on) {
    if (NS.hud && NS.hud.setVisible) { NS.hud.setVisible(!!on); return; }
    const node = el("hud");
    if (node) node.classList.toggle("hidden", !on);
  }
  function showScreen(name) {
    for (const id of ["bootLoading", "introScreen", "menuScreen", "experimentsScreen",
      "speedrunScreen", "speedResultScreen", "settingsScreen", "recordsScreen", "creditsScreen",
      "extrasScreen", "guideScreen", "customRoofScreen", "customClearScreen", "vaultScreen", "vaultResultScreen", "replayScreen", "animationOverlay", "diagnosticsOverlay", "storyScreen", "shopScreen"]) hide(id);
    if (name) show(name);
    state.screen = name || "";
  }

  /* ================================================================== *
   * Boot
   * ================================================================== */
  async function boot(bootInfo) {
    if (state.booted) return;
    state.booted = true;
    state.tips = bootInfo.tips || [];

    bindMenuButtons();
    bindPauseButtons();
    bindDeathButtons();
    bindGlobalKeys();
    setupCanvas();

    const params = new URLSearchParams(location.search);
    if (params.get("animlab") === "1") {
      /* 3D build links here: open the shared Animation Lab straight away. */
      hide("bootLoading");
      showScreen(null);
      if (NS.animation && NS.animation.open) NS.animation.open();
      NS.audio.music("lab");
    } else {
      const sawIntro = E().storageGet("sawIntro", false);
      if (!sawIntro) {
        startIntro();
      } else {
        enterMenu();
      }
    }
    hide("bootLoading");
    syncAiButton();

    /* main loop */
    state.loop = E().makeLoop(tick, draw);
    state.loop.start();
    NS.diagnostics.log("Shell booted - main loop running", "info");
  }

  /* ================================================================== *
   * Intro cinematic
   * ================================================================== */
  const INTRO_BEATS = [
    { t: 0.6, text: "Earth is losing. The skyline belongs to the Syndicate." },
    { t: 3.8, text: "They did not expect a creature from another star." },
    { t: 7.0, text: "You are XEN-7. Hyper-advanced. Outnumbered. Unstoppable." },
    { t: 10.2, text: "Drop onto the rooftops. Break their lines. Save the day." },
    { t: 13.4, text: "Beware the twin that wears your face." }
  ];
  const INTRO_END = 18.5;

  function startIntro() {
    state.screen = "intro";
    state.introTime = 0;
    state.introBeat = 0;
    showScreen("introScreen");
    NS.audio.music("menu");
  }

  function updateIntro(dt) {
    state.introTime += dt;
    const textEl = el("introText");
    if (textEl) {
      let text = "";
      for (const b of INTRO_BEATS) {
        if (state.introTime >= b.t) text = b.text;
      }
      if (textEl.textContent !== text) {
        textEl.textContent = text;
        textEl.style.opacity = "0";
        textEl.style.transition = "opacity .8s";
        window.requestAnimationFrame(() => { textEl.style.opacity = "1"; });
      }
    }
    if (state.introTime > INTRO_END) finishIntro();
  }

  /* Animated intro: parallax storm skyline, moon, lightning, rain, a hovering
     dropship, the hero sprinting across the foreground and the twin reveal. */
  function drawIntro(ctx) {
    const t = state.introTime;
    const W = VIEW_W, H = VIEW_H;
    const reduce = E().settings.reduceMotion;
    const horizon = H * 0.74;
    if (!state.introArt) {
      let s = 91357;
      const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
      const stars = [], drops = [];
      for (let i = 0; i < 70; i += 1) stars.push({ x: rnd() * W, y: rnd() * H * 0.62, r: 0.5 + rnd() * 1.3, ph: rnd() * 6.28 });
      for (let i = 0; i < 90; i += 1) drops.push({ x: rnd() * (W + 160), y: rnd() * H, len: 10 + rnd() * 18, sp: 520 + rnd() * 420, a: 0.06 + rnd() * 0.14 });
      state.introArt = { stars, drops };
    }
    const art = state.introArt;

    /* sky gradient with a slow dawn shift */
    const sky = ctx.createLinearGradient(0, 0, 0, horizon + 60);
    sky.addColorStop(0, "#02050a");
    sky.addColorStop(0.5, "#06121e");
    sky.addColorStop(0.85, "#0b2233");
    sky.addColorStop(1, "#133046");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, H);

    /* stars twinkle */
    for (const st of art.stars) {
      const a = 0.35 + 0.35 * Math.sin(t * 1.7 + st.ph);
      ctx.fillStyle = `rgba(190, 235, 255, ${a})`;
      ctx.fillRect(st.x, st.y, st.r, st.r);
    }

    /* moon with halo */
    const mx = W * 0.80, my = H * 0.24;
    const halo = ctx.createRadialGradient(mx, my, 8, mx, my, 120);
    halo.addColorStop(0, "rgba(150, 210, 240, 0.30)");
    halo.addColorStop(1, "rgba(150, 210, 240, 0)");
    ctx.fillStyle = halo;
    ctx.fillRect(mx - 120, my - 120, 240, 240);
    ctx.fillStyle = "#b9d8ea";
    ctx.beginPath(); ctx.arc(mx, my, 42, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "rgba(8, 20, 32, 0.35)";
    ctx.beginPath(); ctx.arc(mx - 12, my - 8, 9, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(mx + 14, my + 12, 6, 0, Math.PI * 2); ctx.fill();

    /* lightning: slow scheduled double strike, softened by reduce motion */
    const flash = (() => {
      if (reduce) return 0;
      const local = t % 5.8;
      if (local < 0.10) return 1;
      if (local > 0.20 && local < 0.28) return 0.7;
      return 0;
    })();
    if (flash > 0) {
      ctx.fillStyle = `rgba(150, 220, 255, ${0.16 * flash})`;
      ctx.fillRect(0, 0, W, H);
    }
    if (!reduce && (t % 5.8) < 0.45) {
      let bx = W * (0.26 + 0.18 * Math.floor(t / 5.8) % 2), by = 0;
      ctx.strokeStyle = "rgba(190, 240, 255, 0.85)";
      ctx.lineWidth = 2.2;
      ctx.beginPath(); ctx.moveTo(bx, by);
      let seed = Math.floor(t / 5.8) * 97 + 13;
      for (let i = 0; i < 9; i += 1) {
        seed = (seed * 1103515245 + 12345) & 0x7fffffff;
        bx += ((seed % 44) - 22) * 1.1;
        by += 26 + (seed % 14);
        ctx.lineTo(bx, by);
      }
      ctx.stroke();
    }

    /* far skyline layer (slow parallax) */
    const panFar = reduce ? 0 : t * 9;
    for (let i = -1; i < 16; i += 1) {
      const bw = 70 + ((i * 37) % 34);
      const x = i * 82 - (panFar % 82) - 20;
      const h = 120 + ((i * 7919) % 6) * 32;
      ctx.fillStyle = "#081420";
      ctx.fillRect(x, horizon - h + 34, bw, h);
    }

    /* mid skyline layer (faster parallax) + lit windows + neon signs */
    const panMid = reduce ? 0 : t * 24;
    for (let i = -1; i < 13; i += 1) {
      const bw = 96 + ((i * 53) % 46);
      const x = i * 118 - (panMid % 118) - 30;
      const h = 150 + ((i * 7919) % 5) * 46;
      const top = horizon - h + 40;
      ctx.fillStyle = i % 2 ? "#0b1a28" : "#0a1622";
      ctx.fillRect(x, top, bw, h);
      ctx.fillStyle = "rgba(120, 200, 235, 0.55)";
      ctx.fillRect(x + 8, top - 6, bw - 16, 4);
      for (let wy = top + 14; wy < horizon + 10; wy += 22) {
        for (let wx = x + 10; wx < x + bw - 12; wx += 16) {
          if (((wx * 7 + wy * 13 + i * 5) % 11) < 3) continue;
          const flick = 0.35 + 0.35 * Math.sin(t * (1.2 + (wx % 5) * 0.2) + wx);
          ctx.fillStyle = ((wx + wy + i) % 5 === 0) ? `rgba(255, 190, 100, ${flick})` : `rgba(77, 247, 255, ${flick * 0.7})`;
          ctx.fillRect(wx, wy, 7, 9);
        }
      }
      if (i % 3 === 0) {
        const neon = i % 2 ? "#ff2d55" : "#4df7ff";
        const pulse = 0.55 + 0.3 * Math.sin(t * 3.1 + i);
        ctx.fillStyle = `rgba(${neon === "#ff2d55" ? "255, 45, 85" : "77, 247, 255"}, ${pulse * 0.55})`;
        ctx.fillRect(x + 14, top + 28, Math.min(bw - 28, 44), 9);
      }
    }

    /* elevated maglev train sliding along the horizon */
    if (!reduce) {
      const trainX = W + 260 - ((t * 150) % (W + 520));
      ctx.fillStyle = "#0d2334";
      ctx.fillRect(0, horizon - 6, W, 5);
      ctx.fillStyle = "#12324a";
      ctx.fillRect(trainX, horizon - 25, 210, 19);
      ctx.fillStyle = "rgba(77, 247, 255, 0.85)";
      for (let c = 0; c < 5; c += 1) ctx.fillRect(trainX + 12 + c * 38, horizon - 20, 22, 7);
      ctx.fillStyle = "rgba(255, 45, 85, 0.9)";
      ctx.fillRect(trainX - 2, horizon - 20, 5, 7);
    }

    /* rain */ 
    if (!reduce) {
      ctx.strokeStyle = "rgba(150, 210, 240, 0.22)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (const d of art.drops) {
        const y = (d.y + t * d.sp) % (H + 40) - 20;
        const x = (d.x - t * d.sp * 0.22) % (W + 160);
        ctx.moveTo(x, y);
        ctx.lineTo(x - d.sl * 8, y + d.len);
      }
      ctx.stroke();
    }

    /* rooftop foreground slab */
    ctx.fillStyle = "#04090f";
    ctx.fillRect(0, H - 96, W, 96);
    ctx.fillStyle = "rgba(77, 247, 255, 0.18)";
    ctx.fillRect(0, H - 96, W, 2);

    /* dropship crossing the top of the frame with searchlight */
    const shipX = reduce ? W * 0.3 : -160 + ((t * 58) % (W + 320));
    const shipY = H * 0.20 + Math.sin(t * 1.4) * 6;
    ctx.save();
    ctx.strokeStyle = "rgba(150, 220, 255, 0.16)";
    ctx.lineWidth = 26;
    ctx.beginPath(); ctx.moveTo(shipX + 44, shipY + 8); ctx.lineTo(shipX + 120, H - 96); ctx.stroke();
    ctx.fillStyle = "#0c1622";
    ctx.beginPath();
    ctx.moveTo(shipX - 52, shipY); ctx.lineTo(shipX + 46, shipY - 14);
    ctx.lineTo(shipX + 70, shipY + 4); ctx.lineTo(shipX + 34, shipY + 12); ctx.lineTo(shipX - 44, shipY + 10);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = "rgba(255, 45, 85, 0.9)";
    ctx.fillRect(shipX - 58, shipY - 2, 8, 4);
    ctx.fillStyle = "rgba(77, 247, 255, 0.9)";
    ctx.fillRect(shipX + 20, shipY + 2, 12, 4);
    ctx.restore();

    /* the hero (XEN-7, cyan) sprints in from the left after the second beat */
    if (t > 3.2) {
      const enter = clamp((t - 3.2) / 1.1, 0, 1);
      const hx = -60 + enter * (W * 0.36 + 60) + Math.sin(t * 2.2) * 6;
      const hy = H - 150;
      const stride = t * 11.5;
      const s1 = Math.sin(stride), s2 = Math.sin(stride + Math.PI);
      ctx.save();
      ctx.globalAlpha = enter * 0.95;
      ctx.strokeStyle = "#4df7ff";
      ctx.lineWidth = 6;
      ctx.lineCap = "round";
      ctx.shadowColor = "#4df7ff";
      ctx.shadowBlur = 16;
      /* legs */
      ctx.beginPath();
      ctx.moveTo(hx, hy); ctx.lineTo(hx + s1 * 26 + 6, hy + 38); ctx.lineTo(hx + s1 * 36 + 12, hy + 78 - Math.max(0, s1) * 14);
      ctx.moveTo(hx, hy); ctx.lineTo(hx + s2 * 26 + 6, hy + 38); ctx.lineTo(hx + s2 * 36 + 12, hy + 78 - Math.max(0, s2) * 14);
      /* torso leaning forward */
      ctx.moveTo(hx, hy); ctx.lineTo(hx + 18, hy - 40);
      /* arms pump */
      ctx.moveTo(hx + 18, hy - 40); ctx.lineTo(hx + 18 + s2 * 24, hy - 22); ctx.lineTo(hx + 18 + s2 * 34, hy - 4);
      ctx.moveTo(hx + 18, hy - 40); ctx.lineTo(hx + 18 + s1 * 24, hy - 22); ctx.lineTo(hx + 18 + s1 * 34, hy - 4);
      /* head */
      ctx.stroke();
      ctx.fillStyle = "#bffcff";
      ctx.beginPath(); ctx.arc(hx + 25, hy - 52, 11, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }

    /* the twin appears in the last beat: red, mirrored, with a pulsing visor */
    if (t > 13.2) {
      const appear = clamp((t - 13.2) / 1.6, 0, 1);
      const px = W * 0.76, py = H - 176;
      const glitch = Math.sin(t * 23) * (1 - appear) * 10;
      ctx.save();
      ctx.globalAlpha = appear * 0.9;
      ctx.strokeStyle = "#ff2d55";
      ctx.lineWidth = 5;
      ctx.lineCap = "round";
      ctx.shadowColor = "#ff2d55";
      ctx.shadowBlur = 18;
      ctx.translate(glitch, 0);
      ctx.beginPath();
      ctx.moveTo(px, py); ctx.lineTo(px, py - 62);
      ctx.moveTo(px, py - 62); ctx.lineTo(px + 18, py - 88);
      ctx.moveTo(px, py - 50); ctx.lineTo(px - 28, py - 30);
      ctx.moveTo(px, py - 50); ctx.lineTo(px + 28, py - 22);
      ctx.moveTo(px, py); ctx.lineTo(px - 22, py + 46);
      ctx.moveTo(px, py); ctx.lineTo(px + 24, py + 48);
      ctx.stroke();
      ctx.restore();
      const eye = 0.55 + 0.45 * Math.sin(t * 5);
      ctx.save();
      ctx.globalAlpha = appear;
      ctx.fillStyle = `rgba(255, 45, 85, ${0.6 + eye * 0.4})`;
      ctx.beginPath(); ctx.arc(px + 24, py - 94, 5, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(px + 13, py - 94, 4, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }

    /* vignette + progress bar */
    const vg = ctx.createRadialGradient(W / 2, H / 2, H * 0.32, W / 2, H / 2, H * 0.82);
    vg.addColorStop(0, "rgba(0, 0, 0, 0)");
    vg.addColorStop(1, "rgba(0, 0, 0, 0.72)");
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "rgba(77, 247, 255, 0.5)";
    ctx.fillRect(0, H - 3, W * clamp(t / INTRO_END, 0, 1), 3);
  }

  function finishIntro() {
    E().storageSet("sawIntro", true);
    enterMenu();
  }

  /* ================================================================== *
   * Main menu + animated backdrop
   * ================================================================== */
  function syncAiButton() {
    const btn = el("btnAiPlay");
    const on = !!(NS.ai && NS.ai.isEnabled());
    if (btn) {
      const label = on ? "AI MODE: ON (THIS SESSION)" : "AI MODE: OFF";
      if (btn.textContent !== label) btn.textContent = label;
      btn.classList.toggle("ai-on", on);
      btn.setAttribute("aria-pressed", on ? "true" : "false");
    }
  }

  function enterMenu() {
    if (el("trollModal")) closeTroll();
    if (NS.ops && NS.ops.closeReplay) NS.ops.closeReplay();
    window.clearTimeout(state.autoRetryTimer);
    window.clearTimeout(state.autoNextTimer);
    hide("storyClear");
    /* never leave a death or pause overlay over the menu */
    hide("deathScreen");
    hide("pauseMenu");
    if (NS.story && NS.story.close) NS.story.close();
    if (NS.shop && NS.shop.close) NS.shop.close();
    if (NS.custom && NS.custom.close) NS.custom.close();
    if (NS.vault && NS.vault.close) NS.vault.close();
    if (NS.profile) { if (NS.profile.endRunSession) NS.profile.endRunSession(); if (NS.profile.refreshMenu) NS.profile.refreshMenu(); }
    const speedHud = el("speedRunHud");
    if (speedHud) speedHud.classList.add("hidden");
    const speedCount = el("speedCountdown");
    if (speedCount) speedCount.classList.add("hidden");
    showScreen("menuScreen");
    state.screen = "menu";
    if (NS.audio && NS.audio.duck) NS.audio.duck(false);
    NS.audio.music("menu");
    G().stopRun();
    hide("gameStage");
    const stage = el("gameStage");
    if (stage) stage.classList.add("hidden");
    hudVisible(false);
    const version = el("menuVersion");
    if (version) {
      const sess = E().session || { number: 1 };
      const blood = (E().settings && E().settings.bloodMode) || "16+";
      version.textContent = `REMAKE v${E().version} · SESSION ${sess.number} · BLOOD ${blood}`;
    }
    syncAiButton();
    /* The quotation/hint line under the menu (including under Credits) was removed in the remastered UI. */
    const hint = el("menuHint");
    if (hint) { hint.textContent = ""; hint.hidden = true; }
    const restore = el("btnRestore");
    if (restore) restore.style.display = G().storedCheckpoint() ? "" : "none";
  }

  /* Deterministic art data for the painted menu backdrop (built once). */
  function buildMenuArt(W, H, S) {
    let s = 7731;
    const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
    const stars = [], far = [], mid = [], windows = [], signs = [], rain = [];
    const area = (W * H) / (VIEW_W * VIEW_H);
    const starCount = Math.round(54 * Math.max(1, Math.min(3, area)));
    for (let i = 0; i < starCount; i += 1) {
      stars.push({ x: rnd() * W, y: rnd() * H * 0.52, r: (0.5 + rnd() * 1.2) * S, ph: rnd() * 6.28 });
    }
    let x = -60 * S;
    while (x < W + 100 * S) {
      const w = (30 + rnd() * 42) * S, h = (100 + rnd() * 120) * S;
      far.push({ x, w, h, c: rnd() });
      x += w + (4 + rnd() * 8) * S;
    }
    x = -80 * S;
    while (x < W + 130 * S) {
      const w = (54 + rnd() * 62) * S, h = (140 + rnd() * 150) * S;
      const b = { x, w, h, spire: rnd() < 0.32, tank: rnd() < 0.24, tone: rnd() };
      mid.push(b);
      const idx = mid.length - 1;
      const cols = Math.max(2, Math.floor((w - 6 * S) / (15 * S))), rows = Math.max(3, Math.floor((h - 18 * S) / (21 * S)));
      for (let cx = 0; cx < cols; cx += 1) {
        for (let cy = 0; cy < rows; cy += 1) {
          if (rnd() < 0.24) continue;
          windows.push({
            b: idx, u: (8 + cx * 15) * S, v: (16 + cy * 21) * S,
            w: (5 + rnd() * 4) * S, h: (7 + rnd() * 3) * S,
            tone: rnd() < 0.62 ? 0 : rnd() < 0.66 ? 1 : 2,
            ph: rnd() * 6.28, rate: 0.35 + rnd() * 1.2
          });
        }
      }
      x += w + (5 + rnd() * 12) * S;
    }
    /* neon signs pinned to some mid buildings */
    for (let i = 0; i < mid.length; i += 1) {
      const b = mid[i];
      if (b.w < 58 * S || rnd() < 0.34) continue;
      signs.push({
        b: i, dx: 8 * S + rnd() * Math.max(1, b.w - 46 * S), dy: (22 + rnd() * 60) * S,
        w: (20 + rnd() * 26) * S, h: (7 + rnd() * 9) * S,
        tone: Math.floor(rnd() * 4), ph: rnd() * 6.28, rate: 1.4 + rnd() * 3.4, bars: 2 + Math.floor(rnd() * 3)
      });
    }
    const rainCount = Math.round(80 * Math.max(1, Math.min(3.2, area)));
    for (let i = 0; i < rainCount; i += 1) {
      rain.push({ x: rnd() * (W + 180 * S), y: rnd() * H, len: (9 + rnd() * 17) * S, sp: 430 + rnd() * 380, a: 0.05 + rnd() * 0.12, sl: 0.2 + rnd() * 0.12 });
    }
    return { stars, far, mid, windows, signs, rain, bolts: null, boltCycle: -1 };
  }

  /* Layout for the menu backdrop. The 960x540 design is contained, then the
     world grows in the spare axis (wider on ultra-wide screens, taller on
     portrait and 4:3 screens) and tall worlds scale their details. The scene
     fills the whole viewport at any aspect ratio: no bars, no stretching,
     no narrow crop. */
  function menuSceneMetrics(canvas) {
    const vw = Math.max(240, canvas.clientWidth || window.innerWidth || VIEW_W);
    const vh = Math.max(240, canvas.clientHeight || window.innerHeight || VIEW_H);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const MAX_PIXELS = 2600000;
    let pxScale = dpr;
    if (vw * vh * pxScale * pxScale > MAX_PIXELS) pxScale = Math.sqrt(MAX_PIXELS / (vw * vh));
    const bw = Math.max(320, Math.round(vw * pxScale));
    const bh = Math.max(240, Math.round(vh * pxScale));
    const zoom = Math.min(vw / VIEW_W, vh / VIEW_H);
    const W = vw / zoom, H = vh / zoom;
    const S = Math.min(2.6, Math.max(1, H / VIEW_H));
    return { W, H, S, bw, bh };
  }

  /* Painted 2D menu backdrop: storm sky, moon, neon skyline, elevated train,
     fog bands, rooftop foreground, lightning and rain. The canvas is fixed
     to the viewport (#menuScreen > #menuCanvas), so the backdrop stays
     full-bleed while the menu column scrolls or mobile browser bars move. */
  function drawMenu(ctx) {
    state.menuTime += 1 / 60;
    const t = state.menuTime;
    const reduce = E().settings.reduceMotion;
    const canvas = ctx.canvas;
    const L = menuSceneMetrics(canvas);
    const W = L.W, H = L.H, S = L.S;
    if (canvas.width !== L.bw || canvas.height !== L.bh) { canvas.width = L.bw; canvas.height = L.bh; }
    const key = `${Math.round(W)}x${Math.round(H)}x${S.toFixed(3)}`;
    if (!state.menuArt || state.menuArtKey !== key) { state.menuArt = buildMenuArt(W, H, S); state.menuArtKey = key; }
    const art = state.menuArt;
    const px = L.bw / W; /* device pixels per world unit (canvas shadows ignore the transform) */
    ctx.setTransform(px, 0, 0, L.bh / H, 0, 0);
    const horizon = H * 0.72;

    /* --- sky --- */
    const sky = ctx.createLinearGradient(0, 0, 0, horizon + 60 * S);
    sky.addColorStop(0, "#03060c");
    sky.addColorStop(0.45, "#071420");
    sky.addColorStop(0.82, "#0b2231");
    sky.addColorStop(1, "#123043");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, H);

    /* moon with halo and a soft cloud bite (warm with the vault gift AURORA NIGHT) */
    const aurora = !!(NS.vault && NS.vault.auroraActive && NS.vault.auroraActive());
    const mx = W * 0.79, my = H * 0.21;
    const halo = ctx.createRadialGradient(mx, my, 6 * S, mx, my, 190 * S);
    halo.addColorStop(0, aurora ? "rgba(255, 196, 100, 0.36)" : "rgba(150, 210, 255, 0.34)");
    halo.addColorStop(0.28, aurora ? "rgba(255, 150, 70, 0.17)" : "rgba(96, 160, 220, 0.16)");
    halo.addColorStop(1, aurora ? "rgba(80, 40, 20, 0)" : "rgba(20, 50, 80, 0)");
    ctx.fillStyle = halo;
    ctx.fillRect(mx - 200 * S, my - 200 * S, 400 * S, 400 * S);
    ctx.fillStyle = aurora ? "#ffe2a0" : "#d7ebff";
    ctx.beginPath(); ctx.arc(mx, my, 34 * S, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "rgba(150, 186, 220, 0.55)";
    for (const cr of [[-10, -8, 6], [9, 4, 8], [-4, 13, 4], [14, -12, 3]]) {
      ctx.beginPath(); ctx.arc(mx + cr[0] * S, my + cr[1] * S, cr[2] * S, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = "rgba(8, 20, 31, 0.92)";
    ctx.beginPath(); ctx.arc(mx + 15 * S, my + 7 * S, 29 * S, 0, Math.PI * 2); ctx.fill();

    /* stars */
    for (const st of art.stars) {
      const tw = reduce ? 0.6 : 0.4 + 0.35 * Math.sin(t * 1.3 + st.ph);
      ctx.fillStyle = `rgba(200, 230, 255, ${tw.toFixed(3)})`;
      ctx.fillRect(st.x, st.y, st.r, st.r);
    }

    /* secret gift AURORA NIGHT: three slow golden ribbons across the sky */
    if (aurora) {
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      const step = Math.max(18, W / 64);
      for (let i = 0; i < 3; i += 1) {
        const baseY = H * (0.2 + i * 0.055);
        const bandH = (64 + i * 10) * S;
        const rgb = i === 1 ? "255, 208, 96" : "255, 168, 84";
        const ag = ctx.createLinearGradient(0, baseY - bandH, 0, baseY + bandH);
        ag.addColorStop(0, `rgba(${rgb}, 0)`);
        ag.addColorStop(0.5, `rgba(${rgb}, ${(0.15 - i * 0.03).toFixed(3)})`);
        ag.addColorStop(1, `rgba(${rgb}, 0)`);
        ctx.fillStyle = ag;
        ctx.beginPath();
        ctx.moveTo(0, baseY);
        const phase = reduce ? 0 : t;
        for (let x = 0; x <= W + step; x += step) {
          const yy = baseY + Math.sin(x * 0.0042 + phase * (0.24 + i * 0.07) + i * 1.7) * 24 * S + Math.sin(x * 0.0013 - phase * 0.11) * 30 * S;
          ctx.lineTo(x, yy);
        }
        ctx.lineTo(W, baseY + bandH);
        ctx.lineTo(0, baseY + bandH);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }

    /* lightning flash (deterministic 10 s cycle) */
    const cycle = 10;
    const ci = Math.floor(t / cycle), ct = t - ci * cycle;
    let flash = 0;
    if (!reduce && ct < 0.5) flash = Math.pow(1 - ct / 0.5, 2);
    if (flash > 0.02) {
      ctx.fillStyle = `rgba(150, 200, 255, ${(flash * 0.10).toFixed(3)})`;
      ctx.fillRect(0, 0, W, H);
    }

    /* --- far skyline --- */
    const farOff = Math.sin(t * 0.05) * 26 * S;
    for (const b of art.far) {
      const bx = b.x + farOff;
      const by = horizon - b.h;
      ctx.fillStyle = b.c < 0.5 ? "#0b1826" : "#0d1b2a";
      ctx.fillRect(bx, by, b.w, b.h + 90 * S);
      if (b.c > 0.62) ctx.fillRect(bx + b.w * 0.42, by - 22 * S, 2.5 * S, 22 * S);
    }
    /* haze between far and mid */
    const haze = ctx.createLinearGradient(0, horizon - 150 * S, 0, horizon + 30 * S);
    haze.addColorStop(0, "rgba(32, 76, 106, 0)");
    haze.addColorStop(0.7, "rgba(32, 76, 106, 0.25)");
    haze.addColorStop(1, "rgba(12, 30, 46, 0.04)");
    ctx.fillStyle = haze;
    ctx.fillRect(0, horizon - 150 * S, W, 180 * S);

    /* --- lightning bolt behind the mid skyline --- */
    if (!reduce && ct < 0.34) {
      if (art.boltCycle !== ci) {
        let sd = (ci * 2654435761 + 97) >>> 0;
        const rr = () => { sd = (sd * 1664525 + 1013904223) >>> 0; return sd / 4294967296; };
        let bx = W * (0.18 + rr() * 0.3), by = 18 * S;
        const pts = [[bx, by]];
        for (let i = 0; i < 9; i += 1) { bx += (rr() - 0.42) * 46 * S; by += (22 + rr() * 16) * S; pts.push([bx, by]); }
        const branches = [];
        for (let i = 2; i < 8; i += 2) {
          let px = pts[i][0], py = pts[i][1]; const br = [[px, py]];
          for (let k = 0; k < 3; k += 1) { px += (12 + rr() * 20) * S; py += (6 + rr() * 12) * S; br.push([px, py]); }
          branches.push(br);
        }
        art.bolts = { pts, branches }; art.boltCycle = ci;
      }
      const fa = Math.pow(1 - ct / 0.34, 1.4);
      const drawPath = (pts) => {
        ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]);
        for (let i = 1; i < pts.length; i += 1) ctx.lineTo(pts[i][0], pts[i][1]);
        ctx.stroke();
      };
      ctx.save();
      ctx.lineJoin = "round"; ctx.lineCap = "round";
      for (const pass of [{ w: 5, a: 0.22, c: "150, 205, 255" }, { w: 1.7, a: 0.95, c: "225, 242, 255" }]) {
        ctx.strokeStyle = `rgba(${pass.c}, ${(pass.a * fa).toFixed(3)})`;
        ctx.lineWidth = pass.w * S;
        drawPath(art.bolts.pts);
        for (const br of art.bolts.branches) drawPath(br);
      }
      ctx.restore();
    }

    /* --- mid skyline --- */
    const midOff = Math.sin(t * 0.07 + 1.1) * 16 * S;
    for (let i = 0; i < art.mid.length; i += 1) {
      const b = art.mid[i];
      const bx = b.x + midOff, by = horizon - b.h;
      const g = ctx.createLinearGradient(0, by, 0, horizon + 20 * S);
      g.addColorStop(0, b.tone < 0.5 ? "#102132" : "#122538");
      g.addColorStop(1, "#070f18");
      ctx.fillStyle = g;
      ctx.fillRect(bx, by, b.w, b.h + 130 * S);
      /* rim light from the moon */
      ctx.fillStyle = "rgba(110, 175, 220, 0.22)";
      ctx.fillRect(bx, by, b.w, 2 * S);
      ctx.fillStyle = "rgba(110, 175, 220, 0.10)";
      ctx.fillRect(bx + b.w - 2.5 * S, by + 2 * S, 2.5 * S, b.h - 6 * S);
      if (b.spire) {
        ctx.fillStyle = "#0d1c2b";
        ctx.fillRect(bx + b.w * 0.48, by - 40 * S, 3 * S, 40 * S);
        /* aviation warning light */
        const blink = reduce ? 0.55 : Math.pow(Math.max(0, Math.sin(t * 2.2 + i * 1.3)), 6);
        ctx.fillStyle = `rgba(255, 70, 90, ${(0.25 + blink * 0.75).toFixed(3)})`;
        ctx.fillRect(bx + b.w * 0.48 - 1.5 * S, by - 43 * S, 6 * S, 4 * S);
      }
      if (b.tank) {
        ctx.fillStyle = "#0c1a28";
        ctx.fillRect(bx + 10 * S, by - 14 * S, 20 * S, 10 * S);
        ctx.fillRect(bx + 12 * S, by - 4 * S, 2 * S, 4 * S); ctx.fillRect(bx + 26 * S, by - 4 * S, 2 * S, 4 * S);
        ctx.beginPath(); ctx.moveTo(bx + 8 * S, by - 14 * S); ctx.lineTo(bx + 20 * S, by - 20 * S); ctx.lineTo(bx + 32 * S, by - 14 * S); ctx.closePath(); ctx.fill();
      }
      ctx.fillStyle = "#0b1826";
      ctx.fillRect(bx + b.w * 0.16, by - 8 * S, 12 * S, 8 * S);
      ctx.fillRect(bx + b.w * 0.72, by - 12 * S, 3 * S, 12 * S);
    }

    /* --- lit windows (gentle flicker) --- */
    const winCols = ["rgba(255, 204, 110,", "rgba(90, 235, 255,", "rgba(235, 245, 255,"];
    for (const w of art.windows) {
      const b = art.mid[w.b];
      const bx = b.x + midOff + w.u, by = horizon - b.h + w.v;
      const fl = reduce ? 0.8 : 0.62 + 0.3 * Math.sin(t * w.rate + w.ph);
      ctx.fillStyle = `${winCols[w.tone]} ${(fl * (w.tone === 0 ? 0.78 : 0.6)).toFixed(3)})`;
      ctx.fillRect(bx, by, w.w, w.h);
      if (w.tone === 1 && fl > 0.8) { ctx.fillStyle = "rgba(90, 235, 255, 0.10)"; ctx.fillRect(bx - 2 * S, by - 2 * S, w.w + 4 * S, w.h + 4 * S); }
    }

    /* --- neon signs --- */
    const signCols = ["#4df7ff", "#ff3b6b", "#ffd166", "#ff8a3d"];
    ctx.save();
    for (const sg of art.signs) {
      const b = art.mid[sg.b];
      const sx = b.x + midOff + sg.dx, sy = horizon - b.h + sg.dy;
      const buzz = reduce ? 1 : (Math.sin(t * sg.rate * 9 + sg.ph) > -0.82 ? 1 : 0.35) * (0.8 + 0.2 * Math.sin(t * sg.rate + sg.ph));
      ctx.globalAlpha = buzz;
      ctx.shadowColor = signCols[sg.tone];
      ctx.shadowBlur = 12 * S * px;
      ctx.strokeStyle = signCols[sg.tone];
      ctx.lineWidth = 1.4 * S;
      ctx.strokeRect(sx, sy, sg.w, sg.h);
      ctx.shadowBlur = 6 * S * px;
      ctx.fillStyle = signCols[sg.tone];
      for (let k = 0; k < sg.bars; k += 1) {
        const bw = (sg.w - 8 * S) * (0.35 + 0.55 * Math.abs(Math.sin(sg.ph + k * 1.7)));
        ctx.fillRect(sx + 4 * S, sy + 3 * S + k * ((sg.h - 6 * S) / sg.bars), bw, Math.max(1.4 * S, (sg.h - 6 * S) / sg.bars - 2 * S));
      }
    }
    ctx.restore();

    /* --- elevated rail + moving train --- */
    const railY = horizon + 26 * S;
    ctx.fillStyle = "#060d15";
    ctx.fillRect(0, railY, W, 9 * S);
    ctx.fillStyle = "rgba(90, 160, 200, 0.26)";
    ctx.fillRect(0, railY, W, 1.6 * S);
    for (let postX = 30 * S; postX < W; postX += 104 * S) {
      ctx.fillStyle = "#060d15";
      ctx.fillRect(postX, railY + 9 * S, 8 * S, 70 * S);
      ctx.fillStyle = "rgba(70, 130, 170, 0.16)";
      ctx.fillRect(postX, railY + 9 * S, 1.6 * S, 70 * S);
    }
    const trainLen = (5 * 56 + 4 * 4) * S;
    const trainX = reduce ? W * 0.42 : ((t * 46 * S) % (W + trainLen + 120 * S)) - trainLen - 60 * S;
    for (let car = 0; car < 5; car += 1) {
      const cx = trainX + car * 60 * S, cy = railY - 17 * S;
      ctx.fillStyle = "#0a1826";
      ctx.fillRect(cx, cy, 56 * S, 17 * S);
      ctx.fillStyle = "rgba(130, 195, 235, 0.35)";
      ctx.fillRect(cx, cy, 56 * S, 1.6 * S);
      ctx.fillStyle = "rgba(80, 180, 220, 0.25)";
      ctx.fillRect(cx + 3 * S, cy + 14 * S, 50 * S, 1.4 * S);
      for (let w = 0; w < 5; w += 1) {
        ctx.fillStyle = w === 2 ? "rgba(255, 214, 130, 0.82)" : "rgba(150, 225, 250, 0.62)";
        ctx.fillRect(cx + (5 + w * 10) * S, cy + 4 * S, 6.5 * S, 6 * S);
      }
      if (car === 0) {
        const eg = ctx.createLinearGradient(cx - 70 * S, 0, cx, 0);
        eg.addColorStop(0, "rgba(255, 240, 190, 0)");
        eg.addColorStop(1, "rgba(255, 240, 190, 0.20)");
        ctx.fillStyle = eg;
        ctx.beginPath(); ctx.moveTo(cx, cy + 5 * S); ctx.lineTo(cx - 70 * S, cy - 4 * S); ctx.lineTo(cx - 70 * S, cy + 18 * S); ctx.lineTo(cx, cy + 14 * S); ctx.closePath(); ctx.fill();
      }
    }

    /* --- fog bands --- */
    for (let i = 0; i < 3; i += 1) {
      const fy = horizon - 36 * S + i * 30 * S;
      const drift = reduce ? 0 : Math.sin(t * 0.16 + i * 1.9) * 42 * S;
      const fg = ctx.createLinearGradient(-60 * S + drift, 0, W + 60 * S + drift, 0);
      fg.addColorStop(0, "rgba(40, 88, 118, 0)");
      fg.addColorStop(0.35, `rgba(46, 98, 128, ${(0.11 - i * 0.02).toFixed(3)})`);
      fg.addColorStop(0.7, `rgba(40, 88, 118, ${(0.08 - i * 0.015).toFixed(3)})`);
      fg.addColorStop(1, "rgba(40, 88, 118, 0)");
      ctx.fillStyle = fg;
      ctx.fillRect(0, fy, W, (34 - i * 4) * S);
    }

    /* --- foreground rooftop silhouette --- */
    const roofY = H * 0.865;
    const rg = ctx.createLinearGradient(0, roofY - 10 * S, 0, H);
    rg.addColorStop(0, "#050b12");
    rg.addColorStop(1, "#070d14");
    ctx.fillStyle = rg;
    ctx.beginPath();
    ctx.moveTo(0, roofY + 8 * S);
    ctx.lineTo(W * 0.16, roofY + 8 * S);
    ctx.lineTo(W * 0.19, roofY - 4 * S);
    ctx.lineTo(W * 0.52, roofY - 4 * S);
    ctx.lineTo(W * 0.55, roofY + 10 * S);
    ctx.lineTo(W * 0.76, roofY + 10 * S);
    ctx.lineTo(W * 0.79, roofY - 2 * S);
    ctx.lineTo(W, roofY - 2 * S);
    ctx.lineTo(W, H); ctx.lineTo(0, H);
    ctx.closePath(); ctx.fill();
    /* cyan rim light on the roof edge */
    ctx.fillStyle = "rgba(77, 247, 255, 0.30)";
    ctx.fillRect(0, roofY + 7 * S, W * 0.16, 1.4 * S);
    ctx.fillRect(W * 0.19, roofY - 5 * S, W * 0.33, 1.4 * S);
    ctx.fillRect(W * 0.79, roofY - 3 * S, W * 0.21, 1.4 * S);
    /* antenna mast + beacon */
    const ax = W * 0.9;
    ctx.strokeStyle = "#060c13"; ctx.lineWidth = 3 * S;
    ctx.beginPath();
    ctx.moveTo(ax, roofY - 2 * S); ctx.lineTo(ax, roofY - 90 * S);
    ctx.moveTo(ax - 12 * S, roofY - 62 * S); ctx.lineTo(ax + 12 * S, roofY - 62 * S);
    ctx.moveTo(ax - 8 * S, roofY - 44 * S); ctx.lineTo(ax + 8 * S, roofY - 44 * S);
    ctx.stroke();
    ctx.lineWidth = 1;
    const beacon = reduce ? 0.7 : Math.pow(Math.max(0, Math.sin(t * 2.6)), 5);
    ctx.fillStyle = `rgba(255, 70, 90, ${(0.28 + beacon * 0.72).toFixed(3)})`;
    ctx.fillRect(ax - 2.5 * S, roofY - 94 * S, 5 * S, 5 * S);
    if (beacon > 0.1) {
      const bg = ctx.createRadialGradient(ax, roofY - 91 * S, 1, ax, roofY - 91 * S, 26 * S);
      bg.addColorStop(0, `rgba(255, 70, 90, ${(beacon * 0.35).toFixed(3)})`);
      bg.addColorStop(1, "rgba(255, 70, 90, 0)");
      ctx.fillStyle = bg; ctx.fillRect(ax - 28 * S, roofY - 119 * S, 56 * S, 56 * S);
    }
    /* water tank on the left roof block */
    ctx.fillStyle = "#050b12";
    ctx.fillRect(W * 0.07, roofY - 30 * S, 36 * S, 22 * S);
    ctx.fillRect(W * 0.075, roofY - 8 * S, 3 * S, 10 * S); ctx.fillRect(W * 0.07 + 31 * S, roofY - 8 * S, 3 * S, 10 * S);
    ctx.beginPath(); ctx.moveTo(W * 0.068, roofY - 30 * S); ctx.lineTo(W * 0.07 + 18 * S, roofY - 40 * S); ctx.lineTo(W * 0.072 + 36 * S, roofY - 30 * S); ctx.closePath(); ctx.fill();

    /* --- rain --- */
    if (!reduce) {
      ctx.lineCap = "round";
      const rainSpanX = W + 180 * S;
      for (const r of art.rain) {
        const y = (r.y + t * r.sp * S) % (H + 40 * S) - 20 * S;
        let x = (r.x - t * r.sp * S * r.sl) % rainSpanX;
        if (x < 0) x += rainSpanX;
        ctx.strokeStyle = `rgba(170, 215, 245, ${r.a.toFixed(3)})`;
        ctx.lineWidth = S;
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - r.len * r.sl * 0.6, y + r.len); ctx.stroke();
      }
    }

    /* --- scan sweep + vignette --- */
    if (!reduce) {
      const sweep = (t * 46 * S) % (W + 260 * S) - 130 * S;
      const sg = ctx.createLinearGradient(sweep - 70 * S, 0, sweep + 70 * S, 0);
      sg.addColorStop(0, "rgba(77, 247, 255, 0)");
      sg.addColorStop(0.5, "rgba(77, 247, 255, 0.045)");
      sg.addColorStop(1, "rgba(77, 247, 255, 0)");
      ctx.fillStyle = sg;
      ctx.fillRect(sweep - 70 * S, 0, 140 * S, H);
    }
    const vg = ctx.createRadialGradient(W * 0.5, H * 0.44, H * 0.28, W * 0.5, H * 0.5, H * 0.85);
    vg.addColorStop(0, "rgba(0, 0, 0, 0)");
    vg.addColorStop(1, "rgba(0, 0, 0, 0.5)");
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, W, H);
    /* subtle top shade so DOM headings stay readable */
    const topShade = ctx.createLinearGradient(0, 0, 0, 110 * S);
    topShade.addColorStop(0, "rgba(2, 6, 10, 0.55)");
    topShade.addColorStop(1, "rgba(2, 6, 10, 0)");
    ctx.fillStyle = topShade; ctx.fillRect(0, 0, W, 110 * S);
  }

  /* ================================================================== *
   * Campaign / restore / experiments
   * ================================================================== */
  function startCampaign() {
    G().clearStoredCheckpoint();
    launchGame({});
  }

  function restoreRun() {
    const cp = G().storedCheckpoint();
    if (!cp) return;
    window.__glitchless?.track("restore_run", { loop: cp.loop || 1 });
    launchGame({ checkpoint: cp });
    NS.diagnostics.announce(`RUN RESTORED - CHECKPOINT ${cp.index || 1}`);
  }

  function enterRunStage() {
    showScreen(null);
    const stage = el("gameStage");
    if (stage) stage.classList.remove("hidden");
    hudVisible(true);
    resizeCanvas();
  }

  function launchGame(opts) {
    let options = opts || {};
    /* lab modes and the ULTIMATE CUSTOM ROOF keep their launch settings for
       the RUN AGAIN button on the death screen (custom night levels included) */
    if (options.modeSettings) state.lastModeSettings = options.modeSettings;
    if (NS.profile) {
      /* Equipped shop items are used up at run start and work for THIS run only. */
      const ids = NS.profile.beginRunSession();
      options = Object.assign({}, options, { items: ids });
      if (ids.length && NS.diagnostics) {
        NS.diagnostics.announce("POWERUPS FOR THIS RUN ONLY: " + ids.map((id) => (NS.shop && NS.shop.item(id) ? NS.shop.item(id).name : id)).join(" + "));
      }
      if (options.storySession === undefined && !options.modeId && NS.profile.noteRunStart) NS.profile.noteRunStart("regular");
    }
    enterRunStage();
    G().startRun(options);
    NS.audio.sfx("uiAccept");
  }

  /* ---------- Speedrun ---------- */
  function openSpeedrun() {
    showScreen("speedrunScreen");
    NS.audio.music("speedrun");
    if (NS.speedrun) NS.speedrun.open();
  }

  /* ---------- Experimental Lab ---------- */
  function openExperiments() {
    if (!state.experimentAckSeen) {
      show("expDisclaimer");
      return; /* ACK modal gates first entry per session */
    }
    showExperimentsScreen();
  }

  function showExperimentsScreen() {
    showScreen("experimentsScreen");
    NS.audio.music("lab");
    window.__glitchless?.track("lab_open");
    const grid = el("experimentGrid");
    if (!grid) return;
    grid.innerHTML = "";
    for (const mode of NS.modes.list()) {
      const key = "lab:" + mode.id;
      const open = !NS.profile || !NS.profile.isUnlocked || NS.profile.isUnlocked(key);
      const rec = NS.modes.records(mode.id);
      const card = document.createElement("button");
      card.type = "button";
      card.className = "experiment-card" + (open ? "" : " locked");
      card.dataset.mode = mode.id;
      card.style.setProperty("--card-accent", mode.accent);
      if (open) {
        card.innerHTML = `
        <span class="exp-beta">BETA</span>
        <h4>${mode.name}</h4>
        <div class="tagline">${mode.tagline}</div>
        <div class="exp-record">${rec.best ? `BEST ${rec.best.toLocaleString()} · ${rec.plays || 1} RUN${(rec.plays || 1) > 1 ? "S" : ""}` : "NO RECORD YET"}</div>`;
        card.addEventListener("click", () => openLaunchPanel(mode));
      } else {
        /* hidden experiment: name and rules stay secret until unlocked */
        const hint = NS.profile && NS.profile.featureHint ? NS.profile.featureHint(key) : "";
        card.setAttribute("aria-disabled", "true");
        card.innerHTML = `
        <span class="exp-beta">LOCKED</span>
        <h4>HIDDEN EXPERIMENT</h4>
        <div class="tagline">??? · LOCKED</div>
        <div class="exp-record">${hint || "Clear more of the game to unlock this hidden experiment."}</div>`;
        card.addEventListener("click", () => { if (NS.profile && NS.profile.lockMessage) NS.profile.lockMessage(key); });
      }
      grid.appendChild(card);
    }
    renderExperimentToggles();
  }

  function openLaunchPanel(mode) {
    if (NS.profile && NS.profile.isUnlocked && !NS.profile.isUnlocked("lab:" + mode.id)) {
      if (NS.profile.lockMessage) NS.profile.lockMessage("lab:" + mode.id);
      return;
    }
    state.pendingMode = mode;
    const title = el("expLaunchTitle");
    const desc = el("expLaunchDesc");
    const settingsBox = el("expLaunchSettings");
    if (title) title.textContent = mode.name;
    if (desc) desc.textContent = mode.tagline;
    if (settingsBox) {
      settingsBox.innerHTML = "";
      const schema = NS.modes.settingsSchema(mode.id);
      const values = E().storageGet(`labSettings.${mode.id}`, {}) || {};
      for (const row of schema) {
        const wrap = document.createElement("div");
        wrap.className = "setting-row";
        const value = values[row.key] !== undefined ? values[row.key] : row.def;
        wrap.innerHTML = `
          <div class="setting-info">
            <div class="setting-name">${row.label}</div>
          </div>
          <div class="setting-control"></div>`;
        const control = wrap.querySelector(".setting-control");
        if (row.type === "range") {
          control.innerHTML = `<input type="range" min="${row.min}" max="${row.max}" step="${row.step}" value="${value}">
            <span class="setting-value">${value}${row.key === "gravityPct" ? "%" : row.key === "lightRadius" ? "px" : ""}</span>`;
          const range = control.querySelector("input");
          range.addEventListener("input", () => {
            values[row.key] = Number(range.value);
            control.querySelector(".setting-value").textContent = range.value + (row.key === "gravityPct" ? "%" : row.key === "lightRadius" ? "px" : "");
          });
        } else if (row.type === "enum") {
          control.innerHTML = `<select>${row.options.map((o) =>
            `<option value="${o}" ${String(value) === String(o) ? "selected" : ""}>${String(o).toUpperCase()}</option>`).join("")}</select>`;
          control.querySelector("select").addEventListener("change", (ev) => {
            const raw = ev.target.value;
            values[row.key] = isNaN(Number(raw)) ? raw : Number(raw);
          });
        }
        settingsBox.appendChild(wrap);
      }
      state.pendingSettings = values;
    }
    show("expLaunchPanel");
    NS.audio.sfx("uiClick");
  }

  function confirmLaunch() {
    const mode = state.pendingMode;
    if (!mode) return;
    hide("expLaunchPanel");
    if (NS.profile && NS.profile.isUnlocked && !NS.profile.isUnlocked("lab:" + mode.id)) {
      if (NS.profile.lockMessage) NS.profile.lockMessage("lab:" + mode.id);
      return;
    }
    const settings = state.pendingSettings || {};
    E().storageSet(`labSettings.${mode.id}`, settings);
    state.lastModeSettings = settings;
    window.__glitchless?.track("mode_pick", { mode: mode.id });
    launchGame({ modeId: mode.id, modeSettings: settings, seed: (Date.now() ^ (Math.random() * 1e9)) >>> 0 });
    /* the HUD (js/hud.js) fills the mode title and sub-line from live state */
  }

  /* ================================================================== *
   * Pause / death / intermission / crash
   * ================================================================== */
  function pauseGame() {
    if (!G().state.running || G().isPaused()) return;
    if (NS.speedrun) NS.speedrun.onPause();
    G().pause();
    show("pauseMenu");
    if (NS.audio && NS.audio.duck) NS.audio.duck(true);
    NS.audio.sfx("uiBack");
  }

  function resumeGame() {
    hide("pauseMenu");
    hide("settingsScreen");
    if (NS.audio && NS.audio.duck) NS.audio.duck(false);
    G().resume();
    if (NS.speedrun) NS.speedrun.onResume();
  }

  function quitToMenu() {
    hide("pauseMenu");
    hide("settingsScreen");
    hide("crashOverlay");
    if (NS.audio && NS.audio.duck) NS.audio.duck(false);
    G().stopRun();
    enterMenu();
  }

  function onGameOver(stats) {
    /* Speedrun failure is recorded as an invalid run before the normal death UI. */
    const srFail = (G().state.speedrun && NS.speedrun) ? NS.speedrun.onDeath(stats) : null;
    /* records */
    let newBest = false;
    if (stats.mode) {
      const result = NS.modes.reportResult(stats.mode, stats);
      newBest = result.isNewBest;
    } else {
      const rec = E().storageGet("records", { best: 0, plays: 0, bestLoop: 1 }) || { best: 0, plays: 0, bestLoop: 1 };
      newBest = stats.score > (rec.best || 0);
      E().storageSet("records", {
        best: Math.max(rec.best || 0, stats.score),
        plays: (rec.plays || 0) + 1,
        bestLoop: Math.max(rec.bestLoop || 1, stats.loop)
      });
    }
    if (NS.profile && !(G().state && G().state.speedrun)) NS.profile.noteDeath(stats.score || 0);
    hide("pauseMenu");
    hide("gameStage");
    hudVisible(false);
    const body = el("deathStats");
    if (body) {
      const mins = Math.floor(stats.time / 60), secs = Math.floor(stats.time % 60);
      body.innerHTML = `
        <div>SCORE <span>${stats.score.toLocaleString()}</span>${newBest ? ' <span class="newbest">NEW BEST</span>' : ""}</div>
        <div>KILLS <span>${stats.kills}</span> · WEAK SPOTS <span>${stats.weakspots}</span></div>
        <div>DISTANCE <span>${stats.distance}m</span> · LOOP <span>${stats.loop}</span></div>
        <div>TIME <span>${mins}:${String(secs).padStart(2, "0")}</span> · BEST COMBO <span>×${stats.bestCombo}</span></div>`;
      if (srFail) {
        body.innerHTML += `<div>SPEEDRUN <span>${escapeText(NS.speedrun.formatTime(srFail.ms))}</span> · RUN FAILED <span>${escapeText(srFail.invalidReason || "died")}</span></div>`;
      }
      if (stats.challenge && NS.vault && NS.vault.deathLine) {
        const trialLine = NS.vault.deathLine(stats.challenge);
        if (trialLine) body.innerHTML += `<div>${escapeText(trialLine)}</div>`;
      }
    }
    showScreen(null);
    show("deathScreen");
    if (NS.audio && NS.audio.duck) NS.audio.duck(false);
    NS.audio.sfx("uiBack");
    /* Autopilot recovery: when AI control is on, retry the run automatically. */
    if (NS.ai && NS.ai.isEnabled()) {
      window.clearTimeout(state.autoRetryTimer);
      state.autoRetryTimer = window.setTimeout(() => {
        const ds = el("deathScreen");
        if (ds && !ds.classList.contains("hidden") && NS.ai.isEnabled() && G().state.dead) {
          NS.diagnostics.announce("AI AUTO-RETRY: restarting the run");
          retryCurrentRun();
        }
      }, 1300);
    }
  }

  function retryCurrentRun() {
    hide("deathScreen");
    if (G().state.speedrun && NS.speedrun) { NS.speedrun.retry(); return; }
    const modeId = G().state.modeId;
    const storySession = G().state.storySession;
    if (storySession !== undefined && storySession !== null) { launchGame({ storySession }); return; }
    const challengeId = G().state.campaignChallenge || null;
    if (!modeId && challengeId && NS.vault && NS.vault.trial(challengeId) && NS.vault.unlocked()) {
      launchGame({ challengeId, seed: (Date.now() ^ (Math.random() * 1e9)) >>> 0 });
      return;
    }
    launchGame(modeId ? {
      modeId,
      modeSettings: state.lastModeSettings || {},
      seed: (Date.now() ^ (Math.random() * 1e9)) >>> 0
    } : {});
  }

  function onLoopClear(stats) {
    if (G().state.speedrun && NS.speedrun) { NS.speedrun.finish(stats); return; }
    /* THE VAULT trial: complete or failed ends the trial run; loop-2 trials
       return false here and fall through to the normal intermission / NEXT LOOP */
    if (stats && stats.challenge && NS.vault && NS.vault.onLoopClear) {
      if (NS.vault.onLoopClear(stats)) { hide("gameStage"); hudVisible(false); return; }
    }
    /* ULTIMATE CUSTOM ROOF: the night ends on the EVIL TWIN kill (no next loop) */
    if (stats && stats.mode === "customRoof" && NS.custom && NS.custom.onNightClear) {
      hide("gameStage");
      hudVisible(false);
      NS.custom.onNightClear(stats);
      return;
    }
    const storySession = G().state.storySession;
    if (storySession !== undefined && storySession !== null && NS.story) {
      hide("gameStage");
      hudVisible(false);
      G().stopRun();
      NS.story.onSessionClear(stats, storySession);
      return;
    }
    if (NS.profile && !G().state.modeId) NS.profile.noteRegularLoop(stats.loop || 1);
    hide("gameStage");
    hudVisible(false);
    const body = el("intermissionStats");
    if (body) {
      body.innerHTML = `
        <div>LOOP <span>${stats.loop}</span> CLEARED</div>
        <div>SCORE <span>${stats.score.toLocaleString()}</span></div>
        <div>KILLS <span>${stats.kills}</span> · WEAK SPOTS <span>${stats.weakspots}</span></div>`;
    }
    showScreen(null);
    show("intermission");
    if (NS.audio && NS.audio.duck) NS.audio.duck(false);
    NS.audio.music("menu");
    /* healed + rearmed for the next loop */
    const p = G().player();
    p.hp = p.maxHp;
    for (const id of Object.keys(p.ammo)) {
      p.ammo[id].mag = NS.combat.WEAPONS[id].mag;
    }
    if (NS.ai && NS.ai.isEnabled()) {
      window.clearTimeout(state.autoNextTimer);
      state.autoNextTimer = window.setTimeout(() => {
        const inter = el("intermission");
        if (inter && !inter.classList.contains("hidden") && NS.ai.isEnabled()) {
          NS.diagnostics.announce("AI AUTO-CONTINUE: next loop");
          nextLoopFromIntermission();
        }
      }, 1400);
    }
  }

  function nextLoopFromIntermission() {
    hide("intermission");
    showScreen(null);
    const stage = el("gameStage");
    if (stage) stage.classList.remove("hidden");
    hudVisible(true);
    G().nextLoop();
  }

  function onCrash(error) {
    if (!G().state.running) return;
    G().pause();
    const msg = el("crashMessage");
    if (msg) msg.textContent = `A frame failed: ${error && error.message}. It was captured in the Diagnostics error log - you can try to continue.`;
    show("crashOverlay");
  }

  /* The engine already switched to BROKE PC MODE and kept the session alive. */
  function onGraphicsFallback(error, from) {
    const msg = el("crashMessage");
    if (msg) msg.textContent = `Graphics failed at ${String(from || "current").toUpperCase()}. The game switched to BROKE PC MODE and kept your session. Details are in Diagnostics.`;
    NS.diagnostics.announce("GRAPHICS ERROR - BROKE PC MODE enabled to keep the session");
  }

  function onModeCrash(modeId, error) {
    NS.diagnostics.announce(`Experiment ${modeId} failed - returned to lab`, "bad");
    hide("gameStage");
    hudVisible(false);
    showExperimentsScreen();
  }

  /* ================================================================== *
   * Settings screen (schema-driven, shared with the 3D build)
   * ================================================================== */
  let settingsTab = "GAMEPLAY";
  let confirmClear = 0;

  function openSettings() {
    show("settingsScreen");
    buildSettingsPanel(el("settingsBody"), "2d");
    NS.audio.sfx("uiClick");
  }

  function closeSettings() {
    hide("settingsScreen");
    if (G().state.running) show("pauseMenu");
  }

  function buildSettingsPanel(container, scope) {
    if (!container) return;
    const schema = E().settingsSchema.filter((r) => !r.scope || r.scope === "both" || r.scope === scope);
    const tabs = [];
    for (const row of schema) if (!tabs.includes(row.tab)) tabs.push(row.tab);

    const tabsEl = el("settingsTabs");
    if (tabsEl) {
      tabsEl.innerHTML = "";
      for (const name of tabs) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = `diag-btn ${settingsTab === name ? "on" : ""}`;
        btn.textContent = name;
        btn.addEventListener("click", () => { settingsTab = name; buildSettingsPanel(container, scope); });
        tabsEl.appendChild(btn);
      }
    }

    container.innerHTML = "";
    const rows = schema.filter((r) => r.tab === settingsTab);
    for (const row of rows) {
      const wrap = document.createElement("div");
      wrap.className = "setting-row";
      wrap.innerHTML = `
        <div class="setting-info">
          <div class="setting-name">${row.label}</div>
          <div class="setting-desc">${row.desc || ""}</div>
        </div>
        <div class="setting-control"></div>`;
      const control = wrap.querySelector(".setting-control");
      const settings = E().settings;

      if (row.type === "action") {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "diag-btn";
        btn.textContent = dataActionLabel(row.key);
        btn.addEventListener("click", () => runDataAction(row.key, btn));
        control.appendChild(btn);
      } else if (row.type === "bool") {
        const toggle = document.createElement("button");
        toggle.type = "button";
        toggle.className = `setting-toggle ${settings[row.key] ? "on" : ""}`;
        toggle.setAttribute("aria-pressed", settings[row.key] ? "true" : "false");
        toggle.addEventListener("click", () => {
          const next = !E().settings[row.key];
          E().setSetting(row.key, next);
          toggle.classList.toggle("on", next);
        });
        control.appendChild(toggle);
      } else if (row.type === "enum") {
        if (row.key === "quality") {
          const seg = document.createElement("div");
          seg.className = "setting-seg";
          for (const opt of row.options) {
            const b = document.createElement("button");
            b.type = "button";
            b.className = `diag-btn ${settings[row.key] === opt ? "on" : ""}`;
            b.textContent = E().qualityDisplay(opt);
            b.addEventListener("click", () => {
              E().applyQualityPreset(opt);
              resizeCanvas();
              buildSettingsPanel(container, scope);
            });
            seg.appendChild(b);
          }
          control.appendChild(seg);
        } else {
          const select = document.createElement("select");
          for (const opt of row.options) {
            const option = document.createElement("option");
            option.value = String(opt);
            option.textContent = String(opt).toUpperCase();
            if (settings[row.key] === opt || String(settings[row.key]) === String(opt)) option.selected = true;
            select.appendChild(option);
          }
          select.addEventListener("change", (ev) => {
            const raw = ev.target.value;
            const value = isNaN(Number(raw)) ? raw : Number(raw);
            if (row.key === "bloodMode" && value === "18+") {
              const prev = E().settings.bloodMode;
              if (prev !== "18+") {
                select.value = prev;
                const opened = E().openAdultBloodGate(() => {
                  E().setSetting("bloodMode", "18+");
                  buildSettingsPanel(container, scope);
                }, () => { select.value = prev; });
                if (!opened) select.value = prev;
                return;
              }
            }
            E().setSetting(row.key, value);
          });
          control.appendChild(select);
        }
      } else if (row.type === "range") {
        control.innerHTML = `<input type="range" min="${row.min}" max="${row.max}" step="${row.step}" value="${settings[row.key]}">
          <span class="setting-value">${E().formatSettingValue(row, settings[row.key])}</span>`;
        const range = control.querySelector("input");
        range.addEventListener("input", () => {
          E().setSetting(row.key, Number(range.value));
          control.querySelector(".setting-value").textContent = E().formatSettingValue(row, Number(range.value));
          if (row.key === "resolutionScale") resizeCanvas();
        });
      }

      /* keymap rows in CONTROLS */
      if (row.tab === "CONTROLS" && row.key === "_keymap") { /* not used; rows built below */ }
      container.appendChild(wrap);
    }

    if (settingsTab === "CONTROLS") {
      buildKeymapRows(container);
      const bar = document.createElement("div");
      bar.className = "settings-reset-row";
      bar.innerHTML = `<button type="button" class="diag-btn" id="btnResetKeymap">RESTORE DEFAULT BINDINGS</button><span class="menu-hint dim">Resets every remapped control (including F3/F4/F5) to the default key.</span>`;
      container.appendChild(bar);
      const resetKeys = bar.querySelector("#btnResetKeymap");
      if (resetKeys) resetKeys.addEventListener("click", () => {
        E().resetKeymap();
        NS.diagnostics.announce("Default control bindings restored");
        buildSettingsPanel(container, scope);
      });
    }
    if (settingsTab === "DATA") {
      buildDataNote(container);
      let confirmReset = 0;
      const bar = document.createElement("div");
      bar.className = "settings-reset-row";
      bar.innerHTML = `<button type="button" class="diag-btn" id="btnResetSettings">RESET ALL SETTINGS</button><span class="menu-hint dim">Restores every preference (graphics, audio, accessibility, gameplay, debug) to defaults in one click, confirmed by a second click.</span>`;
      container.appendChild(bar);
      const resetAll = bar.querySelector("#btnResetSettings");
      if (resetAll) resetAll.addEventListener("click", () => {
        const now = Date.now();
        if (now - confirmReset < 4000) {
          E().resetSettings();
          settingsTab = "GAMEPLAY";
          NS.diagnostics.announce("All settings restored to defaults");
          buildSettingsPanel(container, scope);
        } else {
          confirmReset = now;
          resetAll.textContent = "CLICK AGAIN TO RESET EVERYTHING";
          window.setTimeout(() => { if (resetAll) resetAll.textContent = "RESET ALL SETTINGS"; }, 4000);
        }
      });
    }

    const hint = el("settingsHint");
    if (hint) hint.textContent = "Changes apply live and persist in your browser (localStorage). A last-known-good snapshot is kept for Quick Repair.";
  }

  function buildKeymapRows(container) {
    const keymap = E().settings.keymap;
    const labels = E().keymapLabels;
    for (const action of Object.keys(keymap)) {
      const wrap = document.createElement("div");
      wrap.className = "setting-row";
      wrap.innerHTML = `
        <div class="setting-info"><div class="setting-name">${labels[action] || action.toUpperCase()}</div></div>
        <div class="setting-control"><button type="button" class="keybind-btn">${E().codeToLabel(keymap[action])}</button></div>`;
      const btn = wrap.querySelector("button");
      btn.addEventListener("click", () => {
        const label = el("keybindLabel");
        if (label) label.textContent = `REBIND: ${labels[action] || action.toUpperCase()}`;
        show("keybindCapture");
        E().input._captureFn = (code) => {
          if (code !== "Escape") E().setKeyBinding(action, code);
          E().input._captureFn = null;
          hide("keybindCapture");
          buildSettingsPanel(container, "2d");
        };
      });
      container.appendChild(wrap);
    }
  }

  function buildDataNote(container) {
    const note = document.createElement("p");
    note.className = "menu-hint dim";
    note.innerHTML = "Export bundles work offline. The optional Python launcher can archive them: <code>python launcher.py backup</code>.";
    container.appendChild(note);
  }

  function dataActionLabel(key) {
    return key === "_exportSave" ? "EXPORT" : key === "_importSave" ? "IMPORT" : key === "_clearRecords" ? "CLEAR" : "RUN";
  }

  function runDataAction(key, btn) {
    const label = dataActionLabel(key);
    if (key === "_exportSave") {
      NS.diagnostics.exportBundle();
    } else if (key === "_importSave") {
      /* The real paste/file import UI already lives in Diagnostics > SAVE DATA. */
      NS.diagnostics.open("SAVE DATA");
      NS.diagnostics.announce("SAVE DATA - paste a bundle or choose an exported file to import");
    } else if (key === "_clearRecords") {
      const now = Date.now();
      if (now - confirmClear < 4000) {
        const doomed = [];
        for (let i = 0; i < window.localStorage.length; i += 1) {
          const k = window.localStorage.key(i);
          if (k && (k.startsWith("fl3:records") || k.startsWith("fl3:lab.") || k === "fl3:checkpoint")) doomed.push(k);
        }
        for (const k of doomed) window.localStorage.removeItem(k);
        confirmClear = 0;
        NS.diagnostics.announce(`Records cleared (${doomed.length} keys) - settings untouched`);
        btn.textContent = "CLEARED";
        window.setTimeout(() => { if (btn.isConnected) btn.textContent = label; }, 4000);
      } else {
        confirmClear = now;
        btn.textContent = "CLICK AGAIN TO CONFIRM";
        window.setTimeout(() => { if (btn.isConnected) btn.textContent = label; }, 4000);
      }
    }
  }

  /* ================================================================== *
   * Records / credits
   * ================================================================== */
  function openRecords() {
    const body = el("recordsBody");
    if (body) {
      const rec = E().storageGet("records", { best: 0, plays: 0, bestLoop: 1 }) || { best: 0, plays: 0, bestLoop: 1 };
      let html = `<h3>CAMPAIGN</h3>
        <div class="rec-row"><span>BEST SCORE</span><span>${(rec.best || 0).toLocaleString()}</span></div>
        <div class="rec-row"><span>BEST LOOP</span><span>${rec.bestLoop || 1}</span></div>
        <div class="rec-row"><span>RUNS</span><span>${rec.plays || 0}</span></div>`;
      html += "<h3>EXPERIMENTAL LAB</h3>";
      let any = false;
      for (const mode of NS.modes.list()) {
        const r = NS.modes.records(mode.id);
        if (r.best || r.plays) {
          any = true;
          html += `<div class="rec-row"><span>${mode.name}</span><span>${(r.best || 0).toLocaleString()} · ${r.plays || 0} runs</span></div>`;
        }
      }
      if (!any) html += `<p class="menu-hint dim">No lab records yet. The lab keeps its own book - separate from the campaign.</p>`;
      html += "<h3>3D BUILD</h3>";
      const r3d = E().storageGet("records3d", {}) || {};
      html += `<div class="rec-row"><span>3D RUNNER BEST</span><span>${(r3d.runner3d || 0).toLocaleString()}</span></div>`;
      const pk = (r3d.parkour && typeof r3d.parkour === "object") ? r3d.parkour : {};
      html += `<div class="rec-row"><span>3D PARKOUR SCORE</span><span>${(pk.bestScore || 0).toLocaleString()}</span></div>`;
      if (pk.bestTotal) html += `<div class="rec-row"><span>3D PARKOUR BEST COURSE</span><span>${pk.bestTotal.toFixed(2)} s</span></div>`;
      if (NS.ops) {
        html += "<h3>SESSION STATISTICS</h3>";
        html += NS.ops.statsHtml();
        html += `<div class="modal-actions" style="margin-top:12px"><button type="button" class="diag-btn accent" id="btnOpenReplay">SESSION REVIEW (LAST RUN)</button></div>`;
      }
      body.innerHTML = html;
      const replayBtn = body.querySelector("#btnOpenReplay");
      if (replayBtn) replayBtn.addEventListener("click", () => { if (NS.ops) NS.ops.openReplay(); });
    }
    showScreen("recordsScreen");
    NS.audio.sfx("uiClick");
  }

  function openCredits() {
    const body = el("creditsBody");
    if (body) {
      body.innerHTML = `
        <div class="credits-section">
          <h3>FAULTLINE: REMADE 1.0.0</h3>
          <p><b>TURTLEBOYAGAIN120</b> — project identity and self-signed build signer name.</p>
          <p>A remake and expansion of <b>FAULTLINE</b> by <b>turtleboyagain120</b>
          (Apache License 2.0). The original's identity lives on here: the cyan runner,
          the red city, the Evil Twin that mirrors your habits.</p>
          <p class="menu-hint dim">Release 2026-12-31 · 2D + 3D builds · offline-capable</p>
        </div>
        <div class="credits-section">
          <h3>PROJECT ROLES</h3>
          <div class="credit-row"><b>Original game, concept, license</b><span>turtleboyagain120</span></div>
          <div class="credit-row"><b>Project identity / self-signed publisher name</b><span>TURTLEBOYAGAIN120</span></div>
          <div class="credit-row"><b>Remake engineering, game design, 3D renderer</b><span>FAULTLINE: REMADE project</span></div>
          <div class="credit-row"><b>Animation dataset + shared rig + keyframed 2D melee clips</b><span>FAULTLINE: REMADE project · jab, cross, hook, uppercut, emergency melee, push, takedown with swing trails (<code>js/game.js</code>)</span></div>
          <div class="credit-row"><b>2D touch controls</b><span>FAULTLINE: REMADE project · on-screen pad, auto-aim, mouse/keyboard handoff (<code>index.html</code>, <code>styles.css</code>, <code>js/engine.js</code>, <code>js/game.js</code>)</span></div>
          <div class="credit-row"><b>Audio engine: section music director, pause slow + reverb effect, SFX mixer</b><span>FAULTLINE: REMADE project (<code>js/audio.js</code>, WebAudio)</span></div>
          <div class="credit-row"><b>Procedural art and generated sheets</b><span>FAULTLINE: REMADE project (<code>tools/gen_assets.py</code>)</span></div>
          <div class="credit-row"><b>Procedural SFX synthesis + fallback sequencer</b><span>FAULTLINE: REMADE project (WebAudio)</span></div>
          <div class="credit-row"><b>Original FAULTLINE Beta 1 starter art bundle</b><span>turtleboyagain120 · Apache-2.0 · 40 SVGs + 6 design notes archived in-game under EXTRAS &gt; ORIGINAL FAULTLINE ARCHIVE</span></div>
        </div>
        <div class="credits-section">
          <h3>THIRD-PARTY ASSETS</h3>
          <div class="credit-row"><b>Asphalt 02</b><span>Rob Tuytel · Poly Haven · CC0 1.0 (public domain) · integrated as the rooftop facade wall material overlay · <code>https://polyhaven.com/a/asphalt_02</code></span></div>
          <div class="credit-row"><b>Metal Plate</b><span>Rob Tuytel · Poly Haven · CC0 1.0 (public domain) · integrated as the roof and deck material overlay · <code>https://polyhaven.com/a/metal_plate</code></span></div>
          <div class="credit-row"><b>Music - 11 section tracks</b><span><i>Synth Wave</i> by Pro Sensory (Alex McCulloch) · <i>Open Warfare</i> by Ruskerdax · <i>Urban Boss Battle</i> by MintoDog · <i>Space Graveyard - Ambient Track</i> by TinyWorlds · <i>Corrupt Data Stream</i> by Tsorthan Grove · <i>Hot Roadway</i> by MintoDog · <i>Tense Future Loop</i> by gmason · <i>Gravity Turn</i> by vitalezzz · <i>Lost in the Snow Wave</i> by hatmix · <i>Chase!</i> by Wolfgang_ (Ted Kerr) · <i>Virtual Rush</i> by vitalezzz · OpenGameArt.org · CC0 1.0 (public domain) · loop-blended and set to -16 LUFS for this release · full list: <code>assets/audio/README.txt</code></span></div>
          <div class="credit-row"><b>Gunshot Sounds</b><span>Tabasco (Vincent Sevedge) · OpenGameArt.org · CC-BY 3.0 (attribution required; the page badge lists CC0) · pistol, SMG, rifle and shotgun samples · <code>https://opengameart.org/content/gunshot-sounds</code></span></div>
          <div class="credit-row"><b>Gun reload sounds · 100 CC0 SFX · 25 CC0 bang / firework SFX</b><span>SpringySpringo · rubberduck · OpenGameArt.org · CC0 1.0 (public domain) · reload, hit, punch, land, ragdoll, thunder</span></div>
          <div class="credit-row"><b>Interface Sounds · Sci-fi Sounds</b><span>Kenney (kenney.nl) · CC0 1.0 (public domain) · dry click, glass, pickup, explosion, boss roar, dash, overdrive · <code>https://kenney.nl/assets/interface-sounds</code> · <code>https://kenney.nl/assets/sci-fi-sounds</code></span></div>
          <div class="credit-row"><b>menuAccept.wav</b><span>victorium183 · Freesound sound 476818 · CC0 1.0 (public domain) · real menu accept click sample · <code>https://freesound.org/people/victorium183/sounds/476818/</code></span></div>
          <p class="menu-hint dim">CC0 assets need no attribution; these credits are provided anyway. License notices are preserved in <code>credits.txt</code>, <code>assets/textures/README.txt</code> and <code>assets/audio/README.txt</code>.</p>
        </div>
        <div class="credits-section">
          <h3>LIBRARIES AND TOOLS</h3>
          <div class="credit-row"><b>Runtime</b><span>2D: vanilla JavaScript and HTML5 Canvas 2D. 3D: bundled PlayCanvas Engine 1.77.0 (MIT) over WebGL2, with a built-in raw WebGL2 fallback renderer. Shared: WebAudio and Web Storage. ONLINE 1V1: bundled PeerJS 1.5.5 (MIT), MQTT.js 5.18.1 (MIT) and TweetNaCl 1.0.3 (public domain).</span></div>
          <div class="credit-row"><b>Optional telemetry / bug report</b><span>Glitchless browser SDK, loaded from jsDelivr only when online. SHARE PERFORMANCE DATA can be switched off in Settings &gt; DATA; the game runs normally if the CDN is blocked.</span></div>
          <div class="credit-row"><b>Fonts</b><span>System font stack only (no bundled font files).</span></div>
          <div class="credit-row"><b>Build / asset tooling</b><span>Python standard library; Pillow (MIT-CMU / HPND license) is used only by <code>tools/gen_assets.py</code> to generate project artwork and is not shipped in the runtime.</span></div>
          <div class="credit-row"><b>Testing</b><span>Python unittest; Playwright + Chromium for browser verification (development only).</span></div>
        </div>
        <div class="credits-section">
          <h3>RELEASE HIGHLIGHTS (1.0.0, 2026-12-31)</h3>
          <p>Final QA release: fresh profiles start at XP 0 and STORY 0/10 with nothing auto-completed · eleven CC0 section music tracks crossfaded by one shared music director (2D + 3D) · 17 real CC0 / CC-BY 3.0 sound-effect samples · 2D touch pad with auto-aim for phones and tablets (AUTO / ON / OFF) · keyframed 2D melee combo jab → cross → hook → uppercut with swing trails · pause menus duck the music to 28 %, slow it to 84 % and add a long reverb tail, and resume plays it normally again · 3D menu buttons no longer overflow · Settings DATA export/import/clear actions work in both builds · both builds in one 180-file release.</p>
          <p>ONLINE 1V1 (rules online-3): 3 seeded random weapons per player, unlimited ammo, blue hero vs red enemy, signed inputs with commit-reveal, Mode B peer lockstep (no login); Mode A referee is interface-only. TURTLEBOYAGAIN120 is the project identity and self-signed build signer name (branding, not proof).</p>
        </div>
        <div class="credits-section">
          <h3>LICENSE</h3>
          <p>Apache License 2.0 - see <code>LICENSE</code>. Copyright 2026 turtleboyagain120.</p>
        </div>`;
    }
    showScreen("creditsScreen");
    NS.audio.sfx("uiClick");
  }

  /* ================================================================== *
   * System experiments (global toggles - all OFF by default)
   * ================================================================== */
  const SYSTEM_EXPERIMENTS = [
    {
      id: "expHyperWeather", name: "Hyper Weather", status: "EXPERIMENTAL",
      desc: "Dynamic weather events start sooner, last 6-10 seconds and ion storms are twice as likely.",
      warning: "Rapid lightning and rain use more fill-rate; lower the quality preset if frame time climbs.",
      wire: "world.js event scheduler (state.eventsAllowed / experimentsOn)"
    },
    {
      id: "expAdaptiveAI", name: "Aggressive Adaptation", status: "EXPERIMENTAL",
      desc: "Enemy adaptation learns 50% faster from repeated tactics and announces each adaptation tier earlier.",
      warning: "Can raise difficulty quickly for players who rely on one tactic. Turn off to return to normal learning speed.",
      wire: "combat.js adaptationEnabled()"
    },
    {
      id: "expDestruction", name: "Unstable Rooftops", status: "EXPERIMENTAL",
      desc: "Every generated section gets an extra explosive barrel and chain reactions reach farther.",
      warning: "More explosions mean more particles and camera shake; harmless to saves and progress.",
      wire: "world.js deterministic destructible spawner + explodeBarrel()"
    }
  ];

  function readExperiments() {
    const raw = E().storageGet("experiments", {});
    const out = {};
    for (const exp of SYSTEM_EXPERIMENTS) out[exp.id] = !!(raw && raw[exp.id]);
    return out;
  }

  function renderExperimentToggles() {
    const host = el("expToggles");
    if (!host) return;
    const exps = readExperiments();
    host.innerHTML = SYSTEM_EXPERIMENTS.map((exp) => `
      <div class="exp-toggle-row" data-exp-row="${exp.id}">
        <div class="exp-toggle-info">
          <div class="exp-toggle-head"><b>${exp.name}</b><span class="exp-status">${exp.status}</span><span class="exp-state ${exps[exp.id] ? "on" : ""}" id="expState-${exp.id}">${exps[exp.id] ? "ENABLED" : "DISABLED"}</span></div>
          <div class="exp-toggle-desc">${exp.desc}</div>
          <div class="exp-toggle-detail">Wired to: <code>${exp.wire}</code></div>
          <div class="exp-toggle-warning">⚠ ${exp.warning}</div>
        </div>
        <button type="button" class="setting-toggle ${exps[exp.id] ? "on" : ""}" data-exp="${exp.id}" aria-pressed="${exps[exp.id] ? "true" : "false"}" aria-label="Toggle ${exp.name}"></button>
      </div>`).join("");
    host.querySelectorAll("[data-exp]").forEach((btn) => btn.addEventListener("click", () => {
      const id = btn.getAttribute("data-exp");
      const cur = readExperiments();
      cur[id] = !cur[id];
      E().storageSet("experiments", cur);
      if (NS.ops) NS.ops.recordEvent("experiment", { text: `${id} -> ${cur[id] ? "on" : "off"}` });
      NS.diagnostics.announce(`${id === "expHyperWeather" ? "Hyper Weather" : id === "expAdaptiveAI" ? "Aggressive Adaptation" : "Unstable Rooftops"} ${cur[id] ? "ENABLED (experimental)" : "disabled"}`, cur[id] ? "warn" : "");
      renderExperimentToggles();
    }));
  }

  function restoreExperimentDefaults() {
    E().storageSet("experiments", { expHyperWeather: false, expAdaptiveAI: false, expDestruction: false });
    renderExperimentToggles();
    NS.diagnostics.announce("Experiments restored to defaults (all OFF)");
  }

  /* ================================================================== *
   * Extras: six harmless popular-utility jokes + the original FAULTLINE
   * Beta 1 starter art archive. No crash, no destructive action.
   * ================================================================== */
  const EXTRAS = [
    { id: "guide", name: "THREAT & ARSENAL GUIDE", tag: "REAL · FIELD GUIDE", desc: "Real guide: stats and counters for all 17 enemy roles, and how all 15 weapons work with pros and cons." },
    { id: "loading", name: "Advanced Loading Optimization", tag: "JOKE · LOADER", desc: "Harmless joke: pretends to reorder the asset loading pipeline, then changes nothing." },
    { id: "calibration", name: "Precision Calibration", tag: "JOKE · CALIBRATION", desc: "Harmless joke: pretends to calibrate input precision, then changes nothing." },
    { id: "interface", name: "Dynamic Interface Enhancement", tag: "JOKE · UI", desc: "Harmless joke: pretends to apply contrast enhancement, then changes nothing." },
    { id: "analysis", name: "Intelligent Performance Analysis", tag: "JOKE · TELEMETRY", desc: "Harmless joke: pretends to analyze performance, then reports 0.00% improvement." },
    { id: "navigation", name: "Enhanced Navigation Assistance", tag: "JOKE · NAVIGATION", desc: "Harmless joke: pretends to guide you to a nearby menu, then closes itself." },
    { id: "sync", name: "Automatic Configuration Synchronization", tag: "JOKE · SYNC", desc: "Harmless joke: pretends to sync settings, then reports 0 remote servers and no changes." },
    { id: "archive", name: "ORIGINAL FAULTLINE ARCHIVE", tag: "REAL · ARCHIVE", desc: "Real gallery: browse the 40 original Beta 1 starter art files, design notes and real audio credits." }
  ];

  const ARCHIVE_ART = [
    "faultline-logo.svg", "cyan-runner.svg", "cyan-runner-air-strafe.svg", "cyan-runner-slide.svg",
    "cyan-runner-dash.svg", "red-soldier.svg", "orange-elite.svg", "boss-twin.svg", "boss-core.svg",
    "ar-rifle.svg", "smg.svg", "shotgun.svg", "pistol.svg", "turret.svg", "drone.svg",
    "bullet-trail.svg", "hit-spark.svg", "explosion-ring.svg", "smoke-puff.svg",
    "mild-hit-drops.svg", "rain-streaks.svg", "combo-badge.svg", "heart-icon.svg",
    "shield-icon.svg", "coin-pickup.svg", "power-cube.svg", "armor-shard.svg", "ammo-crate.svg",
    "button-prompt-a.svg", "button-prompt-rt.svg", "gamepad-diagram.svg", "checkpoint-flag.svg",
    "grapple-hook.svg", "warning-sign.svg", "rooftop-platform.svg", "rooftop-vent.svg",
    "water-tower.svg", "radio-antenna.svg", "cable-car.svg", "skyline-tile.svg"
  ];
  const archiveLabel = (file) => file.replace(/\.svg$/, "").split("-").map((w) => w ? w.charAt(0).toUpperCase() + w.slice(1) : w).join(" ");

  function openExtras() {
    const grid = el("extrasGrid");
    if (grid) {
      grid.innerHTML = EXTRAS.map((x) => `
        <button type="button" class="extra-card" data-extra="${x.id}">
          <span class="extra-tag">${x.tag}</span>
          <b>${x.name}</b>
          <span class="extra-desc">${x.desc}</span>
        </button>`).join("");
      grid.querySelectorAll("[data-extra]").forEach((btn) => btn.addEventListener("click", () => {
        const id = btn.getAttribute("data-extra");
        if (id === "guide" && NS.guide) NS.guide.open();
        else openTroll(id);
      }));
    }
    showScreen("extrasScreen");
    NS.audio.sfx("uiClick");
  }

  function trackTrollTimer(fn, ms) {
    const id = window.setTimeout(() => {
      state.trollTimers = state.trollTimers.filter((t) => t !== id);
      if (!el("trollModal") || el("trollModal").classList.contains("hidden")) return;
      fn();
    }, ms);
    state.trollTimers.push(id);
    return id;
  }

  function clearTrollTimers() {
    for (const id of state.trollTimers) { window.clearTimeout(id); window.clearInterval(id); }
    state.trollTimers = [];
    if (state.trollCleanup) { try { state.trollCleanup(); } catch (e) { /* ignore */ } state.trollCleanup = null; }
  }

  function closeTroll() {
    clearTrollTimers();
    hide("trollModal");
    const box = document.querySelector(".troll-box");
    if (box) { box.style.filter = ""; box.style.transform = ""; box.classList.remove("archive"); }
  }

  function openTroll(id) {
    const def = EXTRAS.find((x) => x.id === id);
    if (!def) return;
    clearTrollTimers();
    const title = el("trollTitle");
    const body = el("trollBody");
    const actions = el("trollActions");
    if (!title || !body || !actions) return;
    title.textContent = def.name;
    body.innerHTML = "";
    const box = document.querySelector(".troll-box");
    if (box) box.classList.remove("archive");
    actions.innerHTML = `<button type="button" class="menu-btn" id="trollCloseBtn">CLOSE</button>`;
    el("trollCloseBtn").addEventListener("click", closeTroll);
    show("trollModal");
    NS.audio.sfx("uiClick");
    const sfx = (name, opts) => { try { NS.audio.sfx(name, opts || { minInterval: 80 }); } catch (e) { /* ignore */ } };

    if (id === "loading") {
      body.innerHTML = `<p class="troll-status" id="trollStatus">Initializing advanced loader...</p>
        <div class="troll-bar"><div id="trollBar"></div></div><div class="troll-log" id="trollLog"></div>`;
      const stages = [
        "Pre-warming zero assets...",
        "Sorting loading queue alphabetically, then reverse-alphabetically...",
        "Compressing skyline with imaginary ZIP...",
        "Asking the GPU to try its best...",
        "Optimizing the optimization of the optimizer...",
        "Defragmenting the loading bar...",
        "Rendering progress at 60 frames per second...",
        "Waiting for the progress bar to feel appreciated..."
      ];
      let i = 0;
      const step = () => {
        const status = el("trollStatus");
        const bar = el("trollBar");
        const log = el("trollLog");
        if (!status || !bar || !log) return;
        if (i >= stages.length) {
          status.textContent = "Optimization complete. Loading time improved by 0.00%.";
          bar.style.width = "100%";
          log.innerHTML += `<div class="ok">DONE · loaded 0 extra assets · saved 0.00 seconds</div>`;
          sfx("uiAccept");
          return;
        }
        status.textContent = stages[i];
        log.innerHTML += `<div>[${String(i + 1).padStart(2, "0")}] ${stages[i]}</div>`;
        bar.style.width = `${Math.min(97, ((i + 1) / stages.length) * 97).toFixed(1)}%`;
        if (i % 2 === 0) sfx("uiHover");
        i += 1;
        trackTrollTimer(step, 480);
      };
      trackTrollTimer(step, 200);
    } else if (id === "calibration") {
      body.innerHTML = `<div class="troll-spinner"></div><p class="troll-status" id="trollStatus">Calibrating...</p>
        <div class="troll-bar"><div id="trollBar"></div></div><p class="troll-readout" id="trollReadout">0 parameters targeted</p>`;
      const steps = ["Measuring rooftop gravity...", "Zeroing the zero-point...", "Calibrating 0 sensors...", "Polishing the reticle (emotionally)...", "Cross-checking nothing against itself...", "Finalizing precision..."];
      let elapsed = 0;
      const total = 3200;
      const tickCal = () => {
        elapsed += 400;
        const pct = Math.min(100, Math.round((elapsed / total) * 100));
        const status = el("trollStatus"), bar = el("trollBar"), read = el("trollReadout");
        if (!status || !bar || !read) return;
        bar.style.width = `${pct}%`;
        status.textContent = steps[Math.min(steps.length - 1, Math.floor((elapsed / total) * steps.length))];
        read.textContent = `${pct}% · 0 parameters targeted`;
        if (pct >= 100) {
          status.textContent = "Calibration complete. 0 parameters were adjusted. Precision: emotionally.";
          read.textContent = "Result: unchanged · accuracy ±100%";
          sfx("uiAccept");
          return;
        }
        trackTrollTimer(tickCal, 400);
      };
      trackTrollTimer(tickCal, 400);
    } else if (id === "interface") {
      body.innerHTML = `<p class="troll-status" id="trollStatus">Scanning interface for micro-inefficiencies...</p>
        <div class="troll-target">FAULTLINE</div><p class="troll-readout" id="trollReadout">Enhancement budget: 0.2%</p>`;
      const box = document.querySelector(".troll-box");
      trackTrollTimer(() => {
        if (box) { box.style.transition = "filter 0.35s ease"; box.style.filter = "brightness(1.03) saturate(1.04)"; }
        const s = el("trollStatus"); if (s) s.textContent = "Applying 0.2% dynamic contrast enhancement...";
        sfx("crit");
      }, 500);
      trackTrollTimer(() => {
        if (box) box.style.filter = "";
        const s = el("trollStatus"); if (s) s.textContent = "Enhancement completed. Reverted to preserve perfection.";
        const r = el("trollReadout"); if (r) r.textContent = "Net interface change: 0.000%";
        sfx("uiBack");
      }, 1500);
    } else if (id === "analysis") {
      body.innerHTML = `<p class="troll-status" id="trollStatus">Collecting pointer telemetry for this control...</p><p class="troll-readout" id="trollReadout">Move your mouse to help the analysis.</p><div id="trollReport" class="troll-report"></div>`;
      let moves = 0, samples = 0;
      const onMove = (ev) => { moves += Math.abs(ev.movementX || 0) + Math.abs(ev.movementY || 0); samples += 1; };
      window.addEventListener("mousemove", onMove, { passive: true });
      state.trollCleanup = () => window.removeEventListener("mousemove", onMove);
      trackTrollTimer(() => {
        state.trollCleanup && state.trollCleanup();
        state.trollCleanup = null;
        const px = Math.round(moves), n = samples;
        const s = el("trollStatus"), r = el("trollReadout"), rep = el("trollReport");
        if (s) s.textContent = "Analysis complete. Overcomplicated report generated:";
        if (r) r.textContent = `Sample window: 1.800 s · ${n} pointer events`;
        if (rep) rep.innerHTML = `
          <div><span>Pointer travel during analysis</span><b>${px} px</b></div>
          <div><span>Average velocity</span><b>${(px / 1.8).toFixed(3)} px/s</b></div>
          <div><span>Thermal contribution to rooftop</span><b>${(px * 0.00000004).toFixed(8)} °C</b></div>
          <div><span>Frames affected</span><b>0 (0.000%)</b></div>
          <div><span>Hover-to-importance ratio</span><b>1 : ∞</b></div>
          <div><span>Optimization potential</span><b>0.00%</b></div>
          <p class="dim">Conclusion: your mouse moved ${px} px while this report was being written. Recommendation: none.</p>`;
        sfx("uiAccept");
      }, 1800);
    } else if (id === "navigation") {
      body.innerHTML = `<p class="troll-status" id="trollStatus">Calculating the optimal route to the button you already selected...</p><ol class="troll-route" id="trollRoute"></ol><p class="troll-readout" id="trollReadout">Step 0 of 7</p>`;
      const steps = [
        "Start at Advanced Loading Optimization (you are here).",
        "Walk 2 px left toward the already-accessible EXTRAS button.",
        "Take the scenic route: continue 1 px upward for skyline views.",
        "Pass CREDITS, which is approximately 3 px away.",
        "Circle the menu counter-clockwise once for orientation.",
        "Re-approach the EXTRAS button from the south-east.",
        "Arrived at EXTRAS. It was accessible the whole time."
      ];
      let step = 0;
      const route = el("trollRoute");
      const addStep = () => {
        if (!route || step >= steps.length) return;
        const li = document.createElement("li");
        li.textContent = steps[step];
        route.appendChild(li);
        step += 1;
        const read = el("trollReadout");
        if (read) read.textContent = `Step ${step} of ${steps.length}`;
        if (step >= steps.length) {
          const s = el("trollStatus"); if (s) s.textContent = "Route complete. Total distance: 14 px. Direct distance: 2 px.";
          sfx("uiAccept");
        } else sfx("uiHover");
      };
      const nextBtn = document.createElement("button");
      nextBtn.type = "button"; nextBtn.className = "diag-btn accent"; nextBtn.id = "trollNavNext"; nextBtn.textContent = "NEXT STEP";
      nextBtn.addEventListener("click", addStep);
      body.appendChild(nextBtn);
    } else if (id === "sync") {
      body.innerHTML = `<p class="troll-status" id="trollStatus">Contacting configuration nodes...</p>
        <div class="troll-bar"><div id="trollBar"></div></div><p class="troll-readout" id="trollReadout">0 / 0 remote servers</p><div class="troll-log" id="trollLog"></div>`;
      const before = JSON.stringify(E().settings);
      const lines = ["Discovering nodes... found 0 remote servers, 1 local browser", "Negotiating protocol... agreed to agree", "Uploading 0 bytes...", "Downloading the same 0 bytes back...", "Verifying checksums... they match because nothing moved", "Announcing success dramatically..."];
      let i = 0;
      const stepSync = () => {
        const status = el("trollStatus"), bar = el("trollBar"), log = el("trollLog"), read = el("trollReadout");
        if (!status || !bar || !log || !read) return;
        if (i >= lines.length) {
          const after = JSON.stringify(E().settings);
          const changed = before === after ? 0 : -1;
          bar.style.width = "100%";
          status.textContent = `Synchronized. All settings synchronized across 0 remote servers. Changed settings: ${changed === 0 ? 0 : "unknown"}.`;
          read.textContent = "Local configuration verified identical before and after.";
          log.innerHTML += `<div class="ok">Nothing was uploaded, downloaded or modified.</div>`;
          sfx("uiAccept");
          NS.diagnostics.announce("Configuration synchronized (nothing changed)");
          return;
        }
        status.textContent = lines[i];
        log.innerHTML += `<div>${lines[i]}</div>`;
        bar.style.width = `${Math.round(((i + 1) / lines.length) * 96)}%`;
        read.textContent = `${Math.round(((i + 1) / lines.length) * 100)}% · 0 / 0 remote servers`;
        sfx("uiHover");
        i += 1;
        trackTrollTimer(stepSync, 300);
      };
      trackTrollTimer(stepSync, 250);
    } else if (id === "archive") {
      if (box) box.classList.add("archive");
      body.innerHTML = `<p class="troll-status">ORIGINAL FAULTLINE BETA 1 · STARTER ART + REAL AUDIO</p>
        <p class="archive-intro">These 40 SVG starter assets and six design notes come from the original <b>FAULTLINE</b> release by <b>turtleboyagain120</b> (Apache-2.0, <code>github.com/turtleboyagain120/FAULTLINE</code>). They are kept as a credited archive and can be used as reference art, icons or modding starters. The original run brief tips still apply here: keep momentum, chain slide jumps into air control, grab shields before hard fights, and use the risky upper lanes for faster routes.</p>
        <div class="archive-grid">${ARCHIVE_ART.map((file) => `<figure class="archive-item"><img loading="lazy" src="assets/original-bundle/${file}" alt="${archiveLabel(file)}" width="120" height="120"><figcaption>${archiveLabel(file)}</figcaption></figure>`).join("")}</div>
        <p class="archive-intro"><b>Real audio in this release:</b> eleven CC0 section music tracks (Pro Sensory / Alex McCulloch, Ruskerdax, MintoDog, TinyWorlds, Tsorthan Grove, gmason, vitalezzz, hatmix, Wolfgang_ / Ted Kerr), CC0 SFX from Kenney and rubberduck, CC-BY 3.0 gunshots by Tabasco (Vincent Sevedge), the CC0 reload pack by SpringySpringo, and the menu accept sample by <b>victorium183</b> (<code>freesound.org/s/476818</code>). Full notices are in the CREDITS screen, <code>credits.txt</code> and <code>assets/audio/README.txt</code>. Design notes included with the bundle: README, Asset Map, Editing Tips, Style Guide, Fork Notes and Remix Ideas (in <code>assets/original-bundle/</code>).</p>`;
      sfx("uiAccept");
    }
  }

  /* ================================================================== *
   * Canvas + loop wiring
   * ================================================================== */
  function setupCanvas() {
    resizeCanvas();
    window.addEventListener("resize", resizeCanvas);
  }

  function resizeCanvas() {
    const canvas = el("gameCanvas");
    if (!canvas) return;
    const scale = E().effectiveResolutionScale();
    state.canvasScale = scale;
    canvas.width = Math.max(320, Math.round(VIEW_W * scale));
    canvas.height = Math.max(180, Math.round(VIEW_H * scale));
    const ctx = canvas.getContext("2d");
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.imageSmoothingEnabled = E().settings.quality !== "brokepc";
    /* fit the display to the window (letterboxed) */
    const availW = window.innerWidth, availH = window.innerHeight;
    const fit = Math.min(availW / VIEW_W, availH / VIEW_H);
    canvas.style.width = `${Math.floor(VIEW_W * fit)}px`;
    canvas.style.height = `${Math.floor(VIEW_H * fit)}px`;
  }

  let hudFrames = 0;
  function tick(dt) {
    if (document.hidden) return;
    handleGlobalKeys();
    if (NS.ops) NS.ops.tick(dt);

    if (state.screen === "introScreen") {
      updateIntro(dt);
      return;
    }
    const game = G().state;
    if (game.running && !game.paused) {
      G().update(dt);
      hudFrames += 1;
      if (hudFrames % 30 === 0) updateFpsReadout();
    }
  }

  function draw() {
    if (document.hidden) return;
    const game = G().state;
    const canvas = el("gameCanvas");
    if (game.running) {
      const eff = E().effectiveResolutionScale();
      if (!state.canvasScale || Math.abs(state.canvasScale - eff) > 0.002) resizeCanvas();
      const ctx = canvas.getContext("2d");
      const scale = state.canvasScale || eff;
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      G().render(ctx, E().settings.quality);
      return;
    }
    if (state.screen === "introScreen") {
      const icanvas = el("introCanvas");
      const ictx = icanvas.getContext("2d");
      drawIntro(ictx);
      return;
    }
    if (state.screen === "menu" || state.screen === "experimentsScreen" || state.screen === "recordsScreen") {
      /* Backdrop runs at half rate: cuts menu CPU cost without visible change. */
      state.menuFrame = (state.menuFrame || 0) + 1;
      if (state.menuFrame % 2 === 1) return;
      const mcanvas = el("menuCanvas");
      const mctx = mcanvas.getContext("2d");
      drawMenu(mctx);
    }
  }

  function updateFpsReadout() {
    const fps = el("fpsReadout");
    if (fps) fps.textContent = `${E().perf.fps || "--"} fps`;
  }

  /* ================================================================== *
   * Global keys
   * ================================================================== */
  function handleGlobalKeys() {
    const input = E().input;

    /* mute anywhere */
    if (E().consumeJustPressed("mute")) {
      const muted = NS.audio.toggleMute();
      NS.diagnostics.announce(muted ? "MUTED" : "SOUND ON");
    }
    /* performance monitor toggle (F3 / remappable) */
    if (E().consumeJustPressed("debug")) {
      E().setSetting("perfOverlay", !E().settings.perfOverlay);
      if (NS.hud && NS.hud.refresh) NS.hud.refresh(); /* FPS readout follows perfOverlay || showFps */
      else {
        const fps = el("fpsReadout");
        if (fps) fps.classList.toggle("hidden", !(E().settings.perfOverlay || E().perf.showFps));
      }
      updateFpsReadout();
    }
    /* AI mode session switch (F4 / remappable) */
    if (E().consumeJustPressed("aiToggle")) {
      if (NS.ai) { NS.ai.toggle(); syncAiButton(); }
    }
    /* developer diagnostics overlay toggle (F5 / remappable) */
    if (E().consumeJustPressed("devToggle")) {
      E().setSetting("devOverlay", !E().settings.devOverlay);
    }
    /* escape: layered - capture > troll modal > replay > extras > launch panels > settings > diagnostics > lab > pause */
    if (E().consumeJustPressed("pause") && !E().input._captureFn) {
      const visible = (id) => {
        const node = el(id);
        return node && !node.classList.contains("hidden");
      };
      if (visible("trollModal")) {
        closeTroll();
      } else if (visible("guideScreen")) {
        NS.guide.close();
        openExtras();
      } else if (visible("replayScreen")) {
        NS.ops.closeReplay();
        enterMenu();
      } else if (visible("extrasScreen")) {
        enterMenu();
      } else if (visible("speedResultScreen")) {
        NS.speedrun.backToSpeedrun();
      } else if (visible("speedrunScreen")) {
        enterMenu();
      } else if (visible("storyScreen")) {
        enterMenu();
      } else if (visible("shopScreen")) {
        enterMenu();
      } else if (visible("vaultScreen") || visible("vaultResultScreen")) {
        if (NS.vault && NS.vault.onEscape) NS.vault.onEscape();
      } else if (visible("customRoofScreen") || visible("customClearScreen")) {
        enterMenu();
      } else if (visible("expLaunchPanel")) {
        hide("expLaunchPanel");
      } else if (visible("expDisclaimer")) {
        hide("expDisclaimer");
      } else if (visible("settingsScreen")) {
        closeSettings();
      } else if (visible("diagnosticsOverlay")) {
        NS.diagnostics.close();
      } else if (visible("animationOverlay")) {
        NS.animation.close();
        enterMenu();
      } else if (G().state.running && !G().state.dead) {
        if (G().isPaused()) resumeGame();
        else pauseGame();
      }
    }
    /* intro skip */
    if (state.screen === "introScreen" && (E().consumeJustPressed("jump") || E().consumeJustPressed("fire"))) {
      finishIntro();
    }
    /* menu keyboard accept on focused buttons is native (button focus + Enter) */
  }

  /* ================================================================== *
   * Bindings
   * ================================================================== */
  function bind(id, handler) {
    const node = el(id);
    if (node && !node.dataset.bound) {
      node.dataset.bound = "1";
      node.addEventListener("click", (e) => {
        NS.audio.unlock();
        handler(e);
      });
      node.addEventListener("mouseenter", () => NS.audio.sfx("uiHover", { minInterval: 70, key: id }));
    }
  }

  function bindMenuButtons() {
    /* Profile update: guarded buttons. STORY, RUN THE CITY, CREDITS, DIAGNOSTICS,
       SETTINGS, RECORDS, LAB are always open. EXPERIMENTS + EXTRAS need the
       story beaten; SPEEDRUN needs story + regular loop 6; SHOP needs 2/2
       hardcore speedrun sessions. */
    const guard = (feature, fn) => (ev) => {
      if (NS.profile && !NS.profile.isUnlocked(feature)) {
        NS.profile.lockMessage(feature);
        if (ev && ev.preventDefault) ev.preventDefault();
        if (ev && ev.stopPropagation) ev.stopPropagation();
        return;
      }
      fn(ev);
    };
    bind("btnPlay", startCampaign);
    bind("btnStory", () => { if (NS.story) NS.story.open(); });
    bind("btnShop", () => { if (NS.shop) NS.shop.open(); });
    bind("btnCustom", guard("customRoof", () => { if (NS.custom) NS.custom.open(); }));
    bind("btnCustomClose", enterMenu);
    bind("btnSpeedrun", guard("speedrun", openSpeedrun));
    bind("btnSpeedrunBack", enterMenu);
    bind("btnSpeedMenuOpen", guard("speedrun", openSpeedrun));
    bind("btnAiPlay", () => {
      /* AI mode is a session switch, not a launcher: human players stay in control
         of RUN THE CITY and can turn AI off again at any time. */
      if (!NS.ai) return;
      const next = !NS.ai.isEnabled();
      NS.ai.setEnabled(next);
      syncAiButton();
    });
    bind("btn3D", () => { window.location.href = "index3d.html"; });
    bind("btnExtras", guard("extras", openExtras));
    bind("btnExtrasClose", enterMenu);
    bind("btnReplayClose", () => { if (NS.ops) NS.ops.closeReplay(); enterMenu(); });
    bind("btnRestore", restoreRun);
    bind("btnExperiments", guard("experiments", openExperiments));
    bind("btnSettings", openSettings);
    bind("btnRecords", openRecords);
    bind("btnCredits", openCredits);
    bind("btnDiagnostics", () => NS.diagnostics.open());
    bind("btnAnimLab", () => {
      showScreen(null);
      NS.animation.open();
      NS.audio.music("lab");
    });
    bind("btnAnimLabClose", () => {
      NS.animation.close();
      enterMenu();
    });
    bind("btnExperimentsBack", enterMenu);
    /* disclaimer */
    bind("expAckButton", () => {
      state.experimentAckSeen = true;
      window.__glitchless?.track("lab_ack");
      hide("expDisclaimer");
      showExperimentsScreen();
      NS.diagnostics.announce("Experiments acknowledged for this session");
    });
    bind("expAckCancel", () => hide("expDisclaimer"));
    /* launch panel */
    bind("expLaunchCancel", () => hide("expLaunchPanel"));
    bind("expLaunchStart", confirmLaunch);
    /* settings */
    bind("btnSettingsClose", closeSettings);
    bind("btnRecordsClose", enterMenu);
    bind("btnCreditsClose", enterMenu);
    bind("btnDiagClose", () => NS.diagnostics.close());
    bind("expRestoreDefaults", restoreExperimentDefaults);
    const trollModal = el("trollModal");
    if (trollModal) trollModal.addEventListener("click", (ev) => { if (ev.target === trollModal) closeTroll(); });
  }

  function bindPauseButtons() {
    bind("btnResume", resumeGame);
    bind("btnPauseRestart", () => { hide("pauseMenu"); G().restartRun(); });
    bind("btnPauseSettings", () => { hide("pauseMenu"); openSettings(); });
    bind("btnPauseDiagnostics", () => NS.diagnostics.open());
    bind("btnPauseReport", () => window.__glitchless?.openBugReport?.());
    bind("btnQuitToMenu", quitToMenu);
  }

  function bindDeathButtons() {
    bind("btnRetry", () => {
      window.clearTimeout(state.autoRetryTimer);
      retryCurrentRun();
    });
    bind("btnDeathMenu", () => { window.clearTimeout(state.autoRetryTimer); hide("deathScreen"); enterMenu(); });
    bind("btnNextLoop", nextLoopFromIntermission);
    bind("btnCrashRetry", () => { hide("crashOverlay"); G().resume(); });
    bind("btnCrashDiagnostics", () => NS.diagnostics.open());
    bind("btnCrashMenu", quitToMenu);
  }

  function bindGlobalKeys() {
    document.addEventListener("visibilitychange", () => {
      if (document.hidden && G().state.running && !G().isPaused() && !G().state.dead) pauseGame();
    });
    /* Real CC0 menu accept sample on every UI button press. */
    document.addEventListener("click", (ev) => {
      const target = ev.target && ev.target.closest ? ev.target.closest("button") : null;
      if (target && NS.audio && NS.audio.accept) NS.audio.accept();
    }, true);
  }

  /* ================================================================== *
   * Public API
   * ================================================================== */
  /* Called by profile.js when a feature unlocks (except story clears, which
     show the unlock inside their own clear overlay). */
  function onUnlock(features) {
    if (NS.profile && NS.profile.refreshMenu) NS.profile.refreshMenu();
    if (NS.vault && NS.vault.syncMenu) NS.vault.syncMenu();
    if (NS.shop && NS.shop.state && NS.shop.state().open) NS.shop.render();
    if (NS.story && NS.story.suppressUnlock && NS.story.suppressUnlock()) return;
    if (NS.story && NS.story.celebrateUnlock) NS.story.celebrateUnlock(features);
  }

  /* RESET ALL PROGRESS / RESTORE RECOVERY SAVE (called by profile.js): close
     every progress screen and return to a freshly refreshed main menu. */
  function onProgressReset() {
    for (const id of ["shopScreen", "storyScreen", "recordsScreen", "experimentsScreen", "speedrunScreen", "speedResultScreen", "extrasScreen", "guideScreen", "customRoofScreen", "customClearScreen", "vaultScreen", "vaultResultScreen", "creditsScreen", "storyClear"]) hide(id);
    if (NS.guide) NS.guide.close();
    if (NS.custom) NS.custom.close();
    if (NS.vault) NS.vault.close();
    enterMenu();
  }

  NS.shell = {
    version: "1.0.0",
    boot,
    enterMenu, showScreen, launchGame, onUnlock, onProgressReset,
    onGameOver, onLoopClear, onCrash, onModeCrash, onGraphicsFallback,
    buildSettingsPanel,
    syncAiButton,
    openExtras, openTroll, closeTroll,
    openSpeedrun, enterRunStage,
    state: () => state
  };
})();
