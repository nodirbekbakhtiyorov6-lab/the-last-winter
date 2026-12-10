// Combat: frost wolves, the lantern and the staff.
// Deliberately small and readable. Wolves circle at a distance and attack one
// at a time; an attack is always announced (the wolf stops, drops low, growls,
// its eyes flare) before it springs. The raised lantern holds off any wolf in
// front of you, but it burns oil and only covers what you face, so the pack
// tries to get round you. The staff knocks a wolf back; two good blows and it
// runs. Space springs aside, and while you are springing nothing can touch you.
import * as THREE from 'three';
import { terrainHeight, lakeDist, LAYOUT } from './terrain.js?v=1796937818';
import { clamp, damp, angleDiff, lerp } from './util.js?v=1796937818';

const TAU = Math.PI * 2;
const SPHERE = new THREE.SphereGeometry(1, 10, 8);
const CONE = new THREE.ConeGeometry(1, 1, 5);
function ell(parent, mat, rx, ry, rz, x = 0, y = 0, z = 0, shadow = true) {
  const m = new THREE.Mesh(SPHERE, mat); m.scale.set(rx, ry, rz); m.position.set(x, y, z);
  m.castShadow = shadow; parent.add(m); return m;
}
function grp(parent, x = 0, y = 0, z = 0) { const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g); return g; }

export const TUNE = {
  circleR: 6.2, stalkR: 3.4, windup: 0.8, lunge: 0.42, lungeSpeed: 9.5, recover: 0.95,
  bite: 0.25, lanternCone: 0.55, lanternR: 5.2, oilBurn: 1 / 11, oilFill: 1 / 7,
  swing: 0.6, hitFrom: 0.3, hitTo: 0.46, reach: 2.4, arc: 1.15,
  dodge: 0.34, dodgeSpeed: 7.5, dodgeCD: 0.75,
};

