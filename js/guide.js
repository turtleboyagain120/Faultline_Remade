/* FAULTLINE: REMADE 1.0.0 - guide.js
   THREAT & ARSENAL GUIDE (2D build only, opens from EXTRAS after STORY MODE
   is complete). One screen with two tabs:
     ENEMIES - all 17 enemy roles: live stats, attack, drop, what it does,
               how to counter it, its strength and its weakness.
     WEAPONS - all 15 weapons: live stats, how it works, pros and cons, and
               where it comes from.
   Every number is read from NS.combat.ROLES / NS.combat.WEAPONS /
   NS.combat.WEAPON_ORDER when the screen renders, so the guide always shows
   the same stats the game uses. The text notes are hand-written for the
   17 roles and 15 weapons in js/combat.js. */
"use strict";

(function () {
  const NS = (window.FAULTLINE = window.FAULTLINE || {});
  const VERSION = "1.0.0";
  const $ = (id) => (typeof document !== "undefined" ? document.getElementById(id) : null);
  const ui = { tab: "enemies", bound: false, open: false, built: false };

  const ENEMY_ORDER = [
    "rusher", "suppressor", "guard", "sniper", "drone", "elite", "twin",
    "pyro", "cryo", "toxin", "arc", "bulwark", "medic", "jet", "bomber",
    "marksman", "juggernaut"
  ];

  /* ---------------------------------------------------------------- *
   * Enemy notes: what it does, how to counter it, strength, weakness
   * ---------------------------------------------------------------- */
  const ENEMY_GUIDE = {
    rusher: {
      tag: "TROOPER · MELEE",
      what: "Charges straight at you faster than any other basic trooper. Swipes in melee when it is close and fires one pistol round now and then.",
      counter: "Shoot it on the way in with any gun. If it gets close, punch it (F): 18 dmg and 0.9 s stagger, then press E for a takedown. Jump over it and turn around.",
      strength: "Fastest basic runner (speed 190) and it hits in melee plus pistol shots.",
      weak: "Only 26 HP, no shield. A few rounds, or one punch + E takedown, stops it."
    },
    suppressor: {
      tag: "TROOPER · RIFLE",
      what: "Keeps its distance (about 260 px) and fires 4-round rifle bursts.",
      counter: "Do not stand in the open while it fires. Step behind a wall or a roof edge, then shoot back in its 1.5 s pause between bursts. It is slow, so you can close in.",
      strength: "4-round bursts with steady aim.",
      weak: "30 HP, slow feet (90) and a long pause between bursts."
    },
    guard: {
      tag: "TROOPER · SMG",
      what: "Foot soldier with a light SMG: 3-round bursts, then a 2 s pause.",
      counter: "Use its 2 s pause to land hits. Headshots do ×1.9 damage, and a heavy gun or a punch knocks it down.",
      strength: "3-round bursts and a bit more HP than a rusher.",
      weak: "Slow (55), 38 HP, long pause between bursts."
    },
    sniper: {
      tag: "SPECIAL · LONG RANGE",
      what: "Stays far away, charges its scope for 0.9 s, then fires one fast 14-dmg shot.",
      counter: "When the charge starts, jump, dash or step behind cover. It can barely walk (speed 20), so it cannot escape: kill it after its shot (22 HP). Never stand still in its line.",
      strength: "High damage (14) and a very fast shot in a straight line.",
      weak: "22 HP, speed 20, and the 0.9 s charge warns you before the shot."
    },
    drone: {
      tag: "SPECIAL · FLYING",
      what: "Flies at you and dives: it explodes for 14 dmg within 70 px.",
      counter: "Shoot it down before it reaches you (16 HP, the lowest in the game). If it dives, dash sideways. Kill it yourself to get its drop: a self-destruct drops nothing.",
      strength: "Quick (120) and explodes in a 70 px radius.",
      weak: "16 HP: one or two good hits bring it down."
    },
    elite: {
      tag: "TROOPER · SHIELDED",
      what: "Armored trooper with a 2-hit shield and a 5-round burst.",
      counter: "Its shield eats the first 2 hits completely (no damage, no stagger). Strip it with a fast gun (SMG, AR, FLAMER) or quick shots, then land heavy hits. Do not waste a big shot on the shield.",
      strength: "Shield 2, 5-round bursts, 60 HP.",
      weak: "Foot speed 70. After the shield breaks it staggers and drops like any trooper."
    },
    twin: {
      tag: "EVIL TWIN · BOSS",
      what: "Boss of each loop. Copies your most-used tactic, runs very fast (230) and fires 5-round bursts every 0.9 s.",
      counter: "It cannot be knocked down, so do not rely on punches. Fight from mid range or from higher ground, jump or dash on the burst rhythm, and aim for the head or core (weak spots). Bring a heavy gun (RAILGUN, ARC LAUNCHER, FLAK CANNON) and overdrive.",
      strength: "380 HP, speed 230, fast bursts, and it learns from your play.",
      weak: "A big target (scale 1.22), so headshots land easily. Its bursts come in 5-round groups, so you know when to take cover."
    },
    pyro: {
      tag: "SPECIAL · FLAME",
      what: "Burns you with 3-round flame bursts. The flame is slow (470) and dies after 0.36 s, so it only reaches short range.",
      counter: "Stay more than about 170 px away and shoot it: its flame cannot reach you there. If it gets close, dash back and fire.",
      strength: "Fast (150) with 3 flame hits per burst up close.",
      weak: "34 HP; the flame dies at short range, so it is useless at distance."
    },
    cryo: {
      tag: "SPECIAL · CHILL",
      what: "Fires chill rounds (5 dmg). A hit cuts your run speed by 45% for 1.6 s.",
      counter: "Its rounds are slow (640 speed) and come one at a time: jump over them or side-step. It walks slowly (80), so kill it first when other enemies are near.",
      strength: "The chill slow sets you up for the other enemies.",
      weak: "36 HP, speed 80, single slow shots."
    },
    toxin: {
      tag: "SPECIAL · POISON",
      what: "Lobs a slow round that drops with gravity: 4 dmg on hit and poison that takes 3 HP/s for 4 s.",
      counter: "Watch the arc and step off the landing spot. Kill it from range (28 HP). If you are poisoned, keep moving and finish the fight fast.",
      strength: "Poison keeps hurting you while you hide.",
      weak: "28 HP, and the slow high-arc shots are easy to dodge."
    },
    arc: {
      tag: "SPECIAL · HEAVY BOLT",
      what: "Fires one heavy bolt (10 dmg) at high speed every 1.8 s.",
      counter: "It fires slowly and needs a pause between shots: move out, let it shoot, then fire back in the pause. It walks at 75 and has 42 HP.",
      strength: "The hardest-hitting regular shot (10 dmg) with a fast bolt.",
      weak: "1.8 s between shots and slow feet."
    },
    bulwark: {
      tag: "SPECIAL · SHIELD 3",
      what: "Heavy trooper with a 3-hit shield and a 3-round burst (6 dmg a round).",
      counter: "Its shield eats 3 hits. Break it with fast small guns (SMG, AR, FLAMER), then switch to a heavy gun. At speed 46 you can also walk away, reload and come back.",
      strength: "Shield 3, 46 HP and 3-round bursts.",
      weak: "The slowest walker in the game (speed 46). Easy to hit and weak after the shield is gone."
    },
    medic: {
      tag: "SPECIAL · SUPPORT",
      what: "Every 3.2 s it heals every ally within 230 px by 14% of max HP (at least 4). It runs away when you are within 210 px. It fires weak 3-round bursts (4 dmg).",
      counter: "Kill it first: 24 HP. It runs, so dash after it. If you cannot reach it, fight away from the group so its heal finds no wounded allies.",
      strength: "Heals the whole group and stays at the back.",
      weak: "24 HP and a weak gun: it flees instead of fighting."
    },
    jet: {
      tag: "SPECIAL · JET PACK",
      what: "Hops with its jet pack every 1.7-2.4 s and fires short 2-round bursts (5 dmg).",
      counter: "It is in the air a lot and easy to hit there. Its 2-round bursts are light: shoot it while it hops, or wait for the landing.",
      strength: "Fast (130) and hard to reach with short-range guns.",
      weak: "30 HP and light 2-round bursts."
    },
    bomber: {
      tag: "SPECIAL · BOMBS",
      what: "Lobs slow bombs (pulled down by gravity, 3.4 s fuse). A bomb explodes for 12 dmg in a 54 px radius.",
      counter: "The bomb is slow and easy to see: move away from where it lands. It throws one bomb every 2.4 s and walks at 62, so you can close in and shoot it (38 HP).",
      strength: "Blast damage that can reach you behind a corner.",
      weak: "38 HP, slow, one bomb at a time: easy to dodge in the open."
    },
    marksman: {
      tag: "SPECIAL · PRECISION",
      what: "Stays far away (about 430 px), charges for 1.1 s, then fires one very fast 12-dmg shot.",
      counter: "Use the 1.1 s charge to jump, dash or step behind cover. It walks at 34, so it cannot run: after the shot, close in or shoot back (26 HP).",
      strength: "Very fast 12-dmg shots from far away.",
      weak: "26 HP, very slow, and the charge tells you when the shot comes."
    },
    juggernaut: {
      tag: "SPECIAL · HEAVY",
      what: "Heavy walker with 130 HP. It spins up for 0.65 s, then fires a 6-round burst (6 dmg a round).",
      counter: "When the spin-up starts, get behind cover or jump away: all 6 rounds fly the same way. Shoot it between bursts or from a roof. It is slow, so you choose the distance.",
      strength: "130 HP and 6-round bursts.",
      weak: "The slowest enemy (speed 34), the spin-up warns you, and its big body is easy to hit."
    }
  };

  /* ---------------------------------------------------------------- *
   * Weapon notes: how it works, pros, cons
   * ---------------------------------------------------------------- */
  const WEAPON_GUIDE = {
    ar: {
      how: "Automatic rifle. Hold fire: one round every 0.085 s (about 12 rounds a second).",
      pros: "Best all-round gun: 30-round mag, tight 2.4° spread, fast 1.1 s reload, strong body damage.",
      cons: "No special effect. 10 dmg a round is weak against shields, because each shield hit absorbs a whole round."
    },
    smg: {
      how: "Automatic. Hold fire: one round every 0.058 s (about 17 rounds a second).",
      pros: "Fastest fire of the bullet guns, 40-round mag, quick 0.9 s reload: great for breaking shields.",
      cons: "7 dmg a round and the widest spread (5.2°): weak at long range."
    },
    shotgun: {
      how: "6 pellets a shot (8 dmg each), one shot every 0.52 s.",
      pros: "48 dmg at point-blank and 300 knock, which knocks enemies down.",
      cons: "Only 6 rounds, 1.7 s reload and 8.5° spread: weak past mid range."
    },
    burst: {
      how: "3-round burst: one trigger fires 3 rounds 0.055 s apart, then a 0.4 s pause.",
      pros: "Accurate (1.8°), 27 dmg a burst, saves ammo at mid and long range.",
      cons: "Slow between bursts: poor against fast rushers and crowds."
    },
    dmr: {
      how: "Marksman rifle: one accurate shot every 0.3 s.",
      pros: "32 dmg a shot, 0.6° spread, and weak spots take ×2.2 instead of ×1.9: the best headshot gun.",
      cons: "Only 10 rounds and a 1.3 s reload; a missed shot costs a lot."
    },
    flak: {
      how: "8 pellets a shot (12 dmg each), one shot every 0.68 s.",
      pros: "96 dmg at point-blank (the biggest close-range burst) and 360 knock.",
      cons: "Only 4 rounds, 1.8 s reload and 15° spread: close range only."
    },
    seeker: {
      how: "Guided rounds: each bullet turns toward the nearest enemy for its first 0.55 s.",
      pros: "Forgiving aim while you move or jump: good against fast targets.",
      cons: "Low damage (9) and slow bullets (1150): loses to a rifle in a straight fight."
    },
    launcher: {
      how: "Rocket: 36 dmg on a direct hit, then a 68 px blast that hits other enemies for up to 20 dmg and knocks them down. One rocket every 0.78 s.",
      pros: "Blast damage hits several enemies at once, and 460 knock throws enemies down.",
      cons: "Only 3 rockets, 0.78 s between shots and a 2.0 s reload."
    },
    rail: {
      how: "One pinpoint shot every 0.9 s that passes through up to 4 enemies.",
      pros: "64 dmg a shot (the highest), 0.25° spread and 2800 speed: lines of enemies fall at once.",
      cons: "Only 4 rounds, 0.9 s between shots and 1.8 s reload; weak spots take ×1.6, less than other guns."
    },
    pistol: {
      how: "Sidearm: one round every 0.16 s.",
      pros: "Never runs out of reserve ammo. Accurate (1.4°) with a fast 0.8 s reload: a safe fallback.",
      cons: "12-round mag and no special effect: other guns outdamage it."
    },
    flamer: {
      how: "2 flame pellets a tick (5 dmg each), 22 ticks a second, 60 fuel. The flame is slow (760 speed), so it is a short-range gun.",
      pros: "Biggest mag (60) and the fastest fire: melts shields and close targets.",
      cons: "5 dmg a pellet and slow flame: no use at range; 1.3 s reload."
    },
    cryo: {
      how: "Cryo rifle: one round every 0.2 s.",
      pros: "Accurate (1.6°), 24-round mag and 1.2 s reload: a steady mid-range gun.",
      cons: "Low damage (9 a round); the chill slow only works when the CRYO enemy fires at you."
    },
    toxin: {
      how: "Toxin sprayer: one round every 0.11 s with 5° spread.",
      pros: "Quick 30-round spray and 1.15 s reload: good against groups at mid range.",
      cons: "8 dmg a round; the poison only works when the TOXIN enemy fires at you."
    },
    arc: {
      how: "Arc rifle: one 20-dmg bolt every 0.28 s that passes through 2 enemies.",
      pros: "20 dmg, 1.0° spread, 2100 speed and pierce 2: hits enemies that stand in a line.",
      cons: "16 rounds and 1.35 s reload; no weak-spot bonus beyond the normal ×1.9."
    },
    rivet: {
      how: "Rivet gun: one 23-dmg rivet every 0.14 s.",
      pros: "High body damage for a fast gun, 24-round mag and 120 knock.",
      cons: "No special effect, 2.2° spread and 1.4 s reload; no enemy drops it."
    }
  };

  /* ---------------------------------------------------------------- *
   * Helpers
   * ---------------------------------------------------------------- */
  function n(v) {
    const x = Number(v);
    if (!isFinite(x)) return String(v);
    return String(Math.round(x * 1000) / 1000);
  }

  function esc(s) {
    return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  function powerName(id) {
    if (!id) return "-";
    if (NS.shop && typeof NS.shop.item === "function") {
      const it = NS.shop.item(id);
      if (it && it.name) return it.name;
    }
    return String(id).replace(/_/g, " ").toUpperCase();
  }

  function attackLine(id, r) {
    const burst = r.burst || 1;
    switch (id) {
      case "rusher":
        return `Melee swipe ${r.melee} dmg in reach (${r.meleeRange} px); 1 pistol round (7 dmg) every ${n(r.fireDelay)} s.`;
      case "suppressor":
        return `${burst}-round burst, 7 dmg a round, one burst every ${n(r.fireDelay)} s.`;
      case "guard":
        return `${burst}-round burst, 7 dmg a round, one burst every ${n(r.fireDelay)} s.`;
      case "sniper":
        return `Charges ${n(r.charge)} s, then one fast 14-dmg shot every ${n(r.fireDelay)} s.`;
      case "drone":
        return `Dives at you and explodes: ${r.explode} dmg within 70 px, every ${n(r.fireDelay)} s.`;
      case "elite":
        return `${burst}-round burst, 7 dmg a round, one burst every ${n(r.fireDelay)} s.`;
      case "twin":
        return `${burst}-round burst, 7 dmg a round, one burst every ${n(r.fireDelay)} s.`;
      case "pyro":
        return `${burst}-round flame burst, 4 dmg a hit; the flame is slow (470) and dies after 0.36 s, so it only reaches short range.`;
      case "cryo":
        return `Chill round: 5 dmg, and your run speed drops 45% for 1.6 s. One shot every ${n(r.fireDelay)} s.`;
      case "toxin":
        return `Lobbed round: 4 dmg + poison (3 HP/s for 4 s). One shot every ${n(r.fireDelay)} s.`;
      case "arc":
        return `Heavy bolt: 10 dmg at high speed. One shot every ${n(r.fireDelay)} s.`;
      case "bulwark":
        return `${burst}-round burst, 6 dmg a round, one burst every ${n(r.fireDelay)} s.`;
      case "medic":
        return `Heals every ally within 230 px by 14% max HP (at least 4) every 3.2 s. ${burst}-round burst, 4 dmg a round, one burst every ${n(r.fireDelay)} s.`;
      case "jet":
        return `Hops with its jet pack every 1.7-2.4 s. ${burst}-round burst, 5 dmg a round, one burst every ${n(r.fireDelay)} s.`;
      case "bomber":
        return `Lobs a slow bomb (gravity pulls it down, 3.4 s fuse): 12 dmg in a 54 px blast. One bomb every ${n(r.fireDelay)} s.`;
      case "marksman":
        return `Charges ${n(r.charge)} s, then one very fast 12-dmg shot every ${n(r.fireDelay)} s.`;
      case "juggernaut":
        return `Spins up for 0.65 s, then a ${burst}-round burst, 6 dmg a round, one burst every ${n(r.fireDelay)} s.`;
      default:
        return `${burst}-round burst, 7 dmg a round, one burst every ${n(r.fireDelay)} s.`;
    }
  }

  function fireLine(w) {
    if (w.burst > 1) {
      return `1 burst of ${w.burst} rounds every ${n(w.rate)} s (${n(w.burstGap)} s between rounds)`;
    }
    const rps = (1 / w.rate).toFixed(1);
    if (w.pellets > 1) return `${w.pellets} pellets a shot, ${rps} shots/s`;
    return `${rps} shots/s`;
  }

  function specialLine(w) {
    const out = [];
    if (w.pellets > 1) out.push(`${w.pellets} pellets a shot`);
    if (w.homing) out.push("Homing rounds for 0.55 s");
    if (w.pierce) out.push(`Pierces ${w.pierce} enemies`);
    if (w.explode) out.push(`Blast radius ${w.explode} px`);
    out.push(`Weak spot ×${n(w.weakMult || 1.9)}`);
    return out.join(" · ");
  }

  function bodyDps(w) {
    return Math.round(w.dmg * (w.pellets || 1) * (w.burst || 1) / w.rate);
  }

  function chip(label, value) {
    return `<span class="guide-chip">${esc(label)} <b>${esc(value)}</b></span>`;
  }

  function enemyCard(id, roles, weapons) {
    const r = roles[id];
    const g = ENEMY_GUIDE[id];
    if (!r || !g) return "";
    const gun = r.gun && weapons[r.gun] ? weapons[r.gun].name : "-";
    const drop = `${gun} + ${powerName(r.power)}`;
    const chips = [chip("HP", n(r.hp)), chip("SPEED", n(r.speed))];
    if (r.shield) chips.push(chip("SHIELD", `${r.shield} hits`));
    if (r.melee) chips.push(chip("MELEE", `${r.melee} dmg`));
    if (r.boss) chips.push(chip("BOSS", "no knockdown"));
    return `
      <article class="guide-card" style="--gc:${esc(r.color || "#4df7ff")}">
        <div class="guide-card-head">
          <span class="guide-kind">${esc(g.tag)}</span>
          <b class="guide-name">${esc(id.toUpperCase())}</b>
        </div>
        <div class="guide-chips">${chips.join("")}</div>
        <div class="guide-row"><span class="guide-label">ATTACK</span>${esc(attackLine(id, r))}</div>
        <div class="guide-row"><span class="guide-label">DROP</span>${esc(drop)}</div>
        <div class="guide-row"><span class="guide-label">WHAT IT DOES</span>${esc(g.what)}</div>
        <div class="guide-row counter"><span class="guide-label">HOW TO COUNTER IT</span>${esc(g.counter)}</div>
        <div class="guide-pc">
          <div class="pros"><span class="guide-label">STRENGTH</span><p>${esc(g.strength)}</p></div>
          <div class="cons"><span class="guide-label">WEAKNESS</span><p>${esc(g.weak)}</p></div>
        </div>
      </article>`;
  }

  function weaponCard(id, weapons, roles, total, isIndex) {
    const w = weapons[id];
    const g = WEAPON_GUIDE[id];
    if (!w || !g) return "";
    const droppers = ENEMY_ORDER.filter((k) => roles[k] && roles[k].gun === id).map((k) => (k === "twin" ? "EVIL TWIN" : k.toUpperCase()));
    const tag = droppers.length ? `DROP: ${droppers.join(", ")}` : "NO ENEMY DROP";
    const where = w.reserve === Infinity
      ? `3-gun start deal · dropped by ${droppers.join(", ")} (never from weapon caches)`
      : droppers.length
        ? `3-gun start deal · weapon caches · dropped by ${droppers.join(", ")}`
        : "3-gun start deal · weapon caches (no enemy drops it)";
    const reserve = w.reserve === Infinity ? "∞" : n(w.reserve);
    const dmg = `${n(w.dmg)}${w.pellets > 1 ? ` × ${w.pellets}` : ""}${w.burst > 1 ? ` × ${w.burst}` : ""}`;
    const dps = `${bodyDps(w)}${id === "launcher" ? " + blast" : ""}`;
    const chips = [
      chip("DMG", dmg), chip("FIRE", fireLine(w)), chip("MAG", n(w.mag)), chip("RELOAD", `${n(w.reload)} s`),
      chip("SPREAD", `${n(w.spread)}°`), chip("RESERVE", reserve), chip("DPS BODY", dps)
    ];
    return `
      <article class="guide-card" style="--gc:${esc(w.tone || "#4df7ff")}">
        <div class="guide-card-head">
          <span class="guide-kind">GUN ${isIndex + 1}/${total} · ${esc(tag)}</span>
          <b class="guide-name">${esc(w.name)}</b>
        </div>
        <div class="guide-chips">${chips.join("")}</div>
        <div class="guide-row"><span class="guide-label">SPECIAL</span>${esc(specialLine(w))}</div>
        <div class="guide-row"><span class="guide-label">WHERE IT COMES FROM</span>${esc(where)}</div>
        <div class="guide-row"><span class="guide-label">HOW IT WORKS</span>${esc(g.how)}</div>
        <div class="guide-pc">
          <div class="pros"><span class="guide-label">PROS</span><p>${esc(g.pros)}</p></div>
          <div class="cons"><span class="guide-label">CONS</span><p>${esc(g.cons)}</p></div>
        </div>
      </article>`;
  }

  const NOTES = {
    enemies: "All 17 enemy roles. Stats are read live from the game code. Weak spot (head or core) takes ×1.9 damage, and a headshot refunds 2 rounds to your magazine. Shield hits absorb a whole round (no damage, no stagger). Heavy hits (16+ dmg) and knockback knock enemies down. Punch F: 18 dmg + 0.9 s stagger; E = takedown on a staggered, knocked-down or weak enemy. Every enemy drops its gun and its power-up.",
    weapons: "All 15 weapons. Every gun can come in the 3-gun deal at the start of a level; weapon caches give a random gun (not the PISTOL); enemies drop the gun they carry. DPS BODY = damage with no reload; weak-spot hits (head or core) multiply it. Hold fire to shoot. Mouse wheel up = next gun, wheel down = previous gun; R = reload. With no ammo left, the last-stand melee takes over."
  };

  /* ---------------------------------------------------------------- *
   * Render
   * ---------------------------------------------------------------- */
  function combatTables() {
    const c = NS.combat;
    if (!c || !c.ROLES || !c.WEAPONS) return null;
    const order = Array.isArray(c.WEAPON_ORDER) && c.WEAPON_ORDER.length ? c.WEAPON_ORDER : Object.keys(c.WEAPONS);
    return { roles: c.ROLES, weapons: c.WEAPONS, order };
  }

  function render() {
    const body = $("guideBody");
    const tEnemies = $("btnGuideEnemies");
    const tWeapons = $("btnGuideWeapons");
    const tables = combatTables();
    const enemyIds = ENEMY_ORDER.filter((id) => (tables ? tables.roles[id] : ENEMY_GUIDE[id]) && ENEMY_GUIDE[id]);
    const weaponIds = tables ? tables.order.filter((id) => tables.weapons[id] && WEAPON_GUIDE[id]) : [];
    if (tEnemies) tEnemies.textContent = `ENEMIES (${enemyIds.length})`;
    if (tWeapons) tWeapons.textContent = `WEAPONS (${weaponIds.length})`;
    if (tEnemies) tEnemies.classList.toggle("active", ui.tab === "enemies");
    if (tWeapons) tWeapons.classList.toggle("active", ui.tab === "weapons");
    if (!body) return;
    if (!tables) {
      body.innerHTML = `<p class="guide-note">Combat tables are not loaded. Open the guide from the main menu of the 2D build.</p>`;
      return;
    }
    if (ui.tab === "weapons") {
      const cards = weaponIds.map((id, i) => weaponCard(id, tables.weapons, tables.roles, weaponIds.length, i)).join("");
      body.innerHTML = `<p class="guide-note">${esc(NOTES.weapons)}</p><div class="guide-grid">${cards}</div>`;
    } else {
      const cards = enemyIds.map((id) => enemyCard(id, tables.roles, tables.weapons)).join("");
      body.innerHTML = `<p class="guide-note">${esc(NOTES.enemies)}</p><div class="guide-grid">${cards}</div>`;
    }
    body.scrollTop = 0;
    ui.built = true;
  }

  function setTab(tab) {
    if (tab !== "enemies" && tab !== "weapons") return;
    ui.tab = tab;
    render();
    if (NS.audio && NS.audio.sfx) NS.audio.sfx("uiClick");
  }

  function ensureBound() {
    if (ui.bound) return;
    ui.bound = true;
    const back = $("btnGuideClose");
    if (back) {
      back.addEventListener("click", () => {
        close();
        if (NS.shell && NS.shell.openExtras) NS.shell.openExtras();
      });
    }
    const tabs = typeof document !== "undefined" ? document.querySelectorAll("[data-guide-tab]") : [];
    for (const btn of tabs) {
      btn.addEventListener("click", () => setTab(btn.getAttribute("data-guide-tab")));
    }
  }

  function isUnlocked() {
    if (!NS.profile || typeof NS.profile.isUnlocked !== "function") return true;
    return !!NS.profile.isUnlocked("extras");
  }

  function open(tab) {
    ensureBound();
    if (!isUnlocked()) {
      if (NS.audio && NS.audio.sfx) NS.audio.sfx("deny");
      return false;
    }
    if (tab === "enemies" || tab === "weapons") ui.tab = tab;
    const scr = $("guideScreen");
    if (!scr) return false;
    if (NS.shell && typeof NS.shell.showScreen === "function") NS.shell.showScreen("guideScreen");
    else scr.classList.remove("hidden");
    ui.open = true;
    render();
    if (NS.audio && NS.audio.sfx) NS.audio.sfx("uiClick");
    return true;
  }

  function close() {
    const scr = $("guideScreen");
    if (scr) scr.classList.add("hidden");
    ui.open = false;
  }

  function isOpen() {
    const scr = $("guideScreen");
    return !!(scr && !scr.classList.contains("hidden"));
  }

  NS.guide = {
    version: VERSION,
    open, close, setTab, render, isOpen,
    state: () => ui,
    enemies: ENEMY_ORDER.slice(),
    enemyGuide: ENEMY_GUIDE,
    weaponGuide: WEAPON_GUIDE,
    attackLine, fireLine, specialLine, bodyDps
  };
})();
