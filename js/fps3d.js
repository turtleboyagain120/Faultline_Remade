/* ==========================================================================
   FAULTLINE: REMADE 1.0.0 - fps3d.js
   SKYWAY PARKOUR: a third-person 3D parkour + platformer course built on
   the shared WebGL renderer. Five rooftop stages (stages 4 STORM GALLERY
   and 5 ZERO-G KEEP unlock after STORY MODE is beaten in the 2D build)
   with 3D-only moves: double jump, air dash, slide under bars, wall-run,
   wall-kick, ledge mantle, boost pads, moving platforms and crumbling
   floors. Checkpoints, shards, flow meter, medals, records. Driven by
   game3d's loop.
   Exposed as window.FAULTLINE.fps3d (startParkour; startFps is an alias).
   ========================================================================== */
"use strict";

(function () {
  const NS = (window.FAULTLINE = window.FAULTLINE || {});
  const clamp = NS.engine.clamp;
  const lerp = NS.engine.lerp;
  const C = () => NS.game3d.core;
  const TAU = Math.PI * 2;
  const DEG = Math.PI / 180;

  /* ------------------------------------------------------------------ *
   * Tuning (units: 1 unit ~ 1 cm; feet position [x, y, z], y = floor)
   * ------------------------------------------------------------------ */
  const HW = 9;                 /* player half width (AABB) */
  const H_STAND = 62;           /* player height standing */
  const PARKOUR_HERO_H = 60;    /* pre-made hero model height in scene units */
  const H_CROUCH = 34;          /* player height sliding / crouched */
  const GRAVITY = 1750;
  const RUN_SPEED = 330;
  const SPRINT_SPEED = 408;     /* flow meter full */
  const ACCEL = 3000;
  const FRICTION = 2600;
  const AIR_ACCEL = 1250;
  const AIR_STEER = 280;
  const JUMP_V = 650;
  const DOUBLE_V = 590;
  const MAX_FALL = 1400;
  const DASH_SPEED = 640;
  const DASH_TIME = 0.20;
  const DASH_CD_GROUND = 0.50;
  const DASH_CD_AIR = 0.28;
  const SLIDE_TIME = 0.62;
  const SLIDE_SPEED = 500;
  const SLIDE_END = 250;
  const WALLRUN_MAX = 1.35;
  const WALLRUN_SPEED = 430;
  const WALLRUN_GRAV = 170;
  const WALLRUN_SINK = 165;
  const WALL_KICK_X = 350;
  const WALL_KICK_T = 250;
  const COYOTE = 0.11;
  const JUMP_BUF = 0.12;
  const MANTLE_TIME = 0.32;
  const LAND_TIME = 0.24;
  const SPIN_TIME = 0.46;
  const CRUMBLE_SHAKE = 0.55;
  const CRUMBLE_RESPAWN = 2.5;
  const BOOST_UP = 820;
  const BOOST_FWD = 340;
  const SHARD_H = 28;           /* shard pickup half sizes */
  const SHARD_V = 50;
  const CAM_DIST = 152;
  const MEDAL_RANK = { BRONZE: 1, SILVER: 2, GOLD: 3 };

  function fmtTime(t) {
    const v = Math.max(0, t || 0);
    const m = Math.floor(v / 60);
    const s = v - m * 60;
    return m + ":" + (s < 10 ? "0" : "") + s.toFixed(2);
  }
  function medalFor(time, par) {
    if (time <= par) return "GOLD";
    if (time <= par * 1.35) return "SILVER";
    return "BRONZE";
  }
  /* Flat platform helper. x/z = center, y = TOP surface, w/d = size (X/Z),
     h = slab thickness. The top surface sits at y. */
  function P(x, y, z, w, d, o) {
    return Object.assign({ x: x, y: y, z: z, w: w, d: d, h: 14, type: "static" }, o || {});
  }
  function M(x, y, z, w, d, m) {
    return P(x, y, z, w, d, { type: "move", h: 12, move: m });
  }

  /* ------------------------------------------------------------------ *
   * Stage data. The course runs along -Z. Yaw 0 faces -Z.
   *   1 ROOFTOP RUN  - jump, double jump, slide, boost, crumble
   *   2 CRANE YARD   - moving platforms, wall-run, wall-kick shaft
   *   3 NEON SPIRE   - boost, long wall-run, triple crumble, sky climb
   *   4 STORM GALLERY - bonus: unlocks after STORY MODE is beaten (2D build)
   *   5 ZERO-G KEEP   - bonus: unlocks after STORY MODE is beaten (2D build)
   * ------------------------------------------------------------------ */
  const STAGES = [
    {
      id: "rooftop", name: "ROOFTOP RUN", par: 42, seed: 101, killY: -110,
      start: { x: 0, y: 0, z: 0, yaw: 0 },
      platforms: [
        P(0, 0, 0, 150, 120),
        P(0, 10, -150, 96, 76),
        P(20, 20, -265, 74, 60),
        M(20, 28, -375, 72, 60, { ax: 46, az: 0, speed: 1.4, phase: 0 }),
        P(20, 36, -490, 110, 70),
        P(20, 42, -590, 70, 46, { type: "boost", push: [0, -1] }),
        P(20, 128, -880, 100, 110),
        P(20, 118, -1035, 74, 76),
        P(20, 170, -1035, 74, 14, { type: "bar", h: 12 }),
        P(20, 112, -1135, 56, 46, { type: "crumble", h: 12 }),
        P(-8, 106, -1225, 54, 44, { type: "crumble", h: 12 }),
        P(0, 100, -1340, 100, 84)
      ],
      shards: [
        { x: 0, y: 66, z: -86 }, { x: 20, y: 255, z: -765 }, { x: 20, y: 140, z: -1035 },
        { x: -8, y: 136, z: -1180 }, { x: 0, y: 124, z: -1286 }
      ],
      checkpoints: [{ x: 20, y: 36, z: -505 }, { x: 20, y: 128, z: -895 }, { x: 20, y: 118, z: -1012 }],
      finish: { x: 0, y: 100, z: -1350, w: 64, h: 78 },
      hints: [
        { x: 20, z: -548, r: 64, text: "BOOST PAD - STEP ON IT TO LAUNCH FORWARD" },
        { x: 20, z: -972, r: 56, text: "HOLD CTRL OR X: SLIDE UNDER THE BAR" },
        { x: 20, z: -1100, r: 72, text: "CRUMBLING FLOOR - KEEP MOVING" },
        { x: 0, z: -1264, r: 92, text: "FINISH GATE AHEAD" }
      ]
    },
    {
      id: "crane", name: "CRANE YARD", par: 52, seed: 202, killY: -140,
      start: { x: 0, y: 0, z: 0, yaw: 0 },
      platforms: [
        P(0, 0, 0, 140, 110),
        P(0, 0, -140, 100, 60),
        M(0, 4, -330, 80, 56, { az: 52, speed: 1.1, phase: 0 }),
        P(0, 20, -520, 96, 74),
        P(58, 140, -650, 12, 200, { type: "wallrun", h: 160 }),
        P(0, 34, -985, 100, 104),
        P(-52, 300, -1095, 12, 180, { type: "wallrun", h: 280 }),
        P(52, 300, -1095, 12, 180, { type: "wallrun", h: 280 }),
        P(-80, 262, -1345, 300, 170),
        M(0, 252, -1520, 74, 52, { ax: 54, az: 0, speed: 1.3, phase: 0 }),
        P(0, 236, -1665, 96, 80)
      ],
      shards: [
        { x: 0, y: 70, z: -330 }, { x: 46, y: 152, z: -680 }, { x: 0, y: 302, z: -1360 },
        { x: 0, y: 300, z: -1458 }, { x: 0, y: 300, z: -1586 }
      ],
      checkpoints: [{ x: 0, y: 20, z: -535 }, { x: 0, y: 34, z: -1012 }, { x: 0, y: 262, z: -1350 }],
      finish: { x: 0, y: 236, z: -1675, w: 64, h: 78 },
      hints: [
        { x: 0, y: -110, r: 60, text: "MOVING PLATFORM - WAIT FOR IT, THEN JUMP" },
        { x: 44, z: -560, r: 70, text: "LIT WALL: JUMP INTO IT TO WALL-RUN - SPACE TO WALL-JUMP" },
        { x: 0, z: -1040, r: 84, text: "WALL-KICK UP THE SHAFT: SPACE BOUNCES BETWEEN THE LIT WALLS" },
        { x: 0, z: -1560, r: 100, text: "FINISH GATE AHEAD" }
      ]
    },
    {
      id: "spire", name: "NEON SPIRE", par: 60, seed: 303, killY: -120,
      start: { x: 0, y: 0, z: 0, yaw: 0 },
      platforms: [
        P(0, 0, 0, 120, 100),
        P(0, 58, -120, 64, 54),
        P(34, 118, -215, 58, 48),
        P(-10, 180, -300, 56, 46),
        P(-10, 190, -395, 60, 44, { type: "boost", push: [0, -1] }),
        P(-10, 300, -640, 92, 96),
        P(-60, 380, -810, 12, 210, { type: "wallrun", h: 130 }),
        P(2, 290, -1102, 64, 62, { type: "crumble", h: 12 }),
        P(22, 278, -1175, 52, 42, { type: "crumble", h: 12 }),
        P(-6, 266, -1258, 52, 42, { type: "crumble", h: 12 }),
        P(0, 256, -1362, 90, 70),
        P(40, 330, -1452, 60, 54),
        P(-20, 406, -1560, 54, 50),
        P(0, 480, -1650, 100, 90)
      ],
      shards: [
        { x: 0, y: 92, z: -74 }, { x: -10, y: 400, z: -555 }, { x: -56, y: 372, z: -810 },
        { x: 2, y: 318, z: -1102 }, { x: 0, y: 522, z: -1660 }
      ],
      checkpoints: [{ x: -10, y: 180, z: -310 }, { x: -10, y: 300, z: -655 }, { x: 0, y: 256, z: -1372 }],
      finish: { x: 0, y: 480, z: -1660, w: 64, h: 78 },
      hints: [
        { x: -10, z: -366, r: 54, text: "BOOST PAD - STEP ON IT TO LAUNCH" },
        { x: -48, z: -730, r: 74, text: "LIT WALL: JUMP INTO IT TO WALL-RUN - SPACE TO WALL-JUMP" },
        { x: 0, z: -1045, r: 62, text: "CRUMBLING FLOOR - KEEP MOVING" },
        { x: 0, z: -1592, r: 80, text: "FINISH GATE AHEAD" }
      ]
    },
    {
      /* BONUS STAGE 4 - unlocks after STORY MODE is beaten (2D build profile). */
      id: "gallery", name: "STORM GALLERY", par: 50, seed: 404, killY: -140, requiresStory: true,
      start: { x: 0, y: 0, z: 0, yaw: 0 },
      platforms: [
        P(0, 0, 0, 140, 110),
        P(0, 0, -140, 100, 60),
        M(0, 4, -330, 80, 56, { az: 50, speed: 1.2, phase: 0.15 }),
        P(0, 20, -520, 96, 74),
        P(58, 140, -650, 12, 200, { type: "wallrun", h: 160 }),
        P(0, 34, -985, 100, 104),
        P(-52, 300, -1095, 12, 180, { type: "wallrun", h: 280 }),
        P(52, 300, -1095, 12, 180, { type: "wallrun", h: 280 }),
        P(-80, 262, -1345, 300, 170),
        M(0, 252, -1520, 74, 52, { ax: 46, speed: 1.35, phase: 0 }),
        P(0, 236, -1665, 96, 80)
      ],
      shards: [
        { x: 0, y: 70, z: -330 }, { x: 46, y: 152, z: -680 }, { x: 0, y: 302, z: -1360 },
        { x: 0, y: 300, z: -1458 }, { x: 0, y: 300, z: -1586 }
      ],
      checkpoints: [{ x: 0, y: 20, z: -535 }, { x: 0, y: 34, z: -1012 }, { x: 0, y: 262, z: -1350 }],
      finish: { x: 0, y: 236, z: -1675, w: 64, h: 78 },
      hints: [
        { x: 0, y: -110, r: 60, text: "STORM GALLERY - MOVING PLATFORM: WAIT FOR IT, THEN JUMP" },
        { x: 44, z: -560, r: 70, text: "LIT WALL: JUMP INTO IT TO WALL-RUN - SPACE TO WALL-JUMP" },
        { x: 0, z: -1040, r: 84, text: "WALL-KICK UP THE SHAFT: SPACE BOUNCES BETWEEN THE LIT WALLS" },
        { x: 0, z: -1560, r: 100, text: "FINISH GATE AHEAD" }
      ]
    },
    {
      /* BONUS STAGE 5 - unlocks after STORY MODE is beaten (2D build profile). */
      id: "keep", name: "ZERO-G KEEP", par: 66, seed: 505, killY: -120, requiresStory: true,
      start: { x: 0, y: 0, z: 0, yaw: 0 },
      platforms: [
        P(0, 0, 0, 120, 100),
        P(0, 58, -120, 64, 54),
        P(34, 118, -215, 58, 48),
        P(-10, 180, -300, 56, 46),
        P(-10, 190, -395, 60, 44, { type: "boost", push: [0, -1] }),
        P(-10, 300, -640, 92, 96),
        P(-60, 380, -810, 12, 210, { type: "wallrun", h: 130 }),
        P(2, 290, -1102, 64, 62, { type: "crumble", h: 12 }),
        P(22, 278, -1175, 52, 42, { type: "crumble", h: 12 }),
        P(-6, 266, -1258, 52, 42, { type: "crumble", h: 12 }),
        P(0, 256, -1362, 90, 70),
        P(40, 330, -1452, 60, 54),
        P(-20, 406, -1560, 54, 50),
        P(0, 480, -1650, 100, 90)
      ],
      shards: [
        { x: 0, y: 92, z: -74 }, { x: -10, y: 400, z: -555 }, { x: -56, y: 374, z: -804 },
        { x: 2, y: 322, z: -1098 }, { x: 0, y: 524, z: -1652 }
      ],
      checkpoints: [{ x: -10, y: 180, z: -310 }, { x: -10, y: 300, z: -655 }, { x: 0, y: 256, z: -1372 }],
      finish: { x: 0, y: 480, z: -1660, w: 64, h: 78 },
      hints: [
        { x: -10, z: -366, r: 54, text: "ZERO-G KEEP - BOOST PAD: STEP ON IT TO LAUNCH" },
        { x: -48, z: -730, r: 74, text: "LIT WALL: JUMP INTO IT TO WALL-RUN - SPACE TO WALL-JUMP" },
        { x: 0, z: -1045, r: 62, text: "CRUMBLING FLOOR - KEEP MOVING" },
        { x: 0, z: -1592, r: 80, text: "FINISH GATE AHEAD" }
      ]
    },
  ];

  /* Bonus stages (requiresStory) unlock when STORY MODE is beaten in the 2D
     build. Both builds share one browser profile (localStorage / IndexedDB /
     launcher saves/profile.db), so the 2D story progress is read here. */
  function storyDone() {
    const p = NS.profile && NS.profile.state ? NS.profile.state() : null;
    return !!(p && p.story && p.story.complete);
  }
  function stageUnlocked(def) { return !!def && (!def.requiresStory || storyDone()); }
  function lastUnlockedIndex() {
    let last = 0;
    for (let i = 0; i < STAGES.length; i += 1) if (stageUnlocked(STAGES[i])) last = i;
    return last;
  }

  /* ------------------------------------------------------------------ *
   * Small vector helpers (plain arrays, no allocations in hot loops)
   * ------------------------------------------------------------------ */
  function crossv(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
  function lenv(a) { return Math.hypot(a[0], a[1], a[2]); }
  function normv(a) { const l = lenv(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }
  function lerpAngle(a, b, t) {
    let d = ((b - a + Math.PI) % TAU + TAU) % TAU - Math.PI;
    return a + d * t;
  }
  function hash1(n) { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); }

  /* ------------------------------------------------------------------ *
   * State
   * ------------------------------------------------------------------ */
  const state = {
    running: false, phase: "idle", locked: false,
    stageIndex: 0, stageTime: 0, penalty: 0, time: 0,
    score: 0, displayScore: 0, shards: 0, stageShards: 0, falls: 0,
    totalBase: 0, stageBase: null, next: null, cleared: null,
    flow: 0, peakAwarded: false,
    pos: [0, 0, 0], vel: [0, 0, 0], yaw: 0, pitch: -11, faceYaw: 0,
    onGround: true, ground: null, coyote: 0, jumpBuf: 0, jumps: 0, jumpCut: false,
    sliding: 0, slideCd: 0, slideDir: [0, 0, -1], crouch: 0, crouchLock: false, lowProfile: false,
    dashT: 0, dashCd: 0, dashDir: [0, 0, -1], airDashUsed: false,
    wall: null, wallInfo: null, wallT: 0, wallCd: 0, wallDir: 1, wallN: null,
    mantleT: 0, mantleFrom: null, mantleTo: null, mantleSolid: null,
    landT: 0, spinT: 0, spinYaw: 0, airT: 0,
    gait: 0, stepSide: 0, sparksT: 0,
    camShake: 0, camRoll: 0, fov: 78, camInit: false,
    camPos: [0, 80, 150], camAim: [0, 40, 0],
    checkpoint: { x: 0, y: 0, z: 0, yaw: 0 }, checkpointIdx: -1,
    particles: [], trail: [],
    hint: "", hintT: 0, boostCd: 0, hudAcc: 0, lastKey: ""
  };
  let level = null;
  let skyCache = {};

  function hudEl(id) { return document.getElementById(id); }
  function setText(id, txt) { const n = hudEl(id); if (n && n.textContent !== txt) n.textContent = txt; }
  function showEl(id, on) { const n = hudEl(id); if (n) n.classList.toggle("hidden", !on); }
  function sfx(name, opts) { if (NS.audio && NS.audio.sfx) { try { NS.audio.sfx(name, opts); } catch (e) { /* audio is optional */ } } }
  function announce(txt) { if (NS.diagnostics && NS.diagnostics.announce) NS.diagnostics.announce(txt); }

  function readRec() {
    let rec = null;
    try { rec = NS.engine.storageGet("records3d", {}); } catch (e) { rec = null; }
    if (!rec || typeof rec !== "object") rec = {};
    let p = rec.parkour;
    if (!p || typeof p !== "object") p = rec.parkour = {};
    if (!p.times || typeof p.times !== "object") p.times = {};
    if (!p.medals || typeof p.medals !== "object") p.medals = {};
    if (!Number.isFinite(p.bestScore)) p.bestScore = 0;
    if (!Number.isFinite(p.bestTotal)) p.bestTotal = 0;
    return rec;
  }
  function writeRec(rec) {
    try { NS.engine.storageSet("records3d", rec); } catch (e) { /* storage full - run still counts */ }
  }

  /* ------------------------------------------------------------------ *
   * Level construction
   * ------------------------------------------------------------------ */
  function buildLevel(def) {
    const plats = def.platforms.map((p, i) => ({
      id: i, type: p.type, x: p.x, y: p.y, z: p.z, w: p.w, d: p.d, h: p.h === undefined ? 14 : p.h,
      push: p.push || null, move: p.move || null,
      cx: p.x, cy: p.y, cz: p.z, dx: 0, dy: 0, dz: 0, t: (p.move && p.move.phase) || 0,
      state: "solid", shakeT: 0, respawnT: 0, hit: false, shakeX: 0, shakeZ: 0, active: true
    }));
    return {
      def: def, plats: plats,
      shards: def.shards.map((s, i) => ({ x: s.x, y: s.y, z: s.z, i: i, taken: false, animT: 0 })),
      checkpoints: def.checkpoints.map((c, i) => ({ x: c.x, y: c.y, z: c.z, i: i, active: false, pulse: 0 })),
      finish: def.finish, start: def.start, totalShards: def.shards.length
    };
  }

  function loadStage(idx, base) {
    const def = STAGES[idx];
    level = buildLevel(def);
    if (!skyCache[def.id]) skyCache[def.id] = buildSkyline(def.seed, 1750);
    const s = def.start;
    state.stageIndex = idx;
    state.stageTime = 0;
    state.penalty = 0;
    state.stageShards = 0;
    state.flow = 0; state.peakAwarded = false;
    state.pos = [s.x, s.y + 0.5, s.z];
    state.vel = [0, 0, 0];
    state.yaw = s.yaw || 0; state.pitch = -11; state.faceYaw = s.yaw || 0;
    state.onGround = false; state.ground = null; state.coyote = 0; state.jumpBuf = 0; state.jumps = 0; state.jumpCut = false;
    state.sliding = 0; state.slideCd = 0; state.slideDir = [0, 0, -1]; state.crouch = 0; state.crouchLock = false; state.lowProfile = false;
    state.dashT = 0; state.dashCd = 0; state.dashDir = [0, 0, -1]; state.airDashUsed = false;
    state.wall = null; state.wallInfo = null; state.wallT = 0; state.wallCd = 0; state.wallN = null;
    state.mantleT = 0; state.mantleFrom = null; state.mantleTo = null; state.mantleSolid = null;
    state.landT = 0; state.spinT = 0; state.spinYaw = 0; state.airT = 0;
    state.gait = 0; state.stepSide = 0; state.sparksT = 0;
    state.camShake = 0; state.camRoll = 0; state.camInit = false;
    state.camPos = [s.x, s.y + 80, s.z + CAM_DIST]; state.camAim = [s.x, s.y + 40, s.z];
    state.fov = NS.engine.settings.fov || 78;
    state.checkpoint = { x: s.x, y: s.y, z: s.z, yaw: s.yaw || 0 };
    state.checkpointIdx = -1;
    state.particles = []; state.trail = [];
    state.hint = ""; state.hintT = 0; state.boostCd = 0;
    state.cleared = null;
    state.totalBase = base.totalBase;
    state.score = base.score;
    state.displayScore = base.score;
    state.falls = base.falls;
    state.shards = base.shards;
  }

  /* ------------------------------------------------------------------ *
   * Particles + afterimage trail
   * ------------------------------------------------------------------ */
  function spawnParticles(x, y, z, n, opt) {
    const o = opt || {};
    const dens = NS.engine.settings.particleDensity || 1;
    const count = Math.max(1, Math.round(n * clamp(dens, 0.3, 1.5)));
    for (let i = 0; i < count; i += 1) {
      const a = Math.random() * TAU;
      const sp = (o.spread === undefined ? 46 : o.spread) * (0.35 + Math.random() * 0.85);
      const life = (o.life || 0.45) * (0.6 + Math.random() * 0.7);
      state.particles.push({
        x: x + (Math.random() - 0.5) * (o.jx || 8), y: y + (Math.random() - 0.5) * (o.jy || 3), z: z + (Math.random() - 0.5) * (o.jx || 8),
        vx: (o.vx || 0) + Math.cos(a) * sp, vy: (o.up === undefined ? 60 : o.up) + Math.random() * (o.upJ || 60), vz: (o.vz || 0) + Math.sin(a) * sp,
        life: life, max: life, size: (o.size || 2.4) * (0.55 + Math.random() * 0.9),
        col: o.col || [0.55, 0.78, 0.9], emis: o.emis === undefined ? 0 : o.emis, alpha: o.alpha === undefined ? 0.85 : o.alpha,
        grav: o.grav === undefined ? 130 : o.grav, drag: o.drag === undefined ? 1.2 : o.drag
      });
    }
    if (state.particles.length > 170) state.particles.splice(0, state.particles.length - 170);
  }
  function updateParticles(dt) {
    const list = state.particles;
    let w = 0;
    for (let i = 0; i < list.length; i += 1) {
      const p = list[i];
      p.life -= dt;
      if (p.life <= 0) continue;
      const k = Math.max(0, 1 - p.drag * dt);
      p.vx *= k; p.vz *= k; p.vy -= p.grav * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      list[w] = p; w += 1;
    }
    list.length = w;
    const tr = state.trail;
    let tw = 0;
    for (let i = 0; i < tr.length; i += 1) {
      const g = tr[i];
      g.life -= dt;
      if (g.life <= 0) continue;
      tr[tw] = g; tw += 1;
    }
    tr.length = tw;
  }
  function addTrail() {
    const last = state.trail[state.trail.length - 1];
    if (last && Math.abs(last.x - state.pos[0]) + Math.abs(last.y - state.pos[1]) + Math.abs(last.z - state.pos[2]) < 9) return;
    state.trail.push({ x: state.pos[0], y: state.pos[1], z: state.pos[2], yaw: state.faceYaw, life: 0.22 });
    if (state.trail.length > 14) state.trail.shift();
  }

  /* ------------------------------------------------------------------ *
   * Flow meter + score
   * ------------------------------------------------------------------ */
  function addFlow(n) {
    const before = state.flow;
    state.flow = clamp(state.flow + n, 0, 100);
    if (state.flow >= 100 && !state.peakAwarded) {
      state.peakAwarded = true;
      state.score += 150;
      state.flow = 86;
      announce("PEAK FLOW +150");
      spawnParticles(state.pos[0], state.pos[1] + 34, state.pos[2], 20, { col: [0.45, 0.98, 1.0], emis: 1.2, spread: 120, up: 40, size: 2.8, life: 0.55, grav: 30 });
    }
    return state.flow - before;
  }
  function addScore(n) { state.score += n; }

  /* ------------------------------------------------------------------ *
   * Stage start / restart / respawn
   * ------------------------------------------------------------------ */
  function startParkour(stageIndex, opts) {
    const o = opts || {};
    const idx = clamp(stageIndex === undefined || stageIndex === null ? 0 : stageIndex | 0, 0, STAGES.length - 1);
    /* Story-locked bonus stages refuse to start and say why. */
    if (!stageUnlocked(STAGES[idx])) {
      if (NS.profile && NS.profile.lockMessage) NS.profile.lockMessage("pk_stages");
      announce("LOCKED - BEAT STORY MODE TO UNLOCK " + STAGES[idx].name);
      return false;
    }
    if (state.running) window.__glitchless?.levelAbandon("parkour_3d");
    const g3 = NS.game3d.state;
    if (g3.running) { window.__glitchless?.levelAbandon("runner_3d"); g3.running = false; }
    let base;
    if (o.carry && state.next) base = state.next;
    else if (o.restart && state.stageBase) base = state.stageBase;
    else base = { score: 0, totalBase: 0, falls: 0, shards: 0 };
    loadStage(idx, base);
    state.stageBase = { score: base.score, totalBase: base.totalBase, falls: base.falls, shards: base.shards };
    state.next = null;
    state.running = true; state.phase = "run";
    g3.mode = "parkour"; g3.running = false; g3.paused = false;

    showEl("menuScreen", false); showEl("deathScreen", false); showEl("pauseMenu", false);
    showEl("settingsScreen", false); showEl("recordsScreen", false); showEl("parkourClear", false);
    showEl("darkOverlay", false); showEl("bossHud", false);
    const stage = hudEl("gameStage"); if (stage) stage.classList.remove("hidden");
    const hud = hudEl("hud"); if (hud) hud.classList.remove("hidden");
    const lbl = document.querySelector(".hud-vitals .hud-label"); if (lbl) lbl.textContent = "FLOW";
    const hot = hudEl("hotbar"); if (hot) { hot.style.display = "none"; hot.innerHTML = ""; }
    const pkb = hudEl("powerBelt"); if (pkb) { pkb.style.display = "none"; pkb.innerHTML = ""; }
    if (NS.audio && NS.audio.music) { try { NS.audio.music("parkour3d"); } catch (e) { /* optional */ } }
    requestLock();
    announce("STAGE " + (idx + 1) + " - " + level.def.name);
    window.__glitchless?.levelStart("parkour_3d", { stage: level.def.id });
    updateHud(true);
  }

  function restartStage() {
    if (!level) { startParkour(0); return; }
    startParkour(state.stageIndex, { restart: true });
  }

  function continueAfterClear() {
    const c = state.cleared;
    if (!c) { startParkour(0); return; }
    if (c.final) startParkour(0);
    else startParkour(c.stageIndex + 1, { carry: true });
  }

  /* Fall / manual reset: back to the last checkpoint with a 2 s penalty. */
  function respawn(manual) {
    const cp = state.checkpoint;
    state.pos = [cp.x, cp.y + 0.5, cp.z];
    state.vel = [0, 0, 0];
    state.yaw = cp.yaw || 0; state.pitch = -11; state.faceYaw = cp.yaw || 0;
    state.onGround = false; state.ground = null; state.coyote = 0; state.jumpBuf = 0; state.jumps = 0;
    state.sliding = 0; state.crouchLock = false; state.crouch = 0; state.lowProfile = false;
    state.dashT = 0; state.airDashUsed = false; state.wall = null; state.wallInfo = null; state.wallN = null; state.wallT = 0; state.wallCd = 0;
    state.mantleT = 0; state.spinT = 0; state.landT = 0; state.camInit = false; state.flow = 0; state.peakAwarded = false; state.jumpCut = false;
    state.penalty += 2;
    state.falls += 1;
    state.score = Math.max(0, state.score - 10);
    state.camShake = 0.7;
    sfx("uiBack", { minInterval: 150 });
    spawnParticles(cp.x, cp.y + 20, cp.z, 14, { col: [0.45, 0.95, 1.0], emis: 1.1, spread: 70, up: 40, life: 0.4, grav: 0 });
    announce(manual ? "RESET TO CHECKPOINT" : "BACK TO CHECKPOINT +2.0s");
    updateHud(true);
  }

  /* ------------------------------------------------------------------ *
   * Platforms: moving decks, crumbling decks, boost pads
   * ------------------------------------------------------------------ */
  function updatePlatforms(dt) {
    const plats = level.plats;
    for (let i = 0; i < plats.length; i += 1) {
      const p = plats[i];
      const ox = p.cx, oy = p.cy, oz = p.cz;
      p.dx = 0; p.dy = 0; p.dz = 0; p.shakeX = 0; p.shakeZ = 0;
      if (p.type === "move" && p.move) {
        p.t += dt;
        const m = p.move;
        const s = Math.sin(p.t * m.speed + (m.phase || 0));
        p.cx = p.x + (m.ax || 0) * s;
        p.cz = p.z + (m.az || 0) * s;
        p.cy = p.y + (m.ay || 0) * s;
        p.dx = p.cx - ox; p.dy = p.cy - oy; p.dz = p.cz - oz;
      } else if (p.type === "crumble") {
        if (p.state === "shake") {
          p.shakeT -= dt;
          const k = clamp(1 - p.shakeT / CRUMBLE_SHAKE, 0, 1);
          p.shakeX = Math.sin(p.t * 90) * (1.2 + k * 2.6);
          p.shakeZ = Math.cos(p.t * 71) * (0.9 + k * 2.0);
          p.t += dt;
          if (p.shakeT <= 0) {
            p.state = "gone"; p.active = false; p.respawnT = CRUMBLE_RESPAWN; p.shakeX = 0; p.shakeZ = 0;
            if (state.ground === p) { state.ground = null; state.onGround = false; }
            sfx("uiHover", { minInterval: 80 });
            spawnParticles(p.cx, p.cy - 6, p.cz, 26, { col: [0.62, 0.4, 0.3], spread: 110, up: -40, upJ: 30, size: 3.6, life: 0.85, grav: 620, alpha: 0.95, jx: p.w * 0.75 });
            spawnParticles(p.cx, p.cy - 2, p.cz, 10, { col: [1.0, 0.45, 0.3], emis: 1.1, spread: 90, up: 10, size: 2.6, life: 0.5, grav: 300, alpha: 0.85, jx: p.w * 0.7 });
            state.camShake = Math.max(state.camShake, 0.3);
          }
        } else if (p.state === "gone") {
          p.respawnT -= dt;
          if (p.respawnT <= 0) {
            p.state = "solid"; p.active = true; p.hit = false;
            spawnParticles(p.cx, p.cy + 4, p.cz, 12, { col: [1.0, 0.62, 0.4], emis: 0.9, spread: 70, up: 30, size: 2.6, life: 0.4, grav: 10, alpha: 0.8, jx: p.w * 0.7 });
          }
        }
      }
    }
    /* carry the runner with the deck under their feet */
    if (state.onGround && state.ground && state.mantleT <= 0 && state.running && state.phase === "run") {
      const g = state.ground;
      if (g.dx || g.dy || g.dz) { state.pos[0] += g.dx; state.pos[1] += g.dy; state.pos[2] += g.dz; }
    }
  }

  function crackPlatform(p) {
    if (p.type !== "crumble" || p.state !== "solid") return;
    p.state = "shake"; p.shakeT = CRUMBLE_SHAKE; p.hit = true; p.t = 0;
    sfx("uiHover", { minInterval: 80, key: "crack" });
    spawnParticles(p.cx, p.cy - 4, p.cz, 8, { col: [0.72, 0.52, 0.4], spread: 40, up: 20, upJ: 30, size: 3.2, life: 0.5, grav: 420, alpha: 0.9, jx: p.w * 0.5 });
    state.camShake = Math.max(state.camShake, 0.22);
  }

  function triggerBoost(p) {
    if (!p.push) return;
    const px = p.push[0], pz = p.push[1];
    state.boostCd = 0.3;
    state.vel[0] = px * BOOST_FWD; state.vel[2] = pz * BOOST_FWD; state.vel[1] = BOOST_UP;
    state.onGround = false; state.ground = null; state.coyote = 0; state.jumps = 1; state.airDashUsed = false;
    state.spinT = 0; state.sliding = 0; state.crouchLock = false; state.dashT = 0; state.landT = 0; state.jumpCut = false;
    state.pitch = Math.max(state.pitch, 4);
    state.camShake = Math.max(state.camShake, 0.55);
    addFlow(10); addScore(10);
    sfx("dash", { minInterval: 60 }); sfx("jump", { minInterval: 60, key: "boostjump" });
    spawnParticles(p.cx, p.cy + 2, p.cz, 20, { col: [0.34, 1.0, 0.62], emis: 1.2, spread: 80, vx: px * 80, vz: pz * 80, up: 110, upJ: 80, size: 2.8, life: 0.55, grav: 180, alpha: 0.88, jx: p.w * 0.6 });
  }

  /* ------------------------------------------------------------------ *
   * Collision helpers (AABB vs solid boxes)
   * ------------------------------------------------------------------ */
  function canStandAt(x, y, z) {
    const plats = level.plats;
    for (let i = 0; i < plats.length; i += 1) {
      const p = plats[i];
      if (p.state === "gone" || !p.active) continue;
      const top = p.cy, bot = p.cy - p.h;
      if (y >= top - 0.01 || y + H_STAND <= bot + 0.01) continue;
      if (x + HW <= p.cx - p.w * 0.5 + 0.02 || x - HW >= p.cx + p.w * 0.5 - 0.02) continue;
      if (z + HW <= p.cz - p.d * 0.5 + 0.02 || z - HW >= p.cz + p.d * 0.5 - 0.02) continue;
      return false;
    }
    return true;
  }

  function collideY(prevY, ph) {
    const px = state.pos[0], pz = state.pos[2];
    const plats = level.plats;
    for (let i = 0; i < plats.length; i += 1) {
      const p = plats[i];
      if (p.state === "gone" || !p.active) continue;
      const x0 = p.cx - p.w * 0.5, x1 = p.cx + p.w * 0.5, z0 = p.cz - p.d * 0.5, z1 = p.cz + p.d * 0.5;
      if (px + HW <= x0 + 0.02 || px - HW >= x1 - 0.02 || pz + HW <= z0 + 0.02 || pz - HW >= z1 - 0.02) continue;
      const top = p.cy, bot = p.cy - p.h, y = state.pos[1];
      if (y >= top - 0.001 || y + ph <= bot + 0.001) continue;
      if (state.vel[1] <= 0.01 && prevY >= top - 0.6) {
        state.pos[1] = top; state.vel[1] = 0; state.onGround = true; state.ground = p;
      } else if (state.vel[1] > 0.01 && prevY + ph <= bot + 0.6) {
        state.pos[1] = bot - ph; state.vel[1] = 0;
      } else if (prevY + ph * 0.5 >= top || (top - y) <= (y + ph - bot)) {
        state.pos[1] = top; if (state.vel[1] < 0) state.vel[1] = 0; state.onGround = true; state.ground = p;
      } else {
        state.pos[1] = bot - ph; if (state.vel[1] > 0) state.vel[1] = 0;
      }
    }
  }

  function collideAxis(axis, ph, wishX, wishZ, wishLen) {
    const plats = level.plats;
    const y = state.pos[1];
    for (let i = 0; i < plats.length; i += 1) {
      const p = plats[i];
      if (p.state === "gone" || !p.active) continue;
      const top = p.cy, bot = p.cy - p.h;
      if (y >= top - 0.02 || y + ph <= bot + 0.02) continue;
      const x0 = p.cx - p.w * 0.5, x1 = p.cx + p.w * 0.5, z0 = p.cz - p.d * 0.5, z1 = p.cz + p.d * 0.5;
      const px = state.pos[0], pz = state.pos[2];
      if (px + HW <= x0 + 0.001 || px - HW >= x1 - 0.001 || pz + HW <= z0 + 0.001 || pz - HW >= z1 - 0.001) continue;
      let n = 0;
      if (axis === 0) {
        if (state.vel[0] > 0.01) { state.pos[0] = x0 - HW; n = -1; }
        else if (state.vel[0] < -0.01) { state.pos[0] = x1 + HW; n = 1; }
        else if (px < p.cx) { state.pos[0] = x0 - HW; n = -1; } else { state.pos[0] = x1 + HW; n = 1; }
        state.vel[0] = 0;
        wallContact(p, n, 0, ph, wishX, wishZ, wishLen);
      } else {
        if (state.vel[2] > 0.01) { state.pos[2] = z0 - HW; n = -1; }
        else if (state.vel[2] < -0.01) { state.pos[2] = z1 + HW; n = 1; }
        else if (pz < p.cz) { state.pos[2] = z0 - HW; n = -1; } else { state.pos[2] = z1 + HW; n = 1; }
        state.vel[2] = 0;
        wallContact(p, 0, n, ph, wishX, wishZ, wishLen);
      }
    }
  }

  /* Ledge mantle: airborne, pushing into a wall whose top is within reach. */
  function wallContact(p, nx, nz, ph, wishX, wishZ, wishLen) {
    if (state.onGround || state.mantleT > 0 || state.wall) return;
    if (p.type === "wallrun" || p.type === "bar") return;
    if (wishLen < 0.1) return;
    if (-(wishX * nx + wishZ * nz) < 0.25) return;
    const top = p.cy;
    const ledge = top - state.pos[1];
    if (ledge < 9 || ledge > 78) return;
    let tx = state.pos[0], tz = state.pos[2];
    if (nx !== 0) tx = nx < 0 ? p.cx - p.w * 0.5 + HW + 1.5 : p.cx + p.w * 0.5 - HW - 1.5;
    else tz = nz < 0 ? p.cz - p.d * 0.5 + HW + 1.5 : p.cz + p.d * 0.5 - HW - 1.5;
    if (!canStandAt(tx, top + 0.5, tz)) return;
    if (p.type === "crumble" && p.state !== "solid") return;
    startMantle(p, tx, top + 0.5, tz);
  }

  function startMantle(p, tx, ty, tz) {
    state.mantleT = MANTLE_TIME;
    state.mantleFrom = [state.pos[0], state.pos[1], state.pos[2]];
    state.mantleTo = [tx, ty, tz];
    state.mantleSolid = p;
    state.vel = [0, 0, 0];
    state.sliding = 0; state.crouchLock = false; state.spinT = 0; state.dashT = 0; state.jumpBuf = 0;
    addFlow(5);
    state.camShake = Math.max(state.camShake, 0.2);
    sfx("land", { minInterval: 50, key: "mantle" });
  }
  function stepMantle(dt) {
    state.mantleT -= dt;
    const k = clamp(1 - state.mantleT / MANTLE_TIME, 0, 1);
    const e = k * k * (3 - 2 * k);
    const a = state.mantleFrom, b = state.mantleTo;
    state.pos[0] = lerp(a[0], b[0], e);
    state.pos[1] = lerp(a[1], b[1], e) + Math.sin(k * Math.PI) * 9;
    state.pos[2] = lerp(a[2], b[2], e);
    const dx = b[0] - a[0], dz = b[2] - a[2];
    if (Math.hypot(dx, dz) > 1) state.faceYaw = Math.atan2(dx, -dz);
    if (state.mantleT <= 0) {
      state.mantleT = 0;
      state.pos = [b[0], b[1], b[2]];
      state.vel = [0, 0, 0]; state.onGround = true; state.ground = state.mantleSolid;
      state.coyote = COYOTE; state.jumps = 0; state.airDashUsed = false; state.landT = LAND_TIME * 0.6;
      addScore(10);
      spawnParticles(b[0], b[1] + 1, b[2], 8, { col: [0.6, 0.72, 0.84], spread: 50, up: 20, size: 2.4, life: 0.3, alpha: 0.5, grav: 30 });
    }
  }

  /* ------------------------------------------------------------------ *
   * Wall-run: latch on the lit face, run along it, wall-jump off it
   * ------------------------------------------------------------------ */
  function findWall() {
    const px = state.pos[0], py = state.pos[1], pz = state.pos[2];
    let best = null, bd = 1e9;
    const list = level.plats;
    for (let i = 0; i < list.length; i += 1) {
      const p = list[i];
      if (p.type !== "wallrun" || p.state === "gone" || !p.active) continue;
      const top = p.cy, bot = p.cy - p.h;
      if (py + 10 < bot || py > top - 7) continue;
      const hx = p.w * 0.5, hz = p.d * 0.5;
      if (p.w <= p.d) {
        if (pz < p.cz - hz - 2 || pz > p.cz + hz + 2) continue;
        const side = px >= p.cx ? 1 : -1;
        const gap = Math.abs(px - p.cx) - hx - HW;
        if (gap < -2 || gap > 8) continue;
        if (gap < bd) { bd = gap; best = { p: p, nx: side, nz: 0, tx: 0, tz: 1, faceX: p.cx + side * hx, faceZ: 0, minA: p.cz - hz + 2, maxA: p.cz + hz - 2 }; }
      } else {
        if (px < p.cx - hx - 2 || px > p.cx + hx + 2) continue;
        const side = pz >= p.cz ? 1 : -1;
        const gap = Math.abs(pz - p.cz) - hz - HW;
        if (gap < -2 || gap > 8) continue;
        if (gap < bd) { bd = gap; best = { p: p, nx: 0, nz: side, tx: 1, tz: 0, faceX: 0, faceZ: p.cz + side * hz, minA: p.cx - hx + 2, maxA: p.cx + hx - 2 }; }
      }
    }
    return best;
  }

  function tryEnterWall(w, wishX, wishZ, wishLen) {
    if (state.wallCd > 0 || state.dashT > 0 || state.mantleT > 0) return false;
    const vt = state.vel[0] * w.tx + state.vel[2] * w.tz;
    const wt = wishLen > 0.1 ? wishX * w.tx + wishZ * w.tz : 0;
    if (wishLen > 0.1 && (wishX * w.nx + wishZ * w.nz) > 0.7) return false;
    let dir = 0;
    if (Math.abs(vt) > 90) dir = vt >= 0 ? 1 : -1;
    else if (Math.abs(wt) > 0.35) dir = wt >= 0 ? 1 : -1;
    if (!dir) return false;
    state.wall = w.p;
    state.wallInfo = w;
    state.wallDir = dir;
    state.wallT = 0;
    state.wallN = [w.nx, 0, w.nz];
    state.vel[0] = w.tx * dir * WALLRUN_SPEED; state.vel[2] = w.tz * dir * WALLRUN_SPEED;
    state.vel[1] = Math.max(state.vel[1] * 0.55, 92);
    if (w.nx !== 0) state.pos[0] = w.faceX + w.nx * (HW + 0.6); else state.pos[2] = w.faceZ + w.nz * (HW + 0.6);
    state.jumps = 1; state.airDashUsed = false; state.spinT = 0; state.spinYaw = 0; state.sliding = 0; state.crouchLock = false; state.jumpCut = false;
    addFlow(6);
    state.camShake = Math.max(state.camShake, 0.3);
    sfx("slide", { minInterval: 140, key: "wallrun" });
    spawnParticles(state.pos[0] - w.nx * (HW + 1), state.pos[1] + 30, state.pos[2] - w.nz * (HW + 1), 10, { col: [0.45, 0.96, 1.0], emis: 1.2, spread: 60, up: 40, size: 2.2, life: 0.35, grav: 20, alpha: 0.8 });
    addTrail();
    return true;
  }

  function endWall() { state.wall = null; state.wallInfo = null; state.wallN = null; state.wallT = 0; }

  function wallJump() {
    const wi = state.wallInfo;
    if (!wi) { endWall(); return; }
    const d = state.wallDir;
    state.vel[0] = wi.nx * WALL_KICK_X + wi.tx * d * WALL_KICK_T;
    state.vel[2] = wi.nz * WALL_KICK_X + wi.tz * d * WALL_KICK_T;
    state.vel[1] = JUMP_V * 1.06;
    state.onGround = false; state.ground = null; state.coyote = 0; state.jumps = 1; state.jumpBuf = 0; state.sliding = 0; state.jumpCut = false;
    const wx = state.pos[0] - wi.nx * (HW + 2), wz = state.pos[2] - wi.nz * (HW + 2);
    spawnParticles(wx, state.pos[1] + 26, wz, 12, { col: [0.45, 0.96, 1.0], emis: 1.2, spread: 95, up: 40, upJ: 50, size: 2.4, life: 0.38, grav: 20, alpha: 0.85 });
    state.camShake = Math.max(state.camShake, 0.48);
    addFlow(6); addScore(10);
    sfx("kick", { minInterval: 70 });
    addTrail();
    endWall();
    state.wallCd = 0.11;
  }

  function stepWall(dt, wishX, wishZ, wishLen) {
    const wi = state.wallInfo, p = wi && wi.p;
    if (!wi || !p.active || p.state === "gone") { endWall(); return; }
    state.wallT += dt;
    const step = WALLRUN_SPEED * state.wallDir * dt;
    if (wi.nx !== 0) state.pos[2] += wi.tz * step; else state.pos[0] += wi.tx * step;
    state.vel[1] = Math.max(-WALLRUN_SINK, state.vel[1] - WALLRUN_GRAV * dt);
    const prevY = state.pos[1];
    state.pos[1] += state.vel[1] * dt;
    const top = p.cy, bot = p.cy - p.h;
    if (state.pos[1] > top - 14) { state.pos[1] = top - 14; state.vel[1] = Math.min(0, state.vel[1]); }
    if (state.pos[1] < bot + 1) { state.pos[1] = bot + 1; state.vel[1] = Math.max(0, state.vel[1]); }
    if (wi.nx !== 0) state.pos[0] = wi.faceX + wi.nx * (HW + 0.6); else state.pos[2] = wi.faceZ + wi.nz * (HW + 0.6);
    state.vel[0] = wi.tx * WALLRUN_SPEED * state.wallDir; state.vel[2] = wi.tz * WALLRUN_SPEED * state.wallDir;
    state.onGround = false; state.ground = null;
    collideY(prevY, H_STAND);
    state.sparksT -= dt;
    if (state.sparksT <= 0) {
      state.sparksT = 0.045;
      spawnParticles(state.pos[0] - wi.nx * (HW + 1.2), state.pos[1] + 24 + Math.random() * 10, state.pos[2] - wi.nz * (HW + 1.2), 2,
        { col: [0.45, 0.96, 1.0], emis: 1.25, spread: 46, vx: -state.vel[0] * 0.22, vz: -state.vel[2] * 0.22, up: 26, upJ: 30, size: 2.0, life: 0.3, grav: 120, alpha: 0.85 });
    }
    if (state.onGround) { endWall(); state.camShake = Math.max(state.camShake, 0.2); return; }
    const along = wi.nx !== 0 ? state.pos[2] : state.pos[0];
    const away = wishLen > 0.1 && (wishX * wi.nx + wishZ * wi.nz) > 0.6;
    let dismount = 0;
    if (state.wallT > WALLRUN_MAX) dismount = 1;
    if (along < wi.minA || along > wi.maxA) dismount = 2;
    if (away) dismount = 3;
    if (dismount) {
      const nx = wi.nx, nz = wi.nz;
      endWall();
      state.wallCd = 0.2;
      if (dismount !== 3) {
        state.vel[1] = Math.max(state.vel[1], 315);
        state.vel[0] += nx * 130; state.vel[2] += nz * 130;
        state.jumps = 1; state.coyote = 0; state.jumpCut = false;
        sfx("jump", { minInterval: 220, key: "dismount" });
      }
    }
  }

  /* ------------------------------------------------------------------ *
   * Jumps, slide, dash and the on-foot physics step
   * ------------------------------------------------------------------ */
  function doGroundJump() {
    if (state.sliding > 0) {
      state.vel[0] *= 1.16; state.vel[2] *= 1.16; state.sliding = 0;
      sfx("jump", { minInterval: 60 });
    } else {
      sfx("jump", { minInterval: 60 });
    }
    state.vel[1] = JUMP_V;
    state.onGround = false; state.ground = null; state.coyote = 0; state.jumpBuf = 0; state.jumps = 1; state.spinT = 0; state.spinYaw = 0; state.jumpCut = true;
    addFlow(2);
    state.camShake = Math.max(state.camShake, 0.16);
    spawnParticles(state.pos[0], state.pos[1] + 1, state.pos[2], 7, { col: [0.52, 0.66, 0.78], emis: 0.05, spread: 55, up: 18, upJ: 26, size: 2.6, life: 0.3, grav: 40, alpha: 0.6 });
  }

  function doDoubleJump() {
    state.vel[1] = DOUBLE_V;
    state.jumps = 2; state.jumpBuf = 0; state.spinT = SPIN_TIME; state.spinYaw = 0; state.jumpCut = false;
    state.camShake = Math.max(state.camShake, 0.2);
    addFlow(4);
    sfx("doubleJump", { minInterval: 60 });
    spawnParticles(state.pos[0], state.pos[1] + 8, state.pos[2], 14, { col: [0.42, 0.96, 1.0], emis: 1.1, spread: 95, up: -14, upJ: 20, size: 2.2, life: 0.34, grav: -20, drag: 2.6, alpha: 0.8 });
  }

  function stepAirGround(dt, wishX, wishZ, wishLen, jumpHeld) {
    const onGround = state.onGround;
    const wantCrouch = state.crouchInput;

    /* --- slide timer --- */
    if (state.sliding > 0) {
      state.sliding -= dt;
      if (!onGround) state.sliding = 0;
    }
    const speedH0 = Math.hypot(state.vel[0], state.vel[2]);
    if (wantCrouch && onGround && state.sliding <= 0 && speedH0 > 190 && state.slideCd <= 0) {
      state.sliding = SLIDE_TIME;
      const dl = speedH0 || 1;
      state.slideDir = [state.vel[0] / dl, state.vel[2] / dl];
      const sp = Math.max(SLIDE_SPEED, speedH0 * 1.06 + 40);
      state.vel[0] = state.slideDir[0] * sp; state.vel[2] = state.slideDir[1] * sp;
      state.crouchLock = true;
      state.slideCd = 0.25;
      addFlow(5);
      state.camShake = Math.max(state.camShake, 0.18);
      sfx("slide", { minInterval: 100 });
      spawnParticles(state.pos[0], state.pos[1] + 2, state.pos[2], 10, { col: [0.6, 0.72, 0.82], spread: 75, vx: -state.slideDir[0] * 70, vz: -state.slideDir[1] * 70, up: 18, size: 3.0, life: 0.45, alpha: 0.55, grav: 20, drag: 2 });
      state.sparksT = 0.3;
    }
    /* --- crouch / low profile (needed to pass under bars) --- */
    let low = state.sliding > 0 || (wantCrouch && onGround);
    if (state.crouchLock) {
      if (state.sliding <= 0 && canStandAt(state.pos[0], state.pos[1], state.pos[2])) state.crouchLock = false;
      else low = true;
    }
    if (state.sliding > 0) state.crouchLock = true;
    state.lowProfile = low;
    state.crouch = lerp(state.crouch || 0, low ? 1 : 0, Math.min(1, dt * 15));

    /* --- air dash --- */
    if (state.dashPressed && state.dashCd <= 0 && state.dashT <= 0 && (onGround || !state.airDashUsed)) {
      let dx = wishX, dz = wishZ;
      if (wishLen < 0.15) { dx = Math.sin(state.faceYaw); dz = -Math.cos(state.faceYaw); }
      state.dashDir = [dx, dz];
      state.dashT = DASH_TIME;
      state.dashCd = onGround ? DASH_CD_GROUND : DASH_CD_AIR;
      if (!onGround) state.airDashUsed = true;
      state.vel[0] = dx * DASH_SPEED; state.vel[2] = dz * DASH_SPEED;
      state.vel[1] = onGround ? Math.max(state.vel[1], 72) : Math.max(state.vel[1] * 0.12, 52);
      if (onGround) { state.onGround = false; state.ground = null; state.coyote = 0.07; state.jumps = Math.max(state.jumps, 1); }
      state.sliding = 0; state.slideCd = 0.1; state.spinT = 0; state.spinYaw = 0;
      addFlow(5); addScore(5);
      state.camShake = Math.max(state.camShake, 0.5);
      sfx("dash", { minInterval: 80 });
      spawnParticles(state.pos[0], state.pos[1] + 30, state.pos[2], 14, { col: [0.45, 0.95, 1.0], emis: 1.2, spread: 55, vx: -dx * 160, vz: -dz * 160, up: 30, size: 2.4, life: 0.3, grav: 0, drag: 2.2, alpha: 0.8 });
      addTrail();
    }

    /* --- horizontal motion --- */
    if (state.dashT > 0) {
      state.dashT -= dt;
      const k = 0.62 + 0.38 * clamp(state.dashT / DASH_TIME, 0, 1);
      state.vel[0] = state.dashDir[0] * DASH_SPEED * k;
      state.vel[2] = state.dashDir[1] * DASH_SPEED * k;
      addTrail();
      if (state.dashT <= 0) { state.vel[0] = state.dashDir[0] * RUN_SPEED * 0.96; state.vel[2] = state.dashDir[1] * RUN_SPEED * 0.96; }
    } else if (state.sliding > 0) {
      const sp = Math.hypot(state.vel[0], state.vel[2]);
      const nsp = Math.max(SLIDE_END, sp - 260 * dt);
      const dl = sp > 0.01 ? sp : 1;
      state.vel[0] = (state.vel[0] / dl) * nsp; state.vel[2] = (state.vel[2] / dl) * nsp;
      if (nsp <= SLIDE_END + 0.5) state.sliding = Math.min(state.sliding, 0.1);
      state.sparksT -= dt;
      if (state.sparksT <= 0) {
        state.sparksT = 0.05;
        spawnParticles(state.pos[0], state.pos[1] + 2, state.pos[2], 2, { col: [1.0, 0.72, 0.35], emis: 1.2, spread: 46, vx: -state.vel[0] * 0.25, vz: -state.vel[2] * 0.25, up: 26, size: 2.0, life: 0.26, grav: 100, alpha: 0.85 });
      }
    } else if (onGround) {
      const flowK = clamp(state.flow / 100, 0, 1);
      const maxSpd = (RUN_SPEED + (SPRINT_SPEED - RUN_SPEED) * flowK) * (low ? 0.5 : 1);
      const cur = Math.hypot(state.vel[0], state.vel[2]);
      if (wishLen > 0.01) {
        state.vel[0] += wishX * ACCEL * wishLen * dt; state.vel[2] += wishZ * ACCEL * wishLen * dt;
        const sp2 = Math.hypot(state.vel[0], state.vel[2]);
        const cap = Math.max(maxSpd, cur - 520 * dt);
        if (sp2 > cap) { const kk = cap / sp2; state.vel[0] *= kk; state.vel[2] *= kk; }
      } else {
        const drop = FRICTION * dt;
        if (cur <= drop) { state.vel[0] = 0; state.vel[2] = 0; }
        else { const kk = (cur - drop) / cur; state.vel[0] *= kk; state.vel[2] *= kk; }
      }
    } else if (wishLen > 0.01) {
      const cur = Math.hypot(state.vel[0], state.vel[2]);
      if (cur < RUN_SPEED) {
        state.vel[0] += wishX * AIR_ACCEL * wishLen * dt; state.vel[2] += wishZ * AIR_ACCEL * wishLen * dt;
        const sp2 = Math.hypot(state.vel[0], state.vel[2]);
        if (sp2 > RUN_SPEED) { const kk = RUN_SPEED / sp2; state.vel[0] *= kk; state.vel[2] *= kk; }
      } else {
        /* air steer: turn the momentum without adding speed */
        state.vel[0] += wishX * AIR_STEER * dt; state.vel[2] += wishZ * AIR_STEER * dt;
        const sp2 = Math.hypot(state.vel[0], state.vel[2]) || 1;
        state.vel[0] *= cur / sp2; state.vel[2] *= cur / sp2;
      }
    }

    /* --- jumps --- */
    if (state.jumpBuf > 0) {
      if (onGround || state.coyote > 0) {
        doGroundJump();
      } else if (state.jumps < 2) {
        doDoubleJump();
      }
    }
    state.jumpBuf = Math.max(0, state.jumpBuf - dt);
    /* variable jump height: release early to cut the rise (normal jumps only) */
    if (!jumpHeld && state.jumpCut && state.vel[1] > 260) { state.vel[1] = 260; state.jumpCut = false; }

    /* --- gravity --- */
    state.vel[1] -= GRAVITY * (state.dashT > 0 ? 0.42 : 1) * dt;
    if (state.vel[1] < -MAX_FALL) state.vel[1] = -MAX_FALL;
    if (state.vel[1] <= 0) state.jumpCut = false;

    /* --- integrate + collide --- */
    const phF = (state.sliding > 0 || state.lowProfile) ? H_CROUCH : H_STAND;
    const wasGround = state.onGround;
    const prevY = state.pos[1];
    const vyBefore = state.vel[1];
    state.pos[1] += state.vel[1] * dt;
    state.onGround = false; state.ground = null;
    collideY(prevY, phF);
    if (state.onGround) {
      const impact = -vyBefore;
      if (!wasGround || impact > 430) {
        const kland = clamp(impact / 1050, 0.12, 1);
        state.landT = LAND_TIME * (0.7 + 0.55 * kland);
        state.camShake = Math.max(state.camShake, 0.14 + kland * 0.5);
        state.spinT = 0; state.spinYaw = 0;
        sfx("land", { minInterval: 70 });
        spawnParticles(state.pos[0], state.pos[1] + 1, state.pos[2], Math.round(6 + kland * 10), { col: [0.56, 0.68, 0.8], spread: 70 + kland * 75, up: 22, upJ: 32, size: 2.8, life: 0.4, alpha: 0.55, grav: 30 });
      }
    }
    state.pos[0] += state.vel[0] * dt;
    collideAxis(0, phF, wishX, wishZ, wishLen);
    state.pos[2] += state.vel[2] * dt;
    collideAxis(1, phF, wishX, wishZ, wishLen);

    if (state.onGround) {
      state.jumps = 0; state.coyote = COYOTE; state.airDashUsed = false; state.airT = 0;
      state.spinT = 0; state.spinYaw = 0; state.jumpCut = false;
    } else {
      state.airT += dt;
      if (state.coyote > 0) { state.coyote -= dt; if (state.jumps === 0) state.jumps = 1; }
    }

    /* --- surface triggers --- */
    const g = state.ground;
    if (state.onGround && g) {
      if (g.type === "crumble" && g.state === "solid" && !g.hit) crackPlatform(g);
      if (g.type === "boost" && state.boostCd <= 0) triggerBoost(g);
    }
  }

  /* ------------------------------------------------------------------ *
   * Pickups, hints, HUD
   * ------------------------------------------------------------------ */
  function updatePickups(dt) {
    const cps = level.checkpoints;
    for (let i = 0; i < cps.length; i += 1) {
      const cp = cps[i];
      cp.pulse = Math.max(0, cp.pulse - dt * 2.2);
      if (cp.active) continue;
      const dx = state.pos[0] - cp.x, dz = state.pos[2] - cp.z, dy = state.pos[1] - cp.y;
      if (Math.abs(dx) < 28 && Math.abs(dz) < 28 && dy > -20 && dy < 56) {
        cp.active = true; cp.pulse = 1;
        if (cp.i > state.checkpointIdx) {
          state.checkpointIdx = cp.i;
          state.checkpoint = { x: cp.x, y: cp.y, z: cp.z, yaw: 0 };
        }
        addFlow(8); addScore(50);
        sfx("checkpoint", { minInterval: 120 });
        announce("CHECKPOINT " + (cp.i + 1) + "/" + cps.length);
        spawnParticles(cp.x, cp.y + 30, cp.z, 22, { col: [0.4, 0.95, 1.0], emis: 1.2, spread: 120, up: 30, upJ: 60, size: 2.6, life: 0.55, grav: 20, alpha: 0.85 });
      }
    }
    const cy = state.pos[1] + (state.lowProfile ? 17 : 31);
    const shards = level.shards;
    for (let i = 0; i < shards.length; i += 1) {
      const s = shards[i];
      if (s.animT > 0) s.animT = Math.max(0, s.animT - dt);
      if (s.taken) continue;
      if (Math.abs(state.pos[0] - s.x) < SHARD_H && Math.abs(state.pos[2] - s.z) < SHARD_H && Math.abs(cy - s.y) < SHARD_V) {
        s.taken = true; s.animT = 0.45;
        state.stageShards += 1; state.shards += 1;
        addFlow(6); addScore(100);
        sfx("pickup", { minInterval: 60 });
        spawnParticles(s.x, s.y, s.z, 16, { col: [1.0, 0.82, 0.34], emis: 1.35, spread: 105, up: 30, upJ: 40, size: 2.2, life: 0.45, grav: 20, alpha: 0.9 });
      }
    }
    const f = level.finish;
    if (Math.abs(state.pos[0] - f.x) < f.w * 0.5 && Math.abs(state.pos[2] - f.z) < 16 && state.pos[1] > f.y - 30 && state.pos[1] < f.y + f.h + 10) {
      completeStage();
    }
  }

  function updateHint() {
    let txt = "";
    if (state.wall) txt = "SPACE: WALL-JUMP  ·  RELEASE TO DROP";
    else if (state.mantleT > 0) txt = "MANTLE";
    else if (state.sliding > 0) txt = "SLIDE";
    else if (state.dashT > 0) txt = "DASH";
    else {
      const hints = level.def.hints;
      for (let i = 0; i < hints.length; i += 1) {
        const h = hints[i];
        if (Math.abs(state.pos[2] - h.z) < h.r && Math.abs(state.pos[0] - h.x) < h.r + 44) { txt = h.text; break; }
      }
      if (!txt && state.stageTime < 9) txt = "WASD RUN  ·  SPACE JUMP / DOUBLE JUMP  ·  SHIFT DASH  ·  CTRL / X SLIDE  ·  R RESET";
    }
    state.hint = txt;
  }

  function updateHud(force) {
    if (!level) return;
    if (!force) {
      state.hudAcc += 1;
      if (state.hudAcc % 2 !== 0) return;
    }
    const hp = hudEl("hpBar"); if (hp) hp.style.width = (clamp(state.flow / 100, 0, 1) * 100).toFixed(1) + "%";
    setText("scoreText", Math.round(state.displayScore).toLocaleString());
    setText("comboText", state.falls > 0 ? "FALLS " + state.falls : "");
    setText("ammoText", fmtTime(state.stageTime + state.penalty));
    setText("weaponText", "SHARDS " + state.stageShards + "/" + level.totalShards);
    setText("loopText", "STAGE " + (state.stageIndex + 1) + "/" + STAGES.length + "  ·  " + level.def.name);
    setText("modeLine", "SKYWAY PARKOUR");
    const hint = hudEl("fpsHint");
    if (hint) {
      const t = state.hint || "";
      if (hint.textContent !== t) hint.textContent = t;
      hint.classList.toggle("hidden", !t);
    }
  }

  /* ------------------------------------------------------------------ *
   * Stage clear: medal, bonus, records, overlay
   * ------------------------------------------------------------------ */
  function completeStage() {
    if (state.phase !== "run" || !level) return;
    const def = level.def;
    state.phase = "clear";
    if (document.pointerLockElement && document.exitPointerLock) { try { document.exitPointerLock(); } catch (e) { /* ignore */ } }
    const time = state.stageTime + state.penalty;
    const medal = medalFor(time, def.par);
    const bonus = Math.max(0, Math.round((def.par * 1.7 - time) * 8)) + state.stageShards * 25;
    state.score += bonus;
    state.displayScore = state.score;
    const totalTime = state.totalBase + time;
    const final = state.stageIndex >= lastUnlockedIndex();
    const rec = readRec();
    const p = rec.parkour;
    const prevBest = p.times[def.id];
    const newBestTime = prevBest === undefined || prevBest === null || time < prevBest;
    if (newBestTime) p.times[def.id] = Math.round(time * 100) / 100;
    const prevMedal = p.medals[def.id];
    if (!prevMedal || MEDAL_RANK[medal] > MEDAL_RANK[prevMedal]) p.medals[def.id] = medal;
    const newBestScore = state.score > p.bestScore;
    if (newBestScore) p.bestScore = state.score;
    let newBestTotal = false;
    if (final && (p.bestTotal === 0 || totalTime < p.bestTotal)) { p.bestTotal = Math.round(totalTime * 100) / 100; newBestTotal = true; }
    writeRec(rec);
    state.cleared = {
      final: final, stageIndex: state.stageIndex, id: def.id, name: def.name, time: time, par: def.par, medal: medal,
      shards: state.stageShards, shardsTotal: level.totalShards, falls: state.falls, bonus: bonus, score: state.score,
      totalTime: totalTime, newBestTime: newBestTime, newBest: !!((newBestTime && prevBest !== undefined) || newBestScore || newBestTotal),
      medals: STAGES.map((s) => p.medals[s.id] || "-"), bestScore: p.bestScore, bestTotal: p.bestTotal
    };
    if (!final) {
      state.next = { score: state.score, totalBase: totalTime, falls: state.falls, shards: state.shards };
    }
    sfx("checkpoint", { minInterval: 100 });
    sfx("style", { minInterval: 120 });
    announce(final ? "COURSE COMPLETE · " + fmtTime(totalTime) : "STAGE " + (state.stageIndex + 1) + " CLEAR · " + medal);
    try { window.__glitchless?.track("parkour_stage_clear", { stage: def.id, time: Math.round(time * 100) / 100, medal: medal, falls: state.falls }); } catch (e) { /* telemetry is optional */ }
    for (let i = 0; i < 26; i += 1) {
      spawnParticles(def.finish.x + (Math.random() - 0.5) * def.finish.w, def.finish.y + 20 + Math.random() * 60, def.finish.z, 1, { col: i % 2 ? [1.0, 0.82, 0.34] : [0.42, 0.96, 1.0], emis: 1.3, spread: 150, up: 120, upJ: 120, size: 2.8, life: 0.8, grav: 160, alpha: 0.9 });
    }
    showClearOverlay(state.cleared);
    state.hint = "";
    updateHud(true);
  }

  function showClearOverlay(info) {
    const ov = hudEl("parkourClear");
    if (!ov) return;
    const title = hudEl("parkourClearTitle");
    const stats = hudEl("parkourClearStats");
    const nextBtn = hudEl("btnParkourNext");
    if (title) title.textContent = info.final ? "COURSE COMPLETE" : "STAGE " + (info.stageIndex + 1) + " CLEAR";
    if (stats) {
      if (info.final) {
        stats.innerHTML =
          '<div>TOTAL TIME <span>' + fmtTime(info.totalTime) + '</span></div>' +
          '<div>SCORE <span>' + info.score.toLocaleString() + '</span>' + (info.newBest ? ' <span class="newbest">NEW BEST</span>' : '') + '</div>' +
          '<div>SHARDS <span>' + info.shards + '/' + info.shardsTotal + '</span> · FALLS <span>' + info.falls + '</span></div>' +
          '<div>STAGE MEDALS <span>' + info.medals.join(' / ') + '</span></div>' +
          '<div>BEST SCORE <span>' + info.bestScore.toLocaleString() + '</span> · BEST COURSE <span>' + (info.bestTotal ? fmtTime(info.bestTotal) : '-') + '</span></div>';
      } else {
        stats.innerHTML =
          '<div>STAGE ' + (info.stageIndex + 1) + ' · ' + info.name + '</div>' +
          '<div>TIME <span>' + fmtTime(info.time) + '</span> (PAR ' + fmtTime(info.par) + ')' + (info.newBestTime && info.newBest ? ' <span class="newbest">NEW BEST</span>' : '') + '</div>' +
          '<div>MEDAL <span>' + info.medal + '</span></div>' +
          '<div>SHARDS <span>' + info.shards + '/' + info.shardsTotal + '</span> · FALLS <span>' + info.falls + '</span></div>' +
          '<div>STAGE BONUS <span>+' + info.bonus.toLocaleString() + '</span> · SCORE <span>' + info.score.toLocaleString() + '</span></div>';
      }
    }
    if (nextBtn) nextBtn.textContent = info.final ? "RUN COURSE AGAIN" : "NEXT STAGE";
    ov.classList.remove("hidden");
  }

  /* ------------------------------------------------------------------ *
   * Per-frame update
   * ------------------------------------------------------------------ */
  function update(dt) {
    if (!state.running || state.phase !== "run" || !level) return;
    if (NS.game3d.state.paused) return;
    dt = Math.min(Math.max(dt || 0.016, 0.001), 0.05);
    const E = NS.engine;
    state.time += dt;
    state.stageTime += dt;
    state.displayScore = lerp(state.displayScore, state.score, Math.min(1, dt * 9));
    state.dashCd = Math.max(0, state.dashCd - dt);
    state.slideCd = Math.max(0, state.slideCd - dt);
    state.spinT = Math.max(0, state.spinT - dt);
    state.landT = Math.max(0, state.landT - dt);
    state.boostCd = Math.max(0, state.boostCd - dt);
    state.wallCd = Math.max(0, state.wallCd - dt);
    state.camShake = Math.max(0, state.camShake - dt * 2.4);
    state.hintT += dt;
    if (state.flow > 0) state.flow = Math.max(0, state.flow - dt * 5.0);
    if (state.flow < 35) state.peakAwarded = false;
    if (state.spinT <= 0) state.spinYaw = 0;
    else state.spinYaw = (1 - state.spinT / SPIN_TIME) * TAU;

    updatePlatforms(dt);
    updateParticles(dt);

    /* --- look (pointer lock relative motion) --- */
    const mouse = E.input.mouse;
    const mdx = mouse.dx || 0, mdy = mouse.dy || 0;
    mouse.dx = 0; mouse.dy = 0;
    if (state.locked) {
      const sens = (E.settings.mouseSensitivity || 1) * 0.115;
      state.yaw -= mdx * sens;
      state.pitch -= mdy * sens * (E.settings.invertLookY ? -1 : 1);
      state.pitch = clamp(state.pitch, -60, 20);
    }
    const gp = E.input.gamepad;
    if (gp && gp.connected && gp.axes && gp.axes.length >= 4) {
      const lx = Math.abs(gp.axes[2]) > 0.22 ? gp.axes[2] : 0;
      const ly = Math.abs(gp.axes[3]) > 0.22 ? gp.axes[3] : 0;
      state.yaw -= lx * dt * 2.6;
      state.pitch = clamp(state.pitch - ly * dt * 1.7 * (E.settings.invertLookY ? -1 : 1), -60, 20);
    }

    /* --- input --- */
    const k = E.input.keys;
    let inX = ((k.KeyD || k.ArrowRight) ? 1 : 0) - ((k.KeyA || k.ArrowLeft) ? 1 : 0);
    let inZ = ((k.KeyW || k.ArrowUp) ? 1 : 0) - ((k.KeyS || k.ArrowDown) ? 1 : 0);
    if (gp && gp.connected && gp.axes && gp.axes.length >= 2) {
      const ax = Math.abs(gp.axes[0]) > 0.22 ? gp.axes[0] : 0;
      const ay = Math.abs(gp.axes[1]) > 0.22 ? gp.axes[1] : 0;
      inX += ax; inZ -= ay;
    }
    const rl = Math.hypot(inX, inZ);
    const wishLen = clamp(rl, 0, 1);
    let wishX = 0, wishZ = 0;
    if (rl > 1e-4) {
      const nx = inX / rl, nz = inZ / rl;
      const cy = state.yaw;
      const fx = -Math.sin(cy), fz = -Math.cos(cy), rx = Math.cos(cy), rz = -Math.sin(cy);
      wishX = fx * nz + rx * nx; wishZ = fz * nz + rz * nx;
    }
    const jumpPressed = E.consumeJustPressed("jump") || E.gamepadJustDown(0);
    const jumpHeld = E.isDown("jump") || !!k.Space || E.gamepadDown(0);
    let dashPressed = E.consumeJustPressed("dash") || E.gamepadJustDown(4);
    if (k.ShiftRight && E.input.justPressed && E.input.justPressed.ShiftRight) { dashPressed = true; E.input.justPressed.ShiftRight = false; }
    const resetPressed = E.consumeJustPressed("reload") || E.gamepadJustDown(3);
    state.crouchInput = !!(E.isDown("crouch") || k.ControlLeft || k.ControlRight || k.KeyX || k.KeyC || E.gamepadDown(6));
    state.dashPressed = dashPressed;

    if (resetPressed) { respawn(true); return; }

    if (state.mantleT > 0) {
      stepMantle(dt);
    } else {
      if (jumpPressed) state.jumpBuf = JUMP_BUF;
      let afterWallJump = false;
      if (state.wall) {
        if (jumpPressed) { wallJump(); afterWallJump = true; }
        else stepWall(dt, wishX, wishZ, wishLen);
      }
      if (!state.wall && !afterWallJump) {
        if (!state.onGround && state.wallCd <= 0 && state.jumpBuf <= 0 && state.dashT <= 0) {
          const w = findWall();
          if (w) tryEnterWall(w, wishX, wishZ, wishLen);
        }
        if (!state.wall) stepAirGround(dt, wishX, wishZ, wishLen, jumpHeld);
      }
    }

    /* --- facing + gait --- */
    const speedH = Math.hypot(state.vel[0], state.vel[2]);
    if (state.mantleT <= 0) {
      let wantYaw = state.faceYaw;
      if (state.wall && state.wallInfo) {
        const wi = state.wallInfo;
        wantYaw = Math.atan2(wi.tx * state.wallDir, -(wi.tz * state.wallDir));
      } else if (speedH > 45) {
        wantYaw = Math.atan2(state.vel[0], -state.vel[2]);
      }
      state.faceYaw = lerpAngle(state.faceYaw, wantYaw, 1 - Math.exp(-dt * 14));
    }
    if (state.onGround || state.wall) {
      const rate = state.wall ? 14.5 : 6.8 * clamp(speedH / RUN_SPEED, 0, 1.5) + (speedH > 10 ? 1.4 : 0);
      const prevStep = Math.floor(state.gait / Math.PI);
      state.gait += dt * rate;
      if (state.onGround && speedH > 150 && state.sliding <= 0 && Math.floor(state.gait / Math.PI) !== prevStep) {
        spawnParticles(state.pos[0], state.pos[1] + 1, state.pos[2], 2, { col: [0.52, 0.64, 0.76], spread: 26, up: 12, upJ: 14, size: 1.9, life: 0.24, alpha: 0.4, grav: 20 });
      }
    }

    /* --- camera shake from motion --- */
    if (state.onGround && state.mantleT <= 0) {
      const walkShake = clamp(speedH / RUN_SPEED, 0, 1.25);
      state.camShake = Math.max(state.camShake, 0.05 * walkShake + (speedH > 380 ? 0.08 : 0));
    } else if (state.wall) {
      state.camShake = Math.max(state.camShake, 0.14);
    }
    if (state.dashT > 0) state.camShake = Math.max(state.camShake, 0.42);
    if (state.sliding > 0) state.camShake = Math.max(state.camShake, 0.2);

    /* --- world interactions --- */
    updatePickups(dt);
    if (!state.running || state.phase !== "run") return;
    updateHint();
    if (state.pos[1] < level.def.killY) { respawn(false); return; }
    updateHud(false);
  }

  /* ------------------------------------------------------------------ *
   * Backdrop: skyline, cranes, traffic (built once per stage, cached)
   * ------------------------------------------------------------------ */
  function rngFrom(seed) {
    let s = (seed >>> 0) || 1;
    return function () { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
  }
  function buildSkyline(seed, span) {
    const rnd = rngFrom(seed * 7919 + 13);
    const winCols = [[1.0, 0.8, 0.48], [0.58, 0.86, 1.0], [1.0, 0.62, 0.42], [0.7, 0.95, 0.8]];
    const cols = [[0.035, 0.052, 0.078], [0.042, 0.06, 0.092], [0.03, 0.045, 0.068], [0.05, 0.07, 0.102], [0.038, 0.05, 0.074]];
    const towers = [];
    for (let i = 0; i < 46; i += 1) {
      const side = i % 2 === 0 ? 1 : -1;
      const x = side * (150 + rnd() * 620);
      const z = 170 - rnd() * (span + 360);
      const w = 54 + rnd() * 116, d = 54 + rnd() * 116;
      const tall = rnd() < 0.22;
      const top = tall ? 180 + rnd() * 200 : -150 + rnd() * 240;
      const base = -640;
      const col = cols[Math.floor(rnd() * cols.length)];
      const face = side > 0 ? -1 : 1;
      const faceX = x + face * (w * 0.5 + 1.0);
      const wins = [];
      const rows = tall ? 9 : 6, colsN = 4;
      for (let r = 0; r < rows; r += 1) {
        for (let c = 0; c < colsN; c += 1) {
          const roll = rnd();
          const jz = (rnd() - 0.5) * 4, jy = rnd() * 3;
          if (roll > 0.56) continue;
          const wz = z - d * 0.36 + (c / (colsN - 1)) * d * 0.72 + jz;
          const wy = top - 18 - r * (tall ? 21 : 19) - jy;
          if (wy < top - 210) continue;
          wins.push({ x: faceX, y: wy, z: wz, w: 5 + rnd() * 3.5, h: 6 + rnd() * 3, t: Math.floor(rnd() * 4), lit: roll < 0.28 ? 1 : 0.55 });
        }
      }
      towers.push({ x: x, z: z, w: w, d: d, base: base, h: top - base, top: top, col: col, wins: wins, antenna: tall && rnd() < 0.75, seed: rnd() });
    }
    /* low near blocks below the course edge for depth */
    for (let i = 0; i < 10; i += 1) {
      const side = i % 2 === 0 ? 1 : -1;
      const x = side * (118 + rnd() * 170);
      const z = 40 - rnd() * (span * 0.72);
      const w = 42 + rnd() * 52, d = 42 + rnd() * 52;
      const top = -130 - rnd() * 55;
      towers.push({ x: x, z: z, w: w, d: d, base: -640, h: top + 640, top: top, col: cols[Math.floor(rnd() * cols.length)], wins: [], antenna: false });
    }
    const traffic = [];
    for (let i = 0; i < 22; i += 1) {
      const col = rnd() < 0.5 ? 0 : (rnd() < 0.5 ? 1 : 2);
      traffic.push({ x: -230 + rnd() * 460, z: 140 - rnd() * (span + 200), sp: 60 + rnd() * 130, dir: rnd() < 0.5 ? 1 : -1, col: col, len: 8 + rnd() * 8 });
    }
    const cranes = [];
    for (let i = 0; i < 3; i += 1) {
      const side = i % 2 === 0 ? 1 : -1;
      cranes.push({ x: side * (190 + rnd() * 130), z: -120 - i * 420 - rnd() * 150, top: 250 + rnd() * 130, jib: 150 + rnd() * 70, swing: rnd() * TAU });
    }
    return { towers: towers, traffic: traffic, cranes: cranes, span: span, winCols: winCols, seed: seed };
  }

  function topBelow(x, z, fromY, maxDrop) {
    let best = null;
    const plats = level.plats;
    for (let i = 0; i < plats.length; i += 1) {
      const p = plats[i];
      if (p.state === "gone" || !p.active || p.type === "bar") continue;
      if (x < p.cx - p.w * 0.5 || x > p.cx + p.w * 0.5 || z < p.cz - p.d * 0.5 || z > p.cz + p.d * 0.5) continue;
      const top = p.cy;
      if (top > fromY || top < fromY - maxDrop) continue;
      if (best === null || top > best) best = top;
    }
    return best;
  }

  /* ------------------------------------------------------------------ *
   * Chase camera (third person) + render entry
   * ------------------------------------------------------------------ */
  function render() {
    const g3 = NS.game3d.state;
    const dt = clamp(g3.rdt || 0.016, 0.001, 0.05);
    const cam = g3.camera;
    if (!level) return;
    const E = NS.engine;
    const px = state.pos;
    const speedH = Math.hypot(state.vel[0], state.vel[2]);
    const speedK = clamp(speedH / RUN_SPEED, 0, 1.5);
    const grounded = state.onGround && state.mantleT <= 0 && state.sliding <= 0;
    const runK = grounded ? clamp(speedK, 0, 1.2) : 0;
    const calm = E.settings.reduceMotion ? 0.35 : 1;
    const pr = state.pitch * DEG;
    const dir = [-Math.sin(state.yaw) * Math.cos(pr), Math.sin(pr), -Math.cos(state.yaw) * Math.cos(pr)];
    const rgt = [Math.cos(state.yaw), 0, -Math.sin(state.yaw)];
    const right0 = normv(crossv(dir, [0, 1, 0]));
    const up0 = normv(crossv(right0, dir));
    const focus = [
      px[0] + state.vel[0] * 0.020,
      px[1] + 41 - (state.crouch || 0) * 19 + (state.sliding > 0 ? -3 : 0),
      px[2] + state.vel[2] * 0.020
    ];
    const dist = CAM_DIST + Math.min(1.25, speedK) * 12 + (state.dashT > 0 ? 15 : 0) - (state.crouch || 0) * 16;
    const shk = calm * clamp(state.camShake, 0, 1.25);
    const t = state.time;
    const jY = (Math.sin(t * 83.1) * 0.6 + Math.sin(t * 127.7 + 1.3) * 0.4) * shk * 5.2;
    const jX = (Math.sin(t * 71.3 + 0.7) * 0.6 + Math.sin(t * 109.1) * 0.4) * shk * 4.2;
    const bobY = Math.sin(state.gait * 2) * 1.6 * runK * calm;
    const bobX = Math.cos(state.gait) * 1.3 * runK * calm;
    const swayX = Math.sin(state.gait) * 0.75 * runK * calm;
    const desired = [
      focus[0] - dir[0] * dist + right0[0] * (bobX + jX + swayX) + up0[0] * (bobY + jY),
      focus[1] - dir[1] * dist + right0[1] * (bobX + jX + swayX) + up0[1] * (bobY + jY),
      focus[2] - dir[2] * dist + right0[2] * (bobX + jX + swayX) + up0[2] * (bobY + jY)
    ];
    /* keep the camera above decks so it never sinks into the floor */
    const floor = topBelow(desired[0], desired[2], desired[1] + 70, 110);
    if (floor !== null && desired[1] < floor + 20) desired[1] = floor + 20;
    if (!state.camInit) { state.camPos = desired.slice(); state.camAim = focus.slice(); state.camInit = true; state.camRoll = 0; }
    const kPos = 1 - Math.exp(-dt * 11.5), kAim = 1 - Math.exp(-dt * 17);
    for (let i = 0; i < 3; i += 1) {
      state.camPos[i] = lerp(state.camPos[i], desired[i], kPos);
      state.camAim[i] = lerp(state.camAim[i], focus[i], kAim);
    }
    /* camera roll: lean into wall-runs, slides, dashes + shake wobble */
    let rollT = 0;
    if (state.wall && state.wallInfo) {
      const wi = state.wallInfo;
      rollT += -(wi.nx * rgt[0] + wi.nz * rgt[2]) * 0.17;
    }
    if (state.sliding > 0) rollT += 0.025;
    if (state.dashT > 0) rollT += 0.035 * (state.dashDir[0] * rgt[0] + state.dashDir[1] * rgt[2] + 0.5);
    if (state.spinT > 0) rollT += Math.sin(state.spinYaw) * 0.05;
    rollT += Math.sin(t * 64) * shk * 0.05;
    state.camRoll = lerp(state.camRoll, rollT, 1 - Math.exp(-dt * 9));
    const cr = Math.cos(state.camRoll), sr = Math.sin(state.camRoll);
    cam.up = [up0[0] * cr + right0[0] * sr, up0[1] * cr + right0[1] * sr, up0[2] * cr + right0[2] * sr];
    /* FOV kick with speed and moves */
    const baseFov = E.settings.fov || 78;
    const fovT = baseFov + Math.min(1.3, speedK) * 4.5 + (state.dashT > 0 ? 11 : 0) + (state.sliding > 0 ? 4 : 0) + (state.wall ? 6 : 0) + (state.mantleT > 0 ? -3 : 0) + shk * 2.5;
    state.fov = lerp(state.fov || baseFov, fovT, 1 - Math.exp(-dt * 8));
    cam.eye = state.camPos;
    cam.target = state.camAim;
    cam.fov = state.fov;
    const cv = document.getElementById("glCanvas");
    const aspect = cv ? cv.width / Math.max(1, cv.height) : 16 / 9;
    cam.aspect = aspect;
    cam.far = 3200;
    drawScene(cam, aspect, state.fov, dt);
  }

  /* Fixed play view for SKYWAY PARKOUR: the quality preset never changes how
     far you can see. A round area of radius VIEW_R scene units around the
     runner is always drawn and lit; fog only softens its far edge. The WHOLE
     route is therefore readable at every preset (the old code shrank the
     view and fog distance with the preset, which could hide everything but
     the nearest roof). */
  const VIEW_R = 1150;
  function drawScene(cam, aspect, fov, dt) {
    const G = C().geo;
    const minimal = C().qMinimal(), broke = C().qBroke();
    cam.far = 3200;
    G.setLights(cam, { sun: [-0.34, 0.62, 0.70], fog: [0.018, 0.04, 0.072], near: VIEW_R * 0.72, far: VIEW_R * 1.5 });
    G.drawSky(cam, aspect, fov);
    G.drawStars(cam, aspect, fov);
    G.drawDisc(cam, aspect, fov, 0.52, 0.3, 0.11, [0.4, 0.62, 0.92], 0.16, 14);
    G.drawDisc(cam, aspect, fov, 0.52, 0.3, 0.072, [0.74, 0.86, 1.0], 0.9, 14);
    drawBackdrop(skyCache[level.def.id], cam, VIEW_R, minimal, broke);
    const plats = level.plats;
    for (let i = 0; i < plats.length; i += 1) {
      const p = plats[i];
      if (!G.inView(p.cx, p.cy - p.h * 0.5, p.cz, Math.max(p.w, p.d) * 0.75 + p.h)) continue;
      drawPlatform(p, minimal, broke);
    }
    drawFinish(level.finish, minimal, broke);
    for (let i = 0; i < level.checkpoints.length; i += 1) {
      const cp = level.checkpoints[i];
      if (G.inView(cp.x, cp.y + 34, cp.z, 44)) drawCheckpoint(cp, i, minimal);
    }
    for (let i = 0; i < level.shards.length; i += 1) {
      const s = level.shards[i];
      if (!s.taken && G.inView(s.x, s.y, s.z, 28)) drawShard(s, minimal);
    }
    drawParticles(minimal);
    drawTrail();
    drawShadow(minimal);
    drawHero(minimal);
    drawSpeedLines(minimal);
  }

  function drawBackdrop(sky, cam, far, minimal, broke) {
    if (!sky) return;
    const G = C().geo;
    const t = state.time;
    const eye = cam.eye;
    const towers = sky.towers;
    for (let i = 0; i < towers.length; i += 1) {
      const tw = towers[i];
      if (!G.inView(tw.x, tw.top - tw.h * 0.4, tw.z, Math.max(tw.w, tw.d) * 0.75 + 60)) continue;
      let col = tw.col;
      const dz = Math.abs(tw.z - eye[2]);
      if (dz > far * 0.5) { const dk = 0.82; col = [col[0] * dk, col[1] * dk, col[2] * dk]; }
      G.boxS(tw.x, tw.base + tw.h * 0.5, tw.z, tw.w, tw.h, tw.d, col, 0, 1);
      if (!broke) G.boxS(tw.x, tw.top + 1.5, tw.z, tw.w + 3, 3, tw.d + 3, [col[0] * 1.6, col[1] * 1.6, col[2] * 1.7], 0, 1);
      if (tw.antenna) {
        G.boxS(tw.x, tw.top + 26, tw.z, 3, 50, 3, col, 0, 1);
        const blink = 0.55 + 0.45 * Math.sin(t * 2.6 + tw.seed * 20);
        G.boxS(tw.x, tw.top + 53, tw.z, 4.6, 4.6, 4.6, [1.0, 0.25, 0.2], 1.3 * blink, 0.95);
      }
      if (!minimal) {
        for (let wi = 0; wi < tw.wins.length; wi += 1) {
          const wn = tw.wins[wi];
          const wc = sky.winCols[wn.t] || sky.winCols[0];
          G.obb([wn.x, wn.y, wn.z], [0, 0, 1], [0, 1, 0], [1, 0, 0], wn.w, wn.h, 1.2, wc, 1.05 + 0.25 * wn.lit, wn.lit);
        }
      }
    }
    /* construction cranes on the horizon */
    if (!broke && sky.cranes) {
      for (let i = 0; i < sky.cranes.length; i += 1) {
        const cr = sky.cranes[i];
        if (!G.inView(cr.x, cr.top, cr.z, 260)) continue;
        const sw = Math.sin(t * 0.12 + cr.swing) * 0.8;
        const steel = [0.10, 0.13, 0.17];
        G.boxS(cr.x, (cr.top - 520) * 0.5, cr.z, 9, cr.top + 520, 9, steel, 0, 1);
        const jx = Math.cos(sw) * cr.jib, jz = Math.sin(sw) * cr.jib;
        G.segBox([cr.x - jx, cr.top - 4, cr.z - jz], [cr.x + jx, cr.top, cr.z + jz], 5.5, 5.5, [0.12, 0.16, 0.2], 0, 1, 1.5);
        G.boxS(cr.x, cr.top + 6, cr.z, 12, 12, 12, [0.14, 0.18, 0.22], 0, 1);
        G.boxS(cr.x, cr.top + 20, cr.z, 3, 26, 3, steel, 0, 1);
        const hookY = cr.top - 62 - 26 * Math.sin(t * 0.5 + cr.swing);
        G.boxS(cr.x + jx * 0.86, hookY, cr.z + jz * 0.86, 5, 5, 5, [1.0, 0.72, 0.3], 1.1, 0.95);
        const blink = 0.5 + 0.5 * Math.sin(t * 3.1 + i);
        G.boxS(cr.x + jx, cr.top + 5, cr.z + jz, 4.5, 4.5, 4.5, [1.0, 0.28, 0.22], 1.3 * blink, 0.95);
        G.boxS(cr.x, cr.top + 35, cr.z, 4.5, 4.5, 4.5, [1.0, 0.28, 0.22], 1.3 * (1 - blink * 0.7), 0.95);
      }
    }
    /* street traffic far below */
    if (!minimal) {
      const span = sky.span + 320;
      for (let i = 0; i < sky.traffic.length; i += 1) {
        const tr = sky.traffic[i];
        const z = 150 - ((((tr.z - 150 + tr.dir * tr.sp * t) % span) + span) % span);
        if (!G.inView(tr.x, -430, z, 40)) continue;
        const c = tr.col === 0 ? [1.0, 0.9, 0.78] : (tr.col === 1 ? [1.0, 0.28, 0.22] : [1.0, 0.7, 0.32]);
        G.boxS(tr.x, -430, z, 4, 2, tr.len, c, 1.46, 1);
      }
    }
  }

  /* ------------------------------------------------------------------ *
   * Course props: decks, bars, wall-run walls, boost pads, crumble
   * ------------------------------------------------------------------ */
  function drawPlatform(p, minimal, broke) {
    const G = C().geo;
    const t = state.time;
    if (p.type === "wallrun") { drawWallrun(p, minimal, broke); return; }
    if (p.type === "bar") { drawBar(p, minimal); return; }
    const top = p.cy, h = p.h, cx = p.cx + p.shakeX, cz = p.cz + p.shakeZ;
    if (p.state === "gone" || !p.active) {
      if (p.type === "crumble") {
        const k = clamp(1 - p.respawnT / CRUMBLE_RESPAWN, 0, 1);
        const a = 0.1 + 0.22 * k + 0.05 * Math.sin(t * 14);
        G.boxS(p.x, p.y - 0.4, p.z, p.w - 6, 0.8, p.d - 6, [1.0, 0.42, 0.3], 1.1, a);
        G.boxS(p.x, p.y - 1.0, p.z, p.w, 1.6, p.d, [0.5, 0.2, 0.16], 0.85, a * 0.6);
      }
      return;
    }
    const w = p.w, d = p.d;
    let body = [0.062, 0.092, 0.128], plate = [0.092, 0.132, 0.176], trim = [0.30, 0.92, 1.0], trimE = 0.85;
    if (p.type === "move") { body = [0.07, 0.088, 0.118]; plate = [0.105, 0.13, 0.17]; trim = [1.0, 0.72, 0.28]; trimE = 0.95; }
    else if (p.type === "crumble") { body = [0.14, 0.08, 0.066]; plate = [0.2, 0.12, 0.096]; trim = [1.0, 0.38, 0.25]; trimE = 0.9; }
    else if (p.type === "boost") { body = [0.052, 0.115, 0.1]; plate = [0.07, 0.165, 0.14]; trim = [0.32, 1.0, 0.62]; trimE = 1.05; }
    const dark = [body[0] * 0.7, body[1] * 0.7, body[2] * 0.72];

    /* main slab + top plate */
    G.boxS(cx, top - h * 0.5, cz, w, h, d, body, 0, 1);
    G.boxS(cx, top + 0.18, cz, w - 2.4, 0.5, d - 2.4, plate, 0, 1);
    /* glowing rim strips on all four edges */
    G.boxS(cx, top - 1.1, cz - d * 0.5 + 0.7, w - 1.6, 1.3, 1.4, trim, trimE, 0.9);
    G.boxS(cx, top - 1.1, cz + d * 0.5 - 0.7, w - 1.6, 1.3, 1.4, trim, trimE, 0.9);
    G.boxS(cx - w * 0.5 + 0.7, top - 1.1, cz, 1.4, 1.3, d - 1.6, trim, trimE, 0.9);
    G.boxS(cx + w * 0.5 - 0.7, top - 1.1, cz, 1.4, 1.3, d - 1.6, trim, trimE, 0.9);
    /* corner bumper lights */
    if (!minimal) {
      for (let i = 0; i < 4; i += 1) {
        const bx = cx + (i % 2 ? 1 : -1) * (w * 0.5 - 3.2), bz = cz + (i < 2 ? -1 : 1) * (d * 0.5 - 3.2);
        G.boxS(bx, top + 0.12, bz, 3.2, 1.2, 3.2, trim, 1.15, 0.95);
      }
    }
    /* deck seams */
    if (!minimal && !broke) {
      const seam = [plate[0] * 0.6, plate[1] * 0.6, plate[2] * 0.62];
      const rows = Math.max(1, Math.round(d / 26));
      for (let i = 1; i < rows; i += 1) G.boxS(cx, top + 0.45, cz - d * 0.5 + (i / rows) * d, w - 5, 0.1, 0.9, seam, 0, 0.9);
      const colsN = Math.max(1, Math.round(w / 30));
      for (let i = 1; i < colsN; i += 1) G.boxS(cx - w * 0.5 + (i / colsN) * w, top + 0.45, cz, 0.9, 0.1, d - 5, seam, 0, 0.9);
    }
    /* under-structure: cross beams and a pylon down into the fog */
    if (!broke) {
      if (d > 30) {
        G.boxS(cx, top - h - 2.2, cz - d * 0.27, w * 0.86, 3.2, 3.6, dark, 0, 1);
        G.boxS(cx, top - h - 2.2, cz + d * 0.27, w * 0.86, 3.2, 3.6, dark, 0, 1);
      }
      if (w > 30) {
        G.boxS(cx - w * 0.27, top - h - 3.6, cz, 3.6, 3.2, d * 0.86, dark, 0, 1);
        G.boxS(cx + w * 0.27, top - h - 3.6, cz, 3.6, 3.2, d * 0.86, dark, 0, 1);
      }
      if (w * d > 3600) {
        G.boxS(cx, top - h - 42, cz, 10, 80, 10, dark, 0, 1);
        G.boxS(cx, top - h - 84, cz, 20, 4, 20, dark, 0, 1);
      }
    }

    if (p.type === "move") {
      const pulse = 0.65 + 0.35 * Math.sin(t * 5 + p.id);
      const m = p.move || {};
      const alongZ = Math.abs(m.az || 0) > Math.abs(m.ax || 0);
      const dc = [1.0, 0.74, 0.3];
      /* guide lights in two rows along the travel axis */
      for (let i = 0; i < 3; i += 1) {
        const off = (i - 1) * 0.26;
        if (alongZ) {
          G.boxS(cx - w * 0.24, top + 0.58, cz + off * d, 1.8, 0.35, d * 0.16, dc, 1.0 * pulse, 0.85);
          G.boxS(cx + w * 0.24, top + 0.58, cz + off * d, 1.8, 0.35, d * 0.16, dc, 1.0 * pulse, 0.85);
        } else {
          G.boxS(cx + off * w, top + 0.58, cz - d * 0.24, w * 0.16, 0.35, 1.8, dc, 1.0 * pulse, 0.85);
          G.boxS(cx + off * w, top + 0.58, cz + d * 0.24, w * 0.16, 0.35, 1.8, dc, 1.0 * pulse, 0.85);
        }
      }
      if (!minimal) {
        for (let i = 0; i < 4; i += 1) {
          const bx = cx + (i % 2 ? 1 : -1) * (w * 0.5 - 4), bz = cz + (i < 2 ? -1 : 1) * (d * 0.5 - 4);
          G.boxS(bx, top + 4.5, bz, 2.2, 9, 2.2, dark, 0, 1);
          G.boxS(bx, top + 10.2, bz, 3.8, 3.8, 3.8, [1.0, 0.72, 0.28], 1.25 * pulse, 0.95);
        }
      }
    } else if (p.type === "crumble") {
      const j = 0.5 + 0.5 * Math.sin(t * 17 + p.id * 2);
      const crack = [0.035, 0.022, 0.02];
      const rot = 0.55 + p.id * 0.41;
      const ca = Math.cos(rot), sa = Math.sin(rot);
      G.obb([cx - w * 0.08, top + 0.48, cz], [ca, 0, sa], [0, 1, 0], [-sa, 0, ca], w * 0.62, 0.14, 1.8, crack, 0, 0.9);
      G.obb([cx + w * 0.16, top + 0.48, cz + d * 0.08], [sa, 0, -ca], [0, 1, 0], [ca, 0, sa], w * 0.38, 0.14, 1.5, crack, 0, 0.9);
      G.obb([cx - w * 0.06, top + 0.48, cz - d * 0.17], [ca, 0, sa], [0, 1, 0], [-sa, 0, ca], w * 0.34, 0.14, 1.3, crack, 0, 0.85);
      G.boxS(cx - w * 0.5 + 3.4, top + 0.2, cz - d * 0.5 + 3.4, 4.2, 1.2, 4.2, [1.0, 0.38, 0.25], 0.85 + 0.55 * j, 0.95);
      G.boxS(cx + w * 0.5 - 3.4, top + 0.2, cz + d * 0.5 - 3.4, 4.2, 1.2, 4.2, [1.0, 0.38, 0.25], 0.85 + 0.55 * j, 0.95);
    } else if (p.type === "boost") {
      const push = p.push || [0, -1];
      const px = push[0], pz = push[1];
      const perpX = -pz, perpZ = px;
      const pulse = 0.6 + 0.4 * Math.sin(t * 7 + p.id);
      const gc = [0.32, 1.0, 0.62];
      G.boxS(cx, top + 0.5, cz - d * 0.5 + 4, w - 10, 0.3, 1.6, gc, 1.05 * pulse, 0.9);
      G.boxS(cx, top + 0.5, cz + d * 0.5 - 4, w - 10, 0.3, 1.6, gc, 1.05 * pulse, 0.9);
      G.boxS(cx - w * 0.5 + 4, top + 0.5, cz, 1.6, 0.3, d - 10, gc, 1.05 * pulse, 0.9);
      G.boxS(cx + w * 0.5 - 4, top + 0.5, cz, 1.6, 0.3, d - 10, gc, 1.05 * pulse, 0.9);
      for (let k = 0; k < 3; k += 1) {
        const off = -15 + k * 15;
        const bx = cx + px * off, bz = cz + pz * off;
        const tip = [bx + px * 6, top + 0.62, bz + pz * 6];
        const a1 = [bx - px * 2 + perpX * 11, top + 0.62, bz - pz * 2 + perpZ * 11];
        const a2 = [bx - px * 2 - perpX * 11, top + 0.62, bz - pz * 2 - perpZ * 11];
        const em = 1.0 + 0.45 * (((t * 2.2 + k * 0.15) % 1));
        G.segBox(a1, tip, 1.4, 2.4, gc, em, 0.95);
        G.segBox(a2, tip, 1.4, 2.4, gc, em, 0.95);
      }
      if (!minimal) {
        for (let k = 0; k < 3; k += 1) {
          const bob = (t * 1.5 + k * 0.33) % 1;
          G.boxS(cx + px * (k - 1) * 15, top + 16 + bob * 28, cz + pz * (k - 1) * 15, 5.5, 5.5, 5.5, gc, 1.3, 0.8 * (1 - bob));
        }
      }
    }
  }

  function drawWallrun(p, minimal, broke) {
    const G = C().geo;
    const t = state.time;
    const cx = p.cx, cz = p.cz, top = p.cy, bot = p.cy - p.h, h = p.h;
    const body = [0.06, 0.088, 0.124], plate = [0.085, 0.12, 0.165];
    G.boxS(cx, top - h * 0.5, cz, p.w, h, p.d, body, 0, 1);
    const alongZ = p.w <= p.d;
    let nx = 0, nz = 0, faceX = cx, faceZ = cz;
    if (alongZ) { nx = cx >= 0 ? -1 : 1; faceX = cx + nx * (p.w * 0.5); }
    else { nz = cz >= 0 ? -1 : 1; faceZ = cz + nz * (p.d * 0.5); }
    const fx = faceX + nx * 0.5, fz = faceZ + nz * 0.5;
    const ecol = [0.32, 0.95, 1.0];
    if (alongZ) {
      G.boxS(fx, top - h * 0.5, cz, 1.0, h - 6, p.d - 10, plate, 0, 1);
      G.boxS(cx, top + 1.0, cz, p.w + 2, 2.4, p.d + 2, plate, 0, 1);
      G.boxS(fx + nx * 0.7, top - 3, cz, 1.6, 2.2, p.d - 4, ecol, 1.5, 0.9);
      G.boxS(fx + nx * 0.7, bot + 3, cz, 1.6, 2.2, p.d - 4, ecol, 1.5, 0.9);
      G.boxS(faceX + nx * 0.4, top - h * 0.5, cz - p.d * 0.5 + 1.2, 1.2, h - 4, 1.8, ecol, 1.15, 0.9);
      G.boxS(faceX + nx * 0.4, top - h * 0.5, cz + p.d * 0.5 - 1.2, 1.2, h - 4, 1.8, ecol, 1.15, 0.9);
    } else {
      G.boxS(cx, top - h * 0.5, fz, p.w - 10, h - 6, 1.0, plate, 0, 1);
      G.boxS(cx, top + 1.0, cz, p.w + 2, 2.4, p.d + 2, plate, 0, 1);
      G.boxS(cx, top - 3, fz + nz * 0.7, p.w - 4, 2.2, 1.6, ecol, 1.5, 0.9);
      G.boxS(cx, bot + 3, fz + nz * 0.7, p.w - 4, 2.2, 1.6, ecol, 1.5, 0.9);
      G.boxS(cx - p.w * 0.5 + 1.2, top - h * 0.5, faceZ + nz * 0.4, 1.8, h - 4, 1.2, ecol, 1.15, 0.9);
      G.boxS(cx + p.w * 0.5 - 1.2, top - h * 0.5, faceZ + nz * 0.4, 1.8, h - 4, 1.2, ecol, 1.15, 0.9);
    }
    if (minimal) return;
    /* glowing ribs + rising energy bands = "you can run here" cue */
    const ribs = alongZ ? Math.max(2, Math.floor(p.d / 44)) : Math.max(2, Math.floor(p.w / 44));
    for (let i = 0; i <= ribs; i += 1) {
      const k = -0.5 + i / ribs;
      if (alongZ) G.boxS(fx + nx * 0.9, top - h * 0.5, cz + k * (p.d - 14), 1.2, h - 12, 1.8, [0.16, 0.45, 0.55], 0.7, 0.85);
      else G.boxS(cx + k * (p.w - 14), top - h * 0.5, fz + nz * 0.9, 1.8, h - 12, 1.2, [0.16, 0.45, 0.55], 0.7, 0.85);
    }
    const bands = broke ? 3 : 6;
    for (let i = 0; i < bands; i += 1) {
      const u = (t * 0.42 + i / bands) % 1;
      const yy = bot + 10 + u * (h - 22);
      if (alongZ) G.boxS(fx + nx * 1.2, yy, cz, 1.0, 3.4, p.d - 20, ecol, 1.5, 0.72);
      else G.boxS(cx, yy, fz + nz * 1.2, p.w - 20, 3.4, 1.0, ecol, 1.5, 0.72);
    }
  }

  function drawBar(p, minimal) {
    const G = C().geo;
    const t = state.time;
    const top = p.cy, bot = p.cy - p.h, cz = p.cz, cx = p.cx;
    G.boxS(cx, top - p.h * 0.5, cz, p.w + 4, p.h + 3, p.d + 3, [0.07, 0.08, 0.1], 0, 1);
    const seg = 7.5;
    const n = Math.max(2, Math.floor((p.w - 8) / seg));
    for (let i = 0; i < n; i += 1) {
      const x = cx - (n - 1) * seg * 0.5 + i * seg;
      const col = i % 2 ? [1.0, 0.74, 0.24] : [0.95, 0.25, 0.22];
      const em = 0.82 + 0.12 * Math.sin(t * 5 + i);
      G.boxS(x, top - p.h * 0.5, cz - p.d * 0.5 - 0.4, seg * 0.86, p.h - 1.5, 0.9, col, em, 0.95);
      G.boxS(x, top - p.h * 0.5, cz + p.d * 0.5 + 0.4, seg * 0.86, p.h - 1.5, 0.9, col, em, 0.95);
    }
    G.boxS(cx, top - p.h * 0.5, cz - p.d * 0.5 - 0.7, 3, 3, 1.2, [0.32, 0.95, 1.0], 1.3, 0.9);
    G.boxS(cx, bot - 0.4, cz, p.w - 6, 0.6, 1.4, [0.32, 0.95, 1.0], 1.05, 0.8);
  }

  function drawFinish(f, minimal, broke) {
    const G = C().geo;
    const t = state.time;
    const x = f.x, y = f.y, z = f.z, w = f.w, h = f.h;
    const metal = [0.07, 0.095, 0.13], dark = [0.04, 0.055, 0.08];
    const gc = [0.32, 1.0, 0.74];
    for (let s = -1; s <= 1; s += 2) {
      const px = x + s * (w * 0.5 + 5);
      G.boxS(px, y + h * 0.5, z, 9, h, 11, metal, 0, 1);
      G.boxS(px, y + 4, z, 13, 8, 15, dark, 0, 1);
      G.boxS(px - s * 4.9, y + h * 0.5, z, 1.4, h - 10, 3.2, gc, 1.15 + 0.2 * Math.sin(t * 4), 0.92);
      G.boxS(px, y + h + 5, z, 9, 5, 11, dark, 0, 1);
    }
    G.boxS(x, y + h + 6, z, w + 26, 8, 12, metal, 0, 1);
    G.boxS(x, y + h + 1.2, z - 0.5, w + 2, 1.6, 3, gc, 1.2, 0.9);
    const zf = z + 1.5;
    const x0 = x - w * 0.5 + 1, x1 = x + w * 0.5 - 1, y0 = y + 4, y1 = y + h;
    const pulse = 0.5 + 0.5 * Math.sin(t * 2.4);
    G.quadN([x0, y0, zf], [x1, y0, zf], [x1, y1, zf], [x0, y1, zf], gc, [0, 0, 1], 1.45, 0.14 + 0.05 * pulse);
    G.quadN([x0 + 7, y0, zf - 0.4], [x1 - 7, y0, zf - 0.4], [x1 - 7, y1 - 7, zf - 0.4], [x0 + 7, y1 - 7, zf - 0.4], [0.62, 1.0, 0.9], [0, 0, 1], 1.45, 0.08 + 0.05 * (1 - pulse));
    if (!minimal) {
      for (let i = 0; i < 5; i += 1) {
        const u = (t * 0.5 + i / 5) % 1;
        G.boxS(x, y0 + u * (y1 - y0), zf + 0.4, w - 8, 1.2, 0.8, [0.6, 1.0, 0.88], 1.5, 0.32 * Math.sin(u * Math.PI));
      }
    }
    G.boxS(x, y + 0.6, z, w + 4, 0.6, 9, gc, 0.7 + 0.3 * pulse, 0.55);
    for (let i = 0; i < 3; i += 1) {
      const yb = y + h + 17 + i * 9 + Math.sin(t * 3 + i) * 1.5;
      G.boxS(x - 14, yb, z, 10, 3, 4, gc, 1.25, 0.75 - i * 0.18);
      G.boxS(x + 14, yb, z, 10, 3, 4, gc, 1.25, 0.75 - i * 0.18);
    }
    if (!broke) {
      G.boxS(x - w * 0.5 - 24, y + 16, z, 2.5, 32, 2.5, dark, 0, 1);
      G.boxS(x - w * 0.5 - 24, y + 34, z, 5.5, 5.5, 5.5, gc, 1.3, 0.95);
      G.boxS(x + w * 0.5 + 24, y + 16, z, 2.5, 32, 2.5, dark, 0, 1);
      G.boxS(x + w * 0.5 + 24, y + 34, z, 5.5, 5.5, 5.5, gc, 1.3, 0.95);
    }
  }

  function drawCheckpoint(cp, idx, minimal) {
    const G = C().geo;
    const t = state.time;
    const x = cp.x, y = cp.y, z = cp.z;
    const active = cp.active;
    const col = active ? [0.32, 0.95, 1.0] : [1.0, 0.72, 0.28];
    const em = active ? 1.15 : 0.8 + 0.15 * Math.sin(t * 3 + idx);
    const metal = [0.075, 0.1, 0.135];
    G.cylAB([x, y, z], [x, y + 3, z], 9, 7, 8, metal, 0, 1);
    G.segBox([x, y + 3, z], [x, y + 40, z], 3.2, 3.2, metal, 0, 1, 0);
    const rad = 17, cyy = y + 47, segs = 12, spin = t * (active ? 0.6 : 0.25);
    for (let i = 0; i < segs; i += 1) {
      if (i % 3 === 1) continue;
      const a0 = (i / segs) * TAU + spin, a1 = ((i + 1) / segs) * TAU + spin;
      G.segBox([x + Math.cos(a0) * rad, cyy + Math.sin(a0) * rad, z], [x + Math.cos(a1) * rad, cyy + Math.sin(a1) * rad, z], 2.4, 2.4, col, em, 0.95);
    }
    G.obb([x, cyy + Math.sin(t * 2.4 + idx) * 2, z], [1, 0, 0], [0, 1, 0], [0, 0, 1], 7, 7, 7, col, 1.2, 0.9);
    const r2 = 13 + (cp.pulse > 0 ? (1 - cp.pulse) * 22 : 0);
    for (let i = 0; i < 8; i += 1) {
      const a0 = (i / 8) * TAU, a1 = ((i + 0.6) / 8) * TAU;
      G.segBox([x + Math.cos(a0) * r2, y + 1.2, z + Math.sin(a0) * r2], [x + Math.cos(a1) * r2, y + 1.2, z + Math.sin(a1) * r2], 1.2, 1.6, col, em, active ? 0.8 : 0.55);
    }
    if (active && !minimal) {
      G.quadN([x - 8, y + 2, z], [x + 8, y + 2, z], [x + 8, y + 70, z], [x - 8, y + 70, z], col, [0, 0, 1], 1.45, 0.1 + 0.04 * Math.sin(t * 4));
    }
  }

  function drawShard(s, minimal) {
    const G = C().geo;
    const t = state.time;
    const bob = Math.sin(t * 2.6 + s.i * 1.3) * 4;
    const x = s.x, y = s.y + bob, z = s.z;
    const gold = [1.0, 0.82, 0.34];
    const pulse = 0.75 + 0.25 * Math.sin(t * 5 + s.i);
    G.cylAB([x, y + 10, z], [x, y, z], 0.4, 5.2, 4, gold, 1.45, 1);
    G.cylAB([x, y, z], [x, y - 10, z], 5.2, 0.4, 4, gold, 1.3, 1);
    G.obb([x, y, z], [1, 0, 0], [0, 1, 0], [0, 0, 1], 3.4, 3.4, 3.4, [1, 0.95, 0.7], 1.45, 0.95);
    if (!minimal) {
      const r = 11 + 1.5 * pulse;
      for (let i = 0; i < 4; i += 1) {
        const a = t * 1.8 + i * TAU / 4 + s.i;
        G.boxS(x + Math.cos(a) * r, y, z + Math.sin(a) * r, 1.8, 1.8, 1.8, [1.0, 0.9, 0.6], 1.45, 0.6);
      }
    }
  }

  function drawParticles(minimal) {
    const G = C().geo;
    const list = state.particles;
    const maxDraw = minimal ? 60 : 170;
    const start = Math.max(0, list.length - maxDraw);
    for (let i = start; i < list.length; i += 1) {
      const p = list[i];
      const k = clamp(p.life / p.max, 0, 1);
      const sz = p.size * (0.35 + 0.65 * k);
      G.obb([p.x, p.y, p.z], [1, 0, 0], [0, 1, 0], [0, 0, 1], sz, sz, sz, p.col, p.emis, p.alpha * Math.min(1, k * 1.6));
    }
  }

  function drawTrail() {
    const G = C().geo;
    const tr = state.trail;
    for (let i = 0; i < tr.length; i += 1) {
      const g = tr[i];
      const k = clamp(g.life / 0.22, 0, 1);
      const fw = [Math.sin(g.yaw), 0, -Math.cos(g.yaw)];
      const rr = [Math.cos(g.yaw), 0, Math.sin(g.yaw)];
      const a = 0.3 * k;
      G.obb([g.x, g.y + 42, g.z], rr, [0, 1, 0], fw, 17, 30, 10, [0.25, 0.9, 1.0], 1.45, a);
      G.obb([g.x, g.y + 60, g.z], rr, [0, 1, 0], fw, 10, 11, 10, [0.25, 0.9, 1.0], 1.45, a);
    }
  }

  function drawSpeedLines(minimal) {
    if (minimal) return;
    const dashing = state.dashT > 0, walling = !!state.wall;
    if (!dashing && !walling) return;
    const G = C().geo;
    const px = state.pos;
    const t = state.time;
    const col = [0.55, 0.95, 1.0];
    for (let i = 0; i < 5; i += 1) {
      const a = (i * 2.3 + t * 9) % TAU;
      const ox = Math.cos(a) * 22, oy = 14 + (i * 13) % 46, oz = Math.sin(a) * 22;
      const L = (dashing ? 46 : 28) + (i % 3) * 10;
      let dx = -state.vel[0], dy = -state.vel[1] * 0.4, dz = -state.vel[2];
      const dl = Math.hypot(dx, dy, dz) || 1;
      dx /= dl; dy /= dl; dz /= dl;
      G.segBox([px[0] + ox, px[1] + oy, px[2] + oz], [px[0] + ox + dx * L, px[1] + oy + dy * L, px[2] + oz + dz * L], 0.9, 0.9, col, 1.45, dashing ? 0.5 : 0.32);
    }
  }

  function drawShadow(minimal) {
    const g = state.onGround && state.ground ? state.ground : null;
    if (!g) return;
    const px = state.pos[0], pz = state.pos[2];
    if (px < g.cx - g.w * 0.5 - 4 || px > g.cx + g.w * 0.5 + 4 || pz < g.cz - g.d * 0.5 - 4 || pz > g.cz + g.d * 0.5 + 4) return;
    const G = C().geo;
    const y = g.cy + 0.52;
    const cr = 0.55, cs = Math.cos(cr), sn = Math.sin(cr);
    G.obb([px, y, pz], [cs, 0, sn], [0, 1, 0], [-sn, 0, cs], 24, 0.12, 24, [0.0, 0.012, 0.024], 0, 0.55);
    G.obb([px, y + 0.05, pz], [1, 0, 0], [0, 1, 0], [0, 0, 1], 15, 0.12, 15, [0.0, 0.012, 0.024], 0, 0.5);
    if (!minimal && state.wall) {
      /* contact glow on the lit wall while wall-running */
      const wi = state.wallInfo;
      if (wi) {
        G.obb([px - wi.nx * (HW + 0.6), state.pos[1] + 34, pz - wi.nz * (HW + 0.6)], wi.nx ? [0, 0, 1] : [1, 0, 0], [0, 1, 0], wi.nx ? [1, 0, 0] : [0, 0, 1], 22, 54, 0.6, [0.32, 0.95, 1.0], 1.45, 0.16);
      }
    }
  }

  /* ------------------------------------------------------------------ *
   * Hero: articulated third-person runner with procedural parkour poses
   * ------------------------------------------------------------------ */
  function drawHero(minimal) {
    const G = C().geo;
    /* Pre-made hero (assets/models/RobotExpressive.glb via hero3d.js): the
       third-person runner plays the model's own clips. The box-rig code
       below is only the fallback while the model is not loaded. */
    if (NS.hero3d && NS.hero3d.ready) {
      const px = state.pos;
      const visYaw = state.faceYaw + state.spinYaw;
      const sp = Math.hypot(state.vel[0], state.vel[2]);
      const A = state.onGround ? clamp(sp / RUN_SPEED, 0, 1.15) : 0;
      let clip = "Idle", rate = 1;
      if (state.mantleT > 0) { clip = "Jump"; rate = 1.2; }
      else if (state.sliding > 0) { clip = "Sitting"; rate = 1; }
      else if (!state.onGround) { clip = state.spinT > 0 ? "WalkJump" : "Jump"; rate = 1.2; }
      else if (state.dashT > 0) { clip = "Running"; rate = 1.7; }
      else if (state.wall) { clip = "Running"; rate = 1.15; }
      else if (A > 0.08) { clip = A > 0.5 ? "Running" : "Walking"; rate = clip === "Running" ? clamp(0.6 + A * 0.65, 0.65, 1.45) : 1.4; }
      const dt = clamp((NS.game3d && NS.game3d.state.rdt) || 0.016, 0.001, 0.05);
      NS.hero3d.draw({ x: px[0], y: px[1], z: px[2], yaw: visYaw, height: PARKOUR_HERO_H, clip, rate, dt });
      return;
    }
    const time = state.time;
    const px = state.pos;
    const visYaw = state.faceYaw + state.spinYaw;
    const f = [Math.sin(visYaw), 0, -Math.cos(visYaw)];
    const r = [Math.cos(visYaw), 0, Math.sin(visYaw)];
    const up = [0, 1, 0];
    const sp = Math.hypot(state.vel[0], state.vel[2]);
    const A = state.onGround ? clamp(sp / RUN_SPEED, 0, 1.15) : 0;
    const slide = state.sliding > 0;
    const walling = !!state.wall;
    const dashing = state.dashT > 0;
    const mant = state.mantleT > 0;
    const tuck = state.spinT > 0;
    const landK = state.landT > 0 ? clamp(state.landT / LAND_TIME, 0, 1) : 0;
    const air = !state.onGround && !walling && !mant && !dashing;
    const g = state.gait;
    const br = Math.sin(time * 1.9);

    /* --- pose parameters (degrees for limbs) --- */
    let hipH = 33.5, leanF = 2.5, leanU = 20.5;
    let thighL = 0, kneeL = 6, thighR = 0, kneeR = 6;
    let armL = 4, elbowL = 12, armR = 4, elbowR = 12, outL = 3, outR = 3;

    if (mant) {
      const k = clamp(1 - state.mantleT / MANTLE_TIME, 0, 1);
      hipH = 31 - (1 - k) * 7;
      leanF = 8 + 26 * Math.sin(Math.min(1, k * 1.25) * Math.PI * 0.8);
      thighL = 64; kneeL = 98; thighR = 38; kneeR = 82;
      armL = 98; elbowL = 16; armR = 88; elbowR = 22; outL = 10; outR = 10;
    } else if (slide) {
      hipH = 13.5; leanF = -6; leanU = 12.5;
      thighL = 78; kneeL = 4; thighR = 26; kneeR = 120;
      armL = -58; elbowL = 12; armR = 34; elbowR = 76; outL = 14; outR = 10;
    } else if (walling) {
      const g2 = g + 0.4;
      hipH = 31.5 + Math.abs(Math.sin(g2)) * 1.6;
      leanF = 11;
      thighL = Math.sin(g2) * 54; kneeL = 26 + 68 * Math.max(0, Math.sin(g2 + 1.0));
      thighR = Math.sin(g2 + Math.PI) * 54; kneeR = 26 + 68 * Math.max(0, Math.sin(g2 + Math.PI + 1.0));
      armL = Math.sin(g2 + Math.PI) * 38; elbowL = 72;
      armR = Math.sin(g2) * 38; elbowR = 72;
      const side = state.wallN ? (state.wallN[0] * r[0] + state.wallN[2] * r[2]) : 0;
      if (side < 0) { outR = 58; armR = 10; elbowR = 14; } else { outL = 58; armL = 10; elbowL = 14; }
    } else if (dashing) {
      hipH = 29; leanF = 40; leanU = 15;
      thighL = 36; kneeL = 22; thighR = -34; kneeR = 38;
      armL = -64; elbowL = 16; armR = -56; elbowR = 18; outL = 8; outR = 8;
    } else if (tuck) {
      hipH = 33; leanF = 16;
      thighL = 76; kneeL = 110; thighR = 70; kneeR = 106;
      armL = -18; elbowL = 98; armR = -14; elbowR = 96; outL = -8; outR = -8;
    } else if (air) {
      if (state.vel[1] > 40) {
        hipH = 34; leanF = 9;
        thighL = 56; kneeL = 94; thighR = -28; kneeR = 40;
        armL = 58; elbowL = 50; armR = -46; elbowR = 40; outL = 12; outR = 14;
      } else {
        hipH = 34; leanF = 3;
        thighL = 28; kneeL = 32; thighR = -22; kneeR = 58;
        armL = 18; elbowL = 24; armR = 22; elbowR = 28; outL = 42; outR = 42;
      }
    } else {
      const run = clamp(A, 0, 1.15);
      hipH = 33.5 - 1.0 * run + Math.abs(Math.sin(g)) * 1.9 * run - landK * 8;
      leanF = 2.5 + 8.5 * run + (sp > 380 ? 3.5 : 0) - landK * 5;
      const sw = 46 * Math.min(1.12, run);
      thighL = Math.sin(g) * sw; thighR = Math.sin(g + Math.PI) * sw;
      kneeL = 6 + 10 * run + 64 * Math.max(0, Math.sin(g + 1.15)) * run;
      kneeR = 6 + 10 * run + 64 * Math.max(0, Math.sin(g + Math.PI + 1.15)) * run;
      armL = Math.sin(g + Math.PI) * 42 * run + 3; armR = Math.sin(g) * 42 * run + 3;
      elbowL = 12 + 62 * run; elbowR = 12 + 62 * run;
      outL = 4; outR = 4;
      if (run < 0.08) {
        hipH = 33.5 + br * 0.5;
        armL = 3 + br * 2; armR = 3 - br * 2; elbowL = 14; elbowR = 14;
        thighL = br * 2.2; thighR = -br * 1.4;
        kneeL = 6 + Math.max(0, br) * 3; kneeR = 6 + Math.max(0, -br) * 3;
      }
      if (landK > 0) {
        thighL += landK * 26; thighR += landK * 26;
        kneeL += landK * 58; kneeR += landK * 58;
        armL -= landK * 20; armR -= landK * 20;
        outL += landK * 26; outR += landK * 26;
        leanF -= landK * 9;
      }
    }

    /* --- joints --- */
    const base = [px[0], px[1], px[2]];
    const dw = (ang) => { const s = Math.sin(ang), c = Math.cos(ang); return [f[0] * s, -c, f[2] * s]; };
    const pelvis = [base[0], base[1] + hipH, base[2]];
    const chest = [pelvis[0] + f[0] * leanF, pelvis[1] + leanU, pelvis[2] + f[2] * leanF];
    const neck = [chest[0] + f[0] * 1.5, chest[1] + 6.4, chest[2] + f[2] * 1.5];
    const head = [neck[0] + f[0] * 1.4, neck[1] + 6.0, neck[2] + f[2] * 1.4];
    /* wall-run tilt: lean the body into the wall */
    const tiltAmt = walling && state.wallN ? 0.34 : 0;
    const T = (v) => (tiltAmt === 0 ? v : [v[0] - state.wallN[0] * (v[1] - base[1]) * tiltAmt, v[1], v[2] - state.wallN[2] * (v[1] - base[1]) * tiltAmt]);

    /* Simple, clean hero (replaces the old busy suit): white box head with a
       dark visor and two cyan eyes, teal suit, pale chest plate, plain arms
       and legs, dark boots. No scarf, ribbons, crest, ear pods or stripes. */
    const COL = {
      suit: [0.20, 0.62, 0.78], suitDark: [0.10, 0.32, 0.44], plate: [0.88, 0.94, 0.98],
      pants: [0.10, 0.15, 0.24], dark: [0.04, 0.06, 0.10], boot: [0.09, 0.12, 0.18],
      trim: [0.35, 0.95, 1.0], visor: [0.03, 0.07, 0.12], eye: [0.65, 1.0, 1.0]
    };

    const legDraw = (side, th, kf) => {
      const hipJ = [pelvis[0] + r[0] * side * 4.8, pelvis[1] - 0.5, pelvis[2] + r[2] * side * 4.8];
      const kd = dw(th);
      const knee = [hipJ[0] + kd[0] * 16.5, hipJ[1] + kd[1] * 16.5, hipJ[2] + kd[2] * 16.5];
      const sd = dw(th - kf);
      const ankle = [knee[0] + sd[0] * 16.5, knee[1] + sd[1] * 16.5, knee[2] + sd[2] * 16.5];
      const toe = [ankle[0] + f[0] * 5.6, ankle[1] - 1.6, ankle[2] + f[2] * 5.6];
      const heel = [ankle[0] - f[0] * 2.0, ankle[1] - 1.2, ankle[2] - f[2] * 2.0];
      /* plain trousers + one dark boot */
      G.segBox(T(hipJ), T(knee), 7.6, 8.8, COL.pants, 0, 1, 1.6);
      G.segBox(T(knee), T(ankle), 6.4, 7.4, COL.pants, 0, 1, 1.6);
      G.segBox(T(heel), T(toe), 6.4, 6.6, COL.boot, 0, 1, 2.8);
    };

    const armDraw = (side, ang, bend, out) => {
      const sh = [chest[0] + r[0] * side * 8.4, chest[1] + 0.4, chest[2] + r[2] * side * 8.4];
      const co = Math.cos(out), so = Math.sin(out);
      const d1 = [f[0] * Math.sin(ang) * co + r[0] * side * so, -Math.cos(ang) * co, f[2] * Math.sin(ang) * co + r[2] * side * so];
      const elbow = [sh[0] + d1[0] * 13.6, sh[1] + d1[1] * 13.6, sh[2] + d1[2] * 13.6];
      const a2 = ang + bend;
      const co2 = Math.cos(out * 0.55), so2 = Math.sin(out * 0.55);
      const d2 = [f[0] * Math.sin(a2) * co2 + r[0] * side * so2, -Math.cos(a2) * co2, f[2] * Math.sin(a2) * co2 + r[2] * side * so2];
      const hand = [elbow[0] + d2[0] * 12.4, elbow[1] + d2[1] * 12.4, elbow[2] + d2[2] * 12.4];
      /* pale shoulder cap, plain teal arm, dark glove */
      G.obb(T([sh[0] + r[0] * side * 0.6, sh[1] + 0.6, sh[2] + r[2] * side * 0.6]), r, up, f, 7.0, 6.4, 8.0, COL.plate, 0, 1);
      G.segBox(T(sh), T(elbow), 6.2, 7.0, COL.suit, 0, 1, 1.6);
      G.segBox(T(elbow), T(hand), 5.6, 6.2, COL.suit, 0, 1, 1.4);
      G.obb(T([hand[0] + d2[0] * 1.0, hand[1] + d2[1] * 1.0, hand[2] + d2[2] * 1.0]), r, up, f, 5.8, 5.6, 6.0, COL.dark, 0, 1);
    };

    /* --- legs --- */
    legDraw(-1, thighL, kneeL);
    legDraw(1, thighR, kneeR);

    /* --- pelvis --- */
    G.obb(T(pelvis), r, up, f, 14.4, 7.8, 10.0, COL.pants, 0, 1);

    /* --- torso: teal jacket, pale chest plate, one small light --- */
    G.segBox(T([pelvis[0], pelvis[1] + 2.0, pelvis[2]]), T(chest), 11.2, 16.0, COL.suit, 0, 1, 2.0);
    G.obb(T([chest[0] + f[0] * 4.6, chest[1] - 1.8, chest[2] + f[2] * 4.6]), r, up, f, 12.6, 8.6, 4.6, COL.plate, 0, 1);
    G.obb(T([chest[0] + f[0] * 7.0, chest[1] + 0.2, chest[2] + f[2] * 7.0]), r, up, f, 3.6, 3.6, 1.4, COL.trim, 1.1, 0.95);

    /* --- simple pack on the back --- */
    const pack = [chest[0] - f[0] * 8.2, chest[1] - 2.8, chest[2] - f[2] * 8.2];
    G.obb(T(pack), r, up, f, 9.6, 11.4, 5.0, COL.suitDark, 0, 1);

    /* --- neck + big clean head: dark visor band, two cyan eyes, teal cap --- */
    G.segBox(T([chest[0], chest[1] + 2.6, chest[2]]), T(neck), 4.8, 4.6, COL.dark, 0, 1, 0.8);
    G.obb(T(head), r, up, f, 12.4, 11.0, 12.2, COL.plate, 0, 1);
    G.obb(T([head[0] + f[0] * 5.5, head[1] + 0.3, head[2] + f[2] * 5.5]), r, up, f, 9.6, 4.8, 2.0, COL.visor, 0, 1);
    G.obb(T([head[0] - r[0] * 2.5 + f[0] * 6.5, head[1] + 0.4, head[2] - r[2] * 2.5 + f[2] * 6.5]), r, up, f, 2.0, 2.4, 1.0, COL.eye, 1.5, 1);
    G.obb(T([head[0] + r[0] * 2.5 + f[0] * 6.5, head[1] + 0.4, head[2] + r[2] * 2.5 + f[2] * 6.5]), r, up, f, 2.0, 2.4, 1.0, COL.eye, 1.5, 1);
    G.obb(T([head[0] - f[0] * 0.4, head[1] + 5.3, head[2] - f[2] * 0.4]), r, up, f, 7.0, 1.2, 8.8, COL.suit, 0, 1);

    /* --- arms --- */
    armDraw(-1, armL, elbowL, outL);
    armDraw(1, armR, elbowR, outR);
  }

  /* ------------------------------------------------------------------ *
   * Pointer lock, overlay buttons, public API
   * ------------------------------------------------------------------ */
  function requestLock() {
    try {
      if (document.pointerLockElement) return;
      const cv = document.getElementById("glCanvas");
      if (cv && cv.requestPointerLock) {
        const p = cv.requestPointerLock();
        if (p && p.catch) p.catch(function () { /* denied until the next click */ });
      }
    } catch (e) { /* pointer lock is optional */ }
  }

  function bind() {
    const cv = document.getElementById("glCanvas");
    if (cv && !cv.dataset.pkBound) {
      cv.dataset.pkBound = "1";
      cv.addEventListener("click", function () {
        if (state.running && !NS.game3d.state.paused) {
          if (NS.audio && NS.audio.unlock) NS.audio.unlock();
          requestLock();
        }
      });
    }
    document.addEventListener("pointerlockchange", function () {
      state.locked = document.pointerLockElement === document.getElementById("glCanvas");
    });
    const bindBtn = (id, fn) => {
      const n = document.getElementById(id);
      if (!n || n.dataset.pkBound) return;
      n.dataset.pkBound = "1";
      n.addEventListener("click", function () { if (NS.audio && NS.audio.unlock) NS.audio.unlock(); fn(); });
      n.addEventListener("mouseenter", function () { sfx("uiHover", { minInterval: 70, key: id }); });
    };
    bindBtn("btnParkourNext", function () { sfx("uiClick"); continueAfterClear(); });
    bindBtn("btnParkourMenu", function () { sfx("uiBack"); if (NS.game3d && NS.game3d.enterMenu) NS.game3d.enterMenu(); });
  }
  bind();

  NS.fps3d = {
    version: "3.0.0",
    startParkour: startParkour,
    startFps: startParkour,
    restartStage: restartStage,
    continueAfterClear: continueAfterClear,
    update: update,
    render: render,
    state: state,
    get running() { return state.running; },
    parkour: {
      stages: STAGES,
      level: function () { return level; },
      medalFor: medalFor,
      fmtTime: fmtTime,
      teleport: function (x, y, z) {
        state.pos = [x, y, z]; state.vel = [0, 0, 0];
        state.onGround = false; state.ground = null; state.wall = null; state.wallInfo = null; state.wallN = null; state.mantleT = 0; state.camInit = false;
      },
      setStageIndex: function (i) { state.stageIndex = clamp(i | 0, 0, STAGES.length - 1); },
      stageUnlocked: function (i) { return stageUnlocked(STAGES[i]); },
      lastUnlockedIndex: lastUnlockedIndex,
      storyDone: storyDone,
      helpers: { findWall: findWall, topBelow: topBelow, canStandAt: canStandAt }
    }
  };
})();
