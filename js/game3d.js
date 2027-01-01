/* ==========================================================================
   FAULTLINE: REMADE 1.0.0 - game3d.js
   The 3D build: PlayCanvas Engine 1.77.0 (bundled locally) supplies the
   WebGL2 graphics device and shared context; the scene uses a batched
   vertex stream with two compiled fragment programs: BASE_FS (original
   lighting, LOW/BROKE PC) and GRADE_FS (adds an extended emissive
   highlight boost for MEDIUM/HIGH/ULTRA when colorGrading is on, scaled
   by the existing adaptiveEffects governor). WebGL1/built-in fallback and
   context-loss handling stay in place. Also the 3D menu, shared 3D settings/records, and
   SKYWAY RUNNER - an endless rooftop skyway with guards, rushers, diving
   drones, shield elites, physics-lite ragdolls (same stick-figure drawing
   as the living enemy - never a generic model), checkpoints, hearts and
   the twin boss at the extraction beacon. SKYWAY PARKOUR (fps3d.js) lives
   beside it: a third-person 3D parkour + platformer course on the same
   renderer, with five stages (2 unlock after STORY MODE), wall-runs,
   mantles, dash, slide and records. The 3D menu has a stage picker
   (#pkStages) built from NS.fps3d.parkour.
   Exposed as window.FAULTLINE.game3d (renderer shared as .renderer).
   ========================================================================== */
"use strict";

