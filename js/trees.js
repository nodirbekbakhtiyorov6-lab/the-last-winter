// Procedural snow-laden pines: a family of distinct prototypes, chunked
// instancing (so frustum + shadow culling work), LODs, a hero tree for the
// foreground and an endless ring of distant silhouettes.
import * as THREE from 'three';
import { mergeGeometries } from '../lib/BufferGeometryUtils.js';
import { mulberry32, lerp, smoothstep, fbm, vnoise, clamp, distToPolyline } from './util.js?v=1796937818';
import { terrainHeight, clearingMask, meadowMask, keepClear, LAYOUT, PATH, WORLD, HOME_R, forestDensity, wildsMask, mountainMask } from './terrain.js?v=1796937818';
import { addWind, addLodFade, createClumpMaterial } from './shaders.js?v=1796937818';
import { sectorTrees, SECT, TREE_STRIDE } from './gen.js?v=1796937818';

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
export function buildForest(textures, quality, physics, genPool = null) {
  LITE = !!quality.lite;
  const group = new THREE.Group();

  const barkMat = addLodFade(addWind(new THREE.MeshLambertMaterial({ map: textures.bark, vertexColors: true }), { amp: 0, nearFade: true }));
  const folMat = addLodFade(addWind(new THREE.MeshLambertMaterial({ vertexColors: true }), { amp: 0.0016, nearFade: true }));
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
      const pd = distToPolyline(x, z, PATH, 4).d;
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

  // ------------------------------------------------ instancing: rings drawn from shared pools
  // Every tree, at home or out in the world, lives in one spatial index. As you move and turn,
  // the trees around you are sorted into rings and written into a handful of instanced meshes:
  //   near  (< detailRadius): the detailed prototypes, all round you (they cast the shadows)
  //   mid   (< MID):          the light prototypes, in front of the camera
  //   far   (< drawR):        a stack of cones a few dozen triangles big, thinning out with distance
  // Neighbouring rings overlap by a band in which the two levels cross-dissolve through
  // complementary dither screens (aFade, see shaders.js), and by drawR everything has gone into the
  // haze: no tree ever pops in or swaps shape in front of you.
  const nearR = quality.detailRadius;
  const MID = quality.lite ? 82 : 104;
  const FAR_R = quality.drawR || 560;
  const BN = 9, BM = 14, BT = 32; // dissolve bands: near/mid, mid/far, thinning and the far edge
  const NLOW = LITE ? 3 : low.length;
  // per-prototype size of the far cone stack: crown radius and height of the light prototype
  const lowDim = low.map((g) => {
    const p = g.attributes.position; let R = 0, H = 0;
    for (let i = 0; i < p.count; i++) { H = Math.max(H, p.getY(i)); R = Math.max(R, Math.hypot(p.getX(i), p.getZ(i))); }
    return [R * 0.9, H];
  });
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  const prepTree = (t, y) => {
    t.lp = t.kind % NLOW;
    // far trees thin out with distance: each keeps its own vanishing radius (most well inside drawR)
    const rank = (t.kind % 997) / 997;
    t.rout = rank < 0.25 ? FAR_R : FAR_R * (0.5 + (1 - (rank - 0.25) / 0.75) * 0.3);
    q.setFromAxisAngle(up, t.rot);
    sc.set(t.s, t.s * (0.92 + (t.kind % 17) / 17 * 0.2), t.s);
    p.set(t.x, (y === undefined ? terrainHeight(t.x, t.z) : y) - 0.25, t.z);
    t.e = new Float32Array(16); m4.compose(p, q, sc).toArray(t.e);
  };
  for (const t of trees) {
    let dp = t.kind % OLD0;
    if (t.s < 0.85 && t.edge > 0.3) dp = 2; // young
    // deep forest: old trees with bare lower trunks (walkable, readable)
    if (t.edge < 0.04 && (t.kind % 20) < 15) dp = OLD0 + (t.kind % 3);
    t.dp = dp;
    t.H = detailed[dp].userData.height * t.s;
    prepTree(t);
    // collision: the trunk as drawn (base radius of the prototype, scaled), not a padded guess
    if (t.r < LAYOUT.playRadius + 12) physics.addCircle(t.x, t.z, detailed[dp].userData.trunkR * t.s + 0.04);
  }
  // spatial index
  const IDX = 24, idx = new Map();
  const file = (t) => { const k = Math.floor(t.x / IDX) + ',' + Math.floor(t.z / IDX); let c = idx.get(k); if (!c) { c = { x: (Math.floor(t.x / IDX) + 0.5) * IDX, z: (Math.floor(t.z / IDX) + 0.5) * IDX, list: [] }; idx.set(k, c); } c.list.push(t); };
  for (const t of trees) file(t);
  // the far ring is assembled from 64 m blocks: each block keeps its far trees ready-made
  // (matrices and fades, farthest-reaching first), so re-sorting the ring is a few block copies,
  // and the GPU dissolves every tree at its own distance from the live player position
  const FB = 64, blocks = new Map();
  const fileBlock = (t) => {
    const k = Math.floor(t.x / FB) + ',' + Math.floor(t.z / FB);
    let b = blocks.get(k);
    if (!b) { b = { x: (Math.floor(t.x / FB) + 0.5) * FB, z: (Math.floor(t.z / FB) + 0.5) * FB, list: [], m: null, f: null, r: null }; blocks.set(k, b); }
    b.list.push(t); b.m = null;
  };
  const bakeBlock = (b) => {
    b.list.sort((u, v) => v.rout - u.rout);
    const n = b.list.length, m = new Float32Array(n * 16), f = new Float32Array(n * 4), r = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const t = b.list[i], e = t.e, D = lowDim[t.lp], kR = D[0], kH = D[1], o = i * 16;
      m[o] = e[0] * kR; m[o + 1] = e[1] * kR; m[o + 2] = e[2] * kR;
      m[o + 4] = e[4] * kH; m[o + 5] = e[5] * kH; m[o + 6] = e[6] * kH;
      m[o + 8] = e[8] * kR; m[o + 9] = e[9] * kR; m[o + 10] = e[10] * kR;
      m[o + 12] = e[12]; m[o + 13] = e[13] - 0.3; m[o + 14] = e[14]; m[o + 15] = 1;
      f[i * 4] = MID; f[i * 4 + 1] = t.rout; f[i * 4 + 2] = BM; f[i * 4 + 3] = BT;
      r[i] = t.rout;
    }
    b.m = m; b.f = f; b.r = r;
  };
  for (const t of trees) fileBlock(t);

  const pool = (geo, mat, cap, shadow) => {
    const g = geo.clone();
    const fa = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4);
    fa.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aFade', fa);
    const im = new THREE.InstancedMesh(g, mat, cap);
    im.count = 0; im.frustumCulled = false;
    im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    im.castShadow = shadow; im.receiveShadow = shadow;
    group.add(im); return im;
  };
  const dens = 1 / (quality.treeCell * quality.treeCell);
  const capNear = Math.ceil(Math.PI * (nearR + 8) ** 2 * dens * 1.2) + 40;
  const capMid = Math.ceil(Math.PI * MID * MID * dens * 0.75) + 60;
  const capFar = Math.ceil(Math.PI * (FAR_R + 64) ** 2 * dens * 0.5) + 800;
  const nearMeshes = detailed.map((g) => pool(g, mats, capNear, quality.shadows));
  const midMeshes = low.slice(0, NLOW).map((g) => pool(g, mats, capMid, false));
  const farMat = addLodFade(new THREE.MeshLambertMaterial({ vertexColors: true }));
  const farMesh = pool(makeFarTree(), farMat, capFar, false);
  const all = [...nearMeshes, ...midMeshes, farMesh];

  const put = (im, e, f0, f1, f2, f3, kR, kH) => {
    if (im.count >= im.instanceMatrix.count) return;
    const i = im.count++, a = im.instanceMatrix.array, o = i * 16;
    const fa = im.geometry.attributes.aFade.array, fo = i * 4;
    fa[fo] = f0; fa[fo + 1] = f1; fa[fo + 2] = f2; fa[fo + 3] = f3;
    if (kR === undefined) { for (let k = 0; k < 16; k++) a[o + k] = e[k]; return; }
    a[o] = e[0] * kR; a[o + 1] = e[1] * kR; a[o + 2] = e[2] * kR; a[o + 3] = 0;
    a[o + 4] = e[4] * kH; a[o + 5] = e[5] * kH; a[o + 6] = e[6] * kH; a[o + 7] = 0;
    a[o + 8] = e[8] * kR; a[o + 9] = e[9] * kR; a[o + 10] = e[10] * kR; a[o + 11] = 0;
    a[o + 12] = e[12]; a[o + 13] = e[13] - 0.3; a[o + 14] = e[14]; a[o + 15] = 1;
  };
  const upload = (im) => {
    for (const at of [im.instanceMatrix, im.geometry.attributes.aFade]) { at.clearUpdateRanges(); at.addUpdateRange(0, im.count * at.itemSize); at.needsUpdate = true; }
    im.visible = im.count > 0;
  };
  const fwd = new THREE.Vector3();
  const camDir = (cam) => {
    if (!cam) return null;
    cam.getWorldDirection(fwd); const l = Math.hypot(fwd.x, fwd.z);
    if (l < 0.05) return null;
    return { fx: fwd.x / l, fz: fwd.z / l, half: Math.atan(Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)) * cam.aspect) };
  };
  // the trees in reach of (px, pz) and in front of the camera (with a margin), cell by cell
  const each = (px, pz, R, dir, margin, fn) => {
    let fx = 0, fz = -1, cosA = -2;
    if (dir) { fx = dir.fx; fz = dir.fz; const h = dir.half + margin; cosA = h >= Math.PI ? -2 : Math.cos(h); }
    const cr = IDX * 0.75, inner = nearR + 12;
    const i0 = Math.floor((px - R) / IDX), i1 = Math.floor((px + R) / IDX), j0 = Math.floor((pz - R) / IDX), j1 = Math.floor((pz + R) / IDX);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const c = idx.get(i + ',' + j); if (!c) continue;
      const cx = c.x - px, cz = c.z - pz, cd = Math.hypot(cx, cz);
      if (cd - cr > R) continue;
      if (cd > inner + cr && cosA > -1 && (cx * fx + cz * fz) < cosA * cd - cr) continue;
      for (const t of c.list) {
        const dx = t.x - px, dz = t.z - pz, d = Math.sqrt(dx * dx + dz * dz);
        if (d > R) continue;
        if (d > inner && cosA > -1 && (dx * fx + dz * fz) < cosA * d - 8) continue;
        fn(t, d);
      }
    }
  };
  const SLACK = 4; // the rings are re-sorted every few metres: each overlaps a little further
  const RN = { x: 1e9, z: 1e9, yaw: 0, force: true }, RF = { x: 1e9, z: 1e9, yaw: 0, force: true };
  const refillNear = (px, pz, cam) => {
    for (const im of nearMeshes) im.count = 0;
    for (const im of midMeshes) im.count = 0;
    each(px, pz, MID + SLACK, camDir(cam), 0.45, (t, d) => {
      if (d < nearR + SLACK) put(nearMeshes[t.dp], t.e, -1, nearR, 0, BN);
      if (d > nearR - BN - SLACK) put(midMeshes[t.lp], t.e, nearR, MID, BN, BM);
    });
    for (const im of nearMeshes) upload(im);
    for (const im of midMeshes) upload(im);
    const dir = camDir(cam);
    RN.x = px; RN.z = pz; RN.yaw = dir ? Math.atan2(dir.fx, dir.fz) : 0; RN.force = false;
  };
  const refillFar = (px, pz, cam) => {
    const dir = camDir(cam);
    let fx = 0, fz = -1, cosA = -2;
    if (dir) { fx = dir.fx; fz = dir.fz; const h = dir.half + 0.75; cosA = h >= Math.PI ? -2 : Math.cos(h); }
    const R = FAR_R + FB, br = FB * 0.71, cap = farMesh.instanceMatrix.count;
    const A = farMesh.instanceMatrix.array, F = farMesh.geometry.attributes.aFade.array;
    let n = 0;
    const i0 = Math.floor((px - R) / FB), i1 = Math.floor((px + R) / FB), j0 = Math.floor((pz - R) / FB), j1 = Math.floor((pz + R) / FB);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const b = blocks.get(i + ',' + j); if (!b) continue;
      const cx = b.x - px, cz = b.z - pz, cd = Math.hypot(cx, cz);
      if (cd - br > R || cd + br < MID - BM - 30) continue;
      if (cd > br + 20 && cosA > -1 && (cx * fx + cz * fz) < cosA * cd - br) continue;
      if (!b.m) bakeBlock(b);
      // only the trees that still reach this far (the rest have thinned out in the haze)
      const dmin = Math.max(0, cd - br - FB * 0.5);
      let k = 0; const rr = b.r, nb = rr.length;
      while (k < nb && rr[k] > dmin) k++;
      if (n + k > cap) k = cap - n;
      if (k <= 0) continue;
      A.set(b.m.subarray(0, k * 16), n * 16); F.set(b.f.subarray(0, k * 4), n * 4); n += k;
    }
    farMesh.count = n;
    upload(farMesh);
    RF.x = px; RF.z = pz; RF.yaw = dir ? Math.atan2(dir.fx, dir.fz) : 0; RF.force = false;
  };
  const refill = (px, pz, cam) => { refillNear(px, pz, cam); refillFar(px, pz, cam); };

  // ------------------------------------------------ the wider world: sectors of forest
  // Every 128 m sector is seeded from its coordinates (js/gen.js), so the same trees always grow in
  // the same places. Sectors are grown well beyond the draw distance, nearest first, by the
  // world-generation workers (or a little per frame on the main thread when there are none).
  const sectors = new Map();
  const cellO = quality.treeCell * 1.12;
  const GEN_R = FAR_R + SECT * 1.5;
  const inbox = [];
  const ingest = (si, sj, a) => {
    const key = si + ',' + sj, S = sectors.get(key);
    if (S && S.done) return;
    const list = [];
    for (let o = 0; o < a.length; o += TREE_STRIDE) {
      const t = { x: a[o], z: a[o + 1], s: a[o + 3], rot: a[o + 4], kind: a[o + 5], edge: a[o + 6] };
      t.r = Math.hypot(t.x - cx, t.z - cz);
      t.dp = t.kind % OLD0;
      if (t.s < 0.85 && t.edge > 0.3) t.dp = 2;
      if (t.edge < 0.04 && (t.kind % 20) < 15) t.dp = OLD0 + (t.kind % 3);
      if (a[o + 7] > 0.5 && (t.kind % 10) < 4) t.dp = DEAD0 + (t.kind % 2);
      t.H = detailed[t.dp].userData.height * t.s;
      prepTree(t, a[o + 2]);
      physics.addCircle(t.x, t.z, detailed[t.dp].userData.trunkR * t.s + 0.04);
      file(t); fileBlock(t);
      list.push(t);
    }
    sectors.set(key, { done: true, list });
    // a far sector only changes the far ring; the near rings are re-sorted only for close ones
    RF.force = true;
    if (Math.hypot((si + 0.5) * SECT - lastPX, (sj + 0.5) * SECT - lastPZ) < MID + SECT) RN.force = true;
  };
  let lastPX = cx, lastPZ = cz;
  const growSector = (si, sj) => { ingest(si, sj, sectorTrees(si, sj, cellO)); return sectors.get(si + ',' + sj).list.length; };
  const outside = (i, j) => { const ccx = (i + 0.5) * SECT, ccz = (j + 0.5) * SECT; return ccx < WORLD.x0 - SECT || ccx > WORLD.x1 + SECT || ccz < WORLD.z0 - SECT || ccz > WORLD.z1 + SECT; };
  const wantedSectors = (px, pz) => {
    const R = Math.ceil(GEN_R / SECT), si0 = Math.floor(px / SECT), sj0 = Math.floor(pz / SECT), out = [];
    for (let i = si0 - R; i <= si0 + R; i++) for (let j = sj0 - R; j <= sj0 + R; j++) {
      const k = i + ',' + j;
      if (sectors.has(k)) continue;
      if (outside(i, j)) { sectors.set(k, { done: true, list: [] }); continue; }
      const d = Math.hypot((i + 0.5) * SECT - px, (j + 0.5) * SECT - pz);
      if (d < GEN_R) out.push([d, i, j]);
    }
    return out.sort((a, b) => a[0] - b[0]);
  };
  let fallbackBudget = 0;
  // sectors within R of (px, pz) that are not grown yet (the loading screen waits for these)
  const pendingWithin = (px, pz, R) => {
    let n = 0;
    for (const [d, i, j] of wantedSectors(px, pz)) if (d < R + SECT * 0.71 && !outside(i, j)) n++;
    for (const [k, S] of sectors) if (!S.done) { const [i, j] = k.split(',').map(Number); if (Math.hypot((i + 0.5) * SECT - px, (j + 0.5) * SECT - pz) < R + SECT * 0.71) n++; }
    return n;
  };
  // after a jump across the world: everything you can see up close is grown at once
  const primeAt = (px, pz, R = MID) => {
    lastPX = px; lastPZ = pz;
    for (const [d, i, j] of wantedSectors(px, pz)) if (d < R + SECT * 0.71) growSector(i, j);
    RN.force = RF.force = true;
  };
  const updateWorld = (px, pz, cam) => {
    const t0 = performance.now();
    lastPX = px; lastPZ = pz;
    // the sector you stand in is grown at once, whatever else is happening
    const si0 = Math.floor(px / SECT), sj0 = Math.floor(pz / SECT), k0 = si0 + ',' + sj0;
    const S0 = sectors.get(k0);
    if ((!S0 || !S0.done) && !outside(si0, sj0)) growSector(si0, sj0);
    // finished sectors from the workers: a couple per frame
    while (inbox.length && performance.now() - t0 < 2.5) { const m = inbox.shift(); ingest(m.si, m.sj, m.a); }
    // ask for more, nearest first
    const gen = genPool && !genPool.dead ? genPool : null;
    if (gen ? gen.free : true) {
      for (const [, i, j] of wantedSectors(px, pz)) {
        const k = i + ',' + j;
        if (gen) {
          if (!gen.free) break;
          sectors.set(k, { done: false });
          gen.run({ type: 'sector', si: i, sj: j, cellO }, (m) => inbox.push(m), () => sectors.delete(k));
        } else {
          // no workers: one sector at a time when the frame has room
          fallbackBudget += 1;
          if (fallbackBudget >= 3) { fallbackBudget = 0; growSector(i, j); }
          break;
        }
      }
    }
    // re-sort the rings when you have moved or turned enough
    const dir = camDir(cam), yaw = dir ? Math.atan2(dir.fx, dir.fz) : 0;
    const turned = (R) => { let d = Math.abs(yaw - R.yaw); if (d > Math.PI) d = 2 * Math.PI - d; return d; };
    if (RN.force || Math.hypot(px - RN.x, pz - RN.z) > SLACK - 1 || turned(RN) > 0.2) refillNear(px, pz, cam);
    if (RF.force || Math.hypot(px - RF.x, pz - RF.z) > 24 || turned(RF) > 0.35) refillFar(px, pz, cam);
  };
  refill(LAYOUT.center.x, LAYOUT.center.z, null);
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
  return { group, trees, treeShade: treeShadeAll, materials: { barkMat, folMat }, update: (pos, cam) => updateWorld(pos.x, pos.z, cam), ring: () => nearMeshes.reduce((a, m) => a + m.count, 0), stats: () => all.map((m) => m.count), refill: () => { RF.force = RN.force = true; }, sectors, growSector, pendingWithin, prime: primeAt, farR: FAR_R };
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
  // the branches, their snow and the roots never move: bake them into one mesh per material
  // (a hundred-odd little draws become two)
  tree.updateMatrixWorld(true);
  const byMat = new Map();
  tree.traverse((o) => {
    if (!o.isMesh || o === mesh) return;
    const g = (o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone()).applyMatrix4(o.matrixWorld);
    for (const n of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(n)) g.deleteAttribute(n);
    if (!byMat.has(o.material)) byMat.set(o.material, []);
    byMat.get(o.material).push(g);
  });
  for (const c of tree.children.slice()) if (c !== mesh) tree.remove(c);
  for (const [mat, geos] of byMat) {
    const m = new THREE.Mesh(mergeGeometries(geos), mat);
    m.castShadow = true; m.receiveShadow = true;
    tree.add(m);
  }
  return tree;
}

