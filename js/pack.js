// The pack: the frost wolves that came down off the pass, living in the world rather
// than being spawned for a scene. They den at Wolfden Cave and walk a territory through
// the northern forest in single file (as the prints in chapter III say they do). They
// know you by what you give away: they see you (worse at night, in a storm, when you keep
// low; better when your lantern is up), they hear you (running, the staff, the sled's
// bells), and they smell your trail and follow it. They are not hungry: they test you.
// They shadow you, close in when you turn your back, keep clear of fire, people and a
// raised lantern, and fight the way the wolves in chapter III fight: one at a time, with
// a growl before every spring. Hurt, they break off and go home to lick their wounds.
//
// Brain states: rest, patrol, investigate, track, stalk, fight, search, retreat, return.
// Far away the pack is a point moving along its route (no meshes, no cost); within sight
// range its wolves are placed where that point is, so nothing appears out of nowhere.
import * as THREE from 'three';
import { terrainHeight, PLACE, PLACES, ROADS, HOME_R, LAYOUT, openWaterAt, lakeDistWorld, worldIceAt } from './terrain.js?v=1796937818';
import { clamp, damp, angleDiff, lerp } from './util.js?v=1796937818';
import { Wolf } from './combat.js?v=1796937818';

const NEAR = 230;        // within this the wolves are real bodies in the world
const SPEED = { walk: 1.5, trot: 2.6, lope: 4.6, run: 7.2 };
const TERRITORY_MIN = HOME_R + 90; // the pack keeps out of the border country: that is Rowan's

// the den: in front of Wolfden Cave's mouth, toward the road it faces
function denSpot() {
  const c = PLACE.cave, [rx, rz] = ROADS.north.at(710), d = Math.hypot(rx - c.x, rz - c.z) || 1;
  return [c.x + (rx - c.x) / d * 11, c.z + (rz - c.z) / d * 11];
}
// the territory: a loop through the northern forest, out from the den and back
function patrolRoute(den) {
  return [den, [70, -660], [150, -590], [150, -505], [70, -440], [-40, -455], [-150, -505], [-245, -590], [-180, -680], [-80, -715], den];
}

export class Pack {
  constructor(ctx) {
    this.ctx = ctx; // { combat, physics, audio, atmo, sense, story(), clock(), weather(), player, toast, onDown }
    const C = ctx.combat;
    this.wolves = [0, 1, 2].map((i) => { const w = new Wolf(C, 10 + i); w.packI = i; w.hp = 2; w.maxHp = 2; w.mode = 'gone'; return w; });
    this.den = denSpot();
    this.route = patrolRoute(this.den);
    this.state = 'patrol'; this.t = 0; this.wp = 1;
    this.pos = new THREE.Vector2(...this.route[0]); this.heading = 0;
    this.goal = null; this.known = null; this.alert = 0; this.lastSeen = -1e9; this.trailI = -1;
    this.howlT = 20 + Math.random() * 40; this.reportT = 0;
    this.near = false; this.engaged = false; this.health = 1; this.restUntil = 0;
    this.debug = { seen: 0, heard: 0, scent: 0 };
    this.tmp = new THREE.Vector3();
  }
  get enabled() { return !!this.ctx.story().flags.fought && !this.ctx.story().c3?.phase?.match?.(/^(howl|w1|gap|w2)$/); }

