// Terrain: analytic height field (used both for the mesh and for physics),
// the clearing, the trampled footpath and the layout of the vertical slice.
import * as THREE from 'three';
import { fbm, vnoise, smoothstep, lerp, distToPolyline, clamp } from './util.js?v=1796680458';
import { addSnowSparkle } from './shaders.js?v=1796680458';

export const LAYOUT = {
  start: { x: -1.5, z: 15 },
  cabin: { x: 5, z: -30, rot: 0 },
  house2: { x: 16.5, z: -36.5, rot: -0.42 },
  shed: { x: -5.5, z: -35, rot: 0.32 },
  center: { x: 3, z: -8 },
  playRadius: 250,
  lake: { x: 168, z: 14, rx: 122, rz: 84, rot: 0.22, y: -0.55 },
  // the reindeer's tethering post, beside the cabin
  deer: { x: 12.2, z: -24.2 },
  // Rowan's hunting camp, in a sheltered hollow north of the cabin
  camp: { x: 60, z: -158 },
  // Hollow: the next village up the old north road, in a shallow valley
  hollow: { x: -6, z: -212, y: 2.4 },
};
// the old road north from the cabin to Hollow
export const NORTH_ROAD = [[3.7, -26.2], [2.5, -42], [1, -60], [-3, -90], [-5.5, -118], [-6, -140], [-5, -162], [-5.5, -182], [-6, -197]];
// R.'s ski trail from the cabin to his camp (chapter III): kept free of trunks
export const TRAIL = [[6.5, -24.6], [11, -21.5], [17, -21.2], [24, -25], [31, -32], [38, -43], [44, -57], [48, -72], [51, -90], [53, -108], [55, -122], [58, -136], [59.5, -148], [60.5, -153]];
// places no tree, rock or fallen log may stand
export function keepClear(x, z, pad = 0) {
  if (Math.hypot(x - LAYOUT.camp.x, z - LAYOUT.camp.z) < 11 + pad) return true;
  if (Math.hypot(x - LAYOUT.hollow.x, z - LAYOUT.hollow.z) < 27 + pad) return true;
  if (distToPolyline(x, z, NORTH_ROAD).d < 4.2 + pad) return true;
  return distToPolyline(x, z, TRAIL).d < 1.6 + pad;
}

// frozen lake to the east, seen through a gap in the forest
const LK = LAYOUT.lake;
// The shore and the edge of the shelf ice are defined in polar coordinates
// of the lake ellipse; e = 1 on the shore, e < iceEdge(θ) is open water.
export const shoreR = (a) => 1 + 0.05 * Math.sin(5 * a + 0.7) + 0.03 * Math.sin(11 * a + 2.1);
// Most of the lake is frozen solid. Open water is one long lead of black,
// mirror-still water running from the middle of the lake toward the west shore
// (the side you arrive from), plus a smaller arm to the north-east.
const lobe = (a, a0, k) => Math.pow(Math.max(0, Math.cos(a - a0)), k);
export const iceEdge = (a) => 0.07 + 0.7 * lobe(a, Math.PI - 0.12, 1.6) + 0.32 * lobe(a, 1.05, 5)
  + 0.025 * Math.sin(5 * a + 1.3) + 0.015 * Math.sin(11 * a + 0.4) + 0.008 * Math.sin(23 * a + 2.0);
