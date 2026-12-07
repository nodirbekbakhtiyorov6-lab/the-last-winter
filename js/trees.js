// Procedural snow-laden pines: a family of distinct prototypes, chunked
// instancing (so frustum + shadow culling work), LODs, a hero tree for the
// foreground and an endless ring of distant silhouettes.
import * as THREE from 'three';
import { mulberry32, lerp, smoothstep, fbm, vnoise, clamp, distToPolyline } from './util.js?v=1796686236';
import { terrainHeight, clearingMask, meadowMask, keepClear, LAYOUT, PATH, WORLD, HOME_R, forestDensity, wildsMask, mountainMask } from './terrain.js?v=1796686236';
import { addWind, createClumpMaterial } from './shaders.js?v=1796686236';

const C = (h) => new THREE.Color(h);
const COL = {
  snowHi: C('#e3eaf2'), snow: C('#c4d1df'), snowLo: C('#94a6ba'),
  needle: C('#1e2e37'), needleLo: C('#111a21'), needleHi: C('#2d424d'), needleBlue: C('#24384a'),
  bark: C('#ffffff'), barkDark: C('#8a8a8a'),
};

class GeoBuilder {
  constructor() { this.pos = []; this.col = []; this.uv = []; }
  tri(a, b, c, ca, cb, cc, uvScale = 1.1) {
    for (const [p, col] of [[a, ca], [b, cb], [c, cc]]) {
      this.pos.push(p[0], p[1], p[2]);
      this.col.push(col.r, col.g, col.b);
      this.uv.push((p[0] + p[2]) * uvScale, p[1] * uvScale);
    }
  }
  geometry(soft = 0) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.computeVertexNormals();
    if (soft) {
      // bend facet normals toward a rounded, volumetric crown
      const p = g.attributes.position, n = g.attributes.normal;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), z = p.getZ(i);
        const rl = Math.hypot(x, z) || 1;
        let nx = n.getX(i) * (1 - soft) + (x / rl) * soft;
        let ny = n.getY(i) * (1 - soft) + 0.45 * soft;
        let nz = n.getZ(i) * (1 - soft) + (z / rl) * soft;
        const l = Math.hypot(nx, ny, nz);
        n.setXYZ(i, nx / l, ny / l, nz / l);
      }
    }
    return g;
  }
}

function faceNormalY(a, b, c) {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
  const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  return ny / (Math.hypot(nx, ny, nz) || 1);
}

function mixCol(a, b, t) { return a.clone().lerp(b, clamp(t, 0, 1)); }

// Trunk + optional dead branches, written into a builder (bark group).
function buildTrunk(B, rng, H, r0, r1, segs, rings, deadBranches, y0) {
  const ringsPts = [];
  for (let j = 0; j <= rings; j++) {
    const t = j / rings;
    const y = t * H;
    const r = lerp(r0, r1, Math.pow(t, 0.8)) * (j === 0 ? 1.35 : 1);
    const lean = Math.sin(t * 2.1 + rng() * 0.2) * 0.04 * H * t;
    const ring = [];
    for (let k = 0; k < segs; k++) {
      const a = (k / segs) * Math.PI * 2;
      const rr = r * (0.88 + rng() * 0.24);
      ring.push([Math.sin(a) * rr + lean, y, Math.cos(a) * rr]);
    }
    ringsPts.push(ring);
  }
  for (let j = 0; j < rings; j++) {
    for (let k = 0; k < segs; k++) {
      const a = ringsPts[j][k], b = ringsPts[j][(k + 1) % segs], c = ringsPts[j + 1][k], d = ringsPts[j + 1][(k + 1) % segs];
      const shade = 0.75 + rng() * 0.25;
      const cA = COL.bark.clone().multiplyScalar(shade), cB = COL.bark.clone().multiplyScalar(shade * (0.92 + rng() * 0.1));
      B.tri(a, b, c, cA, cA, cB, 0.6);
      B.tri(b, d, c, cA, cB, cB, 0.6);
    }
  }
  // dead lower branches: thin bent sticks with a lick of snow on top
  for (let i = 0; i < deadBranches; i++) {
    const y = lerp(H * 0.15, y0, rng());
    const a = rng() * Math.PI * 2;
    const len = 0.6 + rng() * 1.8;
    const up = 0.1 + rng() * 0.5;
    const rB = Math.max(0.03, r0 * 0.12);
    const dir = [Math.sin(a), up, Math.cos(a)];
    const start = [dir[0] * r0 * 0.7, y, dir[2] * r0 * 0.7];
    const end = [start[0] + dir[0] * len, y + up * len - len * 0.15, start[2] + dir[2] * len];
    // a 3-sided prism
    const side = [Math.cos(a), 0, -Math.sin(a)];
    const p0 = [start[0] + side[0] * rB, start[1], start[2] + side[2] * rB];
    const p1 = [start[0] - side[0] * rB, start[1], start[2] - side[2] * rB];
    const p2 = [start[0], start[1] + rB * 1.6, start[2]];
    const cB = COL.barkDark;
    const cS = new THREE.Color(1.6, 1.7, 1.85); // tinted brighter -> snow streak on bark texture
    B.tri(p0, end, p1, cB, cB, cB, 0.6);
    B.tri(p1, end, p2, cS, cS, cS, 0.6);
    B.tri(p2, end, p0, cS, cS, cS, 0.6);
  }
}