  // ---------------------------------------------------------------- what the wolves sense
  // how far the pack can see you right now (metres), and whether a wolf at (x, z) does
  sightRange() {
    const S = this.ctx.sense, h = this.ctx.clock().h, storm = this.ctx.weather().storm;
    const night = h < 6.5 || h > 19 ? 1 : h < 8 || h > 17.5 ? 0.5 : 0;
    let r = lerp(70, 34, night) * (1 - storm * 0.65);
    r *= lerp(1, 0.5, S.crouch);
    if (S.lantern) r = Math.max(r * 1.7, 60);
    return r;
  }
  canSee(x, z, range) {
    const P = this.ctx.player, dx = P.x - x, dz = P.z - z, d = Math.hypot(dx, dz);
    if (d > range) return false;
    // line of sight: trunks, rocks and houses between, and the lie of the land
    const ph = this.ctx.physics, n = Math.ceil(d / 1.5), y0 = terrainHeight(x, z) + 0.7, y1 = P.y + 1.2;
    for (let i = 1; i < n; i++) {
      const t = i / n, sx = x + dx * t, sz = z + dz * t, sy = lerp(y0, y1, t);
      if (terrainHeight(sx, sz) > sy - 0.1) return false;
      if (d * t > 2 && d * (1 - t) > 1.5 && ph.blocked(sx, sy, sz, 0.05)) return false;
    }
    return true;
  }
  hears(x, z) {
    const S = this.ctx.sense, P = this.ctx.player, storm = this.ctx.weather().storm;
    let loud = S.noise;
    if (this.ctx.driving()) loud = Math.max(loud, 1.25); // bells on the harness, runners hissing
    const r = loud * 34 * (1 - storm * 0.55);
    return Math.hypot(P.x - x, P.z - z) < r;
  }
  // the freshest stretch of your trail within reach of (x, z): index into sense.trail
  scentAt(x, z, reach = 4) {
    const tr = this.ctx.sense.trail, now = this.ctx.time();
    for (let i = tr.length - 1; i >= 0; i--) {
      const b = tr[i];
      if (now - b.t > 300) break;
      if (Math.abs(b.x - x) < reach && Math.abs(b.z - z) < reach) return i;
    }
    return -1;
  }
  // where people are: the wolves keep clear of houses, fires and the border country
  unsafe(x, z, pad = 0) {
    if (Math.hypot(x - LAYOUT.center.x, z - LAYOUT.center.z) < TERRITORY_MIN - 40 + pad) return true;
    for (const p of PLACES) if (p.id !== 'cave' && p.id !== 'deadcamp' && Math.hypot(x - p.x, z - p.z) < p.r + 26 + pad) return true;
    return false;
  }
  okGround(x, z) { return !openWaterAt(x, z, -1) && lakeDistWorld(x, z) > 1.05 && !worldIceAt(x, z); }

