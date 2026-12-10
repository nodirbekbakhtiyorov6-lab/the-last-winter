// Ground detail: snow-capped rocks, dry grass, twiggy shrubs, fallen logs,
// stumps, broken branches and soft snow mounds. Everything is instanced.
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from '../lib/BufferGeometryUtils.js';
import { mulberry32, vnoise, clamp, smoothstep, distToPolyline } from './util.js?v=1796937818';
import { terrainHeight, terrainNormal, clearingMask, meadowMask, lakeDist, keepClear, LAYOUT, PATH } from './terrain.js?v=1796937818';
import { addWind } from './shaders.js?v=1796937818';

const BUILDINGS = () => [LAYOUT.cabin, LAYOUT.house2, LAYOUT.shed];
function freeSpot(x, z, pathClear = 1.6, bClear = 6.5) {
  if (distToPolyline(x, z, PATH, pathClear + 1).d < pathClear) return false;
  if (keepClear(x, z, Math.min(1.5, bClear * 0.2))) return false;
  for (const b of BUILDINGS()) if (Math.hypot(x - b.x, z - b.z) < bClear) return false;
  if (Math.hypot(x - LAYOUT.start.x, z - LAYOUT.start.z) < 2.5) return false;
  return true;
}

// Boulders: a finely subdivided sphere pushed into a weathered, stratified
// stone (big lumps, flat fracture planes, small pits), smooth shaded, with
// lichen, wet dark crevices and a soft cap of snow that follows the top.
export function rockGeometry(seed, detail = 2) {
  const rng = mulberry32(seed);
  const g0 = new THREE.IcosahedronGeometry(1, detail);
  g0.deleteAttribute('uv'); g0.deleteAttribute('normal');
  const g = mergeVertices(g0);
  const pos = g.attributes.position;
  const sx = 0.8 + rng() * 0.7, sy = 0.5 + rng() * 0.35, sz = 0.75 + rng() * 0.5;
  // a few fracture planes slice the boulder flat on some sides
  const planes = [];
  for (let k = 0; k < 4; k++) {
    const t = rng() * Math.PI * 2, el = (rng() - 0.3) * 1.2;
    planes.push([Math.cos(t) * Math.cos(el), Math.sin(el), Math.sin(t) * Math.cos(el), 0.62 + rng() * 0.25]);
  }
  const o = seed * 0.37;
  const n3 = (x, y, z, f) => (vnoise(x * f + o, z * f + y * 0.7 * f) + vnoise(y * f - o, x * f + z * 0.6 * f)) * 0.5;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    let r = 1 + (n3(v.x, v.y, v.z, 1.3) - 0.5) * 0.55 + (n3(v.x, v.y, v.z, 3.1) - 0.5) * 0.22 + (n3(v.x, v.y, v.z, 8) - 0.5) * 0.06;
    v.multiplyScalar(r);
    for (const [px, py, pz, d] of planes) {
      const dd = v.x * px + v.y * py + v.z * pz;
      if (dd > d) v.addScaledVector(new THREE.Vector3(px, py, pz), -(dd - d) * 0.85);
    }
    // strata: faint horizontal bands
    v.x *= 1 + Math.sin(v.y * 9 + o) * 0.015; v.z *= 1 + Math.sin(v.y * 9 + o) * 0.015;
    pos.setXYZ(i, v.x * sx, Math.max(v.y, -0.35) * sy, v.z * sz);
  }
  g.computeVertexNormals();
  // a snow cap: lift and round the upward-facing top
  const nrm = g.attributes.normal;
  const col = new Float32Array(pos.count * 3);
  const stoneA = new THREE.Color('#5a616b'), stoneB = new THREE.Color('#3a3f47'), lichen = new THREE.Color('#6d7258'), crevice = new THREE.Color('#23272d');
  const snowC = new THREE.Color('#eef3f9'), snowS = new THREE.Color('#c4d2e2');
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i), ny = nrm.getY(i);
    const grain = n3(x, y, z, 6);
    c.copy(stoneA).lerp(stoneB, smoothstep(0.35, 0.7, n3(x, y, z, 2.2)));
    c.lerp(lichen, smoothstep(0.62, 0.72, n3(x + 3, y, z, 4.5)) * 0.55);
    c.lerp(crevice, smoothstep(0.25, 0.08, grain) * 0.7 + smoothstep(-0.1, -0.3, y) * 0.3);
    const snow = smoothstep(0.38, 0.62, ny + (n3(x, y, z, 5) - 0.5) * 0.5) * smoothstep(-0.1, 0.15, y);
    if (snow > 0) {
      pos.setY(i, y + snow * 0.07);
      c.lerp(snowS, snow).lerp(snowC, snow * smoothstep(0.7, 0.95, ny));
    }
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
  }
  g.computeVertexNormals();
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