export function lakePolar(x, z) {
  const dx = x - LK.x, dz = z - LK.z;
  const c = Math.cos(LK.rot), s = Math.sin(LK.rot);
  const u = (dx * c - dz * s) / LK.rx, v = (dx * s + dz * c) / LK.rz;
  const a = Math.atan2(v, u);
  return [Math.hypot(u, v) / shoreR(a), a];
}
// world position of a point given in lake polar coordinates
export function lakePoint(e, a) {
  const r = e * shoreR(a);
  const u = Math.cos(a) * r * LK.rx, v = Math.sin(a) * r * LK.rz;
  const c = Math.cos(LK.rot), s = Math.sin(LK.rot);
  return [LK.x + u * c + v * s, LK.z - u * s + v * c];
}
export const lakeDist = (x, z) => lakePolar(x, z)[0];
export function openWaterAt(x, z, margin = 0) {
  const [e, a] = lakePolar(x, z);
  return e < iceEdge(a) - margin / Math.min(LK.rx, LK.rz);
}
// 1 on the shelf ice (no sinking, no prints), 0 on snow
export const iceAt = (x, z) => { const [e, a] = lakePolar(x, z); return e < 1.0 && e > iceEdge(a) - 0.003 ? 1 : 0; };
// the opening from the settlement clearing down to the lake shore
const VISTA = [[9, -6], [20, -1], [34, 3], [50, 6]];
// open plains: wide treeless meadows out in the wider world
export function meadowMask(x, z) {
  const d = Math.hypot(x - LAYOUT.center.x, z - LAYOUT.center.z);
  const n = fbm(x * 0.0065 + 51, z * 0.0065 - 23, 3);
  return smoothstep(0.56, 0.66, n) * smoothstep(55, 90, d);
}
// hills grow away from the settlement
export function hillMask(x, z) {
  const d = Math.min(Math.hypot(x - LAYOUT.center.x, z - LAYOUT.center.z), Math.hypot(x - 7, z + 33));
  return smoothstep(42, 115, d);
}

// The trodden path from the starting clearing to the cabin's porch steps.
export const PATH = [
  [-1.5, 22], [-1.2, 15], [0.2, 8], [1.6, 1], [2.4, -6], [2.6, -12], [3.2, -18], [3.6, -23.5], [3.7, -26.2],
];

const CAB = LAYOUT.cabin;

export function clearingMask(x, z) {
  const p = distToPolyline(x, z, PATH).d;
  const path = 1 - smoothstep(5.5, 13, p);
  const settle = 1 - smoothstep(15, 26, Math.hypot(x - 7, z + 33));
  const start = 1 - smoothstep(9, 17, Math.hypot(x - LAYOUT.start.x, z - (LAYOUT.start.z + 2)));
  const lake = 1 - smoothstep(1.06, 1.3, lakeDist(x, z));
  const vista = 1 - smoothstep(5, 11, distToPolyline(x, z, VISTA).d);
  // a few organic bays in the clearing edge
  const n = (fbm(x * 0.07 + 40, z * 0.07 - 3, 3) - 0.5) * 0.7;
  return clamp(Math.max(path, settle, start, lake, vista) + n * 0.5, 0, 1);
}

function rawHeight(x, z) {
  let h = (fbm(x * 0.011 + 3.1, z * 0.011 + 7.7, 4) - 0.5) * 10;
  // rolling hills and long ridges in the wider world
  const hm = hillMask(x, z);
  if (hm > 0) {
    const big = fbm(x * 0.0055 - 9, z * 0.0055 + 31, 4) - 0.45;
    const ridge = 1 - Math.abs(fbm(x * 0.009 + 77, z * 0.009 - 4, 3) * 2 - 1);
    h += (big * 34 + ridge * ridge * 9) * hm;
  }
  h += (fbm(x * 0.05 - 11, z * 0.05 + 2, 3) - 0.5) * 1.6;
  h += (vnoise(x * 0.35, z * 0.35) - 0.5) * 0.16;
  return h;
}

const BASE0 = rawHeight(LAYOUT.center.x, LAYOUT.center.z);

export function terrainHeight(x, z) {
  let h = rawHeight(x, z) - BASE0;
  const m = clearingMask(x, z);
  h = lerp(h, h * 0.22 + (vnoise(x * 0.2, z * 0.2) - 0.5) * 0.25, m);
  // flat settlement ground
  const s = 1 - smoothstep(10, 20, Math.hypot(x - 8, z + 33));
  h = lerp(h, (vnoise(x * 0.3, z * 0.3) - 0.5) * 0.12, s);
  // Hollow sits on a levelled shelf
  const hv = 1 - smoothstep(20, 32, Math.hypot(x - LAYOUT.hollow.x, z - LAYOUT.hollow.z));
  if (hv > 0) h = lerp(h, LAYOUT.hollow.y + (vnoise(x * 0.3, z * 0.3) - 0.5) * 0.12, hv);
  // the forest climbs gently in the distance -> layered silhouettes
  const r = Math.hypot(x - LAYOUT.center.x, z - LAYOUT.center.z);
  h += smoothstep(240, 480, r) * (r - 240) * 0.16;
  // the meadows are gentler
  const mm = meadowMask(x, z);
  if (mm > 0) h = lerp(h, h * 0.6 + (fbm(x * 0.03, z * 0.03, 2) - 0.5) * 1.2, mm * 0.5);
  // slight trench of the trodden path
  const pd = distToPolyline(x, z, PATH).d;
  h -= (1 - smoothstep(0.3, 1.4, pd)) * 0.09;
  // wind-sculpted drifts in the open snow
  h += (fbm(x * 0.09 + 17, z * 0.045 - 3, 3) - 0.5) * 0.55 * m * smoothstep(1.2, 4, pd);
  // the lake: flat ice inside, a gentle bank around it
  const [ld, la] = lakePolar(x, z);
  h = lerp(h, LK.y + 0.02, 1 - smoothstep(0.98, 1.18, ld));
  if (ld < 1) { const ei = iceEdge(la); h = lerp(LK.y - 0.9, h, smoothstep(ei - 0.014, ei - 0.001, ld)); }
  return h;
}