  // ---------------------------------------------------------------- the brain
  setState(s, goal) {
    if (s !== this.state) { this.state = s; this.t = 0; if (s === 'stalk') this.ctx.emit?.('pack.stalk'); }
    if (goal) this.goal = goal;
  }
  think(dt) {
    const P = this.ctx.player, S = this.ctx.sense, now = this.ctx.time();
    const lead = this.near ? this.wolves.find((w) => w.mode === 'roam') : null;
    const lx = lead ? lead.pos.x : this.pos.x, lz = lead ? lead.pos.z : this.pos.y;
    const dP = Math.hypot(P.x - lx, P.z - lz);
    const playerSafe = this.unsafe(P.x, P.z) || this.ctx.nearFire();
    // senses (a few times a second, by the lead wolf or the pack's point)
    const range = this.sightRange();
    let seen = false;
    const eyes = this.near ? this.wolves.filter((w) => w.mode === 'roam').map((w) => [w.pos.x, w.pos.z]) : [[this.pos.x, this.pos.y]];
    for (const [x, z] of eyes) if (this.canSee(x, z, range)) { seen = true; break; }
    const heard = this.hears(lx, lz);
    if (seen) { this.known = { x: P.x, z: P.z }; this.lastSeen = now; this.debug.seen++; }
    else if (heard) { this.debug.heard++; if (!this.known || this.state === 'patrol' || this.state === 'investigate') this.known = { x: P.x + (Math.random() - 0.5) * 10, z: P.z + (Math.random() - 0.5) * 10 }; }
    this.alert = clamp(this.alert + (seen ? dt * 0.5 : heard ? dt * 0.25 : -dt * 0.05), 0, 1);
    const sinceSeen = now - this.lastSeen;
    // at the den they do not hunt: they stand in the mouth of the cave and watch you
    const atDen = Math.hypot(P.x - this.den[0], P.z - this.den[1]) < 50 && Math.hypot(this.pos.x - this.den[0], this.pos.y - this.den[1]) < 80;
    if (atDen && this.state !== 'fight' && this.state !== 'retreat') { if (this.state !== 'guard') { this.setState('guard'); this.ctx.emit?.('pack.den'); } }
    else if (this.state === 'guard') this.setState('return');

    switch (this.state) {
      case 'rest': {
        // lying up by the den in the short daylight; a noise close by wakes them
        if (heard || seen) this.setState('investigate', [this.known.x, this.known.z]);
        else if (now > this.restUntil && this.health > 0.8) { this.wp = 1; this.setState('patrol'); }
        break;
      }
      case 'patrol': {
        if (seen && !playerSafe) this.setState('stalk');
        else if (heard && !playerSafe) this.setState('investigate', [this.known.x, this.known.z]);
        else {
          const i = this.near ? this.scentFor() : -1;
          if (i >= 0) { this.trailI = i; this.debug.scent++; this.setState('track'); }
        }
        const h = this.ctx.clock().h;
        if (this.wp === this.route.length - 1 && h > 10 && h < 15.5 && this.arrived(this.den, 6)) { this.restUntil = now + 120; this.setState('rest'); }
        break;
      }
      case 'investigate': {
        if (seen && !playerSafe) { this.setState('stalk'); break; }
        if (this.arrived(this.goal, 5)) {
          const i = this.scentFor(12);
          if (i >= 0) { this.trailI = i; this.setState('track'); }
          else if (this.t > 14) this.setState('return');
        } else if (this.t > 60) this.setState('return');
        break;
      }
      case 'track': {
        // nose down along your trail toward its fresh end
        if (seen && !playerSafe) { this.setState('stalk'); break; }
        const tr = S.trail;
        if (this.trailI < 0 || this.trailI >= tr.length || now - tr[this.trailI].t > 300) { this.setState('search', this.known ? [this.known.x, this.known.z] : null); break; }
        const b = tr[this.trailI];
        if (Math.hypot(b.x - lx, b.z - lz) < 3) this.trailI = Math.min(tr.length - 1, this.trailI + 1);
        this.goal = [b.x, b.z];
        if (this.unsafe(b.x, b.z, 10)) this.setState('return');
        break;
      }
      case 'stalk': {
        // shadow you at the edge of sight; close in when your back is turned
        if (playerSafe) { this.setState('return'); this.ctx.audio.wolf?.({ dist: 0.6, gain: 0.5 }); break; }
        if (sinceSeen > 8) { this.setState('search', [this.known.x, this.known.z]); break; }
        const healthy = this.wolves.filter((w) => w.hp > 0).length >= 2 && this.health > 0.6;
        const night = this.ctx.clock().h < 6.5 || this.ctx.clock().h > 18.5;
        const bold = (night ? 0.5 : 0) + this.ctx.weather().storm * 0.6 + (1 - this.ctx.combatHp()) * 0.6 + (S.lantern ? -0.7 : 0);
        // the test comes after a while of watching, sooner when it is dark or he is hurt
        if (healthy && this.t > 22 - bold * 12 && dP < 30 && !this.ctx.busy()) this.engage();
        else if (this.t > 90 && !healthy) this.setState('return');
        break;
      }
      case 'search': {
        // lost you: go where you were last, cast about for the scent
        if (seen && !playerSafe) { this.setState('stalk'); break; }
        const i = this.scentFor(8);
        if (i >= 0 && this.t > 2) { this.trailI = i; this.setState('track'); break; }
        if (!this.goal || this.arrived(this.goal, 4)) {
          const a = Math.random() * Math.PI * 2, c = this.known || { x: lx, z: lz };
          this.goal = [c.x + Math.sin(a) * 14, c.z + Math.cos(a) * 14];
        }
        if (this.t > 40) this.setState('return');
        break;
      }
      case 'fight': break; // the fight runs itself; see updateFight
      case 'guard': break;
      case 'retreat': {
        // hurt: run home and lie up until the wounds close
        this.goal = this.den;
        if (this.arrived(this.den, 8)) { this.restUntil = now + 240; this.setState('rest'); }
        break;
      }
      case 'return': {
        // back to the nearest stretch of the territory, then on round it
        let bi = 1, bd = 1e9;
        this.route.forEach(([x, z], i) => { const d = Math.hypot(x - lx, z - lz); if (d < bd) { bd = d; bi = i; } });
        this.wp = Math.max(1, bi); this.alert *= 0.5;
        this.setState('patrol');
        break;
      }
    }
  }
  // the freshest trail any wolf is standing on
  scentFor(reach = 4) {
    let best = -1;
    for (const w of this.wolves) if (w.mode === 'roam') best = Math.max(best, this.scentAt(w.pos.x, w.pos.z, reach));
    if (!this.near) best = this.scentAt(this.pos.x, this.pos.y, reach);
    return best;
  }
  arrived(g, r) { return g && Math.hypot(g[0] - this.pos.x, g[1] - this.pos.y) < r; }

