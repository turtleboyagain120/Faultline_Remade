# Architecture map

```
launcher.py ---- serves the folder, opens the browser, verifies, repairs
   |
   +-- index.html (2D) ---------- index3d.html (3D)
         |                              |
   js/engine.js  boot/loading/settings/input/perf/storage   (shared by both)
   js/diagnostics.js  10-tab panel + error log + save I/O   (shared)
   js/ops.js  scanner/Quick Repair/overlays/stats/replay/version (both)
   js/audio.js  procedural WebAudio music/SFX/ambience     (shared)
         |                              |
   js/animation.js  shared rig + Lab + analyzer    js/glmath.js  mat4/vec3/ray
   js/world.js  seeded city/weather/destructibles   js/game3d.js  WebGL renderer
   js/hero3d.js  pre-made CC0 hero (GLB player, 3D only)   assets/models/RobotExpressive.glb
   js/combat.js  enemies/awareness/adaptive/ragdolls + Skyway Runner
   js/game.js  player/camera/HUD/postFX/Evil Twin   js/fps3d.js  SKYWAY PARKOUR (3D parkour)   js/speedrun.js  speedrun mode
   js/ai.js  state-driven autopilot (2D)            js/ops.js also loaded by index3d
   js/modes.js  the 11 experiments (meterFor contract)
   js/hud.js  universal 2D in-run HUD controller (2D only)
   js/shell.js  intro/menu/experiments/extras/trolls/pause/death
   js/guide.js  THREAT & ARSENAL GUIDE (EXTRAS card, 2D only)
   js/custom.js  ULTIMATE CUSTOM ROOF (17 enemy levels 1-99, night pressure, 2D only)
```

## Profile, story, shop and persistence (2D only)

```
index.html loads: ... speedrun.js -> profile.js -> shop.js -> story.js -> guide.js -> custom.js -> hud.js -> shell.js

profile.js (FAULTLINE.profile)  XP cap 20,000, unlock rules, inventory,
   |                            run item lifecycle, bonus(), 3-layer save
   +-- localStorage  fl3:profile
   +-- IndexedDB     faultline-profile / profile / "main"
   +-- POST api/profile -> launcher.py -> saves/profile.json
                                         saves/profile.db (SQLite kv + snapshots)
shop.js (FAULTLINE.shop)        20 items (750-2,500 XP), fxOf(ids) merge,
   |                            #shopScreen UI + animated canvas preview
story.js (FAULTLINE.story)      10 sessions (lore, tips, scene motif),
   |                            #storyScreen, #storyClear overlay, scenes
guide.js (FAULTLINE.guide)      THREAT & ARSENAL GUIDE (2D only, EXTRAS):
   |                            #guideScreen, ENEMIES (17) + WEAPONS (15)
   |                            tabs; stats read live from combat.ROLES /
   |                            WEAPONS / WEAPON_ORDER on every render;
   |                            open() refuses while EXTRAS is locked
custom.js (FAULTLINE.custom)    ULTIMATE CUSTOM ROOF (2D only):
   |                            #customRoofScreen - 17 enemy level sliders
   |                            (1-99) + 7 presets, saved in
   |                            fl3:customRoofLevels; start =
   |                            launchGame({ modeId: "customRoof",
   |                            modeSettings: { levels } }); rollHint() weights
   |                            spawns by level; onNightClear -> #customClearScreen
shell.js                        guarded menu buttons (btnStory, btnShop,
                                btnExperiments, btnExtras, btnSpeedrun),
                                launchGame consumes equipped items,
                                onLoopClear -> story session or noteRegularLoop,
                                onGameOver -> noteDeath, onUnlock -> overlay
game.js / combat.js              pb() = profile.bonus(); applies powerup fx
speedrun.js finish()             valid clear -> noteSpeedrunClear(hardcore)
```

- Unlock rules live in `profile.js` `refreshUnlocks`: experiments/extras =
  story complete; speedrun = story complete AND regularBestLoop >= 6;
  shop = hardcoreSessions >= 2; customRoof = story complete AND
  runs.speedrunClears >= 5 (every non-practice SPEEDRUN clear counts via
  noteSpeedrunClear). **Lab clearance** lives in `profile.js`
  `LAB_LOCK_TIER`: `profile.isUnlocked("lab:<modeId>")` is true for the 4
  starter modes (gravityWell, bulletTimeDuel, rushdownRoyale, glassSky)
  once experiments are open; mirrorMatch, zeroGDrift, stormRun and voidDeck
  also need `runs.speedrunClears >= 1`; blackout, twinGauntlet and overdrive
  also need `runs.hardcoreComplete`. `featureHint("lab:<modeId>")` returns
  the tier hint. `shell.showExperimentsScreen` renders a locked mode as a
  `HIDDEN EXPERIMENT` card (class `experiment-card locked`, no name or
  tagline); `openLaunchPanel` and `confirmLaunch` refuse locked modes.
  Autosave timer: 1000 ms while dirty;
  `save()` also runs on `pagehide`, `beforeunload`, `visibilitychange`.
- `shell.launchGame(opts)` calls `profile.beginRunSession()` (returns and
  removes the equipped items), passes them as `opts.items` to
  `G().startRun`; `startRun` always calls `profile.onRunStart(opts.items ||
  null)` first, so direct starts (speedrun, retry, next loop) clear the
  bonus. `profile.bonus()` is cached per active id list.
- `shop.fxOf(ids)`: multipliers multiply, `extraJumps` / `armorStart` add,
  the rest take the max.
- `launcher.py` `profile_write(profile, updated_at)` replaces
  `saves/profile.json` atomically and writes the same JSON to SQLite
  `saves/profile.db` (`kv` key `main`, plus a `snapshots` row; newest 200
  kept). `profile_read()` returns the newer of the two.
