/* ==========================================================================
   FAULTLINE: REMADE - audio.js
   Immersive audio director for the 2D build and the 3D build.

   MUSIC: eleven real CC0 tracks (OpenGameArt + Kenney sources; full credits
   in assets/audio/README.txt), one per section:
     menu, story, lab, speedrun, custom, vault, combat, boss,
     menu3d, runner3d, parkour3d
   Only ONE track ever plays. music(name) crossfades: the old track fades out
   and stops while the new one fades in. Tracks are decoded to AudioBuffers
   and looped sample-accurately (OGG first, MP3 fallback for Safari/iOS, the
   procedural sequencer as the last resort). Compressed bytes are prefetched
   in the background so section changes are quick.

   SFX: real CC0 samples for gunshots, reload, impacts, explosion, thunder,
   glass, dash, alarm and power-up, layered over the procedural synth bank
   (which stays as the fallback and handles every other sound). Gun shots get
   a small random pitch so bursts never sound like one repeated click.

   Graph: master volume -> compressor -> limiter -> makeup -> speakers, with
   separate music / SFX / ambience buses, a reverb send and pause ducking.
   No AudioContext is created before a user gesture; unlock() is bound to
   pointer/key events so a blocked context resumes on the next click.
   Exposed as window.FAULTLINE.audio.
   ========================================================================== */
"use strict";

