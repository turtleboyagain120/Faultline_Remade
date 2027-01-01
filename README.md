# FAULTLINE: REMADE — v1.0.0 (Final Release)

**RUN. SHOOT. SURVIVE THE SKYLINE.** A free, complete, open-source remake of the original **FAULTLINE** rooftop momentum shooter, rebuilt from the ground up for the browser in **2D and 3D**.

**Don't pay for it. Don't sign up for it. Download it, open it, and play it free.** The complete game is in this folder: 180 files, both builds, Story Mode, the Experimental Lab, Speedrun, Online 1V1, full audio, touch controls, and a diagnostics/repair toolkit. No account, no ads, no microtransactions, no paywall, no demo cut-off, no installer, no admin rights. Apache-2.0 licensed, so you can also share it, fork it, or host it on your own site.

> **Direct 2D play link (inside this project):** [`index.html`](index.html) · **3D build:** [`index3d.html`](index3d.html) · **Online 1V1:** [`online.html`](online.html)
>
> **Fastest launch:** open a terminal in this folder and run `python3 launcher.py` — then play at `http://127.0.0.1:8412/`.

---

## Why you should install and play FAULTLINE: REMADE for free

- **It is the full game, not a teaser.** Every mode, weapon, story session, 3D course, track and tool is included. There is nothing to unlock with money.
- **Two games in one folder.** A punchy 2D rooftop shooter and a real 3D build with **Skyway Runner** and the third-person **Skyway Parkour** platformer, sharing one save and one settings profile.
- **The original Faultline is in here.** The cyan runner, red mercenaries, orange elites, the rooftop skyline, the movement set (double jump, wall jump, slide, dash) and the Evil Twin all carry over. The original Beta 1 starter art is archived in-game under **EXTRAS → ORIGINAL FAULTLINE ARCHIVE**.
- **It actually takes time to beat.** Story Mode is **10 full sessions**, each ending with the **Evil Twin** boss. New profiles start at **0%** — XP 0, Story 0/10, every unlock locked — and only Session 1 is open. Progress saves as you play.
- **A reason to keep playing.** Beat the Evil Twin to clear a loop, unlock the Experimental Lab and Extras, push into Speedrun and Hardcore, earn XP for the 20-item Shop, chase 5 Speedrun clears for the **Ultimate Custom Roof**, and hunt the secret **Vault**.
- **Built for normal PCs, too.** Five real graphics presets including **BROKE PC MODE**, automatic performance assistance, frame limiter, UI scaling, readable text, high contrast, color filters, reduce motion and full key rebinding.
- **Plays how you want.** Keyboard and mouse, gamepad, or an on-screen touch pad with auto-aim (2D). The 3D build adds wall-run, wall-kick, air dash, double jump, mantle, boost pads and crumbling decks.
- **No lock-in.** Saves live in your browser (plus optional launcher-side `saves/` copies); you can export/import save bundles, reset all progress with confirmation, and restore a recovery snapshot.
- **Open source.** Apache-2.0. Read it, mod it, learn from it, share it with friends — legally and for free.

**If you enjoy tight movement shooters, free fan remakes, or the original Faultline, install it now and tell a friend.** The best way to support a free game is to play it and pass it on.

---

## FAULTLINE: REMADE v1.0.0 vs. the original FAULTLINE

| | Original **FAULTLINE** (Beta 1, by turtleboyagain120) | **FAULTLINE: REMADE v1.0.0** |
|---|---|---|
| **What it is** | The original 2D rooftop momentum shooter starter release | A complete remake and expansion using the original's identity, starting art bundle and Apache-2.0 license |
| **Perspective / engine** | 2D browser shooter | 2D Canvas build **plus** a 3D build using bundled PlayCanvas Engine 1.77.0 over native WebGL2 (with built-in fallback) |
| **Movement** | Run, jump, double jump, wall jump, slide, dash, air strafe | All of that, refined with air-turn, mantling, melee combos, push, takedown and touch auto-aim |
| **Story** | Core run and boss | **STORY MODE — 10 sessions**, each with lore, tips, a mini-lesson and an Evil Twin fight |
| **Rooftop runs** | Core loop | Endless seeded city: 20+ section archetypes, weather events, checkpoints, destructibles, power drops, weapon caches, armor shards |
| **Boss** | Evil Twin | Evil Twin that mirrors your most-used tactic, learns at half health and returns harder every loop |
| **Arsenal** | Starter weapons | **15 weapons** with random 3-gun loadouts per run, low/high ammo rolls, weak spots, combos and power-up belt |
| **Enemies** | Mercenary enemies, elites, drones | **17 enemy roles** with awareness, line of sight, Tactic AI dodging/leading and physical ragdolls |
| **Modes** | One core game | Campaign, Story Mode, **11 Experimental Lab modes**, Speedrun, **3D Skyway Runner**, **3D Skyway Parkour** (5 stages), Ultimate Custom Roof, secret Vault, Online 1V1 |
| **Progression** | None | XP (capped at 20,000), 20-item Shop, hardcore clears, unlock chain, recovery save, **fresh starts at 0%** |
| **Audio / art** | Original starter assets | 11 real CC0 music tracks (2D + 3D), 17 CC0/CC-BY SFX samples + menu accept, Poly Haven textures, blood decals, 40 original Beta 1 SVGs archived, 25 animation clips + 5 baked sheets |
| **Online** | None | Local-first **ONLINE 1V1** with signed inputs, commit-reveal and PeerJS/MQTT relays (see `docs/ONLINE.md`) |
| **Quality of life** | Minimal | 7 settings tabs, 5 presets, remappable keys, touch controls, gamepad, session review, Diagnostics, Quick Repair, backups, exports |
| **Cost** | Free | **Free** (Apache-2.0; no purchase, account, ads or microtransactions) |

