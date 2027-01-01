/* ==========================================================================
   FAULTLINE: REMADE 1.0.0 - modes.js
   The Experimental Lab: eleven rule-bent remixes of the run. Each mode has
   its own rules hook, per-frame mechanics, visual treatment, optional
   per-mode settings and SEPARATE records (fl3:lab.<id> storage keys) -
   an experiment can never touch the campaign save. The game harness
   wraps every tick in try/catch, so a crashing experiment returns you
   to the lab menu with the error captured, while the stable game runs on.
   Metadata mirrors data/modes.json (the launcher verifies parity).
   Exposed as window.FAULTLINE.modes.
   ========================================================================== */
"use strict";

(function () {
  const NS = (window.FAULTLINE = window.FAULTLINE || {});
  const clamp = NS.engine.clamp;
  const lerp = NS.engine.lerp;

  /* ================================================================== *
   * Mode registry. `meta` is also the source for data/modes.json.
   * ================================================================== */
  const MODES = [
    {
      id: "gravityWell", name: "GRAVITY WELL", accent: "#9b8cff",
      tagline: "Gravity at a fraction - long arcs everywhere. The city floats.",
      hudLine: "GRAVITY 40%",
      settings: [
        { key: "gravityPct", type: "range", def: 40, min: 20, max: 60, step: 5, label: "GRAVITY %" }
      ]
    },
    {
      id: "bulletTimeDuel", name: "BULLET TIME DUEL", accent: "#ffd166",
      tagline: "Time crawls when incoming fire is close. Kills refill the meter.",
      hudLine: "DUEL",
      settings: []
    },
    {
      id: "rushdownRoyale", name: "RUSHDOWN ROYALE", accent: "#ff5d78",
      tagline: "Double spawn pressure, -25% enemy HP, x1.5 score, timed run.",
      hudLine: "TIMED",
      settings: [
        { key: "duration", type: "enum", def: 120, options: [90, 120, 180], label: "DURATION (s)" }
      ]
    },
    {
      id: "mirrorMatch", name: "MIRROR MATCH", accent: "#7ef9ff",
      tagline: "Enemies mirror your trigger rhythm with sharp accuracy.",
      hudLine: "MIRROR",
      settings: []
    },
    {
      id: "zeroGDrift", name: "ZERO-G DRIFT", accent: "#cfe8f5",
      tagline: "Airborne gravity nearly off, ice friction - momentum is king.",
      hudLine: "DRIFT",
      settings: []
    },
    {
      id: "glassSky", name: "GLASS SKY", accent: "#bfefff",
      tagline: "Rooftops shatter shortly after you step on them. Keep moving.",
      hudLine: "GLASS",
      settings: [
        { key: "shatterDelay", type: "range", def: 0.45, min: 0.25, max: 1.0, step: 0.05, label: "SHATTER DELAY (s)" }
      ]
    },
    {
      id: "stormRun", name: "STORM RUN", accent: "#8fb8d8",
      tagline: "Thunderstorm: rain, wind gusts and telegraphed lightning strikes.",
      hudLine: "STORM",
      settings: [
        { key: "strikes", type: "enum", def: "normal", options: ["calm", "normal", "furious"], label: "STRIKE RATE" }
      ]
    },
    {
      id: "voidDeck", name: "VOID DECK", accent: "#9fb4c4",
      tagline: "Darkness. Your flashlight (T) cuts a cone; muzzle flashes widen the glow.",
      hudLine: "VOID",
      settings: [
        { key: "lightRadius", type: "range", def: 190, min: 120, max: 300, step: 10, label: "LIGHT RADIUS" }
      ]
    },
    {
      id: "blackout", name: "BLACKOUT", accent: "#cfe8f5",
      tagline: "Total blackout. The city is pitch dark until you switch on your flashlight (T).",
      hudLine: "BLACKOUT · T = LIGHT",
      settings: []
    },
    {
      id: "twinGauntlet", name: "TWIN GAUNTLET", accent: "#ff2d55",
      tagline: "Boss gauntlet: three Evil Twins, each locked to a different tactic mirror.",
      hudLine: "GAUNTLET",
      settings: []
    },
    {
      id: "overdrive", name: "OVERDRIVE", accent: "#ff7a30",
      tagline: "Overdrive never expires. Heat rises with your style - and so does the city.",
      hudLine: "OVERDRIVE",
      settings: []
    }
  ];

  const BY_ID = {};
  for (const m of MODES) BY_ID[m.id] = m;

  /* ULTIMATE CUSTOM ROOF (js/custom.js) is a 2D run mode with its own menu
     screen and its own unlock. It is NOT part of the Experimental Lab list:
     modes only supply its rules (customLevels for combat.js / game.js) and
     the HUD meta (name + hudLine). */
  const CUSTOM_META = {
    id: "customRoof", name: "CUSTOM ROOF", accent: "#ffb347",
    tagline: "Set every enemy from level 1 to 99 and start your own night.",
    hudLine: "CUSTOM NIGHT · BEAT THE EVIL TWIN", settings: []
  };

  /* ================================================================== *
   * Records (isolated per-mode storage)
   * ================================================================== */
  function recordKey(id) { return `lab.${id}`; }

  function records(id) {
    const rec = NS.engine.storageGet(recordKey(id), null);
    if (rec && typeof rec === "object") return rec;
    return { best: 0, plays: 0, kills: 0, bestTime: null };
  }

  function reportResult(id, stats) {
    const prev = records(id);
    const next = {
      best: Math.max(prev.best || 0, stats.score || 0),
      plays: (prev.plays || 0) + 1,
      kills: Math.max(prev.kills || 0, stats.kills || 0),
      bestTime: stats.time && (!prev.bestTime || stats.time < prev.bestTime) ? stats.time : prev.bestTime
    };
    NS.engine.storageSet(recordKey(id), next);
    return { record: next, isNewBest: (stats.score || 0) > (prev.best || 0) };
  }

  /* ================================================================== *
   * Rules (consumed by game.js / combat.js on run start)
   * ================================================================== */
  function rulesFor(id, settings) {
    if (id === "customRoof") {
      /* levels come from the launch settings; pause-menu RESTART RUN re-enters
         without settings, so fall back to the saved CUSTOM ROOF levels. */
      const levels = (settings && settings.levels) || (NS.custom && NS.custom.levels ? NS.custom.levels() : {});
      const pressure = NS.combat && NS.combat.customPressure ? NS.combat.customPressure(levels) : 0;
      return { customRoof: true, customLevels: levels, customPressure: pressure };
    }
    const s = settings || {};
    switch (id) {
      case "gravityWell":
        return { gravityMult: clamp((s.gravityPct === undefined ? 40 : s.gravityPct) / 100, 0.15, 0.75), jumpMult: 0.9, weather: {} };
      case "bulletTimeDuel":
        return { timeDuel: true, scoreMult: 1.1 };
      case "rushdownRoyale":
        return { spawnMult: 2, hpMult: 0.75, scoreMult: 1.5, timed: s.duration || 120 };
      case "mirrorMatch":
        return { mirrorRhythm: true, scoreMult: 1.2 };
      case "zeroGDrift":
        return { gravityMult: 0.14, iceFriction: true, jumpMult: 0.7, airDrift: true };
      case "glassSky":
        return { glass: true, scoreMult: 1.15 };
      case "stormRun":
        return { rain: true, weather: { lightning: true, wind: 40 }, storm: s.strikes || "normal" };
      case "voidDeck":
        return { darkness: s.lightRadius || 190, darkMode: "void", scoreMult: 1.1 };
      case "blackout":
        return { darkMode: "blackout", flashlightRequired: true, scoreMult: 1.25 };
      case "twinGauntlet":
        return { gauntlet: true, spawnMult: 0.4, scoreMult: 1.2 };
      case "overdrive":
        return { speedMult: 1.15, fireRateMult: 1.25, scoreMult: 1.1, alwaysOverdrive: true };
      default:
        return {};
    }
  }

  /* ================================================================== *
   * Per-mode runtime state + tick
   * ================================================================== */
  function onEnter(id, modeState, settings) {
    const s = settings || {};
    const rules = rulesFor(id, settings);
    switch (id) {
      case "bulletTimeDuel":
        modeState.meter = 1;
        modeState.slowed = false;
        NS.combat.state.mirrorRhythm = false;
        break;
      case "rushdownRoyale":
        modeState.timeLeft = rules.timed;
        modeState.total = rules.timed; /* HUD TIME meter fraction = timeLeft / total */
        break;
      case "mirrorMatch": {
        modeState.lastShotAt = 0;
        modeState.rhythmSeen = 0;
        const p = NS.game.player();
        p.triggerRhythm = () => { modeState.lastShotAt = performance.now(); };
        NS.combat.state.mirrorRhythm = true;
        break;
      }
      case "glassSky":
        modeState.glass = new Map();  /* platform -> timer */
        modeState.shatterDelay = s.shatterDelay === undefined ? 0.45 : s.shatterDelay;
        break;
      case "stormRun": {
        modeState.strikeTimer = 2.5;
        modeState.warned = [];
        modeState.rate = { calm: 7, normal: 4.5, furious: 2.6 }[rules.storm || "normal"];
        NS.world.setWeather({ rain: true, lightning: true, wind: 40 });
        break;
      }
      case "voidDeck":
        modeState.lightRadius = rules.darkness;
        modeState.lightPulse = 0;
        break;
      case "blackout":
        /* the level starts pitch black: the flashlight (T) is off until you use it */
        if (NS.game && NS.game.player) NS.game.player().flashlight = false;
        modeState.lightPulse = 0;
        break;
      case "twinGauntlet":
        modeState.wave = 0;
        modeState.tactics = ["gun", "slide", "air"];
        NS.game.state.phase = "boss";
        break;
      case "overdrive":
        NS.game.state.overdrive = 8;
        modeState.heat = 0;
        break;
      default: break;
    }
  }

  function tick(id, ms, dt, ctx) {
    const game = NS.game.state;
    const player = ctx.player;
    switch (id) {
      case "bulletTimeDuel": {
        /* close incoming fire slows time; kills refill the meter */
        let nearest = 1e9;
        for (const b of NS.combat.state.bullets) {
          if (b.friendly) continue;
          const d = Math.hypot(b.x - player.x, b.y - (player.y - 30));
          if (d < nearest) nearest = d;
        }
        const wantSlow = nearest < 150 && ms.meter > 0.02;
        ms.slowed = wantSlow;
        if (wantSlow) ms.meter = Math.max(0, ms.meter - dt * 0.16);
        else ms.meter = Math.min(1, ms.meter + dt * 0.06);
        break;
      }
      case "rushdownRoyale": {
        ms.timeLeft -= dt;
        if (ms.timeLeft <= 0) {
          ms.timeLeft = 0;
          NS.game.damagePlayer(999, 1); /* time out = run over */
        }
        break;
      }
      case "mirrorMatch": {
        /* rhythm memory decays; mirrored shooters stay sharp */
        ms.rhythmSeen = Math.max(0, ms.rhythmSeen - dt);
        if (performance.now() - ms.lastShotAt < 90 && ms.lastShotAt) ms.rhythmSeen = 1;
        break;
      }
      case "glassSky": {
        const plat = NS.world.supportAt(player.x, player.y + 2, 12);
        if (plat && player.onGround && !plat.glassBroken) {
          if (!ms.glass.has(plat)) ms.glass.set(plat, ms.shatterDelay);
        }
        for (const [p, timer] of ms.glass) {
          const left = timer - dt;
          if (left <= 0 && !p.glassBroken) {
            p.glassBroken = true;
            NS.combat.spawnFx("impact", p.x0 + (p.x1 - p.x0) * Math.random(), p.y, 1.4, "#bfefff");
            NS.audio.sfx("glass", { minInterval: 70 });
            ms.glass.delete(p);
          } else {
            ms.glass.set(p, left);
          }
        }
        break;
      }
      case "stormRun": {
        ms.strikeTimer -= dt;
        if (ms.strikeTimer <= 0) {
          ms.strikeTimer = ms.rate + Math.random() * ms.rate;
          const x = player.x + (Math.random() - 0.5) * 620;
          ms.warned.push({ x, t: 1.15, struck: false });
        }
        for (const w of ms.warned) {
          w.t -= dt;
          if (w.t <= 0 && !w.struck) {
            w.struck = true;
            NS.world.lightningStrike();
            if (Math.abs(player.x - w.x) < 46 && player.onGround) {
              NS.game.damagePlayer(18, Math.sign(player.x - w.x) || 1);
            }
          }
        }
        ms.warned = ms.warned.filter((w) => w.t > -0.3);
        break;
      }
      case "voidDeck": {
        /* muzzle flashes push the light out */
        let firing = false;
        for (const f of NS.combat.state.fx) {
          if (f.kind === "muzzle" && f.life > 0.05) { firing = true; break; }
        }
        ms.lightPulse = clamp(ms.lightPulse + (firing ? dt * 6 : -dt * 2), 0, 1);
        break;
      }
      case "twinGauntlet": {
        const boss = game.boss;
        if (!boss || boss.dead) {
          if (ms.wave < 3) {
            const tactic = ms.tactics[ms.wave];
            const b = NS.combat.spawnEnemy("twin", player.x + 560, NS.world.constants.BASE_Y - 40, {
              hpMult: 0.75 + ms.wave * 0.35, loop: 1
            });
            b.tactic = tactic;
            b.twin = true;
            b.mimic = 1.2;
            game.boss = b;
            ms.wave += 1;
            NS.audio.sfx("bossSpawn");
            NS.diagnostics.announce(`TWIN ${ms.wave}/3 - MIRRORS: ${tactic.toUpperCase()}`);
          } else if (game.phase !== "clear") {
            game.phase = "clear";
            if (NS.shell && NS.shell.onLoopClear) NS.shell.onLoopClear(NS.game.runStats());
          }
        }
        break;
      }
      case "overdrive": {
        game.overdrive = 8; /* never expires */
        ms.heat = clamp((ms.heat || 0) + dt * 0.05 * (1 + game.style / 50), 0, 1);
        break;
      }
      default: break;
    }
  }

  /* ================================================================== *
   * Time scales
   * ================================================================== */
  function timeScaleFor(id, ms, ctx) {
    if (id === "bulletTimeDuel") {
      return ms.slowed ? 0.35 : 1;
    }
    return 1;
  }

  function playerScaleFor(id, ms) {
    if (id === "bulletTimeDuel") {
      return ms.slowed ? 0.8 : 1; /* you move a little faster than the world */
    }
    return 1;
  }

  /* ================================================================== *
   * HUD meter
   * ================================================================== */
  /* HUD meter contract (js/hud.js validates every field):
     { label, value 0..1, text, alert? } or null when the mode needs no
     meter. Unknown modes return null, so the HUD never shows an empty meter;
     broken data from a future/unstable mod is rejected by normalizeMeter(). */
  function meterFor(id, ms) {
    const m = ms || {};
    switch (id) {
      case "bulletTimeDuel":
        return { label: "FOCUS", value: clamp(Number(m.meter) || 0, 0, 1), text: m.slowed ? "SLOW-MO" : "READY" };
      case "rushdownRoyale": {
        const total = Math.max(1, Number(m.total) || 120);
        const left = Math.max(0, Number(m.timeLeft) || 0);
        return { label: "TIME", value: clamp(left / total, 0, 1), text: `${Math.ceil(left)}s`, alert: left <= 10 };
      }
      case "stormRun": {
        const rate = Math.max(0.1, Number(m.rate) || 4.5);
        const timer = Math.max(0, Number(m.strikeTimer) || 0);
        return { label: "STORM", value: 1 - clamp(timer / rate, 0, 1), text: timer < 1 ? "STRIKE" : "", alert: timer < 1 };
      }
      case "overdrive":
        return { label: "HEAT", value: clamp(Number(m.heat) || 0, 0, 1), text: m.heat > 0.8 ? "CRITICAL" : "RISING", alert: m.heat > 0.8 };
      case "glassSky": {
        /* real countdown of the glass under the player's feet */
        const delay = Math.max(0.05, Number(m.shatterDelay) || 0.45);
        let left = null;
        if (m.glass && typeof m.glass.forEach === "function") {
          m.glass.forEach((t) => { const v = Number(t); if (Number.isFinite(v) && (left === null || v < left)) left = v; });
        }
        if (left === null) return { label: "GLASS", value: 1, text: "KEEP MOVING" };
        const frac = clamp(left / delay, 0, 1);
        return { label: "GLASS", value: frac, text: `${Math.max(0, left).toFixed(1)}s`, alert: frac <= 0.34 };
      }
      case "voidDeck": {
        const p = NS.game && NS.game.player ? NS.game.player() : null;
        return { label: "LIGHT", value: 0.5 + clamp(Number(m.lightPulse) || 0, 0, 1) * 0.5, text: p && p.flashlight ? "TORCH ON" : "T = TORCH" };
      }
      case "blackout": {
        const p = NS.game && NS.game.player ? NS.game.player() : null;
        const on = !!(p && p.flashlight);
        return { label: "TORCH", value: on ? 1 : 0.04, text: on ? "ON" : "PRESS T", alert: !on };
      }
      case "twinGauntlet": {
        const wave = clamp(Math.round(Number(m.wave) || 0), 0, 3);
        const boss = NS.game && NS.game.state ? NS.game.state.boss : null;
        const tactic = (boss && boss.tactic ? String(boss.tactic) : ((m.tactics && m.tactics[Math.max(0, wave - 1)]) || "")).toUpperCase();
        return { label: "TWIN", value: wave / 3, text: wave > 0 ? `${wave}/3${tactic ? " · " + tactic : ""}` : "INCOMING" };
      }
      case "customRoof": {
        const gs = NS.game && NS.game.state ? NS.game.state : null;
        const rules = gs && gs.rules ? gs.rules : {};
        const levels = rules.customLevels || {};
        const twinLv = clamp(Math.round(Number(levels.twin) || 1), 1, 99);
        const pressure = clamp(Number(rules.customPressure) || 0, 0, 1);
        const escorts = NS.combat && NS.combat.customEscorts ? NS.combat.customEscorts(twinLv) : 0;
        return {
          label: "NIGHT", value: pressure,
          text: `TWIN LV ${twinLv}${escorts > 0 ? ` · ESCORTS ${escorts}` : ""}`,
          alert: pressure >= 0.75
        };
      }
      default:
        return null;
    }
  }

  /* ================================================================== *
   * Visual overlays (drawn after the scene, before HUD DOM)
   * ================================================================== */
  function overlayFor(id, ms, ctx, time) {
    const W2 = 960, H2 = 540;
    const game = NS.game.state;
    const player = NS.game.player();
    switch (id) {
      case "gravityWell": {
        const g = ctx.createLinearGradient(0, 0, 0, H2);
        g.addColorStop(0, "rgba(155, 140, 255, 0.10)");
        g.addColorStop(1, "rgba(155, 140, 255, 0.02)");
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, W2, H2);
        break;
      }
      case "bulletTimeDuel": {
        if (ms.slowed) {
          ctx.fillStyle = "rgba(255, 209, 102, 0.06)";
          ctx.fillRect(0, 0, W2, H2);
          const g = ctx.createRadialGradient(W2 / 2, H2 / 2, H2 * 0.3, W2 / 2, H2 / 2, H2 * 0.8);
          g.addColorStop(0, "rgba(0,0,0,0)");
          g.addColorStop(1, "rgba(30, 24, 10, 0.35)");
          ctx.fillStyle = g;
          ctx.fillRect(0, 0, W2, H2);
        }
        break;
      }
      case "rushdownRoyale": {
        const danger = clamp(1 - ms.timeLeft / 15, 0, 1);
        if (ms.timeLeft < 15) {
          const a = 0.12 + 0.08 * Math.sin(time * 8) * danger;
          const g = ctx.createRadialGradient(W2 / 2, H2 / 2, H2 * 0.32, W2 / 2, H2 / 2, H2 * 0.8);
          g.addColorStop(0, "rgba(255, 45, 85, 0)");
          g.addColorStop(1, `rgba(255, 45, 85, ${a})`);
          ctx.fillStyle = g;
          ctx.fillRect(0, 0, W2, H2);
        }
        break;
      }
      case "mirrorMatch": {
        /* vertical shimmer bands */
        ctx.save();
        ctx.globalAlpha = 0.05 + 0.04 * Math.sin(time * 3);
        ctx.fillStyle = "#7ef9ff";
        for (let i = 0; i < 4; i += 1) {
          const x = ((time * 40 + i * 260) % (W2 + 200)) - 100;
          ctx.fillRect(x, 0, 34, H2);
        }
        ctx.restore();
        break;
      }
      case "zeroGDrift": {
        ctx.fillStyle = "rgba(4, 10, 18, 0.16)";
        ctx.fillRect(0, 0, W2, H2);
        /* drifting star specks */
        ctx.fillStyle = "rgba(207, 232, 245, 0.5)";
        for (let i = 0; i < 26; i += 1) {
          const x = (i * 467.4 + time * 12 * (1 + (i % 3))) % W2;
          const y = (i * 211.3 + time * 6) % H2;
          ctx.fillRect(x, y, 1.6, 1.6);
        }
        break;
      }
      case "glassSky": {
        /* faint cold cast + cracks appear in world rendering */
        ctx.fillStyle = "rgba(191, 239, 255, 0.05)";
        ctx.fillRect(0, 0, W2, H2);
        break;
      }
      case "stormRun": {
        ctx.fillStyle = "rgba(10, 18, 28, 0.22)";
        ctx.fillRect(0, 0, W2, H2);
        /* strike warnings: telegraph columns */
        const cam = game.camera;
        for (const w of ms.warned) {
          const sx = w.x - cam.x;
          if (sx < -60 || sx > W2 + 60) continue;
          const a = clamp(1 - w.t, 0, 1);
          ctx.fillStyle = `rgba(159, 216, 255, ${0.05 + a * 0.1})`;
          ctx.fillRect(sx - 46, 0, 92, H2);
          ctx.strokeStyle = `rgba(200, 230, 255, ${0.2 + a * 0.5})`;
          ctx.setLineDash([8, 8]);
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.moveTo(sx - 46, 0); ctx.lineTo(sx - 46, H2);
          ctx.moveTo(sx + 46, 0); ctx.lineTo(sx + 46, H2);
          ctx.stroke();
          ctx.setLineDash([]);
        }
        break;
      }
      case "voidDeck": {
        /* The dark layer itself (darkness + flashlight cone + muzzle pulse) is
           drawn by game.js drawDarkness(); here only a thin cool vignette. */
        const g = ctx.createRadialGradient(W2 / 2, H2 / 2, H2 * 0.42, W2 / 2, H2 / 2, H2 * 0.86);
        g.addColorStop(0, "rgba(0,0,0,0)");
        g.addColorStop(1, "rgba(0,4,10,0.34)");
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, W2, H2);
        break;
      }
      case "blackout": {
        /* torch on = soft lens vignette; the dark layer lives in game.js */
        if (player.flashlight) {
          const g = ctx.createRadialGradient(W2 / 2, H2 / 2, H2 * 0.46, W2 / 2, H2 / 2, H2 * 0.9);
          g.addColorStop(0, "rgba(0,0,0,0)");
          g.addColorStop(1, "rgba(0,0,0,0.30)");
          ctx.fillStyle = g;
          ctx.fillRect(0, 0, W2, H2);
        }
        break;
      }
      case "twinGauntlet": {
        ctx.fillStyle = "rgba(30, 4, 10, 0.10)";
        ctx.fillRect(0, 0, W2, H2);
        break;
      }
      case "overdrive": {
        const heat = ms.heat || 0;
        const g = ctx.createLinearGradient(0, 0, 0, H2);
        g.addColorStop(0, `rgba(255, 122, 48, ${0.05 + heat * 0.08})`);
        g.addColorStop(1, `rgba(255, 122, 48, ${0.02 + heat * 0.04})`);
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, W2, H2);
        /* heat shimmer edges */
        ctx.strokeStyle = `rgba(255, 209, 102, ${0.1 + heat * 0.2})`;
        ctx.lineWidth = 2;
        ctx.strokeRect(1, 1, W2 - 2, H2 - 2);
        break;
      }
      default: break;
    }
  }

  /* ================================================================== *
   * Public API
   * ================================================================== */
  NS.modes = {
    version: "1.0.0",
    list: () => MODES.slice(),
    meta: (id) => BY_ID[id] || (id === "customRoof" ? CUSTOM_META : null),
    rulesFor, onEnter, tick,
    timeScaleFor, playerScaleFor, meterFor, overlayFor,
    records, reportResult,
    settingsSchema: (id) => (BY_ID[id] ? BY_ID[id].settings.slice() : []),
    /* serialized metadata for data/modes.json parity + lab menu (file:// safe) */
    metadataJson: () => JSON.stringify(MODES.map((m) => ({
      id: m.id, name: m.name, accent: m.accent, tagline: m.tagline, hudLine: m.hudLine,
      settings: m.settings
    })), null, 2)
  };
})();