export class Wolf {
  constructor(C, i) {
    this.C = C; this.i = i;
    const M = C.M;
    const root = this.root = new THREE.Group();
    root.rotation.order = 'YXZ';
    const body = this.body = grp(root, 0, 0.72, 0);
    ell(body, M.fur, 0.21, 0.24, 0.55, 0, 0, -0.05);
    ell(body, M.fur, 0.23, 0.27, 0.26, 0, 0.03, 0.32); // deep chest
    ell(body, M.back, 0.16, 0.1, 0.5, 0, 0.17, -0.02); // dark saddle
    ell(body, M.ruff, 0.22, 0.24, 0.17, 0, 0.1, 0.45);
    ell(body, M.belly, 0.13, 0.09, 0.4, 0, -0.16, 0.0);
    const neck = this.neck = grp(body, 0, 0.14, 0.52);
    ell(neck, M.ruff, 0.15, 0.16, 0.2, 0, 0.02, 0.06);
    const head = this.head = grp(neck, 0, 0.1, 0.2);
    ell(head, M.fur, 0.13, 0.12, 0.14, 0, 0, 0);
    ell(head, M.fur, 0.065, 0.06, 0.14, 0, -0.035, 0.16);
    ell(head, M.belly, 0.07, 0.04, 0.1, 0, -0.07, 0.13);
    ell(head, M.dark, 0.03, 0.025, 0.025, 0, -0.02, 0.3, false);
    this.jaw = grp(head, 0, -0.07, 0.06);
    ell(this.jaw, M.belly, 0.05, 0.022, 0.12, 0, -0.01, 0.1);
    this.eyes = [];
    for (const s of [-1, 1]) {
      this.eyes.push(ell(head, M.eye, 0.022, 0.014, 0.012, s * 0.06, 0.035, 0.11, false));
      const ear = grp(head, s * 0.065, 0.1, -0.03);
      ear.rotation.z = -s * 0.2;
      const e = new THREE.Mesh(CONE, M.back); e.scale.set(0.05, 0.13, 0.025); e.position.y = 0.05; e.castShadow = true; ear.add(e);
      (s < 0 ? this.earL = ear : this.earR = ear);
    }
    this.legs = [];
    for (const [s, zf, front] of [[-1, 0.36, 1], [1, 0.36, 1], [-1, -0.38, 0], [1, -0.38, 0]]) {
      const up = grp(body, s * 0.12, -0.06, zf);
      ell(up, M.fur, front ? 0.06 : 0.08, 0.2, front ? 0.075 : 0.11, 0, -0.12, front ? 0 : -0.02);
      const lo = grp(up, 0, -0.3, front ? 0 : -0.05);
      ell(lo, M.leg, 0.035, 0.18, 0.04, 0, -0.14, 0);
      ell(lo, M.leg, 0.045, 0.025, 0.07, 0, -0.32, 0.03);
      up.lo = lo; up.front = front;
      this.legs.push(up);
    }
    const tail = this.tail = grp(body, 0, 0.1, -0.56);
    tail.rotation.x = 0.9;
    ell(tail, M.fur, 0.07, 0.07, 0.2, 0, 0, -0.16);
    ell(tail, M.back, 0.08, 0.08, 0.2, 0, -0.01, -0.38);
    C.scene.add(root);
    root.visible = false;
    this.pos = new THREE.Vector3(); this.vel = new THREE.Vector2();
    this.heading = 0; this.ph = Math.random(); this.speed = 0; this.side = 1;
    this.mode = 'gone'; this.t = 0; this.hp = 2;
    this.dir = Math.random() < 0.5 ? 1 : -1; this.ang = 0; this.crouch = 0; this.glare = 0; this.breathT = Math.random() * 2;
    this.lungeDir = new THREE.Vector2(); this.fear = 0; this.knock = new THREE.Vector2();
  }
  spawn(x, z, hp) {
    this.pos.set(x, terrainHeight(x, z), z);
    const P = this.C.player;
    this.heading = Math.atan2(P.x - x, P.z - z);
    this.ang = Math.atan2(x - P.x, z - P.z);
    this.mode = 'enter'; this.t = 0; this.hp = hp; this.speed = 0; this.fear = 0;
    this.root.visible = true;
  }
  get alive() { return this.mode !== 'gone' && this.mode !== 'flee'; }

