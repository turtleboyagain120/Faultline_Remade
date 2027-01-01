/* ==========================================================================
   FAULTLINE: REMADE 1.0.0 - js/rules.js
   ONE shared rules module for single-player and ONLINE 1V1.

   - The weapon table and player movement constants are the single source
     of truth. js/combat.js and js/game.js read them from here, so the
     single-player game and the versus rules cannot drift apart.
   - The 1V1 duel is deterministic and fixed-step (60 ticks per second,
     integer fixed-point units of 1/1000 px). Both browsers run these same
     functions from the same bundled file. Inputs are only: keys, aim
     direction, fire and weapon switch. Positions, health, cooldowns and
     score are computed here, never accepted from a peer. No Math.random,
     Date.now or device timers are used inside these rules. One seeded PRNG
     (rngNext) deals three random weapons to each player at match start and
     drives weapon spread; it is carried in the duel state and hashed.
   - Every player owns three different weapons and unlimited ammo. There is
     no magazine and no reload. Blue (P1) is the campaign hero side and red
     (P2) is the campaign enemy side.
   - Works in the browser (window.FAULTLINE.rules) and in Node
     (module.exports) for the local host tool and tests.

   Arena layout (px, y down):
     floor y=460, left/right platforms y=340, centre cover block
     440..520 x 385..460, top platform y=230.
   ========================================================================== */
