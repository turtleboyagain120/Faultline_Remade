/* ==========================================================================
   FAULTLINE: REMADE 1.0.0 - shop.js  (2D ONLY - SHOP + 20 POWERUPS)
   The XP shop. It unlocks after both HARDCORE SPEEDRUN sessions are beaten.
   Rules:
     - XP is capped at 20,000 for your whole profile (no overfarming).
     - 20 items, price 750..2,500 XP (every item is under 20,000).
     - You can OWN up to 6 items and EQUIP up to 2 at once for your run.
     - Only the 2 equipped items are used up when a run starts. Items you
       own but did not equip stay in the shop for later.
     - Powerups work for ONE run only. Any restart, next loop, death or
       return to the menu wipes their effect.
   The shop screen has its own animated 2D canvas preview (2D build only).
   Exposed as window.FAULTLINE.shop.
   ========================================================================== */
"use strict";

(function () {
  const NS = (window.FAULTLINE = window.FAULTLINE || {});

  /* id, name, price, color, glyph, fx, desc */
  const ITEMS = [
    { id: "second_wind", name: "SECOND WIND", price: 900, color: "#4df7ff", glyph: "heart", fx: { secondWind: 0.4 },
      desc: "Once per run, a fatal hit rewinds you to 40% HP instead of ending the run." },
    { id: "overcharge", name: "OVERCHARGE", price: 1400, color: "#ffb347", glyph: "bolt", fx: { dmgMult: 1.25 },
      desc: "+25% damage with every gun." },
    { id: "deep_pockets", name: "DEEP POCKETS", price: 800, color: "#7dffb0", glyph: "mag", fx: { magMult: 1.4 },
      desc: "+40% magazine size on every gun you are dealt or pick up." },
    { id: "ammo_belt", name: "AMMO BELT", price: 750, color: "#7dffb0", glyph: "belt", fx: { reserveMult: 1.5 },
      desc: "+50% reserve ammo on every gun." },
    { id: "sprint_servo", name: "SPRINT SERVO", price: 1000, color: "#4df7ff", glyph: "boot", fx: { speedMult: 1.12 },
      desc: "+12% run and sprint speed." },
    { id: "jump_cell", name: "JUMP CELL", price: 850, color: "#4df7ff", glyph: "up", fx: { jumpMult: 1.15 },
      desc: "+15% jump height." },
    { id: "third_jump", name: "THIRD JUMP", price: 1500, color: "#b58cff", glyph: "wing", fx: { extraJumps: 1 },
      desc: "One extra air jump every time you leave the ground." },
    { id: "dash_core", name: "DASH CORE", price: 950, color: "#4df7ff", glyph: "dash", fx: { dashCdMult: 0.65 },
      desc: "Dash recharges 35% faster." },
    { id: "glass_cannon", name: "GLASS CANNON", price: 750, color: "#ff5d7a", glyph: "burst", fx: { dmgMult: 1.35, maxHpMult: 0.8 },
      desc: "+35% damage, but -20% max HP." },
    { id: "iron_skin", name: "IRON SKIN", price: 1100, color: "#9fb6c9", glyph: "shield", fx: { dmgTakenMult: 0.8 },
      desc: "Take 20% less damage from every hit." },
    { id: "nano_regen", name: "NANO REGEN", price: 1400, color: "#7dffb0", glyph: "plus", fx: { healPerSec: 2 },
      desc: "Regenerate 2 HP per second after 4 seconds without damage." },
    { id: "golden_touch", name: "GOLDEN TOUCH", price: 800, color: "#ffd166", glyph: "star", fx: { scoreMult: 1.3 },
      desc: "+30% score from every source." },
    { id: "leech_rounds", name: "LEECH ROUNDS", price: 1300, color: "#ff5d7a", glyph: "drop", fx: { leechKills: 3 },
      desc: "Heal 1 HP for every 3 kills." },
    { id: "headhunter", name: "HEADHUNTER", price: 1150, color: "#ffd166", glyph: "scope", fx: { weakRefund: 2 },
      desc: "Headshots refund 2 extra rounds and pay double score." },
    { id: "quick_hands", name: "QUICK HANDS", price: 900, color: "#7dffb0", glyph: "reload", fx: { reloadMult: 0.7 },
      desc: "Reload 30% faster." },
    { id: "bulwark", name: "BULWARK PLATE", price: 1600, color: "#9fb6c9", glyph: "plate", fx: { armorStart: 1 },
      desc: "Start every run with one armor shard that absorbs a full hit." },
    { id: "titan_blood", name: "TITAN BLOOD", price: 1800, color: "#ff5d7a", glyph: "dna", fx: { maxHpMult: 1.35 },
      desc: "+35% max HP." },
    { id: "twin_slayer", name: "TWIN SLAYER", price: 2500, color: "#ff5d7a", glyph: "twin", fx: { twinMult: 1.3 },
      desc: "+30% damage against the Evil Twin and every other boss." },
    { id: "lucky_star", name: "LUCKY STAR", price: 1200, color: "#ffd166", glyph: "clover", fx: { luck: 0.85 },
      desc: "Gun deals roll high ammo 85% of the time instead of 50%." },
    { id: "afterimage", name: "AFTERIMAGE", price: 1150, color: "#b58cff", glyph: "ghost", fx: { dashCdMult: 0.75, speedMult: 1.05 },
      desc: "Dash recharges 25% faster and you move 5% faster." }
  ];
  const BY_ID = {};
  for (const it of ITEMS) BY_ID[it.id] = it;

  /* Merge the fx tables of the active items. Multipliers multiply, flags add. */
  function fxOf(ids) {
    const out = {};
    if (!Array.isArray(ids)) return out;
    for (const id of ids) {
      const it = BY_ID[id];
      if (!it) continue;
      for (const k of Object.keys(it.fx)) {
        const v = it.fx[k], cur = out[k];
        if (cur === undefined) out[k] = v;
        else if (k === "extraJumps" || k === "armorStart") out[k] = cur + v;
        else if (k === "secondWind" || k === "healPerSec" || k === "leechKills" || k === "weakRefund") out[k] = Math.max(cur, v);
        else if (k === "luck") out[k] = Math.max(cur, v);
        else out[k] = cur * v;
      }
    }
    return out;
  }

  const items = () => ITEMS.slice();
  const item = (id) => BY_ID[id] || null;
  const itemsJson = () => JSON.stringify({ version: "1.0.0", cap: 20000, ownLimit: 6, equipLimit: 2, items: ITEMS });

  /* ------------------------------------------------------------------ *
   * UI + animated 2D preview canvas (2D build only)
   * ------------------------------------------------------------------ */
  const ui = { open: false, selected: ITEMS[0].id, raf: 0, t0: 0, bound: false, flash: null, flashT: 0, lastT: 0, clickPulse: 0 };

  function P() { return NS.profile; }
  const $ = (id) => (typeof document !== "undefined" ? document.getElementById(id) : null);
  const fmt = (n) => Math.round(n).toLocaleString();

  function open() {
    const prof = P();
    if (!prof) return;
    if (!prof.isUnlocked("shop")) {
      prof.lockMessage("shop");
      return;
    }
    if (!ui.bound) bindUi();
    ui.open = true;
    if (NS.shell && NS.shell.showScreen) NS.shell.showScreen("shopScreen");
    if (ui.selected && !BY_ID[ui.selected]) ui.selected = ITEMS[0].id;
    render();
    if (NS.audio) NS.audio.sfx("uiClick", { minInterval: 80 });
    startLoop();
  }
  function close() {
    ui.open = false;
    if (ui.raf) { window.cancelAnimationFrame(ui.raf); ui.raf = 0; }
  }

  function bindUi() {
    ui.bound = true;
    const body = $("shopBody");
    if (body) {
      body.addEventListener("click", (ev) => {
        const btn = ev.target && ev.target.closest ? ev.target.closest("[data-shop-action]") : null;
        if (!btn) {
          const card = ev.target && ev.target.closest ? ev.target.closest("[data-item]") : null;
          if (card) { ui.selected = card.dataset.item; render(); }
          return;
        }
        const action = btn.dataset.shopAction;
        const id = btn.dataset.item;
        if (id) ui.selected = id;
        if (action === "buy") {
          const it = BY_ID[id];
          if (!it) return;
          const res = P().buyItem(id, it.price);
          ui.flash = res.ok ? { ok: true, text: "BOUGHT " + it.name + "  ·  -" + fmt(it.price) + " XP" } : { ok: false, text: res.error };
        } else if (action === "equip") {
          const res = P().toggleEquipItem(id);
          ui.flash = res.ok ? { ok: true, text: res.equipped ? "EQUIPPED " + BY_ID[id].name + " - it is used for your NEXT run only" : "UNEQUIPPED " + BY_ID[id].name } : { ok: false, text: res.error };
        }
        ui.flashT = 3.2;
        ui.clickPulse = 1;
        if (NS.audio) NS.audio.sfx(ui.flash.ok ? "uiAccept" : "uiBack", { minInterval: 60 });
        render();
      });
    }
    const back = $("btnShopBack");
    if (back) back.addEventListener("click", () => { close(); if (NS.shell) NS.shell.enterMenu(); });
    const btn = $("btnShop");
    if (btn && !btn.dataset.factoryBound) {
      btn.dataset.factoryBound = "1";
      btn.addEventListener("click", (e) => {
        if (!P().isUnlocked("shop")) { P().lockMessage("shop"); e.preventDefault(); e.stopImmediatePropagation(); }
      }, true);
    }
  }

  function cardHtml(it, prof) {
    const owned = prof.state().shop.owned.indexOf(it.id) >= 0;
    const equipped = prof.state().shop.equipped.indexOf(it.id) >= 0;
    const affordable = prof.state().xp >= it.price;
    const canBuy = prof.state().shop.owned.length < prof.OWN_LIMIT;
    const cls = "shop-card" + (ui.selected === it.id ? " sel" : "") + (owned ? " owned" : "") + (equipped ? " equipped" : "");
    let btn;
    if (owned) {
      btn = `<button type="button" class="shop-btn ${equipped ? "on" : ""}" data-shop-action="equip" data-item="${it.id}">${equipped ? "UNEQUIP" : "EQUIP"}</button>`;
    } else {
      btn = `<button type="button" class="shop-btn buy" data-shop-action="buy" data-item="${it.id}" ${affordable && canBuy ? "" : "disabled"}>BUY  ${fmt(it.price)} XP</button>`;
    }
    return `<div class="${cls}" data-item="${it.id}" data-hover="1" style="--accent:${it.color}">` +
      `<div class="shop-glyph">${glyphSvg(it.glyph, it.color)}</div>` +
      `<div class="shop-name">${it.name}</div>` +
      `<div class="shop-desc">${it.desc}</div>` +
      `<div class="shop-price">${owned ? (equipped ? "EQUIPPED · USED NEXT RUN" : "OWNED") : fmt(it.price) + " XP"}</div>` +
      btn + `</div>`;
  }

  function glyphSvg(glyph, color) {
    const c = color || "#4df7ff";
    const shapes = {
      heart: '<path d="M12 20 C4 14 2 9 6 6 C9 4 12 6 12 9 C12 6 15 4 18 6 C22 9 20 14 12 20 Z"/>',
      bolt: '<path d="M13 2 L5 13 L11 13 L10 22 L19 10 L13 10 Z"/>',
      mag: '<rect x="6" y="4" width="12" height="16" rx="2"/><rect x="8.5" y="7" width="7" height="3"/>',
      belt: '<rect x="3" y="7" width="18" height="10" rx="2"/><rect x="6" y="10" width="3" height="4"/><rect x="11" y="10" width="3" height="4"/><rect x="16" y="10" width="3" height="4"/>',
      boot: '<path d="M7 3 H14 V13 L20 17 V20 H6 V12 Z"/>',
      up: '<path d="M12 3 L21 13 H16 V21 H8 V13 H3 Z"/>',
      wing: '<path d="M3 14 C8 6 14 4 21 5 C17 8 15 10 14 13 C17 12 19 12 21 13 C16 15 13 17 11 20 L8 17 Z"/>',
      dash: '<path d="M3 7 H13 L10 12 H17 L7 21 L10 14 H3 Z"/><rect x="17" y="5" width="4" height="4"/>',
      burst: '<path d="M12 2 L14 9 L21 7 L16 12 L21 17 L14 15 L12 22 L10 15 L3 17 L8 12 L3 7 L10 9 Z"/>',
      shield: '<path d="M12 2 L20 5 V12 C20 17 16 20 12 22 C8 20 4 17 4 12 V5 Z"/>',
      plus: '<rect x="10" y="3" width="4" height="18"/><rect x="3" y="10" width="18" height="4"/>',
      star: '<path d="M12 2 L15 9 L22 9.5 L16.5 14 L18.5 21 L12 17 L5.5 21 L7.5 14 L2 9.5 L9 9 Z"/>',
      drop: '<path d="M12 2 C12 2 5 11 5 15 A7 7 0 0 0 19 15 C19 11 12 2 12 2 Z"/>',
      scope: '<circle cx="12" cy="12" r="8" fill="none" stroke-width="2"/><rect x="11" y="1" width="2" height="8"/><rect x="11" y="15" width="2" height="8"/><rect x="1" y="11" width="8" height="2"/><rect x="15" y="11" width="8" height="2"/>',
      reload: '<path d="M19 8 A8 8 0 1 0 20 14 H17 A5 5 0 1 1 16 8 Z"/><rect x="18" y="4" width="4" height="6"/>',
      plate: '<path d="M5 4 H19 L21 9 L12 22 L3 9 Z"/>',
      dna: '<path d="M6 2 C18 6 6 12 18 16 C6 20 18 22 18 22 H14 C14 22 2 20 14 16 C2 12 14 6 2 2 Z"/>',
      twin: '<path d="M4 4 H11 V20 H4 Z"/><path d="M13 4 H20 V20 H13 Z" opacity=".55"/>',
      clover: '<circle cx="8" cy="8" r="4"/><circle cx="16" cy="8" r="4"/><circle cx="8" cy="16" r="4"/><circle cx="16" cy="16" r="4"/>',
      ghost: '<path d="M5 21 V10 A7 7 0 0 1 19 10 V21 L16 18 L13 21 L10 18 L7 21 Z"/>'
    };
    return `<svg viewBox="0 0 24 24" width="34" height="34" fill="${c}" aria-hidden="true">${shapes[glyph] || shapes.star}</svg>`;
  }

  function render() {
    const prof = P();
    if (!prof) return;
    const st = prof.state();
    const grid = $("shopGrid");
    if (grid) grid.innerHTML = ITEMS.map((it) => cardHtml(it, prof)).join("");
    const xp = $("shopXp");
    if (xp) xp.innerHTML = `<b>${fmt(st.xp)}</b> / ${fmt(prof.XP_CAP)} XP <span class="dim">(earned ${fmt(st.earnedXp)})</span>`;
    const own = $("shopOwned");
    if (own) {
      const names = st.shop.owned.length ? st.shop.owned.map((id) => {
        const it = BY_ID[id]; if (!it) return "";
        const eq = st.shop.equipped.indexOf(id) >= 0;
        return `<span class="shop-chip ${eq ? "eq" : ""}" style="--accent:${it.color}">${it.name}${eq ? " · EQUIPPED" : ""}</span>`;
      }).join(" ") : `<span class="dim">No items owned. Buy items with XP (max ${prof.OWN_LIMIT}).</span>`;
      own.innerHTML = names;
    }
    const eq = $("shopEquipped");
    if (eq) {
      const list = st.shop.equipped.map((id) => BY_ID[id]).filter(Boolean);
      eq.innerHTML = list.length ? list.map((it) => `<span class="shop-chip eq" style="--accent:${it.color}">${it.name}</span>`).join(" ") +
        `<span class="dim">- used up when the run starts (one run only)</span>` : `<span class="dim">Nothing equipped. Pick up to ${prof.EQUIP_LIMIT} owned items.</span>`;
    }
    const msg = $("shopMsg");
    if (msg) {
      if (ui.flashT > 0 && ui.flash) { msg.textContent = ui.flash.text; msg.className = "shop-msg " + (ui.flash.ok ? "ok" : "bad"); }
      else { msg.textContent = "Items work for ONE run only. Restart, next loop or death wipes them. Unequipped items stay yours."; msg.className = "shop-msg dim"; }
    }
    const title = $("shopInfo");
    if (title) {
      const it = BY_ID[ui.selected] || ITEMS[0];
      title.innerHTML = `<div class="shop-info-kicker">SELECTED ITEM</div><div class="shop-info-name" style="color:${it.color}">${it.name}</div>` +
        `<div class="shop-info-desc">${it.desc}</div><div class="shop-info-fx">${fxText(it.fx)}</div>` +
        `<div class="shop-info-note">One-run powerup. Equip at most ${P().EQUIP_LIMIT}. Own at most ${P().OWN_LIMIT}.</div>`;
    }
  }

  function fxText(fx) {
    const out = [];
    for (const k of Object.keys(fx)) {
      const v = fx[k];
      const pct = Math.round((v - 1) * 100);
      if (k === "dmgMult") out.push((pct >= 0 ? "+" : "") + pct + "% DAMAGE");
      else if (k === "dmgTakenMult") out.push("-" + Math.abs(pct) + "% DAMAGE TAKEN");
      else if (k === "maxHpMult") out.push((pct >= 0 ? "+" : "") + pct + "% MAX HP");
      else if (k === "magMult") out.push("+" + pct + "% MAGAZINE");
      else if (k === "reserveMult") out.push("+" + pct + "% RESERVE");
      else if (k === "reloadMult") out.push("-" + Math.abs(pct) + "% RELOAD TIME");
      else if (k === "speedMult") out.push("+" + pct + "% SPEED");
      else if (k === "jumpMult") out.push("+" + pct + "% JUMP HEIGHT");
      else if (k === "dashCdMult") out.push("-" + Math.abs(pct) + "% DASH RECHARGE");
      else if (k === "scoreMult") out.push("+" + pct + "% SCORE");
      else if (k === "twinMult") out.push("+" + pct + "% BOSS DAMAGE");
      else if (k === "extraJumps") out.push("+" + v + " AIR JUMP");
      else if (k === "armorStart") out.push("+" + v + " ARMOR SHARD");
      else if (k === "secondWind") out.push("REVIVE AT " + Math.round(v * 100) + "% HP");
      else if (k === "healPerSec") out.push("REGEN " + v + " HP/S");
      else if (k === "leechKills") out.push("+1 HP PER " + v + " KILLS");
      else if (k === "weakRefund") out.push("+" + v + " ROUNDS ON WEAK SPOTS");
      else if (k === "luck") out.push("HIGH AMMO ROLL " + Math.round(v * 100) + "%");
    }
    return out.join("  ·  ");
  }

  /* ---- animated 2D item preview (2D build only) ---- */
  function startLoop() {
    if (ui.raf) return;
    ui.lastT = 0;
    const step = (ts) => {
      ui.raf = 0;
      if (!ui.open) return;
      const t = ts / 1000;
      const dt = ui.lastT ? Math.min(0.05, t - ui.lastT) : 0.016;
      ui.lastT = t;
      if (ui.flashT > 0) ui.flashT -= dt;
      if (ui.clickPulse > 0) ui.clickPulse = Math.max(0, ui.clickPulse - dt * 2.2);
      drawPreview(t);
      ui.raf = window.requestAnimationFrame(step);
    };
    ui.raf = window.requestAnimationFrame(step);
  }

  function drawPreview(t) {
    const cv = $("shopCanvas");
    if (!cv) return;
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    const W = cv.width, H = cv.height;
    const it = BY_ID[ui.selected] || ITEMS[0];
    ctx.clearRect(0, 0, W, H);
    const bg = ctx.createRadialGradient(W / 2, H * 0.46, 10, W / 2, H * 0.46, W * 0.72);
    bg.addColorStop(0, "rgba(22, 44, 64, 0.95)");
    bg.addColorStop(0.6, "rgba(8, 18, 30, 0.96)");
    bg.addColorStop(1, "rgba(3, 8, 14, 1)");
    ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
    /* perspective floor grid */
    ctx.save();
    ctx.strokeStyle = "rgba(77, 247, 255, 0.14)";
    ctx.lineWidth = 1;
    for (let i = 0; i <= 10; i += 1) {
      const y = H * 0.72 + (i / 10) * (H * 0.28);
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
    }
    for (let i = -6; i <= 6; i += 1) {
      ctx.beginPath(); ctx.moveTo(W / 2 + i * 34, H * 0.72); ctx.lineTo(W / 2 + i * 120, H); ctx.stroke();
    }
    ctx.restore();
    /* orbiting rings */
    const cx = W / 2, cy = H * 0.44;
    const pulse = 1 + Math.sin(t * 2.6) * 0.04 + ui.clickPulse * 0.12;
    ctx.save();
    ctx.translate(cx, cy);
    for (let r = 0; r < 3; r += 1) {
      const rad = (34 + r * 16) * pulse;
      ctx.strokeStyle = hexA(it.color, 0.55 - r * 0.13);
      ctx.lineWidth = 2 - r * 0.4;
      ctx.beginPath();
      ctx.ellipse(0, 0, rad, rad * (0.34 + 0.06 * Math.sin(t * 1.7 + r)), t * (0.5 + r * 0.35) * (r % 2 ? -1 : 1), 0, Math.PI * 2);
      ctx.stroke();
    }
    /* item core: rotating diamond */
    const bob = Math.sin(t * 1.9) * 5;
    ctx.translate(0, bob);
    ctx.rotate(Math.sin(t * 0.9) * 0.16);
    const g = ctx.createRadialGradient(0, 0, 2, 0, 0, 44);
    g.addColorStop(0, hexA(it.color, 0.95));
    g.addColorStop(0.45, hexA(it.color, 0.35));
    g.addColorStop(1, hexA(it.color, 0));
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(0, 0, 48 * pulse, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = it.color; ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.moveTo(0, -26); ctx.lineTo(22, 0); ctx.lineTo(0, 26); ctx.lineTo(-22, 0); ctx.closePath(); ctx.stroke();
    ctx.fillStyle = hexA(it.color, 0.22); ctx.fill();
    ctx.restore();
    /* holo glyph */
    ctx.save();
    ctx.translate(cx, cy + bob * 0.6);
    ctx.fillStyle = it.color;
    ctx.shadowColor = it.color; ctx.shadowBlur = 14;
    const shapes = { heart: "M0 8 C-10 1 -12 -5 -7 -8 C-3 -10 0 -7 0 -4 C0 -7 3 -10 7 -8 C12 -5 10 1 0 8 Z", bolt: "M2 -11 L-6 1 L0 1 L-2 11 L7 -2 L1 -2 Z", star: "M0 -10 L3 -3 L10 -3 L4 2 L6 9 L0 5 L-6 9 L-4 2 L-10 -3 L-3 -3 Z" };
    ctx.beginPath();
    ctx.fill(new Path2D(shapes[it.glyph] || shapes.star));
    ctx.restore();
    /* scan line sweeping */
    const sy = (t * 0.45 % 1) * H;
    const sg = ctx.createLinearGradient(0, sy - 16, 0, sy + 16);
    sg.addColorStop(0, hexA(it.color, 0)); sg.addColorStop(0.5, hexA(it.color, 0.22)); sg.addColorStop(1, hexA(it.color, 0));
    ctx.fillStyle = sg; ctx.fillRect(0, sy - 16, W, 32);
    /* title + price */
    ctx.save();
    ctx.textAlign = "center";
    ctx.fillStyle = "#e8f6ff";
    ctx.font = "700 20px 'Segoe UI', system-ui, sans-serif";
    ctx.fillText(it.name, cx, H - 30);
    ctx.fillStyle = it.color;
    ctx.font = "600 13px 'Segoe UI', system-ui, sans-serif";
    ctx.fillText(fmt(it.price) + " XP  ·  ONE RUN", cx, H - 11);
    ctx.restore();
  }

  function hexA(hex, a) {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || "#4df7ff"));
    if (!m) return `rgba(77,247,255,${a})`;
    const n = parseInt(m[1], 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
  }

  NS.shop = {
    version: "1.0.0",
    open, close,
    items, item, fxOf, fxText,
    itemsJson,
    isOpen: () => ui.open,
    select(id) { if (BY_ID[id]) { ui.selected = id; render(); } },
    render,
    state: () => ui
  };
})();
