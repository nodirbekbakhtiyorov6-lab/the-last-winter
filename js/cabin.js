// The settlement: a hand-built log cabin with an explorable interior,
// a second lit house, a shed, porch & steps, woodpile, fence, lanterns.
// Static parts are baked per material to keep draw calls low.
import * as THREE from 'three';
import { mergeGeometries } from '../lib/BufferGeometryUtils.js';
import { mulberry32, lerp } from './util.js?v=1796725225';
import { terrainHeight, LAYOUT } from './terrain.js?v=1796725225';

// ------------------------------------------------------------------ helpers
function boxUV(geo, w, h, d, density) {
  const uv = geo.attributes.uv;
  // BoxGeometry faces: px, nx, py, ny, pz, nz (4 verts each)
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) {
    for (let k = 0; k < 4; k++) {
      const i = f * 4 + k;
      uv.setXY(i, uv.getX(i) * dims[f][0] * density, uv.getY(i) * dims[f][1] * density);
    }
  }
  return geo;
}

export function bakeStatic(root, { cast = true, receive = true } = {}) {
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const buckets = new Map();
  const m = new THREE.Matrix4();
  root.traverse((o) => {
    if (!o.isMesh) return;
    let g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name);
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    g.clearGroups();
    m.multiplyMatrices(inv, o.matrixWorld);
    g.applyMatrix4(m);
    const key = o.material.uuid;
    if (!buckets.has(key)) buckets.set(key, { mat: o.material, geos: [], cast: o.castShadow !== false });
    buckets.get(key).geos.push(g);
  });
  while (root.children.length) root.remove(root.children[0]);
  for (const b of buckets.values()) {
    const merged = mergeGeometries(b.geos, false);
    const mesh = new THREE.Mesh(merged, b.mat);
    mesh.castShadow = cast && b.cast;
    mesh.receiveShadow = receive;
    root.add(mesh);
  }
}

function logGeo(len, r, segs = 8) {
  const g = new THREE.CylinderGeometry(r, r * 1.04, len, segs, 1);
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) {
    const u = uv.getX(i), v = uv.getY(i);
    uv.setXY(i, v * len * 0.9, u * 1.0);
  }
  return g;
}

export function createMaterials(T) {
  const L = (opts) => new THREE.MeshLambertMaterial(opts);
  const planks2 = T.planks.clone(); planks2.needsUpdate = true;
  return {
    log: L({ map: T.log }),
    trim: L({ color: '#a9bccd', map: T.planks }),
    plaster: L({ color: '#d9d2c4', map: T.snow }),
    brass: L({ color: '#e0a64a', map: T.metal, emissive: '#2a1a08' }),
    cloth: L({ color: '#c46a4e', map: T.blanket }),
    rope: L({ color: '#a08a66', map: T.fur }),
    herbs: L({ color: '#8d9461', map: T.fur }),
    logEnd: L({ color: '#7a6150', map: T.log }),
    planks: L({ map: T.planks }),
    dark: L({ color: '#6b5a4f', map: T.planks }),
    floor: L({ map: T.floor }),
    roof: L({ map: T.roof }),
    stone: L({ map: T.stone }),
    snow: L({ color: '#e6edf5', map: T.snow }),
    snowShade: L({ color: '#c3cfdd', map: T.snow }),
    ice: L({ color: '#b9d0e6', emissive: '#22303e' }),
    glow: new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffb15e').multiplyScalar(2.6), fog: false }),
    glowDim: new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff9c48').multiplyScalar(1.7), fog: false }),
    glassDark: L({ color: '#1b2633', emissive: '#0b1016' }),
    black: new THREE.MeshBasicMaterial({ color: '#070504' }),
    metal: L({ map: T.metal }),
    fabric: L({ map: T.fabric }),
    leather: L({ map: T.leather }),
    fur: L({ map: T.fur }),
    rug: L({ map: T.rug }),
    blanket: L({ map: T.blanket }),
    paper: L({ map: T.paper, emissive: '#1a150f' }),
    pottery: L({ color: '#7d5a44', map: T.metal }),
    candle: L({ color: '#e8dcc0', emissive: '#3a2a18' }),
    flame: new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff6a14').multiplyScalar(2.2), fog: false }),
    flameCore: new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffb04a').multiplyScalar(2.6), fog: false }),
    ember: new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff5a1a').multiplyScalar(2.2), fog: false }),
  };
}

