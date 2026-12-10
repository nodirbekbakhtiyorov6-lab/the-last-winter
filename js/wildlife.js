// Forest wildlife: mountain hares (white, hopping, freeze-then-bolt in
// zig-zags), red foxes (trotting in a single line of prints, sniffing,
// listening and pouncing on voles under the snow, galloping off when you
// come near) and a flock of ravens that circle above the trees, caw, and now
// and then drop down to hop about on the snow. Every animal leaves tracks in
// the deformable snow, and fresh animals arrive with a trail behind them.
import * as THREE from 'three';
import { terrainHeight, lakeDist, LAYOUT, lakeDistWorld, worldIceAt, WORLD } from './terrain.js?v=1796937818';
import { clamp, lerp, damp, angleDiff, smoothstep } from './util.js?v=1796937818';

const SPH = new THREE.SphereGeometry(1, 10, 7);
const CONE = new THREE.ConeGeometry(1, 1, 10, 1);
const TAU = Math.PI * 2;
const V = new THREE.Vector3();

function ell(parent, mat, rx, ry, rz, x = 0, y = 0, z = 0, shadow = true) {
  const m = new THREE.Mesh(SPH, mat);
  m.scale.set(rx, ry, rz); m.position.set(x, y, z);
  m.castShadow = shadow; parent.add(m); return m;
}
function grp(parent, x = 0, y = 0, z = 0) { const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g); return g; }

// a place an animal may stand: dry land, away from the houses
function okGround(x, z) {
  if (lakeDist(x, z) < 1.04 || lakeDistWorld(x, z) < 1.04 || worldIceAt(x, z)) return false;
  const c = LAYOUT.cabin;
  if (Math.hypot(x - c.x, z - c.z) < 16) return false;
  if (x < WORLD.x0 + 60 || x > WORLD.x1 - 60 || z < WORLD.z0 + 60 || z > WORLD.z1 - 60) return false;
  return true;
}

