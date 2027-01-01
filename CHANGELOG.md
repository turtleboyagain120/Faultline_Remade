# FAULTLINE: REMADE - Changelog

## v1.0.0 FINAL RELEASE QA PASS (2026-12-31, rebranded from 2.2.0, 180 release files)

- **Version rebrand:** every current-facing version identifier now reads **1.0.0**
  ("Final Release", 2026-12-31): all 25 JS headers/registries (module-specific
  versions kept: profile 1.1.0, fps3d 3.0.0), index/index3d/online/pc-requirements
  titles and meta, styles.css comment, launcher.py, credits.txt, docs, server
  helpers, PowerShell tools, tests/test_launcher.py, data/errors.json (46
  historical fixed entries recorded as fixedIn 1.0.0) and the regenerated
  data/manifest.json + data/version.json. Historical CHANGELOG/TEST_REPORT/
  tests/history entries keep their original version numbers as an audit trail.
- **Fresh-player progress verified:** cleared browser storage on a clean origin
  load. Menu showed `REMAKE v1.0.0`, `XP 0 / 20,000`, `STORY 0/10`,
  `LOOP 0/6`, `HARDCORE 0/2`; EXTRAS/SPEEDRUN/EXPERIMENTS/SHOP/CUSTOM were
  aria-disabled. Story screen showed Session 1 NEXT and Sessions 2-10 LOCKED
  with only START SESSION 1 enabled. No auto-completion defect was reproduced;
  no progress code was changed.
- **Fixed 3D menu compact grid overflow** (`styles.css`): auto-fit columns
  `minmax(150px, 1fr)`, width `min(560px, 92vw)`, wrapping labels, and full-row
  PC Requirements / Reset Progress buttons. Browser measurements at 1280x720,
  992x700, 768x800, 390x844 and 320x700 showed no clipped text or overlapping
  buttons (the 3.5% hover scale is the intentional `.menu-btn:hover` effect).
- **Fixed Settings > DATA actions:** 2D buttons now read EXPORT / IMPORT / CLEAR
  and IMPORT opens Diagnostics > SAVE DATA (`js/shell.js`); 3D lost its
  action-row control branch and now renders working export/import/two-click
  clear buttons (`js/game3d.js`). Browser verification: export downloaded
  `faultline-save-2026-12-31.json`; import opened the SAVE DATA overlay with
  toast; CLEAR armed on the first click (`CLICK AGAIN TO CONFIRM`) and removed
  `fl3:records`, `fl3:records3d`, `fl3:lab.*` and `fl3:checkpoint` on the
  second while leaving unrelated keys untouched.
- **Credits and metadata corrected:** credits now list bundled PlayCanvas
  1.77.0, PeerJS 1.5.5, MQTT.js 5.18.1, TweetNaCl 1.0.3 and the optional
  Glitchless SDK, plus the 180-file release count; page titles/meta no longer
  say "V2: INTEGRATION EDITION".
- **Documentation and cleanup:** rewrote root and project README.md; corrected
  the audio README file count; removed `Publish assets/`, test screenshots,
  runtime backups, old ZIPs/SHA256SUMS and caches.
- **Final regression (Chromium, Playwright):** fresh 2D menu and story locks;
  run movement x 0 -> 202, jump y 400 -> 309 -> 400, fire pistol 4 -> 3,
  score 0 -> 35, HP 100 -> 81, pause pause=true, resume, exit to menu, saved
  profile XP 24 / STORY 0/10 / LOOP 0/6 (runs 3 from retried idle deaths);
  3D boot, menu grid and 3D DATA actions. `launcher.py check` passed (180
  files), `tests/run_tests.py` passed 4/0 (test_browser skipped: no system
  Playwright). No page-level JavaScript errors occurred in the tested flows.
- **Publish package:** `FAULTLINE_v1.0.0/` (180 catalogued files + shipped
  `backup/healthy_files.zip` repair snapshot) and `FAULTLINE_v1.0.0.zip`.

## PLAYCANVAS 1.77.0 + WEBGL2 ENGINE PASS (2026-12-31, 180 release files)

- **Verified engine and local bundle (`js/game3d.js`, `vendor/playcanvas.min.js`):**
  inspected the installed PlayCanvas Engine 1.77.0 (revision `f90da0d`) and
  bundled its official minified build locally (1,766,329 bytes, SHA-256
  `7ad502873aa814fc5b2c74193806e088e92acc087230a11116c1a615804e1145`); the
  jsDelivr request is gone and the loader accepts only `1.77.0`. The
  built-in raw WebGL fallback stays.
- **Context shared with PlayCanvas:** `boot()` creates one WebGL2 context
  and hands it to `pc.Application` through `graphicsDeviceOptions.gl` (an
  option handled by `WebglGraphicsDevice` in 1.77.0), with
  `preferWebGl2:true`. `engineInfo()` confirms native WebGL2,
  `sameContext:true`, `playcanvasGl:true`, VAO, GPU string and
  `contextAttributes`. PlayCanvas owns the device and its extension
  detection; its scene render loop is not started.
- **Two compiled fragment programs:** `BASE_FS` is the original shader kept
  byte-identical for LOW and BROKE PC (and for `colorGrading` off);
  `GRADE_FS` is used by MEDIUM/HIGH/ULTRA when `colorGrading` is on. It
  keeps the same lighting and fog and boosts emissive windows, signs and
  pickups up to 1.6x (coefficient 0.6) before the final clamp. The existing
  `adaptiveEffects` / `adaptiveScale` governor scales `uGrade` (0.5..1.0)
  before touching resolution; LOW/BROKE pass `uGrade=0`. Attribute slots are
  fixed with `bindAttribLocation` so one VAO pair serves both programs.
  `stats().grade` / `engineInfo().grade` report active, mode, shader,
  strength, highlightBoost and msaa. No new menu, preset, control or saved
  key was added; `filmGrain` and all quality labels are unchanged.
- **Context restore fix:** `webglcontextrestored` now keeps
  `renderer.lost = true` until async `initGL()` has rebuilt programs, the
  VBO and VAOs; before, the render loop could submit stale objects while
  the rebuild was still compiling and log INVALID_OPERATION warnings.
- **Evaluated and rejected after measurement:** RGBA16F/RGBA8 offscreen
  post chain (MSAA resolve + dual-filter bloom + filmic shoulder + grade +
  vignette + grain, 5-11 passes) ran HIGH ~6.1 FPS, MEDIUM ~7.2, ULTRA
  ~4.5 vs baseline ~42/46/33 in the first baseline session; even a
  copy-only offscreen pass cost ~20 ms/frame (18.7 vs 32.2 FPS). A real
  4x MSAA context (`antialias:true` handed to PlayCanvas) cut HIGH from
  ~29.7 to ~22-23 FPS and MEDIUM from ~36.3 to ~18-24 in same-session
  comparisons, so the context stays `antialias:false` (which also matches
  what PlayCanvas 1.77.0 forces internally). Shader-side grain and
  shoulder/saturation/vignette variants cost another 10-20% FPS and were
  not shipped; true bloom, SSAO, TAA/SMAA, DOF and volumetric fog are
  therefore NOT active.
- **Not used and why:** PlayCanvas 1.77.0 has no public `CameraFrame` API
  (`RenderPassCameraFrame` is internal to its scene forward renderer, which
  FAULTLINE does not use); no PBR textures/IBL (vertex-colour procedural
  materials have no UV maps); no clustered lights or shadow maps (no
  shadow architecture; extra per-fragment and framebuffer cost measured too
  high); no Ammo.js (movement/collision are custom deterministic code with
  hand-tuned feel); no PlayCanvas animation/skinning components (existing
  custom GLB skinning and clips are preserved); no hardware instancing or
  BatchManager (city + effects are already merged into two draw calls:
  solids and additive lines).
- **Measured in this VM (Intel Iris Xe, ANGLE D3D11, headless Chromium,
  992x661 window, menu scene, adaptiveScale reset to 1 before a 3 s rAF
  window after 2.5 s settle):** same-session baseline from
  `backup/healthy_files.zip`'s pre-pass `game3d.js` with CDN PlayCanvas
  1.77.0: HIGH 29.7 FPS (33.71 ms, p95 50), MEDIUM 36.3 (27.52, p95 50),
  ULTRA 26.2 (38.18, p95 50), LOW 46.0 (21.74, p95 33.4), BROKE PC 59.0
  (16.95, p95 16.8). Final build over two runs: HIGH 34.0/32.7, MEDIUM
  40.6/31.0, ULTRA 29.5/25.5, LOW 56.0/39.0, BROKE PC 59.0/58.7. Run-to-run
  noise is large (about +/-15-20%) and dominates small deltas; LOW/BROKE use
  the unchanged shader. HIGH Skyway Runner: 34.2 FPS (29.25 ms, 12,774
  verts); HIGH SKYWAY PARKOUR: 12.7 FPS (78.7 ms, 42,120 verts,
  adaptiveScale 0.50). Parkour was not measured before this pass, so no
  improvement/regression claim is made for it. No speedup is claimed.
- **Verified in Chromium:** PlayCanvas 1.77.0 + WebGL2 boot and menu tag
  `PLAYCANVAS 1.77.0 · WEBGL2`; all 5 presets; runtime `colorGrading`
  toggles selecting GRADE_FS/BASE_FS; LOW/BROKE use BASE_FS; Skyway Runner
  starts/jumps/pauses/resumes; SKYWAY PARKOUR starts stage 1; viewport
  resize updates the canvas (697x510 -> 843x561); forced
  `WEBGL_lose_context` switches to BROKE PC with the dialog, restore
  rebuilds and frames advance (sameContext true; one non-fatal `bindBuffer`
  INVALID_OPERATION warning still appeared during the forced restore); 2D
  `index.html` still boots to the menu. 0 page errors and 0 console errors
  other than the static preview's pre-existing `/api/profile`, `/api/recovery`
  and `/api/health` 404s. Screenshots of the menu (HIGH/ULTRA/LOW),
  Skyway Runner and Parkour at HIGH were viewed manually; no automated
  pixel-diff test was made.
- **Not tested:** Windows GPUs/browsers, Firefox/Safari, mobile/touch, real
  driver context loss, long-run memory growth, and `test_browser` inside
  `tests/run_tests.py` (still SKIPPED: Playwright is not installed in system
  Python; browser checks used the preview Playwright tool).
- **Release plumbing:** 179 -> 180 files (`vendor/playcanvas.min.js`);
  `data/manifest.json`, `backup/healthy_files.zip`, `launcher.py`
  (`EXPECTED_FILES = 180`), tests, README, ARCHITECTURE, TEST_REPORT, the
  release ZIP and `SHA256SUMS.txt` were updated/regenerated.

## ONLINE-3 1V1 + FREE SELF-SIGNED SIGNING IDENTITY (2026-12-31, 179 release files)

- **Online rules build `online-3` (`js/rules.js`):** 3 unique randomized
  weapons per player dealt by seeded Fisher-Yates from the 15-weapon pool;
  unlimited ammo (no magazine, reserve or reload); weapon slots `SW1/SW2/SW3`
  and `NEXT` with an 8-tick switch delay; every weapon feature implemented
  (burst, deterministic integer spread, homing, launcher splash, head
  multiplier, cryo slow 60%/90 ticks, toxin 2 dmg/30 ticks for 120 ticks).
  `INPUT_MASK = 511`; `INPUT_DELAY = 48`; shared `WEAPONS_PER_PLAYER = 3`.
  Rules fingerprint is recomputed for the new build (single seeded PRNG,
  no `Math.random`/`Date.now`/device timers in rules). `server/test-rules.js`
  was rewritten and passes 8 sections, including 1500-tick determinism,
  79/79 distinct weapon deals and all 15 weapon paths.
- **Online protocol and UI (`js/online.js`, `online.html`):** blue P1 hero
  vs red P2 enemy visuals, 3-slot weapon bars, weapon names and `∞ AMMO`,
  active-slot highlight, weapon-switch controls (1/2/3, Q/E, wheel) and
  reload removed. Each room makes short-lived Ed25519 keys; the inner
  envelope is signed and the peer key is pinned in the handshake; unsigned
  or badly signed messages void the match. Inputs are committed in 10-tick
  batches with 16-byte salts, revealed only after both commits, and checked
  against the commit. State hashes are cross-checked every 30 ticks; a
  mismatch voids with no winner and saves the desync log to
  `localStorage["fl3:onlineDesync"]`. Relay payload cap 1500 bytes. Resume
  fixes: stage `base` resends `sync` for staggered resync; late duplicate
  resync messages after completion are rejected as `stale-resync` instead
  of voiding. UI labels the mode `MODE B · PEER LOCKSTEP (NO LOGIN)`.
- **Modes:** Mode B is complete and is the main mode. Mode A (neutral
  referee, server result final) is an interface only (`REFEREE_PROTOCOL`
  version 2, `active:false`); no referee server exists. Mode C is the
  private owner-only `server/` tool with the 72-hour reset, not in the
  player path. Fallback to B happens before a match starts; modes never
  switch mid-match except deterministic resume.
- **Signing and checksums (`tools/*.ps1`, `docs/SIGNING.md`, `.gitignore`):**
  added `make-cert.ps1` (current-user self-signed `CN=Turtleboyagain120`,
  RSA 2048/SHA-256, 3 years, exports `.cer` and password-protected `.pfx`
  with the password typed privately and never saved), `trust-cert.ps1`
  (`CurrentUser\Root` + `CurrentUser\TrustedPublisher` only), `sign.ps1`
  (`signtool sign /fd SHA256 /f ... /p <prompt>` and the exact missing-Windows-SDK
  message), `check-signature.ps1` (`signtool verify /pa /v` +
  `Get-AuthenticodeSignature`, publisher, `Status is Valid`, JSON proof) and
  `hash.ps1` (SHA-256 of a release ZIP + every inner file to
  `SHA256SUMS.txt`, refusing ZIPs with `signing/` or private keys).
  `.gitignore` excludes `signing/`, `*.pfx`, `*.p12`, `*.pvk`, `*.key`.
  No `.exe` exists, so the browser game and ZIP are not signed; the ZIP hash
  is a checksum, not a signature. No SmartScreen-removal claims, no
  official/Microsoft-verified seals, no Defender or system changes.
- **Branding:** `TURTLEBOYAGAIN120` on the 2D and 3D title screens, the
  online header, the CREDITS screen and `credits.txt`; `LICENSE` (Apache-2.0)
  and `credits.txt` stay in the release. README adds the self-signed
  signature line and the honest collusion limit.
- **Release plumbing:** 173 -> 179 files (5 tools + `docs/SIGNING.md`);
  `tools/build_manifest.py`, `launcher.py` (`EXPECTED_FILES = 179`),
  `tests/test_manifest.py`, `tests/test_launcher.py`, README,
  `docs/ARCHITECTURE.md`, `docs/ONLINE.md`, `TEST_REPORT.md` updated;
  `.gitignore`, `SHA256SUMS.txt` and `FAULTLINE_REMADE_*_release.zip` are
  local-only and excluded from the catalog.
- **Verified in the Linux VM:** live two-browser headless Chromium runs over
  EMQX/HiveMQ (full match with WebRTC blocked, final hash match, bad
  signature void, reveal mismatch void, desync void + saved log, wrong
  password rejection, replay rejection, weapon switching, forced-disconnect
  resume); 2D title/credits branding, 2D single-player smoke (movement and
  no page errors) and 3D title branding. **Not tested here:** Windows
  certificate creation/trust/signtool/signed-file auto-run (no PowerShell,
  Windows stores or signtool in Linux), and a Mode A referee final result
  (no referee server exists).

## BLOOD REALISM TEXTURES + 18+ ADULT GATE (2026-12-31, 173 release files)

- **Real splat textures replace the flat 2D ellipses:** added three
  OpenGameArt textures in `assets/textures/` (license and source notes in
  `assets/textures/README.txt` and `credits.txt`):
  - `blood_13.png` (128x128, from `bloodsplats_0001.png` by PWL, CC-BY 3.0):
    13+ small stylized arc splat; splat radius 8 px, draw size 24 px.
  - `blood_16.png` (256x256, by TobiasM, CC0 1.0): 16+ medium realistic
    radial splat; splat radius 14 px, draw size 44 px.
  - `blood_18.png` (720x720, from `720_massacre_std.png` in Blood.zip by
    knittel, CC-BY 3.0): 18+ large heavy massacre splat; splat radius
    28 px, draw size 88 px.
- **Blood rendering (`js/combat.js`):** `bloodRealism()` now returns
  `splatArt`, `splatRadius`, `splatSize`, `splatAlpha` and `dropColor` for
  each tier. Each landed droplet stores its tier texture key, jittered
  radius and draw size; `render()` draws the real texture with rotation
  and fade, and keeps the ellipse only as a fallback while loading.
  Droplets use the tier colour; drop counts, drop size, stain life and
  decal caps remain tier-scaled (13+ 0.45/0.62/0.65/0.45, 16+ 1.0, 18+
  1.95/1.5/1.55/1.7).
- **18+ adult gate (`js/engine.js`):** selecting 18+ (the last option in
  BLOOD REALISM) in either the 2D or 3D settings opens a shared modal:
  "ARE YOU 18? IT IS EXTREME. IT IS FOR ADULTS ONLY." The player must click
  YES three times; NO or ESC cancels and keeps the previous mode. The
  setting cannot be set to 18+ through `engine.setSetting` before the
  gate; 18+ is session-only and a stored 18+ value is reset to 16+ on
  reload, so the gate runs again every page load. Settings UI hooks are
  in `js/shell.js` (2D) and `js/game3d.js` (3D); modal style is in
  `styles.css`.
- **Settings text:** `bloodMode` description now names the three texture
  tiers, says 18+ is last and needs three YES clicks, and says the new
  splat textures render in 2D. `data/settings-defaults.json` regenerated.
- **Release plumbing:** file count 170 -> 173 (9 texture files); updated
  `tools/build_manifest.py` (texture registry with three blood sources
  and license fields), `launcher.py` (`EXPECTED_FILES = 173`),
  `tests/test_manifest.py`, `tests/test_launcher.py`, README and
  `docs/ARCHITECTURE.md` release budget. Regenerated `data/manifest.json`.
- **Verified:** syntax checks OK; 2D settings option order `13+`, `16+`,
  `18+`; `engine.setSetting("bloodMode","18+")` returned false before the
  gate; modal text matched; settings stayed 16+ after YES 1 and YES 2 and
  became 18+ only after YES 3; NO kept 13+; stored 18+ loaded as 16+ on
  reload; 3D settings showed the same gate and applied 18+ after three
  YES clicks. Textures loaded 128 / 256 / 720 px. Running 2D game after
  spawned bursts held 40 / 90 / 170 decals for 13+ / 16+ / 18+, with only
  the matching `blood13` / `blood16` / `blood18` texture keys and sample
  radius/size values matching the tiers. 18+ screenshot showed the large
  textured splat in-game; 0 page errors. UI checks used DOM state and
  one rendered screenshot, not a full visual review.

## ONLINE 1V1 HARDENING (2026-12-31, 170 release files; private server/ excluded)

- **Deterministic seeded rules (`js/rules.js`, build `online-2`):** added
  `createRngState(seed)` + `rngNext(state)` (mulberry32). Duel state now
  carries `rng`, `cloneState`/`hashState` include it and `stepDuel`
  advances it once per tick. Rules code uses no `Math.random`, `Date.now`,
  `performance.now`, `setTimeout` or `setInterval`; `server/test-rules.js`
  checks this. Fingerprint is now `b382f679`.