// ------------------------------------------------------------------ building
export function buildHouse(M, T, opts, physics) {
  const rng = mulberry32(opts.seed || 1);
  const { W, D, WH = 2.6, lit = true, interior = false, chimney = true, ov = 0.55, ovz = 0.55, RH = 1.9 } = opts;
  const root = new THREE.Group();
  const stat = new THREE.Group(); // baked later
  root.add(stat);
  const dyn = new THREE.Group();
  root.add(dyn);

  const FL = opts.FL ?? 0.55;
  const rl = 0.16, step = 0.29;
  const nRows = Math.round(WH / step);
  const WT = FL + rl + (nRows - 1) * step + rl * 0.9;
  const openings = opts.openings;

  const add = (geo, mat, x, y, z, parent = stat) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = true; m.receiveShadow = true;
    parent.add(m);
    return m;
  };
  const box = (w, h, d, mat, x, y, z, density = 1.6, parent = stat) => add(boxUV(new THREE.BoxGeometry(w, h, d), w, h, d, density), mat, x, y, z, parent);

  // wall frame helper: wall-local (u along wall, v height above floor, n outward) -> local xyz
  const WALLS = {
    front: { axis: 'x', fixed: D / 2, sign: 1, off: 0, len: W },
    back: { axis: 'x', fixed: -D / 2, sign: -1, off: 0, len: W },
    right: { axis: 'z', fixed: W / 2, sign: 1, off: step / 2, len: D },
    left: { axis: 'z', fixed: -W / 2, sign: -1, off: step / 2, len: D },
  };
  const wp = (wall, u, v, n) => {
    const w = WALLS[wall];
    if (w.axis === 'x') return [u, FL + v, w.fixed + n * w.sign];
    return [w.fixed + n * w.sign, FL + v, u];
  };
  const wbox = (wall, u, v, n, du, dv, dn, mat, parent = stat) => {
    const w = WALLS[wall];
    const [x, y, z] = wp(wall, u, v, n);
    if (w.axis === 'x') return box(du, dv, dn, mat, x, y, z, 1.6, parent);
    return box(dn, dv, du, mat, x, y, z, 1.6, parent);
  };

  const WALL_ROT = { front: 0, back: Math.PI, right: Math.PI / 2, left: -Math.PI / 2 };
  const wshape = (wall, u, v, n, geo, mat) => {
    const [x, y, z] = wp(wall, u, v, n);
    const m = add(geo, mat, x, y, z);
    m.rotation.y = WALL_ROT[wall];
    return m;
  };

  // ---- foundation of stacked stones
  box(W + 0.7, FL + 0.5, D + 0.7, M.stone, 0, (FL - 0.5) / 2 - 0.02, 0, 1.2);

  // ---- log walls with openings cut out
  for (const [name, w] of Object.entries(WALLS)) {
    const ext = 0.32;
    for (let i = 0; i < nRows; i++) {
      const v = rl + i * step + w.off;
      if (v > WT - FL + 0.02) continue;
      let spans = [[-w.len / 2 - ext, w.len / 2 + ext]];
      for (const o of openings.filter((o) => o.wall === name)) {
        if (v > o.v0 - rl * 0.4 && v < o.v1 + rl * 0.4) {
          const next = [];
          for (const [a, b] of spans) {
            if (o.u1 <= a || o.u0 >= b) { next.push([a, b]); continue; }
            if (o.u0 > a) next.push([a, o.u0]);
            if (o.u1 < b) next.push([o.u1, b]);
          }
          spans = next;
        }
      }
      for (const [a, b] of spans) {
        const len = b - a;
        if (len < 0.12) continue;
        const g = logGeo(len, rl * (0.94 + rng() * 0.1));
        const mesh = new THREE.Mesh(g, M.log);
        const [x, y, z] = wp(name, (a + b) / 2, v, 0);
        mesh.position.set(x, y, z);
        if (w.axis === 'x') mesh.rotation.z = Math.PI / 2;
        else mesh.rotation.x = Math.PI / 2;
        mesh.rotation.y += (rng() - 0.5) * 0.004;
        stat.add(mesh);
      }
    }
    // chinking behind logs so no light leaks between them
    const inner = 0.05;
    const segs = [[-w.len / 2, w.len / 2]];
    let cut = segs;
    for (const o of openings.filter((o) => o.wall === name)) {
      const next = [];
      for (const [a, b] of cut) {
        if (o.u1 <= a || o.u0 >= b) { next.push([a, b]); continue; }
        if (o.u0 > a) next.push([a, o.u0]);
        if (o.u1 < b) next.push([o.u1, b]);
      }
      cut = next;
      // chinking above & below the opening
      const hAbove = WT - FL - o.v1;
      if (hAbove > 0.02) wbox(name, (o.u0 + o.u1) / 2, o.v1 + hAbove / 2, 0, o.u1 - o.u0, hAbove, inner, M.dark);
      if (o.v0 > 0.02) wbox(name, (o.u0 + o.u1) / 2, o.v0 / 2, 0, o.u1 - o.u0, o.v0, inner, M.dark);
    }
    for (const [a, b] of cut) wbox(name, (a + b) / 2, (WT - FL) / 2, 0, b - a, WT - FL, inner, M.dark);
  }

  // ---- openings: frames, glass, shutters, door
  const result = { root, lights: [], halos: [], windows: [] };
  for (const o of openings) {
    const du = o.u1 - o.u0, dv = o.v1 - o.v0, uc = (o.u0 + o.u1) / 2;
    const fd = 0.44; // frame depth
    wbox(o.wall, o.u0 - 0.05, o.v0 + dv / 2, 0, 0.1, dv + 0.1, fd, M.dark);
    wbox(o.wall, o.u1 + 0.05, o.v0 + dv / 2, 0, 0.1, dv + 0.1, fd, M.dark);
    wbox(o.wall, uc, o.v1 + 0.06, 0, du + 0.22, 0.12, fd, M.dark);
    if (o.type === 'window') {
      wbox(o.wall, uc, o.v0 - 0.04, 0.05, du + 0.24, 0.08, fd + 0.12, M.dark);
      // snow on the sill
      wbox(o.wall, uc, o.v0 + 0.02, 0.2, du + 0.16, 0.07, 0.16, M.snow);
      const glass = o.lit ? (o.dim ? M.glowDim : M.glow) : M.glassDark;
      wbox(o.wall, uc, o.v0 + dv / 2, 0, du, dv, 0.03, glass);
      // mullions (cross), both sides
      for (const n of [0.05, -0.05]) {
        wbox(o.wall, uc, o.v0 + dv / 2, n, 0.06, dv, 0.04, M.dark);
        wbox(o.wall, uc, o.v0 + dv / 2, n, du, 0.06, 0.04, M.dark);
      }
      // shutters folded open
      if (opts.carved !== false) {
        // carved window surround: side boards, pediment with snow, toothed apron
        const tw = 0.13;
        for (const uu of [o.u0 - 0.1, o.u1 + 0.1]) wbox(o.wall, uu, o.v0 + dv / 2, 0.24, tw, dv + 0.34, 0.05, M.trim);
        wbox(o.wall, uc, o.v1 + 0.2, 0.25, du + 0.5, 0.13, 0.06, M.trim);
        const pw = du / 2 + 0.3;
        const ped = new THREE.Shape();
        ped.moveTo(-pw, 0); ped.lineTo(pw, 0); ped.lineTo(0, 0.3); ped.lineTo(-pw, 0);
        wshape(o.wall, uc, o.v1 + 0.26, 0.2, new THREE.ExtrudeGeometry(ped, { depth: 0.06, bevelEnabled: false }), M.trim);
        const sn = wbox(o.wall, uc, o.v1 + 0.29, 0.3, du + 0.5, 0.05, 0.13, M.snow);
        wbox(o.wall, uc, o.v0 - 0.19, 0.24, du + 0.5, 0.13, 0.05, M.trim);
        for (let k = -2; k <= 2; k++) wbox(o.wall, uc + k * (du + 0.4) / 5, o.v0 - 0.31, 0.24, 0.07, 0.1, 0.05, M.trim);
        wbox(o.wall, uc, o.v1 + 0.42, 0.25, 0.09, 0.09, 0.06, M.trim); // finial
      }
      if (o.shutters) {
        for (const side of [-1, 1]) {
          const su = side < 0 ? o.u0 - 0.28 - du * 0.27 : o.u1 + 0.28 + du * 0.27;
          wbox(o.wall, su, o.v0 + dv / 2, 0.28, du * 0.5, dv + 0.08, 0.05, M.planks);
          wbox(o.wall, su, o.v1 + 0.08, 0.28, du * 0.5, 0.05, 0.07, M.snow);
        }
      }
      if (o.lit) {
        const [x, y, z] = wp(o.wall, uc, o.v0 + dv / 2, 0.45);
        result.halos.push({ pos: new THREE.Vector3(x, y, z), size: o.dim ? 1.1 : 1.5, color: o.dim ? '#ff9a4a' : '#ffb55e', strength: o.dim ? 0.2 : 0.32 });
        result.windows.push(new THREE.Vector3(x, y, z));
      }
    }
  }

  // ---- gables (front & back) with vertical planks
  const gShape = new THREE.Shape();
  gShape.moveTo(-W / 2 - 0.2, 0);
  gShape.lineTo(W / 2 + 0.2, 0);
  gShape.lineTo(0, RH + 0.05);
  gShape.lineTo(-W / 2 - 0.2, 0);
  const gGeo = new THREE.ExtrudeGeometry(gShape, { depth: 0.12, bevelEnabled: false });
  for (const zs of [1, -1]) {
    const g = add(gGeo, M.planks, 0, WT - 0.03, zs * D / 2 - 0.06);
    if (opts.gableWindow && zs === 1) {
      box(0.5, 0.5, 0.2, M.dark, 0, WT + RH * 0.38, D / 2 + 0.04);
      box(0.36, 0.36, 0.22, lit ? M.glowDim : M.glassDark, 0, WT + RH * 0.38, D / 2 + 0.05);
      if (lit) result.halos.push({ pos: new THREE.Vector3(0, WT + RH * 0.38, D / 2 + 0.4), size: 1.2, color: '#ff9a4a', strength: 0.3 });
    }
  }

  // ---- roof: two slabs + thick snow + rolled eave snow + icicles
  const k = RH / (W / 2);
  const ang = Math.atan(k);
  const halfSpan = W / 2 + ov;
  const slabW = halfSpan / Math.cos(ang) + 0.06;
  const slabL = D + ovz * 2;
  for (const sx of [1, -1]) {
    const cx = (sx * halfSpan) / 2;
    const cy = WT + RH - (halfSpan / 2) * k;
    const nx = Math.sin(ang) * sx, ny = Math.cos(ang);
    const slab = box(slabW, 0.16, slabL, M.roof, cx + nx * 0.08, cy + ny * 0.08, 0, 1.4);
    slab.rotation.z = -sx * ang;
    const snowT = 0.3 + rng() * 0.08;
    const s = box(slabW - 0.08, snowT, slabL - 0.12, M.snow, cx + nx * (0.16 + snowT / 2), cy + ny * (0.16 + snowT / 2), 0, 1.2);
    s.rotation.z = -sx * ang;
    // rolled snow at the eave
    const ex = sx * halfSpan, ey = WT + RH - halfSpan * k + 0.18;
    const roll = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, slabL - 0.1, 7), M.snow);
    roll.rotation.x = Math.PI / 2;
    roll.position.set(ex - sx * 0.05, ey + 0.08, 0);
    stat.add(roll);
    // icicles
    if (opts.icicles !== false) {
      const icGeo = new THREE.ConeGeometry(0.035, 1, 4);
      for (let z = -slabL / 2 + 0.2; z < slabL / 2 - 0.2; z += 0.16 + rng() * 0.22) {
        if (rng() < 0.25) continue;
        const len = 0.1 + Math.pow(rng(), 2) * 0.6;
        const ic = new THREE.Mesh(icGeo, M.ice);
        ic.scale.set(1, len, 1);
        ic.rotation.x = Math.PI;
        ic.position.set(ex - sx * 0.02, ey - 0.12 - len / 2, z);
        ic.castShadow = false;
        stat.add(ic);
      }
    }
  }
  // ridge snow
  const ridge = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, slabL - 0.05, 7), M.snow);
  ridge.rotation.x = Math.PI / 2;
  ridge.position.set(0, WT + RH + 0.32, 0);
  stat.add(ridge);
  // front & back roof edge boards (barge boards)
  for (const zs of [1, -1]) {
    for (const sx of [1, -1]) {
      const b = box(slabW, 0.24, 0.08, M.dark, (sx * halfSpan) / 2, WT + RH - (halfSpan / 2) * k + 0.06, zs * (slabL / 2 + 0.02), 1.6);
      b.rotation.z = -sx * ang;
    }
  }

  // carved ridge boards crossing at the apex + fringe along the barge boards
  for (const zs of [1, -1]) {
    const zz = zs * (slabL / 2 + 0.07);
    for (const sx of [1, -1]) {
      const b = box(0.1, 1.15, 0.07, M.trim, sx * 0.2, WT + RH + 0.5, zz, 1.6);
      b.rotation.z = sx * 0.55;
    }
    for (const sx of [1, -1]) {
      let i = 0;
      for (let t = 0.1; t < 0.97; t += 0.075, i++) {
        const x = sx * halfSpan * t, y = WT + RH - halfSpan * t * k - 0.1;
        box(0.06, 0.12 + (i % 2) * 0.08, 0.04, M.trim, x, y - (i % 2) * 0.04, zz);
      }
    }
  }

  // ---- chimney
  if (chimney) {
    const cxp = -W / 2 - 0.42, czp = -D * 0.15;
    const topY = WT + RH + 1.0;
    box(1.0, WT + 0.3, 1.15, M.stone, cxp, (WT + 0.3) / 2 - 0.3, czp, 1.2);
    box(0.72, topY - WT, 0.82, M.stone, cxp + 0.08, WT + (topY - WT) / 2, czp, 1.2);
    box(0.86, 0.12, 0.96, M.stone, cxp + 0.08, topY + 0.04, czp, 1.2);
    box(0.8, 0.12, 0.9, M.snow, cxp + 0.08, topY + 0.14, czp);
    box(0.4, 0.06, 0.5, M.black, cxp + 0.08, topY + 0.2, czp);
    // snow ledge on the shoulder of the chimney
    box(1.0, 0.12, 1.15, M.snow, cxp, WT + 0.06, czp);
    result.chimneyTop = new THREE.Vector3(cxp + 0.08, topY + 0.25, czp);
    physics && (result.chimneyBox = [cxp, czp, 0.5, 0.58]);
  }

  // ---- snow drifts piled against the walls
  const driftGeo = new THREE.SphereGeometry(1, 7, 5, 0, Math.PI * 2, 0, Math.PI / 2);
  for (const [name, w] of Object.entries(WALLS)) {
    for (let u = -w.len / 2 - 0.2; u < w.len / 2 + 0.2; u += 0.9 + rng() * 0.6) {
      if (name === 'front' && interior) continue;
      const [x, , z] = wp(name, u, 0, 0.55 + rng() * 0.2);
      const d = new THREE.Mesh(driftGeo, rng() < 0.5 ? M.snow : M.snowShade);
      d.scale.set(0.6 + rng() * 0.6, 0.35 + rng() * 0.3, 0.6 + rng() * 0.5);
      d.position.set(x, -0.08, z);
      stat.add(d);
    }
  }

  result.stat = stat; result.dyn = dyn;
  result.FL = FL; result.WT = WT; result.RH = RH; result.W = W; result.D = D;
  result.box = box; result.add = add; result.wbox = wbox;
  return result;
}