  // ---------------------------------------------------------------- moving the pack
  // the pack's point: where it is going, and how fast
  plan() {
    const P = this.ctx.player;
    switch (this.state) {
      case 'rest': return { goal: this.den, speed: 0 };
      case 'guard': return { goal: this.den, speed: SPEED.lope };
      case 'patrol': {
        const w = this.route[this.wp];
        if (Math.hypot(w[0] - this.pos.x, w[1] - this.pos.y) < 6) this.wp = this.wp >= this.route.length - 1 ? 1 : this.wp + 1;
        return { goal: this.route[this.wp], speed: SPEED.trot };
      }
      case 'investigate': return { goal: this.goal, speed: SPEED.lope };
      case 'track': return { goal: this.goal, speed: SPEED.trot };
      case 'search': return { goal: this.goal, speed: SPEED.trot };
      case 'retreat': return { goal: this.den, speed: SPEED.run };
      case 'stalk': {
        // a point on a ring round you, behind you if it can manage it, never in the open near people
        const back = Math.atan2(-Math.sin(this.ctx.heading()), -Math.cos(this.ctx.heading()));
        const R = 24 + (this.ctx.sense.lantern ? 10 : 0);
        const cur = Math.atan2(this.pos.x - P.x, this.pos.y - P.z);
        const a = cur + clamp(angleDiff(cur, back), -0.4, 0.4);
        return { goal: [P.x + Math.sin(a) * R, P.z + Math.cos(a) * R], speed: SPEED.lope };
      }
      default: return { goal: null, speed: 0 };
    }
  }
  // where wolf i walks: single file behind the point, or fanned out round you when stalking
  slot(i) {
    const P = this.ctx.player;
    if (this.state === 'stalk') {
      const cur = Math.atan2(this.pos.x - P.x, this.pos.y - P.z) + (i - 1) * 0.55;
      const R = Math.hypot(this.pos.x - P.x, this.pos.y - P.z) + (i === 1 ? 0 : 3);
      return [P.x + Math.sin(cur) * R, P.z + Math.cos(cur) * R];
    }
    if (this.state === 'rest') { const a = i * 2.1 + 0.4; return [this.den[0] + Math.sin(a) * 2.5, this.den[1] + Math.cos(a) * 2.5]; }
    if (this.state === 'guard') { const a = Math.atan2(P.x - this.den[0], P.z - this.den[1]) + (i - 1) * 0.7; return [this.den[0] + Math.sin(a) * 4.5, this.den[1] + Math.cos(a) * 4.5]; }
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    return [this.pos.x - fx * i * 2.6, this.pos.y - fz * i * 2.6];
  }
  // steer round trunks and rocks: try the straight line, then fan out to either side
  steer(w, gx, gz) {
    const ph = this.ctx.physics, want = Math.atan2(gx - w.pos.x, gz - w.pos.y), y = terrainHeight(w.pos.x, w.pos.y) + 0.5;
    for (const off of [0, 0.45, -0.45, 0.9, -0.9, 1.4, -1.4]) {
      const a = want + off * (w.packI % 2 ? -1 : 1);
      let clear = true;
      for (const d of [0.9, 1.8]) {
        const x = w.pos.x + Math.sin(a) * d, z = w.pos.y + Math.cos(a) * d;
        if (ph.blocked(x, y, z, 0.3) || !this.okGround(x, z)) { clear = false; break; }
      }
      if (clear) return a;
    }
    return want + Math.PI * 0.5;
  }