(function (root, factory) {
  "use strict";
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) {
    root.FAULTLINE = root.FAULTLINE || {};
    root.FAULTLINE.rules = api;
  }
})(typeof window !== "undefined" ? window : (typeof globalThis !== "undefined" ? globalThis : this), function () {
  "use strict";

  const VERSION = "1.0.0";
  const RULES_BUILD = "online-3";

  /* ================================================================== *
   * Shared weapon table - identical to the earlier combat.js table.
   * combat.js now reads this object instead of keeping a second copy.
   * ================================================================== */
  const WEAPONS = {
    ar:       { name: "AR",           dmg: 10, rate: 0.085, mag: 30, reload: 1.1,  spread: 2.4,  speed: 1500, pellets: 1, knock: 70,  reserve: 90,  sfx: "shootAr",      tone: "#4df7ff" },
    smg:      { name: "SMG",          dmg: 7,  rate: 0.058, mag: 40, reload: 0.9,  spread: 5.2,  speed: 1300, pellets: 1, knock: 45,  reserve: 120, sfx: "shootSmg",     tone: "#7ef9ff" },
    shotgun:  { name: "SHOTGUN",      dmg: 8,  rate: 0.52,  mag: 6,  reload: 1.7,  spread: 8.5,  speed: 1050, pellets: 6, knock: 300, reserve: 24,  sfx: "shootShotgun", tone: "#ffd166" },
    pistol:   { name: "PISTOL",       dmg: 16, rate: 0.16,  mag: 12, reload: 0.8,  spread: 1.4,  speed: 1650, pellets: 1, knock: 90,  reserve: Infinity, sfx: "shootPistol", tone: "#cfe8f5" },
    burst:    { name: "BURST RIFLE",  dmg: 9,  rate: 0.4,   mag: 24, reload: 1.15, spread: 1.8,  speed: 1800, pellets: 1, knock: 55,  reserve: 96,  sfx: "shootAr",      tone: "#ffd166", burst: 3, burstGap: 0.055 },
    dmr:      { name: "DMR",          dmg: 32, rate: 0.3,   mag: 10, reload: 1.3,  spread: 0.6,  speed: 2200, pellets: 1, knock: 170, reserve: 60,  sfx: "shootPistol",  tone: "#b8fff3", weakMult: 2.2 },
    flak:     { name: "FLAK CANNON",  dmg: 12, rate: 0.68,  mag: 4,  reload: 1.8,  spread: 15,   speed: 1100, pellets: 8, knock: 360, reserve: 20,  sfx: "shootShotgun", tone: "#ff9f43" },
    seeker:   { name: "SEEKER",       dmg: 9,  rate: 0.13,  mag: 18, reload: 1.05, spread: 2.4,  speed: 1150, pellets: 1, knock: 30,  reserve: 90,  sfx: "shootSmg",     tone: "#9b8cff", homing: 1 },
    launcher: { name: "ARC LAUNCHER", dmg: 36, rate: 0.78,  mag: 3,  reload: 2.0,  spread: 1.2,  speed: 1000, pellets: 1, knock: 460, reserve: 15,  sfx: "shootShotgun", tone: "#ff7a30", explode: 68 },
    rail:     { name: "RAILGUN",      dmg: 64, rate: 0.9,   mag: 4,  reload: 1.8,  spread: 0.25, speed: 2800, pellets: 1, knock: 420, reserve: 16,  sfx: "shootShotgun", tone: "#c66bff", pierce: 4, weakMult: 1.6 },
    flamer:   { name: "FLAMER",       dmg: 5,  rate: 0.045, mag: 60, reload: 1.3,  spread: 8.5,  speed: 760,  pellets: 2, knock: 12,  reserve: 240, sfx: "shootSmg",     tone: "#ff8a3d" },
    cryo:     { name: "CRYO RIFLE",   dmg: 9,  rate: 0.2,   mag: 24, reload: 1.2,  spread: 1.6,  speed: 1400, pellets: 1, knock: 40,  reserve: 96,  sfx: "shootPistol",  tone: "#8fe6ff" },
    toxin:    { name: "TOXIN SPRAYER",dmg: 8,  rate: 0.11,  mag: 30, reload: 1.15, spread: 5.0,  speed: 1250, pellets: 1, knock: 25,  reserve: 120, sfx: "shootSmg",     tone: "#8dff5a" },
    arc:      { name: "ARC RIFLE",    dmg: 20, rate: 0.28,  mag: 16, reload: 1.35, spread: 1.0,  speed: 2100, pellets: 1, knock: 80,  reserve: 64,  sfx: "shootAr",      tone: "#c58cff", pierce: 2 },
    rivet:    { name: "RIVET GUN",    dmg: 23, rate: 0.14,  mag: 24, reload: 1.4,  spread: 2.2,  speed: 1900, pellets: 1, knock: 120, reserve: 96,  sfx: "shootAr",      tone: "#ffd166" }
  };
  const WEAPON_ORDER = ["ar", "smg", "shotgun", "burst", "dmr", "flak", "seeker", "launcher", "rail", "pistol", "flamer", "cryo", "toxin", "arc", "rivet"];

  /* ================================================================== *
   * Shared player movement constants - combat.js / game.js read these.
   * ================================================================== */
  const PLAYER = {
    gravity: 2100,
    runSpeed: 330,
    sprintSpeed: 430,
    accel: 1500,
    friction: 900,
    airDrag: 320,
    jumpV: -640,
    doubleJumpV: -620,
    wallJumpX: 560,
    wallJumpY: -690,
    dashSpeed: 980,
    dashTime: 0.16,
    dashCooldown: 1.5,
    slideBoost: 250,
    slideFriction: 560,
    maxFall: 980,
    maxHp: 100
  };

  /* ================================================================== *
   * 1V1 duel rules
   * ================================================================== */
  const TICK_RATE = 60;
  const SCALE = 1000;                 /* position unit = 1/1000 px */
  const HASH_EVERY = 30;              /* exchange state hash twice a second */
  const INPUT_DELAY = 48;             /* ticks of input lead (~800 ms) so commit -> reveal rides public relays */
  const INPUT_BATCH = 10;             /* ticks per committed batch; packets are sent at most once per batch */
  const WEAPONS_PER_PLAYER = 3;
  const SWITCH_TICKS = 8;             /* weapon swap delay; blocks firing on the swap tick */
  const KILLS_TO_WIN = 5;
  const MAX_TICKS = 120 * TICK_RATE;  /* 120 s duel */
  const ARENA = { width: 960, height: 540, floorY: 460, spawn1: { x: 170, y: 460 }, spawn2: { x: 790, y: 460 } };
  const HALF_W = 12 * SCALE;
  const BODY_H = 46 * SCALE;
  const DASH_TICKS = Math.max(1, Math.round(PLAYER.dashTime * TICK_RATE));
  const DASH_CD_TICKS = Math.max(1, Math.round(PLAYER.dashCooldown * TICK_RATE));
  const COYOTE_TICKS = 6;
  const pxPerTick = (v) => Math.round(v * SCALE / TICK_RATE);
  const pxPerTick2 = (v) => Math.round(v * SCALE / (TICK_RATE * TICK_RATE));

  const DUEL = {
    tickRate: TICK_RATE,
    scale: SCALE,
    hashEvery: HASH_EVERY,
    inputDelay: INPUT_DELAY,
    inputBatch: INPUT_BATCH,
    killsToWin: KILLS_TO_WIN,
    maxTicks: MAX_TICKS,
    arena: ARENA,
    halfWidth: HALF_W / SCALE,
    bodyHeight: BODY_H / SCALE,
    weaponsPerPlayer: WEAPONS_PER_PLAYER,
    unlimitedAmmo: true,
    switchTicks: SWITCH_TICKS,
    statusSlowTicks: 90,
    statusPoisonTicks: 120,
    poisonInterval: 30,
    poisonDamage: 2,
    splashScale: 60,
    headZonePercent: 32,
    maxSpeedPx: PLAYER.dashSpeed,
    maxMoveUnits: pxPerTick(PLAYER.dashSpeed),
    runUnits: pxPerTick(PLAYER.runSpeed),
    accelUnits: pxPerTick2(PLAYER.accel),
    frictionUnits: pxPerTick2(PLAYER.friction),
    airDragUnits: pxPerTick2(PLAYER.airDrag),
    gravityUnits: pxPerTick2(PLAYER.gravity),
    jumpUnits: -pxPerTick(-PLAYER.jumpV),
    doubleJumpUnits: -pxPerTick(-PLAYER.doubleJumpV),
    maxFallUnits: pxPerTick(PLAYER.maxFall),
    dashTicks: DASH_TICKS,
    dashCooldownTicks: DASH_CD_TICKS,
    rayStepUnits: 4 * SCALE,
    raySteps: 320,
    hitboxHalfW: HALF_W
  };

  const SOLIDS_PX = [
    { id: "floor", x: 0, y: 460, w: 960, h: 80 },
    { id: "left", x: 110, y: 340, w: 170, h: 14 },
    { id: "right", x: 680, y: 340, w: 170, h: 14 },
    { id: "center", x: 440, y: 385, w: 80, h: 75 },
    { id: "top", x: 380, y: 230, w: 200, h: 14 }
  ];
  const SOLIDS = SOLIDS_PX.map((s) => ({
    id: s.id,
    x0: s.x * SCALE, y0: s.y * SCALE,
    x1: (s.x + s.w) * SCALE, y1: (s.y + s.h) * SCALE
  }));
  const W_UNITS = ARENA.width * SCALE;
  const H_UNITS = ARENA.height * SCALE;

  /* NEXT cycles to the next weapon. SW1/SW2/SW3 select a slot directly.
     Bit 32 is no longer reload: every player has unlimited ammo. */
  const INPUT = { LEFT: 1, RIGHT: 2, JUMP: 4, DASH: 8, FIRE: 16, NEXT: 32, SW1: 64, SW2: 128, SW3: 256 };
  const SWITCH_MASK = INPUT.NEXT | INPUT.SW1 | INPUT.SW2 | INPUT.SW3;
  const INPUT_MASK = 511;
  const MAX_AIM2 = 1000200;

  /* ================================================================== *
   * Input validation. An input is ONLY [tick, bits, aimX, aimY].
   * Extra fields (position, hp, "I won", damage) cannot enter the duel.
   * ================================================================== */
  function isInt(v) {
    return typeof v === "number" && Number.isFinite(v) && Math.floor(v) === v;
  }

  function validatePackedInput(packed) {
    if (!Array.isArray(packed) || packed.length !== 4) return { ok: false, error: "input must be [tick,bits,aimX,aimY]" };
    const t = packed[0], bits = packed[1], ax = packed[2], ay = packed[3];
    if (!isInt(t) || t < 0 || t >= MAX_TICKS) return { ok: false, error: "input tick out of range" };
    if (!isInt(bits) || bits < 0 || bits > INPUT_MASK) return { ok: false, error: "input bits out of range" };
    if ((bits & INPUT.LEFT) && (bits & INPUT.RIGHT)) return { ok: false, error: "contradictory move bits" };
    const sw = bits & SWITCH_MASK;
    if (sw && (sw & (sw - 1))) return { ok: false, error: "contradictory weapon switch bits" };
    if (!isInt(ax) || !isInt(ay) || ax < -1000 || ax > 1000 || ay < -1000 || ay > 1000) return { ok: false, error: "aim out of range" };
    const m2 = ax * ax + ay * ay;
    if (m2 < 1 || m2 > MAX_AIM2) return { ok: false, error: "aim is not a unit direction" };
    return { ok: true };
  }

  function unpackInput(packed) {
    return { tick: packed[0], bits: packed[1], aimX: packed[2], aimY: packed[3] };
  }

  function clampInt(v, lo, hi) {
    return v < lo ? lo : (v > hi ? hi : v);
  }

  /* ================================================================== *
   * Deterministic duel state + fixed-step simulation
   * ================================================================== */
  function newPlayer(id) {
    const sp = id === 1 ? ARENA.spawn1 : ARENA.spawn2;
    return {
      id,
      x: sp.x * SCALE,
      y: sp.y * SCALE,
      vx: 0,
      vy: 0,
      onGround: true,
      coyote: COYOTE_TICKS,
      jumpsLeft: 1,
      dashT: 0,
      dashCd: 0,
      switchCd: 0,
      fireCd: 0,
      slowT: 0,
      poisonT: 0,
      poisonTick: 0,
      hp: PLAYER.maxHp,
      weapons: [],
      slot: 0,
      kills: 0,
      deaths: 0,
      shots: 0,
      hits: 0,
      aimX: id === 1 ? 1000 : -1000,
      aimY: 0,
      face: id === 1 ? 1 : -1
    };
  }

  function resetRoundPlayer(p) {
    const sp = p.id === 1 ? ARENA.spawn1 : ARENA.spawn2;
    p.x = sp.x * SCALE;
    p.y = sp.y * SCALE;
    p.vx = 0;
    p.vy = 0;
    p.onGround = true;
    p.coyote = COYOTE_TICKS;
    p.jumpsLeft = 1;
    p.dashT = 0;
    p.dashCd = 0;
    p.switchCd = 0;
    p.fireCd = 0;
    p.slowT = 0;
    p.poisonT = 0;
    p.poisonTick = 0;
    p.hp = PLAYER.maxHp;
    p.slot = 0;
    p.aimX = p.id === 1 ? 1000 : -1000;
    p.aimY = 0;
    p.face = p.id === 1 ? 1 : -1;
  }

  function createRngState(seed) {
    return (((Number(seed) >>> 0) ^ 0x9e3779b9) >>> 0);
  }

  /* Deterministic seeded PRNG (mulberry32 step, uint32 state). It deals the
     starting weapons and drives spread once per pellet. It advances once
     per fixed tick and is part of the state hash. No match rule may call
     Math.random, Date.now or a device timer. */
  function rngNext(state) {
    let t = (state.rng = (state.rng + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /* Fisher-Yates with the seeded PRNG. Each player gets three different
     weapons from the shared 15-weapon table. */
  function dealWeapons(state, count) {
    const pool = WEAPON_ORDER.slice();
    for (let i = pool.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rngNext(state) * (i + 1));
      const tmp = pool[i]; pool[i] = pool[j]; pool[j] = tmp;
    }
    return pool.slice(0, count);
  }

  function createDuel(seed) {
    const s = {
      seed: (Number(seed) >>> 0),
      tick: 0,
      rng: createRngState(seed),
      over: false,
      winner: 0,
      reason: "",
      p1: newPlayer(1),
      p2: newPlayer(2)
    };
    s.p1.weapons = dealWeapons(s, WEAPONS_PER_PLAYER);
    s.p2.weapons = dealWeapons(s, WEAPONS_PER_PLAYER);
    return s;
  }

  function clonePlayer(p) {
    return {
      id: p.id, x: p.x, y: p.y, vx: p.vx, vy: p.vy, onGround: p.onGround,
      coyote: p.coyote, jumpsLeft: p.jumpsLeft, dashT: p.dashT, dashCd: p.dashCd,
      switchCd: p.switchCd, fireCd: p.fireCd, slowT: p.slowT, poisonT: p.poisonT,
      poisonTick: p.poisonTick, hp: p.hp, weapons: p.weapons.slice(), slot: p.slot,
      kills: p.kills, deaths: p.deaths, shots: p.shots, hits: p.hits,
      aimX: p.aimX, aimY: p.aimY, face: p.face
    };
  }

  function weaponForPlayer(p) {
    return WEAPONS[p.weapons[p.slot]] || WEAPONS.ar;
  }

  function weaponCooldownTicks(weapon) {
    return Math.max(1, Math.ceil(weapon.rate * TICK_RATE));
  }

  function cloneState(s) {
    return {
      seed: s.seed, tick: s.tick, rng: s.rng, over: s.over, winner: s.winner, reason: s.reason,
      p1: clonePlayer(s.p1), p2: clonePlayer(s.p2)
    };
  }

  function normalizeAim(ax, ay) {
    const len = Math.sqrt(ax * ax + ay * ay);
    if (!(len > 0)) return { ux: 1000, uy: 0 };
    const ux = Math.trunc(ax * 1000 / len);
    const uy = Math.trunc(ay * 1000 / len);
    if (ux === 0 && uy === 0) return { ux: ax >= 0 ? 1000 : -1000, uy: 0 };
    return { ux, uy };
  }

  function insideRect(px, py, x0, y0, x1, y1) {
    return px >= x0 && px <= x1 && py >= y0 && py <= y1;
  }

  /* Integer ray march: line of sight is blocked by every solid. */
  function hitscan(shooter, target, aimX, aimY) {
    const dir = normalizeAim(aimX, aimY);
    const ox = shooter.x;
    const oy = shooter.y - Math.trunc(BODY_H / 2);
    const tx0 = target.x - HALF_W, tx1 = target.x + HALF_W;
    const ty0 = target.y - BODY_H, ty1 = target.y;
    const step = DUEL.rayStepUnits;
    let lx = ox, ly = oy;
    for (let k = 1; k <= DUEL.raySteps; k += 1) {
      const px = ox + Math.trunc(dir.ux * step * k / 1000);
      const py = oy + Math.trunc(dir.uy * step * k / 1000);
      lx = px; ly = py;
      if (px < 0 || px > W_UNITS || py < 0 || py > H_UNITS) return { hit: false, blocked: true, x: clampInt(px, 0, W_UNITS), y: clampInt(py, 0, H_UNITS), ux: dir.ux, uy: dir.uy };
      if (insideRect(px, py, tx0, ty0, tx1, ty1)) return { hit: true, blocked: false, x: px, y: py, ux: dir.ux, uy: dir.uy };
      for (let i = 0; i < SOLIDS.length; i += 1) {
        const s = SOLIDS[i];
        if (insideRect(px, py, s.x0, s.y0, s.x1, s.y1)) {
          return { hit: false, blocked: true, x: px, y: py, ux: dir.ux, uy: dir.uy };
        }
      }
    }
    return { hit: false, blocked: false, x: lx, y: ly, ux: dir.ux, uy: dir.uy };
  }

  /* Weapon switch: NEXT cycles; SW1/SW2/SW3 pick a slot. A swap has a
     short cooldown and blocks firing on the same tick. */
  function applySwitch(p, bits, events) {
    let target = -1;
    if (bits & INPUT.NEXT) target = (p.slot + 1) % p.weapons.length;
    else if (bits & INPUT.SW1) target = 0;
    else if (bits & INPUT.SW2) target = 1;
    else if (bits & INPUT.SW3) target = 2;
    if (target < 0 || target === p.slot || target >= p.weapons.length) return;
    if (p.switchCd > 0) return;
    p.slot = target;
    p.switchCd = SWITCH_TICKS;
    p.fireCd = Math.max(p.fireCd, SWITCH_TICKS);
    events.push({ type: "switch", id: p.id, slot: p.slot, weapon: p.weapons[p.slot] });
  }

  function movePlayer(p, input, events) {
    if (p.dashCd > 0) p.dashCd -= 1;
    if (p.switchCd > 0) p.switchCd -= 1;
    if (p.fireCd > 0) p.fireCd -= 1;
    if (input.aimX !== 0) p.face = input.aimX > 0 ? 1 : -1;
    p.aimX = input.aimX;
    p.aimY = input.aimY;
    const bits = input.bits;
    const wantX = (bits & INPUT.LEFT ? -1 : 0) + (bits & INPUT.RIGHT ? 1 : 0);
    const wasOnGround = p.onGround;

    if ((bits & INPUT.DASH) && p.dashCd === 0) {
      const dir = wantX !== 0 ? wantX : p.face;
      p.vx = dir * DUEL.maxMoveUnits;
      p.dashT = DASH_TICKS;
      p.dashCd = DASH_CD_TICKS;
      if (!p.onGround) p.vy = 0;
      events.push({ type: "dash", id: p.id });
    }

    const slowScale = p.slowT > 0 ? 60 : 100;
    const runTarget = Math.trunc(DUEL.runUnits * slowScale / 100);
    const accel = Math.trunc(DUEL.accelUnits * slowScale / 100);
    if (p.dashT > 0) {
      p.dashT -= 1;
    } else if (p.onGround) {
      const target = wantX * runTarget;
      if (wantX !== 0) {
        if (p.vx < target) p.vx = Math.min(target, p.vx + accel);
        else if (p.vx > target) p.vx = Math.max(target, p.vx - accel);
      } else if (p.vx > 0) {
        p.vx = Math.max(0, p.vx - DUEL.frictionUnits);
      } else if (p.vx < 0) {
        p.vx = Math.min(0, p.vx + DUEL.frictionUnits);
      }
    } else if (wantX !== 0) {
      p.vx += wantX * accel;
      p.vx = clampInt(p.vx, -DUEL.maxMoveUnits, DUEL.maxMoveUnits);
    } else if (p.vx > 0) {
      p.vx = Math.max(0, p.vx - DUEL.airDragUnits);
    } else if (p.vx < 0) {
      p.vx = Math.min(0, p.vx + DUEL.airDragUnits);
    }
    p.vx = clampInt(p.vx, -DUEL.maxMoveUnits, DUEL.maxMoveUnits);

    if (bits & INPUT.JUMP) {
      if (p.onGround || p.coyote > 0) {
        p.vy = DUEL.jumpUnits;
        p.onGround = false;
        p.coyote = 0;
        events.push({ type: "jump", id: p.id });
      } else if (p.jumpsLeft > 0) {
        p.vy = DUEL.doubleJumpUnits;
        p.jumpsLeft -= 1;
        events.push({ type: "jump", id: p.id, double: true });
      }
    }

    p.vy = Math.min(DUEL.maxFallUnits, p.vy + DUEL.gravityUnits);

    /* Horizontal move + arena bounds + centre block side collision */
    let nx = clampInt(p.x + p.vx, HALF_W, W_UNITS - HALF_W);
    const block = SOLIDS[3];
    const vertOverlap = p.y > block.y0 && (p.y - BODY_H) < block.y1;
    if (vertOverlap && nx + HALF_W > block.x0 && nx - HALF_W < block.x1) {
      if (p.x <= block.x0) {
        nx = block.x0 - HALF_W;
        if (p.vx > 0) p.vx = 0;
      } else if (p.x >= block.x1) {
        nx = block.x1 + HALF_W;
        if (p.vx < 0) p.vx = 0;
      }
    }
    p.x = nx;

    /* Vertical move: one-way landing on tops of solids, ceiling at arena top */
    const prevY = p.y;
    let ny = p.y + p.vy;
    p.onGround = false;
    if (p.vy >= 0) {
      let landed = null;
      for (let i = 0; i < SOLIDS.length; i += 1) {
        const s = SOLIDS[i];
        if (p.x + HALF_W <= s.x0 || p.x - HALF_W >= s.x1) continue;
        if (prevY <= s.y0 + 1 && ny >= s.y0) {
          if (landed === null || s.y0 < landed) landed = s.y0;
        }
      }
      if (landed !== null) {
        ny = landed;
        p.vy = 0;
        p.onGround = true;
        p.coyote = COYOTE_TICKS;
        p.jumpsLeft = 1;
        if (!wasOnGround) events.push({ type: "land", id: p.id });
      }
    }
    if (ny - BODY_H < 0) {
      ny = BODY_H;
      if (p.vy < 0) p.vy = 0;
    }
    if (ny > H_UNITS - 1) { ny = H_UNITS - 1; p.vy = 0; }
    p.y = ny;
    if (!p.onGround && p.coyote > 0) p.coyote -= 1;
  }

  /* Integer-only deterministic spread: rotate the aim direction by a seeded
     per-pellet offset. spread is in degrees in the weapon table; 12/1000 is
     about tan(1 degree), so no trig or floating-point direction is needed. */
  function spreadAim(state, ax, ay, spread) {
    const base = normalizeAim(ax, ay);
    if (!(spread > 0)) return { ax: base.ux, ay: base.uy };
    const off = Math.round((rngNext(state) * 2 - 1) * spread * 12);
    const nx = clampInt(base.ux - Math.trunc(base.uy * off / 1000), -1000, 1000);
    const ny = clampInt(base.uy + Math.trunc(base.ux * off / 1000), -1000, 1000);
    const n = normalizeAim(nx, ny);
    return { ax: n.ux, ay: n.uy };
  }

  /* One trigger pull. There is no magazine and no reload: only fireCd and
     the weapon's own rate limit the shots. Every weapon behavior in the
     shared table is honored: pellets (burst = 3 pellets), spread, head
     weak-spot multiplier, homing, explosive splash, cryo slow, toxin DOT.
     Returns the damage/status this trigger deals to the target. */
  function firePlayer(state, p, target, events) {
    if (p.fireCd > 0) return { dmg: 0, hits: 0, slow: 0, poison: 0 };
    const weaponId = p.weapons[p.slot];
    const w = WEAPONS[weaponId];
    if (!w) return { dmg: 0, hits: 0, slow: 0, poison: 0 };
    p.fireCd = weaponCooldownTicks(w);
    p.shots += 1;
    let pellets = w.pellets || 1;
    if (w.burst) pellets = Math.max(pellets, w.burst);
    let totalDmg = 0, hitCount = 0, slow = 0, poison = 0;
    const oy = p.y - Math.trunc(BODY_H / 2);
    const headLimit = target.y - BODY_H + Math.trunc(BODY_H * DUEL.headZonePercent / 100);
    for (let i = 0; i < pellets; i += 1) {
      const dir = spreadAim(state, p.aimX, p.aimY, w.spread || 0);
      let res = hitscan(p, target, dir.ax, dir.ay);
      let hit = res.hit, weak = false, splash = false;
      if (!hit && w.homing && !res.blocked) {
        const homed = hitscan(p, target, target.x - p.x, (target.y - Math.trunc(BODY_H / 2)) - oy);
        if (homed.hit) { res = homed; hit = true; }
      }
      if (!hit && w.explode) {
        const tx = target.x, ty = target.y - Math.trunc(BODY_H / 2);
        const ddx = res.x - tx, ddy = res.y - ty;
        const radius = w.explode * SCALE;
        if (ddx * ddx + ddy * ddy <= radius * radius) { hit = true; splash = true; }
      }
      events.push({
        type: "shot", id: p.id, weapon: weaponId, tone: w.tone,
        x: p.x, y: oy, x2: res.x, y2: res.y, ux: res.ux, uy: res.uy,
        hit, blocked: res.blocked, target: hit ? target.id : 0, splash
      });
      if (w.explode) events.push({ type: "boom", x: res.x, y: res.y, r: w.explode * SCALE, tone: w.tone });
      if (!hit) continue;
      hitCount += 1;
      let dmg = w.dmg;
      if (splash) dmg = Math.max(1, Math.round(w.dmg * DUEL.splashScale / 100));
      else if (w.weakMult && res.hit && res.y <= headLimit) {
        weak = true;
        dmg = Math.round(w.dmg * w.weakMult);
      }
      totalDmg += dmg;
      events.push({
        type: "hit", id: p.id, target: target.id, x: res.x, y: res.y, dmg,
        weapon: weaponId, tone: w.tone, weak, splash
      });
      if (weaponId === "cryo") slow = Math.max(slow, DUEL.statusSlowTicks);
      if (weaponId === "toxin") poison = Math.max(poison, DUEL.statusPoisonTicks);
    }
    p.hits += hitCount;
    return { dmg: totalDmg, hits: hitCount, slow, poison };
  }

  /* Advance exactly one fixed 1/60 s tick. Inputs are validated objects:
     { bits, aimX, aimY }. Returns deterministic visual events. */
  function stepDuel(state, in1, in2) {
    const events = [];
    if (!state || state.over) return events;
    /* Advance the seeded PRNG stream once per fixed tick. */
    rngNext(state);
    const p1 = state.p1, p2 = state.p2;
    const a1 = in1 || { bits: 0, aimX: 1000, aimY: 0 };
    const a2 = in2 || { bits: 0, aimX: -1000, aimY: 0 };

    /* Status timers tick down at the start of the tick; toxin deals 2
       damage every 30 ticks while it lasts. */
    let poison1 = 0, poison2 = 0;
    for (const p of [p1, p2]) {
      if (p.slowT > 0) p.slowT -= 1;
      let dmg = 0;
      if (p.poisonT > 0) {
        p.poisonTick += 1;
        if (p.poisonTick % DUEL.poisonInterval === 0) dmg = DUEL.poisonDamage;
        p.poisonT -= 1;
        if (p.poisonT === 0) p.poisonTick = 0;
      } else {
        p.poisonTick = 0;
      }
      if (p.id === 1) poison1 = dmg; else poison2 = dmg;
    }

    movePlayer(p1, a1, events);
    movePlayer(p2, a2, events);
    applySwitch(p1, a1.bits, events);
    applySwitch(p2, a2.bits, events);
    const f1 = (in1 && (in1.bits & INPUT.FIRE)) ? firePlayer(state, p1, p2, events) : null;
    const f2 = (in2 && (in2.bits & INPUT.FIRE)) ? firePlayer(state, p2, p1, events) : null;

    const dmgTo1 = poison1 + (f2 ? f2.dmg : 0);
    const dmgTo2 = poison2 + (f1 ? f1.dmg : 0);
    if (poison1 > 0) events.push({ type: "poison", id: 1, dmg: poison1 });
    if (poison2 > 0) events.push({ type: "poison", id: 2, dmg: poison2 });
    p1.hp = Math.max(0, p1.hp - dmgTo1);
    p2.hp = Math.max(0, p2.hp - dmgTo2);
    if (f2 && f2.slow) p1.slowT = Math.max(p1.slowT, f2.slow);
    if (f1 && f1.slow) p2.slowT = Math.max(p2.slowT, f1.slow);
    if (f2 && f2.poison) p1.poisonT = Math.max(p1.poisonT, f2.poison);
    if (f1 && f1.poison) p2.poisonT = Math.max(p2.poisonT, f1.poison);

    const p1dead = p1.hp <= 0, p2dead = p2.hp <= 0;
    if (p1dead) { p2.kills += 1; p1.deaths += 1; events.push({ type: "kill", id: 2, victim: 1 }); }
    if (p2dead) { p1.kills += 1; p2.deaths += 1; events.push({ type: "kill", id: 1, victim: 2 }); }

    const nextTick = state.tick + 1;
    const p1won = p1.kills >= KILLS_TO_WIN;
    const p2won = p2.kills >= KILLS_TO_WIN;
    if (p1won || p2won) {
      state.over = true;
      state.reason = "kills";
      if (p1won && p2won) state.winner = p1.hp === p2.hp ? 0 : (p1.hp > p2.hp ? 1 : 2);
      else state.winner = p1won ? 1 : 2;
    } else if (nextTick >= MAX_TICKS) {
      state.over = true;
      state.reason = "time";
      state.winner = p1.kills === p2.kills ? 0 : (p1.kills > p2.kills ? 1 : 2);
    } else if (p1dead || p2dead) {
      if (p1dead) resetRoundPlayer(p1);
      if (p2dead) resetRoundPlayer(p2);
      events.push({ type: "roundReset" });
    }
    state.tick = nextTick;
    return events;
  }

  function mix32(h, v) {
    h = Math.imul(h ^ (v | 0), 0x01000193) >>> 0;
    h = (h << 13) | (h >>> 19);
    return h >>> 0;
  }

  function hex8(v) {
    return (v >>> 0).toString(16).padStart(8, "0");
  }

  /* Canonical integer hash of all authoritative state. */
  function playerHashVals(p) {
    const out = [
      p.x, p.y, p.vx, p.vy, p.onGround ? 1 : 0, p.coyote, p.jumpsLeft,
      p.dashT, p.dashCd, p.switchCd, p.fireCd, p.slowT, p.poisonT, p.poisonTick,
      p.hp, p.slot, p.kills, p.deaths, p.shots, p.hits, p.aimX, p.aimY, p.face
    ];
    for (let i = 0; i < WEAPONS_PER_PLAYER; i += 1) out.push(WEAPON_ORDER.indexOf(p.weapons[i]));
    return out;
  }

  function hashState(s) {
    let h1 = 0x811c9dc5 >>> 0;
    let h2 = 0x9e3779b9 >>> 0;
    const vals = [s.seed, s.tick, s.rng, s.over ? 1 : 0, s.winner]
      .concat(playerHashVals(s.p1), playerHashVals(s.p2));
    for (let i = 0; i < vals.length; i += 1) {
      h1 = mix32(h1, vals[i]);
      h2 = mix32(h2, vals[i] + i * 7919);
    }
    return hex8(h1) + hex8(h2);
  }

  /* Fingerprint of the rules file. A handshake checks it, but this is only
     a weak build check - the hash cross-check below is the real protection. */
  const FINGERPRINT = (function () {
    let h = 0x811c9dc5 >>> 0;
    const text = [
      RULES_BUILD, VERSION, JSON.stringify(DUEL), JSON.stringify(PLAYER), JSON.stringify(WEAPONS),
      JSON.stringify(WEAPON_ORDER), JSON.stringify(SOLIDS), JSON.stringify(ARENA), JSON.stringify(INPUT)
    ].join("|");
    for (let i = 0; i < text.length; i += 1) h = mix32(h, text.charCodeAt(i));
    return hex8(h);
  })();

  return {
    VERSION, RULES_BUILD, FINGERPRINT,
    WEAPONS, WEAPON_ORDER, WEAPONS_PER_PLAYER, PLAYER,
    TICK_RATE, SCALE, HASH_EVERY, INPUT_DELAY, INPUT_BATCH, KILLS_TO_WIN, MAX_TICKS,
    ARENA, SOLIDS_PX, SOLIDS, DUEL, INPUT, INPUT_MASK,
    validatePackedInput, unpackInput, createDuel, stepDuel, cloneState, hashState,
    createRngState, rngNext, weaponForPlayer, weaponCooldownTicks, dealWeapons,
    normalizeAim, hitscan
  };
});
