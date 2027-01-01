/* ==========================================================================
   FAULTLINE: REMADE 1.0.0 - glmath.js
   Minimal 3D math for the raw-WebGL builds: vec3 helpers plus mat4
   identity / multiply / perspective / lookAt / translate / rotateX,Y,Z
   and a ray-plane helper. Column-major (WebGL convention).
   Exposed as window.FAULTLINE.glmath.
   ========================================================================== */
"use strict";

(function () {
  const NS = (window.FAULTLINE = window.FAULTLINE || {});

  const v3 = {
    create: (x, y, z) => [x || 0, y || 0, z || 0],
    add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
    sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
    scale: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
    dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
    cross: (a, b) => [
      a[1] * b[2] - a[2] * b[1],
      a[2] * b[0] - a[0] * b[2],
      a[0] * b[1] - a[1] * b[0]
    ],
    len: (a) => Math.hypot(a[0], a[1], a[2]),
    norm: (a) => {
      const l = Math.hypot(a[0], a[1], a[2]) || 1;
      return [a[0] / l, a[1] / l, a[2] / l];
    },
    lerp: (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
  };

  const m4 = {
    identity: () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],

    mul(a, b) {
      const out = new Array(16);
      for (let c = 0; c < 4; c += 1) {
        for (let r = 0; r < 4; r += 1) {
          out[c * 4 + r] =
            a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
        }
      }
      return out;
    },

    perspective(fovyDeg, aspect, near, far) {
      const f = 1 / Math.tan(fovyDeg * Math.PI / 360);
      const nf = 1 / (near - far);
      return [
        f / aspect, 0, 0, 0,
        0, f, 0, 0,
        0, 0, (far + near) * nf, -1,
        0, 0, 2 * far * near * nf, 0
      ];
    },

    lookAt(eye, target, up) {
      const z = v3.norm(v3.sub(eye, target));
      let x = v3.cross(up, z);
      if (v3.len(x) < 1e-6) x = [1, 0, 0];
      x = v3.norm(x);
      const y = v3.cross(z, x);
      return [
        x[0], y[0], z[0], 0,
        x[1], y[1], z[1], 0,
        x[2], y[2], z[2], 0,
        -v3.dot(x, eye), -v3.dot(y, eye), -v3.dot(z, eye), 1
      ];
    },

    translate(m, x, y, z) {
      const t = m4.identity();
      t[12] = x; t[13] = y; t[14] = z;
      return m4.mul(m, t);
    },

    rotateX(m, deg) {
      const r = deg * Math.PI / 180;
      const c = Math.cos(r), s = Math.sin(r);
      const rx = [1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1];
      return m4.mul(m, rx);
    },
    rotateY(m, deg) {
      const r = deg * Math.PI / 180;
      const c = Math.cos(r), s = Math.sin(r);
      const ry = [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1];
      return m4.mul(m, ry);
    },
    rotateZ(m, deg) {
      const r = deg * Math.PI / 180;
      const c = Math.cos(r), s = Math.sin(r);
      const rz = [c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
      return m4.mul(m, rz);
    },

    transformPoint(m, p) {
      const x = p[0], y = p[1], z = p[2];
      const w = m[3] * x + m[7] * y + m[11] * z + m[15] || 1;
      return [
        (m[0] * x + m[4] * y + m[8] * z + m[12]) / w,
        (m[1] * x + m[5] * y + m[9] * z + m[13]) / w,
        (m[2] * x + m[6] * y + m[10] * z + m[14]) / w
      ];
    }
  };

  /* Ray from screen coords through a perspective camera to a z-constant plane. */
  function rayToPlane(camera, screenX, screenY, viewW, viewH, planePoint, planeNormal) {
    const fov = camera.fov;
    const aspect = viewW / viewH;
    const tanY = Math.tan(fov * Math.PI / 360);
    const ndcX = (screenX / viewW) * 2 - 1;
    const ndcY = 1 - (screenY / viewH) * 2;
    /* camera basis */
    const fwd = v3.norm(v3.sub(camera.target, camera.eye));
    const right = v3.norm(v3.cross(fwd, camera.up));
    const up = v3.cross(right, fwd);
    const dir = v3.norm(v3.add(
      v3.add(v3.scale(right, ndcX * tanY * aspect), v3.scale(up, ndcY * tanY)),
      fwd
    ));
    const denom = v3.dot(dir, planeNormal);
    if (Math.abs(denom) < 1e-6) return null;
    const t = v3.dot(v3.sub(planePoint, camera.eye), planeNormal) / denom;
    if (t < 0) return null;
    return v3.add(camera.eye, v3.scale(dir, t));
  }

  NS.glmath = { version: "1.0.0", v3, m4, rayToPlane };
})();