- **Input-only sequence checks (`js/online.js`):** every `in` payload is
  `{b, s}` (or `{b, s, h}`); `s` is a strictly increasing packet sequence
  (integer 1..1e9, gap <= 1000). Repeated, out-of-order or stale input
  sequence numbers end the match as void ("Repeated or out-of-order input
  sequence"). Existing tick/bounds/rate/overlap checks stay.
- **Desync log:** on state-hash or final-result mismatch each side calls
  `saveDesyncLog` and writes `{at, kind, room, role, seed, tick,
  localHash, peerHash, rules, build, lastInputs}` to
  `localStorage["fl3:onlineDesync"]` and debug `desyncLog` (no room key or
  password). Both sides still void with no winner.
- **Transport/docs labels:** HiveMQ relay 2 is marked **TEST-ONLY** in the
  UI pill, transport label and docs. EMQX remains the first WSS fallback.
- **Local host room link (`server/host.js`):** prints
  `http://127.0.0.1:<port>/online.html?host=1` (and the tunnel link with
  `?host=1`). `online.js` auto-creates a room for `?host=1`, then removes
  `host` from the URL; the invite link keeps only `#r=ROOM&k=KEY`.
  Reset self-test now serves `?host=1` and plants a save sentinel to prove
  the 72 h reset never touches player save files.
- **Inactive referee interface:** `FAULTLINE.online.referee = {active:
  false, protocol, create}` with `submitInput`/`requestMatchState`
  returning `{ok:false, error:"Referee mode is not active in this
  build."}`. No match path calls it; it is the upgrade path for a future
  neutral referee server (server owns state, clients send inputs only,
  server checks shared rules).
- **Docs:** README now states the honest limit: without a neutral server
  a determined cheater who changes their own client can still cheat, and
  two modified clients can agree on a false result. `docs/ONLINE.md`
  covers the seeded PRNG, input sequence `s`, desync log, test-only
  HiveMQ, host `?host=1` room link and the inactive referee contract.
- **Verified:** `node server/test-rules.js` all passed
  (`online-2` fingerprint `b382f679`, seeded PRNG + no-nondeterminism
  check); `node server/test-reset.js` all passed (temp 1.4 s interval
  fired after 1401 ms, cache cleared, key epoch 1 -> 2, PID 9987 -> 9998,
  save sentinel untouched, `/online.html?host=1` 200); headless Chromium
  two-browser same-seed 900-tick hash both `6203cefb82559233` (different
  seed `9b2de13728979ae3`); EMQX fallback with PeerJS blocked ran with
  `inputSeq`/`peerInputSeq` 6/7 and hashes to tick 30, wrong-key
  `decrypt: 1` both, replay of 14 envelopes `repeat: 5/6` still playing,
  forged stale `s:1` input voided both with no winner; wrong-password
  invite gave P1 `decrypt: 1` and P2 connect failure void; desync log
  saved at tick 60 with seed, both hashes and last inputs; 2D single-player
  smoke running true, 0 errors. UI was checked by DOM/debug state, not
  visual review. HiveMQ relay 2 was not re-run after the `online-2`
  rules change (section 24 evidence stands for the transport itself).

## ONLINE 1V1 (2026-12-31, 170 release files; private server/ excluded)

- **Added files:** `online.html` (lobby, invite link, canvas duel, HUD,
  result overlay); `js/rules.js` (shared weapon table + movement constants +
  deterministic fixed-step 1v1 simulation and canonical state hash);
  `js/online.js` (transport fallback, encryption, lockstep input/hash/final
  exchange, rejections, failover resync, canvas render); bundled
  `vendor/peerjs.min.js` 1.5.5, `vendor/mqtt.min.js` 5.18.1,
  `vendor/tweetnacl.min.js` 1.0.3; `docs/ONLINE.md`; private `server/`
  (`package.json`, `host.js`, `reset-worker.js`, `test-rules.js`,
  `test-reset.js`).
- **Single-player reuse:** `js/combat.js` reads `WEAPONS` / `WEAPON_ORDER`
  and AR gravity from `js/rules.js`; `js/game.js` reads movement constants
  from `js/rules.js`; `index.html` loads `js/rules.js` before combat/game.
  `index.html` and `index3d.html` link to ONLINE 1V1. Single-player logic
  and the 3D build are otherwise unchanged.
- **Transport order:** (1) PeerJS Cloud signaling (`0.peerjs.com:443`) +
  WebRTC data channel with STUN `stun:stun.l.google.com:19302` and
  `stun:stun.cloudflare.com:3478`, no TURN, 5 s direct limit; (2) EMQX
  public MQTT 5 WSS `wss://broker.emqx.io:8084/mqtt`, topic
  `faultline/v1/room/<ROOM>`, QoS 1; (3) HiveMQ public MQTT 5 WSS
  `wss://broker.hivemq.com:8884/mqtt`, same topic. Dropped transports
  move to the next helper and resync from the latest matching state hash
  checkpoint. MQTT connect uses a 7 s timeout and one retry.
- **Encryption and rejection:** the 32-byte room password is random per
  room and lives only in the invite-link fragment after `#`. Key =
  SHA-512(`flonline-key-v1|ROOM|KEY`) first 32 bytes. Every message uses
  NaCl secretbox (fresh 24-byte nonce) and the outer envelope is only
  `{t,n,c}`. Wrong key/room, failed decrypt, bad sender/role, non-new
  sequence, repeated message id, unknown fields, unknown kinds (for
  example "win", "you took damage", "position") and impossible input
  values are rejected. Unknown/replayed protocol faults end the match as
  void; decryption failures are counted and ignored.
- **Lockstep and cross-check:** both browsers run the same 60 Hz
  integer fixed-point simulation in `js/rules.js` and send only
  `[tick, key bits, aimX, aimY]` inputs. Inputs are validated against the
  shared rules (ticks, bits, aim range, speed/cooldown/ammo/LOS rules
  inside the simulator, future/consumed tick limits). Inputs are batched
  10 ticks per packet (~6/s) with the previous 20 ticks repeated for loss
  healing; input lead is 22 ticks (~367 ms). State hashes are computed
  at tick 0 and every 30 ticks and piggyback on input packets. A mismatch
  sends `bye` and ends both sides as VOID, no winner; final result counts
  only when tick, hash, winner and reason match on both sides. There is no
  "I won" message in the protocol.
- **Relay budget:** encrypted envelope limit 1200 bytes; outgoing cap
  9 messages/s, incoming 24 messages/s; heartbeat 1/s; resync history
  16-tick chunks every 160 ms. This was set after headless-browser tests
  showed the public EMQX broker silently drops publishes above about
  10 messages/s, and that HiveMQ needs MQTT 5.
- **Local host + reset:** private `server/host.js` serves the static client
  on port 8787 (LAN URLs; optional `--tunnel` using cloudflared Quick
  Tunnel / trycloudflare.com, no account), blocks `/server`, `/saves`,
  dotfiles. `server/reset-worker.js` supervises the host and on a fixed
  72 h timer clears `.runtime/rooms`, rotates `.runtime/keys.json` and
  restarts the host. There is no player button, HTTP endpoint or chat
  command to trigger it; interval override is only for isolated tests.
- **Release plumbing:** `data/dependencies.json` (3 entries, 25 modules),
  `tools/build_manifest.py` (excludes `server/`, vendor role, loads
  rules/online), `launcher.py` (170 files, blocks `server/`, preflight
  lists online files), `tests/test_manifest.py` and `tests/test_launcher.py`
  updated to 170 files; `data/manifest.json`, registries and
  `data/version.json` regenerated. `docs/ARCHITECTURE.md` release budget
  updated to 170 with the online contract; `README.md` top section and
  limits updated.
- **Verified (headless Chromium preview + local Node):**
  - `node --check js/rules.js js/online.js server/host.js server/reset-worker.js` OK.
  - `node server/test-rules.js`: determinism 1500 ticks, input validation,
    bounds/speed, dash cooldown, fire rate, LOS cover, first-to-5 win and
    idle draw; fingerprint now `0a533422`.
  - `node server/test-reset.js`: temp 1.4 s interval fired at 1386 ms on
    the final run (1417 ms earlier), cache cleared, key epoch 1 -> 2, keys
    rotated, host PID changed, `/server/host.js` 404, `/online.html` 200,
    no reset endpoint.
  - Direct WebRTC browser pair: both `playing` on `webrtc`, tick 159/180,
    19/18 hashes matched to tick 150, ~6 input packets/s, 0 rejects.
  - Real EMQX relay with PeerJS WebSocket blocked: both `playing` on
    `emqx`, tick 264/280 after 5 s, 29/28 hashes matched to tick 240,
    ~7 messages/s, 0 rejects, both relay listeners open.
  - HiveMQ relay 2 with PeerJS blocked and EMQX endpoint broken: both
    `playing` on `hivemq`, tick 216/224 after 5 s, 23/23 hashes matched,
    0 rejects.
  - Live EMQX abuse test: wrong-key "win" -> both still playing,
    `decrypt: 1` each; replay of 13 captured live envelopes -> both still
    playing, repeat rejects 7/6, recv-rate 4 each; real-key forged "win"
    for both roles -> both `MATCH VOID`, winner null, "Message type
    rejected: win".
  - Mid-match failover: forced EMQX socket close at tick 103/113 -> both
    moved to HiveMQ, rolled back to checkpoint 90, replayed 3/4 history
    chunks, resumed and reached tick 138/157 with hash tick 120 matched,
    0 rejects, ~10.9 s including HiveMQ retry.
  - Hash mismatch: changed one side's `hashState` to zeros after start ->
    both voided (mismatch detected at tick 60, `bye` ended the peer side)
    with winner null, ~1.15 s.
  - Single-player smoke: 2D menu loads `js/rules.js` (`0a533422`), exposes
    15 weapons, `RUN THE CITY` starts with `running: true`, no overlays,
    0 page errors.
- **Not verified / limits:** UI was checked by DOM/debug state and result
  overlay text, not by visual review. No hardware-GPU run. cloudflared
  Quick Tunnel auto-download was not exercised (cloudflared was absent
  and the tunnel path was not run). No TURN: strict/symmetric NAT players
  may fail direct WebRTC and depend on public WSS relay reachability. A
  modified client can force void but cannot make an honest browser show
  an unearned win. Public brokers are best-effort; HiveMQ connection
  attempts were occasionally answered with CONNACK timeouts after
  repeated test connects, which is why one retry was added.

## SKYWAY RUNNER HERO GUN POSITION (3D, 2026-12-31, 163 release files + backup/healthy_files.zip)

- **Problem:** in the 3D Skyway Runner and the 3D menu the hero robot did not
  hold its gun. `js/game3d.js` drew the robot with `js/hero3d.js` and put
  the gun at a fixed point `[x + facing*6, y - 25, 9]`: 25 units below the
  feet (under the roof, so the player saw no gun at all) and 9 units in
  front of the body, with the robot's arms down in its clip pose. The old
  box hero fallback (`computeRig` -> `drawHero3`) was already correct.
- **Rifle-hold arm pose (`js/hero3d.js`):** the clips ship no gun-holding
  pose, so `hero3d.draw(spec)` takes a new `hold: true` flag. After the clip
  sample and cross-fade, `applyHold` sets the six arm bones (`Shoulder.R`,
  `UpperArm.R`, `LowerArm.R`, `Shoulder.L`, `UpperArm.L`, `LowerArm.L`) to
  a fixed rifle-hold pose relative to the torso; legs, torso, head and
  lean/bob keep the clip. The pose (`HOLD`) was solved once from the rig's
  rest pose with a two-bone IK: right glove on the rifle grip, left glove
  on the foregrip, elbows outside the torso. `hold` fades in and out over
  0.12 s, so the Punch clip still punches (arms follow the punch) and the
  gun returns to the hold pose after it.
- **Hand anchor for the gun (`js/hero3d.js`, `js/game3d.js`):** the pose is
  now computed when the hero is queued (`draw`), not at `flush`: `prepare`
  builds the world matrices and the model matrix, `flush` -> `drawFrame`
  does the CPU skinning and the GL draw as before. `hero3d.lastHand()`
  returns the right glove centre (the `LowerArm.R` bone moved 0.0153 down
  the forearm) in game world space. `game3d.js` adds `gunFromHand(hand,
  gd, s)`: it puts the handle box of `drawWeapon3` inside the glove and
  keeps the barrel on the aim direction (`facing` + `aimPitch`).
  - Runner: gun scale 0.7 (rifle 30 units long against the 54-unit robot),
    hand from `lastHand()`, fixed fallback `[x + facing*5, y + 22, 3.5]` if
    the pose has no hand point.
  - 3D menu diorama: hero drawn with `hold: true`, gun scale 0.6 at
    `lastHand()`.
  - `hero3d` public surface adds `lastHand()`; `draw` spec adds `hold`.
    `fps3d.js` (SKYWAY PARKOUR) passes no `hold` and keeps its clips.
- **Not changed:** the box fallback hero, enemy rigs, aim, bullets,
  muzzle flash timing, gun stats and the 2D build.
- **Verified (headless Chromium, preview build):**
  - `node --check` OK for `js/hero3d.js` and `js/game3d.js`.
  - Runner: `hero3d.lastHand()` = `[x + 15.85, y + 22.8, z + 3.89]` facing
    right, `[x - 15.85, y + 22.6, z - 3.89]` facing left; in Running
    (torso lean) the hand stays on the glove (glove error 0.0 in the rig
    IK check). Screenshots show the robot holding the rifle in both hands
    pointing right (idle, running, jump, fire with muzzle flash at the
    barrel), left and left-down (aim flip), and tilted up with the reticle.
  - Punch (KeyC): `meleeCd` set, hand follows the punch, gun returns to the
    hold pose after it.
  - Menu diorama behind the overlay: robot holds the gun in both hands
    pointing right (was a floating blob at the chest).
  - CDN blocked (built-in WebGL2 renderer): hero model still loads from
    `assets/models/RobotExpressive.glb`, gun held the same way.
  - SKYWAY PARKOUR (`#btnFps`): starts, hero clips play, 0 page errors.
  - `python3 tools/build_manifest.py`, `python3 launcher.py check`,
    `python3 tests/run_tests.py` run after these notes; `TEST_REPORT.md`
    section 23 has the details.
- **Not verified / limitations:** no hardware GPU run (software WebGL
  only); the Punch clip frame itself was too fast to capture in a
  screenshot (state and hand point checked instead); the gun angle uses
  the existing `[facing, aimPitch, 0]` direction, and the left glove
  holds the foregrip at zero pitch (at large `aimPitch` the barrel tilts
  away from the left glove by a small gap).

## ENEMY WALL HITBOXES (2D, 2026-12-31, 163 release files + backup/healthy_files.zip)

- **Problem:** 2D enemies had no horizontal collision. A rusher, a dodging
  or jumping enemy, or a body that fell off a roof could move straight into
  a taller building's side wall, keep its walk animation and stand inside
  the facade to reach the player.
- **World wall boxes (`js/world.js`):**
  - `wallsNear(lo, hi)` returns the solid wall boxes near an x range, using
    the same rules as `groundAt(x, y)`: every roof / street / underpass
    platform is solid from its top surface down (`WALL_BOTTOM = 2000`),
    decks and glass decks are their 16 px slab (`DECK_H`), and an underpass
    street tunnel keeps its two side piers plus the lintel above the
    opening. Broken and broken-glass platforms add no wall.
  - `wallMove(x, nx, feetY, halfW, bodyH)` moves a body box
    (`[x - halfW, x + halfW]` by `[feetY - bodyH, feetY]`) from `x` to
    `nx` and returns `{ x, hit }` (`hit`: 1 wall on the right, -1 wall on
    the left, 0 free). A wall blocks only when its top is above the feet
    and its bottom is below the head, so a body on its own roof, above a
    roof edge or under a deck is never caught. A moving body stops exactly
    at the wall face. A body whose centre was already inside a wall at the
    start of the step (spawn overlap, ragdoll get-up, narrow slot) moves to
    the nearest free side; if that side is blocked, the other side is
    tried.
  - Both functions are exported on `FAULTLINE.world`.
- **Enemies (`js/combat.js`, `updateEnemies`):** after the horizontal step
  every living enemy calls `wallMove` with the drawn figure's box (feet at
  `e.y + 26*scale`, half width `12*scale`, height `48*scale`; drones
  `12*scale` / `26*scale`). On a hit `e.vx` is set to 0: the AI sets its
  speed again next frame, `wallMove` clamps again, and the gait phase
  (which advances by rolled distance) stops, so the enemy stands at the
  wall in idle pose instead of walking inside it. No AI state, damage or
  platform-edge clamp was removed.
- **Not changed:** player movement, bullets, drops, ragdolls, solid props
  (vents, crates, water towers still do not block enemies) and the 3D
  build.
- **Verified (headless Chromium):** scripted checks over seeds 12345, 777,
  2024, 424242, 31337 (27 sections each: 36-47 roofs, 0-4 underpasses,
  0-5 decks, 0-4 tunnels): all wall faces, deck edges, tunnel piers and
  tunnel outer faces stop bodies exactly at the face; roof tops, above-roof
  walks and the tunnel passage stay free; 59,174 random moves from free
  spots -> 0 overlaps; 826 recovery cases -> 815 freed (11 stayed only in
  gaps narrower than the body box). Live run: a rusher on roof A ran at the
  player on taller roof B and stopped at x = B.x0 - 12.00 (penetration
  0.00, vx 0, gait phase frozen), even while jumping at the wall. Details:
  `TEST_REPORT.md` section 22.

## PAUSE MUSIC EFFECT (SLOW + REVERB) + CREDITS AND DOCS REFRESH (2026-12-31, 163 release files + backup/healthy_files.zip)

- **Pause music effect (2D + 3D, `js/audio.js`):** while a pause menu is
  open the music now sounds slowed and reverberant, and plays normal again
  when the pause ends. `duck(on)` (called by 2D `shell.pauseGame` /
  `resumeGame` / `quitToMenu` and 3D `game3d.pause3d` / `resume3d`) now runs
  `applyPauseFx(ctx)`:
  - **duck:** `musicDuck` still drops to 0.28 (time constant 0.1 s).
  - **slow:** the current `AudioBufferSourceNode.playbackRate` ramps to
    `PAUSE_RATE = 0.84` (time constant 0.16 s) and back to 1.0 on resume;
    the pitch drops with the speed. The HTMLAudioElement fallback (pitch
    preservation off) and the procedural sequencer slow by the same
    factor. A track that starts while paused starts at 0.84 at once.
  - **reverb:** a music-only pause chain `musicDuck -> pauseSend
    (PAUSE_REVERB = 0.95) -> high-pass 240 Hz -> low-pass 5.2 kHz ->
    convolver (3.4 s impulse, decay 2.6) -> master`; the send ramps
    0 -> 0.95 while paused and back to 0 on resume. SFX never go through
    it.
  - `audio.info().pauseFx` exposes `{ rate, reverbSend }` for tests;
    `ducked` is unchanged. `info()` also keeps working when the context
    is not built yet (reports the target rate).
- **Credits updated:** in-game CREDITS (`openCredits()` in `js/shell.js`):
  title with version, release line (2026-12-31, 163 files), new PROJECT
  ROLES rows (keyframed 2D melee clips, 2D touch controls, audio engine
  with the pause slow + reverb effect) and a new RELEASE HIGHLIGHTS
  section (11 section tracks, 17 sample SFX, 2D hitbox fix, touch pad with
  auto-aim, melee combo, pause music effect). `credits.txt`: release date
  2026-12-31, a new pass note for touch controls / keyframed melee / pause
  music effect, new project-original asset bullets, updated runtime and
  FFmpeg notes.
- **Docs refreshed:** `README.md` (new top release block; current audio
  description in Play; pause music paragraph in Controls; melee combo
  bullet in What's in the run; Audio bullet in Remastered systems;
  Animation system note; file counts updated to 163 in the launcher table,
  diagnostics, directory map and known limitations; touch-limitation and
  audio-verification notes; credits paragraph), `docs/CONTROLS.md` (pause
  music note), `docs/ARCHITECTURE.md` (touch input contract + pause effect
  in the audio section), `assets/audio/README.txt` (pause effect note),
  `credits.txt`, and `TEST_REPORT.md` section 21.