  update(dt, time) {
    const C = this.C, P = C.player, T = TUNE;
    const dx = P.x - this.pos.x, dz = P.z - this.pos.z, dist = Math.hypot(dx, dz) || 1e-3;
    const toP = Math.atan2(dx, dz);
    // is the lantern held up, burning, and pointed at me?
    const facing = Math.cos(angleDiff(C.playerHeading, toP + Math.PI)); // 1: he faces me
    const lit = C.lanternLit && facing > T.lanternCone && dist < T.lanternR + 1.5;
    this.fear = damp(this.fear, lit ? 1 : 0, lit ? 6 : 1.5, dt);
    this.t += dt;
    let want = 0, face = toP, gait = 1, low = 0, snarl = 0;
    switch (this.mode) {
      case 'enter': {
        want = 6.5; gait = 2;
        if (dist < T.circleR + 1.5) { this.mode = 'circle'; this.t = 0; }
        face = toP;
        break;
      }
      case 'circle': {
        // move round him on a ring; the lantern pushes the ring out and the wolf to his flank
        if (Math.random() < dt * 0.25) this.dir = -this.dir;
        const R = T.circleR + this.fear * 2.2;
        this.ang += this.dir * dt * (0.32 + this.fear * 0.55);
        const tx = P.x + Math.sin(this.ang) * R, tz = P.z + Math.cos(this.ang) * R;
        const ex = tx - this.pos.x, ez = tz - this.pos.z, el = Math.hypot(ex, ez);
        want = clamp(el * 1.2, 0, lit ? 5 : 3.2); gait = want > 3.5 ? 2 : 1;
        face = el > 0.6 ? Math.atan2(ex, ez) : toP;
        if (dist < 3.2 && lit) { want = 4.5; face = toP + Math.PI; gait = 2; }
        snarl = this.fear * 0.6;
        // take a turn to attack if nobody else is, and he is not holding me off
        if (C.token === null && C.attackCD <= 0 && this.t > 1.2 && this.fear < 0.3 && C.allowAttack) {
          C.token = this; this.mode = 'stalk'; this.t = 0;
        }
        break;
      }
      case 'stalk': {
        want = 3.2; face = toP; low = 0.4;
        if (dist <= T.stalkR) { this.mode = 'windup'; this.t = 0; C.audio.growl?.({ gain: 0.8, pan: C.panOf(this.pos), dur: T.windup + 0.2 }); }
        if (this.fear > 0.6 || this.t > 5) this.abort();
        break;
      }
      case 'windup': {
        // the tell: stop dead, drop low, ears back, eyes flare, growl
        want = 0; face = toP; low = 1; snarl = 1;
        this.glare = Math.min(1, this.t / T.windup);
        if (this.fear > 0.6) { this.abort(); break; }
        if (this.t >= T.windup) {
          this.mode = 'lunge'; this.t = 0;
          // aim at where he is, plus a little of where he is going
          const ax = dx + C.playerVel.x * 0.18, az = dz + C.playerVel.z * 0.18, al = Math.hypot(ax, az) || 1;
          this.lungeDir.set(ax / al, az / al);
          this.heading = Math.atan2(ax, az);
          C.audio.swish?.(0.3);
        }
        break;
      }
      case 'lunge': {
        face = this.heading; low = 0; snarl = 1;
        const sp = T.lungeSpeed * (1 - this.t / T.lunge * 0.4);
        this.pos.x += this.lungeDir.x * sp * dt; this.pos.z += this.lungeDir.y * sp * dt;
        if (dist < 0.95 && !this.bit) {
          this.bit = true;
          if (C.invuln > 0) C.onDodged?.(this);
          else C.bitePlayer(this);
        }
        if (this.t >= T.lunge) { this.mode = 'recover'; this.t = 0; this.bit = false; }
        break;
      }
      case 'recover': {
        // landed, shaking it off: the moment to hit back
        want = 0.4; face = toP; snarl = 0.3;
        if (this.t >= T.recover) { this.release(); this.mode = 'circle'; this.t = 0; this.ang = Math.atan2(this.pos.x - P.x, this.pos.z - P.z); }
        break;
      }
      case 'stagger': {
        want = 0; face = this.heading;
        this.pos.x += this.knock.x * dt; this.pos.z += this.knock.y * dt;
        this.knock.multiplyScalar(Math.exp(-5 * dt));
        if (this.t > 0.7) {
          if (this.hp <= 0) { this.mode = 'flee'; this.t = 0; C.audio.yelp?.({ gain: 0.7, pan: C.panOf(this.pos), n: 3 }); C.onFled?.(this); }
          else { this.mode = 'circle'; this.t = 0; this.ang = Math.atan2(this.pos.x - P.x, this.pos.z - P.z); }
        }
        break;
      }
      case 'flee': {
        want = 9; gait = 2; face = toP + Math.PI + Math.sin(this.i * 3.1) * 0.4;
        if (this.t > 7 || dist > 45) { this.mode = 'gone'; this.root.visible = false; }
        break;
      }
      default: return;
    }
    if (this.mode !== 'lunge' && this.mode !== 'stagger') {
      this.heading += clamp(angleDiff(this.heading, face), -5 * dt, 5 * dt);
      this.speed = damp(this.speed, want, 4, dt);
      this.pos.x += Math.sin(this.heading) * this.speed * dt;
      this.pos.z += Math.cos(this.heading) * this.speed * dt;
    } else this.speed = this.mode === 'lunge' ? T.lungeSpeed : 0;
    if (this.mode !== 'windup') this.glare = damp(this.glare, 0, 4, dt);
    // keep off the open lake and out of the trees
    if (lakeDist(this.pos.x, this.pos.z) < 1.03) { this.pos.x -= Math.sin(this.heading) * this.speed * dt * 1.5; this.pos.z -= Math.cos(this.heading) * this.speed * dt * 1.5; }
    C.physics.resolve(this.pos, 0.35, 0.8, 0);
    // don't stand inside him
    if (dist < 0.8 && this.mode !== 'lunge') { this.pos.x -= dx / dist * (0.8 - dist); this.pos.z -= dz / dist * (0.8 - dist); }
    this.pos.y = terrainHeight(this.pos.x, this.pos.z);
    this.animate(dt, time, gait, low, snarl, toP);
  }
  abort() {
    // held off by the light: back away and go round again
    this.release(); this.mode = 'circle'; this.t = -0.6; this.dir = Math.random() < 0.5 ? 1 : -1;
    this.ang = Math.atan2(this.pos.x - this.C.player.x, this.pos.z - this.C.player.z);
    this.C.audio.growl?.({ gain: 0.35, pan: this.C.panOf(this.pos), dur: 0.4 });
  }
  release() { if (this.C.token === this) { this.C.token = null; this.C.attackCD = 1.1 + Math.random() * 1.2; } }
  struck(fromHeading) {
    if (!this.alive) return false;
    this.hp--;
    this.release();
    this.mode = 'stagger'; this.t = 0; this.glare = 0;
    this.knock.set(Math.sin(fromHeading) * 5, Math.cos(fromHeading) * 5);
    this.heading = fromHeading + Math.PI;
    this.C.audio.thud?.(0.8);
    this.C.audio.yelp?.({ gain: 0.55, pan: this.C.panOf(this.pos), n: 1 });
    this.C.atmo?.puff(this.pos, 1.0);
    return true;
  }

