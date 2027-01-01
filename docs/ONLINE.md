# FAULTLINE ONLINE 1V1 — rules build `online-3`

No signup, no login, no card, no API key, no install and no match-server
account are needed for players. Open `online.html` in a browser. Client code is
Apache-2.0 and open; the private `server/` folder is not part of the public
release or its manifest.

- Shared deterministic rules: `js/rules.js` (`RULES_BUILD = "online-3"`).
- Protocol, encryption, transports, rendering and UI: `js/online.js`.
- Private owner-only helper (not in the player path): `server/`.
- Signing/checksum tools for future `.exe` wrapping and the release ZIP:
  `docs/SIGNING.md`.

## What the duel looks like

- **P1 is the blue hero** (campaign player color, blue crest), **P2 is the red
  enemy** (campaign enemy color, red horns). The HUD names them
  `P1 · BLUE · YOU/RIVAL` and `P2 · RED · YOU/RIVAL`.
- Each player is dealt **3 unique randomized weapons** from the 15-weapon pool
  by a seeded Fisher-Yates deal during `createDuel(seed)`. The seed is chosen
  by the room creator and shared through the handshake. Duplicate weapons
  inside one player's three slots are impossible; a 79-deal test produced 79
  distinct deals. A round reset keeps the same three weapons.
- **Unlimited ammo.** There is no magazine, no reserve and no reload. Only the
  weapon's fire cooldown limits fire rate (`ceil(rate * 60)` ticks).
- **Weapon switching:** `1/2/3` or Numpad `1/2/3` selects a slot, `Q`/`E` cycles,
  mouse wheel cycles. A switch takes 8 ticks and blocks firing on the swap tick.
- All 15 weapons work as single-trigger weapons with their features: burst
  counts, shotgun pellets with deterministic integer spread, homing,
  rocket/launcher explosion splash, head weak-point multiplier, cryo slow
  (60% movement for 90 ticks) and toxin damage-over-time (2 damage every 30
  ticks for 120 ticks).
- Movement and combat controls match the 2D campaign: `A/D` or arrows move,
  `W`/`Space` jump, dash key/sprint, mouse aim, click/`F` fire. No reload key.
- Commit-reveal adds `INPUT_DELAY = 48` ticks (about 800 ms at 60 Hz) of input
  lead. Weapon switches therefore show on the other screen after roughly a
  second.

Mode label shown in the game: **`MODE B · PEER LOCKSTEP (NO LOGIN)`**.
Header identity: `TURTLEBOYAGAIN120`.

## One system, three modes

All modes use the same `js/rules.js`, the same encrypted/signed messages and
the same room link. The mode is chosen at match start and never changes in the
middle of a match, except through deterministic resume.

| Mode | State | What it does |
| --- | --- | --- |
| **A — neutral referee** | **Interface only in this build** (`REFEREE_PROTOCOL.active = false`; `FAULTLINE.online.referee = { active:false, protocol, create }`). No referee server exists or is deployed. | The designed future mode: a neutral server owns match state, accepts only signed client inputs (never client state), runs this same rules module and publishes `stateHash`/`final`. Its result is final and peer checks never override it. When a reachable referee exists, the mode choice rule selects A before the match starts; if none is reachable before the match starts, the game falls back to Mode B automatically without player action. `REFEREE_PROTOCOL.version = 2` lists `clientKinds: ["in","hb","bye"]`, `serverKinds: ["stateHash","final","bye"]`, and the input packet shape. |
| **B — no-login peer lockstep** | **Complete and active (main mode).** | Both browsers run the same rules and trade signed inputs, commit/reveal batches and state hashes. Covers room creation, join by link, full match to a result, rematch, clean disconnect, reconnect/resume, wrong-password rejection, replay rejection and void on desync. Rooms are created in the browser with PeerJS Cloud alone; players need no Node.js. |
| **C — local owner tool** | Optional, private, **not in the player path**. | `server/host.js` is a LAN/static helper; `server/reset-worker.js` runs a scheduled 72-hour reset supervisor that clears room cache, rotates keys and restarts the local host. No player button and no chat command triggers it. It never touches player saves. Owner run: `cd server && node reset-worker.js --tunnel` (Node 18+, no npm install). |

Mode A untested note: because no referee server is included, the “Mode A
server result is final” behaviour cannot be executed in this build. The
interface and protocol description are present; Mode B is what runs.

## Deterministic shared rules

`js/rules.js` is used by both browsers and tested in Node (`node
server/test-rules.js`).

- Fixed 60 Hz tick (`TICK_RATE = 60`), fixed maximum of 7200 ticks (120 s).
- Movement, cooldown, spread, deals, damage, status timers and the PRNG use
  integer or fixed-point arithmetic. One seeded PRNG (`mulberry32`) is created
  per match from the creator's seed and advanced inside the tick. Rules code
  contains no `Math.random`, `Date.now` or device timers.