export function terrainNormal(x, z, out = new THREE.Vector3()) {
  const e = 0.35;
  const hx = terrainHeight(x + e, z) - terrainHeight(x - e, z);
  const hz = terrainHeight(x, z + e) - terrainHeight(x, z - e);
  return out.set(-hx, 2 * e, -hz).normalize();
}

// treeDensity(x,z) -> 0..1, provided later by trees module to darken the forest floor
export function buildTerrain(textures, treeShade, nseg = 400) {
  const group = new THREE.Group();
  const snowMat = addSnowSparkle(new THREE.MeshLambertMaterial({ map: textures.snow, vertexColors: true }));

  const makePatch = (size, seg, cx, cz, drop, uvScale, hole = 0) => {
    const g = new THREE.PlaneGeometry(size, size, seg, seg);
    g.rotateX(-Math.PI / 2);
    const pos = g.attributes.position;
    const uv = g.attributes.uv;
    const col = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i) + cx, z = pos.getZ(i) + cz;
      // the coarse far ring sinks out of sight wherever the fine patch covers it
      const inHole = hole > 0 && Math.abs(x - cx) < hole && Math.abs(z - cz) < hole;
      const y = terrainHeight(x, z) - (inHole ? 40 : drop);
      pos.setXYZ(i, x, y, z);
      uv.setXY(i, x * uvScale, z * uvScale);
      // colour variation: blue hollows, trampled path, shade under the canopy
      let c = 1.0;
      let b = 1.0;
      const pd = distToPolyline(x, z, PATH).d;
      const path = 1 - smoothstep(0.4, 1.6 + vnoise(x * 0.5, z * 0.5) * 0.8, pd);
      const trampled = path * (0.55 + vnoise(x * 3, z * 3) * 0.45);
      c -= trampled * 0.12;
      b -= trampled * 0.08;
      const hollow = (fbm(x * 0.09, z * 0.09, 3) - 0.5);
      c -= Math.max(0, -hollow) * 0.2;
      b -= Math.max(0, -hollow) * 0.06;
      const shade = treeShade ? treeShade(x, z) : 0;
      c -= shade * 0.3;
      b -= shade * 0.18;
      const patchy = vnoise(x * 0.8 + 9, z * 0.8) > 0.8 ? 0.06 : 0;
      c -= patchy;
      col[i * 3] = c * 0.94;
      col[i * 3 + 1] = c * 0.97;
      col[i * 3 + 2] = Math.min(1, b * 1.02);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, snowMat);
    m.receiveShadow = true;
    return m;
  };

  const c = LAYOUT.center;
  const NS = 576, NSEG = nseg; // ~1.4 m cells over the whole walkable world (coarser on tablets)
  const near = makePatch(NS, NSEG, c.x + 40, c.z, 0, 0.5);
  group.add(near);
  const far = makePatch(1900, nseg < 400 ? 150 : 220, c.x + 40, c.z, 0.45, 0.25, NS / 2 - 10);
  far.receiveShadow = false;
  group.add(far);
  return { group, material: snowMat, near: { mesh: near, N: NSEG + 1, x0: c.x + 40 - NS / 2, z0: c.z - NS / 2, cell: NS / NSEG } };
}

