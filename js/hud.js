/* ==========================================================================
   FAULTLINE: REMADE 1.0.0 - hud.js  (2D ONLY - universal in-run HUD)
   One HUD controller for every 2D level, mode, modification and state:
   campaign, STORY MODE, SPEEDRUN, EXPERIMENTAL LAB and ULTIMATE CUSTOM ROOF.
   - compute() builds a small view model from LIVE game state (never from
     hardcoded values).
   - normalizeMeter() validates the meter object returned by modes.meterFor,
     so unknown or broken modification data hides the meter instead of
     showing junk.
   - apply() writes only values that changed (text / width / class caches):
     no per-frame rebuilds, no new event listeners, no duplicate counters.
   - Contextual pieces appear only when relevant: the defense bar only with
     ARMOR or a held shield, the power belt only with held power-ups, the
     boss bar only with a live Evil Twin, the mode meter only when meterFor
     returns valid data, the weather alert only during a hot (ion storm)
     event, status chips only while chilled / poisoned / in overdrive, and
     the timer only in SPEEDRUN (speedrun.js owns #speedRunHud, which this
     module lays out inside the same grid through the placement classes).
   - index.html is the only entry that loads this file. The 3D build
     (index3d.html) does not load it, and all HUD v2 CSS is scoped to
     #hud.hud2d, so the 3D HUD stays byte-for-byte unchanged.
   Exposed as window.FAULTLINE.hud.
   ========================================================================== */
"use strict";