// A far tree: a trunk and three stacked six-sided cones, about thirty triangles, unit height and
// crown radius (each instance is scaled to the light prototype it stands in for). Snow-pale at
// the tip of each tier, needle-dark at its skirt, like the real crowns seen through the haze.
function makeFarTree() {
  const pos = [], col = [];
  const snow = new THREE.Color('#8496a8'), mid = new THREE.Color('#2b3c4c'), dark = new THREE.Color('#121c25'), bark = new THREE.Color('#2a2c30');
  const push = (p, c) => { pos.push(p[0], p[1], p[2]); col.push(c.r, c.g, c.b); };
  const S = 5;
  const tiers = [[0.16, 0.5, 1.0], [0.42, 0.42, 0.74], [0.64, 0.36, 0.46]];
  for (const [y0, h, r] of tiers) {
    const rot = y0 * 7;
    for (let k = 0; k < S; k++) {
      const a0 = rot + (k / S) * Math.PI * 2, a1 = rot + ((k + 1) / S) * Math.PI * 2;
      const c = k % 2 ? mid : k === S - 1 ? (y0 > 0.3 ? mid : dark) : dark;
      push([0, y0 + h, 0], snow); push([Math.sin(a0) * r, y0 - r * 0.12, Math.cos(a0) * r], c); push([Math.sin(a1) * r, y0 - r * 0.12, Math.cos(a1) * r], c);
    }
  }
  // spire
  for (let k = 0; k < 3; k++) {
    const a0 = (k / 3) * Math.PI * 2, a1 = ((k + 1) / 3) * Math.PI * 2;
    push([0, 1.04, 0], snow); push([Math.sin(a0) * 0.16, 0.86, Math.cos(a0) * 0.16], mid); push([Math.sin(a1) * 0.16, 0.86, Math.cos(a1) * 0.16], mid);
  }
  // trunk under the skirt
  for (let k = 0; k < 3; k++) {
    const a0 = (k / 3) * Math.PI * 2, a1 = ((k + 1) / 3) * Math.PI * 2, r = 0.05;
    const b0 = [Math.sin(a0) * r, 0, Math.cos(a0) * r], b1 = [Math.sin(a1) * r, 0, Math.cos(a1) * r];
    const t0 = [b0[0], 0.2, b0[2]], t1 = [b1[0], 0.2, b1[2]];
    push(b0, bark); push(b1, bark); push(t0, bark); push(b1, bark); push(t1, bark); push(t0, bark);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}