- **Verified (headless Chromium, AnalyserNode tap on the master output):**
  normal rate 1.0 / reverb send 0 / RMS 0.176; paused rate 0.84 / send
  0.95 / RMS 0.031; resumed rate 1.0 / send 0 / RMS 0.195; quit to menu
  from pause -> `menu` track normal. Details in `TEST_REPORT.md` section 21.

## TOUCH CONTROLS + MELEE ANIMATION (2026-12-31, 163 release files + backup/healthy_files.zip)

- **Touch controls (2D build, phones and tablets):** the old pad stub
  (`#touchPad`, permanent `hidden`, 7 buttons, no punch or takedown) was
  rebuilt:
  - `index.html`: pad with ◀ ▶, JUMP, SLIDE, DASH, FIRE, PUNCH, TKDN,
    RLD, SWAP, II and a portrait "rotate to landscape" hint.
  - `styles.css`: pad layout for landscape and portrait, scaled by `vmin`
    (`--tb`), `env(safe-area-inset-*)` padding, pressed feedback,
    `touch-action: none`. Touch mode moves the bottom HUD row above the
    thumbs. The pad shows only when `body.touch-mode` is on AND the HUD
    is live (`#hud:not(.hidden) ~ #touchPad`), so pause, death and menu
    screens hide it with no extra code.
  - `js/engine.js`: the buttons feed the shared input layer (`touchButtons`
    plus one-frame edge flags -> `isDown` / `wasJustPressed` /
    `consumeJustPressed`), so jump, slide, dash, fire, reload, cycle,
    punch, assist (takedown), push, grab, crouch and pause all work from
    touch with no separate touch code in the game. `pointerdown` / `up` /
    `cancel` with pointer capture gives multi-touch; a released button
    always clears. Touch mode turns on at boot for a coarse pointer
    (`pointer: coarse`, or `any-pointer: coarse` with touch points) or via
    the TOUCH CONTROLS setting (`auto` / `on` / `off`, now a real enum -
    before it was a dead "bool" that always read ON). Synthetic mouse
    events after a tap are ignored; a real mouse move or click takes the
    aim back on hybrid laptops. Tap-to-fire on the play field removed (it
    fired on any touch).
  - `js/game.js`: touch aim = auto-lock on the nearest live enemy within
    700 px (line of sight preferred), else aim ahead; the old touch jump
    latch was removed because JUMP now feeds `jump` directly.
- **Real melee animation (2D hero):** the old single-arm sine nudge
  (`pushAnim` overlay in `poseFor`) is replaced by a keyframed strike
  system (`STRIKE_CLIPS`, `evalStrike`, `startStrike`):
  - 7 full-body clips over the shared 10-joint rig: `jab`, `cross`, `hook`,
    `upper` (the punch chain), `melee` (out-of-ammo strike), `push` (C) and
    `takedown` (E / C finisher). Each clip has anticipation, impact,
    overshoot and recovery keys with per-segment easing (`in`, `snap`,
    `out`, `io`), hip/torso rotation, head counter-snap, both arms, knee
    dip, planted or pivoting legs, forward root step (`sx`) and an
    uppercut hop (`lift`).
  - `punchAttack()` chains **jab -> cross -> hook -> uppercut**; a tap
    after a 0.45 s pause starts again at the jab. Gameplay values are
    unchanged (18 damage, 0.9 s stagger, 320 knockback). A landed hit
    turns the hero toward the target, adds a small camera shake and the
    uppercut plays the `kick` sample.
  - `drawStrikeTrail`: additive swing arc behind the striking fist, built
    from the shared rig hand position (narrow for straights, wide for the
    hook and uppercut).
  - Takedown, push and emergency melee use their own clips too.
- **Not changed:** 3D build gameplay and rendering; no 3D touch controls.
- **Verified (headless Chromium, touch emulation 844x390 landscape and
  390x844 portrait):** see `TEST_REPORT.md` section 20.

## SECTION MUSIC + REAL SFX + 2D HITBOX FIX (2026-12-30, 163 release files + backup/healthy_files.zip)

- **Music director rewritten (`js/audio.js`, shared by the 2D and 3D
  builds):** the old single seamless theme (`theme_video_game_seamless_x1shi`
  OGG + MP3) was removed and replaced by 11 real CC0 section tracks from
  OpenGameArt (OGG primary + MP3 fallback in `assets/audio/music/`, each
  loop-blended with a 1.5 s equal-power wrap crossfade and set to -16 LUFS).
  `MUSIC` registry: menu, story, lab, speedrun, custom, vault, combat, boss,
  menu3d, runner3d, parkour3d. Only ONE track ever plays: `music(name)`
  fades the old track out (0.55 s), stops it, then fades the new one in
  (0.75 s); a request token cancels an older fade, so rapid section changes
  never stack. Tracks are decoded once (`AudioBuffer`, cache of 2), looped
  with `loop = true`, and the raw bytes of all 11 tracks are prefetched in
  the background after unlock. Fallbacks stay: HTMLAudioElement (Ogg -> MP3
  queue), then the procedural sequencer. Per-track trims were tuned by
  measuring each track through the real master chain: all 11 land at
  RMS 0.109-0.122, peak <= 0.53 at default mix (master 1.0 makeup).
- **Section keys:** 2D menu/intermission/hub screens -> `menu`; STORY MODE
  screen + story overlays -> `story`; EXPERIMENTAL LAB screen, ANIMATION
  LAB and lab runs -> `lab`; SPEEDRUN screen and runs -> `speedrun`;
  ULTIMATE CUSTOM ROOF editor and custom night -> `custom`; THE VAULT
  screens, book, gifts and unlock reveal -> `vault`; campaign, story
  sessions and vault trials -> `combat`; EVIL TWIN gate -> `boss`; death
  screen -> `none` (silence under the death sting). 3D: menu/death/back to
  menu -> `menu3d`; Skyway Runner -> `runner3d`; 3D boss gate -> `boss`
  (back to `runner3d` when the twin falls); Skyway Parkour -> `parkour3d`.
  Files: `shell.js`, `game.js` (`startRun`, `playerDeath`), `story.js`,
  `custom.js`, `vault.js`, `game3d.js`, `fps3d.js` (music keys + pause
  duck only; 3D gameplay untouched).
- **Pause ducking:** `audio.duck(on)` lowers the music bus to 28 % while a
  pause menu is open (`shell.pauseGame`/`resumeGame`, `game3d.pause3d`/
  `resume3d`; cleared on death, quit, menu and intermission).
- **Real SFX samples (`assets/audio/sfx/`, 17 OGG files):** gunshots
  (pistol, SMG, rifle, shotgun - Tabasco / Vincent Sevedge, CC-BY 3.0),
  reload (SpringySpringo, CC0), dry click / glass / pickup (Kenney
  Interface Sounds, CC0), hit / punch / kick / takedown / land / ragdoll
  (rubberduck 100 CC0 SFX, CC0), explosion / boss roar / dash / overdrive
  (Kenney Sci-fi Sounds, CC0), thunder (rubberduck 25 CC0 bang SFX, CC0).
  `SFX_SAMPLES` maps 20 names; `sfx()` plays the sample (gain, rate, small
  random pitch jitter, voice pool cap 40) and falls back to the procedural
  bank for every other sound.
- **Mix:** makeup gain 1.18 -> 1.0 to stop gunshot clipping; gun gains
  trimmed (pistol 0.70, SMG 0.48, rifle 0.64, shotgun 0.74). Measured at
  the output tap: single/stacked gunshots over music peak 0.68 (was 1.14,
  clipping), music-only RMS ~0.11-0.12.
- **Credits and metadata:** `assets/audio/README.txt` rewritten (per-file
  titles, authors, source URLs, licenses, changes, section table);
  `credits.txt`, CREDITS screen, EXTRAS > ORIGINAL FAULTLINE ARCHIVE,
  `pc-requirements.html` footnote, `data/manifest.json` audio list (11
  music entries, 6 SFX pack entries, accept WAV, original bundle),
  `tools/build_manifest.py` (163 files), `launcher.py` (`EXPECTED_FILES =
  163`, preflight checks all 29 audio files), `tests/test_manifest.py`
  (163 files, 41 audio), `tests/test_launcher.py`, `README.md`,
  `docs/ARCHITECTURE.md`, `TEST_REPORT.md` sections 18-19. Release moves
  126 -> 163 files (2 old theme files removed, 22 music + 17 SFX added).
- **2D hitbox fix (no 3D gameplay change):** `world.groundAt(x, y)` is
  height-aware (roofs / street slabs / glass roofs solid from top down;
  decks are 16 px slabs; an underpass street tunnel stays open below its
  ceiling), new `world.supportAt(x, feetY, tolUp)` and swept
  `world.landingAt(x, prevY, curY)`, 1 px span tolerance. Runner landing
  uses `landingAt` (no fall-through at high speed or low FPS; standing
  under a deck is valid ground), ceilings clamp feet at `ceil.y + 44` (was
  12 px inside the roof), pit respawn / checkpoint use roof-aware lookups,
  drops use swept `supportAt`, and bullets, blood, ragdolls, enemy ground,
  get-up, line-of-sight, `shotBlocked`, ops anomalies, `glassSky` and drop
  placement all use the height-aware lookups. Verified over 5 seeds / 93
  sections / 143 platforms (129 roofs, 8 decks, 6 underpasses) with 0
  failures plus live campaign checks.

## ROCK-SOLID MUSIC + FULL-BLEED 2D MENU (2026-12-30, 125 release files + backup/healthy_files.zip)

- **Music engine (`js/audio.js`, shared by the 2D and 3D builds):** the
  theme no longer depends on a streaming `<audio>` element. Playback order
  is now: (1) `fetch` the theme once, `decodeAudioData` into an
  `AudioBuffer`, and loop it with a WebAudio `AudioBufferSourceNode`
  (`loop = true`) through a per-track gain node into `musicBus`; the OGG
  is tried first, then the new MP3 copy; (2) `HTMLAudioElement` fallback
  with an Ogg -> MP3 source queue (best supported type first, `error` ->
  next source, `ended` -> restart, `loop = true`), used on `file://` and
  when fetch/decode fails; (3) the procedural sequencer. `unlock()` starts
  or re-levels the theme inside the user-gesture call stack, `preload()`
  warms the decoded buffer after the gate click, `music()` re-levels on a
  same-track call and resumes an idle element, and the decoder supports
  both the promise and callback forms of `decodeAudioData`.
- **Audible theme volume:** `THEME_GAIN` raised from menu 0.46 / combat
  0.5 / boss 0.62 / lab 0.34 to menu 1.35 / combat 1.45 / boss 1.6 / lab
  1.0 (measured master x music x gain goes from about 0.26 to about 0.76,
  i.e. from about -28 LUFS to about -19 LUFS at the default mix; the track
  itself is mastered at -16.3 LUFS integrated, peak -3.1 dBFS). The
  element path uses `volume * musicVolume * THEME_GAIN`; `setMix` and
  `setVolume` re-apply the theme level.
- **Safari / iOS:** new `assets/audio/theme_video_game_seamless_x1shi.mp3`
  (2,276,354 bytes, MP3 CBR 160 kbps, 44.1 kHz stereo, 113.79 s), a
  fallback transcode of the same CC0 track. Ogg Vorbis stays the primary
  source on browsers that decode it. Release moves 124 -> 125 files and
  3 -> 4 files in `assets/audio/`; `tools/build_manifest.py`,
  `launcher.py` (`EXPECTED_FILES = 125`, preflight list), manifest
  catalog, launcher/manifest tests, README, ARCHITECTURE, `credits.txt`
  and `assets/audio/README.txt` updated.
- **Diagnostics:** `audio.info()` keeps every existing field and adds
  `themeMode` (`webaudio` / `element` / `failed` / `idle`) and
  `themeSource` (URL of the decoded buffer, or `null`). `theme` now also
  reports `loading`. All 5 reported values: `idle`, `loading`, `playing`,
  `paused`, `failed`.
- **Full-bleed 2D menu backdrop (`styles.css`, `js/shell.js`, 2D only):**
  new rule `#menuScreen > #menuCanvas` makes the painted backdrop
  `position: fixed; inset: 0; width: 100vw; height: 100dvh;
  object-fit: fill` (with `100vh` fallback, `pointer-events: none`). It
  covers the whole viewport even when the menu column scrolls, when a
  scrollbar is visible and while mobile browser bars move.
- **Responsive backdrop renderer (`js/shell.js`):** `menuSceneMetrics()`
  contains the 960x540 design and grows the world in the spare axis
  (`W = vw / zoom`, `H = vh / zoom`, `zoom = min(vw/960, vh/540)`), with a
  detail scale `S = clamp(H / 540, 1, 2.6)`; `buildMenuArt(W, H, S)`
  scales skyline blocks, gaps, windows, neon signs, rain and stars by `S`
  (counts grow with area); `drawMenu()` scales every fixed pixel size
  (moon, halos, lightning, signs, rail, train, fog, rooftop, antenna,
  beacon, water tank, rain, scan sweep, top shade) by `S`, positions the
  moon at `(0.79 W, 0.21 H)`, horizon at `0.72 H` and rooftop at `0.865 H`
  across the full width. The backing store is sized to CSS size x
  `min(dpr, 2)` capped at 2.6 M pixels and the art is rebuilt only when
  the world size changes. `drawIntro()` and `#introCanvas` are unchanged.
- **Not changed:** gameplay, mechanics, data registries, HUD, the 3D
  build's WebGL menu (`index3d.html`, `js/game3d.js`, `js/fps3d.js`,
  `js/hero3d.js`, `js/glmath.js` untouched; the shared `styles.css` rule
  targets `#menuScreen > #menuCanvas` only, which is the 2D canvas).

## UNIVERSAL 2D HUD REDESIGN (2.2.0, 2026-12-30, 124 release files + backup/healthy_files.zip)

- **New 2D-only HUD controller `js/hud.js`** (`FAULTLINE.hud` 2.2.0; loaded
  only by `index.html`, after `custom.js` and before `shell.js`; the
  release moves 123 -> 124 files and 21 -> 22 js modules, `data/version.json`
  lists `hud: 2.2.0`). `compute()` builds a view model from live game
  state; `apply()` writes the DOM only when a value changes (text cache,
  width percentages quantised to 0.1 %, status and belt signature caches);
  `update(force)` is throttled to 20 Hz; `setVisible/refresh/reset/
  isVisible` drive the lifecycle; failures are reported once through
  `diagnostics.log("HUD: ...", "warn")` and never throw.
- **One grid layout for every 2D state (`#hud.hud2d`)** (`index.html`,
  `styles.css`, all new rules scoped to `#hud.hud2d` or
  `body:not(.build-3d)`, old shared rules untouched):
  - top-left vitals: HP bar + `hp/max` (`.low` under 25 %), ARMOR `n/3` or
    SHIELD `n/7` only while active, status chips CHILLED / POISON /
    OVERDRIVE only while active (no duplicate overdrive chip in the
    always-overdrive mode);
  - top-centre context: title + sub (lab META name + `hudLine` unless
    redundant; STORY `STORY n/10 · TITLE` + `DEFEAT THE EVIL TWIN`;
    campaign `LOOP n`), hot weather alert (`ION STORM · 30s`, only while
    ion storm runs), EVIL TWIN boss bar (only with a live boss; `EVIL TWIN
    n/3` in TWIN GAUNTLET), AI badge;
  - top-right: score (eased display score) + combo, weapon name +
    `slot/total` (only with 2+ guns), ammo `mag/reserve` or `RLD` + reload
    bar, power belt (held slots only, validated colour);
  - bottom-centre: mode meter + STYLE bar/rank/overdrive glow; bottom-right:
    FPS readout (`settings.perfOverlay` or F3 `perf.showFps`, fixing the old
    case where F3 turned the overlay on but the HUD hid the readout).
- **Migrated writers:** `game.updateHud(force)` now only delegates to
  `NS.hud.update(!!force)`; the old per-frame HUD DOM code and the per-frame
  boss bar writes in `game.updateBossPhase` are gone (boss spawns call
  `updateHud(true)`); `shell.js` uses one `hudVisible(on)` helper for every
  show/hide (menu, run start, next loop, game over, loop clear, mode
  crash), `confirmLaunch` no longer writes the title directly, F3 calls
  `NS.hud.refresh()`; `speedrun.showResult` hides the HUD through it.
- **Mode meters and validation (`js/modes.js`):** `meterFor` returns
  validated `{label, value, text, alert}` or `null`; `hud.normalizeMeter`
  rejects null / non-numeric / out-of-range payloads, clamps `value` to
  0..1 and sanitises + caps label (18) and text (36), so unknown modes and
  broken modification data hide the meter. Meters: bulletTimeDuel FOCUS
  (`SLOW-MO` / `READY`), rushdownRoyale TIME (total stored in `onEnter`,
  alert at <= 10 s), stormRun STORM (alert `STRIKE` under 1 s), overdrive
  HEAT (alert > 0.8), glassSky GLASS (real minimum glass timer in seconds,
  `KEEP MOVING` at 1), voidDeck LIGHT, blackout TORCH (alert when off),
  new twinGauntlet TWIN `${wave}/3 · TACTIC`, new customRoof NIGHT
  `TWIN LV n · ESCORTS n` (alert >= 0.75).
- **Speedrun panel and toasts:** `#speedRunHud` now sits inside `#hud` as a
  grid item; the four placements map to free grid cells (top-right/left to
  the top corner cell, bottom-right/left to the bottom corner cell) so the
  panel never covers vitals, title, boss bar, belt, style bar or FPS. New
  2D toast styling: compact, below the top HUD; `speedrun.js` toggles
  `body.speed-hud-live` and `body.dataset.speedPlacement` so toasts move to
  a free band while the speedrun panel is on screen (also on narrow and
  short screens). `showResult` closes the countdown and HUD as before.
- **Responsive / accessibility:** rem-based sizes follow `--ui-scale`;
  `env(safe-area-inset-*)` padding; two-column stacked layout at <= 860 px
  (rows `tl tr / tc tc / ml mr / bc bc / bl br`); compact rules at
  <= 560 px width and <= 520 px height; text sizes lowered for less
  obstruction, restrained borders/backing instead of heavy glow, no
  flashing or new animations.
- **3D build untouched:** `index3d.html` does not load `js/hud.js`, has no
  `.hud2d` elements, and every added CSS rule is scoped to `#hud.hud2d`,
  `body:not(.build-3d)` or `body.speed-hud-live`; `styles.css` has only
  insertions, so 3D HUD rules are byte-identical.
- **Tooling / tests / docs:** `tools/build_manifest.py` (requires
  `js/hud.js`, version dump adds `hud`), `launcher.py` (EXPECTED_FILES 124,
  preflight adds `js/hud.js`), `data/dependencies.json` (2D scripts + `hud`
  module), `tests/test_manifest.py`, `tests/test_launcher.py`,
  `tests/test_browser.py` (new HUD v2, lab meter, hidden-menu and
  no-overlap assertions). README, `docs/ARCHITECTURE.md` and
  `TEST_REPORT.md` section 16 updated.

## HARDER ULTIMATE CUSTOM ROOF + HIDDEN LAB EXPERIMENTS (2.2.0, 2026-12-30, 123 release files + backup/healthy_files.zip)

