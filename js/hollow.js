// Hollow: the village up the old north road. Six log houses round a small
// square, a well, a bench, and the bell tower whose bell did not ring on the
// longest night. Its people stand in their doorways and say nothing; their
// heads turn, slowly, to follow whoever walks through.
import * as THREE from 'three';
import { terrainHeight, LAYOUT } from './terrain.js?v=1796725225';
import { buildHouse, bakeStatic, createMaterials } from './cabin.js?v=1796725225';
import { mulberry32, damp, angleDiff, clamp } from './util.js?v=1796725225';

const HC = LAYOUT.hollow;
// a point on a ring round the square: angle 0 points back down the road (+z)
export const ring = (a, r) => [HC.x + Math.sin(a) * r, HC.z + Math.cos(a) * r];

export class Hollow {
  constructor({ scene, T, physics }) {
    this.scene = scene;
    const M = this.M = createMaterials(T);
    const g = this.group = new THREE.Group(); g.name = 'hollow'; scene.add(g);
    const rnd = mulberry32(77);
    const L = (o) => new THREE.MeshLambertMaterial(o);
    const mesh = (geo, mat, parent, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; parent.add(m); return m; };
    this.houses = [];
    this.doorsteps = [];

    // ---- houses round the square, all facing in; none on the road side
    const angles = [0.85, 1.6, 2.35, 3.95, 4.7, 5.45];
    angles.forEach((a, i) => {
      const W = 5.2 + rnd() * 1.6, D = 4.4 + rnd() * 1.0, R = 15 + rnd() * 2.5;
      const h = buildHouse(M, T, {
        seed: 40 + i, W, D, WH: 2.2 + rnd() * 0.3, RH: 1.5 + rnd() * 0.4, interior: false, chimney: rnd() < 0.8, icicles: rnd() < 0.5,
        openings: [
          { wall: 'front', type: 'window', u0: -W / 2 + 0.6, u1: -W / 2 + 1.45, v0: 0.95, v1: 1.7, lit: i % 2 === 0, dim: true, shutters: true },
          { wall: 'front', type: 'window', u0: W / 2 - 1.45, u1: W / 2 - 0.6, v0: 0.95, v1: 1.7, lit: false, shutters: true },
          { wall: 'left', type: 'window', u0: -0.4, u1: 0.4, v0: 1.0, v1: 1.6, lit: i === 1, dim: true },
        ],
      }, physics);
      const [x, z] = ring(a, R);
      const rot = a + Math.PI;
      const y = terrainHeight(x, z);
      h.root.position.set(x, y, z); h.root.rotation.y = rot;
      g.add(h.root); h.root.updateMatrixWorld(true);
      // a closed plank door in the middle of the front wall, and a step
      const { box, FL } = h;
      box(0.95, 1.95, 0.08, M.planks, 0, FL + 0.97, D / 2 + 0.06, 1.4);
      box(1.1, 0.08, 0.1, M.trim, 0, FL + 1.98, D / 2 + 0.08);
      box(1.3, FL, 0.8, M.planks, 0, FL / 2 - 0.05, D / 2 + 0.45, 1.4);
      box(1.3, 0.06, 0.75, M.snowShade, 0, FL + 0.01, D / 2 + 0.45);
      bakeStatic(h.stat);
      physics.addBox(x, z, W / 2 + 0.15, D / 2 + 0.15, rot);
      this.houses.push(h);
      this.doorsteps.push(new THREE.Vector3(0, 0, D / 2 + 1.25).applyAxisAngle(new THREE.Vector3(0, 1, 0), rot).add(new THREE.Vector3(x, 0, z)));
    });

    // ---- the well and a bench on the square
    {
      const [wx, wz] = ring(1.2, 5.5), wy = terrainHeight(wx, wz);
      const well = new THREE.Group(); well.position.set(wx, wy, wz); g.add(well);
      for (let k = 0; k < 10; k++) {
        const a = k / 10 * Math.PI * 2;
        const b = mesh(new THREE.BoxGeometry(0.42, 0.75, 0.2), M.stone, well, Math.cos(a) * 0.72, 0.37, Math.sin(a) * 0.72); b.rotation.y = -a + Math.PI / 2;
      }
      mesh(new THREE.CylinderGeometry(0.9, 0.9, 0.08, 14), M.snow, well, 0, 0.78, 0).scale.set(1, 1, 1);
      mesh(new THREE.CylinderGeometry(0.62, 0.62, 0.09, 14), M.black, well, 0, 0.8, 0);
      for (const s of [-1, 1]) mesh(new THREE.BoxGeometry(0.12, 1.7, 0.12), M.log, well, s * 0.8, 0.85, 0);
      mesh(new THREE.CylinderGeometry(0.07, 0.07, 1.8, 6), M.log, well, 0, 1.55, 0).rotation.z = Math.PI / 2;
      const rf = mesh(new THREE.ConeGeometry(1.25, 0.7, 4), M.roof, well, 0, 2.05, 0); rf.rotation.y = Math.PI / 4;
      mesh(new THREE.ConeGeometry(1.2, 0.35, 4), M.snow, well, 0, 2.27, 0).rotation.y = Math.PI / 4;
      mesh(new THREE.CylinderGeometry(0.008, 0.008, 1.0, 4), M.rope, well, 0.1, 1.05, 0);
      physics.addCircle(wx, wz, 0.95);
      this.wellPos = new THREE.Vector3(wx, wy, wz);
      const [bx, bz] = ring(4.95, 7.5), by = terrainHeight(bx, bz);
      const bench = new THREE.Group(); bench.position.set(bx, by, bz); bench.rotation.y = 4.95 + Math.PI; g.add(bench);
      mesh(new THREE.BoxGeometry(1.8, 0.07, 0.4), M.planks, bench, 0, 0.45, 0);
      mesh(new THREE.BoxGeometry(1.8, 0.05, 0.38), M.snow, bench, 0, 0.5, 0.0).scale.set(1, 1, 0.5);
      for (const s of [-0.75, 0.75]) mesh(new THREE.BoxGeometry(0.08, 0.45, 0.36), M.log, bench, s, 0.22, 0);
      physics.addCircle(bx, bz, 0.5);
      this.benchPos = new THREE.Vector3(bx, by, bz); this.benchRot = bench.rotation.y;
    }

    // ---- the bell tower, at the head of the square
    {
      const [tx, tz] = ring(Math.PI, 7.5), ty = terrainHeight(tx, tz);
      const t = new THREE.Group(); t.position.set(tx, ty, tz); t.rotation.y = 0; g.add(t);
      const H = 6.4, S = 1.25;
      for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        const post = mesh(new THREE.CylinderGeometry(0.13, 0.17, H + 0.4, 7), M.log, t, sx * S, (H + 0.4) / 2, sz * S);
        post.rotation.set(-sz * 0.03, 0, sx * 0.03);
      }
      // cross bracing on three sides, the fourth open for the ladder
      const brace = (x0, z0, x1, z1, y0, y1) => {
        const a = new THREE.Vector3(x0, y0, z0), b = new THREE.Vector3(x1, y1, z1), m = a.clone().add(b).multiplyScalar(0.5);
        const L2 = a.distanceTo(b);
        const c = mesh(new THREE.CylinderGeometry(0.06, 0.06, L2, 5), M.log, t, m.x, m.y, m.z);
        c.lookAt(b.clone().add(t.position)); c.rotateX(Math.PI / 2);
      };
      for (const [x0, z0, x1, z1] of [[-S, -S, S, -S], [-S, -S, -S, S], [S, -S, S, S]]) { brace(x0, z0, x1, z1, 0.6, 3.6); brace(x1, z1, x0, z0, 0.6, 3.6); }
      // platform, low walls, roof
      mesh(new THREE.BoxGeometry(S * 2 + 0.6, 0.14, S * 2 + 0.6), M.planks, t, 0, H - 1.6, 0);
      for (const [x, z, w, d] of [[0, -S - 0.25, S * 2 + 0.6, 0.08], [0, S + 0.25, S * 2 + 0.6, 0.08], [-S - 0.25, 0, 0.08, S * 2 + 0.6], [S + 0.25, 0, 0.08, S * 2 + 0.6]]) mesh(new THREE.BoxGeometry(w, 0.7, d), M.planks, t, x, H - 1.2, z);
      const roof = mesh(new THREE.ConeGeometry(S * 1.95, 1.6, 4), M.roof, t, 0, H + 0.95, 0); roof.rotation.y = Math.PI / 4;
      mesh(new THREE.ConeGeometry(S * 1.9, 0.9, 4), M.snow, t, 0, H + 1.4, 0).rotation.y = Math.PI / 4;
      // the bell: a lathe profile, hanging dead still from its yoke
      mesh(new THREE.BoxGeometry(S * 2, 0.18, 0.2), M.log, t, 0, H - 0.1, 0);
      const prof = [[0.0, 0.0], [0.42, 0.0], [0.4, 0.08], [0.34, 0.22], [0.27, 0.5], [0.25, 0.62], [0.18, 0.7], [0.0, 0.72]].map(([r, y]) => new THREE.Vector2(r, y));
      const bell = mesh(new THREE.LatheGeometry(prof, 16), L({ color: '#8a6a3a', emissive: '#1a1004' }), t, 0, H - 0.95, 0);
      bell.material.side = THREE.DoubleSide;
      this.bell = bell;
      // the rope, cut: a short end under the bell, the rest coiled in the snow below
      mesh(new THREE.CylinderGeometry(0.018, 0.018, 1.3, 5), M.rope, t, 0.05, H - 1.6, 0.05);
      const coil = mesh(new THREE.TorusGeometry(0.28, 0.035, 5, 14), M.rope, t, 0.4, 0.06, 0.6); coil.rotation.x = Math.PI / 2;
      mesh(new THREE.TorusGeometry(0.2, 0.035, 5, 12), M.rope, t, 0.42, 0.11, 0.62).rotation.x = Math.PI / 2 - 0.2;
      // ladder up the open (south) side
      for (const s of [-0.3, 0.3]) mesh(new THREE.BoxGeometry(0.07, H - 1.5, 0.07), M.log, t, s, (H - 1.5) / 2, S + 0.15).rotation.x = -0.12;
      for (let k = 0; k < 11; k++) mesh(new THREE.BoxGeometry(0.65, 0.05, 0.06), M.log, t, 0, 0.35 + k * 0.42, S + 0.15 - (0.35 + k * 0.42) * 0.12 + 0.3);
      for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) physics.addCircle(tx + sx * S, tz + sz * S, 0.22);
      // a lantern up on the platform, unlit until someone up there wants to be seen
      this.towerLamp = mesh(new THREE.BoxGeometry(0.16, 0.22, 0.16), L({ color: '#3a2a18', emissive: '#ff9a3c', emissiveIntensity: 0 }), t, -0.7, H - 1.05, S - 0.1);
      this.towerLampPos = new THREE.Vector3(tx - 0.7, ty + H - 1.05, tz + S - 0.1);
      this.tower = new THREE.Vector3(tx, ty, tz);
      this.ropePos = new THREE.Vector3(tx + 0.4, ty, tz + 0.6);
      bakeStatic(t, {});
    }

    // ---- a chalk slate propped by the door of the second house
    {
      const ds = this.doorsteps[1];
      const c = document.createElement('canvas'); c.width = 64; c.height = 48;
      const x2 = c.getContext('2d'); x2.fillStyle = '#26292c'; x2.fillRect(0, 0, 64, 48);
      x2.strokeStyle = '#6b5641'; x2.lineWidth = 4; x2.strokeRect(2, 2, 60, 44);
      x2.fillStyle = '#d9dcd8'; x2.font = 'bold 9px monospace'; x2.textAlign = 'center';
      x2.fillText("DON'T LET", 32, 17); x2.fillText('HER RING IT', 32, 28);
      x2.font = '7px monospace'; x2.fillStyle = '#b9bcb8'; x2.fillText('she has to', 36, 40);
      const tex = new THREE.CanvasTexture(c); tex.magFilter = tex.minFilter = THREE.NearestFilter; tex.colorSpace = THREE.SRGBColorSpace;
      const a = angles[1] + Math.PI;
      const p = ds.clone().add(new THREE.Vector3(1.0, 0, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), a));
      p.y = terrainHeight(p.x, p.z);
      const slate = mesh(new THREE.BoxGeometry(0.5, 0.38, 0.03), [M.planks, M.planks, M.planks, M.planks, L({ map: tex }), M.planks], g, p.x, p.y + 0.28, p.z);
      slate.rotation.set(-0.25, a, 0);
      this.slatePos = p;
    }

    // ---- the people of Hollow
    this.people = [];
    const coats = ['#4a4038', '#3a4250', '#5a3a34', '#3d4a3e', '#55504a', '#463a4a'];
    const person = (pos, face, { h = 1.0, coat = coats[0], shawl = null, child = false, sit = false } = {}) => {
      const root = new THREE.Group(); root.position.copy(pos); root.rotation.y = face; g.add(root);
      const cm = L({ color: coat }), skin = L({ color: '#c9a58a' }), dark = L({ color: '#2a2622' });
      const s = child ? 0.62 : h;
      if (sit) {
        mesh(new THREE.CylinderGeometry(0.2 * s, 0.24 * s, 0.6 * s, 8), cm, root, 0, 0.75 * s, -0.05);
        mesh(new THREE.BoxGeometry(0.36 * s, 0.16 * s, 0.42 * s), cm, root, 0, 0.52 * s, 0.15 * s);
        for (const sx of [-0.09, 0.09]) mesh(new THREE.CylinderGeometry(0.06 * s, 0.06 * s, 0.45 * s, 6), dark, root, sx * s, 0.25 * s, 0.33 * s);
      } else {
        mesh(new THREE.CylinderGeometry(0.17 * s, 0.3 * s, 1.15 * s, 9), cm, root, 0, 0.6 * s, 0);
        mesh(new THREE.CylinderGeometry(0.2 * s, 0.17 * s, 0.35 * s, 9), cm, root, 0, 1.33 * s, 0);
      }
      const torsoTop = sit ? 1.08 * s : 1.5 * s;
      for (const sx of [-1, 1]) {
        const arm = mesh(new THREE.CylinderGeometry(0.055 * s, 0.065 * s, 0.6 * s, 6), cm, root, sx * 0.22 * s, torsoTop - 0.33 * s, 0.02);
        arm.rotation.z = sx * 0.08;
        if (sit) { arm.rotation.x = -0.6; arm.position.z += 0.12 * s; }
      }
      const head = new THREE.Group(); head.position.set(0, torsoTop + 0.12 * s, 0); root.add(head);
      mesh(new THREE.SphereGeometry(0.12 * s, 10, 8), skin, head, 0, 0.02 * s, 0);
      if (shawl) {
        const sh = mesh(new THREE.SphereGeometry(0.15 * s, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.62), L({ color: shawl }), head, 0, 0.03 * s, -0.02 * s);
        sh.scale.set(1, 1.1, 1.1);
        mesh(new THREE.ConeGeometry(0.2 * s, 0.35 * s, 8), L({ color: shawl }), head, 0, -0.2 * s, -0.05 * s);
      } else {
        mesh(new THREE.CylinderGeometry(0.13 * s, 0.14 * s, 0.13 * s, 9), L({ color: '#3b3530' }), head, 0, 0.12 * s, 0);
        mesh(new THREE.CylinderGeometry(0.16 * s, 0.16 * s, 0.03 * s, 9), L({ color: '#3b3530' }), head, 0, 0.06 * s, 0);
      }
      // mouths pressed shut: a dark line, no more
      mesh(new THREE.BoxGeometry(0.06 * s, 0.008 * s, 0.01), dark, head, 0, -0.04 * s, 0.115 * s);
      for (const sx of [-0.04, 0.04]) mesh(new THREE.BoxGeometry(0.018 * s, 0.012 * s, 0.01), dark, head, sx * s, 0.03 * s, 0.112 * s);
      physics.addCircle(pos.x, pos.z, child ? 0.22 : 0.3);
      const p = { root, head, face, look: 0, pos: pos.clone(), eye: pos.clone().setY(pos.y + torsoTop + 0.1 * s), lag: 0.4 + rnd() * 1.2 };
      this.people.push(p);
      return p;
    };
    const atStep = (i, side = 0) => {
      const v = this.doorsteps[i].clone();
      const a = angles[i] + Math.PI;
      v.add(new THREE.Vector3(side, 0, -0.35).applyAxisAngle(new THREE.Vector3(0, 1, 0), a));
      v.y = terrainHeight(v.x, v.z);
      return [v, a];
    };
    let [p0, a0] = atStep(0); this.woman = person(p0, a0, { coat: coats[2], shawl: '#7a3a30' });
    [p0, a0] = atStep(2); person(p0, a0, { coat: coats[1], h: 1.05 });
    [p0, a0] = atStep(3, 0.5); person(p0, a0, { coat: coats[3], shawl: '#5a5560', h: 0.95 });
    [p0, a0] = atStep(4); person(p0, a0, { coat: coats[4], h: 1.08 });
    [p0, a0] = atStep(5, -0.4); person(p0, a0, { coat: coats[5], shawl: '#4a5a6a', h: 0.97 });
    {
      const b = this.benchPos.clone(); b.y = terrainHeight(b.x, b.z) - 0.02;
      this.oldman = person(b, this.benchRot, { coat: '#4f4a44', sit: true });
    }
    {
      const w = this.wellPos.clone().add(new THREE.Vector3(-0.2, 0, 1.25)); w.y = terrainHeight(w.x, w.z);
      this.boy = person(w, Math.PI * 1.2, { coat: '#6a3a30', child: true });
    }
    this.turnAll = 0; // 1: every head turns to the tower
  }

  // heads follow the visitor, each a beat late; when turnAll is set they all look up at the tower
  update(dt, time, player) {
    // the village is ~210 m north of the cabin, deep in fog from there: don't draw it at all until near
    const far = Math.hypot(player.x - HC.x, player.z - HC.z) > 120;
    this.group.visible = !far;
    if (far) return;
    for (const p of this.people) {
      const dx = player.x - p.pos.x, dz = player.z - p.pos.z, d = Math.hypot(dx, dz);
      let want = d < 26 ? angleDiff(p.face, Math.atan2(dx, dz)) : 0;
      let up = 0;
      if (this.turnAll > 0) {
        want = angleDiff(p.face, Math.atan2(this.tower.x - p.pos.x, this.tower.z - p.pos.z));
        up = -0.35 * this.turnAll;
      }
      want = clamp(want, -1.3, 1.3);
      p.look = damp(p.look, want, this.turnAll > 0 ? 3 : 1.2 / p.lag, dt);
      p.head.rotation.y = p.look;
      p.head.rotation.x = damp(p.head.rotation.x, up, 2, dt);
      p.root.rotation.y = p.face + p.look * 0.15;
    }
    if (this.lampOn !== undefined) this.towerLamp.material.emissiveIntensity = this.lampOn * (1.3 + Math.sin(time * 9) * 0.15 + Math.random() * 0.1);
  }
}
