/* ==========================================================================
   FAULTLINE: REMADE 1.0.0 - vault.js  (2D ONLY - THE VAULT, SECRET DLC)
   A hidden reward. Nothing about it is shown anywhere in the game until the
   player beats ULTIMATE CUSTOM ROOF with EVERY ONE of the 17 enemy roles at
   level 99 (the MAX CHAOS night, beat the EVIL TWIN).

   Once unlocked the vault gives:
     1. 20 extra challenges on the campaign ("vault trials"): each trial
        starts a normal RUN THE CITY run with one twist (rules merged into
        the campaign rules) and one goal checked when the EVIL TWIN falls.
     2. THE FAULTLINE BOOK: a 5-page lore book that can be opened any time
        from the vault.
     3. 3 secret gifts (toggle on/off in the SECRETS tab):
          - GILDED RUNNER  : gold hero suit in every run (2D).
          - AURORA NIGHT   : golden aurora + warm moon on the 2D menu.
          - ARCHIVIST AEGIS: start every run with one ARMOR shard.

   Storage lives in the profile (profile.state().secret); this module only
   reads and writes it through NS.profile.unlockArchive / completeTrial /
   setVaultCosmetic, so RESET ALL PROGRESS clears the vault with the rest.
   The vault screens and the menu button are created in the DOM only after
   the unlock, so nothing of the surprise is visible before it is earned.
   index.html is the only entry that loads this file.
   Exposed as window.FAULTLINE.vault.
   ========================================================================== */
"use strict";