  animate(dt, time, gait, low, snarl, toP) {
    const C = this.C;
    const stride = gait > 1 ? 1.9 : 1.05;
    const prev = this.ph;
    this.ph = (this.ph + dt * this.speed / stride) % 1;
    if (this.speed > 0.3 && Math.floor(prev * 2) !== Math.floor(this.ph * 2)) {
      this.side = -this.side;
      const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
      C.deep.stamp(this.pos.x + fx * 0.36 + fz * 0.1 * this.side, this.pos.z + fz * 0.36 - fx * 0.1 * this.side, fx, fz, 0.055, 0.065, 0.7, 1);
      C.deep.stamp(this.pos.x - fx * 0.36 - fz * 0.1 * this.side, this.pos.z - fz * 0.36 + fx * 0.1 * this.side, fx, fz, 0.055, 0.065, 0.7, 1);
    }
    this.crouch = damp(this.crouch, low, 8, dt);
    const amp = clamp(this.speed / 3, 0, 1);
    const hf = terrainHeight(this.pos.x + Math.sin(this.heading) * 0.6, this.pos.z + Math.cos(this.heading) * 0.6);
    const hb = terrainHeight(this.pos.x - Math.sin(this.heading) * 0.6, this.pos.z - Math.cos(this.heading) * 0.6);
    const leap = this.mode === 'lunge' ? Math.sin(clamp(this.t / TUNE.lunge, 0, 1) * Math.PI) : 0;
    const bob = Math.abs(Math.sin(this.ph * TAU * 2)) * 0.03 * amp * (gait > 1 ? 3 : 1);
    this.root.position.set(this.pos.x, this.pos.y + bob + leap * 0.55 - this.crouch * 0.2 - 0.06, this.pos.z);
    this.root.rotation.y = this.heading;
    this.root.rotation.x = Math.atan2(hb - hf, 1.2) - leap * 0.25 + this.crouch * 0.12;
    this.root.rotation.z = this.mode === 'stagger' ? Math.sin(this.t * 14) * 0.2 * (1 - this.t / 0.7) : 0;
    this.body.rotation.x = gait > 1 ? Math.sin(this.ph * TAU) * 0.1 : 0;
    for (let i = 0; i < 4; i++) {
      const L = this.legs[i];
      if (leap > 0) { L.rotation.x = L.front ? -1.1 * leap : 0.9 * leap; L.lo.rotation.x = L.front ? 0.2 : -0.3; continue; }
      const off = gait > 1 ? [0, 0.1, 0.5, 0.6][i] : [0, 0.5, 0.5, 0][i];
      const s = Math.sin((this.ph + off) * TAU);
      L.rotation.x = -s * (gait > 1 ? 0.85 : 0.5) * amp + (L.front ? -0.25 : 0.35) * this.crouch;
      const lift = Math.max(0, Math.cos((this.ph + off) * TAU)) * amp;
      L.lo.rotation.x = (L.front ? lift * 0.9 : -lift * 0.7) + (L.front ? 0.2 : -0.5) * this.crouch;
    }
    // head low and level at the player when threatening; ears flat; jaw open on a snarl
    const look = clamp(angleDiff(this.heading, toP), -1, 1);
    this.neck.rotation.y = damp(this.neck.rotation.y, look * 0.7, 6, dt);
    this.neck.rotation.x = damp(this.neck.rotation.x, this.crouch * 0.55 + (this.mode === 'flee' ? -0.2 : 0), 8, dt);
    this.jaw.rotation.x = damp(this.jaw.rotation.x, snarl * (0.35 + Math.sin(time * 30) * 0.05) + (this.mode === 'lunge' ? 0.5 : 0), 12, dt);
    this.earL.rotation.x = this.earR.rotation.x = damp(this.earL.rotation.x, -snarl * 0.9 - (this.mode === 'flee' ? 1 : 0), 8, dt);
    this.tail.rotation.x = damp(this.tail.rotation.x, this.mode === 'flee' ? 1.5 : 0.9 - this.crouch * 0.5 + snarl * 0.2, 5, dt);
    const g = 1 + this.glare * 3.5 + this.fear * 0.5;
    for (const e of this.eyes) e.scale.set(0.022 * g ** 0.3, 0.014 * (1 - this.fear * 0.5), 0.012);
    // frost on the breath
    this.breathT -= dt;
    if (this.breathT <= 0) {
      this.breathT = this.mode === 'windup' ? 0.35 : 1.1 + Math.random() * 0.8;
      this.head.getWorldPosition(C.tmp); C.tmp.y -= 0.05;
      C.tmp.x += Math.sin(this.heading) * 0.3; C.tmp.z += Math.cos(this.heading) * 0.3;
      C.atmo?.breath(C.tmp, C.tmp2.set(Math.sin(this.heading), 0, Math.cos(this.heading)), this.mode === 'windup' ? 1.3 : 0.8);
    }
  }
}