// ---- pixel-art branch clumps: camera-facing sprites painted with a ramp
class ClumpBuilder {
  constructor() { this.pos = []; this.nrm = []; this.corner = []; this.data = []; }
  add(c, n, size, snow, variant, v) {
    for (const [cx, cy] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) {
      this.pos.push(c[0], c[1], c[2]);
      this.nrm.push(n[0], n[1], n[2]);
      this.corner.push(cx, cy, size);
      this.data.push((variant + (cx + 1) / 2) / 4, (cy + 1) / 2, snow, v);
    }
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('aCorner', new THREE.Float32BufferAttribute(this.corner, 3));
    g.setAttribute('aClump', new THREE.Float32BufferAttribute(this.data, 4));
    return g;
  }
}

const ATTRS = [['position', 3], ['normal', 3], ['color', 3], ['uv', 2], ['aCorner', 3], ['aClump', 4]];
function assemble(parts) {
  const g = new THREE.BufferGeometry();
  const counts = parts.map((p) => p.getAttribute('position').count);
  const total = counts.reduce((a, b) => a + b, 0);
  for (const [name, n] of ATTRS) {
    const out = new Float32Array(total * n);
    let off = 0;
    parts.forEach((p, i) => { const at = p.getAttribute(name); if (at) out.set(at.array, off); off += counts[i] * n; });
    g.setAttribute(name, new THREE.BufferAttribute(out, n));
  }
  let off = 0;
  counts.forEach((c, i) => { g.addGroup(off, c, i); off += c; });
  g.computeBoundingSphere();
  return g;
}

// dark inner cones (fill + shadows) and the sprite clumps around them
function buildFoliage2(core, clumps, rng, P) {
  const { H, R, tiers, y0, shapeExp, droop, gaps, snow } = P;
  const segs = 7;
  const dk = [new THREE.Color('#132132'), new THREE.Color('#1b2c40'), new THREE.Color('#22374c')];
  const clumpScale = P.clumpScale || 1;
  for (let i = 0; i < tiers; i++) {
    const t = i / (tiers - 1);
    const gap = gaps && i > 0 && i < tiers - 3 && rng() < gaps;
    const yb = lerp(y0, H * 0.92, Math.pow(t, 0.95));
    const r = (R * Math.pow(1 - t, shapeExp) + 0.25) * (0.8 + rng() * 0.4);
    const th = ((H - y0) / tiers) * 2.0;
    if (!gap) {
      const rc = r * 0.5, apex = [0, yb + th, 0];
      for (let k = 0; k < segs; k++) {
        const a0 = (k / segs) * Math.PI * 2, a1 = ((k + 1) / segs) * Math.PI * 2;
        const p0 = [Math.sin(a0) * rc, yb - rc * droop * 0.5, Math.cos(a0) * rc], p1 = [Math.sin(a1) * rc, yb - rc * droop * 0.5, Math.cos(a1) * rc];
        const c = dk[Math.floor(rng() * 3)];
        core.tri(apex, p0, p1, c, c, c);
      }
    }
    if (gap) continue;
    const size = clamp(0.5 + r * 0.62, 0.7, 2.6) * clumpScale;
    const n = Math.max(3, Math.round((Math.PI * 2 * r * 0.8) / (size * 0.5)));
    const rot = rng() * Math.PI * 2;
    const tierSnow = clamp(snow + (rng() - 0.5) * 0.35, 0.1, 1);
    for (let k = 0; k < n; k++) {
      const a = rot + (k / n) * Math.PI * 2 + (rng() - 0.5) * 0.4;
      const rr = r * (0.55 + rng() * 0.35);
      const y = yb + th * 0.15 - rr * droop * 0.35 + (rng() - 0.5) * th * 0.25;
      const nx = Math.sin(a), nz = Math.cos(a);
      clumps.add([nx * rr, y, nz * rr], [nx, 0.55, nz], size * (0.8 + rng() * 0.45), clamp(tierSnow + (rng() - 0.5) * 0.3, 0, 1), Math.floor(rng() * 4), rng());
    }
    // a few clumps on top/inside to round the crown
    for (let k = 0; k < Math.max(1, Math.round(n * 0.3)); k++) {
      const a = rng() * Math.PI * 2, rr = r * 0.25 * rng();
      clumps.add([Math.sin(a) * rr, yb + th * 0.55, Math.cos(a) * rr], [Math.sin(a) * 0.4, 1, Math.cos(a) * 0.4], size * 0.8, clamp(tierSnow + 0.15, 0, 1), Math.floor(rng() * 4), rng());
    }
  }
  // spire
  for (let k = 0; k < 3; k++) clumps.add([(rng() - 0.5) * 0.2, H * (0.95 + k * 0.035), (rng() - 0.5) * 0.2], [0, 1, 0], 0.55 - k * 0.12, 0.8, Math.floor(rng() * 4), rng());
}