- Reset all progress: `profile.resetAllProgress()` calls `recoverySave()`
  first (snapshot `{format:"faultline-recovery@1", at, savedAt, profile,
  progress}` -> `localStorage` `fl3:recovery` + `POST api/recovery`),
  then wipes the profile with `fresh()` and removes the progress keys
  `records`, `records3d`, `speedrunPBs`, `speedrunHistory`, `checkpoint`,
  `replayLast`, saves, and calls `onProgressChanged()` (shop render, 3D
  stage cards, `shell.onProgressReset()`). `restoreRecovery()` sanitizes
  the snapshot profile back in with a newer `updatedAt`, writes the saved
  progress keys back and saves. `launcher.py` `recovery_write()` writes
  `saves/recovery.json` atomically; `recovery_read()` serves it.
- 3D only: `fps3d.js` `drawScene` uses fixed `VIEW_R = 1150` (cam.far 3200,
  fog 828..1725) so the round play area around the runner does not depend
  on the quality preset; `game3d.js` `flush()` disables `SCISSOR_TEST` and
  sets the viewport to the full drawing buffer every frame on the shared
  PlayCanvas WebGL2 context. `engineInfo()` exposes `webgl2Native`,
  `glVersion`, `sameContext`, `playcanvasVersion`, `scissorOff`, `viewport`,
  and (2026-12-31 pass) `playcanvasBundle`, `preferWebGL2`, `grade` and
  `contextAttributes`.

## 2D presentation layer

- `world.render` draws the night sky (gradient, stars, moon, halo, clouds),
  a 4-layer parallax skyline, per-building facades (panel seams, pipes, AC
  units, windows), roof decks (cornice, joints, neon caps, hazard lips),
  props, pickups, checkpoints, rain and lightning.
- `combat.drawStickman` is the one character renderer for hero, enemies,
  twin and ragdolls: role table `CHARACTER_STYLE` plus `GUN_SHAPES` and
  `weaponMuzzle`. `combat.state.enemies` entries keep `e.y = groundY -
  26*scale` (sprite anchor); the rig origin is `e.y + 26*scale`.
- `game.js` owns the hero state machine (`poseFor`), which reads distance
  travelled, `vy`, landing timer, aim angle and weapon timers, and the
  follow camera (34% from the left, vertical dead zone, lookahead).

## 2D in-run HUD (`js/hud.js`, 2D only)

- `index.html` loads `js/hud.js` after `custom.js` and before `shell.js`;
  `index3d.html` does not load it. Every v2 HUD rule in `styles.css` is
  scoped to `#hud.hud2d` or `body:not(.build-3d)`, so the 3D HUD rules and
  markup stay unchanged.
- `FAULTLINE.hud` (1.0.0) is the only writer of the in-run HUD:
  `update(force)` (20 Hz throttle), `setVisible(on)`, `refresh()`,
  `reset()`, `isVisible()`, `compute()` (pure view model from live state),
  `normalizeMeter(meter)`, `sanitizeText(text, max)`. `game.updateHud`
  delegates to it; `shell.js` shows/hides it through `hudVisible()`;
  `speedrun.showResult` hides it.
- View model (`compute()`): HP `{value, frac, low}`, defense (ARMOR `n/3`
  or SHIELD `n/7` only while active), status chips (CHILLED / POISON /
  OVERDRIVE, skipped in always-overdrive mode), score (eased
  `displayScore`) + combo, weapon name + `slot/total` (only with 2+
  carried guns), ammo `mag/reserve` or `RLD` with reload fraction, power
  belt (held slots only, validated colour), context title/sub (lab META
  name + `hudLine` unless redundant; STORY `STORY n/10 · TITLE` +
  objective; campaign `LOOP n`), alert (hot weather only, e.g.
  `ION STORM · 30s`), boss (live `state.boss` only; `EVIL TWIN n/3` in
  TWIN GAUNTLET), meter (validated `modes.meterFor`), style
  `{frac, rank, overdrive}`, FPS visibility (`settings.perfOverlay ||
  engine.perf.showFps`).
- `apply()` diffs before writing: text caches, width percentages quantised
  to 0.1 %, class/status signature and belt signature caches; hidden
  pieces are `display:none` and cost nothing. Errors are reported once via
  `diagnostics.log("HUD: ...", "warn")` and never throw.
- Layout: one CSS grid on `#hud.hud2d` (desktop 3 columns x 3 rows:
  `tl tc tr / ml mc mr / bl bc br`; two stacked columns at <= 860 px;
  compact rules at <= 560 px width and <= 520 px height), rem units tied
  to `--ui-scale`, `env(safe-area-inset-*)` padding. `#speedRunHud` is a
  grid item: the placement classes map it to the free grid cells so it
  never covers the core clusters. Toasts (`body:not(.build-3d)
  #toastHost`) sit below the top HUD; `body.speed-hud-live` and
  `data-speed-placement` (set by `speedrun.js`) move them clear of the
  speedrun panel.
- Meter contract: `modes.meterFor(modeId)` returns `null` or
  `{label, value, text, alert}`. `normalizeMeter` rejects non-numeric or
  out-of-range data, clamps `value` to 0..1, strips control characters and
  caps label/text length. Unknown modes and broken modification data
  return `null`, so the meter stays hidden.

## 3D presentation layer

`NS.game3d.core` is the shared 3D kit, exported for `fps3d.js` and tests:
`STYLES, computeRig, drawCharacter, drawDrone3D, drawWeapon3, makeRagdoll,
stepRagdoll, drawRagdoll, ik`, and `geo` (`boxS, obb, segBox, cylAB, quadN,
triN, drawSky, drawStars, drawDisc, drawWinQuad, setLights`).

- Vertex layouts: solids are pos3 + col4 + normal3 + emission1 (stride 44);
  lines are pos3 + col4 (stride 28). The fragment shader lights solids from
  a hemisphere ambient, one key `uSun`, a rim term and distance fog;
  emission > 1.4 passes raw (sky, stars, flashes).
- `computeRig(x, y, z, yaw, scale, P)` returns world-space joints
  (hip, chest, head, elbows, hands, knees, feet, shoulders, `fwd`, `lat`,
  `gunHand`, `gunDir`). `drawCharacter(rig, role, opts)` builds the body
  from boxes/segments, so live enemies, ragdolls, FPS targets and the menu
  diorama all use the same model.
