## Profile update (2D build): STORY MODE, XP SHOP, unlock chain

- **STORY MODE** (menu button, shows `STORY MODE · n/10`): click a session, read the lesson and the lore, press **START SESSION** (or **REPLAY SESSION n**). A session is a normal run: defeat the **EVIL TWIN** to clear it. The clear overlay shows score, session XP and (on session 10) the new unlocks; **CONTINUE / NEXT SESSION / BACK TO STORY** goes on, **MENU** returns to the main menu. `Esc` also leaves the story screen.
- **Unlock chain:** CREDITS, DIAGNOSTICS and the rest of the main menu are open from the start. Beat story 10/10 to unlock **EXPERIMENTS** and **EXTRAS**. Clear loop 6 in a regular (non-story) run after that to unlock **SPEEDRUN**. Clear both **HARDCORE** speedrun sessions (2/2) to unlock the **SHOP** and everything else. Locked buttons are dimmed with a lock mark; click one to see what it needs.
- **XP SHOP** (menu button, shows `SHOP · n/6`): click a card to select it, **BUY n XP** to buy (if you have enough XP and own fewer than 6 items), **EQUIP** / **UNEQUIP** to pick the 2 items used in your next run. Prices are 750-2,500 XP. XP balance is capped at 20,000.
- **One-run powerups:** when a run starts, the 2 equipped items are used up and their effects are active for that run only. Any restart, retry, next loop, death or return to the menu wipes the effects. Owned items that were not equipped stay in the shop inventory.
- **Enemy power-up belt (2D + 3D):** every enemy has its own health, speed, gun and power-up, and drops both on death. The gun can be picked up and equipped; the power-up goes into a **2-slot belt** (the same 20 shop power-ups). At most **2** power-ups can be held. Key **1** / **2** switches the active power-up; only the active one's effect applies (it merges with the equipped shop items). Hold **V** (about 0.55 s) to drop the selected power-up back on the floor in front of you. A new power-up is refused while the belt is full or already holds it - it stays on the floor. The belt is per-run: a new run starts with 2 empty slots.
- **Pause menu / `Esc`:** `Esc` closes the STORY MODE or XP SHOP screen back to the main menu.
- **Pause music (2D + 3D):** while a pause menu is open the music is ducked to 28 %, slowed to 84 % (the pitch drops a little too) and sent through a long reverb tail. RESUME, CONTINUE, or QUIT / BACK TO MENU plays the music normal again (per-track speed 1.0, no pause reverb).
- **Saving:** progress saves about once per second while it changed, and when the page or tab is hidden. Files: `localStorage` `fl3:profile`, IndexedDB `faultline-profile`, and with `python launcher.py` also `saves/profile.json` + `saves/profile.db`.
- **RESET ALL PROGRESS (2D menu: last button in the list; 3D menu: red button in the button grid):** opens a warning dialog. It erases ALL progress - XP, STORY MODE, unlocks (EXPERIMENTS, EXTRAS, SPEEDRUN, SHOP), SHOP items, medals, records and saved checkpoints in both builds - and restarts from zero. Press `YES - RESET EVERYTHING`, then `CLICK AGAIN - ERASE EVERYTHING NOW` (or `CANCEL`). A **recovery save** is made automatically first (`localStorage` `fl3:recovery` + `saves/recovery.json` via `/api/recovery`). It cannot be undone unless a recovery save is available: while one exists, `RESTORE RECOVERY SAVE` puts everything back. Settings and keybinds are kept.

## 1.0.0 control updates (2D parity, flashlight, random loadout)

- **Both builds:** at the start of every level you are dealt **3 random guns with random ammo**. Each gun gets its own roll: a low or high magazine and reserve. Strong and weak guns share the pool, so you can get a good or a bad deal. Roll the **mouse wheel up** for the next gun you carry, and **down** for the gun before it.

- **2D:** `F` = punch (staggers; then `E` = takedown). Shotgun = right-click / RB (`V` is now HOLD TO DROP the selected power-up). `1` / `2` = switch the active power-up; hold `V` = drop it. `Ctrl` or `X` = crouch (slower walk, lower hurtbox, steadier aim). `T` = flashlight (required in BLACKOUT; helps in VOID DECK). `E` = takedown a staggered enemy, else grab a gun drop or power-up drop in reach, else assisted burst.
- **3D:** the 3D FPS arena of 1.0.0 is replaced by **SKYWAY PARKOUR** (third-person parkour platformer); **Skyway Runner** keeps punch (`F` / right-click) and takedown (`E` on a staggered enemy). See the 3D section below.
- **Lab:** new **BLACKOUT** mode beside **VOID DECK**; both use the flashlight.