function makePineGeometry(seed, P) {
  const rng = mulberry32(seed);
  const bark = new GeoBuilder();
  buildTrunk(bark, rng, P.H, P.trunkR, P.trunkR * 0.22, P.lod ? 5 : 7, P.lod ? 3 : 6, P.dead, P.y0);
  // far trunks: cooler and darker, so warm bark does not glow pink through the fog
  if (P.lod) for (let i = 0; i < bark.col.length; i += 3) { bark.col[i] *= 0.62; bark.col[i + 1] *= 0.7; bark.col[i + 2] *= 0.84; }
  const core = new GeoBuilder();
  const cl = new ClumpBuilder();
  buildFoliage2(core, cl, rng, P);
  const g = assemble([bark.geometry(), core.geometry(), cl.geometry()]);
  g.userData.height = P.H;
  g.userData.trunkR = P.trunkR;
  return g;
}

let LITE = false; // tablets and phones: lighter far trees
function randomPineParams(rng, kind, lod) {
  let P;
  switch (kind) {
    case 'classic': { const H = 13 + rng() * 6; P = { H, R: H * (0.2 + rng() * 0.04), tiers: 17, y0: H * (0.1 + rng() * 0.06), shapeExp: 0.95, droop: 0.38, gaps: 0.05, snow: 0.7, dead: 2 }; break; }
    case 'spire': { const H = 20 + rng() * 6; P = { H, R: H * (0.13 + rng() * 0.03), tiers: 22, y0: H * 0.18, shapeExp: 0.8, droop: 0.45, gaps: 0.12, snow: 0.62, dead: 5 }; break; }
    case 'young': { const H = 6 + rng() * 3; P = { H, R: H * (0.26 + rng() * 0.05), tiers: 11, y0: H * 0.05, shapeExp: 1.0, droop: 0.3, gaps: 0, snow: 0.82, dead: 0 }; break; }
    case 'ragged': { const H = 22 + rng() * 6; P = { H, R: H * (0.16 + rng() * 0.04), tiers: 19, y0: H * (0.3 + rng() * 0.08), shapeExp: 0.7, droop: 0.55, gaps: 0.28, snow: 0.55, dead: 8 }; break; }
    case 'heavy': { const H = 15 + rng() * 5; P = { H, R: H * (0.22 + rng() * 0.04), tiers: 15, y0: H * 0.08, shapeExp: 1.05, droop: 0.5, gaps: 0.02, snow: 0.95, dead: 1 }; break; }
    case 'dead': { const H = 13 + rng() * 7; P = { H, R: H * (0.12 + rng() * 0.03), tiers: 10, y0: H * (0.3 + rng() * 0.1), shapeExp: 0.8, droop: 0.65, gaps: 0.55, snow: 0.35, dead: 16 }; break; }
    case 'old': { const H = 21 + rng() * 7; P = { H, R: H * (0.15 + rng() * 0.03), tiers: 15, y0: H * (0.36 + rng() * 0.1), shapeExp: 0.85, droop: 0.5, gaps: 0.15, snow: 0.6, dead: 9 }; break; }
    default: { const H = 16 + rng() * 6; P = { H, R: H * 0.18, tiers: 18, y0: H * 0.15, shapeExp: 0.9, droop: 0.4, gaps: 0.15, snow: 0.45, dead: 3 }; }
  }
  P.trunkR = 0.18 + P.H * 0.018;
  P.segs = lod ? (LITE ? 5 : 7) : (LITE ? 8 : 11);
  if (lod) { P.tiers = Math.max(LITE ? 4 : 5, Math.round(P.tiers * (LITE ? 0.3 : 0.45))); P.dead = 0; P.gaps = 0; P.clumpScale = 1.5; }
  else if (LITE) P.tiers = Math.round(P.tiers * 0.75);
  P.lod = lod;
  return P;
}