- 3D ragdolls: 11 Verlet points, 10 bone sticks (clamped 2-bone lengths)
  and 5 weak stabilisers, solved with `stepRagdoll(r, dt, floorFn, zClamp)`.
- `game3d.js` runner: side camera (eye offset -150/+96/+262, looking ahead
  +72) or chase camera, `runner.spawn/enemies/ragdolls/world/player` helpers
  for diagnostics. `fps3d.js` is now **SKYWAY PARKOUR** (third-person
  parkour platformer; the FPS arena is gone). It keeps its own level table
  `STAGES` (platforms, movers, crumble decks, wall-run walls, bars, boost
  pads, checkpoints, shards, finish gate, hints) and builds `level.plats`
  from it on every stage start. Stages 4 (STORM GALLERY) and 5 (ZERO-G
  KEEP) set `requiresStory: true`: `stageUnlocked(def)` and
  `lastUnlockedIndex()` read STORY MODE completion from the shared
  `FAULTLINE.profile` (`index3d.html` loads `js/profile.js`), `startParkour`
  refuses a locked stage with a lock message, and the 3D menu stage picker
  (`game3d.js` `refreshParkourStageCards()`, `#pkStages`) shows dashed
  locked cards until the story is done. `drawHero` draws the parkour
  runner with the pre-made CC0 character `assets/models/RobotExpressive.glb`
  through `js/hero3d.js` (clip picked from the movement state: Running,
  Walking, Jump, WalkJump, Sitting, Idle) and keeps the old box runner as
  fallback; `game3d.js` `drawCharacter` keeps its `hero` headgear branch
  for the menu diorama fallback. Public surface: `FAULTLINE.fps3d` with
  `startParkour(stageIndex, opts)` (alias `startFps`), `restartStage()`,
  `continueAfterClear()`, `update(dt)`, `render()`, `state`, `get running`
  and `parkour { stages, level(), medalFor(time, par), fmtTime(sec),
  teleport(x, y, z), setStageIndex(i), stageUnlocked(i),
  lastUnlockedIndex(), storyDone(), helpers { findWall, topBelow,
  canStandAt } }`. Player: half-width 9, stand height 62, crouch/slide
  height 34, gravity 1750, run 330, sprint 408, jump 650, double jump 590,
  air dash 640 for 0.2 s, wall-run 430 for up to 1.35 s, mantle 0.32 s.
  `state.phase` is `idle`, `run` or `clear`. Geometry helpers:
  `canStandAt`, `collideY`, `collideAxis`, `wallContact` (ledge mantle),
  `findWall`, `tryEnterWall`, `stepWall` (wall-run + dismount hop),
  `wallJump`. Rendering: `buildSkyline` (seeded towers, windows, cranes,
  traffic, moon), `drawScene`, `drawBackdrop`, `drawPlatform`,
  `drawWallrun`, `drawBar`, `drawFinish`, `drawCheckpoint`, `drawShard`,
  `drawParticles`, `drawTrail`, `drawSpeedLines`, `drawShadow`,
  `drawHero` (pre-made RobotExpressive clips via `hero3d.js`, box
  fallback). `js/game3d.js` owns the mode switch
  (`state.mode = "parkour"`), HUD label restore for Skyway Runner and the
  3D RECORDS screen; records live in `records3d.parkour { times, medals,
  bestScore, bestTotal }`.

## Module contracts (globals on `window.FAULTLINE`)

- **engine**: `settings` (live, schema-validated), `settingsSchema`,
  `makeLoop(update, render)` (frame limiter + clamped dt; update and render
  have separate try/catch - a render error triggers graphics fallback,
  an update error the crash overlay),
  input (`isDown/wasJustPressed/consumeJustPressed/axisX`, gamepad,
  touch; `input.mouse.dx/dy` accumulate `movementX/movementY` while
  pointer lock is active and reset each frame; 2D touch: `#touchPad`
  buttons feed `touchButtons` plus one-frame edge flags through pointer
  capture, `markTouchMode/syncTouchMode/isTouchMode`, setting
  `touchControls` = `auto`/`on`/`off`; the synthetic mouse events after a
  touch tap are ignored and a real mouse takes aim back; auto-aim for the
  FIRE button lives in `js/game.js`), `mulberry32`, storage
  (`fl3:*` keys), boot handoff. 1.0.0 exports: `qualityPresets`,
  `qualityOrder`, `qualityDisplay`, `qualityFlags`,
  `effectiveResolutionScale`, `perfReport`, `applyQualityPreset`
  (`{auto, quiet}`), plus `engine.perf` live counters.
- **diagnostics**: `recordError/announce/log/fetchJson`, panel tabs
  (HEALTH, ERRORS, PERFORMANCE, RESOURCES, LOG, SAVE DATA), export/import.
- **audio**: `sfx(name, {minInterval})`, `music(track)`, `accept()`,
  unlock-on-gesture. SFX and fallback sequencer are synthesized; the
  background theme and menu click are real CC0 files in `assets/audio/`.
  The theme player order is: (1) `fetch` + `decodeAudioData` once, then a
  looping `AudioBufferSourceNode` routed through a per-track gain node
  (`THEME_GAIN`: menu 1.35, combat 1.45, boss 1.6, lab 1.0) into
  `musicBus`; the OGG is tried first, then the MP3 copy; (2) an
  `HTMLAudioElement` (Ogg/MP3 source queue, best supported type first,
  error -> next source, `ended` -> restart, `loop = true`), also used on
  `file://` and when fetch/decode fails; (3) the procedural sequencer.
  `unlock()` starts the theme inside the user gesture; `info().theme`
  reports `idle`, `loading`, `playing`, `paused` or `failed` (`themeMode`
  is `webaudio`, `element`, `failed` or `idle`).
- **animation**: `rigPoints/anglesFromPoints` (the shared rig), Lab
  (`open/close/reload`), analyzer (`analyze/report`), embedded dataset.
