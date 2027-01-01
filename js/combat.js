/* ==========================================================================
   FAULTLINE: REMADE 1.0.0 - combat.js
   Weapons, bullets, hit FX, enemy AI (rushers, suppressors, guards,
   snipers, diving drones, shield elites, the Evil Twin) and the physics
   ragdoll layer. Every character - alive, downed or dead - is drawn by
   the SAME shared stickman renderer driven by the shared rig semantics
   (FL.animation.rigPoints / anglesFromPoints): a knockdown never swaps
   the character for a generic model, the rig itself goes physical.
   Verlet solver: 11 points, 10 bone sticks + 4 weak stabilizers,
   8 iterations. Blood is restrained crimson physics droplets with
   slope-aligned decals (teen-rated by design).
   Exposed as window.FAULTLINE.combat.
   ========================================================================== */
"use strict";

(function () {
  const NS = (window.FAULTLINE = window.FAULTLINE || {});
  const clamp = NS.engine.clamp;
  const lerp = NS.engine.lerp;
  const RIG = NS.animation.rigConstants;

  const RULES = NS.rules;
  const GRAVITY = RULES.PLAYER.gravity;
  const BULLET_LIFE = 1.4;
  const VIEW_W = 960, VIEW_H = 540;

  /* Shared with ONLINE 1V1: one weapon table in js/rules.js. */
  const WEAPONS = RULES.WEAPONS;
  const WEAPON_ORDER = RULES.WEAPON_ORDER;

  /* Role table: palette follows the style guide - red threat, orange elite.
     Every role has its own gun (gun = the weapon it drops on death), its own
     health/speed and its own power-up (power = shop item id it drops, which
     the player can pick up for the 2-slot power-up belt). */
  const ROLES = {
    rusher:    { hp: 26, speed: 190, color: "#ff2d55", fireDelay: 2.2, weapon: "pistol", gun: "pistol", power: "sprint_servo", melee: 12, meleeRange: 34, scale: 1.0 },
    suppressor:{ hp: 30, speed: 90,  color: "#ff2d55", fireDelay: 1.5, weapon: "ar",  gun: "ar", power: "ammo_belt", burst: 4, burstGap: 0.09, scale: 1.0 },
    guard:     { hp: 38, speed: 55,  color: "#ff4569", fireDelay: 2.0, weapon: "smg", gun: "smg", power: "iron_skin", burst: 3, burstGap: 0.08, scale: 1.06 },
    sniper:    { hp: 22, speed: 20,  color: "#ff2d55", fireDelay: 3.0, weapon: "sniper", gun: "dmr", power: "headhunter", charge: 0.9, scale: 0.98 },
    drone:     { hp: 16, speed: 120,  color: "#ff5d78", fireDelay: 2.4, weapon: null, gun: "seeker", power: "afterimage", dive: true, explode: 14, scale: 1.0 },
    elite:     { hp: 60, speed: 70,  color: "#ff7a30", fireDelay: 1.9, weapon: "smg", gun: "burst", power: "overcharge", burst: 5, burstGap: 0.07, shield: 2, scale: 1.14 },
    twin:      { hp: 380, speed: 230, color: "#ff2d55", fireDelay: 0.9, weapon: "ar", gun: "ar", power: "twin_slayer", burst: 5, burstGap: 0.07, boss: true, scale: 1.22 },
    /* --- ten new enemy types. gun = the weapon they drop when defeated.
       special = their own behavior in updateEnemies. Every type has a con. --- */
    pyro:       { hp: 34,  speed: 150, color: "#ff8a3d", fireDelay: 1.5, weapon: "pyro",       gun: "flamer",   power: "glass_cannon", special: "pyro",       burst: 3, burstGap: 0.18, scale: 1.0 },
    cryo:       { hp: 36,  speed: 80,  color: "#8fe6ff", fireDelay: 2.1, weapon: "cryo",       gun: "cryo",     power: "quick_hands",  special: "cryo",       scale: 1.02 },
    toxin:      { hp: 28,  speed: 95,  color: "#8dff5a", fireDelay: 1.9, weapon: "toxin",      gun: "toxin",    power: "leech_rounds", special: "toxin",      scale: 0.98 },
    arc:        { hp: 42,  speed: 75,  color: "#c58cff", fireDelay: 1.8, weapon: "arc",        gun: "arc",      power: "third_jump",   special: "arc",        scale: 1.05 },
    bulwark:    { hp: 46,  speed: 46,  color: "#5aa9e6", fireDelay: 1.7, weapon: "bulwark",    gun: "shotgun",  power: "bulwark",      special: "bulwark",    burst: 3, burstGap: 0.14, shield: 3, scale: 1.12 },
    medic:      { hp: 24,  speed: 110, color: "#3dffc0", fireDelay: 2.4, weapon: "medic",      gun: "smg",      power: "nano_regen",   special: "medic",      burst: 3, burstGap: 0.1, scale: 0.96 },
    jet:        { hp: 30,  speed: 130, color: "#5ad1ff", fireDelay: 1.7, weapon: "jet",        gun: "seeker",   power: "jump_cell",    special: "jet",        burst: 2, burstGap: 0.12, scale: 1.0 },
    bomber:     { hp: 38,  speed: 62,  color: "#ffe14d", fireDelay: 2.4, weapon: "bomber",     gun: "launcher", power: "golden_touch", special: "bomber",     scale: 1.06 },
    marksman:   { hp: 26,  speed: 34,  color: "#b85cff", fireDelay: 2.2, weapon: "marksman",   gun: "dmr",      power: "deep_pockets", special: "marksman",   charge: 1.1, scale: 1.0 },
    juggernaut: { hp: 130, speed: 34,  color: "#ff5a36", fireDelay: 2.6, weapon: "juggernaut", gun: "flak",     power: "titan_blood",  special: "juggernaut", burst: 6, burstGap: 0.09, scale: 1.3 }
  };
  const ENEMY_TYPES = ["pyro", "cryo", "toxin", "arc", "bulwark", "medic", "jet", "bomber", "marksman", "juggernaut"];

  /* ================================================================== *
   * Character style guide. Every character shares one skeleton and one
   * renderer; role style adds silhouette, headgear, bulk and accents so
   * each role reads at a glance while staying in the same neon world.
   * ================================================================== */
  const CHARACTER_STYLE = {
    hero:       { main: "#4df7ff", dark: "#06222b", accent: "#f4ffff", head: "runner",   shoulders: 7.4, bulk: 1.0,  scarf: true, scarfLong: true },
    rusher:     { main: "#ff2d55", dark: "#280912", accent: "#ffe1e6", head: "hood",     shoulders: 7.0, bulk: 0.96,  claws: true },
    suppressor: { main: "#ff2d55", dark: "#280912", accent: "#ffc4cf", head: "trooper",  shoulders: 7.8, bulk: 1.02, pack: true },
    guard:      { main: "#ff4569", dark: "#2c0b14", accent: "#ffd0d8", head: "helmet",   shoulders: 8.6, bulk: 1.08 },
    sniper:     { main: "#ff2d55", dark: "#240910", accent: "#ffe0a3", head: "marksman", shoulders: 7.2, bulk: 0.98, brim: true },
    elite:      { main: "#ff7a30", dark: "#2e1406", accent: "#ffe6c2", head: "heavy",    shoulders: 9.6, bulk: 1.14, pauldrons: true },
    twin:       { main: "#ff2d55", dark: "#1a050c", accent: "#7ef9ff", head: "twin",     shoulders: 8.4, bulk: 1.06, scarf: true, twin: true },
    /* --- ten new enemy types: each has its own color, silhouette and kit --- */
    pyro:       { main: "#ff8a3d", dark: "#30120a", accent: "#ffe2b0", head: "helmet",   shoulders: 8.2, bulk: 1.2,  pack: true },
    cryo:       { main: "#8fe6ff", dark: "#082433", accent: "#eafcff", head: "trooper",  shoulders: 8.2, bulk: 1.04, pack: true },
    toxin:      { main: "#8dff5a", dark: "#0e2a0a", accent: "#e9ffd6", head: "hood",     shoulders: 7.4, bulk: 0.96, pack: true },
    arc:        { main: "#c58cff", dark: "#1e0c33", accent: "#f1e2ff", head: "marksman", shoulders: 8.6, bulk: 1.06, brim: true },
    bulwark:    { main: "#5aa9e6", dark: "#0a1c2e", accent: "#d6ecff", head: "heavy",    shoulders: 10.4, bulk: 1.28, pauldrons: true },
    medic:      { main: "#3dffc0", dark: "#06261d", accent: "#e2fff7", head: "trooper",  shoulders: 7.4, bulk: 0.94, pack: true },
    jet:        { main: "#5ad1ff", dark: "#0a2233", accent: "#ffec9e", head: "helmet",   shoulders: 8.4, bulk: 1.02, pack: true, pauldrons: true },
    bomber:     { main: "#ffe14d", dark: "#2e2608", accent: "#fff8cf", head: "heavy",    shoulders: 9.6, bulk: 1.2,  pack: true, pauldrons: true },
    marksman:   { main: "#b85cff", dark: "#1c0a2e", accent: "#f0dcff", head: "marksman", shoulders: 7.6, bulk: 0.98, brim: true, scarf: true },
    juggernaut: { main: "#ff5a36", dark: "#2a0c05", accent: "#ffd9b0", head: "heavy",    shoulders: 12.0, bulk: 1.45, pauldrons: true }
  };

  const GUN_SHAPES = {
    ar:      { len: 27, body: 4.6, stock: 7, mag: 7, scope: 6, barrel: 9 },
    smg:     { len: 19, body: 4.8, stock: 3, mag: 8, scope: 0, barrel: 4 },
    shotgun: { len: 26, body: 4.0, stock: 8, pump: 8, scope: 0, barrel: 12 },
    pistol:  { len: 13, body: 4.0, stock: 0, grip: 6, scope: 0, barrel: 3 },
    sniper:  { len: 36, body: 3.8, stock: 9, mag: 5, scope: 11, barrel: 16 },
    burst:   { len: 25, body: 4.8, stock: 7, mag: 8, scope: 5, barrel: 8 },
    dmr:     { len: 32, body: 4.2, stock: 9, mag: 6, scope: 10, barrel: 14 },
    flak:    { len: 22, body: 6.4, stock: 7, pump: 6, scope: 0, barrel: 8 },
    seeker:  { len: 21, body: 5.0, stock: 4, mag: 7, scope: 7, barrel: 5 },
    launcher:{ len: 30, body: 6.8, stock: 6, mag: 0, scope: 5, barrel: 10 },
    rail:    { len: 38, body: 5.2, stock: 8, mag: 4, scope: 8, barrel: 18 }
  };

  function hexToRgb(hex) {
    let h = String(hex || "#ffffff").replace("#", "");
    if (h.length === 3) h = h.split("").map((c) => c + c).join("");
    const n = parseInt(h, 16);
    if (!isFinite(n)) return [255, 255, 255];
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  const rgbStr = (c, a) => (a === undefined || a >= 1
    ? `rgb(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])})`
    : `rgba(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${a})`);
  const mixRgb = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

  function rrect(ctx, x, y, w, h, r) {
    const rr = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.lineTo(x + w - rr, y); ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
    ctx.lineTo(x + w, y + h - rr); ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
    ctx.lineTo(x + rr, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
    ctx.lineTo(x, y + rr); ctx.quadraticCurveTo(x, y, x + rr, y);
    ctx.closePath();
  }

  /* Muzzle world position for a weapon held in `hand` (used so bullets and
     muzzle flashes come out of the barrel, not the character's chest). */
  function weaponMuzzle(hand, weaponName, aimAngle) {
    const shape = GUN_SHAPES[weaponName] || GUN_SHAPES.ar;
    const len = shape.len + shape.barrel * 0.85;
    return { x: hand.x + Math.cos(aimAngle) * len, y: hand.y + Math.sin(aimAngle) * len };
  }

  const state = {
    adaptation: { level: 0, tier: 0, dominant: "gun", tactics: { gun: 0, melee: 0, slide: 0, air: 0, reload: 0 } },
    enemies: [],
    bullets: [],
    ragdolls: [],
    bloodDecals: [],
    bloodDrops: [],
    fx: [],
    sheets: { muzzle: null, impact: null, blood: null, blood13: null, blood16: null, blood18: null },
    lightningHits: [],
    spawnMult: 1,
    hpMult: 1,
    mirrorRhythm: false,
    clock: 0,
    director: { queue: [], clock: 0, nextAt: 0.6, cap: 6, gap: 1.15, total: 0 }
  };

  /* ================================================================== *
   * Shared character renderer (hero, every enemy role and ragdolls all
   * draw through here, using the shared rig geometry).
   *   opts: { points (ragdoll) OR pose + x + y (rig origin = feet line),
   *           scale, facing, color, role, time, glow, hitFlash, alpha,
   *           shield, shieldFlash, aimAngle, weapon, lift }
   * ================================================================== */
  function drawCharacterWeapon(ctx, hand, weaponName, aimAngle, o) {
    const shape = GUN_SHAPES[weaponName] || GUN_SHAPES.ar;
    const s = o.scale || 1;
    const dark = "#050a0f", bodyC = "#1b2a36", steel = "#a9c0d0";
    ctx.save();
    ctx.translate(hand.x, hand.y);
    ctx.rotate(aimAngle);
    if (Math.cos(aimAngle) < 0) ctx.scale(1, -1);
    ctx.lineJoin = "round";
    /* stock */
    if (shape.stock) {
      ctx.fillStyle = dark; rrect(ctx, (-shape.stock - 1.5) * s, -3.4 * s, (shape.stock + 3) * s, 7 * s, 2 * s); ctx.fill();
      ctx.fillStyle = bodyC; rrect(ctx, -shape.stock * s, -2.4 * s, shape.stock * s, 5 * s, 1.6 * s); ctx.fill();
    }
    /* grip */
    ctx.fillStyle = dark; rrect(ctx, 1.2 * s, 0.8 * s, 5.2 * s, 8.6 * s, 1.6 * s); ctx.fill();
    ctx.fillStyle = "#243644"; rrect(ctx, 2 * s, 1.6 * s, 3.6 * s, 7 * s, 1.2 * s); ctx.fill();
    /* magazine */
    if (shape.mag) {
      ctx.fillStyle = dark; rrect(ctx, shape.len * 0.38 * s - 2.8 * s, 1.4 * s, 6.2 * s, (shape.mag + 2.4) * s, 1.7 * s); ctx.fill();
      ctx.fillStyle = "#31495c"; rrect(ctx, shape.len * 0.38 * s - 2 * s, 2 * s, 4.6 * s, shape.mag * s, 1.2 * s); ctx.fill();
    }
    /* receiver */
    ctx.fillStyle = dark; rrect(ctx, -2.6 * s, (-shape.body * 0.5 - 1.7) * s, (shape.len + 3) * s, (shape.body + 3.4) * s, 2.2 * s); ctx.fill();
    ctx.fillStyle = bodyC; rrect(ctx, -1.6 * s, (-shape.body * 0.5 - 0.6) * s, (shape.len + 1) * s, (shape.body + 1.2) * s, 1.5 * s); ctx.fill();
    /* rail highlight */
    ctx.fillStyle = steel; ctx.fillRect(2 * s, (-shape.body * 0.5 - 0.6) * s, shape.len * 0.56 * s, 1.4 * s);
    /* barrel */
    ctx.fillStyle = dark; rrect(ctx, (shape.len - 1.6) * s, -1.9 * s, (shape.barrel + 3.2) * s, 3.8 * s, 1.2 * s); ctx.fill();
    ctx.fillStyle = steel; rrect(ctx, shape.len * s, -1.2 * s, shape.barrel * s, 2.4 * s, 1 * s); ctx.fill();
    /* scope / pump */
    if (shape.scope) {
      ctx.fillStyle = dark; rrect(ctx, shape.len * 0.36 * s, (-shape.body * 0.5 - 5.4) * s, shape.scope * s, 3.8 * s, 1.4 * s); ctx.fill();
      ctx.fillStyle = steel; ctx.fillRect(shape.len * 0.36 * s + 1.2 * s, (-shape.body * 0.5 - 4.6) * s, (shape.scope - 2.4) * s, 1.4 * s);
    }
    if (shape.pump) {
      ctx.fillStyle = dark; rrect(ctx, shape.len * 0.52 * s, 0.2 * s, shape.pump * s, 4.2 * s, 1.4 * s); ctx.fill();
      ctx.fillStyle = "#31495c"; rrect(ctx, shape.len * 0.52 * s + 0.8 * s, 0.8 * s, (shape.pump - 1.6) * s, 2.8 * s, 1 * s); ctx.fill();
    }
    /* accent light strip */
    ctx.fillStyle = o.accent || steel;
    if (o.glow) { ctx.shadowColor = o.glow; ctx.shadowBlur = 6 * s; }
    ctx.fillRect(shape.len * 0.2 * s, -1.2 * s, shape.len * 0.3 * s, 1.5 * s);
    ctx.shadowBlur = 0;
    ctx.restore();
  }

  function drawStickman(ctx, opts) {
    const scale = opts.scale || 1;
    const role = opts.role || "generic";
    const style = CHARACTER_STYLE[role] || null;
    const color = opts.color || (style && style.main) || "#ff2d55";
    const mainRgb = hexToRgb(color);
    const darkRgb = style ? hexToRgb(style.dark) : [10, 12, 16];
    const accentRgb = hexToRgb(style && style.accent ? style.accent : "#ffe6ea");
    const facing = opts.facing === -1 ? -1 : 1;
    const hasPoints = !!opts.points;
    const P = opts.points || NS.animation.rigPoints(opts.pose, { x: opts.x, y: opts.y + (opts.lift || 0) }, scale, null, facing);
    const glow = opts.glow === undefined ? !hasPoints : !!opts.glow;
    const a = opts.alpha === undefined ? 1 : opts.alpha;
    if (a <= 0) return;
    const flash = (opts.hitFlash || 0) > 0;
    const time = opts.time || 0;
    const outline = flash ? "#ffffff" : rgbStr(darkRgb);
    const main = flash ? "#ffffff" : rgbStr(mainRgb);
    const mainHi = flash ? "#ffffff" : rgbStr(mixRgb(mainRgb, [255, 255, 255], 0.28));
    const mainLo = flash ? "#ffffff" : rgbStr(mixRgb(mainRgb, darkRgb, 0.42));
    const mainDim = flash ? "rgba(255,255,255,0.82)" : rgbStr(mixRgb(mainRgb, darkRgb, 0.58));
    const accent = flash ? "#ffffff" : rgbStr(accentRgb);
    const bs = (style ? style.bulk : 1) * scale;

    ctx.save();
    ctx.globalAlpha = a;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.shadowBlur = 0;

    /* grounded contact shadow (never for physical ragdolls) */
    if (!hasPoints && opts.groundShadow !== false) {
      ctx.fillStyle = "rgba(0, 0, 0, 0.34)";
      ctx.beginPath();
      ctx.ellipse(P.legLL.x + facing * 2 * scale, P.legLL.y + 2.5 * scale, 15 * scale, 3.2 * scale, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    const seg = (p1, p2, w, fill, doGlow) => {
      if (glow && doGlow) { ctx.shadowColor = color; ctx.shadowBlur = 7 * scale; } else ctx.shadowBlur = 0;
      ctx.strokeStyle = outline; ctx.lineWidth = w + 2.3 * scale;
      ctx.beginPath(); ctx.moveTo(p1.x, p1.y); ctx.lineTo(p2.x, p2.y); ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = fill; ctx.lineWidth = w;
      ctx.beginPath(); ctx.moveTo(p1.x, p1.y); ctx.lineTo(p2.x, p2.y); ctx.stroke();
    };
    const joint = (p, w, fill) => {
      ctx.fillStyle = outline; ctx.beginPath(); ctx.arc(p.x, p.y, w * 0.72 + 1.4 * scale, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = fill; ctx.beginPath(); ctx.arc(p.x, p.y, w * 0.72, 0, Math.PI * 2); ctx.fill();
    };
    const boot = (foot, fill) => {
      ctx.strokeStyle = outline; ctx.lineWidth = 5.6 * bs;
      ctx.beginPath(); ctx.moveTo(foot.x - facing * 1.2 * scale, foot.y - 0.6 * scale); ctx.lineTo(foot.x + facing * 5 * scale, foot.y + 0.9 * scale); ctx.stroke();
      ctx.strokeStyle = fill; ctx.lineWidth = 3.4 * bs;
      ctx.beginPath(); ctx.moveTo(foot.x - facing * 1 * scale, foot.y - 0.6 * scale); ctx.lineTo(foot.x + facing * 4.6 * scale, foot.y + 0.8 * scale); ctx.stroke();
    };

    /* ---- trailing scarf (hero + twin) behind the body ---- */
    if (style && style.scarf) {
      const wave = Math.sin(time * 8.5 + P.chest.x * 0.045);
      const wave2 = Math.sin(time * 8.5 + 1.3 + P.chest.x * 0.045);
      const nk = { x: P.chest.x - facing * 1.5 * scale, y: P.chest.y + 2.5 * scale };
      const len = (style.scarfLong ? 16 : 12) * scale;
      const m1 = { x: nk.x - facing * len * 0.62, y: nk.y - 1.5 * scale + wave * 2.4 * scale };
      const t1 = { x: nk.x - facing * len * 1.18, y: nk.y + 3.5 * scale + wave2 * 3.6 * scale };
      const scarfCol = style.twin ? accent : mainLo;
      seg(nk, m1, 4.0 * bs, scarfCol, true);
      seg(m1, t1, 2.6 * bs, style.twin ? accent : main, false);
    }

    const limbW = 4.5 * bs;

    /* ---- far limbs (left side) ---- */
    seg(P.hip, P.legLU, limbW, mainDim, false);
    seg(P.legLU, P.legLL, limbW * 0.84, mainDim, false);
    joint(P.legLU, limbW * 0.8, mainLo);
    boot(P.legLL, mainLo);
    seg(P.chest, P.armLU, limbW * 0.88, mainDim, false);
    seg(P.armLU, P.armLL, limbW * 0.76, mainDim, false);
    joint(P.armLU, limbW * 0.72, mainLo);
    ctx.fillStyle = outline; ctx.beginPath(); ctx.arc(P.armLL.x, P.armLL.y, 3.1 * bs, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = mainLo; ctx.beginPath(); ctx.arc(P.armLL.x, P.armLL.y, 2.1 * bs, 0, Math.PI * 2); ctx.fill();

    /* ---- back gear: suppressor ammo pack ---- */
    if (style && style.pack) {
      const px = P.chest.x - (P.chest.x - P.hip.x) * 0.5 - facing * 6.4 * scale;
      const py = P.chest.y + (P.hip.y - P.chest.y) * 0.38;
      ctx.fillStyle = outline; rrect(ctx, px - 4.6 * scale, py - 7.5 * scale, 9.2 * scale, 15 * scale, 2.2 * scale); ctx.fill();
      ctx.fillStyle = rgbStr(mixRgb(mainRgb, darkRgb, 0.55)); rrect(ctx, px - 3.4 * scale, py - 6.4 * scale, 6.8 * scale, 13 * scale, 1.6 * scale); ctx.fill();
      ctx.fillStyle = accent; ctx.fillRect(px - 2.4 * scale, py - 2.4 * scale, 4.8 * scale, 1.5 * scale);
      ctx.fillRect(px - 2.4 * scale, py + 1.2 * scale, 4.8 * scale, 1.5 * scale);
    }

    /* ---- torso: tapered jacket with armor chest core ---- */
    {
      const tdx = P.chest.x - P.hip.x, tdy = P.chest.y - P.hip.y;
      const tlen = Math.hypot(tdx, tdy) || 1;
      const ux = tdx / tlen, uy = tdy / tlen;
      const nx = -uy, ny = ux;
      const waistHalf = 5.0 * bs;
      const chestHalf = (style ? style.shoulders : 7.0) * bs;
      const tp = (t, off) => ({ x: P.hip.x + ux * tlen * t + nx * off, y: P.hip.y + uy * tlen * t + ny * off });
      const poly = [
        tp(-0.06, waistHalf * 0.55), tp(0.05, waistHalf), tp(0.52, chestHalf), tp(0.9, chestHalf * 0.94),
        tp(1.04, chestHalf * 0.58), tp(1.04, -chestHalf * 0.58), tp(0.9, -chestHalf * 0.94), tp(0.52, -chestHalf),
        tp(0.05, -waistHalf), tp(-0.06, -waistHalf * 0.55)
      ];
      const grad = ctx.createLinearGradient(P.hip.x, P.hip.y, P.chest.x, P.chest.y);
      grad.addColorStop(0, flash ? "#ffffff" : rgbStr(mixRgb(mainRgb, darkRgb, 0.32)));
      grad.addColorStop(0.62, main);
      grad.addColorStop(1, mainHi);
      ctx.beginPath();
      ctx.moveTo(poly[0].x, poly[0].y);
      for (let i = 1; i < poly.length; i += 1) ctx.lineTo(poly[i].x, poly[i].y);
      ctx.closePath();
      if (glow) { ctx.shadowColor = color; ctx.shadowBlur = 10 * scale; }
      ctx.fillStyle = grad; ctx.fill();
      ctx.shadowBlur = 0;
      ctx.lineWidth = 2.3 * scale; ctx.strokeStyle = outline; ctx.stroke();
      /* collar / armor plate on the chest */
      if (style && (style.pauldrons || style.twin || style.head === "trooper" || style.head === "heavy")) {
        const a1 = tp(0.58, chestHalf * 0.62), a2 = tp(0.58, -chestHalf * 0.62), a3 = tp(0.92, -chestHalf * 0.5), a4 = tp(0.92, chestHalf * 0.5);
        ctx.beginPath(); ctx.moveTo(a1.x, a1.y); ctx.lineTo(a2.x, a2.y); ctx.lineTo(a3.x, a3.y); ctx.lineTo(a4.x, a4.y); ctx.closePath();
        ctx.fillStyle = style.twin ? rgbStr(mixRgb(darkRgb, [30, 40, 60], 0.35)) : rgbStr(mixRgb(mainRgb, darkRgb, 0.5));
        ctx.fill(); ctx.lineWidth = 1.4 * scale; ctx.strokeStyle = outline; ctx.stroke();
      }
      /* chest core light */
      const core = tp(0.66, 0);
      if (glow) { ctx.shadowColor = accent; ctx.shadowBlur = 8 * scale; }
      ctx.fillStyle = accent; ctx.beginPath(); ctx.arc(core.x, core.y, 2.5 * scale, 0, Math.PI * 2); ctx.fill();
      ctx.shadowBlur = 0;
      /* pauldrons (elite / twin) */
      if (style && style.pauldrons) {
        for (const sideSign of [-1, 1]) {
          const pd = tp(0.86, sideSign * (chestHalf + 0.8 * scale));
          ctx.fillStyle = outline; ctx.beginPath(); ctx.arc(pd.x, pd.y, 5.2 * scale, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = rgbStr(mixRgb(mainRgb, darkRgb, 0.22)); ctx.beginPath(); ctx.arc(pd.x, pd.y, 3.9 * scale, 0, Math.PI * 2); ctx.fill();
          ctx.strokeStyle = accent; ctx.lineWidth = 1.3 * scale; ctx.beginPath(); ctx.arc(pd.x, pd.y, 3.0 * scale, -1.1, 1.1); ctx.stroke();
        }
      }
    }

    /* ---- near leg (right side) ---- */
    seg(P.hip, P.legRU, limbW * 1.04, main, true);
    seg(P.legRU, P.legRL, limbW * 0.86, main, false);
    joint(P.legRU, limbW * 0.84, mainHi);
    boot(P.legRL, main);

    /* ---- head + headgear ---- */
    const hr = (role === "elite" ? 8.2 : role === "twin" ? 7.6 : 7.3) * scale;
    const aim = opts.aimAngle === undefined ? (facing > 0 ? 0 : Math.PI) : opts.aimAngle;
    const adx = Math.cos(aim), ady = Math.sin(aim);
    if (style) {
      if (style.head === "runner") {
        /* swept-back runner fin */
        ctx.fillStyle = outline; ctx.beginPath();
        ctx.moveTo(P.head.x - facing * hr * 0.5, P.head.y - hr * 0.7);
        ctx.lineTo(P.head.x - facing * hr * 2.0, P.head.y - hr * 1.32);
        ctx.lineTo(P.head.x - facing * hr * 1.15, P.head.y - hr * 0.2); ctx.closePath(); ctx.fill();
        ctx.fillStyle = mainHi; ctx.beginPath();
        ctx.moveTo(P.head.x - facing * hr * 0.62, P.head.y - hr * 0.72);
        ctx.lineTo(P.head.x - facing * hr * 1.78, P.head.y - hr * 1.2);
        ctx.lineTo(P.head.x - facing * hr * 1.08, P.head.y - hr * 0.42); ctx.closePath(); ctx.fill();
      } else if (style.head === "hood") {
        ctx.fillStyle = outline; ctx.beginPath();
        ctx.moveTo(P.head.x - facing * hr * 0.5, P.head.y - hr * 0.85);
        ctx.lineTo(P.head.x - facing * hr * 2.1, P.head.y - hr * 0.55);
        ctx.lineTo(P.head.x - facing * hr * 0.2, P.head.y - hr * 0.2); ctx.closePath(); ctx.fill();
        ctx.fillStyle = mainLo; ctx.beginPath();
        ctx.moveTo(P.head.x - facing * hr * 0.55, P.head.y - hr * 0.75);
        ctx.lineTo(P.head.x - facing * hr * 1.85, P.head.y - hr * 0.58);
        ctx.lineTo(P.head.x - facing * hr * 0.4, P.head.y - hr * 0.36); ctx.closePath(); ctx.fill();
      } else if (style.head === "marksman") {
        /* wide brim + antenna */
        ctx.strokeStyle = outline; ctx.lineWidth = 3.4 * scale;
        ctx.beginPath(); ctx.moveTo(P.head.x - facing * hr * 1.35, P.head.y - hr * 0.48); ctx.lineTo(P.head.x + facing * hr * 1.0, P.head.y - hr * 0.48); ctx.stroke();
        ctx.strokeStyle = accent; ctx.lineWidth = 1.2 * scale;
        ctx.beginPath(); ctx.moveTo(P.head.x - facing * hr * 1.1, P.head.y - hr * 0.56); ctx.lineTo(P.head.x + facing * hr * 0.7, P.head.y - hr * 0.56); ctx.stroke();
        ctx.strokeStyle = outline; ctx.lineWidth = 1.6 * scale;
        ctx.beginPath(); ctx.moveTo(P.head.x - facing * hr * 0.7, P.head.y - hr * 0.8); ctx.lineTo(P.head.x - facing * hr * 1.25, P.head.y - hr * 1.75); ctx.stroke();
      } else if (style.head === "heavy") {
        /* heavy jaw guard */
        ctx.fillStyle = outline; rrect(ctx, P.head.x - hr * 0.85, P.head.y + hr * 0.25, hr * 1.7, hr * 0.72, 2.4 * scale); ctx.fill();
        ctx.fillStyle = rgbStr(mixRgb(mainRgb, darkRgb, 0.35)); rrect(ctx, P.head.x - hr * 0.68, P.head.y + hr * 0.36, hr * 1.36, hr * 0.46, 1.8 * scale); ctx.fill();
      } else if (style.head === "twin") {
        /* twin horns + crown ridge */
        for (const sideSign of [-1, 1]) {
          ctx.fillStyle = outline; ctx.beginPath();
          ctx.moveTo(P.head.x + sideSign * hr * 0.35 - facing * 0.2 * hr, P.head.y - hr * 0.62);
          ctx.lineTo(P.head.x + sideSign * hr * 0.95 - facing * 0.55 * hr, P.head.y - hr * 2.0);
          ctx.lineTo(P.head.x + sideSign * hr * 0.95 - facing * 0.05 * hr, P.head.y - hr * 0.55); ctx.closePath(); ctx.fill();
          ctx.fillStyle = accent; ctx.beginPath();
          ctx.moveTo(P.head.x + sideSign * hr * 0.62 - facing * 0.32 * hr, P.head.y - hr * 1.2);
          ctx.lineTo(P.head.x + sideSign * hr * 0.9 - facing * 0.52 * hr, P.head.y - hr * 1.92);
          ctx.lineTo(P.head.x + sideSign * hr * 0.84 - facing * 0.16 * hr, P.head.y - hr * 1.18); ctx.closePath(); ctx.fill();
        }
      }
    }
    /* helmet base */
    ctx.beginPath(); ctx.arc(P.head.x, P.head.y, hr, 0, Math.PI * 2);
    if (glow) { ctx.shadowColor = color; ctx.shadowBlur = 11 * scale; }
    const hg = ctx.createRadialGradient(P.head.x - hr * 0.35, P.head.y - hr * 0.4, hr * 0.15, P.head.x, P.head.y, hr * 1.05);
    hg.addColorStop(0, mainHi); hg.addColorStop(0.7, main); hg.addColorStop(1, flash ? "#fff" : rgbStr(mixRgb(mainRgb, darkRgb, 0.3)));
    ctx.fillStyle = hg; ctx.fill();
    ctx.shadowBlur = 0;
    ctx.lineWidth = 2.3 * scale; ctx.strokeStyle = outline; ctx.stroke();
    /* visor + eye slit, rotated toward the aim direction */
    ctx.save();
    ctx.translate(P.head.x + adx * hr * 0.3, P.head.y + ady * hr * 0.3);
    ctx.rotate(aim);
    if (Math.cos(aim) < 0) ctx.scale(1, -1);
    const vw = hr * 1.42, vh = hr * 0.82;
    ctx.fillStyle = flash ? "#ffffff" : "#04101a";
    rrect(ctx, -vw * 0.42, -vh * 0.5, vw, vh, 2.2 * scale); ctx.fill();
    ctx.fillStyle = accent;
    if (glow) { ctx.shadowColor = style ? rgbStr(accentRgb) : color; ctx.shadowBlur = 8 * scale; }
    rrect(ctx, -vw * 0.22, -vh * 0.16, vw * 0.5, Math.max(1.9, vh * 0.3), 1.2 * scale); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.restore();

    /* ---- near arm (right side) + hand ---- */
    seg(P.chest, P.armRU, limbW * 0.94, main, true);
    seg(P.armRU, P.armRL, limbW * 0.8, main, false);
    joint(P.armRU, limbW * 0.76, mainHi);
    ctx.fillStyle = outline; ctx.beginPath(); ctx.arc(P.armRL.x, P.armRL.y, 3.3 * bs, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = mainHi; ctx.beginPath(); ctx.arc(P.armRL.x, P.armRL.y, 2.3 * bs, 0, Math.PI * 2); ctx.fill();

    /* rusher claws on both hands */
    if (style && style.claws) {
      for (const hand of [P.armLL, P.armRL]) {
        const elbow = hand === P.armLL ? P.armLU : P.armRU;
        const ddx = hand.x - elbow.x, ddy = hand.y - elbow.y;
        const dl = Math.hypot(ddx, ddy) || 1;
        const ux2 = ddx / dl, uy2 = ddy / dl;
        ctx.strokeStyle = outline; ctx.lineWidth = 2.6 * scale;
        for (const spread of [-0.34, 0, 0.34]) {
          const cs = Math.cos(spread), sn = Math.sin(spread);
          const rx = ux2 * cs - uy2 * sn, ry = ux2 * sn + uy2 * cs;
          ctx.beginPath(); ctx.moveTo(hand.x, hand.y); ctx.lineTo(hand.x + rx * 8.5 * scale, hand.y + ry * 8.5 * scale); ctx.stroke();
        }
        if (glow) { ctx.shadowColor = color; ctx.shadowBlur = 7 * scale; }
        ctx.strokeStyle = accent; ctx.lineWidth = 1.3 * scale;
        for (const spread of [-0.34, 0, 0.34]) {
          const cs = Math.cos(spread), sn = Math.sin(spread);
          const rx = ux2 * cs - uy2 * sn, ry = ux2 * sn + uy2 * cs;
          ctx.beginPath(); ctx.moveTo(hand.x + rx * 1.5 * scale, hand.y + ry * 1.5 * scale); ctx.lineTo(hand.x + rx * 7.8 * scale, hand.y + ry * 7.8 * scale); ctx.stroke();
        }
        ctx.shadowBlur = 0;
      }
    }

    /* held weapon (aim arm) */
    if (opts.weapon && !hasPoints && style && !style.claws) {
      drawCharacterWeapon(ctx, P.armRL, opts.weapon, aim, { scale, glow, accent: style.twin ? accent : (flash ? "#fff" : rgbStr(accentRgb)), accentRgb: style.twin ? accent : (flash ? "#fff" : rgbStr(accentRgb)) });
    }

    /* reload tell: support hand moves to the magazine */
    if (opts.reloading && !hasPoints) {
      const mag = { x: P.armRL.x + facing * 3 * scale, y: P.armRL.y + 6 * scale };
      const sh = { x: P.chest.x - facing * 2 * scale, y: P.chest.y + 2 * scale };
      seg(sh, mag, limbW * 0.74, mainLo, false);
      seg(mag, mag, limbW * 0.74, mainLo, false);
      joint(mag, limbW * 0.66, mainHi);
    }

    /* elite energy shield bubble */
    if ((opts.shield || 0) > 0 || (opts.shieldFlash || 0) > 0) {
      const cx = P.chest.x, cy = (P.chest.y + P.hip.y) / 2;
      const R = 27 * scale;
      const pulse = 0.26 + 0.08 * Math.sin(time * 4.2) + (opts.shieldFlash || 0) * 0.5;
      ctx.save();
      const g2 = ctx.createRadialGradient(cx, cy, R * 0.55, cx, cy, R);
      g2.addColorStop(0, "rgba(255,122,48,0)");
      g2.addColorStop(0.78, `rgba(255,150,70,${0.05 + pulse * 0.1})`);
      g2.addColorStop(1, `rgba(255,188,110,${0.16 + pulse * 0.45})`);
      ctx.fillStyle = g2;
      ctx.beginPath(); ctx.ellipse(cx, cy - 4 * scale, R * 0.84, R * 1.04, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = `rgba(255,188,110,${0.3 + pulse * 0.55})`;
      ctx.lineWidth = 1.6 * scale; ctx.stroke();
      ctx.strokeStyle = `rgba(255,220,170,${0.18 + pulse * 0.3})`;
      ctx.lineWidth = 1 * scale;
      ctx.beginPath(); ctx.ellipse(cx, cy - 4 * scale, R * 0.62, R * 0.82, 0, -1.2, 0.4); ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
  }

  /* Hovering attack drone - its own silhouette instead of a humanoid. */
  function drawDrone(ctx, opts) {
    const s = opts.scale || 1, t = opts.time || 0;
    const mainRgb = hexToRgb(opts.color || "#ff5d78");
    const flash = (opts.hitFlash || 0) > 0;
    const col = flash ? "#ffffff" : rgbStr(mainRgb);
    const eyeCol = flash ? "#ffffff" : (opts.accent || "#ffd166");
    const glow = opts.glow !== false;
    const seed = opts.seed || 0;
    ctx.save();
    ctx.globalAlpha = opts.alpha === undefined ? 1 : opts.alpha;
    ctx.translate(opts.x, opts.y);
    ctx.rotate((opts.tilt || 0) + Math.sin(t * 2.2 + seed) * 0.05);
    /* rotor arms */
    ctx.lineCap = "round";
    ctx.strokeStyle = "#070d13"; ctx.lineWidth = 3.4 * s;
    ctx.beginPath(); ctx.moveTo(-12 * s, -2 * s); ctx.lineTo(-20 * s, -10 * s); ctx.moveTo(12 * s, -2 * s); ctx.lineTo(20 * s, -10 * s); ctx.stroke();
    ctx.strokeStyle = "#31465a"; ctx.lineWidth = 1.5 * s;
    ctx.beginPath(); ctx.moveTo(-12 * s, -2 * s); ctx.lineTo(-20 * s, -10 * s); ctx.moveTo(12 * s, -2 * s); ctx.lineTo(20 * s, -10 * s); ctx.stroke();
    /* spinning rotor blur */
    for (const side of [-1, 1]) {
      const rx = side * 21 * s, ry = -11 * s;
      const spin = Math.sin(t * 44 + side * 1.7 + seed);
      ctx.strokeStyle = "rgba(190, 222, 242, 0.6)"; ctx.lineWidth = 2.0 * s;
      ctx.beginPath(); ctx.ellipse(rx, ry, 10 * s, 2.0 * s + Math.abs(spin) * 0.8 * s, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = "rgba(8, 14, 20, 0.85)"; ctx.lineWidth = 2.4 * s;
      ctx.beginPath(); ctx.moveTo(rx - 7 * s * spin, ry); ctx.lineTo(rx + 7 * s * spin, ry); ctx.stroke();
    }
    /* chassis */
    if (glow) { ctx.shadowColor = col; ctx.shadowBlur = 10 * s; }
    ctx.fillStyle = "#070d13"; rrect(ctx, -15 * s, -8 * s, 30 * s, 17 * s, 5 * s); ctx.fill();
    ctx.shadowBlur = 0;
    const g = ctx.createLinearGradient(0, -8 * s, 0, 9 * s);
    g.addColorStop(0, flash ? "#fff" : rgbStr(mixRgb(mainRgb, [255, 255, 255], 0.28)));
    g.addColorStop(1, flash ? "#fff" : rgbStr(mixRgb(mainRgb, [10, 14, 20], 0.42)));
    ctx.fillStyle = g; rrect(ctx, -13.2 * s, -6.2 * s, 26.4 * s, 13.4 * s, 4 * s); ctx.fill();
    /* top plate + vent slats */
    ctx.fillStyle = "rgba(8, 14, 20, 0.78)"; rrect(ctx, -8 * s, -5.2 * s, 14 * s, 3.2 * s, 1.4 * s); ctx.fill();
    ctx.fillStyle = "rgba(210, 235, 250, 0.35)"; ctx.fillRect(-6 * s, -4.4 * s, 4 * s, 1.3 * s); ctx.fillRect(0, -4.4 * s, 4 * s, 1.3 * s);
    /* eye lens */
    ctx.fillStyle = "#06101a"; ctx.beginPath(); ctx.arc(4.4 * s, 1.6 * s, 4.8 * s, 0, Math.PI * 2); ctx.fill();
    if (glow) { ctx.shadowColor = eyeCol; ctx.shadowBlur = 9 * s; }
    ctx.fillStyle = eyeCol; ctx.beginPath(); ctx.arc(5.2 * s, 1.6 * s, 2.5 * s, 0, Math.PI * 2); ctx.fill();
    ctx.shadowBlur = 0;
    /* under-thruster glow */
    const th = 16 + Math.sin(t * 28 + seed) * 2.5;
    const tg = ctx.createLinearGradient(0, 9 * s, 0, 24 * s);
    tg.addColorStop(0, "rgba(255, 150, 70, 0.65)"); tg.addColorStop(1, "rgba(255, 90, 60, 0)");
    ctx.fillStyle = tg; ctx.beginPath(); ctx.moveTo(-6 * s, 9 * s); ctx.lineTo(0, th * s); ctx.lineTo(6 * s, 9 * s); ctx.closePath(); ctx.fill();
    if (opts.dive) {
      ctx.strokeStyle = "rgba(255, 100, 100, 0.55)"; ctx.lineWidth = 1.6 * s;
      ctx.beginPath(); ctx.moveTo(-17 * s, -3 * s); ctx.lineTo(-30 * s, -1 * s); ctx.moveTo(-16 * s, 3 * s); ctx.lineTo(-27 * s, 6 * s); ctx.stroke();
    }
    ctx.restore();
  }

  /* ================================================================== *
   * Ragdolls - the living rig goes physical
   * ================================================================== */
  function makeRagdollFromEnemy(enemy, impulse) {
    /* Build Verlet points AT the enemy's current drawn pose, so the
       transition is seamless: same body, same colors, now physics.
       enemy.y is the feet line for the hero (yIsFeet) and the anchor
       (feet - 26) for enemies. */
    const scale = enemy.scale || 1;
    const feetY = enemy.yIsFeet ? enemy.y + (enemy.lift || 0) : enemy.y + 26 * scale;
    const facing = enemy.facing === -1 ? -1 : 1;
    const P = NS.animation.rigPoints(enemy.pose, { x: enemy.x, y: feetY }, scale, null, facing);
    const pts = {
      head: { x: P.head.x, y: P.head.y, px: P.head.x, py: P.head.y, r: 5 },
      chest: { x: P.chest.x, y: P.chest.y, px: P.chest.x, py: P.chest.y, r: 5 },
      hip: { x: P.hip.x, y: P.hip.y, px: P.hip.x, py: P.hip.y, r: 4.5 },
      elbowL: { x: P.armLU.x, y: P.armLU.y, px: P.armLU.x, py: P.armLU.y, r: 3 },
      handL: { x: P.armLL.x, y: P.armLL.y, px: P.armLL.x, py: P.armLL.y, r: 2.6 },
      elbowR: { x: P.armRU.x, y: P.armRU.y, px: P.armRU.x, py: P.armRU.y, r: 3 },
      handR: { x: P.armRL.x, y: P.armRL.y, px: P.armRL.x, py: P.armRL.y, r: 2.6 },
      kneeL: { x: P.legLU.x, y: P.legLU.y, px: P.legLU.x, py: P.legLU.y, r: 3.4 },
      footL: { x: P.legLL.x, y: P.legLL.y, px: P.legLL.x, py: P.legLL.y, r: 2.8 },
      kneeR: { x: P.legRU.x, y: P.legRU.y, px: P.legRU.x, py: P.legRU.y, r: 3.4 },
      footR: { x: P.legRL.x, y: P.legRL.y, px: P.legRL.x, py: P.legRL.y, r: 2.8 }
    };
    const S = (a, b, len, stiff) => ({ a, b, len, stiff: stiff === undefined ? 1 : stiff });
    const dist = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);
    const sticks = [
      S(pts.hip, pts.chest, dist(pts.hip, pts.chest), 1),
      S(pts.chest, pts.head, dist(pts.chest, pts.head), 1),
      S(pts.chest, pts.elbowL, dist(pts.chest, pts.elbowL), 1),
      S(pts.elbowL, pts.handL, dist(pts.elbowL, pts.handL), 1),
      S(pts.chest, pts.elbowR, dist(pts.chest, pts.elbowR), 1),
      S(pts.elbowR, pts.handR, dist(pts.elbowR, pts.handR), 1),
      S(pts.hip, pts.kneeL, dist(pts.hip, pts.kneeL), 1),
      S(pts.kneeL, pts.footL, dist(pts.kneeL, pts.footL), 1),
      S(pts.hip, pts.kneeR, dist(pts.hip, pts.kneeR), 1),
      S(pts.kneeR, pts.footR, dist(pts.kneeR, pts.footR), 1),
      /* weak stabilizers keep the body readable without going stiff */
      S(pts.hip, pts.head, dist(pts.hip, pts.head), 0.25),
      S(pts.kneeL, pts.kneeR, dist(pts.kneeL, pts.kneeR), 0.06),
      S(pts.elbowL, pts.elbowR, dist(pts.elbowL, pts.elbowR), 0.05),
      S(pts.handL, pts.handR, dist(pts.handL, pts.handR), 0.04)
    ];

    /* Impulse (world units/sec) hits hardest at the wound and fades with
       distance, so a chest shot folds the body and a head shot snaps the
       neck. A perpendicular kick around the wound adds real torque. */
    const at = impulse.at || { x: pts.chest.x, y: pts.chest.y };
    const mag = Math.hypot(impulse.x, impulse.y) || 1;
    const spinKick = impulse.spin || 0;
    for (const p of Object.values(pts)) {
      const dxh = p.x - at.x, dyh = p.y - at.y;
      const rl = Math.hypot(dxh, dyh) || 1;
      const falloff = clamp(1 - rl / 96, 0.16, 1);
      const w = spinKick * 2.2 + (mag / 60) * rl * 0.02;
      const vx = impulse.x * falloff + (-dyh / rl) * w * 9;
      const vy = impulse.y * falloff + (dxh / rl) * w * 9;
      p.px = p.x - vx / 60;
      p.py = p.y - vy / 60;
    }

    return {
      points: pts,
      sticks,
      color: enemy.color || (CHARACTER_STYLE[enemy.role] && CHARACTER_STYLE[enemy.role].main) || "#ff2d55",
      role: enemy.role || "generic",
      scale,
      facing,
      aimAngle: enemy.aimAngle,
      spin: impulse.spin || 0,
      groundFriction: 0.86,
      restitution: 0.28,
      friction: 0.7,
      settled: 0,
      age: 0,
      enemyRef: enemy
    };
  }

  function stepRagdoll(r, dt, world) {
    const iterations = 8;
    const gravity = GRAVITY * dt * dt;
    const step = Math.min(dt, 1 / 60);
    const substeps = Math.max(1, Math.ceil(dt / (1 / 120)));
    const sdt = step / substeps;
    const g = GRAVITY * sdt * sdt;
    r.age += dt;

    for (let s = 0; s < substeps; s += 1) {
      for (const p of Object.values(r.points)) {
        const vx = (p.x - p.px) * 0.985;
        const vy = (p.y - p.py) * 0.985;
        p.px = p.x;
        p.py = p.y;
        p.x += vx;
        p.y += vy + g;
      }
      /* spin on the torso while airborne gives weight to launches */
      const chest = r.points.chest;
      if (r.spin) {
        const hip = r.points.hip;
        const ang = r.spin * sdt;
        const cx = (chest.x + hip.x) / 2, cy = (chest.y + hip.y) / 2;
        const rot = (pt) => {
          const dx = pt.x - cx, dy = pt.y - cy;
          pt.x = cx + dx * Math.cos(ang) - dy * Math.sin(ang);
          pt.y = cy + dx * Math.sin(ang) + dy * Math.cos(ang);
        };
        rot(chest); rot(hip); rot(r.points.head);
        r.spin *= 0.96;
      }
      for (let it = 0; it < iterations; it += 1) {
        for (const st of r.sticks) {
          const a = st.a, b = st.b;
          const dx = b.x - a.x, dy = b.y - a.y;
          const d = Math.hypot(dx, dy) || 0.0001;
          const diff = ((d - st.len) / d) * 0.5 * st.stiff;
          const ox = dx * diff, oy = dy * diff;
          a.x += ox; a.y += oy;
          b.x -= ox; b.y -= oy;
        }
        /* ground collision against nearby platforms */
        for (const p of Object.values(r.points)) {
          /* ragdoll limbs land on the floor under them, never on a deck overhead */
          const plat = world ? world.supportAt(p.x, p.y + p.r, 4) : null;
          if (plat && p.y > plat.y - p.r) {
            const vx = p.x - p.px, vy = p.y - p.py;
            p.y = plat.y - p.r;
            /* hard impacts bounce a little; soft contacts just rest */
            p.py = p.y + (vy > 2.2 ? vy * r.restitution : 0);
            /* tangential friction: boots and hands drag, they do not glide */
            p.px = p.x - vx * r.friction;
          }
          if (p.y > 700) { p.y = 700; p.py = p.y; } /* world floor catch */
        }
      }
    }
    /* settle meter for get-up + corpse rest */
    let motion = 0;
    for (const p of Object.values(r.points)) motion += Math.hypot(p.x - p.px, p.y - p.py);
    r.settled = motion < 1.2 ? r.settled + dt : 0;
  }

  function ragdollPose(r) {
    /* feed physical points back through the SAME rig the living enemy used */
    return {
      points: {
        hip: r.points.hip, chest: r.points.chest, head: r.points.head,
        legLU: r.points.kneeL, legLL: r.points.footL,
        legRU: r.points.kneeR, legRL: r.points.footR,
        armLU: r.points.elbowL, armLL: r.points.handL,
        armRU: r.points.elbowR, armRL: r.points.handR
      }
    };
  }

  /* ================================================================== *
   * Enemies
   * ================================================================== */
  /* ULTIMATE CUSTOM ROOF (js/custom.js): every enemy role gets a level from
     1 to 99. Level 1 is slow, weak and slow to react; level 99 is fast,
     strong and quick to react. Each factor runs from t = 0 (level 1) to
     t = 1 (level 99) on a concave curve (t^0.85) so the middle and high
     levels bite hard: speed = walk/run speed, hp = health, dmg = bullet /
     melee / blast damage, fire = fire rate, burst = burst gap speed, charge
     = charge and spin-up speed, react = awareness gain + alert + dodge
     cooldown, lead = aim lead, spread = shot spread (lower is tighter),
     dodge = how early it sees an incoming round, shot = bullet speed,
     heal = medic heal size. Without a custom night state.customLevels is null
     and every factor stays 1 (the normal game). */
  const CUSTOM_CURVE = {
    speed: [0.55, 2.8], hp: [0.5, 4.0], dmg: [0.5, 2.4], fire: [0.55, 2.1],
    burst: [0.55, 1.75], charge: [0.55, 2.2], react: [0.45, 2.6], lead: [0.4, 1.8],
    spread: [1.8, 0.3], dodge: [0.25, 1.0], shot: [0.85, 1.3], heal: [0.5, 1.8]
  };
  function customScale(level) {
    const lv = clamp(Math.round(Number(level) || 1), 1, 99);
    const t = Math.pow((lv - 1) / 98, 0.85);
    const out = { level: lv };
    for (const k of Object.keys(CUSTOM_CURVE)) {
      out[k] = CUSTOM_CURVE[k][0] + (CUSTOM_CURVE[k][1] - CUSTOM_CURVE[k][0]) * t;
    }
    return out;
  }

  /* NIGHT PRESSURE: the whole custom night gets harder as the AVERAGE level
     of the 17 roles climbs (0 = all level 1, 1 = all level 99). It raises the
     live-enemy cap, shortens the spawn gap, lifts the per-role limits, adds
     extra spawn hints per section, shrinks hearts and sends EVIL TWIN
     reinforcements at 75% / 50% / 25% boss HP (squad size = TWIN level). */
  const CUSTOM_NIGHT = {
    capBase: 6, capMax: 12, gapBase: 1.15, gapMin: 0.62,
    roleMax: 3, roleMaxBase: 2, heavyMax: 2, heavyMaxBase: 1,
    extraHints: 0.6, heartBase: 34, heartMin: 15,
    escortWaves: [0.75, 0.5, 0.25], escortAt: [20, 40, 75]
  };
  function customPressure(levels) {
    let sum = 0, n = 0;
    const src = levels || {};
    for (const role of Object.keys(ROLES)) {
      sum += clamp(Math.round(Number(src[role]) || 1), 1, 99);
      n += 1;
    }
    return n ? clamp((sum / n - 1) / 98, 0, 1) : 0;
  }
  function customNight(pressure) {
    const p = clamp(Number(pressure) || 0, 0, 1);
    return {
      pressure: p,
      cap: Math.round(CUSTOM_NIGHT.capBase + (CUSTOM_NIGHT.capMax - CUSTOM_NIGHT.capBase) * p),
      gap: CUSTOM_NIGHT.gapBase + (CUSTOM_NIGHT.gapMin - CUSTOM_NIGHT.gapBase) * p,
      roleMax: p >= 0.5 ? CUSTOM_NIGHT.roleMax : CUSTOM_NIGHT.roleMaxBase,
      heavyMax: p >= 0.7 ? CUSTOM_NIGHT.heavyMax : CUSTOM_NIGHT.heavyMaxBase,
      extraChance: CUSTOM_NIGHT.extraHints * p,
      heartHeal: Math.round(CUSTOM_NIGHT.heartBase + (CUSTOM_NIGHT.heartMin - CUSTOM_NIGHT.heartBase) * p),
      escortWaves: CUSTOM_NIGHT.escortWaves.slice()
    };
  }
  function customEscorts(twinLevel) {
    const lv = clamp(Math.round(Number(twinLevel) || 1), 1, 99);
    if (lv >= CUSTOM_NIGHT.escortAt[2]) return 3;
    if (lv >= CUSTOM_NIGHT.escortAt[1]) return 2;
    if (lv >= CUSTOM_NIGHT.escortAt[0]) return 1;
    return 0;
  }
  function levelOf(role) {
    return state.customLevels && state.customLevels[role] !== undefined ? state.customLevels[role] : null;
  }

  function makeEnemy(role, x, y, mods) {
    const base = ROLES[role] || ROLES.suppressor;
    const m = mods || {};
    const hpScale = (m.hpMult || 1) * (m.loop || 1);
    const sess = m.sessionMult || 1;
    const customLv = levelOf(role);
    const lvS = customLv === null ? null : customScale(customLv);
    return {
      role,
      level: lvS ? lvS.level : null,
      lv: lvS,
      x, y,
      vx: 0, vy: 0,
      scale: base.scale || 1,
      color: base.color,
      hp: base.hp * hpScale * (lvS ? lvS.hp : 1),
      maxHp: base.hp * hpScale * (lvS ? lvS.hp : 1),
      speed: base.speed * (1 + (sess - 1) * 0.5) * (lvS ? lvS.speed : 1),
      fireDelay: base.fireDelay / (1 + (sess - 1) * 0.45) / (lvS ? lvS.fire : 1),
      /* per-enemy stride signature: breaks the identical marching loop */
      animSeed: Math.random() * 6.283,
      gaitVar: 0.84 + Math.random() * 0.36,
      weapon: base.weapon,
      burst: base.burst,
      burstGap: base.burstGap ? base.burstGap / (lvS ? lvS.burst : 1) : base.burstGap,
      charge: base.charge ? base.charge / (lvS ? lvS.charge : 1) : base.charge,
      shield: base.shield || 0,
      maxShield: base.shield || 0,
      boss: !!base.boss,
      special: base.special || null,
      gun: base.gun || null,
      power: base.power || null,
      healTimer: 2.4 + Math.random() * 2,
      spinUp: 0,
      jetT: 0.4 + Math.random() * 0.8,
      dive: !!base.dive,
      explode: base.explode ? base.explode * (lvS ? lvS.dmg : 1) : base.explode,
      melee: base.melee ? base.melee * (lvS ? lvS.dmg : 1) : base.melee,
      meleeRange: base.meleeRange,
      phase: Math.random() * Math.PI * 2,
      fireTimer: 0.4 + Math.random() * 0.8,
      burstLeft: 0,
      state: "patrol",
      stateTimer: 0,
      alertTimer: 0,
      facing: -1,
      aimAngle: Math.PI,
      staggered: 0,
      hitFlash: 0,
      shieldFlash: 0,
      downed: false,
      dead: false,
      downTimer: 0,
      getUpTimer: 0,
      recover: 0,
      onGround: true,
      ragdoll: null,
      pose: null,
      homeX: x,
      alive: true
    };
  }

  /* Controlled spawning: a section only QUEUES its hints here. A director
     releases them one at a time and only while the number of living enemies
     on screen is under the cap, so a section never dumps its whole roster
     on screen at once. Limits: 6 living at loop 1, +1 per loop step, max 10;
     one spawn every ~1.1 s; max 2 of one role and 1 heavy role alive. */
  const SPAWN_LIMITS = { base: 6, max: 10, gap: 1.15, roleMax: 2, heavyMax: 1, stale: 380, ahead: 150 };
  const HEAVY_ROLES = { juggernaut: true, bulwark: true, elite: true, twin: true, boss: true };

  function freshDirector() {
    return { queue: [], clock: 0, nextAt: 0.6, cap: SPAWN_LIMITS.base, gap: SPAWN_LIMITS.gap, roleMax: SPAWN_LIMITS.roleMax, heavyMax: SPAWN_LIMITS.heavyMax, total: 0 };
  }
  function aliveRoleCount(role) {
    let n = 0;
    for (const e of state.enemies) if (e.alive !== false && !e.dead && e.role === role) n += 1;
    return n;
  }

  function activateSpawns(hints, mods) {
    const m = mods || {};
    const mult = clamp(m.spawnMult || 1, 0.1, 3);
    const loop = Math.max(1, m.loop || 1);
    const d = state.director || (state.director = freshDirector());
    d.cap = clamp(Math.round(SPAWN_LIMITS.base + (loop - 1) * 1.2), 4, SPAWN_LIMITS.max);
    d.gap = SPAWN_LIMITS.gap;
    d.roleMax = SPAWN_LIMITS.roleMax;
    d.heavyMax = SPAWN_LIMITS.heavyMax;
    /* custom night: NIGHT PRESSURE overrides cap, gap and role limits */
    if (m.customPressure !== undefined) {
      const plan = customNight(m.customPressure);
      d.cap = clamp(Math.round(plan.cap + (loop - 1) * 1.2), 4, 14);
      d.gap = plan.gap;
      d.roleMax = plan.roleMax;
      d.heavyMax = plan.heavyMax;
    }
    const before = d.queue.length;
    for (const hint of hints) {
      /* spacing gate: don't queue the same hint twice */
      if (hint.used) continue;
      const take = Math.random() < mult;
      if (!take && !hint.role.includes("sniper") && !hint.role.includes("drone")) continue;
      hint.used = true;
      d.queue.push({ x: hint.x, y: hint.y, role: hint.role, mods: m });
    }
    /* arrival order follows section order (left to right) */
    d.queue.sort((a, b) => a.x - b.x);
    return d.queue.length - before; /* hints queued, not spawned yet */
  }

  /* Called every frame from update(): releases due hints under the cap. */
  function tickSpawns(dt, ctxState) {
    const d = state.director;
    if (!d) return;
    d.clock += dt;
    const px = ctxState && ctxState.player ? ctxState.player.x : null;
    if (px !== null) {
      /* forget hints the player already ran past */
      let cut = 0;
      while (cut < d.queue.length && d.queue[cut].x < px - SPAWN_LIMITS.stale) cut += 1;
      if (cut > 0) d.queue.splice(0, cut);
    }
    if (!d.queue.length || d.clock < d.nextAt) return;
    /* count only living enemies on screen or ahead: strays left far behind
       must not block new spawns */
    let live = 0;
    for (const e of state.enemies) {
      if (e.alive === false || e.dead) continue;
      if (px !== null && e.x <= px - SPAWN_LIMITS.stale) continue;
      live += 1;
    }
    if (live >= d.cap) { d.nextAt = d.clock + 0.35; return; }
    /* first queued hint that is ahead of the player and under its role limit */
    let idx = -1;
    for (let i = 0; i < d.queue.length; i += 1) {
      const h = d.queue[i];
      if (px !== null && h.x < px + SPAWN_LIMITS.ahead) continue;
      const heavy = !!HEAVY_ROLES[h.role];
      if (aliveRoleCount(h.role) >= (heavy ? (d.heavyMax || SPAWN_LIMITS.heavyMax) : (d.roleMax || SPAWN_LIMITS.roleMax))) continue;
      idx = i;
      break;
    }
    if (idx < 0) { d.nextAt = d.clock + 0.35; return; }
    const hint = d.queue.splice(idx, 1)[0];
    state.enemies.push(makeEnemy(hint.role, hint.x, hint.y, hint.mods));
    d.total += 1;
    d.nextAt = d.clock + d.gap * (0.8 + Math.random() * 0.4);
  }

  function spawnEnemy(role, x, y, mods) {
    const e = makeEnemy(role, x, y, mods);
    state.enemies.push(e);
    return e;
  }

  /* Enemy animation: role-specific procedural poses over the shared rig.
     The gait phase advances with real horizontal distance (one cycle per
     ~70px walked), so feet do not skate and stationary enemies breathe
     instead of walking in place. Poses blend toward their target so state
     changes never snap. */
  const KNEEL_POSE = {
    chest: { angle: 24, ox: 0, oy: 0 }, head: { angle: 10, ox: 0, oy: 0 },
    armL_upper: { angle: 42, ox: 0, oy: 0 }, armL_lower: { angle: 20, ox: 0, oy: 0 },
    armR_upper: { angle: 38, ox: 0, oy: 0 }, armR_lower: { angle: 16, ox: 0, oy: 0 },
    legL_upper: { angle: 74, ox: 0, oy: 0 }, legL_lower: { angle: -104, ox: 0, oy: 0 },
    legR_upper: { angle: 20, ox: 0, oy: 0 }, legR_lower: { angle: -96, ox: 0, oy: 0 }
  };

  function enemyTargetPose(e, t) {
    const A = NS.animation;
    const role = e.role;
    const style = CHARACTER_STYLE[role] || CHARACTER_STYLE.suppressor;
    const speed = Math.abs(e.vx || 0);
    const grounded = e.onGround !== false;
    const moving = speed > 10 && grounded;
    const run = clamp(speed / 190, 0, 1.15);
    const animSeed = e.animSeed || 0;
    /* Each enemy advances its own gait phase at its own rate and phase offset,
       with a second harmonic in the stride, so two guards side by side never
       march in lockstep. */
    const ph = e.phase * (e.gaitVar || 1) + animSeed;
    const breathe = Math.sin(t * 2.0 + e.phase * 0.05 + animSeed) * 1.5;
    const sway = Math.sin(t * 1.25 + e.phase * 0.11 + animSeed) * (role === "elite" ? 1.0 : 1.6);
    const stance = role === "elite" ? 9 : role === "sniper" ? 8 : 5;
    let pose;
    if (moving) {
      const strideBias = 1 + Math.sin(animSeed * 2.3) * 0.16;
      const amp = (role === "rusher" ? 30 : role === "elite" ? 20 : 25) * (0.62 + run * 0.75) * strideBias;
      const harmonic = 0.16 * Math.sin(animSeed * 1.7);
      const sL = (Math.sin(ph) + harmonic * Math.sin(ph * 2 + animSeed)) * amp;
      const sR = (Math.sin(ph + Math.PI) + harmonic * Math.sin(ph * 2 + animSeed + 1.3)) * amp;
      const bendMul = 1 + 0.22 * Math.sin(animSeed * 3.1);
      const bendL = Math.max(0, -Math.sin(ph)) * (30 + run * 22) * bendMul;
      const bendR = Math.max(0, -Math.sin(ph + Math.PI)) * (30 + run * 22) * (2 - bendMul);
      const lean = (role === "rusher" ? 12 : 6) + run * 6;
      /* step bounce, shoulder roll and an occasional limp-like hitch */
      const bounce = Math.abs(Math.sin(ph)) * 1.8 * run;
      const roll = Math.sin(ph * 2 + animSeed) * 2.4 * run;
      pose = {
        chest: { angle: lean + roll, ox: 0, oy: 0 },
        head: { angle: -lean * 0.35 - bounce * 0.6, ox: 0, oy: 0 },
        armL_upper: { angle: sR * (0.85 + 0.08 * Math.sin(animSeed)), ox: 0, oy: 0 },
        armL_lower: { angle: -22 - Math.max(0, Math.sin(ph + Math.PI)) * 22, ox: 0, oy: 0 },
        armR_upper: { angle: sL * (0.85 - 0.08 * Math.sin(animSeed)), ox: 0, oy: 0 },
        armR_lower: { angle: -22 - Math.max(0, Math.sin(ph)) * 22, ox: 0, oy: 0 },
        legL_upper: { angle: sL, ox: 0, oy: 0 },
        legL_lower: { angle: -6 - bendL, ox: 0, oy: 0 },
        legR_upper: { angle: sR, ox: 0, oy: 0 },
        legR_lower: { angle: -6 - bendR, ox: 0, oy: 0 }
      };
      if (role === "rusher") {
        /* sprinting melee stance: both claw arms forward */
        pose.armL_upper = { angle: 34 + sR * 0.45, ox: 0, oy: 0 };
        pose.armL_lower = { angle: 74 + sR * 0.35, ox: 0, oy: 0 };
        pose.armR_upper = { angle: 30 + sL * 0.45, ox: 0, oy: 0 };
        pose.armR_lower = { angle: 70 + sL * 0.35, ox: 0, oy: 0 };
      }
    } else {
      pose = {
        chest: { angle: 1.5 + breathe * 0.22, ox: 0, oy: 0 },
        head: { angle: 0.5 + breathe * 0.18, ox: 0, oy: 0 },
        armL_upper: { angle: -8 + breathe + sway * 0.5, ox: 0, oy: 0 },
        armL_lower: { angle: -18, ox: 0, oy: 0 },
        armR_upper: { angle: 6 - breathe, ox: 0, oy: 0 },
        armR_lower: { angle: -14, ox: 0, oy: 0 },
        legL_upper: { angle: stance + sway * 0.4, ox: 0, oy: 0 },
        legL_lower: { angle: -6, ox: 0, oy: 0 },
        legR_upper: { angle: -stance + sway * 0.4, ox: 0, oy: 0 },
        legR_lower: { angle: -6, ox: 0, oy: 0 }
      };
    }
    /* aim arm: every armed role points its weapon at the player */
    const armed = !!e.weapon && role !== "rusher";
    const arm = A.aimArmAngles(e.aimAngle === undefined ? Math.PI : e.aimAngle, e.facing || 1);
    const local = arm.upper + 8;
    if (armed) {
      const firing = e.burstLeft > 0;
      const recoil = firing ? Math.sin(t * 38 + e.phase) * 2.2 : 0;
      pose.armR_upper = { angle: arm.upper + recoil, ox: 0, oy: 0 };
      pose.armR_lower = { angle: arm.lower + recoil + 2, ox: 0, oy: 0 };
      /* support arm cradles the foregrip */
      pose.armL_upper = { angle: clamp(local * 0.55 - 4, -40, 62), ox: 0, oy: 0 };
      pose.armL_lower = { angle: local - 2, ox: 0, oy: 0 };
      /* braced stance while aiming */
      pose.chest.angle += role === "sniper" ? 4 : 2;
      pose.head.angle = -pose.chest.angle * 0.3;
      if (role === "elite") { pose.legL_upper.angle = 8; pose.legR_upper.angle = -8; }
      if (role === "sniper") { pose.legL_upper.angle = 10; pose.legR_upper.angle = -10; }
    } else if (role === "rusher") {
      /* melee lunge swing right after a hit attempt */
      const swing = e.stateTimer > 0.55 ? clamp((e.stateTimer - 0.55) / 0.35, 0, 1) : 0;
      pose.chest.angle += swing * 10;
      pose.armR_upper = { angle: 34 + swing * 46, ox: 0, oy: 0 };
      pose.armR_lower = { angle: 74 + swing * 24, ox: 0, oy: 0 };
      pose.armL_upper = { angle: 20 - swing * 30, ox: 0, oy: 0 };
      pose.armL_lower = { angle: 60 - swing * 20, ox: 0, oy: 0 };
    }
    /* patrol: weapon lowered, not aiming */
    if (e.state === "patrol") {
      pose.armR_upper = { angle: 16 + Math.sin(ph) * (moving ? 14 : 0), ox: 0, oy: 0 };
      pose.armR_lower = { angle: 58, ox: 0, oy: 0 };
      if (moving) {
        pose.armL_upper = { angle: Math.sin(ph + Math.PI) * 18, ox: 0, oy: 0 };
        pose.armL_lower = { angle: -20, ox: 0, oy: 0 };
      } else {
        pose.armL_upper = { angle: -8 + breathe, ox: 0, oy: 0 };
        pose.armL_lower = { angle: -18, ox: 0, oy: 0 };
      }
    }
    return pose;
  }

  function enemyPose(e, t, dt) {
    if (e.role === "drone") return {};
    let target = enemyTargetPose(e, t);
    if (e.recover > 0) {
      const k = clamp(1 - e.recover / 0.32, 0, 1);
      target = NS.animation.blendPose(KNEEL_POSE, target, k);
    }
    if (!e.pose) return NS.animation.clonePose(target);
    return NS.animation.blendPose(e.pose, target, 1 - Math.exp(-17 * (dt || 1 / 60)));
  }

  /* Advanced awareness (feature 02): line-of-sight sampled against the
     rooftop geometry, plus hearing for gunfire, dashes and footsteps.
     Enemies keep a last-known position and search it instead of seeing
     through walls. Awareness values decay so stealth is possible. */
  function enemyHasLOS(e, player, world) {
    if (!world || !world.groundAt) return true;
    const x0 = e.x, y0 = e.y - 28 * (e.scale || 1);
    const x1 = player.x, y1 = player.y - 34;
    const steps = Math.max(4, Math.ceil(Math.abs(x1 - x0) / 18));
    for (let i = 1; i < steps; i += 1) {
      const k = i / steps;
      const sx = x0 + (x1 - x0) * k, sy = y0 + (y1 - y0) * k;
      /* line of sight is blocked only by solid masonry at the sample point */
      if (world.groundAt(sx, sy + 2)) return false;
    }
    return true;
  }

  function adaptationEnabled() {
    let experiments = {};
    try { experiments = NS.engine.storageGet("experiments", {}) || {}; } catch (e) { experiments = {}; }
    if (experiments.expAdaptiveAI) return 1.5;
    return (NS.engine.settings && NS.engine.settings.adaptiveAI === false) ? 0 : 1;
  }

  function updateAdaptation(dt, player) {
    const mult = adaptationEnabled();
    if (mult <= 0) { state.adaptation.level = 0; return; }
    const mem = player.tacticMemory || {};
    const keys = ["gun", "melee", "slide", "air", "reload"];
    let total = 0, top = "gun", topVal = 0;
    for (const k of keys) { const v = mem[k] || 0; total += v; if (v > topVal) { topVal = v; top = k; } }
    for (const k of keys) state.adaptation.tactics[k] = Math.max(0, (state.adaptation.tactics[k] || 0) - dt * 0.03);
    if (total > 0.9) {
      const share = topVal / total;
      if (share > 0.48) {
        const before = state.adaptation.tactics[top] || 0;
        state.adaptation.tactics[top] = Math.min(1, before + dt * 0.11 * mult);
        state.adaptation.level = Math.min(1, (state.adaptation.level || 0) + dt * 0.05 * mult);
        state.adaptation.dominant = top;
        const tier = Math.floor(state.adaptation.level * 4);
        if (tier > (state.adaptation.tier || 0)) {
          state.adaptation.tier = tier;
          if (NS.diagnostics && tier >= 1) {
            NS.diagnostics.announce(`ENEMIES ADAPT (${tier}/4): countering repeated ${top.toUpperCase()} tactics`, "warn");
            if (NS.ops) NS.ops.recordEvent("adaptation", { text: `enemy adaptation tier ${tier} vs ${top}` });
          }
        }
      }
    } else if (total < 0.2) {
      state.adaptation.level = Math.max(0, (state.adaptation.level || 0) - dt * 0.04);
      state.adaptation.tier = Math.floor(state.adaptation.level * 4);
    }
  }

  function updateEnemies(dt, ctxState) {
    const player = ctxState.player;
    const world = ctxState.world;
    const rules = ctxState.rules || {};
    const t = ctxState.time || 0;
    updateAdaptation(dt, player);
    const adapt = state.adaptation || { level: 0, tactics: {} };
    const adaptGun = adapt.tactics.gun || 0;
    const adaptMelee = adapt.tactics.melee || 0;
    const adaptSlide = adapt.tactics.slide || 0;
    const adaptAir = adapt.tactics.air || 0;
    const adaptReload = adapt.tactics.reload || 0;
    const playerNoise = (player.recoil > 0.12 ? 520 : 0); /* gunfire is loud */
    const playerSpeed = Math.hypot(player.vx || 0, player.vy || 0);
    const playerSprite = NS.game && NS.game.player ? NS.game.player() : null;
    /* Tactic AI (ported from original Faultline): enemies lead their shots
       and sidestep incoming fire. A live settings toggle can switch it off. */
    const tacticAi = ctxState.tacticAi !== undefined ? ctxState.tacticAi : !(NS.engine.settings && NS.engine.settings.tacticAi === false);

    for (const e of state.enemies) {
      if (e.dead) {
        /* Dead bodies keep their ragdoll physics until the body rests, then
           fade out. The white hit flash is cleared here (it used to stay
           stuck at its kill value, which is why shot ragdolls looked white). */
        e.hitFlash = 0;
        e.ragdollFlash = Math.max(0, (e.ragdollFlash || 0) - dt * 2.4);
        if (e.ragdoll) {
          stepRagdoll(e.ragdoll, dt, world);
          const hip = e.ragdoll.points.hip;
          e.x = hip.x; e.y = hip.y + 26;
          if (e.ragdoll.settled > 1.5) { e.corpse = e.ragdoll; e.ragdoll = null; }
        } else if (e.corpse) {
          stepRagdoll(e.corpse, dt, world);
          if (e.corpse.age > 22) e.alive = false;
        }
        continue;
      }
      e.hitFlash = Math.max(0, e.hitFlash - dt * 5);
      e.shieldFlash = Math.max(0, e.shieldFlash - dt * 3);
      e.staggered = Math.max(0, e.staggered - dt);
      e.recover = Math.max(0, e.recover - dt);
      e.dodgeCooldown = Math.max(0, (e.dodgeCooldown || 0) - dt);
      if (e.dodgeTimer > 0) e.dodgeTimer = Math.max(0, e.dodgeTimer - dt);
      if (e.evade > 0) e.evade = Math.max(0, e.evade - dt);
      /* awareness model: sight cone/range + line of sight + hearing */
      const los = enemyHasLOS(e, player, world);
      const rawDist = Math.hypot(player.x - e.x, (player.y - 30) - e.y);
      e.awareness = e.awareness === undefined ? (e.state !== "patrol" ? 1 : 0) : e.awareness;
      let cue = 0;
      if (los && rawDist < 520) cue = Math.max(cue, 2.0 * (1 - rawDist / 760));
      if (rawDist < playerNoise) cue = Math.max(cue, 1.25 * (1 - rawDist / (playerNoise + 60)));
      if (rawDist < 210 && playerSpeed > 180) cue = Math.max(cue, 0.8);
      if (playerSprite && playerSprite.reloading > 0 && rawDist < 260) cue = Math.max(cue, 0.7);
      if (e.boss || e.twin) cue = Math.max(cue, 1.4);
      if (cue > 0) {
        e.awareness = Math.min(1.6, e.awareness + dt * (0.7 + cue * 1.4) * (e.lv ? e.lv.react : 1));
        if (los) { e.lastSeenX = player.x; e.lastSeenY = player.y; e.lastSeenT = t; }
      } else {
        e.awareness = Math.max(0, e.awareness - dt * (e.state === "search" ? 0.22 : 0.42));
      }
      e.alerted = e.awareness >= 0.55;
      /* aim angle toward the player's chest (or last-known spot while unsure) */
      if (!e.downed) e.aimAngle = Math.atan2((player.y - 44) - (e.y - 28), player.x - e.x);

      if (e.downed) {
        if (e.ragdoll) {
          stepRagdoll(e.ragdoll, dt, world);
          /* bleed while downed */
          if (!e.dead && e.ragdoll.settled < 0.4 && Math.random() < dt * 6) {
            spawnBlood(e.ragdoll.points.chest.x, e.ragdoll.points.chest.y, 1, 30, world);
          }
          const px = e.ragdoll.points.hip.x;
          const py = e.ragdoll.points.hip.y;
          e.x = px; e.y = py + 26;
          e.downTimer -= dt;
          if (e.downTimer <= 0 && !e.dead) {
            /* get up: stand back up on the ground at the ragdoll's spot,
               then blend from a kneel back to the combat stance */
            const plat = world.supportAt(e.x, e.y, 40);
            e.downed = false;
            e.ragdoll = null;
            e.vx = 0; e.vy = 0;
            if (plat) { e.y = plat.y - 26 * (e.scale || 1); e.onGround = true; }
            e.recover = 0.32;
            e.pose = null;
            e.state = "alert";
            e.alertTimer = 0.3;
            if (NS.audio) NS.audio.sfx("ragdoll", { minInterval: 300 });
          } else if (e.dead && e.ragdoll.settled > 1.5) {
            e.corpse = e.ragdoll;
            e.ragdoll = null;
          }
        } else if (e.corpse) {
          stepRagdoll(e.corpse, dt, world);
        }
        continue;
      }

      /* ===== alive AI ===== */
      const dx = player.x - e.x;
      const distToPlayer = Math.abs(dx);
      /* stand height aware: the floor under the enemy's own feet */
      const ground = world.supportAt(e.x, e.y + 26 * (e.scale || 1), 30);
      const gY = ground ? ground.y : 460;
      e.stateTimer -= dt;

      /* sidestep an incoming player bullet (non-boss, off cooldown) */
      if (tacticAi && !e.boss && e.state !== "patrol" && e.staggered <= 0 && e.alerted !== false && (e.dodgeCooldown || 0) <= 0) {
        const bodyY = e.y - 26 * (e.scale || 1);
        /* custom night: a low level sees a round late, a high level sees it early */
        const dodgeWin = e.lv ? 70 + 130 * e.lv.dodge : 170;
        for (const b of state.bullets) {
          if (!b.friendly || b.life <= 0) continue;
          if (Math.abs(b.x - e.x) > dodgeWin || Math.abs(b.y - bodyY) > 42) continue;
          if (Math.sign(b.vx || 1) !== Math.sign(e.x - b.x)) continue;
          e.vx = -Math.sign(b.vx || 1) * (e.speed * 2.2 + 170);
          e.dodgeTimer = 0.2;
          e.dodgeCooldown = 0.85 * (1 - adaptGun * 0.2) / clamp(e.lv ? e.lv.react : 1, 0.45, 2.6); /* adaptive: tighter dodge timing vs gun spam */
          e.evade = 0.2; /* juke window: rounds pass through the dodge */
          if (e.role !== "sniper" && e.role !== "drone" && e.onGround) e.vy = -300;
          e.dodges = (e.dodges || 0) + 1;
          spawnFx("impact", e.x, bodyY, 0.7, "#9fe6ff");
          break;
        }
      }

      if (e.staggered > 0) {
        e.vx *= 0.9;
      } else if (e.dodgeTimer > 0) {
        /* dodge burst keeps its sideways velocity for a moment */
      } else if (e.state === "patrol") {
        e.vx = Math.sin(t * 0.7 + e.phase) * e.speed * 0.4;
        if (e.awareness >= 0.55) {
          e.state = "alert";
          e.alertTimer = 0.45 / clamp(e.lv ? e.lv.react : 1, 0.45, 2.6);
          e.facing = Math.sign((e.lastSeenX !== undefined ? e.lastSeenX : player.x) - e.x) || 1;
          if (NS.audio) NS.audio.sfx("uiHover", { minInterval: 800, key: e.role });
        }
      } else if (e.state === "alert") {
        e.alertTimer -= dt;
        const tx = e.lastSeenX !== undefined ? e.lastSeenX : player.x;
        e.facing = Math.sign(tx - e.x) || e.facing;
        e.vx = e.facing * e.speed * 0.3;
        if (e.alertTimer <= 0) e.state = "search";
      } else if ((e.state === "search" || e.state === "engage") && e.awareness < 0.4) {
        /* Lost the player: sweep toward the last-known position, then relax. */
        const tx = e.lastSeenX !== undefined ? e.lastSeenX : e.x;
        const since = t - (e.lastSeenT === undefined ? -99 : e.lastSeenT);
        if (since > 4.5) {
          e.state = "patrol";
          e.vx = 0;
          e.awareness = 0;
        } else {
          e.facing = Math.sign(tx - e.x) || e.facing;
          e.vx = Math.abs(tx - e.x) > 18 ? e.facing * e.speed * 0.75 : 0;
          if (ground) {
            if (e.x < ground.x0 + 16) e.vx = Math.max(0, e.vx);
            if (e.x > ground.x1 - 16) e.vx = Math.min(0, e.vx);
          }
        }
      } else if (e.state === "search" || e.state === "engage") {
        e.state = "engage";
        e.facing = Math.sign(dx) || e.facing;
        /* field medic: pulses a heal to nearby wounded allies every ~3.2 s.
           Con: weak gun, low HP, and it runs away when the player gets close. */
        if (e.special === "medic") {
          e.healTimer = (e.healTimer || 0) - dt;
          if (e.healTimer <= 0) {
            e.healTimer = 3.2;
            let healed = 0;
            for (const a of state.enemies) {
              if (a === e || a.dead || a.downed || a.alive === false) continue;
              if (Math.hypot(a.x - e.x, a.y - e.y) > 230) continue;
              if (a.hp >= a.maxHp) continue;
              a.hp = Math.min(a.maxHp, a.hp + Math.max(4, a.maxHp * 0.14 * (e.lv ? e.lv.heal : 1)));
              healed += 1;
              spawnFx("impact", a.x, a.y - 30, 0.9, "#3dffc0");
            }
            if (healed) spawnFx("impact", e.x, e.y - 34, 1.4, "#3dffc0");
          }
        }
        /* jet trooper: hops with a short burst from its pack. Con: only two
           rounds per burst and it must land between hops. */
        if (e.special === "jet") {
          e.jetT = (e.jetT || 0) - dt;
          if (e.onGround && e.jetT <= 0) {
            e.vy = -560;
            e.jetT = 1.7 + Math.random() * 0.7;
          }
        }
        if (e.role === "rusher") {
          e.vx = e.facing * e.speed;
          if (distToPlayer < e.meleeRange && Math.abs(player.y - e.y) < 50 && e.stateTimer <= 0) {
            hurtPlayer(ctxState, e.melee, e.facing);
            e.stateTimer = 0.9 / clamp(e.lv ? e.lv.fire : 1, 0.55, 2.1);
            if (NS.audio) NS.audio.sfx("push", { minInterval: 250 });
          }
          if (distToPlayer < 200 && Math.random() < dt * 0.8) { e.vy = -620; }
        } else if (e.role === "drone") {
          /* hover, align altitude, dive */
          const targetY = player.y - 130;
          e.y += clamp(targetY - e.y, -60, 60) * dt * 2;
          e.vx = e.facing * e.speed * 0.8;
          if (distToPlayer < 170 && e.stateTimer <= 0) {
            e.state = "dive";
            e.vy = 900;
            e.stateTimer = 1.2;
          }
        } else {
          /* adaptive: back off further when the player spams melee, and
             close a little when the player spams slow aerial shots */
          const desiredByRole = { suppressor: 260, guard: 180, pyro: 95, cryo: 250, toxin: 300, arc: 240, bulwark: 130, medic: 330, jet: 220, bomber: 230, marksman: 430, juggernaut: 190 };
          const desired = (desiredByRole[e.role] || 420)
            + adaptMelee * 55 - adaptAir * 14;
          if (e.special === "medic" && distToPlayer < 210) e.vx = -e.facing * e.speed;
          else if (distToPlayer > desired + 40) e.vx = e.facing * e.speed;
          else if (distToPlayer < desired - 40) e.vx = -e.facing * e.speed;
          else e.vx *= 0.8;
          /* keep on the platform */
          if (ground) {
            if (e.x < ground.x0 + 16) e.vx = Math.max(0, e.vx);
            if (e.x > ground.x1 - 16) e.vx = Math.min(0, e.vx);
          }
        }

        /* firing: needs awareness (except bosses / already-committed duelists) */
        const awareToFire = e.boss || e.twin || e.awareness >= 0.6 || e.state === "engage" && los;
        if (e.weapon && distToPlayer < 620 && e.staggered <= 0 && awareToFire) {
          if (e.weapon === "sniper" || e.special === "marksman") {
            e.chargeT = (e.chargeT || 0) + dt;
            if (e.chargeT >= (e.charge || 0.9)) {
              e.chargeT = 0;
              fireEnemyBullet(e, player, e.special === "marksman" ? 1500 : 900, e.special === "marksman" ? 12 : 14, ctxState, tacticAi);
            }
          } else if (e.fireTimer <= 0) {
            /* juggernaut: 0.65 s spin-up before its six-round burst.
               Con: very slow, big target, and the spin-up sound warns you. */
            const spinNeed = 0.65 / (e.lv ? e.lv.charge : 1);
            if (e.special === "juggernaut" && (e.spinUp || 0) < spinNeed) {
              e.spinUp = (e.spinUp || 0) + dt;
              e.fireTimer = 0.05;
              if (NS.audio && Math.random() < dt * 8) NS.audio.sfx("uiHover", { minInterval: 90, key: "jugspin" });
            } else {
            /* adaptive reload punish: suppressors briefly tighten timing while the player reloads */
            const reloadPunish = (playerSprite && playerSprite.reloading > 0) ? adaptReload * 0.14 : 0;
            e.fireTimer = Math.max(0.18, e.fireDelay - reloadPunish) + Math.random() * 0.3;
            e.spinUp = 0;
            if (state.mirrorRhythm && player.triggerRhythm) {
              /* Mirror Match: fire when the player fires */
              if (player.triggerRhythm() && Math.random() < 0.8) {
                e.fireTimer = Math.max(0.12, e.fireDelay * 0.4);
                e.burstLeft = e.burst || 3;
              } else {
                e.burstLeft = 0;
              }
            } else {
              e.burstLeft = e.burst || 1;
            }
            }
          } else {
            e.fireTimer -= dt;
          }
          if (e.burstLeft > 0) {
            e.burstTimer = (e.burstTimer || 0) - dt;
            if (e.burstTimer <= 0) {
              e.burstTimer = e.burstGap || 0.08;
              e.burstLeft -= 1;
              fireEnemyBullet(e, player, 480 + Math.random() * 90, 7, ctxState, tacticAi);
            }
          }
        } else if (e.role === "drone" && e.state === "dive") {
          e.vy = 900;
          if (distToPlayer < 40 || e.y > gY - 20) {
            explodeDrone(e, ctxState);
          }
        }
      }

      /* physics */
      if (e.role !== "drone") {
        e.vy += GRAVITY * dt;
        e.y += e.vy * dt;
        const stand = 26 * (e.scale || 1);
        if (e.y > gY - stand) {
          e.y = gY - stand;
          e.vy = 0;
          e.onGround = true;
        } else {
          e.onGround = false;
        }
      } else {
        e.y += e.vy * dt;
        e.vy *= 0.9;
      }
      const prevX = e.x;
      e.x += e.vx * dt;
      /* wall hitboxes: stop at building side walls, deck edges, tunnel piers
         and lintels instead of walking through them. The body box is the
         drawn figure: feet at e.y + 26*scale, about 48*scale tall and
         24*scale wide. A blocked enemy loses its speed, so the gait phase
         stops too and it no longer walks in place inside the wall. */
      const wallScale = e.scale || 1;
      const wallRes = e.role === "drone"
        ? world.wallMove(prevX, e.x, e.y + 10 * wallScale, 12 * wallScale, 26 * wallScale)
        : world.wallMove(prevX, e.x, e.y + 26 * wallScale, 12 * wallScale, 48 * wallScale);
      if (wallRes.hit) e.vx = 0;
      e.x = wallRes.x;
      /* gait phase follows actual distance rolled (one cycle ~ 70px x scale) */
      if (Math.abs(e.vx) > 8 && e.onGround) {
        e.phase += (Math.abs(e.vx) * dt) / (70 * (e.scale || 1)) * Math.PI * 2;
      }
      e.pose = enemyPose(e, t, dt);

      /* despawn far-behind strays */
      if (e.x < player.x - 900) e.alive = false;
    }

    state.enemies = state.enemies.filter((e) => e.alive !== false && !(e.dead && !e.corpse && !e.ragdoll));
  }

  const SPECIAL_TONE = { pyro: "#ff8a3d", cryo: "#8fe6ff", toxin: "#8dff5a", arc: "#c58cff", bulwark: "#9fd0ff", medic: "#3dffc0", jet: "#5ad1ff", bomber: "#ffe14d", marksman: "#b85cff", juggernaut: "#ff5a36" };

  function fireEnemyBullet(e, player, speed, dmg, ctxState, tacticAi) {
    let aim = e.aimAngle === undefined ? Math.atan2((player.y - 44) - (e.y - 28), player.x - e.x) : e.aimAngle;
    const scale = e.scale || 1;
    /* every new enemy type fires its own round. Cons are baked in:
       pyro = short range, cryo/toxin = slow light rounds, arc = heavy but slow cycle,
       bomber = arcing bomb with a long fuse, bulwark/medic/jet/juggernaut = light rounds. */
    const spec = e.special || null;
    let bSpeed = speed, bDmg = dmg, bLife = BULLET_LIFE, bTone = SPECIAL_TONE[spec] || "#ff2d55";
    const extra = {};
    if (spec === "pyro") { bSpeed = 470; bDmg = 4; bLife = 0.36; }
    else if (spec === "cryo") { bSpeed = 640; bDmg = 5; extra.status = { kind: "slow", amount: 1.6 }; }
    else if (spec === "toxin") { bSpeed = 560; bDmg = 4; extra.gravity = 240; extra.status = { kind: "poison", amount: 4 }; }
    else if (spec === "arc") { bSpeed = 1080; bDmg = 10; }
    else if (spec === "bulwark") { bSpeed = 520; bDmg = 6; }
    else if (spec === "medic") { bSpeed = 520; bDmg = 4; }
    else if (spec === "jet") { bSpeed = 560; bDmg = 5; }
    else if (spec === "bomber") { bSpeed = 460; bDmg = 12; bLife = 3.4; extra.gravity = 520; extra.explode = 54; }
    else if (spec === "marksman") { bSpeed = 1500; bDmg = 12; }
    else if (spec === "juggernaut") { bSpeed = 560; bDmg = 6; }
    /* ULTIMATE CUSTOM ROOF: the role's level scales bullet damage and speed */
    if (e.lv) { bSpeed *= e.lv.shot; bDmg *= e.lv.dmg; }
    /* Tactical lead: aim at where the runner is going, capped so a full-speed
       dash cannot pull the shot wildly off the rooftop. */
    if (tacticAi) {
      const lead = (({ sniper: 0.34, twin: 0.24, elite: 0.22, guard: 0.2, suppressor: 0.17, rusher: 0.12 })[e.role] || 0.16) * (e.lv ? e.lv.lead : 1);
      const tx = player.x + clamp((player.vx || 0) * lead, -85, 85);
      const ty = (player.y - 44) + clamp((player.vy || 0) * lead * 0.45, -60, 60);
      aim = Math.atan2(ty - (e.y - 20 * scale), tx - e.x);
      e.aimAngle = aim;
      e.leadShots = (e.leadShots || 0) + 1;
    }
    const spread = (spec === "pyro" ? 0.16 : spec === "juggernaut" || spec === "arc" ? 0.05 : 0.07) * (e.lv ? e.lv.spread : 1);
    const ang = aim + (Math.random() - 0.5) * spread - ((spec === "toxin" || spec === "bomber") ? 0.35 : 0);
    /* bullets leave from the gun muzzle on the aim arm */
    const mx = e.x + Math.cos(aim) * 26 * scale;
    const my = (e.y - 20 * scale) + Math.sin(aim) * 26 * scale;
    state.bullets.push(Object.assign({
      x: mx, y: my,
      vx: Math.cos(ang) * bSpeed, vy: Math.sin(ang) * bSpeed,
      dmg: bDmg, friendly: false, life: bLife, tone: bTone, special: spec
    }, extra));
    spawnFx("muzzle", mx + Math.cos(aim) * 6, my + Math.sin(aim) * 6, 0.8, bTone);
    if (NS.audio) {
      if (NS.audio.sfxAt) NS.audio.sfxAt("shootPistol", e.x, player.x, { minInterval: 90, key: "enemy" + (e.id || "") });
      else NS.audio.sfx("shootPistol", { minInterval: 90, key: "enemy" });
    }
  }

  function explodeDrone(e, ctxState) {
    e.alive = false;
    spawnFx("impact", e.x, e.y - 20, 1.4, "#ff7a30");
    spawnBlood(e.x, e.y - 20, 4, 60, ctxState.world);
    if (Math.hypot(ctxState.player.x - e.x, ctxState.player.y - e.y) < 70) {
      hurtPlayer(ctxState, e.explode, Math.sign(ctxState.player.x - e.x));
    }
    if (NS.audio) NS.audio.sfx("ragdoll");
  }

  /* ================================================================== *
   * Damage entry points
   * ================================================================== */
  function hurtPlayer(ctxState, dmg, dir) {
    if (ctxState.hurtPlayer) ctxState.hurtPlayer(dmg, dir);
  }

  function damageEnemy(e, dmg, dir, atPoint, opts) {
    /* XP SHOP powerups for the current run: +damage, bonus vs bosses */
    const bonus = (NS.profile && NS.profile.bonus) ? NS.profile.bonus() : {};
    let mult = bonus.dmgMult || 1;
    if (e.boss && bonus.twinMult) mult *= bonus.twinMult;
    dmg *= mult;
    /* elite shield eats hits */
    if (e.shield > 0) {
      e.shield -= 1;
      e.shieldFlash = 1;
      if (NS.audio) NS.audio.sfx("hit", { minInterval: 60 });
      spawnFx("impact", atPoint.x, atPoint.y, 1, "#ff7a30");
      return { shielded: true };
    }
    e.hp -= dmg;
    e.hitFlash = 0.14;
    e.staggered = Math.max(e.staggered, 0.18);
    spawnBlood(atPoint.x, atPoint.y, 2, 55, null, dir);
    if (e.hp <= 0) {
      killEnemy(e, dir, atPoint, opts);
      return { killed: true };
    }
    /* heavy hits knock down */
    const knockdown = (opts && opts.knockdown) || dmg >= 16;
    if (knockdown && !e.boss) {
      knockdownEnemy(e, dir, atPoint, opts);
    }
    if (NS.audio) NS.audio.sfx("hit", { minInterval: 40 });
    return { hit: true };
  }

  function knockdownEnemy(e, dir, atPoint, opts) {
    e.downed = true;
    e.downTimer = 3.6;
    const power = (opts && opts.power) || 300;
    e.ragdoll = makeRagdollFromEnemy(e, {
      x: dir * power, y: -power * 0.55, at: atPoint,
      spin: dir * (2 + Math.random() * 3)
    });
    if (NS.audio) NS.audio.sfx("ragdoll", { minInterval: 80 });
  }

  function killEnemy(e, dir, atPoint, opts) {
    const wasRagdoll = e.ragdoll;
    const head = !!(opts && opts.headshot);
    e.dead = true;
    e.downed = true;
    e.downTimer = 9999;
    /* No stuck white flash on a body: hitFlash is cleared and a short
       ragdollFlash fades out in updateEnemies. */
    e.hitFlash = 0;
    e.ragdollFlash = atPoint ? 0.22 : 0.14;
    const power = (opts && opts.power) || 430;
    if (!wasRagdoll) {
      e.ragdoll = makeRagdollFromEnemy(e, {
        x: dir * power,
        y: -(head ? 340 : 210 + Math.min(230, power * 0.45)),
        at: atPoint,
        spin: dir * (head ? 7 : 4) * (0.9 + Math.random() * 0.5)
      });
      /* entry wound spray */
      if (atPoint) spawnBlood(atPoint.x, atPoint.y, 4, 70 + Math.min(60, power * 0.08), null, dir);
    } else {
      /* already downed: the killing shot punches the existing ragdoll near
         the wound, so the body twists instead of sliding as one block */
      const r = wasRagdoll;
      const at = atPoint || r.points.chest;
      for (const p of Object.values(r.points)) {
        const f = clamp(1 - Math.hypot(p.x - at.x, p.y - at.y) / 90, 0.2, 1);
        p.px -= dir * (head ? 9 : 6.5) * f;
        p.py -= (head ? 5.5 : 3.4) * f;
      }
      r.spin = (r.spin || 0) + dir * (head ? 10 : 7);
      r.settled = 0;
      spawnBlood(at.x, at.y, 3, 60, null, dir);
    }
    if (NS.audio) NS.audio.sfx("kill", { minInterval: 60 });
    if (opts && opts.onKill) opts.onKill(e);
  }

  /* Bullets hitting a downed enemy's ragdoll: a local impulse at the wound
     (scaled by damage) plus a little torque, and damage if still alive. */
  function damageRagdoll(e, atPoint, dmg, dir, opts) {
    const bonus = (NS.profile && NS.profile.bonus) ? NS.profile.bonus() : {};
    const dealt = (Number(dmg) || 0) * (bonus.dmgMult || 1);
    const r = e.ragdoll || e.corpse;
    if (r) {
      const at = atPoint || r.points.chest;
      const push = 2 + Math.min(11, dealt * 0.2);
      for (const p of Object.values(r.points)) {
        const f = clamp(1 - Math.hypot(p.x - at.x, p.y - at.y) / 88, 0.15, 1);
        p.px -= dir * push * f;
        p.py -= push * 0.45 * f;
      }
      r.spin = (r.spin || 0) + dir * (2 + Math.min(6, dealt * 0.1));
      r.settled = 0;
      if (e.ragdoll) e.ragdollFlash = 0.1;
    }
    if (!e.dead) {
      e.hp -= dealt;
      e.hitFlash = 0.12;
      spawnBlood(atPoint.x, atPoint.y, 2, 50, null, dir);
      if (e.hp <= 0) killEnemy(e, dir, atPoint, opts);
    } else {
      e.hitFlash = 0;
    }
  }

  /* ================================================================== *
   * Weapons (player)
   * ================================================================== */
  function firePlayerWeapon(shooter, weaponId, aimX, aimY, mods) {
    const w = weaponById(weaponId);
    const dir = shooter.facing || 1;
    /* shots leave from the drawn muzzle when the caller supplies it */
    const originX = shooter.originX !== undefined ? shooter.originX : shooter.x + dir * 18;
    const originY = shooter.originY !== undefined ? shooter.originY : shooter.y - 34;
    const ang = Math.atan2(aimY - originY, aimX - originX);
    const spreadScale = (mods && mods.spreadMult) || 1;
    let fired = false;
    for (let i = 0; i < w.pellets; i += 1) {
      const spread = (Math.random() - 0.5) * w.spread * Math.PI / 180 * 2 * spreadScale;
      const a = ang + spread;
      state.bullets.push({
        x: originX + Math.cos(a) * 12, y: originY + Math.sin(a) * 12,
        vx: Math.cos(a) * w.speed, vy: Math.sin(a) * w.speed,
        dmg: w.dmg, friendly: true, life: BULLET_LIFE, tone: w.tone,
        knock: w.knock, weapon: weaponId,
        pierce: w.pierce || 0, explode: w.explode || 0, homing: w.homing || 0,
        weakMult: w.weakMult || 1.9, hitIds: []
      });
      fired = true;
    }
    spawnFx("muzzle", originX + Math.cos(ang) * 14, originY + Math.sin(ang) * 14, 1, w.tone);
    if (NS.audio) NS.audio.sfx(w.sfx, { minInterval: 30 });
    return fired;
  }

  function weaponById(id) {
    return WEAPONS[id] || WEAPONS.ar;
  }

  /* ================================================================== *
   * Bullets + collisions
   * ================================================================== */
  function updateBullets(dt, ctxState) {
    const player = ctxState.player;
    const world = ctxState.world;
    const rules = ctxState.rules || {};
    const dmgMult = rules.playerDmgMult || 1;

    for (const b of state.bullets) {
      b.life -= dt;
      if (b.life <= 0) {
        b.dead = true;
        if (!b.friendly && b.explode > 0) explodeEnemyBullet(b, ctxState, b.x, b.y);
        continue;
      }
      if (!b.friendly && b.gravity) b.vy += b.gravity * dt;
      if (b.friendly && b.homing > 0) steerHoming(b, dt);
      const steps = Math.max(1, Math.ceil(Math.hypot(b.vx, b.vy) * dt / 14));
      for (let s = 0; s < steps && !b.dead; s += 1) {
        b.x += b.vx * dt / steps;
        b.y += b.vy * dt / steps;

        /* world collision: height-aware. Roofs stop the round from their top
           down; decks are 16 px slabs, so shots fly cleanly under a deck and
           hit the roof, wall or floor below at the right height. */
        const plat = world.groundAt(b.x, b.y);
        if (plat) {
          b.dead = true;
          if (b.explode > 0 && !b.friendly) explodeEnemyBullet(b, ctxState, b.x, plat.y - 2);
          else if (b.explode > 0) explodeBullet(b, ctxState, b.x, plat.y - 2, null);
          else spawnFx("impact", b.x, plat.y - 2, 0.8, "#9fb4c4");
          break;
        }
        if (b.y < -60 || b.y > 700) { b.dead = true; break; }
        /* interactive environment: rounds can rupture barrels, vents and crates */
        if (world.hitPropsNear && (b.friendly || Math.abs(b.y - (player.y - 30)) < 140)) {
          const struck = world.hitPropsNear(b.x, b.y, 2, b.friendly ? b.dmg * dmgMult : 8, Math.sign(b.vx) || 1);
          if (struck) {
            b.dead = true;
            if (b.explode > 0) explodeBullet(b, ctxState, b.x, b.y, null);
            else spawnFx("impact", b.x, b.y, 0.8, "#ffd27a");
            break;
          }
        }

        if (b.friendly) {
          /* enemy hit tests: head weak spot, then body segments */
          for (const e of state.enemies) {
            if (e.alive === false) continue;
            if (b.hitIds && b.hitIds.indexOf(e) >= 0) continue;
            if (e.downed && e.ragdoll) {
              if (bulletHitsRagdoll(b, e.ragdoll)) {
                b.dead = true;
                if (b.explode > 0) explodeBullet(b, ctxState, b.x, b.y, e);
                damageRagdoll(e, { x: b.x, y: b.y }, b.dmg * dmgMult, Math.sign(b.vx) || 1, { onKill: ctxState.onKill });
                spawnFx("impact", b.x, b.y, 0.7, "#ff5d78");
                break;
              }
              continue;
            }
            if (e.corpse && bulletHitsRagdoll(b, e.corpse)) {
              b.dead = true;
              damageRagdoll(e, { x: b.x, y: b.y }, 0, Math.sign(b.vx) || 1, { onKill: ctxState.onKill });
              spawnFx("impact", b.x, b.y, 0.6, "#5a6874");
              break;
            }
            if (e.downed || e.dead) continue;
            if (e.evade > 0) continue; /* mid-dodge: the shot whistles past */
            const hit = bulletHitsEnemy(b, e);
            if (hit) {
              const dir = Math.sign(b.vx) || 1;
              const dmg = b.dmg * dmgMult * (hit.weakspot ? (b.weakMult || 1.9) : 1);
              damageEnemy(e, dmg, dir, { x: b.x, y: b.y }, {
                knockdown: hit.weakspot || b.knock >= 200 || b.explode > 0,
                headshot: !!hit.weakspot,
                power: b.knock * 1.4,
                onKill: ctxState.onKill
              });
              if (hit.weakspot && ctxState.onWeakspot) ctxState.onWeakspot(e, hit.zone || "head", b);
              if (hit.weakspot) {
                if (NS.audio) NS.audio.sfx("crit", { minInterval: 120 });
                spawnFx("impact", b.x, b.y, 1.3, "#ffd166");
              } else {
                spawnFx("impact", b.x, b.y, 0.9, "#ff5d78");
              }
              if (b.explode > 0) {
                b.dead = true;
                explodeBullet(b, ctxState, b.x, b.y, e);
              } else if (b.pierce > 0) {
                /* rail rounds pass through and lose some punch per body */
                b.pierce -= 1;
                b.hitIds.push(e);
                b.dmg *= 0.85;
              } else {
                b.dead = true;
              }
              break;
            }
          }
        } else {
          /* enemy bullet vs player */
          if (player && player.hittable && !player.hittable()) { continue; }
          const hitW = b.explode > 0 ? 20 : 14;
          /* crouching lowers the hero: the hurtbox moves down and shrinks */
          const crouchK = player ? clamp(player.crouch || 0, 0, 1) : 0;
          const hitH = (b.explode > 0 ? 36 : 30) - crouchK * 12;
          const playerCy = (player ? player.y : 0) - 30 + crouchK * 12;
          if (player && Math.abs(b.x - player.x) < hitW && Math.abs(b.y - playerCy) < hitH) {
            b.dead = true;
            if (b.explode > 0) {
              explodeEnemyBullet(b, ctxState, b.x, b.y);
            } else {
              hurtPlayer(ctxState, b.dmg, Math.sign(b.vx) || 1);
              if (b.status && ctxState.applyStatus) ctxState.applyStatus(b.status.kind, b.status.amount);
              spawnFx("impact", b.x, b.y, 0.9, b.tone || "#ff2d55");
            }
          }
        }
      }
    }
    state.bullets = state.bullets.filter((b) => !b.dead);
  }

  /* Seeker rounds bend toward the closest target for a short window. */
  function steerHoming(b, dt) {
    b.homingAge = (b.homingAge || 0) + dt;
    if (b.homingAge > 0.55) return;
    let best = null, bd = 520;
    for (const e of state.enemies) {
      if (e.dead || e.downed || e.alive === false) continue;
      const d = Math.hypot(e.x - b.x, (e.y - 26 * (e.scale || 1)) - b.y);
      if (d < bd) { bd = d; best = e; }
    }
    if (!best) return;
    const speed = Math.hypot(b.vx, b.vy) || 1;
    const tx = best.x - b.x, ty = (best.y - 26 * (best.scale || 1)) - b.y;
    const tl = Math.hypot(tx, ty) || 1;
    const turn = clamp(b.homing * 5.2 * dt, 0, 0.22);
    let mx = lerp(b.vx / speed, tx / tl, turn);
    let my = lerp(b.vy / speed, ty / tl, turn);
    const ml = Math.hypot(mx, my) || 1;
    b.vx = (mx / ml) * speed;
    b.vy = (my / ml) * speed;
  }

  /* Arc Launcher splash: full damage on the direct target, 55% falloff at
     half the radius on nearby standing enemies, and a shove for ragdolls. */
  function explodeBullet(b, ctxState, x, y, direct) {
    const radius = b.explode;
    const dir = Math.sign(b.vx) || 1;
    spawnFx("impact", x, y, 2.2, "#ff9f43");
    if (ctxState && ctxState.onExplosion) ctxState.onExplosion(x, y, radius);
    for (const e of state.enemies) {
      if (e === direct || e.alive === false) continue;
      const ey = e.y - 26 * (e.scale || 1);
      const d = Math.hypot(e.x - x, ey - y);
      if (d > radius) continue;
      if (e.downed && e.ragdoll) {
        for (const p of Object.values(e.ragdoll.points)) { p.px -= dir * 2.6; p.py -= 1.4; }
        if (!e.dead) damageRagdoll(e, { x: e.x, y: ey }, b.dmg * 0.5, dir, { onKill: ctxState && ctxState.onKill });
      } else if (!e.downed && !e.dead) {
        damageEnemy(e, b.dmg * 0.55 * clamp(1 - (d / radius) * 0.5, 0.3, 1), dir, { x: e.x, y: ey }, {
          knockdown: true, power: 260, onKill: ctxState && ctxState.onKill
        });
      }
    }
    if (NS.audio) NS.audio.sfx("ragdoll", { minInterval: 120 });
  }

  /* Enemy bomb splash: hits the player inside the blast radius with falloff. */
  function explodeEnemyBullet(b, ctxState, x, y) {
    const radius = b.explode || 50;
    spawnFx("impact", x, y, 2.2, "#ffe14d");
    if (ctxState && ctxState.onExplosion) ctxState.onExplosion(x, y, radius);
    const p = ctxState && ctxState.player;
    if (p && p.hittable && p.hittable()) {
      const d = Math.hypot(p.x - x, (p.y - 30) - y);
      if (d < radius) {
        hurtPlayer(ctxState, Math.ceil((b.dmg || 12) * clamp(1 - (d / radius) * 0.55, 0.35, 1)), Math.sign(p.x - x) || 1);
        spawnFx("impact", p.x, p.y - 30, 1.2, "#ffe14d");
      }
    }
    if (NS.audio) NS.audio.sfx("ragdoll", { minInterval: 120 });
  }

  function bulletHitsEnemy(b, e) {
    /* skeletal hit test: head circle (weak spot) then bone segments */
    const scale = e.scale || 1;
    if (e.role === "drone") {
      const d = Math.hypot(b.x - e.x, b.y - (e.y - 8));
      if (d < 7 * scale) return { weakspot: true, zone: "core" };
      if (d < 19 * scale) return { weakspot: false };
      return null;
    }
    const P = NS.animation.rigPoints(e.pose || {}, { x: e.x, y: e.y + 26 * scale }, scale, null, e.facing || 1);
    const headR = 9.5 * scale + 3;
    if (Math.hypot(b.x - P.head.x, b.y - P.head.y) < headR) return { weakspot: true, zone: "head" };
    const chestR = 13 * scale;
    if (Math.hypot(b.x - P.chest.x, b.y - P.chest.y) < chestR) return { weakspot: false };
    const segs = [
      [P.hip, P.chest], [P.chest, P.head],
      [P.hip, P.legLU], [P.legLU, P.legLL], [P.hip, P.legRU], [P.legRU, P.legRL],
      [P.chest, P.armLU], [P.armLU, P.armLL], [P.chest, P.armRU], [P.armRU, P.armRL]
    ];
    for (const [a, c] of segs) {
      if (pointSegmentDist(b.x, b.y, a.x, a.y, c.x, c.y) < 5.5 * scale) return { weakspot: false };
    }
    return null;
  }

  function bulletHitsRagdoll(b, r) {
    for (const p of Object.values(r.points)) {
      if (Math.hypot(b.x - p.x, b.y - p.y) < p.r + 5) return true;
    }
    return false;
  }

  function pointSegmentDist(px, py, x1, y1, x2, y2) {
    const dx = x2 - x1, dy = y2 - y1;
    const len2 = dx * dx + dy * dy || 1;
    let t = ((px - x1) * dx + (py - y1) * dy) / len2;
    t = clamp(t, 0, 1);
    return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
  }

  /* ================================================================== *
   * Blood + FX
   * ================================================================== */
  function dropCap() {
    const q = NS.engine.settings.quality;
    return q === "brokepc" ? 28 : q === "low" ? 70 : 200;
  }

  /* Blood realism modes: each tier has its own floor splat texture, radius
     (world hit radius), draw size and drop/particle scale.
     13+: small stylized arc splat; 16+: medium realistic radial splat;
     18+: large heavy massacre splat (adults only, behind the 3x YES gate). */
  function bloodRealism() {
    const mode = (NS.engine.settings && NS.engine.settings.bloodMode) || "16+";
    if (mode === "13+") return { mode, drops: 0.45, big: 0.62, fx: 0.65, life: 0.65, cap: 0.45, splat: 1, splatArt: "blood13", splatRadius: 8, splatSize: 24, splatAlpha: 0.62, dropColor: "rgba(214, 62, 78, 0.82)" };
    if (mode === "18+") return { mode, drops: 1.95, big: 1.5, fx: 1.5, life: 1.55, cap: 1.7, splat: 3, splatArt: "blood18", splatRadius: 28, splatSize: 88, splatAlpha: 0.78, dropColor: "rgba(120, 20, 32, 0.92)" };
    return { mode: "16+", drops: 1, big: 1, fx: 1, life: 1, cap: 1, splat: 2, splatArt: "blood16", splatRadius: 14, splatSize: 44, splatAlpha: 0.68, dropColor: "rgba(160, 36, 56, 0.86)" };
  }

  function spawnBlood(x, y, count, speed, world, dir) {
    const br = bloodRealism();
    const density = NS.engine.settings.particleDensity * NS.engine.perf.adaptiveScale;
    const n = Math.max(br.mode === "13+" ? (Math.random() < 0.5 ? 1 : 0) : 1, Math.round(count * density * br.drops));
    for (let i = 0; i < n; i += 1) {
      const a = (dir || 1) * (0.4 + Math.random() * 0.9) + (Math.random() - 0.5);
      const s = speed * (0.35 + Math.random() * 0.8) * (0.8 + br.big * 0.25);
      state.bloodDrops.push({
        x, y,
        vx: Math.cos(a) * s, vy: Math.sin(a) * s - 60,
        life: 2.4 * (0.8 + br.life * 0.3), r: (1.5 + Math.random() * 2.0) * br.big
      });
    }
    const cap = Math.round(dropCap() * br.cap);
    if (state.bloodDrops.length > cap) state.bloodDrops.splice(0, state.bloodDrops.length - cap);
    spawnFx("blood", x, y, br.fx, "#a02438");
  }

  function updateBlood(dt, world) {
    const persistence = NS.engine.settings.bloodPersistence;
    const broke = NS.engine.settings.quality === "brokepc";
    const br = bloodRealism();
    const maxDecals = Math.round((broke ? 16 : persistence === "brief" ? 40 : persistence === "standard" ? 120 : 280) * br.cap);
    let w = 0;
    for (let i = 0; i < state.bloodDrops.length; i += 1) {
      const d = state.bloodDrops[i];
      d.life -= dt;
      d.vy += GRAVITY * 0.8 * dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      let dead = false;
      /* blood falls past decks and lands on the roof under it */
      const plat = world.groundAt(d.x, d.y + 2);
      if (plat) {
        dead = true;
        if (!broke) {
          /* Splat radius and draw size come from the active tier; the size
             varies a little with each landed droplet. */
          const jitter = 0.72 + Math.min(1, d.r / (4.2 * br.big)) * 0.56;
          state.bloodDecals.push({
            x: d.x, y: plat.y, r: br.splatRadius * jitter, size: br.splatSize * jitter,
            art: br.splatArt, rot: ((d.x * 0.017 + d.y * 0.011) % (Math.PI * 2)),
            life: (persistence === "brief" ? 6 : persistence === "standard" ? 14 : 40) * br.life,
            slope: 0
          });
        }
      } else if (d.y > 720) dead = true;
      if (d.life <= 0) dead = true;
      if (!dead) state.bloodDrops[w++] = d;
    }
    state.bloodDrops.length = w;
    w = 0;
    for (let i = 0; i < state.bloodDecals.length; i += 1) {
      const dec = state.bloodDecals[i];
      dec.life -= dt;
      if (dec.life > 0) state.bloodDecals[w++] = dec;
    }
    state.bloodDecals.length = w;
    if (state.bloodDecals.length > maxDecals) state.bloodDecals.splice(0, state.bloodDecals.length - maxDecals);
  }

  /* FX objects are pooled and the live list is compacted in place, so heavy
     firefights do not allocate a new object and array on every shot. */
  const fxPool = [];
  function fxCap() {
    const q = NS.engine.settings.quality;
    return q === "brokepc" ? 24 : q === "low" ? 64 : 140;
  }
  function spawnFx(kind, x, y, scale, tone) {
    const cap = fxCap();
    while (state.fx.length >= cap) {
      const old = state.fx.shift();
      if (fxPool.length < 160) fxPool.push(old);
    }
    const f = fxPool.pop() || {};
    f.kind = kind; f.x = x; f.y = y; f.scale = scale; f.tone = tone;
    f.life = 0.24; f.max = 0.24;
    state.fx.push(f);
  }

  function updateFx(dt) {
    let w = 0;
    for (let i = 0; i < state.fx.length; i += 1) {
      const f = state.fx[i];
      f.life -= dt;
      if (f.life > 0) state.fx[w++] = f;
      else if (fxPool.length < 160) fxPool.push(f);
    }
    state.fx.length = w;
  }

  /* ================================================================== *
   * Render
   * ================================================================== */
  function render(ctx, cam, quality, player) {
    const ox = -cam.x, oy = -cam.y;
    const glow = quality !== "low" && quality !== "brokepc";

    /* blood decals (skipped in BROKE PC MODE): real tier textures replace
       the old flat ellipses; fall back to an ellipse only while loading. */
    if (quality !== "brokepc") {
      const br = bloodRealism();
      for (const d of state.bloodDecals) {
        const a = clamp(d.life / 3, 0, br.splatAlpha);
        const sheet = state.sheets[d.art] || state.sheets[br.splatArt];
        const size = d.size || br.splatSize;
        if (sheet && sheet.image) {
          ctx.save();
          ctx.globalAlpha = a;
          ctx.translate(d.x + ox, d.y + oy - 1);
          ctx.rotate(d.rot || 0);
          ctx.drawImage(sheet.image, -size / 2, -size / 2, size, size);
          ctx.restore();
        } else {
          ctx.fillStyle = `rgba(160, 36, 56, ${a})`;
          ctx.beginPath();
          ctx.ellipse(d.x + ox, d.y + oy - 1, d.r * 1.6, d.r * 0.7, d.slope, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    /* enemies + ragdolls */
    const clock = state.clock;
    for (const e of state.enemies) {
      const vis = e.x + ox > -90 && e.x + ox < VIEW_W + 90;
      if (!vis) continue;
      if (e.downed || e.dead) {
        const r = e.ragdoll || e.corpse;
        if (r) {
          ctx.save();
          ctx.translate(ox, oy);
          drawStickman(ctx, {
            points: {
              hip: r.points.hip, chest: r.points.chest, head: r.points.head,
              legLU: r.points.kneeL, legLL: r.points.footL,
              legRU: r.points.kneeR, legRL: r.points.footR,
              armLU: r.points.elbowL, armLL: r.points.handL,
              armRU: r.points.elbowR, armRL: r.points.handR
            },
            role: r.role, scale: r.scale, color: r.color, facing: r.facing,
            aimAngle: r.aimAngle, glow: glow, time: clock,
            hitFlash: e.dead ? Math.max(0, e.ragdollFlash || 0) : e.hitFlash,
            alpha: e.dead ? (r.age > 18 ? Math.max(0.15, 1 - (r.age - 18) / 4) * 0.86 : 0.86) : 1
          });
          ctx.restore();
        }
        continue;
      }
      if (e.role === "drone") {
        drawDrone(ctx, {
          x: e.x + ox, y: (e.y - 8) + oy, scale: e.scale || 1, color: e.color,
          glow, time: clock, seed: e.phase, hitFlash: e.hitFlash,
          tilt: e.state === "dive" ? 0.5 : clamp((e.vx || 0) * 0.0016, -0.22, 0.22),
          dive: e.state === "dive"
        });
        continue;
      }
      drawStickman(ctx, {
        pose: e.pose || {}, x: e.x + ox, y: e.y + 26 * (e.scale || 1) + oy, scale: e.scale,
        facing: e.facing, color: e.color, role: e.role, weapon: e.weapon,
        aimAngle: e.aimAngle, shield: e.shield, time: clock, glow,
        hitFlash: e.hitFlash, shieldFlash: e.shieldFlash
      });
      /* sniper laser sight toward the player */
      if (e.state !== "patrol" && (e.weapon === "sniper" || e.special === "marksman") && e.chargeT > 0 && player) {
        const tp = player;
        const charge = clamp(e.chargeT / (e.charge || 0.9), 0, 1);
        const aim = e.aimAngle || 0;
        const sc = e.scale || 1;
        ctx.save();
        ctx.strokeStyle = `rgba(255, 60, 90, ${0.18 + 0.5 * charge})`;
        ctx.lineWidth = 1 + charge * 1.2;
        if (glow) { ctx.shadowColor = "#ff2d55"; ctx.shadowBlur = 6; }
        ctx.beginPath();
        ctx.moveTo(e.x + Math.cos(aim) * 44 * sc + ox, (e.y - 20 * sc) + Math.sin(aim) * 44 * sc + oy);
        ctx.lineTo(tp.x + ox, (tp.y - 44) + oy);
        ctx.stroke();
        ctx.restore();
      }
    }

    /* bullets */
    for (const b of state.bullets) {
      ctx.strokeStyle = b.tone;
      ctx.lineWidth = b.friendly ? 2 : 2.2;
      if (glow) { ctx.shadowColor = b.tone; ctx.shadowBlur = 6; }
      ctx.beginPath();
      const tx = b.x - b.vx * 0.012, ty = b.y - b.vy * 0.012;
      ctx.moveTo(tx + ox, ty + oy);
      ctx.lineTo(b.x + ox, b.y + oy);
      ctx.stroke();
      ctx.shadowBlur = 0;
    }

    /* blood droplets */
    ctx.fillStyle = bloodRealism().dropColor;
    for (const d of state.bloodDrops) {
      ctx.beginPath();
      ctx.arc(d.x + ox, d.y + oy, d.r, 0, Math.PI * 2);
      ctx.fill();
    }

    /* FX (muzzle / impact / blood bursts use baked sheets) */
    for (const f of state.fx) {
      const t = 1 - f.life / f.max;
      const sheetName = f.kind === "muzzle" ? "sheet_fx_muzzle" : f.kind === "impact" ? "sheet_fx_impact" : "sheet_blood";
      const sheet = state.sheets[f.kind];
      const frame = Math.min(3, Math.floor(t * 4));
      const size = (f.kind === "muzzle" ? 46 : f.kind === "impact" ? 30 : 22) * f.scale * (1 + t * 0.6);
      const alpha = clamp(f.life / f.max, 0, 1);
      ctx.save();
      ctx.globalAlpha = alpha;
      if (sheet && sheet.image) {
        const cw = sheet.image.width / 4;
        const ch = sheet.image.height;
        ctx.drawImage(sheet.image, frame * cw, 0, cw, ch,
          f.x + ox - size / 2, f.y + oy - size / 2, size, size);
      } else {
        /* procedural fallback: radial flash */
        ctx.fillStyle = f.tone;
        ctx.beginPath();
        ctx.arc(f.x + ox, f.y + oy, size * 0.4 * (1 - t * 0.5), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  /* Sheet loading: PNG frames load through Image() - works from http and file://. */
  function loadSheets() {
    const defs = [
      ["muzzle", "animation/frames/sheet_fx_muzzle.png"],
      ["impact", "animation/frames/sheet_fx_impact.png"],
      ["blood", "animation/frames/sheet_blood.png"],
      ["blood13", "assets/textures/blood_13.png"],
      ["blood16", "assets/textures/blood_16.png"],
      ["blood18", "assets/textures/blood_18.png"]
    ];
    for (const [key, path] of defs) {
      if (state.sheets[key]) continue;
      const image = new Image();
      image.onload = () => { state.sheets[key] = { image, w: image.width, h: image.height }; };
      image.src = path;
    }
  }

  /* ================================================================== *
   * Run control
   * ================================================================== */
  function beginRun(rules) {
    state.enemies = [];
    state.bullets = [];
    state.ragdolls = [];
    state.bloodDecals = [];
    state.bloodDrops = [];
    state.fx = [];
    state.spawnMult = (rules && rules.spawnMult) || 1;
    state.hpMult = (rules && rules.hpMult) || 1;
    state.mirrorRhythm = !!(rules && rules.mirrorRhythm);
    /* ULTIMATE CUSTOM ROOF: per-role levels 1..99 (rules.customRoof only) */
    state.customLevels = null;
    if (rules && rules.customRoof) {
      const src = rules.customLevels || {};
      const map = {};
      for (const role of Object.keys(ROLES)) map[role] = clamp(Math.round(Number(src[role]) || 1), 1, 99);
      state.customLevels = map;
    }
    state.adaptation = { level: 0, tier: 0, dominant: "gun", tactics: { gun: 0, melee: 0, slide: 0, air: 0, reload: 0 } };
    state.director = freshDirector();
    loadSheets();
  }

  function update(dt, ctxState) {
    state.clock += dt;
    tickSpawns(dt, ctxState);
    updateEnemies(dt, ctxState);
    updateBullets(dt, ctxState);
    updateBlood(dt, ctxState.world);
    updateFx(dt);
  }

  /* ================================================================== *
   * Public API
   * ================================================================== */
  NS.combat = {
    version: "1.0.0",
    WEAPONS, WEAPON_ORDER, ROLES,
    state,
    beginRun, update, render, loadSheets,
    spawnEnemy, activateSpawns,
    customScale, customLevel: levelOf, CUSTOM_CURVE,
    customPressure, customNight, customEscorts, CUSTOM_NIGHT,
    firePlayerWeapon,
    damageEnemy, killEnemy, knockdownEnemy, damageRagdoll,
    adaptation: () => state.adaptation || { level: 0, tier: 0, tactics: {} },
    drawStickman, drawDrone, weaponMuzzle, CHARACTER_STYLE, GUN_SHAPES, ENEMY_TYPES,
    makeRagdollFromEnemy, stepRagdoll, ragdollPose,
    spawnBlood, spawnFx, bloodRealism,
    enemies: () => state.enemies,
    clearAll() {
      state.enemies = []; state.bullets = []; state.fx = [];
      state.bloodDrops = []; state.bloodDecals = []; state.ragdolls = [];
      state.director = freshDirector();
    }
  };
})();