(function () {
  const NS = (window.FAULTLINE = window.FAULTLINE || {});
  const VERSION = "1.0.0";
  const MAX_LEVEL = 99;
  const $ = (id) => (typeof document !== "undefined" ? document.getElementById(id) : null);
  const esc = (s) => String(s == null ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

  /* Same 17 roles and order as js/custom.js / combat.ROLES. */
  const ROLE_ORDER = [
    "rusher", "suppressor", "guard", "sniper", "drone", "elite", "twin",
    "pyro", "cryo", "toxin", "arc", "bulwark", "medic", "jet", "bomber",
    "marksman", "juggernaut"
  ];

  /* ================================================================== *
   * 20 extra campaign challenges (vault trials)\n   * ================================================================== */
  /* Each trial: twist (rules merged into the campaign run), goal text and
     the machine check `need` used on loop clear. Supported checks:
     loops (clear this loop number), timeMax (seconds, final loop), killsMin,
     weakspotsMin, maxDamage (HP lost in the final loop). */
  const TRIALS = [
    { id: "c01", name: "FIRST CONTACT", twist: "Standard campaign rules.", goal: "Clear loop 1 with at least 12 kills.", rules: {}, need: { killsMin: 12 } },
    { id: "c02", name: "AGAINST THE CLOCK", twist: "Standard campaign rules.", goal: "Clear loop 1 in 120 seconds or less.", rules: {}, need: { timeMax: 120 } },
    { id: "c03", name: "UNTOUCHED", twist: "Standard campaign rules.", goal: "Clear loop 1 without losing any HP. Armor and shields may absorb hits.", rules: {}, need: { maxDamage: 0 } },
    { id: "c04", name: "RAIN RUN", twist: "Heavy rain and gusting wind.", goal: "Clear loop 1 in 120 seconds or less.", rules: { rain: true, weather: { wind: 25 } }, need: { timeMax: 120 } },
    { id: "c05", name: "LOW ROOF", twist: "Gravity 50%, slightly weaker jumps.", goal: "Clear loop 1 with at least 15 kills.", rules: { gravityMult: 0.5, jumpMult: 0.9 }, need: { killsMin: 15 } },
    { id: "c06", name: "SPRINT", twist: "You move 25% faster.", goal: "Clear loop 1 in 100 seconds or less.", rules: { speedMult: 1.25 }, need: { timeMax: 100 } },
    { id: "c07", name: "SWARM", twist: "Twice the spawns, enemies at 75% HP.", goal: "Clear loop 1 with at least 30 kills.", rules: { spawnMult: 2, hpMult: 0.75 }, need: { killsMin: 30 } },
    { id: "c08", name: "IRON SKINS", twist: "Enemy health +80%.", goal: "Clear loop 1.", rules: { hpMult: 1.8 }, need: {} },
    { id: "c09", name: "QUICK HANDS", twist: "Your fire rate +50%, you move 10% faster.", goal: "Clear loop 1 in 90 seconds or less.", rules: { fireRateMult: 1.5, speedMult: 1.1 }, need: { timeMax: 90 } },
    { id: "c10", name: "DARK ROOF", twist: "The city is dark. Your flashlight (T) cuts a cone.", goal: "Clear loop 1.", rules: { darkMode: "void", darkness: 170 }, need: {} },
    { id: "c11", name: "TOTAL BLACKOUT", twist: "The city is pitch dark and your flashlight (T) starts OFF.", goal: "Clear loop 1.", rules: { darkMode: "blackout", flashlightRequired: true }, need: {} },
    { id: "c12", name: "OVERDRIVE", twist: "Overdrive never expires.", goal: "Clear loop 1 with at least 20 kills.", rules: { overdriveLock: true }, need: { killsMin: 20 } },
    { id: "c13", name: "STORM FRONT", twist: "Thunderstorm: rain, wind and lightning.", goal: "Clear loop 1 with at least 15 kills.", rules: { rain: true, weather: { lightning: true, wind: 40 } }, need: { killsMin: 15 } },
    { id: "c14", name: "FEATHERWEIGHT", twist: "Gravity 60%, jumps +15%, you move 15% faster.", goal: "Clear loop 1 in 95 seconds or less.", rules: { gravityMult: 0.6, jumpMult: 1.15, speedMult: 1.15 }, need: { timeMax: 95 } },
    { id: "c15", name: "ICE ROOF", twist: "Ice friction: the roofs are slippery.", goal: "Clear loop 1 in 130 seconds or less.", rules: { iceFriction: true }, need: { timeMax: 130 } },
    { id: "c16", name: "DOUBLE OR NOTHING", twist: "Spawns +60%, enemy health +40%.", goal: "Clear loop 1 with at least 24 kills.", rules: { spawnMult: 1.6, hpMult: 1.4 }, need: { killsMin: 24 } },
    { id: "c17", name: "HEAD HUNTER", twist: "Standard campaign rules.", goal: "Land at least 12 weak-spot hits, then clear loop 1.", rules: {}, need: { weakspotsMin: 12 } },
    { id: "c18", name: "ECHO OF THE FALL", twist: "Standard campaign rules.", goal: "Clear loop 2. Press NEXT LOOP after loop 1.", rules: {}, need: { loops: 2 } },
    { id: "c19", name: "SECOND WIND", twist: "Heavy rain, spawns +50%.", goal: "Clear loop 2 with at least 20 kills in that loop.", rules: { rain: true, spawnMult: 1.5 }, need: { loops: 2, killsMin: 20 } },
    { id: "c20", name: "NIGHT'S EDGE", twist: "Enemy health +60%, spawns +40%, your fire rate +20%.", goal: "Clear loop 2 with at least 20 kills in 150 seconds or less.", rules: { hpMult: 1.6, spawnMult: 1.4, fireRateMult: 1.2 }, need: { loops: 2, killsMin: 20, timeMax: 150 } }
  ];

  /* ================================================================== *
   * THE FAULTLINE BOOK - 5 pages of lore\n   * ================================================================== */
  const PAGES = [
    {
      kicker: "PAGE 1 · THE CITY AND THE CRACK",
      title: "WHAT IS FAULTLINE?",
      body: [
        "FAULTLINE is the name of the city that broke its promise. Long before the Syndicate raised its towers, the ground under the coast split along one long crack - the fault line - and the sea came up through it. The rich moved to the high ground and built upward. The poor stayed on the roofs. In time the roofs became streets.",
        "Now the city is a chain of rooftops above a drowned lower town: water towers, antennas, cranes and neon signs hanging over a dark tide. The Syndicate owns the skyline and rents it back by the hour. Mercs hold every roof. And somewhere under the storm the crack still moves. That is why every district is a roof, and why nobody in this city ever looks down."
      ],
      footer: "FROM THE VAULT · THE CITY BEFORE THE FALL"
    },
    {
      kicker: "PAGE 2 · WHAT HAPPENED",
      title: "THE FALL",
      body: [
        "On the night of the storm a pod came out of orbit burning. It broke apart over the rooftops and dropped a single passenger: XEN-7, a living weapon grown far away and sent to end the Syndicate's orbital eye. The crash cracked a roof and scattered pieces across three districts. The pod's hull peeled open and wrapped itself around its passenger as a pressure suit. That is the cyan armor. The ship that carried you here became your shell.",
        "The Syndicate reached the crater before dawn. It found no body - only a piece of shed skin and a dead relay. It took the skin to a lab under the central spire. It should have burned it. Instead it found a buyer: itself."
      ],
      footer: "THE CRASH SITE IS NOW ROOF ZERO"
    },
    {
      kicker: "PAGE 3 · THE ENEMY WITH YOUR FACE",
      title: "THE SYNDICATE AND THE TWIN",
      body: [
        "The Syndicate began as a salvage company after the flood. It learned that fear is cheaper than law. It built the orbital eye to watch every roof, it hired mercs by the hundred, and it numbered its soldiers from 1 to 99 - 1 is slow and weak, 99 is fast, strong and merciless. The number is the merc's whole rank.",
        "From the stolen skin the Syndicate grew a copy of XEN-7. The EVIL TWIN wears your suit, carries your face and studies your habits. If you shoot, it shoots. If you slide, it slides. It waits at the end of every loop and it learns a little more each time you beat it. It is not a monster. It is a mirror with a payroll."
      ],
      footer: "ROLE 17 OF 17 · THE BOSS OF EVERY LOOP"
    },
    {
      kicker: "PAGE 4 · WHY THE NIGHT REPEATS",
      title: "THE LOOP AND THE BEACON",
      body: [
        "The orbital eye does more than watch. It holds the city in a lock: when the twin falls, the eye rebuilds the district ahead, moves the storm and wakes the twin again. That is a loop. Every loop the mercs come back stronger and the twin comes back smarter. The city is not endless. It is a circle the Syndicate keeps buying.",
        "XEN-7 built an extraction beacon from the pod's antenna to call the mother ship home. The beacon only answers to a complete run: good score, strong style, a high rank. Style lives in movement - jumps, dashes, mantles, takedowns - and it feeds the overdrive reactor. Ten story sessions record how the suit, the scarf, the grav glove, the first gun and the beacon came together. The tenth is still out of reach: the orbital eye watches every roof you cross."
      ],
      footer: "STYLE IS THE KEY · OVERDRIVE IS THE ENGINE"
    },
    {
      kicker: "PAGE 5 · WHAT THE VAULT KEEPS",
      title: "THE NINETY-NINTH FREQUENCY",
      body: [
        "When the Syndicate numbered its soldiers it gave them a ceiling: 99. It never asked what happens when one pair of hands beats a whole roof where every merc stands at 99. The answer is kept in this vault. A night like that overloads the eye's lock for one clean second, and in that second the city's hidden records fall open.",
        "The records are these pages, twenty trials made from the pieces of the broken lock, and three gifts the Syndicate could never number: the GILDED RUNNER suit, the AURORA over the rooftops and the ARCHIVIST'S AEGIS. Read the book any time. Run the trials. The fault line is still moving. Now you know why."
      ],
      footer: "YOU BEAT THE NIGHT AT 99 · THE VAULT IS YOURS"
    }
  ];

  /* ================================================================== *
   * 3 secret gifts\n   * ================================================================== */
  const SECRETS = [
    { id: "gilded", name: "GILDED RUNNER", tag: "SUIT", desc: "A gold-white suit recovered from the vault. XEN-7 wears it in every 2D run while this is on." },
    { id: "aurora", name: "AURORA NIGHT", tag: "SKY", desc: "A rare golden aurora and a warm moon over the city. Changes the 2D menu backdrop while this is on." },
    { id: "aegis", name: "ARCHIVIST'S AEGIS", tag: "PERK", desc: "An armored vault plate. Every run starts with one ARMOR shard that absorbs the first hit." }
  ];

  const ui = {
    tab: "trials", bookPage: 0, built: false, bound: false,
    resultTrial: null, resultNext: null, resultKind: null
  };

  function byId(id) {
    const key = String(id || "");
    for (const t of TRIALS) if (t.id === key) return t;
    return null;
  }
  function trialIndex(id) {
    const key = String(id || "");
    for (let i = 0; i < TRIALS.length; i += 1) if (TRIALS[i].id === key) return i;
    return -1;
  }
  function pad2(n) { return String(n).padStart(2, "0"); }
  function fmtTime(sec) {
    const t = Math.max(0, Number(sec) || 0);
    const m = Math.floor(t / 60), s = Math.floor(t % 60);
    return `${m}:${pad2(s)}`;
  }

  /* ================================================================== *
   * Unlock + state\n   * ================================================================== */
  function profileState() {
    try {
      if (NS.profile && NS.profile.state) return NS.profile.state();
    } catch (error) { /* ignore */ }
    return null;
  }
  function secret() {
    const st = profileState();
    return st && st.secret ? st.secret : null;
  }
  function unlocked() {
    if (NS.profile && typeof NS.profile.isUnlocked === "function") {
      try { return !!NS.profile.isUnlocked("dlc"); } catch (error) { return false; }
    }
    const s = secret();
    return !!(s && s.dlc);
  }
  function cosmetics() {
    const s = secret();
    return s && s.cosmetics ? s.cosmetics : null;
  }
  function gildedActive() { return unlocked() && !!(cosmetics() && cosmetics().gilded); }
  function auroraActive() { return unlocked() && !!(cosmetics() && cosmetics().aurora); }
  function aegisActive() { return unlocked() && !!(cosmetics() && cosmetics().aegis); }
  function heroColor() { return gildedActive() ? "#ffd166" : "#4df7ff"; }

  function isMaxed(levels) {
    if (!levels || typeof levels !== "object") return false;
    for (const role of ROLE_ORDER) {
      if (Math.round(Number(levels[role])) !== MAX_LEVEL) return false;
    }
    return true;
  }

  /* Called by js/custom.js when a custom night is cleared with the levels that
     were actually used for that run. Returns true only when the vault opens
     for the first time. */
  function unlockFromNight(levels) {
    if (!isMaxed(levels)) return false;
    if (!NS.profile || typeof NS.profile.unlockArchive !== "function") return false;
    let res = null;
    try { res = NS.profile.unlockArchive(); } catch (error) { res = null; }
    syncMenu();
    return !!(res && res.fresh);
  }

  /* ================================================================== *
   * Trial rules + goals (consumed by js/game.js / js/shell.js / js/hud.js)\n   * ================================================================== */
  function rulesFor(id) {
    const t = byId(id);
    if (!t || !t.rules) return {};
    return Object.assign({}, t.rules);
  }

  function meets(need, stats) {
    const n = need || {};
    const s = stats || {};
    const loop = Math.max(1, Math.round(Number(s.loop) || 1));
    if (n.loops && loop < n.loops) return false;
    if (n.timeMax !== undefined && (Number(s.time) || 0) > n.timeMax) return false;
    if (n.killsMin !== undefined && (Number(s.kills) || 0) < n.killsMin) return false;
    if (n.weakspotsMin !== undefined && (Number(s.weakspots) || 0) < n.weakspotsMin) return false;
    if (n.maxDamage !== undefined && (Number(s.damageTaken) || 0) > n.maxDamage) return false;
    return true;
  }

  function completed() {
    const s = secret();
    const out = {};
    if (s && s.trials) {
      for (const t of TRIALS) if (s.trials[t.id]) out[t.id] = true;
    }
    return out;
  }
  function clearedCount() {
    const done = completed();
    let n = 0;
    for (const t of TRIALS) if (done[t.id]) n += 1;
    return n;
  }
  function nextIncomplete(afterIndex) {
    const done = completed();
    const len = TRIALS.length;
    for (let k = 1; k < len; k += 1) {
      const i = (afterIndex + k) % len;
      if (i === afterIndex) continue;
      if (!done[TRIALS[i].id]) return TRIALS[i].id;
    }
    return null;
  }

  /* Short HUD sub-line for an active trial (campaign loop title stays LOOP n). */
  function hudSub(id, gs) {
    const t = byId(id);
    if (!t) return "";
    const g = gs || {};
    const n = trialIndex(id) + 1;
    const need = t.need || {};
    const loop = Math.max(1, Math.round(Number(g.loop) || 1));
    let extra = "CLEAR LOOP 1";
    if (need.loops && loop < need.loops) extra = `LOOP ${loop}/${need.loops}`;
    else if (need.killsMin !== undefined) extra = `KILLS ${Math.min(Math.floor(Number(g.kills) || 0), need.killsMin)}/${need.killsMin}`;
    else if (need.timeMax !== undefined) extra = `${fmtTime(Math.max(0, need.timeMax - (Number(g.runTime) || 0)))} LEFT`;
    else if (need.weakspotsMin !== undefined) extra = `WEAK SPOTS ${Math.min(Math.floor(Number(g.weakspots) || 0), need.weakspotsMin)}/${need.weakspotsMin}`;
    else if (need.maxDamage !== undefined) extra = (Number(g.damageTaken) || 0) > 0 ? "HP LOST" : "NO DAMAGE";
    return `TRIAL ${pad2(n)}/20 · ${extra}`;
  }

  function deathLine(id) {
    const t = byId(id);
    if (!t) return "";
    return `TRIAL ${pad2(trialIndex(id) + 1)}/20 · ${t.name} · NOT CLEARED`;
  }

  /* ================================================================== *
   * Starting a trial + loop-clear handling\n   * ================================================================== */
  function startTrial(id) {
    if (!unlocked()) return false;
    const t = byId(id);
    if (!t || !NS.shell || typeof NS.shell.launchGame !== "function") return false;
    hideScreens();
    ui.resultTrial = null;
    ui.resultNext = null;
    ui.resultKind = null;
    if (NS.audio && NS.audio.sfx) NS.audio.sfx("uiAccept");
    if (NS.diagnostics) NS.diagnostics.announce(`VAULT TRIAL ${pad2(trialIndex(id) + 1)}/20 - ${t.name}`);
    NS.shell.launchGame({ challengeId: t.id, seed: (Date.now() ^ (Math.random() * 1e9)) >>> 0 });
    return true;
  }

  /* Called from js/shell.js onLoopClear. Returns true when the trial run
     ends here (complete or failed). Returns false when the trial needs more
     loops, so the normal intermission / NEXT LOOP flow continues. */
  function onLoopClear(stats) {
    const s = stats || {};
    const t = byId(s.challenge);
    if (!t || !unlocked()) return false;
    const loop = Math.max(1, Math.round(Number(s.loop) || 1));
    const need = t.need || {};
    if (need.loops && loop < need.loops) return false;
    const done = meets(need, s);
    let res = null;
    if (done && NS.profile && typeof NS.profile.completeTrial === "function") {
      try { res = NS.profile.completeTrial(t.id); } catch (error) { res = null; }
    }
    if (NS.game && typeof NS.game.stopRun === "function") NS.game.stopRun();
    showTrialResult(t, done, s, res);
    return true;
  }

  function showTrialResult(trial, done, stats, res) {
    if (!ensureDom()) return;
    const s = stats || {};
    const idx = trialIndex(trial.id);
    const cleared = clearedCount();
    const fresh = !!(res && res.fresh);
    const xp = res && res.xp ? res.xp : 0;
    ui.resultKind = "trial";
    ui.resultTrial = trial.id;
    ui.resultNext = done ? nextIncomplete(idx) : null;
    const title = $("vaultResultTitle");
    if (title) title.textContent = done ? "TRIAL CLEARED" : "TRIAL FAILED";
    const body = $("vaultResultBody");
    if (body) {
      const note = done
        ? (fresh ? `Trial cleared for the first time. +${xp} XP. TRIALS CLEARED ${cleared}/20.` : `Trial cleared again. TRIALS CLEARED ${cleared}/20.`)
        : ((trial.need && trial.need.loops && (Number(s.loop) || 1) < trial.need.loops)
          ? "The goal was not met. For a loop trial, press NEXT LOOP after clearing loop 1."
          : "The goal was not met on this run. Run the trial again or pick another one.");
      body.innerHTML = `
        <div class="vault-result-kicker">TRIAL ${pad2(idx + 1)}/20 · ${esc(trial.name)}</div>
        <div class="vault-result-goal ${done ? "ok" : "fail"}">${done ? "✓" : "✗"} ${esc(trial.goal)}</div>
        <div class="vault-result-twist"><b>TWIST:</b> ${esc(trial.twist)}</div>
        <div class="vault-result-stats">
          <div>SCORE <span>${Math.round(Number(s.score) || 0).toLocaleString()}</span>${fresh ? ' <span class="newbest">FIRST CLEAR</span>' : ""}</div>
          <div>KILLS <span>${Number(s.kills) || 0}</span> · WEAK SPOTS <span>${Number(s.weakspots) || 0}</span> · HP LOST <span>${Math.round(Number(s.damageTaken) || 0)}</span></div>
          <div>LOOP <span>${Number(s.loop) || 1}</span> · TIME <span>${fmtTime(s.time)}</span></div>
        </div>
        <p class="menu-hint">${esc(note)}</p>`;
    }
    const actions = $("vaultResultActions");
    if (actions) {
      let html = "";
      if (done && ui.resultNext) html += `<button type="button" class="menu-btn primary" data-result="next">NEXT TRIAL →</button>`;
      html += `<button type="button" class="menu-btn${done ? "" : " primary"}" data-result="retry">${done ? "RUN AGAIN" : "RETRY TRIAL"}</button>`;
      html += `<button type="button" class="menu-btn" data-result="vault">← BACK TO THE VAULT</button>`;
      html += `<button type="button" class="menu-btn" data-result="menu">MAIN MENU</button>`;
      actions.innerHTML = html;
    }
    if (NS.shell && typeof NS.shell.showScreen === "function") NS.shell.showScreen("vaultResultScreen");
    else { const sc = $("vaultResultScreen"); if (sc) sc.classList.remove("hidden"); }
    if (NS.audio) {
      if (NS.audio.music) NS.audio.music("vault");
      if (NS.audio.sfx) NS.audio.sfx(done ? "uiAccept" : "uiBack");
    }
    if (NS.diagnostics) NS.diagnostics.announce(done ? `VAULT TRIAL CLEARED - ${trial.name} (${cleared}/20)` : `VAULT TRIAL FAILED - ${trial.name}`);
  }

  /* Secret DLC reveal: shown once, at the moment the 99 night is cleared. */
  function showUnlock(res, stats) {
    if (!ensureDom()) return;
    ui.resultKind = "unlock";
    ui.resultTrial = null;
    ui.resultNext = null;
    const title = $("vaultResultTitle");
    if (title) title.textContent = "SECRET UNLOCKED";
    const s = stats || {};
    const body = $("vaultResultBody");
    if (body) {
      body.innerHTML = `
        <div class="vault-reveal-kicker">EVERY ENEMY AT LEVEL 99 · NIGHT CLEARED</div>
        <p class="vault-reveal-lead">The night at 99 overloaded the orbital eye's lock, and the city's hidden records fell open. <b>THE VAULT</b> is yours - a secret DLC with three rewards:</p>
        <div class="vault-reveal-grid">
          <div class="vault-reveal-item"><span class="vault-reveal-num">01</span><b>20 EXTRA CAMPAIGN TRIALS</b><p>Twenty new challenges on RUN THE CITY. Each trial adds one twist and one goal. Beat the EVIL TWIN to clear it.</p></div>
          <div class="vault-reveal-item"><span class="vault-reveal-num">02</span><b>THE FAULTLINE BOOK</b><p>A 5-page lore book: what FAULTLINE is, what happened, the Syndicate, the EVIL TWIN, the loop and the ninety-ninth frequency. Open it any time.</p></div>
          <div class="vault-reveal-item"><span class="vault-reveal-num">03</span><b>3 SECRET GIFTS</b><p>GILDED RUNNER (gold suit), AURORA NIGHT (golden menu sky) and the ARCHIVIST'S AEGIS (start every run with one ARMOR shard).</p></div>
        </div>
        <div class="vault-result-stats">
          <div>NIGHT SCORE <span>${Math.round(Number(s.score) || 0).toLocaleString()}</span> · KILLS <span>${Number(s.kills) || 0}</span> · TIME <span>${fmtTime(s.time)}</span></div>
        </div>
        <p class="menu-hint">A new button, <b>THE VAULT · SECRET DLC</b>, is now in the main menu. The surprise is no longer a secret.</p>`;
    }
    const actions = $("vaultResultActions");
    if (actions) {
      actions.innerHTML = `<button type="button" class="menu-btn primary" data-result="openvault">OPEN THE VAULT</button>
        <button type="button" class="menu-btn" data-result="menu">MAIN MENU</button>`;
    }
    if (NS.shell && typeof NS.shell.showScreen === "function") NS.shell.showScreen("vaultResultScreen");
    else { const sc = $("vaultResultScreen"); if (sc) sc.classList.remove("hidden"); }
    syncMenu();
    if (NS.audio) {
      if (NS.audio.music) NS.audio.music("vault");
      if (NS.audio.sfx) { NS.audio.sfx("uiAccept"); window.setTimeout(() => { try { NS.audio.sfx("overdrive"); } catch (e) { /* ignore */ } }, 220); }
    }
    if (NS.diagnostics) NS.diagnostics.announce("SECRET DLC UNLOCKED - THE VAULT");
  }

  /* ================================================================== *
   * DOM: vault screen, result screen, menu button\n   * ================================================================== */
  function ensureDom() {
    if (ui.built) return true;
    if (typeof document === "undefined" || !document.body || !document.createElement) return false;
    const scr = document.createElement("div");
    scr.id = "vaultScreen";
    scr.className = "screen hidden";
    scr.innerHTML = `
      <div class="panel vault-panel">
        <div class="panel-head">
          <h2 class="panel-title vault-title-main">THE VAULT</h2>
          <button type="button" class="panel-close" id="btnVaultClose">← MENU</button>
        </div>
        <p class="menu-hint dim vault-lead">Secret DLC. Earned by beating ULTIMATE CUSTOM ROOF with every enemy at level 99. Twenty extra campaign trials, a 5-page lore book and 3 secret gifts - all yours.</p>
        <div class="vault-tabs" role="tablist">
          <button type="button" class="menu-btn vault-tab" data-vault-tab="trials" role="tab">TRIALS <span id="vaultTrialCount">0/20</span></button>
          <button type="button" class="menu-btn vault-tab" data-vault-tab="book" role="tab">LORE BOOK</button>
          <button type="button" class="menu-btn vault-tab" data-vault-tab="secrets" role="tab">SECRETS <span>3</span></button>
        </div>
        <div id="vaultBody" class="vault-body"></div>
      </div>`;
    document.body.appendChild(scr);

    const res = document.createElement("div");
    res.id = "vaultResultScreen";
    res.className = "screen hidden";
    res.innerHTML = `
      <div class="panel vault-result-panel">
        <h2 class="panel-title vault-title-main" id="vaultResultTitle">TRIAL</h2>
        <div id="vaultResultBody" class="vault-result-body"></div>
        <nav class="menu-buttons compact" id="vaultResultActions"></nav>
      </div>`;
    document.body.appendChild(res);

    const closeBtn = $("btnVaultClose");
    if (closeBtn) closeBtn.addEventListener("click", () => {
      closeScreens();
      if (NS.shell && NS.shell.enterMenu) NS.shell.enterMenu();
    });
    scr.addEventListener("click", (ev) => {
      const tabBtn = ev.target && ev.target.closest ? ev.target.closest("[data-vault-tab]") : null;
      if (tabBtn) { setTab(tabBtn.getAttribute("data-vault-tab")); return; }
      const start = ev.target && ev.target.closest ? ev.target.closest("[data-trial-start]") : null;
      if (start) { startTrial(start.getAttribute("data-trial-start")); return; }
      const prev = ev.target && ev.target.closest ? ev.target.closest("[data-book-prev]") : null;
      if (prev) { if (!prev.disabled) turnPage(-1); return; }
      const next = ev.target && ev.target.closest ? ev.target.closest("[data-book-next]") : null;
      if (next) { if (!next.disabled) turnPage(1); return; }
      const dot = ev.target && ev.target.closest ? ev.target.closest("[data-book-page]") : null;
      if (dot) { turnPage(0, Number(dot.getAttribute("data-book-page"))); return; }
      const tog = ev.target && ev.target.closest ? ev.target.closest("[data-secret-toggle]") : null;
      if (tog) { toggleSecret(tog.getAttribute("data-secret-toggle")); return; }
    });
    res.addEventListener("click", (ev) => {
      const b = ev.target && ev.target.closest ? ev.target.closest("[data-result]") : null;
      if (!b) return;
      onResultAction(b.getAttribute("data-result"));
    });
    document.addEventListener("keydown", (ev) => {
      if (!isOpen() || ui.tab !== "book") return;
      if (ev.key === "ArrowLeft") { if (ev.preventDefault) ev.preventDefault(); turnPage(-1); }
      else if (ev.key === "ArrowRight") { if (ev.preventDefault) ev.preventDefault(); turnPage(1); }
    });
    ui.built = true;
    return true;
  }

  function onResultAction(action) {
    if (action === "next" && ui.resultNext) { startTrial(ui.resultNext); return; }
    if (action === "retry" && ui.resultTrial) { startTrial(ui.resultTrial); return; }
    if (action === "vault" || action === "openvault") { open("trials"); return; }
    if (action === "menu") {
      closeScreens();
      if (NS.shell && NS.shell.enterMenu) NS.shell.enterMenu();
    }
  }

  /* Adds the menu button only when the vault is unlocked; removes it again
     when progress is reset. Called from profile.refreshMenu and shell. */
  function syncMenu() {
    if (typeof document === "undefined" || !document.body) return;
    if (!unlocked()) {
      const btn = $("btnVault");
      if (btn && btn.parentNode) btn.parentNode.removeChild(btn);
      closeScreens();
      return;
    }
    if ($("btnVault")) return;
    const anchor = $("btnCustom");
    if (!anchor || !anchor.parentNode) return;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.id = "btnVault";
    btn.className = "menu-btn vault-btn";
    btn.title = "THE VAULT - secret DLC rewards: 20 campaign trials, the 5-page FAULTLINE book and 3 secret gifts";
    btn.textContent = "THE VAULT  ·  SECRET DLC";
    btn.addEventListener("click", () => { open(); });
    anchor.parentNode.insertBefore(btn, anchor.nextSibling);
  }

  function hideScreens() {
    for (const id of ["vaultScreen", "vaultResultScreen"]) {
      const node = $(id);
      if (node) node.classList.add("hidden");
    }
  }
  function closeScreens() {
    hideScreens();
    ui.resultTrial = null;
    ui.resultNext = null;
    ui.resultKind = null;
  }
  function close() { closeScreens(); }
  function isOpen() {
    const s = $("vaultScreen");
    return !!(s && !s.classList.contains("hidden"));
  }
  function isResultOpen() {
    const s = $("vaultResultScreen");
    return !!(s && !s.classList.contains("hidden"));
  }

  function open(tab) {
    if (!unlocked()) return false;
    if (!ensureDom()) return false;
    syncMenu();
    if (tab === "trials" || tab === "book" || tab === "secrets") ui.tab = tab;
    if (NS.shell && typeof NS.shell.showScreen === "function") NS.shell.showScreen("vaultScreen");
    else { hideScreens(); const s = $("vaultScreen"); if (s) s.classList.remove("hidden"); }
    render();
    if (NS.audio) {
      if (NS.audio.music) NS.audio.music("vault");
      if (NS.audio.sfx) NS.audio.sfx("uiClick");
    }
    return true;
  }

  /* Esc from shell.handleGlobalKeys: result -> vault, vault -> menu. */
  function onEscape() {
    if (isResultOpen()) { open("trials"); return; }
    closeScreens();
    if (NS.shell && NS.shell.enterMenu) NS.shell.enterMenu();
  }

  /* ================================================================== *
   * Tabs + rendering\n   * ================================================================== */
  function setTab(tab) {
    if (tab !== "trials" && tab !== "book" && tab !== "secrets") return false;
    ui.tab = tab;
    render();
    if (NS.audio && NS.audio.sfx) NS.audio.sfx("uiClick", { minInterval: 60 });
    return true;
  }

  function render() {
    if (!ui.built || !isOpen()) return;
    const body = $("vaultBody");
    if (!body) return;
    const tabs = document.querySelectorAll("[data-vault-tab]");
    for (let i = 0; i < tabs.length; i += 1) {
      const el = tabs[i];
      el.classList.toggle("active", el.getAttribute("data-vault-tab") === ui.tab);
      el.setAttribute("aria-selected", el.getAttribute("data-vault-tab") === ui.tab ? "true" : "false");
    }
    const cnt = $("vaultTrialCount");
    if (cnt) cnt.textContent = `${clearedCount()}/20`;
    if (ui.tab === "book") renderBook(body);
    else if (ui.tab === "secrets") renderSecrets(body);
    else renderTrials(body);
  }

  function renderTrials(body) {
    const done = completed();
    const count = clearedCount();
    body.innerHTML = `
      <p class="vault-note">Twenty extra challenges on the campaign. Each trial starts a normal <b>RUN THE CITY</b> run with one twist and one goal. Beat the <b>EVIL TWIN</b> to clear loop 1; loop-2 trials continue after <b>NEXT LOOP</b>. Trials use your campaign profile, XP and unlocked gifts.</p>
      <div class="vault-trial-head">
        <span class="vault-progress">TRIALS CLEARED <b>${count}/20</b></span>
        ${count >= TRIALS.length ? '<span class="vault-complete">ALL 20 CLEARED · ARCHIVIST</span>' : ""}
      </div>
      <div class="vault-grid">
        ${TRIALS.map((t, i) => {
          const ok = !!done[t.id];
          const loopTag = t.need && t.need.loops ? `LOOP ${t.need.loops}` : "LOOP 1";
          return `
          <article class="vault-trial${ok ? " done" : ""}" data-trial="${esc(t.id)}">
            <div class="vault-trial-top">
              <span class="vault-num">${pad2(i + 1)}</span>
              <span class="vault-trial-name">${esc(t.name)}</span>
              <span class="vault-state${ok ? " done" : ""}">${ok ? "CLEARED ✓" : esc(loopTag)}</span>
            </div>
            <div class="vault-line"><b>TWIST</b> ${esc(t.twist)}</div>
            <div class="vault-line"><b>GOAL</b> ${esc(t.goal)}</div>
            <button type="button" class="menu-btn primary vault-start" data-trial-start="${esc(t.id)}">${ok ? "RUN AGAIN" : "START TRIAL"}</button>
          </article>`;
        }).join("")}
      </div>`;
  }

  function renderBook(body) {
    const total = PAGES.length;
    const page = Math.max(0, Math.min(total - 1, ui.bookPage));
    const p = PAGES[page];
    body.innerHTML = `
      <article class="vault-book">
        <div class="vault-book-top">
          <span class="vault-book-page">PAGE ${page + 1} / ${total}</span>
          <span class="vault-book-brand">THE FAULTLINE BOOK</span>
        </div>
        <div class="vault-book-kicker">${esc(p.kicker)}</div>
        <h3 class="vault-book-title">${esc(p.title)}</h3>
        <div class="vault-book-text">${p.body.map((para) => `<p>${esc(para)}</p>`).join("")}</div>
        <div class="vault-book-foot">${esc(p.footer)}</div>
        <div class="vault-book-nav">
          <button type="button" class="menu-btn" data-book-prev${page === 0 ? " disabled" : ""}>← PREV PAGE</button>
          <span class="vault-book-dots">${PAGES.map((_, i) => `<button type="button" class="vault-dot${i === page ? " active" : ""}" data-book-page="${i}" aria-label="Page ${i + 1}"></button>`).join("")}</span>
          <button type="button" class="menu-btn primary" data-book-next${page === total - 1 ? " disabled" : ""}>NEXT PAGE →</button>
        </div>
        <p class="menu-hint dim vault-book-hint">Use ← and → to turn pages. The book stays in the vault - open it any time.</p>
      </article>`;
  }

  function turnPage(delta, absolute) {
    const total = PAGES.length;
    let next;
    if (absolute !== undefined && isFinite(absolute)) next = Math.round(absolute);
    else next = ui.bookPage + (Number(delta) || 0);
    next = Math.max(0, Math.min(total - 1, next));
    if (next === ui.bookPage) return false;
    ui.bookPage = next;
    render();
    if (NS.audio && NS.audio.sfx) NS.audio.sfx("uiClick", { minInterval: 50 });
    return true;
  }

  function renderSecrets(body) {
    const cos = cosmetics() || {};
    body.innerHTML = `
      <p class="vault-note">Three secret gifts from the vault. Switch them on or off at any time - they apply from the next frame (suit, aegis) or the next 2D menu frame (aurora).</p>
      <div class="vault-secret-grid">
        ${SECRETS.map((s, i) => {
          const on = cos[s.id] !== false;
          return `
          <article class="vault-secret${on ? " on" : ""}">
            <div class="vault-secret-top"><span class="vault-num">${pad2(i + 1)}</span><span class="vault-secret-tag">${esc(s.tag)}</span><span class="vault-state${on ? " done" : ""}">${on ? "ACTIVE" : "OFF"}</span></div>
            <b class="vault-secret-name">${esc(s.name)}</b>
            <p class="vault-secret-desc">${esc(s.desc)}</p>
            <button type="button" class="menu-btn${on ? "" : " primary"} vault-toggle" data-secret-toggle="${esc(s.id)}" aria-pressed="${on ? "true" : "false"}">${on ? "ON · SWITCH OFF" : "OFF · SWITCH ON"}</button>
          </article>`;
        }).join("")}
      </div>`;
  }

  function toggleSecret(id) {
    if (!unlocked()) return false;
    const s = SECRETS.find((x) => x.id === id);
    if (!s) return false;
    const cos = cosmetics() || {};
    const next = cos[id] === false;
    if (!NS.profile || typeof NS.profile.setVaultCosmetic !== "function") return false;
    let val = next;
    try { val = !!NS.profile.setVaultCosmetic(id, next); } catch (error) { return false; }
    render();
    if (NS.audio && NS.audio.sfx) NS.audio.sfx("uiClick");
    if (NS.diagnostics) NS.diagnostics.announce(`VAULT GIFT: ${s.name} ${val ? "ON" : "OFF"}`);
    return val;
  }

  NS.vault = {
    version: VERSION,
    MAX_LEVEL, ROLE_ORDER, TRIALS, PAGES, SECRETS,
    unlocked, isMaxed, unlockFromNight,
    trial: byId, trialIndex, rulesFor, meets, needFor: (id) => { const t = byId(id); return t ? Object.assign({}, t.need) : null; },
    completed, clearedCount, nextIncomplete,
    startTrial, onLoopClear, showTrialResult, showUnlock,
    hudSub, deathLine,
    open, close, onEscape, syncMenu, setTab, turnPage, toggleSecret,
    isOpen, isResultOpen, render,
    heroColor, auroraActive, aegisActive, gildedActive,
    state: () => ui
  };
})();