- **world**: `beginRun(seed)` / `ensure(x)` / `groundAt(x)` /
  `platformsNear` / `wallsNear(lo, hi)` / `wallMove(x, nx, feetY, halfW,
  bodyH)` (wall boxes for 2D enemy collision: building masses from the roof
  top down, deck slabs, underpass piers and lintel; returns `{ x, hit }`) /
  pickups / checkpoints / weather / `render`; v2 adds
  live kill drops (`spawnDrop`, `drops()`, `activePickups()`) and the
  `shield` (armor shard) and `weapon` (ammo cache) pickup types.
- **combat**: `WEAPONS/ROLES`, `spawnEnemy/activateSpawns`,
  `firePlayerWeapon`, `damageEnemy/killEnemy/knockdownEnemy`,
  ragdoll solver (`makeRagdollFromEnemy/stepRagdoll`), `drawStickman`
  (the one shared character renderer), blood + FX, bullets. v2 adds 6
  weapons (`burst, dmr, flak, seeker, launcher, rail`) with burst, pellet,
  homing, explosive and piercing bullet fields, weak-spot callbacks
  (`onWeakspot`), and Tactic AI (lead shots `e.leadShots`, dodge with a
  juke window `e.dodges`, disabled by `settings.tacticAi === false`).
- **v2 2D mechanics (in game.js)**: air-turn momentum redirect on reverse
  input while airborne; ledge mantle onto roof edges while falling; armor
  shards (0-3) that absorb one hit each; emergency melee when an empty gun
  has zero reserve; kill drops and world pickups. Kill and weak-spot
  credit flow through `registerKill` / `registerWeakspot`.
- **game**: run lifecycle (`startRun/restartRun/nextLoop`), update/render
  (player controller, camera, boss phase), checkpoints, HUD.
- **modes**: `rulesFor/onEnter/tick/timeScaleFor/overlayFor/meterFor`,
  records isolated under `fl3:lab.<modeId>`.
- **hud** (2D only, `js/hud.js`): universal in-run HUD controller;
  `update/setVisible/refresh/reset/isVisible`, `compute`,
  `normalizeMeter`, `sanitizeText`. Contract and layout in the HUD
  section above.
- **shell**: screens, disclaimer flow, settings UI, pause, death.
- **hero3d (3D only)**: pre-made character player for
  `assets/models/RobotExpressive.glb` (loaded by `index3d.html` only):
  `load(url)`, `draw(spec)` (poses and queues one hero for the frame: `x,
  y, z, yaw, height, clip, rate, dt, hitFlash, roll, lean, hold`; returns
  true when the model will draw), `lastHand()` (right glove centre of the
  last queued hero in game world space, or `null`), `flush(mvp, renderer)`
  (called at the end of `game3d.flush`; skins and draws the queued models
  with their own lit shader - same sun and fog), `reset()`, `info()`,
  `probe(clip, t)`, `ready`, `failed`. `hold: true` blends the six arm
  bones (`Shoulder/UpperArm/LowerArm` R+L) to the baked rifle-hold pose
  (`HOLD`, solved with a two-bone IK: right glove on the grip, left glove
  on the foregrip) relative to the torso over 0.12 s; legs, torso and head
  keep the clip. `game3d.js` draws the hero gun from `lastHand()`
  (`gunFromHand`: handle box inside the glove, barrel along the aim). Clip
  playback with 0.16 s cross-fades, CPU skinning, one draw call per
  material. Skin weights are normalized on load (the source hand weights
  sum to as much as 1.75). The 2D build never loads this module.

## Determinism and recovery

A run = one seed. `world.beginRun(seed)` streams sections from
`mulberry32(seed)`; the same seed always rebuilds the same city.
Checkpoints store `{seed, score, loop, hp, weapon, ammo, x, index}` in
`fl3:checkpoint`; RESTORE RUN replays the stream to that x. Lab runs use
separate storage keys and never write the campaign checkpoint.

## Experiment isolation

`game.update` wraps every experiment tick in try/catch: a crashing
experiment is logged (severity `error`, category `mode`), the run stops,
and the player returns to the lab menu with the stable game intact.
Records are per-mode; the campaign save is untouched (verified by test).

## Data registries

`data/*.json` are **dumped from the running code** by
`tools/build_manifest.py` (node loads the real modules), so they cannot
drift; `launcher.py check` re-derives and compares, verifies sha256 for
all 116 files, the embedded CSV copies byte-for-byte, and the script tags
of each entry HTML against `data/dependencies.json`.

## Remastered module contracts

- **ops** (`ns.ops`): `scanNow`, `issues`, `totalIssues`, `quickRepair`,
  `rollbackRepair`, `lastReport`, `stats/startRecording/recordEvent/`
  `finishRecording`, `openReplay/closeReplay`, `checkVersion`, `tick`.
  Diagnostics tabs SCAN/QUICK REPAIR/HISTORY/VERSION delegate to it.
- **ai** (`ns.ai`): `setEnabled/toggle/isEnabled/info/resetForRun`. It
  writes `engine.input.ai` (only `aiDrives` actions); `game.update` calls
  `ai.step` before `handleActions`. Enemy targets are tracked by object
  reference; aim/hop line-of-sight checks live in `ai.js`.
- **world** additions: `startEnvEvent/eventStatus/events`, destructibles
  `hitProp/hitPropsNear/explodeBarrel` (barrel kills call
  `game.creditKill`), textures via `assets/textures/tex_*.jpg`.
- **combat** additions: awareness (`enemyHasLOS`, hearing, search/patrol),
  `adaptation()` state, prop-aware bullets, positional `audio.sfxAt`.
- **launcher**: `/api/health`, `/api/profile`, `/api/recovery` (GET/POST),
  `/api/quick-repair`, `/api/repair-rollback`,
  `quick_repair_files`, `rollback_repair_session`, `cmd_watch`; backups
  include every checksummed release file under SHA256SUMS inside each zip.