// ------------------------------------------------------------------ settlement
export function buildSettlement(T, physics, quality) {
  const M = createMaterials(T);
  const group = new THREE.Group();
  const lights = [];
  const halos = [];
  const smokeSources = [];
  const interact = [];
  const flames = [];

  const place = (house, spot) => {
    const y = terrainHeight(spot.x, spot.z);
    house.root.position.set(spot.x, y, spot.z);
    house.root.rotation.y = spot.rot;
    group.add(house.root);
    house.root.updateMatrixWorld(true);
    return y;
  };
  const toWorld = (house, v) => v.clone().applyMatrix4(house.root.matrixWorld);
  const localBox = (house, spot, lx, lz, hx, hz, y0, y1) => {
    const c = Math.cos(spot.rot), s = Math.sin(spot.rot);
    const wx = spot.x + lx * c + lz * s, wz = spot.z - lx * s + lz * c;
    return physics.addBox(wx, wz, hx, hz, spot.rot, y0, y1);
  };
  const localPlatform = (house, spot, lx, lz, hx, hz, top) => {
    const c = Math.cos(spot.rot), s = Math.sin(spot.rot);
    const wx = spot.x + lx * c + lz * s, wz = spot.z - lx * s + lz * c;
    return physics.addPlatform(wx, wz, hx, hz, spot.rot, top);
  };

  // ================================================= main cabin
  const W = 7.2, D = 5.6;
  const door = { u0: -2.35, u1: -1.3, v0: 0, v1: 2.05 };
  const cab = buildHouse(M, T, {
    seed: 3, W, D, WH: 2.6, interior: true, gableWindow: true,
    openings: [
      { wall: 'front', type: 'door', ...door },
      { wall: 'front', type: 'window', u0: 0.55, u1: 1.6, v0: 0.95, v1: 1.85, lit: true, shutters: true },
      { wall: 'right', type: 'window', u0: -1.1, u1: 0.0, v0: 0.95, v1: 1.85, lit: true, shutters: true },
      { wall: 'back', type: 'window', u0: 0.9, u1: 1.8, v0: 1.0, v1: 1.8, lit: true, dim: true },
    ],
  }, physics);
  const spot = LAYOUT.cabin;
  const baseY = place(cab, spot);
  const FL = cab.FL;

  // ---- porch, steps, posts and lantern
  {
    const { box } = cab;
    const pd = 1.5;
    box(W + 0.4, 0.14, pd, M.planks, 0, FL - 0.07, D / 2 + pd / 2, 1.4);
    const dl = door.u0 - 0.15, dr = door.u1 + 0.15, pl0 = -W / 2 - 0.2, pr0 = W / 2 + 0.2;
    box(dl - pl0, 0.06, pd - 0.1, M.snow, (dl + pl0) / 2, FL + 0.03, D / 2 + pd / 2 + 0.04);
    box(pr0 - dr, 0.06, pd - 0.1, M.snow, (dr + pr0) / 2, FL + 0.03, D / 2 + pd / 2 + 0.04);
    for (const x of [-W / 2 - 0.1, W / 2 + 0.1, -0.6]) box(0.18, FL, 0.18, M.log, x, FL / 2 - 0.05, D / 2 + pd - 0.1);
    // trodden snow in front of the door (darker, thinner)
    box(1.3, 0.035, pd - 0.05, M.snowShade, (door.u0 + door.u1) / 2, FL + 0.01, D / 2 + pd / 2);
    // steps
    const sx = (door.u0 + door.u1) / 2;
    const stepTops = [FL * 0.66, FL * 0.33];
    stepTops.forEach((top, i) => {
      const z = D / 2 + pd + 0.2 + i * 0.4;
      box(1.5, top, 0.42, M.planks, sx, top / 2, z, 1.4);
      box(1.5, 0.07, 0.4, i === 0 ? M.snowShade : M.snow, sx, top + 0.02, z);
      localPlatform(cab, spot, sx, z, 0.75, 0.21, baseY + top);
    });
    localPlatform(cab, spot, 0, D / 2 + pd / 2 - 0.05, W / 2 + 0.2, pd / 2 + 0.05, baseY + FL);
    // snow banks either side of steps
    const drift = new THREE.SphereGeometry(1, 7, 5, 0, Math.PI * 2, 0, Math.PI / 2);
    for (const s of [-1, 1]) {
      const d = new THREE.Mesh(drift, M.snow);
      d.scale.set(0.5, 0.42, 0.9);
      d.position.set(sx + s * 1.05, 0, D / 2 + pd + 0.5);
      cab.stat.add(d);
    }
    // lantern post by the steps
    const lpX = sx - 1.25, lpZ = D / 2 + pd + 0.6;
    box(0.12, 2.1, 0.12, M.log, lpX, 1.05, lpZ);
    box(0.5, 0.08, 0.08, M.log, lpX + 0.2, 2.05, lpZ);
    box(0.2, 0.06, 0.2, M.snow, lpX, 2.13, lpZ);
    const lantern = new THREE.Group();
    lantern.position.set(lpX + 0.4, 1.82, lpZ);
    cab.dyn.add(lantern);
    const lbox = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.24, 0.16), M.glow);
    lantern.add(lbox);
    const lcap = new THREE.Mesh(new THREE.ConeGeometry(0.15, 0.1, 4), M.metal);
    lcap.position.y = 0.17; lcap.rotation.y = Math.PI / 4;
    lantern.add(lcap);
    halos.push({ pos: toWorld(cab, new THREE.Vector3(lpX + 0.4, 1.82, lpZ)), size: 1.5, color: '#ffb55e', strength: 0.55, flicker: true });
    const pl = new THREE.PointLight('#ff9a4c', 4.5, 9, 1.6);
    pl.position.copy(toWorld(cab, new THREE.Vector3(lpX + 0.4, 1.7, lpZ + 0.2)));
    group.add(pl);
    lights.push({ light: pl, base: 4.5, flicker: 0.15 });
    physics.addCircle(...(() => { const p = toWorld(cab, new THREE.Vector3(lpX, 0, lpZ)); return [p.x, p.z, 0.15]; })());
  }

  // ---- exterior props: woodpile, chopping block, barrel
  {
    const { box, stat } = cab;
    const wpx = W / 2 + 0.65, wpz = 1.6;
    box(0.9, 0.08, 2.4, M.planks, wpx, 0.04, wpz);
    const lg = logGeo(0.85, 0.11, 7);
    for (let row = 0; row < 6; row++) {
      for (let i = 0; i < 9 - Math.floor(row / 2); i++) {
        const m = new THREE.Mesh(lg, M.logEnd);
        m.rotation.z = Math.PI / 2;
        m.position.set(wpx + (Math.random() - 0.5) * 0.06, 0.18 + row * 0.2, wpz - 1.0 + i * 0.235 + (row % 2) * 0.11);
        stat.add(m);
      }
    }
    box(0.95, 0.16, 2.3, M.snow, wpx, 1.34, wpz);
    // lean-to roof over woodpile
    const r = box(1.2, 0.08, 2.7, M.roof, wpx + 0.1, 1.8, wpz, 1.4);
    r.rotation.z = -0.35;
    const rs = box(1.15, 0.16, 2.6, M.snow, wpx + 0.13, 1.9, wpz);
    rs.rotation.z = -0.35;
    for (const z of [wpz - 1.25, wpz + 1.25]) box(0.1, 1.8, 0.1, M.log, wpx + 0.55, 0.9, z);
    localBox(cab, spot, wpx, wpz, 0.55, 1.35, -5, 5);
    // chopping block + axe
    const cbx = W / 2 + 1.6, cbz = D / 2 + 1.2;
    const stump = new THREE.Mesh(logGeo(0.5, 0.3, 9), M.logEnd);
    stump.position.set(cbx, 0.25, cbz);
    stat.add(stump);
    box(0.62, 0.1, 0.62, M.snow, cbx, 0.52, cbz);
    const handle = box(0.05, 0.75, 0.05, M.log, cbx + 0.1, 0.78, cbz);
    handle.rotation.z = -0.5;
    const head = box(0.2, 0.12, 0.04, M.metal, cbx - 0.05, 0.55, cbz);
    head.rotation.z = -0.5;
    localBox(cab, spot, cbx, cbz, 0.32, 0.32, -5, 0.8);
    // barrel
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.3, 0.85, 10), M.planks);
    barrel.position.set(-W / 2 - 0.2, 0.42, D / 2 + 0.9);
    stat.add(barrel);
    box(0.5, 0.08, 0.5, M.snow, -W / 2 - 0.2, 0.88, D / 2 + 0.9);
    localBox(cab, spot, -W / 2 - 0.2, D / 2 + 0.9, 0.33, 0.33, -5, 1.0);
  }

  // ---- generic enterable house: hinged door, walls with a gap, floor, interior volume
  const doors = [];
  const interiors = [];
  const houses = [];
  const makeDoor = (house, spot, baseY, door, mat = M.planks) => {
    const { W, D, FL } = house;
    const pivot = new THREE.Group();
    const dw = door.u1 - door.u0 - 0.02, dh = door.v1 - 0.03;
    pivot.position.set(door.u0 + 0.01, FL, D / 2 - 0.02);
    const panel = new THREE.Mesh(boxUV(new THREE.BoxGeometry(dw, dh, 0.08), dw, dh, 0.08, 1.6), mat);
    panel.position.set(dw / 2, dh / 2, 0);
    panel.castShadow = true;
    pivot.add(panel);
    for (const y of [0.35, dh - 0.35]) {
      const band = new THREE.Mesh(new THREE.BoxGeometry(dw * 0.9, 0.07, 0.1), M.metal);
      band.position.set(dw / 2, y, 0);
      pivot.add(band);
    }
    const diag = new THREE.Mesh(new THREE.BoxGeometry(0.07, Math.hypot(dw * 0.8, dh - 0.8), 0.1), M.dark);
    diag.position.set(dw / 2, dh / 2, 0);
    diag.rotation.z = Math.atan2(dw * 0.8, dh - 0.8);
    pivot.add(diag);
    const knob = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.16, 0.14), M.metal);
    knob.position.set(dw - 0.13, 1.0, 0);
    pivot.add(knob);
    house.dyn.add(pivot);
    // colliders: walls with a gap for the door, lintel for the camera, the door itself
    const top = baseY + house.WT + house.RH + 0.6;
    const wt = 0.2;
    localBox(house, spot, (door.u1 + W / 2 + 0.3) / 2, D / 2, (W / 2 + 0.3 - door.u1) / 2, wt, -10, top);
    localBox(house, spot, (door.u0 - W / 2 - 0.3) / 2, D / 2, (door.u0 + W / 2 + 0.3) / 2, wt, -10, top);
    localBox(house, spot, (door.u0 + door.u1) / 2, D / 2, (door.u1 - door.u0) / 2, wt, baseY + FL + door.v1 - 0.05, top);
    localBox(house, spot, 0, -D / 2, W / 2 + 0.3, wt, -10, top);
    localBox(house, spot, W / 2, 0, wt, D / 2 + 0.3, -10, top);
    localBox(house, spot, -W / 2, 0, wt, D / 2 + 0.3, -10, top);
    if (house.chimneyBox) localBox(house, spot, house.chimneyBox[0], house.chimneyBox[1], house.chimneyBox[2], house.chimneyBox[3], -10, top + 2);
    const collider = localBox(house, spot, (door.u0 + door.u1) / 2, D / 2, (door.u1 - door.u0) / 2, 0.12, -10, baseY + FL + door.v1);
    localPlatform(house, spot, 0, 0, W / 2 - 0.05, D / 2 + 0.15, baseY + FL);
    const d = { pivot, collider, open: false, angle: 0, pos: toWorld(house, new THREE.Vector3((door.u0 + door.u1) / 2, FL + 1, D / 2 + 0.3)) };
    doors.push(d);
    interact.push({ id: 'door', door: d, label: 'Open the door', pos: d.pos, radius: 1.9 });
    interiors.push({ x: spot.x, z: spot.z, c: Math.cos(spot.rot), s: Math.sin(spot.rot), hx: W / 2 - 0.05, hz: D / 2 - 0.05, y0: baseY + FL - 0.3, y1: baseY + house.WT + house.RH });
    return d;
  };
  const addSteps = (house, spot, baseY, sx, z0, width, n) => {
    const FL = house.FL;
    for (let i = 0; i < n; i++) {
      const top = FL * (n - i) / (n + 1);
      const z = z0 + i * 0.4;
      house.box(width, top, 0.42, M.planks, sx, top / 2, z, 1.4);
      house.box(width, 0.06, 0.4, i === 0 ? M.snowShade : M.snow, sx, top + 0.02, z);
      localPlatform(house, spot, sx, z, width / 2, 0.21, baseY + top);
    }
  };
  // a small gabled canopy on two carved posts over a door (krыльцо)
  const addCanopy = (house, spot, cx, z0, w, depth, h) => {
    const { box, add, FL, D } = house;
    const zc = z0 + depth / 2;
    for (const s of [-1, 1]) {
      box(0.14, h, 0.14, M.log, cx + s * (w / 2 - 0.1), h / 2, z0 + depth - 0.1);
      box(0.2, 0.1, 0.2, M.trim, cx + s * (w / 2 - 0.1), h - 0.05, z0 + depth - 0.1);
      const p = toWorld(house, new THREE.Vector3(cx + s * (w / 2 - 0.1), 0, z0 + depth - 0.1));
      physics.addCircle(p.x, p.z, 0.12);
      // brace
      const br = box(0.08, 0.6, 0.08, M.log, cx + s * (w / 2 - 0.1), h - 0.25, z0 + depth - 0.35);
      br.rotation.x = 0.8;
    }
    const rise = 0.55, half = w / 2 + 0.2;
    const len = Math.hypot(half, rise);
    for (const s of [-1, 1]) {
      const slab = box(len + 0.05, 0.08, depth + 0.15, M.roof, cx + s * half / 2, h + rise / 2, zc, 1.4);
      slab.rotation.z = -s * Math.atan2(rise, half);
      const sn = box(len, 0.16, depth + 0.1, M.snow, cx + s * half / 2 - s * 0.02, h + rise / 2 + 0.11, zc);
      sn.rotation.z = -s * Math.atan2(rise, half);
    }
    box(0.18, 0.18, depth + 0.2, M.snow, cx, h + rise + 0.1, zc);
    const ped = new THREE.Shape();
    ped.moveTo(-half + 0.1, 0); ped.lineTo(half - 0.1, 0); ped.lineTo(0, rise - 0.06); ped.lineTo(-half + 0.1, 0);
    add(new THREE.ExtrudeGeometry(ped, { depth: 0.05, bevelEnabled: false }), M.trim, cx, h + 0.02, z0 + depth + 0.02);
    box(w, 0.12, 0.08, M.trim, cx, h - 0.04, z0 + depth);
    for (let k = 0; k < 9; k++) box(0.06, 0.1 + (k % 2) * 0.08, 0.04, M.trim, cx - w / 2 + 0.15 + k * (w - 0.3) / 8, h - 0.15 - (k % 2) * 0.04, z0 + depth + 0.02);
    for (const s of [-1, 1]) {
      const ic = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.25, 4), M.ice);
      ic.rotation.x = Math.PI;
      ic.position.set(cx + s * (w / 2 + 0.1), h - 0.05, z0 + depth);
      house.stat.add(ic);
    }
  };

  // ---- main cabin interior
  const inside = buildInterior(cab, M, T, door);
  for (const f of inside.flames) flames.push(f);
  makeDoor(cab, spot, baseY, door);
  for (const b of inside.colliders) localBox(cab, spot, b[0], b[1], b[2], b[3], -10, baseY + FL + b[4]);
  addCanopy(cab, spot, (door.u0 + door.u1) / 2, D / 2 - 0.05, 1.9, 1.25, FL + 2.45);

  // interior light rig (one fire + one lamp, moved to whichever house you are in/near)
  const fireLight = new THREE.PointLight('#ff8a3c', 8, 9, 1.5);
  group.add(fireLight);
  const fireEntry = { light: fireLight, base: 9, flicker: 0.35, fire: true };
  lights.push(fireEntry);
  const lamp = new THREE.PointLight('#ffad5c', 3.2, 7, 1.4);
  group.add(lamp);
  const lampEntry = { light: lamp, base: 3.2, flicker: 0.08 };
  lights.push(lampEntry);
  const spill = new THREE.PointLight('#ff9b4f', 6, 11, 1.4);
  spill.position.copy(toWorld(cab, new THREE.Vector3(1.0, FL + 1.3, D / 2 + 1.6)));
  group.add(spill);
  lights.push({ light: spill, base: 6, flicker: 0.1 });
  const spill2 = new THREE.PointLight('#ff9b4f', 3.5, 8, 1.5);
  spill2.position.copy(toWorld(cab, new THREE.Vector3(W / 2 + 1.4, FL + 1.3, -0.5)));
  group.add(spill2);
  lights.push({ light: spill2, base: 3.5, flicker: 0.1 });

  for (const h of cab.halos) halos.push({ ...h, pos: toWorld(cab, h.pos) });
  if (cab.chimneyTop) smokeSources.push({ pos: toWorld(cab, cab.chimneyTop), rate: 1 });
  houses.push({
    center: toWorld(cab, new THREE.Vector3(0, FL + 1, 0)), interior: 0,
    fire: toWorld(cab, inside.firePos.clone().add(new THREE.Vector3(0.7, 0.3, 0))), fireBase: 9,
    lamp: toWorld(cab, inside.lampPos), lampBase: 3.2,
  });
  interact.push({ id: 'note', note: 'cabin', label: 'Read the note', pos: toWorld(cab, inside.notePos), radius: 1.5 });
  interact.push({ id: 'story', key: 'drawing', label: 'Look at the drawing', pos: toWorld(cab, inside.drawPos), radius: 1.0 });
  interact.push({ id: 'bed', label: 'Sleep until morning', pos: toWorld(cab, inside.bedPos), radius: 1.4 });
  interact.push({ id: 'fire', label: 'Warm your hands', pos: toWorld(cab, inside.firePos.clone().add(new THREE.Vector3(0.9, 0, 0))), radius: 1.6 });
  const fires = [toWorld(cab, inside.firePos)];

  // ================================================= second house: the izba
  const door2 = { u0: -0.5, u1: 0.5, v0: 0, v1: 2.0 };
  const h2 = buildHouse(M, T, {
    seed: 9, W: 6.2, D: 5.4, WH: 2.4, RH: 1.7, gableWindow: true, interior: true,
    openings: [
      { wall: 'front', type: 'door', ...door2 },
      { wall: 'front', type: 'window', u0: -2.3, u1: -1.4, v0: 0.95, v1: 1.75, lit: true, shutters: true },
      { wall: 'front', type: 'window', u0: 1.4, u1: 2.3, v0: 0.95, v1: 1.75, lit: true, shutters: true },
      { wall: 'left', type: 'window', u0: -0.6, u1: 0.4, v0: 0.95, v1: 1.75, lit: true, dim: true },
      { wall: 'right', type: 'window', u0: 0.6, u1: 1.4, v0: 0.95, v1: 1.7, lit: true, dim: true },
    ],
  }, physics);
  const s2 = LAYOUT.house2;
  const y2 = place(h2, s2);
  {
    const { box, FL: F2, D: D2 } = h2;
    // porch landing + steps + canopy
    box(2.3, 0.14, 1.3, M.planks, 0, F2 - 0.07, D2 / 2 + 0.65, 1.4);
    box(0.9, 0.04, 1.2, M.snowShade, 0, F2 + 0.01, D2 / 2 + 0.65);
    for (const s of [-1, 1]) box(0.65, 0.06, 1.2, M.snow, s * 0.8, F2 + 0.03, D2 / 2 + 0.65);
    for (const s of [-1, 1]) box(0.16, F2, 0.16, M.log, s * 1.05, F2 / 2 - 0.05, D2 / 2 + 1.2);
    localPlatform(h2, s2, 0, D2 / 2 + 0.6, 1.15, 0.68, y2 + F2);
    addSteps(h2, s2, y2, 0, D2 / 2 + 1.5, 1.3, 2);
    addCanopy(h2, s2, 0, D2 / 2 - 0.05, 2.3, 1.35, F2 + 2.4);
    // railings
    for (const s of [-1, 1]) {
      box(0.06, 0.06, 1.25, M.log, s * 1.1, F2 + 0.85, D2 / 2 + 0.65);
      box(0.08, 0.04, 1.2, M.snow, s * 1.1, F2 + 0.9, D2 / 2 + 0.65);
      for (let k = 0; k < 4; k++) box(0.05, 0.85, 0.05, M.trim, s * 1.1, F2 + 0.43, D2 / 2 + 0.15 + k * 0.33);
      localBox(h2, s2, s * 1.12, D2 / 2 + 0.65, 0.08, 0.65, -10, y2 + F2 + 1.0);
    }
  }
  const in2 = buildInteriorIzba(h2, M);
  for (const f of in2.flames) flames.push(f);
  makeDoor(h2, s2, y2, door2);
  for (const b of in2.colliders) localBox(h2, s2, b[0], b[1], b[2], b[3], -10, y2 + h2.FL + b[4]);
  for (const h of h2.halos) halos.push({ ...h, pos: toWorld(h2, h.pos) });
  if (h2.chimneyTop) smokeSources.push({ pos: toWorld(h2, h2.chimneyTop), rate: 0.7 });
  {
    const l2 = new THREE.PointLight('#ff9b4f', 4.5, 10, 1.5);
    l2.position.copy(toWorld(h2, new THREE.Vector3(0, h2.FL + 1.3, h2.D / 2 + 1.9)));
    group.add(l2);
    lights.push({ light: l2, base: 4.5, flicker: 0.12 });
    // porch lantern hanging under the canopy
    const lan = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.2, 0.14), M.glow);
    lan.position.set(0.75, h2.FL + 2.15, h2.D / 2 + 1.05);
    h2.dyn.add(lan);
    halos.push({ pos: toWorld(h2, lan.position), size: 1.2, color: '#ffb55e', strength: 0.45, flicker: true });
  }
  houses.push({
    center: toWorld(h2, new THREE.Vector3(0, h2.FL + 1, 0)), interior: 1,
    fire: toWorld(h2, in2.firePos.clone().add(new THREE.Vector3(0.6, 0.2, 0))), fireBase: 6,
    lamp: toWorld(h2, in2.lampPos), lampBase: 3.6,
  });
  interact.push({ id: 'note', note: 'izba', label: 'Read the letter', pos: toWorld(h2, in2.notePos), radius: 1.5 });
  interact.push({ id: 'bed', label: 'Sleep until morning', pos: toWorld(h2, in2.bedPos), radius: 1.4 });
  interact.push({ id: 'fire', label: 'Warm your hands at the stove', pos: toWorld(h2, in2.firePos.clone().add(new THREE.Vector3(0.8, 0, 0))), radius: 1.6 });
  fires.push(toWorld(h2, in2.firePos));

  // ================================================= shed / hunter's workshop
  const door3 = { u0: -0.55, u1: 0.45, v0: 0, v1: 1.95 };
  const sh = buildHouse(M, T, {
    seed: 21, W: 4.4, D: 3.8, WH: 2.3, RH: 1.3, chimney: false, FL: 0.3, icicles: true, interior: true,
    openings: [
      { wall: 'front', type: 'door', ...door3 },
      { wall: 'left', type: 'window', u0: -0.4, u1: 0.3, v0: 1.0, v1: 1.5, lit: true, dim: true },
    ],
  }, physics);
  const s3 = LAYOUT.shed;
  const y3 = place(sh, s3);
  {
    addSteps(sh, s3, y3, -0.05, sh.D / 2 + 0.25, 1.2, 1);
    // sled leaning on the shed
    const sled = sh.box(0.5, 0.06, 1.4, M.planks, sh.W / 2 + 0.35, 0.6, 0.3);
    sled.rotation.z = 1.2;
    localBox(sh, s3, sh.W / 2 + 0.4, 0.3, 0.3, 0.75, -10, y3 + 1.2);
    // antlers over the door
    for (const s of [-1, 1]) {
      const a = sh.box(0.05, 0.45, 0.05, M.candle, (door3.u0 + door3.u1) / 2 + s * 0.15, sh.FL + door3.v1 + 0.35, sh.D / 2 + 0.12);
      a.rotation.z = s * 0.6;
      const b = sh.box(0.04, 0.22, 0.04, M.candle, (door3.u0 + door3.u1) / 2 + s * 0.3, sh.FL + door3.v1 + 0.45, sh.D / 2 + 0.12);
      b.rotation.z = -s * 0.2;
    }
  }
  const in3 = buildInteriorShed(sh, M);
  makeDoor(sh, s3, y3, door3, M.dark);
  for (const b of in3.colliders) localBox(sh, s3, b[0], b[1], b[2], b[3], -10, y3 + sh.FL + b[4]);
  for (const h of sh.halos) halos.push({ ...h, pos: toWorld(sh, h.pos) });
  houses.push({
    center: toWorld(sh, new THREE.Vector3(0, sh.FL + 1, 0)), interior: 2,
    fire: null, fireBase: 0, lamp: toWorld(sh, in3.lampPos), lampBase: 3.4,
  });
  interact.push({ id: 'note', note: 'shed', label: 'Read the logbook', pos: toWorld(sh, in3.notePos), radius: 1.5 });

  // ================================================= well between the houses
  {
    const wx = 11.2, wz = -30.5, wy = terrainHeight(wx, wz);
    const well = new THREE.Group();
    well.position.set(wx, wy, wz);
    const wadd = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; well.add(m); return m; };
    const wb = (w, h, d, mat, x, y, z) => wadd(boxUV(new THREE.BoxGeometry(w, h, d), w, h, d, 1.6), mat, x, y, z);
    // square log frame (srub)
    for (let r = 0; r < 4; r++) {
      const y = 0.12 + r * 0.22;
      for (const s of [-1, 1]) {
        const a = wadd(logGeo(1.5, 0.11, 7), M.log, 0, y + (r % 2) * 0.11, s * 0.6);
        a.rotation.z = Math.PI / 2;
        const b = wadd(logGeo(1.5, 0.11, 7), M.log, s * 0.6, y + ((r + 1) % 2) * 0.11, 0);
        b.rotation.x = Math.PI / 2;
      }
    }
    wb(1.1, 0.02, 1.1, M.black, 0, 0.9, 0);
    wb(1.45, 0.14, 1.45, M.snow, 0, 1.05, 0).scale.set(1, 1, 1);
    wb(1.0, 0.16, 1.0, M.black, 0, 1.08, 0);
    for (const s of [-1, 1]) wb(0.14, 2.1, 0.14, M.log, s * 0.72, 1.05, 0);
    const axle = wadd(logGeo(1.6, 0.08, 7), M.log, 0, 1.6, 0);
    axle.rotation.z = Math.PI / 2;
    wadd(new THREE.CylinderGeometry(0.11, 0.11, 0.6, 8), M.rope, 0, 1.6, 0).rotation.z = Math.PI / 2;
    wb(0.06, 0.32, 0.06, M.metal, 0.88, 1.45, 0);
    wb(0.25, 0.05, 0.05, M.metal, 0.98, 1.3, 0);
    wb(0.02, 0.5, 0.02, M.rope, 0, 1.3, 0);
    wadd(new THREE.CylinderGeometry(0.13, 0.11, 0.24, 8), M.planks, 0.25, 1.17, 0.25);
    for (const s of [-1, 1]) {
      const r = wb(1.0, 0.07, 1.6, M.roof, s * 0.42, 2.25, 0);
      r.rotation.z = -s * 0.75;
      const sn = wb(0.95, 0.14, 1.55, M.snow, s * 0.44, 2.33, 0);
      sn.rotation.z = -s * 0.75;
    }
    wb(0.12, 0.12, 1.6, M.snow, 0, 2.62, 0);
    well.rotation.y = 0.35;
    group.add(well);
    bakeStatic(well);
    physics.addCircle(wx, wz, 0.95);
    // bench beside it
    const bx = 13.6, bz = -29.4, by = terrainHeight(bx, bz);
    const bench = new THREE.Group();
    bench.position.set(bx, by, bz);
    bench.rotation.y = -0.6;
    const bb = (w, h, d, mat, x, y, z) => { const m = new THREE.Mesh(boxUV(new THREE.BoxGeometry(w, h, d), w, h, d, 1.6), mat); m.position.set(x, y, z); m.castShadow = true; bench.add(m); return m; };
    bb(1.6, 0.08, 0.38, M.planks, 0, 0.45, 0);
    bb(1.6, 0.1, 0.36, M.snow, 0, 0.53, 0);
    for (const s of [-1, 1]) bb(0.1, 0.45, 0.32, M.log, s * 0.65, 0.22, 0);
    group.add(bench);
    bakeStatic(bench);
    physics.addCircle(bx, bz, 0.5);
  }

  // ================================================= fence & posts around settlement
  {
    const fence = new THREE.Group();
    const rng = mulberry32(88);
    const postGeo = new THREE.CylinderGeometry(0.07, 0.08, 1.25, 6);
    const capGeo = new THREE.SphereGeometry(0.11, 6, 4, 0, Math.PI * 2, 0, Math.PI / 2);
    const runs = [
      [[-1.5, -23.5], [-6, -27], [-10, -31]],
      [[10.5, -24], [14, -27.5], [20, -30]],
    ];
    for (const run of runs) {
      for (let r = 0; r < run.length - 1; r++) {
        const [ax, az] = run[r], [bx, bz] = run[r + 1];
        const len = Math.hypot(bx - ax, bz - az);
        const n = Math.ceil(len / 2.1);
        let prev = null;
        for (let i = 0; i <= n; i++) {
          if (rng() < 0.12 && i > 0 && i < n) { prev = null; continue; } // broken sections
          const x = lerp(ax, bx, i / n), z = lerp(az, bz, i / n);
          const y = terrainHeight(x, z);
          const p = new THREE.Mesh(postGeo, M.log);
          p.position.set(x, y + 0.5, z);
          p.rotation.z = (rng() - 0.5) * 0.12;
          fence.add(p);
          const c = new THREE.Mesh(capGeo, M.snow);
          c.position.set(x, y + 1.12, z);
          fence.add(c);
          physics.addCircle(x, z, 0.15);
          if (prev) {
            for (const hgt of [0.45, 0.9]) {
              const l = Math.hypot(x - prev[0], z - prev[1]);
              const rail = new THREE.Mesh(logGeo(l, 0.045, 5), M.log);
              rail.position.set((x + prev[0]) / 2, (y + prev[2]) / 2 + hgt, (z + prev[1]) / 2);
              rail.rotation.z = Math.PI / 2;
              rail.rotation.y = -Math.atan2(z - prev[1], x - prev[0]);
              fence.add(rail);
              const sn = new THREE.Mesh(new THREE.BoxGeometry(l, 0.05, 0.08), M.snow);
              sn.position.copy(rail.position); sn.position.y += 0.06;
              sn.rotation.y = rail.rotation.y;
              fence.add(sn);
            }
          }
          prev = [x, z, y];
        }
      }
    }
    bakeStatic(fence);
    group.add(fence);
  }

  // bake static geometry of every building
  for (const h of [cab, h2, sh]) bakeStatic(h.stat);

  // ------------------------------------------------ runtime
  const indoorAt = (p, yOff = 1) => {
    const y = p.y + yOff;
    for (let i = 0; i < interiors.length; i++) {
      const b = interiors[i];
      if (y < b.y0 || y > b.y1) continue;
      const dx = p.x - b.x, dz = p.z - b.z;
      const lx = dx * b.c - dz * b.s, lz = dx * b.s + dz * b.c;
      if (Math.abs(lx) < b.hx && Math.abs(lz) < b.hz) return i;
    }
    return -1;
  };
  let rigHouse = -1;
  const state = {
    group, lights, halos, smokeSources, interact, interiors, fires, doors,
    emberPos: fires.map((f) => f.clone().add(new THREE.Vector3(0, 0.15, 0))),
    firePos: fires[0],
    doorWorld: doors[0].pos.clone(),
    // the border cabin's frame, for story objects placed in its local coordinates
    cabin: { root: cab.root, FL: cab.FL, W: cab.W, D: cab.D, fireX: -cab.W / 2 + 0.52, fireZ: -cab.D * 0.15, doorU: (door.u0 + door.u1) / 2, door: doors[0] },
    indoorAt,
    get doorOpen() { return doors[0].open; },
    toggleDoor(d = doors[0]) { d.open = !d.open; return d.open; },
    fireDist(p) { let m = 1e9; for (const f of fires) m = Math.min(m, f.distanceTo(p)); return m; },
    nearHouse(p) { let m = 1e9; for (const h of houses) m = Math.min(m, h.center.distanceTo(p)); return m; },
    update(dt, t, player) {
      for (const d of doors) {
        const target = d.open ? 1.75 : 0;
        d.angle += (target - d.angle) * (1 - Math.exp(-dt * 3.2));
        d.pivot.rotation.y = d.angle;
        d.collider.enabled = d.angle < 0.5;
      }
      // move the interior light rig to the house you're in, or the nearest one
      if (player) {
        const inside = indoorAt(player);
        let best = rigHouse, bd = 1e9;
        if (inside >= 0) best = houses.findIndex((h) => h.interior === inside);
        else {
          for (let i = 0; i < houses.length; i++) {
            const d = houses[i].center.distanceTo(player) - (i === rigHouse ? 2 : 0);
            if (d < bd) { bd = d; best = i; }
          }
        }
        if (best !== rigHouse) {
          rigHouse = best;
          const h = houses[best];
          if (h.fire) fireLight.position.copy(h.fire);
          fireEntry.base = h.fireBase;
          lamp.position.copy(h.lamp);
          lampEntry.base = h.lampBase;
        }
      }
      for (const f of flames) {
        const n = Math.sin(t * f.speed + f.phase) * 0.5 + Math.sin(t * f.speed * 2.3 + f.phase * 2) * 0.3 + Math.random() * 0.2;
        f.mesh.scale.set(f.base[0] * (0.85 + n * 0.2), f.base[1] * (0.7 + n * 0.45), f.base[2] * (0.85 + n * 0.2));
        f.mesh.rotation.y += dt * f.speed * 0.2;
      }
    },
  };
  // the same joinery for houses out in the wider world (world.js)
  state.kit = {
    M, T, physics, group, place, toWorld, localBox, localPlatform, makeDoor, addSteps, addCanopy, logGeo, bakeStatic,
    house: (opts) => buildHouse(M, T, opts, physics),
    izba: (h) => buildInteriorIzba(h, M), shed: (h) => buildInteriorShed(h, M),
    houses, flames, halos, lights, smokeSources, interact, fires,
  };
  state.update(0, 0, houses[0].center);
  return state;
}