(function () {
  const NS = (window.FAULTLINE = window.FAULTLINE || {});
  const SCHEDULE_AHEAD_S = 0.12;
  const TICK_MS = 30;
  const FADE_OUT_S = 0.55;
  const FADE_IN_S = 0.75;
  const DUCK_LEVEL = 0.28;
  /* Pause-menu music effect: while a pause menu is open the music is ducked,
     slowed a little (rate + pitch) and sent through a long reverb. Resume
     ramps everything back to normal playback. */
  const PAUSE_RATE = 0.84;      /* music playback rate in the pause menu */
  const PAUSE_REVERB = 0.95;    /* pause reverb send level (music only) */
  const PAUSE_FX_TC = 0.16;     /* time constant for the slow + reverb fade */

  const state = {
    ctx: null,
    master: null,
    musicBus: null,
    musicDuck: null,
    sfxBus: null,
    ambienceBus: null,
    ambience: { src: null, filter: null, gain: null, kind: "none" },
    reverb: null,
    pauseSend: null,
    pauseReverb: null,
    noiseBuffer: null,
    limiter: null,
    makeup: null,
    unlocked: false,
    preloaded: false,
    volume: 0.8,
    musicVolume: 0.7,
    sfxVolume: 0.85,
    ambienceVolume: 0.5,
    muted: false,
    ducked: false,
    activeVoices: 0,
    musicTrack: "none",
    synthTrack: "menu",
    nextStep: 0,
    nextStepTime: 0,
    step: 0,
    timer: null,
    lastSfx: Object.create(null),
    acceptBase: null,
    acceptLast: 0,
    music: {
      token: 0,
      mode: "idle",            /* idle | loading | webaudio | element | synth */
      current: null,           /* { key, gain, source } - the one audible track */
      raw: new Map(),          /* key -> ArrayBuffer (compressed bytes, prefetched) */
      rawJobs: new Map(),
      buffers: new Map(),      /* key -> decoded AudioBuffer (max 2 kept) */
      loading: new Map(),
      elem: null,
      elemKey: null,
      elemFade: null,
      prefetchStarted: false
    },
    samples: Object.create(null),  /* sfx name -> AudioBuffer */
    sampleFiles: Object.create(null),
    samplesLoading: false
  };

  const ACCEPT_URL = "assets/audio/menu_accept_victorium183.wav";
  const MUSIC_DIR = "assets/audio/music/";
  const SFX_DIR = "assets/audio/sfx/";

  /* ================================================================== *
   * MUSIC REGISTRY: section -> real track (ogg + mp3) and mix trim.
   * `gain` matches the sections to each other (tracks are mastered to
   * -16 LUFS); `synth` is the procedural pattern used only when the real
   * audio files cannot be decoded at all.
   * ================================================================== */
  const MUSIC = {
    /* gain = mix trim, tuned by measuring each decoded track through the real
       master chain so every section lands at a similar loudness. */
    menu:      { base: "m_menu_synthwave",               gain: 1.40, synth: "menu" },
    story:     { base: "m_story_space_graveyard",        gain: 1.37, synth: "lab" },
    lab:       { base: "m_lab_corrupt_data_stream",      gain: 2.90, synth: "lab" },
    speedrun:  { base: "m_speedrun_hot_roadway",         gain: 1.50, synth: "combat" },
    custom:    { base: "m_custom_tense_future",          gain: 1.20, synth: "boss" },
    vault:     { base: "m_vault_gravity_turn",           gain: 1.85, synth: "menu" },
    combat:    { base: "m_combat_open_warfare",          gain: 2.30, synth: "combat" },
    boss:      { base: "m_boss_urban_battle",            gain: 1.60, synth: "boss" },
    menu3d:    { base: "m_menu3d_lost_in_the_snow_wave", gain: 2.00, synth: "menu" },
    runner3d:  { base: "m_runner3d_chase",               gain: 1.30, synth: "combat" },
    parkour3d: { base: "m_parkour3d_virtual_rush",       gain: 1.75, synth: "combat" }
  };

  /* ================================================================== *
   * SFX SAMPLE REGISTRY: real CC0 one-shot samples. Names without a
   * sample use the procedural SFX bank below. `gain`, `rate` and `jitter`
   * shape each shot; jitter adds a small random pitch per trigger.
   * ================================================================== */
  const SFX_SAMPLES = {
    shootPistol:    { file: "gun_pistol.ogg",  gain: 0.70, jitter: 0.04 },
    shootSmg:       { file: "gun_smg.ogg",     gain: 0.48, jitter: 0.07 },
    shootAr:        { file: "gun_rifle.ogg",   gain: 0.64, jitter: 0.05 },
    shootShotgun:   { file: "gun_shotgun.ogg", gain: 0.74, jitter: 0.03 },
    hit:            { file: "hit.ogg",         gain: 0.72, jitter: 0.08 },
    punch:          { file: "punch.ogg",       gain: 0.88, jitter: 0.06 },
    kick:           { file: "punch.ogg",       gain: 0.92, rate: 0.90, jitter: 0.05 },
    takedownImpact: { file: "punch.ogg",       gain: 0.86, rate: 0.86, jitter: 0.04 },
    takedownFinish: { file: "punch.ogg",       gain: 0.96, rate: 0.80, jitter: 0.04 },
    land:           { file: "land.ogg",        gain: 0.78, jitter: 0.06 },
    ragdoll:        { file: "ragdoll.ogg",     gain: 0.76, jitter: 0.09 },
    reload:         { file: "reload.ogg",      gain: 0.78, jitter: 0.03 },
    dry:            { file: "dry_click.ogg",   gain: 0.72, jitter: 0.05 },
    explosion:      { file: "explosion.ogg",   gain: 0.88, jitter: 0.05 },
    thunder:        { file: "thunder.ogg",     gain: 0.85, jitter: 0.04 },
    glass:          { file: "glass.ogg",       gain: 0.76, jitter: 0.08 },
    pickup:         { file: "pickup.ogg",      gain: 0.65, jitter: 0.05 },
    dash:           { file: "dash.ogg",        gain: 0.68, jitter: 0.09 },
    bossSpawn:      { file: "boss_roar.ogg",   gain: 0.92, jitter: 0.02 },
    overdrive:      { file: "overdrive.ogg",   gain: 0.52, jitter: 0.03 }
  };

  /* ================================================================== *
   * Graph construction (lazy - requires a user gesture to start)
   * ================================================================== */
  function ensureContext() {
    if (state.ctx) return state.ctx;
    const AudioCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtor) return null;
    try {
      const ctx = new AudioCtor();
      state.ctx = ctx;
      state.master = ctx.createGain();
      state.master.gain.value = state.muted ? 0 : state.volume;

      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -12;
      comp.knee.value = 24;
      comp.ratio.value = 6;
      comp.attack.value = 0.004;
      comp.release.value = 0.2;

      /* Brick-wall limiter after the compressor catches loud takedown and
         explosion stacks without pumping the whole mix. */
      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -1.5;
      limiter.knee.value = 0;
      limiter.ratio.value = 20;
      limiter.attack.value = 0.001;
      limiter.release.value = 0.06;

      /* Makeup gain restores loudness lost to compression. */
      const makeup = ctx.createGain();
      makeup.gain.value = 1.0;
      state.limiter = limiter;
      state.makeup = makeup;

      state.musicBus = ctx.createGain();
      state.musicBus.gain.value = state.musicVolume;
      state.musicDuck = ctx.createGain();
      state.musicDuck.gain.value = state.ducked ? DUCK_LEVEL : 1;
      state.sfxBus = ctx.createGain();
      state.sfxBus.gain.value = state.sfxVolume;
      state.ambienceBus = ctx.createGain();
      state.ambienceBus.gain.value = state.ambienceVolume;

      state.reverb = ctx.createConvolver();
      state.reverb.buffer = makeImpulse(ctx, 1.9, 2.2);
      const reverbGain = ctx.createGain();
      reverbGain.gain.value = 0.2;
      /* Reverb send rolls off low end so bass stays punchy. */
      const reverbHp = ctx.createBiquadFilter();
      reverbHp.type = "highpass";
      reverbHp.frequency.value = 170;

      /* Light stereo widener on the reverb return (Haas delay on one side). */
      const reverbDelay = ctx.createDelay(0.05);
      reverbDelay.delayTime.value = 0.012;
      const reverbPan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
      if (reverbPan) reverbPan.pan.value = 0.35;

      /* Pause-menu reverb: a long music-only tail that stays silent until
         duck(true). It is fed after the duck gain, so the wet signal follows
         the ducked level. */
      state.pauseReverb = ctx.createConvolver();
      state.pauseReverb.buffer = makeImpulse(ctx, 3.4, 2.6);
      state.pauseSend = ctx.createGain();
      state.pauseSend.gain.value = state.ducked ? PAUSE_REVERB : 0;
      const pauseHp = ctx.createBiquadFilter();
      pauseHp.type = "highpass";
      pauseHp.frequency.value = 240;
      const pauseLp = ctx.createBiquadFilter();
      pauseLp.type = "lowpass";
      pauseLp.frequency.value = 5200;

      state.musicBus.connect(state.musicDuck);
      state.musicDuck.connect(state.master);
      state.musicDuck.connect(state.pauseSend);
      state.pauseSend.connect(pauseHp);
      pauseHp.connect(pauseLp);
      pauseLp.connect(state.pauseReverb);
      state.pauseReverb.connect(state.master);
      state.sfxBus.connect(state.master);
      state.ambienceBus.connect(state.master);
      state.sfxBus.connect(reverbHp);
      state.musicBus.connect(reverbHp);
      reverbHp.connect(state.reverb);
      state.reverb.connect(reverbGain);
      if (reverbPan) {
        reverbGain.connect(reverbPan);
        reverbPan.connect(state.master);
        reverbGain.connect(reverbDelay);
        reverbDelay.connect(state.master);
      } else {
        reverbGain.connect(state.master);
      }
      state.master.connect(comp);
      comp.connect(limiter);
      limiter.connect(makeup);
      makeup.connect(ctx.destination);

      state.noiseBuffer = makeNoise(ctx, 1.2);
      state.unlocked = ctx.state === "running";
      return ctx;
    } catch (error) {
      state.ctx = null;
      if (NS.diagnostics) {
        NS.diagnostics.recordError({
          severity: "warning", category: "audio", source: "audio.js",
          message: "AudioContext creation failed - running silent", detail: String(error)
        });
      }
      return null;
    }
  }

  function makeNoise(ctx, seconds) {
    const buffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * seconds), ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < data.length; i += 1) {
      const white = Math.random() * 2 - 1;
      last = 0.02 * white + last * 0.98; /* slight brown tint for tails */
      data[i] = white * 0.6 + last * 2.4;
    }
    return buffer;
  }

  function makeImpulse(ctx, seconds, decay) {
    const length = Math.floor(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let c = 0; c < 2; c += 1) {
      const data = buffer.getChannelData(c);
      for (let i = 0; i < length; i += 1) {
        data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / length, decay);
      }
    }
    return buffer;
  }

  function onFirstUnlock() {
    preloadSamples();
    const m = state.music;
    if (state.musicTrack !== "none") prefetchRaw(state.musicTrack);
    if (m.prefetchStarted) return;
    m.prefetchStarted = true;
    /* Warm the compressed bytes of every track in the background (one at a
       time, staggered) so switching sections never waits on the network. */
    const keys = Object.keys(MUSIC);
    keys.forEach((key, index) => {
      window.setTimeout(() => {
        if (!state.ctx || state.ctx.state !== "running") return;
        if (m.raw.has(key)) return;
        prefetchRaw(key);
      }, 1200 + index * 850);
    });
  }

  function unlock() {
    const ctx = ensureContext();
    if (!ctx) return;
    if (state.musicTrack !== "none") activateMusic();
    const finish = () => {
      if (ctx.state !== "running") return;
      const was = state.unlocked;
      state.unlocked = true;
      if (!was) onFirstUnlock();
      if (state.musicTrack !== "none") activateMusic();
    };
    if (ctx.state === "suspended" || ctx.state === "interrupted") {
      try {
        const promise = ctx.resume();
        if (promise && promise.then) promise.then(finish, () => {});
      } catch (error) { /* ignore */ }
    } else {
      finish();
    }
  }

  function preload() {
    /* Called during boot after the confirmation gate click (which already
       unlocked audio). Warm the first track + samples now. */
    state.preloaded = true;
    if (state.ctx) onFirstUnlock();
  }

  function setVolume(volume) {
    state.volume = NS.engine.clamp(Number(volume) || 0, 0, 1);
    if (state.master && state.ctx) {
      state.master.gain.setTargetAtTime(state.muted ? 0 : state.volume, state.ctx.currentTime, 0.05);
    }
  }

  function setMuted(muted) {
    state.muted = !!muted;
    setVolume(state.volume);
  }

  /* Separate music / SFX / ambience levels (Advanced Settings + presets). */
  function setMix(levels) {
    const c = NS.engine.clamp;
    if (levels.music !== undefined) state.musicVolume = c(Number(levels.music) || 0, 0, 1);
    if (levels.sfx !== undefined) state.sfxVolume = c(Number(levels.sfx) || 0, 0, 1);
    if (levels.ambience !== undefined) state.ambienceVolume = c(Number(levels.ambience) || 0, 0, 1);
    const ctx = state.ctx;
    if (ctx) {
      const t = ctx.currentTime;
      if (state.musicBus) state.musicBus.gain.setTargetAtTime(state.musicVolume, t, 0.08);
      if (state.sfxBus) state.sfxBus.gain.setTargetAtTime(state.sfxVolume, t, 0.05);
      if (state.ambienceBus) state.ambienceBus.gain.setTargetAtTime(state.ambienceVolume, t, 0.15);
    }
  }

  /* Pause effect on the music: duck the level, send it through the long
     pause reverb and slow the playing track a little. Called by duck() and
     when a new track starts while a pause menu is still open. */
  function applyPauseFx(ctx) {
    if (!ctx) return;
    const t = ctx.currentTime;
    const on = state.ducked;
    if (state.musicDuck) {
      const target = on ? DUCK_LEVEL : 1;
      try { state.musicDuck.gain.setTargetAtTime(target, t, 0.1); }
      catch (error) { try { state.musicDuck.gain.value = target; } catch (error2) { /* ignore */ } }
    }
    if (state.pauseSend) {
      const wet = on ? PAUSE_REVERB : 0;
      try {
        state.pauseSend.gain.cancelScheduledValues(t);
        state.pauseSend.gain.setTargetAtTime(wet, t, PAUSE_FX_TC);
      } catch (error) { try { state.pauseSend.gain.value = wet; } catch (error2) { /* ignore */ } }
    }
    const rate = on ? PAUSE_RATE : 1;
    const cur = state.music.current;
    if (cur && cur.source && cur.source.playbackRate) {
      try {
        cur.source.playbackRate.cancelScheduledValues(t);
        cur.source.playbackRate.setTargetAtTime(rate, t, PAUSE_FX_TC);
      } catch (error) { try { cur.source.playbackRate.value = rate; } catch (error2) { /* ignore */ } }
    }
    if (state.music.elem && state.music.mode === "element") {
      try { state.music.elem.playbackRate = rate; } catch (error) { /* ignore */ }
    }
  }

  /* Pause music: duck + reverb + slow (on = true), normal playback (false). */
  function duck(on) {
    state.ducked = !!on;
    applyPauseFx(state.ctx);
  }

  /* One procedural ambience bed (rain / wind / storm / deck drone) whose
     filter and gain slide between environment states instead of cutting. */
  const AMBIENCE_TONES = {
    rain:  { type: "bandpass", freq: 2400, q: 0.45, level: 0.26 },
    wind:  { type: "bandpass", freq: 420, q: 0.8, level: 0.34 },
    storm: { type: "lowpass", freq: 260, q: 0.7, level: 0.55 },
    fog:   { type: "lowpass", freq: 480, q: 0.5, level: 0.2 },
    city:  { type: "lowpass", freq: 180, q: 0.6, level: 0.1 },
    none:  { type: "lowpass", freq: 200, q: 0.5, level: 0 }
  };

  function setAmbience(kind, level) {
    const ctx = ensureContext();
    const tone = AMBIENCE_TONES[kind] || AMBIENCE_TONES.none;
    state.ambience.kind = kind;
    if (!ctx || !state.ambienceBus) return;
    if (!state.ambience.src) {
      const src = ctx.createBufferSource();
      src.buffer = state.noiseBuffer;
      src.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = tone.type;
      filter.frequency.value = tone.freq;
      filter.Q.value = tone.q;
      const g = ctx.createGain();
      g.gain.value = 0.0001;
      src.connect(filter); filter.connect(g); g.connect(state.ambienceBus);
      try { src.start(); } catch (e) { /* already started */ }
      state.ambience.src = src;
      state.ambience.filter = filter;
      state.ambience.gain = g;
    }
    const t = ctx.currentTime;
    const f = state.ambience.filter;
    const g = state.ambience.gain;
    if (f) {
      f.type = tone.type;
      f.frequency.setTargetAtTime(tone.freq, t, 0.6);
      f.Q.setTargetAtTime(tone.q, t, 0.6);
    }
    if (g) {
      const target = Math.max(0.0001, tone.level * (level === undefined ? 1 : level));
      g.gain.setTargetAtTime(target, t, 0.8);
    }
  }

  function toggleMute() {
    setMuted(!state.muted);
    NS.engine.setSetting("muted", state.muted);
    return state.muted;
  }

  /* ================================================================== *
   * Synth SFX voice helpers (fallback bank below)
   * ================================================================== */
  function env(gainNode, t0, attack, hold, release, peak) {
    const g = gainNode.gain;
    const p = peak === undefined ? 1 : peak;
    g.setValueAtTime(0.0001, t0);
    g.exponentialRampToValueAtTime(Math.max(0.0002, p), t0 + attack);
    g.setValueAtTime(Math.max(0.0002, p), t0 + attack + hold);
    g.exponentialRampToValueAtTime(0.0001, t0 + attack + hold + release);
  }

  let pendingSpatial = null;

  function voice(budget, build) {
    const ctx = state.ctx;
    if (!ctx || !state.unlocked) return;
    if (state.activeVoices > 34) return; /* voice-pool limiter */
    state.activeVoices += 1;
    try {
      const out = ctx.createGain();
      let tail = out;
      const spatial = pendingSpatial;
      if (spatial) {
        const g = ctx.createGain();
        g.gain.value = Math.max(0.04, Math.min(1, spatial.gain));
        out.connect(g);
        tail = g;
        if (ctx.createStereoPanner) {
          const p = ctx.createStereoPanner();
          p.pan.value = Math.max(-0.95, Math.min(0.95, spatial.pan));
          g.connect(p);
          tail = p;
        }
      }
      tail.connect(state.sfxBus);
      const t0 = ctx.currentTime + 0.001;
      const stopAt = build(out, ctx, t0);
      const life = (stopAt - t0) + 0.25;
      window.setTimeout(() => {
        state.activeVoices = Math.max(0, state.activeVoices - 1);
        try { out.disconnect(); } catch (e) { /* already gone */ }
      }, life * 1000 + 60);
    } catch (error) { /* never let audio break the game */ }
  }

  function osc(ctx, type, freq, detune) {
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    if (detune) o.detune.value = detune;
    return o;
  }

  function noise(ctx) {
    const src = ctx.createBufferSource();
    src.buffer = state.noiseBuffer;
    src.loop = true;
    src.playbackRate.value = 0.9 + Math.random() * 0.2;
    return src;
  }

  function bp(ctx, freq, q) {
    const f = ctx.createBiquadFilter();
    f.type = "bandpass";
    f.frequency.value = freq;
    f.Q.value = q || 1;
    return f;
  }

  function lp(ctx, freq) {
    const f = ctx.createBiquadFilter();
    f.type = "lowpass";
    f.frequency.value = freq;
    return f;
  }

  /* ================================================================== *
   * Synth SFX bank (procedural fallback for every named sound)
   * ================================================================== */
  const SFX = {
    uiHover: () => voice(0, (out, ctx, t) => {
      const o = osc(ctx, "sine", 1400);
      const g = ctx.createGain();
      o.connect(g); g.connect(out);
      env(g, t, 0.004, 0.01, 0.05, 0.06);
      o.start(t); o.stop(t + 0.09);
      return t + 0.09;
    }),

    uiClick: () => voice(0, (out, ctx, t) => {
      const o = osc(ctx, "square", 620);
      const o2 = osc(ctx, "sine", 1860);
      const g = ctx.createGain();
      o.connect(g); o2.connect(g); g.connect(out);
      env(g, t, 0.002, 0.008, 0.06, 0.09);
      o.start(t); o2.start(t); o.stop(t + 0.1); o2.stop(t + 0.1);
      return t + 0.1;
    }),

    uiAccept: () => voice(0, (out, ctx, t) => {
      [520, 780, 1040].forEach((f, i) => {
        const o = osc(ctx, "sine", f);
        const g = ctx.createGain();
        o.connect(g); g.connect(out);
        env(g, t + i * 0.035, 0.004, 0.02, 0.12, 0.1);
        o.start(t + i * 0.035); o.stop(t + i * 0.035 + 0.16);
      });
      return t + 0.3;
    }),

    uiBack: () => voice(0, (out, ctx, t) => {
      [760, 420].forEach((f, i) => {
        const o = osc(ctx, "sine", f);
        const g = ctx.createGain();
        o.connect(g); g.connect(out);
        env(g, t + i * 0.04, 0.004, 0.01, 0.09, 0.09);
        o.start(t + i * 0.04); o.stop(t + i * 0.04 + 0.12);
      });
      return t + 0.24;
    }),

    shootPistol: () => voice(0, (out, ctx, t) => {
      /* punchy body + mechanical snap + short noise crack */
      const body = osc(ctx, "triangle", 180);
      const bodyG = ctx.createGain();
      const snap = osc(ctx, "square", 900);
      const snapG = ctx.createGain();
      const nz = noise(ctx);
      const nf = bp(ctx, 2600, 0.8);
      const ng = ctx.createGain();
      body.connect(bodyG); bodyG.connect(out);
      snap.connect(snapG); snapG.connect(out);
      nz.connect(nf); nf.connect(ng); ng.connect(out);
      env(bodyG, t, 0.002, 0.005, 0.07, 0.5);
      env(snapG, t, 0.001, 0.003, 0.03, 0.22);
      env(ng, t, 0.001, 0.004, 0.05, 0.35);
      body.frequency.exponentialRampToValueAtTime(70, t + 0.08);
      body.start(t); snap.start(t); nz.start(t);
      body.stop(t + 0.1); snap.stop(t + 0.05); nz.stop(t + 0.07);
      return t + 0.12;
    }),

    shootSmg: () => voice(0, (out, ctx, t) => {
      const body = osc(ctx, "sawtooth", 240);
      const g = ctx.createGain();
      const nz = noise(ctx);
      const nf = bp(ctx, 3400, 1.2);
      const ng = ctx.createGain();
      body.connect(g); g.connect(out);
      nz.connect(nf); nf.connect(ng); ng.connect(out);
      env(g, t, 0.001, 0.003, 0.045, 0.34);
      env(ng, t, 0.001, 0.002, 0.035, 0.3);
      body.frequency.exponentialRampToValueAtTime(110, t + 0.05);
      body.start(t); nz.start(t);
      body.stop(t + 0.07); nz.stop(t + 0.05);
      return t + 0.09;
    }),

    shootAr: () => voice(0, (out, ctx, t) => {
      const body = osc(ctx, "square", 150);
      const g = ctx.createGain();
      const nz = noise(ctx);
      const nf = bp(ctx, 1800, 0.9);
      const ng = ctx.createGain();
      body.connect(g); g.connect(out);
      nz.connect(nf); nf.connect(ng); ng.connect(out);
      env(g, t, 0.002, 0.004, 0.09, 0.42);
      env(ng, t, 0.001, 0.003, 0.07, 0.4);
      body.frequency.exponentialRampToValueAtTime(60, t + 0.1);
      body.start(t); nz.start(t);
      body.stop(t + 0.12); nz.stop(t + 0.09);
      return t + 0.14;
    }),

    shootShotgun: () => voice(0, (out, ctx, t) => {
      /* big layered boom: sub thump + wide noise blast */
      const sub = osc(ctx, "sine", 90);
      const subG = ctx.createGain();
      const nz = noise(ctx);
      const nf = bp(ctx, 1200, 0.5);
      const ng = ctx.createGain();
      const crack = osc(ctx, "square", 480);
      const cg = ctx.createGain();
      sub.connect(subG); subG.connect(out);
      nz.connect(nf); nf.connect(ng); ng.connect(out);
      crack.connect(cg); cg.connect(out);
      env(subG, t, 0.002, 0.02, 0.16, 0.7);
      env(ng, t, 0.002, 0.02, 0.2, 0.55);
      env(cg, t, 0.001, 0.006, 0.05, 0.3);
      sub.frequency.exponentialRampToValueAtTime(38, t + 0.18);
      sub.start(t); nz.start(t); crack.start(t);
      sub.stop(t + 0.2); nz.stop(t + 0.23); crack.stop(t + 0.07);
      return t + 0.26;
    }),

    dry: () => voice(0, (out, ctx, t) => {
      const o = osc(ctx, "square", 3200);
      const g = ctx.createGain();
      o.connect(g); g.connect(out);
      env(g, t, 0.001, 0.004, 0.02, 0.07);
      o.start(t); o.stop(t + 0.03);
      return t + 0.05;
    }),

    reload: () => voice(0, (out, ctx, t) => {
      [0, 0.09].forEach((dt, i) => {
        const o = osc(ctx, "square", i ? 340 : 520);
        const g = ctx.createGain();
        o.connect(g); g.connect(out);
        env(g, t + dt, 0.002, 0.005, 0.05, 0.12);
        o.start(t + dt); o.stop(t + dt + 0.07);
      });
      return t + 0.2;
    }),

    jump: () => voice(0, (out, ctx, t) => {
      const o = osc(ctx, "sine", 300);
      const g = ctx.createGain();
      o.connect(g); g.connect(out);
      env(g, t, 0.004, 0.01, 0.12, 0.16);
      o.frequency.exponentialRampToValueAtTime(560, t + 0.14);
      o.start(t); o.stop(t + 0.17);
      return t + 0.2;
    }),

    doubleJump: () => voice(0, (out, ctx, t) => {
      const o = osc(ctx, "triangle", 420);
      const g = ctx.createGain();
      o.connect(g); g.connect(out);
      env(g, t, 0.004, 0.015, 0.16, 0.2);
      o.frequency.setValueAtTime(420, t);
      o.frequency.exponentialRampToValueAtTime(880, t + 0.08);
      o.frequency.exponentialRampToValueAtTime(660, t + 0.18);
      o.start(t); o.stop(t + 0.22);
      return t + 0.24;
    }),

    dash: () => voice(0, (out, ctx, t) => {
      const nz = noise(ctx);
      const f = bp(ctx, 700, 0.7);
      const g = ctx.createGain();
      nz.connect(f); f.connect(g); g.connect(out);
      env(g, t, 0.01, 0.02, 0.18, 0.35);
      f.frequency.setValueAtTime(500, t);
      f.frequency.exponentialRampToValueAtTime(2400, t + 0.2);
      nz.start(t); nz.stop(t + 0.24);
      return t + 0.28;
    }),

    slide: () => voice(0, (out, ctx, t) => {
      const nz = noise(ctx);
      const f = bp(ctx, 420, 1.4);
      const g = ctx.createGain();
      nz.connect(f); f.connect(g); g.connect(out);
      env(g, t, 0.02, 0.12, 0.2, 0.22);
      nz.start(t); nz.stop(t + 0.36);
      return t + 0.4;
    }),

    land: () => voice(0, (out, ctx, t) => {
      const o = osc(ctx, "sine", 120);
      const g = ctx.createGain();
      const nz = noise(ctx);
      const nf = lp(ctx, 500);
      const ng = ctx.createGain();
      o.connect(g); g.connect(out);
      nz.connect(nf); nf.connect(ng); ng.connect(out);
      env(g, t, 0.002, 0.01, 0.1, 0.3);
      env(ng, t, 0.001, 0.01, 0.07, 0.2);
      o.frequency.exponentialRampToValueAtTime(60, t + 0.1);
      o.start(t); nz.start(t);
      o.stop(t + 0.12); nz.stop(t + 0.1);
      return t + 0.15;
    }),

    hit: () => voice(0, (out, ctx, t) => {
      const o = osc(ctx, "triangle", 200);
      const g = ctx.createGain();
      const nz = noise(ctx);
      const nf = bp(ctx, 900, 0.9);
      const ng = ctx.createGain();
      o.connect(g); g.connect(out);
      nz.connect(nf); nf.connect(ng); ng.connect(out);
      env(g, t, 0.002, 0.008, 0.09, 0.3);
      env(ng, t, 0.001, 0.006, 0.06, 0.22);
      o.frequency.exponentialRampToValueAtTime(90, t + 0.1);
      o.start(t); nz.start(t);
      o.stop(t + 0.12); nz.stop(t + 0.09);
      return t + 0.14;
    }),

    crit: () => voice(0, (out, ctx, t) => {
      [880, 1320, 1760].forEach((f, i) => {
        const o = osc(ctx, "sine", f);
        const g = ctx.createGain();
        o.connect(g); g.connect(out);
        env(g, t + i * 0.02, 0.002, 0.01, 0.1, 0.12);
        o.start(t + i * 0.02); o.stop(t + i * 0.02 + 0.13);
      });
      return t + 0.3;
    }),

    kill: () => voice(0, (out, ctx, t) => {
      const o = osc(ctx, "sawtooth", 340);
      const g = ctx.createGain();
      const f = lp(ctx, 1800);
      o.connect(f); f.connect(g); g.connect(out);
      env(g, t, 0.002, 0.01, 0.16, 0.2);
      o.frequency.setValueAtTime(340, t);
      o.frequency.exponentialRampToValueAtTime(160, t + 0.2);
      o.start(t); o.stop(t + 0.24);
      return t + 0.28;
    }),

    ragdoll: () => voice(0, (out, ctx, t) => {
      const o = osc(ctx, "sine", 90);
      const g = ctx.createGain();
      const nz = noise(ctx);
      const nf = lp(ctx, 380);
      const ng = ctx.createGain();
      o.connect(g); g.connect(out);
      nz.connect(nf); nf.connect(ng); ng.connect(out);
      env(g, t, 0.002, 0.02, 0.16, 0.4);
      env(ng, t, 0.002, 0.02, 0.12, 0.25);
      o.start(t); nz.start(t);
      o.stop(t + 0.2); nz.stop(t + 0.16);
      return t + 0.24;
    }),

    push: () => voice(0, (out, ctx, t) => {
      const o = osc(ctx, "sawtooth", 160);
      const g = ctx.createGain();
      const f = lp(ctx, 900);
      o.connect(f); f.connect(g); g.connect(out);
      env(g, t, 0.005, 0.03, 0.14, 0.4);
      o.frequency.exponentialRampToValueAtTime(70, t + 0.16);
      o.start(t); o.stop(t + 0.2);
      return t + 0.24;
    }),

    /* Melee / takedown voices ported from the original FAULTLINE sound design. */
    punch: () => voice(0, (out, ctx, t) => {
      const o = osc(ctx, "triangle", 115);
      const g = ctx.createGain();
      o.connect(g); g.connect(out);
      env(g, t, 0.004, 0.03, 0.09, 0.2);
      o.frequency.exponentialRampToValueAtTime(62, t + 0.08);
      const nz = noise(ctx);
      const nf = lp(ctx, 520);
      const ng = ctx.createGain();
      nz.connect(nf); nf.connect(ng); ng.connect(out);
      env(ng, t, 0.002, 0.02, 0.06, 0.12);
      o.start(t); nz.start(t); o.stop(t + 0.14); nz.stop(t + 0.12);
      return t + 0.18;
    }),

    kick: () => voice(0, (out, ctx, t) => {
      const o = osc(ctx, "sine", 92);
      const g = ctx.createGain();
      o.connect(g); g.connect(out);
      env(g, t, 0.004, 0.05, 0.12, 0.26);
      o.frequency.exponentialRampToValueAtTime(35, t + 0.15);
      const nz = noise(ctx);
      const nf = lp(ctx, 380);
      const ng = ctx.createGain();
      nz.connect(nf); nf.connect(ng); ng.connect(out);
      env(ng, t, 0.002, 0.04, 0.08, 0.14);
      o.start(t); nz.start(t); o.stop(t + 0.2); nz.stop(t + 0.16);
      return t + 0.26;
    }),

    takedownStart: () => voice(0, (out, ctx, t) => {
      const nz = noise(ctx);
      const nf = bp(ctx, 1320, 1.1);
      const ng = ctx.createGain();
      nz.connect(nf); nf.connect(ng); ng.connect(out);
      env(ng, t, 0.004, 0.04, 0.07, 0.18);
      const o = osc(ctx, "triangle", 360);
      const g = ctx.createGain();
      o.connect(g); g.connect(out);
      env(g, t, 0.004, 0.04, 0.08, 0.14);
      o.frequency.exponentialRampToValueAtTime(980, t + 0.12);
      nz.start(t); o.start(t); nz.stop(t + 0.14); o.stop(t + 0.15);
      return t + 0.2;
    }),

    takedownImpact: () => voice(0, (out, ctx, t) => {
      const o = osc(ctx, "triangle", 118);
      const g = ctx.createGain();
      o.connect(g); g.connect(out);
      env(g, t, 0.004, 0.03, 0.08, 0.26);
      o.frequency.exponentialRampToValueAtTime(42, t + 0.1);
      const nz = noise(ctx);
      const nf = lp(ctx, 430);
      const ng = ctx.createGain();
      nz.connect(nf); nf.connect(ng); ng.connect(out);
      env(ng, t, 0.002, 0.025, 0.07, 0.16);
      o.start(t); nz.start(t); o.stop(t + 0.15); nz.stop(t + 0.12);
      return t + 0.2;
    }),

    takedownFinish: () => voice(0, (out, ctx, t) => {
      const nz = noise(ctx);
      const nf = bp(ctx, 740, 1.25);
      const ng = ctx.createGain();
      nz.connect(nf); nf.connect(ng); ng.connect(out);
      env(ng, t, 0.002, 0.05, 0.11, 0.24);
      const nz2 = noise(ctx);
      const hf = bp(ctx, 2600, 1.4);
      const hg = ctx.createGain();
      nz2.connect(hf); hf.connect(hg); hg.connect(out);
      env(hg, t, 0.002, 0.02, 0.05, 0.16);
      const o = osc(ctx, "sawtooth", 210);
      const g = ctx.createGain();
      const f = lp(ctx, 1100);
      o.connect(f); f.connect(g); g.connect(out);
      env(g, t, 0.006, 0.06, 0.14, 0.2);
      o.frequency.exponentialRampToValueAtTime(52, t + 0.2);
      nz.start(t); nz2.start(t); o.start(t);
      nz.stop(t + 0.17); nz2.stop(t + 0.09); o.stop(t + 0.24);
      return t + 0.3;
    }),

    pickup: () => voice(0, (out, ctx, t) => {
      [660, 990].forEach((f, i) => {
        const o = osc(ctx, "sine", f);
        const g = ctx.createGain();
        o.connect(g); g.connect(out);
        env(g, t + i * 0.05, 0.004, 0.02, 0.12, 0.12);
        o.start(t + i * 0.05); o.stop(t + i * 0.05 + 0.15);
      });
      return t + 0.3;
    }),

    heart: () => voice(0, (out, ctx, t) => {
      const o = osc(ctx, "sine", 520);
      const g = ctx.createGain();
      o.connect(g); g.connect(out);
      env(g, t, 0.006, 0.02, 0.2, 0.2);
      o.frequency.exponentialRampToValueAtTime(780, t + 0.12);
      o.start(t); o.stop(t + 0.25);
      return t + 0.28;
    }),

    checkpoint: () => voice(0, (out, ctx, t) => {
      [523, 659, 784].forEach((f, i) => {
        const o = osc(ctx, "sine", f);
        const g = ctx.createGain();
        o.connect(g); g.connect(out);
        env(g, t + i * 0.07, 0.005, 0.03, 0.22, 0.12);
        o.start(t + i * 0.07); o.stop(t + i * 0.07 + 0.26);
      });
      return t + 0.5;
    }),

    style: () => voice(0, (out, ctx, t) => {
      const o = osc(ctx, "triangle", 700);
      const g = ctx.createGain();
      o.connect(g); g.connect(out);
      env(g, t, 0.003, 0.01, 0.14, 0.14);
      o.frequency.exponentialRampToValueAtTime(1200, t + 0.1);
      o.start(t); o.stop(t + 0.16);
      return t + 0.2;
    }),

    overdrive: () => voice(0, (out, ctx, t) => {
      const o = osc(ctx, "sawtooth", 220);
      const g = ctx.createGain();
      const f = lp(ctx, 2400);
      o.connect(f); f.connect(g); g.connect(out);
      env(g, t, 0.02, 0.1, 0.5, 0.25);
      o.frequency.exponentialRampToValueAtTime(880, t + 0.4);
      o.start(t); o.stop(t + 0.6);
      return t + 0.7;
    }),

    bossSpawn: () => voice(0, (out, ctx, t) => {
      const o = osc(ctx, "sawtooth", 110);
      const o2 = osc(ctx, "sawtooth", 113);
      const g = ctx.createGain();
      const f = lp(ctx, 1400);
      o.connect(f); o2.connect(f); f.connect(g); g.connect(out);
      env(g, t, 0.08, 0.3, 0.9, 0.3);
      o.start(t); o2.start(t);
      o.stop(t + 1.3); o2.stop(t + 1.3);
      return t + 1.4;
    }),

    bossHit: () => voice(0, (out, ctx, t) => {
      const o = osc(ctx, "square", 300);
      const g = ctx.createGain();
      const f = bp(ctx, 700, 2);
      o.connect(f); f.connect(g); g.connect(out);
      env(g, t, 0.002, 0.02, 0.14, 0.24);
      o.frequency.exponentialRampToValueAtTime(140, t + 0.14);
      o.start(t); o.stop(t + 0.18);
      return t + 0.22;
    }),

    thunder: () => voice(0, (out, ctx, t) => {
      const nz = noise(ctx);
      const f = lp(ctx, 400);
      const g = ctx.createGain();
      nz.connect(f); f.connect(g); g.connect(out);
      env(g, t, 0.01, 0.1, 1.2, 0.5);
      f.frequency.setValueAtTime(900, t);
      f.frequency.exponentialRampToValueAtTime(120, t + 1.2);
      nz.start(t); nz.stop(t + 1.4);
      return t + 1.5;
    }),

    glass: () => voice(0, (out, ctx, t) => {
      [1800, 2400, 3100, 4200].forEach((f, i) => {
        const o = osc(ctx, "sine", f);
        const g = ctx.createGain();
        o.connect(g); g.connect(out);
        env(g, t + i * 0.012, 0.001, 0.005, 0.18, 0.1);
        o.start(t + i * 0.012); o.stop(t + i * 0.012 + 0.2);
      });
      const nz = noise(ctx);
      const nf = bp(ctx, 3600, 1.5);
      const ng = ctx.createGain();
      nz.connect(nf); nf.connect(ng); ng.connect(out);
      env(ng, t, 0.001, 0.02, 0.25, 0.2);
      nz.start(t); nz.stop(t + 0.3);
      return t + 0.34;
    }),

    wind: () => voice(0, (out, ctx, t) => {
      const nz = noise(ctx);
      const f = bp(ctx, 500, 0.4);
      const g = ctx.createGain();
      nz.connect(f); f.connect(g); g.connect(out);
      env(g, t, 0.3, 0.5, 0.8, 0.18);
      f.frequency.setValueAtTime(400, t);
      f.frequency.linearRampToValueAtTime(800, t + 1.4);
      nz.start(t); nz.stop(t + 1.8);
      return t + 1.9;
    }),

    death: () => voice(0, (out, ctx, t) => {
      const o = osc(ctx, "sawtooth", 440);
      const g = ctx.createGain();
      const f = lp(ctx, 2000);
      o.connect(f); f.connect(g); g.connect(out);
      env(g, t, 0.02, 0.1, 1.4, 0.3);
      o.frequency.exponentialRampToValueAtTime(55, t + 1.5);
      o.start(t); o.stop(t + 1.6);
      return t + 1.7;
    }),

    loopClear: () => voice(0, (out, ctx, t) => {
      const notes = [523, 659, 784, 1046, 1318];
      notes.forEach((f, i) => {
        const o = osc(ctx, "sine", f);
        const g = ctx.createGain();
        o.connect(g); g.connect(out);
        env(g, t + i * 0.1, 0.01, 0.05, 0.4, 0.14);
        o.start(t + i * 0.1); o.stop(t + i * 0.1 + 0.5);
      });
      return t + 1.1;
    }),

    error: () => voice(0, (out, ctx, t) => {
      const o = osc(ctx, "square", 180);
      const g = ctx.createGain();
      o.connect(g); g.connect(out);
      env(g, t, 0.005, 0.05, 0.25, 0.14);
      o.start(t); o.stop(t + 0.32);
      return t + 0.36;
    })
  };

  /* ================================================================== *
   * Real sample playback + SFX dispatch
   * ================================================================== */
  function decodeAudio(ctx, data) {
    return new Promise((resolve, reject) => {
      let settled = false;
      const ok = (buffer) => { if (!settled && buffer) { settled = true; resolve(buffer); } };
      const bad = (error) => { if (!settled) { settled = true; reject(error || new Error("decode failed")); } };
      try {
        const result = ctx.decodeAudioData(data, ok, bad);
        if (result && typeof result.then === "function") result.then(ok, bad);
      } catch (error) { bad(error); }
    });
  }

  function preloadSamples() {
    const ctx = state.ctx;
    if (!ctx || state.samplesLoading) return;
    state.samplesLoading = true;
    if (typeof window.fetch !== "function" || location.protocol === "file:") return;
    const byFile = Object.create(null);
    for (const name of Object.keys(SFX_SAMPLES)) {
      const file = SFX_SAMPLES[name].file;
      if (!byFile[file]) byFile[file] = [];
      byFile[file].push(name);
    }
    for (const file of Object.keys(byFile)) {
      window.fetch(SFX_DIR + file)
        .then((response) => {
          if (!response.ok) throw new Error("HTTP " + response.status);
          return response.arrayBuffer();
        })
        .then((data) => decodeAudio(ctx, data))
        .then((buffer) => {
          if (!buffer) return;
          for (const name of byFile[file]) state.samples[name] = buffer;
        })
        .catch(() => { /* the synth voice stays as the fallback */ });
    }
  }

  function playSample(ctx, name, buffer, spatial) {
    if (!state.unlocked || ctx.state !== "running") return false;
    if (state.activeVoices > 40) return true; /* pool is full: skip, never stack */
    const spec = SFX_SAMPLES[name] || {};
    const now = ctx.currentTime;
    let src = null, gain = null, tail = null;
    try {
      src = ctx.createBufferSource();
      src.buffer = buffer;
      const jitter = spec.jitter || 0;
      const rate = (spec.rate || 1) * (1 + (Math.random() * 2 - 1) * jitter);
      src.playbackRate.value = Math.max(0.5, Math.min(2, rate));
      gain = ctx.createGain();
      gain.gain.value = (spec.gain === undefined ? 0.8 : spec.gain) * (0.92 + Math.random() * 0.16);
      src.connect(gain);
      tail = gain;
      if (spatial) {
        const sg = ctx.createGain();
        sg.gain.value = Math.max(0.05, Math.min(1, spatial.gain));
        gain.connect(sg);
        tail = sg;
        if (ctx.createStereoPanner) {
          const p = ctx.createStereoPanner();
          p.pan.value = Math.max(-0.95, Math.min(0.95, spatial.pan));
          sg.connect(p);
          tail = p;
        }
      }
      tail.connect(state.sfxBus);
    } catch (error) {
      return false;
    }
    state.activeVoices += 1;
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      state.activeVoices = Math.max(0, state.activeVoices - 1);
      try { src.disconnect(); } catch (e) { /* ignore */ }
      try { gain.disconnect(); } catch (e) { /* ignore */ }
      if (tail && tail !== gain) { try { tail.disconnect(); } catch (e) { /* ignore */ } }
    };
    src.onended = finish;
    try {
      src.start(now);
      const life = Math.min(8, buffer.duration / src.playbackRate.value);
      window.setTimeout(finish, (life + 0.6) * 1000);
      return true;
    } catch (error) {
      finish();
      return false;
    }
  }

  /* Rate-limit helpers per SFX name (avoid machine-gun spam of identical
     voices at high fire rates - each shot still gets its own voice). */
  function sfx(name, options) {
    const ctx = state.ctx;
    if (!ctx) return;
    if (ctx.state === "suspended" && state.unlocked) { try { ctx.resume(); } catch (e) { /* ignore */ } }
    if (state.unlocked && !state.samplesLoading) preloadSamples();
    const hasSynth = typeof SFX[name] === "function";
    const hasSample = !!state.samples[name];
    if (!hasSynth && !hasSample) { pendingSpatial = null; return; }
    if (options && options.minInterval) {
      const key = name + (options.key || "");
      const last = state.lastSfx[key] || 0;
      const t = performance.now();
      if (t - last < options.minInterval) { pendingSpatial = null; return; }
      state.lastSfx[key] = t;
    }
    const spatial = pendingSpatial;
    pendingSpatial = null;
    if (hasSample && playSample(ctx, name, state.samples[name], spatial)) return;
    if (hasSynth) {
      pendingSpatial = spatial;
      try { SFX[name](); } finally { pendingSpatial = null; }
    }
  }

  /* Positional wrapper: pan + distance falloff relative to a listener x. */
  function sfxAt(name, worldX, listenerX, options) {
    if (!state.ctx) return;
    const dx = (Number(worldX) || 0) - (Number(listenerX) || 0);
    const pan = Math.max(-0.9, Math.min(0.9, dx / 700));
    const gain = Math.max(0.12, Math.min(1, 1 - Math.abs(dx) / 1400));
    pendingSpatial = { pan, gain };
    sfx(name, options);
    pendingSpatial = null;
  }

  /* ================================================================== *
   * Music loading: raw prefetch + decode (OGG first, MP3 fallback)
   * ================================================================== */
  let _oggOk = null;
  function oggDecodable() {
    if (_oggOk !== null) return _oggOk;
    try {
      const probe = document.createElement("audio");
      _oggOk = probe.canPlayType('audio/ogg; codecs="vorbis"') !== "";
    } catch (error) { _oggOk = true; }
    return _oggOk;
  }

  function trackUrls(key) {
    const def = MUSIC[key];
    if (!def) return [];
    const ogg = { url: MUSIC_DIR + def.base + ".ogg", type: 'audio/ogg; codecs="vorbis"' };
    const mp3 = { url: MUSIC_DIR + def.base + ".mp3", type: "audio/mpeg" };
    return oggDecodable() ? [ogg, mp3] : [mp3, ogg];
  }

  function prefetchRaw(key) {
    const m = state.music;
    if (m.raw.has(key) || m.rawJobs.has(key)) return;
    if (typeof window.fetch !== "function" || location.protocol === "file:") return;
    const urls = trackUrls(key);
    const job = (async () => {
      for (const src of urls) {
        try {
          const response = await window.fetch(src.url);
          if (!response.ok) continue;
          const data = await response.arrayBuffer();
          if (data && data.byteLength > 1024) { m.raw.set(key, data); return; }
        } catch (error) { /* try the next source */ }
      }
    })();
    m.rawJobs.set(key, job);
    job.then(() => m.rawJobs.delete(key), () => m.rawJobs.delete(key));
  }

  function trimBuffers() {
    const m = state.music;
    while (m.buffers.size > 2) {
      const oldest = m.buffers.keys().next().value;
      m.buffers.delete(oldest);
    }
  }

  function loadBuffer(key) {
    const m = state.music;
    if (m.buffers.has(key)) {
      const cached = m.buffers.get(key);
      m.buffers.delete(key);
      m.buffers.set(key, cached);
      return Promise.resolve(cached);
    }
    if (m.loading.has(key)) return m.loading.get(key);
    const ctx = state.ctx;
    if (!ctx) return Promise.resolve(null);
    const job = (async () => {
      /* 1. prefetched bytes (fast path) */
      const pre = m.raw.get(key);
      if (pre) {
        try {
          const buffer = await decodeAudio(ctx, pre);
          if (buffer) { m.buffers.set(key, buffer); trimBuffers(); return buffer; }
        } catch (error) { /* corrupt prefetch: fall through to a fresh fetch */ }
      }
      /* 2. fetch each source in order (ogg/mp3 depends on the browser) */
      if (typeof window.fetch === "function" && location.protocol !== "file:") {
        for (const src of trackUrls(key)) {
          try {
            const response = await window.fetch(src.url);
            if (!response.ok) continue;
            const data = await response.arrayBuffer();
            if (!data || data.byteLength <= 1024) continue;
            const buffer = await decodeAudio(ctx, data);
            if (buffer) { m.buffers.set(key, buffer); trimBuffers(); return buffer; }
          } catch (error) { /* next source */ }
        }
      }
      return null;
    })();
    m.loading.set(key, job);
    const clear = () => m.loading.delete(key);
    job.then(clear, clear);
    return job;
  }

  /* ================================================================== *
   * Music playback: ONE track at a time, crossfaded
   * ================================================================== */
  function startBufferTrack(key, buffer) {
    const ctx = state.ctx, m = state.music;
    const def = MUSIC[key];
    if (!ctx || !def || ctx.state !== "running") return false;
    try {
      const gain = ctx.createGain();
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.loop = true;
      /* a track that starts while the pause menu is open plays slowed at once */
      src.playbackRate.value = state.ducked ? PAUSE_RATE : 1;
      src.connect(gain);
      gain.connect(state.musicBus);
      const now = ctx.currentTime;
      const level = Math.max(0.0001, def.gain);
      gain.gain.cancelScheduledValues(now);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(level, now + FADE_IN_S);
      src.start(now);
      const entry = { key, gain, source: src };
      m.current = entry;
      m.mode = "webaudio";
      src.onended = () => { if (m.current === entry) { m.current = null; if (state.musicTrack === "none") m.mode = "idle"; } };
      return true;
    } catch (error) {
      return false;
    }
  }

  /* Fades the current track out and stops it. m.current is cleared at once so
     no stale source can ever be faded back in or stacked with the next track. */
  function fadeOutCurrent(fade) {
    const m = state.music, ctx = state.ctx;
    const old = m.current;
    m.current = null;
    if (!old || !ctx) return;
    const f = fade === undefined ? FADE_OUT_S : fade;
    try {
      const now = ctx.currentTime;
      const g = old.gain.gain;
      g.cancelScheduledValues(now);
      g.setValueAtTime(Math.max(0.0001, g.value), now);
      g.linearRampToValueAtTime(0.0001, now + f);
      if (old.source) {
        try { old.source.stop(now + f + 0.04); } catch (error) { /* ignore */ }
      }
      window.setTimeout(() => {
        try { if (old.source) { old.source.onended = null; old.source.disconnect(); } } catch (error) { /* ignore */ }
        try { old.gain.disconnect(); } catch (error) { /* ignore */ }
      }, (f + 0.5) * 1000);
    } catch (error) { /* ignore */ }
  }

  /* HTMLAudioElement fallback (file:// pages or a browser that refuses to
     decode the fetched bytes). One element, one track. */
  function stopElement() {
    const m = state.music;
    if (m.elemFade) { window.clearInterval(m.elemFade); m.elemFade = null; }
    m.elemKey = null;
    const el = m.elem;
    if (!el) return;
    try { el.onerror = null; el.pause(); } catch (error) { /* ignore */ }
  }

  function fadeElementTo(target, ms) {
    const m = state.music;
    const el = m.elem;
    if (!el) return;
    if (m.elemFade) { window.clearInterval(m.elemFade); m.elemFade = null; }
    const start = el.volume || 0;
    const goal = Math.max(0, Math.min(1, target));
    const steps = Math.max(1, Math.round(ms / 40));
    let i = 0;
    m.elemFade = window.setInterval(() => {
      i += 1;
      try { el.volume = Math.max(0, Math.min(1, start + (goal - start) * (i / steps))); } catch (error) { /* ignore */ }
      if (i >= steps && m.elemFade) { window.clearInterval(m.elemFade); m.elemFade = null; }
    }, 40);
  }

  function startElementTrack(key) {
    const m = state.music;
    let el = m.elem;
    if (!el) {
      try {
        el = new Audio();
        el.preload = "auto";
        m.elem = el;
      } catch (error) { return false; }
    }
    const urls = trackUrls(key).map((src) => src.url);
    if (!urls.length) return false;
    stopElement();
    const token = m.token;
    let index = 0;
    const tryNext = () => {
      if (m.token !== token) return;
      if (index >= urls.length) { m.elemKey = null; startSynthTrack(key); return; }
      const url = urls[index];
      el.onerror = () => { index += 1; tryNext(); };
      try {
        el.src = url;
        el.loop = true;
        el.volume = 0;
        el.preservesPitch = false;
        if ("mozPreservesPitch" in el) el.mozPreservesPitch = false;
        if ("webkitPreservesPitch" in el) el.webkitPreservesPitch = false;
        el.playbackRate = state.ducked ? PAUSE_RATE : 1;
        const promise = el.play();
        if (promise && promise.then) promise.then(() => { /* started */ }, () => { /* blocked until the next unlock */ });
      } catch (error) { index += 1; tryNext(); return; }
      m.elemKey = key;
      m.mode = "element";
      fadeElementTo(MUSIC[key].gain, FADE_IN_S * 1000);
    };
    tryNext();
    return true;
  }

  /* Procedural sequencer fallback (last resort when no real track loads). */
  function startSynthTrack(key) {
    const m = state.music;
    const def = MUSIC[key];
    if (!def || !state.ctx || state.ctx.state !== "running") return;
    state.synthTrack = TRACKS[def.synth] ? def.synth : "menu";
    stopSynth();
    m.mode = "synth";
    state.step = 0;
    startSequencer();
  }

  function stopSynth() {
    stopSequencer();
    if (state.music.mode === "synth") state.music.mode = "idle";
  }

  /* Starts (or retries) the requested track. Called from music(), unlock()
     and the buffer load promise; safe to call many times. */
  function activateMusic() {
    const m = state.music;
    const key = state.musicTrack;
    if (key === "none") return;
    const ctx = state.ctx;
    if (!ctx || ctx.state !== "running") return;
    const def = MUSIC[key];
    if (!def) return;
    if (m.current && m.current.key === key) return;
    stopElement();
    stopSequencer();
    const token = m.token;
    if (m.buffers.has(key)) {
      const buffer = m.buffers.get(key);
      m.buffers.delete(key);
      m.buffers.set(key, buffer);
      if (startBufferTrack(key, buffer)) return;
    }
    if (m.mode !== "loading" || !m.current) m.mode = "loading";
    loadBuffer(key).then((buffer) => {
      if (m.token !== token || state.musicTrack !== key) return;
      if (buffer && startBufferTrack(key, buffer)) return;
      if (!startElementTrack(key)) startSynthTrack(key);
    }, () => {
      if (m.token !== token || state.musicTrack !== key) return;
      if (!startElementTrack(key)) startSynthTrack(key);
    });
  }

  function music(name) {
    const m = state.music;
    const next = MUSIC[name] ? name : "none";
    if (state.musicTrack === next) {
      if (next !== "none") {
        const ctx = state.ctx;
        if (ctx && ctx.state === "running") {
          state.unlocked = true;
          if (!m.current && m.mode !== "loading") activateMusic();
          else if (m.mode === "element" && m.elem && m.elem.paused && m.elemKey === next) {
            try { const p = m.elem.play(); if (p && p.catch) p.catch(() => {}); } catch (e) { /* ignore */ }
          }
        }
      }
      return;
    }
    state.musicTrack = next;
    state.step = 0;
    const token = ++m.token;
    stopElement();
    stopSequencer();
    fadeOutCurrent(FADE_OUT_S);
    if (next === "none") { m.mode = "idle"; return; }
    ensureContext();
    if (!state.ctx) return;
    if (state.ctx.state === "running") {
      state.unlocked = true;
      activateMusic();
      return;
    }
    /* The context exists but is not running yet (autoplay policy). Ask for
       resume inside this call and retry when the promise settles. */
    m.mode = "loading";
    try {
      const promise = state.ctx.resume();
      if (promise && promise.then) {
        promise.then(() => {
          if (m.token !== token) return;
          if (state.ctx && state.ctx.state === "running") {
            if (!state.unlocked) { state.unlocked = true; onFirstUnlock(); }
            activateMusic();
          }
        }, () => {});
      }
    } catch (error) { /* the gesture listeners will retry */ }
  }

  /* ================================================================== *
   * Procedural sequencer (fallback only)
   * ================================================================== */
  const SCALE = [0, 3, 5, 7, 10]; /* minor pentatonic */
  const ROOT = 55; /* A1 */

  function noteFreq(root, semi) {
    return root * Math.pow(2, semi / 12);
  }

  function trackStep(track, step, t) {
    const ctx = state.ctx;
    const bus = state.musicBus;
    const pat = track.pattern;
    const idx = step % pat.length;

    /* drums */
    if (pat[idx].k) {
      const o = osc(ctx, "sine", 120);
      const g = ctx.createGain();
      o.connect(g); g.connect(bus);
      env(g, t, 0.002, 0.02, 0.14, 0.5);
      o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
      o.start(t); o.stop(t + 0.18);
    }
    if (pat[idx].s) {
      const nz = noise(ctx);
      const f = bp(ctx, 1800, 0.9);
      const g = ctx.createGain();
      nz.connect(f); f.connect(g); g.connect(bus);
      env(g, t, 0.001, 0.01, 0.1, 0.2);
      nz.start(t); nz.stop(t + 0.13);
    }
    if (pat[idx].h) {
      const nz = noise(ctx);
      const f = bp(ctx, 8000, 1.4);
      const g = ctx.createGain();
      nz.connect(f); f.connect(g); g.connect(bus);
      env(g, t, 0.001, 0.004, 0.045, 0.08);
      nz.start(t); nz.stop(t + 0.06);
    }

    /* bass */
    if (pat[idx].b !== undefined && pat[idx].b !== null) {
      const o = osc(ctx, "sawtooth", noteFreq(ROOT, pat[idx].b));
      const f = lp(ctx, 320);
      const g = ctx.createGain();
      o.connect(f); f.connect(g); g.connect(bus);
      env(g, t, 0.005, 0.08, 0.16, 0.22);
      o.start(t); o.stop(t + 0.28);
    }

    /* arp / lead */
    if (pat[idx].a !== undefined && pat[idx].a !== null) {
      const o = osc(ctx, "square", noteFreq(ROOT * 8, pat[idx].a));
      const f = bp(ctx, 2400, 0.8);
      const g = ctx.createGain();
      o.connect(f); f.connect(g); g.connect(bus);
      env(g, t, 0.004, 0.03, 0.14, 0.07);
      o.start(t); o.stop(t + 0.2);
    }

    /* pad every bar */
    if (idx === 0 && track.pad) {
      const chord = track.pad;
      for (const semi of chord) {
        const o = osc(ctx, "triangle", noteFreq(ROOT * 4, semi));
        const g = ctx.createGain();
        o.connect(g); g.connect(bus);
        const dur = track.padHold || 1.2;
        env(g, t, 0.3, dur * 0.5, dur * 0.5, 0.05);
        o.start(t); o.stop(t + dur + 0.2);
      }
    }
  }

  const TRACKS = {
    menu: {
      bpm: 92,
      pattern: [
        { k: 1, b: 0, a: 12 },  { h: 1, a: 15 }, { s: 1, a: 12 }, { h: 1, a: 19 },
        { k: 1, b: 0, a: 15 },  { h: 1 }, { s: 1, a: 12 }, { h: 1, a: 10 },
        { k: 1, b: 3, a: 12 },  { h: 1, a: 15 }, { s: 1, a: 12 }, { h: 1, a: 19 },
        { k: 1, b: 3, a: 15 },  { h: 1 }, { s: 1, a: 12 }, { h: 1, a: 7 }
      ],
      pad: [0, 7, 15], padHold: 3.4
    },
    combat: {
      bpm: 138,
      pattern: [
        { k: 1, b: 0, a: 12 }, { h: 1, a: 15 }, { s: 1, b: 0, a: 12 }, { h: 1, a: 10 },
        { k: 1, b: 0, a: 15 }, { h: 1, a: 12 }, { s: 1, b: 0, a: 19 }, { h: 1, a: 15 },
        { k: 1, b: 3, a: 12 }, { h: 1, a: 15 }, { s: 1, b: 3, a: 12 }, { h: 1, a: 10 },
        { k: 1, b: 5, a: 15 }, { h: 1, a: 12 }, { s: 1, b: 5, a: 19 }, { h: 1, h2: 1, a: 22 }
      ],
      pad: [0, 3, 7], padHold: 1.0
    },
    boss: {
      bpm: 116,
      pattern: [
        { k: 1, b: 0, a: 12 }, { a: 13 }, { s: 1, b: 0 }, { a: 12 },
        { k: 1, b: 1, a: 13 }, { a: 12 }, { s: 1, b: 1 }, { h: 1, a: 11 },
        { k: 1, b: 0, a: 12 }, { a: 13 }, { s: 1, b: 0 }, { a: 12 },
        { k: 1, b: 6, a: 13 }, { a: 12 }, { s: 1, b: 6, a: 12 }, { h: 1, a: 13 }
      ],
      pad: [0, 6, 11], padHold: 1.6
    },
    lab: {
      bpm: 64,
      pattern: [
        { k: 1, b: 0, a: 15 }, {}, { s: 1, a: 17 }, {},
        { b: 0, a: 15 }, {}, { s: 1 }, { a: 14 },
        { k: 1, b: 3, a: 15 }, {}, { s: 1, a: 17 }, {},
        { b: 3, a: 15 }, {}, { s: 1 }, { a: 15 }
      ],
      pad: [0, 10, 19], padHold: 3.8
    }
  };

  function startSequencer() {
    if (!state.ctx || !TRACKS[state.synthTrack]) return;
    if (state.timer) return;
    state.nextStepTime = state.ctx.currentTime + 0.06;
    state.timer = window.setInterval(schedule, TICK_MS);
  }

  function stopSequencer() {
    if (state.timer) {
      window.clearInterval(state.timer);
      state.timer = null;
    }
  }

  function schedule() {
    const ctx = state.ctx;
    const track = TRACKS[state.synthTrack];
    if (!ctx || !track) { stopSequencer(); return; }
    if (ctx.state !== "running") return;
    /* 16th notes; the sequencer slows down with the pause effect too */
    const stepDur = (60 / track.bpm / 4) * (state.ducked ? 1 / PAUSE_RATE : 1);
    while (state.nextStepTime < ctx.currentTime + SCHEDULE_AHEAD_S) {
      trackStep(track, state.step, state.nextStepTime);
      state.step += 1;
      state.nextStepTime += stepDur;
    }
  }

  /* ================================================================== *
   * Real UI accept click sample (CC0, victorium183)
   * ================================================================== */
  function accept() {
    if (state.muted) return;
    const now = performance.now();
    if (now - state.acceptLast < 45) return;
    state.acceptLast = now;
    try {
      if (!state.acceptBase) {
        state.acceptBase = new Audio(ACCEPT_URL);
        state.acceptBase.preload = "auto";
      }
      const shot = state.acceptBase.cloneNode();
      shot.volume = Math.max(0, Math.min(1, 0.62 * state.volume * Math.max(0.3, state.sfxVolume)));
      const promise = shot.play();
      if (promise && promise.catch) promise.catch(() => {});
    } catch (e) { /* optional sample */ }
  }

  /* A blocked context (autoplay policy or an embedded preview) resumes on the
     next click or key press; nothing is created before the first gesture. */
  function gestureKick() {
    if (!state.ctx) return;
    if (state.ctx.state !== "running" || !state.unlocked) unlock();
  }
  ["pointerdown", "mousedown", "touchstart", "keydown"].forEach((evt) => {
    window.addEventListener(evt, gestureKick, true);
  });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) gestureKick();
  });

  /* ================================================================== *
   * Public API
   * ================================================================== */
  NS.audio = {
    version: "1.0.0",
    unlock, preload, setVolume, setMuted, toggleMute, sfx, sfxAt, music, accept,
    setMix, setAmbience, duck,
    /* debug/testing hooks */
    tracks: () => Object.keys(MUSIC),
    current: () => ({
      requested: state.musicTrack, mode: state.music.mode,
      playing: state.music.current ? state.music.current.key : (state.music.elemKey || (state.music.mode === "synth" ? state.synthTrack : null)),
      pending: state.music.loading.size
    }),
    info: () => {
      const m = state.music;
      const cur = m.current;
      const theme = m.mode === "webaudio" ? (cur && cur.source ? "playing" : "paused")
        : m.mode === "element" ? (m.elem && !m.elem.paused ? "playing" : "paused")
        : m.mode === "synth" ? "playing"
        : m.mode === "loading" ? "loading" : "idle";
      let themeSource = null;
      if (cur && cur.key && MUSIC[cur.key]) themeSource = MUSIC_DIR + MUSIC[cur.key].base + ".ogg";
      else if (m.elemKey && MUSIC[m.elemKey]) themeSource = MUSIC_DIR + MUSIC[m.elemKey].base;
      return {
        track: state.musicTrack, unlocked: state.unlocked, voices: state.activeVoices, ambience: state.ambience.kind,
        context: state.ctx ? state.ctx.state : "none", engine: state.limiter ? "compressor+limiter+reverb" : "idle",
        theme, themeMode: m.mode, themeSource,
        playing: m.mode === "webaudio" ? (cur ? cur.key : null) : m.mode === "synth" ? state.synthTrack : m.mode === "element" ? m.elemKey : null,
        ducked: state.ducked,
        pauseFx: {
          rate: m.mode === "webaudio" && cur && cur.source ? Number(cur.source.playbackRate.value.toFixed(3))
            : m.mode === "element" && m.elem ? Number((m.elem.playbackRate || 1).toFixed(3))
            : state.ducked ? PAUSE_RATE : 1,
          reverbSend: state.pauseSend ? Number(state.pauseSend.gain.value.toFixed(3)) : 0
        },
        samples: Object.keys(state.samples).length,
        buffers: Array.from(m.buffers.keys()),
        prefetched: m.raw.size,
        mix: { music: state.musicVolume, sfx: state.sfxVolume, ambience: state.ambienceVolume }
      };
    }
  };
})();