The original FAULTLINE is preserved and credited; its 40 starter SVGs and 6 design notes ship in `assets/original-bundle/` and are browsable in-game. FAULTLINE: REMADE is a remake/expansion, not an official commercial sequel.

---

## Quick start — launch it now

### Option 1: Launcher (recommended)

Requires Python 3.9+ (standard library only — no pip, no npm, no build step).

```bash
cd faultline-remade        # or: cd FAULTLINE_v1.0.0  (clean publish folder)
python3 launcher.py
```

The launcher verifies the installation, starts a local server, waits until it is ready and opens **`http://127.0.0.1:8412/`** in your browser. Press **Ctrl+C** to stop.

Useful commands:

| Command | What it does |
|---|---|
| `python3 launcher.py` | Check, serve and open the game |
| `python3 launcher.py check` | Verify all 180 files against `data/manifest.json`, registries and embedded animation data |
| `python3 launcher.py version` | Show the v1.0.0 version registry and module versions |
| `python3 launcher.py backup` | Make a verified backup archive of data, saves and release files |
| `python3 launcher.py restore --latest` | Verify and restore a backup (replaced files are quarantined) |
| `python3 launcher.py repair` | Run safe repair procedures from `data/repairs.json` |
| `python3 launcher.py analyze` | Run the offline animation frame analyzer |
| `python3 launcher.py watch` | Optional foreground integrity watcher (Ctrl+C stops it) |
| `python3 launcher.py errors export.json` | Summarize a Diagnostics error export |

### Option 2: Double-click or open `index.html` directly

Open **`index.html`** in Chrome, Edge, Firefox or Safari. The 2D build runs straight from disk (`file://`) because the animation dataset and registries are embedded in the scripts. The 3D build is **`index3d.html`**; Online 1V1 is **`online.html`**.

For the full experience (server-side save copy, file repair endpoints, escaped `file://` restrictions), use the launcher or any static web server:

```bash
python3 -m http.server 8080
# then open http://127.0.0.1:8080/index.html
```

### Option 3: Publish it on a platform

Create a ZIP with **`index.html` at the root** and upload it to any static host or web-game platform (itch.io HTML5, GitHub Pages, Netlify, a school server, your own site). No server-side runtime is required for single-player. The clean release folder is `FAULTLINE_v1.0.0/` and its ZIP is `FAULTLINE_v1.0.0.zip`.

### First 60 seconds

1. Read the startup notice and click **I CONFIRM — START THE GAME** (the only thing the silent gate does is start boot and audio; nothing is collected before it).
2. On the menu, click **RUN THE CITY** for a regular run, or **STORY MODE · 0/10** to start Session 1.
3. Move with **A / D**, jump with **Space**, aim with the mouse, fire with **left click**, punch with **F**, pause with **Esc**.
4. Defeat enemies, reach the gate, kill the **EVIL TWIN**, and clear the loop.

---

## Fresh players start at 0% — saves, story progress and reinstall behaviour

This is intentional and verified in v1.0.0:

- **A new browser profile / new installation / cleared site data starts with nothing completed:** `XP 0 / 20,000`, `STORY 0/10`, `LOOP 0/6`, `HARDCORE 0/2`, Shop empty, no unlocks, no records, no story sessions cleared.
- **Only Story Session 1 is selectable.** Sessions 2–10 are locked until the previous session is cleared. The menu button reads **STORY MODE · 0/10**; it never shows an auto-completed story to a beginner.
- **The first run does not auto-complete Story Mode.** Story progress only advances when you defeat the Evil Twin inside that actual Story session. Normal runs and replays do not grant new story credit, and replaying a cleared session gives **no bonus XP** (`REPLAY (no bonus XP)`).
- **It takes real play time.** Each of the 10 story sessions is a complete run ending in an Evil Twin boss fight. Clearing sessions 1–10 awards 275, 300, 325, 350, 375, 400, 425, 450, 475 and 500 XP respectively (3,875 XP total from story clears alone, plus kills, loops and other play). Unlock milestones continue beyond story: Speedrun needs Story complete **and** a regular loop-6 clear; Hardcore needs 2/2 Speedrun sessions; Ultimate Custom Roof needs Story complete **and** 5 Speedrun clears. No timers, dailies or chores pad this — it is skill and progression.
- **Returning players keep their data.** Saves use stable storage keys (`fl3:profile` in localStorage, IndexedDB `faultline-profile`, optional launcher `saves/profile.json` + `saves/profile.db`). Updating to v1.0.0 does not wipe existing progress or shop purchases. The profile sanitizer repairs invalid values without resetting valid saves.
- **Reinstalling or moving to a clean machine starts fresh at 0%.** A new copy/unzip has no `saves/` folder and no browser storage for that origin, so there is nothing to carry over unless you export/import a save bundle yourself.
- **You are always in control of the save.** Main menu → **RESET ALL PROGRESS** requires a second confirmation click, makes a recovery snapshot first, and shows **RESTORE RECOVERY SAVE** in the same dialog. Settings → DATA has **EXPORT SAVE DATA**, **IMPORT SAVE DATA** and **CLEAR RECORDS**. Diagnostics → SAVE DATA has full export/import with validation.