(function () {
  const NS = (window.FAULTLINE = window.FAULTLINE || {});
  const clamp = NS.engine.clamp;
  const lerp = NS.engine.lerp;
  const { v3, m4 } = NS.glmath;

  const GRAVITY = 2600;
  const RUN_SPEED = 320;
  const JUMP_V = 640;
  const TWIN_AT = 2600;

  const state = {
    mode: "menu",        /* menu | runner | fps */
    running: false,
    paused: false,
    time: 0,
    score: 0,
    displayScore: 0,
    kills: 0,
    loop: 1,
    camera: { eye: [0, 60, 330], target: [0, 40, 0], up: [0, 1, 0], fov: 78 },
    rdt: 0.016,
    fps: { hudAcc: 0 },
    /* Remastered 3D atmosphere: occasional ion-storm lightning pulses */
    stormFlash: 0,
    stormNextAt: 7,
    stormSeed: 1
  };

  const player = {
    x: 0, y: 0, vy: 0, vx: 0,
    onGround: true, jumpsLeft: 2,
    hp: 100, maxHp: 100,
    invuln: 0, hitFlash: 0,
    weapon: "rifle", gun: "rifle",
    mag: 30, reserve: 120, reloading: 0, reloadNeed: 0, fireCd: 0,
    armor: 0, secondWindUsed: false, leechAcc: 0, lastHurtT: -99,
    powerDropT: 0, powerDropLatch: false,
    gait: 0, phase: 0, runAmt: 0, idleT: 0, facing: 1,
    aimPitch: 0, muzzleT: 0, recoil: 0, landT: 0, wasGround: true,
    aimX: 400, aimY: 40
  };
  const camFollow = { x: 0, y: 16, snap: true };

  /* ================================================================== *
   * WebGL renderer (shared with fps3d.js)
   * ================================================================== */
  /* Vertex layout for solid geometry: pos3 + colour4 + normal3 + emissive1
     (11 floats). Lines keep pos3 + colour4 (7 floats). */
  const MAX_SOLID_VERTS = 150000;
  const MAX_LINES = 40000;
  const renderer = {
    gl: null, isGL2: false,
    program: null, uniforms: {}, a: {},
    solids: new Float32Array(MAX_SOLID_VERTS * 11),
    vCount: 0,
    lines: new Float32Array(MAX_LINES * 14),
    lineCount: 0,
    vbo: null,
    /* lighting / atmosphere for the current frame, set by renderer.setLights */
    cam: { eye: [0, 80, 300], sun: [0.35, 0.68, 0.65], fog: [0.028, 0.07, 0.11], fogNear: 600, fogFar: 2300 },
    lost: false,
    glLifecycleBound: false,
    lastResScale: 0,
    solidCap: MAX_SOLID_VERTS,
    lineCap: MAX_LINES,
    lastStats: { verts: 0, lines: 0 },
    frames: 0,
    /* engine layer: PlayCanvas Engine (WebGL2, hardware accelerated) when
       available, otherwise the built-in raw WebGL2 renderer. Game code always
       draws through the same vertex buffers and shader. */
    pc: null,
    backend: "builtin",
    api: "webgl1",
    vaoSolid: null,
    vaoLine: null,
    createdGl: null,
    createdAttrs: null,
    programBase: null,
    programGrade: null,
    uniformsBase: null,
    uniformsGrade: null
  };

  /* Quality helpers shared by the runner, the parkour module and the renderer. */
  function QFlags() {
    return NS.engine.qualityFlags ? NS.engine.qualityFlags() : { view: 2380, lod: 1, stars: 1, skyline: 4, rain: 1 };
  }
  function qName() { return NS.engine.settings.quality || "high"; }
  function qBroke() { return qName() === "brokepc"; }
  function qMinimal() { const q = qName(); return q === "brokepc" || q === "low"; }

  const VS_SRC = `
    attribute vec3 aPos; attribute vec4 aCol; attribute vec3 aNorm; attribute float aEmis;
    uniform mat4 uMVP;
    varying vec4 vCol; varying vec3 vN; varying vec3 vW; varying float vE;
    void main() {
      vCol = aCol; vN = aNorm; vW = aPos; vE = aEmis;
      gl_Position = uMVP * vec4(aPos, 1.0);
    }
  `;
  /* Lit material: hemisphere ambient + key light + cool rim + fog.
     emis >= 1 -> mostly self-lit; emis > 1.4 -> raw (sky, stars, flashes). */
  const BASE_FS = `
    precision mediump float;
    varying vec4 vCol; varying vec3 vN; varying vec3 vW; varying float vE;
    uniform vec3 uCam; uniform vec3 uSun; uniform vec3 uFogCol; uniform float uFogNear; uniform float uFogFar;
    void main() {
      if (vE > 1.4) { gl_FragColor = vCol; return; }
      vec3 n = normalize(vN);
      vec3 V = normalize(uCam - vW);
      float ndl = max(dot(n, uSun), 0.0);
      float sky = n.y * 0.5 + 0.5;
      float hemi = mix(0.46, 0.90, sky);
      vec3 base = vCol.rgb;
      vec3 lit = base * (hemi * 0.72 + ndl * 1.02);
      float rim = pow(1.0 - max(dot(n, V), 0.0), 2.6);
      lit += vec3(0.32, 0.56, 0.78) * rim * (0.38 + 0.5 * sky);
      lit += vec3(0.17, 0.22, 0.29) * max(-n.y, 0.0);
      /* Remastered wet sheen: rain-slick roofs and plates catch a cool specular glint. */
      vec3 H = normalize(V + uSun);
      float gloss = pow(max(dot(n, H), 0.0), 42.0);
      float wet = 0.16 + 0.34 * smoothstep(0.35, 0.95, n.y);
      lit += vec3(0.42, 0.68, 0.92) * gloss * wet;
      float em = clamp(vE + 0.14, 0.0, 1.0);
      vec3 col = lit + (base - lit) * em;
      float d = length(uCam - vW);
      float fog = clamp((d - uFogNear) / (uFogFar - uFogNear), 0.0, 1.0);
      fog = fog * fog * (3.0 - 2.0 * fog);
      col = mix(col, uFogCol, fog);
      gl_FragColor = vec4(col, vCol.a);
    }
  `;
  /* Grade shader: compiled only for MEDIUM/HIGH/ULTRA when colorGrading is
     on. LOW/BROKE PC use BASE_FS (byte-identical to the original shader), so
     the extra ALU/registers never touch the low-end presets. Same lighting
     and fog as BASE_FS, plus an extended emissive highlight boost (windows,
     signs, pickups) before the final clamp (up to 1.6x at vE=1). No render
     targets, no extra passes, no post-processing pipeline. */
  const GRADE_FS = `
    precision mediump float;
    varying vec4 vCol; varying vec3 vN; varying vec3 vW; varying float vE;
    uniform vec3 uCam; uniform vec3 uSun; uniform vec3 uFogCol; uniform float uFogNear; uniform float uFogFar;
    uniform float uGrade;
    void main() {
      vec3 col;
      if (vE > 1.4) {
        col = vCol.rgb;
      } else {
        vec3 n = normalize(vN);
        vec3 V = normalize(uCam - vW);
        float ndl = max(dot(n, uSun), 0.0);
        float sky = n.y * 0.5 + 0.5;
        float hemi = mix(0.46, 0.90, sky);
        vec3 base = vCol.rgb;
        vec3 lit = base * (hemi * 0.72 + ndl * 1.02);
        float rim = pow(1.0 - max(dot(n, V), 0.0), 2.6);
        lit += vec3(0.32, 0.56, 0.78) * rim * (0.38 + 0.5 * sky);
        lit += vec3(0.17, 0.22, 0.29) * max(-n.y, 0.0);
        /* Remastered wet sheen: rain-slick roofs and plates catch a cool specular glint. */
        vec3 H = normalize(V + uSun);
        float gloss = pow(max(dot(n, H), 0.0), 42.0);
        float wet = 0.16 + 0.34 * smoothstep(0.35, 0.95, n.y);
        lit += vec3(0.42, 0.68, 0.92) * gloss * wet;
        float em = clamp(vE + 0.14, 0.0, 1.0);
        /* Extended highlights: emissive windows, signs and pickups are
           pushed above 1.0 by uGrade (1.0 = full, 0.5 = adaptive reduced). */
        vec3 emit = base * (1.0 + max(vE, 0.0) * 0.60 * uGrade);
        col = lit + (emit - lit) * em;
        float d = length(uCam - vW);
        float fog = clamp((d - uFogNear) / (uFogFar - uFogNear), 0.0, 1.0);
        fog = fog * fog * (3.0 - 2.0 * fog);
        col = mix(col, uFogCol, fog);
      }
      gl_FragColor = vec4(clamp(col, 0.0, 1.0), vCol.a);
    }
  `;

  /* Single-pass highlight boost driven by the EXISTING quality presets.
     Verified against PlayCanvas Engine 1.77.0: its public build has no
     CameraFrame API, and RenderPassCameraFrame is internal to the PlayCanvas
     scene forward renderer (not used by FAULTLINE's batched vertex stream).
     Measured on this renderer/test GPU and rejected for cost:
       - offscreen RGBA16F/RGBA8 post chain (copy alone +20 ms/frame),
       - MSAA 4x via antialias:true (HIGH ~42 -> ~23 FPS in the first run),
       - filmic shoulder/saturation/vignette/grain in the shader (another
         10-20% FPS on MEDIUM/HIGH/ULTRA).
     What remains is the zero-extra-pass part that measured at baseline FPS:
       colorGrading (MEDIUM/HIGH/ULTRA) -> uGrade, emissive windows/signs/
         pickups are boosted (up to 1.6x at vE=1) before the final clamp;
       adaptiveEffects / adaptiveScale -> scales the boost strength, so the
         existing automatic assistance reduces it before other effects;
       LOW/BROKE PC or colorGrading off -> BASE_FS, original output exactly.
     filmGrain is left as it was (it was not applied by the 3D shader before;
     the shader grain variant measured too expensive here). No new menu,
     preset or quality setting is added. */
  const gradeState = { active: false, msaa: 0, shaderOk: false };
  function gradeCfg() {
    const settings = NS.engine.settings || {};
    const on = gradeState.shaderOk && settings.colorGrading !== false && !qMinimal();
    let strength = on ? 1 : 0;
    if (on && settings.adaptiveEffects !== false && NS.engine.perf) {
      strength = clamp(Number(NS.engine.perf.adaptiveScale) || 1, 0.5, 1);
    }
    return {
      active: on,
      strength,
      highlightBoost: +(1 + 0.6 * strength).toFixed(2)
    };
  }
  function gradeInfo() {
    const cfg = gradeCfg();
    return {
      active: cfg.active,
      mode: "single-pass emissive highlight boost (no extra passes or render targets)",
      shader: gradeState.shaderOk ? "GRADE_FS + BASE_FS compiled separately" : "BASE_FS only",
      strength: +cfg.strength.toFixed(2),
      highlightBoost: cfg.highlightBoost,
      msaa: gradeState.msaa
    };
  }

  /* One set of context attributes. antialias stays false: PlayCanvas 1.77.0
     also forces it off, and a real 4x MSAA context measured a 2x FPS loss
     here (see TEST_REPORT.md). WebGL2 first, low-latency high-performance
     back buffer, no stencil/preserve overhead; WebGL1 stays the last-resort
     fallback. */
  function glContextAttrs() {
    const broke = qBroke();
    return {
      antialias: false, alpha: false, depth: true, stencil: false,
      preserveDrawingBuffer: false,
      powerPreference: broke ? "low-power" : "high-performance"
    };
  }

  async function initGL(canvas) {
    /* Reuse the single context wrapped by PlayCanvas (or created in boot
       before PlayCanvas was initialised) - never create a second WebGL
       context on this canvas. */
    let gl = (renderer.pc && renderer.pc.graphicsDevice && renderer.pc.graphicsDevice.gl) ? renderer.pc.graphicsDevice.gl : null;
    if (!gl) gl = renderer.createdGl || null;
    if (!gl) {
      const attrs = glContextAttrs();
      gl = canvas.getContext("webgl2", attrs) || canvas.getContext("webgl", attrs);
    }
    if (!gl) return false;
    renderer.gl = gl;
    renderer.isGL2 = typeof WebGL2RenderingContext !== "undefined" && gl instanceof WebGL2RenderingContext;
    renderer.backend = renderer.pc ? "playcanvas" : "builtin";
    renderer.api = renderer.isGL2 ? "webgl2" : "webgl1";

    /* PlayCanvas enables KHR_parallel_shader_compile on the shared WebGL2
       context, so compileShader()/linkProgram() finish asynchronously and
       COMPILE_STATUS reads false until the driver is done. Poll
       COMPLETION_STATUS_KHR without blocking the main thread. */
    const parExt = gl.getExtension("KHR_parallel_shader_compile");
    const waitParallel = (obj, isProgram) => new Promise((resolve) => {
      const key = parExt && parExt.COMPLETION_STATUS_KHR;
      if (key === undefined || key === null) { resolve(); return; }
      const t0 = performance.now();
      const tick = () => {
        let done = true;
        try {
          done = isProgram ? !!gl.getProgramParameter(obj, key) : !!gl.getShaderParameter(obj, key);
        } catch (error) { done = true; }
        if (done || gl.isContextLost() || performance.now() - t0 > 4000) resolve();
        else window.setTimeout(tick, 8);
      };
      tick();
    });
    const compile = async (type, src) => {
      const sh = gl.createShader(type);
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      await waitParallel(sh, false);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        NS.diagnostics.recordError({
          severity: "error", category: "webgl", source: "game3d.js",
          message: "shader compile failed", detail: gl.getShaderInfoLog(sh) || ""
        });
        return null;
      }
      return sh;
    };
    const vs = await compile(gl.VERTEX_SHADER, VS_SRC);
    if (!vs) return false;
    /* Two fragment programs over one vertex shader:
       - base program = original shader, used by LOW/BROKE PC or with
         colorGrading off (zero added ALU/registers);
       - grade program = MEDIUM/HIGH/ULTRA when colorGrading is on.
       Keeping them separate prevents the grade math from slowing the base
       path; measured: one combined shader cost 25-30% FPS even with the
       grade uniform at 0 on the test GPU. Attribute slots are fixed with
       bindAttribLocation so a single pair of VAOs serves both programs. */
    const linkProgram = async (fsSrc, label) => {
      const fs = await compile(gl.FRAGMENT_SHADER, fsSrc);
      if (!fs) return null;
      const prog = gl.createProgram();
      gl.attachShader(prog, vs);
      gl.attachShader(prog, fs);
      gl.bindAttribLocation(prog, 0, "aPos");
      gl.bindAttribLocation(prog, 1, "aCol");
      gl.bindAttribLocation(prog, 2, "aNorm");
      gl.bindAttribLocation(prog, 3, "aEmis");
      gl.linkProgram(prog);
      await waitParallel(prog, true);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
        NS.diagnostics.recordError({
          severity: "error", category: "webgl", source: "game3d.js",
          message: label + " link failed", detail: gl.getProgramInfoLog(prog) || ""
        });
        return null;
      }
      return prog;
    };
    const uniformSet = (prog) => {
      const U = {};
      U.mvp = gl.getUniformLocation(prog, "uMVP");
      U.cam = gl.getUniformLocation(prog, "uCam");
      U.sun = gl.getUniformLocation(prog, "uSun");
      U.fogCol = gl.getUniformLocation(prog, "uFogCol");
      U.fogNear = gl.getUniformLocation(prog, "uFogNear");
      U.fogFar = gl.getUniformLocation(prog, "uFogFar");
      U.grade = gl.getUniformLocation(prog, "uGrade");
      return U;
    };
    const baseProg = await linkProgram(BASE_FS, "base program");
    if (!baseProg) return false;
    let gradeProg = await linkProgram(GRADE_FS, "grade program");
    if (!gradeProg) NS.diagnostics.log("Grade shader unavailable - every preset uses the base shader", "warn");
    renderer.programBase = baseProg;
    renderer.programGrade = gradeProg;
    renderer.program = gradeProg || baseProg;
    renderer.uniformsBase = uniformSet(baseProg);
    renderer.uniformsGrade = gradeProg ? uniformSet(gradeProg) : null;
    renderer.uniforms = renderer.uniformsGrade || renderer.uniformsBase;
    gradeState.shaderOk = !!gradeProg;
    if (gradeProg && renderer.uniformsGrade.grade) {
      gl.useProgram(gradeProg);
      gl.uniform1f(renderer.uniformsGrade.grade, 0);
    }
    gl.useProgram(baseProg);
    renderer.a = { pos: 0, col: 1, norm: 2, emis: 3 };
    const vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    renderer.vbo = vbo;

    /* WebGL2 vertex array objects: the two vertex layouts are recorded once
       at init, so each frame only binds a VAO instead of re-pointing every
       attribute. Rebuilt on context restore. */
    renderer.vaoSolid = null;
    renderer.vaoLine = null;
    if (renderer.isGL2 && typeof gl.createVertexArray === "function") {
      const la = renderer.a;
      const vaoS = gl.createVertexArray();
      gl.bindVertexArray(vaoS);
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.enableVertexAttribArray(la.pos); gl.vertexAttribPointer(la.pos, 3, gl.FLOAT, false, 44, 0);
      gl.enableVertexAttribArray(la.col); gl.vertexAttribPointer(la.col, 4, gl.FLOAT, false, 44, 12);
      gl.enableVertexAttribArray(la.norm); gl.vertexAttribPointer(la.norm, 3, gl.FLOAT, false, 44, 28);
      gl.enableVertexAttribArray(la.emis); gl.vertexAttribPointer(la.emis, 1, gl.FLOAT, false, 44, 40);
      const vaoL = gl.createVertexArray();
      gl.bindVertexArray(vaoL);
      gl.enableVertexAttribArray(la.pos); gl.vertexAttribPointer(la.pos, 3, gl.FLOAT, false, 28, 0);
      gl.enableVertexAttribArray(la.col); gl.vertexAttribPointer(la.col, 4, gl.FLOAT, false, 28, 12);
      gl.disableVertexAttribArray(la.norm);
      gl.disableVertexAttribArray(la.emis);
      gl.bindVertexArray(null);
      renderer.vaoSolid = vaoS;
      renderer.vaoLine = vaoL;
    }

    if (!renderer.glLifecycleBound) {
      renderer.glLifecycleBound = true;
      canvas.addEventListener("webglcontextlost", (e) => {
        e.preventDefault();
        renderer.lost = true;
        const err = document.getElementById("webglError");
        const txt = err && err.querySelector ? err.querySelector(".modal-text") : null;
        if (txt) txt.textContent = "The WebGL context was lost (driver reset or resource pressure). The game is trying to restore it in BROKE PC MODE. If this message stays, reload the page. The error is recorded in Diagnostics.";
        if (err) err.classList.remove("hidden");
        NS.diagnostics.recordError({
          severity: "error", category: "webgl", source: "game3d.js",
          message: "WebGL context lost", resolution: "open"
        });
        if (NS.engine.settings.quality !== "brokepc") {
          NS.engine.applyQualityPreset("brokepc", { auto: true, quiet: true });
          NS.diagnostics.log("WebGL context lost - BROKE PC MODE selected before restore", "warn");
          NS.diagnostics.announce("GRAPHICS CONTEXT LOST - trying to restore in BROKE PC MODE");
        }
        window.setTimeout(() => {
          if (renderer.lost) {
            const t2 = err && err.querySelector ? err.querySelector(".modal-text") : null;
            if (t2) t2.textContent = "The WebGL context did not come back automatically. Reload the page to restart the 3D build. Your settings and records are safe.";
          }
        }, 6000);
      });
      canvas.addEventListener("webglcontextrestored", async () => {
        /* Keep render() out of the context until every shader, program, VBO
           and VAO has been rebuilt; otherwise the game loop submits draws
           with stale WebGL objects and spams INVALID_OPERATION errors.
           initGL is async (parallel shader compile), so lost stays true
           until the rebuild has fully succeeded. */
        let rebuilt = false;
        try { rebuilt = await initGL(canvas); } catch (error) { rebuilt = false; }
        if (!rebuilt) {
          renderer.lost = true;
          const err = document.getElementById("webglError");
          const txt = err && err.querySelector ? err.querySelector(".modal-text") : null;
          if (txt) txt.textContent = "The WebGL context came back, but the renderer could not be rebuilt. Reload the page to restart the 3D build.";
          NS.diagnostics.recordError({ severity: "error", category: "webgl", source: "game3d.js", message: "WebGL context restore failed", resolution: "open" });
          return;
        }
        renderer.lost = false;
        const err = document.getElementById("webglError");
        if (err) err.classList.add("hidden");
        renderer.lastResScale = 0;
        resizeGL();
        NS.diagnostics.log("WebGL context restored - BROKE PC MODE renderer rebuilt", "info");
        NS.diagnostics.announce("GRAPHICS RESTORED - BROKE PC MODE active");
      });
    }

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.disable(gl.CULL_FACE);
    gl.clearColor(renderer.cam.fog[0], renderer.cam.fog[1], renderer.cam.fog[2], 1);
    /* Record the real sample count of the default framebuffer (0 = no MSAA)
       for diagnostics and the quality-preset tests. */
    try {
      const ctxAttrs = (typeof gl.getContextAttributes === "function") ? gl.getContextAttributes() : null;
      const samples = Number(gl.getParameter(gl.SAMPLES)) || 0;
      gradeState.msaa = (ctxAttrs && ctxAttrs.antialias && samples > 1) ? samples : 0;
    } catch (error) { gradeState.msaa = 0; }
    gradeState.active = gradeCfg().active;
    return true;
  }

  function line(x1, y1, z1, x2, y2, z2, r, g, b, a) {
    if (renderer.lineCount >= renderer.lineCap) return;
    const L = renderer.lines;
    let i = renderer.lineCount * 7;
    L[i] = x1; L[i + 1] = y1; L[i + 2] = z1; L[i + 3] = r; L[i + 4] = g; L[i + 5] = b; L[i + 6] = a;
    i += 7;
    L[i] = x2; L[i + 1] = y2; L[i + 2] = z2; L[i + 3] = r; L[i + 4] = g; L[i + 5] = b; L[i + 6] = a;
    renderer.lineCount += 1;
  }

  /* ---- solid vertex emitters: pos3 + colour4 + normal3 + emissive1 ---- */
  function V(x, y, z, col, nx, ny, nz, emis, alpha) {
    if (renderer.vCount >= renderer.solidCap) return;
    const S = renderer.solids;
    const i = renderer.vCount * 11;
    S[i] = x; S[i + 1] = y; S[i + 2] = z;
    S[i + 3] = col[0]; S[i + 4] = col[1]; S[i + 5] = col[2]; S[i + 6] = alpha === undefined ? 1 : alpha;
    S[i + 7] = nx; S[i + 8] = ny; S[i + 9] = nz; S[i + 10] = emis || 0;
    renderer.vCount += 1;
  }
  function triN(a, b, c, col, n, emis, alpha) {
    V(a[0], a[1], a[2], col, n[0], n[1], n[2], emis, alpha);
    V(b[0], b[1], b[2], col, n[0], n[1], n[2], emis, alpha);
    V(c[0], c[1], c[2], col, n[0], n[1], n[2], emis, alpha);
  }
  function quadN(a, b, c, d, col, n, emis, alpha) {
    triN(a, b, c, col, n, emis, alpha);
    triN(a, c, d, col, n, emis, alpha);
  }

  /* legacy triangle API (auto flat normal); kept for external callers */
  function tri(x1, y1, z1, x2, y2, z2, x3, y3, z3, r, g, b, a) {
    const ux = x2 - x1, uy = y2 - y1, uz = z2 - z1;
    const vx = x3 - x1, vy = y3 - y1, vz = z3 - z1;
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    triN([x1, y1, z1], [x2, y2, z2], [x3, y3, z3], [r, g, b], [nx, ny, nz], 0, a === undefined ? 1 : a);
  }

  function boxEdges(x, y, z, w, h, d, r, g, b, a) {
    const x2 = x + w, y2 = y + h, z2 = z + d;
    const c = [r, g, b, a];
    line(x, y, z, x2, y, z, ...c); line(x2, y, z, x2, y2, z, ...c);
    line(x2, y2, z, x, y2, z, ...c); line(x, y2, z, x, y, z, ...c);
    line(x, y, z2, x2, y, z2, ...c); line(x2, y, z2, x2, y2, z2, ...c);
    line(x2, y2, z2, x, y2, z2, ...c); line(x, y2, z2, x, y, z2, ...c);
    line(x, y, z, x, y, z2, ...c); line(x2, y, z, x2, y, z2, ...c);
    line(x2, y2, z, x2, y2, z2, ...c); line(x, y2, z, x, y2, z2, ...c);
  }

  function quad(x1, y1, z1, x2, y2, z2, x3, y3, z3, x4, y4, z4, r, g, b, a) {
    tri(x1, y1, z1, x2, y2, z2, x3, y3, z3, r, g, b, a);
    tri(x1, y1, z1, x3, y3, z3, x4, y4, z4, r, g, b, a);
  }

  /* ---- solid primitives used by characters, city and props ---- */
  /* Oriented box: centre c, axes ax/ay/az (unit), full sizes sx/sy/sz. */
  function obb(c, ax, ay, az, sx, sy, sz, col, emis, alpha) {
    const hx = sx * 0.5, hy = sy * 0.5, hz = sz * 0.5;
    const P = (ix, iy, iz) => [
      c[0] + ax[0] * hx * ix + ay[0] * hy * iy + az[0] * hz * iz,
      c[1] + ax[1] * hx * ix + ay[1] * hy * iy + az[1] * hz * iz,
      c[2] + ax[2] * hx * ix + ay[2] * hy * iy + az[2] * hz * iz
    ];
    quadN(P(1, -1, -1), P(1, 1, -1), P(1, 1, 1), P(1, -1, 1), col, ax, emis, alpha);
    quadN(P(-1, -1, -1), P(-1, 1, -1), P(-1, 1, 1), P(-1, -1, 1), col, [-ax[0], -ax[1], -ax[2]], emis, alpha);
    quadN(P(-1, 1, -1), P(1, 1, -1), P(1, 1, 1), P(-1, 1, 1), col, ay, emis, alpha);
    quadN(P(-1, -1, -1), P(1, -1, -1), P(1, -1, 1), P(-1, -1, 1), col, [-ay[0], -ay[1], -ay[2]], emis, alpha);
    quadN(P(-1, -1, 1), P(1, -1, 1), P(1, 1, 1), P(-1, 1, 1), col, az, emis, alpha);
    quadN(P(-1, -1, -1), P(1, -1, -1), P(1, 1, -1), P(-1, 1, -1), col, [-az[0], -az[1], -az[2]], emis, alpha);
  }
  function boxS(cx, cy, cz, sx, sy, sz, col, emis, alpha) {
    obb([cx, cy, cz], [1, 0, 0], [0, 1, 0], [0, 0, 1], sx, sy, sz, col, emis, alpha);
  }
  /* Box spanning two joints: thick = side thickness, width = lateral width. */
  function segBox(a, b, thick, width, col, emis, alpha, ext) {
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
    const len = Math.hypot(dx, dy, dz);
    if (len < 1e-4) return;
    const axis = [dx / len, dy / len, dz / len];
    let side = cross3([0, 0, 1], axis);
    let sl = len3(side);
    if (sl < 0.08) { side = [1, 0, 0]; sl = 1; }
    side = [side[0] / sl, side[1] / sl, side[2] / sl];
    const front = norm3(cross3(axis, side));
    const e = ext || 0;
    const c = [(a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5, (a[2] + b[2]) * 0.5];
    obb(c, side, front, axis, thick, width, len + e * 2, col, emis, alpha);
  }
  /* Tapered n-gon rod from a (radius ra) to b (radius rb), capped. */
  function cylAB(a, b, ra, rb, sides, col, emis, alpha) {
    const axis = norm3(sub3(b, a));
    let side = cross3([0, 0, 1], axis);
    if (len3(side) < 0.08) side = [1, 0, 0];
    side = norm3(side);
    const front = norm3(cross3(axis, side));
    const ring = (p, r, i) => {
      const t = (i / sides) * Math.PI * 2;
      const cs = Math.cos(t), sn = Math.sin(t);
      return [
        p[0] + (side[0] * cs + front[0] * sn) * r,
        p[1] + (side[1] * cs + front[1] * sn) * r,
        p[2] + (side[2] * cs + front[2] * sn) * r
      ];
    };
    for (let i = 0; i < sides; i += 1) {
      const a0 = ring(a, ra, i), a1 = ring(a, ra, i + 1), b0 = ring(b, rb, i), b1 = ring(b, rb, i + 1);
      const t = ((i + 0.5) / sides) * Math.PI * 2;
      const nn = [side[0] * Math.cos(t) + front[0] * Math.sin(t), side[1] * Math.cos(t) + front[1] * Math.sin(t), side[2] * Math.cos(t) + front[2] * Math.sin(t)];
      quadN(a0, a1, b1, b0, col, nn, emis, alpha);
      triN(a, ring(a, ra, i), ring(a, ra, i + 1), col, [-axis[0], -axis[1], -axis[2]], emis, alpha);
      triN(b, ring(b, rb, i), ring(b, rb, i + 1), col, axis, emis, alpha);
    }
  }

  /* ---- tiny vec3 helpers used by the builders ---- */
  function add3(a, b) { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }
  function sub3(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
  function mul3(a, s) { return [a[0] * s, a[1] * s, a[2] * s]; }
  function dot3(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function cross3(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
  function len3(a) { return Math.hypot(a[0], a[1], a[2]); }
  function norm3(a) { const l = len3(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }
  function mix3(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }

  /* Lighting / fog for the current frame (set by each mode before drawing). */
  function setLights(cam, o) {
    const c = renderer.cam;
    c.eye = cam.eye;
    if (o.sun) c.sun = norm3(o.sun);
    if (o.fog) c.fog = o.fog;
    if (o.near !== undefined) c.fogNear = o.near;
    if (o.far !== undefined) c.fogFar = o.far;
    const gl = renderer.gl;
    if (gl) gl.clearColor(c.fog[0], c.fog[1], c.fog[2], 1);
  }

  const mvpBuffer = new Float32Array(16);
  function flush(mvp) {
    const gl = renderer.gl;
    if (!gl || renderer.lost) return;
    renderer.lastStats.verts = renderer.vCount;
    renderer.lastStats.lines = renderer.lineCount;
    renderer.frames += 1;
    const gcfg = gradeCfg();
    gradeState.active = !!(gcfg.active && renderer.programGrade);
    const useGrade = gradeState.active;
    const U = useGrade ? renderer.uniformsGrade : renderer.uniformsBase;
    const a = renderer.a, c = renderer.cam;
    gl.useProgram(useGrade ? renderer.programGrade : renderer.programBase);
    /* Reuse one matrix buffer: no 16-float allocation per frame. */
    for (let i = 0; i < 16; i += 1) mvpBuffer[i] = mvp[i];
    gl.uniformMatrix4fv(U.mvp, false, mvpBuffer);
    gl.uniform3fv(U.cam, c.eye);
    gl.uniform3fv(U.sun, c.sun);
    gl.uniform3fv(U.fogCol, c.fog);
    gl.uniform1f(U.fogNear, c.fogNear);
    gl.uniform1f(U.fogFar, c.fogFar);
    if (useGrade) gl.uniform1f(U.grade, gcfg.strength);

    gl.enable(gl.DEPTH_TEST);
    /* PlayCanvas shares this WebGL2 context. Never let a stale scissor box
       from the engine cut the frame down to one small rectangle. */
    gl.disable(gl.SCISSOR_TEST);
    gl.viewport(0, 0, gl.drawingBufferWidth || gl.canvas.width, gl.drawingBufferHeight || gl.canvas.height);
    gl.depthMask(true);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    if (renderer.vaoSolid && renderer.vaoLine) {
      /* WebGL2 fast path: one buffer upload + one VAO bind per pass. */
      if (renderer.vCount) {
        gl.bindBuffer(gl.ARRAY_BUFFER, renderer.vbo);
        gl.bufferData(gl.ARRAY_BUFFER, renderer.solids.subarray(0, renderer.vCount * 11), gl.DYNAMIC_DRAW);
        gl.bindVertexArray(renderer.vaoSolid);
        gl.drawArrays(gl.TRIANGLES, 0, renderer.vCount);
      }
      if (renderer.lineCount) {
        gl.depthMask(false);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
        gl.bindBuffer(gl.ARRAY_BUFFER, renderer.vbo);
        gl.bufferData(gl.ARRAY_BUFFER, renderer.lines.subarray(0, renderer.lineCount * 14), gl.DYNAMIC_DRAW);
        gl.bindVertexArray(renderer.vaoLine);
        gl.drawArrays(gl.LINES, 0, renderer.lineCount * 2);
        gl.depthMask(true);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      }
      gl.bindVertexArray(null);
    } else {
      /* WebGL1 fallback: re-point the attributes every frame. */
      if (renderer.vCount) {
        gl.bufferData(gl.ARRAY_BUFFER, renderer.solids.subarray(0, renderer.vCount * 11), gl.DYNAMIC_DRAW);
        gl.enableVertexAttribArray(a.pos); gl.vertexAttribPointer(a.pos, 3, gl.FLOAT, false, 44, 0);
        gl.enableVertexAttribArray(a.col); gl.vertexAttribPointer(a.col, 4, gl.FLOAT, false, 44, 12);
        gl.enableVertexAttribArray(a.norm); gl.vertexAttribPointer(a.norm, 3, gl.FLOAT, false, 44, 28);
        gl.enableVertexAttribArray(a.emis); gl.vertexAttribPointer(a.emis, 1, gl.FLOAT, false, 44, 40);
        gl.drawArrays(gl.TRIANGLES, 0, renderer.vCount);
      }
      if (renderer.lineCount) {
        gl.depthMask(false);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
        gl.bufferData(gl.ARRAY_BUFFER, renderer.lines.subarray(0, renderer.lineCount * 14), gl.DYNAMIC_DRAW);
        gl.enableVertexAttribArray(a.pos); gl.vertexAttribPointer(a.pos, 3, gl.FLOAT, false, 28, 0);
        gl.enableVertexAttribArray(a.col); gl.vertexAttribPointer(a.col, 4, gl.FLOAT, false, 28, 12);
        gl.disableVertexAttribArray(a.norm);
        gl.disableVertexAttribArray(a.emis);
        gl.drawArrays(gl.LINES, 0, renderer.lineCount * 2);
        gl.depthMask(true);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      }
    }
    /* pre-made hero model (hero3d.js): its own shader + buffer, drawn after
       the scene batch with the same sun, fog and depth buffer */
    if (NS.hero3d && NS.hero3d.ready) NS.hero3d.flush(mvp, renderer);
    renderer.lineCount = 0;
    renderer.vCount = 0;
  }

  /* ---- sky helpers: camera basis, gradient dome, moon disc, stars ---- */
  function camBasis(cam) {
    const f = norm3(sub3(cam.target, cam.eye));
    let r = cross3(f, cam.up || [0, 1, 0]);
    if (len3(r) < 1e-4) r = [1, 0, 0];
    r = norm3(r);
    const u = norm3(cross3(r, f));
    return { f, r, u };
  }

  /* Camera-facing gradient backdrop (raw emissive, far plane). */
  function drawSky(cam, aspect, fov) {
    const B = camBasis(cam);
    const D = 3800;
    const th = Math.tan(fov * Math.PI / 360);
    const hw = D * th * aspect * 1.4, hh = D * th * 1.4;
    const base = add3(cam.eye, mul3(B.f, D));
    const rows = [
      [1.05, [0.008, 0.022, 0.05]],
      [0.42, [0.018, 0.05, 0.095]],
      [0.10, [0.04, 0.11, 0.18]],
      [-0.03, [0.075, 0.185, 0.27]],
      [-0.22, [0.035, 0.085, 0.13]],
      [-1.05, [0.014, 0.034, 0.055]]
    ];
    const pt = (row, sx) => add3(base, add3(mul3(B.r, sx * hw), mul3(B.u, row * hh)));
    for (let i = 0; i < rows.length - 1; i += 1) {
      const v0 = rows[i][0], c0 = rows[i][1], v1 = rows[i + 1][0], c1 = rows[i + 1][1];
      const a = pt(v0, -1), b = pt(v0, 1), c = pt(v1, 1), d = pt(v1, -1);
      V(a[0], a[1], a[2], c0, 0, 0, 1, 2.0, 1);
      V(b[0], b[1], b[2], c0, 0, 0, 1, 2.0, 1);
      V(c[0], c[1], c[2], c1, 0, 0, 1, 2.0, 1);
      V(a[0], a[1], a[2], c0, 0, 0, 1, 2.0, 1);
      V(c[0], c[1], c[2], c1, 0, 0, 1, 2.0, 1);
      V(d[0], d[1], d[2], c1, 0, 0, 1, 2.0, 1);
    }
  }

  /* View-frustum test for world-space spheres (padding r). Uses the live 3D
     camera: forward plane, useful draw distance, and side/up FOV planes.
     Used by the runner and FPS render loops for real culling. */
  function inView(x, y, z, r) {
    const cam = state.camera;
    if (!cam.eye || !cam.target) return true;
    const f = norm3(sub3(cam.target, cam.eye));
    const dx = x - cam.eye[0], dy = y - cam.eye[1], dz = z - cam.eye[2];
    const depth = dx * f[0] + dy * f[1] + dz * f[2];
    if (depth < -(r + 4)) return false;
    const dist = Math.hypot(dx, dy, dz);
    const far = cam.far || 4000;
    if (dist - r > far) return false;
    if (depth < 40) return true; /* very close geometry stays until ordinary clipping */
    let right = cross3(f, cam.up || [0, 1, 0]);
    if (len3(right) < 1e-4) right = [1, 0, 0];
    right = norm3(right);
    const up = norm3(cross3(right, f));
    const tanV = Math.tan((cam.fov || 78) * Math.PI / 360);
    const tanH = tanV * (cam.aspect || 16 / 9);
    if (Math.abs(dx * right[0] + dy * right[1] + dz * right[2]) > depth * tanH + r) return false;
    if (Math.abs(dx * up[0] + dy * up[1] + dz * up[2]) > depth * tanV + r) return false;
    return true;
  }

  /* Raw emissive disc locked to the camera (moon, halos). u/v are screen offsets. */
  function drawDisc(cam, aspect, fov, ux, uy, r, col, alpha, sides, far) {
    if (qBroke() && sides > 6) sides = 6;
    else if (qName() === "low" && sides > 10) sides = 10;
    const B = camBasis(cam);
    const D = far || 3720;
    const th = Math.tan(fov * Math.PI / 360);
    const c = add3(cam.eye, add3(mul3(B.f, D), add3(mul3(B.r, ux * th * aspect * D), mul3(B.u, uy * th * D))));
    const rad = r * th * D;
    const fn = [-B.f[0], -B.f[1], -B.f[2]];
    for (let i = 0; i < sides; i += 1) {
      const t0 = (i / sides) * Math.PI * 2, t1 = ((i + 1) / sides) * Math.PI * 2;
      const p0 = add3(c, add3(mul3(B.r, Math.cos(t0) * rad), mul3(B.u, Math.sin(t0) * rad)));
      const p1 = add3(c, add3(mul3(B.r, Math.cos(t1) * rad), mul3(B.u, Math.sin(t1) * rad)));
      triN(c, p0, p1, col, fn, 2.0, alpha);
    }
  }

  const STAR_DIRS = (() => {
    const rng = NS.engine.mulberry32(424242);
    const out = [];
    for (let i = 0; i < 110; i += 1) {
      const az = rng() * Math.PI * 2;
      const el = Math.asin(0.08 + rng() * 0.9);
      out.push({ d: [Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az)], s: 0.0009 + rng() * 0.0014, a: 0.35 + rng() * 0.55, w: rng() < 0.2 });
    }
    return out;
  })();

  function drawStars(cam, aspect, fov, countFactor) {
    const B = camBasis(cam);
    const th = Math.tan(fov * Math.PI / 360);
    const D = 3760;
    const fn = [-B.f[0], -B.f[1], -B.f[2]];
    const factor = countFactor === undefined ? QFlags().stars : countFactor;
    const limit = Math.max(1, Math.round(STAR_DIRS.length * clamp(factor === undefined ? 1 : factor, 0.05, 1)));
    for (let si = 0; si < limit; si += 1) {
      const s = STAR_DIRS[si];
      const dz = dot3(s.d, B.f);
      if (dz < 0.15) continue;
      const x = dot3(s.d, B.r) / dz / (th * aspect);
      const y = dot3(s.d, B.u) / dz / th;
      if (Math.abs(x) > 1.15 || y < -0.9 || y > 1.15) continue;
      const c = add3(cam.eye, add3(mul3(B.f, D), add3(mul3(B.r, x * th * aspect * D), mul3(B.u, y * th * D))));
      const sz = s.s * th * D * 3.0;
      const col = s.w ? [0.72, 0.88, 1.0] : [0.86, 0.93, 1.0];
      quadN(add3(c, mul3(B.r, -sz)), add3(c, mul3(B.r, sz)), add3(c, add3(mul3(B.r, sz), mul3(B.u, sz * 2))), add3(c, add3(mul3(B.r, -sz), mul3(B.u, sz * 2))), col, fn, 2.0, s.a);
    }
  }

  /* ================================================================== *
   * City stream (runner)
   * ================================================================== */
  const world3 = {
    seed: 1, rng: null, cursorX: 0, segments: [], props: [],
    checkpoints: [], pickups: [], backdrop: []
  };

  const SEG_BODY_COLS = [[0.062, 0.095, 0.14], [0.07, 0.108, 0.155], [0.055, 0.085, 0.13], [0.066, 0.09, 0.135]];
  const WIN_COLS = [[1.0, 0.80, 0.48], [0.50, 0.86, 1.0], [1.0, 0.58, 0.34]];

  function hueRgb(h) {
    const f = (n) => {
      const k = (n + h / 30) % 12;
      return 0.5 - 0.5 * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    };
    return [0.35 + 0.65 * f(0), 0.35 + 0.65 * f(8), 0.35 + 0.65 * f(4)];
  }

  /* Per-segment facade data: body tone + lit window layout (stable per seed). */
  function makeDecor(rng, seg, w) {
    seg.bodyCol = SEG_BODY_COLS[Math.floor(rng() * SEG_BODY_COLS.length)];
    seg.win = [];
    const cols = Math.max(1, Math.floor((w - 24) / 30));
    for (let row = 0; row < 6; row += 1) {
      for (let c = 0; c < cols; c += 1) {
        const r = rng();
        const tone = r < 0.30 ? 0 : r < 0.37 ? 1 : r < 0.43 ? 2 : -1;
        if (tone >= 0) seg.win.push({ x: seg.x0 + 22 + c * 30 + 8, y: seg.y - 32 - row * 34, t: tone });
      }
    }
  }

  function makeProp(rng, seg) {
    const w = seg.x1 - seg.x0;
    const roll = rng();
    const kind = roll < 0.30 ? "vent" : roll < 0.50 ? "antenna" : roll < 0.68 ? "waterTower" : roll < 0.82 ? "sign" : roll < 0.92 ? "crate" : "pipe";
    const px = w > 420 ? seg.x0 + 130 + rng() * (w - 240) : seg.x0 + w * 0.62;
    const p = { kind, x: px, seg, y: seg.y, z: -46 };
    if (kind === "vent") { p.w = 24 + rng() * 12; p.h = 16 + rng() * 12; }
    else if (kind === "antenna") { p.h = 70 + rng() * 60; }
    else if (kind === "waterTower") { p.h = 92; p.s = 0.85 + rng() * 0.35; }
    else if (kind === "sign") { p.w = 90 + rng() * 50; p.hue = Math.floor(rng() * 360); }
    else if (kind === "crate") { p.s = 0.9 + rng() * 0.3; }
    return p;
  }

  function buildBackdrop() {
    const brng = NS.engine.mulberry32(31337);
    const rows = [
      { z: -480, n: 40, x0: -1100, x1: 9200, wMin: 70, wMax: 140, hMin: 120, hMax: 300, bMin: -240, bMax: -40, depth: 120, win: 6, col: [0.070, 0.105, 0.155] },
      { z: -880, n: 38, x0: -1300, x1: 9600, wMin: 90, wMax: 190, hMin: 200, hMax: 470, bMin: -330, bMax: -90, depth: 140, win: 3, col: [0.060, 0.090, 0.140] },
      { z: -1380, n: 36, x0: -1600, x1: 10200, wMin: 130, wMax: 300, hMin: 300, hMax: 740, bMin: -430, bMax: -140, depth: 160, win: 0, col: [0.055, 0.082, 0.132] }
    ];
    const out = [];
    for (const L of rows) {
      for (let i = 0; i < L.n; i += 1) {
        const w = L.wMin + brng() * (L.wMax - L.wMin);
        const h = L.hMin + brng() * (L.hMax - L.hMin);
        const base = L.bMin + brng() * (L.bMax - L.bMin);
        const b = { x: L.x0 + (i / (L.n - 1)) * (L.x1 - L.x0) + (brng() - 0.5) * 110, z: L.z + (brng() - 0.5) * 90, w, h, d: L.depth, base, col: L.col, win: [] };
        for (let k = 0; k < L.win; k += 1) {
          if (brng() < 0.45) continue;
          b.win.push({ dx: (brng() - 0.5) * (w - 26), y: base + 34 + brng() * (h - 58), t: Math.floor(brng() * 3) });
        }
        out.push(b);
      }
    }
    return out;
  }

  function buildMenuCity() {
    const brng = NS.engine.mulberry32(99173);
    const rows = [
      { z: -250, n: 16, x0: -1500, x1: 1500, wMin: 80, wMax: 150, hMin: 90, hMax: 230, bMin: -160, bMax: -60, win: 6, col: [0.07, 0.105, 0.155] },
      { z: -560, n: 16, x0: -1700, x1: 1700, wMin: 100, wMax: 200, hMin: 170, hMax: 380, bMin: -280, bMax: -100, win: 4, col: [0.06, 0.09, 0.14] },
      { z: -980, n: 14, x0: -2000, x1: 2000, wMin: 140, wMax: 300, hMin: 260, hMax: 640, bMin: -400, bMax: -150, win: 2, col: [0.055, 0.082, 0.132] }
    ];
    const out = [];
    for (const L of rows) {
      for (let i = 0; i < L.n; i += 1) {
        const w = L.wMin + brng() * (L.wMax - L.wMin);
        const h = L.hMin + brng() * (L.hMax - L.hMin);
        const base = L.bMin + brng() * (L.bMax - L.bMin);
        const b = { x: L.x0 + ((i + 0.2 + brng() * 0.6) / L.n) * (L.x1 - L.x0), z: L.z + (brng() - 0.5) * 70, w, h, d: 120, base, col: L.col, win: [] };
        for (let k = 0; k < L.win; k += 1) {
          if (brng() < 0.35) continue;
          b.win.push({ dx: (brng() - 0.5) * (w - 26), y: base + 30 + brng() * (h - 52), t: Math.floor(brng() * 3) });
        }
        out.push(b);
      }
    }
    return out;
  }

  function beginCity(seed) {
    world3.seed = seed >>> 0;
    world3.rng = NS.engine.mulberry32(world3.seed);
    world3.cursorX = -320;
    const first = { x0: -320, x1: 460, y: 0 };
    makeDecor(world3.rng, first, 780);
    world3.segments = [first];
    world3.cursorX = first.x1;
    world3.props = [];
    world3.checkpoints = [];
    world3.pickups = [];
    ensureCity(0);
    world3.backdrop = buildBackdrop();
    world3.menuCity = buildMenuCity();
  }

  function ensureCity(playerX) {
    const rng = world3.rng;
    let guard = 0;
    while (world3.cursorX < playerX + 1900 && guard < 30) {
      guard += 1;
      const w = 300 + rng() * 520;
      const gap = 70 + rng() * 140 + (state.loop - 1) * 6;
      const last = world3.segments[world3.segments.length - 1];
      const y = clamp((last ? last.y : 0) + (rng() - 0.5) * 56, -46, 46);
      const seg = { x0: world3.cursorX + gap, x1: world3.cursorX + gap + w, y };
      makeDecor(rng, seg, w);
      world3.segments.push(seg);
      world3.cursorX = seg.x1;

      if (rng() < 0.72) world3.props.push(makeProp(rng, seg));
      if (world3.cursorX > (world3.checkpoints.length + 1) * 820) {
        world3.checkpoints.push({ x: seg.x0 + 46, y: seg.y, hit: false });
      }
      if (rng() < 0.34) world3.pickups.push({ x: seg.x0 + w * 0.5, y: seg.y + 38, taken: false, kind: "heart" });
    }
    while (world3.segments.length > 2 && world3.segments[0].x1 < playerX - 1000) {
      world3.segments.shift();
    }
    world3.props = world3.props.filter((p) => p.x > playerX - 1050);
    world3.pickups = world3.pickups.filter((p) => !p.taken && p.x > playerX - 1000);
    world3.checkpoints = world3.checkpoints.filter((c) => c.x > playerX - 1000);
  }

  function groundAt(x) {
    let best = null;
    for (const s of world3.segments) {
      if (x >= s.x0 - 6 && x <= s.x1 + 6) {
        if (!best) best = s;
      }
    }
    return best;
  }

  /* ================================================================== *
   * Enemies + ragdoll-lite (same stickman, physics points)
   * ================================================================== */
  let enemies = [];
  let bullets = [];
  let ragdolls = [];

  /* Every role has its own health, speed, gun (gun), shot damage (dmg),
     bullet speed (bspd) and power-up drop (power = shop item id). All gun
     ids exist in GUNS below and in the 2D WEAPONS table. */
  const ENEMY_DEFS = {
    guard: { hp: 34, speed: 70, color: [1.0, 0.18, 0.33], fire: 1.6, gun: "ar", power: "iron_skin", dmg: 7, bspd: 560 },
    suppressor: { hp: 30, speed: 96, color: [1.0, 0.26, 0.40], fire: 1.35, gun: "smg", power: "ammo_belt", dmg: 6, bspd: 600 },
    sniper: { hp: 22, speed: 22, color: [1.0, 0.36, 0.50], fire: 2.8, gun: "dmr", power: "headhunter", dmg: 14, bspd: 900 },
    rusher: { hp: 24, speed: 250, color: [1.0, 0.30, 0.45], fire: 1.9, gun: "pistol", power: "sprint_servo", dmg: 6, bspd: 620 },
    drone: { hp: 16, speed: 130, color: [1.0, 0.36, 0.47], fire: 2.2, fly: true, gun: "seeker", power: "afterimage", dmg: 5, bspd: 480 },
    elite: { hp: 64, speed: 90, color: [1.0, 0.48, 0.19], fire: 1.2, shield: 2, gun: "burst", power: "overcharge", dmg: 8, bspd: 620 },
    twin: { hp: 420, speed: 240, color: [1.0, 0.18, 0.33], fire: 0.55, boss: true, gun: "ar", power: "twin_slayer", dmg: 9, bspd: 560 },
    /* ten typed enemies: own color, own pace, own fire rhythm, own gun + power-up */
    pyro: { hp: 30, speed: 170, color: [1.0, 0.54, 0.24], fire: 1.5, gun: "flamer", power: "glass_cannon", dmg: 4, bspd: 470 },
    cryo: { hp: 32, speed: 90, color: [0.56, 0.90, 1.0], fire: 2.0, gun: "cryo", power: "quick_hands", dmg: 5, bspd: 600 },
    toxin: { hp: 26, speed: 110, color: [0.55, 1.0, 0.35], fire: 1.9, gun: "toxin", power: "leech_rounds", dmg: 4, bspd: 560 },
    arc: { hp: 40, speed: 80, color: [0.77, 0.55, 1.0], fire: 1.8, gun: "arc", power: "third_jump", dmg: 10, bspd: 760 },
    bulwark: { hp: 48, speed: 50, color: [0.35, 0.66, 0.90], fire: 1.7, shield: 2, gun: "flak", power: "bulwark", dmg: 6, bspd: 520 },
    medic: { hp: 22, speed: 120, color: [0.24, 1.0, 0.75], fire: 2.4, gun: "smg", power: "nano_regen", dmg: 4, bspd: 520 },
    jet: { hp: 28, speed: 120, color: [0.35, 0.82, 1.0], fire: 1.7, fly: true, gun: "seeker", power: "jump_cell", dmg: 5, bspd: 560 },
    bomber: { hp: 36, speed: 66, color: [1.0, 0.88, 0.30], fire: 2.3, gun: "launcher", power: "golden_touch", dmg: 12, bspd: 460 },
    marksman: { hp: 24, speed: 30, color: [0.72, 0.36, 1.0], fire: 2.4, gun: "dmr", power: "deep_pockets", dmg: 12, bspd: 900 },
    juggernaut: { hp: 120, speed: 36, color: [1.0, 0.35, 0.21], fire: 2.5, gun: "rivet", power: "titan_blood", dmg: 7, bspd: 600 }
  };
  const TYPED_ENEMIES = ["pyro", "cryo", "toxin", "arc", "bulwark", "medic", "jet", "bomber", "marksman", "juggernaut"];

  /* 3D gun table: the hero's starting rifle plus every enemy gun drop.
     dmg = player damage, cd = shot cooldown, speed = bullet speed, mag /
     reserve = ammo, reload = reload seconds, tone = bullet colour, sfx = shot
     sound. Enemy roles fire with their gun's tone/sfx and their own dmg/bspd. */
  const GUNS = {
    rifle:    { name: "RIFLE",         dmg: 11, cd: 0.10,  mag: 30, reserve: 120, reload: 1.10, speed: 1900, tone: [0.45, 0.98, 1.00], sfx: "shootAr" },
    ar:       { name: "AR",            dmg: 10, cd: 0.085, mag: 30, reserve: 90,  reload: 1.10, speed: 1900, tone: [0.30, 0.97, 1.00], sfx: "shootAr" },
    smg:      { name: "SMG",           dmg: 7,  cd: 0.058, mag: 40, reserve: 120, reload: 0.90, speed: 1700, tone: [0.49, 0.98, 1.00], sfx: "shootSmg" },
    shotgun:  { name: "SHOTGUN",       dmg: 8,  cd: 0.52,  mag: 6,  reserve: 24,  reload: 1.70, speed: 1300, pellets: 5, spread: 0.10, tone: [1.00, 0.82, 0.40], sfx: "shootShotgun" },
    pistol:   { name: "PISTOL",        dmg: 16, cd: 0.16,  mag: 12, reserve: 72,  reload: 0.80, speed: 1900, tone: [0.81, 0.91, 0.96], sfx: "shootPistol" },
    burst:    { name: "BURST RIFLE",   dmg: 9,  cd: 0.40,  mag: 24, reserve: 96,  reload: 1.15, speed: 2000, tone: [1.00, 0.82, 0.40], sfx: "shootAr" },
    dmr:      { name: "DMR",           dmg: 32, cd: 0.30,  mag: 10, reserve: 60,  reload: 1.30, speed: 2400, tone: [0.72, 1.00, 0.95], sfx: "shootPistol" },
    flak:     { name: "FLAK CANNON",   dmg: 12, cd: 0.68,  mag: 4,  reserve: 20,  reload: 1.80, speed: 1300, pellets: 6, spread: 0.14, tone: [1.00, 0.62, 0.26], sfx: "shootShotgun" },
    seeker:   { name: "SEEKER",        dmg: 9,  cd: 0.13,  mag: 18, reserve: 90,  reload: 1.05, speed: 1500, tone: [0.61, 0.55, 1.00], sfx: "shootSmg" },
    launcher: { name: "ARC LAUNCHER",  dmg: 36, cd: 0.78,  mag: 3,  reserve: 15,  reload: 2.00, speed: 1300, tone: [1.00, 0.48, 0.19], sfx: "shootShotgun" },
    rail:     { name: "RAILGUN",       dmg: 64, cd: 0.90,  mag: 4,  reserve: 16,  reload: 1.80, speed: 3000, tone: [0.78, 0.42, 1.00], sfx: "shootShotgun" },
    flamer:   { name: "FLAMER",        dmg: 5,  cd: 0.045, mag: 60, reserve: 240, reload: 1.30, speed: 1100, tone: [1.00, 0.54, 0.24], sfx: "shootSmg" },
    cryo:     { name: "CRYO RIFLE",    dmg: 9,  cd: 0.20,  mag: 24, reserve: 96,  reload: 1.20, speed: 1800, tone: [0.56, 0.90, 1.00], sfx: "shootPistol" },
    toxin:    { name: "TOXIN SPRAYER", dmg: 8,  cd: 0.11,  mag: 30, reserve: 120, reload: 1.15, speed: 1600, tone: [0.55, 1.00, 0.35], sfx: "shootSmg" },
    arc:      { name: "ARC RIFLE",     dmg: 20, cd: 0.28,  mag: 16, reserve: 64,  reload: 1.35, speed: 2300, tone: [0.77, 0.55, 1.00], sfx: "shootAr" },
    rivet:    { name: "RIVET GUN",     dmg: 23, cd: 0.14,  mag: 24, reserve: 96,  reload: 1.40, speed: 2100, tone: [1.00, 0.82, 0.40], sfx: "shootAr" }
  };

  function spawnEnemy(role, x, y) {
    const def = ENEMY_DEFS[role];
    enemies.push({
      role, x, y: y + (def.fly ? 72 : 0), vx: 0, vy: 0,
      hp: def.hp * (1 + (state.loop - 1) * 0.4), maxHp: def.hp * (1 + (state.loop - 1) * 0.4),
      def, gait: Math.random() * 6, idleT: Math.random() * 6, fireTimer: 0.6 + Math.random(),
      shield: def.shield || 0, hitFlash: 0, shieldFlash: 0, muzzleT: 0, aimPitch: 0,
      boss: !!def.boss, onGround: !def.fly, rig: null, scale: def.boss ? 1.14 : 1,
      tactic: def.boss ? (["gun", "dash", "air"][Math.floor(Math.random() * 3)]) : null
    });
    return enemies[enemies.length - 1];
  }

  /* ================================================================== *
   * 3D cast: role palettes, articulated rig, shared body builder.
   * Every character - alive or ragdoll - is drawn by drawCharacter()
   * from a rig of joint positions, so the body never swaps model.
   * Local space: +x forward (aim), +y up, +z character's right. Feet y=0.
   * ================================================================== */
  const STYLES = {
    /* brighter teal runner so the hero reads clearly at night (cursed 3D fix) */
    hero:       { main: [0.13, 0.46, 0.58], alt: [0.24, 0.66, 0.80], trim: [0.32, 0.97, 1.00], visor: [0.58, 1.00, 1.00], cloth: [0.075, 0.28, 0.37], dark: [0.035, 0.075, 0.11], glove: [0.06, 0.13, 0.18], bulk: 0.96, pauld: 0.86, headgear: "hero", scarf: 1, pack: 0, claws: 0, weapon: "ar" },
    rusher:     { main: [0.52, 0.10, 0.19], alt: [0.66, 0.14, 0.25], trim: [1.00, 0.30, 0.44], visor: [1.00, 0.45, 0.54], cloth: [0.30, 0.06, 0.12], dark: [0.06, 0.03, 0.05], glove: [0.08, 0.05, 0.07], bulk: 0.95, pauld: 0.80, headgear: "rusher", scarf: 1, pack: 0, claws: 1, weapon: "pistol" },
    suppressor: { main: [0.46, 0.09, 0.17], alt: [0.60, 0.13, 0.23], trim: [1.00, 0.26, 0.40], visor: [1.00, 0.36, 0.46], cloth: [0.26, 0.05, 0.10], dark: [0.06, 0.03, 0.05], glove: [0.08, 0.05, 0.07], bulk: 1.00, pauld: 0.95, headgear: "suppressor", scarf: 0, pack: 1, claws: 0, weapon: "ar" },
    guard:      { main: [0.55, 0.13, 0.23], alt: [0.70, 0.19, 0.31], trim: [1.00, 0.33, 0.46], visor: [1.00, 0.42, 0.52], cloth: [0.30, 0.07, 0.13], dark: [0.06, 0.03, 0.05], glove: [0.08, 0.05, 0.07], bulk: 1.10, pauld: 1.15, headgear: "guard", scarf: 0, pack: 1, claws: 0, weapon: "smg" },
    sniper:     { main: [0.38, 0.07, 0.14], alt: [0.50, 0.10, 0.19], trim: [1.00, 0.36, 0.50], visor: [1.00, 0.55, 0.62], cloth: [0.22, 0.04, 0.09], dark: [0.06, 0.03, 0.05], glove: [0.08, 0.05, 0.07], bulk: 0.94, pauld: 0.80, headgear: "sniper", scarf: 0, pack: 0, claws: 0, weapon: "dmr" },
    elite:      { main: [0.60, 0.29, 0.09], alt: [0.78, 0.40, 0.14], trim: [1.00, 0.64, 0.28], visor: [1.00, 0.82, 0.45], cloth: [0.32, 0.15, 0.05], dark: [0.07, 0.04, 0.03], glove: [0.09, 0.06, 0.04], bulk: 1.16, pauld: 1.35, headgear: "elite", scarf: 0, pack: 0, claws: 0, weapon: "burst" },
    twin:       { main: [0.46, 0.07, 0.15], alt: [0.62, 0.11, 0.22], trim: [1.00, 0.24, 0.42], visor: [1.00, 0.45, 0.55], cloth: [0.22, 0.04, 0.09], dark: [0.06, 0.03, 0.05], glove: [0.08, 0.05, 0.07], bulk: 1.14, pauld: 1.15, headgear: "twin", scarf: 1, pack: 0, claws: 0, weapon: "ar" },
    /* ten typed enemies: distinct 3D palettes and silhouettes */
    pyro:       { main: [0.62, 0.26, 0.06], alt: [0.80, 0.38, 0.10], trim: [1.00, 0.58, 0.22], visor: [1.00, 0.82, 0.40], cloth: [0.32, 0.13, 0.04], dark: [0.07, 0.04, 0.02], glove: [0.09, 0.06, 0.03], bulk: 1.02, pauld: 1.05, headgear: "guard", scarf: 0, pack: 1, claws: 0, weapon: "flamer" },
    cryo:       { main: [0.09, 0.34, 0.52], alt: [0.16, 0.52, 0.74], trim: [0.56, 0.90, 1.00], visor: [0.82, 0.97, 1.00], cloth: [0.05, 0.20, 0.32], dark: [0.03, 0.07, 0.10], glove: [0.05, 0.11, 0.16], bulk: 1.00, pauld: 0.95, headgear: "sniper", scarf: 0, pack: 1, claws: 0, weapon: "cryo" },
    toxin:      { main: [0.16, 0.42, 0.08], alt: [0.27, 0.60, 0.14], trim: [0.56, 1.00, 0.35], visor: [0.82, 1.00, 0.60], cloth: [0.09, 0.24, 0.05], dark: [0.04, 0.08, 0.03], glove: [0.06, 0.12, 0.04], bulk: 0.98, pauld: 0.85, headgear: "suppressor", scarf: 0, pack: 1, claws: 0, weapon: "toxin" },
    arc:        { main: [0.30, 0.16, 0.56], alt: [0.44, 0.27, 0.76], trim: [0.79, 0.56, 1.00], visor: [0.91, 0.82, 1.00], cloth: [0.16, 0.08, 0.32], dark: [0.06, 0.03, 0.10], glove: [0.08, 0.05, 0.14], bulk: 1.04, pauld: 1.05, headgear: "elite", scarf: 0, pack: 0, claws: 0, weapon: "arc" },
    bulwark:    { main: [0.12, 0.26, 0.44], alt: [0.20, 0.40, 0.62], trim: [0.56, 0.78, 1.00], visor: [0.72, 0.90, 1.00], cloth: [0.06, 0.14, 0.24], dark: [0.03, 0.06, 0.10], glove: [0.05, 0.09, 0.14], bulk: 1.16, pauld: 1.40, headgear: "guard", scarf: 0, pack: 1, claws: 0, weapon: "flak" },
    medic:      { main: [0.08, 0.42, 0.34], alt: [0.15, 0.62, 0.47], trim: [0.24, 1.00, 0.75], visor: [0.62, 1.00, 0.90], cloth: [0.04, 0.22, 0.18], dark: [0.02, 0.08, 0.07], glove: [0.04, 0.12, 0.10], bulk: 0.94, pauld: 0.80, headgear: "suppressor", scarf: 0, pack: 1, claws: 0, weapon: "smg" },
    jet:        { main: [0.10, 0.34, 0.50], alt: [0.20, 0.52, 0.72], trim: [1.00, 0.85, 0.30], visor: [0.65, 0.95, 1.00], cloth: [0.05, 0.18, 0.28], dark: [0.03, 0.06, 0.09], glove: [0.05, 0.10, 0.14], bulk: 0.98, pauld: 0.98, headgear: "sniper", scarf: 0, pack: 1, claws: 0, weapon: "seeker" },
    bomber:     { main: [0.50, 0.42, 0.08], alt: [0.74, 0.60, 0.12], trim: [1.00, 0.90, 0.30], visor: [1.00, 0.95, 0.62], cloth: [0.28, 0.22, 0.04], dark: [0.06, 0.05, 0.02], glove: [0.08, 0.07, 0.03], bulk: 1.10, pauld: 1.15, headgear: "guard", scarf: 0, pack: 1, claws: 0, weapon: "launcher" },
    marksman:   { main: [0.34, 0.12, 0.50], alt: [0.50, 0.20, 0.68], trim: [0.85, 0.45, 1.00], visor: [0.95, 0.70, 1.00], cloth: [0.18, 0.06, 0.28], dark: [0.05, 0.02, 0.08], glove: [0.07, 0.04, 0.11], bulk: 0.96, pauld: 0.85, headgear: "sniper", scarf: 0, pack: 0, claws: 0, weapon: "dmr" },
    juggernaut: { main: [0.56, 0.16, 0.08], alt: [0.78, 0.25, 0.12], trim: [1.00, 0.46, 0.26], visor: [1.00, 0.62, 0.36], cloth: [0.30, 0.09, 0.04], dark: [0.07, 0.03, 0.02], glove: [0.09, 0.05, 0.03], bulk: 1.32, pauld: 1.50, headgear: "elite", scarf: 0, pack: 0, claws: 0, weapon: "rivet" }
  };
  const MID = [0.10, 0.14, 0.18];
  const GUNMETAL = [0.24, 0.30, 0.36];

  /* Keep a hand target inside arm reach so IK never stretches a limb past its
     bone lengths. If the target is too far, the hand is pulled toward the
     shoulder along the same line (no pop, no rubber-arm warping). */
  function reachLimit(S, H, maxR) {
    const dx = H[0] - S[0], dy = H[1] - S[1], dz = H[2] - S[2];
    const d = Math.hypot(dx, dy, dz);
    if (d <= maxR || d < 1e-5) return H;
    const k = maxR / d;
    return [S[0] + dx * k, S[1] + dy * k, S[2] + dz * k];
  }

  /* two-bone IK: shoulder S, hand H, bone lengths, bend hint direction */
  function ik(S, H, L1, L2, bend) {
    const d = sub3(H, S);
    const raw = len3(d) || 1;
    const dl = Math.max(1.0, Math.min(L1 + L2 - 0.2, raw));
    const dir = mul3(d, 1 / raw);
    const a = (L1 * L1 - L2 * L2 + dl * dl) / (2 * dl);
    const h = Math.sqrt(Math.max(0, L1 * L1 - a * a));
    let b = sub3(bend, mul3(dir, dot3(bend, dir)));
    const bl = len3(b);
    b = bl > 1e-4 ? mul3(b, 1 / bl) : [0, -1, 0];
    return add3(S, add3(mul3(dir, a), mul3(b, h)));
  }

  /* Build a live rig. P: { run, phase, air, aim, aimPitch, lunge, crouch,
     lean, reload, t, speed }. Returns world-space joint points. */
  function computeRig(x, y, z, yaw, s, P) {
    P = P || {};
    const run = clamp(P.run || 0, 0, 1);
    const air = P.air || 0;
    const crouch = clamp(P.crouch || 0, 0, 1);
    const ph = P.phase || 0;
    const aim = P.aim === undefined ? 1 : P.aim;
    const pitch = clamp(P.aimPitch || 0, -0.85, 0.85);
    const lunge = P.lunge || 0;
    const lean = (P.lean || 0) + run * 0.20 + crouch * 0.22 + (air > 0.5 ? 0.08 : 0);
    const c = Math.cos(yaw), sn = Math.sin(yaw);
    const W = (lx, ly, lz) => [x + (lx * c + lz * sn) * s, y + ly * s, z + (-lx * sn + lz * c) * s];
    const fwd = [c, 0, -sn];
    const THIGH = 15.6, SHIN = 12.6, SOLE = 3.6, HIPY = THIGH + SHIN + SOLE - 1.6;
    const legCalc = (side, phase) => {
      let hipA, kneeB;
      if (air > 0.5) {
        hipA = side > 0 ? -0.42 : 0.62;
        kneeB = side > 0 ? 0.55 : 1.15;
      } else {
        const sw = Math.sin(phase);
        const amp = 0.10 + 0.62 * run;
        hipA = sw * amp + (1 - run) * 0.05 * side + crouch * 0.85 + lunge * 0.28 * side;
        const liftK = Math.max(0, Math.cos(phase - 0.55));
        kneeB = 0.10 + crouch * 1.05 + liftK * (0.15 + 1.0 * run);
      }
      const kx = Math.sin(hipA) * THIGH;
      const ky = HIPY - Math.cos(hipA) * THIGH;
      const shA = hipA - kneeB;
      const ax = kx + Math.sin(shA) * SHIN;
      const ay = ky - Math.cos(shA) * SHIN;
      return { kx, ky, ax, ay };
    };
    const LR = legCalc(1, ph), LL = legCalc(-1, ph + Math.PI);
    /* foot plant: grounded poses shift the body so the lowest sole touches y=0 */
    const shift = air < 0.5 ? -(Math.min(LR.ay, LL.ay) - SOLE) : 2.5;
    const hipL = [0, HIPY + shift, 0];
    const chestL = [hipL[0] + Math.sin(lean) * 21.5, hipL[1] + Math.cos(lean) * 21.5, 0];
    const shL = [chestL[0], chestL[1] - 2.2, 0];
    const headL = [chestL[0] + Math.sin(lean * 0.55) * 10.5 + 1.0 - pitch * 1.8, chestL[1] + 10.2 - Math.abs(pitch) * 0.6, 0];
    const tw = Math.sin(ph) * 2.0 * run;
    const hip = W(hipL[0], hipL[1], 0);
    const chest = W(chestL[0], chestL[1], 0);
    const head = W(headL[0], headL[1], 0);
    const kneeR = W(LR.kx + 0.6 * run, LR.ky + shift, 4.7), footR = W(LR.ax, LR.ay + shift, 5.0);
    const kneeL = W(LL.kx + 0.6 * run, LL.ky + shift, -4.7), footL = W(LL.ax, LL.ay + shift, -5.0);
    const shRl = [shL[0] + tw * 0.3, shL[1], 9.2 + tw];
    const shLl = [shL[0] - tw * 0.3, shL[1], -9.2 + tw];
    const L1 = 11.4, L2 = 10.6;
    let gunL, handRl, handLl, elbowRl, elbowLl;
    if (aim > 0.5) {
      gunL = [Math.cos(pitch), Math.sin(pitch), 0];
      handRl = [shL[0] + 11.0 * Math.cos(pitch) + 1.5, shL[1] - 4.6 + 11.0 * Math.sin(pitch), 4.4];
      handLl = [handRl[0] + 9.2 * Math.cos(pitch) - 0.5, handRl[1] + 9.2 * Math.sin(pitch) - 0.8, handRl[2] - 1.1];
    } else {
      const swing = Math.sin(ph + Math.PI) * 0.8 * run;
      handRl = [shL[0] + Math.sin(swing) * 13 + 4 * run, shL[1] - 13.5 - Math.cos(swing) * 3, 10.5];
      handLl = [shL[0] - Math.sin(swing) * 13 + 4 * run, shL[1] - 13.5 + Math.cos(swing) * 1.5, -10.5];
      gunL = [1, 0, 0];
    }
    if (lunge > 0.5) {
      handRl = [shL[0] + 20.5, shL[1] - 2.5, 4.0];
      handLl = [shL[0] + 21.5, shL[1] - 4.5, -3.0];
      gunL = [1, 0, 0];
    }
    const maxReach = L1 + L2 - 0.4;
    handRl = reachLimit(shRl, handRl, maxReach);
    handLl = reachLimit(shLl, handLl, maxReach);
    elbowRl = ik(shRl, handRl, L1, L2, [0.22, -1.0, 0.34]);
    elbowLl = ik(shLl, handLl, L1, L2, [0.22, -1.0, -0.34]);
    if (P.reload) {
      handLl = reachLimit(shLl, [hipL[0] + 6, hipL[1] + 10, -5.5], maxReach);
      handRl = reachLimit(shRl, [shL[0] + 11, shL[1] - 9.5, 3.5], maxReach);
      elbowLl = ik(shLl, handLl, L1, L2, [0.2, -0.2, -1]);
      elbowRl = ik(shRl, handRl, L1, L2, [0.22, -1.0, 0.34]);
    }
    const gdl = Math.hypot(gunL[0], gunL[1]) || 1;
    return {
      hip, chest, head,
      shoulderR: W(shRl[0], shRl[1], shRl[2]), shoulderL: W(shLl[0], shLl[1], shLl[2]),
      elbowR: W(elbowRl[0], elbowRl[1], elbowRl[2]), elbowL: W(elbowLl[0], elbowLl[1], elbowLl[2]),
      handR: W(handRl[0], handRl[1], handRl[2]), handL: W(handLl[0], handLl[1], handLl[2]),
      kneeR, kneeL, footR, footL,
      fwd, lat: [sn, 0, c],
      gunHand: W(handRl[0], handRl[1], handRl[2]),
      gunDir: [gunL[0] * c / gdl, gunL[1] / gdl, -gunL[0] * sn / gdl],
      yaw, scale: s, grounded: air < 0.5, aim: aim > 0.5
    };
  }

  /* Simple hero model (replaces the old busy rig for the hero in the 3D
     Skyway Runner, the 3D menu and hero ragdolls): a clean white box head
     with a dark visor and two cyan eyes, a teal suit, a pale chest plate,
     plain arms and legs and dark boots. No scarf, crest, ear pods or stripes.
     The gun comes from the shared drawWeapon3 so gun swaps still show. */
  function drawHero3(rig, opts) {
    opts = opts || {};
    const s = rig.scale || 1;
    const a = opts.alpha === undefined ? 1 : opts.alpha;
    if (a <= 0.01) return;
    if (!rig.hip || !rig.chest || !rig.head) return;
    const fl = opts.hitFlash > 0;
    const C = (col, k) => { const kk = k === undefined ? 1 : k; return fl ? [1, 1, 1] : [col[0] * kk, col[1] * kk, col[2] * kk]; };
    let fwd = rig.fwd || [1, 0, 0];
    if (len3(fwd) < 0.01) fwd = [1, 0, 0];
    fwd = norm3(fwd);
    const lat = [-fwd[2], 0, fwd[0]];
    const up = [0, 1, 0];
    const hip = rig.hip, chest = rig.chest, head = rig.head;
    const upT = norm3(sub3(chest, hip));
    let fT = sub3(fwd, mul3(upT, dot3(fwd, upT)));
    fT = len3(fT) < 0.05 ? fwd : norm3(fT);
    const COL = {
      suit: [0.20, 0.62, 0.78], suitDark: [0.10, 0.32, 0.44], plate: [0.88, 0.94, 0.98],
      pants: [0.10, 0.15, 0.24], dark: [0.04, 0.06, 0.10], glove: [0.07, 0.10, 0.15],
      boot: [0.09, 0.12, 0.18], trim: [0.35, 0.95, 1.0], visor: [0.03, 0.07, 0.12], eye: [0.65, 1.0, 1.0]
    };

    /* legs: two plain segments and a simple boot */
    for (const side of [1, -1]) {
      const knee = side > 0 ? rig.kneeR : rig.kneeL;
      const foot = side > 0 ? rig.footR : rig.footL;
      if (!knee || !foot) continue;
      const hipJ = add3(hip, mul3(lat, side * 4.8 * s));
      segBox(hipJ, knee, 8.8 * s, 9.0 * s, C(COL.pants), 0, a, 1.4 * s);
      segBox(knee, foot, 7.6 * s, 7.8 * s, C(COL.pants), 0, a, 1.4 * s);
      const ay = norm3(sub3(knee, foot));
      let az = sub3(fwd, mul3(ay, dot3(fwd, ay)));
      az = len3(az) < 0.08 ? fwd : norm3(az);
      const ax = norm3(cross3(ay, az));
      const bc = add3(foot, add3(mul3(ay, -1.8 * s), mul3(az, 2.6 * s)));
      obb(bc, ax, ay, az, 9.6 * s, 6.0 * s, 13.4 * s, C(COL.boot), 0, a);
    }

    /* pelvis + torso: teal suit, pale chest plate, one small light */
    obb(add3(hip, mul3(upT, 1.2 * s)), lat, upT, fT, 14.6 * s, 7.0 * s, 10.4 * s, C(COL.pants), 0, a);
    segBox(add3(hip, mul3(upT, 3.0 * s)), chest, 11.6 * s, 16.2 * s, C(COL.suit), 0, a, 2.2 * s);
    obb(add3(chest, add3(mul3(fT, 4.9 * s), mul3(upT, -1.6 * s))), lat, upT, fT, 12.4 * s, 8.4 * s, 4.4 * s, C(COL.plate), 0, a);
    obb(add3(chest, add3(mul3(fT, 7.4 * s), mul3(upT, 0.4 * s))), lat, upT, fT, 3.6 * s, 3.6 * s, 1.4 * s, C(COL.trim), 1.2, a);
    /* simple pack on the back */
    obb(add3(chest, add3(mul3(upT, -3.0 * s), mul3(fT, -8.4 * s))), lat, upT, fT, 9.8 * s, 11.4 * s, 5.0 * s, C(COL.suitDark), 0, a);

    /* arms: pale shoulder cap, plain arm, dark glove */
    for (const side of [1, -1]) {
      const sh = side > 0 ? rig.shoulderR : rig.shoulderL;
      const elb = side > 0 ? rig.elbowR : rig.elbowL;
      const hand = side > 0 ? rig.handR : rig.handL;
      if (!elb || !hand) continue;
      obb(add3(sh, mul3(upT, 0.6 * s)), lat, upT, fT, 8.0 * s, 7.4 * s, 8.6 * s, C(COL.plate), 0, a);
      segBox(sh, elb, 6.8 * s, 7.4 * s, C(COL.suit), 0, a, 1.2 * s);
      segBox(elb, hand, 6.0 * s, 6.6 * s, C(COL.suit), 0, a, 1.2 * s);
      obb(hand, lat, upT, fT, 6.0 * s, 5.8 * s, 6.2 * s, C(COL.glove), 0, a);
    }

    /* neck + big clean head: dark visor band, two cyan eyes, teal cap */
    segBox(add3(chest, mul3(upT, 2.6 * s)), add3(head, [0, -5.0 * s, 0]), 5.4 * s, 5.4 * s, C(COL.dark), 0, a, 0.6 * s);
    obb(head, lat, up, fwd, 12.6 * s, 11.0 * s, 12.2 * s, C(COL.plate), 0, a);
    obb(add3(head, add3(mul3(fwd, 5.4 * s), [0, 0.4 * s, 0])), lat, up, fwd, 9.8 * s, 4.8 * s, 2.2 * s, C(COL.visor), 0, a);
    for (const sd of [-1, 1]) {
      obb(add3(head, add3(mul3(lat, sd * 2.5 * s), add3(mul3(fwd, 6.5 * s), [0, 0.4 * s, 0]))), lat, up, fwd, 2.0 * s, 2.4 * s, 1.0 * s, C(COL.eye), 1.5, a);
    }
    obb(add3(head, add3([0, 5.3 * s, 0], mul3(fwd, -0.4 * s))), lat, up, fwd, 7.0 * s, 1.2 * s, 9.0 * s, C(COL.suit), 0, a);

    /* gun from the shared gun renderer (shows the equipped gun) */
    if (opts.weapon !== false) drawWeapon3(rig, { weapon: "ar", trim: COL.trim }, opts, a);
  }

  /* Shared body builder: alive enemies, FPS targets and ragdolls draw
     through here, so a knockdown never swaps the model. The hero uses the
     simpler drawHero3 above. */
  function drawCharacter(rig, role, opts) {
    opts = opts || {};
    if (role === "hero") { drawHero3(rig, opts); return; }
    const ST = STYLES[role] || STYLES.rusher;
    const s = rig.scale || 1;
    const a = opts.alpha === undefined ? 1 : opts.alpha;
    if (a <= 0.01) return;
    const fl = opts.hitFlash > 0;
    const C = (col, k) => { const kk = k === undefined ? 1 : k; return fl ? [1, 1, 1] : [col[0] * kk, col[1] * kk, col[2] * kk]; };
    let fwd = rig.fwd || [1, 0, 0];
    if (len3(fwd) < 0.01) fwd = [1, 0, 0];
    fwd = norm3(fwd);
    const lat = [-fwd[2], 0, fwd[0]];
    const up = [0, 1, 0];
    const hip = rig.hip, chest = rig.chest, head = rig.head;
    const upT = norm3(sub3(chest, hip));
    let fT = sub3(fwd, mul3(upT, dot3(fwd, upT)));
    fT = len3(fT) < 0.05 ? fwd : norm3(fT);
    const bulk = ST.bulk;
    const dark = ST.dark, glove = ST.glove;
    const t = opts.time || 0;

    /* --- torso --- */
    obb(add3(hip, mul3(upT, 1.0 * s)), lat, upT, fT, 15.4 * bulk * s, 8.2 * s, 11.8 * bulk * s, C(ST.cloth, 0.9), 0, a);
    obb(add3(hip, mul3(upT, 5.6 * s)), lat, upT, fT, 16.4 * bulk * s, 3.0 * s, 12.8 * bulk * s, C(ST.trim, 0.85), 0.32, a);
    segBox(hip, chest, 11.4 * bulk * s, 16.6 * bulk * s, C(ST.main), 0, a, 1.6 * s);
    obb(add3(chest, add3(mul3(upT, -3.4 * s), mul3(fT, 0.4 * s))), lat, upT, fT, 20.6 * bulk * s, 12.6 * s, 13.4 * bulk * s, C(ST.alt), 0, a);
    obb(add3(chest, add3(mul3(upT, -2.4 * s), mul3(fT, 6.9 * bulk * s))), lat, upT, fT, 4.8 * s, 4.8 * s, 1.6 * s, C(ST.trim), 0.95, a);
    obb(add3(chest, mul3(upT, 3.6 * s)), lat, upT, fT, 13.0 * bulk * s, 3.2 * s, 10.6 * s, C(ST.cloth, 0.95), 0, a);
    if (ST.pack) {
      const pc = add3(chest, add3(mul3(upT, -3.2 * s), mul3(fT, -9.6 * bulk * s)));
      obb(pc, lat, upT, fT, 13.2 * s, 15.0 * s, 6.6 * s, C(ST.dark, 1.35), 0, a);
      obb(add3(pc, add3(mul3(fT, -3.5 * s), mul3(upT, 2.2 * s))), lat, upT, fT, 7.5 * s, 1.8 * s, 0.9 * s, C(ST.trim), 0.85, a);
    }

    /* --- shoulders, arms, gloves, claws --- */
    const shR = add3(chest, add3(mul3(lat, 9.2 * s), mul3(upT, -2.0 * s)));
    const shL = add3(chest, add3(mul3(lat, -9.2 * s), mul3(upT, -2.0 * s)));
    for (const side of [1, -1]) {
      const k = side > 0 ? 1 : 0.72;
      const sh = side > 0 ? shR : shL;
      const elb = side > 0 ? rig.elbowR : rig.elbowL;
      const hand = side > 0 ? rig.handR : rig.handL;
      if (!elb || !hand) continue;
      obb(add3(chest, add3(mul3(lat, side * 10.8 * bulk * s), add3(mul3(upT, -1.2 * s), mul3(fT, 0.2 * s)))), lat, upT, fT, 8.8 * ST.pauld * s, 8.2 * s, 9.8 * s, C(ST.alt, k * 1.04), 0, a);
      if (ST.pauld > 1.05) {
        obb(add3(chest, add3(mul3(lat, side * 11.8 * bulk * s), mul3(upT, 2.6 * s))), lat, upT, fT, 11.5 * ST.pauld * s, 4.0 * s, 11.6 * s, C(ST.trim, k * 0.9), 0.32, a);
      }
      segBox(sh, elb, 8.2 * s, 8.4 * s, C(ST.main, k), 0, a, 0.7 * s);
      segBox(elb, hand, 7.2 * s, 7.6 * s, C(ST.cloth, k * 1.05), 0, a, 0.6 * s);
      obb(elb, lat, upT, fT, 7.8 * s, 7.2 * s, 8.2 * s, C(ST.dark, k * 1.5), 0, a);
      obb(hand, lat, upT, fT, 6.2 * s, 6.2 * s, 6.6 * s, C(glove, k), 0, a);
      if (ST.claws) {
        const ad = sub3(hand, elb);
        const al = len3(ad) || 1;
        const dir = mul3(ad, 1 / al);
        for (const off of [-1.9, 1.9]) {
          const base = add3(hand, mul3(lat, off * s));
          segBox(base, add3(base, mul3(dir, 9.5 * s)), 1.7 * s, 1.7 * s, C(ST.trim, k), 0.85, a);
        }
      }
    }

    /* --- legs and boots (boots follow the shin so ragdolls stay coherent) --- */
    for (const side of [1, -1]) {
      const k = side > 0 ? 1 : 0.74;
      const knee = side > 0 ? rig.kneeR : rig.kneeL;
      const foot = side > 0 ? rig.footR : rig.footL;
      if (!knee || !foot) continue;
      const hipJ = add3(hip, add3(mul3(lat, side * 4.6 * s), mul3(upT, -0.4 * s)));
      segBox(hipJ, knee, 11.0 * bulk * s, 10.4 * bulk * s, C(ST.cloth, k), 0, a, 0.9 * s);
      const shUp = norm3(sub3(knee, foot));
      obb(mix3(knee, foot, 0.55), lat, shUp, fT, 10.0 * bulk * s, 8.2 * s, 9.2 * s, C(ST.main, k * 0.92), 0, a);
      segBox(knee, foot, 8.6 * s, 8.4 * s, C(ST.cloth, k * 0.9), 0, a, 0.5 * s);
      obb(knee, lat, shUp, fT, 7.8 * s, 7.2 * s, 8.0 * s, C(ST.dark, k * 1.55), 0, a);
      const ay = shUp;
      let az = sub3(fwd, mul3(ay, dot3(fwd, ay)));
      az = len3(az) < 0.08 ? fwd : norm3(az);
      const ax = norm3(cross3(ay, az));
      const bc = add3(foot, add3(mul3(ay, -1.5 * s), mul3(az, 2.4 * s)));
      obb(bc, ax, ay, az, 9.8 * s, 6.4 * s, 13.8 * s, C(ST.dark, k * 1.4), 0, a);
      obb(add3(bc, mul3(ay, -2.9 * s)), ax, ay, az, 10.4 * s, 1.4 * s, 14.4 * s, C(ST.trim, k * 0.95), 0.6, a);
      obb(add3(bc, add3(mul3(az, 6.0 * s), mul3(ay, -0.4 * s))), ax, ay, az, 10.0 * s, 4.8 * s, 2.6 * s, C(ST.alt, k), 0, a);
    }

    /* --- neck, helmet, visor, role headgear --- */
    segBox(add3(chest, mul3(upT, 3.0 * s)), add3(head, [0, -4.6 * s, 0]), 5.6 * s, 5.6 * s, C(dark, 1.4), 0, a, 0.5 * s);
    obb(head, lat, up, fwd, 11.4 * bulk * s, 11.8 * s, 11.8 * s, C(ST.alt), 0, a);
    obb(add3(head, add3(mul3(fwd, 4.0 * s), [0, -3.4 * s, 0])), lat, up, fwd, 8.8 * s, 4.8 * s, 4.0 * s, C(ST.cloth, 1.15), 0, a);
    obb(add3(head, add3(mul3(fwd, 5.9 * s), [0, 0.4 * s, 0])), lat, up, fwd, 9.4 * s, 3.6 * s, 1.8 * s, fl ? [1, 1, 1] : ST.visor, 1.1, a);
    obb(add3(head, add3(mul3(fwd, 5.6 * s), [0, 3.2 * s, 0])), lat, up, fwd, 11.6 * bulk * s, 2.4 * s, 2.6 * s, C(ST.main, 1.05), 0, a);
    obb(add3(head, mul3(lat, 6.0 * bulk * s)), lat, up, fwd, 2.0 * s, 5.6 * s, 5.8 * s, C(dark, 1.5), 0, a);
    obb(add3(head, mul3(lat, -6.0 * bulk * s)), lat, up, fwd, 2.0 * s, 5.6 * s, 5.8 * s, C(dark, 1.1), 0, a);
    const hg = ST.headgear;
    if (hg === "hero") {
      /* Cursed-hero fix: no antenna and no twin "cat ear" fins. One low
         center crest, a dark rear helmet band and two flat ear pods instead. */
      obb(add3(head, add3([0, 5.9 * s, 0], mul3(fwd, -1.4 * s))), lat, up, fwd, 3.0 * s, 1.7 * s, 11.0 * s, C(ST.trim), 0.55, a);
      obb(add3(head, add3(mul3(fwd, -4.4 * s), [0, -0.4 * s, 0])), lat, up, fwd, 9.0 * s, 8.6 * s, 2.4 * s, C(ST.cloth, 1.05), 0, a);
      for (const sd of [-1, 1]) {
        obb(add3(head, add3(mul3(lat, sd * 5.9 * s), add3(mul3(fwd, 1.2 * s), [0, 0.2 * s, 0]))), lat, up, fwd, 1.6 * s, 4.2 * s, 4.6 * s, C(ST.dark, 1.6), 0, a);
      }
    } else if (hg === "twin") {
      for (const sd of [-1, 1]) {
        obb(add3(head, add3(mul3(lat, sd * 3.7 * s), add3([0, 6.0 * s, 0], mul3(fwd, -3.4 * s)))), lat, up, fwd, 2.2 * s, 4.6 * s, 13.5 * s, C(ST.trim), 0.6, a);
      }
      segBox(add3(head, add3(mul3(lat, 6.4 * s), add3([0, 2.5 * s, 0], mul3(fwd, -1.5 * s)))), add3(head, add3(mul3(lat, 7.2 * s), add3([0, 11.5 * s, 0], mul3(fwd, -5 * s)))), 1.3 * s, 1.3 * s, C(ST.trim), 0.75, a);
      for (const sd of [-1, 1]) {
        const tip = add3(head, add3(mul3(lat, sd * 9.6 * s), add3([0, 10.6 * s, 0], mul3(fwd, -2.4 * s))));
        segBox(add3(head, add3(mul3(lat, sd * 5.0 * s), [0, 4.6 * s, 0])), tip, 2.0 * s, 2.0 * s, C(ST.alt), 0, a);
        obb(tip, lat, up, fwd, 2.6 * s, 2.6 * s, 2.6 * s, C(ST.trim), 0.9, a);
      }
    } else if (hg === "rusher") {
      obb(add3(head, add3(mul3(fwd, -1.4 * s), [0, 6.2 * s, 0])), lat, up, fwd, 3.2 * s, 4.4 * s, 12.6 * s, C(ST.trim), 0.5, a);
      for (const sd of [-1, 1]) obb(add3(head, add3(mul3(lat, sd * 5.0 * s), add3(mul3(fwd, 2.0 * s), [0, -1.0 * s, 0]))), lat, up, fwd, 2.0 * s, 3.6 * s, 5.2 * s, C(ST.alt, 1.1), 0, a);
    } else if (hg === "suppressor") {
      for (const sd of [-1, 1]) obb(add3(head, add3(mul3(lat, sd * 4.8 * s), add3(mul3(fwd, 3.4 * s), [0, -2.2 * s, 0]))), lat, up, fwd, 2.2 * s, 7.6 * s, 6.4 * s, C(dark, 1.6), 0, a);
      obb(add3(head, add3(mul3(fwd, -0.2 * s), [0, 6.2 * s, 0])), lat, up, fwd, 6.4 * s, 2.0 * s, 12.0 * s, C(ST.main, 1.1), 0, a);
    } else if (hg === "guard") {
      obb(add3(head, add3(mul3(fwd, -0.4 * s), [0, 6.4 * s, 0])), lat, up, fwd, 5.6 * s, 2.8 * s, 13.2 * s, C(ST.alt, 1.1), 0, a);
      for (const sd of [-1, 1]) obb(add3(head, add3(mul3(lat, sd * 5.2 * s), add3(mul3(fwd, 4.6 * s), [0, -1.2 * s, 0]))), lat, up, fwd, 2.2 * s, 9.8 * s, 3.6 * s, C(dark, 1.6), 0, a);
      obb(add3(head, add3(mul3(fwd, 5.2 * s), [0, -5.0 * s, 0])), lat, up, fwd, 11.2 * s, 2.6 * s, 3.0 * s, C(dark, 1.6), 0, a);
    } else if (hg === "sniper") {
      obb(add3(head, add3(mul3(fwd, -2.6 * s), [0, 1.4 * s, 0])), lat, up, fwd, 13.8 * s, 14.4 * s, 10.4 * s, C(ST.main, 0.95), 0, a);
      obb(add3(head, add3(mul3(lat, 2.8 * s), add3(mul3(fwd, 6.3 * s), [0, 0.6 * s, 0]))), lat, up, fwd, 3.8 * s, 3.8 * s, 3.8 * s, C(ST.trim), 1.0, a);
      segBox(add3(head, add3(mul3(fwd, -6.0 * s), [0, 5.0 * s, 0])), add3(head, add3(mul3(fwd, -8.5 * s), [0, 14.5 * s, 0])), 1.3 * s, 1.3 * s, C(ST.trim), 0.75, a);
    } else if (hg === "elite") {
      obb(add3(head, add3(mul3(fwd, -1.0 * s), [0, 7.2 * s, 0])), lat, up, fwd, 4.8 * s, 4.6 * s, 14.0 * s, C(ST.trim), 0.5, a);
      for (const sd of [-1, 1]) obb(add3(head, add3(mul3(lat, sd * 6.8 * s), [0, 3.4 * s, 0])), lat, up, fwd, 3.8 * s, 5.6 * s, 6.2 * s, C(ST.alt, 1.1), 0, a);
    }

    /* --- flowing scarf (hero, twin, rusher) --- */
    if (ST.scarf) {
      const spd = clamp(opts.speed || 0, 0, 1);
      for (let i = 0; i < 3; i += 1) {
        const k = i + 1;
        const sway = Math.sin(t * 6.2 - i * 0.9) * (1.2 + i * 0.9) * s;
        const wob = Math.cos(t * 5.1 - i * 0.7) * 0.9 * s;
        const c = add3(add3(chest, mul3(upT, (4.4 - k * 1.1) * s)), add3(mul3(fT, (-3.2 - k * 6.2 - spd * 2.2) * s), add3(mul3(lat, sway), [0, wob, 0])));
        obb(c, lat, upT, fT, 5.6 * s, 2.0 * s, 9.6 * s, C(ST.trim, 0.86 - i * 0.14), 0.30, a * 0.95);
      }
    }

    /* --- weapon + energy shield --- */
    if (opts.weapon !== false) drawWeapon3(rig, ST, opts, a);
    if (opts.shield > 0) {
      const shPos = add3(hip, mul3(upT, 19 * s));
      for (let i = -2; i <= 2; i += 1) {
        const c = add3(shPos, add3(mul3(lat, i * 12.5 * s), mul3(fwd, (25 - Math.abs(i) * 5.5) * s)));
        obb(c, lat, upT, fwd, 11.5 * s, 34 * s, 1.4 * s, fl ? [1, 1, 1] : [1.0, 0.56, 0.22], 1.0, 0.24 + (opts.shieldFlash > 0 ? 0.42 : 0));
      }
    }
  }

  function drawWeapon3(rig, ST, opts, a) {
    /* opts.weapon (a gun id) overrides the role's default gun shape */    const wn = typeof opts.weapon === "string" ? opts.weapon : ST.weapon;
    if (!wn) return;
    const s = rig.scale || 1;
    const fl = opts.hitFlash > 0;
    let gd = rig.gunDir || rig.fwd || [1, 0, 0];
    if (len3(gd) < 0.01) gd = [1, 0, 0];
    gd = norm3(gd);
    let side = cross3(gd, [0, 1, 0]);
    if (len3(side) < 0.02) side = [0, 0, 1];
    side = norm3(side);
    const up2 = norm3(cross3(side, gd));
    const gh = rig.gunHand || rig.handR || rig.chest;
    const GC = (col, k) => { const kk = k === undefined ? 1 : k; return fl ? [1, 1, 1] : [col[0] * kk, col[1] * kk, col[2] * kk]; };
    const P = (f, u, sd) => add3(gh, add3(mul3(gd, f * s), add3(mul3(up2, u * s), mul3(side, sd * s))));
    const L = ({ ar: 12, rifle: 12, smg: 9, sniper: 25, dmr: 22, pistol: 6, shotgun: 12, burst: 12, flak: 11, seeker: 10, launcher: 15, rail: 24, flamer: 11, cryo: 13, toxin: 10, arc: 14, rivet: 13 })[wn] || 12;
    obb(P(2, 1.8, 0), side, up2, gd, 4.8 * s, 5.8 * s, 17 * s, GC(MID, 1.15), 0, a);
    obb(P(2 + 13 + (L - 8) * 0.5, 2.6, 0), side, up2, gd, 2.6 * s, 2.8 * s, L * s, GC(GUNMETAL, 0.95), 0, a);
    obb(P(2 + 13 + L + 0.8, 2.6, 0), side, up2, gd, 3.4 * s, 3.4 * s, 2.6 * s, GC(ST.trim, 0.9), 0.85, a);
    obb(P(-8.5, 1.4, 0), side, up2, gd, 3.8 * s, 5.0 * s, 8.5 * s, GC(MID, 0.95), 0, a);
    obb(P(1.5, -4.2, 0), side, up2, gd, 3.2 * s, 7.0 * s, 4.8 * s, GC(GUNMETAL, 0.8), 0, a);
    if (wn === "sniper") {
      obb(P(4, 6.4, 0), side, up2, gd, 3.2 * s, 3.2 * s, 11 * s, GC(MID, 1.3), 0, a);
      obb(P(9.6, 6.4, 0), side, up2, gd, 2.4 * s, 2.4 * s, 1.2 * s, GC(ST.trim), 1.05, a);
    } else if (wn === "ar" || wn === "smg" || wn === "shotgun") {
      const sl = wn === "smg" ? 5 : 7.5;
      obb(P(3.5, 5.6, 0), side, up2, gd, 2.6 * s, 2.6 * s, sl * s, GC(MID, 1.3), 0, a);
      obb(P(3.5 + sl * 0.5 - 0.4, 5.6, 0), side, up2, gd, 1.8 * s, 1.8 * s, 0.9 * s, GC(ST.trim), 0.9, a);
    }
    if (opts.muzzle > 0) {
      const m = Math.min(1, opts.muzzle);
      obb(P(2 + 13 + L + 3 + m * 2, 2.6, 0), side, up2, gd, 4.2 * s + m * 2.4, 4.2 * s + m * 2.4, 6 * s + m * 10 * s, [1.0, 0.86, 0.45], 2.0, Math.min(1, 0.7 + m * 0.3) * a);
    }
  }

  /* Gun origin for a weapon drawn at a hand point: drawWeapon3's handle box
     sits 1.5*s forward and 4.2*s below its origin, so shift the origin to
     put the grip inside the glove. gd is the (unnormalised) aim direction. */
  function gunFromHand(hand, gd, s) {
    const gl = Math.hypot(gd[0], gd[1]) || 1;
    const gx = gd[0] / gl, gy = gd[1] / gl, sz = gx < 0 ? -1 : 1;
    const ux = -sz * gy, uy = sz * gx;
    return [hand[0] - gx * 1.5 * s + ux * 4.2 * s, hand[1] - gy * 1.5 * s + uy * 4.2 * s, hand[2]];
  }

  /* Hovering quadcopter drone (runner + menu): hull, four rotor arms,
     spinning blades, glowing eye plates and a pulsing thruster. */
  function drawDrone3D(x, y, z, opts) {
    opts = opts || {};
    const s = opts.scale || 1;
    const a = opts.alpha === undefined ? 1 : opts.alpha;
    const fl = opts.hitFlash > 0;
    const t = opts.time || 0;
    const tilt = opts.tilt || 0;
    const cr = Math.cos(tilt), sr = Math.sin(tilt);
    const ax = [cr, sr, 0], ay = [-sr, cr, 0], az = [0, 0, 1];
    const C = (col, k) => { const kk = k === undefined ? 1 : k; return fl ? [1, 1, 1] : [col[0] * kk, col[1] * kk, col[2] * kk]; };
    const body = [0.10, 0.13, 0.17], shell = [0.58, 0.12, 0.22], trim = [1.0, 0.32, 0.46], dark = [0.05, 0.04, 0.06];
    const c0 = [x, y, z];
    obb(c0, ax, ay, az, 22 * s, 4.6 * s, 15 * s, C(body, 1.25), 0, a);
    obb(add3(c0, mul3(ay, 3.0 * s)), ax, ay, az, 13 * s, 3.0 * s, 10 * s, C(shell), 0.15, a);
    obb(add3(c0, mul3(ay, -2.9 * s)), ax, ay, az, 9 * s, 2.0 * s, 7 * s, C(GUNMETAL, 0.8), 0, a);
    for (const sd of [1, -1]) {
      obb(add3(c0, mul3(ax, sd * 11.4 * s)), ax, ay, az, 1.6 * s, 3.4 * s, 5.0 * s, C(trim), 1.1, a);
    }
    for (const sx of [1, -1]) for (const sz of [1, -1]) {
      const hub = add3(c0, add3(mul3(ax, sx * 14.5 * s), add3(mul3(ay, 2.8 * s), mul3(az, sz * 11 * s))));
      const root = add3(c0, add3(mul3(ax, sx * 7 * s), add3(mul3(ay, 1.2 * s), mul3(az, sz * 5.5 * s))));
      segBox(root, hub, 2.4 * s, 2.4 * s, C(body, 1.05), 0, a, 0.5);
      obb(hub, ax, ay, az, 3.0 * s, 2.0 * s, 3.0 * s, C(dark, 1.5), 0, a);
      const rot = t * 34 + sx * 1.3 + sz * 2.1;
      const rx = [Math.cos(rot), 0, -Math.sin(rot)], rz = [Math.sin(rot), 0, Math.cos(rot)];
      obb(add3(hub, mul3(ay, 1.3 * s)), rx, ay, rz, 15.5 * s, 0.7 * s, 2.6 * s, C(GUNMETAL, 0.55), 0.2, 0.55 * a);
      obb(add3(hub, mul3(ay, 1.5 * s)), rz, ay, rx, 15.5 * s, 0.6 * s, 2.4 * s, C(dark, 1.2), 0.15, 0.45 * a);
    }
    const th = 0.6 + 0.4 * Math.sin(t * 9);
    obb(add3(c0, mul3(ay, -4.4 * s)), ax, ay, az, 6.5 * s, 2.2 * s * th, 5.0 * s, C(trim, 0.95), 1.2, 0.9 * a);
  }

  /* ---- ragdoll: 11 physical joints solved with Verlet + bone sticks ---- */
  const RL_PAIRS = [
    ["hip", "chest", 12, 26], ["chest", "head", 8, 18],
    ["chest", "elbowR", 6, 15], ["elbowR", "handR", 6, 14],
    ["chest", "elbowL", 6, 15], ["elbowL", "handL", 6, 14],
    ["hip", "kneeR", 10, 20], ["kneeR", "footR", 8, 18],
    ["hip", "kneeL", 10, 20], ["kneeL", "footL", 8, 18]
  ];
  const RL_WEAK = [["hip", "head", 0.22], ["elbowL", "elbowR", 0.10], ["kneeL", "kneeR", 0.16], ["handL", "handR", 0.07], ["footL", "footR", 0.10]];

  function makeRagdoll(rig, role, impulse) {
    const s = rig.scale || 1;
    const pts = {};
    const add = (name, p, r) => { pts[name] = { x: p[0], y: p[1], z: p[2], px: p[0], py: p[1], pz: p[2], r: r * s }; };
    add("hip", rig.hip, 5.5); add("chest", rig.chest, 6.0); add("head", rig.head, 8.0);
    add("elbowR", rig.elbowR, 3.4); add("elbowL", rig.elbowL, 3.4);
    add("handR", rig.handR, 3.2); add("handL", rig.handL, 3.2);
    add("kneeR", rig.kneeR, 3.8); add("kneeL", rig.kneeL, 3.8);
    add("footR", rig.footR, 4.0); add("footL", rig.footL, 4.0);
    const sticks = [];
    const pdist = (a, b) => Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    for (const [a, b, mn, mx] of RL_PAIRS) {
      const d = pdist(pts[b], pts[a]);
      sticks.push({ a: pts[a], b: pts[b], len: clamp(d, mn * s, mx * s), stiff: 1 });
    }
    for (const [a, b, st] of RL_WEAK) {
      sticks.push({ a: pts[a], b: pts[b], len: pdist(pts[b], pts[a]), stiff: st });
    }
    /* kick the joints nearest the hit point hardest (impulse in units/sec) */
    const ix = impulse.x || 0, iy = impulse.y || 0;
    for (const key of Object.keys(pts)) {
      const p = pts[key];
      let k = 1;
      if (impulse.at) {
        const dx = p.x - impulse.at.x, dy = p.y - (impulse.at.y || 0);
        k = clamp(1 - Math.hypot(dx, dy) / 80, 0.3, 1) * 1.25;
      }
      p.px = p.x - (ix * k * 0.0167 + (Math.random() - 0.5) * 0.5);
      p.py = p.y - (iy * k * 0.0167 + (Math.random() - 0.5) * 0.5);
      p.pz = p.z - (Math.random() - 0.5) * 0.7;
    }
    let fwd = rig.fwd || [1, 0, 0];
    fwd = norm3(fwd);
    return { pts, sticks, role, fwd, gunDir: rig.gunDir || fwd, scale: s, age: 0, alpha: 0.94, hitFlash: 0 };
  }

  function stepRagdoll(r, dt, floorFn, zClamp) {
    const step = Math.min(dt, 1 / 30);
    if (step <= 0) return;
    r.age += step;
    const pts = r.pts;
    for (const key in pts) {
      const p = pts[key];
      const vx = (p.x - p.px) * 0.994;
      const vy = (p.y - p.py) * 0.994 - 2500 * step * step;
      const vz = (p.z - p.pz) * 0.986;
      p.px = p.x; p.py = p.y; p.pz = p.z;
      p.x += vx; p.y += vy; p.z += vz;
    }
    for (let it = 0; it < 4; it += 1) {
      for (const st of r.sticks) {
        const a = st.a, b = st.b;
        const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
        const d = Math.hypot(dx, dy, dz);
        if (d < 1e-4) continue;
        const diff = ((d - st.len) / d) * 0.5 * st.stiff;
        a.x += dx * diff; a.y += dy * diff; a.z += dz * diff;
        b.x -= dx * diff; b.y -= dy * diff; b.z -= dz * diff;
      }
    }
    for (const key in pts) {
      const p = pts[key];
      const gy = floorFn(p.x, p.z);
      if (p.y - p.r < gy) {
        p.y = gy + p.r;
        const vx = p.x - p.px, vz = p.z - p.pz;
        p.px = p.x - vx * 0.5;
        p.pz = p.z - vz * 0.55;
        if (p.y - p.py < 0) p.py = p.y;
      }
      if (zClamp !== null && zClamp !== undefined) {
        if (p.z > zClamp) { p.z = zClamp; p.pz = p.z + (p.pz - p.z) * 0.3; }
        else if (p.z < -zClamp) { p.z = -zClamp; p.pz = p.z + (p.pz - p.z) * 0.3; }
      }
    }
  }

  function updateRagdolls(dt) {
    for (const r of ragdolls) {
      stepRagdoll(r, dt, (x) => { const g = groundAt(x); return g ? g.y : -600; }, 46);
    }
    ragdolls = ragdolls.filter((r) => r.age < 12 && r.pts.hip.y > -420);
  }

  function drawRagdoll(r, alpha, time) {
    const p = r.pts;
    let gd = sub3(p.handR, p.elbowR);
    gd = len3(gd) > 0.1 ? norm3(gd) : r.fwd;
    const rig = {
      hip: [p.hip.x, p.hip.y, p.hip.z], chest: [p.chest.x, p.chest.y, p.chest.z], head: [p.head.x, p.head.y, p.head.z],
      elbowR: [p.elbowR.x, p.elbowR.y, p.elbowR.z], elbowL: [p.elbowL.x, p.elbowL.y, p.elbowL.z],
      handR: [p.handR.x, p.handR.y, p.handR.z], handL: [p.handL.x, p.handL.y, p.handL.z],
      kneeR: [p.kneeR.x, p.kneeR.y, p.kneeR.z], kneeL: [p.kneeL.x, p.kneeL.y, p.kneeL.z],
      footR: [p.footR.x, p.footR.y, p.footR.z], footL: [p.footL.x, p.footL.y, p.footL.z],
      fwd: r.fwd, gunHand: [p.handR.x, p.handR.y, p.handR.z], gunDir: gd, scale: r.scale
    };
    drawCharacter(rig, r.role, { alpha: alpha === undefined ? r.alpha : alpha, hitFlash: r.hitFlash, time: time || 0, speed: 0 });
  }

  /* ================================================================== *
   * Runner gameplay
   * ================================================================== */
  /* ------------------------------------------------------------------ *
   * 3D power-up belt + enemy drops
   * The belt lives on NS.profile (shared with the 2D build): max 2 held
   * power-ups, keys 1/2 select the active one, HOLD V drops it. Every enemy
   * drops its own gun (GUNS id) and its own power-up (shop item id).
   * ------------------------------------------------------------------ */
  const DROP_LIFE = 26;
  const DROP_CAP = 4; /* per kind: max 4 gun drops and 4 power drops on the roofs */
  function beltFx() {
    const belt = NS.profile && NS.profile.belt;
    if (!belt || !belt.fx) return {};
    try { return belt.fx() || {}; } catch (error) { return {}; }
  }
  function gunDef() { return GUNS[player.gun] || GUNS.rifle; }
  function gunMagCap(g) { const fx = beltFx(); return Math.max(1, Math.round((g || gunDef()).mag * (fx.magMult || 1))); }
  function gunResCap(g) { const fx = beltFx(); return Math.max(0, Math.round((g || gunDef()).reserve * (fx.reserveMult || 1))); }
  function hexRgb3(hex) {
    const m = /^#?([0-9a-f]{6})$/i.exec(hex || "");
    if (!m) return [1.0, 0.82, 0.4];
    const n = parseInt(m[1], 16);
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  }
  function applyBeltMaxHp() {
    const fx = beltFx();
    const want = Math.max(1, Math.round(100 * (fx.maxHpMult || 1)));
    if (want !== player.maxHp) {
      if (want > player.maxHp) player.hp = Math.min(want, player.hp + (want - player.maxHp));
      player.maxHp = want;
      player.hp = Math.min(player.hp, player.maxHp);
    }
  }
  function capDrops3(kind) {
    let count = 0;
    for (const pk of world3.pickups) if (!pk.taken && pk.kind === kind) count += 1;
    while (count > DROP_CAP) {
      const i = world3.pickups.findIndex((pk) => !pk.taken && pk.kind === kind);
      if (i < 0) break;
      world3.pickups.splice(i, 1); /* oldest drop of this kind goes first */
      count -= 1;
    }
  }
  function spawnDrop3(x, y, kind, id) {
    /* one flavour of drop per spot: skip if the same pickup is already near */
    for (const pk of world3.pickups) {
      if (!pk.taken && pk.kind === kind && pk.id === id && Math.abs(pk.x - x) < 150) return;
    }
    const seg = groundAt(x);
    world3.pickups.push({ x, y: (seg ? seg.y : y) + 30, taken: false, kind, id, age: 0, life: DROP_LIFE, bob: Math.random() * 6 });
    capDrops3(kind);
  }
  function dropFromEnemy(e) {
    const def = e.def || ENEMY_DEFS[e.role] || {};
    if (def.gun) spawnDrop3(e.x, e.y, "gun", def.gun);
    if (def.power) spawnDrop3(e.x + 18, e.y, "power", def.power);
  }
  function powerHint3(sig, msg) {
    if (state.powerHintSig === sig && state.time - (state.powerHintAt || -99) < 2.4) return;
    state.powerHintSig = sig;
    state.powerHintAt = state.time;
    NS.diagnostics.announce(msg);
    NS.audio.sfx("dry", { minInterval: 200, key: "beltfull3d" });
  }
  function tryPickPower3(pk) {
    const belt = NS.profile && NS.profile.belt;
    if (!belt) return false;
    const res = belt.add(pk.id);
    if (res.ok) {
      NS.audio.sfx("pickup");
      NS.audio.sfx("overdrive", { minInterval: 400, key: "powergrab3d" });
      NS.diagnostics.announce(`POWER-UP ${res.slot + 1}: ${res.name} - 1/2 SWITCH, HOLD V TO DROP`);
      state.score += Math.round(12 * (beltFx().scoreMult || 1));
      if (res.item && res.item.fx && res.item.fx.armorStart) player.armor = Math.min(3, (player.armor || 0) + res.item.fx.armorStart);
      applyBeltMaxHp();
      return true;
    }
    if (res.reason === "full") powerHint3("full", "POWER-UPS FULL 2/2 - PRESS 1 OR 2, HOLD V TO DROP SELECTED");
    else if (res.reason === "already") powerHint3("already:" + pk.id, "POWER-UP ALREADY HELD - HOLD V TO DROP IT");
    return false;
  }
  function equipGun3(id, quiet) {
    const g = GUNS[id];
    if (!g) return false;
    player.gun = id;
    player.weapon = id;
    player.reloading = 0;
    player.reloadNeed = 0;
    player.mag = gunMagCap(g);
    player.reserve = gunResCap(g);
    if (!quiet) {
      NS.audio.sfx("pickup");
      NS.audio.sfx("overdrive", { minInterval: 400, key: "gungrab3d" });
      NS.diagnostics.announce(`ENEMY GUN: ${g.name} - EQUIPPED`);
      state.score += Math.round(10 * (beltFx().scoreMult || 1));
    }
    return true;
  }
  function selectBeltSlot3(i) {
    const belt = NS.profile && NS.profile.belt;
    if (!belt) return;
    const ids = belt.ids();
    if (!ids[i]) {
      NS.diagnostics.announce(`POWER-UP SLOT ${i + 1}: EMPTY`);
      NS.audio.sfx("dry", { minInterval: 120 });
      return;
    }
    belt.select(i);
    const it = belt.item(ids[i]);
    NS.audio.sfx("uiClick", { minInterval: 60 });
    NS.diagnostics.announce(`POWER-UP ${i + 1} ACTIVE: ${it ? it.name : ids[i]}`);
    applyBeltMaxHp();
  }
  function dropSelectedPower3() {
    const belt = NS.profile && NS.profile.belt;
    if (!belt) return;
    const id = belt.dropSelected();
    if (!id) {
      NS.diagnostics.announce("NO POWER-UP TO DROP");
      NS.audio.sfx("dry", { minInterval: 160 });
      return;
    }
    const it = belt.item(id);
    /* drop it 56 px in front: outside the 30 px walk-over radius so it stays
       on the roof instead of being grabbed again on the next frame */
    const dx = player.x + (player.facing || 1) * 56;
    const seg = groundAt(dx) || groundAt(player.x);
    world3.pickups.push({ x: dx, y: (seg ? seg.y : player.y) + 30, taken: false, kind: "power", id, age: 0, life: DROP_LIFE, bob: Math.random() * 6 });
    capDrops3("power");
    NS.audio.sfx("uiBack", { minInterval: 80 });
    NS.diagnostics.announce(`DROPPED POWER-UP: ${it ? it.name : id}`);
    applyBeltMaxHp();
  }

  function startRunner() {
    if (state.mode === "runner" && state.running) window.__glitchless?.levelAbandon("runner_3d");
    if (state.mode === "parkour" && NS.fps3d && NS.fps3d.running) {
      window.__glitchless?.levelAbandon("parkour_3d");
      NS.fps3d.state.running = false;
    }
    state.mode = "runner";
    const darkOverlay = document.getElementById("darkOverlay");
    if (darkOverlay) darkOverlay.classList.add("hidden");
    /* SKYWAY PARKOUR reuses the HUD panel and hides the hotbar: restore the runner HUD */
    const pkClear = document.getElementById("parkourClear");
    if (pkClear) pkClear.classList.add("hidden");
    const hudLbl = document.querySelector(".hud-vitals .hud-label");
    if (hudLbl) hudLbl.textContent = "HP";
    const hotbar = document.getElementById("hotbar");
    if (hotbar) hotbar.style.display = "";
    /* parkour hides the power-up belt: show it again for the runner */
    const pkbHud = document.getElementById("powerBelt");
    if (pkbHud) pkbHud.style.display = "";
    const pkHint = document.getElementById("fpsHint");
    if (pkHint) { pkHint.classList.add("hidden"); pkHint.textContent = ""; }
    state.running = true;
    state.paused = false;
    state.score = 0;
    state.displayScore = 0;
    state.kills = 0;
    state.loop = 1;
    state.time = 0;
    state.twin = null;
    state.spawnCd = 1.2;
    enemies = [];
    bullets = [];
    ragdolls = [];
    /* the power-up belt is per-run: a new runner run starts with 2 empty slots */
    if (NS.profile && NS.profile.belt) NS.profile.belt.reset();
    state.powerHintSig = "";
    state.powerHintAt = -99;
    Object.assign(player, {
      x: 0, y: 0, vy: 0, vx: 0, onGround: true, jumpsLeft: 2,
      hp: 100, maxHp: 100, invuln: 1, hitFlash: 0, armor: 0,
      secondWindUsed: false, leechAcc: 0, lastHurtT: -99,
      powerDropT: 0, powerDropLatch: false,
      weapon: "rifle", gun: "rifle", mag: 30, reserve: 120, reloading: 0, reloadNeed: 0, fireCd: 0,
      gait: 0, phase: 0, runAmt: 0, idleT: 0, aimPitch: 0, muzzleT: 0, recoil: 0,
      landT: 0, wasGround: true, facing: 1, aimX: 260, aimY: 34,
      meleeCd: 0, meleeAnim: 0, meleeDur: 0.28, meleeKind: "punch",
      takedownT: 0, meleePrompt: "", takedowns: 0, faceLock: 0
    });
    camFollow.x = 0; camFollow.y = 16; camFollow.snap = true;
    /* Session seed + fresh entropy: a new page load or a new run always builds
       a different skyway. */
    const sessSeed = (NS.engine.session && NS.engine.session.seed) || 0;
    beginCity(((sessSeed ^ Math.floor(Date.now() * 2654435761) ^ Math.floor(Math.random() * 1e9)) >>> 0) || 1);
    NS.audio.music("runner3d");
    document.getElementById("modeLine").textContent = "SKYWAY RUNNER";
    showStage(true);
    window.__glitchless?.levelStart("runner_3d");
  }

  function hurt(dmg, dir) {
    if (player.invuln > 0 || !state.running) return;
    const fx = beltFx();
    const d = dmg * (fx.dmgTakenMult || 1);
    player.lastHurtT = state.time;
    /* BULWARK PLATE armor shard: absorbs one full hit */
    if (player.armor > 0) {
      player.armor -= 1;
      player.invuln = 0.7;
      if (NS.audio) NS.audio.sfx("hit", { minInterval: 90, key: "p3d" });
      NS.diagnostics.announce(player.armor > 0 ? `ARMOR SHARD ABSORBED - ${player.armor} LEFT` : "ARMOR BROKEN");
      return;
    }
    player.hp -= d;
    player.hitFlash = 0.2;
    player.invuln = 0.5;
    if (NS.audio) NS.audio.sfx("hit", { minInterval: 90, key: "p3d" });
    if (player.hp <= 0) {
      /* SECOND WIND: once per run, a fatal hit rewinds you to 40% HP */
      if (fx.secondWind && !player.secondWindUsed) {
        player.secondWindUsed = true;
        player.hp = Math.max(1, Math.round(player.maxHp * fx.secondWind));
        player.invuln = 1.4;
        if (NS.audio) NS.audio.sfx("overdrive", { minInterval: 100 });
        NS.diagnostics.announce("SECOND WIND - BACK UP");
        return;
      }
      runnerDeath();
    }
  }

  function runnerDeath() {
    state.running = false;
    const gl3d = window.__glitchless;
    const duration_s = Math.round(state.time * 10) / 10;
    gl3d?.levelFail("runner_3d", { cause: "enemy", duration_s, score: state.score, kills: state.kills, loop: state.loop });
    gl3d?.track("run_end", { mode: "runner_3d", won: false, cause: "enemy", duration_s, score: state.score, loop: state.loop, kills: state.kills });
    NS.audio.sfx("death");
    NS.audio.music("menu3d");
    const rec = NS.engine.storageGet("records3d", {}) || {};
    const best = Math.max(rec.runner3d || 0, state.score);
    rec.runner3d = best;
    NS.engine.storageSet("records3d", rec);
    const stats = document.getElementById("deathStats");
    if (stats) {
      stats.innerHTML = `
        <div>SCORE <span>${state.score.toLocaleString()}</span>${state.score >= best ? ' <span class="newbest">3D BEST</span>' : ""}</div>
        <div>KILLS <span>${state.kills}</span></div>
        <div>LOOP <span>${state.loop}</span></div>`;
    }
    showStage(false);
    document.getElementById("deathScreen").classList.remove("hidden");
  }

  function updateRunner(dt) {
    state.time += dt;
    player.invuln = Math.max(0, player.invuln - dt);
    player.hitFlash = Math.max(0, player.hitFlash - dt * 5);
    if (player.reloading > 0) {
      player.reloading -= dt;
      if (player.reloading <= 0) {
        player.mag = Math.min(gunMagCap(), player.mag + (player.reloadNeed || 0));
        player.reloadNeed = 0;
      }
    }
    /* NANO REGEN: heal after 4 s without damage */
    {
      const rfx = beltFx();
      if (rfx.healPerSec && player.hp > 0 && player.hp < player.maxHp && state.time - (player.lastHurtT === undefined ? -99 : player.lastHurtT) > 4) {
        player.hp = Math.min(player.maxHp, player.hp + rfx.healPerSec * dt);
      }
    }
    player.muzzleT = Math.max(0, (player.muzzleT || 0) - dt * 9);
    player.recoil = Math.max(0, (player.recoil || 0) - dt * 9);
    player.idleT = (player.idleT || 0) + dt;
    player.landT = Math.max(0, (player.landT || 0) - dt);
    player.meleeCd = Math.max(0, (player.meleeCd || 0) - dt);
    player.meleeAnim = Math.max(0, (player.meleeAnim || 0) - dt);
    player.faceLock = Math.max(0, (player.faceLock || 0) - dt);
    const inTakedown = (player.takedownT || 0) > 0;
    if (inTakedown) player.takedownT = Math.max(0, player.takedownT - dt);

    /* movement */
    const E = NS.engine;
    const fx3 = beltFx();
    let move = inTakedown ? 0 : E.axisX();
    if (Math.abs(move) > 0.05) {
      player.vx = move * RUN_SPEED * (fx3.speedMult || 1);
    } else {
      player.vx *= Math.exp(-9 * dt);
      if (Math.abs(player.vx) < 4) player.vx = 0;
    }
    if (!inTakedown && (E.consumeJustPressed("jump") || E.gamepadJustDown(0))) {
      if (player.onGround || player.jumpsLeft > 0) {
        player.vy = JUMP_V * (fx3.jumpMult || 1);
        if (!player.onGround) player.jumpsLeft -= 1;
        else player.jumpsLeft = 1 + (fx3.extraJumps || 0);
        player.onGround = false;
        NS.audio.sfx("jump");
      }
    }
    player.vy -= GRAVITY * dt;
    player.y += player.vy * dt;
    player.x += player.vx * dt;

    /* ground */
    const seg = groundAt(player.x);
    const gy = seg ? seg.y : -600;
    player.onGround = false;
    if (seg && player.y <= gy) {
      if (player.vy < -700) NS.audio.sfx("land", { minInterval: 150 });
      if (!player.wasGround && player.vy < -420) player.landT = 0.16;
      player.y = gy;
      player.vy = 0;
      player.onGround = true;
      player.jumpsLeft = 2 + (beltFx().extraJumps || 0);
    }
    player.wasGround = player.onGround;
    player.runAmt = lerp(player.runAmt || 0, player.onGround ? clamp(Math.abs(player.vx) / RUN_SPEED, 0, 1) : 0, 1 - Math.exp(-14 * dt));
    if (player.y < -400) {
      hurt(24, 0);
      const back = world3.segments[world3.segments.length - 2] || world3.segments[0];
      player.x = back ? back.x0 + 40 : 0;
      player.y = (back ? back.y : 0) + 60;
      player.vy = 0;
    }
    ensureCity(player.x);

    /* aim: mouse ray to the z=0 plane */
    const canvas = document.getElementById("glCanvas");
    if (canvas) {
      const rect = canvas.getBoundingClientRect();
      const hit = NS.glmath.rayToPlane(state.camera,
        (E.input.mouse.x - rect.left) / rect.width * canvas.clientWidth,
        (E.input.mouse.y - rect.top) / rect.height * canvas.clientHeight,
        canvas.clientWidth, canvas.clientHeight,
        [player.x, player.y + 40, 0], [0, 0, 1]);
      if (hit) { player.aimX = hit[0]; player.aimY = hit[1]; }
      if (!(player.faceLock > 0) && Math.abs(player.aimX - player.x) > 20) player.facing = player.aimX > player.x ? 1 : -1;
    }
    player.aimPitch = clamp(Math.atan2(player.aimY - (player.y + 44), Math.max(24, Math.abs(player.aimX - player.x))), -0.7, 0.7);
    if (player.onGround) player.gait += player.vx * dt * 0.066 * (player.facing || 1);
    player.phase = player.gait;

    /* Melee: F / C / right-click punch. E performs a takedown on a
       staggered or weakened enemy in reach. */
    if (!inTakedown) {
      const tdPressed = E.consumeJustPressed("assist");
      const punchPressed = E.consumeJustPressed("shotgun") || E.consumeJustPressed("push") || E.input.mouse.justRightDown;
      if (tdPressed && player.meleeCd <= 0) runnerTakedown();
      else if (punchPressed && player.meleeCd <= 0) runnerPunch();
    }

    /* fire */
    player.fireCd -= dt;
    const fireHeld = E.isDown("fire") || E.gamepadDown(7) || E.touchButtons.fire;
    if (!inTakedown && (fireHeld || E.consumeJustPressed("fire")) && player.fireCd <= 0 && player.reloading <= 0) {
      const gdef = gunDef();
      if (player.mag > 0) {
        player.mag -= 1;
        player.fireCd = Math.max(0.04, gdef.cd);
        const dx = player.aimX - player.x, dy = player.aimY - (player.y + 44);
        const len = Math.hypot(dx, dy) || 1;
        const ux = dx / len, uy = dy / len;
        const fxNow = beltFx();
        const dmg = gdef.dmg * (fxNow.dmgMult || 1);
        const pellets = gdef.pellets || 1;
        for (let pi = 0; pi < pellets; pi += 1) {
          const sp = pellets > 1 ? (Math.random() - 0.5) * 2 * (gdef.spread || 0.1) : 0;
          const cs = Math.cos(sp), sn = Math.sin(sp);
          bullets.push({
            x: player.x + ux * 30 + player.facing * 2, y: player.y + 44 + uy * 30,
            vx: (ux * cs - uy * sn) * gdef.speed, vy: (ux * sn + uy * cs) * gdef.speed,
            dmg, friendly: true, life: 1.4, tone: gdef.tone, bossMult: fxNow.twinMult || 1
          });
        }
        player.muzzleT = 1;
        player.recoil = 1;
        NS.audio.sfx(gdef.sfx, { minInterval: 40 });
      } else {
        NS.audio.sfx("dry", { minInterval: 300 });
        tryReload();
      }
    }
    if (E.consumeJustPressed("reload") || E.gamepadJustDown(3)) tryReload();

    /* power-up belt keys: 1 / 2 switch the active power-up, HOLD V drops it */
    if (NS.profile && NS.profile.belt) {
      if (E.consumeJustPressed("power1")) selectBeltSlot3(0);
      if (E.consumeJustPressed("power2")) selectBeltSlot3(1);
      if (E.isDown("dropPower")) {
        player.powerDropT = (player.powerDropT || 0) + dt;
        if (!player.powerDropLatch && player.powerDropT >= 0.55) {
          player.powerDropLatch = true;
          dropSelectedPower3();
        }
      } else {
        player.powerDropT = 0;
        player.powerDropLatch = false;
      }
    }

    /* pickups: hearts, enemy guns (equip) and enemy power-ups (2-slot belt).
       Gun / power drops expire after DROP_LIFE seconds. */
    for (const pk of world3.pickups) {
      if (pk.taken) continue;
      if (pk.life) {
        pk.age = (pk.age || 0) + dt;
        if (pk.age >= pk.life) { pk.taken = true; continue; }
      }
      if (Math.abs(pk.x - player.x) < 30 && Math.abs(pk.y - (player.y + 30)) < 36) {
        if (pk.kind === "heart") {
          pk.taken = true;
          player.hp = clamp(player.hp + 30, 0, player.maxHp);
          NS.audio.sfx("heart");
        } else if (pk.kind === "gun") {
          if (equipGun3(pk.id)) {
            pk.taken = true;
            NS.audio.sfx("pickup");
            NS.audio.sfx("overdrive", { minInterval: 400, key: "gungrab3d" });
            NS.diagnostics.announce(`ENEMY GUN: ${GUNS[pk.id].name} - EQUIPPED`);
            state.score += Math.round(10 * (beltFx().scoreMult || 1));
            applyBeltMaxHp();
          }
        } else if (pk.kind === "power") {
          if (tryPickPower3(pk)) pk.taken = true;
        }
      }
    }
    /* checkpoints */
    for (const cp of world3.checkpoints) {
      if (!cp.hit && player.x > cp.x) {
        cp.hit = true;
        player.hp = clamp(player.hp + 18, 0, player.maxHp);
        state.score += 25;
        NS.audio.sfx("checkpoint", { minInterval: 200 });
        NS.diagnostics.announce("CHECKPOINT +HP");
      }
    }

    /* enemies + twin */
    updateEnemies(dt);

    /* bullets */
    for (const b of bullets) {
      b.life -= dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      if (b.friendly) {
        for (const e of enemies) {
          if (e.dead) continue;
          const sc = e.role === "drone" ? 1 : (e.boss ? 1.14 : 1) * (STYLES[e.role] ? STYLES[e.role].bulk : 1);
          const hitY = e.role === "drone" ? e.y : e.y + 34;
          const r = e.role === "drone" ? 20 : (e.boss ? 24 : 15) * sc;
          const ry = e.role === "drone" ? 14 : 30 * sc;
          if (Math.abs(b.x - e.x) < r && Math.abs(b.y - hitY) < ry) {
            b.life = 0;
            e.hitFlash = 0.15;
            if (e.shield > 0) { e.shield -= 1; e.shieldFlash = 0.3; NS.audio.sfx("hit", { minInterval: 60 }); continue; }
            e.hp -= b.dmg * (e.boss ? (b.bossMult || 1) : 1);
            if (e.hp <= 0) {
              e.dead = true;
              creditKill3(e, e.boss ? 500 : 14);
              const rigE = e.rig || computeRig(e.x, e.y, 0, e.facing > 0 ? 0 : Math.PI, e.boss ? 1.14 : 1, { aimPitch: e.aimPitch, t: state.time });
              ragdolls.push(makeRagdoll(rigE, e.role, { x: Math.sign(b.vx) * 380, y: 220, at: { x: e.x, y: e.y + 34 } }));
              NS.audio.sfx(e.boss ? "loopClear" : "kill", { minInterval: 50 });
              if (e.boss) {
                state.twin = null;
                state.loop += 1;
                NS.audio.music("runner3d");
                NS.diagnostics.announce(`TWIN DOWN - LOOP ${state.loop}`);
              }
            } else {
              NS.audio.sfx("hit", { minInterval: 40 });
            }
            break;
          }
        }
      } else {
        if (Math.abs(b.x - player.x) < 16 && Math.abs(b.y - (player.y + 35)) < 30) {
          b.life = 0;
          hurt(b.dmg, Math.sign(b.vx));
        }
      }
      const g = groundAt(b.x);
      if (g && b.y < g.y) b.life = 0;
    }
    bullets = bullets.filter((b) => b.life > 0);
    updateRagdolls(dt);
    state.score += dt * 2;

    /* twin gate */
    if (!state.twin && player.x > TWIN_AT * state.loop) {
      const twin = spawnEnemy("twin", player.x + 560, groundAt(player.x + 560) ? groundAt(player.x + 560).y : 0);
      state.twin = twin;
      NS.audio.sfx("bossSpawn");
      NS.audio.music("boss");
      NS.diagnostics.announce("EVIL TWIN AT THE BEACON");
    }

    updateRunnerHud();
  }

  /* ================================================================== *
   * Runner melee: punches and takedowns (ported from original FAULTLINE)
   * ================================================================== */
  /* Nearest live enemy in reach, measured along the facing direction. */
  function nearestRunnerMelee(reach) {
    let best = null, bd = 1e9;
    const dir = player.facing || 1;
    for (const e of enemies) {
      if (e.dead) continue;
      const dx = e.x - player.x;
      const dy = (e.y + 34) - (player.y + 34);
      const behind = dx * dir < 0;
      /* targets behind the hero still count, with a small reach penalty */
      if (Math.abs(dx) > reach - (behind ? 26 : 0) || Math.abs(dy) > 78) continue;
      const d = Math.abs(dx) + Math.abs(dy) * 0.6 + (behind ? 26 : 0);
      if (d < bd) { bd = d; best = e; }
    }
    return best;
  }

  /* Runner takedown rule (same as DOOM-style glory kills): only a staggered
     enemy can be taken down. Punch first, then press E. */
  function runnerMeleeReady(e) {
    return !!e && (e.stagger || 0) > 0.12;
  }

  /* Kill credit (shared by bullets, punch and takedown): kills, score with
     GOLDEN TOUCH, enemy drops (own gun + own power-up) and LEECH ROUNDS. */
  function creditKill3(e, scoreBase) {
    state.kills += 1;
    const fx = beltFx();
    state.score += Math.round((scoreBase || 0) * (fx.scoreMult || 1));
    dropFromEnemy(e);
    if (fx.leechKills) {
      player.leechAcc = (player.leechAcc || 0) + 1;
      if (player.leechAcc >= fx.leechKills) {
        player.leechAcc = 0;
        if (player.hp > 0 && player.hp < player.maxHp) player.hp = Math.min(player.maxHp, player.hp + 1);
      }
    }
  }

  function killRunnerEnemy(e, dir, power, bonus) {
    e.dead = true;
    creditKill3(e, e.boss ? 500 + (bonus || 0) : 14 + (bonus || 0));
    const rigE = e.rig || computeRig(e.x, e.y, 0, e.visYaw === undefined ? (e.facing > 0 ? 0 : Math.PI) : e.visYaw, e.boss ? 1.14 : 1, { aimPitch: e.aimPitch, t: state.time });
    ragdolls.push(makeRagdoll(rigE, e.role, { x: dir * power, y: e.boss ? 300 : 220, at: { x: e.x, y: e.y + 34 } }));
    NS.audio.sfx(e.boss ? "loopClear" : "kill", { minInterval: 50 });
    if (e.boss) {
      state.twin = null;
      state.loop += 1;
      NS.audio.music("runner3d");
      NS.diagnostics.announce(`TWIN DOWN - LOOP ${state.loop}`);
    }
  }

  function runnerPunch() {
    const dir = player.facing || 1;
    const target = nearestRunnerMelee(104);
    player.meleeCd = 0.36;
    player.meleeAnim = player.meleeDur = 0.28;
    player.meleeKind = "punch";
    NS.audio.sfx("punch", { minInterval: 60 });
    if (!target) return false;
    /* turn into the swing so the punch and knockback read clearly */
    const useDir = Math.sign(target.x - player.x) || dir;
    player.facing = useDir;
    player.faceLock = 0.3;
    target.hitFlash = 0.15;
    if (target.shield > 0) { target.shield -= 1; target.shieldFlash = 0.3; NS.audio.sfx("hit", { minInterval: 60 }); return true; }
    target.hp -= target.boss ? 14 : 20;
    target.stagger = target.boss ? 0.4 : 0.95;
    target.fireTimer = Math.max(target.fireTimer || 0, 0.5);
    target.x += useDir * 10;
    if (target.hp <= 0) killRunnerEnemy(target, useDir, 380, 6);
    else NS.audio.sfx("hit", { minInterval: 40 });
    enemies = enemies.filter((e) => !e.dead);
    return true;
  }

  function runnerTakedown() {
    const dir = player.facing || 1;
    const target = nearestRunnerMelee(96);
    if (!target || !runnerMeleeReady(target)) { NS.audio.sfx("dry", { minInterval: 200 }); return false; }
    const bonus = target.boss ? 250 : 120;
    const useDir = Math.sign(target.x - player.x) || dir;
    player.facing = useDir;
    player.faceLock = 0.5;
    player.meleeCd = 0.8;
    player.meleeAnim = player.meleeDur = 0.5;
    player.meleeKind = "takedown";
    player.takedownT = 0.42;
    player.invuln = Math.max(player.invuln || 0, 0.6);
    NS.audio.sfx("takedownStart");
    killRunnerEnemy(target, useDir, 560, bonus);
    enemies = enemies.filter((e) => !e.dead);
    player.hp = clamp(player.hp + 10, 0, player.maxHp);
    NS.audio.sfx("takedownFinish", { minInterval: 80 });
    NS.diagnostics.announce(`TAKEDOWN +${bonus}`);
    window.__glitchless?.track("takedown", { mode: "runner_3d", loop: state.loop });
    return true;
  }

  function runnerMeleePrompt() {
    if (player.takedownT > 0) return "";
    const ready = nearestRunnerMelee(96);
    if (ready && runnerMeleeReady(ready)) return "E  TAKEDOWN";
    if (nearestRunnerMelee(104)) return "F  PUNCH";
    return "";
  }

  function tryReload() {
    const g = gunDef();
    const fx = beltFx();
    const cap = gunMagCap(g);
    if (player.reloading > 0 || player.mag >= cap || player.reserve <= 0) return;
    player.reloading = g.reload * (fx.reloadMult || 1);
    player.reloadNeed = Math.min(player.reserve, cap - player.mag);
    player.reserve -= player.reloadNeed;
    NS.audio.sfx("reload", { minInterval: 150 });
  }

  /* Runner spawn director tables: common troops first, typed troops next,
     heavy roles (bulwark/juggernaut/elite) rare. */
  const SPAWN_WEIGHTS = [
    ["guard", 10], ["rusher", 10], ["suppressor", 10], ["drone", 8], ["pyro", 8], ["cryo", 8],
    ["toxin", 8], ["medic", 7], ["bomber", 7], ["arc", 6], ["bulwark", 5], ["marksman", 5],
    ["jet", 5], ["sniper", 5], ["juggernaut", 3], ["elite", 3]
  ];
  const SPAWN_HEAVY = { bulwark: true, juggernaut: true, elite: true };
  function pickSpawnRole3(live, loop) {
    const heavyLimit = loop >= 3 ? 2 : 1;
    const opts = [];
    let total = 0;
    for (const [role, w] of SPAWN_WEIGHTS) {
      let n = 0;
      for (const e of live) if (e.role === role) n += 1;
      if (n >= (SPAWN_HEAVY[role] ? heavyLimit : 2)) continue;
      const ww = SPAWN_HEAVY[role] && loop < 2 ? w * 0.35 : w;
      opts.push([role, ww]);
      total += ww;
    }
    if (!opts.length) return "guard";
    let roll = Math.random() * total;
    for (const [role, w] of opts) { roll -= w; if (roll <= 0) return role; }
    return opts[opts.length - 1][0];
  }

  function updateEnemies(dt) {
    for (const e of enemies) {
      if (e.dead) continue;
      e.hitFlash = Math.max(0, e.hitFlash - dt * 5);
      e.shieldFlash = Math.max(0, (e.shieldFlash || 0) - dt * 4);
      e.muzzleT = Math.max(0, (e.muzzleT || 0) - dt * 9);
      e.idleT = (e.idleT || 0) + dt;
      e.stagger = Math.max(0, (e.stagger || 0) - dt);
      e.rusherCd = Math.max(0, (e.rusherCd || 0) - dt);
      e.rusherSwipe = Math.max(0, (e.rusherSwipe || 0) - dt);
      const staggered = e.stagger > 0;
      const dx = player.x - e.x;
      e.facing = Math.sign(dx) || 1;
      const prevX = e.x;
      if (e.def.fly && !staggered) {
        const ty = player.y + 88 + Math.sin((e.idleT || 0) * 2.2 + (e.gait || 0)) * 10;
        e.y += clamp(ty - e.y, -90, 90) * dt;
        e.x += e.facing * 44 * dt;
        e.gait = (e.gait || 0) + dt * 1.6;
      }
      if (!staggered && e.def.speed && !e.def.fly) {
        if (e.boss) {
          /* twin: mirrors tactics - dash, air, gun bursts */
          if (e.tactic === "dash" && Math.abs(dx) > 200) e.x += e.facing * e.def.speed * dt;
          if (e.tactic === "air" && Math.random() < dt * 1.4) { e.vy = 520; }
          if (e.tactic === "gun" && Math.abs(dx) > 160) e.x += e.facing * e.def.speed * 0.4 * dt;
        } else if (e.role === "rusher") {
          /* Rushers close the gap and swipe. Punch to stagger them, or
             stagger then press E for a takedown. */
          if (Math.abs(dx) > 44) e.x += e.facing * e.def.speed * dt;
          else if (Math.abs(player.y - e.y) < 70 && e.rusherCd <= 0) {
            e.rusherCd = 1.1;
            e.rusherSwipe = 0.26;
            /* Physics swipe: the hit shoves the hero back along the swipe and
               pops them slightly off the roof. */
            player.x += e.facing * 26;
            player.vx = e.facing * 320;
            player.vy = Math.max(player.vy || 0, 190);
            player.onGround = false;
            hurt(9, e.facing);
          }
        } else {
          const want = Math.abs(dx) > 240 ? e.facing : -e.facing;
          e.x += want * e.def.speed * dt * 0.6;
        }
      }
      if (!e.def.fly) {
        e.vy = (e.vy || 0) - GRAVITY * 0.6 * dt;
        e.y += e.vy * dt;
        const g = groundAt(e.x);
        if (g && e.y <= g.y) { e.y = g.y; e.vy = 0; e.onGround = true; }
        else e.onGround = false;
      }
      e.moved = Math.abs(e.x - prevX);
      /* gait phase follows real ground distance (never runs in place) */
      if (!e.def.fly && e.onGround) e.gait += (e.x - prevX) * 0.066 * e.facing;

      /* aim at the hero's torso */
      e.aimPitch = clamp(Math.atan2((player.y + 40) - (e.y + 44), Math.max(30, Math.abs(dx))), -0.7, 0.7);

      /* fire */
      if (!staggered && e.def.fire && Math.abs(dx) < 820) {
        e.fireTimer -= dt;
        if (e.fireTimer <= 0 && Math.abs(dx) > 28) {
          e.fireTimer = e.def.fire + Math.random() * 0.4;
          const tx = player.x, ty = player.y + 34;
          const ddx = tx - e.x, ddy = ty - (e.y + 44);
          const len = Math.hypot(ddx, ddy) || 1;
          /* the enemy fires its OWN gun: tone + sound from GUNS, damage and
             bullet speed from its role (dmg / bspd) */
          const eg = GUNS[e.def.gun] || GUNS.rifle;
          const bspd = e.def.bspd || 520;
          bullets.push({
            x: e.x + ddx / len * 26, y: e.y + 44 + ddy / len * 10,
            vx: ddx / len * bspd, vy: ddy / len * bspd,
            dmg: e.boss ? Math.max(9, e.def.dmg || 7) : (e.def.dmg || 7), friendly: false, life: 2, tone: eg.tone
          });
          e.muzzleT = 1;
          NS.audio.sfx(eg.sfx, { minInterval: 120, key: "e3d" });
        }
      }
      /* live rig this frame: drawing and ragdoll handoff use the same joints */
      if (e.role !== "drone") {
        const v = e.moved / Math.max(dt, 1e-4);
        const d = e.def || {};
        /* smooth body turn instead of instant 180 degree flips */
        const wantYaw = e.facing > 0 ? 0 : Math.PI;
        if (e.visYaw === undefined) e.visYaw = wantYaw;
        let dYaw = wantYaw - e.visYaw;
        while (dYaw > Math.PI) dYaw -= Math.PI * 2;
        while (dYaw < -Math.PI) dYaw += Math.PI * 2;
        e.visYaw += dYaw * (1 - Math.exp(-10 * dt));
        const reel = clamp(e.stagger / 0.9, 0, 1);
        e.rig = computeRig(e.x, e.y, 0, e.visYaw, e.scale, {
          run: staggered ? 0 : clamp(v / 240, 0, 1), phase: e.gait,
          air: (!e.onGround && !d.fly) ? 1 : 0,
          aim: !staggered && e.role !== "rusher", aimPitch: e.aimPitch,
          lunge: !staggered && e.role === "rusher" && (Math.abs(dx) < 62 || e.rusherSwipe > 0) ? 1 : 0,
          t: state.time, lean: (e.role === "rusher" ? 0.14 : 0) - reel * 0.38
        });
      } else e.rig = null;
      if (e.x < player.x - 700) e.dead = true;
    }
    enemies = enemies.filter((e) => !e.dead);

    /* controlled spawner: one enemy per roof segment, one spawn every ~2 s
       (a little faster on later loops) and a living cap of 5 at loop 1 that
       grows by 1 per loop to 8. No spawns while a living TWIN is near. */
    if (state.spawnCd === undefined) state.spawnCd = 1.2;
    state.spawnCd = Math.max(0, state.spawnCd - dt);
    /* no spawns while a living TWIN is near the player; a twin left far
       behind no longer blocks the director */
    const twinNear = !!(state.twin && !state.twin.dead && state.twin.x > player.x - 300);
    if (!twinNear && state.spawnCd <= 0) {
      const loop = Math.max(1, state.loop || 1);
      const cap = 4 + Math.min(4, loop);
      const live = enemies.filter((e) => e.x > player.x - 80);
      if (live.length >= cap) {
        state.spawnCd = 0.5;
      } else {
        const zNear = player.x + 430;
        const zFar = Math.min(player.x + 1150, world3.cursorX - 20);
        const seg = world3.segments.find((s) => s.x0 > zNear && s.x0 < zFar
          && !enemies.some((e) => e.x >= s.x0 - 60 && e.x <= s.x1 + 60));
        if (seg) {
          const role = pickSpawnRole3(enemies, loop);
          const pad = Math.min(70, (seg.x1 - seg.x0) * 0.25);
          spawnEnemy(role, seg.x0 + pad + Math.random() * Math.max(20, (seg.x1 - seg.x0) - pad * 2), seg.y);
          state.spawnCd = clamp(2.0 - (loop - 1) * 0.15, 1.3, 2.0) * (0.8 + Math.random() * 0.4);
        } else {
          state.spawnCd = 0.6;
        }
      }
    }
  }

  function updateRunnerHud() {
    const hp = document.getElementById("hpBar");
    if (hp) hp.style.width = `${clamp(player.hp / player.maxHp, 0, 1) * 100}%`;
    const score = document.getElementById("scoreText");
    if (score) {
      state.displayScore = lerp(state.displayScore, state.score, 0.25);
      score.textContent = String(Math.round(state.displayScore));
    }
    const ammo = document.getElementById("ammoText");
    if (ammo) ammo.textContent = player.reloading > 0 ? "RLD" : `${player.mag}/${player.reserve}`;
    const wpn = document.getElementById("weaponText");
    if (wpn) wpn.textContent = gunDef().name;
    const beltEl = document.getElementById("powerBelt");
    if (beltEl && NS.profile && NS.profile.belt) {
      const belt = NS.profile.belt;
      const slots = belt.slots();
      const sel = belt.selectedIndex();
      let html = "";
      for (let i = 0; i < belt.MAX; i += 1) {
        const it = slots[i];
        html += `<div class="pb-slot${i === sel && it ? " active" : ""}${it ? "" : " empty"}" style="--pb:${it ? it.color : "#3a4a58"}">`
          + `<span class="pb-key">${i + 1}</span><span class="pb-name">${it ? it.name : "EMPTY"}</span></div>`;
      }
      if (beltEl._sig !== html) { beltEl.innerHTML = html; beltEl._sig = html; }
    }
    const lt = document.getElementById("loopText");
    if (lt) lt.textContent = `LOOP ${state.loop}`;
    const bossHud = document.getElementById("bossHud");
    if (state.twin) {
      bossHud.classList.remove("hidden");
      const bar = document.getElementById("bossBar");
      if (bar) bar.style.width = `${clamp(state.twin.hp / state.twin.maxHp, 0, 1) * 100}%`;
    } else if (bossHud) bossHud.classList.add("hidden");
    const hint = document.getElementById("fpsHint");
    if (hint) {
      const text = runnerMeleePrompt();
      if (text) { hint.textContent = text; hint.classList.remove("hidden"); }
      else hint.classList.add("hidden");
    }
  }

  /* ================================================================== *
   * Runner rendering
   * ================================================================== */
  /* Moonside key light for the runner / menu (direction towards the light) */
  const SUN_MOON = [0.36, 0.68, 0.64];
  const FOG_RUN = [0.028, 0.068, 0.105];
  const CYAN = [0.30, 0.97, 1.0];

  function renderRunner() {
    const chaseMode = NS.engine.settings.cameraMode === "chase";
    const fovSet = NS.engine.settings.fov || 78;
    const fov = clamp(fovSet - 12, 48, 78);
    const dt = state.rdt || 0.016;
    const targetX = player.x + clamp(player.vx * 0.16, -60, 110);
    const targetY = player.y + 15 + clamp(player.vy * 0.028, -36, 40);
    if (camFollow.snap || Math.abs(camFollow.x - targetX) > 500) { camFollow.x = targetX; camFollow.y = targetY; camFollow.snap = false; }
    camFollow.x = lerp(camFollow.x, targetX, 1 - Math.exp(-5.5 * dt));
    camFollow.y = lerp(camFollow.y, targetY, 1 - Math.exp(-4.0 * dt));
    const cam = state.camera;
    cam.fov = fov; cam.up = [0, 1, 0];
    if (chaseMode) {
      cam.eye = [camFollow.x - 300, camFollow.y + 150, 190];
      cam.target = [camFollow.x + 210, camFollow.y + 22, 0];
    } else {
      cam.eye = [camFollow.x - 150, camFollow.y + 96, 262];
      cam.target = [camFollow.x + 72, camFollow.y + 24, 0];
    }
    const flags = QFlags();
    const broke = qBroke();
    const minimal = qMinimal();
    const far = flags.view;
    const lodFar = broke ? far * 0.45 : minimal ? far * 0.72 : Infinity;
    setLights(cam, { sun: SUN_MOON, fog: FOG_RUN, near: Math.min(560, far * 0.28), far });
    const canvas = document.getElementById("glCanvas");
    const aspect = canvas ? canvas.width / Math.max(1, canvas.height) : 16 / 9;
    cam.far = far; cam.aspect = aspect;

    /* sky, stars, moon (halo + disc + shadow notch) */
    drawSky(cam, aspect, fov);
    drawStars(cam, aspect, fov);
    drawDisc(cam, aspect, fov, 0.56, 0.58, 0.17, [0.30, 0.48, 0.62], 0.14, 16);
    drawDisc(cam, aspect, fov, 0.56, 0.58, 0.075, [0.86, 0.94, 1.0], 1.0, 16);
    drawDisc(cam, aspect, fov, 0.585, 0.565, 0.062, [0.035, 0.085, 0.125], 0.9, 16, 3690);

    /* parallax city behind the playable roofs */
    renderBackdrop();

    /* playable roof segments - distance + view-frustum culled */
    for (const s of world3.segments) {
      if (s.x1 < player.x - 420 || s.x0 > player.x + far + 150) continue;
      if (!inView((s.x0 + s.x1) * 0.5, s.y, 0, Math.max(140, (s.x1 - s.x0) * 0.5))) continue;
      drawSegment3(s);
    }

    /* rooftop props (set back from the play lane) - culled and LOD-simplified */
    for (const p of world3.props) {
      if (p.x < player.x - 280 || p.x > player.x + far * 0.7) continue;
      if (!inView(p.x, p.seg.y + 20, p.z, 60)) continue;
      drawProp3(p, state.time);
    }

    /* checkpoint beacons (set back on the roof so they never block the lane) */
    for (const cp of world3.checkpoints) {
      if (cp.x < player.x - 300 || cp.x > player.x + far * 0.9) continue;
      if (!inView(cp.x, cp.y + 40, -44, 55)) continue;
      const pulse = cp.hit ? 0.45 : 0.72 + 0.28 * Math.sin(state.time * 4 + cp.x * 0.01);
      const col = cp.hit ? [1.0, 0.82, 0.4] : CYAN;
      boxS(cp.x, cp.y + 1.5, -44, 18, 3, 18, [0.08, 0.12, 0.17], 0, 1);
      segBox([cp.x, cp.y + 3, -44], [cp.x, cp.y + 76, -44], 3.2, 3.2, [0.22, 0.32, 0.42], 0, 1);
      boxS(cp.x + 12, cp.y + 66, -44, 22, 13, 2.2, col, 1.0, 0.55 + 0.45 * pulse);
      if (!broke) boxS(cp.x + 12, cp.y + 52, -44, 15, 8, 2.2, col, 1.0, 0.4 + 0.35 * pulse);
      boxS(cp.x, cp.y + 79, -44, 5.5, 5.5, 5.5, col, 2.0, 0.5 + 0.5 * pulse);
      if (!broke) boxS(cp.x, cp.y + 46, -44, 9, 86, 9, col, 1.0, 0.07 + 0.06 * pulse);
    }

    /* pickups: hearts (red crystals), enemy guns (weapon crates in the gun's
       tone) and enemy power-ups (item-coloured gems with a ring) */
    for (const pk of world3.pickups) {
      if (pk.taken || pk.x < player.x - 300 || pk.x > player.x + far * 0.85) continue;
      if (!inView(pk.x, pk.y, 0, 25)) continue;
      if (pk.life && (pk.life - (pk.age || 0)) < 4 && Math.floor((pk.age || 0) * 8) % 2 === 0) continue;
      const bob = Math.sin(state.time * 3 + pk.x) * 5;
      const y = pk.y + bob;
      const spin = state.time * 2.2 + pk.x;
      const cs = Math.cos(spin), ss = Math.sin(spin);
      let col = [1.0, 0.22, 0.38];
      let size = 10, halo = 16, ring = true;
      if (pk.kind === "gun") {
        const g = GUNS[pk.id];
        col = (g && g.tone) || [1.0, 0.82, 0.4];
        size = 8; halo = 14; ring = false;
      } else if (pk.kind === "power") {
        const it = NS.shop && NS.shop.item ? NS.shop.item(pk.id) : null;
        col = hexRgb3((it && it.color) || "#ffd166");
        size = 11; halo = 19;
      }
      obb([pk.x, y, 0], [cs, 0, -ss], [0, 1, 0], [ss, 0, cs], size, pk.kind === "power" ? size * 1.3 : size, size, col, 0.95, 1);
      if (!broke) obb([pk.x, y, 0], [cs, 0, -ss], [0, 1, 0], [ss, 0, cs], halo, halo, halo, col, 1.0, 0.16);
      if (ring) boxS(pk.x, pk.y - 36.5, 0, pk.kind === "power" ? 30 : 26, 1.4, 26, col, 1.0, 0.25);
      else boxS(pk.x, pk.y + 20, 0, 26, 4, 10, col, 0.6, 0.8);
    }

    /* enemies (drones get their own hovering chassis); far enemies use a
       simple neon silhouette at LOW/BROKE PC instead of the full rig. */
    for (const e of enemies) {
      if (e.x < player.x - 420 || e.x > player.x + far + 80) continue;
      if (!inView(e.x, e.y + 28, 0, 70)) continue;
      const dist = Math.abs(e.x - player.x);
      if (dist > lodFar) {
        const col = (ENEMY_DEFS[e.role] && ENEMY_DEFS[e.role].color) || [1.0, 0.25, 0.35];
        boxS(e.x, e.y + 28, 0, 16, 56, 16, col, 0.8, 1);
        continue;
      }
      if (e.role === "drone") {
        drawDrone3D(e.x, e.y, 0, { time: state.time, tilt: e.facing * -0.10 + Math.sin(state.time * 2.4 + e.gait) * 0.05, hitFlash: e.hitFlash, scale: 1 });
        continue;
      }
      if (!e.rig) continue;
      drawCharacter(e.rig, e.role, {
        shield: e.shield, shieldFlash: e.shieldFlash, hitFlash: e.hitFlash,
        muzzle: e.muzzleT, time: state.time, speed: e.def && e.def.speed ? clamp(e.def.speed / 240, 0.2, 0.9) : 0.2
      });
    }

    /* ragdolls: the same body builder driven by physical joints (skipped in BROKE PC MODE) */
    if (!broke) {
      for (const r of ragdolls) {
        if (r.pts.hip.x < player.x - 420 || r.pts.hip.x > player.x + far) continue;
        if (!inView(r.pts.hip.x, r.pts.hip.y + 20, 0, 60)) continue;
        drawRagdoll(r, clamp(1 - (r.age - 9) / 3, 0.12, 1), state.time);
      }
    }

    /* bullets: glowing bolts with a bright head */
    for (const b of bullets) {
      if (b.x < player.x - 300 || b.x > player.x + far + 100 || !inView(b.x, b.y, 0, 8)) continue;
      const tx = b.x - b.vx * 0.016, ty = b.y - b.vy * 0.016;
      const bcol = b.tone || (b.friendly ? [0.45, 0.98, 1.0] : [1.0, 0.25, 0.38]);
      if (b.friendly) {
        segBox([tx, ty, 0], [b.x, b.y, 0], 2.4, 2.4, bcol, 2.0, 1);
        obb([b.x, b.y, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1], 4.4, 4.4, 4.4, bcol, 2.0, 0.75);
      } else {
        segBox([tx, ty, 0], [b.x, b.y, 0], 2.8, 2.8, bcol, 2.0, 1);
        obb([b.x, b.y, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1], 4.4, 4.4, 4.4, bcol, 2.0, 0.75);
      }
    }

    /* the hero: rig driven by real movement, facing from the aim vector */
    const heroRig = computeRig(player.x, player.y, 0, player.facing > 0 ? 0 : Math.PI, 1, {
      run: player.runAmt || 0, phase: player.phase || 0,
      air: !player.onGround ? 1 : 0, aimPitch: player.aimPitch || 0,
      crouch: clamp((player.landT || 0) / 0.16, 0, 1) * 0.8,
      reload: player.reloading > 0, t: state.time, speed: player.runAmt || 0,
      lunge: player.meleeAnim > 0 ? 1 : 0,
      lean: (player.recoil || 0) * -0.04 - (player.meleeAnim > 0 ? 0.14 : 0)
    });
    /* hero: pre-made CC0 robot model (RobotExpressive.glb) playing its own
       clips; the old box rig is only the fallback when the model is not ready */
    const heroRun = player.runAmt === undefined ? clamp(Math.abs(player.vx || 0) / RUN_SPEED, 0, 1) : player.runAmt;
    const heroMelee = player.meleeAnim > 0 || player.takedownT > 0;
    const heroClip = heroMelee ? "Punch" : (!player.onGround ? "Jump" : (heroRun > 0.12 ? "Running" : "Idle"));
    /* the robot is chibi-proportioned (big head, short legs): 54 units here
       reads the same size as the old 46-unit box hero */
    const heroModel = NS.hero3d && NS.hero3d.ready && NS.hero3d.draw({
      x: player.x, y: player.y, z: 0,
      yaw: player.facing > 0 ? Math.PI / 2 : -Math.PI / 2,
      height: 54, clip: heroClip,
      rate: heroMelee ? 1.7 : (heroClip === "Running" ? 0.8 + clamp(heroRun, 0, 1.1) * 0.5 : 1),
      dt: state.rdt || 0.016, hitFlash: player.hitFlash > 0 ? 1 : 0,
      hold: !heroMelee
    });
    if (heroModel) {
      /* the equipped gun sits in the robot's right glove (hero3d.lastHand)
         and points along the aim; the clip keeps its own legs and torso */
      const facing = player.facing || 1;
      const gs = 0.7;
      const gd = [facing, clamp(player.aimPitch || 0, -0.6, 0.6), 0];
      const hand = (NS.hero3d.lastHand && NS.hero3d.lastHand()) || [player.x + facing * 5, player.y + 22, 3.5];
      const gh = gunFromHand(hand, gd, gs);
      drawWeapon3(
        { gunHand: gh, handR: gh, gunDir: gd, fwd: gd, scale: gs },
        { weapon: "ar", trim: [0.35, 0.95, 1.0] },
        { weapon: player.gun, muzzle: player.muzzleT, hitFlash: player.hitFlash }, 1
      );
    } else {
      drawCharacter(heroRig, "hero", { hitFlash: player.hitFlash, muzzle: player.muzzleT, time: state.time, speed: player.runAmt || 0, weapon: player.gun });
    }
    /* aim reticle in the world at the aimed point */
    const rc = [0.35, 0.97, 1.0];
    obb([player.aimX, player.aimY, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1], 12, 1.6, 1.6, rc, 2.0, 0.85);
    obb([player.aimX, player.aimY, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1], 1.6, 12, 1.6, rc, 2.0, 0.85);
  }

  /* ================================================================== *
   * Runner environment builders: roofs, props, backdrop towers
   * ================================================================== */
  const ROOF_Z = 73;        /* roof slab half-depth */
  const BODY_HALF = 61;     /* tower body half-depth (recessed under slab) */

  function drawWinQuad(wx, wy, z, col, w, h, emis) {
    quadN([wx - w * 0.5, wy - h * 0.5, z], [wx + w * 0.5, wy - h * 0.5, z], [wx + w * 0.5, wy + h * 0.5, z], [wx - w * 0.5, wy + h * 0.5, z], col, [0, 0, 1], emis === undefined ? 0.82 : emis, 1);
  }

  function drawSegment3(s) {
    const y = s.y, x0 = s.x0, x1 = s.x1, cx = (x0 + x1) * 0.5, len = x1 - x0;
    const flags = QFlags();
    const broke = qBroke();
    const low = qMinimal();
    const refX = state.mode === "runner" ? player.x : state.camera.eye[0];
    const segDist = Math.abs(cx - refX);
    const showLit = !low || segDist <= flags.view * (broke ? 0.5 : 0.85);
    const showDark = !low || (!broke && segDist <= flags.view * 0.7);
    const body = s.bodyCol || SEG_BODY_COLS[0];
    /* tower body below the roof (deep enough to sink into the fog) */
    boxS(cx, y - 12 - 280, 0, len - 6, 560, BODY_HALF * 2, body, 0, 1);
    /* roof slab with a slight overhang */
    boxS(cx, y - 6, 0, len, 12, ROOF_Z * 2, [0.085, 0.128, 0.18], 0, 1);
    /* play-lane inlay on the roof top */
    quadN([x0 + 6, y + 0.12, 64], [x1 - 6, y + 0.12, 64], [x1 - 6, y + 0.12, -30], [x0 + 6, y + 0.12, -30], [0.105, 0.155, 0.215], [0, 1, 0], 0, 1);
    /* expansion joints (skipped in BROKE PC MODE) */
    if (!broke) for (let jx = x0 + 40; jx < x1 - 20; jx += 52) boxS(jx, y + 0.18, 30, 1.6, 0.3, 64, [0.04, 0.065, 0.095], 0, 1);
    /* neon lip along the front edge + bright end caps */
    boxS(cx, y - 1.6, ROOF_Z - 0.4, len - 4, 1.8, 1.4, CYAN, 0.85, 1);
    boxS(x0 + 2, y - 5.5, ROOF_Z - 0.8, 3.4, 11, 2.2, [0.55, 0.98, 1.0], 1.0, 1);
    boxS(x1 - 2, y - 5.5, ROOF_Z - 0.8, 3.4, 11, 2.2, [0.55, 0.98, 1.0], 1.0, 1);
    boxS(cx, y - 5, -ROOF_Z + 0.4, len - 10, 1.2, 1.2, [0.18, 0.5, 0.62], 0.4, 1);
    /* support corbels under the overhang (skipped in BROKE PC MODE) */
    if (!broke) for (let bx = x0 + 24; bx < x1 - 10; bx += 96) boxS(bx, y - 19, 66, 5, 12, 8, [0.04, 0.06, 0.085], 0, 1);
    /* facade windows: LOD keeps lit panes near the player and drops the
       dark checker grid and far panes at LOW / BROKE PC MODE. */
    const fz = BODY_HALF + 0.6;
    if (showLit) {
      for (const wn of (s.win || [])) {
        if (wn.t < 0 || !WIN_COLS[wn.t]) continue;
        if (low && Math.abs(wn.x - refX) > flags.view * (broke ? 0.5 : 0.85)) continue;
        quadN([wn.x - 8.2, wn.y - 10.2, fz - 0.3], [wn.x + 8.2, wn.y - 10.2, fz - 0.3], [wn.x + 8.2, wn.y + 10.2, fz - 0.3], [wn.x - 8.2, wn.y + 10.2, fz - 0.3], [0.03, 0.05, 0.07], [0, 0, 1], 0, 1);
        drawWinQuad(wn.x, wn.y, fz, WIN_COLS[wn.t], 12.5, 16.5, 0.82);
      }
    }
    if (showDark) {
      const cols = Math.max(1, Math.floor((len - 24) / 30));
      for (let row = 0; row < 6; row += 1) {
        for (let c = 0; c < cols; c += 1) {
          const wx = x0 + 22 + c * 30 + 8, wy = y - 32 - row * 34;
          let lit = false;
          for (const wn of (s.win || [])) { if (wn.x === wx && wn.y === wy) { lit = true; break; } }
          if (!lit) quadN([wx - 5.5, wy - 7.5, fz - 0.1], [wx + 5.5, wy - 7.5, fz - 0.1], [wx + 5.5, wy + 7.5, fz - 0.1], [wx - 5.5, wy + 7.5, fz - 0.1], [0.02, 0.035, 0.055], [0, 0, 1], 0, 1);
        }
      }
    }
  }

  function drawProp3(p, time) {
    const x = p.x, y = p.seg.y, z = p.z;
    const flags = QFlags();
    const refX = state.mode === "runner" ? player.x : state.camera.eye[0];
    if (qMinimal() && Math.abs(x - refX) > flags.view * (qBroke() ? 0.36 : 0.6)) {
      /* LOD proxy: one dark silhouette box replaces all prop details far away. */
      const h = p.kind === "antenna" ? p.h : p.kind === "waterTower" ? 75 : 28;
      const w = p.kind === "sign" ? (p.w || 90) : 22;
      boxS(x, y + h * 0.5, z, w, h, 20, [0.07, 0.105, 0.15], 0, 1);
      return;
    }
    const dark = [0.06, 0.09, 0.13], steel = [0.14, 0.2, 0.27], bright = [0.24, 0.33, 0.42];
    switch (p.kind) {
      case "vent": {
        const w = p.w, h = p.h;
        boxS(x, y + h * 0.5, z, w + 4, h, 22, steel, 0, 1);
        boxS(x, y + h + 1.5, z, w + 8, 3, 26, bright, 0, 1);
        for (let i = 0; i < 4; i += 1) boxS(x, y + 4 + (i * (h - 8)) / 3, z + 11.4, w - 6, 2.2, 1.2, dark, 0, 1);
        boxS(x + w * 0.5 - 3, y + h - 4, z + 11.6, 3, 3, 1, [1.0, 0.55, 0.3], 0.9, 1);
        break;
      }
      case "antenna": {
        const h = p.h;
        segBox([x, y, z], [x, y + h, z], 3.2, 3.2, steel, 0, 1);
        for (let i = 0; i < 3; i += 1) boxS(x, y + h * (0.35 + i * 0.2), z, 26 - i * 7, 2.2, 2.6, bright, 0, 1);
        boxS(x + 9, y + h * 0.62, z + 2, 8, 6, 3, steel, 0, 1);
        const blink = 0.35 + 0.65 * Math.max(0, Math.sin(time * 3 + x * 0.01));
        boxS(x, y + h + 3, z, 5, 5, 5, [1.0, 0.26, 0.36], 2.0, 0.35 + 0.65 * blink);
        break;
      }
      case "waterTower": {
        const s = p.s || 1;
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) segBox([x + sx * 17 * s, y, z + sz * 12 * s], [x + sx * 14 * s, y + 26 * s, z + sz * 9 * s], 3.2, 3.2, steel, 0, 1);
        boxS(x, y + 26 * s, z, 34 * s, 3, 26 * s, dark, 0, 1);
        cylAB([x, y + 27 * s, z], [x, y + 58 * s, z], 21 * s, 21 * s, 10, [0.13, 0.19, 0.26], 0, 1);
        cylAB([x, y + 55 * s, z], [x, y + 60 * s, z], 22.5 * s, 22.5 * s, 10, bright, 0, 1);
        cylAB([x, y + 60 * s, z], [x, y + 74 * s, z], 23 * s, 2 * s, 10, [0.18, 0.26, 0.34], 0, 1);
        boxS(x, y + 76 * s, z, 3, 6 * s, 3, steel, 0, 1);
        break;
      }
      case "sign": {
        const w = p.w, col = hueRgb(p.hue || 0);
        for (const sd of [-1, 1]) segBox([x + sd * w * 0.3, y, z + 2], [x + sd * w * 0.3, y + 62, z + 2], 3.4, 3.4, steel, 0, 1);
        boxS(x, y + 66, z + 4, w, 28, 4, dark, 0, 1);
        boxS(x, y + 66, z + 6.4, w - 8, 20, 1.2, col, 0.95, 0.95);
        boxS(x, y + 70, z + 7.2, w * 0.55, 3.2, 0.8, [1, 1, 1], 0.9, 0.8);
        boxS(x - w * 0.18, y + 62, z + 7.2, w * 0.3, 2.4, 0.8, [1, 1, 1], 0.9, 0.6);
        break;
      }
      case "crate": {
        const s = (p.s || 1) * 22;
        boxS(x, y + s * 0.5, z, s, s, s, [0.14, 0.21, 0.28], 0, 1);
        boxS(x, y + s * 0.5, z + s * 0.5 + 0.4, s - 5, 2.4, 0.8, [1.0, 0.78, 0.38], 0.75, 1);
        boxS(x, y + s - 1.2, z, s + 2, 2.4, s + 2, bright, 0, 1);
        break;
      }
      default: {
        boxS(x, y + 5, z, 46, 9, 10, [0.14, 0.21, 0.28], 0, 1);
        boxS(x - 14, y + 5, z, 5, 12, 12, bright, 0, 1);
        boxS(x + 14, y + 5, z, 5, 12, 12, bright, 0, 1);
        break;
      }
    }
  }

  function drawBackdropTower(b) {
    boxS(b.x, b.base + b.h * 0.5, b.z, b.w, b.h, b.d, b.col, 0, 1);
    boxS(b.x, b.base + b.h + 2, b.z, b.w + 3, 4, b.d + 3, [b.col[0] * 1.3, b.col[1] * 1.3, b.col[2] * 1.35], 0, 1);
    if (qBroke() || (qMinimal() && b.z < -800)) return;
    const fz = b.z + b.d * 0.5 + 0.6;
    for (const wn of (b.win || [])) { if (wn.t >= 0 && WIN_COLS[wn.t]) drawWinQuad(b.x + wn.dx, wn.y, fz, WIN_COLS[wn.t], 13, 18, 0.8); }
  }

  function renderBackdrop() {
    const ex = state.camera.eye[0];
    const flags = QFlags();
    const behind = Math.max(600, flags.view * 0.55);
    const ahead = flags.view * 1.15;
    const zLimit = qBroke() ? -900 : -99999;
    for (const b of world3.backdrop) {
      if (b.x < ex - behind || b.x > ex + ahead) continue;
      if (b.z < zLimit) continue;
      drawBackdropTower(b);
    }
  }

  /* ================================================================== *
   * 3D menu backdrop + boot
   * ================================================================== */
  /* Legacy helper kept for API compatibility (renderer.stickman). */
  function legacyStickman(x, y, facing, gait, color, alpha, hitFlash) {
    const rig = computeRig(x, y, 0, facing > 0 ? 0 : Math.PI, 1, { run: 0.6, phase: gait || 0, air: 0, aimPitch: 0, t: 0 });
    drawCharacter(rig, "hero", { alpha: alpha === undefined ? 1 : alpha, hitFlash });
  }

  let menuCity = null;
  function renderMenuBackdrop(dt) {
    state.time += dt * 0.7;
    const t = state.time;
    const fov = 60;
    const cam = state.camera;
    cam.fov = fov; cam.up = [0, 1, 0];
    const sway = Math.sin(t * 0.14);
    cam.eye = [sway * 92, 96 + Math.sin(t * 0.23) * 12, 338 + Math.cos(t * 0.14) * 24];
    cam.target = [14 + sway * 22, 40, 0];
    const flags = QFlags();
    const far = flags.view * 0.85;
    const broke = qBroke();

    /* storm cycle: periodic lightning flash that lifts the fog and sun */
    const cyc = 10.5;
    const ci = Math.floor(t / cyc), ct = t - ci * cyc;
    const boltK = ct < 0.42 ? Math.pow(1 - ct / 0.42, 1.6) : 0;
    const mix = boltK * 0.5;
    const fog = [
      FOG_RUN[0] + (0.22 - FOG_RUN[0]) * mix,
      FOG_RUN[1] + (0.34 - FOG_RUN[1]) * mix,
      FOG_RUN[2] + (0.48 - FOG_RUN[2]) * mix
    ];
    const sun = norm3([SUN_MOON[0] + 0.5 * boltK, SUN_MOON[1] + 0.3 * boltK, SUN_MOON[2] + 0.25 * boltK]);
    setLights(cam, { sun, fog, near: 520, far });
    const canvas = document.getElementById("glCanvas");
    const aspect = canvas ? canvas.width / Math.max(1, canvas.height) : 16 / 9;
    cam.far = far; cam.aspect = aspect;

    drawSky(cam, aspect, fov);
    drawStars(cam, aspect, fov);
    drawDisc(cam, aspect, fov, 0.52, 0.58, 0.17, [0.30, 0.48, 0.62], 0.14, 16);
    drawDisc(cam, aspect, fov, 0.52, 0.58, 0.075, [0.86, 0.94, 1.0], 1.0, 16);
    drawDisc(cam, aspect, fov, 0.545, 0.565, 0.062, [0.035, 0.085, 0.125], 0.9, 16, 3690);

    /* sweeping searchlight beams from the far towers */
    if (!broke) {
      const sw1 = Math.sin(t * 0.33), sw2 = Math.sin(t * 0.27 + 2.1);
      quadN([-210, -40, -300], [-192, -40, -300], [-130 + sw1 * 120, 460, -360], [-150 + sw1 * 120, 460, -370], [0.34, 0.72, 0.95], [0, 0, 1], 0.6, 0.075 + 0.02 * Math.sin(t * 0.9));
      quadN([196, -60, -420], [214, -60, -420], [236 + sw2 * 130, 430, -470], [216 + sw2 * 130, 430, -480], [0.42, 0.78, 1.0], [0, 0, 1], 0.6, 0.06);
    }

    /* lightning bolt behind the skyline */
    if (boltK > 0.03 && !broke) {
      let s = (ci * 2654435761 + 7919) >>> 0;
      const rr = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
      const bx = -30 + rr() * 90;
      let px = bx, py = 250;
      for (let i = 0; i < 9; i += 1) {
        const nx = px + (rr() - 0.46) * 34, ny = py - 20 - rr() * 12;
        line(px, py, -520, nx, ny, -520, 0.80, 0.92, 1.0, boltK * 0.85);
        if (i % 3 === 1) line(nx, ny, -520, nx + 14 + rr() * 16, ny - 8 - rr() * 10, -520, 0.74, 0.88, 1.0, boltK * 0.5);
        px = nx; py = ny;
      }
    }

    if (!menuCity) menuCity = (world3.menuCity && world3.menuCity.length) ? world3.menuCity : buildMenuCity();
    for (const b of menuCity) {
      if (Math.abs(b.x - cam.eye[0]) > far * 1.1) continue;
      if (qBroke() && b.z < -900) continue;
      drawBackdropTower(b);
    }

    /* neon signs and billboards floating in the mid skyline */
    if (!broke) {
      const flickA = 0.72 + 0.28 * Math.sin(t * 5.1);
      const flickB = Math.sin(t * 3.7 + 1.3) > -0.75 ? 1 : 0.35;
      /* big cyan board (left, clear of the menu column) */
      boxS(-262, 158, -118, 74, 32, 5, [0.035, 0.06, 0.085], 0, 1);
      boxS(-262, 158, -114.5, 66, 25, 1.6, [0.06, 0.10, 0.13], 0, 1);
      boxS(-262, 170, -113.4, 58, 6, 1.2, CYAN, 1.7 * flickA, 0.95);
      boxS(-278, 157, -113.4, 24, 10, 1.2, [0.55, 0.98, 1.0], 1.5, 0.9);
      boxS(-249, 156, -113.4, 32, 4, 1.2, [0.9, 0.97, 1.0], 1.3, 0.8);
      boxS(-253, 148, -113.4, 40, 3, 1.2, [0.45, 0.75, 0.85], 1.1, 0.7);
      /* magenta board (right) */
      boxS(268, 176, -136, 62, 28, 5, [0.05, 0.03, 0.06], 0, 1);
      boxS(268, 184, -132.4, 52, 7, 1.4, [1.0, 0.24, 0.42], 1.8 * flickB, 0.95);
      boxS(260, 174, -132.4, 22, 8, 1.4, [1.0, 0.72, 0.84], 1.6, 0.9);
      boxS(283, 174, -132.4, 16, 8, 1.4, [1.0, 0.24, 0.42], 1.5 * flickB, 0.9);
      /* amber ticker (lower left) */
      boxS(-224, 98, -108, 92, 12, 3, [0.05, 0.045, 0.03], 0, 1);
      for (let k = 0; k < 7; k += 1) {
        const on = Math.sin(t * 1.7 - k * 0.42) > 0.15 ? 1 : 0.35;
        boxS(-263 + k * 13, 98, -106.2, 8, 5, 1.1, [1.0, 0.72, 0.30], 1.5 * on, 0.9);
      }
      /* vertical neon strips on far towers */
      const strip = 0.5 + 0.5 * Math.sin(t * 2.2);
      boxS(-342, 132, -190, 6, 110, 2, [0.30, 0.97, 1.0], 1.2 + 0.5 * strip, 0.8);
      boxS(344, 142, -200, 6, 86, 2, [1.0, 0.38, 0.52], 1.3, 0.8);
    }

    /* diorama rooftop with its own lit facade */
    const slab = { x0: -175, x1: 175, y: 0, bodyCol: [0.062, 0.098, 0.145], win: [] };
    for (let row = 0; row < 6; row += 1) {
      for (let c = 0; c < 11; c += 1) {
        const hsh = Math.sin((row * 7 + c * 13) * 12.9898) * 43758.5453;
        const rr = hsh - Math.floor(hsh);
        slab.win.push({ x: -175 + 22 + c * 30 + 8, y: -32 - row * 34, t: rr < 0.32 ? 0 : rr < 0.42 ? 1 : rr < 0.5 ? 2 : -1 });
      }
    }
    drawSegment3(slab);

    /* glowing rim strip on the rooftop front edge */
    if (!broke) {
      const rim = 0.65 + 0.25 * Math.sin(t * 1.9);
      boxS(0, 1.4, ROOF_Z + 0.8, 344, 2.0, 1.6, [0.30, 0.97, 1.0], 1.25 * rim, 0.85);
      boxS(-168, 1.6, ROOF_Z + 1.2, 8, 3.4, 2.2, [0.55, 0.98, 1.0], 1.6, 0.9);
      boxS(168, 1.6, ROOF_Z + 1.2, 8, 3.4, 2.2, [0.55, 0.98, 1.0], 1.6, 0.9);
    }

    /* drifting embers around the diorama */
    if (!broke) {
      for (let i = 0; i < 22; i += 1) {
        const h1 = Math.sin(i * 12.9898) * 43758.5453, h2 = Math.sin(i * 78.233) * 12543.123;
        const r1 = h1 - Math.floor(h1), r2 = h2 - Math.floor(h2);
        const ex = -170 + r1 * 340 + Math.sin(t * (0.3 + r2 * 0.4) + i) * 9;
        const ey = 8 + ((r2 * 110 + t * (5 + r1 * 9)) % 110);
        const ea = (0.25 + 0.55 * Math.abs(Math.sin(t * 1.4 + i * 1.7))) * (1 - ey / 130);
        boxS(ex, ey, -22 - r2 * 30, 1.5, 1.5, 1.5, r1 < 0.6 ? [0.30, 0.97, 1.0] : [1.0, 0.72, 0.35], 1.8, Math.max(0.08, ea));
      }
    }

    /* cast: hero holding the line, enemies closing in, a drone overhead */
    const bob = Math.sin(t * 1.6);
    const menuMuzzle = Math.sin(t * 3.1) > 0.95 ? 1 : 0;
    const menuHero = NS.hero3d && NS.hero3d.ready && NS.hero3d.draw({ x: -64, y: 0, z: 0, yaw: Math.PI / 2, height: 46, clip: "Idle", rate: 1, dt, hold: true });
    if (menuHero) {
      const mgd = [1, 0.05, 0];
      const mg = gunFromHand((NS.hero3d.lastHand && NS.hero3d.lastHand()) || [-60, 19, 3.2], mgd, 0.6);
      drawWeapon3(
        { gunHand: mg, handR: mg, gunDir: mgd, fwd: mgd, scale: 0.6 },
        { weapon: "ar", trim: [0.35, 0.95, 1.0] }, { weapon: "rifle", muzzle: menuMuzzle }, 1
      );
    } else {
      const heroRig = computeRig(-64, 0, 0, 0, 1, { run: 0, phase: 0, aimPitch: 0.05 + bob * 0.02, t, speed: 0.08 });
      drawCharacter(heroRig, "hero", { time: t, speed: 0.08, muzzle: menuMuzzle });
    }
    /* rusher charges forward, is pushed back, and charges again */
    const lungeK = Math.max(0, Math.sin(t * 1.25));
    const rRig = computeRig(6 + lungeK * 26, 0, 0, Math.PI, 1, { run: 0.9, phase: t * 7.2, aim: 0, t, speed: 0.9, lean: 0.14 + lungeK * 0.06 });
    drawCharacter(rRig, "rusher", { time: t, speed: 0.9 });
    const gRig = computeRig(52, 0, 0, Math.PI, 1, { run: 0.35, phase: t * 2.4, aimPitch: 0.03, t, speed: 0.3 });
    drawCharacter(gRig, "guard", { time: t, speed: 0.3, muzzle: (t % 3.4) > 3.18 ? 1 : 0 });
    const eRig = computeRig(92, 0, 0, Math.PI, 1, { run: 0.25, phase: t * 2.4 + 1.3, aimPitch: 0.0, t, speed: 0.2 });
    drawCharacter(eRig, "elite", { time: t, speed: 0.2, shield: 2, muzzle: ((t + 1.6) % 4.3) > 4.05 ? 1 : 0 });
    drawDrone3D(20, 48 + Math.sin(t * 1.8) * 4, -16, { time: t, tilt: Math.sin(t * 1.2) * 0.1, scale: 0.95 });

    /* rain streaks between the camera and the skyline */
    if (!broke) {
      for (let i = 0; i < 64; i += 1) {
        const h1 = Math.sin(i * 45.233) * 43758.5453, h2 = Math.sin(i * 91.117) * 21543.77;
        const r1 = h1 - Math.floor(h1), r2 = h2 - Math.floor(h2);
        const rx = -300 + r1 * 600;
        const rz = 40 + r2 * 250;
        const ry = 260 - ((r2 * 260 + t * (210 + r1 * 120)) % 280);
        line(rx, ry, rz, rx - 1.6, ry + 12 + r1 * 6, rz, 0.62, 0.80, 0.95, 0.16 + r1 * 0.14);
      }
    }
  }

  /* ================================================================== *
   * Loop + input plumbing
   * ================================================================== */
  function update(dt) {
    if (NS.ops) NS.ops.tick(dt);
    if (state.paused) return;
    if (state.mode === "runner" && state.running) {
      try { updateRunner(dt); }
      catch (error) {
        NS.diagnostics.recordError({
          severity: "error", category: "3d", source: "game3d.js",
          message: `3D runner update failed: ${error.message}`, detail: String(error.stack), resolution: "open"
        });
        pause3d();
      }
    } else if (state.mode === "parkour" && NS.fps3d && NS.fps3d.running) {
      try { NS.fps3d.update(dt); }
      catch (error) {
        NS.diagnostics.recordError({
          severity: "error", category: "3d", source: "fps3d.js",
          message: `3D parkour update failed: ${error.message}`, detail: String(error.stack), resolution: "open"
        });
        pause3d();
      }
    }
  }

  function render(dt) {
    state.rdt = clamp(dt || 0.016, 0.001, 0.05);
    const canvas = document.getElementById("glCanvas");
    const gl = renderer.gl;
    if (!gl || renderer.lost) return;
    /* Dynamic resolution: resize the drawing buffer when the automatic
       governor changes the effective scale (or a preset changes it). */
    const effScale = NS.engine.effectiveResolutionScale ? NS.engine.effectiveResolutionScale() : clamp(NS.engine.settings.resolutionScale, 0.5, 1.25);
    if (Math.abs((renderer.lastResScale || 0) - effScale) > 0.004) resizeGL();
    renderer.solidCap = qBroke() ? 100000 : MAX_SOLID_VERTS;
    renderer.lineCap = qBroke() ? 14000 : MAX_LINES;
    /* Single pass straight to the default framebuffer. The existing
       presets drive the shader grade inside flush() (colorGrading and
       filmGrain); MSAA comes from the WebGL2 context attributes. */
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    /* PlayCanvas can leave its cached scissor box enabled (300x150) on the
       shared context; clear it so every frame covers the full canvas. */
    gl.disable(gl.SCISSOR_TEST);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    state.camera.fov = NS.engine.settings.fov || 78;
    const aspect = canvas.width / Math.max(1, canvas.height);
    state.camera.aspect = aspect;
    const proj = m4.perspective(state.camera.fov, aspect, 1, 4000);
    const view = m4.lookAt(state.camera.eye, state.camera.target, state.camera.up);
    const mvp = m4.mul(proj, view);

    if (state.mode === "runner" && state.running) renderRunner();
    else if (state.mode === "parkour" && NS.fps3d && NS.fps3d.running) NS.fps3d.render();
    else renderMenuBackdrop(dt);

    /* Remastered 3D atmosphere: ion-storm lightning brightens the key light
       and fog for a few frames and draws a jagged bolt in the distance. */
    const settings = NS.engine.settings;
    const playing3d = (state.mode === "runner" && state.running) || (state.mode === "parkour" && NS.fps3d && NS.fps3d.running);
    if (playing3d && settings.quality !== "low" && settings.quality !== "brokepc" && settings.dynamicLights !== false) {
      state.stormNextAt -= state.rdt;
      if (state.stormNextAt <= 0) {
        state.stormNextAt = 8 + Math.random() * 9;
        state.stormFlash = 0.34;
        state.stormSeed = (Math.random() * 1e9) >>> 0;
        if (NS.audio) {
          if (NS.audio.sfxAt) NS.audio.sfxAt("thunder", state.camera.eye[0] + 300, state.camera.eye[0], { minInterval: 600 });
          else NS.audio.sfx("thunder", { minInterval: 600 });
        }
      }
      if (state.stormFlash > 0) {
        state.stormFlash = Math.max(0, state.stormFlash - state.rdt);
        const k = Math.min(1, state.stormFlash / 0.34);
        const baseFog = renderer.cam.fog;
        renderer.cam.fog = [
          baseFog[0] + (0.62 - baseFog[0]) * k * 0.75,
          baseFog[1] + (0.74 - baseFog[1]) * k * 0.75,
          baseFog[2] + (0.92 - baseFog[2]) * k * 0.75
        ];
        renderer.cam.sun = norm3([renderer.cam.sun[0] + 0.5 * k, renderer.cam.sun[1] + 0.45 * k, renderer.cam.sun[2] + 0.3 * k]);
        gl.clearColor(renderer.cam.fog[0], renderer.cam.fog[1], renderer.cam.fog[2], 1);
        /* distant jagged bolt (world space, east of the camera) */
        let s = state.stormSeed;
        const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
        let bx = state.camera.eye[0] + 420 + rnd() * 200, by = 230 + rnd() * 60, bz = -260 - rnd() * 180;
        const bolt = [];
        for (let i = 0; i < 7; i += 1) {
          bolt.push([bx, by, bz]);
          bx += (rnd() - 0.5) * 85; by -= 26 + rnd() * 28; bz += (rnd() - 0.5) * 30;
        }
        bolt.push([bx, 0, bz]);
        for (let i = 0; i < bolt.length - 1; i += 1) {
          const a = bolt[i], b = bolt[i + 1];
          line(a[0], a[1], a[2], b[0], b[1], b[2], 0.86, 0.94, 1.0, k);
          line(a[0] + 3, a[1], a[2] + 2, b[0] + 3, b[1], b[2] + 2, 0.55, 0.78, 1.0, k * 0.6);
        }
      }
    }

    flush(mvp);
  }

  function resizeGL() {
    const canvas = document.getElementById("glCanvas");
    if (!canvas) return;
    const scale = NS.engine.effectiveResolutionScale ? NS.engine.effectiveResolutionScale() : clamp(NS.engine.settings.resolutionScale, 0.5, 1.25);
    const broke = qBroke();
    /* CSS keeps the canvas full-window; the back buffer is sized from the
       effective quality scale (preset x resolution x dynamic governor). The
       size is set explicitly, so it is correct even while the stage is hidden
       behind the menu (display:none gives a zero client size). */
    const w = Math.max(broke ? 240 : 320, Math.floor(window.innerWidth * scale * 0.85));
    const h = Math.max(broke ? 160 : 240, Math.floor(window.innerHeight * scale * 0.85));
    canvas.style.width = `${window.innerWidth}px`;
    canvas.style.height = `${window.innerHeight}px`;
    /* Explicit back buffer. Both the PlayCanvas graphics device and the
       built-in renderer read canvas.width/height every frame (viewport is set
       from it in render()), so this also works while the stage is hidden. */
    canvas.width = w;
    canvas.height = h;
    renderer.lastResScale = scale;
  }

  /* ================================================================== *
   * Menu / pause / settings / records (3D)
   * ================================================================== */
  function showStage(on) {
    const stage = document.getElementById("gameStage");
    const hud = document.getElementById("hud");
    if (stage) stage.classList.toggle("hidden", !on);
    if (hud) hud.classList.toggle("hidden", !on);
    const menu = document.getElementById("menuScreen");
    if (menu && on) menu.classList.add("hidden");
  }

  /* Keep the WebGL canvas visible behind the 3D main menu so the animated
     skyline backdrop shows through; the HUD stays hidden. */
  function showMenuStage() {
    const stage = document.getElementById("gameStage");
    const hud = document.getElementById("hud");
    if (stage) stage.classList.remove("hidden");
    if (hud) hud.classList.add("hidden");
  }

  /* SKYWAY PARKOUR stage picker on the 3D main menu. Stages 4 and 5 (STORM
     GALLERY, ZERO-G KEEP) stay locked until STORY MODE is beaten in the 2D
     build. Both builds share one browser profile, so progress carries over. */
  function refreshParkourStageCards() {
    const host = document.getElementById("pkStages");
    if (!host || !NS.fps3d || !NS.fps3d.parkour) return;
    const pk = NS.fps3d.parkour;
    const stages = pk.stages;
    const rec = (NS.engine.storageGet("records3d", {}) || {}).parkour || {};
    const medals = rec.medals || {};
    host.innerHTML = stages.map((s, i) => {
      const open = pk.stageUnlocked(i);
      const m = medals[s.id];
      const tag = open ? (m ? "MEDAL " + m : "PAR " + s.par + "s") : "LOCKED";
      return `<button type="button" class="pk-stage-card${open ? "" : " locked"}" data-pk-stage="${i}" title="${open ? "Start " + s.name : "Beat STORY MODE in the 2D build to unlock " + s.name}">` +
        `<span class="pk-num">${i + 1}</span><span class="pk-name">${s.name}</span><span class="pk-tag">${tag}</span></button>`;
    }).join("");
    const note = document.getElementById("pkStagesNote");
    if (note) note.textContent = pk.storyDone() ? "BONUS STAGES OPEN" : "BEAT STORY MODE TO UNLOCK 2 BONUS STAGES";
  }

  function enterMenu() {
    if (state.mode === "runner" && state.running) window.__glitchless?.levelAbandon("runner_3d");
    if (state.mode === "parkour" && NS.fps3d && NS.fps3d.running) window.__glitchless?.levelAbandon("parkour_3d");
    state.mode = "menu";
    state.running = false;
    if (NS.fps3d) { NS.fps3d.state.running = false; NS.fps3d.state.phase = "idle"; }
    if (document.pointerLockElement && document.exitPointerLock) { try { document.exitPointerLock(); } catch (e) { /* ignore */ } }
    state.paused = false;
    showMenuStage();
    document.getElementById("menuScreen").classList.remove("hidden");
    refreshParkourStageCards();
    document.getElementById("deathScreen").classList.add("hidden");
    const pkClearMenu = document.getElementById("parkourClear");
    if (pkClearMenu) pkClearMenu.classList.add("hidden");
    document.getElementById("pauseMenu").classList.add("hidden");
    document.getElementById("settingsScreen").classList.add("hidden");
    document.getElementById("recordsScreen").classList.add("hidden");
    if (NS.audio && NS.audio.duck) NS.audio.duck(false);
    NS.audio.music("menu3d");
  }

  function pause3d() {
    /* Only an active run in the current mode can open the pause menu. This
       keeps a stale mode flag from pausing the 3D main menu. */
    const playing = (state.mode === "runner" && state.running) || (state.mode === "parkour" && NS.fps3d && NS.fps3d.running);
    if (!playing) return;
    state.paused = true;
    document.getElementById("pauseMenu").classList.remove("hidden");
    document.exitPointerLock && document.exitPointerLock();
    if (NS.audio && NS.audio.duck) NS.audio.duck(true);
    NS.audio.sfx("uiBack");
  }

  function resume3d() {
    state.paused = false;
    document.getElementById("pauseMenu").classList.add("hidden");
    if (NS.audio && NS.audio.duck) NS.audio.duck(false);
    NS.audio.unlock();
  }

  function build3dSettings() {
    const container = document.getElementById("settingsBody3d");
    if (!container) return;
    const schema = NS.engine.settingsSchema.filter((r) => !r.scope || r.scope === "both" || r.scope === "3d");
    container.innerHTML = "";
    for (const row of schema) {
      const wrap = document.createElement("div");
      wrap.className = "setting-row";
      wrap.innerHTML = `
        <div class="setting-info">
          <div class="setting-name">${row.label}</div>
          <div class="setting-desc">${row.desc || ""}</div>
        </div>
        <div class="setting-control"></div>`;
      const control = wrap.querySelector(".setting-control");
      const settings = NS.engine.settings;
      if (row.type === "action") {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "diag-btn";
        const label = row.key === "_exportSave" ? "EXPORT" : row.key === "_importSave" ? "IMPORT" : row.key === "_clearRecords" ? "CLEAR" : "RUN";
        btn.textContent = label;
        let confirmAt = 0;
        btn.addEventListener("click", () => {
          if (row.key === "_exportSave") {
            NS.diagnostics.exportBundle();
          } else if (row.key === "_importSave") {
            NS.diagnostics.open("SAVE DATA");
            NS.diagnostics.announce("SAVE DATA - paste a bundle or choose an exported file to import");
          } else if (row.key === "_clearRecords") {
            const now = Date.now();
            if (now - confirmAt < 4000) {
              const doomed = [];
              try {
                for (let i = 0; i < window.localStorage.length; i += 1) {
                  const k = window.localStorage.key(i);
                  if (k && (k.startsWith("fl3:records") || k.startsWith("fl3:lab.") || k === "fl3:checkpoint")) doomed.push(k);
                }
                for (const k of doomed) window.localStorage.removeItem(k);
              } catch (error) { /* storage unavailable */ }
              confirmAt = 0;
              NS.diagnostics.announce(`Records cleared (${doomed.length} keys) - settings untouched`);
              btn.textContent = "CLEARED";
              window.setTimeout(() => { if (btn.isConnected) btn.textContent = label; }, 4000);
            } else {
              confirmAt = now;
              btn.textContent = "CLICK AGAIN TO CONFIRM";
              window.setTimeout(() => { if (btn.isConnected) btn.textContent = label; }, 4000);
            }
          }
        });
        control.appendChild(btn);
      } else if (row.type === "bool") {
        const t = document.createElement("button");
        t.type = "button";
        t.className = `setting-toggle ${settings[row.key] ? "on" : ""}`;
        t.addEventListener("click", () => {
          NS.engine.setSetting(row.key, !settings[row.key]);
          t.classList.toggle("on", settings[row.key]);
        });
        control.appendChild(t);
      } else if (row.type === "enum") {
        const sel = document.createElement("select");
        for (const opt of row.options) {
          const o = document.createElement("option");
          o.value = String(opt);
          o.textContent = row.key === "quality" ? NS.engine.qualityDisplay(opt) : String(opt).toUpperCase();
          if (String(settings[row.key]) === String(opt)) o.selected = true;
          sel.appendChild(o);
        }
        sel.addEventListener("change", (ev) => {
          const raw = ev.target.value;
          const value = isNaN(Number(raw)) ? raw : Number(raw);
          if (row.key === "bloodMode" && value === "18+") {
            const prev = NS.engine.settings.bloodMode;
            if (prev !== "18+") {
              sel.value = prev;
              const opened = NS.engine.openAdultBloodGate(() => {
                NS.engine.setSetting("bloodMode", "18+");
                build3dSettings();
              }, () => { sel.value = prev; });
              if (!opened) sel.value = prev;
              return;
            }
          }
          /* Quality is a full preset: setSetting("quality") applies resolution,
             particles, lights, glow and grain, then the canvas resizes. */
          NS.engine.setSetting(row.key, value);
          if (row.key === "quality") { resizeGL(); build3dSettings(); }
        });
        control.appendChild(sel);
      } else if (row.type === "range") {
        control.innerHTML = `<input type="range" min="${row.min}" max="${row.max}" step="${row.step}" value="${settings[row.key]}">
          <span class="setting-value">${NS.engine.formatSettingValue(row, settings[row.key])}</span>`;
        const range = control.querySelector("input");
        range.addEventListener("input", () => {
          NS.engine.setSetting(row.key, Number(range.value));
          control.querySelector(".setting-value").textContent = NS.engine.formatSettingValue(row, Number(range.value));
          if (row.key === "resolutionScale") resizeGL();
        });
      }
      container.appendChild(wrap);
    }
  }

  function show3dRecords() {
    const body = document.getElementById("recordsBody3d");
    if (!body) return;
    const rec = NS.engine.storageGet("records3d", {}) || {};
    const pk = (rec.parkour && typeof rec.parkour === "object") ? rec.parkour : {};
    const pkTimes = pk.times || {}, pkMedals = pk.medals || {};
    const fmtT = (t) => { const v = Math.max(0, Number(t) || 0); const m = Math.floor(v / 60); const s = v - m * 60; return m + ":" + (s < 10 ? "0" : "") + s.toFixed(2); };
    const pkStages = [["rooftop", "STAGE 1 · ROOFTOP RUN"], ["crane", "STAGE 2 · CRANE YARD"], ["spire", "STAGE 3 · NEON SPIRE"], ["gallery", "STAGE 4 · STORM GALLERY (story bonus)"], ["keep", "STAGE 5 · ZERO-G KEEP (story bonus)"]];
    const pkRows = pkStages.map((row) => `<div class="rec-row"><span>${row[1]}</span><span>${pkTimes[row[0]] !== undefined ? fmtT(pkTimes[row[0]]) : "-"} · ${pkMedals[row[0]] || "-"}</span></div>`).join("");
    body.innerHTML = `
      <h3>3D SKYWAY RUNNER</h3>
      <div class="rec-row"><span>BEST SCORE</span><span>${(rec.runner3d || 0).toLocaleString()}</span></div>
      <h3>3D SKYWAY PARKOUR</h3>
      <div class="rec-row"><span>BEST SCORE</span><span>${(pk.bestScore || 0).toLocaleString()}</span></div>
      <div class="rec-row"><span>BEST COURSE TIME</span><span>${pk.bestTotal ? fmtT(pk.bestTotal) : "-"}</span></div>
      ${pkRows}
      <h3>2D CAMPAIGN</h3>
      <div class="rec-row"><span>BEST SCORE</span><span>${((NS.engine.storageGet("records", {}) || {}).best || 0).toLocaleString()}</span></div>
      <p class="menu-hint dim">Records are shared through the same browser store across both builds.</p>`;
    document.getElementById("recordsScreen").classList.remove("hidden");
  }

  /* ================================================================== *
   * Engine layer: PlayCanvas Engine 1.77.0 (local bundle) supplies the
   * WebGL2 graphics device, extension/capability detection and shared
   * context; the game submits its own batched vertex stream on that context.
   * The context is created once with antialias:false and handed to the
   * graphics device via graphicsDeviceOptions.gl (supported in 1.77.0).
   * If the bundle cannot load, the built-in raw WebGL renderer takes over
   * with no error popup.
   * ================================================================== */
  /* Verified engine: PlayCanvas Engine 1.77.0 (revision f90da0d), bundled
     locally in vendor/playcanvas.min.js so the 3D build is offline-capable
     and always uses the inspected version. No CDN request is needed. */
  const PLAYCANVAS_BUNDLE = "vendor/playcanvas.min.js";
  let pcPromise = null;

  function loadPlayCanvas() {
    if (window.pc && window.pc.Application) return Promise.resolve(true);
    if (pcPromise) return pcPromise;
    pcPromise = new Promise((resolve) => {
      let settled = false;
      const finish = (ok) => { if (settled) return; settled = true; resolve(ok); };
      try {
        const s = document.createElement("script");
        s.src = PLAYCANVAS_BUNDLE;
        s.async = true;
        const timer = window.setTimeout(() => finish(false), 5000);
        s.onload = () => {
          window.clearTimeout(timer);
          /* Accept only the verified 1.77.0 API surface; anything else keeps
             the built-in renderer so no untested engine API is called. */
          finish(!!(window.pc && window.pc.Application && /^1\.77\.0(\D|$)/.test(String(window.pc.version || ""))));
        };
        s.onerror = () => { window.clearTimeout(timer); finish(false); };
        (document.head || document.documentElement).appendChild(s);
      } catch (error) { finish(false); }
    });
    return pcPromise;
  }

  function initPlayCanvas(canvas, preGl) {
    if (!window.pc || !window.pc.Application) return null;
    let app = null;
    try {
      /* PlayCanvas 1.77.0 WebglGraphicsDevice accepts an existing context via
         graphicsDeviceOptions.gl (verified in the 1.77.0 source). Without
         preGl it creates WebGL2 first (preferWebGl2 defaults to true in
         1.77.0). We take its graphics device and shared context; the
         PlayCanvas render loop is never started because the game submits its
         own batched vertex stream. */
      const devOpts = {
        preferWebGl2: true,
        antialias: false, alpha: false, depth: true, stencil: false,
        preserveDrawingBuffer: false,
        powerPreference: qBroke() ? "low-power" : "high-performance",
        failIfMajorPerformanceCaveat: false, xrCompatible: false
      };
      if (preGl) devOpts.gl = preGl;
      app = new window.pc.Application(canvas, {
        graphicsDeviceOptions: devOpts,
        elementInput: false, keyboard: false, mouse: false, touch: false, scripts: false
      });
      const dev = app && app.graphicsDevice;
      if (!dev || !dev.gl) {
        try { if (app && app.destroy) app.destroy(); } catch (e2) { /* ignore */ }
        return null;
      }
      return app;
    } catch (error) {
      try { if (app && app.destroy) app.destroy(); } catch (e2) { /* ignore */ }
      return null;
    }
  }

  async function boot(bootInfo) {
    const canvas = document.getElementById("glCanvas");
    const bootLabel = document.getElementById("bootProgressText");
    if (bootLabel) bootLabel.textContent = "loading 3D engine (PlayCanvas 1.77.0 + WebGL2)…";
    await loadPlayCanvas();
    /* Create the WebGL2 context once, with antialias requested for
       MEDIUM/HIGH/ULTRA, then hand it to the PlayCanvas 1.77.0 graphics
       device (documented options.gl path). PlayCanvas still owns the device,
       extension detection and context lifecycle; the game reuses the same
       context. If this fails, the built-in renderer takes the context. */
    if (!renderer.createdGl && !renderer.gl) {
      const attrs = glContextAttrs();
      try {
        renderer.createdGl = canvas.getContext("webgl2", attrs) || canvas.getContext("webgl", attrs);
        renderer.createdAttrs = attrs;
      } catch (error) { renderer.createdGl = null; }
    }
    renderer.pc = initPlayCanvas(canvas, renderer.createdGl);
    resizeGL();
    window.addEventListener("resize", resizeGL);
    if (!(await initGL(canvas))) {
      document.getElementById("webglError").classList.remove("hidden");
      document.getElementById("bootLoading").classList.add("hidden");
      NS.diagnostics.recordError({
        severity: "error", category: "webgl", source: "game3d.js",
        message: "WebGL unavailable - 3D build cannot start", resolution: "open"
      });
      return;
    }

    const pcVer = (window.pc && window.pc.version) || "";
    const engineTag = renderer.pc ? `PLAYCANVAS ${pcVer || "ENGINE"} · ${renderer.api.toUpperCase()}` : `BUILT-IN ${renderer.api.toUpperCase()}`;
    document.getElementById("menuVersion").textContent = `REMAKE v${NS.engine.version} · 3D BUILD · ${engineTag}`;
    const gInfo = gradeInfo();
    NS.diagnostics.log(`3D engine: ${renderer.pc ? "PlayCanvas " + pcVer : "built-in raw renderer"} (${renderer.api}, backend=${renderer.backend}); grade=${gInfo.active ? "on" : "off"}, msaa=${gInfo.msaa || 0}x`, "info");
    /* pre-made 3D hero (CC0, assets/models/RobotExpressive.glb): loads in the
       background; the box hero stays as fallback until it is ready */
    if (NS.hero3d && NS.hero3d.load) {
      NS.hero3d.load("assets/models/RobotExpressive.glb").then((ok) => {
        const hi = ok ? NS.hero3d.info() : null;
        NS.diagnostics.log(ok ? `3D hero: RobotExpressive.glb ready (${hi.clips.length} clips, ${hi.tris} tris, ${hi.bytes} bytes)` : "3D hero model failed to load - box hero fallback stays", ok ? "info" : "warn");
      });
    }

    const bind = (id, fn) => {
      const node = document.getElementById(id);
      if (node && !node.dataset.bound) {
        node.dataset.bound = "1";
        node.addEventListener("click", (e) => { NS.audio.unlock(); fn(e); });
        node.addEventListener("mouseenter", () => NS.audio.sfx("uiHover", { minInterval: 70, key: id }));
      }
    };

    bind("btnRunner", () => { startRunner(); });
    bind("btnFps", () => { NS.fps3d.startParkour(0); });
    const pkHost = document.getElementById("pkStages");
    if (pkHost && !pkHost.dataset.bound) {
      pkHost.dataset.bound = "1";
      pkHost.addEventListener("click", (ev) => {
        const card = ev.target && ev.target.closest ? ev.target.closest("[data-pk-stage]") : null;
        if (!card) return;
        NS.audio.unlock();
        const i = Number(card.dataset.pkStage) | 0;
        const stages = NS.fps3d.parkour.stages;
        if (!NS.fps3d.parkour.stageUnlocked(i)) {
          NS.audio.sfx("uiBack");
          if (NS.profile && NS.profile.lockMessage) NS.profile.lockMessage("pk_stages");
          else NS.diagnostics.announce("LOCKED - BEAT STORY MODE TO UNLOCK " + (stages[i] ? stages[i].name : "THIS STAGE"), "warn");
          return;
        }
        NS.audio.sfx("uiAccept");
        NS.fps3d.startParkour(i);
      });
    }
    bind("btnSettings3d", () => { build3dSettings(); document.getElementById("settingsScreen").classList.remove("hidden"); });
    bind("btnSettingsClose3d", () => {
      document.getElementById("settingsScreen").classList.add("hidden");
      /* re-show the pause menu when settings were opened from pause */
      if (state.paused) document.getElementById("pauseMenu").classList.remove("hidden");
    });
    bind("btnRecords3d", show3dRecords);
    bind("btnRecordsClose3d", () => document.getElementById("recordsScreen").classList.add("hidden"));
    bind("btnDiagnostics", () => NS.diagnostics.open());
    bind("btn2D", () => { window.location.href = "index.html"; });
    bind("btnResume", resume3d);
    bind("btnPauseRestart", () => {
      document.getElementById("pauseMenu").classList.add("hidden");
      if (state.mode === "runner") startRunner();
      else if (NS.fps3d) NS.fps3d.restartStage();
    });
    bind("btnPauseSettings", () => { document.getElementById("pauseMenu").classList.add("hidden"); build3dSettings(); document.getElementById("settingsScreen").classList.remove("hidden"); });
    bind("btnPauseReport", () => window.__glitchless?.openBugReport?.());
    bind("btnQuitToMenu", enterMenu);
    bind("btnRetry", () => {
      document.getElementById("deathScreen").classList.add("hidden");
      if (state.mode === "runner") startRunner();
      else if (NS.fps3d) NS.fps3d.startParkour(NS.fps3d.state.stageIndex || 0);
    });
    bind("btnDeathMenu", enterMenu);

    /* global keys handled here (engine consumes edges once per frame) */
    window.addEventListener("keydown", (ev) => {
      if (ev.code === "Escape") {
        if (!document.getElementById("settingsScreen").classList.contains("hidden")) {
          document.getElementById("settingsScreen").classList.add("hidden");
          if (state.paused) document.getElementById("pauseMenu").classList.remove("hidden");
        } else if (state.paused) {
          resume3d();
        } else if (state.running || (NS.fps3d && NS.fps3d.running)) {
          pause3d();
        }
      }
      if (ev.code === "KeyM") {
        const muted = NS.audio.toggleMute();
        NS.diagnostics.announce(muted ? "MUTED" : "SOUND ON");
      }
      if (ev.code === "F3") {
        NS.engine.setSetting("perfOverlay", !NS.engine.settings.perfOverlay);
        document.getElementById("fpsReadout").classList.toggle("hidden", !(NS.engine.settings.perfOverlay || NS.engine.perf.showFps));
        ev.preventDefault();
      }
      if (ev.code === "F5") {
        NS.engine.setSetting("devOverlay", !NS.engine.settings.devOverlay);
        ev.preventDefault();
      }
      if (ev.code === "F4") {
        NS.diagnostics.announce("AI autopilot controls the 2D run mode - open the 2D build to use it", "warn");
        ev.preventDefault();
      }
    });

    document.getElementById("bootLoading").classList.add("hidden");
    showMenuStage();
    document.getElementById("menuScreen").classList.remove("hidden");
    refreshParkourStageCards();
    if (NS.profile && NS.profile.boot) {
      Promise.resolve(NS.profile.boot()).then(refreshParkourStageCards).catch(() => {});
    }
    NS.audio.music("menu3d");
    NS.diagnostics.log("3D build booted (WebGL" + (renderer.isGL2 ? "2" : "1") + ")", "info");

    /* main loop */
    const loop = NS.engine.makeLoop(update, render);
    loop.start();
    state.loopHandle = loop;
  }

  /* ================================================================== *
   * Public API
   * ================================================================== */
  NS.game3d = {
    version: "1.0.0",
    boot, state,
    renderer: {
      line, tri, quad, boxEdges, flush, stickman: legacyStickman,
      get lost() { return renderer.lost; },
      stats: () => ({
        verts: renderer.lastStats.verts, lines: renderer.lastStats.lines, frames: renderer.frames,
        resScale: renderer.lastResScale, solidCap: renderer.solidCap, lineCap: renderer.lineCap,
        backend: renderer.backend, api: renderer.api,
        engine: renderer.pc ? "playcanvas" : "builtin",
        hardwareScaling: renderer.pc ? 1 : null,
        grade: gradeInfo()
      }),
      engineInfo: () => {
        let gpu = null;
        let glVersion = null, glslVersion = null, webgl2Native = false, scissorOff = null, viewport = null;
        try {
          const gl = renderer.gl;
          if (gl) {
            const dbg = gl.getExtension("WEBGL_debug_renderer_info");
            if (dbg) gpu = gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL);
            glVersion = gl.getParameter(gl.VERSION);
            glslVersion = gl.getParameter(gl.SHADING_LANGUAGE_VERSION);
            webgl2Native = typeof WebGL2RenderingContext !== "undefined" && gl instanceof WebGL2RenderingContext;
            scissorOff = !gl.isEnabled(gl.SCISSOR_TEST);
            viewport = gl.getParameter(gl.VIEWPORT);
          }
        } catch (error) { gpu = null; }
        const pc = renderer.pc || null;
        const pcgl = pc && pc.graphicsDevice ? pc.graphicsDevice.gl : null;
        return {
          backend: renderer.backend, api: renderer.api, isGL2: !!renderer.isGL2,
          engine: pc ? "playcanvas" : "builtin",
          playcanvas: !!pc,
          playcanvasVersion: (window.pc && window.pc.version) || null,
          playcanvasBundle: PLAYCANVAS_BUNDLE,
          preferWebGL2: true,
          grade: gradeInfo(),
          contextAttributes: (() => {
            try {
              const a = renderer.gl && typeof renderer.gl.getContextAttributes === "function" ? renderer.gl.getContextAttributes() : null;
              return a ? { antialias: !!a.antialias, alpha: !!a.alpha, depth: !!a.depth, stencil: !!a.stencil } : null;
            } catch (error) { return null; }
          })(),
          /* Real WebGL2 checks: native context, same context as PlayCanvas,
             live GL version string, scissor state and full-canvas viewport. */
          webgl2Native,
          glVersion, glslVersion,
          sameContext: !!(pcgl && pcgl === renderer.gl),
          playcanvasGl: !!pcgl,
          scissorOff,
          viewport: viewport ? [viewport[0], viewport[1], viewport[2], viewport[3]] : null,
          gpu: gpu || "unknown",
          hardwareAccelerated: !!(gpu && !/swiftshader|software|llvmpipe|basic render/i.test(gpu)),
          vao: !!(renderer.vaoSolid && renderer.vaoLine),
          canvas: (() => { const c = document.getElementById("glCanvas"); return c ? { w: c.width, h: c.height } : null; })()
        };
      },
      inView
    },
    /* shared cast + geometry surface used by the parkour module */
    core: {
      STYLES, computeRig, drawCharacter, drawDrone3D, drawWeapon3, makeRagdoll, stepRagdoll, drawRagdoll, ik, QFlags, qBroke, qMinimal,
      geo: { boxS, obb, segBox, cylAB, quadN, triN, drawSky, drawStars, drawDisc, drawWinQuad, setLights, skyDisc: drawDisc, inView },
      colors: { CYAN, MID, GUNMETAL, WIN_COLS, FOG_RUN, SUN_MOON }
    },
    enterMenu, pause3d, resume3d,
    startRunner,
    refreshParkourStageCards,
    resizeGL,
    /* runner introspection helpers (diagnostics / tests) */
    runner: { spawn: spawnEnemy, enemies: () => enemies, ragdolls: () => ragdolls, world: world3, player: () => ({ x: player.x, y: player.y, vx: player.vx, vy: player.vy, onGround: player.onGround, hp: player.hp, maxHp: player.maxHp, armor: player.armor, gun: player.gun, mag: player.mag, reserve: player.reserve, reloading: player.reloading, facing: player.facing, meleeCd: player.meleeCd, meleeAnim: player.meleeAnim, takedownT: player.takedownT }) }
  };
})();