// ------------------------------------------------------------------ interior
function buildInterior(cab, M, T, door) {
  const { box, add, stat, dyn, FL, W, D, WT } = cab;
  const colliders = [];
  const flames = [];
  // floor
  const fl = box(W - 0.12, 0.1, D - 0.12, M.floor, 0, FL - 0.05, 0, 1.0);
  // ceiling beams
  for (const z of [-1.4, 1.4]) {
    const b = new THREE.Mesh(logGeo(W + 0.2, 0.12, 7), M.log);
    b.rotation.z = Math.PI / 2;
    b.position.set(0, WT + 0.1, z);
    stat.add(b);
  }
  const ridgeBeam = new THREE.Mesh(logGeo(D + 0.4, 0.13, 7), M.log);
  ridgeBeam.rotation.x = Math.PI / 2;
  ridgeBeam.position.set(0, WT + cab.RH - 0.15, 0);
  stat.add(ridgeBeam);

  // ---- fireplace on the left wall
  const fx = -W / 2 + 0.52, fz = -D * 0.15;
  // stone mass around an open firebox
  box(0.36, 1.4, 1.7, M.stone, fx - 0.2, FL + 0.7, fz, 1.2);
  for (const s of [-1, 1]) box(0.4, 0.82, 0.4, M.stone, fx + 0.175, FL + 0.41, fz + s * 0.65, 1.2);
  box(0.4, 0.58, 1.7, M.stone, fx + 0.175, FL + 1.11, fz, 1.2);
  box(0.03, 0.82, 0.92, M.black, fx - 0.01, FL + 0.41, fz);
  box(0.4, 0.02, 0.9, M.black, fx + 0.17, FL + 0.01, fz);
  box(0.5, WT - FL - 1.4 + 0.9, 1.0, M.stone, fx - 0.12, FL + 1.4 + (WT - FL - 1.4 + 0.9) / 2, fz, 1.2);
  box(0.95, 0.1, 1.9, M.dark, fx + 0.12, FL + 1.42, fz); // mantel
  box(1.3, 0.06, 2.0, M.stone, fx + 0.6, FL + 0.03, fz, 1.2); // hearth stone
  // logs in the fire
  const lg = logGeo(0.62, 0.07, 6);
  for (const [ry, y] of [[0.3, 0.1], [-0.4, 0.13], [1.3, 0.2]]) {
    const m = new THREE.Mesh(lg, M.logEnd);
    m.rotation.set(Math.PI / 2, ry, 0);
    m.position.set(fx + 0.15, FL + y, fz);
    stat.add(m);
  }
  const embers = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.05, 0.6), M.ember);
  embers.position.set(fx + 0.15, FL + 0.05, fz);
  dyn.add(embers);
  const flameGeo = new THREE.ConeGeometry(0.1, 0.45, 5);
  flameGeo.translate(0, 0.22, 0);
  for (let i = 0; i < 5; i++) {
    const core = i < 2;
    const m = new THREE.Mesh(flameGeo, core ? M.flameCore : M.flame);
    m.position.set(fx + 0.15 + (Math.random() - 0.5) * 0.08, FL + 0.1, fz + (core ? (i - 0.5) * 0.15 : (i - 3) * 0.2));
    const base = core ? [0.7, 0.8, 0.7] : [1, 1 + Math.random() * 0.4, 1];
    dyn.add(m);
    flames.push({ mesh: m, base, phase: i * 1.7, speed: 9 + i * 1.3 });
  }
  colliders.push([fx + 0.05, fz, 0.45, 0.88, 1.6]);
  // things on the mantel
  for (let i = 0; i < 4; i++) {
    const jar = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.16 + (i % 2) * 0.06, 6), M.pottery);
    jar.position.set(fx + 0.15, FL + 1.55 + (i % 2) * 0.03, fz - 0.7 + i * 0.4);
    stat.add(jar);
  }
  // firewood stack beside the hearth
  const fw = logGeo(0.5, 0.07, 6);
  for (let r = 0; r < 3; r++) for (let i = 0; i < 4 - r; i++) {
    const m = new THREE.Mesh(fw, M.logEnd);
    m.rotation.z = Math.PI / 2;
    m.position.set(fx + 0.35, FL + 0.08 + r * 0.13, fz + 1.15 + i * 0.15 + r * 0.07);
    stat.add(m);
  }
  colliders.push([fx + 0.35, fz + 1.35, 0.3, 0.32, 0.5]);
  // fur rug in front of the fire
  const furRug = new THREE.Mesh(new THREE.CircleGeometry(0.9, 9), M.fur);
  furRug.rotation.x = -Math.PI / 2;
  furRug.scale.set(1, 0.7, 1);
  furRug.position.set(fx + 1.4, FL + 0.012, fz);
  stat.add(furRug);

  // ---- table with candle, bowl, mug and the note
  const tx = 1.2, tz = -0.6;
  box(1.4, 0.08, 0.85, M.planks, tx, FL + 0.78, tz, 1.4);
  for (const [dx, dz] of [[-0.6, -0.35], [0.6, -0.35], [-0.6, 0.35], [0.6, 0.35]]) box(0.08, 0.76, 0.08, M.dark, tx + dx, FL + 0.38, tz + dz);
  colliders.push([tx, tz, 0.72, 0.45, 0.85]);
  for (const sx of [-0.95, 0.95]) {
    box(0.4, 0.05, 0.4, M.planks, tx + sx, FL + 0.46, tz + 0.1);
    for (const [dx, dz] of [[-0.15, -0.15], [0.15, -0.15], [-0.15, 0.15], [0.15, 0.15]]) box(0.05, 0.44, 0.05, M.dark, tx + sx + dx, FL + 0.22, tz + 0.1 + dz);
  }
  const candle = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.04, 0.18, 6), M.candle);
  candle.position.set(tx + 0.35, FL + 0.91, tz - 0.15);
  stat.add(candle);
  const cf = new THREE.Mesh(new THREE.ConeGeometry(0.025, 0.08, 4), M.flameCore);
  cf.geometry.translate(0, 0.04, 0);
  cf.position.set(tx + 0.35, FL + 1.0, tz - 0.15);
  dyn.add(cf);
  flames.push({ mesh: cf, base: [1, 1, 1], phase: 0.3, speed: 7 });
  const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.08, 0.07, 8), M.pottery);
  bowl.position.set(tx - 0.3, FL + 0.86, tz);
  stat.add(bowl);
  const mug = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.11, 7), M.metal);
  mug.position.set(tx + 0.05, FL + 0.88, tz + 0.2);
  stat.add(mug);
  const note = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 0.3), M.paper);
  note.rotation.x = -Math.PI / 2;
  note.rotation.z = 0.3;
  note.position.set(tx - 0.05, FL + 0.825, tz - 0.1);
  stat.add(note);

  // ---- bed in the back right corner
  const bx = W / 2 - 0.65, bz = -D / 2 + 1.25;
  box(1.0, 0.35, 2.1, M.planks, bx, FL + 0.2, bz, 1.4);
  box(0.9, 0.16, 1.95, M.fabric, bx, FL + 0.44, bz);
  box(0.95, 0.12, 1.4, M.blanket, bx, FL + 0.56, bz + 0.3, 1.2);
  box(0.6, 0.12, 0.35, M.paper, bx, FL + 0.58, bz - 0.75);
  box(1.05, 0.8, 0.1, M.planks, bx, FL + 0.4, bz - 1.07, 1.4);
  const pelt = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 1.2), M.fur);
  pelt.rotation.x = -Math.PI / 2;
  pelt.position.set(bx - 0.9, FL + 0.012, bz + 0.2);
  stat.add(pelt);
  colliders.push([bx, bz, 0.55, 1.1, 0.7]);
  // chest at the foot of the bed
  box(0.8, 0.45, 0.5, M.planks, bx, FL + 0.23, bz + 1.45, 1.4);
  box(0.82, 0.05, 0.52, M.metal, bx, FL + 0.42, bz + 1.45);
  colliders.push([bx, bz + 1.45, 0.42, 0.28, 0.5]);

  // ---- a child's drawing pinned to the wall above the bed (Mira's)
  const dc = document.createElement('canvas'); dc.width = 64; dc.height = 48;
  const dx = dc.getContext('2d');
  const R = (c, x, y, w, h) => { dx.fillStyle = c; dx.fillRect(x, y, w, h); };
  R('#e9e1cf', 0, 0, 64, 48);
  R('#3d4f73', 3, 3, 58, 24);                         // night sky in heavy crayon
  for (let x = 3; x < 61; x++) { const y = 10 + Math.round(Math.sin(x * 0.22) * 3 + Math.sin(x * 0.07) * 2); R('#5fc98b', x, y, 1, 3); R('#9be3b4', x, y + 3, 1, 1); }
  R('#f4f4f4', 3, 27, 58, 18);                        // the snow
  R('#8fb3cf', 34, 30, 24, 7);                        // the lake, a lopsided oval
  R('#8fb3cf', 36, 29, 19, 1); R('#8fb3cf', 37, 37, 17, 1);
  R('#7a4a2a', 8, 22, 14, 9); R('#5a3420', 7, 18, 16, 4); R('#5a3420', 10, 16, 10, 2); // the cabin
  R('#f2c14e', 11, 25, 3, 3); R('#f2c14e', 17, 25, 3, 3);
  const fig = (x, h, c) => { R(c, x, 40 - h, 2, h - 3); R(c, x - 1, 40 - h - 2, 4, 3); R(c, x - 1, 40 - h + 3, 4, 1); R(c, x - 1, 38, 1, 3); R(c, x + 2, 38, 1, 3); };
  fig(27, 12, '#2c3e66'); fig(31, 8, '#b8362b');      // a tall one in blue, a small one in red
  R('#b8362b', 29, 34, 2, 1);                         // holding hands
  for (let i = 0; i < 26; i++) R('#ffffff', 4 + ((i * 37) % 56), 4 + ((i * 23) % 22), 1, 1);
  dx.fillStyle = '#6a5a4a'; dx.font = '5px monospace'; dx.fillText('M', 55, 45);
  const dtex = new THREE.CanvasTexture(dc); dtex.magFilter = THREE.NearestFilter; dtex.minFilter = THREE.NearestFilter; dtex.colorSpace = THREE.SRGBColorSpace;
  const drawing = new THREE.Mesh(new THREE.PlaneGeometry(0.52, 0.39), new THREE.MeshLambertMaterial({ map: dtex, emissive: '#1a150f' }));
  drawing.position.set(bx - 0.05, FL + 1.38, -D / 2 + 0.17);
  drawing.rotation.z = 0.04;
  stat.add(drawing);
  const pin = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.025, 0.02), M.metal);
  pin.position.set(bx - 0.05, FL + 1.55, -D / 2 + 0.18);
  stat.add(pin);

  // ---- shelf on the back wall
  const shz = -D / 2 + 0.25;
  for (const y of [1.3, 1.75]) {
    box(1.6, 0.05, 0.28, M.planks, -0.9, FL + y, shz, 1.4);
    for (let i = 0; i < 5; i++) {
      const h = 0.12 + Math.random() * 0.16;
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, h, 6), i % 2 ? M.pottery : M.metal);
      m.position.set(-1.55 + i * 0.32, FL + y + h / 2 + 0.03, shz);
      stat.add(m);
    }
  }
  // hanging pelt / cloak on a peg near the door
  const cloak = box(0.5, 1.0, 0.06, M.fur, door.u0 - 0.6, FL + 1.3, D / 2 - 0.22);
  // a bucket
  const bucket = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.13, 0.3, 8), M.planks);
  bucket.position.set(-W / 2 + 0.5, FL + 0.15, D / 2 - 0.6);
  stat.add(bucket);

  // hanging lantern over the table
  const lampPos = new THREE.Vector3(tx, WT - 0.35, tz);
  const chain = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.5, 0.02), M.metal);
  chain.position.set(tx, WT - 0.05, tz);
  stat.add(chain);
  const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.22, 0.16), M.glow);
  lamp.position.copy(lampPos);
  dyn.add(lamp);
  const lampCap = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.1, 4), M.metal);
  lampCap.position.set(tx, WT - 0.2, tz);
  lampCap.rotation.y = Math.PI / 4;
  stat.add(lampCap);

  // rug
  const rug = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 2.4), M.rug);
  rug.rotation.x = -Math.PI / 2;
  rug.rotation.z = Math.PI / 2;
  rug.position.set(0.6, FL + 0.01, 0.9);
  stat.add(rug);

  return {
    colliders, flames, lampPos,
    firePos: new THREE.Vector3(fx + 0.15, FL + 0.3, fz),
    notePos: new THREE.Vector3(tx - 0.05, FL + 0.85, tz - 0.1),
    bedPos: new THREE.Vector3(bx - 0.6, FL + 0.6, bz + 0.2),
    drawPos: new THREE.Vector3(bx - 0.75, FL + 1.3, -D / 2 + 0.4),
  };
}