// ------------------------------------------------------------------ hare
class Hare {
  constructor(W) {
    this.W = W;
    const M = W.M;
    const root = this.root = new THREE.Group();
    root.rotation.order = 'YXZ';
    const body = this.body = grp(root, 0, 0.17, 0);
    ell(body, M.hare, 0.11, 0.115, 0.19, 0, 0, -0.03);
    ell(body, M.hare, 0.09, 0.1, 0.1, 0, 0.02, 0.1);
    ell(body, M.hareBelly, 0.07, 0.06, 0.14, 0, -0.06, 0.0);
    ell(body, M.hare, 0.04, 0.04, 0.035, 0, 0.05, -0.22); // scut
    const head = this.head = grp(body, 0, 0.1, 0.17);
    ell(head, M.hare, 0.06, 0.062, 0.085, 0, 0, 0.02);
    ell(head, M.hareBelly, 0.035, 0.03, 0.04, 0, -0.025, 0.085);
    ell(head, M.dark, 0.012, 0.012, 0.01, 0, -0.005, 0.11, false);
    for (const s of [-1, 1]) {
      ell(head, M.eye, 0.014, 0.016, 0.012, s * 0.045, 0.02, 0.05, false);
      const ear = grp(head, s * 0.026, 0.045, -0.02);
      ear.rotation.set(-0.35, 0, s * 0.18);
      ell(ear, M.hare, 0.022, 0.1, 0.012, 0, 0.09, 0);
      ell(ear, M.dark, 0.018, 0.03, 0.01, 0, 0.17, 0, false);
      (s < 0 ? this.earL = ear : this.earR = ear);
    }
    this.hind = []; this.front = [];
    for (const s of [-1, 1]) {
      const h = grp(body, s * 0.075, -0.02, -0.1);
      ell(h, M.hare, 0.045, 0.075, 0.09, 0, -0.03, 0.0);
      const foot = grp(h, 0, -0.12, 0.02);
      ell(foot, M.hare, 0.026, 0.02, 0.1, 0, -0.01, 0.05);
      h.foot = foot; this.hind.push(h);
      const f = grp(body, s * 0.04, -0.04, 0.12);
      ell(f, M.hare, 0.018, 0.075, 0.02, 0, -0.06, 0.0);
      this.front.push(f);
    }
    this.root.scale.setScalar(1.15);
    W.scene.add(root);
    this.pos = new THREE.Vector3(); this.heading = 0; this.ph = 0.7; this.speed = 0;
    this.mode = 'idle'; this.t = 0; this.target = new THREE.Vector2(); this.alert = 0; this.earT = 0; this.zig = 0;
  }
  spawn(x, z, trail) {
    this.pos.set(x, terrainHeight(x, z), z); this.heading = Math.random() * TAU;
    this.mode = 'idle'; this.t = 1 + Math.random() * 3; this.alert = 0;
    if (trail) {
      // an older line of hops arriving here
      let px = x, pz = z, h = this.heading + Math.PI;
      for (let i = 0; i < 26; i++) {
        h += (Math.random() - 0.5) * 0.5;
        px += Math.sin(h) * 0.9; pz += Math.cos(h) * 0.9;
        if (!okGround(px, pz)) break;
        this.prints(px, pz, h + Math.PI, 0.55);
      }
    }
  }
  // the Y-shaped set: two hind feet side by side ahead, two fore feet in line behind
  prints(x, z, h, d = 1) {
    const fx = Math.sin(h), fz = Math.cos(h), rx = fz, rz = -fx, deep = this.W.deep;
    for (const s of [-1, 1]) deep.stamp(x + fx * 0.22 + rx * s * 0.07, z + fz * 0.22 + rz * s * 0.07, fx, fz, 0.035, 0.08, 0.6 * d, 0);
    deep.stamp(x - fx * 0.02, z - fz * 0.02, fx, fz, 0.025, 0.03, 0.5 * d, 1);
    deep.stamp(x - fx * 0.16 + rx * 0.015, z - fz * 0.16 + rz * 0.015, fx, fz, 0.025, 0.03, 0.5 * d, 1);
  }
  pickWander() {
    for (let k = 0; k < 8; k++) {
      const a = Math.random() * TAU, r = 3 + Math.random() * 9;
      const x = this.pos.x + Math.sin(a) * r, z = this.pos.z + Math.cos(a) * r;
      if (okGround(x, z)) { this.target.set(x, z); return true; }
    }
    return false;
  }
  update(dt, time, player) {
    const W = this.W;
    const dx = this.pos.x - player.x, dz = this.pos.z - player.z, dp = Math.hypot(dx, dz);
    const run = W.playerSpeed > 2.5;
    // senses: freeze when you come near, bolt when you get closer or run
    if (this.mode !== 'flee' && !W.tame) {
      if (dp < (run ? 13 : 8)) { this.mode = 'flee'; this.t = 3 + Math.random() * 2; this.zig = 0; this.speed = 0; }
      else if (dp < 15 && this.mode !== 'freeze') { this.mode = 'freeze'; this.t = 2 + Math.random() * 3; }
    }
    this.t -= dt;
    let want = 0, hopLen = 0.7, hopH = 0.12;
    if (this.mode === 'idle') {
      this.alert = damp(this.alert, 0, 2, dt);
      if (this.t < 0) {
        if (Math.random() < 0.65 && this.pickWander()) { this.mode = 'hop'; this.t = 8; }
        else this.t = 1.5 + Math.random() * 4;
      }
    } else if (this.mode === 'freeze') {
      this.alert = damp(this.alert, 1, 6, dt);
      if (this.t < 0) { this.mode = dp < 17 ? 'flee' : 'idle'; this.t = dp < 17 ? 3 : 2; }
    } else if (this.mode === 'hop') {
      this.alert = damp(this.alert, 0.2, 2, dt);
      const tx = this.target.x - this.pos.x, tz = this.target.y - this.pos.z;
      if (Math.hypot(tx, tz) < 0.6 || this.t < 0) { this.mode = 'idle'; this.t = 1 + Math.random() * 4; }
      else { this.heading += clamp(angleDiff(this.heading, Math.atan2(tx, tz)), -3 * dt, 3 * dt); want = 1.3; }
    } else if (this.mode === 'flee') {
      this.alert = 1;
      want = 8.5; hopLen = 2.2; hopH = 0.3;
      let a = Math.atan2(dx, dz);
      this.zig -= dt;
      if (this.zig < 0) { this.zig = 0.5 + Math.random() * 0.7; this.zigA = (Math.random() - 0.5) * 1.6; }
      a += this.zigA || 0;
      const ax = this.pos.x + Math.sin(a) * 4, az = this.pos.z + Math.cos(a) * 4;
      if (!okGround(ax, az)) a += Math.PI * 0.6;
      this.heading += clamp(angleDiff(this.heading, a), -7 * dt, 7 * dt);
      if (this.t < 0 && dp > 22) { this.mode = 'idle'; this.t = 2 + Math.random() * 3; }
    }
    this.speed = damp(this.speed, want, want > this.speed ? 6 : 3, dt);
    // hop cycle: airborne for the first 60 %
    const moving = this.speed > 0.15 || this.ph < 0.6;
    if (moving) {
      const prev = this.ph;
      this.ph += dt * Math.max(this.speed, 0.6) / hopLen;
      if (this.ph >= 1) this.ph -= 1;
      if (prev < 0.6 && this.ph >= 0.6) this.prints(this.pos.x, this.pos.z, this.heading);
      if (this.ph < 0.6 || this.speed > 0.15) {
        this.pos.x += Math.sin(this.heading) * this.speed * dt * (this.ph < 0.6 ? 1.6 : 0.1);
        this.pos.z += Math.cos(this.heading) * this.speed * dt * (this.ph < 0.6 ? 1.6 : 0.1);
      }
    } else this.ph = 0.7;
    this.pos.y = terrainHeight(this.pos.x, this.pos.z);
    W.physics.resolve(this.pos, 0.14, 0.4, 0);
    // pose
    const air = this.ph < 0.6 ? Math.sin(this.ph / 0.6 * Math.PI) : 0;
    const k = this.ph < 0.6 ? this.ph / 0.6 : 1;
    const hf = terrainHeight(this.pos.x + Math.sin(this.heading) * 0.3, this.pos.z + Math.cos(this.heading) * 0.3);
    const hb = terrainHeight(this.pos.x - Math.sin(this.heading) * 0.3, this.pos.z - Math.cos(this.heading) * 0.3);
    this.root.position.set(this.pos.x, this.pos.y + air * hopH - 0.03, this.pos.z);
    this.root.rotation.y = this.heading;
    this.root.rotation.x = Math.atan2(hb - hf, 0.6);
    const sitUp = !moving ? this.alert * 0.55 : 0;
    this.body.rotation.x = moving ? lerp(0.25, -0.3, k) * (this.speed > 3 ? 1 : 0.6) : -0.12 - sitUp;
    this.body.position.y = 0.17 + sitUp * 0.07;
    // nibble when idle and calm
    const nib = this.mode === 'idle' && this.alert < 0.3 ? Math.max(0, Math.sin(time * 1.3 + this.pos.x)) : 0;
    this.head.rotation.x = nib * 0.5 + (moving ? 0.1 : -sitUp * 0.6);
    for (let i = 0; i < 2; i++) {
      const h = this.hind[i], f = this.front[i];
      h.rotation.x = moving ? (k < 0.5 ? lerp(0.9, -0.2, k * 2) : -0.4) * (this.speed > 3 ? 1 : 0.5) : 0.15 - sitUp * 0.4;
      h.foot.rotation.x = -h.rotation.x * 0.6;
      f.rotation.x = moving ? lerp(-0.8, 0.6, k) * (this.speed > 3 ? 1 : 0.5) : sitUp * 0.8;
    }
    // ears: up when alert, back when running, twitch now and then
    this.earT -= dt;
    if (this.earT < 0) { this.earT = 1 + Math.random() * 4; this.twS = Math.random() < 0.5 ? 0 : 1; }
    const tw = this.earT < 0.2 ? Math.sin(this.earT / 0.2 * Math.PI) * 0.5 : 0;
    const back = this.speed > 3 ? -1.1 : -0.35 + this.alert * 0.3;
    this.earL.rotation.x = back - (this.twS === 0 ? tw : 0);
    this.earR.rotation.x = back - (this.twS === 1 ? tw : 0);
  }
}