- **ULTIMATE CUSTOM ROOF is now a real hard mode** (`js/combat.js`,
  `js/game.js`, `js/modes.js`, `js/custom.js`, `index.html`, `styles.css`):
  - **Stronger scaling:** `CUSTOM_CURVE` top end raised from speed x2.45 /
    HP x3.0 / dmg x2.0 / fire x2.0 / spread x0.4 to **speed x2.8, HP x4.0,
    dmg x2.4, fire x2.1, burst gap x1.75, charge x2.2, react x2.6, aim
    lead x1.8, spread x0.3, dodge x1.0, bullet speed x1.3, medic heal
    x1.8**; `customScale` now follows a concave curve `t^0.85`, so middle
    and high levels bite much harder (e.g. TROOPER TRIAL TWIN 40: HP x2.10
    vs x1.49 before, 798 HP boss vs 568). The react / fire clamp ranges in
    the enemy AI were widened to match the new top end.
  - **NIGHT PRESSURE (new):** the average level of the 17 roles (0-100%)
    drives extra difficulty via `combat.customPressure` / `customNight` /
    `customEscorts` (`CUSTOM_NIGHT`); `modes.rulesFor("customRoof")` adds
    `customPressure`. From 0% to 100% pressure: live-enemy cap 6 -> 12,
    spawn gap 1.15 s -> 0.62 s, per-role limit 2 -> 3, heavy limit 1 -> 2
    (from 70%), extra spawn hints per section 0 -> +60%, heart pickup heal
    34 -> 15 HP. The heart pickup and `game.streamSpawns` read the plan
    (`combat.activateSpawns` sets director cap / gap / roleMax / heavyMax).
  - **EVIL TWIN reinforcements:** in a custom night the boss calls an
    escort squad when its HP crosses 75% / 50% / 25%: 0 escorts below TWIN
    level 20, 1 at 20+, 2 at 40+, 3 at 75+; escorts use the custom levels.
  - **UI:** `#customPressure` line on the custom screen shows the live plan
    ("NIGHT PRESSURE 100% · MAX 12 ENEMIES ON SCREEN · SPAWN EVERY 0.62s ·
    UP TO 3 OF ONE ROLE / 2 HEAVY · HEART +15 HP · TWIN ESCORTS 3 x 3
    WAVES"); the NIGHT CLEARED screen adds `PRESSURE <n>%`; the screen lead
    and MAX CHAOS preset text explain the pressure. `custom.nightPlan`,
    `nightPlanText` and `pressure` are exported.
  - CALM NIGHT (all level 1) stays calm: pressure 0%, the old minimum
    factors (speed x0.55, HP x0.5, ...).
- **Experimental Lab clearance: 7 lab modes are now hidden extras behind
  campaign progress** (`js/profile.js`, `js/shell.js`, `styles.css`):
  - The lab still needs STORY 10/10. Then `LAB_LOCK_TIER` in `profile.js`
    gates each mode: **4 open with the lab** - GRAVITY WELL, BULLET TIME
    DUEL, RUSHDOWN ROYALE, GLASS SKY; **4 hidden extras open after 1
    cleared SPEEDRUN session** (SPEEDRUN itself needs story + loop 6) -
    MIRROR MATCH, ZERO-G DRIFT, STORM RUN, VOID DECK; **the 3 coolest open
    after both HARDCORE sessions (2/2)** - BLACKOUT, TWIN GAUNTLET,
    OVERDRIVE.
  - While locked, a lab card shows `LOCKED` / `HIDDEN EXPERIMENT` /
    `??? · LOCKED` and only its unlock hint (no name, no rules), uses the
    dashed `experiment-card locked` style, and cannot open the launch
    panel (`openLaunchPanel` and `confirmLaunch` refuse locked modes through
    `profile.lockMessage("lab:<modeId>")`). `profile.isUnlocked("lab:<id>")`
    and `featureHint("lab:<id>")` handle the tiers; `LAB_LOCK_TIER` and
    `LAB_TIER_HINT` are exported.
  - **Reviewed and left open as intended:** RUN THE CITY + STORY MODE
    (campaign), SPEEDRUN (story + loop 6), SHOP (hardcore 2/2), EXTRAS
    (story 10/10), ULTIMATE CUSTOM ROOF (story + 5 speedrun clears), 3D
    Skyway Runner (the 3D campaign) and Skyway Parkour stages 1-3 (stages
    4-5 already need story complete), plus the always-open utilities
    (Settings, Records, Credits, Animation Lab, Diagnostics, PC
    Requirements).
- **Texts/docs:** `index.html` lab / story / custom-roof / preset hints,
  README (lab table with an "Opens with" column, unlock chain, custom roof
  hardening), `docs/ARCHITECTURE.md` (lab clearance, night pressure),
  `TEST_REPORT.md` section 15.
- **`tests/test_browser.py`:** the experiments step now adopts a
  story-complete profile through `profile._adopt`, asserts 4 open + 7
  hidden cards, a hidden card leaks no name, a locked click opens no
  launch panel, then launches GLASS SKY (open card 6) as before.
- **Verified in Chromium (2D, zero console/page errors):** lab grid
  4 open / 7 hidden -> 8 / 3 -> 11 / 0 for story-only, 1 speedrun clear and
  hardcore 2/2; hidden card text + hint; MAX CHAOS night: pressure 100%,
  director cap 12 / gap 0.62 / role 3 / heavy 2, level 99 rusher lvHp x4.0
  / lvSpeed x2.8, EVIL TWIN 1520 HP at level 99, escort waves 3 + 3 + 3 at
  75 / 50 / 25% (all level 99), heart +15 HP in the night vs +34 HP in a
  normal run, NIGHT CLEARED shows PRESSURE 100%, PLAY THIS NIGHT AGAIN
  keeps pressure 1; Node logic checks for the curve, pressure, night plan,
  escorts and lab tiers passed.
## FULL-INSPECTION AUDIT + GUIDE / CUSTOM ROOF RECHECK (2.2.0, 2026-12-30, 123 release files + backup/healthy_files.zip)

- **Full project inspection** after the four 2.2.0 features (3D
  RobotExpressive hero, 2D mouse-wheel weapon switch, THREAT & ARSENAL
  GUIDE, ULTIMATE CUSTOM ROOF): every file was checked, both builds were
  playtested in Chromium, and the defects below were fixed. Everything
  else was verified OK and left unchanged.
- **`tests/test_browser.py` updated to the current game** (the suite is
  skipped without Python Playwright, so it had gone stale):
  - both the 2D and 3D tests ignored the audio-unlock gate (`#confirmBtn`)
    that every boot shows -> they now wait for it and click it;
  - the 2D test expected 10 experiment cards (the lab has 11 modes) ->
    it now compares against `FAULTLINE.modes.list().length`;
  - the 2D test adds the mouse-wheel gun cycle (switch + wrap back) and
    checks the EXTRAS / ULTIMATE CUSTOM ROOF lock classes against
    `profile.isUnlocked`;
  - the 3D test drove the removed 3D FPS arena (`state.enemies`,
    `fps3d.damage()`, `records3d.fps3d`) -> it now verifies SKYWAY
    PARKOUR: stage 1 starts and moves, the finish gate clears it, the
    clear overlay and `records3d.parkour` (times + medal) are written,
    the story-locked bonus stage cards match STORY MODE progress, and
    `#btnParkourMenu` returns to the menu; the module list now includes
    `hero3d`, `profile`, `shop` and `ops`.
- **`js/shell.js`**: `enterMenu()` now hides `deathScreen` and
  `pauseMenu`, so a stale death or pause overlay can never stay above
  the menu.
- **`docs/ARCHITECTURE.md`**: `js/modes.js` line now says "the 11
  experiments" (was 10).
- **Checked and already OK (no change):** `node --check` passes on all
  21 modules; `index.html` (199 ids, 17 scripts) and `index3d.html` (79
  ids, 10 scripts) have no duplicate ids, scripts match
  `data/dependencies.json` order and all local links resolve; the ids
  missing from `index3d.html` are shared-module references with null
  guards (`glCanvas` only exists in the 3D page); all 9 `data/*.json`
  parse; `version.json` lists 21 modules; manifest = 123 files; CSS
  braces are balanced and every class used by `guide.js` / `custom.js`
  exists in `styles.css`; `pc-requirements.html` links resolve; guide
  numbers (17 enemy cards, 15 weapon cards, homing 0.55 s, poison
  3 HP/s for 4 s, slow x0.55, etc.) match `js/combat.js` / `js/game.js`.
- **2D playtest (Chromium, zero page/console errors):** boot gate ->
  intro -> menu; unlock chain on a fresh profile (story 10/10 opens
  EXTRAS + EXPERIMENTS; loop 6 opens SPEEDRUN; 2 hardcore sessions open
  SHOP; 4 speedrun clears leave ULTIMATE CUSTOM ROOF locked and the 5th
  opens it; locked clicks open nothing); Settings, Records, Credits,
  Animation Lab, Diagnostics, Story Mode (10 sessions) open and close;
  EXTRAS FIELD GUIDE card opens the guide (17 / 15 cards) and closes
  back to EXTRAS; campaign run move / jump / dash / wheel cycle + wrap /
  shotgun fire + reload / R / kills + score / F punch (18 dmg, 0.9 s
  stagger) / pause -> Resume, Restart, Exit / death screen -> retry;
  shop buy + equip ("NEXT run only"); speedrun start -> pause -> quit;
  experiments 11 cards -> launch (`gravityWell`, `isLab`) -> quit; story
  START SESSION -> run with `storySession`; custom roof 7 presets, 17
  rows, ALL 1 / ALL 99 / TROOPER TRIAL totals, start -> 17 scaled levels
  (`twin` 40, `rusher` 60), EVIL TWIN boss at level 40 with 568 HP and
  speed 300, kill -> NIGHT CLEARED (SCORE 600 NEW BEST) + record
  `lab.customRoof` best 600, PLAY THIS NIGHT AGAIN keeps the 17 levels,
  pause -> menu; progress reset while the custom screen is open hides
  it and locks EXTRAS + ULTIMATE CUSTOM ROOF.
- **3D playtest (Chromium, PlayCanvas 1.77.0 WebGL2, zero errors):**
  boot gate -> ready -> menu; fresh profile shows 3 open + 2 LOCKED
  stages, clicking a locked stage shows the lock toast and starts
  nothing; story-complete profile shows "BONUS STAGES OPEN" and all 5
  cards; Skyway Runner starts with RobotExpressive.glb (463,988 bytes,
  14 clips, 9,711 verts, Idle playing), D + Space move and jump, pause
  -> Resume -> Exit; ROOFTOP RUN starts, W runs forward, the finish gate
  shows "STAGE 1 CLEAR", `records3d.parkour` gets times.rooftop + GOLD +
  bestScore 686, `#btnParkourMenu` returns to the menu; Settings,
  Records and Diagnostics open and close.
- **Not re-run here:** `tests/test_browser.py` itself (no Python
  Playwright in this VM; `py_compile` passes and the same flows were
  driven through the browser tool).
## ULTIMATE CUSTOM ROOF (CUSTOM NIGHT, 2.2.0, 2026-12-30, 123 release files + backup/healthy_files.zip)

- **2D build only. Unlock: beat all 10 STORY MODE sessions AND clear at
  least 5 SPEEDRUN sessions.** `js/profile.js` gets a new unlock
  `customRoof` (`story.complete && runs.speedrunClears >= 5`).
  `noteSpeedrunClear` now refreshes unlocks and announces new ones on
  every clear (both normal and hardcore), so the 5th clear opens the mode
  and shows the ULTIMATE CUSTOM ROOF UNLOCKED overlay. The main menu gets
  the guarded button **ULTIMATE CUSTOM ROOF** (`#btnCustom`, locked state
  and hint from `refreshMenu`).
- **`js/custom.js` (new, 2D only; `index.html` loads it before
  `shell.js`):** `#customRoofScreen` with all **17 enemy roles** (from
  `NS.combat.ROLES`), each with a **level slider 1-99**, - / + buttons, a
  live level number and a live effect line (SPEED, HP, DMG, FIRE, AIM,
  REACT, DODGE). **7 common presets** (CALM NIGHT, WARM-UP, TROOPER TRIAL,
  SPECIAL OPS, HEAVY METAL, NIGHTMARE, MAX CHAOS · 99), ALL 1 / ALL 99
  buttons, average/lowest/highest readout and the saved best score. Levels
  are saved in `fl3:customRoofLevels`. **START THE NIGHT** calls
  `shell.launchGame({ modeId: "customRoof", modeSettings: { levels } })`.
- **Level scaling (`js/combat.js`):** new `customScale(level)` and
  `CUSTOM_CURVE` (linear from level 1 to level 99): speed x0.55-2.45, HP
  x0.5-3.0, damage x0.5-2.0, fire rate x0.6-2.0, burst gap speed
  x0.65-1.55, charge / spin-up speed x0.6-2.0, awareness gain + alert +
  dodge cooldown x0.5-2.1, aim lead x0.4-1.5, spread x1.7-0.4 (wider to
  tighter), dodge reaction window x0.3-1.0, bullet speed x0.85-1.2, MEDIC
  heal x0.5-1.5. `beginRun(rules)` stores `rules.customLevels` only for
  `customRoof`; `makeEnemy` applies the factors to HP, speed, fireDelay,
  burstGap, charge, melee, drone explode, and saves `e.level` + `e.lv` for
  firing, lead, spread, medic heal, juggernaut spin-up, rusher melee
  cooldown and dodge timing. Any other run leaves `state.customLevels`
  null and every factor at 1.
- **`js/modes.js`:** `rulesFor("customRoof", settings)` returns
  `{ customRoof: true, customLevels }` (falls back to the saved custom
  levels when `RESTART RUN` re-enters without settings) and `meta` returns
  CUSTOM_META (`CUSTOM ROOF` / `CUSTOM NIGHT · BEAT THE EVIL TWIN`). The
  mode stays out of the Experimental Lab list (no 12th lab card, lab
  records untouched; custom records live in `lab.customRoof`).
- **`js/game.js`:** in a custom night every spawn hint re-rolls its role
  with `custom.rollHint(levels)` (weight = level, all 16 non-boss roles
  possible, higher levels show up more often) and the EVIL TWIN boss HP is
  `380 x customScale(TWIN level).hp`.
- **`js/shell.js`:** guarded `btnCustom` binding, `customRoofScreen` +
  `customClearScreen` in the `showScreen` and `onProgressReset` hide
  lists, Esc closes them back to the menu, `launchGame` keeps
  `modeSettings` for RUN AGAIN, `onLoopClear` routes a custom clear to
  `custom.onNightClear` (no next loop) which stores the record and shows
  the NIGHT CLEARED screen (score, kills, weak spots, time, average and
  highest level; PLAY THIS NIGHT AGAIN / EDIT LEVELS / MAIN MENU).
- **`js/story.js`:** the story-clear overlay names the new target (clear 5
  SPEEDRUN sessions) and the ULTIMATE CUSTOM ROOF unlock card text is
  added.
- **Release bookkeeping:** 122 -> 123 files (new `js/custom.js`, 21 js
  modules). `launcher.py` (`EXPECTED_FILES = 123`), `tools/
  build_manifest.py` (node dump, `custom` in the version modules, 123
  warning), `tests/test_manifest.py` (123 files, 21 js, 21 modules),
  `tests/test_launcher.py` (123 files), `data/dependencies.json`,
  `README.md`, `docs/ARCHITECTURE.md`. `backup/healthy_files.zip` built.
- Verified in the browser (2D): with STORY 10/10 the ULTIMATE CUSTOM ROOF
  button stays locked at 2, 3 and 4 speedrun clears; the 5th clear returns
  `unlocked: ["customRoof"]` and unlocks the button. The screen shows 17
  sliders and 7 presets; MAX CHAOS sets all to 99, ALL 1 sets all to 1, the
  slider and + / - buttons update the number, the effect line and the saved
  `fl3:customRoofLevels`, and the matching preset highlights. HEAVY METAL
  sets BULWARK 65, JUGGERNAUT 60, ELITE 55, EVIL TWIN 50, JET 45, BOMBER 45
  and ARC 40. START THE NIGHT runs with modeId `customRoof`, the rules and
  combat levels equal the screen values, the HUD shows CUSTOM ROOF /
  CUSTOM NIGHT · BEAT THE EVIL TWIN, and the spawned enemies carry their
  role level (JUGGERNAUT 60 at HP x2.01, BULWARK 65 at HP x2.13, JET 45,
  BOMBER 45, ARC 40 - level factors on top of the usual session factor).
  The EVIL TWIN spawned at level 50 with 665 HP (380 x 1.75), speed 345 and
  fire delay 0.69 s. Killing it opened NIGHT CLEARED (score 620, NEW BEST,
  average level 24, highest 65) and stored `lab.customRoof`; EDIT LEVELS
  kept HEAVY METAL and the best-score line; Esc returned to the menu.
  Pause RESTART RUN, death RUN AGAIN and EXIT TO MENU all kept the custom
  levels. No page errors. Scripted Node checks: unlock edges (9/10 story
  locked, 4 clears locked, 5 clears unlocked, fresh profile locked), the
  scale table (level 1: speed x0.55, HP x0.5, damage x0.5, fire x0.6, react
  x0.5; level 99: speed x2.45, HP x3.0, damage x2.0, fire x2.0, react x2.1),
  the spawn weights (RUSHER 99 + rest 1: 4346 of 5000 rolls) and a normal
  run staying at base stats (`lv` null). `node --check`,
  `tools/build_manifest.py`, `launcher.py check` (123 files) and
  `tests/run_tests.py` (4 passed, 0 failed) pass.

## THREAT & ARSENAL GUIDE AFTER STORY MODE (2.2.0, 2026-12-30, 122 release files + backup/healthy_files.zip)

- **2D build only, opens with EXTRAS (beat all 10 STORY MODE sessions).**
  The EXTRAS screen gets a new first card, **THREAT & ARSENAL GUIDE**
  (`REAL · FIELD GUIDE`). It opens `#guideScreen` with two tabs:
  - **ENEMIES (17):** every enemy role with live HP, speed, shield hits,
    melee damage, boss flag, attack pattern, drop (gun + power-up), what
    it does, how to counter it, its strength and its weakness.
  - **WEAPONS (15):** every weapon with live damage, fire rate, magazine,
    reload, spread, reserve, body DPS, special rules (pellets, burst,
    homing, pierce, blast radius, weak-spot multiplier), how it works,
    pros, cons and where it comes from (3-gun start deal, weapon cache,
    or the enemy that drops it).
  - Stats are read at render time from `NS.combat.ROLES`,
    `NS.combat.WEAPONS` and `NS.combat.WEAPON_ORDER`, so the guide always
    matches the game code. `Esc` or `← BACK TO EXTRAS` returns to the
    EXTRAS screen.
- **`js/guide.js` (new, 2D only; `index.html` loads it before
  `shell.js`):** `FAULTLINE.guide` = `open(tab) / close() / setTab() /
  render() / isOpen()` plus the note tables `enemyGuide` and
  `weaponGuide`. `open()` returns false (and plays `deny`) while EXTRAS is
  locked, so the guide cannot open before STORY MODE is complete.
  `index3d.html` does not load it.
- **`js/shell.js`:** the EXTRAS list gets the `guide` card first;
  `openExtras` routes that card to `NS.guide.open()`; `guideScreen` is
  added to the `showScreen` hide list, the `onProgressReset` hide list and
  the Esc chain (Esc on the guide closes it and goes back to EXTRAS).
- **`js/story.js`:** the story-clear overlay and the EXTRAS unlock card
  now name the guide.
- **Release bookkeeping:** 121 -> 122 files (new `js/guide.js`, 20 js
  modules). `launcher.py` (`EXPECTED_FILES = 122`, preflight checks
  `js/guide.js`), `tools/build_manifest.py` (node dump requires
  `js/guide.js`, `guide` in the version modules, 122 warning),
  `tests/test_manifest.py` (122 files, 20 js, 20 modules),
  `tests/test_launcher.py` (122 files), `data/dependencies.json`
  (index.html scripts + module entry), `README.md`,
  `docs/ARCHITECTURE.md`. `backup/healthy_files.zip` rebuilt.
- Verified in the browser (2D): EXTRAS stays locked before STORY MODE;
  after STORY MODE complete the guide card opens the screen, the ENEMIES
  tab renders 17 cards and the WEAPONS tab 15 cards with live stats, tab
  switches work, and BACK TO EXTRAS and Esc return to EXTRAS.
  `node --check`, `tools/build_manifest.py`, `launcher.py check` and
  `tests/run_tests.py` pass.

## MOUSE WHEEL WEAPON SWITCH IN 2D (2.2.0, 2026-12-30, 121 release files + backup/healthy_files.zip)

- **2D build (`js/game.js`):** Q no longer swaps weapons. Roll the mouse
  wheel up for the next gun you carry, and down for the gun before it. The
  list wraps in both directions. Gamepad B still steps forward, and the
  AI autopilot keeps its virtual `cycle` action.
- **`js/engine.js`:** the `cycle` key binding (Q) is removed from
  `DEFAULT_KEYMAP` and `KEYMAP_LABELS`, so it no longer shows in
  Settings -> CONTROLS. A saved keymap that still holds a `cycle` key
  drops it on load. The mouse wheel delta was already tracked as
  `input.mouse.wheel` (negative = wheel up, positive = wheel down).
- **Texts:** `docs/CONTROLS.md`, `README.md`, the loading tip
  (`js/engine.js` -> `data/tips.json`) and the STORY MODE tip
  (`js/story.js`) now name the mouse wheel. The 3D build is unchanged.
- Verified in the browser (2D run with 3 carried guns: toxin, shotgun,
  cryo): wheel up goes next (and wraps), wheel down goes back (and wraps),
  a Q press does nothing, several wheel events in one frame count as one
  step, and gamepad B still steps forward. `node --check`,
  `tools/build_manifest.py`, `launcher.py check` and `tests/run_tests.py`
  pass.

## PRE-MADE 3D HERO FROM THE WEB (ROBOTEXPRESSIVE, CC0) (2.2.0, 2026-12-30, 121 release files + backup/healthy_files.zip)

- **3D only (Skyway Runner, Skyway Parkour and the 3D menu hero).** The
  hand-built 3D hero is replaced by a real pre-made character model with
  its own pre-made animation clips: `assets/models/RobotExpressive.glb`
  ("RobotExpressive" by Tomas Laulhe / Quaternius, modified by Don McCurdy,
  three.js examples, CC0 1.0). 3,237 triangles, 3 materials, 14 clips
  (Idle, Walking, Running, Jump, WalkJump, Punch, Death, Sitting, Standing,
  Dance, Wave, Yes, No, ThumbsUp). The file is unmodified from the source.
- **New `js/hero3d.js`** (`FAULTLINE.hero3d`, loaded by `index3d.html`
  only): a small GLB player for the raw-WebGL renderer - parses
  nodes/skins/clips, plays a clip with a 0.16 s cross-fade, skins on the
  CPU, draws with its own lit shader (same sun and fog as the scene) at
  the end of `game3d.flush()`. No body part and no pose is built by the
  game.
  - Skyway Runner (`js/game3d.js`): hero height 54, clips Punch (melee),
    Jump (air), Running (moving), Idle (still); gun drawn at the hand.
  - Skyway Parkour (`js/fps3d.js`): `PARKOUR_HERO_H = 60`, clips Running,
    Walking, Jump, WalkJump (spin), Sitting (slide), Idle.
  - Menu backdrop: Idle, turned to face the diorama.
  - If the model cannot load, both modes keep the old box hero as
    fallback.
- **Bug found and fixed while testing:** the source GLB has hand skin
  weights that sum to as much as 1.75 instead of 1. A weight sum other
  than 1 scales the whole vertex by that sum every frame, so the hands
  shot out across the screen as the hero moved. `hero3d.js` now normalizes
  each vertex weight set to sum 1 on load and clamps joint indices.
- **Release bookkeeping:** 119 -> 121 files (new `js/hero3d.js`, new
  group `assets/models` with 1 file, 19 js modules). `launcher.py`
  (`EXPECTED_FILES = 121`, preflight checks both new files),
  `tools/build_manifest.py` (hero3d version dump, `models` catalog
  entry), `tests/test_manifest.py` (121 files, 19 js, 1 model, 19
  modules), `tests/test_launcher.py`, `data/dependencies.json` (index3d
  scripts + assets), `credits.txt` (CC0 attribution) and
  `docs/ARCHITECTURE.md` are updated. The 2D build (`index.html`) does
  not load `hero3d.js` and is unchanged.
- Verified: `node --check`, `python3 tools/build_manifest.py`,
  `python3 launcher.py check`, `python3 tests/run_tests.py`; browser
  screenshots of Skyway Runner (Running) and Skyway Parkour (idle, run,
  jump) show the RobotExpressive model with no stretched parts.

## CONTROLLED SPAWNING IN 2D AND SKYWAY RUNNER (2.2.0, 2026-12-30, 119 release files + backup/healthy_files.zip)

- **2D (`js/combat.js`):** sections no longer dump their whole enemy list on
  screen. `activateSpawns()` now only queues the hints into a spawn director
  (`state.director`) and `tickSpawns()` (called from `combat.update`) releases
  them one at a time.
  - Living-enemy cap on screen: 6 at loop 1, +1 per loop step (max 10);
    strays left far behind do not count and do not block new spawns.
  - Pace: about one spawn every 1.1 s; a hint waits while the cap is full.
  - Role limits: max 2 living of one role, max 1 heavy role
    (juggernaut/bulwark/elite/twin/boss).
  - Hints too close to the player (under 150 px ahead) wait; hints the player
    ran past (over 380 px behind) are dropped from the queue.
  - The spawnMult rule still thins hints (gauntlet 0.4, horde 2) before they
    are queued. The director resets in `beginRun()` and `clearAll()`.
- **Skyway Runner (`js/game3d.js`):** the random per-frame spawner is
  replaced by a spawn director (`state.spawnCd`, `pickSpawnRole3`):
  - One enemy per roof segment; never on the segment the player is on; spawn
    zone is 430-1150 px ahead of the player.
  - Pace: one spawn every 1.6-2.4 s (slightly faster on later loops).
  - Living cap ahead of the player: 5 at loop 1 (4 + loop, max 8).
  - Weighted role pick: common troops first, typed troops next, heavy roles
    (bulwark/juggernaut/elite) rare; max 2 of one role and 1 heavy (2 from
    loop 3) alive at once.
  - No spawns while a living TWIN is near the player. A twin left far behind
    no longer blocks the director.
  - `startRunner()` resets `spawnCd` to 1.2 s.
- **Drops stay clean in both builds:**
  - 2D (`js/game.js`): max 4 gun drops and 4 power drops on the floor at
    once (oldest of that kind is removed); the same gun or power-up is not
    dropped twice within 170 px.
  - 3D (`js/game3d.js`): max 4 gun drops and 4 power drops on the roofs
    (`DROP_CAP`, `capDrops3`); same drop is skipped within 150 px; the hold-V
    drop also counts toward the power cap.
- Verified in the browser: 2D queue/cap/role limits and refill after kills;
  Skyway Runner cap, one-per-segment, spawn distance and continued spawning
  after the twin; drop limits in both builds (4 + 4, no duplicates).

## SIMPLE 3D HERO (SKYWAY RUNNER + SKYWAY PARKOUR) (2.2.0, 2026-12-30, 119 release files + backup/healthy_files.zip)

- **New hero model in both 3D modes** (and the 3D menu scene): a clean, simple
  robot instead of the old busy rig. White box head with a dark visor band and
  two cyan eyes, teal suit, pale chest plate with one small light, a simple
  back pack, plain two-segment arms and legs, dark gloves and boots.
- **Removed visual clutter:** no scarf or trailing ribbons, no chest straps,
  knee pads, shin stripes, glowing ankle strips, helmet crest, ear pods,
  side antenna or gold pack lights.
- **`js/game3d.js`:** new `drawHero3(rig, opts)`; `drawCharacter()` sends the
  `hero` role to it, so Skyway Runner, the 3D menu hero and hero ragdolls use
  the simple model. The equipped gun still draws through `drawWeapon3`, so
  enemy gun drops still show on the hero.
- **`js/fps3d.js`:** `drawHero()` now draws the same simple robot (white box
  head + visor + two cyan eyes, teal suit, pale shoulder caps and chest
  plate, plain trousers and dark boots, one small back pack). The parkour
  poses (run, jump, double-jump spin, slide, wall-run, mantle, dash) are
  unchanged; only the model is simpler. Palette: white/teal/navy instead of
  the dark teal/pale blue layers.

## ENEMY GUNS + POWER-UP BELT (2D + 3D) (2.2.0, 2026-12-30, 119 release files + backup/healthy_files.zip)

### Every enemy has its own gun, health, speed and power-up
- **`js/combat.js` (2D) ROLES:** all 17 roles now define `gun` (weapon drop
  id) and `power` (shop power-up id) beside their own `hp` and `speed`:
  rusher = pistol + SPRINT SERVO (also fires its pistol while closing),
  suppressor = ar + AMMO BELT, guard = smg + IRON SKIN, sniper = dmr +
  HEADHUNTER, drone = seeker + AFTERIMAGE, elite = burst + OVERCHARGE,
  twin = ar + TWIN SLAYER, pyro = flamer + GLASS CANNON, cryo = cryo +
  QUICK HANDS, toxin = toxin + LEECH ROUNDS, arc = arc + THIRD JUMP,
  bulwark = shotgun + BULWARK PLATE, medic = smg + NANO REGEN, jet = seeker
  + JUMP CELL, bomber = launcher + GOLDEN TOUCH, marksman = dmr + DEEP
  POCKETS, juggernaut = flak + TITAN BLOOD. `makeEnemy` copies `power`.
- **`js/game.js` (2D) drops:** every kill now leaves the enemy's gun
  (`spawnEnemyDrop`, 22 s) **and** its power-up (`spawnPowerDrop`, 30 s,
  colored diamond on the floor). Walking over or pressing `E` near a gun
  equips it; walking over or `E` near a power-up adds it to the belt.
- **`js/game3d.js` (3D):** `ENEMY_DEFS` adds `gun`, `power`, `dmg`, `bspd`
  to every role. New `GUNS` table (16 guns: the hero's `rifle` + every
  enemy gun: ar, smg, shotgun, pistol, burst, dmr, flak, seeker, launcher,
  rail, flamer, cryo, toxin, arc, rivet) drives the hero's fire rate,
  damage, bullet speed/tone, magazine, reserve, reload and sfx. Enemies
  fire with their own gun's tone/sfx and their role's `dmg`/`bspd`.
  Kill (bullet, punch or takedown) drops a `gun` pickup and a `power`
  pickup in `world3.pickups` (26 s, drawn as gun-tone crates and
  item-colored gems). Picking up a gun equips it with its own mag/reserve;
  picking up a power-up fills the belt. `STYLES` weapons match each role's
  gun (rusher now visibly carries a pistol). 3D hero gun uses belt fx
  (dmgMult, speedMult, jumpMult, extraJumps, reloadMult, magMult,
  reserveMult, dmgTakenMult, healPerSec, leechKills, secondWind, twinMult,
  scoreMult, armorStart; HUD armor shard, NANO REGEN, SECOND WIND).
- **`index3d.html`** loads `js/shop.js` (power-up table) after
  `js/profile.js`; `data/dependencies.json` lists it for the 3D entry.

### 2-slot power-up belt: 1 / 2 switch, hold V drops the selected power-up
- **`js/profile.js`:** new run-only belt (`NS.profile.belt`, `BELT_MAX = 2`)
  with `add(id)` (first empty slot, refuses `full` / `already` / `unknown`),
  `select(0|1)`, `dropSelected()` (frees the selected slot, auto-selects the
  other filled slot), `reset()`, `ids()`, `slots()`, `fx()`, `has()`, `full()`.
  `bonus()` merges the shop's equipped items with the ACTIVE belt power-up,
  so 2D `pb()` and 3D `beltFx()` read one fx table. `onRunStart()` and
  `endRunSession()` reset the belt; 3D `startRunner()` resets it too.
- **Keys (`js/engine.js`):** `power1 = Digit1`, `power2 = Digit2`,
  `dropPower = KeyV`. `shotgun` default is now `Mouse2` (right-click quick
  shotgun in 2D, right-click punch in 3D); old keymaps with SHOTGUN on V
  migrate to right-click while V becomes HOLD TO DROP. Keymap labels updated.
- **2D controls:** `1` / `2` switch the active power-up (empty slot shows
  `POWER-UP SLOT n: EMPTY`); holding `V` for 0.55 s drops the selected
  power-up 64 px in front of the hero (outside the 30 px walk-over radius,
  still inside the 78 px `E` grab reach). Full belt toast:
  `POWER-UPS FULL 2/2 - PRESS 1 OR 2, HOLD V TO DROP SELECTED` (throttled;
  the drop stays on the floor). Active power-up changes sync max HP (TITAN
  BLOOD / GLASS CANNON) and BULWARK PLATE grants its armor shard on pickup.
- **3D controls:** the same 1 / 2 / hold-V logic in `updateRunner`; a
  dropped power-up lands 56 px ahead as a `power` pickup on the roof.
- **HUD:** new `#powerBelt` (`.power-belt`, two `.pb-slot` boxes with the
  slot key 1/2 and the item name in the item's color, active slot
  highlighted) added to `index.html` and `index3d.html`, updated from 2D
  `updateHud()` and 3D `updateRunnerHud()`; hidden while SKYWAY PARKOUR
  runs and restored by `startRunner()`. 3D `#weaponText` now shows the
  equipped gun name. Styles added in `styles.css`.
- **Docs:** README, `docs/CONTROLS.md`, story session tips and
  `data/dependencies.json` purposes updated.

## RESET ALL PROGRESS + RECOVERY SAVE (2.2.0, 2026-12-30, 119 release files + backup/healthy_files.zip)

### New "RESET ALL PROGRESS" button (2D main menu + 3D main menu)
- **`js/profile.js` v1.1.0** adds `resetAllProgress()`, `restoreRecovery()`,
  `recoveryInfo()`, `recoverySave()`, `hasProgress()` and the shared warning
  dialog (`openResetDialog/closeResetDialog`). `#btnResetProgress` sits at the
  end of the 2D menu button list; `#btnResetProgress3d` sits in the 3D menu
  button grid. Both open `#resetProgressModal` (same markup in `index.html`
  and `index3d.html`).
- **Warning + two-step confirm.** The dialog title is `RESET ALL PROGRESS`
  with the warning: *This erases ALL progress: XP, STORY MODE, unlocks
  (EXPERIMENTS, EXTRAS, SPEEDRUN, SHOP), SHOP items, medals, records and
  saved checkpoints in both the 2D and 3D builds. Everything starts again
  from zero.* and *This cannot be undone unless a recovery save is
  available.* It also shows the current state (XP, story n/10, shop n/6,
  unlocks, records). The first click on `YES - RESET EVERYTHING` only arms
  the button (`CLICK AGAIN - ERASE EVERYTHING NOW`, last-chance warning);
  the second click within the dialog erases everything.
- **What is erased:** the whole profile (XP, earned XP, story done/complete,
  runs, unlocks, shop owned + equipped, all stats, last XP event, active run
  items) and the progress keys `records`, `records3d` (Skyway Runner +
  SKYWAY PARKOUR times/medals/shards), `speedrunPBs`, `speedrunHistory`,
  `checkpoint`, `replayLast`. Settings, keybinds, experiments switches and
  the error log are kept. After the wipe: 2D menu buttons EXPERIMENTS,
  EXTRAS, SPEEDRUN, SHOP lock again, `STORY MODE · 0/10`, `SHOP · LOCKED`,
  3D bonus stages STORM GALLERY and ZERO-G KEEP lock again, the 3D stage
  cards return to `PAR Ns` and the shop/records screens refresh.
- **Recovery save (undo).** Before anything is erased a snapshot is saved:
  `{format:"faultline-recovery@1", at, savedAt, profile, progress}` where
  `progress` holds the six record/checkpoint keys. It goes to `localStorage`
  `fl3:recovery` AND, with the launcher running, to `saves/recovery.json`
  (`POST /api/recovery`; `GET /api/recovery` is read on boot). The snapshot
  lives outside the profile so the wipe cannot touch it. A later reset with
  an empty (or near empty) profile never overwrites a real recovery save.
  While a snapshot exists the dialog shows `RECOVERY SAVE AVAILABLE: saved
  <date> (XP ... · STORY .../10 · SHOP .../6 · records N)` and enables
  `RESTORE RECOVERY SAVE`: it puts back the profile, unlocks, shop items,
  records, speedrun PBs and checkpoint, saves them again, refreshes both
  menus, the 3D stage cards and the shop, and announces `RECOVERY SAVE
  RESTORED`. The result line (`#resetProgressResult`) reports what was
  reset or restored.
- **Other wiring:** `js/shell.js` `onProgressReset()` closes every progress
  screen and returns to a refreshed main menu; `profile.js` calls
  `NS.shop.render`, `NS.game3d.refreshParkourStageCards` and the 2D shell
  hook after reset/restore. **`launcher.py`** adds `recovery_read()` /
  `recovery_write()` and the endpoints `GET /api/recovery` and
  `POST /api/recovery` (writes `saves/recovery.json` atomically, 400 when
  the body has no recovery profile). Styles: `.menu-btn.danger`,
  `.reset-progress-box`, `.reset-progress-actions`, `#resetProgressResult`.
- **Checks:** `node --check` profile.js/shell.js, `py_compile launcher.py`,
  manifest 119 files, `launcher.py check` passed, `tests/run_tests.py` 4
  passed. Real browser (2D + 3D, no page errors): progress was built up (XP
  8,055, STORY 10/10, SHOP 1/6, unlocks, `records3d`/`records`/`speedrunPBs`)
  then reset from the 3D menu - dialog showed the warning and current state,
  first click only armed, second click wiped profile + records, bonus parkour
  stages locked, `RECOVERY SAVE AVAILABLE` + `RESTORE RECOVERY SAVE`
  appeared, `saves/recovery.json` was written by the launcher and
  `saves/profile.json` held the zeroed profile. After a page reload the wipe
  persisted; `RESTORE RECOVERY SAVE` brought XP 8,055, STORY 10/10, SHOP
  1/6, unlocks, records and the open bonus stages back. The same dialog in
  the 2D menu restored the profile (`STORY MODE · COMPLETE`, `SHOP · 1/6`,
  shop screen listed `SECOND WIND`), then reset it again (`STORY MODE ·
  0/10`, `SHOP · LOCKED`, EXPERIMENTS/EXTRAS/SPEEDRUN/SHOP locked).

## 3D HERO FIX + STORY-LOCKED BONUS STAGES (2.2.0, 2026-12-30, 119 release files + backup/healthy_files.zip)

### 3D player character fix (no new files)
- **`js/fps3d.js` `drawHero` rebuilt (SKYWAY PARKOUR hero).** The cursed mix
  of bare tan skin, orange hair planks, a box beard and a near-black bulky
  body is gone. The runner is now a slim helmeted figure: pale helmet with
  one glowing cyan visor slit, dark visor frame, low cyan crest, chin guard
  and ear pods (one cyan dot), neck ring, teal jacket with a pale-blue
  chest plate + collar, pulsing chest core light and trim bar, slim back
  pack with two cyan bars and a gold top, dark belt with cyan buckle, slim
  trousers with knee pads and cyan shin stripes, pale shoulder caps on
  slimmer arms, and a red scarf neck wrap with two trailing ribbons. No
  bare face or hair blocks exist in the model any more.
- **`js/game3d.js` shared hero (Skyway Runner player).** `STYLES.hero`
  palette raised so the teal suit, pale trim and visor read at night, and
  `drawCharacter` was split: `headgear === "hero"` now draws one low
  center crest, a dark rear helmet band and two flat ear pods, with no
  vertical fins and no antenna (that fin/antenna set stays only on the
  `twin` headgear). Body bulk trimmed slightly.

### 2 story-locked 3D bonus modes (no new files)
- **STAGE 4 STORM GALLERY** (`id: "gallery"`, par 0:50, seed 404, killY
  -140, `requiresStory: true`): STORM-tuned crane yard - faster moving
  decks (az 50, speed 1.2; ax 46, speed 1.35), wall-run, wall-kick shaft,
  crane-yard rooftop, finish deck; 5 shards, 3 checkpoints.
- **STAGE 5 ZERO-G KEEP** (`id: "keep"`, par 1:06, seed 505, killY -120,
  `requiresStory: true`): sky climb - boost pad, long lit wall-run, triple
  crumbling decks, high decks and the top gate; 5 shards, 3 checkpoints.
- **Unlock rule:** `storyDone()` reads the shared 2D story completion from
  `FAULTLINE.profile` (`state.story.complete`). `index3d.html` now loads
  `js/profile.js` (same localStorage/IndexedDB/launcher profile as the 2D
  build), so beating STORY MODE in the 2D build unlocks both stages in
  the 3D build. `stageUnlocked()` / `lastUnlockedIndex()` / `startParkour`
  enforce the lock: a locked stage refuses to start, plays the lock tone
  and shows `LOCKED - Beat all 10 STORY MODE sessions. Then the 2 bonus
  SKYWAY PARKOUR stages STORM GALLERY and ZERO-G KEEP open in the 3D
  build.` The stage order stays 1 ROOFTOP RUN, 2 CRANE YARD, 3 NEON
  SPIRE, 4 STORM GALLERY, 5 ZERO-G KEEP; clearing stage 3 while 4/5 are
  locked counts as the final stage (`RUN COURSE AGAIN`, no lock error).
- **3D menu stage picker:** `#pkStages` holds 5 cards (`game3d.js`
  `refreshParkourStageCards()`, rebuilt on boot, profile load and menu
  entry). Open cards show the medal or `PAR Ns` and start that stage;
  locked cards are dashed, dim, tagged `LOCKED` with a lock glyph, and
  only show the lock message. A `#pkStagesNote` chip reads `BEAT STORY
  MODE TO UNLOCK 2 BONUS STAGES` or `BONUS STAGES OPEN`.
- **Other wiring:** `index3d.html` menu card + hint text, 3D menu
  compaction CSS so picker and all buttons fit one screen, `.pk-stage-*
  styles, `js/profile.js` `pk_stages` hint + `isUnlocked("pk_stages")`,
  story session-10 unlock line names the two 3D stages, 3D RECORDS lists
  `STAGE 4 · STORM GALLERY` and `STAGE 5 · ZERO-G KEEP`, and
  `data/dependencies.json` lists `js/profile.js` for `index3d.html`.
- **Checks:** `node --check` on fps3d/game3d/profile/story, manifest 119
  files, `launcher.py check` passed, `tests/run_tests.py` 4 passed. In a
  real browser: fresh profile showed stages 4/5 locked (card click and
  `startParkour(3)` refused), story complete flipped cards to open and
  `PAR 50s` / `PAR 66s`, card clicks started `STAGE 4/5 · STORM GALLERY`
  and `STAGE 5/5 · ZERO-G KEEP`, hero front/side/back screenshots taken,
  no page errors.

## PROFILE, STORY MODE, XP SHOP & RAGDOLL REALISM UPDATE (2.2.0, 2026-12-30, 119 release files + backup/healthy_files.zip)

### New 2D-only modules (3 files, 116 -> 119 release files)
- **`js/profile.js` (v1.0.0): namespace `FAULTLINE.profile`.** Profile state
  (XP balance capped at 20,000, lifetime earned XP for stats, story progress,
  run counters, unlocks, shop inventory, stats), XP award hooks
  (`noteKill +12`, `completeStorySession +275..+500`, `noteRegularLoop
  +300 + 30 x loop`, `noteSpeedrunClear` +800 hardcore / +200 other,
  `noteDeath` up to +200), unlock rules, run item lifecycle
  (`beginRunSession` consumes the 2 equipped items, `onRunStart`, `endRunSession`),
  `bonus()` merge cache, shop helpers (`buyItem`, `toggleEquipItem`: own 6,
  equip 2), `refreshMenu`, `lockMessage`, `reset`.
- **`js/shop.js` (v1.0.0): namespace `FAULTLINE.shop`.** 20 powerups priced
  750-2,500 XP (total 23,800): second_wind 900, overcharge 1400,
  deep_pockets 800, ammo_belt 750, sprint_servo 1000, jump_cell 850,
  third_jump 1500, dash_core 950, glass_cannon 750, iron_skin 1100,
  nano_regen 1400, golden_touch 800, leech_rounds 1300, headhunter 1150,
  quick_hands 900, bulwark 1600, titan_blood 1800, twin_slayer 2500,
  lucky_star 1200, afterimage 1150. `fxOf(ids)` merges multipliers/flags.
  `#shopScreen`: 20 cards with SVG glyphs, BUY/EQUIP buttons, animated 2D
  canvas preview of the selected item, owned chips and equipped list.
- **`js/story.js` (v1.0.0): namespace `FAULTLINE.story`.** 10 sessions
  (THE FALL, THE SCARF, THE GRAV GLOVE, THE FIRST GUN, STAGGER, THE DROP,
  THE PUSH, THE TWIN, THE BEACON, THE NINTH WAVE), each with lore text,
  a 4-tip mini lesson, an item story and a procedural animated 2D scene on
  `#storyCanvas` (640x360). Clear/unlock overlay `#storyClear` with an
  animated confetti/rays canvas; unlock text blocks; reuses
  `NS.shell.launchGame({ storySession })` so every session is a real run
  that ends when the Evil Twin dies.

### Unlock chain (credits + diagnostics always open)
- Always open: RUN THE CITY, STORY MODE, CREDITS, DIAGNOSTICS, SETTINGS,
  RECORDS, ANIMATION LAB, PC REQUIREMENTS.
- Story 10/10 -> EXPERIMENTS + EXTRAS.
- Story 10/10 + regular run clears loop 6 -> SPEEDRUN.
- Hardcore speedrun 2/2 sessions -> SHOP + everything else (`unlocks.all`).
- Locked buttons get `.locked` (dim, dashed, lock mark) and clicking them
  announces the exact requirement. Guarded in `shell.js` `bindMenuButtons`.
- `speedrun.js` `finish()` calls `profile.noteSpeedrunClear(cat.hardcore)`
  for every valid non-practice clear.

### Gameplay wiring (`js/game.js`, `js/combat.js`)
- `startRun(opts)` calls `profile.onRunStart(opts.items || null)` first, so
  every start (new run, retry, restart, next loop, speedrun) builds its
  bonus from scratch; only `shell.launchGame` hands over the equipped items.
- Active powerups: `maxHpMult` (+ TITAN BLOOD / GLASS CANNON), `armorStart`,
  `extraJumps` (THIRD JUMP), `jumpMult`, `speedMult`, `dashCdMult`,
  `reloadMult`, `magMult` / `reserveMult` (magCap/resCap helpers), `luck`
  (high-ammo roll chance), `secondWind` (once per run revive at 40% HP),
  `dmgTakenMult`, `healPerSec` (after 4 s without damage), `leechKills`,
  `scoreMult`, `weakRefund` (HEADHUNTER: +2 rounds, double weak-spot score),
  `dmgMult` and `twinMult` (bosses) inside `combat.damageEnemy` /
  `damageRagdoll`. `NS.game.bonus()`, `magCap`, `resCap` exposed for tests.
- Story runs: `state.storySession`; clear -> `story.onSessionClear`,
  death -> normal death screen, RETRY keeps the same session, MENU exits.

### Ragdoll fix + realistic death physics (`js/combat.js`)
- **Root cause of the white frozen ragdolls:** `updateEnemies` did
  `if (e.dead) continue;` at the top of the loop, so dead bodies never
  stepped their ragdoll and never decayed `e.hitFlash`; `drawStickman`
  draws the whole body white while `hitFlash > 0`, so the body froze white.
- Dead enemies now step `e.ragdoll` until settled (`corpse`), clear
  `hitFlash` on death, decay a short `ragdollFlash` (0.1-0.22 -> 0 in ~0.1 s)
  and fade corpses out after 22 s.
- `stepRagdoll`: real ground contact with restitution 0.28 (bounce only on
  hard contact) and tangential friction 0.7 instead of the old ad-hoc slide.
- `makeRagdollFromEnemy`: impulse falloff is local to the wound (radius 96)
  plus a perpendicular torque kick; headshots get a higher lift and spin
  (whip). `killEnemy`: stronger default launch, wound blood spray, and a
  local punch on an already-downed ragdoll. `damageRagdoll`: impulse and
  torque scale with damage and fall off from the hit point.

### Persistence
- `js/profile.js`: localStorage `fl3:profile`, IndexedDB `faultline-profile`
  store `profile` key `main`, launcher `GET/POST /api/profile`. Autosave:
  every 1000 ms while dirty, plus `pagehide`, `beforeunload` and
  `visibilitychange`. Newest `updatedAt` wins on boot.
- `launcher.py`: `import sqlite3`; `profile_read()` / `profile_write()` write
  `saves/profile.json` (human-readable, atomic replace) and `saves/profile.db`
  (SQLite tables `kv` + `snapshots`, last 200 autosaves kept). `EXPECTED_FILES`
  119; preflight requires the 3 new JS modules.

### 3D view + WebGL2 proof (`js/fps3d.js`, `js/game3d.js`)
- `fps3d.js` `drawScene`: fixed `VIEW_R = 1150` round play area, `cam.far =
  3200`, fog near 828 / far 1725, independent of the quality preset (the old
  code scaled the view and fog with `flags.view`, hiding far roofs on lower
  presets).
- `game3d.js` `flush()`: `gl.disable(gl.SCISSOR_TEST)` and a full
  `gl.viewport` every frame on the shared PlayCanvas WebGL2 context.
- `engineInfo()` now returns `webgl2Native`, `glVersion`, `glslVersion`,
  `sameContext`, `playcanvasGl`, `scissorOff`, `viewport` next to the old
  fields.

### Build + registries
- `tools/build_manifest.py`: loads the 3 new modules in the Node dump and
  dumps their versions (`version.json` modules = 18); expects 119 files.
- `data/dependencies.json`: index.html scripts + 3 module entries (18).
- `tests/test_manifest.py` (119 files, 18 js, 18 modules) and
  `tests/test_launcher.py` (119 files) updated.
- Verified in a real browser: story open/animate/start/clear 10/10, unlock
  chain (experiments+extras, speedrun, shop), shop buy/limit/equip flows,
  run consumption + retry wipe + unequipped kept, XP cap, ragdoll flight and
  colour, persistence reload (`loadedFrom: server`), `saves/profile.json`
  and `saves/profile.db` identical, 3D PlayCanvas 1.77.0 + native WebGL2 +
  sameContext + scissorOff at high and low presets.

## SKYWAY PARKOUR: 3D Parkour + Platformer Update (2.2.0, 2026-12-30, still 116 release files + backup/healthy_files.zip)

### The 3D FPS arena is replaced by a third-person parkour platformer
- **`js/fps3d.js` is new (version 3.0.0):** namespace `FAULTLINE.fps3d`,
  `startParkour(stage)` (alias `startFps`), `restartStage`,
  `continueAfterClear`, `update`, `render`, `state`, `parkour` helpers. The
  old arena (waves, enemies, guns, hotbar, BLACKOUT waves, crosshair
  hitscan) is gone. Internal mode id: `parkour` (telemetry `parkour_3d`).
- **3 stages:** ROOFTOP RUN (par 0:42, seed 101), CRANE YARD (par 0:52, seed
  202), NEON SPIRE (par 1:00, seed 303). Each stage builds its decks from
  the stage table every run.
- **3D moves:** run, jump, double jump (spin), air dash (one per airtime),
  slide under low bars (Ctrl / X), wall-run on lit walls, wall-jump (Space
  on a wall), ledge mantle, boost pads, moving decks, crumbling decks
  (0.55 s shake, 2.5 s gone, then return).
- **Course objects:** cyan checkpoints (+50, +8 flow, new respawn), gold
  shards (+100, +6 flow, 5 per stage), amber slide bars, lit walls, finish
  gate. A fall or R returns to the last checkpoint with +2 s penalty, -10
  points and +1 fall.
- **Flow and score:** FLOW meter 0-100 from speed, pickups, mantles,
  wall-runs and dashes. High flow raises sprint speed; 100 flow pays PEAK
  FLOW +150. Score = pickups + checkpoints + style + stage bonus.
- **Medals and records:** GOLD <= par, SILVER <= 1.35 x par, else BRONZE.
  `records3d.parkour` stores `times`, `medals`, `bestScore`, `bestTotal`.
  The clear overlay (`#parkourClear`) shows time, par, medal, shards, falls,
  bonus and score, with NEXT STAGE / RUN COURSE AGAIN and 3D MENU. The
  3D RECORDS screen shows a SKYWAY PARKOUR block.
- **Chase camera:** smoothed follow, run bob and sway, speed FOV kick,
  roll, and shake on jumps, landings, dashes, wall-runs, falls and boost
  launches. Floor clamp keeps the camera above decks.
- **Runner animation:** articulated procedural hero with idle, run, jump,
  fall, spin (double jump), dash, slide, wall-run tilt, mantle, landing
  squash and a trailing scarf; drop shadow, speed lines, particles and
  trail.
- **World:** procedural night skyline (towers with lit windows, cranes,
  traffic, moon, clouds, haze) with stage seeded variation; procedural
  materials only - no new asset files.
- **`js/game3d.js`:** parkour mode wiring (start, pause, restart, menu,
  records), HUD labels restored for Skyway Runner (HP, hotbar, hints), and
  a scissor-test fix after PlayCanvas viewport setup.
- **`index3d.html` / `styles.css` / `js/shell.js` / `js/engine.js`:** 3D
  menu card is SKYWAY PARKOUR, new `#parkourClear` overlay, 3D parkour
  record labels, mouse sensitivity text. Docs updated: README, this file,
  `docs/CONTROLS.md`, `docs/ARCHITECTURE.md`, `data/dependencies.json`,
  `index.html`, `pc-requirements.html`.
- The 116-file catalog is unchanged: no model, texture or audio file was
  added for SKYWAY PARKOUR.

## Random 3-Weapon Level Loadout (2.2.0, 2026-12-30, still 116 release files + backup/healthy_files.zip)

### Every level deals 3 random guns with random ammo
- **2D (`js/game.js`)**: every level start (new run and every next loop)
  deals **3 distinct random guns from the full 15-gun pool**. Each gun rolls
  its own ammo: **low** magazine 15-50% and reserve 0-35%, or **high**
  magazine 60-100% and reserve 50-100% (PISTOL keeps infinite reserve).
  Strong guns (RAILGUN, ARC LAUNCHER, DMR) and weak guns (PISTOL, SMG,
  FLAMER) share the pool, so a deal can be good or bad on gun quality and
  on ammo. **Q** now cycles only the guns you carry; V / right-click
  shotgun works only when you carry it. Enemy gun grabs (E) and WEAPON
  CACHE pickups add the gun to your carried list. Checkpoints save the
  carried list and ammo. The HUD gun name shows the slot (`RAILGUN 1/3`)
  and a `LOADOUT:` banner lists the three guns with their ammo at level
  start. Tip updated.
- **FPS Arena (`js/fps3d.js`)**: the arena start and **every new wave** deal
  **3 distinct random guns** from the unlocked pool (7 base guns, plus
  PULSE from session 2 and TESLA from session 3) and the five enemy guns
  (FLAMER, CRYO, TOXIN, ARC, RIVET), with the same low/high ammo rolls.
  Slots, hotbar, active gun, magazine and reserve are set from the deal;
  the wave banner names the loadout. Pickups and enemy drops still work
  inside the wave.
- **Skyway Runner** keeps its fixed rifle (endless mode with one gun, no
  levels).
- Docs updated: README (2D controls, 3D Arena, limitations), this file,
  and `docs/CONTROLS.md` (control table + FPS loadout).

## Final Polish: 2D Parity, Blackout + Flashlight, Healthy Backup, PlayCanvas (2.2.0, 2026-12-30, 116 release files + backup/healthy_files.zip)

### 2D parity with the 3D controls (`js/engine.js`, `js/game.js`, `js/combat.js`)
- **F = punch**: 18 damage, 0.9 s stagger, 320 px/s shove, kills weak targets
  (gun drop + kill registration fire through the same path as bullets).
  Shotgun default moved from F to **V**; right-click and RB still fire it.
  Old saved keymaps with SHOTGUN on F migrate automatically (shotgun to V,
  F frees up for PUNCH).
- **E is multi-purpose, same order as the FPS Arena**: takedown a staggered,
  downed or low-HP enemy in reach -> else grab the nearest enemy gun drop in
  reach (equips the gun with ammo) -> else start the assisted burst. The
  takedown kills through `killEnemy` and drops the enemy's gun.
- **Ctrl or X = crouch**: half walk speed, crouch blend 0..1, lower and
  smaller enemy-bullet hurtbox (`crouch` passed to combat), steadier spread
  (up to -35%), hero drawn in a lower stance. **Space jump already existed.**
- **T = flashlight**: toggles `player.flashlight`; shown by the mode meter.
- 2D keeps its 15-gun Q cycle (the 3-slot inventory is FPS-only).

### Dark modes and flashlight
- New Lab mode **BLACKOUT** (`modes.js`, 11 lab modes now): starts with the
  flashlight OFF. `game.js drawDarkness()` draws a dark sheet over the
  960x540 view and cuts out a soft flashlight cone along the aim direction
  plus a small halo; with the torch off only a faint 24 px glow at the feet
  remains, so the city is effectively invisible until T is pressed.
- **VOID DECK** rewritten to the same dark layer: torch on gives a wide cone
  (muzzle flashes stretch it), torch off leaves a small pool; the old solid
  black circle overlay is gone.
- **FPS Arena BLACKOUT waves**: every 3rd wave is dark. `#darkOverlay`
  (styles.css) shows a lit view cone with the torch on and a near-black
  screen with it off; the wave starts with the torch OFF and announces
  `BLACKOUT · PRESS T FOR FLASHLIGHT`. The overlay is hidden on death, wave
  change, menu and when switching to Runner.

### 3D engine: PlayCanvas + WebGL2 replaces Babylon.js (`js/game3d.js`, `credits.txt`)
- Babylon.js is removed from the 3D build (no Babylon script tag, loader or
  engine hook; the old credits block is replaced).
- The 3D build loads the full **PlayCanvas Engine 1.77.0** (MIT, jsDelivr
  `playcanvas@1.77.0/build/playcanvas.min.js`). `pc.Application` creates and
  owns the WebGL2 context on `#glCanvas` with `powerPreference:
  "high-performance"` (low-power in BROKE PC), depth, antialias and
  `failIfMajorPerformanceCaveat: false`. The game shaders compile and render
  on `renderer.pc.graphicsDevice.gl`, so PlayCanvas really drives the WebGL2
  context (VAO path, hardware GPU); PlayCanvas's own render loop is not
  started. `initGL()` waits for `KHR_parallel_shader_compile` completion so
  shader compile/link works on the shared PlayCanvas context.
- PlayCanvas 2.25.0 was tested first and lost its WebGL context within
  100 ms on this VM's ANGLE driver, so the full 1.77.0 build is pinned.
- Built-in raw WebGL2 is the automatic fallback when the CDN is blocked,
  offline or `file://`. The 3D menu shows `PLAYCANVAS 1.77.0 · WEBGL2` or
  `BUILT-IN WEBGL2`; `renderer.engineInfo()` reports backend, API, GL
  version, hardware acceleration + GPU string.

### Backup folder + real Quick Repair (`backup/healthy_files.zip`, `tools/build_manifest.py`, `launcher.py`)
- New `backup/healthy_files.zip` (reproducible zip, fixed timestamps) holds
  verified copies of all 114 checksummed release files plus its own
  `SHA256SUMS` manifest. `tools/build_manifest.py` regenerates it on every
  rebuild; `backup/` is a repair source and is not counted in the 116-file
  release catalog (`build_manifest.py`, `launcher.py check`,
  `tests/test_manifest.py` treat it like `backups/`).
- `quick_repair_files()` now verifies `backup/healthy_files.zip` first, then
  runtime `backups/faultline-*.zip` archives. Only files that are missing,
  fail the manifest checksum or fail JSON parsing are touched; each broken
  original is quarantined, the healthy copy is written, the checksum is
  re-verified, and the session is journaled for rollback. Healthy files are
  never overwritten. Error messages now name `backup/healthy_files.zip`.
- Verified end to end (function + HTTP `POST /api/quick-repair`): corrupt
  files restored byte-for-byte from the shipped archive, healthy files
  untouched, rollback journal written.

## Amplified Final Pass (2.2.0, 2026-12-30, still 116 files)

The last pre-publish pass. It hardens the whole release, deepens the
movement and combat feel, and keeps the original-improvement line intact:
version stays 2.2.0 "Final Master Edition" in every registry, no external
package or asset is added, and `python launcher.py check` still verifies
116 files (44 settings rows, 25 clips + 5 sheets, 10 modes, 10 tips,
10 weapons in the 2D registry, 2D + 3D entry script sets).

### Silent confirmation gate (both builds)
- New full-screen `#confirmGate` overlay in `index.html` and `index3d.html`,
  shown before anything boots. It contains the photosensitivity / flashing
  lights warning (seizures, blackouts, dizziness, step-away advice, consult
  a doctor for epilepsy or similar conditions), the silent-start notice,
  the action violence / blood notice and an explicit **I CONFIRM - START THE
  GAME** button.
- `engine.boot()` now awaits `confirmGate()` before `beginSession()`,
  `loadSettings()`, module checks, tips, `audio.preload()` or the shell/3D
  boot. Until the click there is no game loop, no menu, and
  `FAULTLINE.audio.info().context === "none"` (silent screen).
- The gate background is a slow animated canvas (horizon grid, fault line,
  pulsing core, scan line) with no flashing; it respects
  `prefers-reduced-motion` and fades out after the click.
- The click is the audio gesture: `audio.unlock()` resumes the context and
  starts the CC0 theme. `audio.preload()` no longer builds the graph early,
  so the first screen is truly silent.
- New gate, goal-panel and hotbar styles in `styles.css`.

### Animated intro rebuild (`shell.js`)
- Five text beats (alien XEN-7, the Syndicate, the rooftops, the twin),
  running 18.5 s with SPACE skip.
- New drawn animation: gradient storm sky, twinkling stars, moon with halo
  and craters, scheduled double lightning with forked bolts (suppressed by
  REDUCE MOTION), two parallax skyline layers with flickering windows and
  neon signs, elevated maglev train, rain streaks, a dropship with
  searchlight, the cyan alien hero sprinting across the foreground with a
  full arm/leg stride cycle, the red twin reveal with glitching offset and
  pulsing eyes, vignette and progress bar.

### Goal / lore panel (`index.html`)
- New **MISSION BRIEFING** block directly above RUN THE CITY: you are XEN-7,
  a hyper-advanced alien creature; Earth is overrun by mercs and a rogue
  twin; fight the bad guys and save the day. It explains how to beat the
  game: cross rooftops, survive every loop, beat the EVIL TWIN, stagger with
  headshots/punches/heavy hits then press E for a takedown, and notes that
  higher sessions and blood modes add pressure and unlocks.

### Session system (new map every load/run, escalating difficulty)
- `engine.session` (`{ number, seed, tier, difficulty, startedAt }`): one
  session per page load. `beginSession()` increments `fl3:sessionCount`,
  draws a fresh 32-bit seed (crypto when available, time + random fallback)
  and sets difficulty = 1 + min(1.8, (number - 1) * 0.06) (+6% per session,
  capped at +180%).
- 2D `startRun()` mixes the session seed with time and random entropy, so
  every run, loop, refresh or new session builds a different city; it
  passes `sessionMult` into spawns (spawn rate +45% of the bonus, HP x mult,
  enemy speed +50% of the bonus, shorter fire delays). World difficulty gets
  `(sessionMult - 1) * 1.2`. Loop scaling is unchanged.
- 3D Runner mixes the session seed with fresh entropy on every start, so a
  new page or a new run gives a new skyway.
- 3D FPS Arena scales wave size (up to +4 enemies at higher tiers), enemy
  HP, speed, fire rate and elite chance with the session number.
- Menu version line shows `SESSION n · BLOOD xx+`.

### AI mode: session-only, faster and smarter
- AI is no longer a launcher button and no longer persists. `aiControl` is
  forced false on load and stripped from every `persistSettings()` write, so
  a reload, new tab or restart always returns to human play. `ai.toggle()`
  no longer writes settings.
- Menu `#btnAiPlay` is now **AI MODE: OFF / ON (THIS SESSION)** with an active
  highlight; it toggles the session flag without starting a run. F4 does the
  same. Human play stays fully available with AI on, and the human can turn
  it off at any moment.
- Smarter autopilot: reaction budgets cut across all skills (HARD 0.035 s,
  NORMAL 0.12 s, EASY 0.32 s), lower jitter, stronger target leading;
  closest-approach bullet prediction (ETA + side of miss) with sidestep,
  jump and dash instead of a blind hop; threat-scored target priority
  (snipers, bosses, shields, nearly-dead, staggered, diving rushers, closing
  enemies); shot-clear checks; immediate push on staggered targets; weapon
  choice by range, ammo and enemy count; pickups, sliding, recovery phases
  and shield grabs kept.

### Blood realism modes 13+ / 16+ / 18+ (2D + 3D)
- New shared setting `bloodMode` (enum, default 16+, scope both; dumped to
  `data/settings-defaults.json`, 44 rows). `combat.bloodRealism()` returns
  the multipliers: 13+ = 0.45 drops, 0.72 splat size, 0.7 stain life, 0.5
  cap; 16+ = 1.0; 18+ = 1.9 drops, 1.35 splat size, 1.45 FX scale, 1.5 stain
  life, 1.6 cap, stronger decal alpha.
- 2D `spawnBlood`/`updateBlood` and render use the mode (drop count, size,
  FX sheet scale, decal size/life/cap/alpha).
- 3D FPS Arena gets a real blood particle system (gravity, floor bounce,
  fade, batched as solid cubes) triggered by every hit, scaled by mode:
  13+ 2 drops / 16+ 5 drops / 18+ 9 drops, with different speed, size and
  life.

### 2D + 3D takedowns and combat animation
- Takedown rule is now strictly **stagger only** (`stagger > 0.12`) in the
  FPS Arena and the 3D Runner; low health alone no longer opens it. 2D keeps
  the push-finisher rule.
- FPS `E` is multi-purpose with priority: takedown on a staggered enemy in
  reach > pick up the nearest weapon > drop the held weapon (when another
  slot remains) > dry click with a control hint.
- FPS takedown finisher: 0.56 s timer, lunge toward the victim, camera dip
  and roll, 9-degree FOV punch, both gloved hands driving forward in the
  viewmodel with a cyan shock ring, `takedownStart` + `takedownImpact` SFX,
  stronger ragdoll impulse, +8 HP reward and score popup.
- Runner takedown also requires stagger; rusher swipes now shove the hero
  back with physics (26 px push, vx 320, upward pop, brief air state).
- 2D punch/takedown poses and the enemy kneel/recover blend remain.

### FPS Arena: 3-slot inventory, movement, pickups, unlocks
- `state.slots` (max 3), `state.slot`, `state.weapon` mirrors the active
  slot; `syncAmmo()` keeps per-weapon magazines.
- Mouse wheel (up/down, wraps) and Q cycle slots; keys 1-3 pick a slot
  directly. Wheel listener now also works under pointer lock and prevents
  default. Hotbar HUD shows all 3 slots with the active one highlighted
  (`#hotbar`, rebuilt only when the slot signature changes).
- E pickup logic: free slot -> added; same weapon -> ammo top-up; full
  inventory -> trades the held weapon and drops it as a pickup. E drop
  removes the held weapon and leaves it as a pickup in front of the player.
  Pickups hover, bob, glow in their weapon accent colour and arm after a
  short delay so a dropped gun is not re-grabbed instantly.
- Wave pickups (2-3 per wave, capped at 6) and a 24% drop chance on kills.
- Jump/crouch: Space (or gamepad A) jumps with 2400 gravity, landing snaps
  to the deck; Ctrl (either) or X crouches (eye drops 16 units, walk speed
  -45%). Eye height is shared by hitscan, projectiles, melee, incoming
  bullets, camera and viewmodel.
- Session unlocks: **PULSE** (32-round fast rifle, 15/42 damage, 0.075 s
  cycle) from session 2; **TESLA** (14-round piercer up to 9 enemies,
  24/32 damage) from session 3. `unlockedOrder()` drives pickups and drops.
- FPS enemies get per-enemy gait var and animation seed; walk cycle phase
  advances with gait var; elite chance rises slightly with tier.

### No stretching, less repetitive walking
- `game3d.js` adds `reachLimit()`: before two-bone IK, each hand target is
  pulled back inside `L1 + L2 - 0.4`, so arms never stretch past bone length
  (aim, run, lunge and reload poses).
- `combat.js` gives every 2D enemy `animSeed` and `gaitVar`. Walk poses now
  use a personal stride bias, a second harmonic in each leg, separate knee
  bend bias per side, chest roll, step bounce and seeded breathing/sway, so
  two enemies side by side never march in lockstep. Gait still advances by
  real distance, so feet do not skate.

### WebGL, WebAudio and performance
- WebGL: `flush()` reuses one Float32Array MVP buffer (no per-frame
  16-float allocation); existing wet-sheen shader, fog, culling, LOD,
  vertex/line caps and context-loss handling are kept.
- WebAudio graph upgraded: compressor re-tuned (-12 dB, 6:1, 24 dB knee),
  new brick-wall limiter (-1.5 dB, 20:1, 1 ms attack), makeup gain 1.18,
  longer reverb impulse (1.9 s), high-passed reverb send from both SFX and
  music buses, and a 12 ms Haas-delayed / panned reverb return for width.
  `audio.info()` now reports context state and the active engine chain.
- 2D post-processing caches its colour-grade and overlay gradients per
  canvas; HUD already updates at 20 Hz.
- 2D menu backdrop renders at half rate (no visible change).
- 3D FPS HUD caches DOM nodes, updates at half rate and only rewrites text
  when it changes (score, weapon, wave/session, hotbar, hint); hint uses a
  class toggle.
- 3D game drops the per-frame `getElementById` calls in `updateHud`.

### UI, tools, animation lab, docs
- 3D menu gains an **ANIMATION LAB** link; `shell.boot()` opens the shared
  Animation Lab directly when `index.html?animlab=1` is loaded (after the
  confirmation gate).
- 3D FPS card and Runner card text describe the new controls and rules.
- 3D menu lists the lab; 2D settings describe blood realism and session-only
  AI mode.
- `README.md` documents the gate, intro, mission briefing, sessions, blood
  modes, AI mode, 3-slot inventory, jump/crouch, unlocks, performance work
  and updated limitations. `credits.txt` header updated; no new external
  credits were needed because no third-party asset, library or download was
  added.
- Rebuilt `data/manifest.json` and registries; `python3 launcher.py check`
  passes with 116 files, checksums, dataset parity and registry parity.

### Verified in this pass
- Headless Chromium (software WebGL) checks: gate blocks boot and audio
  (`context: none`), confirm starts intro/menu and the CC0 theme, session
  counter increments on reload (1 -> 2 -> 3...), AI mode turns on from the
  button, plays a real run (reaches ~1000 px, fights, slides, switches guns)
  and is off after reload with no stored `aiControl`; 2D blood drop counts
  30 / 60 / 114 for 13+ / 16+ / 18+ over six 10-drop bursts; 2D punch and
  session-scaled HP work; FPS 3-slot add/select, wheel wrap, trade, drop,
  jump/land (jumpY 0 -> 110 -> 0), crouch (eye 58 -> 42.1); FPS takedown
  refused on a 30%-HP non-staggered enemy, accepted once staggered (ragdoll,
  5 blood drops, takedown timer, no errors); Runner takedown accepted only
  when staggered; Animation Lab opens from `?animlab=1`; zero runtime
  errors. 2D run sampled 60 FPS / ~1.2 ms CPU in BROKE PC MODE on this VM.

## Final Master Edition (2.2.0, 2026-12-30, 116 files)

Final audit, repair, performance and release pass. File count grows from 115
to 116 with the root `pc-requirements.html`; all 15 modules, the launcher
and the registries report 2.2.0 "Final Master Edition"; `launcher.py check`
expects 116 files.

### Real graphics presets and BROKE PC MODE
- Five presets now change real workload in both builds: LOW (0.75 res, 0.5
  particles, no lights/grading/grain), MEDIUM (0.9 / 0.8 / one light /
  bloom, no grain), HIGH (1 / 1 / two lights / bloom + grain), ULTRA (1.15 /
  1.3 / three lights / bloom + grain), BROKE PC MODE (0.5 res, 0.25
  particles, no dynamic lights, no color grading/bloom/grain, no
  post-effects, reduced skyline/weather/stars, simplified 3D geometry and
  LOD).
- BROKE PC MODE keeps movement, shooting, AI decisions, collisions,
  picking, audio, menus and saves fully active. It reduces the 3D canvas to
  a 0.5x internal resolution (floor 240x160), caps 100k solid vertices and
  14k lines (vs 150k/40k), drops remote windows/arena rings/ragdoll bodies/
  viewmodel rails and storm flashes, and replaces distant enemies beyond
  130 units with a small four-box humanoid silhouette. 2D BROKE PC MODE
  draws one skyline layer, skips stars/clouds/haze/fog/foreground/blood
  decals/glows, caps rain at 28 drops, FX at 24 and kill drops at 28.
- FX objects are pooled and particle/decal/drop lists compact in place;
  off-screen sections, props, debris, drops and 3D towers/enemies/projectiles
  are culled. `setSetting("quality")` now uses the same preset path as the
  menus, so the 3D quality select applies every field and resizes the canvas.

### Automatic performance assistance and emergency fallback
- New automatic assistant (on by default, can be turned off in Settings):
  after 40+ samples it checks frame time every 500 ms and lowers effects
  (adaptive scale 1 -> 0.5), then internal resolution (1 -> 0.55), then the
  preset (HIGH -> MEDIUM -> LOW -> BROKE PC MODE, sticky, logged, 1.1 s
  cooldown). It recovers effects/resolution when frames are good, never
  changes difficulty, AI, collision or run state, and locks off when
  disabled or when BROKE PC MODE is selected. `perfReport()` and the F3/F5
  overlays show CPU, dynamic/effective resolution, adaptive level and auto
  preset history.
- Emergency graphics fallback: a render exception switches to BROKE PC MODE
  once without pausing or resetting the session, records an error and shows
  a message; a second render error opens the normal error dialog. A lost
  WebGL context selects BROKE PC MODE, shows the recovery dialog and tries
  to restore; on restore the GL program/buffers are rebuilt and rendering
  resumes (verified with `WEBGL_lose_context`).

### PC Requirements & Performance Warning page
- New standalone `pc-requirements.html` for FAULTLINE: REMADE: low-end PC
  warning, what both builds do per frame, evidence-based guidance (no
  invented minimum CPU/GPU), preset/BROKE PC/automatic/fallback notes,
  measured test environment limits, privacy notes and functional BACK TO
  MENU (`index.html`) plus OPEN 3D BUILD links.
- The main 2D menu now has `PC REQUIREMENTS & PERFORMANCE WARNING` directly
  below RUN THE CITY; the 3D menu has the same option directly below the
  mode cards. Both open the standalone page without starting a run.

### Bug and visual repairs found in this pass
- FPS mouse-look read absolute clientX/clientY, which pointer lock freezes.
  The input layer now accumulates `movementX/movementY` under pointer lock
  and resets deltas each frame; the camera now turns with physical mouse
  movement in real play.
- LOW/BROKE PC MODE replaced every FPS enemy beyond 96 units with one
  18x76x18 box; enemies attack from 94, so new waves appeared as giant flat
  slabs. The reduced form is now a four-box humanoid silhouette only beyond
  130 units.
- Rapid setting changes stacked unlimited announcement toasts across the
  settings panel. The toast host now keeps at most three visible toasts
  with a viewport-capped width (measured 3 during rapid changes, 0 after the
  2.7 s timeout).
- Fixed the 2D muzzle-flash light no-op (`adaptiveScale ? 1 : 1`), the FPS
  tracer fade tied to a fixed 0.016 s instead of clamped frame delta, the
  stale 2D skyline after a quality change, and outdated audio setting text
  that still claimed there were no audio files.
- EXTRAS: the six joke utilities are now visibly labelled `JOKE · ...` and
  described as harmless jokes that change nothing; ORIGINAL FAULTLINE
  ARCHIVE is labelled `REAL · ARCHIVE`. No joke touches files, saves or
  settings.

### Verification summary
- 2D headless Chromium playtest: all five presets change settings and canvas
  size (480/720/864/960/1104 px wide), BROKE PC MODE run (60 FPS,
  movement, kills), in-run switch to HIGH, render-error fallback, automatic
  ladder to BROKE PC MODE, locked-mode no-change test, 45 s AI playtest
  (progress 0 -> 4680, 89 decisions, 0 stuck, heap 9.5 MB), 40/40 archive
  images, no bad HTTP/request failures.
- 3D headless Chromium playtest (software WebGL): 28 settings rows, all five
  presets and canvas sizes, runner BROKE PC controls (D/A/jump/fire), FPS
  pointer-lock mouse-look, WASD relative to yaw, boundary clamp, headshots,
  wave 1 -> 2 (7 enemies), reload 5 -> 30, 18 s BROKE PC stability (heap
  22 MB, 23-41 FPS), context-loss/restore recovery, automatic ladder
  HIGH -> BROKE PC and extended assisted play. All measured numbers and limits
  are in `TEST_REPORT.md` section 13.
- Full Python suite, direct Playwright browser suite, launcher check,
  manifest tests and Faultline II regression (own PC page, full objective
  flow, zero errors) passed after the edits.

## Release Edition (2.1.0, 2026-12-30, 115 files)

Combines the supplied original `FAULTLINE-main.zip` (FAULTLINE Beta 1) with
the remade game, removes the last intentional crash feature and adds real
credited CC0 audio. File count grows from 66 to 115 (+3 audio files, +46
original starter-art bundle files). All 15 modules and the launcher report
version 2.1.0; `launcher.py check` expects 115 files.

### Removed and replaced
- IMA CRASH MODE is removed completely: the EXTRAS card, the crash modal
  branch, `crashThisTab()` and `audio.crashSilence()` no longer exist.
  The game has no intentional crash, fake fatal screen or
  `__faultlineTabCrashed` flag. The normal error-recovery overlay for real
  runtime faults is unchanged.
- The seventh EXTRAS card is now ORIGINAL FAULTLINE ARCHIVE: a read-only
  in-game gallery of the 40 original Beta 1 SVG starter assets and the six
  design-note files, with the original run-brief tips and audio credits.

### Combined from FAULTLINE-main.zip
- `assets/original-bundle/`: the complete `starter-art-bundle/` from the
  ZIP (40 SVG starter assets + README, Asset Map, Editing Tips, Style
  Guide, Fork Notes, Remix Ideas), preserved unmodified and credited to
  turtleboyagain120 under Apache-2.0.
- `assets/audio/theme_video_game_seamless_x1shi.ogg`: the ZIP's
  `685206__x1shi__video-game-music-seamless.wav` (113.76 s, 29 MB),
  converted to Ogg Vorbis quality 4 (1.8 MB). It is the primary background
  theme for menu, combat, boss and lab. The procedural sequencer stays as
  an automatic fallback if the file is missing or blocked.
- `assets/audio/menu_accept_victorium183.wav`: the ZIP's menu accept WAV,
  unmodified, now plays as the real UI accept click on every button.
- Both Freesound sounds were license-checked on their sound pages
  (CC0 1.0 public domain):
  - Video Game Music Seamless.wav by x1shi - sound 685206
  - menuAccept.wav by victorium183 - sound 476818

### Extra real CC0 audio for FAULTLINE II (sibling folder)
- Five Freesound CC0 HQ preview MP3 samples added under
  `faultline-2/assets/audio/`: Layered Gunshot 8.wav by Xenonn (128302),
  reload-gun.wav by DeltaCode (686661), concrete footstep 3 by
  Yoyodaman234 (166507), Small_Flashlight_Click_on_Fast.wav by
  Rudmer_Rotteveel (502506), Action music loop with dark ambient drones by
  burning-mir (155139), plus the victorium183 menu accept WAV.
- Faultline II layers these with its synthesized audio, plays the dark
  loop quietly as Sublevel 9 background music (ducks on pause/death/mute),
  and has a new CREDITS button and overlay on the title screen.
- Faultline II footer and credits no longer claim "no third-party assets".

### Credits and docs
- `credits.txt`, `assets/audio/README.txt`, `faultline-2/assets/audio/README.txt`,
  the in-game CREDITS screen and the Faultline II credits overlay list every
  source, author, license, URL and change.
- `tools/build_manifest.py` records an `audio` credit block in the
  manifest, classifies the new asset folders, and refreshes all registries
  to 2.1.0 / "Release Edition".
- Faultline II version is 2.1.0. README, architecture notes and tests
  updated to 115 files (15 js, 9 data, 6 textures, 3 audio, 46 original
  bundle, 3 docs, 3 tools, 6 tests, 9 root, 15 animation frames).

## Speedrun Mode (2.0.1, 2026-12-30, 66 files)

File count grows from 65 to 66 with `js/speedrun.js` (15 primary modules).
No existing gameplay, mode, diagnostic or experimental feature was removed.

### Speedrun mode
- Dedicated `SPEEDRUN` button in the main menu opens a category/practice
  panel: Any% (recommended), 100% (all required pickups before the boss
  trigger), Glitchless (tracked integrity checks: non-finite state,
  impossible speed, out-of-bounds), No Major Skips (all checkpoints before
  the boss trigger), Hardcore (enemy difficulty 1.6, boss HP x1.6, 70 HP,
  armor disabled). Difficulties: Normal, Hard, Hardcore (world difficulty
  0 / 0.8 / 1.6, boss x1 / x1.2 / x1.6, HP 100 / 85 / 70).
- Fixed deterministic runs: seed `6271358` (0x5fa17e), world pre-generated
  to the boss arena, weather pinned to CLEAR, autopilot disabled during a
  run and restored afterwards. Combat randomness stays, but no random
  weather, layout change, loading screen or unavoidable delay is possible.
- Timer: `performance.now()` wall clock, millisecond precision, 2.4 s
  wall-time READY countdown (simulation frozen), starts at GO, freezes on
  pause, stops when the Evil Twin dies (loop 1 goal). HUD layout:
  `FAULTLINE SPEEDRUN`, clock, status, current split, PB, difficulty,
  time difference; configurable position (top-left, top-right,
  bottom-left, bottom-right). Restart-run button on the HUD and pause.
- Splits: Area 2, Checkpoint 1, optional All Collectibles (100%), The
  Gate, Evil Twin, Boss Down. Previous split comparison shows gained or
  lost time against the PB. Result screen shows validity, invalid reason,
  PB, split deltas, run statistics, Speedrun Diagnostics and buttons for
  restart, category menu and history.
- Storage: `fl3:speedrunPrefs`, `fl3:speedrunPBs` (key `category|difficulty`)
  and `fl3:speedrunHistory` (last 50 runs; invalid and practice runs are
  recorded but never become a PB and have no saved split comparison).
  Leaderboards are local only; no online backend is claimed.
- Practice: four selectable section starts (Start, Area 2, Checkpoint 1,
  Gate/Boss approach, plus checkpoint restart from the pause menu).
  Practice runs are tagged and never write PBs or run history.
- Route overview lists every objective, split, pickup requirement and
  category rule.
- Speedrun Diagnostics: per-tick exclusive buckets for stationary
  (`|vx| < 25`), navigating, fighting (boss phase or enemy within 650)
  and waiting (phase gate), plus loading time, failed interactions
  (failed reload/push/grab inputs until the next productive event, capped
  at 3 s), kills, failures and checkpoints.
- Stability fixes: 100% now requires all pickup kinds before the boss
  trigger (ammo, shield, weapon, heart, coin, powerCube, secret), and
  result cards show `checkpointsHit/checkpointsTotal` from the fixed
  checkpoint list instead of a stale count.
- `launcher.py`, `tools/build_manifest.py`, `data/dependencies.json`,
  `tests/test_manifest.py` and `tests/test_launcher.py` now expect 66
  files / 15 js modules.

### Faultline II (separate sibling folder)
- `faultline-2/` is a standalone raw-WebGL first-person game, FAULTLINE II
  — BLACKOUT PROTOCOL: photorealistic-style dark Sublevel 9, working F
  flashlight spotlight, muzzle-flash point light, WASD + mouse-look,
  procedural 3D rifle with recoil/reload, procedural WebAudio with reverb,
  bodycam HUD, breaker/door/core/extraction objectives, enemy AI, death,
  win, pause, restart and render-scale options.
- `faultline-2/pc-requirements.html` is the standalone PC Requirements &
  Performance Warning page, linked directly below START RUN in the
  Faultline II menu, with a working Back to Menu button.


## Remastered Expansion (2.0.0, 2026-12-30, 65 files)

Same version number (2.0.0) and identity; adds the quality, diagnostics,
autopilot and experimental-content expansion without removing any v2
system. File count grows from 60 to 65: `js/ai.js`, `js/ops.js`,
`assets/textures/tex_asphalt_02.jpg`, `assets/textures/tex_metal_plate.jpg`,
`assets/textures/README.txt`.

### Diagnostics and repair
- `js/ops.js`: automatic in-tab scanner (boot + configurable interval
  0/15/30/60/300 s, hidden-tab skip, no overlap) verifying 63 checksummed
  release files via SHA-256, JSON registries, entry script references,
  module versions, localStorage saves and image references.
- Red circular badge beside DIAGNOSTICS (menu and pause) and on the 3D
  page: real count of unresolved scan findings + unresolved runtime
  errors; hidden at 0; updates automatically.
- Diagnostics tabs: SCAN (Full Scan + findings), QUICK REPAIR, HISTORY,
  VERSION (local manifest/registry compatibility only; no fake updates)
  plus the existing HEALTH, ERRORS, PERFORMANCE, RESOURCES, LOG, SAVE DATA.
- Quick Repair: localStorage snapshot/backup before changes, settings
  restore from `fl3:settingsBackup` or defaults, damaged-key reset, image
  reload; file issues go to the launcher API (`POST /api/quick-repair`)
  which restores only failing catalogued files from a verified backup zip,
  quarantines replaced copies, verifies checksums, rescans and reports
  repaired / not repairable / unresolved. Rollback (`POST
  /api/repair-rollback`) and browser snapshot rollback included.
- `launcher.py backup` now archives every checksummed release file too;
  new `watch` command (foreground, optional, documented as not a service)
  and `/api/health`. `check` now expects 65 files.

### Visual quality (2D + 3D)
- Poly Haven CC0 textures integrated: `asphalt_02` overlays building
  facades, `metal_plate` overlays roof/deck slabs; wet-roof shimmer in rain.
- Post-processing pass: teal/amber grade, vignette, additive dynamic
  lights (muzzle, explosions, pickups, lightning, hero core), bloom,
  scanline band, film grain; skipped or reduced on Low.
- Dynamic environment events (clear, rain, fog, high wind, ion storm)
  with HUD event line, rain/wind particles, fog veil and lightning.
- 3D shader: rain-slick specular sheen; ion-storm lightning brightens
  fog/sun, draws a jagged bolt and plays thunder; gated off on Low.
- UI: hover scale/smooth transitions, focus rings, click feedback, badge
  and overlay styling, responsive panels, readable-text / high-contrast /
  color-filter classes.

### AI CONTROLS THE GAME
- `js/ai.js` autopilot reads live state and writes only the engine's AI
  input overlay; F4, menu AI PLAYS button and the Gameplay settings toggle
  switch it; visible `AI ACTIVE` badge. Objectives: ADVANCE, FIGHT, RETREAT,
  EVADE, COLLECT, RECOVER. Line-of-sight gun choice, reload, jumps,
  double jumps, dashes, slide tunnels, push/grab/assist, stuck recovery,
  death auto-retry, loop auto-continue; easy/normal/hard skill.

### 20 features + extras
- Dynamic events, enemy awareness (sight/hearing, last-known search),
  adaptive enemy intelligence, animation blending/extras, destructible
  barrels/crates/vents, dynamic lighting, positional audio + ambience,
  performance monitor (F3), Low/Medium/High/Ultra presets, 7-tab advanced
  settings, control remap + reset, improved saves/backups, session stats,
  replay review, interactive menu, collision diagnostics overlay,
  accessibility, version check, developer overlay (F5).
- System experiments menu: `expHyperWeather`, `expAdaptiveAI`,
  `expDestruction` toggles (default off, warnings, restore defaults).
- EXTRAS: six harmless troll utilities + IMA CRASH MODE (current tab only;
  ABORT option, no storage writes, clean reload).
- Credits: quote under the Credits menu button removed; credits panel
  expanded with project roles, Poly Haven CC0 assets and license notices.

## V2 Integration Edition (2.0.0, 2026-12-29, still 60 files)

Merges the original FAULTLINE's gameplay foundation with Remade's
presentation without adding a single file. All Remade visuals, the
animation system, modes, registries, launcher and 60-file budget stay.

### New guns (2D + 3D FPS Arena)
- **BURST RIFLE** (`burst`): 3-round queued burst, 24/96.
- **DMR** (`dmr`): 10/40, hard weak-spot multiplier (2.1x).
- **FLAK CANNON** (`flak`): 7 pellets, 6/24, close-range shredder.
- **SEEKER** (`seeker`): 8/32 homing rounds that bend toward targets.
- **ARC LAUNCHER** (`launcher`): 4/16 explosive rounds with splash damage
  and ragdoll shove.
- **RAILGUN** (`rail`): 5/25, pierces up to 4 enemies per shot (0.85x per
  pass-through).
- 2D: Q cycles 10 guns (including pistol); HUD shows the gun name; each
  gun has its own drawn shape, ammo pool and stats in `data/balance.json`.
- 3D FPS Arena: base RIFLE + all six new guns; keys 1-7, Q or mouse wheel
  switch; per-gun ammo; burst, pellet, piercing, homing projectile and
  rocket-splash implementations; per-gun HUD label.

### New mechanics (2D campaign + modes)
- **Air-turn momentum redirect**: pushing against your momentum in the air
  flips velocity, adds a lift floor and style points (0.24 s cooldown).
- **Ledge mantle**: falling against a roof side while pushing toward it
  snaps the runner onto the roof, restores both jumps and pays style.
- **Armor shards**: hold up to 3; each absorbs one full hit. Cyan hex drops
  from kills (30%) and seeded roof pickups; HUD shield bar shows ARMOR n/3.
- **Emergency melee**: firing an empty gun with zero reserve strikes
  enemies in front, staggers/finishes and pushes ragdolls.
- **Tactic AI**: enemies lead shots toward player velocity (role-weighted)
  and sidestep incoming fire with a short juke window + hop. Toggle in
  Settings -> GAMEPLAY (on by default).
- **Original fidelity extras**: kill drops (weapon cache 20%, armor shard
  30%), seeded `shield` and `weapon` pickups, weak-spot callbacks
  (`registerWeakspot`: off cooldown, headshots refund 2 rounds into the
  magazine and pay bonus score), style kinds `airTurn/melee/mantle/weakspot`.

### Engine, settings, versions
- Frame limit options now **30 / 60 / 80 / 120 / 144 / off**; limiter is a
  fixed-slot scheduler so 60 on 144 Hz does not alias to ~48 FPS.
- Version bumped to **2.0.0 / V2 Integration Edition** across modules,
  launcher, build tool and menus; registries regenerated.
- FPS reload bug fixed (partial reserve no longer overfills or goes
  negative).

## Visual + animation overhaul (2026-12-29, was 3.0.0 / 60 files)

A pass over both builds: characters, animation, camera and world. Gameplay,
content and the authored CSV dataset are unchanged.

### 2D
- **Characters**: `drawStickman` redraws every role on the shared rig with a
  contact shadow, outlined limbs, visor eyes, role headgear (helmet, cap,
  hood, sniper scope, elite crest, twin horns), scarves, packs, rusher
  claws, pauldrons, boots, a held weapon per role, shield bubble and a
  reload tell. Drones get a rotor chassis. A lineup check shows seven
  distinct silhouettes.
- **Animation**: the hero is a procedural state machine - distance-driven
  run cycle, idle breathe, landing crouch, rise/fall jump poses, slide,
  dash, IK-free aim arm tracking the crosshair, recoil/reload/push
  overlays and foot-plant bob. Enemies run an idle/alert/search/attack
  machine with gait phase driven by distance moved; aim arm via
  `aimArmAngles`; facing mirrored through `rigPoints(..., facing)`.
  Ragdolls are built from the drawn pose at the moment of knockdown.
- **World + camera**: night sky with stars, moon + halo, drifting clouds
  and a 4-layer parallax skyline; buildings get facade seams, pipes, AC
  units, lit/unlit windows and neon trim; roof decks got cornice, joints,
  hazard-striped tunnel lips, pickups with auras, checkpoint beacons.
  Camera follows at ~34% from the left with a vertical dead zone and
  movement lookahead. Launch slab extended to x=760 for opening runway.

### 3D
- **Renderer**: lit solid pipeline (position + colour + normal + emission,
  hemisphere ambient, key light, rim, fog) alongside the additive line
  batch; sky dome, star field and moon/halo discs.
- **Cast**: articulated box-built characters (`computeRig` + shared
  `drawCharacter`) with the same role identities as 2D (hero, rusher,
  suppressor, guard, sniper, elite, twin) plus drones and weapons; the
  same builder draws live enemies, ragdolls, FPS targets and the menu
  diorama.
- **Skyway Runner**: rebuilt city decks with facade windows, roof trim,
  neon caps, props, checkpoints, hearts, backdrop towers; closer side
  camera (chase camera kept); distance-driven hero and enemy gaits;
  refined 3D ragdolls settle on rooftops; sniper and suppressor roles
  added to the 3D spawn table.
- **FPS Arena**: octagonal deck with guide rings, spokes, pillars, rail,
  centre hub and a ring of lit towers; rifle + glove viewmodel with bob,
  recoil and muzzle flash; tracer, crosshair, wave HUD; kills spawn
  settling ragdolls; start position/yaw fixed to face into the arena.

### Fixed
- 3D ragdoll stick lengths were NaN (vec3 helpers on point objects).
- 3D runner paused on a missing `updateRagdolls`, menu backdrop crashed on
  unlit window slots, FPS crosshair called an undefined `line`.
- FPS arena started facing out of the deck with enemies spawning on top of
  the player.
- 2D `firePlayerWeapon` ignored the supplied muzzle origin.
- Finishing a downed (ragdoll) enemy gave no kill count or score; the
  bullet-to-ragdoll path now passes the same kill callback as standing hits.
- Assisted aim now prefers the nearest enemy with a clear line of fire, so
  it no longer locks onto targets behind a higher roof.

## 3.0.0 - "Sixty-File Edition" (2026-12-30)

The third major release: the full game, its toolkit and its verification
suite locked into an exactly-60-file release budget with `python
launcher.py` as the primary entry.

### Changed - the launcher is the front door
- **`python launcher.py` now IS the game.** Preflight checks, a free port,
  the local server, a genuine readiness wait, and the browser opens on
  the game automatically. Ctrl+C shuts it down safely. Double-clicking
  `index.html` still works (embedded datasets), but the launcher is the
  supported path and adds full verification.
- The release is exactly 60 files; `launcher.py check` enforces the count
  and sha256-verifies every file against `data/manifest.json`.

### Added - experiments doubled to ten (isolated)
- New: **Glass Sky** (rooftops shatter behind you), **Storm Run**
  (telegraphed lightning columns, rain, wind), **Void Deck** (darkness +
  light radius + muzzle flashes), **Twin Gauntlet** (three twins, three
  mirrors), **Overdrive** (never-expiring overdrive + heat).
- Every experiment now has its own visuals (tints, overlays, meters),
  per-mode launch settings (gravity %, duration, strike rate, light
  radius), and lab records stay under `fl3:lab.<mode>`.
- Experiments are sandboxed: a crashing tick is captured and returns you
  to the lab; the campaign save is never touched (test-verified).
- The lab selector lives in the main menu (EXPERIMENTS) with a
  first-entry disclaimer + per-launch risk line - not in the pause menu.

### Added - presentation
- Intro cinematic (skyline, story beats, the twin appears; Space skips;
  first run only), animated menu backdrop, loop-clear intermission.
- Cover art, title logo and app icon generated deterministically by
  `tools/gen_assets.py`; the missing pickups sheet completes the 30-resource
  animation dataset (25 clips + 5 sheets).
- HUD mode line + lab meters (Bullet Time "READY/IN THE SLOW", Rushdown
  countdown, Storm strike timer, Overdrive heat, GlassSky warning).

### Fixed - real defects found by the new verification suite
- 2.0.1's Lab rig drew the torso downward (inverted figure) and mirrored
  the legs: rig semantics are now defined from the data (torso rest=up,
  limbs rest=down) and shared by the Lab, gameplay and ragdolls.
- Fresh-profile settings could leave `keymap` undefined (every input poll
  crashed); touch buttons were read from the wrong path; the hero's first
  pose referenced an out-of-scope dt; combat used an undefined VIEW_W;
  the death flow early-returned before the ragdoll branch so the death
  screen never appeared; the intro never ticked (screen-state name
  mismatch); the 3D line batch uploaded half its bytes (garbage geometry,
  multi-second stalls) - now a clean 60 fps under software GL; 3D settings
  close now restores the pause menu.
- Full registry: `data/errors.json` (every entry reproduced, fixed,
  re-tested).

### Added - verification and data discipline
- Headless-browser test drives both builds end to end (menu, run, aim,
  kill, score, pause, death, records, lab, all ten cards, disclaimer
  flow, 3D runner at 60 fps, FPS arena waves + hitscan kills, WebGL
  context, parity of the in-browser analyzer vs `launcher.py analyze`).
- `tools/build_manifest.py` dumps every data registry from the running
  code, so `data/*.json` cannot drift; `launcher.py check` re-derives and
  compares, verifies embedded CSVs byte-for-byte and the script tags of
  each entry HTML against `data/dependencies.json`.
- `tests/` (Python): launcher/backup/restore/repair, manifest integrity,
  animator math, browser smoke; history persisted to
  `tests/history.json`; results in `TEST_REPORT.md`.

### Compatibility
- Python 3.9+ (stdlib only) for the launcher; the game itself needs only
  a browser. Offline after extraction.

## 2.0.1 - "Double-Click Release" (2026-12-29)

Local file mode as a first-class way to play (embedded dataset), HUD and
menu polish, 3D ground-offset and stagger fixes, launcher consuming
`data/repairs.json` and understanding the Diagnostics export shape.

## 2.0.0 - "The Remake" (2026-12-29)

The complete rebuild: five missing modules restored, the DOM contract
rebuilt, procedural audio replacing the missing WAVs, live knockdown
ragdolls, the shell/settings/diagnostics/animation-lab/experimental-lab
stack, recovery, the 3D build, the dataset (25 clips + 5 sheets), and the
launcher toolkit.