// ------------------------------------------------------------------ izba interior
// Russian stove with a glowing mouth, red corner with table, samovar and icon,
// benches along the walls, spinning wheel, hanging herbs, bed with a quilt, chest.
function buildInteriorIzba(h, M) {
  const { box, add, stat, dyn, FL, W, D, WT } = h;
  const colliders = [];
  const flames = [];
  box(W - 0.12, 0.1, D - 0.12, M.floor, 0, FL - 0.05, 0, 1.0);
  for (const z of [-1.4, 1.4]) {
    const b = new THREE.Mesh(logGeo(W + 0.2, 0.12, 7), M.log);
    b.rotation.z = Math.PI / 2;
    b.position.set(0, WT + 0.1, z);
    stat.add(b);
  }
  box(W - 0.2, 0.06, D - 0.2, M.planks, 0, WT + 0.25, 0, 1.4); // ceiling boards

  // ---- the stove (pech')
  const sx = -W / 2 + 0.8, sz = -D / 2 + 0.95, sw = 1.5, sd = 1.8, shh = 1.7;
  box(sw, shh, sd, M.plaster, sx, FL + shh / 2, sz, 1.0);
  box(sw + 0.1, 0.1, sd + 0.1, M.plaster, sx, FL + shh - 0.05, sz, 1.0); // cornice
  box(sw + 0.06, 0.12, sd + 0.06, M.plaster, sx, FL + 0.06, sz, 1.0); // plinth
  const mx = sx + sw / 2; // mouth face
  box(0.04, 0.6, 0.66, M.black, mx + 0.005, FL + 0.82, sz);
  const arch = new THREE.Mesh(new THREE.CylinderGeometry(0.33, 0.33, 0.04, 10, 1, false, 0, Math.PI), M.black);
  arch.rotation.set(0, 0, Math.PI / 2);
  arch.rotation.y = Math.PI / 2;
  arch.position.set(mx + 0.005, FL + 1.12, sz);
  stat.add(arch);
  box(0.36, 0.08, 0.9, M.plaster, mx + 0.16, FL + 0.48, sz); // shestok
  box(0.3, 0.04, 0.5, M.ember, mx - 0.12, FL + 0.55, sz);
  for (const [dz, y] of [[-0.6, 0.25], [0.6, 0.25], [-0.6, 1.3], [0.62, 1.3]]) box(0.04, 0.2, 0.22, M.dark, mx + 0.005, FL + y, sz + dz); // pechurki niches
  const fg = new THREE.ConeGeometry(0.07, 0.32, 5);
  fg.translate(0, 0.16, 0);
  for (let i = 0; i < 4; i++) {
    const core = i < 2;
    const m = new THREE.Mesh(fg, core ? M.flameCore : M.flame);
    m.position.set(mx - 0.15, FL + 0.56, sz + (i - 1.5) * 0.13);
    dyn.add(m);
    flames.push({ mesh: m, base: core ? [0.8, 0.8, 0.8] : [1, 1.1, 1], phase: i * 2.1, speed: 8 + i });
  }
  const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.09, 0.2, 8), M.pottery);
  pot.position.set(mx + 0.18, FL + 0.62, sz + 0.3);
  stat.add(pot);
  // stack up to the ceiling
  box(0.7, WT - FL - shh + 0.4, 0.7, M.plaster, sx - 0.3, FL + shh + (WT - FL - shh + 0.4) / 2, sz - 0.4, 1.0);
  // lezhanka on top: quilt + pillow + sleeping cat
  box(sw - 0.2, 0.08, sd - 0.25, M.blanket, sx + 0.05, FL + shh + 0.04, sz + 0.1, 1.2);
  box(0.4, 0.1, 0.5, M.paper, sx + 0.1, FL + shh + 0.12, sz + 0.65);
  const cat = new THREE.Mesh(new THREE.SphereGeometry(0.16, 7, 5), M.fur);
  cat.scale.set(1.3, 0.6, 1);
  cat.position.set(sx + 0.5, FL + shh + 0.16, sz + 0.5);
  stat.add(cat);
  // ladder steps up the side of the stove
  for (let i = 0; i < 3; i++) box(0.55, 0.06, 0.32, M.planks, sx + 0.3, FL + 0.45 + i * 0.42, sz + sd / 2 + 0.16 + 0.0, 1.4);
  for (const dx of [0.04, 0.56]) box(0.06, 1.4, 0.06, M.dark, sx + dx, FL + 0.7, sz + sd / 2 + 0.3);
  // oven fork and broom leaning by the mouth
  const fork = box(0.04, 1.6, 0.04, M.log, mx + 0.25, FL + 0.8, sz + 0.75);
  fork.rotation.x = 0.18;
  const broom = box(0.04, 1.3, 0.04, M.log, mx + 0.3, FL + 0.65, sz - 0.8);
  broom.rotation.x = -0.15;
  box(0.18, 0.3, 0.1, M.rope, mx + 0.3, FL + 0.12, sz - 0.86);
  colliders.push([sx, sz, sw / 2 + 0.05, sd / 2 + 0.05, 2.2]);
  colliders.push([sx + 0.3, sz + sd / 2 + 0.2, 0.32, 0.2, 1.5]);
  // firewood by the stove
  const fw = logGeo(0.45, 0.06, 6);
  for (let r = 0; r < 3; r++) for (let i = 0; i < 4 - r; i++) {
    const m = new THREE.Mesh(fw, M.logEnd);
    m.rotation.x = Math.PI / 2;
    m.position.set(mx + 0.25 + i * 0.13 + r * 0.06, FL + 0.07 + r * 0.12, -D / 2 + 0.35);
    stat.add(m);
  }

  // ---- red corner: table with cloth, samovar, icon shelf
  const tx = W / 2 - 1.3, tz = D / 2 - 1.15;
  box(1.5, 0.08, 0.9, M.planks, tx, FL + 0.78, tz, 1.4);
  for (const [dx, dz] of [[-0.65, -0.37], [0.65, -0.37], [-0.65, 0.37], [0.65, 0.37]]) box(0.08, 0.76, 0.08, M.dark, tx + dx, FL + 0.38, tz + dz);
  box(1.56, 0.02, 0.96, M.paper, tx, FL + 0.83, tz);
  box(1.58, 0.2, 0.02, M.paper, tx, FL + 0.73, tz - 0.48);
  for (const dx of [-0.6, 0, 0.6]) box(0.18, 0.21, 0.025, M.cloth, tx + dx, FL + 0.73, tz - 0.49);
  box(1.56, 0.025, 0.08, M.cloth, tx, FL + 0.84, tz - 0.3);
  colliders.push([tx, tz, 0.78, 0.5, 0.9]);
  // samovar
  const smx = tx + 0.3, smz = tz + 0.05, sy = FL + 0.84;
  add(new THREE.CylinderGeometry(0.1, 0.13, 0.1, 8), M.brass, smx, sy + 0.05, smz);
  add(new THREE.CylinderGeometry(0.05, 0.05, 0.06, 6), M.brass, smx, sy + 0.12, smz);
  add(new THREE.CylinderGeometry(0.14, 0.16, 0.28, 10), M.brass, smx, sy + 0.29, smz);
  add(new THREE.CylinderGeometry(0.1, 0.14, 0.06, 10), M.brass, smx, sy + 0.46, smz);
  add(new THREE.CylinderGeometry(0.03, 0.03, 0.14, 6), M.metal, smx, sy + 0.55, smz);
  add(new THREE.CylinderGeometry(0.07, 0.05, 0.08, 7), M.pottery, smx, sy + 0.66, smz); // teapot on top
  const spout = add(new THREE.CylinderGeometry(0.018, 0.018, 0.14, 5), M.brass, smx - 0.18, sy + 0.24, smz);
  spout.rotation.z = Math.PI / 2;
  for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.03, 0.08, 0.1), M.dark, smx, sy + 0.38, smz + s * 0.17);
  for (const [dx, dz] of [[-0.25, -0.2], [-0.45, 0.15], [0.1, -0.28]]) {
    add(new THREE.CylinderGeometry(0.045, 0.035, 0.06, 7), M.paper, tx + dx, sy + 0.03, tz + dz);
    add(new THREE.CylinderGeometry(0.07, 0.07, 0.01, 8), M.paper, tx + dx, sy + 0.005, tz + dz);
  }
  const bread = add(new THREE.SphereGeometry(0.13, 8, 5), M.leather, tx - 0.5, sy + 0.05, tz + 0.2);
  bread.scale.set(1.3, 0.55, 1);
  const letter = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 0.3), M.paper);
  letter.rotation.set(-Math.PI / 2, 0, -0.4);
  letter.position.set(tx - 0.15, sy + 0.012, tz - 0.12);
  stat.add(letter);
  // icon shelf in the corner with a red lampada and embroidered towel
  const ix = W / 2 - 0.3, iz = D / 2 - 0.3, iy = FL + 1.75;
  box(0.45, 0.04, 0.45, M.dark, ix - 0.05, iy, iz - 0.05);
  const icon = box(0.32, 0.4, 0.04, M.brass, ix - 0.08, iy + 0.22, iz - 0.02);
  icon.rotation.y = Math.PI * 0.75;
  const iconIn = box(0.22, 0.3, 0.045, M.dark, ix - 0.09, iy + 0.22, iz - 0.03);
  iconIn.rotation.y = Math.PI * 0.75;
  const lampada = new THREE.Mesh(new THREE.SphereGeometry(0.04, 6, 4), M.flame);
  lampada.position.set(ix - 0.25, iy - 0.1, iz - 0.25);
  dyn.add(lampada);
  flames.push({ mesh: lampada, base: [1, 1, 1], phase: 0.7, speed: 4 });
  const towel = box(0.65, 0.12, 0.02, M.paper, ix - 0.25, iy + 0.5, iz - 0.25);
  towel.rotation.y = Math.PI * 0.75;
  for (const s of [-1, 1]) {
    const tail = box(0.12, 0.7, 0.02, M.paper, ix - 0.25 + s * 0.22, iy + 0.12, iz - 0.25 - s * 0.22);
    tail.rotation.y = Math.PI * 0.75;
    const st = box(0.13, 0.06, 0.025, M.cloth, ix - 0.25 + s * 0.22, iy - 0.15, iz - 0.25 - s * 0.22);
    st.rotation.y = Math.PI * 0.75;
  }
  // benches along the front and right walls
  const bench = (x, z, lx, lz) => {
    box(lx, 0.07, lz, M.planks, x, FL + 0.46, z, 1.4);
    const n = Math.max(lx, lz) > 1.5 ? 3 : 2;
    for (let i = 0; i < n; i++) {
      const t = n === 1 ? 0 : (i / (n - 1) - 0.5) * 0.85;
      box(lx > lz ? 0.07 : lz * 0.8, 0.44, lx > lz ? lz * 0.8 : 0.07, M.dark, x + (lx > lz ? t * lx : 0), FL + 0.22, z + (lx > lz ? 0 : t * lz));
    }
    colliders.push([x, z, lx / 2, lz / 2, 0.5]);
  };
  bench(tx - 0.1, D / 2 - 0.3, 1.9, 0.36);
  bench(W / 2 - 0.3, 0.55, 0.36, 2.0);
  // ---- spinning wheel by the left window
  const pwx = -W / 2 + 0.9, pwz = 0.35;
  const pw = new THREE.Group();
  pw.position.set(pwx, FL, pwz);
  pw.rotation.y = 0.5;
  stat.add(pw);
  const pb = (w, hh, d, mat, x, y, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, hh, d), mat); m.position.set(x, y, z); m.castShadow = true; pw.add(m); return m; };
  pb(0.75, 0.07, 0.22, M.planks, 0, 0.36, 0);
  for (const [x, z] of [[-0.3, -0.07], [-0.3, 0.07], [0.3, 0]]) { const l = pb(0.04, 0.38, 0.04, M.dark, x, 0.17, z); l.rotation.x = z * 2; }
  const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.025, 4, 14), M.planks);
  wheel.position.set(-0.15, 0.72, 0);
  pw.add(wheel);
  for (let k = 0; k < 4; k++) { const sp = pb(0.02, 0.55, 0.02, M.dark, -0.15, 0.72, 0); sp.rotation.z = (k * Math.PI) / 4; }
  pb(0.04, 0.42, 0.04, M.dark, -0.15, 0.52, 0.04);
  pb(0.04, 0.55, 0.04, M.dark, 0.25, 0.65, 0);
  const wool = new THREE.Mesh(new THREE.SphereGeometry(0.1, 6, 5), M.fur);
  wool.scale.set(0.8, 1.6, 0.8);
  wool.position.set(0.25, 1.0, 0);
  pw.add(wool);
  colliders.push([pwx, pwz, 0.45, 0.3, 1.0]);
  box(0.38, 0.05, 0.38, M.planks, pwx + 0.45, FL + 0.42, pwz + 0.55);
  for (const [dx, dz] of [[-0.13, -0.13], [0.13, -0.13], [-0.13, 0.13], [0.13, 0.13]]) box(0.05, 0.4, 0.05, M.dark, pwx + 0.45 + dx, FL + 0.2, pwz + 0.55 + dz);
  // ---- hanging herbs and onions from the back beam
  for (let i = 0; i < 7; i++) {
    const hx = -0.9 + i * 0.32, hz = -1.4;
    box(0.015, 0.25, 0.015, M.rope, hx, WT - 0.05, hz);
    const bundle = new THREE.Mesh(new THREE.ConeGeometry(0.07 + (i % 3) * 0.02, 0.32, 5), i % 3 === 2 ? M.pottery : M.herbs);
    bundle.position.set(hx, WT - 0.32, hz);
    stat.add(bundle);
  }
  // ---- bed with patchwork quilt and pillows (back right)
  const bx = W / 2 - 0.6, bz = -D / 2 + 1.15;
  box(1.0, 0.4, 2.0, M.planks, bx, FL + 0.22, bz, 1.4);
  box(0.9, 0.16, 1.9, M.paper, bx, FL + 0.48, bz);
  box(0.96, 0.14, 1.35, M.blanket, bx, FL + 0.6, bz + 0.3, 1.2);
  box(0.96, 0.15, 0.4, M.cloth, bx, FL + 0.6, bz + 0.85);
  box(0.6, 0.16, 0.35, M.paper, bx, FL + 0.64, bz - 0.72);
  box(0.4, 0.14, 0.3, M.paper, bx, FL + 0.78, bz - 0.78);
  box(1.05, 1.0, 0.1, M.planks, bx, FL + 0.5, bz - 1.02, 1.4);
  for (const dx of [-0.48, 0.48]) box(0.08, 0.08, 0.08, M.trim, bx + dx, FL + 1.04, bz - 1.02);
  colliders.push([bx, bz, 0.55, 1.05, 0.8]);
  // ---- painted chest + crockery shelf on the back wall
  const cx = 0.4, cz = -D / 2 + 0.4;
  box(1.0, 0.5, 0.55, M.cloth, cx, FL + 0.25, cz, 1.4);
  box(1.04, 0.06, 0.58, M.planks, cx, FL + 0.52, cz, 1.4);
  for (const dx of [-0.35, 0, 0.35]) box(0.05, 0.52, 0.58, M.metal, cx + dx, FL + 0.27, cz);
  colliders.push([cx, cz, 0.55, 0.32, 0.6]);
  for (const y of [1.35, 1.8]) {
    box(1.5, 0.05, 0.26, M.planks, cx, FL + y, -D / 2 + 0.17, 1.4);
    for (let i = 0; i < 5; i++) {
      const plate = i % 2 === 0;
      const m = new THREE.Mesh(plate ? new THREE.CylinderGeometry(0.12, 0.12, 0.02, 9) : new THREE.CylinderGeometry(0.06, 0.07, 0.16 + (i % 3) * 0.04, 7), plate ? M.paper : M.pottery);
      if (plate) { m.rotation.x = Math.PI / 2 - 0.25; m.position.set(cx - 0.6 + i * 0.3, FL + y + 0.14, -D / 2 + 0.12); }
      else m.position.set(cx - 0.6 + i * 0.3, FL + y + 0.1, -D / 2 + 0.17);
      stat.add(m);
    }
  }
  // ---- water tub with ladle by the door, coats on pegs
  const tub = add(new THREE.CylinderGeometry(0.28, 0.24, 0.5, 9), M.planks, -1.3, FL + 0.25, D / 2 - 0.45);
  add(new THREE.CylinderGeometry(0.25, 0.25, 0.02, 9), M.ice, -1.3, FL + 0.46, D / 2 - 0.45);
  const ladle = box(0.03, 0.03, 0.4, M.planks, -1.25, FL + 0.52, D / 2 - 0.4);
  ladle.rotation.x = -0.4;
  colliders.push([-1.3, D / 2 - 0.45, 0.3, 0.3, 0.55]);
  box(0.7, 0.07, 0.07, M.dark, 0.95, FL + 1.75, D / 2 - 0.12);
  box(0.32, 0.95, 0.08, M.fur, 0.78, FL + 1.3, D / 2 - 0.18);
  box(0.3, 0.8, 0.08, M.cloth, 1.12, FL + 1.38, D / 2 - 0.18);
  // runner rug
  const rug = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 3.4), M.rug);
  rug.rotation.x = -Math.PI / 2;
  rug.position.set(-0.2, FL + 0.01, 0.6);
  stat.add(rug);
  // hanging lamp over the table
  const lampPos = new THREE.Vector3(tx, WT - 0.4, tz);
  box(0.02, 0.55, 0.02, M.metal, tx, WT - 0.05, tz);
  const lampM = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.2, 0.15), M.glow);
  lampM.position.copy(lampPos);
  dyn.add(lampM);
  const lc = add(new THREE.ConeGeometry(0.15, 0.1, 4), M.metal, tx, WT - 0.25, tz);
  lc.rotation.y = Math.PI / 4;
  return {
    colliders, flames, lampPos,
    firePos: new THREE.Vector3(mx - 0.1, FL + 0.7, sz),
    notePos: new THREE.Vector3(tx - 0.15, FL + 0.85, tz - 0.12),
    bedPos: new THREE.Vector3(bx - 0.6, FL + 0.6, bz + 0.2),
  };
}