// --------------------------------------------------------------------------
export function buildForest(textures, quality, physics) {
  LITE = !!quality.lite;
  const group = new THREE.Group();

  const barkMat = addWind(new THREE.MeshLambertMaterial({ map: textures.bark, vertexColors: true }), { amp: 0, nearFade: true });
  const folMat = addWind(new THREE.MeshLambertMaterial({ vertexColors: true }), { amp: 0.0016, nearFade: true });
  const clumpMat = createClumpMaterial(textures.clumps);
  const mats = [barkMat, folMat, clumpMat];

  const kinds = ['classic', 'spire', 'young', 'ragged', 'heavy', 'dark', 'classic', 'spire', 'heavy', 'ragged'];
  const protoRng = mulberry32(4242);
  const detailed = kinds.map((k, i) => makePineGeometry(1000 + i * 77, randomPineParams(protoRng, k, false)));
  const oldRng = mulberry32(6060);
  const oldTrees = [0, 1, 2].map((i) => makePineGeometry(3000 + i * 41, randomPineParams(oldRng, 'old', false)));
  const OLD0 = detailed.length;
  detailed.push(...oldTrees);
  const DEAD0 = detailed.length;
  const deadRng = mulberry32(8181);
  detailed.push(...[0, 1].map((i) => makePineGeometry(7000 + i * 53, randomPineParams(deadRng, 'dead', false))));
  const lowRng = mulberry32(777);
  const low = ['classic', 'spire', 'heavy', 'ragged', 'dark'].map((k, i) => makePineGeometry(5000 + i * 31, randomPineParams(lowRng, k, true)));

  // ------------------------------------------------ placement
  const rng = mulberry32(31337);
  const trees = [];
  const cx = LAYOUT.center.x, cz = LAYOUT.center.z;
  const cell = quality.treeCell;
  const maxR = 262;
  const buildings = [LAYOUT.cabin, LAYOUT.house2, LAYOUT.shed];
  for (let gx = -maxR; gx < maxR; gx += cell) {
    for (let gz = -maxR; gz < maxR; gz += cell) {
      const x = cx + gx + rng() * cell, z = cz + gz + rng() * cell;
      const r = Math.hypot(x - cx, z - cz);
      if (r > maxR) continue;
      const c = clearingMask(x, z);
      const pd = distToPolyline(x, z, PATH).d;
      if (pd < 3.2 || keepClear(x, z, 0.6)) continue;
      let nearB = false;
      for (const b of buildings) if (Math.hypot(x - b.x, z - b.z) < 7.5) nearB = true;
      if (nearB) continue;
      const mm = meadowMask(x, z);
      if (mm > 0.85 && rng() > 0.03) continue; // open plains: a lone tree here and there
      const dens = ((1 - smoothstep(0.05, 0.55, c)) * (0.5 + 0.5 * fbm(x * 0.035 + 5, z * 0.035 - 8, 3)) + (r > 125 ? 0.15 : 0)) * (1 - mm * 0.85);
      if (rng() > dens * 0.95) continue;
      // saplings like the clearing edge
      const edge = smoothstep(0.15, 0.5, c);
      let s = lerp(0.75, 1.3, rng()) * (1 - edge * 0.55);
      trees.push({ x, z, r, s, rot: rng() * Math.PI * 2, kind: Math.floor(rng() * 1e6), edge });
    }
  }
  // a few lone trees punctuating the clearing (composition)
  const lone = [[11.5, -2, 0.6], [-7, -14, 1.0], [13, -18, 0.85], [-12, -24, 1.1], [0.5, -42, 1.0], [-3, 31, 1.1], [7, 25, 0.9], [-12, 2, 0.8]];
  for (const [x, z, s] of lone) trees.push({ x, z, r: Math.hypot(x - cx, z - cz), s, rot: rng() * 6.28, kind: Math.floor(rng() * 1e6), edge: 0 });

  // ------------------------------------------------ instancing: far LOD by chunk + a detail ring that follows the player
  // Every tree has a far (low) prototype and a near (detailed) one. Far trees are chunked
  // instanced meshes; trees inside the ring around the player are hidden there (zero scale)
  // and drawn instead from one instanced mesh per detailed prototype, rebuilt as you walk.
  // Before this, only trees within ~50 m of the cabin were ever detailed: everywhere else
  // you walked among coarse far-LOD cones whose foliage reached the ground.
  const chunk = LITE ? 110 : 48;
  const buckets = new Map();
  const nearR = quality.detailRadius;
  for (const t of trees) {
    const lp = t.kind % (LITE ? 3 : low.length);
    let dp = t.kind % OLD0;
    if (t.s < 0.85 && t.edge > 0.3) dp = 2; // young
    // deep forest: old trees with bare lower trunks (walkable, readable)
    if (t.edge < 0.04 && (t.kind % 20) < 15) dp = OLD0 + (t.kind % 3);
    t.dp = dp;
    const key = `${lp}_${Math.floor((t.x + 400) / chunk)}_${Math.floor((t.z + 400) / chunk)}`;
    if (!buckets.has(key)) buckets.set(key, { geo: low[lp], items: [] });
    buckets.get(key).items.push(t);
    t.H = detailed[dp].userData.height * t.s;
    // collision: the trunk as drawn (base radius of the prototype, scaled), not a padded guess
    if (t.r < LAYOUT.playRadius + 12) physics.addCircle(t.x, t.z, detailed[dp].userData.trunkR * t.s + 0.04);
  }

  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
  const treeMatrix = (t, out) => {
    q.setFromAxisAngle(up, t.rot);
    sc.set(t.s, t.s * (0.92 + (t.kind % 17) / 17 * 0.2), t.s);
    p.set(t.x, terrainHeight(t.x, t.z) - 0.25, t.z);
    return out.compose(p, q, sc);
  };
  for (const b of buckets.values()) {
    const im = new THREE.InstancedMesh(b.geo, mats, b.items.length);
    b.items.forEach((t, i) => { im.setMatrixAt(i, treeMatrix(t, m4)); t.far = im; t.fi = i; t.m = m4.clone(); });
    im.instanceMatrix.needsUpdate = true;
    im.computeBoundingSphere();
    im.castShadow = false; im.receiveShadow = false;
    group.add(im);
  }
  // spatial index for the ring
  const IDX = 24, idx = new Map();
  for (const t of trees) { if (!t.far) continue; const k = Math.floor(t.x / IDX) + ',' + Math.floor(t.z / IDX); if (!idx.has(k)) idx.set(k, []); idx.get(k).push(t); }
  const cap = Math.ceil(Math.PI * (nearR + 8) * (nearR + 8) / (quality.treeCell * quality.treeCell) * 1.2) + 40;
  const nearMeshes = detailed.map((g) => {
    const im = new THREE.InstancedMesh(g, mats, cap);
    im.count = 0; im.frustumCulled = false;
    im.castShadow = quality.shadows; im.receiveShadow = quality.shadows;
    group.add(im); return im;
  });
  let inRing = new Set(), lastX = 1e9, lastZ = 1e9;
  const updateRing = (px, pz, force) => {
    if (!force && Math.hypot(px - lastX, pz - lastZ) < 6) return false;
    lastX = px; lastZ = pz;
    const next = new Set();
    const i0 = Math.floor((px - nearR) / IDX), i1 = Math.floor((px + nearR) / IDX), j0 = Math.floor((pz - nearR) / IDX), j1 = Math.floor((pz + nearR) / IDX);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) for (const t of idx.get(i + ',' + j) || []) if (Math.hypot(t.x - px, t.z - pz) < nearR) next.add(t);
    const dirty = new Set();
    for (const t of inRing) if (!next.has(t)) { t.far.setMatrixAt(t.fi, t.m); dirty.add(t.far); }
    for (const t of next) if (!inRing.has(t)) { t.far.setMatrixAt(t.fi, ZERO); dirty.add(t.far); }
    for (const im of dirty) im.instanceMatrix.needsUpdate = true;
    for (const im of nearMeshes) im.count = 0;
    for (const t of next) { const im = nearMeshes[t.dp]; if (im.count >= cap) continue; im.setMatrixAt(im.count++, t.m); }
    for (const im of nearMeshes) { im.instanceMatrix.needsUpdate = true; im.visible = im.count > 0; }
    inRing = next;
    return true;
  };
  updateRing(LAYOUT.center.x, LAYOUT.center.z, true);

  // ------------------------------------------------ the wider world: sectors of forest grown on demand
  // Every 128 m sector is seeded from its coordinates, so the same trees always grow in the same
  // places. A sector is grown (trees, trunk colliders, far-LOD meshes) when it comes within sight;
  // its meshes are hidden again when you are far away.
  const SECT = 128, sectors = new Map();
  const cellO = quality.treeCell * 1.12;
  const VIEW = quality.lite ? 250 : 320;
  const farMeshes = [...group.children.filter((o) => o.isInstancedMesh && !nearMeshes.includes(o))].map((im) => ({ im, c: im.boundingSphere.center.clone(), r: im.boundingSphere.radius }));
  const growSector = (si, sj) => {
    const key = si + ',' + sj;
    if (sectors.has(key)) return;
    const rs = mulberry32(((si * 73856093) ^ (sj * 19349663) ^ 0x5bd1e995) >>> 0);
    const list = [];
    for (let gx = 0; gx < SECT; gx += cellO) for (let gz = 0; gz < SECT; gz += cellO) {
      const x = si * SECT + gx + rs() * cellO, z = sj * SECT + gz + rs() * cellO;
      const a = rs(), b = rs(), kind = Math.floor(rs() * 1e6), rot = rs() * Math.PI * 2;
      const r = Math.hypot(x - cx, z - cz);
      if (r < maxR || x < WORLD.x0 + 10 || x > WORLD.x1 - 10 || z < WORLD.z0 + 10 || z > WORLD.z1 - 10) continue;
      const dens = forestDensity(x, z);
      if (a > dens * 0.95 || keepClear(x, z, 0.6)) continue;
      if (mountainMask(x, z) > 0.3) { // nothing roots on the cliffs
        const e = 1.5, sl = Math.hypot(terrainHeight(x + e, z) - terrainHeight(x - e, z), terrainHeight(x, z + e) - terrainHeight(x, z - e)) / (2 * e);
        if (sl > 0.9) continue;
      }
      const t = { x, z, r, s: lerp(0.75, 1.3, b) * (dens < 0.3 ? 0.85 : 1), rot, kind, edge: dens < 0.35 ? 0.5 : dens > 0.7 ? 0 : 0.2 };
      t.dp = t.kind % OLD0;
      if (t.s < 0.85 && t.edge > 0.3) t.dp = 2;
      if (t.edge < 0.04 && (t.kind % 20) < 15) t.dp = OLD0 + (t.kind % 3);
      if (wildsMask(x, z) > 0.4 && (t.kind % 10) < 4) t.dp = DEAD0 + (t.kind % 2);
      t.H = detailed[t.dp].userData.height * t.s;
      physics.addCircle(x, z, detailed[t.dp].userData.trunkR * t.s + 0.04);
      list.push(t);
    }
    const byProto = new Map();
    for (const t of list) { const lp = t.kind % (LITE ? 3 : low.length); if (!byProto.has(lp)) byProto.set(lp, []); byProto.get(lp).push(t); }
    const meshes = [];
    for (const [lp, items] of byProto) {
      const im = new THREE.InstancedMesh(low[lp], mats, items.length);
      items.forEach((t, i) => { im.setMatrixAt(i, treeMatrix(t, m4)); t.far = im; t.fi = i; t.m = m4.clone(); });
      im.instanceMatrix.needsUpdate = true; im.computeBoundingSphere();
      group.add(im);
      const fm = { im, c: im.boundingSphere.center.clone(), r: im.boundingSphere.radius };
      farMeshes.push(fm); meshes.push(fm);
    }
    for (const t of list) { const k = Math.floor(t.x / IDX) + ',' + Math.floor(t.z / IDX); if (!idx.has(k)) idx.set(k, []); idx.get(k).push(t); }
    sectors.set(key, { list, meshes });
    return list.length;
  };
  const visibility = (px, pz) => {
    for (const f of farMeshes) f.im.visible = Math.hypot(f.c.x - px, f.c.z - pz) - f.r < VIEW;
  };
  let frameN = 0;
  const updateWorld = (px, pz) => {
    frameN++;
    // grow the nearest missing sector in sight (the one you stand in at once)
    const si0 = Math.floor(px / SECT), sj0 = Math.floor(pz / SECT);
    let grew = false;
    if (!sectors.has(si0 + ',' + sj0)) { growSector(si0, sj0); grew = true; }
    else if (frameN % 3 === 0) {
      const R = Math.ceil(VIEW / SECT) + 1;
      let best = null, bd = 1e9;
      for (let i = si0 - R; i <= si0 + R; i++) for (let j = sj0 - R; j <= sj0 + R; j++) {
        if (sectors.has(i + ',' + j)) continue;
        const ccx = (i + 0.5) * SECT, ccz = (j + 0.5) * SECT;
        if (ccx < WORLD.x0 - SECT || ccx > WORLD.x1 + SECT || ccz < WORLD.z0 - SECT || ccz > WORLD.z1 + SECT) { sectors.set(i + ',' + j, { list: [], meshes: [] }); continue; }
        const d = Math.hypot(ccx - px, ccz - pz);
        if (d < VIEW + SECT && d < bd) { bd = d; best = [i, j]; }
      }
      if (best) { growSector(best[0], best[1]); grew = true; }
    }
    if (grew || frameN % 12 === 0) visibility(px, pz);
    if (grew) updateRing(px, pz, true);
    else updateRing(px, pz, false);
  };
  // the ground under the canopy: the exact shade map at home, the forest's density further out
  const shadeWorld = (x, z) => forestDensity(x, z) * 0.5 + (vnoise(x * 0.05, z * 0.05) - 0.5) * 0.08;

  // ------------------------------------------------ hero tree (foreground right)
  const hero = makeHeroTree(mats, textures);
  const hx = 7.6, hz = 9.2;
  hero.position.set(hx, terrainHeight(hx, hz) - 0.3, hz);
  hero.rotation.y = 0.4;
  group.add(hero);
  physics.addCircle(hx, hz, 1.05);
  trees.push({ x: hx, z: hz, r: 0, s: 2, H: 34 });

  // second big trunk on the left foreground for framing
  const hero2 = makePineMesh(mats, 9001, { ...randomPineParams(mulberry32(9), 'ragged', false), H: 27, R: 4.4, y0: 7, dead: 10, trunkR: 0.62 });
  const h2x = -13.5, h2z = 10.5;
  hero2.position.set(h2x, terrainHeight(h2x, h2z) - 0.3, h2z);
  group.add(hero2);
  physics.addCircle(h2x, h2z, 0.8);
  trees.push({ x: h2x, z: h2z, r: 0, s: 1.6, H: 27 });

  // ------------------------------------------------ distant silhouettes
  // (the old ring of distant silhouettes around the border country is gone: the forest itself
  // now goes on, sector by sector, wherever the land carries it)

  // ------------------------------------------------ canopy shade map for the ground
  const N = 200, CS = 2, off = 200;
  const shadeGrid = new Float32Array(N * N);
  for (const t of trees) {
    const rad = Math.max(2, (t.H || 12) * 0.2);
    const i0 = Math.floor((t.x - rad + off) / CS), i1 = Math.floor((t.x + rad + off) / CS);
    const j0 = Math.floor((t.z - rad + off) / CS), j1 = Math.floor((t.z + rad + off) / CS);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      if (i < 0 || j < 0 || i >= N || j >= N) continue;
      const d = Math.hypot(i * CS - off - t.x, j * CS - off - t.z);
      shadeGrid[j * N + i] += Math.max(0, 1 - d / rad) * 0.55;
    }
  }
  const treeShade = (x, z) => {
    const fx = (x + off) / CS, fz = (z + off) / CS;
    const i = Math.floor(fx), j = Math.floor(fz);
    if (i < 0 || j < 0 || i >= N - 1 || j >= N - 1) return 0.55;
    const tx = fx - i, tz = fz - j;
    const v = (shadeGrid[j * N + i] * (1 - tx) + shadeGrid[j * N + i + 1] * tx) * (1 - tz) + (shadeGrid[(j + 1) * N + i] * (1 - tx) + shadeGrid[(j + 1) * N + i + 1] * tx) * tz;
    return clamp(v, 0, 1);
  };

  const treeShadeAll = (x, z) => {
    const r = Math.hypot(x - cx, z - cz);
    if (r < HOME_R - 20) return treeShade(x, z);
    const w = smoothstep(HOME_R - 20, HOME_R + 20, r);
    return lerp(r < 200 * 1.41 ? treeShade(x, z) : 0.55, clamp(shadeWorld(x, z), 0, 1), w);
  };
  return { group, trees, treeShade: treeShadeAll, materials: { barkMat, folMat }, update: (pos) => updateWorld(pos.x, pos.z), ring: () => inRing.size, sectors, growSector };
}

