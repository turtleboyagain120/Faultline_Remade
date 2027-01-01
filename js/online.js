/* ==========================================================================
   FAULTLINE: REMADE 1.0.0 - js/online.js
   ONLINE 1V1 local-first duel client.

   Transports (in order):
     1. PeerJS Cloud signaling + WebRTC data channel (STUN only, no TURN).
        Direct connection must be up within 5 seconds.
     2. EMQX public MQTT broker over WSS (relay 1).
     3. HiveMQ public MQTT broker over WSS (relay 2).

   Every message on WebRTC and on both relays uses one envelope encrypted
   with NaCl secretbox (XSalsa20-Poly1305, bundled TweetNaCl). The key is
   derived from the room password, which lives only in the invite link
   fragment after '#' and is never sent to PeerJS or either broker.
   Replays (monotonic seq + seen message ids), wrong rooms (key binds the
   room), failed decryption and malformed/unknown messages are rejected.

   Rules are the shared fixed-step simulation in js/rules.js. Each browser
   sends only inputs: [tick, key bits, aimX, aimY]. Both run the same rules.
   Every 30 ticks (twice a second) both exchange a state hash. A mismatch
   ends the match at once as VOID - no player wins. The result is never
   taken from a peer's message.

   Exposed as window.FAULTLINE.online (and debug() for tests).
   ========================================================================== */
"use strict";