### What is saved where

| Data | Where it lives | Notes |
|---|---|---|
| XP, Story (done/complete), unlocks, Shop owned/equipped, run records, stats | `fl3:profile` (localStorage), IndexedDB `faultline-profile`, launcher `saves/profile.json` + `saves/profile.db` | Newest `updatedAt` wins on boot; valid existing saves are adopted |
| Settings / key bindings | `fl3:settings` (+ last-known-good backup) | Apply live and persist across both builds and reloads |
| Run checkpoint | `fl3:checkpoint` | Used by **RESTORE RUN** on the 2D menu |
| Records | `fl3:records`, `fl3:records3d`, `fl3:lab.*` | Shared across 2D and 3D |
| Recovery snapshot | `fl3:recovery` (+ launcher `/api/recovery`) | Written before RESET ALL PROGRESS |
| Session counter | browser storage | Clearing site data resets the session number to 1 |

**Browser storage vs launcher storage:** on a static host or double-click, progress is saved in that browser's local storage. When served by `launcher.py`, the page also posts the profile to the local launcher (`saves/`), which helps if browser data is cleared. On a static preview server that has no API, the browser logs a harmless 404/405 for `/api/profile`; the game stays fully playable and uses browser storage. See *Known limitations*.

---

## What is in FAULTLINE: REMADE v1.0.0

| Content | Count / detail |
|---|---|
| Release files | **180** catalogued files (25 JS modules, 9 data registries, 15 animation frame files, 9 textures, 41 audio files, 1 model, 46 original-bundle files, 5 docs, 8 tools, 6 tests, 4 vendor libraries, 11 root files), plus the shipped repair snapshot `backup/healthy_files.zip` |
| Builds | 2D campaign (`index.html`), 3D (`index3d.html`), Online 1V1 (`online.html`), standalone PC requirements page |
| Story | 10 sessions with lessons, lore, tips, Evil Twin boss and unlock chain |
| Weapons | 15: AR, SMG, Shotgun, Burst Rifle, DMR, Flak Cannon, Seeker, Arc Launcher, Railgun, Pistol, Flamer, Cryo Rifle, Toxin Sprayer, Arc Rifle, Rivet Gun |
| Enemy roles | 17: rusher, suppressor, guard, sniper, drone, elite, twin, pyro, cryo, toxin, arc, bulwark, medic, jet, bomber, marksman, juggernaut |
| Experimental Lab | 11 modes (4 open with Lab, 4 after 1 Speedrun clear, 3 after Hardcore 2/2) + 3 optional system switches |
| Speedrun | 5 gameplay categories, practice, splits, PB, history, local diagnostics — no online leaderboard claimed |
| 3D | **Skyway Runner** (3D rooftop combat) + **Skyway Parkour** (5 stages; 2 story-locked bonus stages) |
| Quality presets | LOW, MEDIUM, HIGH, ULTRA, BROKE PC MODE |
| Music / SFX | 11 real CC0 music tracks (OGG + MP3 fallback), 17 real SFX samples, menu accept WAV, procedural WebAudio fallback bank |
| Animation | 25 CSV skeletal clips + 5 baked sheets = 30 registered resources, shared rig, keyframed 2D melee clips |
| Online | Local-first 1v1 duel with 3 seeded weapons per player, unlimited ammo, signed inputs, commit-reveal (Mode B peer lockstep) |
| Save systems | localStorage + IndexedDB + optional launcher server save + recovery + export/import |

### How to beat the game

1. **Regular run:** survive the rooftop stream, reach the gate, defeat the **Evil Twin**, clear the loop, then take **NEXT LOOP** for a harder city. Loops escalate enemy pressure and twin health. Clear loop 6 (with Story complete) to unlock **Speedrun**.
2. **Story Mode:** clear 10 sessions in order. Each ends by defeating the Evil Twin. Session 10 sets `STORY COMPLETE` and unlocks **EXPERIMENTS** and **EXTRAS** (including the Threat & Arsenal Guide and Original Faultline Archive).
3. **Experimental Lab:** 11 remixes with separate records. 4 modes open with the Lab; 4 open after 1 Speedrun clear; Blackout, Twin Gauntlet and Overdrive open after both Hardcore Speedrun sessions.
4. **Speedrun:** unlocks after Story complete + regular loop-6 clear. Hardcore sessions (2/2) unlock the **Shop** (20 power-ups, 6 owned max, 2 equipped per run, consumed on run start).
5. **Ultimate Custom Roof:** Story complete + 5 Speedrun clears unlocks a custom night where you set 17 enemy levels from 1 to 99; higher levels raise night pressure. Beat the Evil Twin to clear the night.
6. **3D Skyway Parkour:** stages 1–3 are open; stages 4 (Storm Gallery) and 5 (Zero-G Keep) unlock when Story Mode is complete in the 2D build (shared profile).
7. **The Vault:** a secret challenge area exists for players who explore. No spoilers here — check the in-game hints and archives.