# Controls

## 2D build (index.html)

**Keyboard + mouse (default)**

| Action | Binding |
|---|---|
| Run | A / D (or arrows) |
| Jump / double jump | Space |
| Wall jump | jump while sliding down a wall face |
| Slide | S |
| Dash | Left Shift |
| Aim | mouse |
| Fire (hold for auto) | left click |
| Shotgun | Right click (works when you carry the shotgun; V is hold-to-drop power-up now) |
| Power-up slot 1 / 2 | 1 / 2 (switch the active power-up of the 2-slot belt) |
| Drop selected power-up | hold V for about 0.55 s |
| Reload | R |
| Next weapon | Mouse wheel up (cycles the guns you carry: 3 random guns are dealt at every level start, each with its own low or high ammo) |
| Previous weapon | Mouse wheel down |
| Air turn | in the air, push opposite to your momentum |
| Ledge mantle | fall against a roof edge while pushing toward it |
| Emergency melee | fire an empty gun with zero reserve |
| Assisted combat burst | E (1.6 s of homing fire, 6 s cooldown) |
| Takedown | E while a staggered enemy is in reach (punch or heavy hit first; also fires the assisted burst otherwise) |
| Push attack | C (finishes any enemy at <= 1.5 HP - ragdoll launch) |
| Grab ragdoll shield | G near a downed/dead enemy (absorbs 7 shots) |
| Pause / resume | Esc |
| Mute | M (works on every screen) |
| Performance monitor | F3 |
| AI mode on/off (this session only) | F4, the menu `AI MODE` button, or Settings -> GAMEPLAY. Never saved: a reload returns to human play. |
| Developer diagnostics overlay | F5 |
| Quick Repair / Full Scan | Diagnostics panel (badge shows real unresolved count) |

**Controller** (Gamepad API, standard mapping)

| Action | Binding |
|---|---|
| Run | left stick (response curve in Settings) |
| Jump | A (0) |
| Slide (tap) | LT (6) |
| Dash | LB (4) |
| Fire | RT (7) |
| Shotgun | RB (5) |
| Assisted combat | X (2) |
| Reload | Y (3) |
| Cycle weapon | B (1) |
| Pause | Start (9) |
| Grab shield | D-pad right (15) |

**Touch (phones and tablets, 2D build)**

The on-screen pad appears by itself on touch devices. Settings -> GAMEPLAY ->
TOUCH CONTROLS: `AUTO` (touch devices only), `ON` (also with a mouse or
keyboard) or `OFF`. The pad shows only while the HUD is live, so the pause,
death and menu screens hide it. In portrait a hint asks you to rotate the
device to landscape.

| Action | Button |
|---|---|
| Run | ◀ / ▶ (hold) |
| Jump / double jump | JUMP |
| Slide | SLIDE (tap on the ground, or hold while running) |
| Dash | DASH |
| Fire (hold for auto) | FIRE (orange) |
| Punch (4-hit chain) | PUNCH (cyan) |
| Takedown / grab drop / assisted burst | TKDN |
| Reload | RLD |
| Next gun you carry | SWAP |
| Pause / resume | II |

- **Auto-aim:** touch mode has no mouse. The hero aims and faces the nearest
  live enemy in range (up to 700 px). With no enemy in range the aim points
  ahead and the hero faces the way you run. On a hybrid laptop a real mouse
  move or click takes the aim back; the next pad press turns touch aim on
  again.
- **Punch chain:** tap PUNCH again inside the chain window for the next hit:
  jab -> cross -> hook -> uppercut. A pause of 0.45 s after a strike ends
  starts again at the jab.
- **Not on touch:** shotgun (right-click) and push (C) have no pad button.
  The 3D build has no touch controls; SKYWAY PARKOUR needs the mouse.

## 3D build (index3d.html)

**Startup (both builds):** the silent confirmation gate appears first.
Read the photosensitivity warning and click `I CONFIRM - START THE GAME`.
No game loop and no audio start before that click.

**SKYWAY PARKOUR** (click `SKYWAY PARKOUR` in the 3D menu):

| Action | Binding |
|---|---|
| Run | W / A / S / D (camera-relative) |
| Look | mouse (click the canvas to capture; Esc releases; sensitivity + invert-Y in Settings) |
| Jump / double jump (spin) | Space; press again in the air |
| Wall-jump | Space while on a lit wall |
| Air dash (one per airtime) | Left Shift |
| Slide | hold Ctrl or X while running (fits under low amber bars) |
| Wall-run | jump into a lit cyan wall and keep running along it; release forward to drop |
| Ledge mantle | while airborne against a ledge, keep pushing toward it |
| Reset to last checkpoint | R (+2 s penalty, -10 points, +1 fall) |
| Pause / resume | Esc |
| Performance / developer overlay | F3 / F5 |

