/* ==========================================================================
   FAULTLINE: REMADE 1.0.0 - ai.js
   AI autopilot ("AI Controls the Game"). It reads the live 2D game state
   every frame and drives the engine's virtual input layer: platform
   pathfinding across gaps and step-ups, gap/double-jump/dash timing, low
   tunnel slides, weapon choice, reloads, line-of-sight target selection,
   target leading, pickup routing, assisted combat, push finishers, stuck
   detection and recovery, and difficulty-aware reaction limits. It never
   generates random key presses and never touches the game when disabled.
   Exposed as window.FAULTLINE.ai.
   ========================================================================== */
"use strict";

(function () {
  const NS = (window.FAULTLINE = window.FAULTLINE || {});
  const E = () => NS.engine;
  const G = () => NS.game;
  const W = () => NS.world;
  const C = () => NS.combat;

  /* Faster reaction budgets across the board: the autopilot reads the live
     frame, predicts bullet paths, and on HARD reacts in about two frames. */
  const SKILLS = {
    easy:   { react: 0.32, jitter: 13, fireHold: 0.8, lead: 0.06, switchEvery: 2.0, collect: 0.8, dodgeEta: 0.34 },
    normal: { react: 0.12, jitter: 5, fireHold: 0.95, lead: 0.12, switchEvery: 1.3, collect: 1, dodgeEta: 0.3 },
    hard:   { react: 0.035, jitter: 1.2, fireHold: 1, lead: 0.2, switchEvery: 0.8, collect: 1, dodgeEta: 0.28 }
  };

  const state = {
    enabled: false,
    difficulty: "normal",
    objective: "ADVANCE",
    plan: "Starting",
    reason: "boot",
    decisions: 0,
    deaths: 0,
    goalSwitches: 0,
    lastGoal: "",
    lastGoalAt: 0,
    aimX: 0, aimY: 0,
    target: null,
    targetId: null,
    targetSeenAt: 0,
    reactTimer: 0,
    decisionTimer: 0,
    switchTimer: 0,
    pendingWeapon: null,
    cycleTimer: 0,
    jumpTimer: 0,
    dashTimer: 0,
    slideTimer: 0,
    assistTimer: 0,
    pushTimer: 0,
    stuckTimer: 0,
    stuckFlag: false,
    recoverPhase: 0,
    recoverTimer: 0,
    lastX: 0,
    progressAt: 0,
    bestX: 0,
    retreatUntil: 0,
    history: [],
    actionsLog: [],
    actionRepeat: 0,
    lastAction: "",
    shotsThisRun: 0,
    killsAtRunStart: 0,
    lastEnemyCount: 0,
    fireLatch: 0,
    rerouteAt: 0,
    pickupTarget: null,
    jumpsThisRun: 0,
    dashesThisRun: 0
  };

  function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }
  function skill() { return SKILLS[state.difficulty] || SKILLS.normal; }

  function logDecision(plan, reason) {
    if (plan !== state.plan) {
      state.decisions += 1;
      state.plan = plan;
      state.history.unshift({ t: G() && G().state ? Number((G().state.time || 0).toFixed(1)) : 0, plan, reason });
      if (state.history.length > 8) state.history.length = 8;
    }
    state.reason = reason;
  }
  function setObjective(obj) {
    if (obj === state.objective) return;
    state.objective = obj;
    if (obj !== state.lastGoal) {
      state.lastGoal = obj;
      state.lastGoalAt = performance.now();
      state.goalSwitches += 1;
    }
  }

  /* ================================================================== *
   * Enable / disable + visible indicator
   * ================================================================== */
  function updateBadge() {
    const badge = document.getElementById("aiBadge");
    if (!badge) return;
    badge.classList.toggle("hidden", !state.enabled);
    if (state.enabled) {
      const txt = `AI ACTIVE · ${state.objective} · ${state.plan} · F4 = MANUAL`;
      if (badge.textContent !== txt) badge.textContent = txt;
    } else if (badge.textContent) {
      badge.textContent = "";
    }
  }

  function setEnabled(on, options) {
    const opts = options || {};
    const next = !!on;
    state.enabled = next;
    const input = E().input;
    if (input.ai) {
      input.ai.active = next;
      input.ai.takesAxis = next;
      input.ai.axis = 0;
      input.ai.down = {};
      input.ai.just = {};
      if (!next) { input.ai.aimX = 0; input.ai.aimY = 0; }
    }
    if (next && !state.lastX) {
      state.lastX = G() && G().player ? G().player().x : 0;
      state.progressAt = performance.now();
      state.bestX = state.lastX;
      state.decisions += 1;
    }
    updateBadge();
    if (!opts.silent && NS.diagnostics) {
      NS.diagnostics.announce(next
        ? `AI MODE ON for this session (${state.difficulty.toUpperCase()} skill) - F4 or the AI MODE button returns control to you`
        : "AI MODE OFF - human control");
      if (NS.ops) NS.ops.recordEvent("ai", { text: next ? "AI mode enabled (session)" : "AI mode disabled - human control" });
    }
  }

  function toggle() {
    /* Session-only switch: never writes a setting, so a reload starts human. */
    const next = !state.enabled;
    setEnabled(next);
    if (NS.shell && NS.shell.syncAiButton) NS.shell.syncAiButton();
    return next;
  }

  function resetForRun() {
    state.target = null; state.targetId = null; state.reactTimer = 0;
    state.decisionTimer = 0; state.pendingWeapon = null; state.cycleTimer = 0;
    state.jumpTimer = 0; state.dashTimer = 0; state.slideTimer = 0; state.assistTimer = 0; state.pushTimer = 0;
    state.stuckTimer = 0; state.stuckFlag = false; state.recoverPhase = 0; state.recoverTimer = 0;
    state.lastX = 0; state.bestX = 0; state.progressAt = performance.now();
    state.objective = "ADVANCE"; state.lastGoal = "ADVANCE"; state.plan = "Scouting the roof ahead";
    state.shotsThisRun = 0; state.killsAtRunStart = 0;
    state.jumpsThisRun = 0; state.dashesThisRun = 0;
    state.history = [];
    state.difficulty = E().settings.aiDifficulty || "normal";
  }

  /* ================================================================== *
   * World queries
   * ================================================================== */
  /* Ground the runner can stand on near yRef (ignore high decks above). */
  function supportAt(x, yRef, tolUp, tolDown) {
    const up = tolUp === undefined ? 26 : tolUp;
    const down = tolDown === undefined ? 150 : tolDown;
    let best = null, bd = 1e9;
    for (const p of W().platformsNear(x, 60)) {
      if (p.broken || p.glassBroken || p.crumbleStarted) continue;
      if (x < p.x0 - 2 || x > p.x1 + 2) continue;
      const dy = p.y - yRef;
      if (dy < -up || dy > down) continue;
      const score = Math.abs(dy);
      if (score < bd) { bd = score; best = p; }
    }
    return best;
  }

  function currentSupport() {
    const p = G().player();
    return supportAt(p.x, p.y, 30, 60);
  }

  /* Next platform ahead (roofs / underpasses / decks) that continues +x. */
  function nextPlatformAhead(fromX, yRef) {
    let best = null, bestGap = 1e9;
    for (const p of W().platformsNear(fromX + 300, 760)) {
      if (p.kind === "deck") continue;
      if (p.broken || p.glassBroken) continue;
      if (p.x1 <= fromX + 14) continue;
      if (p.x0 <= fromX + 14) continue; /* already over this platform */
      const gap = p.x0 - fromX;
      if (gap < 0 || gap > 560) continue;
      const dy = p.y - yRef;
      if (dy < -150 || dy > 230) continue;
      if (gap < bestGap) { bestGap = gap; best = p; }
    }
    return best;
  }

  function shotClear(tx, ty) {
    const p = G().player();
    const x0 = p.x + Math.sign(tx - p.x) * 22, y0 = p.y - 42;
    const steps = Math.max(6, Math.ceil(Math.hypot(tx - x0, ty - y0) / 14));
    for (let i = 1; i < steps; i += 1) {
      const t = i / steps, x = x0 + (tx - x0) * t, y = y0 + (ty - y0) * t;
      for (const plat of W().platformsNear(x, 90)) {
        if (x < plat.x0 || x > plat.x1) continue;
        if (plat.broken || plat.glassBroken) continue;
        if (plat.kind === "deck") continue; /* thin girder slab: shots pass underneath */
        if (y > plat.y) return false;
      }
    }
    return true;
  }

  function pickTarget() {
    const p = G().player();
    let best = null, bd = 1e18;
    for (const e of C().enemies()) {
      if (e.dead || e.downed) continue;
      const d = Math.hypot(e.x - p.x, (e.y - 30) - (p.y - 36));
      if (d > 780) continue;
      const ey = e.y - 26 * (e.scale || 1);
      if (!shotClear(e.x, ey) && d > 120) continue;
      /* Threat model: snipers and bosses first, then enemies that are nearly
         dead or already staggered (so a takedown or a fast kill snowballs),
         then anything actively charging the player. */
      let score = d;
      if (e.role === "sniper") score -= 150;
      if (e.boss) score -= 80;
      if (e.shield > 0) score += 45;
      const hpFrac = e.maxHp ? e.hp / e.maxHp : 1;
      if (hpFrac < 0.4) score -= 90;
      if ((e.staggered || 0) > 0 || e.state === "recover") score -= 110;
      if (e.dive || e.role === "rusher") score -= 60;
      if (e.state === "search") score -= 30;
      const closing = (e.vx || 0) * Math.sign(p.x - e.x);
      if (closing > 40) score -= 40;
      if (score < bd) { bd = score; best = e; }
    }
    return best;
  }

  /* Enemies have no id field, so the AI tracks the live enemy object itself. */
  function enemyById(ref) {
    if (!ref || ref.dead) return null;
    return C().enemies().indexOf(ref) >= 0 ? ref : null;
  }

  function nearestPickup() {
    const p = G().player();
    const list = (W().activePickups ? W().activePickups() : W().state.pickups) || [];
    let best = null, bd = 1e9;
    for (const pk of list) {
      if (pk.taken) continue;
      const dx = pk.x - p.x;
      if (dx < -30 || dx > 360) continue;
      const dy = pk.y - (p.y - 34);
      if (Math.abs(dy) > 150) continue;
      let want = 0.4;
      if (pk.kind === "heart") want = p.hp < 85 ? 1.4 : 0.1;
      else if (pk.kind === "shield") want = (p.armor || 0) < 3 ? 1.3 : 0.1;
      else if (pk.kind === "weapon" || pk.kind === "powerCube") want = 1.1;
      else if (pk.kind === "secret") want = 0.9;
      else if (pk.kind === "ammo" || pk.kind === "coin") want = 0.5;
      const score = Math.abs(dx) * 0.6 - want * 220 + Math.abs(dy) * 0.5;
      if (score < bd) { bd = score; best = pk; }
    }
    return best;
  }

  function weaponUsable(id) {
    const a = G().player().ammo[id];
    if (!a) return false;
    return a.mag > 0 || a.reserve === Infinity || a.reserve > 0;
  }

  function chooseWeapon(target, enemyCount, nearCount) {
    const p = G().player();
    const order = C().WEAPON_ORDER;
    const dist = target ? Math.hypot(target.x - p.x, target.y - 30 - (p.y - 36)) : 9999;
    let prefer = [];
    if (nearCount >= 2) prefer = ["flak", "shotgun", "launcher", "ar"];
    else if (dist < 150) prefer = ["shotgun", "flak", "smg", "ar", "pistol"];
    else if (dist < 380) prefer = ["ar", "burst", "smg", "seeker", "dmr"];
    else if (dist < 700) prefer = ["dmr", "rail", "seeker", "ar", "pistol"];
    else prefer = ["ar", "smg", "pistol"];
    /* Prefer guns with a usable magazine; fall back to anything with ammo. */
    for (const id of prefer) {
      const a = p.ammo[id];
      if (!a) continue;
      if (a.mag >= Math.min(4, C().WEAPONS[id].mag) && weaponUsable(id)) {
        if (p.weapon === id) return null;
        return id;
      }
    }
    for (const id of prefer) if (weaponUsable(id)) return p.weapon === id ? null : id;
    for (const id of order) if (weaponUsable(id)) return p.weapon === id ? null : id;
    return null;
  }

  function nextInOrder(from) {
    const order = C().WEAPON_ORDER;
    const idx = order.indexOf(from);
    for (let i = 1; i <= order.length; i += 1) {
      const id = order[(idx + i) % order.length];
      if (weaponUsable(id)) return id;
    }
    return from;
  }

  /* ================================================================== *
   * Main step - called every frame before handleActions()
   * ================================================================== */
  function step(dt) {
    if (!state.enabled) return;
    const input = E().input;
    const vi = input.ai;
    if (!vi) return;
    vi.takesAxis = true; /* AI owns the movement axis while active */
    const g = G();
    const p = g.player();
    const gs = g.state;
    if (!gs.running || gs.paused || gs.dead || p.ragdoll) {
      vi.active = true; vi.axis = 0; vi.down = {}; vi.just = {}; vi.fire = false;
      return;
    }
    state.difficulty = E().settings.aiDifficulty || state.difficulty || "normal";
    const sk = skill();
    vi.active = true;
    vi.axis = 0;
    vi.down = {};
    vi.just = {};
    vi.fire = false;

    state.jumpTimer -= dt; state.dashTimer -= dt; state.slideTimer -= dt;
    state.assistTimer -= dt; state.pushTimer -= dt; state.cycleTimer -= dt;
    state.reactTimer -= dt; state.decisionTimer -= dt; state.switchTimer -= dt;

    if (!state.progressAt) state.progressAt = performance.now();
    if (p.x === 0 && state.lastX === 0) { state.lastX = p.x; state.bestX = Math.max(state.bestX, p.x); }
    if (p.x > state.bestX + 30) {
      state.bestX = p.x;
      state.progressAt = performance.now();
      state.stuckTimer = 0;
      state.stuckFlag = false;
      if (state.recoverPhase) { state.recoverPhase = 0; state.recoverTimer = 0; }
    }

    const enemies = C().enemies().filter((e) => !e.dead && !e.downed);
    const plat = currentSupport();
    const onGround = p.onGround;

    /* ---------- threat / target ---------- */
    if (!state.targetId || !enemyById(state.targetId)) {
      const fresh = pickTarget();
      if (fresh && !state.target) {
        state.target = fresh; state.targetId = fresh; state.targetSeenAt = gs.time; state.reactTimer = sk.react;
      }
    }
    let target = enemyById(state.targetId);
    if (target && (Math.hypot(target.x - p.x, target.y - p.y) > 820 || !shotClear(target.x, target.y - 26 * (target.scale || 1)))) {
      const fresh = pickTarget();
      if (fresh && fresh !== target) { target = fresh; state.targetId = fresh; state.targetSeenAt = gs.time; state.reactTimer = sk.react * 0.6; }
    }
    if (!target) {
      target = pickTarget();
      if (target) { state.targetId = target; state.targetSeenAt = gs.time; state.reactTimer = sk.react; }
      else { state.targetId = null; }
    }
    state.target = target;
    let nearCount = 0, closest = 9999, anyFar = 0;
    for (const e of enemies) {
      const d = Math.hypot(e.x - p.x, e.y - p.y);
      if (d < 190) nearCount += 1;
      if (d < closest) closest = d;
      if (d > 380) anyFar += 1;
    }

    /* ---------- incoming danger: closest-approach prediction ---------- */
    let danger = null, dangerEta = 9, dangerSide = 1;
    for (const b of C().state.bullets) {
      if (b.friendly) continue;
      const sp = Math.hypot(b.vx, b.vy) || 1;
      const px = p.x, py = p.y - 34;
      const along = ((px - b.x) * b.vx + (py - b.y) * b.vy) / sp;
      if (along < 0 || along > 620) continue;
      const eta = along / sp;
      const cx = b.x + b.vx * eta, cy = b.y + b.vy * eta;
      const miss = Math.hypot(cx - px, cy - py);
      if (miss < 54 + (b.r || 4) && eta < dangerEta) {
        danger = b; dangerEta = eta;
        dangerSide = Math.abs(cx - px) > 4 ? (cx > px ? -1 : 1) : ((b.vx * (p.facing || 1) > 0) ? -(p.facing || 1) : (p.facing || 1));
      }
    }

    /* ---------- objective selection (short + long term) ---------- */
    const pickup = nearestPickup();
    const hpFrac = p.hp / p.maxHp;
    const lowHp = hpFrac < 0.34;
    let objective = "ADVANCE";
    if (danger && sk.react < 0.4) objective = "EVADE";
    else if (target && lowHp && closest < 220) objective = "RETREAT";
    else if (target && (closest < 560 || (target.boss && target.x - p.x < 760))) objective = "FIGHT";
    else if (pickup && Math.random() < sk.collect) objective = "COLLECT";
    if (gs.phase === "boss" || (state.target && target.boss)) objective = lowHp ? "RETREAT" : "FIGHT";
    if (state.recoverPhase) objective = "RECOVER";

    /* Stuck detection: no forward progress while advancing -> recover. */
    const stalled = onGround && Math.abs(p.vx) < 45 && (objective === "ADVANCE" || objective === "FIGHT");
    if (stalled) state.stuckTimer += dt; else state.stuckTimer = Math.max(0, state.stuckTimer - dt * 2);
    if (state.stuckTimer > 0.75 && !state.recoverPhase && !danger) {
      state.recoverPhase = 1; state.recoverTimer = 1.15;
      state.stuckFlag = true;
      state.stuckTimer = 0;
      logDecision("Recovering from a block", "no forward progress");
    }
    if (state.recoverPhase) {
      objective = "RECOVER";
      state.recoverTimer -= dt;
      if (state.recoverTimer <= 0) {
        if (state.recoverPhase === 1) { state.recoverPhase = 2; state.recoverTimer = 0.5; logDecision("Backing up to clear the edge", "retry the jump with a run-up"); }
        else if (state.recoverPhase === 2) { state.recoverPhase = 3; state.recoverTimer = 1.0; logDecision("Trying a different weapon and dash route", "repeat jump with dash"); }
        else { state.recoverPhase = 0; state.recoverTimer = 0; state.progressAt = performance.now(); }
      }
    }
    setObjective(objective);
    if (objective !== "RECOVER") {
      const now = performance.now();
      if (objective !== state.lastPlanObjective || now - (state.lastPlanAt || 0) > 2500) {
        state.lastPlanObjective = objective;
        state.lastPlanAt = now;
      }
    }

    /* ---------- aim ---------- */
    let aimX = p.x + 220, aimY = p.y - 40;
    if (target) {
      const tx = target.x, ty = target.y - 26 * (target.scale || 1);
      const dist = Math.hypot(tx - p.x, ty - (p.y - 42));
      const lead = clamp(dist / 1500, 0, 0.35) * sk.lead;
      const jx = (Math.random() - 0.5) * sk.jitter;
      const jy = (Math.random() - 0.5) * sk.jitter * 0.6;
      aimX = tx + (target.vx || 0) * lead + jx;
      aimY = ty + (target.vy || 0) * lead * 0.5 + jy;
    } else if (pickup && objective === "COLLECT") {
      aimX = pickup.x; aimY = pickup.y;
    } else if (state.recoverPhase === 2) {
      aimX = p.x - 120; aimY = p.y - 40; /* face back while backing up */
    }
    state.aimX = aimX; state.aimY = aimY;
    vi.aimX = aimX; vi.aimY = aimY;

    /* ---------- navigation: pathfinding across platforms ---------- */
    let axis = 0;
    const forwardBlocked = !supportAt(p.x + 36, p.y, 24, 150);
    const edgeAhead = plat ? (p.x + 44 > plat.x1 - 4) : true;
    const ahead = nextPlatformAhead(p.x, p.y);
    const gapDistance = ahead ? Math.max(0, ahead.x0 - p.x) : 0;
    const rise = ahead ? p.y - ahead.y : 0; /* positive when next roof is higher */
    const farSupport = supportAt(p.x + 96, p.y, 24, 180);
    const tunnelAhead = !!W().ceilingAt(p.x + 54, p.y - 46) || !!W().ceilingAt(p.x + 96, p.y - 46);

    function advanceMove() {
      axis = 1;
      if ((forwardBlocked || edgeAhead) && onGround) {
        if (state.jumpTimer <= 0 && W().ceilingAt(p.x + 20, p.y - 46) == null) {
          vi.just.jump = true; vi.down.jump = false;
          state.jumpTimer = 0.16; state.jumpsThisRun += 1;
          logDecision(gapDistance > 150 ? "Dash-jump over a wide gap" : rise > 20 ? "Jump up to the higher roof" : "Jump the rooftop gap", `gap ${Math.round(gapDistance)}px rise ${Math.round(rise)}px`);
          if (gapDistance > 130 && p.dashCooldown <= 0 && state.dashTimer <= 0 && p.facing > 0) {
            vi.just.dash = true; state.dashTimer = 0.4; state.dashesThisRun += 1;
          }
        }
      }
    }

    if (objective === "RETREAT") {
      /* fall back while keeping fire on the threat; never back into a pit */
      const backSupport = supportAt(p.x - 70, p.y, 26, 60);
      axis = lowHp && target && target.x > p.x ? -1 : 1;
      if (!backSupport && onGround) { axis = 1; advanceMove(); }
      if (onGround && state.jumpTimer <= 0 && forwardBlocked) { vi.just.jump = true; state.jumpTimer = 0.22; }
    } else if (objective === "EVADE") {
      /* incoming fire: step to the side the shot will miss, hop or dash if the
         predicted impact is too close to sidestep on foot */
      const sideSafe = supportAt(p.x + dangerSide * 74, p.y, 26, 110);
      if (dangerEta < 0.2 && onGround && state.jumpTimer <= 0) { vi.just.jump = true; state.jumpTimer = 0.18; state.jumpsThisRun += 1; }
      if (dangerEta < 0.26 && p.dashCooldown <= 0 && state.dashTimer <= 0 && (p.facing || 1) === Math.sign(dangerSide)) {
        vi.just.dash = true; state.dashTimer = 0.4; state.dashesThisRun += 1;
      }
      logDecision("Sidestepping predicted bullet path", `impact in ${Math.round(dangerEta * 1000)}ms`);
      if (sideSafe && onGround) axis = dangerSide;
      else axis = forwardBlocked && onGround ? 0 : (p.facing > 0 ? 1 : 0);
    } else if (objective === "COLLECT" && pickup) {
      if (pickup.x > p.x + 14) { advanceMove(); }
      else if (pickup.x < p.x - 14) { axis = -1; const bs = supportAt(p.x - 40, p.y, 24, 100); if (onGround && !bs && state.jumpTimer <= 0) { vi.just.jump = true; state.jumpTimer = 0.25; } }
      else { axis = 0; }
      if (pickup.y < p.y - 60 && onGround && Math.abs(pickup.x - p.x) < 90 && state.jumpTimer <= 0) {
        vi.just.jump = true; state.jumpTimer = 0.24; state.jumpsThisRun += 1;
      }
      if (target && closest < 540) {
        logDecision("Fighting while grabbing a nearby pickup", "pickup on route");
      }
    } else if (objective === "RECOVER") {
      if (state.recoverPhase === 1) {
        axis = 1;
        if (onGround && state.jumpTimer <= 0) { vi.just.jump = true; state.jumpTimer = 0.22; state.jumpsThisRun += 1; }
        if (p.dashCooldown <= 0 && state.dashTimer <= 0 && p.facing > 0) { vi.just.dash = true; state.dashTimer = 0.5; state.dashesThisRun += 1; }
      } else if (state.recoverPhase === 2) {
        axis = supportAt(p.x - 50, p.y, 26, 60) ? -1 : 0;
        if (onGround && state.jumpTimer <= 0) { vi.just.jump = true; state.jumpTimer = 0.25; }
      } else {
        axis = 1;
        if (onGround && state.jumpTimer <= 0) { vi.just.jump = true; state.jumpTimer = 0.2; state.jumpsThisRun += 1; }
        if (p.dashCooldown <= 0 && state.dashTimer <= 0) { vi.just.dash = true; state.dashTimer = 0.5; state.dashesThisRun += 1; }
        logDecision("Committing to a dash-jump", "recovery attempt 3");
      }
    } else if (objective === "FIGHT" && target) {
      const dist = target.x - p.x;
      const tdist = Math.abs(dist);
      /* keep a useful range: hold at the current roof edge unless a pickup or gap needs crossing */
      if (tdist < 120 && p.weapon !== "shotgun" && p.weapon !== "flak") axis = -1;
      else if (tdist > 150) advanceMove();
      else axis = 0;
      /* if target is behind, step back to open the shot if safe, otherwise advance */
      if (dist < -40) { if (supportAt(p.x - 60, p.y, 24, 60)) axis = -1; }
      /* don't walk backwards off the current platform */
      if (axis < 0 && onGround && !supportAt(p.x - 34, p.y, 24, 60)) axis = 0;
      if (axis === 0 && onGround && target && target.x > p.x + 300) axis = 1;
    } else {
      advanceMove();
    }

    /* If airborne over a gap and falling, use the double jump; then air-turn/dash as needed. */
    const airSupport = supportAt(p.x + (axis >= 0 ? 26 : -26), p.y, 30, 200);
    const belowSupport = supportAt(p.x, p.y, 30, 300);
    if (!onGround) {
      if (p.vy > 60 && !airSupport && !belowSupport && p.jumpsLeft > 0 && state.jumpTimer <= 0) {
        vi.just.jump = true; state.jumpTimer = 0.2; state.jumpsThisRun += 1;
        logDecision("Double jump to clear the gap", "falling with no roof below");
      }
      /* steer back toward the next roof while airborne */
      if (ahead && p.x < ahead.x0 && p.vy > -40) axis = 1;
      /* emergency horizontal dash in the air when over a pit and dash is ready */
      if (!belowSupport && !airSupport && p.vy > 240 && p.dashCooldown <= 0 && p.facing > 0 && state.dashTimer <= 0) {
        vi.just.dash = true; state.dashTimer = 0.6; state.dashesThisRun += 1;
      }
    }
    /* Keep orientation toward travel when not shooting backwards */
    if (axis !== 0 && !target && Math.abs(aimX - p.x) < 24) aimX = p.x + axis * 200;

    /* Low tunnel: slide under while sprinting (style + speed). */
    if (tunnelAhead && onGround && Math.abs(p.vx) > 180 && state.slideTimer <= 0) {
      vi.just.slide = true; vi.down.slide = false; state.slideTimer = 0.85;
      logDecision("Sliding under the low tunnel", "ceiling detected");
    }
    /* Wide-gap dash from solid ground when running fast. */
    if (onGround && edgeAhead && gapDistance > 150 && p.dashCooldown <= 0 && p.facing > 0 && state.dashTimer <= 0 && state.jumpTimer <= 0.12) {
      vi.just.dash = true; state.dashTimer = 0.45; state.dashesThisRun += 1;
    }

    /* ---------- combat decisions ---------- */
    const canFire = !!target && state.reactTimer <= 0 && shotClear(aimX, aimY) && closest < 760;
    if (target && canFire) {
      vi.fire = true;
      vi.down.fire = true;
      /* Tap-friendly: send a just edge every ~0.25s so semi-auto weapons/hold logic both register */
      state.fireLatch -= dt;
      if (state.fireLatch <= 0) { vi.just.fire = true; state.fireLatch = 0.18; }
    } else {
      state.fireLatch = 0;
    }

    /* Reload when empty or when no threat is close and the mag is low. */
    const wdef = C().WEAPONS[p.weapon];
    const ammo = p.ammo[p.weapon];
    if (ammo && wdef) {
      const lowMag = ammo.mag <= Math.max(1, Math.floor(wdef.mag * 0.25));
      if (p.reloading <= 0 && ammo.mag < wdef.mag && ammo.reserve > 0 && (ammo.mag === 0 || (!target && lowMag) || (closest > 260 && lowMag))) {
        vi.just.reload = true;
      }
    }

    /* Weapon choice - switch via the real cycle input, no back doors. */
    if (state.target && state.switchTimer <= 0) {
      const want = chooseWeapon(state.target, enemies.length, nearCount);
      if (want && want !== p.weapon) {
        state.pendingWeapon = want;
        state.switchTimer = sk.switchEvery;
      }
    }
    if (!state.pendingWeapon && state.switchTimer <= 0 && !target && state.cycleTimer <= 0) {
      /* out of combat: top up to a mid-range rifle if current is nearly dry */
      if (ammo && ammo.mag + (ammo.reserve === Infinity ? 999 : ammo.reserve) <= 0) state.pendingWeapon = "pistol";
    }
    if (state.pendingWeapon && state.cycleTimer <= 0) {
      if (p.weapon === state.pendingWeapon || !weaponUsable(state.pendingWeapon)) { state.pendingWeapon = null; }
      else {
        vi.just.cycle = true;
        state.cycleTimer = 0.16;
        logDecision(`Switching to ${String(state.pendingWeapon).toUpperCase()}`, target ? `${Math.round(Math.abs(target.x - p.x))}px target` : "ammo management");
      }
    }

    /* Assisted combat burst when it is ready and the fight is real. */
    if (target && gs.assistCooldown <= 0 && state.assistTimer <= 0 && (closest > 240 || lowHp || (target.boss && closest < 420))) {
      vi.just.assist = true; state.assistTimer = 2;
      logDecision("Triggering assisted combat", "cooldown ready");
    }
    /* Push finisher when an enemy is in reach. */
    let closeEnemy = null, closeDist = 62;
    for (const e of C().enemies()) {
      if (e.dead || e.alive === false) continue;
      const d = Math.hypot(e.x - p.x, (e.y - 20) - (p.y - 26));
      if (d < closeDist) { closeDist = d; closeEnemy = e; }
    }
    if (closeEnemy && state.pushTimer <= 0 && closeEnemy.x > p.x - 20) {
      /* Staggered or nearly dead enemies get the push/takedown immediately. */
      vi.just.push = true; state.pushTimer = 0.55;
      logDecision(closeEnemy.staggered > 0 ? "Push finisher on a staggered enemy" : "Push finisher in reach", "enemy within 62px");
    }
    /* Staggered target in range: push now instead of waiting for the timer. */
    if (target && state.pushTimer <= 0 && closest < 120 && (target.staggered || 0) > 0 && target.x > p.x - 30) {
      vi.just.push = true; state.pushTimer = 0.5;
    }
    /* Grab a downed shield if one is right there and nothing is held. */
    if (!p.shieldEnemy && state.pushTimer <= 0 && state.decisionTimer <= 0) {
      const downed = C().enemies().find((e) => e.downed && !e.dead && Math.abs(e.x - p.x) < 70);
      if (downed && closest < 520) { vi.just.grab = true; state.decisionTimer = 1.2; logDecision("Grabbing a ragdoll shield", "downed enemy within reach"); }
    }

    /* Never repeat the exact same directional hold forever: brief pauses / variation. */
    const action = `${objective}:${axis}:${vi.fire ? "F" : "-"}`;
    if (action === state.lastAction) state.actionRepeat += 1; else { state.actionRepeat = 1; state.lastAction = action; }
    if (state.actionRepeat > 140 && onGround && state.decisionTimer <= 0) {
      state.decisionTimer = 0.8;
      state.actionRepeat = 0;
      if (state.goalSwitches % 2 === 0) { axis = 0; vi.fire = false; vi.down.fire = false; }
      else { vi.just.jump = true; state.jumpTimer = 0.25; }
    }

    /* ---------- publish virtual input ---------- */
    vi.axis = clamp(axis, -1, 1);
    vi.down.fire = !!(vi.fire || vi.down.fire);
    if (vi.just.jump) vi.down.jump = false;
    if (vi.just.slide) vi.down.slide = false;
    if (axis < 0 && !vi.just.jump) {
      /* backing up: keep aim visuals sensible only if no target */
    }
    state.lastX = p.x;
    state.decisionTimer -= 0;
    updateBadge();
  }

  function info() {
    const p = G() && G().player ? G().player() : null;
    return {
      enabled: state.enabled, objective: state.objective, plan: state.plan, reason: state.reason,
      difficulty: state.difficulty, decisions: state.decisions, deaths: state.deaths,
      goalSwitches: state.goalSwitches, stuck: state.stuckFlag,
      target: state.target ? (state.target.role || "enemy") : null,
      bestX: Math.round(state.bestX || 0), jumps: state.jumpsThisRun, dashes: state.dashesThisRun,
      recoverPhase: state.recoverPhase, history: state.history.slice(),
      x: p ? Math.round(p.x) : 0
    };
  }

  NS.ai = {
    version: "1.0.0",
    step,
    setEnabled,
    toggle,
    resetForRun,
    info,
    state,
    isEnabled: () => state.enabled,
    skills: SKILLS,
    /** test/automation hook: enable without touching settings, for QA sessions */
    forceEnable(on) { setEnabled(on, { silent: true }); }
  };
})();