- Input packet entries are only `[tick, bits, aimX, aimY]`. `bits` holds:
  `LEFT=1`, `RIGHT=2`, `JUMP=4`, `DASH=8`, `FIRE=16`, `NEXT=32`, `SW1=64`,
  `SW2=128`, `SW3=256` (`INPUT_MASK = 511`; more than one switch bit at once
  is rejected).
- Same seed + same inputs => same state hash on all copies. Rules fingerprint
  is derived from the full `WEAPONS`, `WEAPON_ORDER`, `DUEL` and `INPUT`
  definitions (`online-3`).
- `server/test-rules.js` passes: 1500-tick determinism with switching and
  spread, input rejection, movement, 3 unique seeded weapons (79/79 distinct
  deals), switching, unlimited ammo, all 15 weapon paths, line-of-sight,
  kills/time, shared constants/build/fingerprint, and no forbidden calls.

## Room link, password and encryption

- A room link carries the room code and password only in the URL **fragment**
  (`online.html#r=<room>&k=<password>`), never in the query string. The
  password is never sent over the network.
- The creator gets a random hard-to-guess room code. The joiner opens the
  invite link (or pastes it into the join field).
- Keys are derived locally from room + password:
  - secretbox key = first 32 bytes of `nacl.hash("flonline-key-v1|" + room +
    "|" + password)`;
  - PeerJS peer id = `fln-` + first 16 bytes of
    `nacl.hash("flonline-peer-v1|" + room + "|" + password)`.
- Every WebRTC/relay payload is NaCl `secretbox` with a random nonce
  (authenticated encryption). Undecryptable, wrong-room or malformed messages
  count as rejects and never alter match state. A wrong password simply cannot
  decrypt anything: the host stays in the handshake and the joiner ends without
  a match.

## Signed messages and short-lived keys

- At room create/join each browser generates a fresh per-room Ed25519 key pair
  with TweetNaCl (`nacl.sign.keyPair()`). The public key travels inside the
  encrypted handshake; keys are not reused across rooms.
- Inner envelope:
  `{v, room, from, role, seq, mid, kind, pk, sig, data}`.
- The signature is Ed25519 over
  `v|room|from|role|seq|mid|kind|pk|JSON.stringify(data)` (`signedBytes`).
  Every message sent through the inner channel is signed, and every incoming
  message is verified before use.
- The peer's public key is pinned at the first signed handshake kind
  (`hello`, `offer`, `ready`, `go`). A later key change is a protocol
  violation. A missing or bad signature is rejected (`bad-signature`) and
  voids the match.
- Sequence numbers are strictly increasing; repeated message IDs, repeated or
  out-of-order sequences, stale-room messages, malformed fields and oversized
  payloads are rejected. Relay payloads are capped at 1500 bytes; send rate is
  capped at 9 messages/s and incoming messages are rate-limited.

## Commit, then reveal

Input packet `data` is `{c: [[batch, commitHash], ...], r: [[batch, salt,
inputs], ...], s: packetSequence, h?: [tick, stateHash]}`.

- Ticks are generated in batches of `INPUT_BATCH = 10` ticks ahead of
  `INPUT_DELAY = 48`.
- For each batch the sender picks a 16-byte random salt and computes the
  commitment as the first 8 bytes (16 hex characters) of
  `nacl.hash("flonline-commit-v1|" + room + "|" + role + "|" + seed + "|" +
  batch + "|" + salt + "|" + JSON.stringify(inputs))`.
- Both sides send commits. A reveal is accepted only after **both** sides'
  commits for that batch have arrived. A reveal whose inputs/salt do not hash
  to the earlier commitment is a protocol violation: the match is voided with
  `Reveal does not match its commitment for batch N`.
- Duplicate reveals must be consistent. Inputs before `go` are ignored.
- This stops a player or relay from seeing the opponent's input first and then
  changing their own. It is the reason for the ~800 ms input delay.
- Late, repeated, out-of-order, out-of-bounds tick/aim/bit values, reveals
  beyond the input horizon and too-fast packets are rejected.

## State cross-check, void and desync log

- Each side computes a deterministic hash of the whole duel state. Tick 0 is
  sent with the handshake; after that a hash is sent at least every
  `HASH_EVERY = 30` ticks (about twice a second), piggybacked on input packets
  as `h: [tick, stateHash]`.
- A hash for a tick that was not computed, a malformed checkpoint or a
  mismatch is a protocol violation. On mismatch both sides stop, the match
  becomes **VOID with no winner**, and the overlay says `MATCH VOID`.
- `saveDesyncLog()` stores `seed`, `tick`, `localHash`, `peerHash`, rules
  fingerprint/build, role/room and the last inputs near the failing tick in
  `st.desyncLog` and `localStorage["fl3:onlineDesync"]`. It contains no
  password or private key.
- A protocol fault (bad signature, reveal mismatch, invalid input, etc.) also
  voids the match with no winner; the debug API exposes `rejectReasons`.

## Transports and endpoints