  // ---------------------------------------------------------------- the fight
  engage() {
    const C = this.ctx.combat, P = this.ctx.player;
    this.setState('fight'); this.engaged = true;
    for (const w of this.wolves) {
      if (w.mode !== 'roam' || w.hp <= 0) continue;
      w.mode = 'circle'; w.t = Math.random() * 0.5; w.fear = 0;
      w.ang = Math.atan2(w.pos.x - P.x, w.pos.y - P.z);
      w.pos3 = null;
      if (!C.wolves.includes(w)) C.wolves.push(w);
    }
    // they come in through the trees: a growl from one side, then the others
    this.ctx.audio.growl?.({ gain: 0.7, pan: 0, dur: 0.9 });
    C.active = true; C.token = null; C.attackCD = 1.5; C.allowAttack = true; C.armed = false;
    C.hud?.classList.add('on');
    this.ctx.emit?.('pack.fight');
    this.ctx.toast('They stop circling. One drops low in the snow and the others spread out round you.', 5);
  }
  // the fight is over when every wolf has run, or when you reach people or fire
  updateFight() {
    const C = this.ctx.combat, mine = this.wolves.filter((w) => C.wolves.includes(w));
    if (this.ctx.nearFire() || this.unsafe(this.ctx.player.x, this.ctx.player.z, -20)) for (const w of mine) if (w.alive) { w.release(); w.mode = 'flee'; w.t = 0; this.brokeOff = true; }
    if (mine.some((w) => w.alive)) return;
    this.endFight();
  }
  endFight() {
    const C = this.ctx.combat;
    C.wolves = C.wolves.filter((w) => !this.wolves.includes(w));
    C.active = false; C.token = null; C.hud?.classList.remove('on');
    this.engaged = false;
    for (const w of this.wolves) { w.mode = 'roam'; w.root.visible = this.near; }
    this.health = this.wolves.reduce((s, w) => s + Math.max(0, w.hp) / w.maxHp, 0) / this.wolves.length;
    // a wolf that ran is regrouping somewhere behind the others: the pack's point goes with the furthest
    let far = this.wolves[0];
    for (const w of this.wolves) if (Math.hypot(w.pos.x - this.ctx.player.x, w.pos.z - this.ctx.player.z) > Math.hypot(far.pos.x - this.ctx.player.x, far.pos.z - this.ctx.player.z)) far = w;
    this.pos.set(far.pos.x, far.pos.z);
    this.setState(this.health < 0.75 ? 'retreat' : this.brokeOff ? 'return' : 'search', [this.ctx.player.x, this.ctx.player.z]);
    this.brokeOff = false;
    if (this.state === 'retreat') { this.ctx.audio.wolfChorus?.(0.8, 3, 0.7); this.ctx.emit?.('pack.retreat'); }
  }
  // you went down: they could have finished it. They don't.
  onPlayerDown() {
    for (const w of this.wolves) if (this.ctx.combat.wolves.includes(w) && w.alive) { w.release(); w.mode = 'flee'; w.t = 0; }
    this.endFight();
    this.setState('return');
    this.ctx.emit?.('pack.spared');
  }