(function () {
  const NS = (window.FAULTLINE = window.FAULTLINE || {});
  const VERSION = "1.0.0";

  const LIMITS = { text: 64, sub: 44, meter: 36, name: 20, slots: 2, statuses: 3 };
  const ROOT_ID = "hud";
  const ELEMENT_IDS = [
    "hud", "hpBar", "hpValue", "defenseRow", "armorLabel", "shieldBar", "shieldValue", "statusRow",
    "loopText", "modeLine", "worldEventLine", "bossHud", "bossName", "bossPct", "bossBar",
    "scoreText", "comboText", "weaponText", "ammoText", "reloadRow", "reloadBar", "powerBelt",
    "meterHud", "meterLabel", "meterBar", "meterText", "styleBar", "styleRank", "fpsReadout"
  ];

  /* ================================================================== *
   * Pure helpers - safe against unknown / incompatible modification data
   * ================================================================== */
  function num(value, fallback) {
    const n = typeof value === "number" ? value : Number(value);
    return Number.isFinite(n) ? n : fallback;
  }
  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
  function frac(value) { return clamp(num(value, 0), 0, 1); }
  function isOn(v) { return v === true || v === 1 || v === "1" || v === "on" || v === "true"; }
  function sanitize(value, max) {
    if (value === null || value === undefined) return "";
    const raw = String(value).replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
    const limit = Math.max(1, Math.floor(num(max, LIMITS.text)));
    if (raw.length <= limit) return raw;
    return raw.slice(0, limit - 1).replace(/\s+$/, "") + "…";
  }
  function safeColor(value) {
    return (typeof value === "string" && /^#[0-9a-fA-F]{3,8}$/.test(value)) ? value : "#3a4a58";
  }
  function quant(v) { return Math.round(frac(v) * 1000) / 10; } /* 0.1 % steps */

  /* meters from modes.meterFor(): { label, value, text, alert? } or null */
  function normalizeMeter(m) {
    if (!m || typeof m !== "object") return null;
    const value = Number(m.value);
    if (!Number.isFinite(value)) return null;
    return {
      label: sanitize(m.label, 18) || "METER",
      value: clamp(value, 0, 1),
      text: sanitize(m.text, LIMITS.meter),
      alert: isOn(m.alert)
    };
  }

  /* ================================================================== *
   * DOM bindings + write caches (nothing is written twice)
   * ================================================================== */
  const dom = {};
  const last = {};
  let bound = false;
  let visible = false;
  let acc = 0;
  const errSeen = {};

  function reportError(error) {
    const msg = sanitize(String((error && error.message) || error), 120);
    if (!msg || errSeen[msg]) return;
    errSeen[msg] = true;
    try {
      if (NS.diagnostics && NS.diagnostics.log) NS.diagnostics.log("HUD: " + msg, "warn");
    } catch (e) { /* diagnostics is optional here */ }
  }

  function lastClear() { for (const key of Object.keys(last)) delete last[key]; }

  function bind() {
    if (bound) return true;
    if (typeof document === "undefined" || !document.getElementById) return false;
    if (!document.getElementById(ROOT_ID)) return false;
    for (const id of ELEMENT_IDS) dom[id] = document.getElementById(id);
    dom.root = dom.hud;
    bound = true;
    lastClear();
    return true;
  }

  function txt(id, value) {
    const el = dom[id];
    if (!el) return;
    const s = value === null || value === undefined ? "" : String(value);
    if (last["t:" + id] === s) return;
    last["t:" + id] = s;
    if (el.textContent !== s) el.textContent = s;
  }
  function cls(id, name, on) {
    const el = dom[id];
    if (!el) return;
    const want = !!on;
    const key = "c:" + id + ":" + name;
    if (last[key] === want) return;
    last[key] = want;
    el.classList.toggle(name, want);
  }
  function show(id, on) { cls(id, "hidden", !on); }
  function width(id, value) {
    const el = dom[id];
    if (!el) return;
    const v = quant(value);
    const key = "w:" + id;
    if (last[key] === v) return;
    last[key] = v;
    el.style.width = v + "%";
  }

  /* ================================================================== *
   * View model - every value comes from the live game state
   * ================================================================== */
  function compute() {
    const G = NS.game;
    const gs = G && G.state;
    const p = G && G.player ? G.player() : null;
    if (!gs || !p) return null;

    /* ---- vitals ---- */
    const maxHp = Math.max(1, Math.round(num(p.maxHp, 100)));
    const hp = clamp(Math.round(num(p.hp, 0)), 0, maxHp);
    const hpFrac = clamp(hp / maxHp, 0, 1);
    const out = {
      hp: { value: `${hp}/${maxHp}`, frac: hpFrac, low: hpFrac <= 0.25 && !gs.dead }
    };

    const armor = clamp(Math.round(num(p.armor, 0)), 0, 3);
    const shieldHits = clamp(Math.round(num(p.shieldHits, 0)), 0, 7);
    if (armor > 0) out.defense = { label: "ARMOR", value: `${armor}/3`, frac: armor / 3 };
    else if (shieldHits > 0) out.defense = { label: "SHIELD", value: `${shieldHits}/7`, frac: shieldHits / 7 };
    else out.defense = null;

    const status = [];
    const slowT = num(p.slowT, 0);
    const poisonT = num(p.poisonT, 0);
    const overdrive = num(gs.overdrive, 0);
    const alwaysOverdrive = !!(gs.rules && gs.rules.alwaysOverdrive);
    if (slowT > 0.05) status.push({ tone: "warn", text: `CHILLED ${Math.ceil(slowT)}s` });
    if (poisonT > 0.05) status.push({ tone: "bad", text: `POISON ${Math.ceil(poisonT)}s` });
    if (overdrive > 0.05 && !alwaysOverdrive) status.push({ tone: "good", text: `OVERDRIVE ${Math.ceil(overdrive)}s` });
    out.status = status.slice(0, LIMITS.statuses);

    /* ---- score + combo (display value eases toward the real score) ---- */
    const target = Math.max(0, num(gs.score, 0));
    const shown = Math.max(0, num(gs.displayScore, target));
    const diff = target - shown;
    gs.displayScore = Math.abs(diff) < 0.6 ? target : shown + diff * 0.2;
    const combo = Math.max(0, Math.floor(num(gs.combo, 0)));
    out.score = {
      text: String(Math.round(gs.displayScore)),
      combo: combo > 1 ? `×${combo} COMBO` : ""
    };

    /* ---- weapon + ammo ---- */
    const weapons = (NS.combat && NS.combat.WEAPONS) || {};
    const wdef = (p.weapon && weapons[p.weapon] && typeof weapons[p.weapon] === "object") ? weapons[p.weapon] : null;
    const owned = Array.isArray(p.owned) ? p.owned : [];
    const slot = owned.indexOf(p.weapon);
    const wname = wdef && wdef.name ? sanitize(wdef.name, LIMITS.name).toUpperCase()
      : (sanitize(p.weapon || "WEAPON", 12).toUpperCase() || "WEAPON");
    out.weapon = { text: wname + (owned.length > 1 && slot >= 0 ? ` ${slot + 1}/${owned.length}` : "") };

    const bonus = (NS.profile && typeof NS.profile.bonus === "function") ? (NS.profile.bonus() || {}) : {};
    const ammoObj = (p.ammo && p.weapon && p.ammo[p.weapon] && typeof p.ammo[p.weapon] === "object") ? p.ammo[p.weapon] : null;
    const reloading = Math.max(0, num(p.reloading, 0));
    if (reloading > 0.001) {
      const total = wdef ? Math.max(0.05, num(wdef.reload, 1) * num(bonus.reloadMult, 1)) : 1;
      out.ammo = { text: "RLD", low: false, reload: { frac: clamp(1 - reloading / total, 0, 1) } };
    } else if (ammoObj) {
      const mag = Math.max(0, Math.round(num(ammoObj.mag, 0)));
      const reserveRaw = ammoObj.reserve;
      const reserve = (reserveRaw === Infinity || reserveRaw === "inf") ? "∞" : String(Math.max(0, Math.round(num(reserveRaw, 0))));
      const magMax = Math.max(1, Math.round(num(wdef && wdef.mag, 1) * num(bonus.magMult, 1)));
      out.ammo = { text: `${mag}/${reserve}`, low: mag <= Math.max(1, Math.ceil(magMax * 0.2)), reload: null };
    } else {
      out.ammo = { text: "—", low: false, reload: null };
    }

    /* ---- power-up belt: only held slots are listed ---- */
    const belt = NS.profile && NS.profile.belt ? NS.profile.belt : null;
    const slots = [];
    if (belt && typeof belt.slots === "function" && typeof belt.selectedIndex === "function") {
      try {
        const raw = belt.slots() || [];
        const sel = belt.selectedIndex();
        const max = Math.min(LIMITS.slots, Math.max(0, Math.floor(num(belt.MAX, LIMITS.slots))));
        for (let i = 0; i < max && i < raw.length; i += 1) {
          const it = raw[i];
          if (!it) continue;
          slots.push({
            key: String(i + 1),
            name: sanitize(it.name || it.id || "ITEM", 14).toUpperCase(),
            color: safeColor(it.color),
            active: i === sel
          });
        }
      } catch (error) { reportError(error); }
    }
    out.belt = slots;

    /* ---- context title: mode / story objective / campaign loop ---- */
    const modeId = (typeof gs.modeId === "string" && gs.modeId) ? gs.modeId : null;
    let title = "";
    let sub = "";
    if (modeId) {
      let meta = null;
      try { meta = (NS.modes && NS.modes.meta) ? NS.modes.meta(modeId) : null; } catch (error) { reportError(error); }
      const name = sanitize(meta && meta.name ? meta.name : modeId, 28).toUpperCase() || "LAB";
      title = name;
      const line = sanitize(meta && meta.hudLine ? meta.hudLine : "", LIMITS.sub).toUpperCase();
      if (line && line !== name && name.indexOf(line) < 0) sub = line;
    } else if (gs.storySession !== null && gs.storySession !== undefined) {
      const idx = Math.max(0, Math.floor(num(gs.storySession, 0)));
      let sess = null;
      try { sess = (NS.story && NS.story.session) ? NS.story.session(idx) : null; } catch (error) { reportError(error); }
      const stitle = sess && sess.title ? sanitize(sess.title, 24).toUpperCase() : "";
      title = `STORY ${idx + 1}/10` + (stitle ? ` · ${stitle}` : "");
      sub = "DEFEAT THE EVIL TWIN";
    } else {
      title = `LOOP ${Math.max(1, Math.floor(num(gs.loop, 1)))}`;
      /* THE VAULT trial: short goal line under the loop counter */
      if (gs.campaignChallenge && NS.vault && NS.vault.hudSub) {
        try { sub = NS.vault.hudSub(gs.campaignChallenge, gs) || ""; } catch (error) { reportError(error); }
      }
    }
    out.context = { title: sanitize(title, 40), sub: sanitize(sub, LIMITS.sub) };

    /* ---- temporary weather alert: only hot (ion storm) events ---- */
    let alert = "";
    try {
      const w = NS.world;
      const ev = w && w.state && w.state.envEvent ? w.state.envEvent : null;
      if (ev && ev.hot && w.eventStatus) {
        const st = w.eventStatus();
        if (st && st.text) alert = sanitize(String(st.text).replace(/^WEATHER:\s*/i, ""), 36);
      }
    } catch (error) { reportError(error); }
    out.alert = { show: !!alert, text: alert };

    /* ---- boss bar: only while a live Evil Twin exists ---- */
    const b = gs.boss;
    const bmax = b ? num(b.maxHp, 0) : 0;
    if (b && !b.dead && bmax > 0) {
      const bfrac = clamp(num(b.hp, 0) / bmax, 0, 1);
      let name = (b.twin || b.role === "twin" || !b.role) ? "EVIL TWIN" : sanitize(b.role, 14).toUpperCase();
      if (modeId === "twinGauntlet" && gs.modeState) {
        const wave = clamp(Math.round(num(gs.modeState.wave, 1)), 1, 3);
        name = `EVIL TWIN ${wave}/3`;
      }
      out.boss = { name: sanitize(name, 20), frac: bfrac, pct: `${Math.ceil(bfrac * 100)}%` };
    } else out.boss = null;

    /* ---- mode meter: validated data from modes.meterFor() ---- */
    let meter = null;
    if (modeId && NS.modes && NS.modes.meterFor) {
      try { meter = normalizeMeter(NS.modes.meterFor(modeId, gs.modeState || {})); } catch (error) { reportError(error); }
    }
    out.meter = meter;

    /* ---- style + overdrive rank ---- */
    const rankRaw = sanitize(gs.styleRank || "D", 2).toUpperCase();
    out.style = {
      frac: clamp(num(gs.style, 0) / 100, 0, 1),
      rank: overdrive > 0 ? "O" : (/^[A-Z]$/.test(rankRaw) ? rankRaw : "D"),
      overdrive: overdrive > 0
    };

    /* ---- FPS readout (same condition as the F3 toggle) ---- */
    const E = NS.engine;
    out.fps = !!(E && ((E.settings && E.settings.perfOverlay) || (E.perf && E.perf.showFps)));

    return out;
  }

  /* ================================================================== *
   * Apply the view model - only changed values touch the DOM
   * ================================================================== */
  function apply(m) {
    if (!m) return;

    txt("hpValue", m.hp.value);
    cls("hpValue", "low", m.hp.low);
    cls("hud", "hp-low", m.hp.low);
    width("hpBar", m.hp.frac);
    show("defenseRow", !!m.defense);
    if (m.defense) {
      txt("armorLabel", m.defense.label);
      txt("shieldValue", m.defense.value);
      width("shieldBar", m.defense.frac);
    }

    const statusSig = m.status.map((s) => `${s.tone}:${s.text}`).join("|");
    show("statusRow", m.status.length > 0);
    if (last.statusSig !== statusSig) {
      last.statusSig = statusSig;
      dom.statusRow.textContent = "";
      for (const s of m.status) {
        const chip = document.createElement("span");
        chip.className = "hud-chip " + s.tone;
        chip.textContent = s.text;
        dom.statusRow.appendChild(chip);
      }
    }

    txt("loopText", m.context.title);
    txt("modeLine", m.context.sub);
    show("modeLine", !!m.context.sub);
    txt("worldEventLine", m.alert.text);
    show("worldEventLine", m.alert.show);

    show("bossHud", !!m.boss);
    if (m.boss) {
      txt("bossName", m.boss.name);
      txt("bossPct", m.boss.pct);
      width("bossBar", m.boss.frac);
    }

    txt("scoreText", m.score.text);
    txt("comboText", m.score.combo);
    show("comboText", !!m.score.combo);

    txt("weaponText", m.weapon.text);
    txt("ammoText", m.ammo.text);
    cls("ammoText", "low", m.ammo.low);
    show("reloadRow", !!m.ammo.reload);
    if (m.ammo.reload) width("reloadBar", m.ammo.reload.frac);

    const beltSig = m.belt.map((s) => `${s.key}:${s.name}:${s.color}:${s.active ? 1 : 0}`).join("|");
    show("powerBelt", m.belt.length > 0);
    if (last.beltSig !== beltSig) {
      last.beltSig = beltSig;
      dom.powerBelt.textContent = "";
      for (const s of m.belt) {
        const slot = document.createElement("div");
        slot.className = "pb-slot" + (s.active ? " active" : "");
        slot.style.setProperty("--pb", s.color);
        const key = document.createElement("span");
        key.className = "pb-key";
        key.textContent = s.key;
        const name = document.createElement("span");
        name.className = "pb-name";
        name.textContent = s.name;
        slot.appendChild(key);
        slot.appendChild(name);
        dom.powerBelt.appendChild(slot);
      }
    }

    const meter = m.meter;
    show("meterHud", !!meter);
    cls("meterHud", "alert", !!(meter && meter.alert));
    if (meter) {
      txt("meterLabel", meter.label);
      txt("meterText", meter.text);
      width("meterBar", meter.value);
    }

    width("styleBar", m.style.frac);
    txt("styleRank", m.style.rank);
    cls("styleRank", "overdrive", m.style.overdrive);

    show("fpsReadout", m.fps);
  }

  /* ================================================================== *
   * Public API
   * ================================================================== */
  /* update(true) runs now; update(false) runs at 20 Hz inside the 60 Hz loop */
  function update(force) {
    if (!bound && !bind()) return null;
    if (!force) {
      acc += 1;
      if (acc % 4 !== 0) return null;
    }
    let model = null;
    try { model = compute(); } catch (error) { reportError(error); return null; }
    if (model) {
      try { apply(model); } catch (error) { reportError(error); }
    }
    return model;
  }

  /* shell.js shows / hides the HUD on run start, death, loop clear, menu */
  function setVisible(on) {
    visible = !!on;
    if (!bind()) return;
    lastClear();
    dom.root.classList.toggle("hidden", !visible);
    if (visible) update(true);
  }

  function refresh() { lastClear(); return update(true); }
  function reset() { lastClear(); }

  NS.hud = {
    version: VERSION,
    LIMITS,
    update, setVisible, refresh, reset,
    isVisible: () => visible,
    compute, normalizeMeter,
    sanitizeText: sanitize
  };
})();
