// Verlet cloth for the traveller's cloak: pinned across the shoulders,
// pushed by the wind (aerodynamic drag against the particle velocity plus
// turbulence), colliding with the body, backpack and legs, and the ground.
import * as THREE from 'three';

const C = 11, R = 13; // columns x rows
const LEN = 1.22;

export class Cloak {
  constructor(hero, material) {
    this.hero = hero;
    const N = C * R;
    this.N = N;
    this.p = new Float32Array(N * 3);
    this.q = new Float32Array(N * 3); // previous positions
    this.restLocal = []; // rest layout in spine space
    for (let j = 0; j < R; j++) {
      const t = j / (R - 1);
      for (let i = 0; i < C; i++) {
        const u = i / (C - 1) - 0.5;
        // wraps around the shoulders at the top, opens out toward the hem
        const span = 2.5 - t * 0.9;
        const a = u * span;
        const rad = 0.27 + t * 0.17;
        const x = Math.sin(a) * rad;
        const z = -Math.cos(a) * (0.21 + t * 0.2) - 0.05 - t * 0.12;
        const y = 0.52 - t * LEN;
        this.restLocal.push(new THREE.Vector3(x, y, z));
      }
    }
    // constraints [a, b, rest, stiffness]
    const cons = [];
    const idx = (i, j) => j * C + i;
    const rl = this.restLocal;
    const add = (a, b, k) => cons.push([a, b, rl[a].distanceTo(rl[b]), k]);
    for (let j = 0; j < R; j++) for (let i = 0; i < C; i++) {
      if (i < C - 1) add(idx(i, j), idx(i + 1, j), 1);
      if (j < R - 1) add(idx(i, j), idx(i, j + 1), 1);
      if (i < C - 1 && j < R - 1) { add(idx(i, j), idx(i + 1, j + 1), 0.6); add(idx(i + 1, j), idx(i, j + 1), 0.6); }
      if (j < R - 2) add(idx(i, j), idx(i, j + 2), 0.25);
      if (i < C - 2) add(idx(i, j), idx(i + 2, j), 0.2);
    }
    this.cons = cons;

    // mesh in world space
    const g = new THREE.BufferGeometry();
    this.pos = new THREE.BufferAttribute(new Float32Array(N * 3), 3);
    g.setAttribute('position', this.pos);
    const uv = new Float32Array(N * 2);
    const col = new Float32Array(N * 3);
    for (let j = 0; j < R; j++) for (let i = 0; i < C; i++) {
      uv[idx(i, j) * 2] = i / (C - 1) * 1.6;
      uv[idx(i, j) * 2 + 1] = 1 - j / (R - 1) * 2.2;
    }
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    this.col = new THREE.BufferAttribute(col, 3);
    g.setAttribute('color', this.col);
    const index = [];
    for (let j = 0; j < R - 1; j++) for (let i = 0; i < C - 1; i++) {
      const a = idx(i, j), b = idx(i + 1, j), c = idx(i, j + 1), d = idx(i + 1, j + 1);
      index.push(a, c, b, b, c, d);
    }
    g.setIndex(index);
    this.geo = g;
    material.vertexColors = true;
    this.mesh = new THREE.Mesh(g, material);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;

    this.spheres = [];
    this.lastPin = new THREE.Vector3(1e9, 0, 0);
    this.acc = 0;
    this.snow = 0;
    this._v = new THREE.Vector3();
    this._m = new THREE.Matrix4();
    this.reset();
  }

  reset() {
    this.hero.root.updateMatrixWorld(true);
    const m = this.hero.spine.matrixWorld;
    for (let k = 0; k < this.N; k++) {
      this._v.copy(this.restLocal[k]).applyMatrix4(m);
      this.p[k * 3] = this.q[k * 3] = this._v.x;
      this.p[k * 3 + 1] = this.q[k * 3 + 1] = this._v.y;
      this.p[k * 3 + 2] = this.q[k * 3 + 2] = this._v.z;
    }
  }

  collectColliders() {
    const h = this.hero, S = this.spheres;
    S.length = 0;
    const sp = (obj, x, y, z, r) => { const v = new THREE.Vector3(x, y, z).applyMatrix4(obj.matrixWorld); S.push(v.x, v.y, v.z, r); };
    sp(h.spine, 0, 0.18, 0, 0.24);
    sp(h.spine, 0, 0.42, -0.02, 0.24);
    sp(h.pack, 0, -0.06, -0.04, 0.23);
    sp(h.pack, 0, 0.16, -0.04, 0.22);
    sp(h.pack, 0, 0.3, -0.03, 0.15);
    sp(h.hips, 0, -0.08, 0, 0.25);
    for (const s of ['L', 'R']) {
      sp(h.legs[s].thigh, 0, -0.2, 0, 0.15);
      sp(h.legs[s].thigh, 0, -0.4, 0, 0.13);
      sp(h.legs[s].knee, 0, -0.18, 0, 0.11);
    }
  }