export class Combat {
  constructor({ scene, physics, deep, audio, atmo, camera }) {
    Object.assign(this, { scene, physics, deep, audio, atmo, camera });
    const L = (o) => new THREE.MeshLambertMaterial(o);
    this.M = {
      fur: L({ color: '#a7adb6' }), back: L({ color: '#5f6570' }), ruff: L({ color: '#c3c8cf' }),
      belly: L({ color: '#d8dce2' }), leg: L({ color: '#8d939c' }), dark: L({ color: '#1d1f24' }),
      eye: L({ color: '#cfefff', emissive: '#9fdcff', emissiveIntensity: 1.6 }),
    };
    this.wolves = [0, 1, 2].map((i) => new Wolf(this, i));
    this.player = new THREE.Vector3(); this.playerVel = new THREE.Vector3(); this.playerHeading = 0;
    this.tmp = new THREE.Vector3(); this.tmp2 = new THREE.Vector3();
    this.active = false; this.token = null; this.attackCD = 0; this.allowAttack = true;
    this.hp = 1; this.oil = 1; this.lanternUp = false; this.lanternLit = false;
    this.swingT = -1; this.hitDone = new Set(); this.dodgeT = -1; this.dodgeCD = 0; this.invuln = 0; this.hurtT = 0; this.sinceHit = 99;
    this.dodgeDir = new THREE.Vector2();
    this.light = new THREE.PointLight('#ffb35a', 0, 11, 1.6);
    scene.add(this.light);
    this.hud = document.getElementById('fight');
    this.hurtEl = document.getElementById('hurt');
  }
  panOf(pos) {
    const right = this.tmp.set(1, 0, 0).applyQuaternion(this.camera.quaternion);
    const dx = pos.x - this.camera.position.x, dz = pos.z - this.camera.position.z, l = Math.hypot(dx, dz) || 1;
    return clamp((dx * right.x + dz * right.z) / l, -1, 1) * 0.8;
  }
  // put wolves into the world around the player; ring = angle offsets they come from
  spawnWave(n, hp, from, player) {
    this.player.copy(player);
    const free = this.wolves.filter((w) => w.mode === 'gone').slice(0, n);
    free.forEach((w, k) => {
      for (let tries = 0; tries < 20; tries++) {
        const a = from + (k - (n - 1) / 2) * 1.4 + (Math.random() - 0.5) * 0.5 + tries * 0.4, r = 22 + Math.random() * 4;
        const x = player.x + Math.sin(a) * r, z = player.z + Math.cos(a) * r;
        if (lakeDist(x, z) > 1.1 && Math.hypot(x - LAYOUT.center.x, z - LAYOUT.center.z) < LAYOUT.playRadius) { w.spawn(x, z, hp); break; }
      }
    });
    this.active = true;
    this.hud?.classList.add('on');
    return free;
  }
  get alive() { return this.wolves.filter((w) => w.alive); }
  get anyVisible() { return this.wolves.some((w) => w.mode !== 'gone'); }
  end() {
    this.active = false; this.token = null; this.lanternUp = false; this.swingT = -1;
    for (const w of this.wolves) { w.mode = 'gone'; w.root.visible = false; }
    this.hud?.classList.remove('on');
  }
  scatter() { for (const w of this.wolves) if (w.alive) { w.release(); w.mode = 'flee'; w.t = 0; } }