// ------------------------------------------------------------------ shed interior
// The hunter's workshop: workbench with tools, pelts, skis, sacks, firewood, a lantern.
function buildInteriorShed(h, M) {
  const { box, add, stat, dyn, FL, W, D, WT } = h;
  const colliders = [];
  box(W - 0.12, 0.1, D - 0.12, M.planks, 0, FL - 0.05, 0, 1.2);
  const beam = new THREE.Mesh(logGeo(W + 0.2, 0.1, 7), M.log);
  beam.rotation.z = Math.PI / 2;
  beam.position.set(0, WT + 0.05, -0.2);
  stat.add(beam);
  // workbench along the back wall
  const bx = 0.6, bz = -D / 2 + 0.45;
  box(2.3, 0.1, 0.7, M.planks, bx, FL + 0.85, bz, 1.4);
  for (const dx of [-1.05, 1.05]) for (const dz of [-0.28, 0.28]) box(0.1, 0.82, 0.1, M.dark, bx + dx, FL + 0.41, bz + dz);
  box(2.1, 0.05, 0.55, M.planks, bx, FL + 0.25, bz, 1.4);
  box(0.2, 0.16, 0.18, M.metal, bx + 1.0, FL + 0.98, bz + 0.25); // vise
  box(0.6, 0.06, 0.18, M.log, bx - 0.4, FL + 0.93, bz + 0.1);
  box(0.3, 0.08, 0.12, M.planks, bx + 0.25, FL + 0.94, bz - 0.1);
  const shav = new THREE.Mesh(new THREE.CircleGeometry(0.35, 7), M.candle);
  shav.rotation.x = -Math.PI / 2;
  shav.position.set(bx + 0.2, FL + 0.01, bz + 0.6);
  stat.add(shav);
  colliders.push([bx, bz, 1.18, 0.38, 0.95]);
  // tool board on the wall above the bench
  box(2.0, 0.9, 0.04, M.planks, bx, FL + 1.55, -D / 2 + 0.1, 1.4);
  const saw = box(0.6, 0.14, 0.02, M.metal, bx - 0.55, FL + 1.75, -D / 2 + 0.14);
  saw.rotation.z = 0.08;
  box(0.14, 0.1, 0.04, M.log, bx - 0.9, FL + 1.76, -D / 2 + 0.14);
  box(0.05, 0.6, 0.04, M.log, bx - 0.05, FL + 1.5, -D / 2 + 0.14);
  box(0.18, 0.1, 0.04, M.metal, bx - 0.05, FL + 1.78, -D / 2 + 0.15); // axe
  box(0.04, 0.35, 0.04, M.log, bx + 0.3, FL + 1.45, -D / 2 + 0.14);
  box(0.14, 0.06, 0.05, M.metal, bx + 0.3, FL + 1.62, -D / 2 + 0.15); // hammer
  const coil = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.04, 4, 10), M.rope);
  coil.position.set(bx + 0.75, FL + 1.55, -D / 2 + 0.16);
  stat.add(coil);
  for (let i = 0; i < 2; i++) {
    const trap = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.015, 3, 10), M.metal);
    trap.position.set(bx + 1.2 + i * 0.05, FL + 1.3 + i * 0.32, -D / 2 + 0.15);
    stat.add(trap);
  }
  // sacks and a barrel in the back-left corner
  const sackGeo = new THREE.SphereGeometry(0.3, 7, 5);
  for (const [x, z, s, y] of [[-W / 2 + 0.4, -D / 2 + 0.4, 1, 0], [-W / 2 + 0.85, -D / 2 + 0.35, 0.9, 0], [-W / 2 + 0.55, -D / 2 + 0.45, 0.8, 0.38]]) {
    const m = new THREE.Mesh(sackGeo, M.fabric);
    m.scale.set(s, s * 1.15, s * 0.9);
    m.position.set(x, FL + 0.3 * s + y, z);
    m.castShadow = true;
    stat.add(m);
  }
  colliders.push([-W / 2 + 0.6, -D / 2 + 0.4, 0.55, 0.35, 1.0]);
  add(new THREE.CylinderGeometry(0.3, 0.27, 0.8, 10), M.planks, -W / 2 + 0.4, FL + 0.4, -0.35);
  box(0.12, 0.6, 0.12, M.log, -W / 2 + 0.4, FL + 0.95, -0.35); // stick stuck in the barrel
  colliders.push([-W / 2 + 0.4, -0.35, 0.32, 0.32, 0.9]);
  // skis and poles leaning on the left wall
  for (let i = 0; i < 2; i++) {
    const sk = box(0.09, 1.9, 0.03, M.planks, -W / 2 + 0.2, FL + 0.95, 0.75 + i * 0.14);
    sk.rotation.z = -0.12;
  }
  for (let i = 0; i < 2; i++) {
    const pole = box(0.03, 1.4, 0.03, M.log, -W / 2 + 0.18, FL + 0.7, 1.15 + i * 0.1);
    pole.rotation.z = -0.1;
  }
  // snowshoes on the left wall
  for (let i = 0; i < 2; i++) {
    const ss = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.02, 3, 10), M.log);
    ss.scale.set(1, 1.7, 1);
    ss.rotation.y = Math.PI / 2;
    ss.position.set(-W / 2 + 0.1, FL + 1.45, -0.9 + i * 0.4);
    stat.add(ss);
  }
  // pelts stretched on the right wall
  for (let i = 0; i < 3; i++) {
    const pelt = box(0.04, 0.8 - i * 0.1, 0.5, M.fur, W / 2 - 0.1, FL + 1.35, -0.9 + i * 0.6);
    pelt.rotation.x = (i - 1) * 0.08;
  }
  // firewood stack along the right wall, front
  const fw = logGeo(0.55, 0.075, 6);
  for (let r = 0; r < 5; r++) for (let i = 0; i < 6; i++) {
    const m = new THREE.Mesh(fw, M.logEnd);
    m.rotation.z = Math.PI / 2;
    m.position.set(W / 2 - 0.4, FL + 0.08 + r * 0.15, 0.55 + i * 0.16 + (r % 2) * 0.08);
    stat.add(m);
  }
  colliders.push([W / 2 - 0.4, 0.98, 0.32, 0.55, 0.85]);
  // chopping stool and axe
  add(logGeo(0.45, 0.22, 8), M.logEnd, 0.9, FL + 0.22, 0.7);
  colliders.push([0.9, 0.7, 0.25, 0.25, 0.5]);
  // hanging lantern over the bench
  const lampPos = new THREE.Vector3(bx - 0.1, WT - 0.45, bz + 0.55);
  box(0.02, 0.5, 0.02, M.metal, lampPos.x, WT - 0.1, lampPos.z);
  const lm = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.2, 0.14), M.glow);
  lm.position.copy(lampPos);
  dyn.add(lm);
  const cap = add(new THREE.ConeGeometry(0.13, 0.09, 4), M.metal, lampPos.x, lampPos.y + 0.15, lampPos.z);
  cap.rotation.y = Math.PI / 4;
  // the journal on the bench
  const j = box(0.24, 0.04, 0.32, M.leather, bx - 0.6, FL + 0.92, bz + 0.05);
  j.rotation.y = 0.3;
  return { colliders, lampPos, notePos: new THREE.Vector3(bx - 0.6, FL + 0.95, bz + 0.05) };
}
