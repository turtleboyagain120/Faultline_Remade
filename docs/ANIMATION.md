# Animation system

FAULTLINE: REMADE's animation is a shared-rig skeletal system. One rig,
one renderer, one set of semantics - used by the hero, every enemy, the
Evil Twin, the Animation Lab, and the ragdoll solver.

## The rig

10 joints, all measured in degrees, positive = forward (+x), facing right:

| Joint | Parent | Rest direction |
|---|---|---|
| `chest` | hip | **up** |
| `head` | chest | **up** |
| `armL_upper` / `armR_upper` | chest | down |
| `armL_lower` / `armR_lower` | arm*_upper | down |
| `legL_upper` / `legR_upper` | hip | down |
| `legL_lower` / `legR_lower` | leg*_upper | down |

Point of a torso joint: `parent + (sin a, -cos a) * len`.
Point of a limb joint: `parent + (sin a, +cos a) * len`.
`ox/oy` are per-frame world offsets applied after the bone (scaled 0.5).
Bone lengths (units, ~68px tall at scale 1): torso 24, head 14, upper leg 16,
lower leg 15, upper arm 13, lower arm 12, hip height 30.

This is implemented once as `FAULTLINE.animation.rigPoints(pose, origin,
scale)` and inverted by `FAULTLINE.animation.anglesFromPoints(points)`.
Every character is drawn through these two functions - `drawStickman` in
combat.js uses the identical geometry, so a ragdoll is **the same
character with physically-solved joint points**, never a swapped model.

## The dataset - 30 registered resources across 15 files

25 CSV clips (10 files, multiple clips per file) + 5 baked PNG sheets.

- Hero locomotion: `run_cycle`, `sprint_cycle`, `jog_start`, `idle_breathe`, `idle_scan`
- Hero actions: `jump_rise`, `jump_fall`, `double_jump`, `wall_jump`, `slide`, `dash_burst`, `mantle`
- Hero combat: `punch_jab`, `punch_cross`, `kick_round`
- Enemies: `enemy_run`, `enemy_patrol`, `enemy_alert`, `enemy_search`, `enemy_knockdown`, `enemy_getup`
- Boss: `twin_idle`, `twin_mock`, `boss_swing`
- Ambience: `drone_hover`

CSV format (why CSV): dense numeric per-joint angle keyframes - the exact
shape interpolation and delta analysis need.

```
# clip=<id> fps=<n> frames=<n> joints=10
<clip>,<frame>,<dt ms>,<joint>,<angle deg>,<ox>,<oy>
```

PNG sheets (why PNG): baked pixel art blitted at runtime - muzzle
(4x48px), impact sparks (4x32px), blood spray (4x24px), pickups
(5x24px), hero run strip (8x40x56). All registered in
`data/manifest.json` with sha256 checksums.

## The frame analyzer

Identical math in two places - the in-browser Animation Lab
(`js/animation.js`) and offline (`python launcher.py analyze`):

1. For each frame transition and each joint, the absolute angle delta.
2. A frame's **steepness** = the max joint delta in that transition.
3. Steep flag when steepness > **9 deg/frame**.
4. Recommendation: insert `ceil(delta/9) - 1` in-between frames between
   the two frames, on the named joint.

It reports only - it never generates or mutates frames (that would
distort poses). Reports land in `backups/reports/analysis_report.json`,
and the browser's version exports as `faultline-analysis-report.json`.

The two implementations are verified to agree: tests/test_browser.py
runs the browser analyzer and compares clip counts, steep totals and
per-clip mean/max deltas against the offline report.

## Lab + game parity

The in-game hero pose is procedural (state machine over the same rig
semantics). The Lab plays the authored clips. Both share `rigPoints`, so
Lab, gameplay and ragdoll renders are geometrically identical.

## 2D gameplay animation (procedural)

Helpers added to `js/animation.js` (the embedded CSV dataset is untouched):
`rigPoints(pose, origin, scale, _, facing)` mirrors x for facing left;
`clonePose`, `blendPose`, `aimArmAngles(aimAngle, facing)` and
`JOINT_NAMES`.

- **Hero** (`game.js poseFor`): run cycle phase advances from horizontal
distance travelled (`phaseAcc += |vx|*dt`) so the feet never cycle while
standing; idle adds a slow breathe plus recoil, reload and push overlays;
grounded landing plays a crouch timer; airborne uses a rise pose (vy < 0) and
fall pose; slide and dash have dedicated poses; the weapon arm is solved
from the aim angle with `aimArmAngles`; a foot-plant `bob` lowers the hips
around the stance midpoint.
- **Enemies** (`combat.js`): per-role `scale` and `CHARACTER_STYLE`.
Each enemy runs idle / alert / search / attack poses from its AI state;
gait phase comes from ground distance moved, so a stationary enemy stands
still and a moving enemy cycles; `aimAngle` points the gun arm at the
player; knockdown/knockback builds a ragdoll from the current drawn pose
(`makeRagdollFromEnemy` with `yIsFeet`, `lift`, `facing`, `role`), so the
hand-off is pose-continuous.
- **Camera**: hero is framed ~34% from the left with a vertical dead zone
and velocity lookahead; `resetPlayer` snaps the camera so run start and
retry do not pan.

## 3D animation (procedural)

`game3d.js computeRig(x, y, z, yaw, scale, P)` builds world-space joints
from inputs `{ run, phase, air, aim, aimPitch, lunge, crouch, lean, reload,
time, speed }`. Legs use a phase-driven hip/knee solve with a foot-plant
shift; arms use two-bone `ik` toward hand targets (weapon hold at chest
height pitched by `aimPitch`, lunge reach for rushers, reload pose).

- Runner hero and enemies advance `phase` from real distance moved; `run`
eases toward moving/standing so cycles stop when stationary.
- FPS enemies face the player (`yaw = atan2(-dz, dx)`), track `aimPitch`,
and hold at 94 units; `run`/`phase` stop when they hold position.
- Ragdolls (`makeRagdoll(rig, role, impulse)`): 11 points seeded from the
live rig joints, 10 bone sticks with rest lengths clamped to plausible
2-bone ranges, 5 weak stabilizers, Verlet integration with a floor
callback; `drawRagdoll` rebuilds the body through `drawCharacter`, so the
downed enemy is the same model.
- FPS hitscan: ray vs head sphere at 61.5*scale (x3 damage) then body
cylinder (0..54*scale) and leg cylinder (0..16*scale).

## Adding a clip

1. Append to an existing CSV (or a new one - register it in
   `tools/embed_dataset.py`'s sheet/clip derivation) with the header.
2. `python tools/embed_dataset.py` - re-embeds the offline copies.
3. `python tools/build_manifest.py` - re-checksums everything.
4. `python launcher.py check` - verify.