### Story Mode sessions

| # | Session | Lesson |
|---|---|---|
| 1 | THE FALL | Move like a runner |
| 2 | THE SCARF | Dash and slide |
| 3 | THE GRAV GLOVE | Air control |
| 4 | THE FIRST GUN | Deal with the deal |
| 5 | STAGGER | Weak spots and takedowns |
| 6 | THE DROP | Grab what they drop |
| 7 | THE PUSH | Push and shield |
| 8 | THE TWIN | The Evil Twin and loops |
| 9 | THE BEACON | Score, style and overdrive |
| 10 | THE NINTH WAVE | Use everything |

### The 15 weapons

| Weapon | Role |
|---|---|
| AR | Balanced automatic rifle |
| SMG | Very fast fire, wide spread |
| Shotgun | Six-pellet close-range burst |
| Burst Rifle | Three-round burst |
| DMR | High damage, 2.2× weak-spot multiplier |
| Flak Cannon | Eight-pellet heavy knockback |
| Seeker | Homing rounds |
| Arc Launcher | Explosive splash damage |
| Railgun | High damage, pierces up to 4 enemies |
| Pistol | Reliable sidearm with infinite reserve |
| Flamer | Rapid short-range stream |
| Cryo Rifle | Slows enemies |
| Toxin Sprayer | Damage over time |
| Arc Rifle | Piercing energy shots |
| Rivet Gun | Heavy, fast rivet rounds |

Every new run/loop deals **3 random guns** with their own low/high magazine and reserve rolls. Enemies drop guns, hearts, ammo, armor shards and power-ups; hold up to two power-ups on the belt (1/2 select, hold V to drop).

---

## Controls

### 2D build (`index.html`) — keyboard + mouse defaults

| Action | Binding |
|---|---|
| Run | A / D or Left / Right |
| Jump / double jump | Space |
| Wall jump | Space while sliding down a wall face |
| Slide | S |
| Dash | Left Shift |
| Aim / fire | Mouse / left click (hold for auto) |
| Shotgun quick-fire | Right click (when carrying the shotgun) |
| Reload / next / previous weapon | R / mouse wheel up / mouse wheel down |
| Punch | F |
| Assisted combat burst / takedown on a staggered enemy | E |
| Push (finisher at ≤ 1.5 HP) | C |
| Grab ragdoll shield (G) | G near a downed enemy (absorbs 7 shots) |
| Power-up slot 1 / 2 / drop | 1 / 2 / hold V about 0.55 s |
| Pause / mute | Esc / M |
| Performance monitor / dev overlay | F3 / F5 |
| AI mode (session only, never saved) | F4 or the menu AI MODE button |

### Touch (2D build, phones and tablets)

Settings → GAMEPLAY → **TOUCH CONTROLS**: `AUTO` (touch devices), `ON`, `OFF`. The pad shows only while the HUD is live; it hides on pause, death and menus. In portrait a hint asks you to rotate to landscape. Buttons: ◀ ▶ run, JUMP, SLIDE, DASH, FIRE (orange), PUNCH (cyan), TKDN, RLD, SWAP, II pause. Touch mode auto-aims at the nearest live enemy up to 700 px; moving the mouse returns aim control to the mouse. The punch chain is jab → cross → hook → uppercut (tap PUNCH again inside the chain window; a 0.45 s pause resets to the jab). Shotgun quick-fire and Push have no touch button. **The 3D build has no touch controls.**

### 3D build (`index3d.html`)

**Skyway Runner:** A/D strafe · Space jump/double jump · Shift dash · mouse aim · left click fire · R reload · F or right-click punch (staggers) · E takedown on a staggered enemy · 1/2 select power-up · hold V drop · Esc pause. Camera can be side or chase.

**Skyway Parkour:** WASD camera-relative run · mouse look (click canvas to capture, Esc releases) · Space jump / double jump spin / wall-jump on lit walls · Shift air dash (one per airtime) · Ctrl or X slide (fits under amber bars) · wall-run on lit cyan walls · ledge mantle while airborne · R reset to checkpoint (+2 s, −10 points, +1 fall) · Esc pause · F3/F5 overlays.

**Stages:** 1 ROOFTOP RUN (par 0:42), 2 CRANE YARD (0:52), 3 NEON SPIRE (1:00); locked until Story Mode is complete: 4 STORM GALLERY (0:50), 5 ZERO-G KEEP (1:06). Medals: GOLD ≤ par, SILVER ≤ 1.35× par, else BRONZE. Checkpoints +50 / +8 flow, shards +100 / +6 flow (5 per stage), PEAK FLOW +150 at 100 flow.

### Gamepad (`Gamepad API`, standard mapping)

Left stick run · A jump · LT slide · LB dash · RT fire · RB shotgun · X assisted combat · Y reload · B cycle weapon · Start pause · D-pad right grab shield. Settings → CONTROLS also offers response curve, stick deadzone, aim assist strength and full key rebinding (25 rebindable actions for 2D).

Full details: [`docs/CONTROLS.md`](docs/CONTROLS.md).

---

## Modes in detail

### Experimental Lab (11 modes + 3 optional switches)