  // wind: world-space xz vector (m/s); gust 0..1; groundY: feet height
  update(dt, t, wind, gust, groundY, snowRate) {
    const h = this.hero;
    h.root.updateMatrixWorld(true);
    const m = h.spine.matrixWorld;
    // teleports (debug, respawn): snap the cloth back on
    this._v.copy(this.restLocal[(C >> 1)]).applyMatrix4(m);
    if (this._v.distanceTo(this.lastPin) > 1.5) this.reset();
    this.lastPin.copy(this._v);
    this.collectColliders();

    this.acc += Math.min(dt, 0.1);
    const step = 1 / 75;
    let n = 0;
    while (this.acc >= step && n < 4) { this.acc -= step; n++; this.step(step, t, wind, gust, groundY, m); }
    if (n === 4) this.acc = 0;

    // snow settles on the shoulders and melts away indoors / near fire
    this.snow = Math.max(0, Math.min(1, this.snow + snowRate * dt));
    // upload
    const P = this.p, pos = this.pos.array, col = this.col.array;
    pos.set(P);
    for (let j = 0; j < R; j++) {
      const t2 = j / (R - 1);
      for (let i = 0; i < C; i++) {
        const k = (j * C + i) * 3;
        const sh = 1 - t2 * 0.35; // darker toward the hem (damp, dirty)
        const s = this.snow * Math.max(0, 1 - t2 * 3.2);
        col[k] = sh * (1 - s) + s * 2.1;
        col[k + 1] = sh * (1 - s) + s * 2.15;
        col[k + 2] = sh * (1 - s) + s * 2.3;
      }
    }
    this.pos.needsUpdate = true;
    this.col.needsUpdate = true;
    this.geo.computeVertexNormals();
    this.geo.computeBoundingSphere();
  }

  step(dt, t, wind, gust, groundY, m) {
    const P = this.p, Q = this.q, N = this.N;
    const drag = 0.985;
    const dt2 = dt * dt;
    for (let k = 0; k < N; k++) {
      const j = Math.floor(k / C), i = k % C;
      if (j === 0) continue;
      const x = P[k * 3], y = P[k * 3 + 1], z = P[k * 3 + 2];
      const vx = (x - Q[k * 3]) / dt, vy = (y - Q[k * 3 + 1]) / dt, vz = (z - Q[k * 3 + 2]) / dt;
      // turbulent wind field travelling through the cloth
      const wm = Math.hypot(wind.x, wind.y);
      const tw = 0.8 + 0.6 * Math.sin(t * 6.3 + j * 0.9 - i * 1.1) * Math.sin(t * 2.1 + i * 0.9 + j * 0.3) + gust * 0.6 * Math.sin(t * 13 + j * 1.7 + i * 0.8);
      // ripples run across the fabric, perpendicular to the wind
      const side = Math.sin(t * 9.0 + j * 1.3 + i * 0.6) * 0.45 * wm;
      const wx = wind.x * tw - (wind.y / (wm || 1)) * side, wz = wind.y * tw + (wind.x / (wm || 1)) * side;
      const wy = Math.sin(t * 4.1 + i * 1.3 + j * 0.6) * 0.5 * wm;
      const kd = 0.8 + (j / R) * 0.9; // the free hem catches more air
      const ax = (wx - vx) * kd;
      const ay = -9.8 + (wy - vy) * kd * 0.5;
      const az = (wz - vz) * kd;
      Q[k * 3] = x; Q[k * 3 + 1] = y; Q[k * 3 + 2] = z;
      P[k * 3] = x + vx * dt * drag + ax * dt2;
      P[k * 3 + 1] = y + vy * dt * drag + ay * dt2;
      P[k * 3 + 2] = z + vz * dt * drag + az * dt2;
    }
    // pin the top row to the shoulders
    for (let i = 0; i < C; i++) {
      this._v.copy(this.restLocal[i]).applyMatrix4(m);
      P[i * 3] = this._v.x; P[i * 3 + 1] = this._v.y; P[i * 3 + 2] = this._v.z;
      Q[i * 3] = this._v.x; Q[i * 3 + 1] = this._v.y; Q[i * 3 + 2] = this._v.z;
    }
    const S = this.spheres;
    for (let it = 0; it < 5; it++) {
      for (const [a, b, rest, k] of this.cons) {
        const ax = P[a * 3], ay = P[a * 3 + 1], az = P[a * 3 + 2];
        const dx = P[b * 3] - ax, dy = P[b * 3 + 1] - ay, dz = P[b * 3 + 2] - az;
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6;
        // cloth barely stretches but bends freely
        let diff = (d - rest) / d;
        if (k < 1 && d < rest) diff *= 0.3;
        const wa = a < C ? 0 : 1, wb = b < C ? 0 : 1;
        const ws = wa + wb;
        if (!ws) continue;
        const f = diff * k / ws;
        P[a * 3] += dx * f * wa; P[a * 3 + 1] += dy * f * wa; P[a * 3 + 2] += dz * f * wa;
        P[b * 3] -= dx * f * wb; P[b * 3 + 1] -= dy * f * wb; P[b * 3 + 2] -= dz * f * wb;
      }
      for (let k = C; k < N; k++) {
        let x = P[k * 3], y = P[k * 3 + 1], z = P[k * 3 + 2];
        for (let s = 0; s < S.length; s += 4) {
          const dx = x - S[s], dy = y - S[s + 1], dz = z - S[s + 2];
          const r = S[s + 3] + 0.025;
          const d2 = dx * dx + dy * dy + dz * dz;
          if (d2 < r * r) {
            const d = Math.sqrt(d2) || 1e-6;
            x = S[s] + dx / d * r; y = S[s + 1] + dy / d * r; z = S[s + 2] + dz / d * r;
          }
        }
        if (y < groundY + 0.04) y = groundY + 0.04;
        P[k * 3] = x; P[k * 3 + 1] = y; P[k * 3 + 2] = z;
      }
    }
  }
}
