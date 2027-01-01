/* ==========================================================================
   FAULTLINE: REMADE 1.0.0 - hero3d.js
   Pre-made 3D hero for SKYWAY RUNNER and SKYWAY PARKOUR (3D build only).

   Character and animations: a pre-made CC0 asset from the web
     assets/models/RobotExpressive.glb
     "RobotExpressive" by Tomas Laulhe (Quaternius), modified by Don McCurdy
     (three.js examples), CC0 1.0.
     Clips inside the file: Idle, Walking, Running, Jump, WalkJump, Punch,
     Death, Sitting, Standing, Dance, Wave, Yes, No, ThumbsUp.

   This module is a small GLB (glTF 2.0 binary) player for the raw-WebGL
   renderer in game3d.js:
     - parses the GLB (nodes, skins, meshes, materials, animations)
     - plays the clips that ship inside the GLB, with short cross-fades
     - skins on the CPU and uploads one vertex buffer per frame
     - draws with its own lit shader after game3d.flush() (same sun and fog)
   It never builds body parts and never invents a pose: every frame is a
   frame of a clip from the model file. If the file cannot load, the modes
   keep their old box fallback.

   Exposed as window.FAULTLINE.hero3d.
   ========================================================================== */
"use strict";

(function () {
  const NS = (window.FAULTLINE = window.FAULTLINE || {});

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  /* Clips that play once and hold the last frame. All others loop. */
  const ONCE = { Punch: true, Death: true, Jump: true, WalkJump: true, ThumbsUp: true, Wave: true, Yes: true, No: true };

  /* Rifle-hold arm pose. The clips ship no gun-holding arm pose, so the
     hero calls draw({ hold: true }) and the six arm bones (Shoulder,
     UpperArm, LowerArm on both sides) are set to this pose relative to
     the torso (shoulders stay at their rest turn). Legs, torso and head keep
     the clip. Solved once from the rig's rest pose with a two-bone IK:
     right glove on the rifle grip, left glove on the foregrip.
     LowerArm.R/L origin is the elbow; the glove mesh is centred 0.0153 down
     the forearm, so the hand point is the LowerArm bone moved 0.0153. */
  const HOLD = {
    "Shoulder.R": [-0.01229, 0.05306, 0.97277, 0.22529],
    "UpperArm.R": [-0.02706, 0.80483, 0.01866, 0.5926],
    "LowerArm.R": [0.20258, -0.50328, 0.74997, 0.37844],
    "Shoulder.L": [0.01145, 0.05325, 0.9762, -0.20992],
    "UpperArm.L": [0.36249, -0.61087, -0.26639, 0.65152],
    "LowerArm.L": [-0.02302, 0.481, -0.45738, 0.7476]
  };
  const GLOVE = [0, 0.0153, 0];

  /* ---- column-major mat4 helpers (same convention as glmath.js) ---- */
  function mulOff(out, o, a, ao, b, bo) {
    /* out = a * b. Safe when out and b are the same matrix at the same
       offset: column c only reads b's column c before writing it. */
    for (let c = 0; c < 4; c += 1) {
      const b0 = b[bo + c * 4], b1 = b[bo + c * 4 + 1], b2 = b[bo + c * 4 + 2], b3 = b[bo + c * 4 + 3];
      out[o + c * 4] = a[ao] * b0 + a[ao + 4] * b1 + a[ao + 8] * b2 + a[ao + 12] * b3;
      out[o + c * 4 + 1] = a[ao + 1] * b0 + a[ao + 5] * b1 + a[ao + 9] * b2 + a[ao + 13] * b3;
      out[o + c * 4 + 2] = a[ao + 2] * b0 + a[ao + 6] * b1 + a[ao + 10] * b2 + a[ao + 14] * b3;
      out[o + c * 4 + 3] = a[ao + 3] * b0 + a[ao + 7] * b1 + a[ao + 11] * b2 + a[ao + 15] * b3;
    }
  }

  /* Compose translate(t) * rotate(quat r) * scale(s) from a packed local
     block: [tx,ty,tz, qx,qy,qz,qw, sx,sy,sz]. */
  function composeOff(out, off, L, o) {
    const tx = L[o], ty = L[o + 1], tz = L[o + 2];
    const x = L[o + 3], y = L[o + 4], z = L[o + 5], w = L[o + 6];
    const sx = L[o + 7], sy = L[o + 8], sz = L[o + 9];
    const x2 = x + x, y2 = y + y, z2 = z + z;
    const xx = x * x2, xy = x * y2, xz = x * z2;
    const yy = y * y2, yz = y * z2, zz = z * z2;
    const wx = w * x2, wy = w * y2, wz = w * z2;
    out[off] = (1 - (yy + zz)) * sx; out[off + 1] = (xy + wz) * sx; out[off + 2] = (xz - wy) * sx; out[off + 3] = 0;
    out[off + 4] = (xy - wz) * sy; out[off + 5] = (1 - (xx + zz)) * sy; out[off + 6] = (yz + wx) * sy; out[off + 7] = 0;
    out[off + 8] = (xz + wy) * sz; out[off + 9] = (yz - wx) * sz; out[off + 10] = (1 - (xx + yy)) * sz; out[off + 11] = 0;
    out[off + 12] = tx; out[off + 13] = ty; out[off + 14] = tz; out[off + 15] = 1;
  }

  function qMul(a, b, out) { /* out = a * b (x, y, z, w) */
    const ax = a[0], ay = a[1], az = a[2], aw = a[3];
    const bx = b[0], by = b[1], bz = b[2], bw = b[3];
    out[0] = aw * bx + ax * bw + ay * bz - az * by;
    out[1] = aw * by - ax * bz + ay * bw + az * bx;
    out[2] = aw * bz + ax * by - ay * bx + az * bw;
    out[3] = aw * bw - ax * bx - ay * by - az * bz;
  }

  /* ---- module state ---- */
  const S = {
    ready: false, loading: null, failed: false, error: "", url: "", bytes: 0,
    nodes: [], nodeNames: [], parents: [], order: [], world: null,
    rest: null, localsA: null, localsB: null,
    skins: [], rigidNodes: [], FR: null, FJ: [], tmp16: new Float32Array(16),
    batches: [], totalVerts: 0, tris: 0, out: null,
    clips: {}, clipNames: [],
    N: new Float32Array(16), MN: new Float32Array(16), M: new Float32Array(16), ML: new Float32Array(10),
    bindHeight: 1, bindWidth: 1, bindDepth: 1,
    sample: new Float32Array(4),
    anim: { cur: "", t: 0, prev: "", prevT: 0, blend: 1 },
    pending: [], curFlash: 0,
    holdBones: [], handBone: -1, holdMix: 0, lastHand: new Float32Array(3), handOk: false,
    gl: null, prog: null, progFor: null, U: {}, A: {}, vbo: null, vboGl: null,
    lastClip: "", frames: 0, lastError: ""
  };

  /* ---- GLB parsing ---- */
  const COMP_COUNT = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };

  function readAccessor(j, bin, idx) {
    const a = j.accessors[idx];
    const bv = j.bufferViews[a.bufferView];
    const comps = COMP_COUNT[a.type] || 1;
    const ct = a.componentType;
    const bytesPer = ct === 5126 ? 4 : ct === 5123 ? 2 : ct === 5125 ? 4 : ct === 5122 ? 2 : ct === 5121 ? 1 : 1;
    const stride = bv.byteStride || comps * bytesPer;
    const base = (bv.byteOffset || 0) + (a.byteOffset || 0);
    const out = new Float32Array(a.count * comps);
    const dv = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);
    const norm = ct === 5121 ? 255 : (ct === 5123 ? 65535 : 1);
    for (let i = 0; i < a.count; i += 1) {
      const row = base + i * stride;
      for (let c = 0; c < comps; c += 1) {
        const o = row + c * bytesPer;
        let v;
        if (ct === 5126) v = dv.getFloat32(o, true);
        else if (ct === 5123) v = dv.getUint16(o, true);
        else if (ct === 5125) v = dv.getUint32(o, true);
        else if (ct === 5122) v = dv.getInt16(o, true);
        else v = dv.getUint8(o);
        out[i * comps + c] = (a.normalized && ct !== 5126) ? v / norm : v;
      }
    }
    return { data: out, comps, count: a.count };
  }

  function parseGLB(buf) {
    const dv = new DataView(buf);
    if (dv.getUint32(0, true) !== 0x46546C67) throw new Error("not a GLB file");
    if (dv.getUint32(4, true) !== 2) throw new Error("GLB version 2 required");
    const total = Math.min(dv.getUint32(8, true), buf.byteLength);
    let off = 12, json = null, bin = null;
    while (off + 8 <= total) {
      const len = dv.getUint32(off, true);
      const type = dv.getUint32(off + 4, true);
      const start = off + 8;
      if (type === 0x4E4F534A) json = JSON.parse(new TextDecoder("utf-8").decode(new Uint8Array(buf, start, len)));
      else if (type === 0x004E4942) bin = new Uint8Array(buf, start, len);
      off = start + len;
    }
    if (!json || !bin) throw new Error("GLB chunks missing");
    return { j: json, bin };
  }

  /* ---- build the runtime model from the parsed GLB ---- */
  function build(glb) {
    const j = glb.j, bin = glb.bin;
    const nodes = [];
    for (const n of (j.nodes || [])) {
      nodes.push({
        name: n.name || "",
        children: (n.children || []).slice(),
        t: n.translation ? n.translation.slice() : [0, 0, 0],
        r: n.rotation ? n.rotation.slice() : [0, 0, 0, 1],
        s: n.scale ? n.scale.slice() : [1, 1, 1],
        mesh: n.mesh === undefined ? -1 : n.mesh,
        skin: n.skin === undefined ? -1 : n.skin
      });
    }
    const parents = new Array(nodes.length).fill(-1);
    nodes.forEach((n, i) => n.children.forEach((c) => { parents[c] = i; }));
    S.nodes = nodes; S.parents = parents;
    S.nodeNames = nodes.map((n) => n.name);

    /* parent-first order (BFS from the scene roots, then any stragglers) */
    const scene = j.scenes && j.scenes[j.scene || 0];
    const roots = scene && scene.nodes ? scene.nodes.slice() : [];
    nodes.forEach((n, i) => { if (parents[i] < 0 && roots.indexOf(i) < 0) roots.push(i); });
    const order = [], seen = new Array(nodes.length).fill(false), queue = roots.slice();
    while (queue.length) {
      const i = queue.shift();
      if (i === undefined || seen[i]) continue;
      seen[i] = true; order.push(i);
      for (const c of nodes[i].children) queue.push(c);
    }
    for (let i = 0; i < nodes.length; i += 1) if (!seen[i]) order.push(i);
    S.order = order;

    S.rest = new Float32Array(nodes.length * 10);
    nodes.forEach((n, i) => {
      S.rest[i * 10] = n.t[0]; S.rest[i * 10 + 1] = n.t[1]; S.rest[i * 10 + 2] = n.t[2];
      S.rest[i * 10 + 3] = n.r[0]; S.rest[i * 10 + 4] = n.r[1]; S.rest[i * 10 + 5] = n.r[2]; S.rest[i * 10 + 6] = n.r[3];
      S.rest[i * 10 + 7] = n.s[0]; S.rest[i * 10 + 8] = n.s[1]; S.rest[i * 10 + 9] = n.s[2];
    });
    S.localsA = new Float32Array(S.rest);
    S.localsB = new Float32Array(S.rest.length);
    S.world = new Float32Array(nodes.length * 16);

    /* skins */
    S.skins = (j.skins || []).map((sk) => {
      const ibm = readAccessor(j, bin, sk.inverseBindMatrices).data;
      return { joints: sk.joints.slice(), ibm };
    });

    /* materials (glTF base colour factors are linear -> convert to display space) */
    const materials = (j.materials || []).map((m) => {
      const f = (m.pbrMetallicRoughness && m.pbrMetallicRoughness.baseColorFactor) || [0.8, 0.8, 0.8, 1];
      return { name: m.name || "mat", col: [Math.pow(f[0], 1 / 2.2), Math.pow(f[1], 1 / 2.2), Math.pow(f[2], 1 / 2.2)] };
    });
    if (!materials.length) materials.push({ name: "default", col: [0.7, 0.7, 0.7] });

    /* mesh primitives: expand indices, read positions/normals/skin data */
    const primsByMat = materials.map(() => []);
    let tris = 0;
    const rigid = {};
    nodes.forEach((n, ni) => {
      if (n.mesh < 0) return;
      const mesh = j.meshes[n.mesh];
      if (!mesh) return;
      for (const p of (mesh.primitives || [])) {
        if ((p.mode === undefined ? 4 : p.mode) !== 4) continue;
        const A = p.attributes || {};
        if (A.POSITION === undefined) continue;
        const pos = readAccessor(j, bin, A.POSITION).data;
        const nrm = A.NORMAL !== undefined ? readAccessor(j, bin, A.NORMAL).data : null;
        const idx = p.indices !== undefined ? readAccessor(j, bin, p.indices).data : null;
        const nV = pos.length / 3;
        const tCount = idx ? Math.floor(idx.length / 3) : Math.floor(nV / 3);
        const vOut = tCount * 3;
        const oPos = new Float32Array(vOut * 3);
        const oNrm = new Float32Array(vOut * 3);
        for (let k = 0; k < vOut; k += 1) {
          const src = idx ? (idx[k] | 0) : k;
          oPos[k * 3] = pos[src * 3]; oPos[k * 3 + 1] = pos[src * 3 + 1]; oPos[k * 3 + 2] = pos[src * 3 + 2];
          if (nrm) { oNrm[k * 3] = nrm[src * 3]; oNrm[k * 3 + 1] = nrm[src * 3 + 1]; oNrm[k * 3 + 2] = nrm[src * 3 + 2]; }
          else { oNrm[k * 3] = 0; oNrm[k * 3 + 1] = 1; oNrm[k * 3 + 2] = 0; }
        }
        const skinned = !!(A.JOINTS_0 && A.WEIGHTS_0 && n.skin >= 0 && S.skins[n.skin]);
        let oJ = null, oW = null;
        if (skinned) {
          const ja = readAccessor(j, bin, A.JOINTS_0).data;
          const wa = readAccessor(j, bin, A.WEIGHTS_0).data;
          const jn = S.skins[n.skin].joints.length;
          oJ = new Uint16Array(vOut * 4);
          oW = new Float32Array(vOut * 4);
          for (let k = 0; k < vOut; k += 1) {
            const src = idx ? (idx[k] | 0) : k;
            let sw = 0;
            for (let c = 0; c < 4; c += 1) {
              const jv = ja[src * 4 + c] | 0;
              oJ[k * 4 + c] = jv < jn ? jv : 0;
              const w = wa[src * 4 + c];
              oW[k * 4 + c] = w > 0 ? w : 0;
              sw += oW[k * 4 + c];
            }
            /* RobotExpressive ships hand weights that sum to as much as 1.75.
               A skin weight sum other than 1 scales the whole vertex by that
               sum each frame (the hands fly off with the hero position), so
               normalize every vertex to sum 1 like the glTF spec asks. */
            if (sw > 1e-6) { if (Math.abs(sw - 1) > 1e-4) for (let c = 0; c < 4; c += 1) oW[k * 4 + c] /= sw; }
            else oW[k * 4] = 1;
          }
        }
        const prim = { node: ni, skin: skinned ? n.skin : -1, pos: oPos, nrm: oNrm, joints: oJ, weights: oW, verts: vOut };
        const mat = p.material === undefined ? 0 : Math.min(materials.length - 1, p.material | 0);
        primsByMat[mat].push(prim);
        if (!skinned) rigid[ni] = true;
        tris += tCount;
      }
    });
    S.rigidNodes = Object.keys(rigid).map(Number);
    S.FR = new Float32Array(nodes.length * 16);
    S.FJ = S.skins.map((sk) => new Float32Array(sk.joints.length * 16));

    /* batches: one draw call per material, vertex ranges fixed at load */
    const batches = [];
    let total = 0;
    primsByMat.forEach((list, mi) => {
      if (!list.length) return;
      let count = 0;
      for (const pr of list) count += pr.verts;
      batches.push({ mat: mi, name: materials[mi].name, col: materials[mi].col, start: total, count, prims: list });
      total += count;
    });
    S.batches = batches;
    S.totalVerts = total;
    S.tris = tris;
    S.out = new Float32Array(total * 6);

    /* animations: compile every clip that targets a body node */
    S.clips = {};
    S.clipNames = [];
    for (const a of (j.animations || [])) {
      const tracks = [];
      let dur = 0;
      for (const ch of (a.channels || [])) {
        const path = ch.target && ch.target.path;
        if (path !== "translation" && path !== "rotation" && path !== "scale") continue;
        const smp = a.samplers[ch.sampler];
        if (!smp) continue;
        const times = readAccessor(j, bin, smp.input).data;
        const vals = readAccessor(j, bin, smp.output).data;
        const comps = path === "rotation" ? 4 : 3;
        const count = times.length;
        if (!count || vals.length < count * comps) continue;
        const off = path === "translation" ? 0 : (path === "rotation" ? 3 : 7);
        tracks.push({ node: ch.target.node | 0, path, off, comps, times, vals, count, interp: smp.interpolation || "LINEAR" });
        dur = Math.max(dur, times[count - 1] || 0);
      }
      if (!tracks.length) continue;
      const name = a.name || ("Clip" + S.clipNames.length);
      S.clips[name] = { name, dur: Math.max(0.05, dur), tracks, loop: !ONCE[name] };
      S.clipNames.push(name);
    }

    /* rest pose world matrices -> bind-pose bounds -> normalisation to height 1 */
    computeWorld(S.rest, S.world);
    buildNormalize();

    /* arm bones of the rifle-hold pose (the bone node has children; the
       mesh nodes with the same names are leaves) and the right forearm */
    S.holdBones = [];
    for (const nm in HOLD) {
      for (let i = 0; i < nodes.length; i += 1) {
        if (nodes[i].name === nm && nodes[i].children.length) { S.holdBones.push({ node: i, q: HOLD[nm] }); break; }
      }
    }
    S.handBone = -1;
    for (let i = 0; i < nodes.length; i += 1) {
      if (nodes[i].name === "LowerArm.R" && nodes[i].children.length) { S.handBone = i; break; }
    }
  }

  function computeWorld(locals, world) {
    for (let k = 0; k < S.order.length; k += 1) {
      const i = S.order[k], o = i * 10, w = i * 16;
      composeOff(world, w, locals, o);
      const p = S.parents[i];
      if (p >= 0) mulOff(world, w, world, p * 16, world, w);
    }
  }

  function restJointMatrices() {
    return S.skins.map((sk) => {
      const out = new Float32Array(sk.joints.length * 16);
      for (let j = 0; j < sk.joints.length; j += 1) mulOff(out, j * 16, S.world, sk.joints[j] * 16, sk.ibm, j * 16);
      return out;
    });
  }

  /* Character space after this: feet on y = 0, body centred in x/z, total
     height 1. Every draw scales that unit model to the mode's hero height. */
  function buildNormalize() {
    const rj = restJointMatrices();
    let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    const put = (x, y, z) => {
      if (x < minX) minX = x; if (y < minY) minY = y; if (z < minZ) minZ = z;
      if (x > maxX) maxX = x; if (y > maxY) maxY = y; if (z > maxZ) maxZ = z;
    };
    for (const b of S.batches) {
      for (const pr of b.prims) {
        const P = pr.pos;
        if (pr.skin < 0) {
          const m = S.world, mo = pr.node * 16;
          for (let k = 0; k < pr.verts; k += 1) {
            const x = P[k * 3], y = P[k * 3 + 1], z = P[k * 3 + 2];
            put(m[mo] * x + m[mo + 4] * y + m[mo + 8] * z + m[mo + 12],
              m[mo + 1] * x + m[mo + 5] * y + m[mo + 9] * z + m[mo + 13],
              m[mo + 2] * x + m[mo + 6] * y + m[mo + 10] * z + m[mo + 14]);
          }
        } else {
          const jm = rj[pr.skin], J = pr.joints, W = pr.weights;
          for (let k = 0; k < pr.verts; k += 1) {
            const x = P[k * 3], y = P[k * 3 + 1], z = P[k * 3 + 2];
            let px = 0, py = 0, pz = 0;
            for (let c = 0; c < 4; c += 1) {
              const w = W[k * 4 + c];
              if (!w) continue;
              const mo = J[k * 4 + c] * 16;
              px += w * (jm[mo] * x + jm[mo + 4] * y + jm[mo + 8] * z + jm[mo + 12]);
              py += w * (jm[mo + 1] * x + jm[mo + 5] * y + jm[mo + 9] * z + jm[mo + 13]);
              pz += w * (jm[mo + 2] * x + jm[mo + 6] * y + jm[mo + 10] * z + jm[mo + 14]);
            }
            put(px, py, pz);
          }
        }
      }
    }
    if (!isFinite(minY) || !isFinite(maxY)) { minX = -1; maxX = 1; minY = -1; maxY = 1; minZ = -1; maxZ = 1; }
    const h = (maxY - minY) || 1;
    const cx = (minX + maxX) * 0.5, cz = (minZ + maxZ) * 0.5;
    const k = 1 / h;
    const N = S.N;
    N[0] = k; N[1] = 0; N[2] = 0; N[3] = 0;
    N[4] = 0; N[5] = k; N[6] = 0; N[7] = 0;
    N[8] = 0; N[9] = 0; N[10] = k; N[11] = 0;
    N[12] = -cx * k; N[13] = -minY * k; N[14] = -cz * k; N[15] = 1;
    S.bindHeight = h; S.bindWidth = maxX - minX; S.bindDepth = maxZ - minZ;
  }

  /* ---- animation sampling ---- */
  function sampleTrack(tr, t) {
    const out = S.sample;
    const times = tr.times, vals = tr.vals, n = tr.count, c = tr.comps;
    if (n <= 1) { for (let k = 0; k < c; k += 1) out[k] = vals[k]; return out; }
    const last = (n - 1) * c;
    if (t <= times[0]) { for (let k = 0; k < c; k += 1) out[k] = vals[k]; return out; }
    if (t >= times[n - 1]) { for (let k = 0; k < c; k += 1) out[k] = vals[last + k]; return out; }
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (times[mid] <= t) lo = mid; else hi = mid;
    }
    const t0 = times[lo], t1 = times[hi];
    const f = t1 > t0 ? (t - t0) / (t1 - t0) : 0;
    const a = lo * c, b = hi * c;
    if (c === 4) {
      /* shortest-arc quaternion blend */
      let d = 0;
      for (let k = 0; k < 4; k += 1) d += vals[a + k] * vals[b + k];
      const sgn = d < 0 ? -1 : 1;
      for (let k = 0; k < 4; k += 1) out[k] = vals[a + k] + (vals[b + k] * sgn - vals[a + k]) * f;
    } else {
      for (let k = 0; k < c; k += 1) out[k] = vals[a + k] + (vals[b + k] - vals[a + k]) * f;
    }
    return out;
  }

  /* dst = rest pose + clip tracks at time t (absolute clip time) */
  function applyClip(dst, name, t) {
    dst.set(S.rest);
    const clip = S.clips[name];
    if (!clip) return 0;
    let tt = t;
    if (clip.loop) tt = ((t % clip.dur) + clip.dur) % clip.dur;
    else tt = Math.min(Math.max(t, 0), clip.dur);
    const tracks = clip.tracks;
    for (let i = 0; i < tracks.length; i += 1) {
      const tr = tracks[i];
      const o = tr.node * 10 + tr.off;
      if (o < 0 || o + tr.comps > dst.length) continue;
      const v = sampleTrack(tr, tt);
      for (let c = 0; c < tr.comps; c += 1) dst[o + c] = v[c];
      if (tr.comps === 4) {
        const l = Math.hypot(dst[o], dst[o + 1], dst[o + 2], dst[o + 3]) || 1;
        dst[o] /= l; dst[o + 1] /= l; dst[o + 2] /= l; dst[o + 3] /= l;
      }
    }
    return clip.dur;
  }

  /* a = lerp(b, a, k) for every node: translation, nlerp rotation, scale */
  function blendLocals(a, b, k) {
    const n = S.nodes.length;
    for (let i = 0; i < n; i += 1) {
      const o = i * 10;
      for (let c = 0; c < 3; c += 1) a[o + c] = b[o + c] + (a[o + c] - b[o + c]) * k;
      let x = b[o + 3] + (a[o + 3] - b[o + 3]) * k;
      let y = b[o + 4] + (a[o + 4] - b[o + 4]) * k;
      let z = b[o + 5] + (a[o + 5] - b[o + 5]) * k;
      let w = b[o + 6] + (a[o + 6] - b[o + 6]) * k;
      const l = Math.hypot(x, y, z, w) || 1;
      a[o + 3] = x / l; a[o + 4] = y / l; a[o + 5] = z / l; a[o + 6] = w / l;
      for (let c = 7; c < 10; c += 1) a[o + c] = b[o + c] + (a[o + c] - b[o + c]) * k;
    }
  }

  /* ---- shader + GL resources ---- */
  const VS_SRC = "attribute vec3 aPos; attribute vec3 aNorm; uniform mat4 uMVP; varying vec3 vN; varying vec3 vW;" +
    "void main() { vN = aNorm; vW = aPos; gl_Position = uMVP * vec4(aPos, 1.0); }";
  const FS_SRC = "precision mediump float; varying vec3 vN; varying vec3 vW;" +
    "uniform vec3 uCam; uniform vec3 uSun; uniform vec3 uFogCol; uniform float uFogNear; uniform float uFogFar; uniform vec3 uBase; uniform float uFlash;" +
    "void main() {" +
    " vec3 n = normalize(vN); vec3 V = normalize(uCam - vW);" +
    " float ndl = max(dot(n, uSun), 0.0);" +
    " float sky = n.y * 0.5 + 0.5; float hemi = mix(0.46, 0.90, sky);" +
    " vec3 base = mix(uBase, vec3(1.0), clamp(uFlash, 0.0, 1.0) * 0.7);" +
    " vec3 lit = base * (hemi * 0.78 + ndl * 1.05);" +
    " float rim = pow(1.0 - max(dot(n, V), 0.0), 2.6);" +
    " lit += vec3(0.32, 0.56, 0.78) * rim * (0.35 + 0.45 * sky);" +
    " lit += vec3(0.17, 0.22, 0.29) * max(-n.y, 0.0);" +
    " vec3 H = normalize(V + uSun); float gloss = pow(max(dot(n, H), 0.0), 42.0);" +
    " lit += vec3(0.42, 0.68, 0.92) * gloss * 0.22;" +
    " vec3 col = mix(lit, base, 0.16);" +
    " float d = length(uCam - vW);" +
    " float fog = clamp((d - uFogNear) / max(uFogFar - uFogNear, 0.001), 0.0, 1.0);" +
    " fog = fog * fog * (3.0 - 2.0 * fog);" +
    " col = mix(col, uFogCol, fog);" +
    " gl_FragColor = vec4(col, 1.0);" +
    "}";

  function ensureGL(gl, renderer) {
    if (S.prog && S.gl === gl && S.progFor === renderer.program) return true;
    S.prog = null;
    const compile = (type, src) => {
      const sh = gl.createShader(type);
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        S.lastError = "shader: " + (gl.getShaderInfoLog(sh) || "compile failed");
        return null;
      }
      return sh;
    };
    const vs = compile(gl.VERTEX_SHADER, VS_SRC), fs = compile(gl.FRAGMENT_SHADER, FS_SRC);
    if (!vs || !fs) return false;
    const prog = gl.createProgram();
    gl.attachShader(prog, vs); gl.attachShader(prog, fs); gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      S.lastError = "program: " + (gl.getProgramInfoLog(prog) || "link failed");
      return false;
    }
    S.prog = prog; S.gl = gl; S.progFor = renderer.program;
    S.U = {
      mvp: gl.getUniformLocation(prog, "uMVP"), cam: gl.getUniformLocation(prog, "uCam"),
      sun: gl.getUniformLocation(prog, "uSun"), fogCol: gl.getUniformLocation(prog, "uFogCol"),
      fogNear: gl.getUniformLocation(prog, "uFogNear"), fogFar: gl.getUniformLocation(prog, "uFogFar"),
      base: gl.getUniformLocation(prog, "uBase"), flash: gl.getUniformLocation(prog, "uFlash")
    };
    S.A = { pos: gl.getAttribLocation(prog, "aPos"), norm: gl.getAttribLocation(prog, "aNorm") };
    if (!S.vbo || S.vboGl !== gl) { S.vbo = gl.createBuffer(); S.vboGl = gl; }
    return true;
  }

  /* Blend the arm bones of a sampled pose toward the rifle-hold pose. */
  function applyHold(locals, k) {
    for (let i = 0; i < S.holdBones.length; i += 1) {
      const hb = S.holdBones[i], o = hb.node * 10 + 3, q = hb.q;
      if (k >= 1) {
        locals[o] = q[0]; locals[o + 1] = q[1]; locals[o + 2] = q[2]; locals[o + 3] = q[3];
      } else {
        let x = locals[o], y = locals[o + 1], z = locals[o + 2], w = locals[o + 3];
        const d = x * q[0] + y * q[1] + z * q[2] + w * q[3];
        const sg = d < 0 ? -1 : 1;
        x += (q[0] * sg - x) * k; y += (q[1] * sg - y) * k; z += (q[2] * sg - z) * k; w += (q[3] * sg - w) * k;
        const l = Math.hypot(x, y, z, w) || 1;
        locals[o] = x / l; locals[o + 1] = y / l; locals[o + 2] = z / l; locals[o + 3] = w / l;
      }
    }
  }

  /* ---- one hero pose: clip -> hold pose -> world matrices (no GL) ----
     Runs when the hero is queued (draw), so the caller can read the right
     glove position (lastHand) before the frame is flushed. */
  function prepare(spec) {
    const dt = clamp(spec.dt === undefined ? 0.016 : spec.dt, 0, 0.05);
    const rate = spec.rate === undefined ? 1 : spec.rate;
    const name = S.clips[spec.clip] ? spec.clip : (S.clips.Idle ? "Idle" : S.clipNames[0]);
    const anim = S.anim;
    if (anim.cur !== name) {
      if (anim.cur && S.clips[anim.cur]) { anim.prev = anim.cur; anim.prevT = anim.t; anim.blend = 0; }
      anim.cur = name; anim.t = 0;
      if (!anim.prev) anim.blend = 1;
    } else if (spec.restart) {
      anim.t = 0; anim.prev = ""; anim.blend = 1;
    }
    anim.blend = Math.min(1, anim.blend + dt / 0.16);
    anim.t += dt * rate;
    applyClip(S.localsA, anim.cur, anim.t);
    if (anim.prev && S.clips[anim.prev] && anim.blend < 1) {
      applyClip(S.localsB, anim.prev, anim.prevT);
      const k = anim.blend * anim.blend * (3 - 2 * anim.blend);
      blendLocals(S.localsA, S.localsB, k);
    } else anim.prev = "";
    S.lastClip = anim.cur;

    /* rifle-hold arms fade in and out (hero3d.draw spec.hold) */
    S.holdMix = clamp(S.holdMix + (spec.hold ? dt : -dt) / 0.12, 0, 1);
    if (S.holdMix > 0) applyHold(S.localsA, S.holdMix * S.holdMix * (3 - 2 * S.holdMix));

    /* world matrices of every node for this frame */
    const world = new Float32Array(S.nodes.length * 16);
    computeWorld(S.localsA, world);

    /* model matrix: T(x,y,z) * Ry(turn) * Rz(roll) * Rx(lean) * S(height).
       The GLB's robot faces its own +Z; the game's yaw convention has
       forward = (sin yaw, 0, -cos yaw), so the model turn is PI - yaw. */
    const yaw = Math.PI - (spec.yaw || 0), roll = spec.roll || 0, lean = spec.lean || 0;
    const qy = [0, Math.sin(yaw * 0.5), 0, Math.cos(yaw * 0.5)];
    const qz = [0, 0, Math.sin(roll * 0.5), Math.cos(roll * 0.5)];
    const qx = [Math.sin(lean * 0.5), 0, 0, Math.cos(lean * 0.5)];
    const q1 = [0, 0, 0, 1], q2 = [0, 0, 0, 1];
    qMul(qy, qz, q1); qMul(q1, qx, q2);
    const height = spec.height === undefined ? 46 : spec.height;
    const L = S.ML;
    L[0] = spec.x || 0; L[1] = spec.y || 0; L[2] = spec.z || 0;
    L[3] = q2[0]; L[4] = q2[1]; L[5] = q2[2]; L[6] = q2[3];
    L[7] = height; L[8] = height; L[9] = height;
    composeOff(S.M, 0, L, 0);
    const mn = new Float32Array(16);
    mulOff(mn, 0, S.M, 0, S.N, 0);

    /* right glove centre in game world space (anchor for the held gun) */
    S.handOk = false;
    if (S.handBone >= 0) {
      const o = S.handBone * 16;
      const hx = world[o] * GLOVE[0] + world[o + 4] * GLOVE[1] + world[o + 8] * GLOVE[2] + world[o + 12];
      const hy = world[o + 1] * GLOVE[0] + world[o + 5] * GLOVE[1] + world[o + 9] * GLOVE[2] + world[o + 13];
      const hz = world[o + 2] * GLOVE[0] + world[o + 6] * GLOVE[1] + world[o + 10] * GLOVE[2] + world[o + 14];
      S.lastHand[0] = mn[0] * hx + mn[4] * hy + mn[8] * hz + mn[12];
      S.lastHand[1] = mn[1] * hx + mn[5] * hy + mn[9] * hz + mn[13];
      S.lastHand[2] = mn[2] * hx + mn[6] * hy + mn[10] * hz + mn[14];
      S.handOk = isFinite(S.lastHand[0]) && isFinite(S.lastHand[1]) && isFinite(S.lastHand[2]);
    }
    return { spec, world, mn };
  }

  /* ---- one hero draw: CPU skinning -> GPU buffer -> draw ---- */
  function drawFrame(frame, mvp, renderer) {
    const gl = renderer.gl;
    if (!gl || renderer.lost) return;
    if (!ensureGL(gl, renderer)) return;
    const spec = frame.spec, world = frame.world, MN = frame.mn;

    /* rigid parts: MN * node world; skinned parts: MN * joint world * inverse bind */
    const FR = S.FR;
    for (let i = 0; i < S.rigidNodes.length; i += 1) {
      const ni = S.rigidNodes[i];
      mulOff(FR, ni * 16, MN, 0, world, ni * 16);
    }
    for (let si = 0; si < S.skins.length; si += 1) {
      const sk = S.skins[si], outJ = S.FJ[si], tmp = S.tmp16;
      for (let j = 0; j < sk.joints.length; j += 1) {
        mulOff(tmp, 0, MN, 0, world, sk.joints[j] * 16);
        mulOff(outJ, j * 16, tmp, 0, sk.ibm, j * 16);
      }
    }

    /* emit: positions + normals for every vertex, material by material */
    const out = S.out;
    let v = 0;
    for (let bi = 0; bi < S.batches.length; bi += 1) {
      const prims = S.batches[bi].prims;
      for (let pi = 0; pi < prims.length; pi += 1) {
        const pr = prims[pi];
        const P = pr.pos, Nn = pr.nrm, n = pr.verts;
        if (pr.skin < 0) {
          const m = FR, mo = pr.node * 16;
          for (let k = 0; k < n; k += 1) {
            const x = P[k * 3], y = P[k * 3 + 1], z = P[k * 3 + 2];
            const ax = Nn[k * 3], ay = Nn[k * 3 + 1], az = Nn[k * 3 + 2];
            let nx = m[mo] * ax + m[mo + 4] * ay + m[mo + 8] * az;
            let ny = m[mo + 1] * ax + m[mo + 5] * ay + m[mo + 9] * az;
            let nz = m[mo + 2] * ax + m[mo + 6] * ay + m[mo + 10] * az;
            const nl = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
            const o = v * 6;
            out[o] = m[mo] * x + m[mo + 4] * y + m[mo + 8] * z + m[mo + 12];
            out[o + 1] = m[mo + 1] * x + m[mo + 5] * y + m[mo + 9] * z + m[mo + 13];
            out[o + 2] = m[mo + 2] * x + m[mo + 6] * y + m[mo + 10] * z + m[mo + 14];
            out[o + 3] = nx / nl; out[o + 4] = ny / nl; out[o + 5] = nz / nl;
            v += 1;
          }
        } else {
          const J = pr.joints, W = pr.weights, jm = S.FJ[pr.skin];
          for (let k = 0; k < n; k += 1) {
            const x = P[k * 3], y = P[k * 3 + 1], z = P[k * 3 + 2];
            const ax = Nn[k * 3], ay = Nn[k * 3 + 1], az = Nn[k * 3 + 2];
            let px = 0, py = 0, pz = 0, tx = 0, ty = 0, tz = 0;
            for (let c = 0; c < 4; c += 1) {
              const w = W[k * 4 + c];
              if (!w) continue;
              const mo = J[k * 4 + c] * 16;
              px += w * (jm[mo] * x + jm[mo + 4] * y + jm[mo + 8] * z + jm[mo + 12]);
              py += w * (jm[mo + 1] * x + jm[mo + 5] * y + jm[mo + 9] * z + jm[mo + 13]);
              pz += w * (jm[mo + 2] * x + jm[mo + 6] * y + jm[mo + 10] * z + jm[mo + 14]);
              tx += w * (jm[mo] * ax + jm[mo + 4] * ay + jm[mo + 8] * az);
              ty += w * (jm[mo + 1] * ax + jm[mo + 5] * ay + jm[mo + 9] * az);
              tz += w * (jm[mo + 2] * ax + jm[mo + 6] * ay + jm[mo + 10] * az);
            }
            const nl = Math.sqrt(tx * tx + ty * ty + tz * tz) || 1;
            const o = v * 6;
            out[o] = px; out[o + 1] = py; out[o + 2] = pz;
            out[o + 3] = tx / nl; out[o + 4] = ty / nl; out[o + 5] = tz / nl;
            v += 1;
          }
        }
      }
    }

    /* draw after the scene batch: same sun, fog and depth buffer */
    gl.useProgram(S.prog);
    gl.uniformMatrix4fv(S.U.mvp, false, mvp);
    const c = renderer.cam;
    gl.uniform3fv(S.U.cam, c.eye);
    gl.uniform3fv(S.U.sun, c.sun);
    gl.uniform3fv(S.U.fogCol, c.fog);
    gl.uniform1f(S.U.fogNear, c.fogNear);
    gl.uniform1f(S.U.fogFar, c.fogFar);
    gl.uniform1f(S.U.flash, clamp(spec.hitFlash || 0, 0, 1));
    gl.bindBuffer(gl.ARRAY_BUFFER, S.vbo);
    gl.bufferData(gl.ARRAY_BUFFER, out.subarray(0, S.totalVerts * 6), gl.DYNAMIC_DRAW);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.enableVertexAttribArray(S.A.pos);
    gl.enableVertexAttribArray(S.A.norm);
    gl.vertexAttribPointer(S.A.pos, 3, gl.FLOAT, false, 24, 0);
    gl.vertexAttribPointer(S.A.norm, 3, gl.FLOAT, false, 24, 12);
    for (let bi = 0; bi < S.batches.length; bi += 1) {
      const b = S.batches[bi];
      gl.uniform3f(S.U.base, b.col[0], b.col[1], b.col[2]);
      gl.drawArrays(gl.TRIANGLES, b.start, b.count);
    }
    gl.disableVertexAttribArray(S.A.pos);
    gl.disableVertexAttribArray(S.A.norm);
    /* give the frame back to the scene program for the next flush() */
    gl.useProgram(renderer.program || null);
    S.frames += 1;
  }

  /* ---- public API ---- */
  function load(url) {
    if (S.ready) return Promise.resolve(true);
    if (S.loading) return S.loading;
    S.url = url;
    S.loading = fetch(url, { cache: "force-cache" })
      .then((r) => { if (!r.ok) throw new Error("HTTP " + r.status); return r.arrayBuffer(); })
      .then((buf) => {
        S.bytes = buf.byteLength;
        const glb = parseGLB(buf);
        build(glb);
        S.ready = true; S.failed = false; S.loading = null; S.error = "";
        return true;
      })
      .catch((err) => {
        S.failed = true; S.loading = null; S.ready = false;
        S.error = String(err && err.message ? err.message : err);
        if (NS.diagnostics && NS.diagnostics.recordError) {
          NS.diagnostics.recordError({ severity: "warning", category: "asset", source: "hero3d.js", message: "hero model load failed: " + S.error, detail: S.url });
        }
        return false;
      });
    return S.loading;
  }

  /* Queue the hero for this frame. Returns true when the model will draw
     (the caller then skips its box fallback). */
  function draw(spec) {
    if (!S.ready || !S.batches.length || !spec) return false;
    S.curFlash = spec.hitFlash || 0;
    S.pending.push(prepare(spec));
    return true;
  }

  /* Right glove centre of the last queued hero, in game world space. */
  function lastHand() {
    return S.handOk ? [S.lastHand[0], S.lastHand[1], S.lastHand[2]] : null;
  }

  /* Called at the end of game3d.flush(mvp): draws every queued model. */
  function flush(mvp, renderer) {
    if (!S.ready || !S.pending.length || !renderer || !renderer.gl) { S.pending.length = 0; return; }
    for (let i = 0; i < S.pending.length; i += 1) drawFrame(S.pending[i], mvp, renderer);
    S.pending.length = 0;
  }

  function reset() {
    S.anim.cur = ""; S.anim.t = 0; S.anim.prev = ""; S.anim.prevT = 0; S.anim.blend = 1;
    S.pending.length = 0; S.lastClip = ""; S.holdMix = 0; S.handOk = false;
  }

  function info() {
    const durations = {};
    S.clipNames.forEach((n) => { durations[n] = Math.round(S.clips[n].dur * 100) / 100; });
    return {
      ready: S.ready, failed: S.failed, error: S.error || S.lastError, url: S.url, bytes: S.bytes,
      clips: S.clipNames.slice(), durations, verts: S.totalVerts, tris: S.tris,
      batches: S.batches.map((b) => b.name + ":" + b.col.map((c) => Math.round(c * 100) / 100).join("/")),
      ranges: (() => {
        const out = [];
        for (const b of S.batches) {
          let v = b.start;
          for (const p of b.prims) { out.push([b.name, S.nodeNames[p.node], p.skin, v, p.verts]); v += p.verts; }
        }
        return out;
      })(),
      bindHeight: S.bindHeight, frames: S.frames, clip: S.lastClip, animT: S.anim.t
    };
  }

  /* Diagnostics helper: pose the rig with one clip at time t and report the
     character-space reach (feet at y=0, height 1) of every primitive. A
     healthy clip stays inside about -0.9..0.9 on x/z and 0..1.4 on y. */
  function probe(clip, t) {
    if (!S.ready) return null;
    applyClip(S.localsA, S.clips[clip] ? clip : "Idle", t || 0);
    computeWorld(S.localsA, S.world);
    const MN = S.N, FR = S.FR, world = S.world;
    for (let i = 0; i < S.rigidNodes.length; i += 1) {
      const ni = S.rigidNodes[i];
      mulOff(FR, ni * 16, MN, 0, world, ni * 16);
    }
    for (let si = 0; si < S.skins.length; si += 1) {
      const sk = S.skins[si], outJ = S.FJ[si], tmp = S.tmp16;
      for (let j = 0; j < sk.joints.length; j += 1) {
        mulOff(tmp, 0, MN, 0, world, sk.joints[j] * 16);
        mulOff(outJ, j * 16, tmp, 0, sk.ibm, j * 16);
      }
    }
    const rows = [];
    for (let bi = 0; bi < S.batches.length; bi += 1) {
      const b = S.batches[bi];
      for (let pi = 0; pi < b.prims.length; pi += 1) {
        const pr = b.prims[pi], P = pr.pos;
        let reach = 0, at = [0, 0, 0], nan = 0;
        for (let k = 0; k < pr.verts; k += 1) {
          const x = P[k * 3], y = P[k * 3 + 1], z = P[k * 3 + 2];
          let px = 0, py = 0, pz = 0;
          if (pr.skin < 0) {
            const m = FR, mo = pr.node * 16;
            px = m[mo] * x + m[mo + 4] * y + m[mo + 8] * z + m[mo + 12];
            py = m[mo + 1] * x + m[mo + 5] * y + m[mo + 9] * z + m[mo + 13];
            pz = m[mo + 2] * x + m[mo + 6] * y + m[mo + 10] * z + m[mo + 14];
          } else {
            const J = pr.joints, W = pr.weights, jm = S.FJ[pr.skin];
            for (let c = 0; c < 4; c += 1) {
              const w = W[k * 4 + c];
              if (!w) continue;
              const mo = J[k * 4 + c] * 16;
              px += w * (jm[mo] * x + jm[mo + 4] * y + jm[mo + 8] * z + jm[mo + 12]);
              py += w * (jm[mo + 1] * x + jm[mo + 5] * y + jm[mo + 9] * z + jm[mo + 13]);
              pz += w * (jm[mo + 2] * x + jm[mo + 6] * y + jm[mo + 10] * z + jm[mo + 14]);
            }
          }
          if (!isFinite(px) || !isFinite(py) || !isFinite(pz)) { nan += 1; continue; }
          const r = Math.max(Math.abs(px), Math.abs(pz), Math.abs(py - 0.5) + 0.5);
          if (r > reach) { reach = r; at = [Math.round(px * 100) / 100, Math.round(py * 100) / 100, Math.round(pz * 100) / 100]; }
        }
        rows.push({ node: S.nodeNames[pr.node], mat: b.name, skin: pr.skin, verts: pr.verts, reach: Math.round(reach * 100) / 100, at, nan });
      }
    }
    return rows;
  }

  NS.hero3d = { version: "1.0.0", load, draw, flush, lastHand, reset, info, probe, get ready() { return S.ready; }, get failed() { return S.failed; } };
})();