- **extras** live in `shell.js` (`openExtras/openTroll/closeTroll/`):
  the first card, THREAT & ARSENAL GUIDE (`guide`), routes to
  `NS.guide.open()` (`js/guide.js`, `#guideScreen`, ENEMIES + WEAPONS
  tabs, stats read live from the combat tables; Esc or ← BACK TO EXTRAS
  returns to EXTRAS), then six harmless joke utilities plus `archive`
  (ORIGINAL FAULTLINE ARCHIVE, a read-only gallery of
  `assets/original-bundle/`). No extra writes storage or crashes the page. `data/errors.json` keeps the historical
  record of the removed IMA CRASH card.
- **ULTIMATE CUSTOM ROOF** (`js/custom.js`, `#customRoofScreen`): 17 enemy
  level sliders (1-99) + 7 presets; START calls `launchGame({ modeId:
  "customRoof", modeSettings: { levels } })`. `modes.rulesFor("customRoof",
  settings)` returns `{ customRoof: true, customLevels }` and `modes.meta`
  returns CUSTOM_META for the HUD (the mode stays out of the lab list;
  pause-menu RESTART RUN falls back to the saved levels). `combat.beginRun`
  stores the levels in `state.customLevels`; `makeEnemy` applies
  `combat.customScale(level)` (speed, HP, damage, fire rate, burst gap,
  charge/spin-up, awareness/alert/dodge, aim lead, spread, bullet speed,
  medic heal - curve `t^0.85` from level 1 to level 99; top end speed x2.8,
  HP x4.0, damage x2.4, fire x2.1, spread x0.3). **NIGHT PRESSURE:**
  `modes.rulesFor("customRoof")` adds `customPressure` (average level of
  the 17 roles, 0..1, from `combat.customPressure`); `combat.customNight(p)`
  gives the live-enemy cap (6-12), spawn gap (1.15-0.62 s), role / heavy
  limits and heart heal (34-15 HP); `combat.customEscorts(twinLevel)` gives
  the EVIL TWIN reinforcement squad (0-3) sent when boss HP crosses 75% /
  50% / 25%. `game.streamSpawns` re-rolls each spawn hint with
  `custom.rollHint(levels)` (weight = level), adds extra hints by pressure
  (up to +60%) and passes `customPressure` to `combat.activateSpawns`; the
  EVIL TWIN boss HP follows the TWIN level; the heart pickup uses the
  pressure heal value. `custom.js` shows the live pressure line
  (`#customPressure`, `custom.nightPlan` / `nightPlanText`). `shell.onLoopClear`
  routes a custom clear to `custom.onNightClear` -> `modes.reportResult` +
  `#customClearScreen` (no next loop); `shell.launchGame` keeps
  `modeSettings` in `state.lastModeSettings` for RUN AGAIN.
- **audio** (`js/audio.js`, shared by both builds): a single-track music
  director + sample SFX. `MUSIC` maps 11 section keys (`menu`, `story`,
  `lab`, `speedrun`, `custom`, `vault`, `combat`, `boss`, `menu3d`,
  `runner3d`, `parkour3d`) to `assets/audio/music/m_<section>_*.ogg` with
  an `.mp3` fallback and a mix trim. Only one track is ever audible:
  `music(name, opts)` fades the current track out (0.55 s), stops it, and
  fades the new one in (0.75 s); a request token cancels an older fade so
  tracks cannot stack. Buffers are decoded once (cache of 2) and looped
  with `loop = true`; raw bytes of all 11 tracks are prefetched in the
  background after unlock. Fallbacks: HTMLAudioElement (Ogg -> MP3 queue),
  then the procedural sequencer. `SFX_SAMPLES` maps 20 game SFX names to
  17 real samples in `assets/audio/sfx/` (gunshots, reload, hit, punch,
  kick, takedown, land, ragdoll, explosion, thunder, glass, pickup, dash,
  bossSpawn, overdrive); unknown names use the procedural SFX bank.
  `duck(on)` (2D `shell.pauseGame/resumeGame/quitToMenu`, 3D
  `game3d.pause3d/resume3d`) runs `applyPauseFx(ctx)`: it drops
  `musicDuck` to 28 %, ramps the current source `playbackRate` to
  `PAUSE_RATE = 0.84` (and back to 1.0) and ramps the music-only pause
  reverb send `pauseSend` to `PAUSE_REVERB = 0.95`. The pause chain is
  `musicDuck -> pauseSend -> high-pass 240 Hz -> low-pass 5.2 kHz ->
  convolver (3.4 s impulse, decay 2.6) -> master`, built in
  `ensureContext()`; SFX are not routed through it. The element fallback
  (pitch preservation off) and the sequencer tempo slow by the same
  factor; a track that starts while paused starts slowed. `PAUSE_FX_TC`
  (0.16 s) is the ramp time constant.
  `audio.accept()` plays `menu_accept_victorium183.wav`.
  `audio.info()` keeps `track`, `unlocked`, `voices`, `ambience`,
  `context`, `engine`, `theme` (`idle`/`loading`/`playing`/`paused`
  computed from the live source), `themeMode` (`webaudio`/`element`/
  `synth`/`loading`/`idle`), `themeSource`, `mix` and adds `playing`,
  `ducked`, `pauseFx` (`{ rate, reverbSend }`), `samples`, `buffers`,
  `prefetched`; `audio.current()` and
  `audio.tracks()` are debug hooks. Section keys are set in `shell.js`,
  `game.js` (`startRun`: speedrun / custom / lab / combat; death ->
  `none`; boss gate -> `boss`), `story.js`, `custom.js`, `vault.js`,
  `game3d.js` and `fps3d.js`.