(function () {
  const NS = (window.FAULTLINE = window.FAULTLINE || {});
  const VERSION = "1.0.0";
  NS.online = { version: VERSION };

  const R = NS.rules;
  if (!R || typeof document === "undefined" || !document.getElementById) return;

  /* Default endpoints. Tests can override with window.FAULTLINE_ONLINE_ENDPOINTS
     (for example to point at a local broker while PeerJS is blocked). */
  const DEFAULTS = {
    enablePeer: true,
    peerHost: "0.peerjs.com",
    peerPort: 443,
    peerPath: "/",
    peerSecure: true,
    peerWaitMs: 5000,
    stun: ["stun:stun.l.google.com:19302", "stun:stun.cloudflare.com:3478"],
    emqx: "wss://broker.emqx.io:8084/mqtt",
    hivemq: "wss://broker.hivemq.com:8884/mqtt",
    relayConnectMs: 7000,
    relayConnectRetries: 1,
    relayRetryDelayMs: 800,
    relayRetryMs: 700,
    peerSilenceMs: 5000,
    handshakeRetryMs: 650,
    joinRelayWaitMs: 5200,
    resyncTimeoutMs: 14000,
    maxRelayBytes: 1500,
    maxSendPerSec: 9,
    maxMsgPerSec: 24
  };
  const CONFIG = Object.assign({}, DEFAULTS, (window.FAULTLINE_ONLINE_ENDPOINTS && typeof window.FAULTLINE_ONLINE_ENDPOINTS === "object") ? window.FAULTLINE_ONLINE_ENDPOINTS : {});
  if (Array.isArray(CONFIG.stun) === false) CONFIG.stun = DEFAULTS.stun.slice();

  const $ = (id) => document.getElementById(id);
  const now = () => (window.performance && performance.now ? performance.now() : Date.now());
  const enc = new TextEncoder();
  const dec = new TextDecoder();

  /* ================================================================== *
   * Encoding, key derivation, encryption
   * ================================================================== */
  function b64u(bytes) {
    let s = "";
    for (let i = 0; i < bytes.length; i += 1) s += String.fromCharCode(bytes[i]);
    return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  function b64uDecode(str) {
    if (typeof str !== "string" || !/^[A-Za-z0-9_-]+$/.test(str)) return null;
    try {
      const pad = str.length % 4 ? "=".repeat(4 - (str.length % 4)) : "";
      const bin = atob(str.replace(/-/g, "+").replace(/_/g, "/") + pad);
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
      return out;
    } catch (e) { return null; }
  }
  function randomBytes(n) {
    const b = new Uint8Array(n);
    if (window.crypto && window.crypto.getRandomValues) window.crypto.getRandomValues(b);
    else { for (let i = 0; i < n; i += 1) b[i] = Math.floor(Math.random() * 256); }
    return b;
  }
  function hex(bytes) {
    let s = "";
    for (let i = 0; i < bytes.length; i += 1) s += bytes[i].toString(16).padStart(2, "0");
    return s;
  }
  function randomHex(nBytes) { return hex(randomBytes(nBytes)); }

  function deriveKey(room, password) {
    const digest = nacl.hash(enc.encode("flonline-key-v1|" + room + "|" + password));
    return digest.slice(0, 32);
  }
  function peerIdFor(room, password) {
    const digest = nacl.hash(enc.encode("flonline-peer-v1|" + room + "|" + password));
    return "fln-" + hex(digest.slice(0, 16));
  }
  function topicFor(room) { return "faultline/v1/room/" + room; }

  /* Short-lived per-room Ed25519 identity. The public key travels inside the
     encrypted handshake; every later signed message must use the same key. */
  function makeSigningKeys() {
    const kp = nacl.sign.keyPair();
    st.sign = kp;
    st.myPk = b64u(kp.publicKey);
    st.peerPk = null;
  }
  function signedBytes(m) {
    return enc.encode([
      m.v, m.room, m.from, m.role, m.seq, m.mid, m.kind, m.pk, JSON.stringify(m.data)
    ].join("|"));
  }
  function signInner(inner) {
    inner.sig = b64u(nacl.sign.detached(signedBytes(inner), st.sign.secretKey));
    return inner;
  }

  /* ================================================================== *
   * UI state
   * ================================================================== */
  const st = {
    phase: "lobby",                 /* lobby | handshake | playing | final | resync | over | void */
    role: null,                     /* P1 (creator) or P2 (joiner) */
    mode: "B",                      /* B = no-login peer lockstep. A is interface-only in this build. */
    room: "",
    password: "",
    key: null,
    sign: null,                     /* short-lived per-room Ed25519 key pair */
    myPk: null,
    peerPk: null,
    myId: randomHex(8),
    activeName: null,
    peer: null,
    peerConn: null,
    raw: {},
    seq: 0,
    peerSeq: 0,
    seenMids: new Set(),
    rejectCount: 0,
    rejectReasons: {},
    sentKinds: {},
    recvTail: [],
    rateIn: [],
    rateSend: [],
    transportLog: [],
    handshake: "idle",
    pendingSeed: null,
    seed: null,
    peerWaitTimer: null,
    joinRelayTimer: null,
    joinRelayStartedAt: 0,
    joinRelayIndex: 0,
    peerFailed: false,
    listeningRelays: false,
    duel: null,
    tick: 0,
    inputs: { P1: new Map(), P2: new Map() },
    snapshots: new Map(),
    localHashes: new Map(),
    pendingHashes: new Map(),
    generatedUpTo: -1,
    sentUpTo: -1,
    inputSeq: 0,
    peerInputSeq: 0,
    myCommit: new Map(),            /* batch -> {hash, salt} */
    sentCommit: new Set(),
    peerCommit: new Map(),          /* batch -> commit hash */
    revealedBatches: new Set(),     /* batches we have revealed */
    peerRevealed: new Set(),        /* batches verified from peer */
    lastInputSendAt: 0,
    latestHash: null,
    hashChecks: 0,
    hashMismatch: null,
    desyncLog: null,
    lastHashOkTick: -1,
    lastRecvAt: 0,
    lastHbAt: 0,
    accum: 0,
    lastFrame: 0,
    raf: 0,
    fx: [],
    keys: { left: false, right: false, fire: false },
    edge: { jump: false, dash: false, sw: 0 },
    mouse: { x: 0, y: 0, moved: false, inside: false },
    handshakeTimer: null,
    hbTimer: null,
    finalTimer: null,
    finalPeer: null,
    finalLocal: null,
    finalSentAt: 0,
    finalTries: 0,
    finalCheckTimer: null,
    timers: [],
    resync: null,
    winner: null,
    voidReason: "",
    startedAt: 0,
    displayStatus: ""
  };

  function uiMsg(id, text, cls) {
    const n = $(id);
    if (!n) return;
    n.textContent = text || "";
    n.classList.remove("err", "ok");
    if (cls) n.classList.add(cls);
  }
  function setStatus(text) {
    st.displayStatus = text;
    const n = $("statusText");
    if (n) n.textContent = text;
    const net = $("netState");
    if (net) net.textContent = text;
  }
  function logTransport(event, detail) {
    st.transportLog.push({ at: Date.now(), event, detail: detail || "" });
    if (st.transportLog.length > 80) st.transportLog.shift();
  }
  function setPill(name, state) {
    const id = name === "webrtc" ? "pillWebrtc" : name === "emqx" ? "pillEmqx" : "pillHivemq";
    const n = $(id);
    if (!n) return;
    n.classList.toggle("active", state === "active");
    n.classList.toggle("failed", state === "failed");
  }
  function transportLabel(name) {
    if (name === "webrtc") return "PEERJS WEBRTC (DIRECT)";
    if (name === "emqx") return "EMQX RELAY 1";
    if (name === "hivemq") return "HIVEMQ RELAY 2 (TEST-ONLY)";
    return "CONNECTING";
  }
  function modeLabel() {
    /* Mode A (neutral referee) is an interface only in this build. The mode
       choice rule therefore falls back to Mode B before the match starts. */
    return "MODE B · PEER LOCKSTEP (NO LOGIN)";
  }
  function later(fn, ms) {
    const id = window.setTimeout(() => {
      const i = st.timers.indexOf(id);
      if (i >= 0) st.timers.splice(i, 1);
      if (st.phase !== "over" && st.phase !== "void") fn();
    }, ms);
    st.timers.push(id);
    return id;
  }
  function clearTimers() {
    for (const id of st.timers) window.clearTimeout(id);
    st.timers = [];
    if (st.handshakeTimer) { window.clearInterval(st.handshakeTimer); st.handshakeTimer = null; }
    if (st.hbTimer) { window.clearInterval(st.hbTimer); st.hbTimer = null; }
    if (st.finalTimer) { window.clearInterval(st.finalTimer); st.finalTimer = null; }
    if (st.peerWaitTimer) { window.clearTimeout(st.peerWaitTimer); st.peerWaitTimer = null; }
    if (st.joinRelayTimer) { window.clearTimeout(st.joinRelayTimer); st.joinRelayTimer = null; }
    if (st.resync && st.resync.timer) { window.clearInterval(st.resync.timer); st.resync.timer = null; }
    if (st.resync && st.resync.histTimer) { window.clearInterval(st.resync.histTimer); st.resync.histTimer = null; }
  }

  /* ================================================================== *
   * Reject + send envelope layer
   * ================================================================== */
  function reject(reason) {
    st.rejectCount += 1;
    st.rejectReasons[reason] = (st.rejectReasons[reason] || 0) + 1;
  }
  function allowSend() {
    const t = now();
    st.rateSend = st.rateSend.filter((x) => t - x < 1000);
    if (st.rateSend.length >= CONFIG.maxSendPerSec) return false;
    st.rateSend.push(t);
    return true;
  }
  function allowRecv() {
    const t = now();
    st.rateIn = st.rateIn.filter((x) => t - x < 1000);
    if (st.rateIn.length >= CONFIG.maxMsgPerSec) return false;
    st.rateIn.push(t);
    return true;
  }

  function encryptInner(inner) {
    const nonce = randomBytes(24);
    const box = nacl.secretbox(enc.encode(JSON.stringify(inner)), nonce, st.key);
    if (!box) return null;
    return { t: "f", n: b64u(nonce), c: b64u(box) };
  }

  function sendOn(name, kind, data) {
    if (!name) return false;
    if (!st.sign || !st.myPk) { reject("no-signing-key"); return false; }
    const raw = st.raw[name];
    if (!raw || !raw.open) return false;
    if (!allowSend()) { reject("send-rate"); return false; }
    st.seq += 1;
    const inner = {
      v: 1, room: st.room, from: st.myId, role: st.role,
      seq: st.seq, mid: randomHex(6), kind, pk: st.myPk, sig: "",
      data: data === undefined ? {} : data
    };
    signInner(inner);
    const env = encryptInner(inner);
    if (!env) return false;
    const json = JSON.stringify(env);
    if (enc.encode(json).length > CONFIG.maxRelayBytes) { reject("send-too-large"); return false; }
    try {
      const ok = raw.send(json);
      if (ok === false) return false;
      st.sentKinds[kind] = (st.sentKinds[kind] || 0) + 1;
      if (kind === "in" && st.duel && raw.trace) raw.trace.sentInputs = (raw.trace.sentInputs || 0) + 1;
      return true;
    } catch (e) {
      reject("send-error");
      return false;
    }
  }
  function sendActive(kind, data) { return sendOn(st.activeName, kind, data); }

  function hasOnlyKeys(obj, keys) {
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) return false;
    const got = Object.keys(obj);
    if (got.length !== keys.length) return false;
    for (const k of keys) if (!Object.prototype.hasOwnProperty.call(obj, k)) return false;
    return true;
  }
  const HASH_RE = /^[0-9a-f]{16}$/;
  const MID_RE = /^[0-9a-f]{12}$/;

  function handleRaw(env, sourceName) {
    if (!allowRecv()) { reject("recv-rate"); return; }
    if (!env || typeof env !== "object" || Array.isArray(env)) { reject("schema"); return; }
    if (!hasOnlyKeys(env, ["t", "n", "c"]) || env.t !== "f" || typeof env.n !== "string" || typeof env.c !== "string") { reject("schema"); return; }
    const nonce = b64uDecode(env.n);
    const box = b64uDecode(env.c);
    if (!nonce || nonce.length !== 24 || !box || box.length < 16) { reject("schema"); return; }
    if (box.length > CONFIG.maxRelayBytes) { reject("too-large"); return; }
    let pt;
    try { pt = nacl.secretbox.open(box, nonce, st.key); } catch (e) { pt = null; }
    if (!pt) { reject("decrypt"); return; }             /* wrong room, wrong key or tampered */
    let inner;
    try { inner = JSON.parse(dec.decode(pt)); } catch (e) { reject("plaintext"); return; }
    if (!inner || typeof inner !== "object" || Array.isArray(inner)) { reject("schema"); return; }
    /* Signed envelope: every message carries the sender's Ed25519 public key
       and a detached signature over the canonical fields. */
    if (!hasOnlyKeys(inner, ["v", "room", "from", "role", "seq", "mid", "kind", "pk", "sig", "data"])) { reject("schema"); return; }
    if (inner.v !== 1 || inner.room !== st.room) { reject("wrong-room"); return; }
    if (typeof inner.from !== "string" || !/^[0-9a-f]{16}$/.test(inner.from)) { reject("sender"); return; }
    if (inner.role !== "P1" && inner.role !== "P2") { reject("role"); return; }
    if (!inner.mid || !MID_RE.test(inner.mid)) { reject("schema"); return; }
    if (typeof inner.kind !== "string" || typeof inner.seq !== "number" || !Number.isInteger(inner.seq) || inner.seq < 1) { reject("schema"); return; }
    if (st.phase === "over" || st.phase === "void") return;
    const pkBytes = b64uDecode(inner.pk);
    const sigBytes = b64uDecode(inner.sig);
    if (!pkBytes || pkBytes.length !== 32 || !sigBytes || sigBytes.length !== 64) {
      reject("unsigned"); protocolViolation("Unsigned or badly signed message rejected"); return;
    }
    let sigOk = false;
    try { sigOk = nacl.sign.detached.verify(signedBytes(inner), sigBytes, pkBytes); } catch (e) { sigOk = false; }
    if (!sigOk) {
      reject("bad-signature"); protocolViolation("Unsigned or badly signed message rejected"); return;
    }
    if (inner.from === st.myId) return;                  /* own broker echo */
    if (inner.role === st.role) { reject("role"); return; }
    const HANDSHAKE_KINDS = ["hello", "offer", "ready", "go"];
    if (!st.peerPk) {
      if (HANDSHAKE_KINDS.indexOf(inner.kind) < 0) { reject("unsigned-session"); protocolViolation("Message received before the signing key handshake"); return; }
      st.peerPk = inner.pk;
    } else if (st.peerPk !== inner.pk) {
      reject("signature-key"); protocolViolation("Peer changed its signing key mid-session"); return;
    }
    if (st.activeName && sourceName !== st.activeName) return;  /* stale side channel */
    if (inner.seq <= st.peerSeq) { reject("repeat"); return; }
    if (st.seenMids.has(inner.mid)) { reject("repeat"); return; }
    st.peerSeq = inner.seq;
    st.seenMids.add(inner.mid);
    if (st.seenMids.size > 2048) { const first = st.seenMids.values().next().value; st.seenMids.delete(first); }
    st.lastRecvAt = now();
    dispatch(inner, sourceName);
  }

  const ALLOWED_KINDS = ["hello", "offer", "ready", "go", "in", "hash", "hb", "final", "bye", "sync", "syncBase", "hist", "histDone", "resume"];

  function dispatch(inner, sourceName) {
    const kind = inner.kind;
    const data = inner.data;
    st.recvTail.push(String(kind) + ":" + inner.seq);
    if (st.recvTail.length > 40) st.recvTail.shift();
    if (ALLOWED_KINDS.indexOf(kind) < 0) {
      /* e.g. "I won", "you took damage", "state", "position" - never accepted */
      protocolViolation("Message type rejected: " + String(kind).slice(0, 32));
      return;
    }
    switch (kind) {
      case "hello": onHello(inner, data, sourceName); break;
      case "offer": onOffer(inner, data, sourceName); break;
      case "ready": onReady(data); break;
      case "go": onGo(data); break;
      case "in": onInputs(inner.role, data); break;
      case "hash": onHash(inner.role, data); break;
      case "hb": if (!hasOnlyKeys(data, [])) protocolViolation("Bad heartbeat"); break;
      case "final": onFinal(inner.role, data); break;
      case "bye": voidMatch("The other player left the match."); break;
      case "sync": onSync(inner.role, data); break;
      case "syncBase": onSyncBase(inner.role, data); break;
      case "hist": onHist(inner.role, data); break;
      case "histDone": onHistDone(inner.role, data); break;
      case "resume": onResume(inner.role, data); break;
      default: protocolViolation("Message rejected: " + kind);
    }
  }

  /* ================================================================== *
   * Transport layer
   * ================================================================== */
  function closeRelay(name) {
    const r = st.raw[name];
    if (!r || r.kind !== "relay") return;
    r.closedByUs = true;
    r.open = false;
    try { if (r.client) r.client.end(true); } catch (e) { /* ignore */ }
    if (st.raw[name] === r) delete st.raw[name];
  }
  function closePeer() {
    if (st.peerConn) { try { st.peerConn.close(); } catch (e) { /* ignore */ } st.peerConn = null; }
    if (st.peer) { try { st.peer.destroy(); } catch (e) { /* ignore */ } st.peer = null; }
    if (st.raw.webrtc) { st.raw.webrtc.open = false; delete st.raw.webrtc; }
  }
  function closeAllRaw() {
    closePeer();
    closeRelay("emqx");
    closeRelay("hivemq");
  }

  function openRelay(name, onReady, onFail, attempt) {
    const tryNum = attempt || 0;
    if (!window.mqtt) { logTransport("relay-unavailable", name + " mqtt lib missing"); if (onFail) onFail(); return; }
    if (st.raw[name] && st.raw[name].open) { if (onReady) onReady(); return; }
    closeRelay(name);
    const topic = topicFor(st.room);
    let client;
    let r = null;
    let settled = false;
    let connectTimer = 0;
    const fail = (why) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(connectTimer);
      if (r) { r.failed = true; r.open = false; }
      if (st.raw[name] === r) delete st.raw[name];
      if (r) { r.closedByUs = true; try { client.end(true); } catch (e) { /* ignore */ } }
      if (tryNum < CONFIG.relayConnectRetries) {
        logTransport("relay-" + name + "-retry", why);
        window.setTimeout(() => {
          if (st.phase === "handshake" || st.phase === "resync") openRelay(name, onReady, onFail, tryNum + 1);
        }, CONFIG.relayRetryDelayMs);
        return;
      }
      logTransport("relay-" + name + "-failed", why);
      setPill(name, "failed");
      if (onFail) onFail();
    };
    try {
      client = window.mqtt.connect(CONFIG[name], {
        clientId: "fln_" + randomHex(8),
        clean: true,
        protocolVersion: 5,
        reconnectPeriod: 0,
        connectTimeout: CONFIG.relayConnectMs,
        keepalive: 25
      });
    } catch (e) {
      logTransport("relay-" + name + "-failed", String(e && e.message || e));
      if (onFail) onFail();
      return;
    }
    r = {
      kind: "relay", name, open: false, client, closedByUs: false,
      send(json) {
        if (!r.open) return false;
        try {
          client.publish(topic, json, { qos: 1 });
          return true;
        } catch (e) { return false; }
      }
    };
    st.raw[name] = r;
    connectTimer = window.setTimeout(() => fail("connect timeout"), CONFIG.relayConnectMs);
    client.on("connect", () => {
      client.subscribe(topic, { qos: 1 }, (err) => {
        if (settled) return;
        if (err) { fail("subscribe error"); return; }
        settled = true;
        window.clearTimeout(connectTimer);
        r.open = true;
        logTransport("relay-" + name + "-open", topic);
        setPill(name, "active");
        if (onReady) onReady();
      });
    });
    client.on("message", (t, payload) => {
      if (t !== topic || r.closedByUs) return;
      let env;
      try { env = JSON.parse(dec.decode(payload)); } catch (e) { reject("relay-json"); return; }
      handleRaw(env, name);
    });
    client.on("error", (err) => {
      logTransport("relay-" + name + "-error", String(err && err.message || err).slice(0, 80));
      if (!settled) fail("error");
    });
    client.on("close", () => {
      if (r.closedByUs) return;
      r.open = false;
      logTransport("relay-" + name + "-close", "");
      if (!settled) { fail("closed"); return; }
      if (st.activeName === name && (st.phase === "playing" || st.phase === "resync" || st.phase === "final" || st.phase === "handshake")) {
        handleTransportLost(name, "relay closed");
      }
    });
  }

  function bindPeerConn(conn, creatorSide) {
    if (st.peerConn) { try { conn.close(); } catch (e) { /* ignore */ } return; }
    st.peerConn = conn;
    conn.on("open", () => {
      if (st.phase === "over" || st.phase === "void") return;
      st.raw.webrtc = {
        kind: "webrtc", name: "webrtc", open: true,
        send(json) { try { conn.send(json); return true; } catch (e) { return false; } }
      };
      setPill("webrtc", "active");
      logTransport("webrtc-open", creatorSide ? "accepted" : "connected");
      if (st.peerWaitTimer) { window.clearTimeout(st.peerWaitTimer); st.peerWaitTimer = null; }
      if (st.role === "P2") {
        if (!st.activeName) {
          chooseTransport("webrtc");
          startHandshake();
          sendHello();
        }
      }
    });
    conn.on("data", (d) => {
      let env = d;
      if (typeof d === "string") {
        try { env = JSON.parse(d); } catch (e) { reject("webrtc-json"); return; }
      }
      handleRaw(env, "webrtc");
    });
    const lost = (why) => {
      if (st.raw.webrtc) st.raw.webrtc.open = false;
      logTransport("webrtc-closed", why);
      if (st.activeName === "webrtc" && (st.phase === "playing" || st.phase === "resync" || st.phase === "final" || st.phase === "handshake")) {
        handleTransportLost("webrtc", why);
      }
    };
    conn.on("close", () => lost("data channel closed"));
    conn.on("error", (e) => lost("data channel error: " + String(e && e.message || e).slice(0, 60)));
  }

  function startPeer(creatorId) {
    if (!CONFIG.enablePeer || !window.Peer) {
      logTransport("webrtc-unavailable", CONFIG.enablePeer ? "PeerJS lib missing" : "disabled by config");
      st.peerFailed = true;
      return false;
    }
    const opts = {
      debug: 0,
      config: { iceServers: CONFIG.stun.map((url) => ({ urls: url })) }
    };
    try {
      if (creatorId) {
        st.peer = new window.Peer(creatorId, opts);
        st.peer.on("connection", (conn) => bindPeerConn(conn, true));
      } else {
        st.peer = new window.Peer(opts);
        st.peer.on("open", () => {
          if (st.phase !== "handshake" || st.activeName) return;
          try {
            const conn = st.peer.connect(creatorIdForJoin, { reliable: true });
            bindPeerConn(conn, false);
          } catch (e) {
            logTransport("webrtc-connect-error", String(e && e.message || e).slice(0, 60));
          }
        });
      }
      st.peer.on("error", (err) => {
        const msg = String(err && (err.type || err.message) || err).slice(0, 80);
        logTransport("webrtc-error", msg);
        if (st.role === "P1" && msg.indexOf("unavailable-id") >= 0) {
          voidMatch("Could not create the room (PeerJS id already in use). Try CREATE ROOM again.");
        }
      });
      return true;
    } catch (e) {
      logTransport("webrtc-start-failed", String(e && e.message || e).slice(0, 80));
      st.peerFailed = true;
      return false;
    }
  }

  let creatorIdForJoin = "";

  function chooseTransport(name) {
    if (!name) return;
    if (st.activeName && st.activeName !== name) return;
    st.activeName = name;
    setPill(name, "active");
    if (name === "webrtc") {
      closeRelay("emqx");
      closeRelay("hivemq");
      st.listeningRelays = false;
    } else {
      closePeer();
      const other = name === "emqx" ? "hivemq" : "emqx";
      closeRelay(other);
      st.listeningRelays = false;
    }
    if (name !== "webrtc") setPill("webrtc", "failed");
    setStatus("Connected on " + transportLabel(name) + ".");
  }

  function handleTransportLost(name, why) {
    if (st.phase === "over" || st.phase === "void" || st.phase === "lobby") return;
    logTransport("transport-lost", name + ": " + (why || ""));
    if (st.activeName !== name) return;
    if (st.phase === "handshake") {
      onHandshakeTransportLost(name);
      return;
    }
    if (st.phase === "final") {
      voidMatch("Connection lost before both sides confirmed the final hash. Match void - no winner.");
      return;
    }
    /* WebRTC failed -> relay 1 (EMQX); EMQX failed -> relay 2 (HiveMQ). */
    if (name === "webrtc") { beginResync("emqx"); return; }
    if (name === "emqx") { beginResync("hivemq"); return; }
    voidMatch("Connection lost and no relay is left. Match void - no winner.");
  }

  /* ================================================================== *
   * Handshake (create / join)
   * ================================================================== */
  const roomAlphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  function makeRoomCode() {
    const b = randomBytes(8);
    let s = "";
    for (let i = 0; i < 8; i += 1) s += roomAlphabet[b[i] % roomAlphabet.length];
    return s;
  }
  function parseInvite(text) {
    let s = String(text || "").trim();
    if (!s) return null;
    try {
      if (/^https?:\/\//i.test(s)) {
        const u = new URL(s);
        s = u.hash || "";
      } else if (s.indexOf("#") >= 0) {
        s = s.slice(s.indexOf("#"));
      }
    } catch (e) { return null; }
    s = s.replace(/^#/, "");
    const p = new URLSearchParams(s);
    const room = String(p.get("r") || "").trim().toUpperCase();
    const key = String(p.get("k") || "").trim();
    if (!/^[A-Z0-9]{6,12}$/.test(room)) return null;
    if (!/^[A-Za-z0-9_-]{32,128}$/.test(key)) return null;
    return { room, key };
  }
  function inviteLink(room, password) {
    let base;
    try {
      const u = new URL(location.href);
      u.hash = "";
      u.searchParams.delete("host");
      base = u.toString();
    } catch (e) {
      base = location.href.split("#")[0];
    }
    return base + "#r=" + room + "&k=" + password;
  }
  function showRoom(room, password) {
    const link = inviteLink(room, password);
    const rc = $("roomCode"); if (rc) rc.textContent = room;
    const il = $("inviteLink"); if (il) il.value = link;
    const rl = $("roleLabel"); if (rl) rl.textContent = st.role === "P1" ? "YOU ARE PLAYER 1" : "YOU ARE PLAYER 2";
    const lobby = $("lobbyPanel"); if (lobby) lobby.classList.add("hidden");
    const rp = $("roomPanel"); if (rp) rp.classList.remove("hidden");
  }

  function resetPeerPills() {
    setPill("webrtc", ""); setPill("emqx", ""); setPill("hivemq", "");
  }

  async function createRoom() {
    if (st.phase !== "lobby") return;
    try {
      st.role = "P1";
      st.mode = "B";
      st.room = makeRoomCode();
      st.password = b64u(randomBytes(32));
      st.key = deriveKey(st.room, st.password);
      makeSigningKeys();
      st.phase = "handshake";
      st.handshake = "waiting";
      st.myId = randomHex(8);
      try { history.replaceState(null, "", inviteLink(st.room, st.password)); } catch (e) { /* ignore */ }
      showRoom(st.room, st.password);
      resetPeerPills();
      uiMsg("lobbyMsg", "");
      setStatus("Room open. Send the invite link to the other player. Trying PeerJS Cloud for 5 seconds...");
      logTransport("room-created", st.room);
      const pid = peerIdFor(st.room, st.password);
      const peerOk = startPeer(pid);
      /* After 5 seconds without a direct connection, start listening on both
         public relays (in order: EMQX then HiveMQ). The creator stays on
         PeerJS too, so a later direct join can still use the fast path. */
      st.peerWaitTimer = window.setTimeout(() => {
        st.peerWaitTimer = null;
        if (st.phase !== "handshake" || st.activeName) return;
        st.listeningRelays = true;
        logTransport("webrtc-wait-timeout", "opening relays");
        openRelay("emqx", () => { if (st.phase === "handshake" && !st.activeName) setPill("emqx", "active"); }, () => setPill("emqx", "failed"));
        openRelay("hivemq", () => { if (st.phase === "handshake" && !st.activeName) setPill("hivemq", "active"); }, () => setPill("hivemq", "failed"));
      }, CONFIG.peerWaitMs);
      if (!peerOk) {
        /* WebRTC is not available at all: go straight to relay listeners. */
        if (st.peerWaitTimer) { window.clearTimeout(st.peerWaitTimer); st.peerWaitTimer = null; }
        st.listeningRelays = true;
        logTransport("webrtc-wait-timeout", "peer unavailable - opening relays");
        openRelay("emqx", () => { if (st.phase === "handshake" && !st.activeName) setPill("emqx", "active"); }, () => setPill("emqx", "failed"));
        openRelay("hivemq", () => { if (st.phase === "handshake" && !st.activeName) setPill("hivemq", "active"); }, () => setPill("hivemq", "failed"));
      }
    } catch (e) {
      st.phase = "lobby";
      uiMsg("lobbyMsg", "Could not create room: " + String(e && e.message || e), "err");
    }
  }

  async function joinFromInvite(text) {
    if (st.phase !== "lobby") return;
    const parsed = parseInvite(text);
    if (!parsed) { uiMsg("lobbyMsg", "That is not a valid invite link. It needs #r=ROOM&k=KEY from the other player.", "err"); return; }
    st.role = "P2";
    st.mode = "B";
    st.room = parsed.room;
    st.password = parsed.key;
    st.key = deriveKey(st.room, st.password);
    makeSigningKeys();
    st.phase = "handshake";
    st.handshake = "waiting";
    st.myId = randomHex(8);
    try { history.replaceState(null, "", inviteLink(st.room, st.password)); } catch (e) { /* ignore */ }
    showRoom(st.room, st.password);
    resetPeerPills();
    uiMsg("lobbyMsg", "");
    setStatus("Joining room " + st.room + ". Trying PeerJS WebRTC for up to 5 seconds...");
    logTransport("join-start", st.room);
    creatorIdForJoin = peerIdFor(st.room, st.password);
    const peerOk = startPeer(null);
    st.peerWaitTimer = window.setTimeout(() => {
      st.peerWaitTimer = null;
      if (st.phase !== "handshake" || st.activeName) return;
      logTransport("webrtc-wait-timeout", "moving to relay 1");
      setPill("webrtc", "failed");
      closePeer();
      st.peerFailed = true;
      startJoinRelay(0);
    }, CONFIG.peerWaitMs);
    if (!peerOk) {
      if (st.peerWaitTimer) { window.clearTimeout(st.peerWaitTimer); st.peerWaitTimer = null; }
      st.peerFailed = true;
      startJoinRelay(0);
    }
  }

  function startJoinRelay(index) {
    if (st.phase !== "handshake" || st.role !== "P2") return;
    const names = ["emqx", "hivemq"];
    if (index >= names.length) {
      uiMsg("statusText", "");
      voidMatch("Could not reach the other player. Both public relays failed. Check the invite link and try again.");
      return;
    }
    st.joinRelayIndex = index;
    st.joinRelayStartedAt = now();
    const name = names[index];
    st.activeName = null;
    closeRelay("emqx"); closeRelay("hivemq");
    st.activeName = name;
    setPill(name, "active");
    setStatus(index === 0 ? "PeerJS WebRTC was not up in 5 seconds. Connecting to relay 1 (EMQX)..."
      : "EMQX relay failed. Connecting to relay 2 (HiveMQ)...");
    openRelay(name, () => {
      if (st.phase !== "handshake" || st.activeName !== name) return;
      logTransport("relay-" + name + "-handshake", "sending hello");
      startHandshake();
      sendHello();
      st.joinRelayTimer = window.setTimeout(() => {
        if (st.phase !== "handshake" || st.activeName !== name) return;
        if (st.handshake === "waiting") {
          logTransport("relay-" + name + "-silent", "no host answer");
          closeRelay(name);
          startJoinRelay(index + 1);
        }
      }, CONFIG.joinRelayWaitMs);
    }, () => {
      if (st.phase !== "handshake") return;
      setPill(name, "failed");
      if (st.activeName === name) { st.activeName = null; startJoinRelay(index + 1); }
    });
  }

  function onHandshakeTransportLost(name) {
    if (st.role === "P2") {
      if (st.activeName === name) {
        st.activeName = null;
        closeRelay(name);
        if (st.handshakeTimer) { window.clearInterval(st.handshakeTimer); st.handshakeTimer = null; }
        st.handshake = "waiting";
        const next = name === "webrtc" ? 0 : name === "emqx" ? 1 : 2;
        if (next >= 2) voidMatch("Connection failed on both relays.");
        else startJoinRelay(next);
      }
      return;
    }
    /* Creator: keep waiting on PeerJS and both relays */
    if (st.role === "P1" && st.activeName === name) {
      st.activeName = null;
      st.handshake = "waiting";
      if (st.handshakeTimer) { window.clearInterval(st.handshakeTimer); st.handshakeTimer = null; }
      if (name === "webrtc") closePeer(); else closeRelay(name);
      for (const relay of ["emqx", "hivemq"]) {
        if (!st.raw[relay] || !st.raw[relay].open) {
          openRelay(relay, () => { if (st.phase === "handshake" && !st.activeName) setPill(relay, "active"); }, () => setPill(relay, "failed"));
        }
      }
      setStatus("Connection dropped before the match started. Waiting on the other channel...");
    }
  }

  function startHandshake() {
    if (st.handshakeTimer) return;
    st.handshakeTimer = window.setInterval(() => {
      if (st.phase !== "handshake") { window.clearInterval(st.handshakeTimer); st.handshakeTimer = null; return; }
      if (!st.activeName) return;
      if (st.role === "P2") {
        if (st.handshake === "waiting") sendActive("hello", { build: R.RULES_BUILD, rules: R.FINGERPRINT });
        else if (st.handshake === "ready") sendActive("ready", {});
      } else if (st.role === "P1") {
        if (st.handshake === "offer" && st.pendingSeed !== null) sendActive("offer", { seed: st.pendingSeed, build: R.RULES_BUILD, rules: R.FINGERPRINT });
        else if (st.handshake === "go" && st.pendingSeed !== null) sendActive("go", { seed: st.pendingSeed });
      }
    }, CONFIG.handshakeRetryMs);
  }
  function sendHello() {
    if (!st.activeName) return;
    sendActive("hello", { build: R.RULES_BUILD, rules: R.FINGERPRINT });
  }

  function checkBuild(data) {
    return data && data.build === R.RULES_BUILD && data.rules === R.FINGERPRINT;
  }

  function onHello(inner, data, sourceName) {
    if (st.role !== "P1" || st.phase !== "handshake") return;
    if (!hasOnlyKeys(data, ["build", "rules"])) { protocolViolation("Malformed handshake"); return; }
    if (!checkBuild(data)) {
      failHandshake("The other player has a different rules/build version (" + String(data.build) + " vs " + R.RULES_BUILD + ").", true);
      return;
    }
    if (!st.activeName) chooseTransport(sourceName);
    if (st.activeName !== sourceName) return;
    if (st.pendingSeed === null) {
      st.pendingSeed = randomBytes(4).reduce((a, b) => ((a * 256 + b) >>> 0), 0);
      logTransport("peer-hello", "role P2 via " + sourceName);
    }
    st.handshake = "offer";
    startHandshake();
    sendActive("offer", { seed: st.pendingSeed, build: R.RULES_BUILD, rules: R.FINGERPRINT });
  }

  function onOffer(inner, data, sourceName) {
    if (st.role !== "P2" || st.phase !== "handshake") return;
    if (!hasOnlyKeys(data, ["seed", "build", "rules"])) { protocolViolation("Malformed offer"); return; }
    if (typeof data.seed !== "number" || !Number.isInteger(data.seed) || data.seed < 0 || data.seed > 0xffffffff) { protocolViolation("Bad match seed"); return; }
    if (!checkBuild(data)) {
      failHandshake("The host has a different rules/build version (" + String(data.build) + " vs " + R.RULES_BUILD + ").", true);
      return;
    }
    if (!st.activeName) chooseTransport(sourceName);
    if (st.activeName !== sourceName) return;
    if (st.seed === null) st.seed = data.seed >>> 0;
    else if (st.seed !== (data.seed >>> 0)) { protocolViolation("Host changed the match seed"); return; }
    if (st.joinRelayTimer) { window.clearTimeout(st.joinRelayTimer); st.joinRelayTimer = null; }
    st.handshake = "ready";
    startHandshake();
    sendActive("ready", {});
    setStatus("Connected on " + transportLabel(st.activeName) + ". Waiting for the host to start the match...");
  }

  function onReady(data) {
    if (st.role !== "P1") return;
    if (!hasOnlyKeys(data, [])) { protocolViolation("Malformed ready"); return; }
    if (st.pendingSeed === null) return;
    const seed = st.pendingSeed;
    if (st.phase === "playing" && st.handshake === "go" && now() - st.startedAt < 3000) {
      /* go may have been lost; the host is already running the same seed */
      sendActive("go", { seed });
      return;
    }
    if (st.phase !== "handshake") return;
    if (st.handshake !== "go" && st.handshake !== "started") {
      st.handshake = "go";
      sendActive("go", { seed });
      startMatch(seed);
    } else if (st.handshake === "go") {
      sendActive("go", { seed });
    }
  }

  function onGo(data) {
    if (st.role !== "P2" || st.phase !== "handshake") return;
    if (!hasOnlyKeys(data, ["seed"])) { protocolViolation("Malformed go"); return; }
    if (typeof data.seed !== "number" || st.seed === null || data.seed >>> 0 !== st.seed) { protocolViolation("Bad seed in go"); return; }
    st.handshake = "started";
    if (st.handshakeTimer) { window.clearInterval(st.handshakeTimer); st.handshakeTimer = null; }
    startMatch(st.seed);
  }

  function failHandshake(message, terminal) {
    clearTimers();
    closeAllRaw();
    if (terminal) voidMatch(message);
    else { st.phase = "lobby"; uiMsg("lobbyMsg", message, "err"); }
  }

  /* ================================================================== *
   * Match start + fixed-step loop
   * ================================================================== */
  function setGameNames() {
    const p1 = document.querySelector(".fighter.p1 .pname");
    const p2 = document.querySelector(".fighter.p2 .pname");
    if (p1) p1.textContent = st.role === "P1" ? "P1 · BLUE · YOU" : "P1 · BLUE · RIVAL";
    if (p2) p2.textContent = st.role === "P2" ? "P2 · RED · YOU" : "P2 · RED · RIVAL";
  }

  function startMatch(seed) {
    if (st.phase === "over" || st.phase === "void") return;
    st.seed = seed >>> 0;
    st.phase = "playing";
    st.startedAt = now();
    st.duel = R.createDuel(st.seed);
    st.tick = 0;
    st.inputs = { P1: new Map(), P2: new Map() };
    st.snapshots = new Map();
    st.localHashes = new Map();
    st.pendingHashes = new Map();
    st.generatedUpTo = -1;
    st.sentUpTo = -1;
    st.inputSeq = 0;
    st.peerInputSeq = 0;
    st.myCommit = new Map();
    st.sentCommit = new Set();
    st.peerCommit = new Map();
    st.revealedBatches = new Set();
    st.peerRevealed = new Set();
    st.lastInputSendAt = 0;
    st.hashChecks = 0;
    st.hashMismatch = null;
    st.desyncLog = null;
    st.lastHashOkTick = -1;
    st.lastRecvAt = now();
    st.lastHbAt = now();
    st.accum = 0;
    st.lastFrame = now();
    st.fx = [];
    st.latestHash = null;
    st.winner = null;
    st.voidReason = "";
    st.finalPeer = null;
    st.finalLocal = null;
    st.finalSentAt = 0;
    st.finalTries = 0;
    st.resync = null;
    st.seenMids = new Set();
    st.rejectCount = 0;
    st.rejectReasons = {};
    st.sentKinds = {};
    st.recvTail = [];
    st.rateSend = [];
    st.rateIn = [];
    if (st.handshakeTimer) { window.clearInterval(st.handshakeTimer); st.handshakeTimer = null; }
    if (st.joinRelayTimer) { window.clearTimeout(st.joinRelayTimer); st.joinRelayTimer = null; }
    if (st.peerWaitTimer) { window.clearTimeout(st.peerWaitTimer); st.peerWaitTimer = null; }
    closeUnusedTransports();
    const lobby = $("lobbyPanel"); if (lobby) lobby.classList.add("hidden");
    const room = $("roomPanel"); if (room) room.classList.add("hidden");
    const game = $("gameWrap"); if (game) game.classList.remove("hidden");
    const overlay = $("resultOverlay"); if (overlay) overlay.classList.add("hidden");
    setGameNames();
    setPill(st.activeName, "active");
    setStatus(modeLabel() + " · live via " + transportLabel(st.activeName) + ". Seed " + st.seed + " · signed key handshake · commit-reveal inputs.");
    logTransport("match-start", "mode=B seed=" + st.seed + " via " + st.activeName + " pk=" + String(st.myPk).slice(0, 10));
    /* Initial snapshot and hash at tick 0 (verifies both sides built the same state) */
    const h0 = R.hashState(st.duel);
    st.snapshots.set(0, { state: R.cloneState(st.duel), hash: h0 });
    st.localHashes.set(0, h0);
    st.latestHash = { tick: 0, hash: h0 };
    if (st.pendingHashes.has(0)) checkPeerHash(0, st.pendingHashes.get(0));
    /* Initial input lead and first packets */
    ensureOwnInputs();
    flushInputBatches();
    if (!st.raf) st.raf = window.requestAnimationFrame(frame);
    if (!st.hbTimer) {
      st.hbTimer = window.setInterval(() => {
        if (st.phase === "over" || st.phase === "void") return;
        if (!st.activeName) return;
        const t = now();
        if (st.phase === "playing" || st.phase === "final") {
          if (t - st.lastHbAt >= 1000) { st.lastHbAt = t; sendActive("hb", {}); }
          if (t - st.lastRecvAt > CONFIG.peerSilenceMs) {
            logTransport("heartbeat-timeout", st.activeName);
            handleTransportLost(st.activeName, "no messages from peer");
          }
        }
      }, 250);
    }
    draw();
    updateHud();
  }

  function closeUnusedTransports() {
    if (st.activeName === "webrtc") {
      closeRelay("emqx"); closeRelay("hivemq");
    } else if (st.activeName === "emqx") {
      closePeer(); closeRelay("hivemq");
    } else if (st.activeName === "hivemq") {
      closePeer(); closeRelay("emqx");
    }
  }

  function normalizeAimVec(ax, ay) {
    const len = Math.hypot(ax, ay);
    if (!(len > 0)) return { ax: 1000, ay: 0 };
    let x = Math.round(ax / len * 1000);
    let y = Math.round(ay / len * 1000);
    x = Math.max(-1000, Math.min(1000, x));
    y = Math.max(-1000, Math.min(1000, y));
    if (x === 0 && y === 0) x = 1000;
    if (x * x + y * y > 1000200) {
      /* Slight rounding overshoot: scale down to stay inside the rule limit. */
      x = Math.trunc(x * 0.99);
      y = Math.trunc(y * 0.99);
      if (x === 0 && y === 0) x = 990;
    }
    return { ax: x, ay: y };
  }

  function buildOwnInput(tick) {
    const swBits = R.INPUT.NEXT | R.INPUT.SW1 | R.INPUT.SW2 | R.INPUT.SW3;
    const sw = st.edge.sw || 0;
    const bits = (st.keys.left ? R.INPUT.LEFT : 0) | (st.keys.right ? R.INPUT.RIGHT : 0)
      | (st.edge.jump ? R.INPUT.JUMP : 0) | (st.edge.dash ? R.INPUT.DASH : 0)
      | (st.keys.fire ? R.INPUT.FIRE : 0) | (sw & swBits);
    st.edge.jump = false; st.edge.dash = false; st.edge.sw = 0;
    const duel = st.duel;
    const me = st.role === "P1" ? duel.p1 : duel.p2;
    const other = st.role === "P1" ? duel.p2 : duel.p1;
    let ax, ay;
    if (st.mouse.moved && st.mouse.inside) {
      const dx = st.mouse.x - me.x / R.SCALE;
      const dy = st.mouse.y - (me.y / R.SCALE - R.DUEL.bodyHeight / 2);
      const n = normalizeAimVec(dx, dy);
      ax = n.ax; ay = n.ay;
    } else {
      const dir = other.x >= me.x ? 1 : -1;
      ax = dir * 1000; ay = 0;
    }
    let packed = [tick, bits, ax, ay];
    if (!R.validatePackedInput(packed).ok) packed = [tick, 0, 1000, 0];
    return packed;
  }

  function ensureOwnInputs() {
    if (!st.duel || st.phase !== "playing") return;
    const mine = st.inputs[st.role];
    const limit = Math.min(R.MAX_TICKS - 1, st.tick + R.INPUT_DELAY - 1);
    while (st.generatedUpTo < limit) {
      const t = st.generatedUpTo + 1;
      if (!mine.has(t)) mine.set(t, buildOwnInput(t));
      st.generatedUpTo = t;
    }
  }

  /* ================================================================== *
   * Commit -> reveal input schedule
   *
   * Inputs are generated in batches of R.INPUT_BATCH ticks ahead of the
   * simulation. For batch b we first send commit = H(room|role|seed|batch|
   * salt|inputs). Once BOTH commits are stored, each side sends the inputs
   * plus the salt; the receiver recomputes the hash and voids on mismatch.
   * Commits and reveals ride in the same "in" packet at about one packet
   * per batch (6/s), so the free relay rate budget is kept. A lost packet
   * is healed by recent reveals being repeated in every later packet.
   * ================================================================== */
  function batchTicks(b) {
    const start = b * R.INPUT_BATCH;
    const end = Math.min(R.MAX_TICKS - 1, start + R.INPUT_BATCH - 1);
    return { start, end, count: end - start + 1 };
  }
  function commitHashFor(role, b, salt, arr) {
    const material = "flonline-commit-v1|" + st.room + "|" + role + "|" + st.seed + "|" + b + "|" + salt + "|" + JSON.stringify(arr);
    return hex(nacl.hash(enc.encode(material)).slice(0, 8));
  }
  function batchArrayFromMap(map, b) {
    const t = batchTicks(b);
    const arr = [];
    for (let i = t.start; i <= t.end; i += 1) {
      const p = map.get(i);
      if (!p) return null;
      arr.push(p);
    }
    return arr;
  }

  function ensureOwnCommits() {
    if (!st.duel || st.phase !== "playing" || st.seed === null) return;
    const mine = st.inputs[st.role];
    const last = Math.floor(Math.min(R.MAX_TICKS - 1, st.generatedUpTo) / R.INPUT_BATCH);
    for (let b = 0; b <= last; b += 1) {
      if (st.myCommit.has(b)) continue;
      const arr = batchArrayFromMap(mine, b);
      if (!arr) continue;
      const salt = randomHex(16);
      st.myCommit.set(b, { hash: commitHashFor(st.role, b, salt, arr), salt });
    }
  }

  function flushInputBatches(force) {
    if (st.phase !== "playing" || !st.activeName || !st.duel || st.seed === null) return;
    ensureOwnCommits();
    const mine = st.inputs[st.role];
    const newCommits = [];
    for (const b of st.myCommit.keys()) if (!st.sentCommit.has(b)) newCommits.push(b);
    newCommits.sort((a, b) => a - b);
    const eligible = [];
    for (const b of st.myCommit.keys()) if (st.peerCommit.has(b) && !st.revealedBatches.has(b)) eligible.push(b);
    eligible.sort((a, b) => a - b);

    const curTick = st.duel.tick;
    const curBatch = Math.floor(curTick / R.INPUT_BATCH);
    const stalled = !st.inputs.P1.get(curTick) || !st.inputs.P2.get(curTick);
    const curEligible = eligible.indexOf(curBatch) >= 0;
    const dueRetry = stalled && now() - st.lastInputSendAt >= 180;
    const wantScheduled = newCommits.length > 0;
    if (!wantScheduled && !curEligible && !dueRetry && !force) return;

    let revealChoice = [];
    if (eligible.length) {
      if (curEligible) revealChoice = [curBatch];
      else if (wantScheduled || force) revealChoice = eligible.slice(0, 1);
      else if (dueRetry) revealChoice = eligible.slice(0, 2);
    }
    let repeats = [];
    if (st.revealedBatches.size) {
      repeats = Array.from(st.revealedBatches).sort((a, b) => a - b).slice(-2)
        .filter((b) => revealChoice.indexOf(b) < 0);
      if (!dueRetry && !wantScheduled && revealChoice.length === 0) repeats = [];
    }
    /* At most two reveal batches (20 ticks) + 8 commitments fit the
       1500-byte envelope limit with the Ed25519 key and signature. */
    while (revealChoice.length + repeats.length > 2) repeats.shift();
    const revealBatches = revealChoice.concat(repeats);

    /* Commits ride before reveals. Every unrevealed commit is repeated so a
       lost commit packet is healed by the next stalled retry. */
    const c = [];
    const seen = new Set();
    const addCommit = (b) => {
      if (seen.has(b)) return;
      const cm = st.myCommit.get(b);
      if (!cm) return;
      seen.add(b);
      c.push([b, cm.hash]);
    };
    for (const b of revealBatches) addCommit(b);
    for (const b of newCommits) addCommit(b);
    for (const b of Array.from(st.myCommit.keys()).sort((a, b) => a - b)) {
      if (!st.revealedBatches.has(b)) addCommit(b);
    }
    if (c.length > 8) { reject("commit-overflow"); return; }

    const r = [];
    let tickTotal = 0;
    for (const b of revealBatches) {
      const cm = st.myCommit.get(b);
      const arr = batchArrayFromMap(mine, b);
      if (!cm || !arr) return;
      tickTotal += arr.length;
      if (tickTotal > 20) { reject("reveal-overflow"); return; }
      r.push([b, cm.salt, arr]);
    }
    const data = { c, r, s: st.inputSeq + 1 };
    if (st.latestHash) data.h = [st.latestHash.tick, st.latestHash.hash];
    if (!sendActive("in", data)) return;
    st.inputSeq += 1;
    st.lastInputSendAt = now();
    for (const b of newCommits) st.sentCommit.add(b);
    for (const b of revealChoice) st.revealedBatches.add(b);
  }

  let rafRunning = false;

  function frame(ts) {
    st.raf = window.requestAnimationFrame(frame);
    if (!st.lastFrame) st.lastFrame = ts;
    const dt = Math.min(0.1, Math.max(0, (ts - st.lastFrame) / 1000));
    st.lastFrame = ts;
    if (st.duel && st.phase === "playing") {
      st.accum += dt;
      let steps = 0;
      while (st.accum >= 1 / R.TICK_RATE && steps < 4) {
        if (!tryStep()) break;
        st.accum -= 1 / R.TICK_RATE;
        steps += 1;
      }
      if (steps === 4) st.accum = Math.min(st.accum, 1 / R.TICK_RATE);
      /* Retries/eligible reveals can become ready without a new step. */
      flushInputBatches();
    }
    draw();
    updateHud();
  }

  function tryStep() {
    if (!st.duel || st.phase !== "playing" || st.resync) return false;
    ensureOwnInputs();
    const t = st.duel.tick;
    const p1 = st.inputs.P1.get(t);
    const p2 = st.inputs.P2.get(t);
    if (!p1 || !p2) { flushInputBatches(); return false; }
    const events = R.stepDuel(st.duel, R.unpackInput(p1), R.unpackInput(p2));
    st.tick = st.duel.tick;
    for (const ev of events) addEventFx(ev);
    /* New own inputs can now be generated ahead */
    ensureOwnInputs();
    /* State hash at every HASH_EVERY ticks (0 was already sent at start) */
    if (st.tick > 0 && st.tick % R.HASH_EVERY === 0) {
      const h = R.hashState(st.duel);
      st.snapshots.set(st.tick, { state: R.cloneState(st.duel), hash: h });
      st.localHashes.set(st.tick, h);
      /* Hash rides on the next input packet (and every packet after it),
         so no extra relay message is needed to keep the 10 msg/s budget. */
      st.latestHash = { tick: st.tick, hash: h };
      if (st.pendingHashes.has(st.tick)) checkPeerHash(st.tick, st.pendingHashes.get(st.tick));
      trimSnapshots();
    }
    flushInputBatches();
    if (st.duel.over) { onLocalOver(); return false; }
    return true;
  }

  function trimSnapshots() {
    const keepAfter = Math.max(0, st.tick - R.HASH_EVERY * 12);
    for (const k of st.snapshots.keys()) if (k < keepAfter) st.snapshots.delete(k);
    for (const k of st.localHashes.keys()) if (k < keepAfter) st.localHashes.delete(k);
    for (const k of st.pendingHashes.keys()) if (k < st.tick) st.pendingHashes.delete(k);
  }

  const P1_COLOR = "#3fa9ff";            /* campaign hero side: blue */
  const P2_COLOR = "#ff3b4e";            /* campaign enemy side: red */
  function fighterColor(id) { return id === 1 ? P1_COLOR : P2_COLOR; }

  function addEventFx(ev) {
    const t = now();
    const push = (obj, seconds) => { obj.max = seconds; obj.expires = t + seconds * 1000; st.fx.push(obj); };
    const px = (v) => v / R.SCALE;
    if (ev.type === "shot") push({ type: "shot", x: px(ev.x), y: px(ev.y), x2: px(ev.x2), y2: px(ev.y2), color: ev.tone || fighterColor(ev.id) }, 0.09);
    else if (ev.type === "hit") push({ type: "hit", x: px(ev.x), y: px(ev.y), color: ev.weak ? "#fff2a8" : (ev.tone || "#ffd166") }, 0.22);
    else if (ev.type === "boom") push({ type: "ring", x: px(ev.x), y: px(ev.y), color: ev.tone || "#ff7a30" }, 0.3);
    else if (ev.type === "poison") push({ type: "hit", x: px(ev.id === 1 ? st.duel.p1.x : st.duel.p2.x), y: px((ev.id === 1 ? st.duel.p1.y : st.duel.p2.y) - 20 * R.SCALE), color: "#8dff5a" }, 0.22);
    else if (ev.type === "kill") push({ type: "kill", x: ev.id === 1 ? st.duel.p2.x / R.SCALE : st.duel.p1.x / R.SCALE, y: 430, color: fighterColor(ev.id) }, 0.4);
    else if (ev.type === "roundReset") push({ type: "ring", x: 480, y: 270, color: "#ffd166" }, 0.5);
    else if (ev.type === "dash") push({ type: "dash", x: ev.id === 1 ? st.duel.p1.x / R.SCALE : st.duel.p2.x / R.SCALE, y: ev.id === 1 ? st.duel.p1.y / R.SCALE : st.duel.p2.y / R.SCALE, color: fighterColor(ev.id) }, 0.18);
    else if (ev.type === "switch") push({ type: "ring", x: ev.id === 1 ? st.duel.p1.x / R.SCALE : st.duel.p2.x / R.SCALE, y: ev.id === 1 ? st.duel.p1.y / R.SCALE - 24 : st.duel.p2.y / R.SCALE - 24, color: R.WEAPONS[ev.weapon] ? R.WEAPONS[ev.weapon].tone : "#ffd166" }, 0.16);
    if (st.fx.length > 160) st.fx.splice(0, st.fx.length - 160);
  }

  /* ================================================================== *
   * Input / hash / final messages
   * ================================================================== */
  function samePacked(a, b) {
    return a[0] === b[0] && a[1] === b[1] && a[2] === b[2] && a[3] === b[3];
  }

  function onInputs(role, data) {
    if (st.phase === "over" || st.phase === "void") return;
    /* "go" may arrive after the host's first commit packet on a relay; that
       early packet is ignored and the commit is repeated later. */
    if (!st.duel || st.seed === null) return;
    const plain = data && typeof data === "object" && !Array.isArray(data) && hasOnlyKeys(data, ["c", "r", "s"]);
    const withHash = data && typeof data === "object" && !Array.isArray(data) && hasOnlyKeys(data, ["c", "r", "s", "h"]);
    if ((!plain && !withHash) || !Array.isArray(data.c) || !Array.isArray(data.r)) { protocolViolation("Malformed input packet"); return; }
    if (data.c.length > 8 || data.r.length > 2) { protocolViolation("Input packet size rejected"); return; }
    if (typeof data.s !== "number" || !Number.isInteger(data.s) || data.s < 1 || data.s > 1000000000) {
      protocolViolation("Bad input sequence number"); return;
    }
    if (role === "P1" && st.role === "P1") { protocolViolation("Peer claimed my role"); return; }
    if (role === "P2" && st.role === "P2") { protocolViolation("Peer claimed my role"); return; }
    if (!st.myCommit || st.myCommit.size === 0) { protocolViolation("Input packet before local commitment"); return; }
    /* Monotonic input packet sequence; replays/out-of-order/too-fast fail. */
    if (data.s <= st.peerInputSeq) { protocolViolation("Repeated or out-of-order input sequence"); return; }
    if (data.s > st.peerInputSeq + 1000) { protocolViolation("Input sequence too far ahead"); return; }
    st.peerInputSeq = data.s;
    const maxBatch = Math.ceil(R.MAX_TICKS / R.INPUT_BATCH) - 1;

    /* 1) Commitments first. They lock the peer's inputs for each batch. */
    for (const entry of data.c) {
      if (!Array.isArray(entry) || entry.length !== 2) { protocolViolation("Malformed commitment"); return; }
      const b = entry[0], hash = entry[1];
      if (!Number.isInteger(b) || b < 0 || b > maxBatch) { protocolViolation("Commitment batch out of range"); return; }
      if (typeof hash !== "string" || !HASH_RE.test(hash)) { protocolViolation("Malformed commitment hash"); return; }
      const prev = st.peerCommit.get(b);
      if (prev !== undefined && prev !== hash) { protocolViolation("Conflicting commitment for batch " + b); return; }
      st.peerCommit.set(b, hash);
    }

    /* 2) Reveals. A reveal is accepted only for a batch that has BOTH
       commitments, and only when H(salt|inputs) equals the peer's commit. */
    let totalTicks = 0;
    for (const entry of data.r) {
      if (!Array.isArray(entry) || entry.length !== 3) { protocolViolation("Malformed reveal"); return; }
      const b = entry[0], salt = entry[1], arr = entry[2];
      if (!Number.isInteger(b) || b < 0 || b > maxBatch) { protocolViolation("Reveal batch out of range"); return; }
      if (typeof salt !== "string" || !/^[0-9a-f]{32}$/.test(salt)) { protocolViolation("Malformed reveal salt"); return; }
      if (!Array.isArray(arr)) { protocolViolation("Malformed reveal inputs"); return; }
      const bt = batchTicks(b);
      if (arr.length !== bt.count) { protocolViolation("Reveal batch size mismatch"); return; }
      if (!st.peerCommit.has(b)) { protocolViolation("Reveal before commitment"); return; }
      if (!st.myCommit.has(b)) { protocolViolation("Reveal before both commitments"); return; }
      totalTicks += arr.length;
      if (totalTicks > 20) { protocolViolation("Revealed inputs exceed packet limit"); return; }
      for (let i = 0; i < arr.length; i += 1) {
        const check = R.validatePackedInput(arr[i]);
        if (!check.ok) { protocolViolation("Illegal input rejected: " + check.error); return; }
        if (arr[i][0] !== bt.start + i) { protocolViolation("Reveal tick mismatch"); return; }
      }
      const expect = commitHashFor(role, b, salt, arr);
      if (expect !== st.peerCommit.get(b)) { protocolViolation("Reveal does not match its commitment for batch " + b); return; }
      const map = st.inputs[role];
      if (st.peerRevealed.has(b)) {
        for (let i = 0; i < arr.length; i += 1) {
          const existing = map.get(bt.start + i);
          if (!existing || !samePacked(existing, arr[i])) { protocolViolation("Conflicting repeated reveal for batch " + b); return; }
        }
        continue;
      }
      if (arr[arr.length - 1][0] > st.duel.tick + R.INPUT_DELAY + 120) {
        protocolViolation("Revealed input tick too far ahead"); return;
      }
      for (let i = 0; i < arr.length; i += 1) {
        const tick = bt.start + i;
        const existing = map.get(tick);
        if (existing) {
          if (!samePacked(existing, arr[i])) { protocolViolation("Reveal conflicts with stored input for tick " + tick); return; }
          continue;
        }
        if (tick < st.duel.tick) { protocolViolation("Reveal for an already consumed tick"); return; }
        map.set(tick, arr[i]);
      }
      st.peerRevealed.add(b);
    }

    if (withHash) {
      if (!Array.isArray(data.h) || data.h.length !== 2 || typeof data.h[0] !== "number" || !Number.isInteger(data.h[0]) ||
          data.h[0] < 0 || data.h[0] > R.MAX_TICKS || data.h[0] % R.HASH_EVERY !== 0 ||
          typeof data.h[1] !== "string" || !HASH_RE.test(data.h[1])) {
        protocolViolation("Malformed piggyback state hash"); return;
      }
      onHash(role, { tick: data.h[0], hash: data.h[1] });
    }
    flushInputBatches();
  }

  function onHash(role, data) {
    if (st.phase === "over" || st.phase === "void") return;
    if (!hasOnlyKeys(data, ["tick", "hash"]) || typeof data.hash !== "string" || !HASH_RE.test(data.hash)) { protocolViolation("Malformed state hash"); return; }
    const tick = data.tick;
    if (typeof tick !== "number" || !Number.isInteger(tick) || tick < 0 || tick > R.MAX_TICKS || tick % R.HASH_EVERY !== 0) {
      protocolViolation("Bad state hash tick"); return;
    }
    if (st.tick >= tick) {
      checkPeerHash(tick, data.hash);
      return;
    }
    if (st.pendingHashes.has(tick) && st.pendingHashes.get(tick) !== data.hash) { protocolViolation("Conflicting repeated state hash"); return; }
    st.pendingHashes.set(tick, data.hash);
    if (st.pendingHashes.size > 600) { const k = st.pendingHashes.keys().next().value; st.pendingHashes.delete(k); }
  }

  function recentInputs(tick) {
    const out = { P1: [], P2: [] };
    const from = Math.max(0, tick - 4);
    const to = Math.min(R.MAX_TICKS - 1, tick + 2);
    for (const role of ["P1", "P2"]) {
      for (let t = from; t <= to; t += 1) {
        const p = st.inputs[role].get(t);
        if (p) out[role].push(p);
      }
    }
    return out;
  }

  /* Save a short desync log (seed, tick, both hashes, nearby inputs) in
     localStorage so a mismatch can be diagnosed later. It contains no
     room password or private key. */
  function saveDesyncLog(kind, tick, localHash, peerHash) {
    const entry = {
      at: new Date().toISOString(),
      kind: kind || "state",
      room: st.room,
      role: st.role,
      seed: st.seed,
      tick,
      localHash,
      peerHash,
      rules: R.FINGERPRINT,
      build: R.RULES_BUILD,
      lastInputs: recentInputs(tick)
    };
    st.desyncLog = entry;
    try { window.localStorage.setItem("fl3:onlineDesync", JSON.stringify(entry)); } catch (e) { /* storage can fail */ }
    logTransport("desync-saved", (kind || "state") + " tick=" + tick);
    return entry;
  }

  function recordHashMismatch(kind, tick, localHash, peerHash) {
    st.hashMismatch = { tick, local: localHash, peer: peerHash };
    saveDesyncLog(kind, tick, localHash, peerHash);
  }

  function checkPeerHash(tick, peerHash) {
    st.pendingHashes.delete(tick);
    const local = st.localHashes.get(tick);
    if (!local) { protocolViolation("Hash for a tick that was not computed"); return; }
    if (peerHash !== local) {
      recordHashMismatch("state", tick, local, peerHash);
      voidMatch("State hashes did not match at tick " + tick + " (" + local.slice(0, 8) + " vs " + peerHash.slice(0, 8) + ").");
      return;
    }
    st.hashChecks += 1;
    st.lastHashOkTick = tick;
  }

  function onLocalOver() {
    if (st.phase === "over" || st.phase === "void" || st.finalLocal) return;
    st.phase = "final";
    st.finalLocal = {
      tick: st.duel.tick,
      hash: R.hashState(st.duel),
      winner: st.duel.winner,
      reason: st.duel.reason
    };
    st.finalSentAt = now();
    st.finalTries = 0;
    sendActive("final", st.finalLocal);
    setStatus("Match over. Waiting for both sides to confirm the final state hash...");
    if (!st.finalTimer) {
      st.finalTimer = window.setInterval(() => {
        if (st.phase !== "final") { window.clearInterval(st.finalTimer); st.finalTimer = null; return; }
        if (st.finalPeer) { compareFinal(); return; }
        st.finalTries += 1;
        if (st.finalTries > 10) {
          voidMatch("The other player did not confirm the final state hash. Match void - no winner.");
          return;
        }
        sendActive("final", st.finalLocal);
      }, 500);
    }
    if (st.finalPeer) compareFinal();
  }

  function onFinal(role, data) {
    if (st.phase === "over" || st.phase === "void") return;
    if (!hasOnlyKeys(data, ["tick", "hash", "winner", "reason"])) { protocolViolation("Malformed final result"); return; }
    if (typeof data.tick !== "number" || !Number.isInteger(data.tick) || data.tick < 1 || data.tick > R.MAX_TICKS) { protocolViolation("Bad final tick"); return; }
    if (typeof data.hash !== "string" || !HASH_RE.test(data.hash)) { protocolViolation("Bad final hash"); return; }
    if (data.winner !== 0 && data.winner !== 1 && data.winner !== 2) { protocolViolation("Bad final winner"); return; }
    if (data.reason !== "kills" && data.reason !== "time") { protocolViolation("Bad final reason"); return; }
    if (st.finalPeer) {
      if (st.finalPeer.tick !== data.tick || st.finalPeer.hash !== data.hash || st.finalPeer.winner !== data.winner || st.finalPeer.reason !== data.reason) {
        protocolViolation("Conflicting repeated final result");
      }
      return;
    }
    st.finalPeer = { tick: data.tick, hash: data.hash, winner: data.winner, reason: data.reason };
    if (st.phase === "final") compareFinal();
    else {
      /* We have not reached the end yet. In lockstep the peer reaches it at
         almost the same moment; give the remaining in-flight inputs 1.5 s. */
      st.finalCheckTimer = later(() => {
        if (st.phase !== "final" && st.phase !== "over" && st.phase !== "void") {
          voidMatch("The other player sent a final result for a different game state. Match void - no winner.");
        }
      }, 1500);
    }
  }

  function compareFinal() {
    if (st.phase !== "final" || !st.finalLocal || !st.finalPeer) return;
    const a = st.finalLocal, b = st.finalPeer;
    if (a.tick !== b.tick || a.hash !== b.hash || a.winner !== b.winner || a.reason !== b.reason) {
      recordHashMismatch("final", a.tick, a.hash, b.hash);
      voidMatch("Final state hashes did not match (" + a.hash.slice(0, 8) + " vs " + b.hash.slice(0, 8) + "). Match void - no winner.");
      return;
    }
    finishMatch(a);
  }

  /* ================================================================== *
   * Resync after a transport drop (WebRTC -> EMQX -> HiveMQ)
   * ================================================================== */
  function snapshotHashAt(tick) {
    const s = st.snapshots.get(tick);
    if (!s) return null;
    return s.hash;
  }

  function beginResync(targetName) {
    if (st.phase === "over" || st.phase === "void") return;
    if (targetName !== "emqx" && targetName !== "hivemq") {
      voidMatch("Connection lost and no relay is left. Match void - no winner.");
      return;
    }
    logTransport("resync-start", targetName);
    st.phase = "resync";
    st.activeName = targetName;
    if (st.resync && st.resync.timer) window.clearInterval(st.resync.timer);
    if (st.resync && st.resync.histTimer) window.clearInterval(st.resync.histTimer);
    st.resync = {
      target: targetName, stage: "sync", startedAt: now(),
      mySync: null, peerSync: null, base: null, myBaseHash: null, peerBaseHash: null,
      sentBase: false, gotBase: false, histStarted: false, histQueue: [], histIndex: 0,
      ownDone: false, peerDone: false, peerResume: false, sentResume: false,
      timer: null, histTimer: null, finished: false
    };
    closePeer(); closeRelay("emqx"); closeRelay("hivemq"); closeRelay("webrtc");
    setPill("webrtc", "failed");
    setPill(targetName, "active");
    setStatus("Connection lost. Moving to " + transportLabel(targetName) + " and checking the last state hash...");
    openRelay(targetName, () => {
      if (st.phase !== "resync" || !st.resync || st.activeName !== targetName) return;
      logTransport("resync-relay-open", targetName);
      st.resync.startedAt = now();
      st.resync.timer = window.setInterval(resyncTick, CONFIG.relayRetryMs);
      resyncTick();
    }, () => {
      if (st.phase !== "resync" || !st.resync) return;
      const next = targetName === "emqx" ? "hivemq" : null;
      if (!next) voidMatch("Connection lost and relay 2 also failed. Match void - no winner.");
      else beginResync(next);
    });
    /* If opening the relay hangs, openRelay's timeout calls onFail above. */
  }

  function resyncTick() {
    const rs = st.resync;
    if (!rs || st.phase !== "resync" || rs.finished) return;
    if (now() - rs.startedAt > CONFIG.resyncTimeoutMs) {
      const next = st.activeName === "emqx" ? "hivemq" : null;
      if (next) beginResync(next);
      else voidMatch("Reconnect timed out. Match void - no winner.");
      return;
    }
    const raw = st.raw[st.activeName];
    if (!raw || !raw.open) return;
    if (rs.stage === "sync") {
      if (!rs.mySync) {
        const cp = Math.floor(st.duel.tick / R.HASH_EVERY) * R.HASH_EVERY;
        rs.mySync = { tick: st.duel.tick, cpTick: cp };
      }
      sendActive("sync", rs.mySync);
      if (rs.mySync && rs.peerSync) computeResyncBase();
    } else if (rs.stage === "base") {
      /* Keep sending our tick/cpTick while in base: the peer may have
         entered resync later and still needs it to compute the base. */
      sendActive("sync", rs.mySync);
      if (!rs.sentBase) sendBaseCheck();
      else sendActive("syncBase", { base: rs.base, hash: rs.myBaseHash });
    } else if (rs.stage === "hist") {
      if (rs.ownDone && !rs.peerDone) sendActive("histDone", { base: rs.base });
      if (rs.ownDone && rs.peerDone && !rs.peerResume) { rs.sentResume = true; sendActive("resume", { base: rs.base }); }
      if (rs.peerResume && rs.ownDone && rs.peerDone) finalizeResync();
    } else if (rs.stage === "wait") {
      if (rs.ownDone && rs.peerDone && !rs.peerResume) { rs.sentResume = true; sendActive("resume", { base: rs.base }); }
      if (rs.peerResume && rs.ownDone && rs.peerDone) finalizeResync();
    }
  }

  function computeResyncBase() {
    const rs = st.resync;
    if (!rs || rs.base !== null || !rs.mySync || !rs.peerSync) return;
    const base = Math.min(rs.mySync.cpTick, rs.peerSync.cpTick);
    if (!Number.isInteger(base) || base < 0 || base % R.HASH_EVERY !== 0) { protocolViolation("Bad resync base"); return; }
    const own = snapshotHashAt(base);
    if (!own) { voidMatch("Cannot verify state hash for reconnect (checkpoint " + base + " missing). Match void - no winner."); return; }
    rs.base = base;
    rs.myBaseHash = own;
    rs.stage = "base";
    sendBaseCheck();
    if (rs.earlyBase) { const early = rs.earlyBase; rs.earlyBase = null; processPeerBaseCheck(early); }
  }

  function processPeerBaseCheck(data) {
    const rs = st.resync;
    if (!rs || rs.base === null) return;
    if (typeof data.base !== "number" || data.base !== rs.base) { protocolViolation("Resync base mismatch"); return; }
    if (typeof data.hash !== "string" || !HASH_RE.test(data.hash)) { protocolViolation("Malformed resync hash"); return; }
    const own = snapshotHashAt(rs.base);
    if (!own) { voidMatch("Cannot verify state hash for reconnect. Match void - no winner."); return; }
    if (data.hash !== own) {
      recordHashMismatch("resync", rs.base, own, data.hash);
      voidMatch("State hashes did not match while reconnecting at tick " + rs.base + ". Match void - no winner.");
      return;
    }
    if (rs.peerBaseHash && rs.peerBaseHash !== data.hash) { protocolViolation("Conflicting repeated resync hash"); return; }
    rs.peerBaseHash = data.hash;
    rs.gotBase = true;
    if (rs.sentBase) startResyncHist();
  }

  function sendBaseCheck() {
    const rs = st.resync;
    if (!rs || rs.base === null || !rs.myBaseHash) return;
    rs.sentBase = true;
    sendActive("syncBase", { base: rs.base, hash: rs.myBaseHash });
    if (rs.gotBase) startResyncHist();
  }

  function onSync(role, data) {
    const rs = st.resync;
    if (st.phase === "over" || st.phase === "void") return;
    if (!rs || st.phase !== "resync") { reject("stale-resync"); return; }
    if (!hasOnlyKeys(data, ["tick", "cpTick"])) { protocolViolation("Malformed sync"); return; }
    if (typeof data.tick !== "number" || !Number.isInteger(data.tick) || data.tick < 0 || data.tick > R.MAX_TICKS) { protocolViolation("Bad sync tick"); return; }
    if (typeof data.cpTick !== "number" || !Number.isInteger(data.cpTick) || data.cpTick < 0 || data.cpTick > data.tick || data.cpTick % R.HASH_EVERY !== 0) { protocolViolation("Bad sync checkpoint"); return; }
    if (rs.peerSync && (rs.peerSync.tick !== data.tick || rs.peerSync.cpTick !== data.cpTick)) { protocolViolation("Conflicting repeated sync"); return; }
    rs.peerSync = { tick: data.tick, cpTick: data.cpTick };
    if (rs.mySync && rs.base === null) computeResyncBase();
  }

  function onSyncBase(role, data) {
    const rs = st.resync;
    if (st.phase === "over" || st.phase === "void") return;
    if (!rs || st.phase !== "resync") { reject("stale-resync"); return; }
    if (!hasOnlyKeys(data, ["base", "hash"]) || typeof data.hash !== "string" || !HASH_RE.test(data.hash)) { protocolViolation("Malformed resync hash"); return; }
    if (typeof data.base !== "number" || data.base % R.HASH_EVERY !== 0) { protocolViolation("Malformed resync base"); return; }
    if (rs.peerBaseHash && (rs.peerBaseHash !== data.hash || (rs.base !== null && rs.base !== data.base))) { protocolViolation("Conflicting repeated resync hash"); return; }
    if (rs.base === null) { rs.earlyBase = { base: data.base, hash: data.hash }; return; }
    processPeerBaseCheck(data);
  }

  function startResyncHist() {
    const rs = st.resync;
    if (!rs || rs.histStarted) return;
    rs.histStarted = true;
    /* Roll back to the agreed snapshot and replay from the saved inputs. */
    const snap = st.snapshots.get(rs.base);
    if (!snap) { voidMatch("Snapshot missing. Match void - no winner."); return; }
    st.duel = R.cloneState(snap.state);
    st.tick = st.duel.tick;
    for (const k of Array.from(st.snapshots.keys())) if (k > rs.base) st.snapshots.delete(k);
    for (const k of Array.from(st.localHashes.keys())) if (k > rs.base) st.localHashes.delete(k);
    st.pendingHashes.clear();
    st.accum = 0;
    st.fx = [];
    const mine = st.inputs[st.role];
    const chunks = [];
    let cur = [];
    for (let t = rs.base + 1; t <= st.generatedUpTo; t += 1) {
      const p = mine.get(t);
      if (!p) break;
      cur.push(p);
      if (cur.length >= 16) { chunks.push(cur); cur = []; }
    }
    if (cur.length) chunks.push(cur);
    rs.histQueue = chunks;
    rs.histIndex = 0;
    rs.ownDone = chunks.length === 0;
    rs.stage = "hist";
    if (rs.ownDone) sendActive("histDone", { base: rs.base });
    else {
      rs.histTimer = window.setInterval(pumpHist, 160);
      pumpHist();
    }
    logTransport("resync-rollback", "tick=" + rs.base + " chunks=" + chunks.length);
  }

  function pumpHist() {
    const rs = st.resync;
    if (!rs || st.phase !== "resync" || !rs.histTimer) return;
    const raw = st.raw[st.activeName];
    if (!raw || !raw.open) return;
    if (rs.histIndex >= rs.histQueue.length) {
      window.clearInterval(rs.histTimer); rs.histTimer = null;
      rs.ownDone = true;
      sendActive("histDone", { base: rs.base });
      return;
    }
    const chunk = rs.histQueue[rs.histIndex];
    if (sendActive("hist", { base: rs.base, b: chunk })) rs.histIndex += 1;
  }

  function onHist(role, data) {
    const rs = st.resync;
    if (st.phase === "over" || st.phase === "void") return;
    if (!rs || st.phase !== "resync") { reject("stale-resync"); return; }
    if (rs.base === null) { protocolViolation("Unexpected input history"); return; }
    if (!hasOnlyKeys(data, ["base", "b"]) || data.base !== rs.base || !Array.isArray(data.b) || data.b.length < 1 || data.b.length > 16) { protocolViolation("Malformed input history"); return; }
    if (role === "P1" && st.role === "P1") { protocolViolation("Peer claimed my role"); return; }
    const map = st.inputs[role];
    for (const packed of data.b) {
      const check = R.validatePackedInput(packed);
      if (!check.ok) { protocolViolation("Illegal input in history: " + check.error); return; }
      const tick = packed[0];
      if (tick <= rs.base || tick > R.MAX_TICKS) { protocolViolation("Input history tick out of range"); return; }
      const existing = map.get(tick);
      if (existing) {
        if (!samePacked(existing, packed)) { protocolViolation("Input history conflicts with live input"); return; }
        continue;
      }
      map.set(tick, packed);
    }
  }

  function onHistDone(role, data) {
    const rs = st.resync;
    if (st.phase === "over" || st.phase === "void") return;
    if (!rs || st.phase !== "resync") { reject("stale-resync"); return; }
    if (rs.base === null) { protocolViolation("Unexpected history done"); return; }
    if (!hasOnlyKeys(data, ["base"]) || data.base !== rs.base) { protocolViolation("Malformed history done"); return; }
    rs.peerDone = true;
    if (rs.ownDone && !rs.peerResume) {
      rs.sentResume = true;
      sendActive("resume", { base: rs.base });
    }
    if (rs.ownDone && rs.peerDone && rs.peerResume) finalizeResync();
  }

  function onResume(role, data) {
    const rs = st.resync;
    if (st.phase === "over" || st.phase === "void") return;
    if (!rs || st.phase !== "resync") { reject("stale-resync"); return; }
    if (rs.base === null) { protocolViolation("Unexpected resume"); return; }
    if (!hasOnlyKeys(data, ["base"]) || data.base !== rs.base) { protocolViolation("Malformed resume"); return; }
    rs.peerResume = true;
    if (rs.ownDone && !rs.sentResume) {
      rs.sentResume = true;
      sendActive("resume", { base: rs.base });
    }
    if (rs.ownDone && rs.peerDone && rs.peerResume) finalizeResync();
  }

  function finalizeResync() {
    const rs = st.resync;
    if (!rs || rs.finished) return;
    rs.finished = true;
    if (rs.timer) { window.clearInterval(rs.timer); rs.timer = null; }
    if (rs.histTimer) { window.clearInterval(rs.histTimer); rs.histTimer = null; }
    st.sentUpTo = st.generatedUpTo;
    st.phase = "playing";
    st.accum = 0;
    st.lastFrame = now();
    st.lastRecvAt = now();
    st.lastHbAt = now();
    st.lastInputSendAt = 0;
    st.resync = null;
    setPill(st.activeName, "active");
    setStatus("Resumed on " + transportLabel(st.activeName) + " at tick " + st.tick + ". Continuing the same state.");
    logTransport("resync-done", "transport=" + st.activeName + " tick=" + st.tick);
    ensureOwnInputs();
    ensureOwnCommits();
    flushInputBatches(true);
  }

  /* ================================================================== *
   * Terminal states
   * ================================================================== */
  function finishMatch(result) {
    if (st.phase === "over" || st.phase === "void") return;
    st.phase = "over";
    st.winner = result.winner;
    clearTimers();
    closeAllRaw();
    if (st.finalTimer) { window.clearInterval(st.finalTimer); st.finalTimer = null; }
    const myNum = st.role === "P1" ? 1 : 2;
    const title = $("resultTitle"), text = $("resultText"), overlay = $("resultOverlay");
    let cls = "win", head = "YOU WIN";
    if (result.winner === 0) { cls = "void"; head = "DRAW"; }
    else if (result.winner !== myNum) { cls = "lose"; head = "YOU LOSE"; }
    if (title) { title.textContent = head; title.className = cls; }
    if (text) {
      text.textContent = "Final score " + st.duel.p1.kills + " - " + st.duel.p2.kills + " · " + (result.reason === "time" ? "time limit" : "first to " + R.KILLS_TO_WIN) +
        ". Both browsers computed the same final state (hash " + result.hash.slice(0, 12) + "...).";
    }
    if (overlay) overlay.classList.remove("hidden");
    setStatus(head + " - final state confirmed by both sides.");
    updateHud();
    logTransport("match-over", "winner=" + result.winner + " hash=" + result.hash);
  }

  function voidMatch(reason) {
    if (st.phase === "over" || st.phase === "void") return;
    /* Tell the peer at once so a hash mismatch or protocol fault also ends
       its side as void. 'bye' can only void a match, never claim a win. */
    if ((st.phase === "playing" || st.phase === "resync" || st.phase === "final") && st.activeName) {
      const raw = st.raw[st.activeName];
      if (raw && raw.open) { try { sendActive("bye", {}); } catch (e) { /* ignore */ } }
    }
    st.phase = "void";
    st.winner = null;
    st.voidReason = reason || "Match void.";
    clearTimers();
    closeAllRaw();
    if (st.finalTimer) { window.clearInterval(st.finalTimer); st.finalTimer = null; }
    if (st.raf) { window.cancelAnimationFrame(st.raf); st.raf = 0; }
    const title = $("resultTitle"), text = $("resultText"), overlay = $("resultOverlay");
    if (title) { title.textContent = "MATCH VOID"; title.className = "void"; }
    if (text) text.textContent = st.voidReason + " No player gets the win.";
    if (overlay) overlay.classList.remove("hidden");
    setStatus("MATCH VOID - " + st.voidReason);
    logTransport("match-void", st.voidReason);
    updateHud();
  }

  function protocolViolation(reason) {
    reject("protocol");
    if (st.phase === "handshake") { failHandshake("Protocol violation: " + reason, true); return; }
    if (st.phase === "over" || st.phase === "void") return;
    voidMatch("Protocol violation: " + reason + ".");
  }

  /* ================================================================== *
   * Rendering + HUD
   * ================================================================== */
  function draw() {
    const cv = $("duelCanvas");
    if (!cv) return;
    const ctx = cv.getContext("2d");
    const W = 960, H = 540;
    const fxNow = now();
    if (st.fx.length) st.fx = st.fx.filter((f) => f && f.expires > fxNow);
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, "#07121c");
    g.addColorStop(0.62, "#0a1b28");
    g.addColorStop(1, "#04080d");
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    /* skyline glow blocks */
    ctx.fillStyle = "rgba(77, 247, 255, 0.035)";
    for (let i = 0; i < 12; i += 1) ctx.fillRect(i * 84 + 10, 330 - (i % 4) * 26, 54, 130 + (i % 4) * 26);
    ctx.strokeStyle = "rgba(77, 247, 255, 0.08)"; ctx.lineWidth = 1;
    for (let x = 0; x <= W; x += 60) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, 460); ctx.stroke(); }
    for (let y = 100; y <= 460; y += 60) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }

    /* arena solids */
    for (const s of R.SOLIDS_PX) {
      ctx.fillStyle = s.id === "floor" ? "#0b1822" : "#10222f";
      ctx.fillRect(s.x, s.y, s.w, s.h);
      ctx.strokeStyle = "rgba(77, 247, 255, 0.42)";
      ctx.lineWidth = 1.5;
      ctx.strokeRect(s.x + 0.5, s.y + 0.5, s.w - 1, s.h - 1);
    }
    /* spawn marks */
    ctx.strokeStyle = "rgba(255, 209, 102, 0.4)"; ctx.lineWidth = 2;
    for (const sp of [R.ARENA.spawn1, R.ARENA.spawn2]) {
      ctx.beginPath(); ctx.arc(sp.x, sp.y - 2, 26, Math.PI, 0); ctx.stroke();
    }

    /* FX */
    for (const f of st.fx) {
      if (!f || !f.max) continue;
      const a = Math.max(0, Math.min(1, (f.expires - fxNow) / (f.max * 1000)));
      ctx.save(); ctx.globalAlpha = a;
      if (f.type === "shot") {
        ctx.strokeStyle = f.color; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(f.x, f.y); ctx.lineTo(f.x2, f.y2); ctx.stroke();
        ctx.fillStyle = "#fff8d0"; ctx.beginPath(); ctx.arc(f.x2, f.y2, 3, 0, Math.PI * 2); ctx.fill();
      } else if (f.type === "hit") {
        ctx.strokeStyle = f.color; ctx.lineWidth = 2;
        for (let i = 0; i < 6; i += 1) { const a2 = i * Math.PI / 3; ctx.beginPath(); ctx.moveTo(f.x + Math.cos(a2) * 4, f.y + Math.sin(a2) * 4); ctx.lineTo(f.x + Math.cos(a2) * 14, f.y + Math.sin(a2) * 14); ctx.stroke(); }
      } else if (f.type === "kill" || f.type === "ring" || f.type === "dash") {
        ctx.strokeStyle = f.color; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(f.x, f.y, 14 + (1 - a) * 40, 0, Math.PI * 2); ctx.stroke();
      }
      ctx.restore();
    }

    const duel = st.duel;
    if (duel) drawFighter(ctx, duel.p1, P1_COLOR, "#061a33", true);
    if (duel) drawFighter(ctx, duel.p2, P2_COLOR, "#2b070b", false);
    if (duel) {
      drawWeaponBar(ctx, duel.p1, true);
      drawWeaponBar(ctx, duel.p2, false);
    }

    /* controls + match rule reminder (under the weapon bars) */
    ctx.fillStyle = "rgba(200, 214, 224, 0.65)";
    ctx.font = "10px 'Courier New', monospace";
    ctx.textAlign = "center";
    ctx.fillText("A/D MOVE · W/SPACE JUMP ×2 · SHIFT DASH · 1/2/3 OR Q SWITCH WEAPON · MOUSE AIM + FIRE · ∞ AMMO", W / 2, H - 5);
  }

  function drawWeaponBar(ctx, p, isP1) {
    if (!p || !p.weapons || !p.weapons.length) return;
    const W = 960, H = 540;
    const bw = 136, gap = 6, total = p.weapons.length * bw + (p.weapons.length - 1) * gap;
    const x0 = isP1 ? 18 : W - 18 - total;
    const y = H - 42;
    ctx.font = "10px 'Courier New', monospace";
    for (let i = 0; i < p.weapons.length; i += 1) {
      const w = R.WEAPONS[p.weapons[i]];
      if (!w) continue;
      const bx = x0 + i * (bw + gap);
      const active = i === p.slot;
      ctx.fillStyle = active ? "rgba(255, 255, 255, 0.10)" : "rgba(0, 0, 0, 0.48)";
      ctx.fillRect(bx, y, bw, 23);
      ctx.strokeStyle = active ? (w.tone || fighterColor(p.id)) : "rgba(200, 220, 235, 0.28)";
      ctx.lineWidth = active ? 2 : 1;
      ctx.strokeRect(bx + 0.5, y + 0.5, bw - 1, 22);
      ctx.fillStyle = active ? (w.tone || "#ffffff") : "rgba(200, 220, 235, 0.7)";
      ctx.textAlign = "left";
      ctx.fillText((i + 1) + " " + w.name, bx + 7, y + 16);
      if (active) { ctx.textAlign = "right"; ctx.fillText("∞", bx + bw - 6, y + 16); }
    }
  }

  function drawFighter(ctx, p, color, dark, isP1) {
    const x = p.x / R.SCALE, y = p.y / R.SCALE;
    const h = R.DUEL.bodyHeight, hw = R.DUEL.halfWidth;
    const top = y - h;
    const aim = R.normalizeAim(p.aimX, p.aimY);
    const ax = aim.ux / 1000, ay = aim.uy / 1000;
    const wdef = R.weaponForPlayer(p);
    const tone = wdef.tone || color;
    /* shadow */
    ctx.fillStyle = "rgba(0, 0, 0, 0.35)";
    ctx.beginPath(); ctx.ellipse(x, y + 2, hw + 6, 4, 0, 0, Math.PI * 2); ctx.fill();
    /* campaign identity: blue hero crest vs red enemy horns (visual only) */
    ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = 2;
    if (isP1) {
      ctx.beginPath(); ctx.moveTo(x - 7, top + 3); ctx.lineTo(x, top - 8); ctx.lineTo(x + 7, top + 3); ctx.closePath(); ctx.stroke();
    } else {
      ctx.beginPath(); ctx.moveTo(x - hw + 2, top + 5); ctx.lineTo(x - hw - 5, top - 9); ctx.lineTo(x - hw + 10, top + 1); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(x + hw - 2, top + 5); ctx.lineTo(x + hw + 5, top - 9); ctx.lineTo(x + hw - 10, top + 1); ctx.closePath(); ctx.fill();
    }
    /* body */
    ctx.fillStyle = dark;
    ctx.strokeStyle = color; ctx.lineWidth = 2.5;
    roundRect(ctx, x - hw, top, hw * 2, h, isP1 ? 6 : 3); ctx.fill(); ctx.stroke();
    /* chest light + visor */
    ctx.fillStyle = "rgba(255, 255, 255, 0.10)"; ctx.fillRect(x - hw + 4, top + h - 17, hw * 2 - 8, 3);
    ctx.fillStyle = color;
    ctx.fillRect(x - hw + 5, top + 9, hw * 2 - 10, 5);
    /* gun (weapon tone) + aim line */
    ctx.strokeStyle = tone; ctx.lineWidth = 4; ctx.lineCap = "round";
    ctx.beginPath(); ctx.moveTo(x + ax * 8, top + 22 + ay * 8); ctx.lineTo(x + ax * 26, top + 22 + ay * 26); ctx.stroke();
    ctx.lineCap = "butt";
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(x + ax * 27, top + 22 + ay * 27); ctx.lineTo(x + ax * 42, top + 22 + ay * 42); ctx.stroke();
    /* HP mini-bar */
    const bw = 52, bx = x - bw / 2, by = top - 17;
    ctx.fillStyle = "rgba(0, 0, 0, 0.6)"; ctx.fillRect(bx, by, bw, 5);
    ctx.fillStyle = color; ctx.fillRect(bx, by, bw * Math.max(0, Math.min(100, p.hp)) / 100, 5);
    ctx.fillStyle = color; ctx.font = "10px 'Courier New', monospace"; ctx.textAlign = "center";
    ctx.fillText((isP1 ? "BLUE · P1" : "RED · P2") + " · " + wdef.name, x, by - 4);
    let statusY = top - 28;
    if (p.slowT > 0) { ctx.fillStyle = "#8fe6ff"; ctx.textAlign = "center"; ctx.fillText("CRYO SLOW", x, statusY); statusY -= 11; }
    if (p.poisonT > 0) { ctx.fillStyle = "#8dff5a"; ctx.textAlign = "center"; ctx.fillText("TOXIN", x, statusY); statusY -= 11; }
    ctx.fillStyle = tone; ctx.font = "9px 'Courier New', monospace"; ctx.textAlign = "center";
    ctx.fillText("∞ AMMO", x, y + 12);
  }
  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y); ctx.closePath();
  }

  let lastHud = "";
  function updateHud() {
    const duel = st.duel;
    if (!duel) return;
    const hp1 = $("hp1"), hp2 = $("hp2"), k1 = $("kills1"), k2 = $("kills2");
    if (hp1) hp1.style.width = Math.max(0, Math.min(100, duel.p1.hp)) + "%";
    if (hp2) hp2.style.width = Math.max(0, Math.min(100, duel.p2.hp)) + "%";
    if (k1) k1.textContent = String(duel.p1.kills);
    if (k2) k2.textContent = String(duel.p2.kills);
    const wline = (p) => p.weapons.map((id, i) => (i === p.slot ? "▶ " : "") + (i + 1) + " " + (R.WEAPONS[id] ? R.WEAPONS[id].name : id)).join("  ·  ") + "  ·  ∞ AMMO";
    const w1 = $("wpn1"), w2 = $("wpn2");
    if (w1) w1.textContent = wline(duel.p1);
    if (w2) w2.textContent = wline(duel.p2);
    const modeNow = $("modeNow");
    if (modeNow) modeNow.textContent = "◈ " + modeLabel();
    const timer = $("timerText");
    if (timer) {
      const left = Math.max(0, Math.ceil((R.MAX_TICKS - duel.tick) / R.TICK_RATE));
      timer.textContent = Math.floor(left / 60) + ":" + String(left % 60).padStart(2, "0");
    }
    const tn = $("transportNow");
    if (tn) tn.textContent = transportLabel(st.activeName);
    const hs = $("hashState");
    if (hs) {
      if (st.hashMismatch) { hs.textContent = "HASH MISMATCH @" + st.hashMismatch.tick; hs.classList.add("bad"); }
      else if (st.hashChecks > 0) { hs.textContent = "HASH OK · " + st.hashChecks + " CHECK" + (st.hashChecks === 1 ? "" : "S"); hs.classList.remove("bad"); }
      else { hs.textContent = "HASH WAIT"; hs.classList.remove("bad"); }
    }
  }

  /* ================================================================== *
   * Input bindings
   * ================================================================== */
  function canvasPoint(ev) {
    const cv = $("duelCanvas");
    if (!cv) return;
    const r = cv.getBoundingClientRect();
    if (!r.width || !r.height) return;
    st.mouse.x = (ev.clientX - r.left) / r.width * R.ARENA.width;
    st.mouse.y = (ev.clientY - r.top) / r.height * R.ARENA.height;
    st.mouse.moved = true;
    st.mouse.inside = true;
  }

  function bindControls() {
    const cv = $("duelCanvas");
    if (cv) {
      cv.addEventListener("mousemove", canvasPoint);
      cv.addEventListener("mouseenter", (ev) => { st.mouse.inside = true; canvasPoint(ev); });
      cv.addEventListener("mouseleave", () => { st.mouse.inside = false; });
      cv.addEventListener("mousedown", (ev) => {
        if (ev.button !== 0) return;
        canvasPoint(ev);
        st.keys.fire = true;
        ev.preventDefault();
      });
      cv.addEventListener("contextmenu", (ev) => ev.preventDefault());
      cv.addEventListener("wheel", (ev) => {
        ev.preventDefault();
        if (st.duel && st.phase === "playing" && !ev.repeat) st.edge.sw = R.INPUT.NEXT;
      }, { passive: false });
    }
    window.addEventListener("mouseup", (ev) => { if (ev.button === 0) st.keys.fire = false; });
    window.addEventListener("keydown", (ev) => {
      const tag = (ev.target && ev.target.tagName) || "";
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if (ev.code === "KeyA" || ev.code === "ArrowLeft") st.keys.left = true;
      else if (ev.code === "KeyD" || ev.code === "ArrowRight") st.keys.right = true;
      else if (ev.code === "KeyW" || ev.code === "ArrowUp" || ev.code === "Space") { if (!ev.repeat) st.edge.jump = true; ev.preventDefault(); }
      else if (ev.code === "ShiftLeft" || ev.code === "ShiftRight") { if (!ev.repeat) st.edge.dash = true; }
      else if (ev.code === "KeyQ" || ev.code === "KeyE") { if (!ev.repeat) st.edge.sw = R.INPUT.NEXT; }
      else if (ev.code === "Digit1" || ev.code === "Numpad1") { if (!ev.repeat) st.edge.sw = R.INPUT.SW1; }
      else if (ev.code === "Digit2" || ev.code === "Numpad2") { if (!ev.repeat) st.edge.sw = R.INPUT.SW2; }
      else if (ev.code === "Digit3" || ev.code === "Numpad3") { if (!ev.repeat) st.edge.sw = R.INPUT.SW3; }
      if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Space"].indexOf(ev.code) >= 0) ev.preventDefault();
    });
    window.addEventListener("keyup", (ev) => {
      if (ev.code === "KeyA" || ev.code === "ArrowLeft") st.keys.left = false;
      else if (ev.code === "KeyD" || ev.code === "ArrowRight") st.keys.right = false;
    });
    window.addEventListener("blur", () => {
      st.keys.left = false; st.keys.right = false; st.keys.fire = false;
      st.edge.jump = false; st.edge.dash = false; st.edge.sw = 0;
    });
    const bc = $("btnCreate"); if (bc) bc.addEventListener("click", () => createRoom());
    const bj = $("btnJoin"); if (bj) bj.addEventListener("click", () => joinFromInvite($("joinInput") ? $("joinInput").value : ""));
    const ji = $("joinInput"); if (ji) ji.addEventListener("keydown", (ev) => { if (ev.key === "Enter") joinFromInvite(ji.value); });
    const cp = $("btnCopyLink");
    if (cp) cp.addEventListener("click", async () => {
      const input = $("inviteLink");
      if (!input) return;
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) await navigator.clipboard.writeText(input.value);
        else throw new Error("no clipboard");
        setStatus("Invite link copied. Send it to the other player.");
      } catch (e) {
        input.focus(); input.select();
        let ok = false;
        try { ok = document.execCommand("copy"); } catch (e2) { ok = false; }
        setStatus(ok ? "Invite link copied. Send it to the other player." : "Copy failed. Select the invite link and copy it yourself.");
      }
    });
    const again = $("btnAgain");
    if (again) again.addEventListener("click", () => { location.href = location.pathname; });
  }

  function startFromHash() {
    const parsed = parseInvite(location.href);
    if (parsed) {
      const ji = $("joinInput");
      if (ji) ji.value = inviteLink(parsed.room, parsed.key);
      joinFromInvite(inviteLink(parsed.room, parsed.key));
      return;
    }
    let hostStart = false;
    try { hostStart = new URLSearchParams(location.search).get("host") === "1"; } catch (e) { hostStart = false; }
    if (hostStart && st.phase === "lobby") {
      /* Local host tool's room link: the creator browser makes the room code
         and password, then keeps the password only in the URL fragment. */
      createRoom();
    }
  }

  /* ================================================================== *
   * Public debug API + boot
   * ================================================================== */
  function debug() {
    return {
      version: VERSION,
      phase: st.phase,
      role: st.role,
      room: st.room,
      activeName: st.activeName,
      transportLabel: transportLabel(st.activeName),
      handshake: st.handshake,
      tick: st.duel ? st.duel.tick : st.tick,
      kills: st.duel ? [st.duel.p1.kills, st.duel.p2.kills] : [0, 0],
      hp: st.duel ? [st.duel.p1.hp, st.duel.p2.hp] : [100, 100],
      hashChecks: st.hashChecks,
      lastHashOkTick: st.lastHashOkTick,
      hashMismatch: st.hashMismatch,
      rejected: st.rejectCount,
      rejectReasons: Object.assign({}, st.rejectReasons),
      sentKinds: Object.assign({}, st.sentKinds),
      seq: st.seq,
      peerSeq: st.peerSeq,
      inputSeq: st.inputSeq,
      peerInputSeq: st.peerInputSeq,
      desyncLog: st.desyncLog,
      lastRecvAgo: Math.round(now() - st.lastRecvAt),
      recvTail: st.recvTail.slice(),
      inputsMax: {
        P1: st.inputs.P1.size ? Math.max.apply(null, Array.from(st.inputs.P1.keys())) : -1,
        P2: st.inputs.P2.size ? Math.max.apply(null, Array.from(st.inputs.P2.keys())) : -1
      },
      rateSendNow: st.rateSend.length,
      transportLog: st.transportLog.slice(),
      resyncActive: !!st.resync,
      resync: st.resync ? {
        stage: st.resync.stage, target: st.resync.target, base: st.resync.base,
        mySync: st.resync.mySync, peerSync: st.resync.peerSync,
        myBaseHash: st.resync.myBaseHash, peerBaseHash: st.resync.peerBaseHash,
        gotBase: st.resync.gotBase, sentBase: st.resync.sentBase, earlyBase: st.resync.earlyBase || null,
        histStarted: st.resync.histStarted, ownDone: st.resync.ownDone, peerDone: st.resync.peerDone,
        peerResume: st.resync.peerResume, sentResume: st.resync.sentResume,
        histIndex: st.resync.histIndex, histTotal: st.resync.histQueue.length, finished: st.resync.finished
      } : null,
      finalHash: st.finalLocal ? st.finalLocal.hash : null,
      winner: st.winner,
      voidReason: st.voidReason,
      build: R.RULES_BUILD,
      rules: R.FINGERPRINT,
      mode: st.mode,
      modeLabel: modeLabel(),
      signingKey: st.myPk,
      peerSigningKey: st.peerPk,
      inputDelayTicks: R.INPUT_DELAY,
      commits: {
        mine: st.myCommit.size, peer: st.peerCommit.size,
        sentMine: st.sentCommit.size, revealedMine: st.revealedBatches.size, revealedPeer: st.peerRevealed.size
      },
      weapons: st.duel ? { P1: st.duel.p1.weapons.slice(), P2: st.duel.p2.weapons.slice() } : null,
      slots: st.duel ? [st.duel.p1.slot, st.duel.p2.slot] : null,
      sentUpTo: st.sentUpTo,
      generatedUpTo: st.generatedUpTo,
      hasBothInputs: !!(st.duel && st.inputs.P1.get(st.duel.tick) && st.inputs.P2.get(st.duel.tick))
    };
  }
  /* Mode A referee interface (inactive in this build). No network call is
     made here. The future neutral referee (for example Railway, one account,
     no card) owns match state, accepts only signed client inputs, runs this
     same js/rules.js, and publishes stateHash/final. When it is reachable
     the match mode must be A and its result is final; when it is not
     reachable before the match starts, the mode choice rule falls back to
     Mode B automatically. This build always starts in Mode B. */
  const REFEREE_PROTOCOL = {
    version: 2,
    active: false,
    ownsMatchState: "server",
    clientKinds: ["in", "hb", "bye"],
    serverKinds: ["stateHash", "final", "bye"],
    inputPacket: { c: "[[batch,commitHash],...]", r: "[[batch,salt,inputs],...]", s: "input packet sequence number", h: "optional [tick,stateHash]" },
    modeChoice: "A when a referee is reachable before start; otherwise B. Never switch mid-match except deterministic resume.",
    note: "Interface only in this build. Mode B peer lockstep is the active mode; a neutral referee server is an upgrade path and its result would be final."
  };
  function createRefereeInterface() {
    return {
      active: false,
      protocol: REFEREE_PROTOCOL,
      submitInput() { return { ok: false, error: "Referee mode is not active in this build." }; },
      requestMatchState() { return { ok: false, error: "Referee mode is not active in this build." }; }
    };
  }
  NS.online.version = VERSION;
  NS.online.debug = debug;
  NS.online.RULES_BUILD = R.RULES_BUILD;
  NS.online.referee = { active: false, protocol: REFEREE_PROTOCOL, create: createRefereeInterface };

  bindControls();
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", startFromHash);
  else startFromHash();
})();