  // ---------------------------------------------------------------- per frame
  update(dt, time) {
    if (!this.enabled || dt <= 0) { if (this.near) this.hide(); return; }
    const P = this.ctx.player;
    // thinking is cheap but not free: four times a second
    this.thinkT = (this.thinkT || 0) - dt;
    if (this.thinkT <= 0) { this.think(0.25); this.thinkT = 0.25; }
    this.t += dt;
    if (this.state === 'fight') { this.updateFight(); this.updateWolves(dt, time, true); return; }
    this.heal(dt);
    const C = this.ctx.combat, dNear = Math.hypot(P.x - this.pos.x, P.z - this.pos.y);
    const armed = this.state === 'stalk' && dNear < 45;
    if (armed !== !!C.armed) { C.armed = armed; C.hud?.classList.toggle('on', armed || C.active); }
    if (armed) {
      // something moves behind you: a growl, low, from the side you are not watching
      this.growlT = (this.growlT ?? 6) - dt;
      if (this.growlT <= 0) { this.growlT = 7 + Math.random() * 8; this.ctx.audio.growl?.({ gain: 0.25, pan: C.panOf({ x: this.pos.x, z: this.pos.y }), dur: 0.6 }); }
      if (!this.toldStalk) { this.toldStalk = true; this.ctx.toast('Grey shapes between the trees, keeping pace with you. Keep the light ready.', 5); }
    }
    // the pack's point moves toward its goal; out of reach it is all there is
    const { goal, speed } = this.plan();
    if (goal && speed > 0) {
      const dx = goal[0] - this.pos.x, dz = goal[1] - this.pos.y, d = Math.hypot(dx, dz);
      if (d > 0.5) {
        this.heading += clamp(angleDiff(this.heading, Math.atan2(dx, dz)), -2 * dt, 2 * dt);
        const step = Math.min(d, speed * dt);
        const nx = this.pos.x + Math.sin(this.heading) * step, nz = this.pos.y + Math.cos(this.heading) * step;
        if (this.okGround(nx, nz) && (!this.unsafe(nx, nz) || this.state === 'retreat' || this.unsafe(this.pos.x, this.pos.y))) this.pos.set(nx, nz);
        else this.heading += 0.8 * dt * 4;
      }
    }
    const dP = Math.hypot(P.x - this.pos.x, P.z - this.pos.y);
    if (dP < NEAR && !this.near) this.place();
    else if (dP > NEAR + 40 && this.near) this.hide();
    if (this.near) this.updateWolves(dt, time, false);
    // voices in the dark: now and then the pack howls, near or far
    this.howlT -= dt;
    if (this.howlT <= 0) {
      const h = this.ctx.clock().h, night = h < 6.5 || h > 18;
      this.howlT = (night ? 45 : 120) + Math.random() * 90;
      if (dP < 900 && this.state !== 'rest' && this.state !== 'stalk') {
        this.ctx.audio.wolfChorus?.(0, 2 + Math.floor(Math.random() * 3), clamp(dP / 700, 0.25, 0.95));
        if (dP < 700) this.ctx.emit?.('pack.howl');
      }
    }
  }
  // the wolves come into being where the pack is: on its trail, in its formation
  place() {
    this.near = true;
    this.wolves.forEach((w, i) => {
      const [x, z] = this.slot(i);
      w.pos.set(x, terrainHeight(x, z), z);
      w.heading = this.heading; w.speed = 0; w.mode = 'roam'; w.root.visible = true;
    });
  }
  hide() { this.near = false; for (const w of this.wolves) { if (w.mode === 'roam') w.root.visible = false; } }
  updateWolves(dt, time, fighting) {
    const P = this.ctx.player, ph = this.ctx.physics;
    this.wolves.forEach((w, i) => {
      if (fighting && this.ctx.combat.wolves.includes(w)) return; // Combat drives them
      if (w.mode !== 'roam') return;
      const [gx, gz] = this.slot(i);
      const dx = gx - w.pos.x, dz = gz - w.pos.z, d = Math.hypot(dx, dz);
      const { speed } = this.plan();
      let want = d < 0.8 ? 0 : clamp(speed + (d - 2) * 0.6, 0, SPEED.run);
      const h = this.steer({ pos: { x: w.pos.x, y: w.pos.z }, packI: i }, gx, gz);
      // the lantern held up and on me: back off
      const toW = Math.atan2(w.pos.x - P.x, w.pos.z - P.z), dw = Math.hypot(w.pos.x - P.x, w.pos.z - P.z);
      if (this.ctx.sense.lantern && dw < 11 && Math.cos(angleDiff(this.ctx.heading(), toW)) > 0.5) { w.fear = damp(w.fear, 1, 4, dt); want = Math.max(want, 3.5); }
      else w.fear = damp(w.fear, 0, 1.5, dt);
      const holding = d < 1.2 && (this.state === 'guard' || this.state === 'stalk');
      const face = w.fear > 0.5 ? toW : holding ? Math.atan2(P.x - w.pos.x, P.z - w.pos.z) : h;
      w.heading += clamp(angleDiff(w.heading, face), -4 * dt, 4 * dt);
      w.speed = damp(w.speed, want, 3, dt);
      w.pos.x += Math.sin(w.heading) * w.speed * dt; w.pos.z += Math.cos(w.heading) * w.speed * dt;
      ph.resolve(w.pos, 0.35, 0.8, 0.6);
      w.pos.y = ph.groundHeight(w.pos.x, w.pos.z, w.pos.y + 0.3);
      const gait = w.speed > 3.6 ? 2 : 1;
      const stalking = this.state === 'stalk' || this.state === 'track' || this.state === 'search';
      const toP = Math.atan2(P.x - w.pos.x, P.z - w.pos.z);
      const guard = this.state === 'guard';
      w.animate(dt, time, gait, stalking ? 0.45 : guard ? 0.3 : this.state === 'rest' ? 0.9 : 0, this.state === 'stalk' ? 0.2 : guard ? 0.55 : 0, stalking || guard ? toP : w.heading);
    });
    // the point follows the wolves it stands for, so a wolf held up by trees doesn't leave the pack behind
    if (!fighting) {
      const lead = this.wolves[0];
      if (lead.mode === 'roam' && Math.hypot(lead.pos.x - this.pos.x, lead.pos.z - this.pos.y) > 6) this.pos.set(lerp(this.pos.x, lead.pos.x, 0.05), lerp(this.pos.y, lead.pos.z, 0.05));
    }
  }

  // ---------------------------------------------------------------- save
  get saveData() { return { x: +this.pos.x.toFixed(1), z: +this.pos.y.toFixed(1), state: this.state === 'fight' ? 'search' : this.state, wp: this.wp, hp: this.wolves.map((w) => w.hp), health: this.health }; }
  restore(s) {
    if (!s) return;
    this.pos.set(s.x, s.z); this.wp = s.wp || 1; this.state = s.state || 'patrol'; this.health = s.health ?? 1;
    if (Array.isArray(s.hp)) this.wolves.forEach((w, i) => { w.hp = s.hp[i] ?? 2; });
  }
  heal(dt) { if (this.state === 'rest') for (const w of this.wolves) w.hp = Math.min(w.maxHp, w.hp + dt / 120); this.health = this.wolves.reduce((s, w) => s + Math.max(0, w.hp) / w.maxHp, 0) / this.wolves.length; }
}