// ------------------------------------------------------------------ fox
class Fox {
  constructor(W) {
    this.W = W;
    const M = W.M;
    const root = this.root = new THREE.Group();
    root.rotation.order = 'YXZ';
    const body = this.body = grp(root, 0, 0.37, 0);
    ell(body, M.fox, 0.1, 0.11, 0.29, 0, 0, -0.02);
    ell(body, M.fox, 0.095, 0.105, 0.12, 0, 0.01, 0.17);
    ell(body, M.foxWhite, 0.07, 0.08, 0.1, 0, -0.04, 0.22);
    ell(body, M.foxPale, 0.07, 0.05, 0.2, 0, -0.07, -0.02);
    const neck = this.neck = grp(body, 0, 0.05, 0.25);
    ell(neck, M.fox, 0.07, 0.08, 0.1, 0, 0.03, 0.05);
    ell(neck, M.foxWhite, 0.055, 0.06, 0.07, 0, -0.02, 0.08);
    const head = this.head = grp(neck, 0, 0.08, 0.13);
    ell(head, M.fox, 0.072, 0.065, 0.075, 0, 0, 0);
    ell(head, M.fox, 0.034, 0.03, 0.08, 0, -0.012, 0.09);
    ell(head, M.foxWhite, 0.04, 0.025, 0.06, 0, -0.035, 0.07);
    ell(head, M.dark, 0.015, 0.013, 0.012, 0, -0.005, 0.17, false);
    for (const s of [-1, 1]) {
      ell(head, M.eye, 0.012, 0.01, 0.01, s * 0.04, 0.02, 0.06, false);
      ell(head, M.foxWhite, 0.03, 0.03, 0.03, s * 0.05, -0.03, 0.03);
      const ear = grp(head, s * 0.04, 0.05, -0.01);
      ear.rotation.z = -s * 0.25;
      const e = new THREE.Mesh(CONE, M.fox); e.scale.set(0.035, 0.09, 0.016); e.position.y = 0.04; e.castShadow = true; ear.add(e);
      const b = new THREE.Mesh(CONE, M.dark); b.scale.set(0.02, 0.04, 0.01); b.position.set(0, 0.07, -0.006); ear.add(b);
      (s < 0 ? this.earL = ear : this.earR = ear);
    }
    this.legs = [];
    for (const [s, zf, front] of [[-1, 0.2, 1], [1, 0.2, 1], [-1, -0.22, 0], [1, -0.22, 0]]) {
      const up = grp(body, s * 0.06, -0.03, zf);
      ell(up, M.fox, front ? 0.032 : 0.042, 0.1, front ? 0.04 : 0.06, 0, -0.06, front ? 0.0 : -0.01);
      const lo = grp(up, 0, -0.16, front ? 0.0 : -0.02);
      ell(lo, M.dark, 0.018, 0.09, 0.02, 0, -0.07, 0);
      ell(lo, M.dark, 0.022, 0.015, 0.035, 0, -0.16, 0.015);
      up.lo = lo; up.front = front;
      this.legs.push(up);
    }
    const tail = this.tail = grp(body, 0, 0.04, -0.3);
    ell(tail, M.fox, 0.05, 0.05, 0.1, 0, 0, -0.08);
    ell(tail, M.fox, 0.075, 0.075, 0.16, 0, -0.005, -0.24);
    ell(tail, M.foxWhite, 0.05, 0.05, 0.07, 0, -0.01, -0.42);
    W.scene.add(root);
    this.pos = new THREE.Vector3(); this.heading = 0; this.ph = 0; this.speed = 0; this.lastStep = 0;
    this.mode = 'trot'; this.t = 0; this.target = new THREE.Vector2(); this.pounceT = 0; this.side = 1;
  }
  spawn(x, z, trail) {
    this.pos.set(x, terrainHeight(x, z), z); this.heading = Math.random() * TAU;
    this.mode = 'trot'; this.t = 0; this.pickWander();
    if (trail) {
      let px = x, pz = z, h = this.heading + Math.PI;
      for (let i = 0; i < 70; i++) {
        h += (Math.random() - 0.5) * 0.18;
        px += Math.sin(h) * 0.34; pz += Math.cos(h) * 0.34;
        if (!okGround(px, pz)) break;
        this.W.deep.stamp(px + Math.cos(h) * 0.02 * (i & 1 ? 1 : -1), pz - Math.sin(h) * 0.02 * (i & 1 ? 1 : -1), Math.sin(h), Math.cos(h), 0.035, 0.045, 0.55, 1);
      }
    }
  }
  pickWander() {
    for (let k = 0; k < 10; k++) {
      const a = this.heading + (Math.random() - 0.5) * 2.2, r = 12 + Math.random() * 25;
      const x = this.pos.x + Math.sin(a) * r, z = this.pos.z + Math.cos(a) * r;
      if (okGround(x, z)) { this.target.set(x, z); return; }
    }
    this.target.set(this.pos.x - Math.sin(this.heading) * 10, this.pos.z - Math.cos(this.heading) * 10);
  }
  update(dt, time, player) {
    const W = this.W, deep = W.deep;
    const dx = this.pos.x - player.x, dz = this.pos.z - player.z, dp = Math.hypot(dx, dz);
    if (this.mode !== 'flee' && !W.tame && dp < (W.playerSpeed > 2.5 ? 18 : 12)) { this.mode = 'flee'; this.t = 4; if (dp < 25) W.audio?.foxBark?.(0.5); }
    this.t -= dt;
    let want = 0, gait = 1.0, headDown = 0, listen = 0, jump = 0;
    if (this.mode === 'trot') {
      want = 2.3;
      const tx = this.target.x - this.pos.x, tz = this.target.y - this.pos.z;
      this.heading += clamp(angleDiff(this.heading, Math.atan2(tx, tz) + Math.sin(time * 0.7) * 0.15), -1.6 * dt, 1.6 * dt);
      if (Math.hypot(tx, tz) < 1.5) this.pickWander();
      if (this.t < 0) {
        this.t = 4 + Math.random() * 6;
        const r = Math.random();
        if (r < 0.35) { this.mode = 'sniff'; this.t = 2 + Math.random() * 3; }
        else if (r < 0.6) { this.mode = 'listen'; this.t = 2.5 + Math.random() * 2; }
      }
    } else if (this.mode === 'sniff') {
      want = 0.35; headDown = 1;
      if (this.t < 0) { this.mode = 'trot'; this.t = 3 + Math.random() * 5; }
    } else if (this.mode === 'listen') {
      listen = 1;
      if (this.t < 0) { this.mode = 'pounce'; this.t = 0.9; this.pounceT = 0; }
    } else if (this.mode === 'pounce') {
      // a high arc, nose first into the snow
      this.pounceT += dt;
      const k = clamp(this.pounceT / 0.7, 0, 1);
      jump = k;
      if (k < 1) { this.pos.x += Math.sin(this.heading) * 2.4 * dt; this.pos.z += Math.cos(this.heading) * 2.4 * dt; }
      if (k >= 1 && !this.dug) { this.dug = true; deep.stamp(this.pos.x + Math.sin(this.heading) * 0.35, this.pos.z + Math.cos(this.heading) * 0.35, Math.sin(this.heading), Math.cos(this.heading), 0.14, 0.22, 0.9, 1); }
      if (this.t < 0) { this.dug = false; this.mode = 'sniff'; this.t = 1.5; }
    } else if (this.mode === 'flee') {
      want = 8.5; gait = 2;
      const a = Math.atan2(dx, dz);
      let aa = a;
      if (!okGround(this.pos.x + Math.sin(a) * 5, this.pos.z + Math.cos(a) * 5)) aa += 1.2;
      this.heading += clamp(angleDiff(this.heading, aa), -3.5 * dt, 3.5 * dt);
      if (this.t < 0 && dp > 30) { this.mode = 'trot'; this.t = 4; this.pickWander(); }
    }
    this.speed = damp(this.speed, want, 3, dt);
    const stride = gait > 1 ? 1.5 : 0.68;
    if (this.mode !== 'pounce') { this.pos.x += Math.sin(this.heading) * this.speed * dt; this.pos.z += Math.cos(this.heading) * this.speed * dt; }
    const prev = this.ph;
    this.ph = (this.ph + dt * this.speed / stride) % 1;
    // a print every half-cycle, all on one line (foxes step into their own prints)
    if (this.speed > 0.2 && (Math.floor(prev * 2) !== Math.floor(this.ph * 2))) {
      this.side = -this.side;
      const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
      deep.stamp(this.pos.x + fx * 0.22 + fz * 0.02 * this.side, this.pos.z + fz * 0.22 - fx * 0.02 * this.side, fx, fz, 0.035, 0.045, 0.7, 1);
      if (gait > 1) deep.stamp(this.pos.x - fx * 0.2, this.pos.z - fz * 0.2, fx, fz, 0.035, 0.045, 0.7, 1);
    }
    this.pos.y = terrainHeight(this.pos.x, this.pos.z);
    W.physics.resolve(this.pos, 0.2, 0.6, 0);
    const hf = terrainHeight(this.pos.x + Math.sin(this.heading) * 0.35, this.pos.z + Math.cos(this.heading) * 0.35);
    const hb = terrainHeight(this.pos.x - Math.sin(this.heading) * 0.35, this.pos.z - Math.cos(this.heading) * 0.35);
    const jumpY = jump > 0 && jump < 1 ? Math.sin(jump * Math.PI) * 0.75 : 0;
    const amp = clamp(this.speed / 2.3, 0, 1);
    const bob = Math.abs(Math.sin(this.ph * TAU * 2)) * 0.02 * amp * (gait > 1 ? 4 : 1);
    this.root.position.set(this.pos.x, this.pos.y + jumpY + bob - (jump >= 1 ? 0.12 : 0), this.pos.z);
    this.root.rotation.y = this.heading;
    this.root.rotation.x = Math.atan2(hb - hf, 0.7) + (jump > 0 ? lerp(-0.5, 0.9, jump) : 0);
    this.body.rotation.x = gait > 1 ? Math.sin(this.ph * TAU) * 0.12 : 0;
    // legs: diagonal pairs at a trot, gathered and stretched at a gallop
    for (let i = 0; i < 4; i++) {
      const L = this.legs[i];
      const off = gait > 1 ? [0, 0.08, 0.5, 0.58][i] : [0, 0.5, 0.5, 0][i];
      const s = Math.sin((this.ph + off) * TAU);
      const sw = (gait > 1 ? 0.9 : 0.55) * amp;
      if (jump > 0) { L.rotation.x = L.front ? -1.0 * (1 - jump) + 0.3 : 0.9 * (1 - jump); L.lo.rotation.x = 0.3; continue; }
      L.rotation.x = -s * sw - (listen ? (L.front ? 0.1 : -0.2) : 0);
      const lift = Math.max(0, Math.cos((this.ph + off) * TAU)) * amp;
      L.lo.rotation.x = L.front ? lift * 0.9 : -lift * 0.7;
    }
    this.neck.rotation.x = damp(this.neck.rotation.x, headDown ? 0.95 + Math.sin(time * 5) * 0.08 : listen ? 0.25 : (jump > 0 ? 0.6 : 0), 6, dt);
    this.head.rotation.x = headDown ? 0.3 : listen ? 0.35 : 0;
    this.head.rotation.z = listen ? Math.sin(time * 1.5) * 0.25 : 0;
    this.earL.rotation.x = this.earR.rotation.x = this.mode === 'flee' ? -0.6 : listen ? 0.2 : 0;
    this.tail.rotation.x = gait > 1 ? -0.05 : -0.35 + Math.sin(time * 2 + this.ph * TAU) * 0.05;
    this.tail.rotation.y = Math.sin(this.ph * TAU) * 0.15 * amp + (listen ? Math.sin(time * 3) * 0.1 : 0);
  }
}