- **Stages:** 1 ROOFTOP RUN (par 0:42) - boost pad, slide bar, crumbling
  decks. 2 CRANE YARD (par 0:52) - moving decks, a long lit wall-run, a
  two-wall shaft (Space bounces between the two lit walls; or ride the last
  wall off its end), a crane-yard rooftop and a moving deck to the gate.
  3 NEON SPIRE (par 1:00) - climbing decks, a boost pad, a lit wall-run,
  three crumbling decks in a row, high decks and the top gate.
  **Bonus stages (locked until STORY MODE is beaten in the 2D build):**
  4 STORM GALLERY (par 0:50) - faster moving decks plus the crane-yard
  wall-run and two-wall shaft. 5 ZERO-G KEEP (par 1:06) - boost pad, long
  wall-run, triple crumbling decks and the sky climb to the top gate.
  Pick any open stage from the 5-card picker on the 3D menu; locked cards
  are dashed and only show the lock message.
- **Medals:** GOLD <= par, SILVER <= 1.35 x par, else BRONZE.
- **Pickups:** checkpoints (+50, +8 flow, new respawn point), shards (+100,
  +6 flow, 5 per stage), PEAK FLOW bonus (+150 at 100 flow).
- **HUD:** FLOW bar, `STAGE n/5 - NAME`, `SKYWAY PARKOUR`, timer, `SHARDS
  n/5`, score, `FALLS n`, hint line. The 3-gun hotbar is hidden here.
- **Clear screen:** time, medal, shards, falls, stage bonus, score, and
  `NEXT STAGE` (or `RUN COURSE AGAIN` after the last unlocked stage, or
  after stage 3 while stages 4 and 5 are still locked) or `3D MENU`.
- **Records:** 3D RECORDS lists SKYWAY PARKOUR best score, best course time
  and each stage's best time with its medal.

**Skyway Runner:** A/D strafe · Space jump/double jump · Shift dash ·
mouse aims · left click fires · R reloads · F / right-click punch
(staggers) · E takedown, only on a staggered enemy · 1 / 2 switch the active
power-up · hold V drops the selected power-up · Esc pauses. Every enemy drops
its own gun and its own power-up: walk over them to equip the gun / fill the
2-slot belt (a full belt refuses new power-ups; the drop stays on the roof). Camera:
side or chase (Settings).

**Both 3D screens:** F3 toggles the performance monitor, F5 toggles the
developer overlay, F4 explains that AI mode is 2D-only. The 3D menu has
`2D MODE` and `ANIMATION LAB`; the 2D menu has `3D MODE`, `AI MODE`
(session only) and `ANIMATION LAB`.

## Speedrun mode

Main menu: `SPEEDRUN` opens the speedrun panel (mouse/touch). Pick a
category card, optional difficulty, optional practice section, then
`START RUN`. Movement, jumping, firing, reload and objective interaction
use the normal bindings. In a run: `H` or the HUD RESTART button restarts
the attempt, `Esc` pauses (timer freezes; RESUME, RESTART RUN, QUIT TO
MENU), and the result card offers RUN AGAIN, SPEEDRUN MENU and HISTORY.
The timer position is configurable in the speedrun panel. Practice runs
start from a chosen section or checkpoint and never write PBs.

## Faultline II (sibling folder `faultline-2/`)

`W/A/S/D` move · mouse look (click the view to lock the mouse) · `LMB`
fire · `R` reload · `F` flashlight on/off · `E` interact · `M` mute ·
`Esc` pause (RESUME, RESTART RUN, RENDER SCALE, PC REQUIREMENTS, QUIT).

## Settings that change how input feels

Stick response (soft/linear/sharp) · mouse sensitivity · invert look Y ·
movement assist (coyote time, forgiving ledges) · Tactic AI (enemy shot
leading + dodging, 2D, on by default) · frame limit 30/60/80/120/144 or
uncapped · touch controls · key rebinding for every action above
(Settings -> CONTROLS -> click a binding, press a new key, Esc cancels;
RESET KEYMAP restores defaults) · AI CONTROLS THE GAME / AI SKILL ·
dynamic environment events · adaptive enemy intelligence · diagnostics
scan interval (0/15/30/60/300 s). Double-click RESET ALL SETTINGS on the
DATA tab restores every setting and binding.

All bindings and settings persist in the browser (localStorage) and are
included in save exports.