Bundled libraries: `vendor/peerjs.min.js` 1.5.5, `vendor/mqtt.min.js` 5.18.1
and `vendor/tweetnacl.min.js` 1.0.3. The versus page loads no CDN.

Endpoints tried/raced (not one-by-one fallback only):

1. **PeerJS Cloud + WebRTC data channel** — signaling host `0.peerjs.com`,
   port 443, path `/`, secure WebSocket; STUN `stun:stun.l.google.com:19302`
   and `stun:stun.cloudflare.com:3478`. No TURN server is configured.
2. **EMQX public MQTT over WSS** — `wss://broker.emqx.io:8084/mqtt`.
3. **HiveMQ public MQTT over WSS** — `wss://broker.hivemq.com:8884/mqtt`
   (**test-only**, best-effort public broker).

Behavior:

- Direct WebRTC is limited to a 5 s wait before the encrypted public relays are
  used. Relay topics are `faultline/v1/room/<room>` and carry only encrypted
  envelopes.
- When possible each message is sent on two healthy transports at once, so one
  relay outage does not stop the match. Receivers deduplicate by message
  ID/sequence number and reject replays.
- The public relay budget stays modest: 10-tick input batches with 20-tick
  overlap, commits/reveals paced per relay, 1 heartbeat/s, 9 messages/s send
  cap and 1500-byte relay payload cap. The topic carries no room password.
- No `test.mosquitto.org` and no CDN are used.
- There is **no free no-login TURN server**. Players behind strict or symmetric
  routers/firewalls may fail the direct WebRTC path; they need the encrypted
  WSS relays to work. Public brokers can rate-limit, drop or be unreachable;
  if no transport carries traffic the match cannot complete. PeerJS Cloud and
  public brokers are free best-effort services, not uptime guarantees.

## Reconnect and deterministic resume

- Rules are deterministic, so a dropped link recovers without changing mode.
- Each side detects silence (heartbeat timeout / transport close) and moves to
  phase `resync`; transports reconnect and the side probes the other peer on
  the available WebRTC/relay paths. Tests race the next relay automatically
  when the active one closes.
- Both sides exchange their last confirmed tick and state hash, and keep
  recent snapshots at 30-tick checkpoints. The resync stage `base` sends the
  current base so staggered resumers can catch up, then history chunks (16
  ticks each) are exchanged to roll back to the last agreed tick.
- Inputs from that agreed tick are replayed and both sides must produce the
  same state hash before continuing. Once both agree, the match resumes in
  Mode B with no mode switch and `resync-done` is recorded. Late duplicate
  resync packets that arrive after resync finished are rejected as
  `stale-resync` and do not void the match.
- Verified in headless Chromium by force-closing the active EMQX relay on the
  joiner: the joiner moved to HiveMQ, the host detected heartbeat timeout and
  followed, both resynced from tick 180 and continued playing with hash checks
  rising and no void.

## Mode B checklist (complete)

- Create room in the browser with PeerJS Cloud alone (no Node).
- Join by link or code+password; password stays in `#`.
- Full match to a result overlay with final score and winner.
- Rematch and clean disconnect (`bye`).
- Reconnect and deterministic resume after a forced link drop.
- Wrong password rejected (no decrypted messages, no match).
- Replayed message rejected (relay capture replay yielded `repeat` rejects).
- Unsigned/badly signed message rejected and match voided.
- Reveal not matching its commit rejected and match voided.
- State-hash desync voids the match and saves the desync log.

## Honest limits

- **No full cheat-resistance in Modes B and C.** They stop casual tampering,
  input peeking, relay forgery, replay and honest desyncs. They cannot stop two
  players who both use a modified client and agree on a false result, because
  there is no neutral referee. A modified client can force a void or refuse to
  play, but cannot make an honest browser show an unearned win.
- **Mode A fixes the collusion gap** when someone later hosts the neutral
  referee server: server owns state, takes signed inputs only, its result is
  final. It is interface-only here, has no server and is untested.
- No accounts, wagers, ladder, signed results, anti-cheat kernel driver or
  spectators.
- Public relays/PeerJS are best-effort and may fail; no TURN; strict NATs may
  not connect directly.
- Commit-reveal adds ~800 ms of input delay.
- The game itself is not code-signed (it is a browser game with no `.exe`);
  `TURTLEBOYAGAIN120` in the UI is branding, not proof. The release ZIP gets
  SHA-256 checksums only (`tools/hash.ps1`). See `docs/SIGNING.md`.

## Debug and test hooks

`window.FAULTLINE.online.debug()` returns phase, tick, room, role, mode,
mode label, rules build, signing public keys, `inputDelayTicks`, commit/reveal
counts, weapon slots, hash-check counters, resync snapshot, rejects and
`rejectReasons`, transport log and desync log. Tests may override endpoints
with `window.FAULTLINE_ONLINE_ENDPOINTS` (for example `enablePeer:false` to
simulate blocked WebRTC). See `TEST_REPORT.md` for the exact test results of
this build.