// ------------------------------------------------------------------ raven
class Raven {
  constructor(W, i) {
    this.W = W; this.i = i;
    const M = W.M;
    const root = this.root = new THREE.Group();
    root.rotation.order = 'YXZ';
    const body = this.body = grp(root, 0, 0, 0);
    ell(body, M.raven, 0.075, 0.075, 0.2, 0, 0, 0);
    const head = this.head = grp(body, 0, 0.035, 0.17);
    ell(head, M.raven, 0.055, 0.055, 0.065, 0, 0, 0.02);
    ell(head, M.raven, 0.045, 0.05, 0.04, 0, -0.03, 0.0);
    const beak = new THREE.Mesh(CONE, M.dark); beak.scale.set(0.022, 0.09, 0.02); beak.rotation.x = Math.PI / 2; beak.position.set(0, -0.005, 0.11); head.add(beak);
    const tail = grp(body, 0, 0.01, -0.18);
    ell(tail, M.raven, 0.07, 0.012, 0.12, 0, 0, -0.1);
    this.tail = tail;
    this.wings = [];
    for (const s of [-1, 1]) {
      const w = grp(body, s * 0.06, 0.03, 0.03);
      ell(w, M.raven, 0.17, 0.014, 0.1, s * 0.16, 0, -0.01);
      const o = grp(w, s * 0.31, 0, 0);
      ell(o, M.raven, 0.2, 0.01, 0.075, s * 0.17, 0, -0.03);
      for (let f = 0; f < 4; f++) ell(o, M.raven, 0.07, 0.006, 0.018, s * (0.32 + f * 0.01), 0, 0.02 - f * 0.032, false);
      w.o = o; w.s = s; this.wings.push(w);
    }
    this.legs = [];
    for (const s of [-1, 1]) {
      const l = ell(body, M.dark, 0.008, 0.06, 0.008, s * 0.03, -0.1, 0.02, false);
      this.legs.push(l);
    }
    W.scene.add(root);
    this.pos = new THREE.Vector3(); this.vel = new THREE.Vector3(); this.heading = 0;
    this.mode = 'fly'; this.t = 0; this.flap = Math.random(); this.phase = (i / 6) * TAU; this.caw = 5 + Math.random() * 10;
    this.ground = new THREE.Vector3(); this.hopT = 0; this.hop = 0; this.peck = 0;
  }
  update(dt, time, player, C) {
    const W = this.W;
    this.caw -= dt;
    const dp = Math.hypot(this.pos.x - player.x, this.pos.z - player.z);
    let flapping = 0;
    if (this.mode === 'fly' || this.mode === 'descend' || this.mode === 'takeoff') {
      let tgt;
      if (this.mode === 'fly') {
        const a = time * 0.11 + this.phase, r = C.r + Math.sin(time * 0.3 + this.i) * 6;
        tgt = V.set(C.x + Math.sin(a) * r, C.y + Math.sin(time * 0.5 + this.i * 1.7) * 3 + this.i * 0.8, C.z + Math.cos(a) * r);
      } else if (this.mode === 'descend') {
        tgt = V.copy(this.ground);
        if (this.pos.distanceTo(this.ground) < 0.4) { this.mode = 'ground'; this.t = 10 + Math.random() * 18; this.vel.set(0, 0, 0); this.pos.copy(this.ground); }
      } else {
        tgt = V.set(this.pos.x + Math.sin(this.heading) * 10, terrainHeight(this.pos.x, this.pos.z) + 25, this.pos.z + Math.cos(this.heading) * 10);
        if (this.t < 0) this.mode = 'fly';
      }
      if (this.mode !== 'ground') {
        const want = tgt.sub(this.pos);
        const d = want.length();
        const sp = this.mode === 'descend' ? clamp(d * 0.6, 2.5, 9) : 9.5;
        want.multiplyScalar(sp / Math.max(d, 1e-3));
        const vy0 = this.vel.y;
        this.vel.lerp(want, 1 - Math.exp(-(this.mode === 'fly' ? 0.9 : 2.2) * dt));
        this.pos.addScaledVector(this.vel, dt);
        const g = terrainHeight(this.pos.x, this.pos.z);
        if (this.mode === 'fly' && this.pos.y < g + 14) this.pos.y = lerp(this.pos.y, g + 14, 1 - Math.exp(-2 * dt));
        const hs = Math.hypot(this.vel.x, this.vel.z);
        if (hs > 0.3) {
          const nh = Math.atan2(this.vel.x, this.vel.z);
          const turn = angleDiff(this.heading, nh);
          this.heading = nh;
          this.root.rotation.z = damp(this.root.rotation.z, clamp(-turn / Math.max(dt, 1e-3) * 0.25, -0.7, 0.7), 3, dt);
        }
        this.root.rotation.x = damp(this.root.rotation.x, clamp(-this.vel.y / 9, -0.6, 0.6), 4, dt);
        flapping = this.mode !== 'fly' || this.vel.y > 0.4 || (Math.sin(time * 0.4 + this.i * 2.3) > 0.35);
      }
    }
    if (this.mode === 'ground') {
      this.t -= dt;
      this.root.rotation.z = damp(this.root.rotation.z, 0, 8, dt);
      this.root.rotation.x = damp(this.root.rotation.x, -0.25, 8, dt);
      this.hopT -= dt;
      if (this.hopT < 0 && this.hop <= 0) {
        this.hopT = 0.8 + Math.random() * 2.5;
        if (Math.random() < 0.55) { this.hop = 1; this.heading += (Math.random() - 0.5) * 2; }
        else this.peck = 1;
      }
      if (this.hop > 0) {
        this.hop -= dt * 3.2;
        this.pos.x += Math.sin(this.heading) * dt * 1.2; this.pos.z += Math.cos(this.heading) * dt * 1.2;
        if (this.hop <= 0) { const fx = Math.sin(this.heading), fz = Math.cos(this.heading); for (const s of [-1, 1]) W.deep.stamp(this.pos.x + fz * s * 0.04, this.pos.z - fx * s * 0.04, fx, fz, 0.02, 0.05, 0.4, 0); }
      }
      this.peck = Math.max(0, this.peck - dt * 2);
      this.pos.y = terrainHeight(this.pos.x, this.pos.z) + 0.11 + Math.max(0, Math.sin(Math.max(this.hop, 0) * Math.PI)) * 0.12;
      if ((dp < 10 && !W.tame) || this.t < 0) {
        this.mode = 'takeoff'; this.t = 2.5; this.vel.set(Math.sin(this.heading) * 3, 4, Math.cos(this.heading) * 3);
        if (dp < 10) this.heading = Math.atan2(this.pos.x - player.x, this.pos.z - player.z);
        W.cawAt(this.pos, 2);
      }
      flapping = this.hop > 0 ? 0.3 : 0;
    }
    if (this.mode === 'takeoff') this.t -= dt;
    if (this.caw < 0) { this.caw = 6 + Math.random() * 14; if (this.mode !== 'ground' || Math.random() < 0.5) W.cawAt(this.pos, 1 + (Math.random() < 0.4 ? 1 : 0)); this.cawK = 1; }
    this.cawK = Math.max(0, (this.cawK || 0) - dt * 2);
    // wings: flap, glide with a slight dihedral, folded on the ground
    const onG = this.mode === 'ground';
    this.flap += dt * (flapping ? 3.4 : 0);
    const fl = flapping && !onG ? Math.sin(this.flap * TAU) : 0;
    for (const w of this.wings) {
      if (onG) { w.rotation.set(0, -w.s * 1.35, w.s * 0.15); w.o.rotation.set(0, -w.s * 1.6, 0); w.scale.setScalar(flapping ? 0.8 : 0.55); continue; }
      w.scale.setScalar(1);
      w.rotation.set(0, 0, w.s * (fl * 0.75 + (flapping ? 0.1 : 0.12)));
      w.o.rotation.set(0, 0, w.s * (fl * 0.35 - (flapping ? 0 : 0.06)));
    }
    this.tail.rotation.x = onG ? -0.3 : 0;
    this.head.rotation.x = onG ? this.peck * 0.9 : 0;
    this.head.rotation.y = onG ? Math.sin(time * 2.1 + this.i) * 0.4 : 0;
    for (const l of this.legs) l.visible = onG;
    this.root.position.copy(this.pos);
    this.root.rotation.y = this.heading;
    this.root.scale.setScalar(1.2);
  }
}