Open the Lab from the main menu. Records are per mode; each mode changes rules without touching your profile.

| Mode | Rule | Unlock |
|---|---|---|
| GLASS CANNON | Everyone dies in one hit | Lab |
| SWARM | ×2 enemy spawns | Lab |
| LOW GRAV | Floatier jumps, wider arcs | Lab |
| FLOOR IS LAVA | Ground damage; keep moving | Lab |
| SECOND WIND | One revive per run | 1 Speedrun clear |
| RANDOMIZER | Chaos events | 1 Speedrun clear |
| ONE GUN | Single random weapon, more pickups | 1 Speedrun clear |
| GIANT | Larger enemies and ragdolls | 1 Speedrun clear |
| BLACKOUT | Fog of war | Hardcore 2/2 |
| TWIN GAUNTLET | Evil Twin returns faster and stronger | Hardcore 2/2 |
| OVERDRIVE | Score ×4 | Hardcore 2/2 |

Optional switches: **AUTO-PLAY DEMO** (attract mode), **RAGDOLL PHYSICS** (on by default) and **PHYSICAL BULLETS** (on by default).

### Speedrun

5 categories: **Any%**, **100%**, **Glitchless**, **No Major Skips** and **Hardcore** (full rules in the in-game panel). Pick a category, optional difficulty, optional practice section, then START RUN. In a run: H or HUD RESTART restarts, Esc pauses (timer freezes). Result card: RUN AGAIN, SPEEDRUN MENU, HISTORY. Practice runs start from a section/checkpoint and never write personal bests. Personal bests, splits and history are local — there is no global online leaderboard.

### 3D build

- **Skyway Runner:** 3D rooftop combat with the same weapon, power-up and takedown systems, 3D enemies, air control, checkpoints and a 3D menu with five quality presets (LOW, MEDIUM, HIGH, ULTRA, BROKE PC MODE).
- **Skyway Parkour:** five stages with flow, shards, medals, ghost-quality timing and records, playable from the 3D menu; stages 4–5 unlock with Story completion.
- **Engine honesty:** Skyway Runner and Skyway Parkour run on the **bundled PlayCanvas Engine 1.77.0** (MIT, `vendor/playcanvas.min.js`) using a shared **WebGL2** context (`sameContext: true`), split shaders, GPU instancing and mesh pooling. A built-in raw WebGL2 fallback renderer exists for unsupported cases. No remote engine CDN is needed.

### ONLINE 1V1 (`online.html`)

Local-first two-player duel: 3 seeded weapons each, unlimited ammo, signed inputs, commit-reveal protocol, room links, bots/practice and connection setup documented in [`docs/ONLINE.md`](docs/ONLINE.md). It uses bundled PeerJS 1.5.5 and MQTT.js 5.18.1 for signaling/relay and TweetNaCl 1.0.3 for signatures. No central account or matchmaking service is included; peers connect by room code/link through public or configured relays. Online play needs a network connection; single-player does not.

---

## Controls, settings, accessibility and performance

### Settings

Open Settings from the main menu or the pause menu (2D has 7 tabs; 3D shows its own panel):

- **GAMEPLAY:** difficulty, auto-aim, touch controls (AUTO/ON/OFF), AI mode, ragdoll physics, physical bullets, damage numbers, screen shake, reduced motion, performance overlay, FPS cap.
- **GRAPHICS:** quality preset (LOW / MEDIUM / HIGH / ULTRA / BROKE PC MODE), render scale, particles, bloom, CRT scanlines, screen flash, fullscreen, VSync hint. 3D exposes the five presets and camera mode.
- **ACCESSIBILITY:** high contrast, readable text size, colorblind filter (none / protanopia / deuteranopia / tritanopia), reduce motion, UI scale, large hit feedback, hold-to-confirm hints.
- **AUDIO:** master, music, SFX, UI volume and mute. **M** toggles mute anywhere.
- **CONTROLS:** 25 rebindable actions, gamepad response curve, deadzone, aim assist strength, reset bindings.
- **DEBUG:** performance overlay, diagnostics shortcut, error-log controls, safe-mode indicators.
- **DATA:** **EXPORT** save data, **IMPORT** save data, **CLEAR** records (two-click confirm), reset settings. In 3D the same DATA action buttons are wired in the 3D Settings panel; IMPORT opens Diagnostics → SAVE DATA.

Settings persist in `fl3:settings` (with a last-known-good backup) and apply to both builds. Invalid saved settings are repaired to defaults without crashing.

### Accessibility and comfort

Keyboard-only menu navigation, visible focus rings, ARIA labels on icon buttons, live-region announcements for toasts, readable text mode, high-contrast mode, colorblind filters, reduce-motion, UI scaling, screen-shake/flash toggles, mouse sensitivity/invert-Y, touch pad with one-button auto-aim, photosensitivity warning on the startup gate, and no essential information conveyed by color alone (labels, numbers and icons accompany color). The original art direction is preserved.

### Performance and graphics presets

Five presets adjust render scale, shadows, bloom/glow, particle budgets and draw distance: **LOW**, **MEDIUM**, **HIGH**, **ULTRA** and **BROKE PC MODE** (minimum resolution, effects off, frame limiter, extra assistance). The 3D renderer uses the same WebGL2 context across menu/runner/parkour switches (`sameContext: true`) and resizes the drawing buffer to the window. Measured numbers from the final QA machine are reported in [`TEST_REPORT.md`](TEST_REPORT.md) — they are noisy headless Chromium measurements on integrated graphics, not universal benchmarks.