  // input -> what the body does this frame. Returns modifiers for movement.
  control(dt, input, playing, grounded, heading, move) {
    const out = { speedMul: 1, noRun: false, noJump: this.active, lanternUp: false, swing: -1, dodge: -1, dodgeVel: null };
    this.dodgeCD -= dt; this.invuln -= dt; this.sinceHit += dt;
    // armed: wolves are shadowing you, so the lantern and the staff are in your hands (the
    // fight itself has not begun: Space still jumps)
    if (!this.active && !this.armed) {
      this.oil = Math.min(1, this.oil + dt * TUNE.oilFill); this.lanternUp = false;
      this.hp = Math.min(1, this.hp + dt * 0.1);
      return out;
    }
    const lampKey = playing && (input.keys.has('KeyF') || input.keys.has('Mouse2') || input.keys.has('Lamp'));
    if (lampKey && !this.lanternUp && this.oil > 0.08) this.audio.flare?.(0.6);
    this.lanternUp = lampKey && this.oil > 0.02;
    this.oil = clamp(this.oil + dt * (this.lanternUp ? -TUNE.oilBurn : TUNE.oilFill), 0, 1);
    this.lanternLit = this.lanternUp;
    if (this.lanternUp) { out.speedMul = 0.72; out.noRun = true; }
    // the staff
    if (playing && (input.pressed('Mouse0') || input.pressed('Strike')) && this.swingT < 0 && this.dodgeT < 0) {
      this.swingT = 0; this.hitDone.clear(); this.audio.swish?.(0.6);
    }
    if (this.swingT >= 0) {
      this.swingT += dt / TUNE.swing;
      out.speedMul *= 0.45;
      if (this.swingT >= 1) this.swingT = -1;
    }
    // spring aside
    if (playing && this.active && input.pressed('Space') && grounded && this.dodgeCD <= 0 && this.swingT < 0) {
      let dx = move.x, dz = move.z;
      if (Math.hypot(dx, dz) < 0.2) { dx = -Math.sin(heading); dz = -Math.cos(heading); }
      const l = Math.hypot(dx, dz); this.dodgeDir.set(dx / l, dz / l);
      this.dodgeT = 0; this.dodgeCD = TUNE.dodgeCD; this.invuln = TUNE.dodge + 0.05;
      this.audio.footstep?.('snow', 1.1);
    }
    if (this.dodgeT >= 0) {
      this.dodgeT += dt / TUNE.dodge;
      const k = 1 - this.dodgeT;
      out.dodgeVel = { x: this.dodgeDir.x * TUNE.dodgeSpeed * (0.4 + k * 0.9), z: this.dodgeDir.y * TUNE.dodgeSpeed * (0.4 + k * 0.9) };
      out.dodge = this.dodgeT;
      if (this.dodgeT >= 1) this.dodgeT = -1;
    }
    out.lanternUp = this.lanternUp; out.swing = this.swingT;
    if (this.sinceHit > 3.5) this.hp = Math.min(1, this.hp + dt * 0.05);
    return out;
  }