export function crossQuad(w, h, n = 2) {
  const parts = [];
  for (let i = 0; i < n; i++) {
    const p = new THREE.PlaneGeometry(w, h);
    p.translate(0, h / 2, 0);
    p.rotateY((i / n) * Math.PI);
    parts.push(p);
  }
  const g = mergeGeometries(parts);
  const nrm = g.attributes.normal;
  for (let i = 0; i < nrm.count; i++) nrm.setXYZ(i, 0, 1, 0);
  return g;
}

export function buildProps(T, physics, quality) {
  const group = new THREE.Group();
  const rng = mulberry32(9090);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0), nrm = new THREE.Vector3();
  const cx = LAYOUT.center.x, cz = LAYOUT.center.z;
  const randPos = (maxR) => {
    const a = rng() * Math.PI * 2, r = Math.sqrt(rng()) * maxR;
    return [cx + Math.cos(a) * r, cz + Math.sin(a) * r];
  };

  // ---------------------------------------------------------- rocks
  // static bits merged per material and per square patch of the ground
  const chunkMerge = (parts, cell, shadow) => {
    const by = new Map();
    for (const [geo, mat] of parts) {
      geo.computeBoundingBox(); const c = geo.boundingBox.getCenter(new THREE.Vector3());
      const key = Math.floor(c.x / cell) + ',' + Math.floor(c.z / cell);
      let e = by.get(key); if (!e) by.set(key, (e = new Map()));
      if (!e.has(mat)) e.set(mat, []);
      e.get(mat).push(geo);
    }
    for (const e of by.values()) for (const [mat, geos] of e) {
      const m = new THREE.Mesh(mergeGeometries(geos), mat);
      m.castShadow = shadow; m.receiveShadow = true; m.matrixAutoUpdate = false;
      group.add(m);
    }
  };
  {
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    const protos = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => rockGeometry(300 + i * 13));
    const lists = protos.map(() => []);
    let placed = 0;
    for (let tries = 0; placed < quality.rocks && tries < quality.rocks * 8; tries++) {
      const [x, z] = randPos(240);
      if (!freeSpot(x, z, 2.2, 7.5) || lakeDist(x, z) < 1.1) continue;
      const c = clearingMask(x, z);
      // rocks gather at the clearing edges
      if (rng() > 0.25 + smoothstep(0.1, 0.5, c) * (1 - smoothstep(0.6, 1, c)) * 0.9) continue;
      const sc = 0.25 + Math.pow(rng(), 2.2) * 1.6;
      lists[placed % protos.length].push([x, z, sc, rng() * 6.28]);
      if (sc > 0.55) physics.addCircle(x, z, sc * 0.85);
      placed++;
    }
    // hand-placed foreground boulders
    const hand = [[-4.5, 12.5, 1.1], [4.6, 15.5, 0.7], [-8, 18, 1.5], [6.8, 6.5, 0.9], [-3.5, -4, 0.6], [9, -21, 1.0], [-1.5, -28.5, 0.7]];
    for (const [x, z, sc] of hand) { lists[Math.abs(Math.round(x * 7)) % 6].push([x, z, sc, x]); physics.addCircle(x, z, sc * 0.85); }
    // baked into one mesh per 80 m patch: a few draws, and the shadow pass only draws the patches near you
    const parts = [];
    protos.forEach((g, i) => {
      for (const [x, z, sc, r] of lists[i]) {
        q.setFromAxisAngle(up, r);
        p.set(x, terrainHeight(x, z) - sc * 0.22, z);
        s.set(sc, sc, sc);
        parts.push([g.clone().applyMatrix4(m4.compose(p, q, s)), mat]);
      }
    });
    chunkMerge(parts, 120, quality.shadows);
  }

  // ---------------------------------------------------------- snow mounds (uneven terrain)
  {
    const g = new THREE.SphereGeometry(1, 8, 5, 0, Math.PI * 2, 0, Math.PI / 2);
    const mat = new THREE.MeshLambertMaterial({ color: '#e9eff6', map: T.snow });
    const items = [];
    for (let i = 0; i < quality.mounds; i++) {
      const [x, z] = randPos(235);
      if (!freeSpot(x, z, 1.8, 6.5) || lakeDist(x, z) < 1.1) continue;
      if (Math.hypot(x - LAYOUT.start.x, z - LAYOUT.start.z) < 9) continue;
      items.push([x, z, 0.6 + rng() * 1.3, rng() * 6.28]);
    }
    const im = new THREE.InstancedMesh(g, mat, items.length);
    items.forEach(([x, z, sc, r], k) => {
      q.setFromAxisAngle(up, r);
      p.set(x, terrainHeight(x, z) - 0.06, z);
      s.set(sc, sc * (0.16 + (k % 5) * 0.03), sc * 0.7);
      im.setMatrixAt(k, m4.compose(p, q, s));
    });
    im.receiveShadow = true;
    im.computeBoundingSphere();
    group.add(im);
  }

  // ---------------------------------------------------------- dry grass & shrubs
  const plantField = (geo, tex, count, opts) => {
    const mat = addWind(new THREE.MeshLambertMaterial({ map: tex, alphaTest: 0.5, side: THREE.DoubleSide }), { amp: opts.amp, heightScale: 1 / opts.h });
    const items = [];
    for (let tries = 0; items.length < count && tries < count * 10; tries++) {
      let x, z;
      if (opts.nearPath && rng() < 0.22) {
        // along the path borders and the foreground
        const k = rng();
        const i = Math.floor(k * (PATH.length - 1));
        const t = k * (PATH.length - 1) - i;
        const [ax, az] = PATH[i], [bx, bz] = PATH[i + 1];
        const side = (rng() < 0.5 ? -1 : 1) * (1.5 + rng() * 7);
        const dx = bx - ax, dz = bz - az, l = Math.hypot(dx, dz);
        x = ax + dx * t + (-dz / l) * side + (rng() - 0.5);
        z = az + dz * t + (dx / l) * side + (rng() - 0.5);
      } else {
        [x, z] = randPos(opts.radius);
      }
      if (!freeSpot(x, z, opts.pathClear, 5.2) || lakeDist(x, z) < 1.15) continue;
      const c = clearingMask(x, z);
      const clump = vnoise(x * 0.25, z * 0.25);
      if (opts.meadow) { if (meadowMask(x, z) < 0.4 || (clump < 0.42 && rng() < 0.7)) continue; }
      else {
        if (clump < 0.5 && rng() < 0.85) continue;
        if (c < 0.15 && rng() < 0.55) continue;
      }
      items.push([x, z, opts.h * (0.55 + rng() * 0.8), rng() * 6.28]);
      // tufts come in clusters
      for (let j = 0; j < opts.cluster && items.length < count; j++) {
        items.push([x + (rng() - 0.5) * 1.2, z + (rng() - 0.5) * 1.2, opts.h * (0.5 + rng() * 0.7), rng() * 6.28]);
      }
    }
    const im = new THREE.InstancedMesh(geo, mat, items.length);
    items.forEach(([x, z, sc, r], k) => {
      q.setFromAxisAngle(up, r);
      p.set(x, terrainHeight(x, z) - 0.06 - sc * 0.22, z);
      s.set(sc * opts.wRatio, sc, sc * opts.wRatio);
      im.setMatrixAt(k, m4.compose(p, q, s));
    });
    im.computeBoundingSphere();
    im.castShadow = false;
    im.receiveShadow = true;
    group.add(im);
  };
  plantField(crossQuad(1, 1, 3), T.grass, quality.grass, { h: 0.42, wRatio: 1.1, amp: 0.09, radius: 95, cluster: 3, nearPath: true, pathClear: 1.1 });
  // tall dry grass and sedge standing out of the snow on the open plains
  plantField(crossQuad(1, 1, 3), T.grass, quality.meadowGrass, { h: 0.62, wRatio: 1.0, amp: 0.13, radius: 245, cluster: 4, nearPath: false, pathClear: 1.1, meadow: true });
  plantField(crossQuad(1, 1, 2), T.shrub, quality.shrubs, { h: 0.85, wRatio: 1.2, amp: 0.05, radius: 230, cluster: 1, nearPath: false, pathClear: 2.5 });

  // ---------------------------------------------------------- fallen logs and stumps
  {
    const bark = new THREE.MeshLambertMaterial({ map: T.bark });
    const end = new THREE.MeshLambertMaterial({ color: '#8b7260', map: T.log });
    const snow = new THREE.MeshLambertMaterial({ color: '#e6edf5', map: T.snow });
    const earth = new THREE.MeshLambertMaterial({ color: '#4a3c34', map: T.bark });
    const logs = new THREE.Group();
    const add = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0, parent = logs) => {
      const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); parent.add(m); return m;
    };
    // bark with knots and ridges: jitter the cylinder's radius
    const barkTube = (r0, r1, len, seg, seed) => {
      const g = new THREE.CylinderGeometry(r0, r1, len, seg, Math.max(2, Math.round(len * 2)), true);
      const pp = g.attributes.position;
      for (let k = 0; k < pp.count; k++) {
        const x = pp.getX(k), y = pp.getY(k), z = pp.getZ(k);
        const a = Math.atan2(z, x);
        const f = 1 + (vnoise(a * 2.5 + seed, y * 1.8) - 0.5) * 0.16 + Math.sin(a * 9 + seed) * 0.02;
        pp.setXYZ(k, x * f, y, z * f);
      }
      g.computeVertexNormals();
      return g;
    };
    // ---- fallen trees: tapered trunk, torn-up root plate or snapped end,
    // dead branches, a long ridge of snow along the top
    const logSpots = [];
    for (let i = 0, made = 0; made < quality.fallenLogs && i < 1500; i++) {
      const [x, z] = randPos(235);
      if (!freeSpot(x, z, 3.5, 9) || lakeDist(x, z) < 1.12) continue;
      if (clearingMask(x, z) > 0.75 && rng() < 0.8) continue;
      if (logSpots.some(([px, pz]) => Math.hypot(px - x, pz - z) < 9)) continue;
      logSpots.push([x, z]);
      made++;
      const len = 5 + rng() * 9, r = 0.2 + rng() * 0.22, rot = rng() * Math.PI * 2;
      const dx = Math.cos(rot), dz = -Math.sin(rot);
      const x0 = x - dx * len / 2, z0 = z - dz * len / 2, x1 = x + dx * len / 2, z1 = z + dz * len / 2;
      const y0 = terrainHeight(x0, z0) + r * 0.75, y1 = terrainHeight(x1, z1) + r * 0.45;
      const tilt = Math.atan2(y1 - y0, len);
      const tree = new THREE.Group();
      tree.position.set(x, (y0 + y1) / 2, z);
      tree.rotation.set(0, rot, 0);
      logs.add(tree);
      // trunk along local +x (base at -x)
      const trunk = add(barkTube(r * 0.55, r, len, 14, i), bark, 0, 0, 0, 0, 0, -Math.PI / 2 + tilt, tree);
      void trunk;
      let plateR = 0;
      if (rng() < 0.55) {
        // torn-up root plate standing on edge, earth and snow clinging to it
        const R = plateR = r * (3 + rng() * 1.5);
        const plate = add(new THREE.CylinderGeometry(R, R * 0.85, 0.4, 16, 1), earth, -len / 2 - 0.15, R * 0.35, 0, 0, 0, Math.PI / 2, tree);
        plate.scale.set(1, 1, 0.8);
        add(new THREE.SphereGeometry(R * 0.5, 12, 6), snow, -len / 2 - 0.12, R * 1.0, 0, 0, 0, 0, tree).scale.set(0.5, 0.25, 1.4);
        for (let k = 0; k < 9; k++) {
          const t = (k / 9) * Math.PI * 2 + rng() * 0.4, l = R * (0.5 + rng() * 0.7);
          const root = add(new THREE.CylinderGeometry(0.015, r * 0.28, l, 5), earth, -len / 2 - 0.3, R * 0.35 + Math.sin(t) * R * 0.9, Math.cos(t) * R * 0.75, 0, 0, 0, tree);
          root.rotation.set(t + Math.PI / 2, 0, 0.6 + rng() * 0.6);
        }
      } else {
        // snapped base: splintered, the stump left somewhere behind
        for (let k = 0; k < 6; k++) {
          const t = (k / 6) * Math.PI * 2;
          add(new THREE.ConeGeometry(r * 0.3, 0.3 + rng() * 0.4, 4), end, -len / 2 - 0.12, Math.sin(t) * r * 0.6, Math.cos(t) * r * 0.6, 0, 0, Math.PI / 2, tree);
        }
      }
      // broken top
      add(new THREE.ConeGeometry(r * 0.55, 0.6, 7), bark, (len / 2) * Math.cos(tilt) + 0.28, (len / 2) * Math.sin(tilt), 0, 0, 0, -Math.PI / 2 + tilt, tree);
      // dead branches: stubs and a few long ones resting on the snow
      for (let k = 0; k < 7; k++) {
        const tpos = (rng() - 0.3) * len * 0.8, a = rng() * Math.PI * 2, l = rng() < 0.3 ? 1.2 + rng() * 1.6 : 0.25 + rng() * 0.5;
        const br = add(new THREE.CylinderGeometry(0.012, r * 0.22, l, 5), bark, tpos, Math.cos(a) * r * 0.9 + 0, Math.sin(a) * r * 0.9, 0, 0, 0, tree);
        br.rotation.set(a + Math.PI / 2 + (rng() - 0.5) * 0.4, 0, (rng() - 0.5) * 0.9);
        br.translateY(l / 2);
      }
      // snow ridge along the top of the trunk
      const ridge = add(new THREE.CylinderGeometry(r * 0.5, r * 0.82, len * 0.9, 12), snow, 0, r * 0.62, 0, 0, 0, -Math.PI / 2 + tilt, tree);
      ridge.scale.set(0.42, 1, 1);
      // collision: the trunk as a capsule (low ones are stepped over, higher ones climbed), the root plate as a wall
      physics.addLog(x0, y0, z0, x1, y1, z1, r * 0.85 + 0.06);
      if (plateR) physics.addBox(x0 - dx * 0.15, z0 - dz * 0.15, 0.25, plateR * 0.8, rot, y0 - plateR, y0 + plateR * 1.35);
    }
    // ---- stumps: flared roots, either a weathered saw cut or a jagged break
    for (let i = 0, made = 0; made < quality.stumps && i < 1500; i++) {
      const [x, z] = randPos(220);
      if (!freeSpot(x, z, 2.5, 7) || lakeDist(x, z) < 1.12) continue;
      made++;
      const r = 0.18 + rng() * 0.3, h = 0.25 + rng() * 0.55;
      const y = terrainHeight(x, z) - 0.05;
      const st = add(barkTube(r, r * 1.2, h, 14, i + 50), bark, x, y + h / 2, z);
      void st;
      for (let k = 0; k < 5; k++) {
        const t = (k / 5) * Math.PI * 2 + rng() * 0.5;
        const root = add(new THREE.CylinderGeometry(r * 0.12, r * 0.35, 0.8 + rng() * 0.5, 6), bark, x + Math.cos(t) * r * 1.1, y + 0.08, z + Math.sin(t) * r * 1.1);
        root.rotation.set(0, -t, 0); root.rotateZ(-(Math.PI / 2 + 0.35)); root.scale.set(1, 1, 0.7);
      }
      if (rng() < 0.5) {
        add(new THREE.CylinderGeometry(r * 0.98, r * 0.98, 0.03, 14), end, x, y + h + 0.005, z);
        const cap = add(new THREE.SphereGeometry(r * 1.02, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2), snow, x, y + h, z);
        cap.scale.set(1, 0.38, 1);
      } else {
        for (let k = 0; k < 7; k++) {
          const t = (k / 7) * Math.PI * 2;
          const sp = add(new THREE.ConeGeometry(r * 0.32, 0.12 + rng() * 0.35, 4), bark, x + Math.cos(t) * r * 0.62, y + h + 0.06, z + Math.sin(t) * r * 0.62);
          sp.rotation.set((rng() - 0.5) * 0.3, rng() * 3, (rng() - 0.5) * 0.3);
        }
        const cap = add(new THREE.SphereGeometry(r * 0.75, 12, 5, 0, Math.PI * 2, 0, Math.PI / 2), snow, x, y + h, z);
        cap.scale.set(1, 0.3, 1);
      }
      physics.addCircle(x, z, r + 0.12);
    }
    logs.traverse((o) => { if (o.isMesh) { o.castShadow = quality.shadows; o.receiveShadow = true; } });
    // merge per material
    const byMat = new Map();
    logs.updateMatrixWorld(true);
    logs.traverse((o) => {
      if (!o.isMesh) return;
      const g = o.geometry.clone().applyMatrix4(o.matrixWorld);
      if (!byMat.has(o.material)) byMat.set(o.material, []);
      byMat.get(o.material).push(g);
    });
    const parts = [];
    for (const [mat, geos] of byMat) for (const g of geos) parts.push([g, mat]);
    chunkMerge(parts, 120, quality.shadows);
  }

  // ---------------------------------------------------------- scattered twigs / broken branches on the snow
  {
    const g = new THREE.CylinderGeometry(0.015, 0.03, 1, 4);
    g.rotateZ(Math.PI / 2);
    const mat = new THREE.MeshLambertMaterial({ color: '#2a2422' });
    const items = [];
    for (let i = 0; i < quality.twigs; i++) {
      const [x, z] = randPos(200);
      if (!freeSpot(x, z, 0.6, 5) || lakeDist(x, z) < 1.1) continue;
      items.push([x, z, 0.4 + rng() * 1.1, rng() * 6.28]);
    }
    const im = new THREE.InstancedMesh(g, mat, items.length);
    items.forEach(([x, z, l, r], k) => {
      terrainNormal(x, z, nrm);
      q.setFromAxisAngle(up, r);
      p.set(x, terrainHeight(x, z) + 0.01, z);
      s.set(l, 1, 1);
      im.setMatrixAt(k, m4.compose(p, q, s));
    });
    im.computeBoundingSphere();
    group.add(im);
  }

  return { group };
}