- **2D hitboxes** (`js/world.js`, `js/game.js`, `js/combat.js`,
  `js/ops.js`, `js/modes.js`; 3D files untouched): `groundAt(x, y)` is
  height-aware - roofs, street slabs and glass roofs are solid from their
  top down (an underpass street tunnel stays open below its ceiling; see
  `sec.ceilings` kind `street`), decks are 16 px slabs (`DECK_H`), span
  tolerance 1 px. `supportAt(x, feetY, tolUp)` returns the highest surface
  at or below a body's feet (a deck only within 34 px below). `landingAt(x,
  prevY, curY)` is the swept landing test (`p.y` in `[prevY - 2, curY +
  0.75]`). Runner landing uses `landingAt`, ceilings clamp the feet at
  `ceil.y + 44`, drops use swept `supportAt`, and bullets, blood, ragdolls,
  line-of-sight, aim assist (`shotBlocked`), ops anomaly checks, glassSky
  and drop placement call the height-aware lookups. Enemy wall collision
  (2D): `wallsNear` / `wallMove` in `world.js` use those same solidity
  rules for the sides of buildings and decks; `updateEnemies` in
  `combat.js` calls `wallMove(prevX, x, e.y + 26*scale, 12*scale,
  48*scale)` after the horizontal step of every living enemy (drones:
  `e.y + 10*scale`, height `26*scale`) and sets `e.vx = 0` on a hit, so the
  gait phase stops too. The player, bullets and props are not affected.

## Speedrun module (`js/speedrun.js`)

- Fixed seed `SPEED_SEED = 0x5fa17e` (6271358). `openSpeedrun()`/start
  switches the autopilot off (saving the old value) and calls
  `world.ensure(playerX, {keepBehind:true})` to pre-generate the seeded
  city up to the boss arena before the READY countdown, so checkpoints,
  pickups and objectives never move and no layout load can interrupt a
  run. Weather is pinned to CLEAR for the run; the old autopilot setting
  is restored on finish, stop or quit.
- Timer state machine: `idle -> ready -> running -> paused -> done/failed`.
  `performance.now()` wall clock drives READY (2.4 s, 1.4 s practice, sim
  frozen), RUNNING (starts at GO), PAUSED (clock frozen) and finish/stall.
  `game.update` gates the simulation while READY/PAUSED.
- Categories (Any%, 100%, Glitchless, No Major Skips, Hardcore) and
  difficulties (normal/hard/hardcore) are data tables. `game.js` applies
  the world difficulty, boss HP multiplier, max HP and hardcore armor
  block through `state.speedrun`.
- Splits are derived from distance milestones and world checkpoints:
  Area 2 (x 1200), Checkpoint 1 (first checkpoint x < 3900), All
  Collectibles (100% only; split records when the last required pickup is
  taken), The Gate (phase gate, x 3400), Evil Twin (phase boss, x 3900)
  and Boss Down (finish).
- 100% required pickups: every pickup of kind coin, powerCube, secret,
  shield, weapon, heart or ammo with x <= 3900, captured at run start
  from the pre-generated world. No Major Skips requires every checkpoint
  with x < 3900. Glitchless marks the run invalid on non-finite state,
  `|vx| > 1500`, `|vy| > 2400`, `y > ground + 420` or `x < -1500`.
- Storage keys: `fl3:speedrunPrefs` (category, difficulty, practice,
  timer position), `fl3:speedrunPBs` (`category|difficulty -> entry`) and
  `fl3:speedrunHistory` (last 50 runs). Practice runs never write PBs or
  history. There is no online leaderboard; the UI says leaderboards are
  local.
- Diagnostics: per tick, exclusive buckets in `S.diag` - waiting (phase
  gate), fighting (boss phase or enemy within 650), stationary
  (`|vx| < 25`), navigating - plus `loadingMs` measured outside the
  timer, `failedMs` (failed reload/push/grab until the next productive
  event, capped 3 s), kills, failures and checkpoints.
- `shell.js` exposes `openSpeedrun()` and `enterRunStage()`; `index.html`
  contains the speedrun panel, result panel, HUD and countdown overlay.
- `#speedRunHud` is a grid item inside `#hud.hud2d`. `showHud/hideHud`
  toggle `body.speed-hud-live` (also on `onRunStopped`, finish and death)
  and `applyPlacement` sets `body.dataset.speedPlacement`, so toasts and
  the other HUD blocks stay clear of the panel in every placement.

## Graphics quality, automatic assistance and fallback (1.0.0)

- `QUALITY_PRESETS` (engine.js): `brokepc` (resolution 0.5, particles 0.25,
  adaptiveEffects true, lights 0, bloom/grading false, grain false),
  `low` (0.75 / 0.5 / false), `medium` (0.9 / 0.8 / light 1 / grain off /
  bloom on), `high` (1 / 1 / light 2 / grain on / bloom on), `ultra` (1.15 /
  1.3 / light 3 / grain on / bloom on) and `QUALITY_FLAGS` per preset
  (view, lod, weather, skyline, stars, rain).
- `applyQualityPreset(name, {auto, quiet})` is the single path used by the
  2D buttons, the 3D select and `setSetting("quality")`; a manual call
  resets dynamic resolution, adaptive level, auto preset history and
  emergency fallback. Unrelated user settings (volume, sensitivity, etc.)
  are preserved. `effectiveResolutionScale() = presetScale * dynamicRes`
  (2D canvas floor 320x180; 3D floor 240x160 in BROKE PC MODE, 320x180
  otherwise).
- Automatic performance assistant (on by default, `adaptiveEffects`):
  `updateAdaptive()` runs every 500 ms after 40+ frame samples, target 60
  FPS unless a frame limit is set. Slow frames lower `adaptiveScale`
  effects (1 -> 0.5), then dynamic resolution (1 -> 0.55), then step the
  preset down (high -> medium -> low -> brokepc, sticky; logged in
  `perf.autoApplied`, cooldown 1100 ms). Good frames recover effects, then
  resolution. It never changes difficulty, AI, collision or run state.
  Turning it off or selecting BROKE PC MODE locks automatic changes.
- `perfReport()` exposes fps, frameMs, avgFrameMs, p95FrameMs, worstFrameMs,
  cpuMs, lastStallMs, quality, preset label, resolution scales, adaptive
  level, auto preset/history, emergencyFallback, memoryMB, frame limit.
- Emergency fallback: if `render()` throws, `handleRenderError` switches to
  BROKE PC MODE once (quiet, keeps the session), records a graphics error
  and notifies the shell; a repeated render error goes to the normal crash
  overlay. In 3D a `webglcontextlost` event selects BROKE PC MODE, shows the
  recovery dialog and tries restore; `webglcontextrestored` re-runs GL init
  (programs/buffers), hides the dialog and resumes rendering.
