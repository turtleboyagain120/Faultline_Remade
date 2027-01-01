/* ==========================================================================
   FAULTLINE: REMADE 1.0.0 - world.js
   The endless seeded city: a deterministic stream of rooftop sections
   (40+ archetype variants: gap runs, stairs, slide-under tunnels, broken
   decks, split routes, basements, antenna fields, drone alleys, sniper
   perches, secret drops), parallax skyline layers, neon props, pickups,
   hazard lanes, checkpoints and weather (rain / lightning / wind).
   Same seed -> identical city, which is what run recovery replays.
   Exposed as window.FAULTLINE.world.
   ========================================================================== */
"use strict";

(function () {
  const NS = (window.FAULTLINE = window.FAULTLINE || {});
  const clamp = NS.engine.clamp;
  const lerp = NS.engine.lerp;
  const mulberry32 = NS.engine.mulberry32;

  const BASE_Y = 400;            /* rooftop line around this y */
  const VIEW_W = 960;
  const VIEW_H = 540;
  const LOOKAHEAD = 1500;        /* stream this far ahead of the player */
  const BEHIND = 700;            /* despawn this far behind */
  const CHECKPOINT_EVERY = 2400; /* world units between checkpoints */

  /* Archetype table. Each returns a section fragment; weights shift with
     difficulty. width/gap/y ranges follow the original Faultline feel:
     slide-under ~70-130 gaps, dash-straight up to ~250. */
  const ARCHETYPES = [
    { id: "flat-run", w: [520, 900], gap: [60, 130], dy: [-40, 30],
      features: ["wideFloor"], weight: 14 },
    { id: "gap-hop", w: [300, 520], gap: [110, 190], dy: [-70, 50],
      features: ["gap"], weight: 12 },
    { id: "stair-up", w: [180, 260], gap: [40, 90], dy: [-45, -25],
      features: ["stepUp"], weight: 8, chain: 3 },
    { id: "stair-down", w: [180, 260], gap: [40, 90], dy: [25, 45],
      features: ["stepDown"], weight: 8, chain: 3 },
    { id: "slide-under", w: [420, 760], gap: [70, 130], dy: [-10, 60],
      features: ["lowTunnel", "ceiling", "slideGap"], weight: 9 },
    { id: "dash-straight", w: [600, 900], gap: [150, 250], dy: [-20, 40],
      features: ["longFloor", "airGate"], weight: 7 },
    { id: "broken-roofs", w: [120, 190], gap: [70, 120], dy: [-50, 40],
      features: ["crumble", "smallPad"], weight: 9, chain: 4 },
    { id: "split-deck", w: [480, 700], gap: [90, 140], dy: [-30, 30],
      features: ["upperDeck", "lowerRoute"], weight: 7 },
    { id: "antenna-field", w: [420, 640], gap: [80, 150], dy: [-40, 20],
      features: ["antennas", "stagger"], weight: 6 },
    { id: "drone-alley", w: [520, 780], gap: [100, 160], dy: [0, 50],
      features: ["openSpan", "droneLane"], weight: 7 },
    { id: "sniper-perch", w: [260, 360], gap: [120, 170], dy: [-90, -50],
      features: ["highDeck", "perch"], weight: 5 },
    { id: "roof-service", w: [380, 560], gap: [60, 110], dy: [-20, 20],
      features: ["vents", "props"], weight: 8 },
    { id: "overpass-bite", w: [520, 760], gap: [84, 168], dy: [-36, 60],
      features: ["upperDeck", "lowTunnel", "slideGap"], weight: 6 },
    { id: "basement", w: [560, 820], gap: [70, 140], dy: [90, 150],
      features: ["underpass", "cave"], weight: 5 },
    { id: "secret-drop", w: [320, 480], gap: [110, 160], dy: [-30, 30],
      features: ["pit", "secret"], weight: 4 },
    { id: "water-towers", w: [420, 620], gap: [90, 150], dy: [-30, 30],
      features: ["towers", "props"], weight: 6 },
    { id: "billboard-bridge", w: [300, 460], gap: [130, 200], dy: [-40, 40],
      features: ["signBridge", "airGate"], weight: 5 },
    { id: "compressor", w: [360, 540], gap: [76, 158], dy: [-44, 60],
      features: ["slideGap", "wallPost", "ledgeLow"], weight: 6 },
    { id: "neon-underbite", w: [480, 700], gap: [70, 138], dy: [-10, 100],
      features: ["lowTunnel", "stepDown"], weight: 6 },
    { id: "crash-deck", w: [240, 340], gap: [100, 170], dy: [30, 70],
      features: ["dropLanding"], weight: 5 }
  ];

  const state = {
    seed: 1,
    rng: null,
    runDistance: 0,
    sections: [],
    cursorX: 0,
    difficulty: 0,
    nextCheckpointX: CHECKPOINT_EVERY,
    checkpoints: [],
    weather: { rain: false, lightning: false, wind: 0, fog: 0 },
    time: 0,
    lightningTimer: 0,
    flashTimer: 0,
    boltSeed: 1,
    skyline: null,
    pickups: [],
    drops: [],
    nextDropId: 1,
    takenPickups: new Set(),
    props: [],
    sectionsGenerated: 0,
    /* Remastered expansion: dynamic weather events, destructible props, FX */
    envEvent: null,
    envTimer: 0,
    eventCount: 0,
    lightPulses: [],
    debris: [],
    pendingExplosions: [],
    eventsAllowed: true,
    textures: { asphalt: null, metal: null },
    _camX: 0,
    _camY: 0
  };

  /* ================================================================== *
   * Third-party CC0 textures (Poly Haven: Asphalt 02, Metal Plate)
   * Loaded once and used as low-alpha, world-anchored material overlays.
   * ================================================================== */
  let texturesStarted = false;
  function loadTextures() {
    if (texturesStarted) return;
    texturesStarted = true;
    if (typeof window.Image === "undefined") return;
    const load = (key, src) => {
      try {
        const img = new window.Image();
        img.onload = () => { state.textures[key] = img; };
        img.onerror = () => { state.textures[key] = null; };
        img.src = src;
      } catch (e) { state.textures[key] = null; }
    };
    load("asphalt", "assets/textures/tex_asphalt_02.jpg");
    load("metal", "assets/textures/tex_metal_plate.jpg");
  }
  let patternCache = null;
  function texturePattern(ctx, name, scale) {
    const img = state.textures[name];
    if (!img) return null;
    if (!patternCache || patternCache.ctx !== ctx) patternCache = { ctx, patterns: {} };
    let pat = patternCache.patterns[name];
    if (!pat) {
      try {
        pat = ctx.createPattern(img, "repeat");
        if (pat && pat.setTransform && typeof window.DOMMatrix !== "undefined") {
          const s = scale || 0.5;
          pat.setTransform(new window.DOMMatrix([s, 0, 0, s, 0, 0]));
        }
      } catch (e) { pat = null; }
      patternCache.patterns[name] = pat;
    }
    return pat;
  }
  /* Tiled material overlay anchored to world coordinates so it does not
     swim while the camera scrolls. Caller clips the area when needed. */
  function textureOverlay(ctx, name, x, y, w, h, alpha, mode, scale) {
    if (NS.engine.settings && (NS.engine.settings.quality === "low" || NS.engine.settings.quality === "brokepc") && alpha > 0.25) return;
    const pat = texturePattern(ctx, name, scale);
    if (!pat || w <= 0 || h <= 0) return;
    const ox = -state._camX, oy = -state._camY;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.globalCompositeOperation = mode || "source-over";
    ctx.translate(ox, oy);
    ctx.fillStyle = pat;
    ctx.fillRect(x - ox, y - oy, w, h);
    ctx.restore();
  }

  /* ================================================================== *
   * Section generation
   * ================================================================== */
  function pickArchetype(rng, difficulty) {
    /* later loops bias toward technical archetypes */
    const tech = new Set(["slide-under", "dash-straight", "broken-roofs", "split-deck",
      "compressor", "overpass-bite", "basement", "neon-underbite"]);
    let total = 0;
    const entries = ARCHETYPES.map((a) => {
      let w = a.weight;
      if (tech.has(a.id)) w *= 1 + difficulty * 0.22;
      total += w;
      return { a, w };
    });
    let roll = rng() * total;
    for (const entry of entries) {
      roll -= entry.w;
      if (roll <= 0) return entry.a;
    }
    return ARCHETYPES[0];
  }

  function addPlatform(sec, x0, x1, y, kind) {
    sec.platforms.push({ x0, x1, y, kind: kind || "roof" });
    return sec.platforms[sec.platforms.length - 1];
  }

  function generateSection(x, rng, difficulty) {
    const arch = pickArchetype(rng, difficulty);
    const chain = arch.chain || 1;
    const sec = {
      archetype: arch.id,
      x,
      width: 0,
      platforms: [],
      ceilings: [],
      props: [],
      spawnHints: [],
      pickups: [],
      hazards: [],
      features: arch.features
    };

    for (let c = 0; c < chain; c += 1) {
      const w = lerp(arch.w[0], arch.w[1], rng());
      const gap = lerp(arch.gap[0], arch.gap[1], rng()) * (c === chain - 1 ? 1 : 0.55);
      const dy = lerp(arch.dy[0], arch.dy[1], rng());
      const y = clamp(BASE_Y - dy, 190, 470);
      const px0 = x + sec.width + (c === 0 ? 0 : gap * 0.5);
      const px1 = px0 + w;

      addPlatform(sec, px0, px1, y, "roof");
      sec.width += w + gap;

      /* feature dressing */
      if (sec.features.includes("lowTunnel") || sec.features.includes("slideGap")) {
        const cx0 = px0 + w * 0.3, cx1 = px0 + w * 0.85;
        sec.ceilings.push({ x0: cx0, x1: cx1, y: y - 44, kind: "tunnel" });
        sec.props.push({ kind: "tunnelMouth", x: cx0, y: y - 44, x2: cx1, y2: y });
      }
      if (sec.features.includes("upperDeck")) {
        addPlatform(sec, px0 + w * 0.25, px0 + w * 0.75, y - 110, "deck");
      }
      if (sec.features.includes("lowerRoute") || sec.features.includes("underpass") || sec.features.includes("cave")) {
        addPlatform(sec, px0, px1, y + 120, "underpass");
        sec.ceilings.push({ x0: px0 + 20, x1: px1 - 20, y: y + 40, kind: "street" });
      }
      if (sec.features.includes("perch")) {
        sec.spawnHints.push({ x: px1 - 60, y: y - 20, role: "sniper" });
      }
      if (sec.features.includes("droneLane")) {
        sec.spawnHints.push({ x: px0 + w * 0.5, y: y - 150, role: "drone" });
      }
      if (sec.features.includes("antennas")) {
        const count = 2 + Math.floor(rng() * 3);
        for (let i = 0; i < count; i += 1) {
          sec.props.push({ kind: "antenna", x: px0 + (i + 0.5) * (w / count), y, h: 60 + rng() * 60 });
        }
      }
      if (sec.features.includes("vents")) {
        const count = 1 + Math.floor(rng() * 3);
        for (let i = 0; i < count; i += 1) {
          sec.props.push({ kind: "vent", x: px0 + rng() * w * 0.8, y, w: 34 + rng() * 30, h: 26 + rng() * 16 });
        }
      }
      if (sec.features.includes("towers")) {
        sec.props.push({ kind: "waterTower", x: px0 + w * (0.2 + rng() * 0.5), y, s: 0.8 + rng() * 0.5 });
      }
      if (sec.features.includes("props") || rng() < 0.35) {
        sec.props.push({ kind: rng() < 0.5 ? "pipe" : "crate", x: px0 + rng() * w * 0.9, y, s: 0.8 + rng() * 0.4 });
      }
      if (sec.features.includes("signBridge")) {
        sec.props.push({ kind: "sign", x: px0 + w * 0.5, y, w: 150 + rng() * 80, hue: Math.floor(rng() * 360) });
      }
      if (sec.features.includes("secret")) {
        sec.pickups.push({ kind: "secret", x: px0 + w * 0.5, y: y + 92 });
      }
      if (sec.features.includes("crumble")) {
        sec.platforms[sec.platforms.length - 1].crumble = rng() < 0.4;
      }

      /* regular spawn hints + pickups */
      const soldiers = Math.min(3, Math.floor(1 + rng() * 2 + difficulty * 0.5));
      for (let i = 0; i < soldiers; i += 1) {
        /* the full enemy roster: ten typed enemies plus the classic red troops.
           Juggers are rare; the rest share the pool evenly. */
        const rolePool = ["rusher", "suppressor", "guard", "pyro", "cryo", "toxin", "arc", "bulwark", "medic", "jet", "bomber", "marksman"];
        let role = rolePool[Math.floor(rng() * rolePool.length)];
        if (rng() < 0.09) role = "juggernaut";
        sec.spawnHints.push({ x: px0 + 40 + rng() * (w - 80), y: y - 20, role });
      }
      if (rng() < 0.5) {
        sec.pickups.push({ kind: rng() < 0.6 ? "ammo" : (rng() < 0.5 ? "heart" : "coin"), x: px0 + w * (0.2 + rng() * 0.6), y: y - 26 });
      }
      if (rng() < 0.14) {
        sec.pickups.push({ kind: "powerCube", x: px0 + w * (0.3 + rng() * 0.4), y: y - 30 });
      }
      /* v2 integration: original Faultline's armor shards and weapon caches */
      if (rng() < 0.17) {
        sec.pickups.push({ kind: "shield", x: px0 + w * (0.25 + rng() * 0.5), y: y - 28 });
      }
      if (rng() < 0.13) {
        sec.pickups.push({ kind: "weapon", x: px0 + w * (0.3 + rng() * 0.4), y: y - 28 });
      }
    }

    /* section end: ledge lip */
    const last = sec.platforms[sec.platforms.length - 1];
    if (last) last.edgeRight = true;
    if (sec.platforms[0]) sec.platforms[0].edgeLeft = true;
    sec.width += 10;
    return sec;
  }

  /* ================================================================== *
   * Run control
   * ================================================================== */
  function beginRun(seed, options) {
    state.seed = seed >>> 0;
    state.rng = mulberry32(state.seed);
    state.sections = [];
    state.cursorX = -260;   /* player starts on a safe intro slab */
    state.difficulty = 0;
    state.nextCheckpointX = CHECKPOINT_EVERY;
    state.checkpoints = [];
    state.pickups = [];
    state.drops = [];
    state.nextDropId = 1;
    state.takenPickups = new Set();
    state.props = [];
    state.sectionsGenerated = 0;
    state.time = 0;
    state.envEvent = null;
    state.eventCount = 0;
    state.lightPulses = [];
    state.debris = [];
    state.pendingExplosions = [];
    const dynamic = !(NS.engine.settings && NS.engine.settings.dynamicEvents === false) && !(options && (options.disableEvents || options.rain || options.weather));
    state.eventsAllowed = dynamic;
    state.envTimer = dynamic ? (experimentsOn() ? 3 + Math.random() * 3 : 9 + Math.random() * 7) : 0;
    state.weather = {
      rain: !!(options && options.rain),
      lightning: false,
      wind: (options && options.wind) || 0,
      fog: 0
    };
    if (options && options.weather) Object.assign(state.weather, options.weather);
    loadTextures();
    syncAmbience();

    /* intro slab + first flat section so the run opens on solid ground.
       The slab reaches far to the left so the camera never reveals an
       unfinished edge if the player backtracks. */
    const intro = {
      archetype: "launch-slab", x: -1400, width: 2160,
      platforms: [{ x0: -1400, x1: 760, y: BASE_Y, kind: "roof" }],
      ceilings: [], props: [],
      /* opening encounter on the launch slab so the run starts with a fight */
      spawnHints: [
        { x: 520, y: BASE_Y - 26, role: "rusher" },
        { x: 660, y: BASE_Y - 26, role: "suppressor" }
      ],
      pickups: [], hazards: [], features: []
    };
    state.sections.push(intro);
    state.cursorX = intro.x + intro.width;
    ensure(0);
  }

  function ensure(playerX, options) {
    const keepBehind = !!(options && options.keepBehind);
    const targetX = playerX + LOOKAHEAD;
    let guard = 0;
    while (state.cursorX < targetX && guard < 24) {
      guard += 1;
      const sec = generateSection(state.cursorX, state.rng, state.difficulty);
      /* Remastered: deterministic destructible props (outside the seeded
         stream so the original layout stays identical). */
      const drng = mulberry32(((Math.round(sec.x) * 2654435761) ^ Math.round(state.seed * 40503)) >>> 0);
      const gasPlatform = sec.platforms[0];
      if (gasPlatform && sec.archetype !== "launch-slab" && drng() < 0.72) {
        const span = Math.max(80, gasPlatform.x1 - gasPlatform.x0);
        sec.props.push({
          kind: "barrel", x: gasPlatform.x0 + 50 + drng() * (span - 100), y: gasPlatform.y,
          s: 0.9 + drng() * 0.28, hp: 24, maxHp: 24, dead: false
        });
      }
      /* Experimental "Unstable Rooftops": one extra barrel on every section. */
      if (gasPlatform && sec.archetype !== "launch-slab" && expEnabled("expDestruction")) {
        const span = Math.max(80, gasPlatform.x1 - gasPlatform.x0);
        drng(); drng(); drng();
        sec.props.push({
          kind: "barrel", x: gasPlatform.x0 + 84 + drng() * (span - 168), y: gasPlatform.y,
          s: 0.95 + drng() * 0.3, hp: 20, maxHp: 20, dead: false
        });
      }
      for (const pr of sec.props) {
        if (pr.kind === "vent" && pr.hp === undefined) { pr.hp = 60; pr.maxHp = 60; pr.dead = false; }
        if (pr.kind === "crate" && pr.hp === undefined) { pr.hp = 18; pr.maxHp = 18; pr.dead = false; }
      }
      state.sections.push(sec);
      state.cursorX += sec.width;
      state.sectionsGenerated += 1;
      for (const p of sec.pickups) {
        state.pickups.push(Object.assign({ id: `p${state.pickups.length}`, section: sec.archetype, taken: false }, p));
      }
      for (const pr of sec.props) state.props.push(pr);

      /* checkpoints ride on solid platforms */
      if (state.cursorX >= state.nextCheckpointX) {
        const plat = sec.platforms[0];
        if (plat) {
          state.checkpoints.push({ x: plat.x0 + 40, y: plat.y, index: state.checkpoints.length + 1, hit: false });
        }
        state.nextCheckpointX += CHECKPOINT_EVERY;
      }
    }
    /* despawn behind (skipped for speedrun pre-generation, which keeps the
       whole fixed route in memory so collectibles and sections are stable) */
    if (keepBehind) return;
    while (state.sections.length && state.sections[0].x + state.sections[0].width < playerX - BEHIND) {
      const gone = state.sections.shift();
      state.props = state.props.filter((p) => p.x > playerX - BEHIND || p.x < gone.x - 400);
      state.pickups = state.pickups.filter((p) => p.x > playerX - BEHIND - 60);
    }
    state.drops = state.drops.filter((p) => p.x > playerX - BEHIND - 60);
  }

  function setDifficulty(d) {
    state.difficulty = Math.max(0, d);
  }

  /* ================================================================== *
   * Queries
   * ================================================================== */
  function platformsNear(x, range) {
    const lo = x - (range || 400), hi = x + (range || 400);
    const out = [];
    for (const sec of state.sections) {
      if (sec.x > hi || sec.x + sec.width < lo) continue;
      for (const p of sec.platforms) {
        if (p.x1 > lo && p.x0 < hi) out.push(p);
      }
    }
    return out;
  }

  /* Decks are thin ledges (about 14 px thick). Roofs, street slabs and glass
     roofs are solid from their top surface down to the bottom of the world. */
  const DECK_H = 16;
  const WALL_BOTTOM = 2000; /* building walls run down past the play area */

  function solidFromTop(p) { return p.kind !== "deck" && p.kind !== "glassDeck"; }

  function groundAt(x, y) {
    /* Highest platform at x.
       - Without y: legacy "topmost platform" lookup (any kind).
       - With y: height-aware. A roof / street / glass roof is solid when the
         point is at or below its top (y >= p.y); a deck is solid only inside
         its 16 px slab (p.y <= y <= p.y + DECK_H), so the space under a deck
         stays open for players, bullets, drops, blood and ragdolls.
       Returns null when the point is in open air or over a pit. */
    let best = null;
    for (const sec of state.sections) {
      if (x < sec.x - 8 || x > sec.x + sec.width + 8) continue;
      for (const p of sec.platforms) {
        if (p.broken || p.glassBroken) continue;
        if (x < p.x0 - 1 || x > p.x1 + 1) continue;
        if (y !== undefined) {
          if (solidFromTop(p)) {
            if (y < p.y) continue;
            /* an underpass street tunnel carves an open passage under the
               building mass: below its street ceiling the roof above no
               longer blocks rounds, blood or ragdolls */
            if (y > p.y + 20) {
              let tunnel = null;
              for (const c of sec.ceilings) {
                if (c.kind === "street" && x >= c.x0 && x <= c.x1 && c.y >= p.y && c.y < p.y + 90) { tunnel = c; break; }
              }
              if (tunnel && y > tunnel.y) continue;
            }
          } else if (y < p.y || y > p.y + DECK_H) continue;
        }
        if (!best || p.y < best.y) best = p;
      }
    }
    return best;
  }

  function supportAt(x, feetY, tolUp) {
    /* The surface a body at (x, feetY) stands on or is about to land on: the
       highest platform whose top is at or below the feet (with tolUp px of
       overlap allowed). A deck counts only when it sits right under the feet
       (within 34 px), never one that is far below or far overhead. */
    const tol = tolUp === undefined ? 2 : tolUp;
    const f = Number.isFinite(feetY) ? feetY : -1e9;
    let best = null;
    for (const sec of state.sections) {
      if (x < sec.x - 8 || x > sec.x + sec.width + 8) continue;
      for (const p of sec.platforms) {
        if (p.broken || p.glassBroken) continue;
        if (x < p.x0 - 1 || x > p.x1 + 1) continue;
        if (p.y < f - tol) continue;              /* above the feet (or the body) */
        if (!solidFromTop(p) && p.y > f + 34) continue; /* thin deck far below */
        if (!best || p.y < best.y) best = p;
      }
    }
    return best;
  }

  function landingAt(x, prevY, curY) {
    /* Swept landing test for a body that moved from prevY down to curY this
       frame: the highest platform whose top lies inside [prevY - 2, curY +
       0.75]. A roof is caught even at terminal velocity; a deck overhead is
       never selected because its top is above prevY. */
    if (!Number.isFinite(prevY) || !Number.isFinite(curY)) return null;
    const lo = prevY - 2, hi = curY + 0.75;
    let best = null;
    for (const sec of state.sections) {
      if (x < sec.x - 8 || x > sec.x + sec.width + 8) continue;
      for (const p of sec.platforms) {
        if (p.broken || p.glassBroken) continue;
        if (x < p.x0 - 1 || x > p.x1 + 1) continue;
        if (p.y < lo || p.y > hi) continue;
        if (!best || p.y < best.y) best = p;
      }
    }
    return best;
  }

  /* Solid wall faces for horizontal collision. Every building mass (a roof,
     street or underpass platform) blocks from its top surface down, decks and
     glass decks block only their 16 px slab, and an underpass street tunnel
     carves its opening out of the roof mass: the two side piers stay solid
     and the lintel above the opening blocks a body that is not inside the
     tunnel. These are the same solidity rules groundAt() uses for shots,
     blood and ragdolls. */
  function wallsNear(lo, hi) {
    const out = [];
    for (const sec of state.sections) {
      if (sec.x > hi || sec.x + sec.width < lo) continue;
      for (const p of sec.platforms) {
        if (p.broken || p.glassBroken) continue;
        if (p.x1 < lo || p.x0 > hi) continue;
        if (!solidFromTop(p)) {
          out.push({ x0: p.x0, x1: p.x1, y0: p.y, y1: p.y + DECK_H, kind: "deck" });
          continue;
        }
        let tunnel = null;
        for (const c of sec.ceilings) {
          if (c.kind === "street" && c.y >= p.y && c.y < p.y + 90 && c.x0 >= p.x0 - 1 && c.x1 <= p.x1 + 1) { tunnel = c; break; }
        }
        if (tunnel) {
          if (tunnel.x0 > p.x0) out.push({ x0: p.x0, x1: tunnel.x0, y0: p.y, y1: WALL_BOTTOM, kind: "pier" });
          if (tunnel.x1 < p.x1) out.push({ x0: tunnel.x1, x1: p.x1, y0: p.y, y1: WALL_BOTTOM, kind: "pier" });
          out.push({ x0: tunnel.x0, x1: tunnel.x1, y0: p.y, y1: tunnel.y, kind: "lintel" });
        } else {
          out.push({ x0: p.x0, x1: p.x1, y0: p.y, y1: WALL_BOTTOM, kind: "wall" });
        }
      }
    }
    return out;
  }

  /* Horizontal wall collision for a walking or flying body. x is the current
     centre, nx the wanted centre, feetY the feet height, halfW the body half
     width and bodyH the body height. Returns { x, hit }: hit = -1 is a wall on
     the left, 1 a wall on the right, 0 no wall. A wall blocks only when its
     top is above the feet and its bottom is below the head, so a body on its
     own roof, in the air above a roof, or under a deck is never caught. A
     body that already overlaps a wall (spawn overlap, ragdoll get-up) is moved
     out to the nearest free side. */
  function wallMove(x, nx, feetY, halfW, bodyH) {
    if (!Number.isFinite(nx) || !Number.isFinite(x)) return { x, hit: 0 };
    const top = feetY - bodyH;
    const pad = halfW + 3;
    const rects = wallsNear(Math.min(x, nx) - pad, Math.max(x, nx) + pad);
    const spansY = (r) => r.y0 < feetY - 3 && r.y1 > top + 2;
    const spansX = (r, cx) => cx + halfW > r.x0 && cx - halfW < r.x1;
    let outX = nx;
    let hit = 0;
    for (const r of rects) {
      if (!spansY(r)) continue;
      if (nx > x) {
        /* moving right: a wall whose left face is at or right of the body
           centre stops the body at that face, even if it already grazed it */
        if (x <= r.x0 + 1.5 && outX + halfW > r.x0) { outX = Math.min(outX, r.x0 - halfW); if (hit === 0) hit = 1; }
      } else if (nx < x) {
        if (x >= r.x1 - 1.5 && outX - halfW < r.x1) { outX = Math.max(outX, r.x1 + halfW); if (hit === 0) hit = -1; }
      }
    }
    /* Recovery: a body whose centre was already inside a wall at the start of
       the step (spawn overlap, ragdoll get-up, fell into a slot) moves out to
       the nearest free side. The nearest side is tried first; if it is blocked
       (for example by the lintel beside a tunnel pier), the other side is
       tried. A body that starts outside every wall and is stopped by the loop
       above is never moved here. */
    for (let pass = 0; pass < 2; pass += 1) {
      let pushed = false;
      for (const r of rects) {
        if (!spansY(r) || x < r.x0 || x > r.x1) continue;
        const leftX = r.x0 - halfW, rightX = r.x1 + halfW;
        const sides = Math.abs(outX - leftX) <= Math.abs(rightX - outX) ? [leftX, rightX] : [rightX, leftX];
        for (const cand of sides) {
          let free = true;
          for (const o of rects) {
            if (o === r) continue;
            if (spansY(o) && spansX(o, cand)) { free = false; break; }
          }
          if (free) { hit = cand < outX ? -1 : 1; outX = cand; pushed = true; break; }
        }
        if (pushed) break;
      }
      if (!pushed) break;
    }
    return { x: outX, hit };
  }

  function ceilingAt(x, y) {
    for (const sec of state.sections) {
      for (const c of sec.ceilings) {
        if (x >= c.x0 && x <= c.x1 && y <= c.y + 24 && y >= c.y - 60) return c;
      }
    }
    return null;
  }

  function propRects() {
    /* solid-ish props the player can bump / vault */
    const out = [];
    for (const pr of state.props) {
      if (pr.kind === "vent") out.push({ x: pr.x, y: pr.y - pr.h, w: pr.w, h: pr.h, prop: pr });
      if (pr.kind === "crate") out.push({ x: pr.x, y: pr.y - 22 * pr.s, w: 22 * pr.s, h: 22 * pr.s, prop: pr });
      if (pr.kind === "waterTower") out.push({ x: pr.x - 26 * pr.s, y: pr.y - 78 * pr.s, w: 52 * pr.s, h: 78 * pr.s, prop: pr });
    }
    return out;
  }

  function takePickup(pickup) {
    pickup.taken = true;
    state.takenPickups.add(pickup.id);
    if (pickup.drop) state.drops = state.drops.filter((p) => p !== pickup);
  }

  /* Kill drops (armor shards / weapon caches) are live pickups that arc out,
     land on the nearest roof and fade after a while. */
  function spawnDrop(kind, x, y) {
    const id = `d${state.nextDropId}`;
    state.nextDropId += 1;
    const drop = {
      id, kind, x, y,
      vx: (Math.random() - 0.5) * 120, vy: -230,
      taken: false, drop: true, grounded: false, life: 18
    };
    state.drops.push(drop);
    while (state.drops.length > 40) state.drops.shift();
    return drop;
  }

  function activePickups() {
    const out = state.pickups.filter((p) => !p.taken);
    for (const d of state.drops) if (!d.taken) out.push(d);
    return out;
  }

  function checkpoints() {
    return state.checkpoints;
  }

  /* ================================================================== *
   * Weather + dynamic environmental events
   * ================================================================== */
  const ENV_EVENTS = [
    { id: "clear", label: "CLEAR SKIES", weight: 2, rain: false, lightning: false, fog: 0.04, wind: 0.1, ambience: "city" },
    { id: "rain", label: "DRIFTING RAIN", weight: 3, rain: true, lightning: false, fog: 0.1, wind: 0.22, ambience: "rain" },
    { id: "fog", label: "DENSE FOG BANK", weight: 2, rain: false, lightning: false, fog: 0.55, wind: 0.08, ambience: "fog" },
    { id: "wind", label: "HIGH WIND", weight: 2, rain: false, lightning: false, fog: 0.14, wind: 0.85, ambience: "wind" },
    { id: "ionStorm", label: "ION STORM", weight: 2, rain: true, lightning: true, fog: 0.26, wind: 0.65, ambience: "storm", hot: true }
  ];

  function expEnabled(id) {
    try {
      const ex = NS.engine.storageGet("experiments", {});
      return !!(ex && ex[id]);
    } catch (e) { return false; }
  }
  function experimentsOn() { return expEnabled("expHyperWeather"); }

  function setWeather(w) {
    Object.assign(state.weather, w);
    syncAmbience();
  }

  function syncAmbience() {
    if (!NS.audio || !NS.audio.setAmbience || !NS.audio.info) return;
    let info = null;
    try { info = NS.audio.info(); } catch (e) { return; }
    if (!info || !info.unlocked) return; /* never create an AudioContext before a user gesture */
    const wx = state.weather;
    let kind = "city", level = 0.35;
    if (wx.lightning) { kind = "storm"; level = 1; }
    else if (wx.rain) { kind = "rain"; level = 0.9; }
    else if (wx.fog > 0.3) { kind = "fog"; level = 0.75; }
    else if (wx.wind > 0.4) { kind = "wind"; level = 0.9; }
    NS.audio.setAmbience(kind, level);
  }

  function lightningStrike() {
    state.flashTimer = 0.28;
    state.lightningTimer = 0;
    state.boltSeed = (Math.random() * 1e9) >>> 0;
    if (NS.audio) {
      if (NS.audio.sfxAt) NS.audio.sfxAt("thunder", state._camX + VIEW_W * 0.7, state._camX + VIEW_W * 0.34, { minInterval: 400 });
      else NS.audio.sfx("thunder", { minInterval: 400 });
    }
  }

  function startEnvEvent(id, forcedDuration) {
    if (!state.eventsAllowed && !id) return null;
    const hyper = experimentsOn();
    let pool = ENV_EVENTS.filter((e) => !state.envEvent || e.id !== state.envEvent.id);
    if (hyper) {
      pool = pool.concat(ENV_EVENTS.filter((e) => e.id === "ionStorm"));
    }
    let pick = id ? ENV_EVENTS.find((e) => e.id === id) : null;
    if (!pick) {
      let total = 0;
      for (const e of pool) total += e.weight;
      let roll = Math.random() * total;
      for (const e of pool) { roll -= e.weight; if (roll <= 0) { pick = e; break; } }
      pick = pick || pool[0];
    }
    const duration = forcedDuration || (hyper ? 6 + Math.random() * 4 : 15 + Math.random() * 10);
    state.envEvent = Object.assign({}, pick, { started: state.time, until: state.time + duration, duration });
    state.envTimer = duration;
    state.eventCount += 1;
    setWeather({ rain: !!pick.rain, lightning: !!pick.lightning, wind: pick.wind, fog: pick.fog });
    if (NS.diagnostics) NS.diagnostics.announce(`ENVIRONMENT: ${pick.label}${hyper ? " (HYPER WEATHER)" : ""}`);
    if (NS.ops) NS.ops.recordEvent("weather", { text: pick.label + (hyper ? " [hyper]" : "") });
    return state.envEvent;
  }

  function eventStatus() {
    if (state.envEvent) {
      const remain = Math.max(0, Math.ceil(state.envEvent.until - state.time));
      return { text: `WEATHER: ${state.envEvent.label} · ${remain}s`, hot: !!state.envEvent.hot, id: state.envEvent.id };
    }
    const wx = state.weather;
    if (wx.lightning) return { text: "WEATHER: STORM", hot: true, id: "ionStorm" };
    if (wx.rain) return { text: "WEATHER: RAIN", hot: false, id: "rain" };
    if (wx.fog > 0.3) return { text: "WEATHER: FOG", hot: false, id: "fog" };
    if (wx.wind > 0.4) return { text: "WEATHER: HIGH WIND", hot: false, id: "wind" };
    return { text: "", hot: false, id: "clear" };
  }

  /* ================================================================== *
   * Destructible / interactive props (Remastered feature 05 + 16)
   * ================================================================== */
  function addLightPulse(x, y, r, tone, life) {
    state.lightPulses.push({ x, y, r, tone, toneStr: tone, life: life || 0.4, max: life || 0.4 });
  }

  function addDebris(x, y, count, tone, power, kind) {
    for (let i = 0; i < count; i += 1) {
      const a = Math.random() * Math.PI * 2;
      const sp = (kind === "steam" ? 24 : 70) + Math.random() * (kind === "steam" ? 50 : power || 190);
      state.debris.push({
        x, y, vx: Math.cos(a) * sp + (kind === "steam" ? 20 : 0),
        vy: kind === "steam" ? -Math.abs(Math.sin(a) * sp) - 20 : Math.sin(a) * sp - 70,
        life: kind === "steam" ? 0.9 + Math.random() * 0.7 : 0.5 + Math.random() * 0.6,
        max: 1.2, size: kind === "steam" ? 3 + Math.random() * 4 : 1.4 + Math.random() * 2.6,
        tone: tone || "#ffb04a", kind: kind || "spark", spin: Math.random() * 8
      });
    }
    if (state.debris.length > 260) state.debris.splice(0, state.debris.length - 260);
  }

  function explodeBarrel(pr) {
    if (!pr || pr.dead) return;
    pr.dead = true;
    state.props = state.props.filter((p) => p !== pr);
    const ex = pr.x, ey = pr.y - 14;
    addLightPulse(ex, ey, 260, "255, 140, 60", 0.5);
    addDebris(ex, ey, 26, "#ffb04a", 260, "spark");
    addDebris(ex, ey, 8, "#b8c6d2", 150, "steam");
    if (NS.combat) {
      if (NS.combat.spawnFx) NS.combat.spawnFx("impact", ex, ey, 3.8, "#ffb04a");
      for (const e of NS.combat.enemies()) {
        if (e.dead || e.alive === false) continue;
        const d = Math.hypot(e.x - ex, (e.y - 24) - ey);
        if (d < 135) {
          const dir = Math.sign(e.x - ex) || 1;
          NS.combat.damageEnemy(e, 48, dir, { x: e.x, y: e.y - 22 }, {
            knockdown: true, power: 420,
            onKill: (victim) => { if (NS.game && NS.game.creditKill) NS.game.creditKill(victim); }
          });
        }
      }
    }
    if (NS.game && NS.game.state) {
      NS.game.state.camera.shake = Math.max(NS.game.state.camera.shake, 14);
      const pl = NS.game.player();
      const pd = Math.hypot(pl.x - ex, (pl.y - 30) - ey);
      if (pd < 76 && NS.game.damagePlayer) NS.game.damagePlayer(6, Math.sign(pl.x - ex) || 1);
    }
    if (NS.audio) {
      const lx = state._camX + VIEW_W * 0.34;
      if (NS.audio.sfxAt) NS.audio.sfxAt("explosion", ex, lx, { minInterval: 70 });
      else NS.audio.sfx("explosion", { minInterval: 70 });
    }
    if (NS.ops) NS.ops.recordEvent("barrel-explosion", { text: `x=${Math.round(ex)}` });
    const chainRadius = expEnabled("expDestruction") ? 210 : 140;
    for (const other of state.props) {
      if (other.kind === "barrel" && !other.dead && Math.hypot(other.x - ex, other.y - 10 - ey) < chainRadius) {
        state.pendingExplosions.push({ prop: other, t: 0.14 + Math.random() * 0.12 });
      }
    }
  }

  function hitProp(pr, dmg, dir) {
    if (!pr || pr.dead) return false;
    const d = dir || 1;
    if (pr.kind === "barrel") {
      pr.hp -= dmg;
      if (pr.hp <= 0) { explodeBarrel(pr); return true; }
      addDebris(pr.x + d * 4, pr.y - 16 * (pr.s || 1), 4, "#ffd27a", 130, "spark");
      if (NS.audio) NS.audio.sfx("hit", { minInterval: 90, key: "prop" });
      return true;
    }
    if (pr.kind === "crate") {
      pr.hp -= dmg;
      pr.vx = (pr.vx || 0) + d * 55;
      if (pr.hp <= 0) {
        pr.dead = true;
        state.props = state.props.filter((p) => p !== pr);
        addDebris(pr.x, pr.y - 12 * (pr.s || 1), 14, "#b88a58", 180, "spark");
        addLightPulse(pr.x, pr.y - 12, 70, "255, 190, 110", 0.25);
        if (NS.audio) NS.audio.sfx("hit", { minInterval: 80, key: "crate" });
        if (NS.ops) NS.ops.recordEvent("crate-destroyed", { text: `x=${Math.round(pr.x)}` });
      }
      return true;
    }
    if (pr.kind === "vent") {
      pr.hp -= dmg;
      const top = pr.y - pr.h - 4;
      addDebris(pr.x + pr.w * 0.5, top, pr.hp <= 0 ? 14 : 5, "#cfe6f2", 80, "steam");
      addLightPulse(pr.x + pr.w * 0.5, top, 60, "160, 230, 255", 0.3);
      if (pr.hp <= 0 && !pr.ventBroken) {
        pr.ventBroken = true;
        addLightPulse(pr.x + pr.w * 0.5, top, 120, "120, 220, 255", 0.5);
        if (NS.audio) NS.audio.sfx("hit", { minInterval: 90, key: "vent" });
        if (NS.ops) NS.ops.recordEvent("vent-burst", { text: `x=${Math.round(pr.x)}` });
      }
      return true;
    }
    return false;
  }

  /* Bullet/projectile hook: returns the prop that was struck (or null). */
  function hitPropsNear(x, y, radius, dmg, dir) {
    const r = radius || 10;
    for (const pr of state.props) {
      if (pr.dead) continue;
      if (pr.kind === "barrel") {
        const s = pr.s || 1;
        if (Math.abs(x - pr.x) < 11 * s + r && y > pr.y - 24 * s - r && y < pr.y + r) { hitProp(pr, dmg, dir); return pr; }
      } else if (pr.kind === "crate") {
        const s = pr.s || 1;
        if (Math.abs(x - pr.x) < 11 * s + r && y > pr.y - 22 * s - r && y < pr.y + r) { hitProp(pr, dmg, dir); return pr; }
      } else if (pr.kind === "vent") {
        if (x > pr.x - r && x < pr.x + pr.w + r && y > pr.y - pr.h - r && y < pr.y + r) { hitProp(pr, dmg, dir); return pr; }
      }
    }
    return null;
  }

  function update(dt) {
    state.time += dt;
    /* dynamic environmental events */
    if (state.eventsAllowed) {
      const hyper = experimentsOn();
      if (hyper && state.envEvent) state.envEvent.until -= dt * 0.35;
      if (!state.envEvent) {
        state.envTimer -= dt;
        if (state.envTimer <= 0) startEnvEvent();
      } else if (state.time >= state.envEvent.until) {
        startEnvEvent();
      }
    }
    /* light pulses + pending barrel chain reactions + debris */
    for (const l of state.lightPulses) l.life -= dt;
    state.lightPulses = state.lightPulses.filter((l) => l.life > 0);
    for (const pe of state.pendingExplosions) pe.t -= dt;
    const due = state.pendingExplosions.filter((pe) => pe.t <= 0);
    state.pendingExplosions = state.pendingExplosions.filter((pe) => pe.t > 0);
    for (const pe of due) explodeBarrel(pe.prop);
    for (const d of state.debris) {
      d.life -= dt;
      if (d.kind === "steam") {
        d.x += (d.vx + state.weather.wind * 60) * dt; d.y += d.vy * dt; d.vy *= 0.985; d.vx *= 0.99;
      } else {
        d.vy += 640 * dt; d.x += d.vx * dt; d.y += d.vy * dt;
        const pl = groundAt(d.x, d.y);
        if (pl && d.y > pl.y - 2 && d.vy > 0) { d.y = pl.y - 2; d.vy *= -0.35; d.vx *= 0.7; }
      }
    }
    state.debris = state.debris.filter((d) => d.life > 0);
    /* crates shoved by weapons slide a short distance and settle */
    for (const pr of state.props) {
      if (pr.kind === "crate" && pr.vx) {
        const nx = pr.x + pr.vx * dt;
        if (Math.abs(nx - pr.x) < 46) pr.x = nx;
        pr.vx *= Math.pow(0.01, dt);
        if (Math.abs(pr.vx) < 2) pr.vx = 0;
      }
    }
    for (const d of state.drops) {
      d.life -= dt;
      if (d.taken || d.life <= 0) continue;
      if (!d.grounded) {
        const prevY = d.y;
        d.vy += 1500 * dt;
        d.x += d.vx * dt;
        d.y += d.vy * dt;
        /* swept drop landing: only a roof the drop was above, never a deck overhead */
        const plat = supportAt(d.x, prevY - 16, 2);
        if (plat && d.vy > 0 && d.y >= plat.y - 16 && prevY <= plat.y + 6) {
          d.y = plat.y - 16;
          d.grounded = true;
          d.vx = 0;
          d.vy = 0;
        }
        if (d.y > 760) { d.taken = true; d.life = 0; }
      }
    }
    state.drops = state.drops.filter((d) => !d.taken && d.life > 0);
    if (state.flashTimer > 0) state.flashTimer -= dt;
    if (state.weather.lightning) {
      state.lightningTimer -= dt;
      if (state.lightningTimer <= 0) {
        state.lightningTimer = 4 + Math.random() * 5;
        lightningStrike();
      }
    }
  }

  /* ================================================================== *
   * Skyline pre-render (parallax layers, rebuilt per quality)
   * ================================================================== */
  /* Deterministic per-building facade data (windows, seams, pipes, neon),
     cached on the platform the first time it scrolls into view so the
     detail is stable frame to frame and cheap to draw. */
  function facadeFor(p) {
    if (p._facade) return p._facade;
    const rng = mulberry32(((Math.round(p.x0) * 73856093) ^ (Math.round(p.y) * 19349663) ^ 0x9e3779b9) >>> 0);
    const f = { windows: [], panels: [], pipes: [], neon: null, ac: [] };
    const w = p.x1 - p.x0;
    const cols = Math.max(1, Math.floor((w - 30) / 30));
    const startX = p.x0 + (w - (cols - 1) * 30) * 0.5 - 6;
    for (let c = 0; c < cols; c += 1) {
      const litCol = rng() < 0.35;
      for (let r = 0; r < 14; r += 1) {
        if (rng() > 0.6) continue;
        const lit = rng() < (litCol ? 0.5 : 0.2);
        const tone = rng() < 0.72 ? 1 : (rng() < 0.6 ? 2 : 3);
        f.windows.push({ x: startX + c * 30, y: p.y + 30 + r * 34, h: 16 + Math.floor(rng() * 4), lit, tone, blind: rng() < 0.3 });
      }
    }
    for (let sx = p.x0 + 50 + rng() * 50; sx < p.x1 - 30; sx += 70 + rng() * 80) f.panels.push(sx);
    const pipeCount = 1 + Math.floor(rng() * 2);
    for (let i = 0; i < pipeCount; i += 1) f.pipes.push({ x: p.x0 + 20 + rng() * (w - 40), len: 70 + rng() * 150 });
    if (rng() < 0.55) f.neon = { x: p.x0 + 16 + rng() * (w - 32), len: 60 + rng() * 110, tone: rng() < 0.6 ? 0 : (rng() < 0.5 ? 1 : 2) };
    const acCount = 1 + Math.floor(rng() * 3);
    for (let i = 0; i < acCount; i += 1) f.ac.push({ x: p.x0 + 24 + rng() * Math.max(10, w - 60), y: p.y + 60 + rng() * 160 });
    p._facade = f;
    return f;
  }

  function buildStars() {
    if (state.starsCanvas) return;
    const canvas = document.createElement("canvas");
    canvas.width = VIEW_W; canvas.height = 300;
    const ctx = canvas.getContext("2d");
    const rng = mulberry32(90210);
    for (let i = 0; i < 150; i += 1) {
      const x = rng() * VIEW_W, y = rng() * 250;
      const fade = 1 - y / 270;
      const r = 0.5 + rng() * 1.1;
      const cool = rng() < 0.7;
      ctx.fillStyle = cool ? `rgba(190, 228, 255, ${(0.25 + rng() * 0.6) * fade})` : `rgba(255, 224, 180, ${(0.2 + rng() * 0.5) * fade})`;
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
      if (rng() < 0.08) {
        ctx.strokeStyle = "rgba(200, 235, 255, 0.35)"; ctx.lineWidth = 0.8;
        ctx.beginPath(); ctx.moveTo(x - 3.5, y); ctx.lineTo(x + 3.5, y); ctx.moveTo(x, y - 3.5); ctx.lineTo(x, y + 3.5); ctx.stroke();
      }
    }
    state.starsCanvas = canvas;
    /* foreground passing parapets: very dark silhouettes at the bottom edge */
    const fg = document.createElement("canvas");
    fg.width = 720; fg.height = 58;
    const fx = fg.getContext("2d");
    const fr = mulberry32(5150);
    let px = 0;
    while (px < fg.width) {
      const bw = 70 + fr() * 130, bh = 16 + fr() * 34;
      fx.fillStyle = "rgba(3, 7, 12, 0.92)";
      fx.fillRect(px, 58 - bh, bw, bh);
      fx.fillStyle = "rgba(60, 110, 140, 0.25)";
      fx.fillRect(px, 58 - bh, bw, 1.5);
      if (fr() < 0.4) { fx.fillStyle = "rgba(3, 7, 12, 0.92)"; fx.fillRect(px + bw * 0.3, 58 - bh - 10, 6, 10); }
      px += bw + 8 + fr() * 30;
    }
    state.foregroundCanvas = fg;
  }

  /* Parallax skyline: four depth layers with atmospheric perspective (far
     layers are lighter and bluer, near layers are darker and carry the
     most detail). Each layer is a 960px strip that tiles seamlessly. */
  function buildSkyline(quality) {
    buildStars();
    const layers = [];
    const cfg = quality === "brokepc" ? { layers: 1 } : quality === "low" ? { layers: 2 } : quality === "balanced" ? { layers: 3 } : { layers: 4 };
    const defs = [
      { factor: 0.045, base: 470, minH: 80,  maxH: 180, body: "#17314a", top: "#234766", edge: "rgba(120,190,230,0.20)", win: 0.34, wa: 0.22, antenna: 0.22, step: [34, 78] },
      { factor: 0.10,  base: 492, minH: 105, maxH: 230, body: "#102539", top: "#1a3b57", edge: "rgba(110,180,220,0.18)", win: 0.5,  wa: 0.30, antenna: 0.24, step: [40, 92] },
      { factor: 0.19,  base: 516, minH: 130, maxH: 285, body: "#0a1a29", top: "#122c42", edge: "rgba(95,165,205,0.15)",  win: 0.72, wa: 0.38, antenna: 0.26, step: [48, 108] },
      { factor: 0.31,  base: 548, minH: 150, maxH: 320, body: "#050e18", top: "#0b1e2f", edge: "rgba(90,160,200,0.12)",  win: 1,    wa: 0.48, antenna: 0.28, step: [60, 130] }
    ];
    const pick = cfg.layers === 1 ? [defs[0]] : cfg.layers === 2 ? [defs[0], defs[3]] : cfg.layers === 3 ? [defs[0], defs[1], defs[3]] : defs;
    const rng = mulberry32(20260101);
    const TW = VIEW_W;
    for (let li = 0; li < pick.length; li += 1) {
      const def = pick[li];
      const canvas = document.createElement("canvas");
      canvas.width = TW; canvas.height = 540;
      const ctx = canvas.getContext("2d");
      const buildings = [];
      let x = -20;
      while (x < TW) {
        const bw = def.step[0] + rng() * (def.step[1] - def.step[0]);
        const bh = def.minH + rng() * (def.maxH - def.minH);
        const b = { x, w: bw, h: bh, seed: Math.floor(rng() * 1e9), tall: rng() < 0.25 };
        buildings.push(b);
        x += bw + 2 + rng() * 10;
      }
      const drawOne = (b, ox) => {
        const r = mulberry32(b.seed);
        const bx = b.x + ox, by = def.base - b.h, bw = b.w, bh = b.h;
        const bodyG = ctx.createLinearGradient(0, by, 0, def.base + 40);
        bodyG.addColorStop(0, def.top);
        bodyG.addColorStop(0.25, def.body);
        bodyG.addColorStop(1, def.body);
        ctx.fillStyle = bodyG;
        ctx.fillRect(bx, by, bw, 540 - by);
        /* roof cap + edge light */
        ctx.fillStyle = def.edge; ctx.fillRect(bx, by, bw, 1.6);
        ctx.fillStyle = "rgba(0,0,0,0.18)"; ctx.fillRect(bx + bw - 5, by, 5, 540 - by);
        /* stepped crown */
        if (b.tall) {
          const cw = bw * 0.46, cx = bx + bw * 0.27;
          ctx.fillStyle = def.top; ctx.fillRect(cx, by - 12, cw, 12);
          ctx.fillStyle = def.edge; ctx.fillRect(cx, by - 12, cw, 1.4);
        }
        /* rooftop units */
        const units = Math.floor(r() * 2);
        for (let u = 0; u < units; u += 1) {
          const uw = 8 + r() * 14, uh = 5 + r() * 9;
          ctx.fillStyle = def.top; ctx.fillRect(bx + 6 + r() * Math.max(4, bw - uw - 12), by - uh, uw, uh);
        }
        /* antenna / spire */
        if (r() < def.antenna) {
          const ax = bx + bw * (0.3 + r() * 0.4);
          ctx.strokeStyle = def.edge; ctx.lineWidth = 1.2;
          ctx.beginPath(); ctx.moveTo(ax, by - (b.tall ? 12 : 0)); ctx.lineTo(ax, by - (b.tall ? 12 : 0) - 16 - r() * 26); ctx.stroke();
        }
        /* window grid: sparse lit cells with warm / cool tones */
        const gapX = 9, gapY = 13, ww = 4, wh = 6;
        const cols = Math.floor((bw - 8) / gapX), rows = Math.floor((bh - 12) / gapY);
        for (let cc = 0; cc < cols; cc += 1) {
          for (let rr = 0; rr < rows; rr += 1) {
            const lit = r() < 0.3 * def.win;
            const wx = bx + 5 + cc * gapX, wy = by + 8 + rr * gapY;
            if (lit) {
              const warm = r() < 0.72;
              ctx.fillStyle = warm ? `rgba(255, 208, 120, ${def.wa * (0.7 + r() * 0.6)})` : `rgba(120, 225, 255, ${def.wa * (0.6 + r() * 0.5)})`;
            } else {
              ctx.fillStyle = "rgba(4, 10, 16, 0.34)";
            }
            ctx.fillRect(wx, wy, ww, wh);
          }
        }
      };
      for (const b of buildings) {
        drawOne(b, 0);
        if (b.x + b.w > TW) drawOne(b, -TW);
        if (b.x < 0) drawOne(b, TW);
      }
      /* horizon fog baked into the bottom of the strip */
      const fog = ctx.createLinearGradient(0, 330, 0, 540);
      fog.addColorStop(0, "rgba(28, 86, 120, 0)");
      fog.addColorStop(1, `rgba(26, 78, 110, ${0.42 - li * 0.08})`);
      ctx.fillStyle = fog; ctx.fillRect(0, 330, TW, 210);
      layers.push({ canvas, factor: def.factor });
    }
    state.skyline = layers;
    state.skylineQuality = quality;
  }

  /* ================================================================== *
   * Rendering
   * ================================================================== */
  function render(ctx, cam, quality, adaptive) {
    const w = VIEW_W, h = VIEW_H;
    const time = state.time;
    state._camX = cam.x;
    state._camY = cam.y;
    const reduce = NS.engine.settings && NS.engine.settings.reduceMotion;
    const broke = quality === "brokepc";
    const minimal = broke || quality === "low";
    if (state.skylineQuality && state.skylineQuality !== quality) buildSkyline(quality);
    /* vertical world camera pan gives the backdrop a little parallax */
    const camTilt = clamp((76 - cam.y) * 0.16, -44, 44);

    /* ---- sky: night gradient that warms into a cold city glow at the horizon ---- */
    const sky = ctx.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, "#03070f");
    sky.addColorStop(0.36, "#06121f");
    sky.addColorStop(0.6, "#0a2033");
    sky.addColorStop(0.82, "#0f3049");
    sky.addColorStop(1, "#143c58");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);

    /* stars (pre-rendered, deterministic) - skipped in BROKE PC MODE */
    if (state.starsCanvas && !broke) {
      ctx.save();
      ctx.globalAlpha = 0.85;
      ctx.drawImage(state.starsCanvas, 0, camTilt * 0.12);
      ctx.restore();
    }

    /* distant haze band */
    const haze = ctx.createLinearGradient(0, 150, 0, h);
    haze.addColorStop(0, "rgba(40, 130, 170, 0)");
    haze.addColorStop(0.62, "rgba(40, 130, 170, 0.10)");
    haze.addColorStop(1, "rgba(28, 92, 128, 0.24)");
    ctx.fillStyle = haze;
    ctx.fillRect(0, 150, w, h - 150);

    /* moon with halo and crescent shading */
    {
      const mx = 772 - cam.x * 0.012;
      const my = 86 + camTilt * 0.25;
      const halo = ctx.createRadialGradient(mx, my, 18, mx, my, 134);
      halo.addColorStop(0, "rgba(150, 210, 240, 0.24)");
      halo.addColorStop(0.45, "rgba(110, 180, 220, 0.09)");
      halo.addColorStop(1, "rgba(80, 150, 200, 0)");
      ctx.fillStyle = halo;
      ctx.beginPath(); ctx.arc(mx, my, 134, 0, Math.PI * 2); ctx.fill();
      ctx.save();
      ctx.beginPath(); ctx.arc(mx, my, 36, 0, Math.PI * 2); ctx.clip();
      const mg = ctx.createLinearGradient(mx - 36, my - 36, mx + 36, my + 36);
      mg.addColorStop(0, "#e2f4fc"); mg.addColorStop(0.55, "#a9cfe2"); mg.addColorStop(1, "#5f8ea8");
      ctx.fillStyle = mg; ctx.fillRect(mx - 40, my - 40, 80, 80);
      ctx.fillStyle = "rgba(70, 110, 135, 0.32)";
      ctx.beginPath(); ctx.arc(mx - 11, my - 9, 7, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(mx + 13, my + 13, 5, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(mx + 4, my - 19, 3.4, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "rgba(4, 10, 18, 0.58)";
      ctx.beginPath(); ctx.arc(mx + 21, my + 12, 34, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
      ctx.strokeStyle = "rgba(190, 230, 250, 0.20)"; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.arc(mx, my, 44, 0, Math.PI * 2); ctx.stroke();
    }

    /* thin drifting cloud bands */
    if (!reduce && !broke) {
      ctx.save();
      ctx.globalAlpha = 0.14;
      ctx.fillStyle = "#3d6a86";
      for (let i = 0; i < 4; i += 1) {
        const cw = 260 + i * 70;
        const cx = ((i * 340 + time * (5 + i * 1.6) - cam.x * 0.03) % (w + 560)) - 280;
        const cy = 150 + i * 38 + camTilt * 0.2;
        ctx.beginPath(); ctx.ellipse(cx, cy, cw * 0.5, 9 + i * 2, 0, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.ellipse(cx + 50, cy - 7, cw * 0.3, 7, 0, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    }

    /* parallax skyline layers (BROKE PC MODE keeps only the nearest strip) */
    if (state.skyline) {
      const layerCount = broke ? Math.min(1, state.skyline.length) : state.skyline.length;
      for (let li = 0; li < layerCount; li += 1) {
        const layer = state.skyline[li];
        const lw = layer.canvas.width;
        const off = -(((cam.x * layer.factor) % lw) + lw) % lw;
        const yOff = camTilt * (0.35 + layer.factor * 1.6);
        ctx.drawImage(layer.canvas, off, yOff);
        ctx.drawImage(layer.canvas, off + lw, yOff);
        if (off + lw * 2 < w) ctx.drawImage(layer.canvas, off + lw * 2, yOff);
      }
    }
    /* haze in front of the far skyline: separates backdrop from gameplay */
    if (!broke) {
      const haze2 = ctx.createLinearGradient(0, 280, 0, h);
      haze2.addColorStop(0, "rgba(24, 78, 110, 0)");
      haze2.addColorStop(0.55, "rgba(20, 62, 90, 0.14)");
      haze2.addColorStop(1, "rgba(10, 30, 46, 0.32)");
      ctx.fillStyle = haze2;
      ctx.fillRect(0, 280, w, h - 280);
    }

    /* ion-storm colour wash behind the city */
    if (state.envEvent && state.envEvent.id === "ionStorm") {
      const sg = ctx.createLinearGradient(0, 0, 0, h);
      sg.addColorStop(0, "rgba(58, 28, 96, 0.30)");
      sg.addColorStop(0.55, "rgba(30, 36, 92, 0.16)");
      sg.addColorStop(1, "rgba(8, 16, 34, 0.05)");
      ctx.fillStyle = sg;
      ctx.fillRect(0, 0, w, h);
    }

    /* streamed rooftop sections - skip whole sections outside the camera */
    for (const sec of state.sections) {
      if (sec.x + sec.width < cam.x - 120 || sec.x > cam.x + VIEW_W + 240) continue;
      drawSection(ctx, sec, cam, time, quality, adaptive);
    }

    /* volumetric-feel weather veil (fog bank / ion storm mist) */
    const fog = state.weather.fog || 0;
    if (fog > 0.05 && !minimal) {
      const fg = ctx.createLinearGradient(0, 0, 0, h);
      const fa = Math.min(0.55, fog * (quality === "ultra" ? 1.0 : 0.82));
      fg.addColorStop(0, `rgba(150, 186, 210, ${fa * 0.32})`);
      fg.addColorStop(0.5, `rgba(128, 168, 198, ${fa * 0.52})`);
      fg.addColorStop(1, `rgba(88, 126, 156, ${fa * 0.85})`);
      ctx.fillStyle = fg;
      ctx.fillRect(0, 0, w, h);
    }

    /* debris: sparks, wood splinters and vent steam (world space) */
    if (state.debris.length) {
      ctx.save();
      ctx.translate(-cam.x, -cam.y);
      for (const d of state.debris) {
        if (d.x < cam.x - 80 || d.x > cam.x + VIEW_W + 80) continue;
        const k = clamp(d.life / (d.kind === "steam" ? 1.4 : 1.0), 0, 1);
        if (d.kind === "steam") {
          if (broke) continue;
          ctx.globalCompositeOperation = "source-over";
          ctx.fillStyle = `rgba(206, 232, 246, ${0.22 * k})`;
          ctx.beginPath(); ctx.arc(d.x, d.y, d.size * (2.2 - k), 0, Math.PI * 2); ctx.fill();
        } else {
          ctx.globalCompositeOperation = "lighter";
          ctx.fillStyle = d.tone || "#ffb04a";
          ctx.globalAlpha = k;
          ctx.fillRect(d.x - d.size * 0.5, d.y - d.size * 0.5, d.size, d.size);
        }
      }
      ctx.restore();
    }

    /* live kill drops (armor shards, weapon caches) rendered in world space */
    for (const pk of state.drops) {
      if (pk.taken || pk.x < cam.x - 90 || pk.x > cam.x + VIEW_W + 90) continue;
      drawPickup(ctx, pk, -cam.x, -cam.y, time);
    }

    /* foreground depth strip: dark passing parapets at the bottom edge */
    if (state.foregroundCanvas && !broke) {
      const fw = state.foregroundCanvas.width;
      const foff = -(((cam.x * 1.32) % fw) + fw) % fw;
      const fy = VIEW_H - 58 - Math.min(26, Math.max(0, cam.y - 60) * 0.2);
      ctx.drawImage(state.foregroundCanvas, foff, fy);
      ctx.drawImage(state.foregroundCanvas, foff + fw, fy);
    }

    /* rain */
    if (state.weather.rain) {
      drawRain(ctx, cam, adaptive, quality);
    }

    /* lightning flash (BROKE PC MODE keeps the flash, skips the blurred bolt) */
    if (state.flashTimer > 0) {
      ctx.fillStyle = `rgba(210, 235, 255, ${Math.min(0.5, state.flashTimer * 1.6)})`;
      ctx.fillRect(0, 0, w, h);
      if (!broke) drawBolt(ctx, cam);
    }

    /* soft vignette so the action in the middle reads first */
    const vg = ctx.createRadialGradient(w * 0.5, h * 0.54, h * 0.44, w * 0.5, h * 0.54, h * 0.98);
    vg.addColorStop(0, "rgba(2, 6, 11, 0)");
    vg.addColorStop(1, "rgba(2, 6, 11, 0.40)");
    ctx.fillStyle = vg; ctx.fillRect(0, 0, w, h);
  }

  /* Building facade: a real front wall with cornice, seams, lit windows,
     pipes, AC units and occasional neon trim. Window layout is cached per
     platform (facadeFor) so it is stable and cheap. */
  function drawBuilding(ctx, p, x0, x1, y, oy, time) {
    const bottom = VIEW_H + 60;
    const f = facadeFor(p);
    const w = x1 - x0;
    const underpass = p.kind === "underpass";
    const wx0 = x0 - (p.x0 + (-0)); /* screen x for world x=0 → wx = worldX - cam.x */
    const panX = x0 - p.x0;

    /* main mass */
    const g = ctx.createLinearGradient(0, y, 0, y + (underpass ? 170 : 320));
    if (underpass) {
      g.addColorStop(0, "#0e1a25"); g.addColorStop(0.45, "#08111a"); g.addColorStop(1, "#04080d");
    } else {
      g.addColorStop(0, "#1a2a39"); g.addColorStop(0.16, "#12202d"); g.addColorStop(0.55, "#0c1620"); g.addColorStop(1, "#05090f");
    }
    ctx.fillStyle = g;
    ctx.fillRect(x0, y + 10, w, bottom - y);

    ctx.save();
    ctx.beginPath(); ctx.rect(x0, y + 11, w, bottom - y); ctx.clip();

    /* vertical panel seams + sheen */
    for (const sxw of f.panels) {
      const sx = sxw + panX;
      ctx.fillStyle = "rgba(3, 7, 11, 0.42)";
      ctx.fillRect(sx, y + 12, 2, bottom - y);
      ctx.fillStyle = "rgba(120, 180, 220, 0.07)";
      ctx.fillRect(sx + 2, y + 12, 1.4, bottom - y);
    }
    /* floor slab lines */
    ctx.fillStyle = "rgba(3, 8, 13, 0.26)";
    for (let fy = y + 44; fy < bottom; fy += 34) ctx.fillRect(x0, fy, w, 1.5);

    /* pipes */
    if (!underpass) {
      for (const pipe of f.pipes) {
        const px = pipe.x + panX;
        const pg = ctx.createLinearGradient(px - 3, 0, px + 3, 0);
        pg.addColorStop(0, "#0a131c"); pg.addColorStop(0.5, "#3a5268"); pg.addColorStop(1, "#0a131c");
        ctx.fillStyle = pg; ctx.fillRect(px - 2.5, y + 14, 5, pipe.len);
        ctx.fillStyle = "#17242f";
        for (let by = y + 26; by < y + 14 + pipe.len; by += 42) ctx.fillRect(px - 5, by, 10, 3);
      }
      /* AC boxes */
      for (const ac of f.ac) {
        const sy = ac.y + oy, sx = ac.x + panX;
        if (sy < y + 16 || sy > bottom - 30) continue;
        ctx.fillStyle = "#080f16"; ctx.fillRect(sx, sy, 26, 18);
        ctx.fillStyle = "#1e2f3f"; ctx.fillRect(sx + 2, sy + 2, 22, 14);
        ctx.fillStyle = "rgba(150, 195, 225, 0.25)";
        for (let ly = sy + 5; ly < sy + 15; ly += 3.4) ctx.fillRect(sx + 4, ly, 18, 1.2);
      }
    }

    /* windows */
    for (const win of f.windows) {
      const sy = win.y + oy;
      if (sy < y + 22 || sy > bottom - 6) continue;
      const sx = win.x + panX;
      ctx.fillStyle = "#060d14";
      ctx.fillRect(sx - 1.5, sy - 1.5, 15, win.h + 3);
      if (win.lit) {
        const a = win.tone === 1 ? 0.86 : win.tone === 2 ? 0.72 : 0.62;
        ctx.fillStyle = win.tone === 1 ? `rgba(255, 208, 120, ${a})` : win.tone === 2 ? `rgba(120, 224, 255, ${a})` : `rgba(255, 148, 110, ${a})`;
        ctx.fillRect(sx, sy, 12, win.h);
        ctx.fillStyle = "rgba(255, 255, 255, 0.25)";
        ctx.fillRect(sx + 1, sy + 1, 10, 1.6);
        ctx.fillStyle = "rgba(4, 10, 16, 0.35)";
        ctx.fillRect(sx + 5.4, sy, 1.2, win.h);
        if (win.blind) { ctx.fillStyle = "rgba(8, 14, 20, 0.45)"; ctx.fillRect(sx, sy, 12, win.h * 0.42); }
      } else {
        const wg = ctx.createLinearGradient(sx, sy, sx + 12, sy + win.h);
        wg.addColorStop(0, "#142534"); wg.addColorStop(1, "#08121b");
        ctx.fillStyle = wg; ctx.fillRect(sx, sy, 12, win.h);
        ctx.fillStyle = "rgba(140, 190, 220, 0.10)"; ctx.fillRect(sx + 1, sy + 1, 4, win.h - 2);
      }
    }

    /* Poly Haven "Asphalt 02" material overlay (CC0) blended into the wall */
    textureOverlay(ctx, "asphalt", x0, y + 11, w, bottom - y, 0.42, "overlay", 0.55);

    /* underpass columns */
    if (underpass) {
      for (let sx = x0 + 30; sx < x1 - 10; sx += 118) {
        const cg = ctx.createLinearGradient(sx, 0, sx + 22, 0);
        cg.addColorStop(0, "#122230"); cg.addColorStop(1, "#060c12");
        ctx.fillStyle = cg; ctx.fillRect(sx, y + 14, 22, bottom - y);
        ctx.fillStyle = "rgba(4, 9, 14, 0.5)"; ctx.fillRect(sx + 22, y + 14, 5, bottom - y);
      }
    }

    /* neon trim tube */
    if (f.neon && !underpass) {
      const nx = f.neon.x + panX;
      const tone = f.neon.tone === 0 ? "77, 247, 255" : f.neon.tone === 1 ? "255, 190, 90" : "255, 90, 120";
      const flick = 0.72 + 0.28 * Math.sin(time * 2.6 + f.neon.x * 0.05);
      ctx.strokeStyle = `rgba(${tone}, ${0.55 * flick})`;
      ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.moveTo(nx, y + 22); ctx.lineTo(nx, y + 22 + f.neon.len); ctx.stroke();
      ctx.strokeStyle = `rgba(${tone}, 0.16)`;
      ctx.lineWidth = 8;
      ctx.beginPath(); ctx.moveTo(nx, y + 22); ctx.lineTo(nx, y + 22 + f.neon.len); ctx.stroke();
      ctx.fillStyle = "#0a131c";
      ctx.fillRect(nx - 5, y + 18, 10, 6); ctx.fillRect(nx - 5, y + 16 + f.neon.len, 10, 6);
    }

    /* depth fade near the bottom of the screen */
    const fade = ctx.createLinearGradient(0, y + 120, 0, bottom);
    fade.addColorStop(0, "rgba(3, 7, 12, 0)");
    fade.addColorStop(1, "rgba(3, 7, 12, 0.86)");
    ctx.fillStyle = fade;
    ctx.fillRect(x0, Math.max(y + 120, y), w, bottom - Math.max(y + 120, y));
    ctx.restore();

    /* side shading separates neighbouring buildings */
    const sideL = ctx.createLinearGradient(x0, 0, x0 + 16, 0);
    sideL.addColorStop(0, "rgba(2, 5, 9, 0.6)"); sideL.addColorStop(1, "rgba(2, 5, 9, 0)");
    ctx.fillStyle = sideL; ctx.fillRect(x0, y + 10, 16, bottom - y);
    const sideR = ctx.createLinearGradient(x1 - 16, 0, x1, 0);
    sideR.addColorStop(0, "rgba(2, 5, 9, 0)"); sideR.addColorStop(1, "rgba(2, 5, 9, 0.6)");
    ctx.fillStyle = sideR; ctx.fillRect(x1 - 16, y + 10, 16, bottom - y);
  }

  /* Elevated deck (split routes / overpasses): a thin girder slab on struts,
     never a full building - so it can never swallow the route underneath. */
  function drawDeck(ctx, p, x0, x1, y) {
    const w = x1 - x0;
    ctx.strokeStyle = "rgba(46, 72, 94, 0.95)";
    ctx.lineWidth = 3;
    for (let sx = x0 + 24; sx < x1 - 10; sx += 92) {
      ctx.beginPath(); ctx.moveTo(sx, y + 13); ctx.lineTo(sx + 12, y + 46); ctx.lineTo(sx + 34, y + 13); ctx.stroke();
      ctx.fillStyle = "rgba(10, 19, 28, 0.9)"; ctx.fillRect(sx + 9, y + 14, 6, 30);
    }
    ctx.fillStyle = "#060c13"; ctx.fillRect(x0, y + 13, w, 6);
    const g = ctx.createLinearGradient(0, y, 0, y + 14);
    g.addColorStop(0, "#294052"); g.addColorStop(1, "#13212e");
    ctx.fillStyle = g; ctx.fillRect(x0, y, w, 14);
    textureOverlay(ctx, "metal", x0, y, w, 14, 0.5, "overlay", 0.38);
    ctx.fillStyle = "#5b7f98"; ctx.fillRect(x0, y, w, 2);
    ctx.fillStyle = "rgba(255, 209, 102, 0.4)"; ctx.fillRect(x0, y + 11, w, 1.5);
    ctx.fillStyle = "#9fe9ff"; ctx.fillRect(x0, y, 3, 14); ctx.fillRect(x1 - 3, y, 3, 14);
  }

  /* Roof surface + cornice cap; drawn on top of facade/deck for every platform. */
  function drawRoofTop(ctx, p, x0, x1, y) {
    const w = x1 - x0;
    ctx.fillStyle = "#08111a"; ctx.fillRect(x0, y + 10, w, 5);
    const cg = ctx.createLinearGradient(0, y, 0, y + 11);
    cg.addColorStop(0, "#2a3f52"); cg.addColorStop(0.45, "#1b2c3b"); cg.addColorStop(1, "#12202c");
    ctx.fillStyle = cg; ctx.fillRect(x0, y, w, 11);
    /* Poly Haven "Metal Plate" material overlay (CC0) on the roof deck */
    textureOverlay(ctx, "metal", x0, y, w, 11, 0.55, "overlay", 0.4);
    ctx.fillStyle = "#6b90aa"; ctx.fillRect(x0, y, w, 2);
    /* wet-roof reflection shimmer while it rains */
    if (state.weather.rain) {
      ctx.fillStyle = `rgba(150, 225, 255, ${0.1 + 0.05 * Math.sin(state.time * 3 + x0 * 0.02)})`;
      ctx.fillRect(x0, y + 3, w, 2);
    }
    ctx.fillStyle = "rgba(200, 235, 255, 0.16)"; ctx.fillRect(x0, y + 2, w, 1);
    /* deck joints */
    ctx.fillStyle = "rgba(4, 9, 14, 0.35)";
    for (let sx = x0 + 34; sx < x1 - 8; sx += 46) ctx.fillRect(sx, y + 2.5, 1.5, 7.5);
    ctx.fillStyle = "rgba(100, 150, 185, 0.2)"; ctx.fillRect(x0, y + 11, w, 1);
    /* neon edge caps */
    ctx.fillStyle = "#a8efff"; ctx.fillRect(x0, y, 3, 12); ctx.fillRect(x1 - 3, y, 3, 12);
    /* hazard chevrons on crumbling decks */
    if (p.crumble) {
      ctx.save();
      ctx.beginPath(); ctx.rect(x0, y, w, 3.4); ctx.clip();
      ctx.fillStyle = "rgba(255, 140, 60, 0.9)";
      for (let sx = x0 - 12; sx < x1 + 14; sx += 15) {
        ctx.beginPath(); ctx.moveTo(sx, y + 3.4); ctx.lineTo(sx + 7, y); ctx.lineTo(sx + 12.5, y); ctx.lineTo(sx + 5.5, y + 3.4); ctx.closePath(); ctx.fill();
      }
      ctx.restore();
    }
  }

  function drawGlassStubs(ctx, x0, x1, y) {
    ctx.save();
    ctx.shadowColor = "#9fe6ff"; ctx.shadowBlur = 8;
    ctx.strokeStyle = "rgba(191, 239, 255, 0.55)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let sx = x0; sx < x1; sx += 26) {
      ctx.moveTo(sx, y); ctx.lineTo(sx + 10, y - 8 - ((Math.abs(sx * 7) + 3) % 10));
      ctx.moveTo(sx + 14, y); ctx.lineTo(sx + 6, y - 5);
    }
    ctx.stroke();
    ctx.restore();
    ctx.fillStyle = "rgba(140, 210, 240, 0.10)";
    ctx.fillRect(x0, y, x1 - x0, 3);
  }

  function drawSection(ctx, sec, cam, time, quality, adaptive) {
    const ox = -cam.x;
    const oy = -cam.y;

    /* Two passes: buildings/underpasses first, then elevated decks on top.
       Decks are thin slabs, so they never hide the route beneath them. */
    for (let pass = 0; pass < 2; pass += 1) {
      for (const p of sec.platforms) {
        const isDeck = p.kind === "deck";
        if ((pass === 0) === isDeck) continue;
        const x0 = p.x0 + ox, x1 = p.x1 + ox, y = p.y + oy;
        if (x1 < -90 || x0 > VIEW_W + 90) continue;
        if (y < -220) continue;
        if (p.glassBroken) { drawGlassStubs(ctx, x0, x1, y); continue; }
        if (isDeck) drawDeck(ctx, p, x0, x1, y);
        else drawBuilding(ctx, p, x0, x1, y, oy, time);
        drawRoofTop(ctx, p, x0, x1, y);
      }
    }

    /* ceilings (slide tunnels): steel girder with hazard lip */
    for (const c of sec.ceilings) {
      const x0 = c.x0 + ox, x1 = c.x1 + ox, y = c.y + oy;
      if (x1 < -60 || x0 > VIEW_W + 60) continue;
      const w2 = x1 - x0;
      ctx.fillStyle = "rgba(2, 6, 10, 0.5)"; ctx.fillRect(x0 + 4, y - 36, w2, 40);
      const g = ctx.createLinearGradient(0, y - 44, 0, y);
      g.addColorStop(0, "#1a2b3b"); g.addColorStop(0.6, "#0f1c28"); g.addColorStop(1, "#070f17");
      ctx.fillStyle = g; ctx.fillRect(x0, y - 44, w2, 40);
      ctx.fillStyle = "rgba(5, 10, 15, 0.6)";
      for (let sx = x0 + 20; sx < x1 - 8; sx += 36) ctx.fillRect(sx, y - 44, 2.2, 39);
      ctx.fillStyle = "#04090e"; ctx.fillRect(x0, y - 4, w2, 4);
      ctx.fillStyle = "rgba(255, 140, 60, 0.85)"; ctx.fillRect(x0, y - 6, w2, 2);
      for (let sx = x0 + 2; sx < x1 - 10; sx += 22) {
        ctx.beginPath(); ctx.moveTo(sx, y - 6); ctx.lineTo(sx + 6, y - 11); ctx.lineTo(sx + 10, y - 11); ctx.lineTo(sx + 4, y - 6); ctx.closePath();
        ctx.fillStyle = "rgba(255, 170, 90, 0.75)"; ctx.fill();
      }
      ctx.fillStyle = "#22384a"; ctx.fillRect(x0 - 3, y - 48, 6, 48); ctx.fillRect(x1 - 3, y - 48, 6, 48);
      ctx.fillStyle = "#a8efff"; ctx.fillRect(x0 - 3, y - 48, 6, 3); ctx.fillRect(x1 - 3, y - 48, 6, 3);
    }

    /* props */
    for (const pr of sec.props) {
      drawProp(ctx, pr, ox, oy, time);
    }

    /* pickups */
    for (const pk of sec.pickups) {
      if (pk.taken) continue;
      drawPickup(ctx, pk, ox, oy, time);
    }

    /* checkpoint beacons (drawn once, inside the section that owns them) */
    for (const cp of state.checkpoints) {
      if (cp.x < sec.x - 10 || cp.x > sec.x + sec.width + 10) continue;
      const x = cp.x + ox, y = cp.y + oy;
      if (x < -50 || x > VIEW_W + 50) continue;
      const pulse = 0.65 + 0.35 * Math.sin(time * 4 + cp.index);
      const tone = cp.hit ? "255, 209, 102" : "77, 247, 255";
      /* light column (skipped in BROKE PC MODE; the flag stays readable) */
      if (quality !== "brokepc") {
        const bg = ctx.createLinearGradient(0, y - 130, 0, y);
        bg.addColorStop(0, `rgba(${tone}, 0)`);
        bg.addColorStop(1, `rgba(${tone}, ${cp.hit ? 0.08 : 0.16})`);
        ctx.fillStyle = bg; ctx.fillRect(x - 10, y - 130, 20, 130);
      }
      /* base + pole */
      ctx.fillStyle = "#0a131c"; ctx.fillRect(x - 6, y - 5, 12, 5);
      ctx.fillStyle = "#2a3c4d"; ctx.fillRect(x - 1.6, y - 58, 3.2, 54);
      /* waving flag */
      ctx.save();
      if (!cp.hit && quality !== "brokepc") { ctx.shadowColor = `rgb(${tone})`; ctx.shadowBlur = 12; }
      ctx.fillStyle = `rgba(${tone}, ${cp.hit ? 0.9 : 0.62 + 0.3 * pulse})`;
      const wave = cp.hit ? 0 : Math.sin(time * 6 + cp.index) * 2;
      ctx.beginPath();
      ctx.moveTo(x + 1.6, y - 58);
      ctx.quadraticCurveTo(x + 11, y - 56 + wave, x + 23, y - 52 + wave * 0.6);
      ctx.lineTo(x + 21, y - 42 + wave * 0.6);
      ctx.quadraticCurveTo(x + 11, y - 46 + wave, x + 1.6, y - 43);
      ctx.closePath(); ctx.fill();
      ctx.restore();
      /* beacon */
      if (quality !== "brokepc") {
        const bg2 = ctx.createRadialGradient(x, y - 61, 0, x, y - 61, 12);
        bg2.addColorStop(0, `rgba(${tone}, ${0.6 * pulse})`); bg2.addColorStop(1, `rgba(${tone}, 0)`);
        ctx.fillStyle = bg2; ctx.beginPath(); ctx.arc(x, y - 61, 12, 0, Math.PI * 2); ctx.fill();
      }
      ctx.fillStyle = `rgba(${tone}, ${0.6 + 0.4 * pulse})`; ctx.beginPath(); ctx.arc(x, y - 61, 3, 0, Math.PI * 2); ctx.fill();
    }
  }

  function drawProp(ctx, pr, ox, oy, time) {
    if (pr.dead) return;
    const x = pr.x + ox, y = pr.y + oy;
    if (x < -140 || x > VIEW_W + 140) return;
    switch (pr.kind) {
      case "barrel": {
        const s = pr.s || 1;
        const bw = 17 * s, bh = 25 * s;
        ctx.fillStyle = "rgba(0, 0, 0, 0.34)";
        ctx.beginPath(); ctx.ellipse(x + 3, y + 1, bw * 0.8, 3.2, 0, 0, Math.PI * 2); ctx.fill();
        const bg = ctx.createLinearGradient(x - bw, 0, x + bw, 0);
        bg.addColorStop(0, "#3a170f"); bg.addColorStop(0.32, "#b8482a"); bg.addColorStop(0.62, "#7e2c18"); bg.addColorStop(1, "#2a100a");
        ctx.fillStyle = bg;
        ctx.fillRect(x - bw * 0.5, y - bh, bw, bh);
        ctx.fillStyle = "#1d0c08";
        ctx.fillRect(x - bw * 0.5, y - bh * 0.76, bw, 2.2 * s);
        ctx.fillRect(x - bw * 0.5, y - bh * 0.34, bw, 2.2 * s);
        ctx.fillStyle = "rgba(255, 200, 130, 0.22)";
        ctx.fillRect(x - bw * 0.25, y - bh + 2, 2.2 * s, bh - 4);
        /* hazard chevron band + status LED */
        ctx.fillStyle = "#ffd166";
        ctx.fillRect(x - bw * 0.5 + 1, y - bh * 0.56, bw - 2, 3 * s);
        const hurt = pr.hp < pr.maxHp;
        const blink = hurt ? (Math.sin(time * 22) > 0 ? 1 : 0.25) : 0.65 + 0.25 * Math.sin(time * 4 + x * 0.05);
        ctx.fillStyle = `rgba(255, 90, 60, ${blink})`;
        ctx.beginPath(); ctx.arc(x, y - bh * 0.45, 2.2 * s, 0, Math.PI * 2); ctx.fill();
        /* top cap */
        ctx.fillStyle = "#d46a45";
        ctx.beginPath(); ctx.ellipse(x, y - bh, bw * 0.5, 2.8 * s, 0, 0, Math.PI * 2); ctx.fill();
        if (pr.hp < pr.maxHp) {
          /* damage bar */
          ctx.fillStyle = "rgba(0, 0, 0, 0.6)"; ctx.fillRect(x - bw * 0.5, y - bh - 8 * s, bw, 3);
          ctx.fillStyle = "#ff7a30"; ctx.fillRect(x - bw * 0.5, y - bh - 8 * s, bw * clamp(pr.hp / pr.maxHp, 0, 1), 3);
        }
        break;
      }
      case "antenna": {
        const topY = y - pr.h;
        /* taper shadow on the roof */
        ctx.fillStyle = "rgba(0, 0, 0, 0.28)";
        ctx.beginPath(); ctx.ellipse(x + 10, y + 2, 16, 3, 0, 0, Math.PI * 2); ctx.fill();
        /* lattice mast */
        ctx.strokeStyle = "#243646"; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, topY); ctx.stroke();
        ctx.strokeStyle = "#54728c"; ctx.lineWidth = 1.3;
        ctx.beginPath();
        for (let i = 0; i < 4; i += 1) {
          const yy = y - (pr.h * i) / 4, yy2 = y - (pr.h * (i + 1)) / 4;
          ctx.moveTo(x - 6, yy); ctx.lineTo(x + 6, yy2); ctx.moveTo(x + 6, yy); ctx.lineTo(x - 6, yy2);
        }
        ctx.stroke();
        ctx.strokeStyle = "#6f8fa9"; ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(x - 11, topY + 12); ctx.lineTo(x + 11, topY + 12);
        ctx.moveTo(x - 7, topY + 28); ctx.lineTo(x + 7, topY + 28);
        ctx.stroke();
        /* dish */
        ctx.fillStyle = "#1b2a38";
        ctx.beginPath(); ctx.ellipse(x + 8, topY + 40, 7, 4, -0.5, 0, Math.PI * 2); ctx.fill();
        /* blinking beacon */
        const blink = 0.35 + 0.65 * Math.max(0, Math.sin(time * 3 + pr.x * 0.01));
        const bg = ctx.createRadialGradient(x, topY, 0, x, topY, 14);
        bg.addColorStop(0, `rgba(255, 80, 110, ${0.55 * blink})`); bg.addColorStop(1, "rgba(255, 80, 110, 0)");
        ctx.fillStyle = bg; ctx.beginPath(); ctx.arc(x, topY, 14, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = `rgba(255, 110, 135, ${0.5 + 0.5 * blink})`;
        ctx.beginPath(); ctx.arc(x, topY, 3, 0, Math.PI * 2); ctx.fill();
        break;
      }
      case "vent": {
        /* collision rect is left-aligned: x .. x + w */
        const w2 = pr.w, h2 = pr.h;
        ctx.fillStyle = "rgba(0, 0, 0, 0.3)"; ctx.fillRect(x + 3, y, w2 + 2, 2.5);
        const g = ctx.createLinearGradient(x, 0, x + w2, 0);
        g.addColorStop(0, "#1d2f3f"); g.addColorStop(0.55, "#13212e"); g.addColorStop(1, "#0a131c");
        ctx.fillStyle = g; ctx.fillRect(x, y - h2, w2, h2);
        ctx.fillStyle = "#3c556b"; ctx.fillRect(x, y - h2, w2, 2);
        ctx.fillStyle = "#0d1822"; ctx.fillRect(x, y - h2 - 3, w2 + 2, 3.4);
        ctx.fillStyle = "rgba(150, 195, 225, 0.3)"; ctx.fillRect(x + 1, y - h2 - 3, w2, 1);
        ctx.strokeStyle = "rgba(4, 9, 14, 0.75)"; ctx.lineWidth = 1.5;
        ctx.beginPath();
        for (let i = 1; i < 5; i += 1) {
          const yy = y - h2 + (h2 * i) / 5;
          ctx.moveTo(x + 4, yy); ctx.lineTo(x + w2 - 4, yy);
        }
        ctx.stroke();
        ctx.fillStyle = "rgba(255, 150, 70, 0.5)"; ctx.fillRect(x + w2 - 7, y - h2 + 4, 3, 3);
        if (pr.ventBroken) {
          /* ruptured vent: bent grille + glowing pressure leak */
          ctx.strokeStyle = "#ff8a3c"; ctx.lineWidth = 2;
          ctx.beginPath(); ctx.moveTo(x + 4, y - h2 - 3); ctx.lineTo(x + w2 * 0.45, y - h2 - 13); ctx.lineTo(x + w2 - 4, y - h2 - 2); ctx.stroke();
          ctx.fillStyle = `rgba(140, 225, 255, ${0.28 + 0.16 * Math.sin(time * 9)})`;
          ctx.fillRect(x + 3, y - h2 - 16, w2 - 6, 12);
        } else if (pr.hp < pr.maxHp) {
          ctx.fillStyle = "rgba(0, 0, 0, 0.6)"; ctx.fillRect(x, y - h2 - 10, w2, 3);
          ctx.fillStyle = "#ffb04a"; ctx.fillRect(x, y - h2 - 10, w2 * clamp(pr.hp / pr.maxHp, 0, 1), 3);
        }
        break;
      }
      case "waterTower": {
        const s = pr.s;
        ctx.fillStyle = "rgba(0, 0, 0, 0.3)";
        ctx.beginPath(); ctx.ellipse(x + 8 * s, y + 1, 36 * s, 4, 0, 0, Math.PI * 2); ctx.fill();
        /* legs + cross brace */
        ctx.strokeStyle = "#22323f"; ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(x - 18 * s, y); ctx.lineTo(x - 15 * s, y - 40 * s);
        ctx.moveTo(x + 18 * s, y); ctx.lineTo(x + 15 * s, y - 40 * s);
        ctx.moveTo(x - 16.5 * s, y - 20 * s); ctx.lineTo(x + 16.5 * s, y - 40 * s);
        ctx.moveTo(x + 16.5 * s, y - 20 * s); ctx.lineTo(x - 16.5 * s, y - 40 * s);
        ctx.stroke();
        /* tank */
        const tg = ctx.createLinearGradient(x - 26 * s, 0, x + 26 * s, 0);
        tg.addColorStop(0, "#1e3040"); tg.addColorStop(0.42, "#162635"); tg.addColorStop(1, "#0a131c");
        ctx.fillStyle = tg; ctx.fillRect(x - 26 * s, y - 80 * s, 52 * s, 44 * s);
        ctx.strokeStyle = "#0a1219"; ctx.lineWidth = 2; ctx.strokeRect(x - 26 * s, y - 80 * s, 52 * s, 44 * s);
        ctx.fillStyle = "rgba(5, 10, 15, 0.55)";
        ctx.fillRect(x - 26 * s, y - 68 * s, 52 * s, 2); ctx.fillRect(x - 26 * s, y - 54 * s, 52 * s, 2);
        ctx.fillStyle = "rgba(160, 205, 235, 0.16)"; ctx.fillRect(x - 21 * s, y - 79 * s, 5 * s, 42 * s);
        /* cone roof */
        ctx.fillStyle = "#24394b";
        ctx.beginPath(); ctx.moveTo(x - 29 * s, y - 80 * s); ctx.lineTo(x, y - 96 * s); ctx.lineTo(x + 29 * s, y - 80 * s); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = "#0a1219"; ctx.lineWidth = 2; ctx.stroke();
        ctx.fillStyle = "#5a7d98"; ctx.fillRect(x - 29 * s, y - 81 * s, 58 * s, 2);
        ctx.fillStyle = "#3a5268"; ctx.fillRect(x - 2 * s, y - 100 * s, 4 * s, 5 * s);
        break;
      }
      case "crate": {
        const s = pr.s * 22;
        ctx.fillStyle = "rgba(0, 0, 0, 0.3)"; ctx.fillRect(x + 3, y, s, 2.5);
        const cg = ctx.createLinearGradient(x, y - s, x + s, y);
        cg.addColorStop(0, "#20313f"); cg.addColorStop(1, "#0d1721");
        ctx.fillStyle = cg; ctx.fillRect(x, y - s, s, s);
        ctx.strokeStyle = "#0a1219"; ctx.lineWidth = 2; ctx.strokeRect(x, y - s, s, s);
        ctx.strokeStyle = "rgba(120, 170, 205, 0.35)"; ctx.lineWidth = 1.4;
        ctx.strokeRect(x + 3.5, y - s + 3.5, s - 7, s - 7);
        ctx.strokeStyle = "rgba(255, 209, 102, 0.5)"; ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.moveTo(x + 4, y - s + 4); ctx.lineTo(x + s - 4, y - 4); ctx.stroke();
        ctx.fillStyle = "rgba(255, 209, 102, 0.55)"; ctx.fillRect(x + s * 0.36, y - s * 0.36, s * 0.28, 2);
        break;
      }
      case "pipe": {
        const s = pr.s, len = 46 * s, th = 9 * s;
        ctx.fillStyle = "rgba(0, 0, 0, 0.28)"; ctx.fillRect(x + 2, y, len, 2.5);
        const pg = ctx.createLinearGradient(0, y - th, 0, y);
        pg.addColorStop(0, "#3b546b"); pg.addColorStop(0.4, "#1b2c3b"); pg.addColorStop(1, "#0a131c");
        ctx.fillStyle = pg; ctx.fillRect(x, y - th, len, th);
        ctx.fillStyle = "#0a1219"; ctx.fillRect(x - 2, y - th - 1.5, 5, th + 3); ctx.fillRect(x + len - 3, y - th - 1.5, 5, th + 3);
        ctx.fillStyle = "#2a3e50"; ctx.fillRect(x + 8 * s, y - th - 3, 5 * s, th + 4); ctx.fillRect(x + 33 * s, y - th - 3, 5 * s, th + 4);
        ctx.fillStyle = "rgba(170, 215, 240, 0.22)"; ctx.fillRect(x + 3, y - th + 1.4, len - 6, 1.4);
        break;
      }
      case "sign": {
        const w2 = pr.w, hue = pr.hue;
        const flicker = 0.72 + 0.28 * Math.sin(time * 2.2 + pr.x * 0.03);
        /* gantry legs */
        ctx.strokeStyle = "#1c2b38"; ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(x - w2 / 2 + 10, y); ctx.lineTo(x - w2 / 2 + 10, y - 108);
        ctx.moveTo(x + w2 / 2 - 10, y); ctx.lineTo(x + w2 / 2 - 10, y - 108);
        ctx.moveTo(x - w2 / 2 + 10, y - 60); ctx.lineTo(x + w2 / 2 - 10, y - 60);
        ctx.stroke();
        /* board */
        ctx.fillStyle = "#070f16"; ctx.fillRect(x - w2 / 2, y - 152, w2, 48);
        ctx.fillStyle = `hsla(${hue}, 70%, 55%, ${0.16 * flicker})`; ctx.fillRect(x - w2 / 2 + 2, y - 150, w2 - 4, 44);
        ctx.strokeStyle = `hsla(${hue}, 85%, 68%, ${0.95 * flicker})`; ctx.lineWidth = 2.2;
        ctx.strokeRect(x - w2 / 2, y - 152, w2, 48);
        /* abstract glyph bars */
        ctx.fillStyle = `hsla(${hue}, 90%, 76%, ${0.85 * flicker})`;
        const bars = Math.max(3, Math.floor(w2 / 34));
        for (let i = 0; i < bars; i += 1) {
          const bw = 10 + ((i * 7 + Math.floor(pr.x)) % 14);
          ctx.fillRect(x - w2 / 2 + 14 + i * ((w2 - 28) / bars), y - 138, bw, 7);
          ctx.fillRect(x - w2 / 2 + 14 + i * ((w2 - 28) / bars), y - 124, bw * 0.6, 3);
        }
        break;
      }
      case "tunnelMouth": {
        const x2 = pr.x2 + ox;
        ctx.fillStyle = "#0b141d"; ctx.fillRect(x2 - 4, y - 46, 8, y + oy - (y - 46));
        ctx.fillStyle = "rgba(255, 140, 60, 0.9)"; ctx.fillRect(x2 - 4, y - 46, 8, 4);
        ctx.fillStyle = "rgba(255, 170, 90, 0.55)";
        for (let i = 0; i < 3; i += 1) ctx.fillRect(x2 - 4, y - 32 + i * 12, 8, 3);
        break;
      }
      default: break;
    }
  }

  function pickupAura(ctx, x, y, rgb, r, a) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(${rgb}, ${a})`); g.addColorStop(1, `rgba(${rgb}, 0)`);
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  }

  function drawPickup(ctx, pk, ox, oy, time) {
    const bob = Math.sin(time * 2.4 + pk.x * 0.02) * 3;
    const x = pk.x + ox, y = pk.y + oy + bob;
    if (x < -50 || x > VIEW_W + 50) return;
    switch (pk.kind) {
      case "ammo": {
        pickupAura(ctx, x, y, "255, 200, 90", 26, 0.16);
        ctx.fillStyle = "rgba(0, 0, 0, 0.3)"; ctx.fillRect(x - 12, y + 9, 24, 3);
        ctx.fillStyle = "#0a121a"; rrect(ctx, x - 12, y - 9, 24, 17, 3); ctx.fill();
        const g = ctx.createLinearGradient(0, y - 8, 0, y + 7);
        g.addColorStop(0, "#ffe19a"); g.addColorStop(1, "#d99a2e");
        ctx.fillStyle = g; rrect(ctx, x - 10, y - 7, 20, 13, 2); ctx.fill();
        ctx.fillStyle = "#0a121a"; ctx.fillRect(x - 10, y - 1.5, 20, 3);
        ctx.fillStyle = "rgba(255, 245, 210, 0.6)"; ctx.fillRect(x - 8, y - 6, 16, 1.4);
        break;
      }
      case "heart": {
        const pulse = 0.75 + 0.25 * Math.sin(time * 5 + pk.x * 0.02);
        pickupAura(ctx, x, y - 1, "255, 60, 100", 24 * pulse, 0.22);
        ctx.save();
        ctx.shadowColor = "#ff2d55"; ctx.shadowBlur = 10;
        drawHeart(ctx, x, y - 1, "#ff3b60", 1.15);
        ctx.restore();
        ctx.fillStyle = "rgba(255, 210, 220, 0.7)";
        ctx.beginPath(); ctx.ellipse(x - 3, y - 4, 2, 1.4, -0.5, 0, Math.PI * 2); ctx.fill();
        break;
      }
      case "coin": {
        pickupAura(ctx, x, y, "255, 210, 100", 20, 0.18);
        const spin = Math.abs(Math.cos(time * 3 + pk.x * 0.01));
        ctx.save();
        ctx.translate(x, y);
        ctx.scale(Math.max(0.25, spin), 1);
        ctx.fillStyle = "#3b2c08"; ctx.beginPath(); ctx.arc(0, 0, 8.6, 0, Math.PI * 2); ctx.fill();
        const g = ctx.createLinearGradient(-8, -8, 8, 8);
        g.addColorStop(0, "#fff0b8"); g.addColorStop(0.5, "#ffd166"); g.addColorStop(1, "#b47f1e");
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, 6.8, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = "rgba(90, 60, 10, 0.7)"; ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.moveTo(0, -3.6); ctx.lineTo(0, 3.6); ctx.stroke();
        ctx.restore();
        break;
      }
      case "powerCube": {
        ctx.save();
        ctx.translate(x, y);
        const glow = 0.5 + 0.5 * Math.sin(time * 5);
        pickupAura(ctx, 0, 0, "255, 140, 60", 30, 0.2 + 0.1 * glow);
        ctx.rotate(time * 1.4);
        ctx.fillStyle = "#2b1306"; rrect(ctx, -10, -10, 20, 20, 3); ctx.fill();
        ctx.fillStyle = `rgba(255, 140, 60, ${0.55 + 0.3 * glow})`; rrect(ctx, -8, -8, 16, 16, 2); ctx.fill();
        ctx.fillStyle = `rgba(255, 240, 210, ${0.8 + 0.2 * glow})`; rrect(ctx, -3.5, -3.5, 7, 7, 1.5); ctx.fill();
        ctx.strokeStyle = `rgba(255, 200, 130, ${0.85})`; ctx.lineWidth = 1.8; rrect(ctx, -13, -13, 26, 26, 5); ctx.stroke();
        ctx.restore();
        break;
      }
      case "secret": {
        pickupAura(ctx, x, y, "77, 247, 255", 24, 0.2);
        ctx.save();
        ctx.translate(x, y); ctx.rotate(Math.PI / 4);
        ctx.strokeStyle = "rgba(120, 250, 255, 0.9)"; ctx.lineWidth = 2.2;
        ctx.strokeRect(-6, -6, 12, 12);
        ctx.fillStyle = "rgba(120, 250, 255, 0.85)"; ctx.fillRect(-2.2, -2.2, 4.4, 4.4);
        ctx.restore();
        break;
      }
      case "shield": {
        /* armor shard: cold cyan plate, one hit absorbed per shard */
        const pulse = 0.7 + 0.3 * Math.sin(time * 4.5 + pk.x * 0.03);
        pickupAura(ctx, x, y, "140, 240, 255", 26 * pulse, 0.24);
        ctx.save();
        ctx.translate(x, y);
        ctx.shadowColor = "#8fe9ff"; ctx.shadowBlur = 10;
        ctx.fillStyle = "#082430";
        ctx.beginPath();
        ctx.moveTo(0, -11); ctx.lineTo(9, -5); ctx.lineTo(9, 5); ctx.lineTo(0, 12); ctx.lineTo(-9, 5); ctx.lineTo(-9, -5);
        ctx.closePath(); ctx.fill();
        const sg = ctx.createLinearGradient(-8, -10, 8, 10);
        sg.addColorStop(0, "#e6fdff"); sg.addColorStop(0.45, "#70dcf4"); sg.addColorStop(1, "#1d7f9c");
        ctx.fillStyle = sg;
        ctx.beginPath();
        ctx.moveTo(0, -8); ctx.lineTo(6.4, -3.6); ctx.lineTo(6.4, 3.6); ctx.lineTo(0, 8.6); ctx.lineTo(-6.4, 3.6); ctx.lineTo(-6.4, -3.6);
        ctx.closePath(); ctx.fill();
        ctx.fillStyle = "rgba(255,255,255,0.75)";
        ctx.beginPath(); ctx.moveTo(0, -8); ctx.lineTo(0, 8.6); ctx.lineTo(-6.4, 3.6); ctx.lineTo(-6.4, -3.6); ctx.closePath(); ctx.fill();
        ctx.restore();
        break;
      }
      case "weapon": {
        /* weapon cache: compact gold-trimmed case with a rifle silhouette */
        pickupAura(ctx, x, y, "255, 190, 90", 28, 0.22);
        ctx.save();
        ctx.translate(x, y);
        ctx.fillStyle = "#0b1118"; rrect(ctx, -14, -10, 28, 20, 4); ctx.fill();
        const wg = ctx.createLinearGradient(0, -9, 0, 9);
        wg.addColorStop(0, "#ffe6ae"); wg.addColorStop(1, "#c88a24");
        ctx.fillStyle = wg; rrect(ctx, -12, -8, 24, 16, 3); ctx.fill();
        ctx.fillStyle = "#12202c";
        ctx.fillRect(-8, -2.4, 13, 3.2); ctx.fillRect(-2, 0.8, 3.4, 5); ctx.fillRect(-8, -1.4, 3.6, 4.6);
        ctx.fillStyle = "#4df7ff"; ctx.fillRect(2.5, -2.4, 3.4, 1.3);
        ctx.strokeStyle = "rgba(255, 245, 210, 0.7)"; ctx.lineWidth = 1.2; rrect(ctx, -14, -10, 28, 20, 4); ctx.stroke();
        ctx.restore();
        break;
      }
      default: break;
    }
  }

  function rrect(ctx, x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.lineTo(x + w - rr, y); ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
    ctx.lineTo(x + w, y + h - rr); ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
    ctx.lineTo(x + rr, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
    ctx.lineTo(x, y + rr); ctx.quadraticCurveTo(x, y, x + rr, y);
    ctx.closePath();
  }

  function drawHeart(ctx, x, y, color, s) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(x, y + 4 * s);
    ctx.bezierCurveTo(x - 9 * s, y - 3 * s, x - 5 * s, y - 9 * s, x, y - 4 * s);
    ctx.bezierCurveTo(x + 5 * s, y - 9 * s, x + 9 * s, y - 3 * s, x, y + 4 * s);
    ctx.fill();
  }

  function drawRain(ctx, cam, adaptive, quality) {
    const count = Math.floor((quality === "brokepc" ? 28 : quality === "low" ? 60 : quality === "balanced" ? 110 : 170) * adaptive);
    const wind = state.weather.wind;
    const t = state.time;
    ctx.strokeStyle = "rgba(140, 190, 220, 0.25)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 0; i < count; i += 1) {
      const seed = i * 7.13;
      const x = (seed * 137.5 + t * 420 * (0.5 + (i % 5) / 8) + wind * t * 60) % (VIEW_W + 120) - 60;
      const y = (seed * 311.7 + t * 900 * (0.6 + (i % 7) / 10)) % (VIEW_H + 40) - 20;
      const len = 9 + (i % 4) * 3;
      ctx.moveTo(x, y);
      ctx.lineTo(x - 2 - wind * 4, y + len);
    }
    ctx.stroke();
  }

  function drawBolt(ctx, cam) {
    const rng = mulberry32(state.boltSeed);
    ctx.strokeStyle = "rgba(220, 240, 255, 0.9)";
    ctx.lineWidth = 2.2;
    ctx.shadowColor = "#9fd8ff";
    ctx.shadowBlur = 12;
    ctx.beginPath();
    let x = 120 + rng() * 700, y = 0;
    ctx.moveTo(x, y);
    while (y < 300) {
      x += (rng() - 0.5) * 60;
      y += 40 + rng() * 40;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.shadowBlur = 0;
  }

  /* ================================================================== *
   * Public API
   * ================================================================== */
  NS.world = {
    version: "1.0.0",
    constants: { BASE_Y, VIEW_W, VIEW_H, CHECKPOINT_EVERY },
    state,
    beginRun, ensure, setDifficulty,
    platformsNear, groundAt, ceilingAt, supportAt, landingAt, propRects,
    wallsNear, wallMove,
    activePickups, takePickup, spawnDrop, drops: () => state.drops, checkpoints,
    setWeather, lightningStrike, startEnvEvent, eventStatus,
    hitProp, hitPropsNear, explodeBarrel,
    events: ENV_EVENTS, update, render, buildSkyline,
    /* test hook: deterministic regeneration check */
    sectionStream: () => state.sections.map((s) => ({ archetype: s.archetype, x: Math.round(s.x), width: Math.round(s.width) }))
  };
})();