  bitePlayer(w) {
    this.hp = Math.max(0, this.hp - TUNE.bite);
    this.sinceHit = 0; this.hurtT = 1;
    this.audio.hurt?.(0.9);
    this.audio.growl?.({ gain: 0.6, pan: this.panOf(w.pos), dur: 0.3 });
    this.onBite?.(w, this.hp);
    if (this.hp <= 0) this.onDown?.();
  }

  update(dt, time, P, heading, handLan) {
    this.player.copy(P.pos); this.playerVel.copy(P.vel); this.playerHeading = heading;
    this.attackCD -= dt;
    for (const w of this.wolves) if (w.mode !== 'gone') w.update(dt, time);
    // the blow lands in the middle of the swing
    if (this.swingT >= TUNE.hitFrom && this.swingT <= TUNE.hitTo) {
      for (const w of this.wolves) {
        if (!w.alive || this.hitDone.has(w)) continue;
        const dx = w.pos.x - P.pos.x, dz = w.pos.z - P.pos.z, d = Math.hypot(dx, dz);
        if (d > TUNE.reach || Math.abs(angleDiff(heading, Math.atan2(dx, dz))) > TUNE.arc * 0.5 + (d < 1 ? 1 : 0)) continue;
        this.hitDone.add(w);
        if (w.struck(heading)) this.onStrike?.(w);
      }
    }
    // the lantern's light, in the hand; otherwise whatever light the story wants here
    const lw = this.lanternUp ? 1 : 0;
    this.lightW = damp(this.lightW || 0, lw, 10, dt);
    if (this.lightW > 0.01 && handLan) {
      handLan.getWorldPosition(this.light.position);
      this.light.intensity = this.lightW * (2.4 + Math.sin(time * 17) * 0.15 + Math.random() * 0.1) * (0.6 + this.oil * 0.4);
      this.light.distance = 9;
    } else if (this.ambientLight) {
      this.light.position.copy(this.ambientLight.pos);
      this.light.intensity = this.ambientLight.intensity;
      this.light.distance = this.ambientLight.distance || 9;
    } else this.light.intensity = 0;
    // HUD: two thin marks, oil and breath
    this.hurtT = Math.max(0, this.hurtT - dt * 1.6);
    if (this.hurtEl) this.hurtEl.style.opacity = (this.hurtT * 0.8 + (1 - this.hp) * 0.35).toFixed(3);
    if (this.hud && this.active) {
      this.hud.style.setProperty('--oil', this.oil.toFixed(3));
      this.hud.style.setProperty('--hp', this.hp.toFixed(3));
    }
  }
}