- 2D: skyline layers follow the presets (1/2/3/4), the skyline rebuilds on a
  quality change, off-screen sections/props/debris/drops are culled, stars /
  clouds / second haze / fog / foreground / bolt / checkpoint glows are
  skipped in BROKE PC MODE, rain drops are 28/60/110/170, blood decals are
  skipped in BROKE PC MODE, FX objects are pooled and lists compact in place
  (FX cap 24/64/140, drop cap 28/70/200).
- 3D: solid/line vertex caps 100000/14000 in BROKE PC MODE (150000/40000
  otherwise); frustum culling (`inView`) for towers, props, enemies,
  projectiles and effects; distance culling and lower-detail backdrop/
  window/segment geometry; far enemies use a four-box humanoid silhouette
  only beyond 130 units (they attack from 94, so combat-range rigs stay
  intact); BROKE PC MODE drops ragdolls, extra arena rings, viewmodel
  rails/sights and storm flashes. The FPS tracer fades with `state.rdt`.

## 3D engine layer: PlayCanvas 1.77.0 + WebGL2 (2026-12-31)

- `vendor/playcanvas.min.js` is the inspected PlayCanvas Engine 1.77.0
  (revision `f90da0d`, MIT); `loadPlayCanvas()` loads it locally and
  accepts only `1.77.0`. No CDN request is made. If the bundle fails, the
  built-in raw WebGL renderer is the fallback (WebGL2, then WebGL1).
- `boot()` calls `glContextAttrs()` and creates the single canvas context
  (`webgl2` first, `webgl` fallback; `antialias:false`, alpha false, depth
  true, stencil false, `preserveDrawingBuffer:false`, `powerPreference`
  high-performance except BROKE PC -> low-power). It passes that context
  to `new pc.Application(canvas, { graphicsDeviceOptions: { preferWebGl2:
  true, gl: createdGl, ... } })`; `graphicsDeviceOptions.gl` is handled by
  `WebglGraphicsDevice` in 1.77.0. PlayCanvas keeps ownership of the
  device and its extension detection; the game takes
  `app.graphicsDevice.gl` (confirmed by `sameContext:true`) and never
  starts PlayCanvas's scene render loop.
- `initGL()` compiles one vertex shader and two fragment programs with
  `KHR_parallel_shader_compile`: `BASE_FS` (original lighting/fog) and
  `GRADE_FS` (same lighting/fog with an extended emissive boost). Attribute
  slots are fixed with `bindAttribLocation` (0 aPos, 1 aCol, 2 aNorm,
  3 aEmis) so one pair of WebGL2 VAOs serves both. A link/compile failure
  of the grade program falls back to `BASE_FS` and logs a warning.
- `gradeCfg()` reads only existing settings: `colorGrading` on and preset
  not minimal selects the grade program for MEDIUM/HIGH/ULTRA;
  `adaptiveEffects` + `perf.adaptiveScale` scales `uGrade` (0.5..1.0);
  LOW/BROKE PC or `colorGrading` off select `BASE_FS` (uGrade 0). In
  `GRADE_FS`, `emit = base * (1 + max(vE,0) * 0.60 * uGrade)` is mixed in
  by the existing emissive factor, then the final colour is clamped.
  `gradeInfo()` reports active/mode/shader/strength/highlightBoost/msaa.
- On `webglcontextlost` the existing handler switches to BROKE PC, shows
  the dialog and waits; on `webglcontextrestored` `renderer.lost` stays
  true until async `initGL()` has rebuilt every program/VBO/VAO, then the
  handler clears it, resizes and hides the dialog. (Fixing the previous
  order where `lost` was cleared before the async rebuild.)
- Evaluated and rejected on the measured test GPU: offscreen post chain
  (RGBA16F/RGBA8, MSAA resolve, bloom, shoulder/grade/vignette/grain),
  copy-only offscreen pass, 4x MSAA through a real antialias context, and
  shader-side shoulder/saturation/vignette/grain. PlayCanvas 1.77.0 lacks
  a public `CameraFrame` API. No Ammo.js physics, PlayCanvas animation
  component, clustered lighting, shadow maps, PBR/IBL or hardware
  instancing is used: movement/collision are deterministic custom code,
  hero skinning is custom GLB, and scene solids/lines already merge into
  two draw calls. Numbers and conditions: `TEST_REPORT.md` section 28.

## ONLINE 1V1 (local-first versus)

```
online.html  (lobby, invite link, canvas HUD, result overlay; local vendor libs only)
  |-- vendor/peerjs.min.js 1.5.5  + vendor/mqtt.min.js 5.18.1 + vendor/tweetnacl.min.js 1.0.3
  |-- js/rules.js   shared WEAPONS / PLAYER constants + fixed-step duel sim + seeded PRNG
  |                 (mulberry32; 3 seeded unique weapons per player, unlimited ammo,
  |                 switch bits, all 15 weapon effects) + hashState (online-3)
  +-- js/online.js  room key from #r=ROOM&k=PASSWORD, secretbox envelopes, transport order,
                    Ed25519-signed inner messages with pinned peer key, commit/reveal
                    input batches (10 ticks, 48-tick lead), state hashes, desync log,
                    rejections, failover resync, blue/red canvas draw + 3-slot weapon bar,
                    inactive referee interface

js/combat.js  and  js/game.js  read WEAPONS / PLAYER from js/rules.js (single-player
keeps its own loop; ONLINE 1V1 runs the deterministic 60 Hz duel sim in js/rules.js)

server/ (PRIVATE, excluded from manifest and blocked by host/launcher):
  host.js         static host on 8787, prints online.html?host=1 local room link,
                  blocks /server /saves dotfiles, LAN URLs, optional --tunnel
                  cloudflared Quick Tunnel (trycloudflare.com)
  reset-worker.js supervises host.js; fixed 72 h timer -> clear .runtime/rooms,
                  rotate .runtime/keys.json, restart host; no trigger endpoint
```