function makePineMesh(mats, seed, P) {
  const g = makePineGeometry(seed, P);
  const m = new THREE.Mesh(g, mats);
  m.castShadow = m.receiveShadow = true;
  return m;
}

function makeHeroTree(mats, textures) {
  const rng = mulberry32(2024);
  const H = 34;
  const bark = new GeoBuilder();
  buildTrunk(bark, rng, H, 0.95, 0.2, 9, 10, 0, 12);
  // big gnarled dead branches like in the reference: long, angular, forked
  const branchMat = mats[0];
  const core = new GeoBuilder();
  const cl = new ClumpBuilder();
  buildFoliage2(core, cl, rng, { H, R: 5.4, tiers: 22, y0: 13.5, shapeExp: 0.75, droop: 0.5, gaps: 0.2, snow: 0.7 });
  const g = assemble([bark.geometry(), core.geometry(), cl.geometry()]);
  const tree = new THREE.Group();
  const mesh = new THREE.Mesh(g, mats);
  mesh.castShadow = mesh.receiveShadow = true;
  tree.add(mesh);

  const snowMat = new THREE.MeshLambertMaterial({ color: '#d7e1ec', map: textures.snow });
  const addBranch = (parent, len, rad, depth, side) => {
    const geo = new THREE.CylinderGeometry(rad * 0.35, rad, len, 5, 1);
    geo.translate(0, len / 2, 0);
    const b = new THREE.Mesh(geo, branchMat);
    b.castShadow = true;
    parent.add(b);
    // snow lying along the upper side of the branch
    const sg = new THREE.BoxGeometry(rad * 1.3, len * 0.8, rad * 1.1);
    sg.translate(side * rad * 0.75, len * 0.42, 0);
    b.add(new THREE.Mesh(sg, snowMat));
    if (depth < 2) {
      const n = 1 + Math.floor(rng() * 2);
      for (let i = 0; i < n; i++) {
        const piv = new THREE.Group();
        piv.position.y = len * (0.35 + rng() * 0.5);
        const dir = rng() < 0.5 ? -1 : 1;
        piv.rotation.z = dir * (0.45 + rng() * 0.45);
        b.add(piv);
        addBranch(piv, len * (0.35 + rng() * 0.25), rad * 0.55, depth + 1, dir > 0 ? side : side);
      }
    }
  };
  for (let i = 0; i < 9; i++) {
    const y = 3.2 + i * 1.15 + rng() * 0.5;
    const yaw = new THREE.Group();
    yaw.position.y = y;
    yaw.rotation.y = rng() * Math.PI * 2;
    tree.add(yaw);
    const piv = new THREE.Group();
    piv.rotation.z = -(1.05 + (rng() - 0.3) * 0.6);
    piv.position.x = 0.7 - i * 0.03;
    yaw.add(piv);
    addBranch(piv, 2.2 + rng() * 2.8, 0.14 - i * 0.006, 0, -1);
  }
  // exposed roots
  const rootGeo = new THREE.ConeGeometry(0.35, 2.2, 5);
  for (let i = 0; i < 5; i++) {
    const r = new THREE.Mesh(rootGeo, branchMat);
    const a = (i / 5) * Math.PI * 2 + rng() * 0.6;
    r.position.set(Math.sin(a) * 0.9, 0.15, Math.cos(a) * 0.9);
    r.rotation.set(Math.cos(a) * 1.3, 0, -Math.sin(a) * 1.3);
    tree.add(r);
  }
  return tree;
}

