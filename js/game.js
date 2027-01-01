/* ==========================================================================
   FAULTLINE: REMADE 1.0.0 - game.js
   The 2D campaign: player controller (run / double jump / wall jump /
   slide / dash / mantle), weapons + ammo, aim + reticle, camera with
   lookahead and shake, HUD, scoring + style ranks + overdrive, pickups,
   checkpoints with seeded-run recovery, the chase -> gate -> Evil Twin
   sequence (it mirrors your most-used tactic), loop escalation and the
   intermission. Also the sandboxed experiment harness entry.
   Exposed as window.FAULTLINE.game.
   ========================================================================== */
"use strict";

(function () {
  const NS = (window.FAULTLINE = window.FAULTLINE || {});
  const clamp = NS.engine.clamp;
  const lerp = NS.engine.lerp;
  const W = () => NS.world;
  const C = () => NS.combat;

  /* Shared with ONLINE 1V1: one movement rule table in js/rules.js. */
  const RP = NS.rules.PLAYER;
  const GRAVITY = RP.gravity;
  const RUN_SPEED = RP.runSpeed;
  const SPRINT_SPEED = RP.sprintSpeed;
  const ACCEL = RP.accel;
  const FRICTION = RP.friction;
  const AIR_DRAG = RP.airDrag;
  const JUMP_V = RP.jumpV;
  const DOUBLE_JUMP_V = RP.doubleJumpV;
  const WALL_JUMP_X = RP.wallJumpX;
  const WALL_JUMP_Y = RP.wallJumpY;
  const DASH_SPEED = RP.dashSpeed;
  const DASH_TIME = RP.dashTime;
  const DASH_COOLDOWN = RP.dashCooldown;
  const SLIDE_BOOST = RP.slideBoost;
  const SLIDE_FRICTION = RP.slideFriction;
  const MAX_FALL = RP.maxFall;
  const BOSS_AT = 3400;       /* chase distance before the gate */
  const VIEW_W = 960, VIEW_H = 540;

  const state = {
    running: false,
    paused: false,
    dead: false,
    loop: 1,
    seed: 1,
    modeId: null,
    storySession: null,
    campaignChallenge: null, /* THE VAULT trial id running on the campaign */
    isLab: false,
    time: 0,
    score: 0,
    displayScore: 0,
    bestCombo: 0,
    kills: 0,
    weakspots: 0,
    distance: 0,
    style: 0,
    styleRank: "D",
    combo: 0,
    comboTimer: 0,
    overdrive: 0,
    damageTaken: 0,          /* HP actually lost this loop (vault trial goals) */
    drops: [],               /* enemy guns on the floor: grab to equip */
    assist: 0,
    assistCooldown: 0,
    camera: { x: 0, y: 0, shake: 0, zoom: 1 },
    phase: "run",            /* run | gate | boss | clear | dead */
    boss: null,
    checkpointIndex: 0,
    savedAt: null,
    deathTimer: 0,
    rules: null,
    modeState: {},
    startedAt: 0,
    runTime: 0,
    lastAimAngle: 0,
    loopStats: null
  };

  const player = {
    x: 0, y: 0, vx: 0, vy: 0,
    facing: 1,
    onGround: false,
    jumpsLeft: 2,
    coyote: 0,
    jumpBuffer: 0,
    sliding: false,
    slideTimer: 0,
    dashTimer: 0,
    dashCooldown: 0,
    hp: 100, maxHp: 100,
    shieldHits: 0,
    shieldEnemy: null,
    invuln: 0,
    hitFlash: 0,
    weapon: "ar",
    owned: [],
    ammo: {},
    pose: null,
    poseState: "idle",
    phaseAcc: 0,
    recoil: 0,
    pushAnim: 0,
    strikeKind: null, strikeT: 0, strikeDur: 0, strikeShift: 0, strikeLift: 0,
    comboStep: 0, comboNextAt: 0,
    landTimer: 0,
    bob: 0,
    ragdoll: null,
    tacticMemory: { gun: 0, melee: 0, slide: 0, air: 0, reload: 0 },
    fireCooldown: 0,
    reloading: 0,
    shotgunQueued: false,
    /* v2 integration mechanics (ported from the original Faultline) */
    armor: 0,
    airTurnCooldown: 0, airTurnFlash: 0,
    burstLeft: 0, burstTimer: 0, burstAimX: 0, burstAimY: 0,
    meleeCooldown: 0, meleeTimer: 0, meleeCount: 0, mantles: 0,
    aimX: 0, aimY: 0,
    triggerRhythm: null
  };

  /* ================================================================== *
   * Player factory / ammo
   * ================================================================== */
  /* Every level start (new run or next loop) deals 3 random guns from the
     full 15-gun pool. Each gun rolls its own ammo: low or high magazine and
     reserve. Strong guns (RAILGUN, ARC LAUNCHER, DMR) and weak guns (PISTOL,
     SMG, FLAMER) share the pool, so a deal can be good or bad. */
  /* Powerup bonus from the XP SHOP for the CURRENT run only (empty otherwise). */
  function pb() { return (NS.profile && NS.profile.bonus) ? NS.profile.bonus() : {}; }
  function magCap(w) { return Math.max(1, Math.round((w && w.mag ? w.mag : 1) * (pb().magMult || 1))); }
  function resCap(w) { return (w && w.reserve !== Infinity) ? Math.max(0, Math.round((w.reserve || 0) * (pb().reserveMult || 1))) : Infinity; }

  function rollStartLoadout() {
    const pool = C().WEAPON_ORDER.slice();
    const owned = [];
    const ammo = {};
    const count = Math.min(3, pool.length);
    const highChance = pb().luck ? pb().luck : 0.5;
    while (owned.length < count) {
      const pick = pool.splice(Math.floor(Math.random() * pool.length), 1)[0];
      const w = C().WEAPONS[pick];
      const high = Math.random() < highChance;
      const mcap = magCap(w);
      const mag = Math.ceil(w.mag * (high ? 0.6 + Math.random() * 0.4 : 0.15 + Math.random() * 0.35) * (pb().magMult || 1));
      if (w.reserve === Infinity) {
        ammo[pick] = { mag: Math.max(1, Math.min(mcap, mag)), reserve: Infinity };
      } else {
        const rcap = resCap(w);
        const reserve = Math.ceil(w.reserve * (high ? 0.5 + Math.random() * 0.5 : Math.random() * 0.35) * (pb().reserveMult || 1));
        ammo[pick] = { mag: Math.max(1, Math.min(mcap, mag)), reserve: Math.min(rcap, Math.max(0, reserve)) };
      }
      owned.push(pick);
    }
    return { owned, ammo };
  }

  function loadoutText() {
    return (player.owned || []).map((id) => {
      const a = player.ammo[id];
      const w = C().WEAPONS[id];
      if (!a || !w) return "";
      return `${w.name} ${a.mag}/${a.reserve === Infinity ? "∞" : a.reserve}`;
    }).filter(Boolean).join(" · ");
  }

  function resetPlayer() {
    Object.assign(player, {
      x: 0, y: W().constants.BASE_Y, vx: 0, vy: 0,
      facing: 1, onGround: true, jumpsLeft: 2, coyote: 0, jumpBuffer: 0,
      sliding: false, slideTimer: 0, dashTimer: 0, dashCooldown: 0,
      hp: 100, maxHp: 100, shieldHits: 0, shieldEnemy: null,
      hurtT: 0, leechAcc: 0, secondWindUsed: false,
      invuln: 1, hitFlash: 0, weapon: "ar", owned: [], ammo: {},
      slowT: 0, poisonT: 0, poisonAcc: 0,
      crouch: 0, crouching: false, flashlight: true,
      pose: null, poseState: "idle", phaseAcc: 0, recoil: 0, pushAnim: 0, landTimer: 0, bob: 0,
      strikeKind: null, strikeT: 0, strikeDur: 0, strikeShift: 0, strikeLift: 0,
      comboStep: 0, comboNextAt: 0,
      ragdoll: null,
      tacticMemory: { gun: 0, melee: 0, slide: 0, air: 0, reload: 0 },
      fireCooldown: 0, reloading: 0, shotgunQueued: false,
      powerDropT: 0, powerDropLatch: false,
      armor: 0, airTurnCooldown: 0, airTurnFlash: 0,
      burstLeft: 0, burstTimer: 0, burstAimX: 0, burstAimY: 0,
      meleeCooldown: 0, meleeTimer: 0, meleeCount: 0, mantles: 0
    });
    /* XP SHOP powerups (this run only). Empty bonus = plain 100 HP, 2 jumps. */
    const b = pb();
    player.maxHp = Math.max(1, Math.round(100 * (b.maxHpMult || 1)));
    player.hp = player.maxHp;
    player.armor = b.armorStart || 0;
    player.jumpsLeft = 2 + (b.extraJumps || 0);
    const deal = rollStartLoadout();
    player.owned = deal.owned;
    player.ammo = deal.ammo;
    player.weapon = deal.owned[0];
    /* frame the hero from the first frame: ~34% from the left edge */
    state.camera.x = player.x - VIEW_W * 0.34;
    state.camera.y = clamp(player.y - VIEW_H * 0.6, -170, 190);
    state.camera.shake = 0;
    state.camera.zoom = 1;
  }

  function hittable() {
    return player.invuln <= 0 && !state.dead && player.ragdoll === null;
  }

  /* ================================================================== *
   * Run lifecycle
   * ================================================================== */
  let glLevel = null;
  let glRunActive = false;
  const gl = () => window.__glitchless;
  const glLevelId = () => state.modeId || "campaign";

  function startRun(options) {
    const opts = options || {};
    /* Shop items live for ONE run. Every startRun (new run, restart, next
       loop, retry) re-reads the list handed over by shell.launchGame. Direct
       starts (speedrun, tests) pass no items, which clears the bonus. */
    if (NS.profile && NS.profile.onRunStart) NS.profile.onRunStart(opts.items || null);
    if (glRunActive) { glRunActive = false; gl()?.levelAbandon(glLevel); }
    /* Every run draws a fresh seed mixed with the per-session seed, so a refresh,
       a new session or a new level always builds a different city. */
    const sess = (NS.engine && NS.engine.session) || { number: 1, seed: 1, difficulty: 1 };
    state.seed = (opts.seed !== undefined ? opts.seed : ((sess.seed ^ Math.floor(Date.now() * 2654435761) ^ Math.floor(Math.random() * 0xffffffff)) >>> 0)) >>> 0;
    state.session = sess.number;
    state.sessionMult = sess.difficulty || 1;
    state.modeId = opts.modeId || null;
    state.storySession = opts.storySession !== undefined && opts.storySession !== null ? opts.storySession : null;
    state.isLab = !!opts.modeId;
    /* THE VAULT trial: a normal campaign run with extra rules from js/vault.js */
    const challengeId = (!opts.modeId && opts.challengeId && NS.vault && NS.vault.rulesFor) ? String(opts.challengeId) : null;
    state.campaignChallenge = challengeId;
    state.rules = opts.modeId ? NS.modes.rulesFor(opts.modeId, opts.modeSettings) : {};
    if (challengeId) state.rules = Object.assign({}, state.rules, NS.vault.rulesFor(challengeId));
    state.modeState = {};
    state.running = true;
    state.paused = false;
    state.dead = false;
    state.loop = opts.loop || 1;
    state.score = opts.score || 0;
    state.displayScore = state.score;
    state.kills = 0;
    state.weakspots = 0;
    state.bestCombo = 0;
    state.style = 0;
    state.styleRank = "D";
    state.combo = 0;
    state.comboTimer = 0;
    state.overdrive = 0;
    state.damageTaken = 0;
    state.assist = 0;
    state.assistCooldown = 0;
    state.phase = "run";
    state.boss = null;
    state.drops = [];
    state.checkpointIndex = 0;
    state.time = 0;
    state.runTime = 0;
    state.distance = 0;
    state.speedrun = opts.speedrun || null;
    state.startedAt = performance.now();

    W().beginRun(state.seed, {
      rain: state.rules && state.rules.rain,
      weather: state.rules && state.rules.weather
    });
    W().buildSkyline(NS.engine.settings.quality);
    W().setDifficulty((state.loop - 1) * 0.6 + (state.sessionMult - 1) * 1.2);
    C().beginRun(state.rules);
    resetPlayer();
    /* vault trial rules + secret gift ARCHIVIST'S AEGIS (one ARMOR shard) */
    if (state.rules && state.rules.flashlightRequired) player.flashlight = false;
    if (!opts.checkpoint && NS.vault && NS.vault.aegisActive && NS.vault.aegisActive()) player.armor = Math.max(player.armor || 0, 1);
    if (opts.checkpoint) applyCheckpoint(opts.checkpoint);
    else if (NS.diagnostics) NS.diagnostics.announce(`LOADOUT: ${loadoutText()}`);

    /* mode entry hooks */
    if (opts.modeId && NS.modes.onEnter) NS.modes.onEnter(opts.modeId, state.modeState, opts.modeSettings);

    /* section music: speedrun -> speedrun bed, lab experiments -> lab bed,
       custom night -> custom bed, campaign / story / vault trials -> combat. */
    NS.audio.music(state.speedrun ? "speedrun" : state.modeId === "customRoof" ? "custom" : state.modeId ? "lab" : "combat");
    const aiOn = !!(NS.ai && (NS.ai.isEnabled() || NS.engine.settings.aiControl));
    if (NS.ai) {
      NS.ai.resetForRun();
      NS.ai.setEnabled(aiOn, { silent: true });
      if (NS.shell && NS.shell.syncAiButton) NS.shell.syncAiButton();
    }
    if (NS.ops) {
      NS.ops.addStat("runs", 1);
      if (state.modeId) NS.ops.addStat("modesPlayed", 1);
      if (aiOn) NS.ops.addStat("aiRuns", 1);
      NS.ops.startRecording({ seed: state.seed, modeId: state.modeId, loop: state.loop, ai: aiOn });
      NS.ops.recordEvent("start", { text: `${state.modeId || "campaign"} seed=${state.seed} session=${sess.number}${aiOn ? " [AI]" : ""}` });
    }
    if (state.speedrun && NS.speedrun) NS.speedrun.onRunStart(state.speedrun, opts);
    updateHud(true);
    glLevel = glLevelId();
    glRunActive = true;
    gl()?.levelStart(glLevel, { loop: state.loop, restore: !!opts.checkpoint });
  }

  function applyCheckpoint(cp) {
    /* deterministic replay of the seeded stream up to the checkpoint */
    state.seed = cp.seed >>> 0;
    state.loop = cp.loop || 1;
    state.score = cp.score || 0;
    state.displayScore = state.score;
    player.hp = cp.hp || 100;
    player.weapon = cp.weapon || "ar";
    if (cp.ammo) player.ammo = cp.ammo;
    if (Array.isArray(cp.owned) && cp.owned.length) player.owned = cp.owned.slice();
    else player.owned = Object.keys(player.ammo || {});
    if (!player.weapon || !player.ammo[player.weapon]) player.weapon = player.owned[0] || "ar";
    W().beginRun(state.seed, {});
    W().setDifficulty((state.loop - 1) * 0.6);
    ensureWorldUpTo(cp.x);
    const plat = W().groundAt(cp.x, 700);
    player.x = cp.x;
    player.y = (plat ? plat.y : W().constants.BASE_Y) - 0.5;
    player.vx = 0;
    state.phase = "run";
    state.distance = Math.max(state.distance || 0, cp.x || 0);
    state.checkpointIndex = cp.index || 0;
  }

  function ensureWorldUpTo(x) {
    let guard = 0;
    while (W().state.cursorX < x + 800 && guard < 200) {
      W().ensure(Math.max(0, W().state.cursorX - 400));
      guard += 1;
    }
  }

  function stopRun() {
    if (glRunActive) { glRunActive = false; gl()?.levelAbandon(glLevel); }
    if (state.running && NS.ops) {
      NS.ops.finishRecording({ ended: "stopped", kills: state.kills, score: state.score, loop: state.loop });
      if (state.score > (NS.ops.stats().bestScore || 0)) NS.ops.stats().bestScore = state.score;
      NS.ops.recordEvent("stop", { text: "run left" });
    }
    state.running = false;
    if (state.speedrun && NS.speedrun) NS.speedrun.onRunStopped();
    C().clearAll();
    NS.audio.music("menu");
  }

  function restartRun() {
    if (glRunActive) { glRunActive = false; gl()?.levelAbandon(glLevel); }
    if (state.speedrun && NS.speedrun) { NS.speedrun.retry(); return; }
    startRun({ seed: state.seed, modeId: state.modeId, challengeId: state.campaignChallenge, loop: 1 });
  }

  function nextLoop() {
    const stats = {
      score: state.score,
      kills: state.kills,
      weakspots: state.weakspots,
      loop: state.loop,
      time: state.runTime
    };
    if (NS.ops) {
      NS.ops.addStat("loops", 1);
      NS.ops.recordEvent("loop-clear", { text: `loop ${state.loop} cleared` });
      if (state.score > (NS.ops.stats().bestScore || 0)) NS.ops.stats().bestScore = state.score;
      NS.ops.finishRecording({ ended: "loop-clear", kills: state.kills, score: state.score, loop: state.loop });
    }
    startRun({
      seed: (state.seed ^ (state.loop * 7919) + 11) >>> 0,
      modeId: state.modeId,
      challengeId: state.campaignChallenge,
      loop: state.loop + 1,
      score: Math.floor(state.score * 1.05)
    });
    return stats;
  }

  /* ================================================================== *
   * Input -> actions
   * ================================================================== */
  const E = () => NS.engine;

  /* ================================================================== *
   * Melee animation clips (hero rig)
   * Authored full-body keyframes for the shared 10-joint rig:
   *   jab -> cross -> hook -> uppercut  (punch chain, F / PUNCH)
   *   melee (out-of-ammo strike), push (C), takedown (E / finisher)
   * Joint angles are rig-space degrees (rest = down, positive = forward).
   * Each key: t seconds, ease of the segment that ENDS at this key, the
   * 10 joint angles, sx = forward root shift in px, lift = root lift in px.
   *   in   = slow start, fast end (anticipation, wind-up)
   *   out  = fast start, soft end
   *   snap = explosive start (impact frame)
   *   io   = ease in-out (settle, recovery)
   * The trail block drives the swing arc drawn behind the striking fist.
   * ================================================================== */
  const STRIKE_JOINTS = ["chest", "head", "armL_upper", "armL_lower", "armR_upper", "armR_lower", "legL_upper", "legL_lower", "legR_upper", "legR_lower"];
  const STRIKE_EASE = {
    in: (x) => x * x,
    out: (x) => 1 - (1 - x) * (1 - x),
    snap: (x) => 1 - Math.pow(1 - x, 4),
    io: (x) => x * x * (3 - 2 * x)
  };
  const KF = (t, ease, sx, lift, p) => ({ t, ease, sx, lift, p });
  /* fighting stance: lead (left) foot forward, gun hand tucked at the chest */
  const POSE_GUARD = { chest: 6, head: -3, armL_upper: 26, armL_lower: 128, armR_upper: -12, armR_lower: 122, legL_upper: 16, legL_lower: -18, legR_upper: -16, legR_lower: -6 };
  const STRIKE_CLIPS = {
    /* 1 - jab: lead-hand straight, small step-in, fast snap and retract */
    jab: {
      dur: 0.28, arm: "L", trail: { from: 0.07, to: 0.21, sweep: 26 },
      keys: [
        KF(0.00, "io", 0, 0, POSE_GUARD),
        KF(0.05, "in", -3, 0, { chest: 1, head: 2, armL_upper: 10, armL_lower: 136, armR_upper: -16, armR_lower: 118, legL_upper: 10, legL_lower: -28, legR_upper: -18, legR_lower: -8 }),
        KF(0.11, "snap", 9, 0, { chest: 13, head: -6, armL_upper: 84, armL_lower: 92, armR_upper: -20, armR_lower: 110, legL_upper: 22, legL_lower: -16, legR_upper: -24, legR_lower: -4 }),
        KF(0.16, "io", 9, 0, { chest: 11, head: -5, armL_upper: 81, armL_lower: 96, armR_upper: -18, armR_lower: 112, legL_upper: 22, legL_lower: -16, legR_upper: -23, legR_lower: -4 }),
        KF(0.28, "io", 2, 0, { chest: 7, head: -3, armL_upper: 30, armL_lower: 124, armR_upper: -14, armR_lower: 122, legL_upper: 17, legL_lower: -18, legR_upper: -16, legR_lower: -6 })
      ]
    },
    /* 2 - cross: rear-hand straight with full hip rotation and drive */
    cross: {
      dur: 0.36, arm: "R", trail: { from: 0.10, to: 0.26, sweep: 16 },
      keys: [
        KF(0.00, "io", 0, 0, POSE_GUARD),
        KF(0.08, "in", -5, 0, { chest: -6, head: 2, armL_upper: 46, armL_lower: 112, armR_upper: -34, armR_lower: 142, legL_upper: 14, legL_lower: -26, legR_upper: -20, legR_lower: -8 }),
        KF(0.14, "snap", 14, 0, { chest: 20, head: -9, armL_upper: -2, armL_lower: 128, armR_upper: 86, armR_lower: 90, legL_upper: 26, legL_lower: -14, legR_upper: -30, legR_lower: -2 }),
        KF(0.20, "io", 14, 0, { chest: 18, head: -8, armL_upper: 2, armL_lower: 126, armR_upper: 84, armR_lower: 93, legL_upper: 26, legL_lower: -14, legR_upper: -29, legR_lower: -2 }),
        KF(0.36, "io", 4, 0, { chest: 8, head: -3, armL_upper: 26, armL_lower: 128, armR_upper: -10, armR_lower: 124, legL_upper: 16, legL_lower: -18, legR_upper: -16, legR_lower: -6 })
      ]
    },
    /* 3 - hook: bent-arm arc with a hard torso twist, swept trail */
    hook: {
      dur: 0.40, arm: "L", trail: { from: 0.11, to: 0.28, sweep: 72 },
      keys: [
        KF(0.00, "io", 0, 0, POSE_GUARD),
        KF(0.08, "in", -4, 0, { chest: -8, head: 3, armL_upper: 6, armL_lower: 152, armR_upper: -18, armR_lower: 118, legL_upper: 10, legL_lower: -28, legR_upper: -18, legR_lower: -8 }),
        KF(0.15, "snap", 11, 0, { chest: 24, head: -8, armL_upper: 68, armL_lower: 140, armR_upper: -24, armR_lower: 112, legL_upper: 24, legL_lower: -16, legR_upper: -26, legR_lower: -6 }),
        KF(0.22, "io", 11, 0, { chest: 22, head: -6, armL_upper: 62, armL_lower: 128, armR_upper: -22, armR_lower: 114, legL_upper: 24, legL_lower: -16, legR_upper: -25, legR_lower: -6 }),
        KF(0.40, "io", 3, 0, { chest: 8, head: -3, armL_upper: 24, armL_lower: 128, armR_upper: -12, armR_lower: 122, legL_upper: 16, legL_lower: -18, legR_upper: -16, legR_lower: -6 })
      ]
    },
    /* 4 - uppercut: dip, then a rising rear-hand blow with a small hop */
    upper: {
      dur: 0.48, arm: "R", trail: { from: 0.14, to: 0.32, sweep: 88 },
      keys: [
        KF(0.00, "io", 0, 0, POSE_GUARD),
        KF(0.10, "in", -2, 0, { chest: 20, head: 4, armL_upper: 34, armL_lower: 120, armR_upper: -20, armR_lower: 30, legL_upper: 32, legL_lower: -54, legR_upper: -20, legR_lower: -55 }),
        KF(0.19, "snap", 9, 7, { chest: -10, head: 6, armL_upper: 10, armL_lower: 118, armR_upper: 92, armR_lower: 146, legL_upper: 10, legL_lower: -6, legR_upper: -8, legR_lower: -2 }),
        KF(0.26, "io", 7, 3, { chest: -6, head: 4, armL_upper: 14, armL_lower: 120, armR_upper: 84, armR_lower: 138, legL_upper: 8, legL_lower: -8, legR_upper: -8, legR_lower: -4 }),
        KF(0.48, "io", 2, 0, { chest: 6, head: -3, armL_upper: 26, armL_lower: 128, armR_upper: -8, armR_lower: 122, legL_upper: 16, legL_lower: -18, legR_upper: -16, legR_lower: -6 })
      ]
    },
    /* out-of-ammo emergency strike: quick gun-arm backhand */
    melee: {
      dur: 0.26, arm: "R", trail: { from: 0.06, to: 0.19, sweep: 46 },
      keys: [
        KF(0.00, "io", 0, 0, POSE_GUARD),
        KF(0.05, "in", -3, 0, { chest: -2, head: 1, armL_upper: 36, armL_lower: 118, armR_upper: -30, armR_lower: 136, legL_upper: 12, legL_lower: -26, legR_upper: -18, legR_lower: -8 }),
        KF(0.10, "snap", 9, 0, { chest: 16, head: -7, armL_upper: 4, armL_lower: 126, armR_upper: 80, armR_lower: 98, legL_upper: 22, legL_lower: -16, legR_upper: -24, legR_lower: -4 }),
        KF(0.15, "io", 8, 0, { chest: 13, head: -5, armL_upper: 8, armL_lower: 124, armR_upper: 72, armR_lower: 104, legL_upper: 21, legL_lower: -16, legR_upper: -23, legR_lower: -4 }),
        KF(0.26, "io", 2, 0, { chest: 7, head: -3, armL_upper: 26, armL_lower: 128, armR_upper: -12, armR_lower: 122, legL_upper: 16, legL_lower: -18, legR_upper: -16, legR_lower: -6 })
      ]
    },
    /* push (C): shoulder coil, then a two-hand palm shove */
    push: {
      dur: 0.34, arm: "L", trail: { from: 0.09, to: 0.22, sweep: 30 },
      keys: [
        KF(0.00, "io", 0, 0, POSE_GUARD),
        KF(0.07, "in", -3, 0, { chest: -2, head: 2, armL_upper: 16, armL_lower: 138, armR_upper: -24, armR_lower: 136, legL_upper: 12, legL_lower: -28, legR_upper: -18, legR_lower: -8 }),
        KF(0.14, "snap", 12, 0, { chest: 18, head: -6, armL_upper: 80, armL_lower: 86, armR_upper: 76, armR_lower: 84, legL_upper: 26, legL_lower: -14, legR_upper: -28, legR_lower: -2 }),
        KF(0.21, "io", 11, 0, { chest: 15, head: -5, armL_upper: 74, armL_lower: 88, armR_upper: 70, armR_lower: 86, legL_upper: 25, legL_lower: -14, legR_upper: -27, legR_lower: -2 }),
        KF(0.34, "io", 2, 0, POSE_GUARD)
      ]
    },
    /* takedown (E / finisher): collar grab with the lead hand, yank,
       rear-arm hammer blow, then a downward shove and recovery */
    takedown: {
      dur: 0.54, arm: "R", trail: { from: 0.22, to: 0.40, sweep: 34 },
      keys: [
        KF(0.00, "io", 0, 0, POSE_GUARD),
        KF(0.10, "out", 10, 0, { chest: 14, head: -5, armL_upper: 84, armL_lower: 96, armR_upper: -30, armR_lower: 140, legL_upper: 22, legL_lower: -16, legR_upper: -22, legR_lower: -4 }),
        KF(0.19, "in", 6, 0, { chest: 8, head: -2, armL_upper: 70, armL_lower: 112, armR_upper: -36, armR_lower: 146, legL_upper: 20, legL_lower: -26, legR_upper: -20, legR_lower: -10 }),
        KF(0.27, "snap", 16, 0, { chest: 26, head: -10, armL_upper: 44, armL_lower: 124, armR_upper: 76, armR_lower: 74, legL_upper: 28, legL_lower: -14, legR_upper: -30, legR_lower: -2 }),
        KF(0.34, "io", 14, 0, { chest: 22, head: -8, armL_upper: 36, armL_lower: 121, armR_upper: 60, armR_lower: 60, legL_upper: 27, legL_lower: -14, legR_upper: -28, legR_lower: -2 }),
        KF(0.54, "io", 3, 0, { chest: 8, head: -3, armL_upper: 26, armL_lower: 128, armR_upper: -12, armR_lower: 122, legL_upper: 16, legL_lower: -18, legR_upper: -16, legR_lower: -6 })
      ]
    }
  };

  function strikeFrame(a, b, k) {
    const pose = {};
    for (const name of STRIKE_JOINTS) {
      const ja = a.p[name] || 0;
      const jb = b.p[name] || 0;
      pose[name] = { angle: ja + (jb - ja) * k, ox: 0, oy: 0 };
    }
    return {
      pose,
      sx: a.sx + (b.sx - a.sx) * k,
      lift: (a.lift || 0) + ((b.lift || 0) - (a.lift || 0)) * k
    };
  }

  /* Sample a strike clip at time t (seconds) with the per-segment easing. */
  function evalStrike(clip, t) {
    const keys = clip.keys;
    if (t <= keys[0].t) return strikeFrame(keys[0], keys[0], 0);
    for (let i = 0; i < keys.length - 1; i += 1) {
      const a = keys[i], b = keys[i + 1];
      if (t <= b.t) {
        const raw = clamp((t - a.t) / Math.max(1e-4, b.t - a.t), 0, 1);
        const ease = STRIKE_EASE[b.ease] || STRIKE_EASE.io;
        return strikeFrame(a, b, ease(raw));
      }
    }
    const last = keys[keys.length - 1];
    return strikeFrame(last, last, 0);
  }

  /* Start a strike clip and keep the shared melee timers in sync. */
  function startStrike(kind) {
    const key = Object.prototype.hasOwnProperty.call(STRIKE_CLIPS, kind) ? kind : "jab";
    const clip = STRIKE_CLIPS[key];
    player.strikeKind = key;
    player.strikeT = 0;
    player.strikeDur = clip.dur;
    player.pushAnim = clip.dur;
    player.meleeTimer = Math.max(player.meleeTimer, clip.dur);
    return clip;
  }

  function handleActions(dt) {
    if (state.dead || player.ragdoll) return;
    const input = E().input;

    /* crouch (Ctrl or X): slower walk, lower hurtbox, steadier aim */
    const wantCrouch = !!(E().isDown("crouch") || input.keys["KeyX"]) && player.onGround && !player.sliding && player.dashTimer <= 0;
    player.crouching = wantCrouch;
    player.crouch = lerp(player.crouch || 0, wantCrouch ? 1 : 0, Math.min(1, dt * 14));

    /* flashlight (T): required to see in BLACKOUT, helps in VOID DECK */
    if (E().consumeJustPressed("flashlight")) {
      player.flashlight = !player.flashlight;
      NS.audio.sfx("uiClick", { minInterval: 60 });
      NS.diagnostics.announce(player.flashlight ? "FLASHLIGHT ON" : "FLASHLIGHT OFF");
    }

    /* movement */
    let move = E().axisX();
    if (state.rules && state.rules.iceFriction) move *= 1;
    if (player.dashTimer > 0) { /* dash locks movement */ }
    else if (!player.sliding) {
      const speedCap = (state.overdrive > 0 ? SPRINT_SPEED : RUN_SPEED) * (state.rules && state.rules.speedMult || 1) * (pb().speedMult || 1) * (player.slowT > 0 ? 0.55 : 1) * (player.crouching ? 0.5 : 1);
      if (move !== 0) {
        player.vx += move * ACCEL * dt;
        player.vx = clamp(player.vx, -speedCap - 40, speedCap + 40);
        player.facing = move > 0 ? 1 : -1;
      } else if (player.onGround) {
        const f = FRICTION * dt * (state.rules && state.rules.iceFriction ? 0.12 : 1);
        if (Math.abs(player.vx) <= f) player.vx = 0;
        else player.vx -= Math.sign(player.vx) * f;
      } else {
        const f = AIR_DRAG * dt * 0.4;
        if (Math.abs(player.vx) > 0.01) player.vx *= (1 - Math.min(0.9, f / Math.abs(player.vx)));
      }
    }

    /* Air-turn momentum redirect (ported from original Faultline): in the
       air, pushing against your velocity flips the arc. One burst per cooldown. */
    if (!player.onGround && player.dashTimer <= 0 && player.airTurnCooldown <= 0 && move !== 0 &&
        Math.sign(move) !== Math.sign(player.vx || 0) && Math.abs(player.vx) > 160) {
      player.vx = move * Math.max(Math.abs(player.vx) * 0.55, 230);
      player.vy = Math.min(player.vy, -95);
      player.facing = move > 0 ? 1 : -1;
      player.airTurnCooldown = 0.24;
      player.airTurnFlash = 0.25;
      player.tacticMemory.air += 0.5;
      style("airTurn");
      NS.audio.sfx("dash", { minInterval: 90 });
      C().spawnFx("impact", player.x, player.y - 28, 0.9, "#b8fff3");
    }

    /* jump (buffer + coyote + double + wall); touch JUMP feeds this too */
    const jumpPressed = E().consumeJustPressed("jump") || E().gamepadJustDown(0);
    if (jumpPressed) player.jumpBuffer = 0.12;
    player.jumpBuffer -= dt;
    player.coyote = player.onGround ? 0.1 : player.coyote - dt;

    if (player.jumpBuffer > 0) {
      const wall = wallNextTo();
      const extraJumps = pb().extraJumps || 0;
      if (player.onGround || player.coyote > 0) {
        player.vy = JUMP_V * (state.rules && state.rules.jumpMult || 1) * (pb().jumpMult || 1);
        player.jumpsLeft = 1 + extraJumps;
        player.jumpBuffer = 0;
        player.onGround = false;
        style("jump");
        NS.audio.sfx("jump");
      } else if (wall) {
        player.vy = WALL_JUMP_Y;
        player.vx = -wall.dir * WALL_JUMP_X * 0.5;
        player.facing = -wall.dir;
        player.jumpsLeft = 1 + extraJumps;
        player.jumpBuffer = 0;
        style("walljump");
        NS.audio.sfx("doubleJump");
      } else if (player.jumpsLeft > 0) {
        player.vy = DOUBLE_JUMP_V * (state.rules && state.rules.jumpMult || 1) * (pb().jumpMult || 1);
        player.jumpsLeft -= 1;
        player.jumpBuffer = 0;
        style("doubleJump");
        NS.audio.sfx("doubleJump");
      }
    }

    /* slide */
    const slideHeld = E().isDown("slide") || E().gamepadDown(6);
    const slideTap = E().consumeJustPressed("slide");
    if ((slideTap || (slideHeld && player.onGround && Math.abs(player.vx) > 240 && !player.sliding)) && player.onGround && !player.sliding) {
      player.sliding = true;
      player.slideTimer = 0.55;
      player.vx += Math.sign(player.vx || player.facing) * SLIDE_BOOST;
      style("slide");
      player.tacticMemory.slide += 1;
      NS.audio.sfx("slide");
    }
    if (player.sliding) {
      player.slideTimer -= dt;
      const f = SLIDE_FRICTION * dt;
      if (Math.abs(player.vx) <= f) player.vx = 0; else player.vx -= Math.sign(player.vx) * f;
      if (player.slideTimer <= 0 || !player.onGround) player.sliding = false;
    }

    /* dash */
    const dashPressed = E().consumeJustPressed("dash") || E().gamepadJustDown(4);
    if (dashPressed && player.dashCooldown <= 0 && player.dashTimer <= 0) {
      player.dashTimer = DASH_TIME;
      player.dashCooldown = DASH_COOLDOWN * (pb().dashCdMult || 1);
      style("dash");
      NS.audio.sfx("dash");
    }
    player.dashCooldown -= dt;
    if (player.dashTimer > 0) {
      player.dashTimer -= dt;
      player.vx = player.facing * DASH_SPEED * (state.rules && state.rules.speedMult || 1);
      player.vy = Math.min(player.vy, 40);
    }

    /* aim - mouse in manual mode, virtual reticle in AI mode, automatic
       target lock on touch screens (there is no mouse to point with) */
    if (E().input.ai && E().input.ai.active) {
      player.aimX = E().input.ai.aimX;
      player.aimY = E().input.ai.aimY;
    } else if (E().input.touch.active) {
      const target = nearestEnemy();
      if (target) {
        player.aimX = target.x;
        player.aimY = target.y - 30;
      } else {
        player.aimX = player.x + player.facing * 300;
        player.aimY = player.y - 58;
      }
    } else {
      const canvas = document.getElementById("gameCanvas");
      if (canvas) {
        const rect = canvas.getBoundingClientRect();
        const sx = (E().input.mouse.x - rect.left) / rect.width * VIEW_W;
        const sy = (E().input.mouse.y - rect.top) / rect.height * VIEW_H;
        player.aimX = state.camera.x + sx;
        player.aimY = state.camera.y + sy;
      }
    }
    if (Math.abs(player.aimX - player.x) > 24) {
      player.facing = player.aimX > player.x ? 1 : -1;
    }
    state.lastAimAngle = Math.atan2(player.aimY - (player.y - 48), player.aimX - player.x);

    /* fire */
    const fireHeld = E().isDown("fire") || E().gamepadDown(7);
    const firePressed = E().consumeJustPressed("fire") || E().gamepadJustDown(7);
    if (fireHeld || firePressed) player.tacticMemory.gun += dt * 2;
    player.fireCooldown -= dt;

    const wdef = C().WEAPONS[player.weapon];
    const rate = wdef.rate * (state.overdrive > 0 ? 0.62 : 1) * (state.rules && state.rules.fireRateMult || 1);
    if ((fireHeld || firePressed) && player.fireCooldown <= 0 && player.reloading <= 0) {
      if (player.ammo[player.weapon].mag > 0) {
        player.fireCooldown = rate;
        const aimed = shotAim();
        fireRoundOnce(aimed.x, aimed.y);
        if (wdef.burst > 1) {
          /* Burst Rifle: queue the remaining rounds of the burst. */
          player.burstLeft = wdef.burst - 1;
          player.burstTimer = wdef.burstGap || 0.055;
          player.burstAimX = aimed.x;
          player.burstAimY = aimed.y;
        }
      } else {
        /* Empty magazine: reload if any reserve is left; with zero reserve
           the original's last-stand emergency melee takes over. */
        const wasReloading = player.reloading;
        tryReload();
        if (player.reloading > wasReloading) {
          player.fireCooldown = 0.2;
        } else if (player.ammo[player.weapon].reserve <= 0) {
          emergencyMelee();
          player.fireCooldown = 0.45;
        } else {
          NS.audio.sfx("dry", { minInterval: 220 });
          player.fireCooldown = 0.2;
        }
      }
    }

    /* shotgun on right-click / RB (F is the punch, as in 3D; V is hold-to-drop power-up) */
    const shotgunPressed = E().consumeJustPressed("shotgun") || (E().input.mouse.justRightDown ? true : false) || E().gamepadJustDown(5);
    if (shotgunPressed && player.weapon !== "shotgun") {
      player.shotgunQueued = true;
    }
    if (player.shotgunQueued) {
      if (switchWeapon("shotgun")) player.shotgunQueued = false;
      else player.shotgunQueued = false;
    }

    /* reload */
    if (E().consumeJustPressed("reload") || E().gamepadJustDown(3)) tryReload();

    /* switch weapon with the mouse wheel: wheel up (deltaY < 0) = the next
       gun you carry, wheel down (deltaY > 0) = the gun before it. The AI
       autopilot's virtual cycle and gamepad B still step forward. */
    const wheelDir = Math.sign(E().input.mouse.wheel || 0);
    const forwardCycle = E().consumeJustPressed("cycle") || E().gamepadJustDown(1);
    if (wheelDir || forwardCycle) {
      const order = (player.owned && player.owned.length) ? player.owned : C().WEAPON_ORDER;
      const idx = order.indexOf(player.weapon);
      const len = order.length;
      const dir = wheelDir > 0 ? -1 : 1;
      for (let i = 1; i <= len; i += 1) {
        const next = order[((idx + dir * i) % len + len) % len];
        if (switchWeapon(next)) break;
      }
    }

    /* power-up belt: 1 / 2 switch the active power-up, HOLD V drops it */
    if (NS.profile && NS.profile.belt) {
      if (E().consumeJustPressed("power1")) selectBeltSlot(0);
      if (E().consumeJustPressed("power2")) selectBeltSlot(1);
      if (E().isDown("dropPower")) {
        player.powerDropT = (player.powerDropT || 0) + dt;
        if (!player.powerDropLatch && player.powerDropT >= POWER_DROP_HOLD) {
          player.powerDropLatch = true;
          dropSelectedPower();
        }
      } else {
        player.powerDropT = 0;
        player.powerDropLatch = false;
      }
    }

    /* E, same order as the 3D build: takedown a staggered enemy in reach,
       then grab a gun drop or power-up drop in reach, then start the assisted burst. */
    if (E().consumeJustPressed("assist") || E().gamepadJustDown(2)) {
      const tookDown = tryTakedown2D();
      const grabbed = tookDown ? false : grabNearbyDrop();
      if (!tookDown && !grabbed && state.assistCooldown <= 0) {
        state.assist = 1.6;
        state.assistCooldown = 6;
        NS.audio.sfx("crit", { minInterval: 100 });
      }
    }
    state.assistCooldown -= dt;
    state.assist = Math.max(0, state.assist - dt);

    /* punch (F): 3D-style melee. Staggers and knocks back; finish a staggered
       enemy with E (takedown). */
    if (E().consumeJustPressed("punch")) punchAttack();

    /* push attack (C) */
    if (E().consumeJustPressed("push")) pushAttack();

    /* grab ragdoll shield (G) */
    if (E().consumeJustPressed("push") && E().isDown("grab")) { /* combo-safe no-op */ }
    if (E().consumeJustPressed("grab") || E().gamepadJustDown(15)) grabShield();
  }

  function triggerRhythmPulse() {
    if (player.triggerRhythm) player.triggerRhythm();
  }

  /* Aim point for a shot, with assisted lock when E / Overdrive aim is live. */
  function shotAim() {
    let x = player.aimX, y = player.aimY;
    if (state.assist > 0 || (state.rules && state.rules.autoAim)) {
      const target = nearestEnemy();
      if (target) { x = target.x; y = target.y - 30; }
    }
    return { x, y };
  }

  /* Fire exactly one round of the equipped gun from the drawn muzzle. */
  function fireRoundOnce(aimX, aimY) {
    const id = player.weapon;
    const wdef = C().WEAPONS[id];
    const a = player.ammo[id];
    if (!a || a.mag <= 0) return false;
    a.mag -= 1;
    gl()?.count("shot", { weapon: id });
    if (NS.ops) {
      NS.ops.addStat("shots", 1);
      state._shotLog = (state._shotLog || 0) + 1;
      if (state._shotLog % 3 === 1) NS.ops.recordEvent("fire", { text: id });
    }
    const rigNow = NS.animation.rigPoints(player.pose || {}, { x: player.x + (player.strikeShift || 0) * (player.facing || 1), y: player.y + (player.bob || 0) - (player.strikeLift || 0) }, 1, null, player.facing);
    const muzzle = C().weaponMuzzle(rigNow.armRL, id, state.lastAimAngle);
    C().firePlayerWeapon({
      x: player.x, y: player.y - 44, facing: player.facing,
      originX: muzzle.x, originY: muzzle.y
    }, id, aimX, aimY, { spreadMult: (state.assist > 0 ? 0.25 : 1) * (1 - (player.crouch || 0) * 0.35) });
    player.recoil = 1;
    state.camera.shake = Math.max(state.camera.shake, wdef.pellets > 1 ? 5 : 2.2);
    triggerRhythmPulse();
    return true;
  }

  /* Original Faultline's "no ammo: melee" rule - firing an empty gun with no
     reserve throws a close-range strike that staggers and can finish. */
  function emergencyMelee() {
    if (player.meleeCooldown > 0) return false;
    player.meleeCooldown = 0.4;
    startStrike("melee");
    player.meleeCount += 1;
    const dir = player.facing || 1;
    let hitAny = false;
    for (const e of C().enemies()) {
      if (e.dead || e.alive === false) continue;
      const ey = e.y - 26 * (e.scale || 1);
      const dx = e.x - player.x;
      const dy = ey - (player.y - 30);
      if (dx * dir < -16 || Math.abs(dx) > 88 || Math.abs(dy) > 66) continue;
      hitAny = true;
      if (e.downed) {
        if (e.ragdoll) C().damageRagdoll(e, { x: e.x, y: ey }, 14, dir, { onKill: registerKill });
      } else {
        C().damageEnemy(e, 14, dir, { x: e.x, y: ey }, { knockdown: true, power: 320, onKill: registerKill });
      }
    }
    player.tacticMemory.melee += 0.6;
    style("melee");
    NS.audio.sfx(hitAny ? "push" : "dry", { minInterval: 110 });
    C().spawnFx("impact", player.x + dir * 30, player.y - 32, hitAny ? 1.1 : 0.6, "#4df7ff");
    if (hitAny) NS.diagnostics.announce("EMERGENCY MELEE");
    return hitAny;
  }

  /* Kill credit + drop rolls. Original Faultline kills could drop shields and
     weapons; here they become armor shards and weapon caches on the rooftop. */
  function registerKill(e) {
    state.kills += 1;
    if (NS.profile && NS.profile.noteKill) NS.profile.noteKill();
    const kb = pb();
    if (kb.leechKills) {
      player.leechAcc = (player.leechAcc || 0) + 1;
      if (player.leechAcc >= kb.leechKills) {
        player.leechAcc = 0;
        if (player.hp > 0 && player.hp < player.maxHp) {
          player.hp = Math.min(player.maxHp, player.hp + 1);
          C().spawnFx("impact", player.x, player.y - 40, 0.7, "#7dffb0");
        }
      }
    }
    gl()?.count("kill", { target: e.boss ? "twin" : "enemy" });
    if (e.boss && NS.ops) { NS.ops.addStat("bossKills", 1); NS.ops.recordEvent("boss", { text: "boss defeated" }); }
    addScore(e.boss ? 0 : 14, "kill");
    style(e.downed ? "finish" : "kill");
    if (!e.onGround && !player.onGround) style("air");
    {
      const ox = e.x, oy = e.y - 18;
      /* every enemy leaves its own gun and its own power-up on the floor.
         Walk over a gun to equip it; a power-up goes into the 2-slot belt. */
      if (e.gun) spawnEnemyDrop(e.x, e.y, e.gun);
      else if (Math.random() < 0.2) W().spawnDrop("weapon", ox, oy);
      if (e.power) spawnPowerDrop(e.x - (e.facing || 1) * 16, e.y, e.power);
      else if (!e.gun) W().spawnDrop("shield", ox, oy);
    }
  }

  /* Drop control: at most 4 gun drops and 4 power drops stay on the floor at
     once (oldest of that kind goes first), and the same pickup is never
     dropped twice in the same spot. */
  const DROP_MAX = 4;
  function dropNear(x, key, val) {
    for (const d of state.drops) if (d[key] === val && Math.abs(d.x - x) < 170) return true;
    return false;
  }
  function capDrops(key, max) {
    let count = 0;
    for (const d of state.drops) if (d[key]) count += 1;
    while (count > max) {
      const i = state.drops.findIndex((d) => d[key]);
      if (i < 0) break;
      state.drops.splice(i, 1);
      count -= 1;
    }
  }

  function spawnEnemyDrop(x, y, weapon) {
    if (!C().WEAPONS[weapon]) return;
    if (dropNear(x, "weapon", weapon)) return;
    let gy = y;
    /* height-aware: land the drop on the roof below its own x, not on a deck overhead */
    const plat = W().supportAt(x, y + 24, 24) || W().supportAt(player.x, player.y + 6, 20);
    if (plat) gy = plat.y - 16;
    state.drops.push({ x, y: gy, weapon, age: 0, life: 22, bob: Math.random() * 6 });
    capDrops("weapon", DROP_MAX);
  }

  /* Enemy power-up drop: a shop power-up the player can add to the 2-slot
     belt. It stays on the floor while the belt is full or already holds it. */
  function spawnPowerDrop(x, y, id) {
    if (!NS.shop || !NS.shop.item || !NS.shop.item(id)) return;
    if (dropNear(x, "power", id)) return;
    let gy = y;
    const plat = W().supportAt(x, y + 24, 24) || W().supportAt(player.x, player.y + 6, 20);
    if (plat) gy = plat.y - 16;
    state.drops.push({ x, y: gy, power: id, age: 0, life: 30, bob: Math.random() * 6 });
    capDrops("power", DROP_MAX);
  }

  const POWER_DROP_HOLD = 0.55;
  function powerHint(sig, msg) {
    if (state.powerHintSig === sig && state.time - (state.powerHintAt || -99) < 2.4) return;
    state.powerHintSig = sig;
    state.powerHintAt = state.time;
    NS.diagnostics.announce(msg);
    NS.audio.sfx("dry", { minInterval: 200, key: "beltfull" });
  }

  function tryPickPowerDrop(d) {
    const belt = NS.profile && NS.profile.belt;
    if (!belt) return false;
    const res = belt.add(d.power);
    if (res.ok) {
      NS.audio.sfx("pickup");
      NS.audio.sfx("overdrive", { minInterval: 400, key: "powergrab" });
      C().spawnFx("impact", player.x, player.y - 34, 1.4, (res.item && res.item.color) || "#ffd166");
      NS.diagnostics.announce(`POWER-UP ${res.slot + 1}: ${res.name} - 1/2 SWITCH, HOLD V TO DROP`);
      addScore(12, "power-up");
      if (res.item && res.item.fx && res.item.fx.armorStart) {
        player.armor = Math.min(3, (player.armor || 0) + res.item.fx.armorStart);
      }
      if (NS.ops) { NS.ops.addStat("pickups", 1); NS.ops.recordEvent("pickup", { text: "power:" + d.power }); }
      updateHud(true);
      return true;
    }
    if (res.reason === "full") powerHint("full", "POWER-UPS FULL 2/2 - PRESS 1 OR 2, HOLD V TO DROP SELECTED");
    else if (res.reason === "already") powerHint("already:" + d.power, "POWER-UP ALREADY HELD - HOLD V TO DROP IT");
    return false;
  }

  /* Keys 1 / 2: switch the ACTIVE power-up between the two held slots. */
  function selectBeltSlot(i) {
    const belt = NS.profile && NS.profile.belt;
    if (!belt) return;
    const ids = belt.ids();
    if (!ids[i]) {
      NS.diagnostics.announce(`POWER-UP SLOT ${i + 1}: EMPTY`);
      NS.audio.sfx("dry", { minInterval: 120 });
      return;
    }
    belt.select(i);
    const it = belt.item(ids[i]);
    NS.audio.sfx("uiClick", { minInterval: 60 });
    NS.diagnostics.announce(`POWER-UP ${i + 1} ACTIVE: ${it ? it.name : ids[i]}`);
    updateHud(true);
  }

  /* Hold V: drop the selected power-up back on the floor in front of you. */
  function dropSelectedPower() {
    const belt = NS.profile && NS.profile.belt;
    if (!belt) return;
    const id = belt.dropSelected();
    if (!id) {
      NS.diagnostics.announce("NO POWER-UP TO DROP");
      NS.audio.sfx("dry", { minInterval: 160 });
      return;
    }
    const it = belt.item(id);
    /* drop it 64 px in front: outside the 30 px walk-over radius so it stays
       on the floor (E still grabs it from up to 78 px away) */
    const dx = player.x + (player.facing || 1) * 64;
    let gy = player.y;
    /* the power-up drops onto the floor the player is standing on */
    const plat = W().supportAt(dx, player.y + 6, 20) || W().supportAt(player.x, player.y + 6, 20);
    if (plat) gy = plat.y - 16;
    state.drops.push({ x: dx, y: gy, power: id, age: 0, life: 30, bob: Math.random() * 6 });
    capDrops("power", DROP_MAX);
    NS.audio.sfx("uiBack", { minInterval: 80 });
    NS.diagnostics.announce(`DROPPED POWER-UP: ${it ? it.name : id}`);
    updateHud(true);
  }

  function takeEnemyGun(d) {
    const id = d.weapon, w = C().WEAPONS[id];
    if (!w) return;
    const mcap = magCap(w), rcap = resCap(w);
    const cap = rcap === Infinity ? 999 : rcap * 2;
    if (!player.owned) player.owned = [];
    if (player.owned.indexOf(id) < 0) player.owned.push(id);
    if (!player.ammo[id]) player.ammo[id] = { mag: mcap, reserve: rcap };
    const a = player.ammo[id];
    a.mag = Math.min(mcap, Math.max(a.mag || 0, Math.ceil(mcap * 0.6)));
    if (w.reserve !== Infinity) a.reserve = Math.min(cap, a.reserve + Math.max(Math.ceil(w.mag * 1.5 * (pb().reserveMult || 1)), Math.ceil(w.mag * 1.5)));
    switchWeapon(id);
    NS.audio.sfx("pickup");
    NS.audio.sfx("overdrive", { minInterval: 400, key: "gungrab" });
    C().spawnFx("impact", player.x, player.y - 34, 1.4, w.tone || "#ffd166");
    NS.diagnostics.announce(`ENEMY GUN: ${w.name} - EQUIPPED`);
    addScore(10, "gun grab");
    if (NS.ops) { NS.ops.addStat("pickups", 1); NS.ops.recordEvent("pickup", { text: "gun:" + id }); }
    updateHud(true);
  }

  /* Status effects from enemy weapons. */
  function applyStatus(kind, amount) {
    if (state.dead) return;
    if (kind === "slow") {
      player.slowT = Math.max(player.slowT || 0, amount);
      NS.diagnostics.announce("CHILLED - SLOWED");
    } else if (kind === "poison") {
      player.poisonT = Math.max(player.poisonT || 0, amount);
      player.poisonAcc = 0;
      NS.diagnostics.announce("POISONED - KEEP MOVING");
    }
  }

  /* Original Faultline weak spots paid ammo (head) or armor (core). Here a
     headshot refunds rounds into the magazine, up to its normal size. */
  function registerWeakspot(e, zone) {
    state.weakspots += 1;
    if (NS.ops) NS.ops.addStat("weakspots", 1);
    if (zone !== "head") return;
    const wdef = C().WEAPONS[player.weapon];
    const a = player.ammo[player.weapon];
    if (!a) return;
    const headBonus = pb().weakRefund || 0;
    const refund = 2 + headBonus;
    const cap = magCap(wdef);
    if (a.mag < cap) a.mag = Math.min(cap, a.mag + refund);
    else if (wdef.reserve !== Infinity) a.reserve += (headBonus ? refund : 1);
    addScore(20 * (headBonus ? 2 : 1), "weak spot");
    NS.audio.sfx("pickup", { minInterval: 140, key: "weakspot" });
  }

  function switchWeapon(id) {
    const ammo = player.ammo[id];
    if (!ammo) return false;
    if (player.owned && player.owned.indexOf(id) < 0) return false;
    if (ammo.mag <= 0 && ammo.reserve <= 0) return false;
    player.weapon = id;
    player.reloading = 0;
    player.burstLeft = 0;
    NS.audio.sfx("uiClick", { minInterval: 60 });
    updateHud(true);
    return true;
  }

  function tryReload() {
    const ammo = player.ammo[player.weapon];
    const wdef = C().WEAPONS[player.weapon];
    if (player.reloading > 0 || ammo.mag >= magCap(wdef) || ammo.reserve <= 0) return;
    player.reloading = wdef.reload * (pb().reloadMult || 1);
    player.tacticMemory.reload += 1;
    NS.audio.sfx("reload", { minInterval: 120 });
  }

  function finishReload() {
    const ammo = player.ammo[player.weapon];
    const wdef = C().WEAPONS[player.weapon];
    const need = Math.max(0, magCap(wdef) - ammo.mag);
    const take = wdef.reserve === Infinity ? need : Math.min(need, ammo.reserve);
    ammo.mag += take;
    if (wdef.reserve !== Infinity) ammo.reserve -= take;
  }

  /* Mirrors the bullet-vs-world rule (combat.js updateBullets): a shot dies
     when it crosses above a roof surface. Used so assisted aim does not lock
     onto an enemy standing behind a higher ledge. */
  function shotBlocked(x0, y0, x1, y1) {
    const steps = Math.max(8, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 12));
    for (let i = 1; i < steps; i += 1) {
      const t = i / steps, x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t;
      /* height-aware solid check: roofs block from their top down, shots pass
         cleanly under a deck */
      if (W().groundAt(x, y)) return true;
    }
    return false;
  }

  function nearestEnemy() {
    /* prefer the nearest target with a clear line of fire; fall back to the
       nearest enemy overall when every candidate is behind cover */
    const sx = player.x + player.facing * 22, sy = player.y - 42;
    let best = null, bd = 1e9, fallback = null, fd = 1e9;
    for (const e of C().enemies()) {
      if (e.dead || e.downed) continue;
      const d = Math.hypot(e.x - player.x, e.y - player.y);
      if (d >= 700) continue;
      if (d < fd) { fd = d; fallback = e; }
      if (d < bd && !shotBlocked(sx, sy, e.x, e.y - 30)) { bd = d; best = e; }
    }
    return best || fallback;
  }

  function pushAttack() {
    let hitAny = false;
    let takedown = false;
    for (const e of C().enemies()) {
      if (e.dead) continue;
      const dx = e.x - player.x;
      const dy = e.y - player.y;
      if (Math.abs(dx) < 70 && Math.abs(dy) < 60) {
        hitAny = true;
        const dir = Math.sign(dx) || player.facing;
        /* Takedown (original FAULTLINE rule): a downed, staggered, low-HP or
           unaware enemy with its back turned is finished in one move. */
        const backTurned = e.facing ? (e.facing * Math.sign(dx) > 0) : false;
        const unaware = e.state === "patrol" || e.state === "search";
        const vulnerable = e.downed || e.hp <= 1.5 || e.staggered > 0 || e.recover > 0 || (backTurned && unaware);
        if (vulnerable && !e.boss) {
          takedown = true;
          C().killEnemy(e, dir, { x: e.x, y: e.y - 30 }, {
            power: 720,
            onKill: () => { addScore(45, "takedown"); style("finish"); }
          });
        } else {
          e.hp -= 8;
          e.staggered = Math.max(e.staggered || 0, 0.5);
          e.vx = dir * 240;
          if (e.hp <= 0) C().killEnemy(e, dir, { x: e.x, y: e.y - 30 }, { onKill: () => addScore(20, "push") });
          C().spawnFx("impact", e.x, e.y - 30, 0.8, "#4df7ff");
        }
      }
    }
    if (hitAny) {
      startStrike(takedown ? "takedown" : "push");
      state.camera.shake = Math.max(state.camera.shake, takedown ? 5 : 2.4);
      NS.audio.sfx(takedown ? "takedownFinish" : "punch");
      if (takedown) NS.diagnostics.announce("TAKEDOWN");
    } else {
      startStrike("push");
      NS.audio.sfx("uiHover", { minInterval: 200 });
    }
    player.tacticMemory.melee += 1;
  }

  /* E step 1: takedown a staggered / downed enemy in reach (same rule as 3D). */
  function tryTakedown2D() {
    for (const e of C().enemies()) {
      if (e.dead || e.boss) continue;
      const dx = e.x - player.x, dy = e.y - player.y;
      if (Math.abs(dx) > 86 || Math.abs(dy) > 64) continue;
      const vulnerable = (e.staggered || 0) > 0 || e.downed || e.hp <= 1.5 || (e.recover || 0) > 0;
      if (!vulnerable) continue;
      const dir = Math.sign(dx) || player.facing;
      C().killEnemy(e, dir, { x: e.x, y: e.y - 30 }, {
        power: 780,
        onKill: () => { registerKill(e); addScore(60, "takedown"); style("finish"); }
      });
      startStrike("takedown");
      state.camera.shake = Math.max(state.camera.shake, 5);
      NS.audio.sfx("takedownFinish");
      NS.diagnostics.announce("TAKEDOWN");
      player.tacticMemory.melee += 1;
      return true;
    }
    return false;
  }

  /* E step 2: grab the nearest enemy gun on the floor (slightly longer reach
     than the automatic walk-over pickup), equipping it and its ammo. */
  function grabNearbyDrop() {
    let best = -1, bd = 78;
    for (let i = 0; i < state.drops.length; i += 1) {
      const d = state.drops[i];
      const dist = Math.hypot(d.x - player.x, d.y - (player.y - 30));
      if (dist < bd) { bd = dist; best = i; }
    }
    if (best < 0) return false;
    const d = state.drops[best];
    if (d.power) {
      if (!tryPickPowerDrop(d)) return false;
      state.drops.splice(best, 1);
      return true;
    }
    state.drops.splice(best, 1);
    takeEnemyGun(d);
    return true;
  }

  /* F: punch. 18 damage, 0.9 s stagger and a strong shove. Staggered enemies
     open the E takedown window. Hits chain jab -> cross -> hook -> uppercut;
     a pause of 0.45 s after a strike ends starts the chain again. */
  function punchAttack() {
    let hitAny = false;
    let hitDir = 0;
    for (const e of C().enemies()) {
      if (e.dead) continue;
      const dx = e.x - player.x, dy = e.y - player.y;
      if (Math.abs(dx) > 78 || Math.abs(dy) > 60) continue;
      hitAny = true;
      const dir = Math.sign(dx) || player.facing;
      if (!hitDir) hitDir = dir;
      e.hp -= 18;
      e.staggered = Math.max(e.staggered || 0, 0.9);
      e.vx = dir * 320;
      C().spawnFx("impact", e.x, e.y - 30, 0.9, "#4df7ff");
      if (e.hp <= 0) {
        C().killEnemy(e, dir, { x: e.x, y: e.y - 30 }, { onKill: () => { registerKill(e); addScore(20, "punch"); style("melee"); } });
      }
    }
    const chain = ["jab", "cross", "hook", "upper"];
    if (!player.comboNextAt || state.time > player.comboNextAt) player.comboStep = 0;
    const kind = chain[player.comboStep % chain.length];
    player.comboStep = (player.comboStep % chain.length) + 1;
    const clip = startStrike(kind);
    player.comboNextAt = state.time + clip.dur + 0.45;
    if (hitAny) {
      if (hitDir) player.facing = hitDir;
      state.camera.shake = Math.max(state.camera.shake, kind === "upper" ? 4.5 : 2.6);
      NS.audio.sfx(kind === "upper" ? "kick" : "punch");
      player.tacticMemory.melee += 1;
    } else {
      NS.audio.sfx("dry", { minInterval: 220 });
    }
  }

  function grabShield() {
    if (player.shieldEnemy) { player.shieldEnemy = null; player.shieldHits = 0; return; }
    for (const e of C().enemies()) {
      if ((e.downed || e.dead) && (e.ragdoll || e.corpse)) {
        const r = e.ragdoll || e.corpse;
        if (Math.hypot(r.points.chest.x - player.x, r.points.chest.y - (player.y - 30)) < 90) {
          player.shieldEnemy = e;
          player.shieldHits = 7;
          NS.audio.sfx("pickup");
          NS.diagnostics.announce("RAGDOLL SHIELD - 7 SHOTS");
          return;
        }
      }
    }
  }

  function wallNextTo() {
    if (player.onGround) return null;
    const pl = W().platformsNear(player.x, 40);
    for (const p of pl) {
      if (player.y - 6 < p.y && player.y > p.y - 90) {
        if (Math.abs(player.x - p.x0) < 22 && player.x >= p.x0 - 4) return { dir: -1, p };
        if (Math.abs(player.x - p.x1) < 22 && player.x <= p.x1 + 4) return { dir: 1, p };
      }
    }
    return null;
  }

  /* ================================================================== *
   * Player physics + animation pose
   * ================================================================== */
  function updatePlayer(dt) {
    const bonus = pb();
    if (player.hurtT > 0) player.hurtT = Math.max(0, player.hurtT - dt);
    if (bonus.healPerSec && player.hurtT <= 0 && player.hp > 0 && player.hp < player.maxHp && !player.ragdoll) {
      player.hp = Math.min(player.maxHp, player.hp + bonus.healPerSec * dt);
    }
    if (player.ragdoll) {
      C().stepRagdoll(player.ragdoll, dt, W());
      player.x = player.ragdoll.points.hip.x;
      player.y = player.ragdoll.points.hip.y + 30;
      state.deathTimer += dt;
      if (state.deathTimer > 1.3 && NS.shell && NS.shell.onGameOver) {
        NS.shell.onGameOver(runStats());
        player.ragdoll = null;
      }
      return;
    }

    const gravity = GRAVITY * (state.rules && state.rules.gravityMult !== undefined ? state.rules.gravityMult : 1);
    const wasOnGround = player.onGround;
    player.vy = clamp(player.vy + gravity * dt, -1200, MAX_FALL);
    player.y += player.vy * dt;
    player.x += player.vx * dt;
    if (player.x < -1372) { player.x = -1372; if (player.vx < 0) player.vx = 0; } /* west end of the launch slab */
    player.onGround = false;

    /* platform landing: swept against this frame's feet path. A fast fall or a
       low frame rate can never tunnel through a roof, and a deck overhead is
       never mistaken for the floor under the player. */
    const prevFeetY = player.y - player.vy * dt;
    const plat = player.vy >= 0 ? W().landingAt(player.x, prevFeetY, player.y) : null;
    if (plat) {
      const impact = player.vy;
      if (impact > 640 && !NS.engine.settings.comfortFx) {
        state.camera.shake = Math.max(state.camera.shake, 4);
      }
      if (!wasOnGround && impact > 260) player.landTimer = 0.14;
      player.y = plat.y;
      player.vy = 0;
      player.onGround = true;
      player.jumpsLeft = 2 + (bonus.extraJumps || 0);
      if (plat.crumble && !plat.crumbleStarted) {
        /* broken-roofs: standing on it starts the crumple timer */
        plat.crumbleStarted = 0.5;
      }
    }
    /* ceilings: block upward movement mid-span. The runner is 44 px tall, so
       the feet clamp exactly on the roof surface (never 12 px inside it). */
    const ceil = W().ceilingAt(player.x, player.y - 44);
    if (ceil && player.vy < 0 && player.y - 44 < ceil.y) {
      player.vy = 0;
      player.y = ceil.y + 44;
    }
    if (player.onGround && player.sliding) {
      /* sliding under a low tunnel keeps you crouched - no extra work */
    }

    /* Ledge mantle (original Faultline's ledge vault): when the runner clips
       the side of a roof while falling, pull them up and forward onto it. */
    if (!player.onGround && player.vy > -150 && player.dashTimer <= 0 && !player.ragdoll) {
      const move = E().axisX();
      const near = W().platformsNear(player.x, 70);
      for (const p of near) {
        if (p.crumble || p.glassBroken) continue;
        if (player.y < p.y + 12 || player.y > p.y + 80) continue;
        const fromLeft = player.x > p.x0 - 30 && player.x < p.x0 + 16 && (player.vx > 30 || move > 0.2);
        const fromRight = player.x < p.x1 + 30 && player.x > p.x1 - 16 && (player.vx < -30 || move < -0.2);
        if (!fromLeft && !fromRight) continue;
        player.x = fromLeft ? p.x0 + 16 : p.x1 - 16;
        player.y = p.y - 0.5;
        player.vy = 0;
        player.vx = fromLeft ? Math.max(Math.abs(player.vx) * 0.65, 150) : -Math.max(Math.abs(player.vx) * 0.65, 150);
        player.onGround = true;
        player.jumpsLeft = 2 + (bonus.extraJumps || 0);
        player.mantles += 1;
        player.landTimer = 0.1;
        style("mantle");
        NS.audio.sfx("doubleJump", { minInterval: 110 });
        C().spawnFx("impact", fromLeft ? p.x0 : p.x1, p.y, 1, "#4df7ff");
        break;
      }
    }

    /* falling into a pit */
    if (player.y > 720) {
      hurt(26, 0, "pit");
      const back = W().groundAt(player.x - 90, 700) || W().groundAt(player.x - 260, 700);
      if (back) {
        player.x = back.x0 + 30;
        player.y = back.y - 60;
        player.vy = 0;
        player.invuln = 1;
      } else {
        player.y = 300;
        player.vy = 0;
      }
    }

    /* invuln + timers */
    player.invuln = Math.max(0, player.invuln - dt);
    player.hitFlash = Math.max(0, player.hitFlash - dt * 5);
    player.recoil = Math.max(0, player.recoil - dt * 9);
    player.pushAnim = Math.max(0, player.pushAnim - dt);
    if (player.strikeKind) {
      player.strikeT += dt;
      if (player.strikeT >= player.strikeDur) player.strikeKind = null;
    }
    player.landTimer = Math.max(0, player.landTimer - dt);
    player.airTurnCooldown = Math.max(0, player.airTurnCooldown - dt);
    player.airTurnFlash = Math.max(0, player.airTurnFlash - dt);
    player.meleeCooldown = Math.max(0, player.meleeCooldown - dt);
    player.meleeTimer = Math.max(0, player.meleeTimer - dt);
    if (player.reloading > 0) {
      player.reloading -= dt;
      player.burstLeft = 0;
      if (player.reloading <= 0) finishReload();
    }
    /* Burst Rifle: release the rest of the queued rounds. */
    if (player.burstLeft > 0) {
      player.burstTimer -= dt;
      if (player.burstTimer <= 0) {
        const target = (state.assist > 0 || (state.rules && state.rules.autoAim)) ? nearestEnemy() : null;
        const ax = target ? target.x : player.burstAimX;
        const ay = target ? target.y - 30 : player.burstAimY;
        if (fireRoundOnce(ax, ay)) {
          player.burstLeft -= 1;
          player.burstTimer = C().WEAPONS[player.weapon].burstGap || 0.055;
        } else {
          player.burstLeft = 0;
        }
      }
    }
    if (state.overdrive > 0) {
      state.overdrive -= dt;
      if (state.overdrive <= 0) NS.diagnostics.announce("OVERDRIVE OFF");
    }
    /* vault trial twist OVERDRIVE: the overdrive timer never runs out */
    if (state.rules && state.rules.overdriveLock) state.overdrive = Math.max(state.overdrive, 8);

    /* shield ragdoll follows */
    if (player.shieldEnemy) {
      const r = player.shieldEnemy.ragdoll || player.shieldEnemy.corpse;
      if (r) {
        const tx = player.x - player.facing * 26, ty = player.y - 46;
        for (const p of Object.values(r.points)) {
          p.x += (tx - r.points.chest.x) * dt * 6;
          p.y += (ty - r.points.chest.y) * dt * 6;
        }
      } else {
        player.shieldEnemy = null;
        player.shieldHits = 0;
      }
    }

    /* run stats + pose */
    state.distance = Math.max(state.distance, player.x);
    if (!player.onGround) player.tacticMemory.air += dt;
    player.pose = poseFor(player, state.time, dt);
  }

  /* Hero animation: a compact procedural state machine over the shared
     10-joint rig (the Lab clips and ragdolls use the same skeleton).
     - gait phase advances with real distance rolled: feet stay planted,
       and a standing hero breathes instead of running in place;
     - every state writes a target pose and the visible pose eases toward
       it, so walk/run/jump/slide/dash transitions never snap;
     - the aim arm is solved in local rig space, so it tracks the crosshair
       while facing either direction;
     - grounded poses get an exact foot-plant lift so the lowest foot sits
       on the roof line (no sinking into or floating above the floor). */
  function poseFor(p, t, dt) {
    const A = NS.animation;
    const step = dt || 1 / 60;
    const speed = Math.abs(p.vx);
    const grounded = p.onGround;
    const running = grounded && speed > 26;
    const run = clamp(speed / RUN_SPEED, 0, 1.45);
    const ph = p.phaseAcc || 0;
    const breathe = Math.sin(t * 2.2) * 1.5;
    const landK = clamp((p.landTimer || 0) / 0.14, 0, 1);
    const aimArm = A.aimArmAngles(state.lastAimAngle, p.facing || 1);
    let target;

    if (p.dashTimer > 0) {
      target = {
        chest: { angle: 24, ox: 0, oy: 0 }, head: { angle: -14, ox: 0, oy: 0 },
        armL_upper: { angle: -58, ox: 0, oy: 0 }, armL_lower: { angle: -76, ox: 0, oy: 0 },
        armR_upper: { angle: aimArm.upper, ox: 0, oy: 0 }, armR_lower: { angle: aimArm.lower, ox: 0, oy: 0 },
        legL_upper: { angle: 46, ox: 0, oy: 0 }, legL_lower: { angle: -74, ox: 0, oy: 0 },
        legR_upper: { angle: -34, ox: 0, oy: 0 }, legR_lower: { angle: -44, ox: 0, oy: 0 }
      };
    } else if (p.sliding) {
      target = {
        chest: { angle: -24, ox: 0, oy: 0 }, head: { angle: 16, ox: 0, oy: 0 },
        armL_upper: { angle: -52, ox: 0, oy: 0 }, armL_lower: { angle: -40, ox: 0, oy: 0 },
        armR_upper: { angle: aimArm.upper, ox: 0, oy: 0 }, armR_lower: { angle: aimArm.lower, ox: 0, oy: 0 },
        legL_upper: { angle: 78, ox: 0, oy: 0 }, legL_lower: { angle: -16, ox: 0, oy: 0 },
        legR_upper: { angle: 52, ox: 0, oy: 0 }, legR_lower: { angle: -70, ox: 0, oy: 0 }
      };
    } else if (!grounded) {
      const fallT = clamp((p.vy + 260) / 640, 0, 1);
      const rising = p.vy < -30;
      target = {
        chest: { angle: lerp(-8, 8, fallT), ox: 0, oy: 0 },
        head: { angle: lerp(4, -4, fallT), ox: 0, oy: 0 },
        armL_upper: { angle: rising ? -118 : -68 + Math.sin(t * 7) * 6, ox: 0, oy: 0 },
        armL_lower: { angle: rising ? -150 : -104, ox: 0, oy: 0 },
        armR_upper: { angle: aimArm.upper, ox: 0, oy: 0 },
        armR_lower: { angle: aimArm.lower, ox: 0, oy: 0 },
        legL_upper: { angle: lerp(38, 16, fallT), ox: 0, oy: 0 },
        legL_lower: { angle: lerp(-84, -14, fallT), ox: 0, oy: 0 },
        legR_upper: { angle: lerp(-14, -26, fallT), ox: 0, oy: 0 },
        legR_lower: { angle: lerp(-52, -8, fallT), ox: 0, oy: 0 }
      };
    } else if (running) {
      const amp = 22 + run * 24;
      const sR = Math.sin(ph) * amp;                        /* near leg */
      const sL = Math.sin(ph + Math.PI) * amp;              /* far leg  */
      const bendR = Math.max(0, -Math.sin(ph)) * (34 + run * 22);
      const bendL = Math.max(0, -Math.sin(ph + Math.PI)) * (34 + run * 22);
      const lean = 5 + run * 5.5;
      target = {
        chest: { angle: lean, ox: 0, oy: 0 },
        head: { angle: -lean * 0.45 + 1, ox: 0, oy: 0 },
        armL_upper: { angle: sL * 0.9 - 4, ox: 0, oy: 0 },
        armL_lower: { angle: -30 - Math.max(0, Math.sin(ph + Math.PI)) * 30, ox: 0, oy: 0 },
        armR_upper: { angle: aimArm.upper, ox: 0, oy: 0 },
        armR_lower: { angle: aimArm.lower, ox: 0, oy: 0 },
        legL_upper: { angle: sL, ox: 0, oy: 0 },
        legL_lower: { angle: -5 - bendL, ox: 0, oy: 0 },
        legR_upper: { angle: sR, ox: 0, oy: 0 },
        legR_lower: { angle: -5 - bendR, ox: 0, oy: 0 }
      };
    } else {
      /* idle: weight shift + breathing, knees soften on landing */
      const crouch = landK * 16;
      target = {
        chest: { angle: 1.4 + breathe * 0.25 + crouch * 0.35, ox: 0, oy: 0 },
        head: { angle: 0.4 + breathe * 0.18, ox: 0, oy: 0 },
        armL_upper: { angle: -7 + breathe * 0.8, ox: 0, oy: 0 },
        armL_lower: { angle: -16 - landK * 14, ox: 0, oy: 0 },
        armR_upper: { angle: aimArm.upper, ox: 0, oy: 0 },
        armR_lower: { angle: aimArm.lower, ox: 0, oy: 0 },
        legL_upper: { angle: 3 + crouch, ox: 0, oy: 0 },
        legL_lower: { angle: -5 - crouch * 1.7, ox: 0, oy: 0 },
        legR_upper: { angle: -3 + crouch * 0.5, ox: 0, oy: 0 },
        legR_lower: { angle: -5 - crouch * 1.4, ox: 0, oy: 0 }
      };
    }

    /* recoil, reload and push tells layered over the state pose */
    const kick = p.recoil || 0;
    if (kick > 0 && !p.sliding) {
      target.armR_upper.angle -= kick * 5;
      target.armR_lower.angle -= kick * 3;
      target.chest.angle -= kick * 1.5;
    }
    if (p.reloading > 0) {
      const wob = Math.sin(t * 16) * 6;
      target.armR_upper = { angle: aimArm.upper - 16 + wob * 0.4, ox: 0, oy: 0 };
      target.armR_lower = { angle: aimArm.lower - 22 + wob, ox: 0, oy: 0 };
    }
    /* melee strike clips: authored full-body keyframes replace the whole
       pose for the length of the swing (hip drive, torso twist, arm chain,
       head snap-back, foot pivot, root lunge or hop) */
    const strikeClip = p.strikeKind ? STRIKE_CLIPS[p.strikeKind] : null;
    let striking = false;
    if (strikeClip && p.strikeT < strikeClip.dur) {
      const s = evalStrike(strikeClip, p.strikeT);
      target = s.pose;
      p.strikeShift = s.sx;
      p.strikeLift = s.lift;
      striking = true;
    } else {
      p.strikeShift = 0;
      p.strikeLift = 0;
    }

    /* gait phase follows real ground distance (one full stride cycle per
       ~74-88px), so steps match movement speed and stop when standing */
    if (running) {
      p.phaseAcc = ph + (speed * step) / (74 + run * 14) * Math.PI * 2;
    }
    p.poseState = striking ? "strike" : p.dashTimer > 0 ? "dash" : p.sliding ? "slide" : !grounded ? (p.vy < -30 ? "rise" : "fall") : running ? "run" : "idle";

    const base = p.pose || null;
    const rate = striking ? 48 : p.sliding || p.dashTimer > 0 ? 26 : grounded ? 20 : 15;
    const blended = base ? A.blendPose(base, target, 1 - Math.exp(-rate * step)) : A.clonePose(target);

    /* exact foot plant: while grounded the lowest foot sits on the roof line */
    if (grounded) {
      const probe = A.rigPoints(blended, { x: 0, y: 0 }, 1, null, p.facing || 1);
      const lowest = Math.max(probe.legLL.y, probe.legRL.y);
      p.bob = lerp(p.bob || 0, -lowest, 1 - Math.exp(-30 * step));
    } else {
      p.bob = lerp(p.bob || 0, 0, 1 - Math.exp(-14 * step));
    }
    return blended;
  }

  /* ================================================================== *
   * Damage / scoring / style
   * ================================================================== */
  function hurt(dmg, dir, cause) {
    if (!hittable()) return;
    dmg = (Number(dmg) || 0) * (pb().dmgTakenMult || 1);
    if (player.armor > 0) {
      /* armor shard absorbs one whole hit (original Faultline shield drop) */
      player.armor -= 1;
      player.invuln = Math.max(player.invuln, 0.45);
      state.camera.shake = Math.max(state.camera.shake, 5);
      C().spawnFx("impact", player.x, player.y - 34, 1.4, "#8fe9ff");
      NS.audio.sfx("hit", { minInterval: 60, key: "armor" });
      NS.diagnostics.announce(player.armor > 0 ? `ARMOR SHARD ABSORBED - ${player.armor} LEFT` : "ARMOR BROKEN");
      return;
    }
    if (player.shieldHits > 0) {
      player.shieldHits -= 1;
      if (player.shieldEnemy && player.shieldEnemy.ragdoll) {
        const r = player.shieldEnemy.ragdoll;
        for (const pt of Object.values(r.points)) { pt.px -= (dir || 1) * 4; }
      }
      NS.audio.sfx("hit", { minInterval: 40 });
      if (player.shieldHits <= 0) {
        player.shieldEnemy = null;
        NS.diagnostics.announce("SHIELD SPENT");
      }
      return;
    }
    player.hp -= dmg;
    state.damageTaken = (state.damageTaken || 0) + dmg;
    player.hitFlash = 0.2;
    player.hurtT = 4;
    player.invuln = 0.5;
    const hb = pb();
    if (player.hp <= 0 && hb.secondWind && !player.secondWindUsed) {
      /* SECOND WIND: the first fatal hit leaves you at a share of max HP */
      player.secondWindUsed = true;
      player.hp = Math.max(1, Math.round(player.maxHp * hb.secondWind));
      player.invuln = 1.6;
      state.camera.shake = Math.max(state.camera.shake, 6);
      C().spawnFx("impact", player.x, player.y - 34, 2, "#4df7ff");
      NS.audio.sfx("pickup");
      NS.diagnostics.announce(`SECOND WIND - BACK UP AT ${Math.round(hb.secondWind * 100)}% HP (once per run)`);
      return;
    }
    state.combo = 0;
    state.style = Math.max(0, state.style - 12);
    state.camera.shake = Math.max(state.camera.shake, 7);
    C().spawnBlood(player.x, player.y - 30, 3, 70, W(), dir);
    NS.audio.sfx("hit", { minInterval: 90, key: "player" });
    if (player.hp <= 0) die(dir, cause);
  }

  function die(dir, cause) {
    state.dead = true;
    state.phase = "dead";
    if (glRunActive) {
      glRunActive = false;
      const duration_s = Math.round((state.runTime || 0) * 10) / 10;
      const causeName = cause || (dir ? "enemy" : "unknown");
      const mode = glLevel || glLevelId();
      const distance = Math.floor(state.distance || 0);
      gl()?.levelFail(mode, { cause: causeName, duration_s, score: state.score, loop: state.loop, distance });
      gl()?.track("run_end", { mode, won: false, cause: causeName, duration_s, score: state.score, loop: state.loop, kills: state.kills, distance });
    }
    if (NS.ops) {
      NS.ops.addStat("deaths", 1);
      if (state.score > (NS.ops.stats().bestScore || 0)) NS.ops.stats().bestScore = state.score;
      NS.ops.recordEvent("death", { text: `HP 0 at x=${Math.round(player.x)}` });
      NS.ops.finishRecording({ ended: "death", kills: state.kills, score: state.score, loop: state.loop });
      if (NS.ai && NS.ai.state) NS.ai.state.deaths += 1;
    }
    state.deathTimer = 0;
    player.hp = 0;
    /* the hero ragdolls through the exact same rig, starting from the
       exact drawn pose/origin (yIsFeet: player.y is already the feet line) */
    player.ragdoll = C().makeRagdollFromEnemy({
      pose: player.pose,
      x: player.x, y: player.y, yIsFeet: true, lift: player.bob || 0, scale: 1,
      facing: player.facing, role: "hero", aimAngle: state.lastAimAngle,
      color: "#4df7ff"
    }, { x: (dir || 1) * 260, y: -180, at: { x: player.x, y: player.y - 40 }, spin: (dir || 1) * 5 });
    NS.audio.sfx("death");
    /* the death screen is silent: the run track fades out under the death sting */
    NS.audio.music("none");
  }

  function addScore(points, reason) {
    const mult = ((state.rules && state.rules.scoreMult) || 1) * (pb().scoreMult || 1);
    state.score += Math.round(points * mult * (1 + state.combo * 0.03) * (state.overdrive > 0 ? 2 : 1));
  }

  function style(kind) {
    const points = { jump: 2, doubleJump: 4, walljump: 6, dash: 5, slide: 3, kill: 6, finish: 10, air: 8, headshot: 8,
      melee: 6, airTurn: 7, mantle: 5, weakspot: 4 }[kind] || 2;
    state.style = clamp(state.style + points, 0, 100);
    state.combo += 1;
    state.comboTimer = 3.2;
    state.bestCombo = Math.max(state.bestCombo, state.combo);
    if (state.style >= 100) {
      state.style = 100;
    }
    const ranks = ["D", "C", "B", "A", "S"];
    const newRank = ranks[Math.min(4, Math.floor(state.style / 20))];
    if (newRank !== state.styleRank) {
      state.styleRank = newRank;
      NS.audio.sfx("style", { minInterval: 400 });
    }
  }

  function runStats() {
    return {
      score: state.score,
      kills: state.kills,
      weakspots: state.weakspots,
      distance: Math.floor(state.distance),
      loop: state.loop,
      time: state.runTime,
      bestCombo: state.bestCombo,
      mode: state.modeId,
      challenge: state.campaignChallenge || null,
      damageTaken: Math.round(state.damageTaken || 0)
    };
  }

  /* ================================================================== *
   * Dark modes: BLACKOUT and VOID DECK darkness layer with a flashlight.
   * Drawn in 960x540 view space: a dark sheet over the whole scene, with a
   * soft cone cut out along the aim direction and a small halo around the
   * hero. Flashlight OFF in BLACKOUT leaves only a faint glow at the feet,
   * so the city is invisible until the player presses T. Muzzle flashes
   * stretch the VOID DECK cone slightly.
   * ================================================================== */
  let darkLayer = null;
  function drawDarkness(ctx) {
    const rules = state.rules || {};
    const kind = rules.darkMode;
    if (!kind) return;
    if (!darkLayer) {
      darkLayer = document.createElement("canvas");
      darkLayer.width = VIEW_W;
      darkLayer.height = VIEW_H;
    }
    const d = darkLayer.getContext("2d");
    d.globalCompositeOperation = "source-over";
    d.clearRect(0, 0, VIEW_W, VIEW_H);
    const blackout = kind === "blackout";
    d.fillStyle = blackout ? "rgba(0, 2, 6, 0.985)" : "rgba(0, 2, 6, 0.90)";
    d.fillRect(0, 0, VIEW_W, VIEW_H);
    const sx = player.x - state.camera.x;
    const sy = player.y - 30 - state.camera.y;
    d.globalCompositeOperation = "destination-out";
    if (player.flashlight) {
      const ang = state.lastAimAngle || 0;
      let len = blackout ? 480 : 400;
      if (!blackout && state.modeState && state.modeState.lightPulse) len += state.modeState.lightPulse * 150;
      const spread = blackout ? 0.44 : 0.5;
      const g = d.createRadialGradient(sx, sy, 10, sx, sy, len);
      g.addColorStop(0, "rgba(0,0,0,1)");
      g.addColorStop(0.62, "rgba(0,0,0,0.88)");
      g.addColorStop(1, "rgba(0,0,0,0)");
      d.fillStyle = g;
      d.beginPath();
      d.moveTo(sx, sy);
      d.arc(sx, sy, len, ang - spread, ang + spread);
      d.closePath();
      d.fill();
      /* halo so the hero's own body stays readable inside the dark */
      const haloR = blackout ? 58 : 74;
      const halo = d.createRadialGradient(sx, sy, 4, sx, sy, haloR);
      halo.addColorStop(0, "rgba(0,0,0,0.95)");
      halo.addColorStop(1, "rgba(0,0,0,0)");
      d.fillStyle = halo;
      d.beginPath(); d.arc(sx, sy, haloR, 0, Math.PI * 2); d.fill();
    } else if (blackout) {
      /* flashlight off in BLACKOUT: only a faint glow at the feet */
      const g3 = d.createRadialGradient(sx, sy, 2, sx, sy, 24);
      g3.addColorStop(0, "rgba(0,0,0,0.5)");
      g3.addColorStop(1, "rgba(0,0,0,0)");
      d.fillStyle = g3;
      d.beginPath(); d.arc(sx, sy, 24, 0, Math.PI * 2); d.fill();
    } else {
      /* VOID DECK with the torch off keeps a small pool of light */
      const r = Math.max(1, (rules.darkness || 190) * 0.55);
      const g4 = d.createRadialGradient(sx, sy, r * 0.3, sx, sy, r);
      g4.addColorStop(0, "rgba(0,0,0,0.9)");
      g4.addColorStop(1, "rgba(0,0,0,0)");
      d.fillStyle = g4;
      d.beginPath(); d.arc(sx, sy, r, 0, Math.PI * 2); d.fill();
    }
    d.globalCompositeOperation = "source-over";
    ctx.drawImage(darkLayer, 0, 0);
  }

  /* ================================================================== *
   * Pickups / checkpoints / power cubes
   * ================================================================== */
  function updatePickups() {
    /* enemy drops: guns equip, power-ups fill the 2-slot belt. A power-up
       stays on the floor if the belt is full or already holds that item. */
    for (let i = state.drops.length - 1; i >= 0; i -= 1) {
      const d = state.drops[i];
      d.age += 1 / 60;
      if (d.age >= d.life) { state.drops.splice(i, 1); continue; }
      if (Math.abs(d.x - player.x) < 30 && Math.abs(d.y - (player.y - 30)) < 46) {
        if (d.power) {
          if (tryPickPowerDrop(d)) state.drops.splice(i, 1);
        } else {
          state.drops.splice(i, 1);
          takeEnemyGun(d);
        }
      }
    }
    for (const pk of W().activePickups()) {
      const dx = pk.x - player.x, dy = pk.y - (player.y - 30);
      if (Math.abs(dx) < 26 && Math.abs(dy) < 40) {
        W().takePickup(pk);
        gl()?.count("pickup", { kind: pk.kind });
        if (state.speedrun && NS.speedrun) NS.speedrun.onPickup(pk);
        if (NS.ops) { NS.ops.addStat("pickups", 1); NS.ops.recordEvent("pickup", { text: pk.kind }); }
        switch (pk.kind) {
          case "ammo":
            for (const id of Object.keys(player.ammo)) {
              if (C().WEAPONS[id].reserve !== Infinity) player.ammo[id].reserve += Math.ceil(C().WEAPONS[id].mag * 0.8);
            }
            NS.audio.sfx("pickup");
            NS.diagnostics.announce("AMMO");
            break;
          case "heart": {
            /* custom night: NIGHT PRESSURE shrinks the heal (34 HP down to 15) */
            const heal = state.rules && state.rules.customRoof && C().customNight ? C().customNight(state.rules.customPressure).heartHeal : 34;
            player.hp = clamp(player.hp + heal, 0, player.maxHp);
            NS.audio.sfx("heart");
            NS.diagnostics.announce(heal < 34 ? `+${heal} HP` : "+HP");
            break;
          }
          case "coin":
            addScore(15, "coin");
            NS.audio.sfx("pickup");
            break;
          case "powerCube":
            state.overdrive = 8;
            addScore(40, "cube");
            style("kill");
            NS.audio.sfx("overdrive");
            NS.diagnostics.announce("OVERDRIVE - 8s");
            break;
          case "secret":
            addScore(120, "secret");
            NS.audio.sfx("checkpoint");
            NS.diagnostics.announce("SECRET CACHE +120");
            break;
          case "shield":
            if (state.speedrun && state.speedrun.difficulty === "hardcore") {
              NS.audio.sfx("pickup");
              NS.diagnostics.announce("HARDCORE: ARMOR SHARDS DISABLED");
              break;
            }
            player.armor = Math.min(3, (player.armor || 0) + 1);
            NS.audio.sfx("pickup");
            NS.diagnostics.announce(`ARMOR SHARD ${player.armor}/3 - BLOCKS ONE HIT`);
            updateHud(true);
            break;
          case "weapon": {
            const pool = C().WEAPON_ORDER.filter((id) => C().WEAPONS[id].reserve !== Infinity);
            const pick = pool[Math.floor(Math.random() * pool.length)] || "ar";
            const w = C().WEAPONS[pick];
            if (!player.owned) player.owned = [];
            if (player.owned.indexOf(pick) < 0) player.owned.push(pick);
            if (!player.ammo[pick]) player.ammo[pick] = { mag: Math.min(w.mag, Math.ceil(w.mag * 0.5)), reserve: 0 };
            player.ammo[pick].reserve += Math.max(1, Math.ceil(w.mag * 0.75));
            NS.audio.sfx("pickup");
            NS.diagnostics.announce(`WEAPON CACHE: ${w.name} +${Math.ceil(w.mag * 0.75)}`);
            updateHud(true);
            break;
          }
          default: break;
        }
      }
    }
    /* checkpoints */
    for (const cp of W().checkpoints()) {
      if (!cp.hit && player.x > cp.x) {
        cp.hit = true;
        state.checkpointIndex = cp.index;
        addScore(25, "checkpoint");
        player.hp = clamp(player.hp + 12, 0, player.maxHp);
        NS.audio.sfx("checkpoint");
        NS.diagnostics.announce(`CHECKPOINT ${cp.index}`);
        saveCheckpoint(cp);
        if (NS.ops) NS.ops.recordEvent("checkpoint", { text: `#${cp.index} x=${Math.round(cp.x)}` });
      }
    }
  }

  function saveCheckpoint(cp) {
    if (!NS.engine.settings.checkpointSaves || state.isLab || state.campaignChallenge) return; /* lab + vault trial runs never touch campaign save */
    const snap = {
      seed: state.seed,
      modeId: state.modeId,
      loop: state.loop,
      score: state.score,
      hp: Math.round(player.hp),
      weapon: player.weapon,
      owned: (player.owned || []).slice(),
      ammo: player.ammo,
      x: Math.round(cp.x),
      index: cp.index,
      savedAt: new Date().toISOString(),
      version: NS.engine.version
    };
    NS.engine.storageSet("checkpoint", snap);
  }

  function storedCheckpoint() {
    return NS.engine.storageGet("checkpoint", null);
  }

  function clearStoredCheckpoint() {
    NS.engine.storageRemove("checkpoint");
  }

  /* ================================================================== *
   * Evil Twin
   * ================================================================== */
  function updateBossPhase(dt) {
    if (state.phase === "run" && state.distance > BOSS_AT) {
      state.phase = "gate";
      NS.audio.music("boss");
      NS.diagnostics.announce("THE GATE IS AHEAD");
    }
    if (state.phase === "gate" && state.distance > BOSS_AT + 500) {
      state.phase = "boss";
      const boss = C().spawnEnemy("twin", player.x + 640, W().constants.BASE_Y - 40, {
        hpMult: 1 + (state.loop - 1) * 0.5,
        loop: 1
      });
      let bossHp = 380 + (state.loop - 1) * 140;
      if (state.speedrun) {
        const sd = (NS.speedrun && NS.speedrun.DIFFICULTIES.find((d) => d.id === state.speedrun.difficulty)) || { bossMult: 1 };
        bossHp = Math.round(bossHp * (sd.bossMult || 1));
      }
      /* ULTIMATE CUSTOM ROOF: the EVIL TWIN uses its own level for HP too */
      if (state.rules && state.rules.customRoof && C().customScale) {
        const twinLv = C().customLevel ? C().customLevel("twin") : 1;
        bossHp = Math.round(380 * C().customScale(twinLv === null ? 1 : twinLv).hp);
      }
      boss.hp = boss.maxHp = bossHp;
      boss.twin = true;
      boss.tactic = dominantTactic();
      boss.mimic = 1.4; /* mimic cinema beat */
      state.boss = boss;
      updateHud(true); /* HUD v2 reads state.boss and shows the boss bar */
      gl()?.track("boss_reached", { loop: state.loop });
      NS.audio.sfx("bossSpawn");
      NS.diagnostics.announce("EVIL TWIN - IT KNOWS YOUR MOVES");
      if (NS.ops) NS.ops.recordEvent("boss-spawn", { text: "Evil Twin enters the rooftop" });
    }

    const b = state.boss;
    if (b && !b.dead) {
      bossAI(b, dt);
      const frac = clamp(b.hp / b.maxHp, 0, 1); /* HUD (hud.js) reads b.hp every refresh */
      if (b.hp <= b.maxHp * 0.5 && !b.learned) {
        b.learned = true;
        b.tactic = dominantTactic();
        NS.diagnostics.announce("THE TWIN ADAPTS");
        NS.audio.sfx("bossHit", { minInterval: 200 });
      }
      /* ULTIMATE CUSTOM ROOF: the EVIL TWIN calls reinforcements when its HP
         crosses 75% / 50% / 25%; the TWIN level sets the squad size (0-3) */
      if (state.rules && state.rules.customRoof && C().customEscorts && NS.custom && NS.custom.rollHint) {
        const squad = C().customEscorts(C().customLevel ? C().customLevel("twin") : 1);
        if (squad > 0) {
          if (!b.escortWaves) b.escortWaves = {};
          for (const th of [0.75, 0.5, 0.25]) {
            if (frac > th || b.escortWaves[th]) continue;
            b.escortWaves[th] = true;
            for (let i = 0; i < squad; i += 1) {
              const role = NS.custom.rollHint(state.rules.customLevels) || "rusher";
              const side = i % 2 ? 1 : -1;
              const ex = clamp(player.x + side * (460 + i * 60), player.x + 280, player.x + 980);
              C().spawnEnemy(role, ex, W().constants.BASE_Y - 40, { loop: 1, hpMult: 1 });
            }
            NS.diagnostics.announce("EVIL TWIN CALLS REINFORCEMENTS");
            NS.audio.sfx("bossSpawn", { minInterval: 300 });
          }
        }
      }
    } else if (b && b.dead && state.phase === "boss") {
      /* twin defeated: loop clear */
      state.phase = "clear";
      if (glRunActive) {
        glRunActive = false;
        const duration_s = Math.round((state.runTime || 0) * 10) / 10;
        const mode = glLevel || glLevelId();
        const distance = Math.floor(state.distance || 0);
        gl()?.levelComplete(mode, { duration_s, score: state.score, kills: state.kills, loop: state.loop });
        gl()?.track("run_end", { mode, won: true, duration_s, score: state.score, loop: state.loop, kills: state.kills, distance });
      }
      addScore(500 + state.loop * 100, "loop");
      NS.audio.sfx("loopClear");
      if (NS.shell && NS.shell.onLoopClear) NS.shell.onLoopClear(runStats());
      state.boss = null;
    }
  }

  function dominantTactic() {
    const m = player.tacticMemory;
    const entries = [["gun", m.gun], ["melee", m.melee], ["slide", m.slide], ["air", m.air], ["reload", m.reload]];
    entries.sort((a, b) => b[1] - a[1]);
    return entries[0][0];
  }

  function bossAI(b, dt) {
    /* The twin mirrors your most-used tactic. */
    const p = player;
    const dx = p.x - b.x;
    b.facing = Math.sign(dx) || b.facing;
    if (b.mimic > 0) {
      b.mimic -= dt;
      b.vx = 0;
      return;
    }
    if (b.staggered > 0) { b.vx *= 0.86; return; }

    switch (b.tactic) {
      case "gun":
        b.vx = b.facing * b.speed * 0.5;
        if (b.fireTimer <= 0 && Math.abs(dx) < 700) {
          b.fireTimer = b.fireDelay;
          b.burstLeft = b.burst;
          b.burstTimer = 0;
        } else {
          b.fireTimer -= dt;
        }
        break;
      case "melee":
        b.vx = b.facing * b.speed;
        if (Math.abs(dx) < 90 && Math.abs(p.y - b.y) < 60 && b.stateTimer <= 0) {
          hurt(16, b.facing, "evil_twin");
          b.stateTimer = 0.7;
          b.vx = -b.facing * 160;
        }
        break;
      case "slide":
        if (b.onGround && b.stateTimer <= 0 && Math.abs(dx) > 220) {
          b.vx = b.facing * b.speed * 1.6;
          b.stateTimer = 1.0;
        }
        break;
      case "air":
        if (b.onGround && Math.random() < dt * 2.2) b.vy = -640;
        b.vx = b.facing * b.speed * 0.8;
        break;
      case "reload":
        /* fakes reload: opens a punish window, then bursts */
        if (b.stateTimer <= 0) {
          b.stateTimer = 1.2;
          b.faking = true;
        }
        if (b.faking && b.stateTimer < 0.4) {
          b.faking = false;
          b.burstLeft = 6;
          b.burstTimer = 0;
        }
        b.vx = 0;
        break;
      default: break;
    }
    b.stateTimer -= dt;
    if (b.burstLeft > 0) {
      b.burstTimer -= dt;
      if (b.burstTimer <= 0) {
        b.burstTimer = b.burstGap || 0.07;
        b.burstLeft -= 1;
        fireTwinBullet(b);
      }
    }
    /* burst fire helper */
    if (b.hp < b.maxHp * 0.35 && Math.random() < dt * 1.5 && b.onGround) b.vy = -560;
  }

  function fireTwinBullet(b) {
    const p = player;
    const ang = Math.atan2((p.y - 30) - (b.y - 30), p.x - b.x) + (Math.random() - 0.5) * 0.04;
    C().state.bullets.push({
      x: b.x + Math.cos(ang) * 16, y: b.y - 30 + Math.sin(ang) * 16,
      vx: Math.cos(ang) * 520, vy: Math.sin(ang) * 520,
      dmg: 9, friendly: false, life: 1.4, tone: "#ff2d55"
    });
    NS.audio.sfx("shootPistol", { minInterval: 70, key: "twin" });
  }

  /* ================================================================== *
   * Main update
   * ================================================================== */
  function update(dt) {
    if (!state.running || state.paused) return;
    /* Speedrun: tick returns false during the READY countdown and after the
       finish, which freezes the simulation but still draws the frozen scene. */
    if (state.speedrun && NS.speedrun && !NS.speedrun.tick(dt)) return;
    state.time += dt;
    state.runTime += dt;
    if (glRunActive) {
      const cs = C().state;
      gl()?.setContext({
        enemies: cs.enemies.length,
        bullets: cs.bullets.length,
        ragdolls: cs.ragdolls.length,
        particles: cs.fx ? cs.fx.length : 0
      });
    }

    /* power-up belt: the active power-up can change max HP (TITAN BLOOD /
       GLASS CANNON). Raise heals the difference; lower clamps current HP. */
    const beltFx2D = pb();
    const wantMaxHp = Math.max(1, Math.round(100 * (beltFx2D.maxHpMult || 1)));
    if (wantMaxHp !== player.maxHp) {
      if (wantMaxHp > player.maxHp) player.hp = Math.min(wantMaxHp, player.hp + (wantMaxHp - player.maxHp));
      player.maxHp = wantMaxHp;
      player.hp = Math.min(player.hp, player.maxHp);
    }

    /* experiment tick (sandboxed: a mode crash can't take the run down) */
    if (state.modeId && NS.modes && NS.modes.tick) {
      try {
        NS.modes.tick(state.modeId, state.modeState, dt, {
          player, world: W(), combat: C(), state, camera: state.camera
        });
      } catch (error) {
        gl()?.error(error, { where: `mode:${state.modeId}` });
        NS.diagnostics.recordError({
          severity: "error", category: "mode", source: "modes.js",
          message: `Experiment ${state.modeId} tick failed - returning to menu`,
          detail: String(error && error.stack || error), resolution: "open"
        });
        stopRun();
        if (NS.shell && NS.shell.onModeCrash) NS.shell.onModeCrash(state.modeId, error);
        return;
      }
    }

    /* bullet-time / mode time scale */
    let timeScale = 1;
    if (state.modeId && NS.modes && NS.modes.timeScaleFor) {
      timeScale = NS.modes.timeScaleFor(state.modeId, state.modeState, { player, combat: C() }) || 1;
    }
    const wdt = dt * timeScale;
    const pdt = dt * (state.modeId ? (NS.modes.playerScaleFor ? (NS.modes.playerScaleFor(state.modeId, state.modeState) || 1) : 1) : 1);

    /* AI mode: session-only. It never arms itself from saved settings. */
    if (NS.ai) NS.ai.step(pdt);
    handleActions(pdt);
    if (NS.ops && Math.abs(player.vx) > 10) NS.ops.addStat("distance", Math.abs(player.vx) * pdt);
    /* status effects: chill slows, toxin burns 3 HP per second */
    player.slowT = Math.max(0, (player.slowT || 0) - pdt);
    if (player.poisonT > 0 && !state.dead) {
      player.poisonT -= pdt;
      player.poisonAcc = (player.poisonAcc || 0) + pdt * 3;
      if (player.poisonAcc >= 1) { player.poisonAcc -= 1; hurt(1, player.facing || 1, "poison"); }
    }
    updatePlayer(pdt);
    W().update(wdt);
    W().ensure(player.x);
    C().update(wdt, {
      player: { x: player.x, y: player.y, hittable, vx: player.vx, vy: player.vy, crouch: player.crouch || 0 },
      world: W(),
      rules: state.rules,
      time: state.time,
      tacticAi: !(NS.engine.settings && NS.engine.settings.tacticAi === false),
      hurtPlayer: (d, dir) => hurt(d, dir, "enemy"),
      applyStatus,
      onKill: registerKill,
      onWeakspot: registerWeakspot,
      onExplosion: () => { state.camera.shake = Math.max(state.camera.shake, 8); }
    });

    /* feed new spawn hints when sections stream in */
    streamSpawns();

    updatePickups();
    updateBossPhase(dt);
    state.comboTimer -= dt;
    if (state.comboTimer <= 0) state.combo = 0;
    state.style = Math.max(0, state.style - dt * 3.4);

    /* camera: the hero sits ~34% from the left with smooth speed
       lookahead; vertical follow uses a dead zone (jumps and short hops
       do not move the frame) and only pans when the hero leaves the
       comfortable band. The left edge never passes the intro slab. */
    const look = clamp(player.vx * 0.22, -70, 150);
    const targetX = player.x - VIEW_W * 0.34 + look;
    const centerY = state.camera.y + VIEW_H * 0.61;
    let targetY = state.camera.y;
    if (player.y < centerY - 92) targetY = player.y + 92 - VIEW_H * 0.61;
    else if (player.y > centerY + 104) targetY = player.y - 104 - VIEW_H * 0.61;
    targetY = clamp(targetY, -170, 200);
    state.camera.x = lerp(state.camera.x, Math.max(targetX, -1120), 1 - Math.pow(0.0008, dt));
    state.camera.y = lerp(state.camera.y, targetY, 1 - Math.pow(0.02, dt));
    state.camera.shake = Math.max(0, state.camera.shake - dt * 22);

    updateHud(false);
  }

  function streamSpawns() {
    /* activate spawn hints for sections that just entered view */
    for (const sec of W().state.sections) {
      if (sec.spawnsActivated) continue;
      if (sec.x < player.x + 1150 && sec.x + sec.width > player.x - 300) {
        sec.spawnsActivated = true;
        const hints = (sec.spawnHints || []).map((h) => Object.assign({}, h));
        /* ULTIMATE CUSTOM ROOF: every hint re-rolls its role, weighted by level;
           NIGHT PRESSURE adds extra hints to the section */
        if (state.rules && state.rules.customRoof && NS.custom && NS.custom.rollHint) {
          const pressure = state.rules.customPressure || 0;
          const plan = C().customNight ? C().customNight(pressure) : null;
          for (const h of hints) {
            const role = NS.custom.rollHint(state.rules.customLevels);
            if (role) h.role = role;
          }
          if (plan && plan.extraChance > 0) {
            const extra = [];
            for (const h of hints) {
              if (Math.random() < plan.extraChance) {
                const role = NS.custom.rollHint(state.rules.customLevels);
                extra.push({ x: h.x + 70, y: h.y, role: role || h.role });
              }
            }
            for (const e of extra) hints.push(e);
          }
        }
        const sm = state.sessionMult || 1;
        C().activateSpawns(hints, {
          spawnMult: ((state.rules && state.rules.spawnMult) || 1) * (1 + (sm - 1) * 0.45),
          hpMult: ((state.rules && state.rules.hpMult) || 1) * sm,
          loop: 1 + (state.loop - 1) * 0.35,
          sessionMult: sm,
          customPressure: state.rules && state.rules.customRoof ? (state.rules.customPressure || 0) : undefined
        });
      }
    }
  }

  /* ================================================================== *
   * HUD
   * ================================================================== */
  function updateHud(force) {
    /* HUD v2 lives in js/hud.js (2D only). It reads the live game state,
       decides which contextual pieces apply and writes only changed DOM
       values. force = immediate refresh (run start, weapon switch, pickup). */
    if (NS.hud) NS.hud.update(!!force);
  }

  /* ================================================================== *
   * Render
   * ================================================================== */
  function render(ctx, quality) {
    const glowOn = quality !== "low" && quality !== "brokepc";
    const cam = {
      x: state.camera.x + (state.camera.shake > 0 && !NS.engine.settings.comfortFx ? (Math.random() - 0.5) * state.camera.shake : 0),
      y: state.camera.y + (state.camera.shake > 0 && !NS.engine.settings.comfortFx ? (Math.random() - 0.5) * state.camera.shake : 0)
    };

    W().render(ctx, cam, quality, NS.engine.perf.adaptiveScale);
    C().render(ctx, cam, quality, player);

    /* hero + hero-carried ragdoll live in world space, so draw them in a
       camera-translated context (the combat renderer uses screen offsets). */
    ctx.save();
    ctx.translate(-cam.x, -cam.y);

    /* enemy power-up drops: colored diamond with the item glyph letter */
    for (const d of state.drops) {
      if (!d.power) continue;
      const it = NS.shop && NS.shop.item ? NS.shop.item(d.power) : null;
      if (!it) continue;
      if (d.life - d.age < 4 && Math.floor(d.age * 8) % 2 === 0) continue;
      const by = d.y + Math.sin(d.age * 3 + d.bob) * 3;
      ctx.save();
      ctx.translate(d.x, by);
      ctx.globalAlpha = 0.24 + 0.08 * Math.sin(d.age * 6);
      ctx.fillStyle = it.color;
      ctx.beginPath(); ctx.arc(0, 0, 19, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 1;
      ctx.fillStyle = "#0b1218";
      ctx.strokeStyle = it.color;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(0, -11); ctx.lineTo(10, 0); ctx.lineTo(0, 11); ctx.lineTo(-10, 0); ctx.closePath();
      ctx.fill(); ctx.stroke();
      ctx.fillStyle = it.color;
      ctx.font = "700 7px monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(it.name.slice(0, 5), 0, 0.5);
      ctx.restore();
    }
    /* enemy gun drops: glowing weapon tag on the floor */
    for (const d of state.drops) {
      const w = C().WEAPONS[d.weapon];
      if (!w) continue;
      if (d.life - d.age < 4 && Math.floor(d.age * 8) % 2 === 0) continue;
      const by = d.y + Math.sin(d.age * 3 + d.bob) * 3;
      const tone = w.tone || "#ffd166";
      ctx.save();
      ctx.translate(d.x, by);
      ctx.globalAlpha = 0.22;
      ctx.fillStyle = tone;
      ctx.beginPath(); ctx.arc(0, 0, 17, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 1;
      ctx.fillStyle = "#0b1218";
      ctx.strokeStyle = tone;
      ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.rect(-12, -6, 24, 12); ctx.fill(); ctx.stroke();
      ctx.fillStyle = tone;
      ctx.font = "700 7px monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(w.name.slice(0, 5), 0, 0.5);
      ctx.restore();
    }

    /* shield ragdoll drawn with player */
    if (player.shieldEnemy && (player.shieldEnemy.ragdoll || player.shieldEnemy.corpse)) {
      const r = player.shieldEnemy.ragdoll || player.shieldEnemy.corpse;
      C().drawStickman(ctx, {
        points: {
          hip: r.points.hip, chest: r.points.chest, head: r.points.head,
          legLU: r.points.kneeL, legLL: r.points.footL,
          legRU: r.points.kneeR, legRL: r.points.footR,
          armLU: r.points.elbowL, armLL: r.points.handL,
          armRU: r.points.elbowR, armRL: r.points.handR
        },
        role: r.role, scale: r.scale, color: "#6a7c8c", facing: r.facing, aimAngle: r.aimAngle,
        glow: glowOn, alpha: 0.88, time: state.time
      });
    }

    /* the hero - same shared renderer and rig, cyan identity (gold with the
       vault secret gift GILDED RUNNER) */
    const heroCol = (NS.vault && NS.vault.heroColor) ? NS.vault.heroColor() : "#4df7ff";
    if (!state.dead || player.ragdoll) {
      if (player.ragdoll) {
        const r = player.ragdoll;
        C().drawStickman(ctx, {
          points: {
            hip: r.points.hip, chest: r.points.chest, head: r.points.head,
            legLU: r.points.kneeL, legLL: r.points.footL,
            legRU: r.points.kneeR, legRL: r.points.footR,
            armLU: r.points.elbowL, armLL: r.points.handL,
            armRU: r.points.elbowR, armRL: r.points.handR
          },
          role: "hero", scale: 1, color: heroCol !== "#4df7ff" ? heroCol : r.color, facing: r.facing, aimAngle: r.aimAngle,
          glow: glowOn, alpha: 1, time: state.time
        });
      } else {
        if (player.strikeKind && player.strikeDur > 0) drawStrikeTrail(ctx, heroCol);
        C().drawStickman(ctx, {
          pose: player.pose || {}, x: player.x + (player.strikeShift || 0) * (player.facing || 1), y: player.y + (player.bob || 0) - (player.strikeLift || 0), scale: 1 - (player.crouch || 0) * 0.14,
          facing: player.facing, color: heroCol, role: "hero", weapon: player.weapon,
          aimAngle: state.lastAimAngle, reloading: player.reloading > 0, time: state.time,
          glow: glowOn, hitFlash: player.hitFlash
        });
      }
    }
    /* collision diagnostics overlay (developer option) */
    if (NS.engine.settings.collisionDebug) drawCollisionDebug(ctx, cam);
    ctx.restore();

    /* reticle */
    drawReticle(ctx);

    /* color grading, dynamic lights, film grain */
    renderPostFx(ctx, cam, quality);

    /* dark modes: darkness sheet with the flashlight cone (BLACKOUT / VOID DECK) */
    drawDarkness(ctx);

    /* mode overlay (storm tint, mirror shimmer, torch vignette...) */
    if (state.modeId && NS.modes && NS.modes.overlayFor) {
      NS.modes.overlayFor(state.modeId, state.modeState, ctx, state.time);
    }

    /* overdrive heat edge */
    if (state.overdrive > 0) {
      const a = clamp(state.overdrive / 8, 0, 1) * 0.25;
      const g = ctx.createLinearGradient(0, 0, 0, VIEW_H);
      g.addColorStop(0, `rgba(255, 122, 48, ${a * 0.8})`);
      g.addColorStop(0.5, "rgba(255, 122, 48, 0)");
      g.addColorStop(1, `rgba(255, 122, 48, ${a * 0.8})`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    }

    /* low-hp vignette */
    if (player.hp < 34 && !state.dead) {
      const a = 0.25 + 0.1 * Math.sin(state.time * 6);
      const g = ctx.createRadialGradient(VIEW_W / 2, VIEW_H / 2, VIEW_H * 0.36, VIEW_W / 2, VIEW_H / 2, VIEW_H * 0.75);
      g.addColorStop(0, "rgba(255, 45, 85, 0)");
      g.addColorStop(1, `rgba(255, 45, 85, ${a})`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    }
  }

  /* Developer collision overlay: solid platforms, ceilings, props, actor boxes. */
  function drawCollisionDebug(ctx, cam) {
    const x0 = cam.x - 60, x1 = cam.x + VIEW_W / Math.max(0.35, NS.engine.perf.adaptiveScale || 1) + 60;
    ctx.save();
    ctx.lineWidth = 1;
    ctx.font = "9px 'Courier New', monospace";
    for (const p of W().platformsNear((x0 + x1) / 2, (x1 - x0) / 2 + 240)) {
      if (p.x1 < x0 || p.x0 > x1) continue;
      ctx.strokeStyle = p.broken || p.glassBroken ? "rgba(255, 60, 80, 0.65)" : "rgba(80, 255, 150, 0.55)";
      ctx.strokeRect(p.x0, p.y, p.x1 - p.x0, 16);
      if (p.crumble || p.glass) { ctx.fillStyle = "rgba(255, 200, 60, 0.12)"; ctx.fillRect(p.x0, p.y, p.x1 - p.x0, 16); }
      ctx.fillStyle = "rgba(80, 255, 150, 0.85)";
      ctx.fillText(`${p.kind || "plat"} ${Math.round(p.x0)}-${Math.round(p.x1)} @${Math.round(p.y)}`, p.x0 + 3, p.y - 3);
    }
    for (const sec of W().state.sections) {
      for (const c of sec.ceilings) {
        if (c.x1 < x0 || c.x0 > x1) continue;
        ctx.strokeStyle = "rgba(255, 150, 40, 0.7)";
        ctx.strokeRect(c.x0, c.y, c.x1 - c.x0, 18);
      }
    }
    for (const r of W().propRects()) {
      if (r.x + r.w < x0 || r.x > x1) continue;
      ctx.strokeStyle = "rgba(255, 230, 80, 0.7)";
      ctx.strokeRect(r.x, r.y, r.w, r.h);
    }
    ctx.strokeStyle = "rgba(77, 247, 255, 0.95)";
    ctx.strokeRect(player.x - 12, player.y - 50, 24, 50);
    ctx.fillStyle = "rgba(77, 247, 255, 0.95)";
    ctx.fillText(player.onGround ? "onGround" : "air", player.x + 15, player.y - 44);
    for (const e of C().enemies()) {
      if (e.dead || e.x < x0 || e.x > x1) continue;
      const s = e.scale || 1;
      ctx.strokeStyle = e.downed ? "rgba(255, 255, 255, 0.5)" : "rgba(255, 60, 90, 0.85)";
      ctx.strokeRect(e.x - 13 * s, e.y - 50 * s, 26 * s, 50 * s);
      if (e.boss || e.twin) { ctx.fillStyle = "rgba(255, 120, 60, 0.95)"; ctx.fillText(e.role || "boss", e.x - 12, e.y - 56 * s); }
    }
    for (const b of C().state.bullets) {
      if (b.x < x0 || b.x > x1) continue;
      ctx.fillStyle = b.friendly ? "rgba(120, 255, 160, 0.9)" : "rgba(255, 80, 200, 0.9)";
      ctx.fillRect(b.x - 2, b.y - 2, 4, 4);
    }
    const anomalies = NS.ops && NS.ops.state ? NS.ops.state.collisionAnomalies : [];
    if (anomalies && anomalies.length) {
      ctx.fillStyle = "rgba(255, 80, 80, 0.95)";
      ctx.fillText(`COLLISION ANOMALIES: ${anomalies.length} (see developer overlay)`, x0 + 16, cam.y + 24);
    }
    ctx.restore();
  }

  /* Post-processing: color grade, additive dynamic lights, film grain, bloom glow. */
  let grainPattern = null;
  let gradeCache = null;
  function getGrainPattern(ctx) {
    if (grainPattern) return grainPattern;
    try {
      const c = document.createElement("canvas");
      c.width = 96; c.height = 96;
      const g = c.getContext("2d");
      const img = g.createImageData(96, 96);
      let seed = 0x51f15eed;
      const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
      for (let i = 0; i < img.data.length; i += 4) {
        const v = Math.floor(rnd() * 255);
        img.data[i] = v; img.data[i + 1] = v; img.data[i + 2] = v;
        img.data[i + 3] = Math.floor(rnd() * 34);
      }
      g.putImageData(img, 0, 0);
      grainPattern = ctx.createPattern(c, "repeat");
    } catch (e) { grainPattern = null; }
    return grainPattern;
  }

  function renderPostFx(ctx, cam, quality) {
    const settings = NS.engine.settings;
    if (quality === "low" || quality === "brokepc") return; /* LOW and BROKE PC skip post-processing fill cost */
    ctx.save();
    if (settings.colorGrading) {
      /* Gradients are built once per canvas context and reused: no per-frame
         gradient allocation in the post-processing hot path. */
      if (!gradeCache || gradeCache.ctx !== ctx) {
        const g = ctx.createLinearGradient(0, 0, 0, VIEW_H);
        g.addColorStop(0, "rgba(14, 58, 86, 0.16)");
        g.addColorStop(0.45, "rgba(20, 30, 40, 0.0)");
        g.addColorStop(1, "rgba(255, 96, 40, 0.10)");
        const band = ctx.createLinearGradient(0, VIEW_H * 0.18, 0, VIEW_H * 0.5);
        band.addColorStop(0, "rgba(77, 247, 255, 0)");
        band.addColorStop(0.5, "rgba(77, 247, 255, 0.05)");
        band.addColorStop(1, "rgba(77, 247, 255, 0)");
        gradeCache = { ctx, g, band };
      }
      ctx.fillStyle = gradeCache.g;
      ctx.fillRect(0, 0, VIEW_W, VIEW_H);
      if (quality === "high" || quality === "ultra") {
        ctx.globalCompositeOperation = "overlay";
        ctx.fillStyle = gradeCache.band;
        ctx.fillRect(0, 0, VIEW_W, VIEW_H);
        ctx.globalCompositeOperation = "source-over";
      }
    }
    if (settings.dynamicLights) {
      ctx.globalCompositeOperation = "lighter";
      const light = (wx, wy, radius, rgb, alpha) => {
        const sx = wx - cam.x, sy = wy - cam.y;
        if (sx < -radius || sx > VIEW_W + radius || sy < -radius || sy > VIEW_H + radius) return;
        const g = ctx.createRadialGradient(sx, sy, 0, sx, sy, radius);
        g.addColorStop(0, `rgba(${rgb}, ${alpha})`);
        g.addColorStop(1, `rgba(${rgb}, 0)`);
        ctx.fillStyle = g;
        ctx.fillRect(sx - radius, sy - radius, radius * 2, radius * 2);
      };
      /* muzzle light */
      if (player.recoil > 0.04) {
        const w = C().WEAPONS[player.weapon] || { pellet: 1 };
        light(player.x + player.facing * 28, player.y - 42, 130 * player.recoil + 30, "255, 176, 92", 0.22 * player.recoil * (NS.engine.perf.adaptiveScale || 1));
      }
      /* combat FX lights: muzzle flashes, impacts, explosions */
      for (const f of C().state.fx) {
        const k = f.life / f.max;
        if (f.kind === "muzzle") light(f.x, f.y, 110 * (f.scale || 1), "120, 240, 255", 0.2 * k);
        else if (f.kind === "impact") light(f.x, f.y, 90 * (f.scale || 1), hexRgb(f.tone || "#ffb040"), 0.24 * k);
        else if (f.kind === "explosion" || f.kind === "blast") light(f.x, f.y, 260 * (f.scale || 1), "255, 130, 50", 0.42 * k);
      }
      /* world event lights: lightning and destructive props */
      if (W().state.flashTimer > 0) {
        ctx.fillStyle = `rgba(190, 225, 255, ${Math.min(0.35, W().state.flashTimer * 1.1)})`;
        ctx.fillRect(0, 0, VIEW_W, VIEW_H);
      }
      for (const l of (W().state.lightPulses || [])) {
        if (l.life > 0) light(l.x, l.y, l.r, l.tone || "255, 140, 60", Math.min(0.6, l.life / l.max * 0.6));
      }
      ctx.globalCompositeOperation = "source-over";
    }
    if (settings.filmGrain && !settings.reduceMotion) {
      const pat = getGrainPattern(ctx);
      if (pat) {
        const ox = Math.floor((state.time * 937) % 96), oy = Math.floor((state.time * 571) % 96);
        ctx.globalAlpha = quality === "ultra" ? 0.09 : 0.06;
        ctx.translate(-ox, -oy);
        ctx.fillStyle = pat;
        ctx.fillRect(0, 0, VIEW_W + 96, VIEW_H + 96);
        ctx.globalAlpha = 1;
      }
    }
    ctx.restore();
  }
  function hexRgb(hex) {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || "#ffb040"));
    if (!m) return "255, 176, 64";
    const n = parseInt(m[1], 16);
    return `${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}`;
  }

  /* Swing arc behind the striking fist: three additive strokes swept around
     the chest, fading in and out over the clip's trail window. Straight
     punches get a narrow arc, hooks and uppercuts a wide one. */
  function drawStrikeTrail(ctx, color) {
    const clip = STRIKE_CLIPS[player.strikeKind];
    if (!clip || !clip.trail) return;
    const tr = clip.trail;
    const t = player.strikeT;
    if (t < tr.from || t > tr.to) return;
    const facing = player.facing || 1;
    const origin = {
      x: player.x + (player.strikeShift || 0) * facing,
      y: player.y + (player.bob || 0) - (player.strikeLift || 0)
    };
    const P = NS.animation.rigPoints(player.pose || {}, origin, 1, null, facing);
    const chest = P.chest;
    const fist = clip.arm === "L" ? P.armLL : P.armRL;
    const R = Math.hypot(fist.x - chest.x, fist.y - chest.y);
    if (R < 6) return;
    const a0 = Math.atan2(fist.y - chest.y, fist.x - chest.x);
    const k = clamp((t - tr.from) / Math.max(1e-3, tr.to - tr.from), 0, 1);
    const fade = Math.sin(k * Math.PI);
    const sweep = (tr.sweep || 30) * Math.PI / 180 * facing;
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.lineCap = "round";
    ctx.strokeStyle = color;
    for (let i = 0; i < 3; i += 1) {
      const rr = R * (0.74 + i * 0.14);
      ctx.beginPath();
      ctx.arc(chest.x, chest.y, rr, a0 - sweep, a0, facing < 0);
      ctx.globalAlpha = 0.34 * fade * (1 - i * 0.22);
      ctx.lineWidth = (4.2 - i * 1.0) * (0.6 + fade * 0.4);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawReticle(ctx) {
    if (state.dead) return;
    const size = { small: 5, medium: 8, large: 12 }[NS.engine.settings.reticleSize] || 8;
    const sx = player.aimX - state.camera.x;
    const sy = player.aimY - state.camera.y;
    ctx.strokeStyle = "rgba(77, 247, 255, 0.85)";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(sx - size - 4, sy); ctx.lineTo(sx - 3, sy);
    ctx.moveTo(sx + 3, sy); ctx.lineTo(sx + size + 4, sy);
    ctx.moveTo(sx, sy - size - 4); ctx.lineTo(sx, sy - 3);
    ctx.moveTo(sx, sy + 3); ctx.lineTo(sx, sy + size + 4);
    ctx.stroke();
    ctx.fillStyle = "rgba(77, 247, 255, 0.9)";
    ctx.fillRect(sx - 1, sy - 1, 2, 2);
  }

  /* ================================================================== *
   * Public API
   * ================================================================== */
  NS.game = {
    version: "1.0.0",
    state,
    player: () => player,
    startRun, stopRun, restartRun, nextLoop,
    update, render, updateHud,
    runStats,
    storedCheckpoint, clearStoredCheckpoint,
    damagePlayer: hurt,
    bonus: pb, magCap, resCap,
    pause() { state.paused = true; },
    resume() { state.paused = false; },
    isPaused: () => state.paused,
    hurtPlayerForTest: hurt
  };
})();