// ------------------------------------------------------------------ manager
export class Wildlife {
  constructor(scene, physics, deep, audio, { low = false } = {}) {
    this.low = low;
    this.scene = scene; this.physics = physics; this.deep = deep; this.audio = audio;
    const L = (c) => new THREE.MeshLambertMaterial({ color: c });
    this.M = {
      hare: L('#e4e2de'), hareBelly: L('#ffffff'), dark: L('#141210'), eye: L('#1c1208'),
      fox: L('#c8622a'), foxWhite: L('#f4ece2'), foxPale: L('#e0b088'),
      raven: L('#17171c'),
    };
    this.hares = Array.from({ length: low ? 5 : 8 }, () => new Hare(this));
    this.foxes = Array.from({ length: low ? 2 : 3 }, () => new Fox(this));
    this.ravens = Array.from({ length: low ? 4 : 6 }, (_, i) => new Raven(this, i));
    this.C = { x: 0, y: 30, z: 0, r: 22, cx: 0, cz: 0 };
    this.landT = 20 + Math.random() * 20;
    this.playerSpeed = 0;
    this.last = null;
    this.placed = false;
  }
  spot(p, rMin, rMax, hidden = false) {
    // hidden: prefer places out of the camera's view, so nothing appears in sight
    let fx = 0, fz = 0;
    if (hidden && this.camera) { this.camera.getWorldDirection(V); const l = Math.hypot(V.x, V.z) || 1; fx = V.x / l; fz = V.z / l; }
    for (let k = 0; k < 30; k++) {
      const a = Math.random() * TAU, r = rMin + Math.random() * (rMax - rMin);
      const x = p.x + Math.sin(a) * r, z = p.z + Math.cos(a) * r;
      if (hidden && k < 22 && Math.sin(a) * fx + Math.cos(a) * fz > -0.2) continue;
      if (!okGround(x, z)) continue;
      if (this.physics.circlesNear(x, z).some(c => Math.hypot(c.x - x, c.z - z) < c.r + 0.6)) continue;
      return [x, z];
    }
    return null;
  }
  placeAll(p) {
    this.placed = true;
    for (const a of [...this.hares, ...this.foxes]) {
      const s = this.spot(p, 25, 95);
      if (s) a.spawn(s[0], s[1], true);
    }
    const g = terrainHeight(p.x, p.z);
    this.C.cx = p.x + 30; this.C.cz = p.z - 20;
    this.ravens.forEach((r, i) => {
      const a = (i / this.ravens.length) * TAU;
      r.pos.set(this.C.cx + Math.sin(a) * 22, g + 28 + i, this.C.cz + Math.cos(a) * 22);
      r.mode = 'fly';
    });
  }
  // fresh tracks after a snowfall wipes the old ones
  relayTracks() {
    for (const a of [...this.hares, ...this.foxes]) {
      const x = a.pos.x, z = a.pos.z;
      a.spawn(x, z, true);
    }
  }
  cawAt(pos, n) {
    if (!this.audio?.ready || !this.camera) return;
    const d = this.camera.position.distanceTo(pos);
    if (d > 110) return;
    V.copy(pos).sub(this.camera.position).normalize();
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion);
    this.audio.caw?.({ gain: clamp(1.4 - d / 80, 0.08, 1), pan: clamp(V.dot(right), -1, 1) * 0.8, n, dist: clamp(d / 90, 0, 1) });
  }
  update(dt, time, player, camera, active = true) {
    this.camera = camera;
    if (dt <= 0) return;
    if (!this.placed) this.placeAll(player);
    // teleports (sled, waking up) and long walks: relocate the far ones
    if (this.last && Math.hypot(player.x - this.last.x, player.z - this.last.z) > 30) {
      for (const a of [...this.hares, ...this.foxes]) { const s = this.spot(player, 40, 95, true); if (s) a.spawn(s[0], s[1], true); }
      this.C.cx = player.x; this.C.cz = player.z;
      for (const r of this.ravens) { r.pos.set(player.x + (Math.random() - 0.5) * 40, terrainHeight(player.x, player.z) + 30, player.z + (Math.random() - 0.5) * 40); r.mode = 'fly'; }
      this.playerSpeed = 0;
    } else if (this.last) this.playerSpeed = damp(this.playerSpeed, Math.hypot(player.x - this.last.x, player.z - this.last.z) / dt, 4, dt);
    this.last = { x: player.x, z: player.z };
    let respawned = false;
    for (const a of [...this.hares, ...this.foxes]) {
      const d = Math.hypot(a.pos.x - player.x, a.pos.z - player.z);
      if (d > 150) { if (!respawned) { respawned = true; const s = this.spot(player, 70, 100, true); if (s) a.spawn(s[0], s[1], true); } continue; }
      // small beasts are a few pixels past ~90 m: stop drawing them, and only the close ones cast shadows
      a.root.visible = d < (this.low ? 60 : 90);
      const sh = d < 28;
      if (a.root.userData.sh !== sh) { a.root.userData.sh = sh; a.root.traverse((o) => { if (o.isMesh) { if (o.userData.cs === undefined) o.userData.cs = o.castShadow; o.castShadow = sh && o.userData.cs; } }); }
      if (d < 130 && active) a.update(dt, time, player);
    }
    // the flock's centre drifts slowly, keeping the birds over the forest near you
    const C = this.C;
    const dc = Math.hypot(C.cx - player.x, C.cz - player.z);
    const wa = time * 0.017;
    const tx = player.x + Math.sin(wa) * 22, tz = player.z + Math.cos(wa * 1.3) * 22;
    C.cx = damp(C.cx, tx, dc > 90 ? 0.5 : 0.05, dt); C.cz = damp(C.cz, tz, dc > 90 ? 0.5 : 0.05, dt);
    C.x = C.cx; C.z = C.cz; C.y = terrainHeight(C.cx, C.cz) + 26;
    C.r = 20 + Math.sin(time * 0.05) * 6;
    // now and then one bird drops to the snow
    this.landT -= dt;
    if (this.landT < 0 && active) {
      this.landT = 25 + Math.random() * 35;
      const flyers = this.ravens.filter(r => r.mode === 'fly');
      const s = this.spot(player, 16, 34);
      if (flyers.length > 1 && s) {
        const n = Math.random() < 0.4 ? 2 : 1;
        for (let k = 0; k < n; k++) {
          const r = flyers[k];
          r.ground.set(s[0] + k * 1.2, terrainHeight(s[0] + k * 1.2, s[1]) + 0.11, s[1] + k * 0.7);
          r.mode = 'descend';
        }
      }
    }
    for (const r of this.ravens) r.update(dt, time, player, C);
  }
}
