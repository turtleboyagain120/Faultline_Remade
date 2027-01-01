/* ==========================================================================
   FAULTLINE: REMADE 1.0.0 - story.js  (2D ONLY - STORY MODE, 10 SESSIONS)
   STORY MODE - "XEN-7: ORIGINS": ten sessions. Every session has an
   animated 2D briefing (2D build only), lore about how XEN-7 got each
   item (suit, scarf, grav-glove, first gun, ...), a mini lesson with tips
   and tricks, and a real run where you defeat the Evil Twin.

   Beat all 10 sessions and the rest of the city tools open up:
   EXPERIMENTS + EXTRAS. CREDITS and DIAGNOSTICS are open from the start.
   Exposed as window.FAULTLINE.story.
   ========================================================================== */
"use strict";

(function () {
  const NS = (window.FAULTLINE = window.FAULTLINE || {});

  const SESSIONS = [
    {
      id: "fall", title: "THE FALL", kicker: "SESSION 1 / 10", scene: "suit", hue: [42, 150, 220],
      lore: "The pod broke apart over the city. XEN-7 fell through the storm and hit a rooftop hard enough to crack the concrete. The pod's hull peeled open and wrapped itself around the alien's body as a pressure suit. That is where the cyan suit came from: the ship that carried you here is now your armor.",
      lesson: { title: "LESSON 1 - MOVE LIKE A RUNNER",
        tips: ["A / D runs. Space jumps. Press Space again in the air for a double jump.", "Push the opposite direction in the air to AIR TURN and flip your momentum.", "Falling against a roof edge while pushing toward it pulls you up (MANTLE).", "The rooftop is one-way: you can jump up through a roof, but not fall through it."] },
      item: "THE SUIT - woven from the crashed pod's hull"
    },
    {
      id: "scarf", title: "THE SCARF", kicker: "SESSION 2 / 10", scene: "scarf", hue: [220, 70, 90],
      lore: "The suit needed a heat sink for its reactor. XEN-7 tore a warning ribbon from a broken street beacon and tied it on. The ribbon drinks the heat and glows red. It also feeds the dash capacitor, so every hard dash makes the scarf flare.",
      lesson: { title: "LESSON 2 - DASH AND SLIDE",
        tips: ["Shift dashes forward. One dash per cooldown, so save it for gaps.", "S toggles slide from a run: you go lower and faster for a moment.", "Dash cancels your fall speed for a second. Dash over pits, not into walls.", "Enemies cannot hit you easily while you slide: their aim stays high."] },
      item: "THE SCARF - heat sink ribbon from a street beacon"
    },
    {
      id: "glove", title: "THE GRAV GLOVE", kicker: "SESSION 3 / 10", scene: "flip", hue: [120, 220, 255],
      lore: "A Syndicate drone dropped a magnetic clamp on the roof. XEN-7 caught it, rewired it, and wore it on the left hand. The grav glove reverses local momentum. One hard push against the air and your whole jump flips direction. It is how you got the AIR TURN.",
      lesson: { title: "LESSON 3 - AIR CONTROL",
        tips: ["In the air, hold the key against your movement to air turn.", "Jump, air turn back, then double jump: this reaches roofs a straight jump misses.", "Mantle while falling: hold toward the roof edge when you drop past it.", "Style points come from air moves. Style feeds your score rank."] },
      item: "THE GRAV GLOVE - rewired drone magnetic clamp"
    },
    {
      id: "firstgun", title: "THE FIRST GUN", kicker: "SESSION 4 / 10", scene: "gun", hue: [255, 170, 70],
      lore: "The first Syndicate runner XEN-7 took down carried a battered rifle. The suit's fabricator copied the design from a single scan and printed a random set of guns straight into your hands. That is why every level deals you THREE DIFFERENT GUNS with random ammo. Some deals are great. Some are junk.",
      lesson: { title: "LESSON 4 - DEAL WITH THE DEAL",
        tips: ["Every level start deals 3 random guns, each with its own low or high ammo.", "Roll the mouse wheel up for the next gun, down for the gun before it. Check each gun's ammo before a fight.", "If a gun rolls low ammo, save it for big targets. Do not waste it on weak troops.", "Right-click fires the shotgun when you carry it. V is hold-to-drop the selected power-up now."] },
      item: "THE FABRICATOR - scans any gun it sees"
    },
    {
      id: "stagger", title: "STAGGER", kicker: "SESSION 5 / 10", scene: "head", hue: [255, 210, 90],
      lore: "The Syndicate soldiers wear cheap helmet glass and open side plating. XEN-7 learned to read the glow: head shots and weak spots hit three times as hard. A strong hit or a punch makes them stumble, and a stumbling enemy is an open door.",
      lesson: { title: "LESSON 5 - WEAK SPOTS AND TAKEDOWNS",
        tips: ["Headshots and weak spots deal about 3x damage (yellow glow on the target).", "Headshots refund rounds into your magazine and pay extra score.", "Punch with F, then press E while the enemy is staggered for a physics takedown.", "A takedown ragdolls the enemy and often kills on the spot."] },
      item: "THE TARGET LENS - built into the suit's eye glow"
    },
    {
      id: "drop", title: "THE DROP", kicker: "SESSION 6 / 10", scene: "drop", hue: [120, 255, 170],
      lore: "Every special enemy is a walking armoury. The Pyro carries a flamer, the Cryo a frost rifle, the Marksman a DMR. XEN-7 does not need to buy guns: beat the owner and the gun falls right there. Walk over it, or press E near it, to add it to your carried guns.",
      lesson: { title: "LESSON 6 - GRAB WHAT THEY DROP",
        tips: ["Every enemy drops its own gun and its own power-up on death. Drops glow, then fade after about 25 seconds.", "Press E near a drop to grab it (takedown has priority if an enemy is staggered).", "A grabbed gun joins your list, so Q can cycle to it with extra ammo.", "You can hold at most 2 power-ups: 1 or 2 switches, hold V drops the selected one. A full belt leaves the drop on the floor."] },
      item: "ENEMY GUN + POWER-UP DROPS - free guns and power-ups from the people who own them"
    },
    {
      id: "push", title: "THE PUSH", kicker: "SESSION 7 / 10", scene: "push", hue: [255, 110, 70],
      lore: "The suit can dump its whole reactor into one shove. That is the C push attack: any enemy nearly dead gets launched as a ragdoll. With the G grab, XEN-7 can even lift a downed body and hold it as a shield for seven hits. Brutal, but it works.",
      lesson: { title: "LESSON 7 - PUSH AND SHIELD",
        tips: ["F is a quick punch. C is the push finisher: it launches enemies at low HP.", "Press E on a staggered enemy to ragdoll it, then G to lift the body as a shield.", "A held ragdoll shield eats seven shots before it breaks.", "With no ammo left, firing still throws an emergency melee."] },
      item: "THE PUSH CAPACITOR - the suit's reactor dump"
    },
    {
      id: "twin", title: "THE TWIN", kicker: "SESSION 8 / 10", scene: "twin", hue: [255, 60, 120],
      lore: "The Syndicate found a piece of your shed skin in the crater. They grew a copy from it: the EVIL TWIN. It wears your face and copies your favourite tactic. It waits at the end of every loop. Beat it and the city shifts into the next loop, harder than the last.",
      lesson: { title: "LESSON 8 - THE EVIL TWIN AND LOOPS",
        tips: ["The Evil Twin is the boss at the end of each loop. Beat it to clear the loop.", "It copies what you use most (gun, melee, slide, air, reload). Mix it up.", "Every loop and every session raises enemy health, speed and fire rate.", "You get an intermission at each loop clear: guns refill, HP resets."] },
      item: "THE TWIN'S SHARD - proof the Syndicate copied you"
    },
    {
      id: "beacon", title: "THE BEACON", kicker: "SESSION 9 / 10", scene: "beacon", hue: [90, 240, 255],
      lore: "XEN-7 built an extraction beacon from the pod's antenna to call the mother ship home. The beacon only answers to a complete run: good score, high style rank, strong combos. Style lives in your moves. Every jump, dash, mantle and takedown feeds the OVERDRIVE reactor.",
      lesson: { title: "LESSON 9 - SCORE, STYLE AND OVERDRIVE",
        tips: ["Score comes from kills, weak spots, combos and style moves.", "Keep the combo timer alive with movement and kills (3.2 s window).", "A full style bar raises your rank from D to S.", "Overdrive doubles your score and speeds up your firing while it lasts."] },
      item: "THE EXTRACTION BEACON - built from the pod antenna"
    },
    {
      id: "eye", title: "THE NINTH WAVE", kicker: "SESSION 10 / 10", scene: "eye", hue: [200, 150, 255],
      lore: "Above the clouds the Syndicate keeps an orbital eye that watches every roof you cross. It is the source of the endless waves. XEN-7 cannot reach it yet - but with the suit, the glove, the scarf and the beacon, you can break the city's lock. Finish this session and the city's hidden tools open to you.",
      lesson: { title: "LESSON 10 - USE EVERYTHING",
        tips: ["Combine air turns, dashes and mantles to keep your combo alive.", "Takedowns and headshots pay the most score per second.", "Grab dropped guns to keep three strong weapons in the fight.", "After this session: EXPERIMENTS and EXTRAS unlock."] },
      item: "THE ORBITAL EYE - the Syndicate's watcher above the clouds"
    }
  ];

  const ui = { open: false, selected: 0, raf: 0, t0: 0, bound: false, clearRaf: 0, clearMode: null, lastT: 0, particles: [], lastTxt: "", suppress: false };
  const $ = (id) => (typeof document !== "undefined" ? document.getElementById(id) : null);
  const P = () => NS.profile;

  /* ------------------------------------------------------------------ *
   * Screen open / close / render
   * ------------------------------------------------------------------ */
  function open() {
    if (!ui.bound) bindUi();
    ui.open = true;
    if (NS.shell && NS.shell.showScreen) NS.shell.showScreen("storyScreen");
    const done = P() ? P().state().story.done : 0;
    ui.selected = Math.min(SESSIONS.length - 1, done);
    render();
    startLoop();
    if (NS.audio) {
      if (NS.audio.music) NS.audio.music("story");
      NS.audio.sfx("uiClick", { minInterval: 80 });
    }
  }
  function close() {
    ui.open = false;
    if (ui.raf) { window.cancelAnimationFrame(ui.raf); ui.raf = 0; }
  }
  function bindUi() {
    ui.bound = true;
    const back = $("btnStoryBack");
    if (back) back.addEventListener("click", () => { close(); if (NS.shell) NS.shell.enterMenu(); });
    const list = $("storySessions");
    if (list) list.addEventListener("click", (ev) => {
      const b = ev.target && ev.target.closest ? ev.target.closest("[data-session]") : null;
      if (!b) return;
      const i = Number(b.dataset.session);
      if (!isFinite(i)) return;
      ui.selected = i;
      if (NS.audio) NS.audio.sfx("uiHover", { minInterval: 40 });
      render();
    });
    const start = $("btnStoryStart");
    if (start) start.addEventListener("click", () => startSession(ui.selected));
    const next = $("btnStoryNext");
    if (next) next.addEventListener("click", onClearContinue);
    const menu = $("btnStoryClearMenu");
    if (menu) menu.addEventListener("click", () => { hideClear(); close(); if (NS.shell) NS.shell.enterMenu(); });
  }

  function isUnlockedSession(i) {
    const done = P() ? P().state().story.done : 0;
    return i <= done || i < done;
  }

  function render() {
    const prof = P();
    const done = prof ? prof.state().story.done : 0;
    const list = $("storySessions");
    if (list) {
      list.innerHTML = SESSIONS.map((s, i) => {
        const cleared = i < done;
        const openNow = i === done;
        const locked = i > done;
        const cls = "story-session" + (i === ui.selected ? " sel" : "") + (cleared ? " done" : "") + (openNow ? " next" : "") + (locked ? " locked" : "");
        return `<button type="button" class="${cls}" data-session="${i}"><span class="ss-n">${i + 1}</span><span class="ss-t">${s.title}</span><span class="ss-s">${cleared ? "✓ CLEARED" : openNow ? "NEXT" : "LOCKED"}</span></button>`;
      }).join("");
    }
    const s = SESSIONS[ui.selected] || SESSIONS[0];
    const set = (id, html) => { const n = $(id); if (n) n.innerHTML = html; };
    set("storyKicker", s.kicker + "  ·  " + s.item);
    set("storyTitle", s.title);
    set("storyLesson", `<div class="sl-title">${s.lesson.title}</div><ul>${s.lesson.tips.map((t) => `<li>${t}</li>`).join("")}</ul>`);
    set("storyLore", `<div class="sl-title">LORE - HOW YOU GOT IT</div><p>${s.lore}</p>`);
    set("storyProgress", `STORY ${done}/${SESSIONS.length}${prof && prof.state().story.complete ? "  ·  COMPLETE" : ""}`);
    const start = $("btnStoryStart");
    if (start) {
      const canPlay = ui.selected <= done;
      start.disabled = !canPlay;
      const cleared = ui.selected < done;
      start.textContent = !canPlay ? "CLEAR EARLIER SESSIONS FIRST" : cleared ? "REPLAY SESSION " + (ui.selected + 1) : "START SESSION " + (ui.selected + 1);
    }
  }

  function startSession(i) {
    const prof = P();
    if (!prof) return;
    const done = prof.state().story.done;
    if (i > done) { prof.lockMessage("story"); return; }
    close();
    if (NS.shell && NS.shell.launchGame) {
      NS.shell.launchGame({ storySession: i });
      if (prof.noteStoryRunStart) prof.noteStoryRunStart();
      if (NS.diagnostics) NS.diagnostics.announce("STORY " + (i + 1) + "/10 - " + SESSIONS[i].title + " - DEFEAT THE EVIL TWIN");
      if (NS.audio) NS.audio.sfx("uiAccept");
    }
  }

  /* ------------------------------------------------------------------ *
   * Story completion + unlock celebration overlays
   * ------------------------------------------------------------------ */
  function suppressUnlock() { return ui.suppress; }

  function onSessionClear(stats, idx) {
    const i = Math.max(0, Math.min(SESSIONS.length - 1, Number(idx) || 0));
    const prof = P();
    let res = { repeat: true, xp: 0, unlocked: [], complete: prof ? prof.state().story.complete : false };
    if (prof) {
      ui.suppress = true;
      try { res = prof.completeStorySession(i); } finally { ui.suppress = false; }
    }
    const s = SESSIONS[i];
    const unlocked = res.unlocked || [];
    const title = unlocked.length
      ? "STORY COMPLETE - CITY TOOLS UNLOCKED"
      : "SESSION " + (i + 1) + " CLEAR  ·  " + s.title;
    const lines = [];
    if (stats) {
      lines.push(`<div>SCORE <span>${(stats.score || 0).toLocaleString()}</span> · KILLS <span>${stats.kills || 0}</span></div>`);
    }
    lines.push(`<div>SESSION XP <span>+${res.xp || 0} XP</span>${res.repeat ? " · REPLAY (no bonus XP)" : ""}</div>`);
    if (unlocked.length) {
      lines.push(`<div class="story-unlock-line">UNLOCKED: <span>${unlocked.map((f) => String(f).toUpperCase()).join(" / ")}</span></div>`);
      if (unlocked.indexOf("experiments") >= 0 || unlocked.indexOf("extras") >= 0) {
        lines.push(`<div class="dim">EXPERIMENTS and EXTRAS are now open on the main menu.</div>`);
        lines.push(`<div class="dim">EXTRAS holds the THREAT &amp; ARSENAL GUIDE: stats and counters for all 17 enemy roles, and how all 15 weapons work with their pros and cons.</div>`);
        lines.push(`<div class="dim">NEW TARGET: clear 5 SPEEDRUN sessions to unlock the ULTIMATE CUSTOM ROOF, where you set every enemy from level 1 to 99.</div>`);
        lines.push(`<div class="dim">3D UNLOCK: the bonus SKYWAY PARKOUR stages STORM GALLERY and ZERO-G KEEP are now open in the 3D build.</div>`);
      }
    } else if (i + 1 < SESSIONS.length) {
      lines.push(`<div class="dim">NEXT: SESSION ${i + 2} - ${SESSIONS[i + 1].title}</div>`);
    }
    lines.push(`<div class="story-lore-mini"><b>${s.item}</b> - ${s.lore.split(". ")[0]}.</div>`);
    showOverlay({ mode: "clear", title, html: lines.join(""), nextLabel: i + 1 >= SESSIONS.length || unlocked.length ? "BACK TO STORY" : "NEXT SESSION", nextIdx: i + 1 });
  }

  /* Test / debug helper: marks session i cleared without a run. */
  function completeSession(i) {
    return onSessionClear({ score: 0, kills: 0 }, i);
  }

  const UNLOCK_TEXT = {
    experiments: ["EXPERIMENTS UNLOCKED", "The Experimental Lab is open on the main menu. Ten rule-bent remixes, each with its own records."],
    extras: ["EXTRAS UNLOCKED", "The Extras screen is open on the main menu: the THREAT & ARSENAL GUIDE (every enemy role and every weapon explained), joke tools and the original FAULTLINE archive."],
    speedrun: ["SPEEDRUN UNLOCKED", "You beat the story and got past session 6 in a regular run. The SPEEDRUN menu is now open."],
    shop: ["SHOP UNLOCKED - EVERYTHING IS OPEN", "You beat both HARDCORE SPEEDRUN sessions (2/2). The XP SHOP is now open: 20 powerups, 6 owned, 2 equipped per run."],
    customRoof: ["ULTIMATE CUSTOM ROOF UNLOCKED", "You know every enemy and every gun now. The ULTIMATE CUSTOM ROOF is open on the main menu: set each of the 17 enemies from level 1 to 99, pick a preset or build your own night, then beat the EVIL TWIN."]
  };
  function celebrateUnlock(features) {
    const list = Array.isArray(features) ? features : [features];
    const blocks = list.map((f, i) => {
      const t = UNLOCK_TEXT[f] || [String(f).toUpperCase() + " UNLOCKED", ""];
      return `<div class="unlock-block"><div class="unlock-title">${t[0]}</div><div class="unlock-desc">${t[1]}</div></div>`;
    }).join("");
    showOverlay({ mode: "unlock", title: "NEW UNLOCKS", html: blocks, nextLabel: "CONTINUE", nextIdx: -1 });
    if (NS.diagnostics) NS.diagnostics.announce(list.map((f) => String(f).toUpperCase() + " UNLOCKED").join(" · "));
    if (NS.audio) { NS.audio.sfx("uiAccept"); NS.audio.sfx("checkpoint", { minInterval: 100 }); }
  }

  function showOverlay(info) {
    const ov = $("storyClear");
    if (!ov) return;
    /* overlays can appear from speedrun / regular runs before STORY MODE was
       ever opened, so make sure the overlay buttons are bound */
    if (!ui.bound) bindUi();
    ui.clearMode = info;
    const t = $("storyClearTitle"); if (t) t.textContent = info.title;
    const b = $("storyClearText"); if (b) b.innerHTML = info.html;
    const n = $("btnStoryNext"); if (n) n.textContent = info.nextLabel || "CONTINUE";
    ov.classList.remove("hidden");
    if (NS.audio && NS.audio.music) NS.audio.music("story");
    ui.particles = [];
    startClearLoop();
  }
  function hideClear() {
    const ov = $("storyClear");
    if (ov) ov.classList.add("hidden");
    ui.clearMode = null;
    if (ui.clearRaf) { window.cancelAnimationFrame(ui.clearRaf); ui.clearRaf = 0; }
  }
  function isClearOpen() {
    const ov = $("storyClear");
    return !!(ov && !ov.classList.contains("hidden"));
  }
  function onClearContinue() {
    const info = ui.clearMode;
    hideClear();
    if (!info) return;
    if (info.mode === "clear" && info.nextIdx >= 0) {
      const done = P() ? P().state().story.done : 0;
      if (info.nextIdx <= done && info.nextIdx < SESSIONS.length) {
        ui.selected = info.nextIdx;
        open();
        return;
      }
      open();
      return;
    }
    if (info.mode === "unlock") {
      if (NS.shell) NS.shell.enterMenu();
      return;
    }
    open();
  }
  function startClearLoop() {
    if (ui.clearRaf) return;
    ui.lastT = 0;
    const step = (ts) => {
      ui.clearRaf = 0;
      if (!isClearOpen()) return;
      const t = ts / 1000;
      const dt = ui.lastT ? Math.min(0.05, t - ui.lastT) : 0.016;
      ui.lastT = t;
      drawClearFx(t, dt);
      ui.clearRaf = window.requestAnimationFrame(step);
    };
    ui.clearRaf = window.requestAnimationFrame(step);
  }
  function drawClearFx(t, dt) {
    const cv = $("storyClearCanvas");
    if (!cv) return;
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    const W = cv.width, H = cv.height, cx = W / 2, cy = H * 0.52;
    ctx.clearRect(0, 0, W, H);
    const g = ctx.createRadialGradient(cx, cy, 4, cx, cy, W * 0.6);
    g.addColorStop(0, "rgba(24, 52, 74, 0.9)");
    g.addColorStop(1, "rgba(4, 10, 18, 0.96)");
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    const mode = ui.clearMode ? ui.clearMode.mode : "clear";
    const hue = mode === "unlock" ? [255, 209, 102] : [77, 247, 255];
    /* rotating rays */
    ctx.save();
    ctx.translate(cx, cy);
    ctx.globalCompositeOperation = "lighter";
    for (let i = 0; i < 14; i += 1) {
      const a = t * 0.35 + (i / 14) * Math.PI * 2;
      const len = W * 0.55;
      const grad = ctx.createLinearGradient(0, 0, Math.cos(a) * len, Math.sin(a) * len);
      grad.addColorStop(0, `rgba(${hue[0]},${hue[1]},${hue[2]},0.18)`);
      grad.addColorStop(1, `rgba(${hue[0]},${hue[1]},${hue[2]},0)`);
      ctx.strokeStyle = grad; ctx.lineWidth = 10 + Math.sin(t * 2 + i) * 4;
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.cos(a) * len, Math.sin(a) * len); ctx.stroke();
    }
    ctx.restore();
    /* pulsing rings */
    for (let r = 0; r < 3; r += 1) {
      const k = ((t * 0.6 + r / 3) % 1);
      ctx.strokeStyle = `rgba(${hue[0]},${hue[1]},${hue[2]},${0.55 * (1 - k)})`;
      ctx.lineWidth = 3 - k * 2;
      ctx.beginPath(); ctx.arc(cx, cy, 24 + k * W * 0.34, 0, Math.PI * 2); ctx.stroke();
    }
    /* big star badge */
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(Math.sin(t * 1.3) * 0.12);
    const pulse = 1 + Math.sin(t * 4) * 0.05;
    ctx.fillStyle = `rgba(${hue[0]},${hue[1]},${hue[2]},0.92)`;
    ctx.shadowColor = `rgb(${hue[0]},${hue[1]},${hue[2]})`; ctx.shadowBlur = 26;
    ctx.beginPath();
    for (let i = 0; i < 10; i += 1) {
      const rad = (i % 2 ? 20 : 46) * pulse;
      const a = -Math.PI / 2 + (i / 10) * Math.PI * 2;
      const x = Math.cos(a) * rad, y = Math.sin(a) * rad;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.closePath(); ctx.fill();
    ctx.restore();
    /* confetti particles */
    if (ui.particles.length < 90 && Math.random() < dt * 70) {
      ui.particles.push({ x: Math.random() * W, y: -10, vx: (Math.random() - 0.5) * 60, vy: 60 + Math.random() * 120, r: 3 + Math.random() * 4, a: Math.random() * 6, va: (Math.random() - 0.5) * 8, c: Math.random() < 0.5 ? `rgb(${hue[0]},${hue[1]},${hue[2]})` : (Math.random() < 0.5 ? "#ff5d7a" : "#7dffb0") });
    }
    for (let i = ui.particles.length - 1; i >= 0; i -= 1) {
      const p = ui.particles[i];
      p.x += p.vx * dt + Math.sin(t * 3 + p.a) * 20 * dt; p.y += p.vy * dt; p.a += p.va * dt;
      if (p.y > H + 12) { ui.particles.splice(i, 1); continue; }
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.a);
      ctx.fillStyle = p.c; ctx.globalAlpha = 0.85;
      ctx.fillRect(-p.r, -p.r * 0.5, p.r * 2, p.r);
      ctx.restore();
    }
  }

  /* ------------------------------------------------------------------ *
   * 2D animated story scene (2D build only)
   * ------------------------------------------------------------------ */
  const _bgCache = {};
  function seeded(seed) { let s = (seed >>> 0) || 1; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
  function getBg(seed) {
    if (_bgCache[seed]) return _bgCache[seed];
    const rnd = seeded(seed);
    const layers = [];
    for (let l = 0; l < 3; l += 1) {
      const arr = [];
      let x = -40;
      while (x < 700) {
        const w = 26 + rnd() * 46, h = (l === 0 ? 70 : l === 1 ? 110 : 150) + rnd() * 110;
        const wins = [];
        const cols = Math.max(1, Math.floor(w / 12)), rows = Math.max(2, Math.floor(h / 14));
        for (let cy = 0; cy < rows; cy += 1) for (let cxx = 0; cxx < cols; cxx += 1) if (rnd() < 0.34) wins.push({ x: x + 5 + cxx * (w / cols), y: h - 12 - cy * 13, ph: rnd() * 6.28 });
        arr.push({ x, w, h, wins, ant: rnd() < 0.25 });
        x += w + 3 + rnd() * 10;
      }
      layers.push(arr);
    }
    const stars = [];
    for (let i = 0; i < 60; i += 1) stars.push({ x: rnd() * 640, y: rnd() * 200, r: 0.5 + rnd() * 1.3, ph: rnd() * 6.28 });
    const drops = [];
    for (let i = 0; i < 70; i += 1) drops.push({ x: rnd() * 680, y: rnd() * 360, sp: 220 + rnd() * 260, len: 8 + rnd() * 10 });
    const bg = { layers, stars, drops };
    _bgCache[seed] = bg;
    return bg;
  }

  function strokeHero(ctx, pts, color, width, glow) {
    ctx.save();
    ctx.lineCap = "round"; ctx.lineJoin = "round";
    ctx.strokeStyle = color; ctx.lineWidth = width;
    if (glow) { ctx.shadowColor = color; ctx.shadowBlur = glow; }
    const seg = (a, b) => { ctx.beginPath(); ctx.moveTo(pts[a].x, pts[a].y); ctx.lineTo(pts[b].x, pts[b].y); ctx.stroke(); };
    seg("hip", "chest"); seg("chest", "neck");
    seg("neck", "armL1"); seg("armL1", "armL2");
    seg("neck", "armR1"); seg("armR1", "armR2");
    seg("hip", "legL1"); seg("legL1", "legL2");
    seg("hip", "legR1"); seg("legR1", "legR2");
    ctx.restore();
  }

  /* Draws XEN-7 with an animated pose. mode: idle | run | flip | punch */
  function drawHero(ctx, x, y, s, t, mode, palette, facing) {
    const C = palette || { suit: "#4df7ff", trim: "#bff9ff", scarf: "#ff2d55", eye: "#ffffff" };
    facing = facing || 1;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(s * facing, s);
    let bob = Math.sin(t * 2.2) * 1.4;
    let hipY = -26 + bob;
    let lean = 0, legs = [0.35, -0.35], arms = [0.3, -0.3], rot = 0, jumpY = 0;
    if (mode === "run") {
      const c = t * 11;
      legs = [Math.sin(c) * 0.95, -Math.sin(c) * 0.95];
      arms = [-Math.sin(c) * 0.8, Math.sin(c) * 0.8];
      bob = Math.abs(Math.sin(c)) * -2.2; hipY = -26 + bob; lean = 0.16;
    } else if (mode === "flip") {
      const k = (t * 0.62) % 1;
      jumpY = -Math.sin(k * Math.PI) * 70;
      rot = k * Math.PI * 2;
      legs = [0.7, -0.5]; arms = [-0.9, -0.7];
    } else if (mode === "punch") {
      const c = Math.abs(Math.sin(t * 4.2));
      arms = [1.2 + c * 0.5, 0.2]; legs = [0.5, -0.55]; lean = 0.1 + c * 0.1;
    }
    ctx.translate(0, jumpY);
    if (rot) ctx.rotate(rot);
    ctx.rotate(lean * 0.35);
    const hip = { x: 0, y: hipY };
    const chest = { x: 2, y: hipY - 17 };
    const neck = { x: 3, y: hipY - 24 };
    const head = { x: 4, y: hipY - 32 };
    const mk = (ox, oy, a, l) => ({ x: ox + Math.sin(a) * l, y: oy + Math.cos(a) * l });
    const legL1 = mk(hip.x - 1, hip.y, legs[0], 15), legL2 = mk(legL1.x, legL1.y, legs[0] - 0.25, 15);
    const legR1 = mk(hip.x + 1, hip.y, legs[1], 15), legR2 = mk(legR1.x, legR1.y, legs[1] - 0.25, 15);
    const armL1 = mk(neck.x - 1, neck.y + 3, Math.PI - arms[0] * 0.5 - 0.2, 12), armL2 = mk(armL1.x, armL1.y, Math.PI - arms[0] - 0.4, 12);
    const armR1 = mk(neck.x + 1, neck.y + 3, arms[1], 12), armR2 = mk(armR1.x, armR1.y, arms[1] + 0.35, 12);
    const pts = { hip, chest, neck, head, armL1, armL2, armR1, armR2, legL1, legL2, legR1, legR2 };
    /* body glow */
    ctx.save();
    const gg = ctx.createRadialGradient(chest.x, chest.y, 2, chest.x, chest.y, 44);
    gg.addColorStop(0, hexA(C.suit, 0.22)); gg.addColorStop(1, hexA(C.suit, 0));
    ctx.fillStyle = gg; ctx.beginPath(); ctx.arc(chest.x, chest.y, 44, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    strokeHero(ctx, pts, "#06121e", 9, 0);
    strokeHero(ctx, pts, C.trim, 6.2, 0);
    strokeHero(ctx, pts, C.suit, 3.6, 12);
    /* torso core + chest line */
    ctx.save();
    ctx.strokeStyle = C.eye; ctx.lineWidth = 1.6; ctx.shadowColor = C.suit; ctx.shadowBlur = 8;
    ctx.beginPath(); ctx.arc(chest.x, chest.y + 3, 2.6, 0, Math.PI * 2); ctx.fillStyle = C.eye; ctx.fill(); ctx.stroke();
    ctx.restore();
    /* head */
    ctx.save();
    ctx.fillStyle = "#07131f"; ctx.strokeStyle = C.suit; ctx.lineWidth = 2.4; ctx.shadowColor = C.suit; ctx.shadowBlur = 10;
    ctx.beginPath();
    ctx.ellipse(head.x, head.y, 9.6, 11, 0.12, 0, Math.PI * 2);
    ctx.fill(); ctx.stroke();
    /* eyes */
    ctx.shadowBlur = 12; ctx.fillStyle = C.eye;
    ctx.beginPath(); ctx.ellipse(head.x + 5, head.y - 2, 2.2, 4.2, 0.25, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(head.x - 2.6, head.y - 2.4, 2, 3.8, 0.18, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    /* scarf: red ribbon trailing behind the neck */
    const s0 = { x: neck.x - 2, y: neck.y + 2 };
    ctx.save();
    ctx.lineCap = "round";
    for (let pass = 0; pass < 2; pass += 1) {
      ctx.strokeStyle = pass ? C.scarf : "#7a1024";
      ctx.lineWidth = pass ? 5.4 : 8;
      if (pass) { ctx.shadowColor = C.scarf; ctx.shadowBlur = 9; }
      ctx.beginPath();
      ctx.moveTo(s0.x, s0.y);
      let px = s0.x, py = s0.y;
      const N = 7;
      for (let i = 1; i <= N; i += 1) {
        const k = i / N;
        const wav = Math.sin(t * 7 - i * 0.9 + (mode === "run" ? i * 0.5 : 0)) * (3 + k * 6);
        const nx = s0.x - (mode === "flip" ? Math.sin(rot) * 10 : 0) - i * (5.4 + (mode === "run" ? 2.6 : 0.6));
        const ny = s0.y + i * (mode === "flip" ? Math.cos(rot) * 2.4 : 2.2) + wav + k * 6;
        ctx.quadraticCurveTo(px - 2.4, py + wav * 0.4, nx, ny);
        px = nx; py = ny;
      }
      ctx.stroke();
    }
    ctx.restore();
    ctx.restore();
    return pts;
  }

  function hexA(hex, a) {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || "#4df7ff"));
    if (!m) return `rgba(77,247,255,${a})`;
    const n = parseInt(m[1], 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
  }

  function drawScene(ctx, W, H, t, s) {
    const hue = s.hue;
    const hc = `rgb(${hue[0]},${hue[1]},${hue[2]})`;
    const bg = getBg(s.id.length * 7717 + s.title.length * 131);
    /* sky */
    const sky = ctx.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, `rgb(${Math.round(hue[0] * 0.08)}, ${Math.round(hue[1] * 0.1)}, ${Math.round(30 + hue[2] * 0.16)})`);
    sky.addColorStop(0.62, `rgb(${Math.round(8 + hue[0] * 0.14)}, ${Math.round(18 + hue[1] * 0.14)}, ${Math.round(34 + hue[2] * 0.16)})`);
    sky.addColorStop(1, "#04080e");
    ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);
    /* stars */
    for (const st of bg.stars) {
      const tw = 0.35 + 0.65 * Math.abs(Math.sin(t * 1.4 + st.ph));
      ctx.fillStyle = `rgba(210, 235, 255, ${tw * 0.8})`;
      ctx.fillRect(st.x, st.y, st.r, st.r);
    }
    /* moon */
    ctx.save();
    const mg = ctx.createRadialGradient(W * 0.8, 58, 4, W * 0.8, 58, 70);
    mg.addColorStop(0, "rgba(210, 235, 255, 0.5)"); mg.addColorStop(1, "rgba(210, 235, 255, 0)");
    ctx.fillStyle = mg; ctx.beginPath(); ctx.arc(W * 0.8, 58, 70, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#dbe9f7"; ctx.beginPath(); ctx.arc(W * 0.8, 58, 24, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "rgba(150, 175, 205, 0.5)";
    ctx.beginPath(); ctx.arc(W * 0.8 - 7, 52, 5, 0, Math.PI * 2); ctx.arc(W * 0.8 + 8, 64, 3.6, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    /* orbital eye (session 10) behind skyline */
    if (s.scene === "eye") drawEye(ctx, W, H, t, hue);
    /* skyline layers */
    const baseY = H * 0.74;
    for (let l = 0; l < 3; l += 1) {
      const off = Math.sin(t * 0.12 + l) * 6 * (l + 1);
      const shade = 0.22 + l * 0.2;
      for (const b of bg.layers[l]) {
        const y = baseY - b.h + l * 16;
        ctx.fillStyle = `rgb(${Math.round(10 + hue[0] * 0.05 * (3 - l))}, ${Math.round(18 + hue[1] * 0.05 * (3 - l))}, ${Math.round(30 + hue[2] * 0.07 * (3 - l))})`;
        ctx.fillRect(b.x + off, y, b.w, b.h + 60);
        ctx.fillStyle = `rgba(${hue[0]}, ${hue[1]}, ${hue[2]}, ${0.1 + l * 0.04})`;
        ctx.fillRect(b.x + off, y, b.w, 2);
        if (b.ant) { ctx.fillStyle = `rgb(${30 + shade * 30}, ${40 + shade * 30}, ${56 + shade * 30})`; ctx.fillRect(b.x + off + b.w * 0.5 - 1, y - 22, 2, 22); ctx.fillStyle = `rgba(255, 70, 70, ${0.5 + 0.5 * Math.sin(t * 3 + b.x)})`; ctx.fillRect(b.x + off + b.w * 0.5 - 2, y - 25, 4, 4); }
        for (const wn of b.wins) {
          const lit = 0.35 + 0.65 * (Math.sin(t * 0.6 + wn.ph) > -0.4 ? 1 : 0.15);
          ctx.fillStyle = l === 2 ? `rgba(255, 214, 130, ${0.5 * lit})` : `rgba(120, 220, 255, ${0.32 * lit})`;
          ctx.fillRect(b.x + off + wn.x, y + b.h - wn.y, 4, 5);
        }
      }
    }
    /* lightning */
    const flash = Math.max(0, Math.sin(t * 1.07 + 1.3)) ** 24;
    if (flash > 0.25) {
      ctx.fillStyle = `rgba(190, 220, 255, ${Math.min(0.35, flash * 0.5)})`;
      ctx.fillRect(0, 0, W, H);
      ctx.save(); ctx.strokeStyle = `rgba(220, 240, 255, ${flash})`; ctx.lineWidth = 2.2; ctx.shadowColor = "#bfe6ff"; ctx.shadowBlur = 14;
      ctx.beginPath(); let lx = 90 + (Math.floor(t * 1.07 + 1.3) % 5) * 95, ly = 0;
      ctx.moveTo(lx, ly);
      for (let i = 0; i < 6; i += 1) { lx += (Math.sin(i * 3.1 + Math.floor(t * 1.07)) * 26); ly += 26; ctx.lineTo(lx, ly); }
      ctx.stroke(); ctx.restore();
    }
    /* rain */
    ctx.save(); ctx.strokeStyle = `rgba(160, 210, 255, 0.22)`; ctx.lineWidth = 1.2;
    for (const d of bg.drops) {
      const y = (d.y + t * d.sp) % (H + 30) - 15;
      const x = (d.x - t * d.sp * 0.22 + W * 4) % (W + 30) - 15;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - d.len * 0.35, y + d.len); ctx.stroke();
    }
    ctx.restore();
    /* roof floor */
    const roofY = H * 0.8;
    ctx.fillStyle = "#0a141e"; ctx.fillRect(0, roofY, W, H - roofY);
    ctx.fillStyle = "rgba(77, 247, 255, 0.55)"; ctx.fillRect(0, roofY, W, 2);
    ctx.fillStyle = "rgba(0,0,0,0.35)";
    for (let i = 0; i < 12; i += 1) ctx.fillRect((i * 61 + 20) % W, roofY + 8 + (i % 3) * 9, 34, 2);
    /* LED pool around the hero */
    const hx = s.scene === "twin" ? W * 0.36 : W * 0.44, hy = roofY + 2;
    drawPool(ctx, hx, hy, 120 + Math.sin(t * 2) * 5, hue);
    /* scene-specific foreground */
    let heroMode = "idle", heroFacing = 1;
    if (s.scene === "suit") {
      /* hologram grid + suit wiring */
      ctx.save(); ctx.strokeStyle = hexA(hc, 0.2); ctx.lineWidth = 1;
      for (let i = 0; i < 9; i += 1) { const x = 40 + ((i * 70 + t * 16) % (W - 80)); ctx.beginPath(); ctx.moveTo(x, roofY); ctx.lineTo(x + Math.sin(t + i) * 12, roofY - 150 - (i % 3) * 26); ctx.stroke(); }
      ctx.restore();
      const pts = drawHero(ctx, hx, hy, 1.7, t, "idle", null, 1);
      /* suit boot lights travel along the body */
      ctx.save(); ctx.globalCompositeOperation = "lighter";
      const chain = [pts.legL2, pts.legL1, pts.hip, pts.chest, pts.neck, pts.head];
      for (let i = 0; i < 5; i += 1) {
        const k = ((t * 0.9 + i * 0.2) % 1) * (chain.length - 1);
        const i0 = Math.floor(k), f = k - i0;
        const a = chain[Math.min(chain.length - 1, i0)], b = chain[Math.min(chain.length - 1, i0 + 1)];
        const x = a.x + (b.x - a.x) * f, y = a.y + (b.y - a.y) * f;
        ctx.fillStyle = "#eaffff"; ctx.shadowColor = hc; ctx.shadowBlur = 14;
        ctx.beginPath(); ctx.arc(hx + x * 1.7, hy + y * 1.7, 3.2, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    } else if (s.scene === "scarf") {
      heroMode = "run";
      /* wind streaks */
      ctx.save(); ctx.strokeStyle = hexA(hc, 0.35); ctx.lineWidth = 2;
      for (let i = 0; i < 7; i += 1) {
        const k = ((t * 0.7 + i * 0.14) % 1);
        const x = W - k * (W + 120), y = 60 + i * 34 + Math.sin(t * 3 + i) * 8;
        ctx.globalAlpha = 0.5 * (1 - k);
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 70, y); ctx.stroke();
      }
      ctx.restore();
      /* heat embers */
      for (let i = 0; i < 8; i += 1) {
        const k = ((t * 0.6 + i * 0.125) % 1);
        ctx.fillStyle = `rgba(255, 90, 110, ${0.7 * (1 - k)})`;
        ctx.beginPath(); ctx.arc(hx - 70 - k * 130 + Math.sin(t * 5 + i) * 12, hy - 60 - k * 70, 2.6, 0, Math.PI * 2); ctx.fill();
      }
      drawHero(ctx, hx, hy, 1.7, t, "run", null, 1);
    } else if (s.scene === "flip") {
      heroMode = "flip";
      /* motion arc trail */
      ctx.save(); ctx.strokeStyle = hexA(hc, 0.35); ctx.lineWidth = 2; ctx.setLineDash([6, 8]);
      ctx.beginPath(); ctx.ellipse(hx + 70, roofY - 46, 150, 40, 0, Math.PI, Math.PI * 2); ctx.stroke(); ctx.restore();
      drawHero(ctx, hx, roofY - 20 - Math.sin(((t * 0.62) % 1) * Math.PI) * 50, 1.7, t, "flip", null, 1);
      /* gravity rings */
      for (let i = 0; i < 3; i += 1) {
        const k = ((t * 0.8 + i / 3) % 1);
        ctx.strokeStyle = hexA(hc, 0.5 * (1 - k)); ctx.lineWidth = 2;
        ctx.beginPath(); ctx.ellipse(hx + 70, roofY - 6, 30 + k * 120, 8 + k * 28, 0, 0, Math.PI * 2); ctx.stroke();
      }
    } else if (s.scene === "gun") {
      drawHero(ctx, hx - 60, hy, 1.6, t, "idle", null, 1);
      drawGunHolo(ctx, hx + 110, roofY - 120 + Math.sin(t * 1.6) * 8, t, hue);
    } else if (s.scene === "head") {
      drawHero(ctx, hx - 80, hy, 1.6, t, "idle", null, 1);
      drawTarget(ctx, hx + 120, roofY - 130, t, hue);
    } else if (s.scene === "drop") {
      drawHero(ctx, hx - 80, hy, 1.6, t, "idle", null, 1);
      drawDroppingGun(ctx, hx + 110, roofY, t, hue);
    } else if (s.scene === "push") {
      const k = (t * 0.55) % 1;
      drawHero(ctx, hx - 70, hy, 1.7, t, "punch", null, 1);
      /* flying ragdoll */
      const rx = hx + 10 + k * 230, ry = roofY - 80 - Math.sin(k * Math.PI) * 90;
      drawRagdoll(ctx, rx, ry, k * 9, hue, k);
      for (let i = 0; i < 2; i += 1) {
        const kk = (t * 1.4 + i * 0.5) % 1;
        ctx.strokeStyle = hexA(hc, 0.5 * (1 - kk)); ctx.lineWidth = 3 - kk * 2;
        ctx.beginPath(); ctx.arc(hx + 6, roofY - 88, 10 + kk * 70, -0.9, 0.9); ctx.stroke();
      }
    } else if (s.scene === "twin") {
      drawHero(ctx, W * 0.36, roofY + 2, 1.7, t, "idle", null, 1);
      drawHero(ctx, W * 0.64, roofY + 2, 1.7, t + 0.6, "idle", { suit: "#ff2d55", trim: "#ffc0cb", scarf: "#4df7ff", eye: "#ffe1e6" }, -1);
      /* energy crackle between them */
      ctx.save(); ctx.globalCompositeOperation = "lighter"; ctx.strokeStyle = hexA(hc, 0.6); ctx.lineWidth = 1.8;
      ctx.beginPath(); let px = W * 0.44, py = roofY - 66;
      ctx.moveTo(px, py);
      for (let i = 0; i < 5; i += 1) { px += (W * 0.12) / 5 + (Math.random() - 0.5) * 10; py = roofY - 66 + (Math.random() - 0.5) * 30; ctx.lineTo(px, roofY - 66 + (Math.random() - 0.5) * 30); }
      ctx.stroke(); ctx.restore();
    } else if (s.scene === "beacon") {
      drawHero(ctx, hx, hy, 1.7, t, "idle", null, 1);
      /* extraction beam */
      const bx = hx + 90;
      ctx.save(); ctx.globalCompositeOperation = "lighter";
      const bg2 = ctx.createLinearGradient(0, roofY, 0, 0);
      bg2.addColorStop(0, hexA(hc, 0.55)); bg2.addColorStop(1, hexA(hc, 0));
      ctx.fillStyle = bg2;
      const bw = 26 + Math.sin(t * 6) * 4;
      ctx.beginPath(); ctx.moveTo(bx - bw, roofY); ctx.lineTo(bx - bw * 0.4, 0); ctx.lineTo(bx + bw * 0.4, 0); ctx.lineTo(bx + bw, roofY); ctx.closePath(); ctx.fill();
      for (let i = 0; i < 4; i += 1) {
        const k = ((t * 0.55 + i / 4) % 1);
        ctx.strokeStyle = hexA(hc, 0.7 * (1 - k)); ctx.lineWidth = 2.4;
        ctx.beginPath(); ctx.ellipse(bx, roofY - k * (roofY - 10), 30 + k * 30, 8 + k * 8, 0, 0, Math.PI * 2); ctx.stroke();
      }
      ctx.restore();
    } else if (s.scene === "eye") {
      drawHero(ctx, hx, hy, 1.7, t, "run", null, 1);
      drawScanBeam(ctx, W, H, t, hue);
    }
    /* foreground haze */
    const haze = ctx.createLinearGradient(0, H - 70, 0, H);
    haze.addColorStop(0, "rgba(2, 6, 12, 0)"); haze.addColorStop(1, "rgba(2, 6, 12, 0.7)");
    ctx.fillStyle = haze; ctx.fillRect(0, H - 70, W, 70);
    /* corner frame */
    ctx.strokeStyle = hexA(hc, 0.5); ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(10, 34); ctx.lineTo(10, 12); ctx.lineTo(34, 12); ctx.moveTo(W - 34, 12); ctx.lineTo(W - 10, 12); ctx.lineTo(W - 10, 34);
    ctx.moveTo(W - 10, H - 14); ctx.lineTo(W - 10, H - 4); ctx.lineTo(W - 34, H - 4); ctx.moveTo(34, H - 4); ctx.lineTo(10, H - 4); ctx.lineTo(10, H - 14);
    ctx.stroke();
  }

  function drawPool(ctx, x, y, r, hue) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(${hue[0]}, ${hue[1]}, ${hue[2]}, 0.22)`);
    g.addColorStop(1, `rgba(${hue[0]}, ${hue[1]}, ${hue[2]}, 0)`);
    ctx.save(); ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(x, y, r, r * 0.26, 0, 0, Math.PI * 2); ctx.fill(); ctx.restore();
    /* hero shadow */
    ctx.fillStyle = "rgba(0, 0, 0, 0.45)"; ctx.beginPath(); ctx.ellipse(x, y + 2, 26, 6, 0, 0, Math.PI * 2); ctx.fill();
  }

  function drawGunHolo(ctx, x, y, t, hue) {
    const hc = `rgb(${hue[0]},${hue[1]},${hue[2]})`;
    ctx.save(); ctx.translate(x, y);
    /* rotating platform rings */
    for (let r = 0; r < 3; r += 1) {
      ctx.strokeStyle = hexA(hc, 0.5 - r * 0.12); ctx.lineWidth = 2 - r * 0.4;
      ctx.beginPath(); ctx.ellipse(0, 70, 60 + r * 16, 16 + r * 4, t * (0.4 + r * 0.2), 0, Math.PI * 2); ctx.stroke();
    }
    /* scanning cone */
    ctx.fillStyle = hexA(hc, 0.12);
    ctx.beginPath(); ctx.moveTo(0, 70); ctx.lineTo(-70, -80); ctx.lineTo(70, -80); ctx.closePath(); ctx.fill();
    ctx.translate(0, Math.sin(t * 1.8) * 6);
    ctx.rotate(Math.sin(t * 1.1) * 0.1);
    /* rifle hologram */
    ctx.shadowColor = hc; ctx.shadowBlur = 16;
    ctx.fillStyle = hexA(hc, 0.85);
    ctx.fillRect(-78, -8, 130, 16);
    ctx.fillRect(52, -4, 42, 8);
    ctx.fillRect(-30, 8, 20, 30);
    ctx.fillRect(-60, 8, 16, 20);
    ctx.fillStyle = hexA("#ffffff", 0.8);
    ctx.fillRect(-36, -3, 70, 3);
    ctx.fillRect(-20, 30, 10, 14);
    ctx.shadowBlur = 0;
    ctx.strokeStyle = hexA(hc, 0.6); ctx.lineWidth = 1;
    ctx.strokeRect(-84, -14, 186, 28);
    /* rolling scanline over the hologram */
    const sy = -50 + ((t * 0.9) % 1) * 100;
    ctx.fillStyle = hexA("#ffffff", 0.35); ctx.fillRect(-90, sy, 200, 2);
    ctx.restore();
  }

  function drawTarget(ctx, x, y, t, hue) {
    const hc = `rgb(${hue[0]},${hue[1]},${hue[2]})`;
    const lock = (Math.sin(t * 1.2) * 0.5 + 0.5);
    const rad = 86 - lock * 34;
    ctx.save(); ctx.translate(x, y);
    /* enemy silhouette */
    strokeHero(ctx, { hip: { x: 0, y: 26 }, chest: { x: 0, y: 4 }, neck: { x: 0, y: -4 }, armL1: { x: -14, y: 8 }, armL2: { x: -22, y: 22 }, armR1: { x: 14, y: 8 }, armR2: { x: 24, y: 4 }, legL1: { x: -8, y: 48 }, legL2: { x: -10, y: 74 }, legR1: { x: 8, y: 48 }, legR2: { x: 10, y: 74 } }, "#3b1a26", 9, 0);
    strokeHero(ctx, { hip: { x: 0, y: 26 }, chest: { x: 0, y: 4 }, neck: { x: 0, y: -4 }, armL1: { x: -14, y: 8 }, armL2: { x: -22, y: 22 }, armR1: { x: 14, y: 8 }, armR2: { x: 24, y: 4 }, legL1: { x: -8, y: 48 }, legL2: { x: -10, y: 74 }, legR1: { x: 8, y: 48 }, legR2: { x: 10, y: 74 } }, "#ff5d7a", 4, 8);
    /* head */
    ctx.fillStyle = "#1c0d14"; ctx.strokeStyle = "#ff8fa5"; ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.arc(0, -24, 13, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    /* weak spot glow */
    ctx.fillStyle = `rgba(255, 220, 90, ${0.45 + 0.45 * Math.sin(t * 5)})`; ctx.shadowColor = "#ffe15a"; ctx.shadowBlur = 16;
    ctx.beginPath(); ctx.arc(0, -24, 5 + lock * 2, 0, Math.PI * 2); ctx.fill(); ctx.shadowBlur = 0;
    /* reticle */
    ctx.strokeStyle = hc; ctx.lineWidth = 2.6; ctx.shadowColor = hc; ctx.shadowBlur = 10;
    ctx.beginPath(); ctx.arc(0, -24, rad * 0.62, 0, Math.PI * 2); ctx.stroke();
    for (let i = 0; i < 4; i += 1) {
      const a = i * Math.PI / 2 + t * (lock > 0.85 ? 3 : 0.6);
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * (rad * 0.62 + 4), -24 + Math.sin(a) * (rad * 0.62 + 4));
      ctx.lineTo(Math.cos(a) * (rad * 0.62 + 20), -24 + Math.sin(a) * (rad * 0.62 + 20));
      ctx.stroke();
    }
    ctx.shadowBlur = 0;
    ctx.fillStyle = hc; ctx.font = "700 12px 'Segoe UI', system-ui, sans-serif"; ctx.textAlign = "center";
    ctx.fillText(lock > 0.8 ? "WEAK SPOT LOCKED x3" : "SCANNING...", 0, 86);
    /* burst lines when locked */
    if (lock > 0.86) {
      ctx.strokeStyle = "rgba(255, 225, 90, 0.8)"; ctx.lineWidth = 2;
      for (let i = 0; i < 8; i += 1) {
        const a = (i / 8) * Math.PI * 2 + t;
        ctx.beginPath(); ctx.moveTo(Math.cos(a) * 20, -24 + Math.sin(a) * 20); ctx.lineTo(Math.cos(a) * 34, -24 + Math.sin(a) * 34); ctx.stroke();
      }
    }
    ctx.restore();
  }

  function drawDroppingGun(ctx, x, floorY, t, hue) {
    const hc = `rgb(${hue[0]},${hue[1]},${hue[2]})`;
    const k = (t * 0.5) % 1;
    /* drop, land at 0.45, bounce and rest */
    let y, rot;
    if (k < 0.45) { const u = k / 0.45; y = floorY - 250 + u * u * 250; rot = u * 5.2; }
    else if (k < 0.7) { const u = (k - 0.45) / 0.25; y = floorY - Math.sin(u * Math.PI) * 44; rot = 5.2 + u * Math.PI * 2; }
    else { y = floorY; rot = 0; }
    ctx.save(); ctx.translate(x, y - 30);
    ctx.rotate(rot);
    ctx.shadowColor = hc; ctx.shadowBlur = 18; ctx.fillStyle = hexA(hc, 0.9);
    ctx.fillRect(-42, -7, 72, 13); ctx.fillRect(26, -3, 26, 6); ctx.fillRect(-16, 6, 14, 20);
    ctx.restore();
    if (k >= 0.7) {
      const pulse = 0.5 + 0.5 * Math.sin(t * 5);
      ctx.strokeStyle = hexA(hc, 0.3 + 0.4 * pulse); ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.ellipse(x, floorY + 2, 52 + pulse * 10, 12 + pulse * 3, 0, 0, Math.PI * 2); ctx.stroke();
      /* E prompt keycap */
      ctx.save(); ctx.translate(x, floorY - 108 + Math.sin(t * 3) * 4);
      ctx.fillStyle = "rgba(6, 16, 26, 0.9)"; ctx.strokeStyle = hc; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.roundRect ? ctx.roundRect(-26, -18, 52, 36, 8) : ctx.rect(-26, -18, 52, 36); ctx.fill(); ctx.stroke();
      ctx.fillStyle = "#eaffff"; ctx.font = "800 20px 'Segoe UI', system-ui, sans-serif"; ctx.textAlign = "center";
      ctx.fillText("E", 0, 7); ctx.restore();
    }
  }

  function drawRagdoll(ctx, x, y, rot, hue, k) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
    const pts = { hip: { x: -10, y: -6 }, chest: { x: -6, y: 8 }, neck: { x: -6, y: 14 }, head: { x: -4, y: 26 }, armL1: { x: -20, y: 22 }, armL2: { x: -34, y: 28 + Math.sin(k * 20) * 8 }, armR1: { x: 6, y: 18 }, armR2: { x: 20, y: 6 } , legL1: { x: -8, y: -22 }, legL2: { x: 0, y: -36 + Math.cos(k * 18) * 8 }, legR1: { x: -22, y: -18 }, legR2: { x: -38, y: -8 } };
    strokeHero(ctx, pts, "#1b0d12", 9, 0);
    strokeHero(ctx, pts, "#ff5d7a", 4, 10);
    ctx.fillStyle = "#120810"; ctx.strokeStyle = "#ff8fa5"; ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.arc(pts.head.x, pts.head.y, 9, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.restore();
  }

  function drawEye(ctx, W, H, t, hue) {
    const cx = W * 0.5, cy = 56;
    ctx.save(); ctx.translate(cx, cy);
    /* hull */
    ctx.fillStyle = "#101a26"; ctx.strokeStyle = hexA(`rgb(${hue[0]},${hue[1]},${hue[2]})`, 0.7); ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(0, 0, 92, 30, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = "#1a2836";
    ctx.fillRect(-120, -6, 30, 12); ctx.fillRect(90, -6, 30, 12);
    /* scanning eye */
    const look = Math.sin(t * 0.8) * 46;
    ctx.fillStyle = "#06121e"; ctx.beginPath(); ctx.arc(0, 4, 17, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = `rgb(${hue[0]},${hue[1]},${hue[2]})`; ctx.shadowColor = `rgb(${hue[0]},${hue[1]},${hue[2]})`; ctx.shadowBlur = 18;
    ctx.beginPath(); ctx.arc(look * 0.4, 4, 8 + Math.sin(t * 4) * 1.5, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
  function drawScanBeam(ctx, W, H, t, hue) {
    const a = Math.sin(t * 0.8) * 0.45;
    ctx.save(); ctx.globalCompositeOperation = "lighter";
    const ox = W * 0.5, oy = 62, len = H * 0.95;
    const spread = 0.11;
    const g = ctx.createLinearGradient(ox, oy, ox + Math.sin(a) * len, oy + Math.cos(a) * len);
    g.addColorStop(0, `rgba(${hue[0]}, ${hue[1]}, ${hue[2]}, 0.32)`); g.addColorStop(1, `rgba(${hue[0]}, ${hue[1]}, ${hue[2]}, 0)`);
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.moveTo(ox, oy);
    ctx.lineTo(ox + Math.sin(a - spread) * len, oy + Math.cos(a - spread) * len);
    ctx.lineTo(ox + Math.sin(a + spread) * len, oy + Math.cos(a + spread) * len);
    ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  function drawLoopFrame(t) {
    const cv = $("storyCanvas");
    if (!cv) return;
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    const s = SESSIONS[ui.selected] || SESSIONS[0];
    drawScene(ctx, cv.width, cv.height, t, s);
  }
  function startLoop() {
    if (ui.raf) return;
    ui.lastT = 0;
    const step = (ts) => {
      ui.raf = 0;
      if (!ui.open) return;
      ui.lastT = ts / 1000;
      drawLoopFrame(ui.lastT);
      ui.raf = window.requestAnimationFrame(step);
    };
    ui.raf = window.requestAnimationFrame(step);
  }

  NS.story = {
    version: "1.0.0",
    sessions: () => SESSIONS.slice(),
    session: (i) => SESSIONS[i] || null,
    open, close, startSession, completeSession, onSessionClear,
    celebrateUnlock, onClearContinue, hideClear, isClearOpen,
    suppressUnlock,
    isOpen: () => ui.open,
    select(i) { if (SESSIONS[i]) { ui.selected = i; render(); } },
    drawSceneForTest(t) { const cv = $("storyCanvas"); if (cv && cv.getContext) drawLoopFrame(t || 0); }
  };
})();