---

## Technical architecture (short version)

- **No build step, no npm runtime.** Plain ES5/ES6 browser scripts loaded in dependency order. `index.html` loads 21 scripts (25 JS modules total, 4 vendor files), `index3d.html` loads 11.
- **2D:** HTML5 Canvas 2D (`js/game.js`, `js/engine.js`), custom physics/AI/combat, 30 registered animation resources (25 CSV skeletal clips + 5 baked sheets) using a shared rig, procedural fallback SFX and keyframed melee combos.
- **3D:** PlayCanvas Engine 1.77.0 over WebGL2 (`js/game3d.js`, `js/hero3d.js`, `js/fps3d.js`, `js/glmath.js`), with a raw WebGL2 fallback and shared context; skyway environment generated procedurally with instanced geometry.
- **Data-driven rules:** `data/balance.json`, `data/modes.json`, `data/tips.json`, `data/settings-defaults.json`, `data/errors.json`, `data/repairs.json`, `data/version.json`, `data/dependencies.json`, `data/manifest.json`. `js/rules.js` holds the 15-weapon and 17-enemy tables read by combat.
- **Profile:** `js/profile.js` — storage adapter (localStorage → IndexedDB → optional launcher API), sanitizer, XP/unlocks, recovery snapshots, export/import. Fresh profiles are created with zero progress; existing valid profiles are kept.
- **Diagnostics:** `js/diagnostics.js` — error capture, export, import, repair counts, SAVE DATA tab, announcement live region.
- **Launcher/tools:** `launcher.py` (serve, check, backup, restore, repair, analyze, watch), 8 tools in `tools/` (manifest build, dataset embed, asset generation, checksum and PowerShell signing helpers) and the test suite in `tests/`.
- **Full module map:** [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

### Audio and art credits (honest summary)

- **Music:** 11 real CC0 tracks (menu synthwave theme + section themes), playable as OGG with MP3 fallback; one shared music director crossfades by section, and pause ducks to 28% / 84% speed with reverb tail.
- **SFX:** 17 real CC0 / CC-BY 3.0 samples plus a generated menu-accept WAV; a procedural WebAudio fallback bank covers missing/failed files. Audio unlocks on the first user gesture and respects browser autoplay rules.
- **Textures:** 9 texture assets including Poly Haven CC0 ridge/sandstone rock sets and original title/logo art. Blood decals are in-canvas.
- **Original Faultline bundle:** 40 original starter SVGs + 6 notes (Apache-2.0) archived in `assets/original-bundle/` and viewable in-game via EXTRAS → ORIGINAL FAULTLINE ARCHIVE.
- **Libraries:** PlayCanvas 1.77.0 (MIT), PeerJS 1.5.5 (MIT), MQTT.js 5.18.1 (MIT), TweetNaCl 1.0.3 (public domain). Optional Glitchless browser SDK is loaded from jsDelivr for optional telemetry/bug reporting; see Known limitations.
- **Detailed credits:** [`credits.txt`](credits.txt).

### File map (180 files)

```
index.html, index3d.html, online.html, pc-requirements.html
styles.css, credits.txt, launcher.py, README.md, LICENSE, CHANGELOG.md, TEST_REPORT.md, .gitignore
js/            25 modules (engine, game, game3d, profile, story, shop, combat, ai, audio, ...)
data/          9 JSON registries
animation/     15 CSV clip + 5 baked sheet resources
assets/audio/  2 music sources + 22 rendered music files + 17 SFX (+ README)
assets/textures/ 9 texture assets (+ README)
assets/model/  1 JSON model
assets/original-bundle/ 40 SVGs + 6 notes (Apache-2.0 archive)
vendor/        playcanvas.min.js, peerjs.min.js, mqtt.min.js, tweetnacl.min.js
docs/          ARCHITECTURE, CONTROLS, ANIMATION, ONLINE, SIGNING
backup/        healthy_files.zip (Quick Repair snapshot, not counted in catalog)
server/        optional LAN/relay helper scripts
```

`Publish assets/` (old v2.2.0 screenshots/marketing kit) and test screenshots are intentionally not part of the release. The catalog and checksums in `data/manifest.json` / `SHA256SUMS.txt` cover exactly the 180 runtime files.

### Launcher, backups, repair and diagnostics

- **`python3 launcher.py check`** verifies the 180-file catalog, checksums, registries, JSON validity and embedded animation data.
- **Diagnostics** (in-game) captures runtime errors per session, runs quick repairs, exports a bundle, and imports a validated save bundle.
- **Backups:** `python3 launcher.py backup` writes a verified archive; `restore --latest` verifies the archive and quarantines replaced files; `repair` runs the safe procedures defined in `data/repairs.json`.
- **Error registry:** `data/errors.json` lists 46 historical defects that were found in real runs and fixed. Historical changelog/report entries are kept in [`CHANGELOG.md`](CHANGELOG.md) and [`TEST_REPORT.md`](TEST_REPORT.md); current release facts are v1.0.0.

---

## v1.0.0 — what changed in the final release pass

- **Rebranded to v1.0.0** everywhere current-facing: page titles/meta, menu header (`REMAKE v1.0.0`), credits, launcher, manifest/registries, docs, error registry, server helpers and this README. Historical entries in `CHANGELOG.md`, `TEST_REPORT.md` and `tests/history.json` are kept as history.
- **Fixed a confirmed 3D menu layout defect:** the compact button grid (Animation Lab, Reset Progress, Diagnostics, Online 1V1, PC Requirements) overflowed its fixed 95 px columns and label text overlapped at desktop and mobile widths. It now uses auto-fit columns (min 150 px, max 560 px / 92vw), wraps labels, and gives long buttons a full row.
- **Fixed Settings → DATA actions:** 2D IMPORT SAVE DATA was a no-op and 3D DATA rows had labels with no controls. Both builds now offer EXPORT / IMPORT / CLEAR; IMPORT opens Diagnostics → SAVE DATA, EXPORT downloads a save bundle, CLEAR needs two clicks and only clears records.
- **Fixed stale branding and credits:** title/meta tags, credits release highlights, file count (180) and third-party/runtime disclosures now match reality.
- **Verified fresh-player progress:** clean storage starts at XP 0, STORY 0/10, LOOP 0/6, HARDCORE 0/2, unlocks off and only Story Session 1 open; no auto-completion was reproducible. Story completion, replay no-XP, reload persistence, reset with recovery and checkpoint restore were exercised.
- **Cleaned the release:** removed the stale `Publish assets/` marketing/screenshot kit, old ZIPs, generated screenshots, `backups/` runtime data and caches. The publishable game is the 180-file `FAULTLINE_v1.0.0/` folder and `FAULTLINE_v1.0.0.zip`.

No new features or redesigns were added in this pass. No gameplay, graphics or balance systems were rewritten.

---

## Verification and honest testing limits

Final QA was performed on **2026-12-31** on the delivered build. Highlights of what was actually executed (not just read):

- Static/integrity: `node --check` on all 25 JS modules; HTML parse checks for duplicate IDs and missing local references; `python3 tools/build_manifest.py`; `python3 launcher.py check` (**180 files**); `python3 tests/run_tests.py`; manifest checksum verification.
- Real browser (Chromium, Playwright-driven): startup gate, 2D/3D menu boot, fresh-profile 0% state, regular run movement/jump/fire/enemies/score, pause/resume/settings-from-pause, death/retry/exit, Story Session 1 boss clear (+275 XP, 1/10, next session unlocks), replay no bonus XP, reload persistence, reset cancel/arm/confirm + recovery restore, regular loop 1 clear (+330 XP), checkpoint save/restore, 2D/3D settings persistence, 3D quality presets and `sameContext: true` WebGL2, Skyway Runner and Skyway Parkour start/move/pause/resume/restart/exit, locked stage blocking, 3D menu button overflow measurement (fixed), Settings DATA action checks in both builds (fixed), audio context/track/mute state, mobile 390×844 layout and touch pad movement/pause, Online and PC Requirements pages, `?animlab=1` Animation Lab, and zero page-level JavaScript errors in the tested flows.
- **Not tested / environment unavailable:** Firefox, Edge and Safari were not available in the test environment (`NOT TESTED: ENVIRONMENT UNAVAILABLE`); no physical phone or tablet was connected (mobile layout/touch was emulated at 390×844 in Chromium); audio was validated by WebAudio state, active track names and mute/volume behaviour, not by ear; a full 10-session human playthrough and a two-browser Online 1V1 match were not completed; 3D Parkour enemy-death/retry was not exercised; Windows PowerShell signing scripts were not run on the Linux environment; CPU and memory usage were not profiled.
- **Performance:** the tested Chromium environment reported a hardware-accelerated WebGL2 context on an integrated Intel Iris Xe GPU (ANGLE D3D11). 2D ran around the low-to-mid 40 FPS range in the headless test; 3D quality presets were exercised, and Skyway Parkour was the heaviest scene and ran below 30 FPS at HIGH in earlier measurements on that GPU. Use LOW/BROKE PC MODE or the 2D build on integrated hardware. Exact numbers, ranges and caveats are in [`TEST_REPORT.md`](TEST_REPORT.md); no universal benchmark is claimed.

Full checklist and evidence: [`TEST_REPORT.md`](TEST_REPORT.md).

---

## Known limitations (read before reporting issues)

1. **Browser coverage:** fully exercised in Chromium only. The code uses standard Canvas 2D, WebGL2, WebAudio, localStorage/IndexedDB and ES2017+ JavaScript and should work in current Chrome/Edge/Firefox/Safari, but those engines were **not tested here**. Mobile browsers in particular were not tested on hardware.
2. **2D vs 3D touch:** touch controls exist only in the 2D build; the 3D build requires keyboard + mouse (Parkour needs mouse look). The 2D touch pad has no dedicated Shotgun quick-fire or Push button.
3. **3D performance on integrated GPUs:** Skyway Parkour is vertex- and effect-heavy; on the integrated test GPU it ran below 30 FPS at HIGH. Lower presets (LOW, BROKE PC MODE) reduce resolution and effects. 3D on software-only WebGL may be very slow; the 2D build is the recommended fallback.
4. **Optional Glitchless SDK and telemetry:** `index.html` and `index3d.html` include a `<script>` for the Glitchless browser SDK from jsDelivr (version 0.9.4). When online, the SDK may provide the optional F8 bug-report panel and, if **SHARE PERFORMANCE DATA** is enabled (default true in Settings → DATA), send anonymous frame-timing, error and gameplay events to Glitchless. Turn it off to stop that sharing. If the CDN is blocked or the device is offline, the game still runs; the SDK features are simply unavailable.
5. **Static-host API messages:** when hosted without `launcher.py`, the page attempts `/api/profile`, `/api/recovery` and `/api/health` and the browser may log 404/405 responses in the console. Saves still work through localStorage/IndexedDB. Use the launcher for server-side saves and repair endpoints.
6. **Online 1V1 needs peers and relays:** there is no central matchmaking service or hosted dedicated server. Online play relies on room codes/links through PeerJS/MQTT relays, which may be blocked by networks; it was not tested as a complete two-browser match in this pass.
7. **No accounts, cloud sync or global leaderboards:** records and Speedrun PBs are local. Move saves with EXPORT/IMPORT; browser saves are tied to the origin (scheme + host + port), so `http://127.0.0.1:8412` and `file://` do not share storage.
8. **Save storage is best-effort:** private browsing or clearing site data removes browser saves; local launcher `saves/` copies are a backup, not a cloud service. Export a bundle for important records.
9. **Launcher scope:** `launcher.py` is a local Python standard-library server, not a hardened internet-facing server. Do not expose it to the public internet. The in-game pages themselves are static and can be hosted normally.
10. **Signing scripts:** `tools/sign.ps1`, `check-signature.ps1`, `make-cert.ps1` and `trust-cert.ps1` are optional Windows helpers for self-signed packaging checks; they were not executed in the Linux QA environment. Browser games do not need Authenticode signing to run; publish the ZIP as-is.
11. **Historical version numbers:** older entries in `CHANGELOG.md`, `TEST_REPORT.md` and `tests/history.json` mention earlier development versions. They are retained as an audit trail and are not current release identifiers.
12. **2D menu toasts on rapid locked-button clicks:** repeated clicks can briefly stack toast messages over the title. They expire normally and do not affect input or saves.

None of these is a known release-blocking defect. They are documented so players and hosts know exactly what was and was not verified.

---

## FAQ

**Is it really free?** Yes. Apache-2.0, no purchase, no account, no ads, no in-game currency bought with money.

**Why does a new player start with nothing?** By design. v1.0.0 starts every fresh profile at XP 0 and Story 0/10 so a beginner never sees an auto-completed story. Session 1 is open; everything else is earned.

**I played an earlier version — did I lose my progress?** No. Valid existing saves are kept and loaded. Only a fresh browser/origin or an explicit RESET ALL PROGRESS starts at 0%.

**How long does Story Mode take?** Ten complete sessions, each ending with the Evil Twin. Skilled players can clear a session in a single strong run; new players should expect multiple attempts per session while learning movement, weak spots, takedowns and the twin's pattern. There is no clock-based padding.

**Which build should I play?** Start with 2D (`index.html`) — it is the complete campaign and fastest on most hardware. Play 3D (`index3d.html`) for Skyway Runner and Skyway Parkour; use LOW/BROKE PC MODE on integrated graphics.

**Is the original Faultline included?** Its artwork bundle (40 SVGs + 6 notes) and archive viewer are, along with the original's core identity and mechanics. FAULTLINE: REMADE is a rebuilt remake, not the original executable.

**Can I put it on itch.io / my website?** Yes. Upload the contents of `FAULTLINE_v1.0.0/` (or the ZIP) with `index.html` at the root. `online.html` and `index3d.html` ship alongside it. Do not expose `launcher.py` publicly.

**Does it track me?** The game has no account system or first-party analytics. The optional Glitchless SDK is the only third-party runtime call; turn off SHARE PERFORMANCE DATA or block the CDN if you do not want it (see Known limitations #4).

**Can I contribute or remix?** Yes — Apache-2.0. Keep the LICENSE and attribution; see `credits.txt`.

---

## Credits and license

- **Game design, code, art integration and QA:** FAULTLINE: REMADE project (2026). Built as a free remake/expansion of **FAULTLINE** by turtleboyagain120; original starter bundle under Apache-2.0.
- **Third-party runtime libraries:** PlayCanvas Engine 1.77.0 (MIT), PeerJS 1.5.5 (MIT), MQTT.js 5.18.1 (MIT), TweetNaCl 1.0.3 (public domain).
- **Audio:** 11 CC0 music tracks and 17 CC0/CC-BY SFX samples — see [`credits.txt`](credits.txt) and `assets/audio/README.txt` for per-track attribution.
- **Textures:** Poly Haven CC0 ridge/sandstone rock sets; original FAULTLINE: REMADE title art; see `assets/textures/README.txt`.
- **License:** Apache License 2.0 — see [`LICENSE`](LICENSE).

**Play it, share it, enjoy it — for free.** If FAULTLINE: REMADE gives you even one good run, send the download to someone who misses the original Faultline.

[Play the 2D game now →](index.html) · [Play the 3D build →](index3d.html) · [Online 1V1 →](online.html)