function buildFarForest(quality) {
  const geo = new THREE.ConeGeometry(1, 1, 6, 3, true).toNonIndexed();
  geo.translate(0, 0.5, 0);
  const pos = geo.attributes.position;
  const col = new Float32Array(pos.count * 3);
  const dark = new THREE.Color('#1c2a36'), snow = new THREE.Color('#9fb1c4');
  for (let i = 0; i < pos.count; i += 3) {
    const y = (pos.getY(i) + pos.getY(i + 1) + pos.getY(i + 2)) / 3;
    const c = (i / 3) % 2 === 0 && y > 0.2 ? snow : dark;
    for (let k = 0; k < 3; k++) { col[(i + k) * 3] = c.r; col[(i + k) * 3 + 1] = c.g; col[(i + k) * 3 + 2] = c.b; }
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.computeVertexNormals();
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const rng = mulberry32(555);
  const items = [];
  const cx = LAYOUT.center.x, cz = LAYOUT.center.z;
  for (let gx = -600; gx < 600; gx += quality.farCell) {
    for (let gz = -600; gz < 600; gz += quality.farCell) {
      const x = cx + gx + rng() * quality.farCell, z = cz + gz + rng() * quality.farCell;
      const r = Math.hypot(x - cx, z - cz);
      if (r < 255 || r > 600) continue;
      if (clearingMask(x, z) > 0.5) continue;
      if (rng() > 0.55 + fbm(x * 0.01, z * 0.01, 2) * 0.5) continue;
      items.push([x, z, 14 + rng() * 14]);
    }
  }
  const im = new THREE.InstancedMesh(geo, mat, items.length);
  const m4 = new THREE.Matrix4();
  items.forEach(([x, z, h], i) => {
    m4.makeScale(h * 0.24, h, h * 0.24);
    m4.setPosition(x, terrainHeight(x, z) - 1, z);
    im.setMatrixAt(i, m4);
  });
  im.computeBoundingSphere();
  return im;
}