- **Transport order:** PeerJS Cloud signaling (`0.peerjs.com:443`) + WebRTC
  data channel with STUN `stun:stun.l.google.com:19302` and
  `stun:stun.cloudflare.com:3478` (no TURN, 5 s limit); then EMQX MQTT 5
  WSS `wss://broker.emqx.io:8084/mqtt`; then HiveMQ MQTT 5 WSS
  `wss://broker.hivemq.com:8884/mqtt` (**test-only**). Topic
  `faultline/v1/room/<ROOM>`. Dropped transports move to the next helper
  and resync from the latest matching checkpoint hash; if none is left or
  14 s passes, the match is void.
- **Key and envelopes:** room password is only in the URL fragment after
  `#` (`#r=ROOM&k=PASSWORD`) and is never sent; NaCl `secretbox` key = first
  32 bytes of `nacl.hash("flonline-key-v1|ROOM|PASSWORD")`; PeerJS id =
  `fln-` + first 16 bytes of `nacl.hash("flonline-peer-v1|ROOM|PASSWORD")`.
  Each encrypted payload holds a signed inner envelope
  `{v,room,from,role,seq,mid,kind,pk,sig,data}`. The Ed25519 signature covers
  `v|room|from|role|seq|mid|kind|pk|JSON.stringify(data)`. Each room makes a
  short-lived TweetNaCl signing key pair; the peer key is pinned at the first
  signed handshake kind (`hello`/`offer`/`ready`/`go`), and a later key change
  voids. Reject failed decrypt/wrong room, wrong sender or role, non-new
  sequence, repeated mid, bad/unsigned signature, extra fields and unknown
  kinds (including state, "win", damage or position packets). Relays cap
  payloads at 1500 bytes; send cap 9 msg/s, receive cap 24 msg/s.
- **Lockstep, commit-reveal and determinism:** both sides run `js/rules.js`
  locally with one creator-chosen seed and a seeded PRNG (mulberry32; RNG
  state is in `hashState`; no `Math.random`/`Date.now`/timers in rules code).
  `createDuel(seed)` deals 3 unique weapons per player from the 15-weapon
  pool by seeded Fisher-Yates; ammo is unlimited and there is no reload;
  switch bits `SW1/SW2/SW3`/`NEXT` use an 8-tick delay. Each player sees the
  other as blue (P1 hero) or red (P2 enemy) with a 3-slot weapon bar. Input
  entries are `[tick,bits,aimX,aimY]` with `INPUT_MASK = 511`; ticks are
  generated 48 ticks ahead in batches of 10. An `in` payload is
  `{c: [[batch,commitHash],...], r: [[batch,salt,inputs],...], s, h?}`.
  Commit = first 8 bytes of
  `nacl.hash("flonline-commit-v1|room|role|seed|batch|salt|JSON(inputs))")`
  as 16 hex; salt = 16 random bytes. Reveals are accepted only after both
  commits for the batch; mismatch voids (`Reveal does not match its
  commitment for batch N`). `s` must strictly increase; late, repeated,
  out-of-order, out-of-bounds, too-fast and pre-`go` inputs are rejected.
  State hashes are computed at tick 0 and every 30 ticks, piggyback on
  input packets, and a mismatch voids both sides with no winner and saves a
  short desync log (seed, tick, both hashes, rules/build, last inputs) under
  `localStorage["fl3:onlineDesync"]`. Final result requires matching tick,
  hash, winner and reason on both sides before an overlay is shown.
- **Modes:** Mode B (no-login peer lockstep) is complete and active; rooms
  can be created with PeerJS Cloud alone. Mode A (neutral referee) is an
  interface only (`REFEREE_PROTOCOL.version = 2`, `active:false`); its
  future server owns state, takes signed inputs only and its result is final;
  when no referee is reachable before start the game uses Mode B. Mode C is
  the private owner-only `server/` helper with the 72-hour reset supervisor
  and is not in the player path.
- **Referee upgrade path (inactive):** `FAULTLINE.online.referee` exposes
  `{active:false, protocol, create()}`; its `submitInput`/`requestMatchState`
  return `{ok:false, error:"Referee mode is not active in this build."}`.
  No transport calls it. A future neutral referee server (one Railway
  account, no paid plan started here) would own state, accept signed `in`
  inputs, run the same rules and have the final word. The local-first
  build has no such server.
- **Module contract changes:** `index.html` loads `js/rules.js` before
  `combat.js`/`game.js`; `js/combat.js` exports/reads the shared weapon
  table; `js/game.js` reads shared player constants; `online.html` loads
  only local vendor libs + rules + online.js. `data/dependencies.json`
  has 3 entries / 25 modules. `docs/ONLINE.md` holds run/deploy/limits.

## The 180-file release budget

11 root (including `online.html` and `pc-requirements.html`) + 25 js +
15 animation dataset files (30 resources) + 9 data + 9 textures (3 generated
PNG + 2 Poly Haven JPGs + 3 blood decal PNGs + README.txt counted as
textures) + 41 audio files
(11 section tracks as OGG + MP3 = 22, 17 SFX samples, victorium183 menu
WAV, README.txt) + 1 model (`assets/models/RobotExpressive.glb`) + 46
original FAULTLINE Beta 1 starter-art bundle files (40 SVGs + 6 design-note
READMEs) + 5 docs + 8 tools + 6 test files + 4 vendor libraries
(`vendor/playcanvas.min.js` added in the 2026-12-31 pass) = 180.
The five signing scripts (`make-cert.ps1`, `trust-cert.ps1`, `sign.ps1`,
`check-signature.ps1`, `hash.ps1`) and `docs/SIGNING.md` made up the
173 -> 179 step. Local-only `.gitignore`, `SHA256SUMS.txt`,
`FAULTLINE_REMADE_*_release.zip`, `signing/` and all `*.pfx` are excluded
from the catalog.
`launcher.py check` fails if the tree or catalog deviates. `backups/`,
`saves/` and the private `server/` folder are outside the count; `server/`
is blocked by the Node host and `launcher.py` and must not be uploaded to a
public static host. The separate official sequel lives in the sibling
`faultline-2/` folder and is not part of this release manifest; it has its
own assets under `faultline-2/assets/audio/`.
