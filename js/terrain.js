// Terrain: analytic height field (used both for the mesh and for physics),
// the clearing, the trampled footpath and the layout of the vertical slice.
import * as THREE from '../lib/three.module.js';
import { fbm, vnoise, smoothstep, lerp, distToPolyline, clamp } from './util.js?v=1796773551';
import { addSnowSparkle, G } from './shaders.js?v=1796773551';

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
  if (worldClear(x, z, pad)) return true;
  if (Math.hypot(x - LAYOUT.hollow.x, z - LAYOUT.hollow.z) < 27 + pad) return true;
  if (distToPolyline(x, z, NORTH_ROAD, 5 + pad).d < 4.2 + pad) return true;
  return distToPolyline(x, z, TRAIL, 2 + pad).d < 1.6 + pad;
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
export const iceAt = (x, z) => { const [e, a] = lakePolar(x, z); if (e < 1.0 && e > iceEdge(a) - 0.003) return 1; return Math.hypot(x - LAYOUT.center.x, z - LAYOUT.center.z) > 200 ? worldIceAt(x, z) : 0; };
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
  const p = distToPolyline(x, z, PATH, 14).d;
  const path = 1 - smoothstep(5.5, 13, p);
  const settle = 1 - smoothstep(15, 26, Math.hypot(x - 7, z + 33));
  const start = 1 - smoothstep(9, 17, Math.hypot(x - LAYOUT.start.x, z - (LAYOUT.start.z + 2)));
  const lake = 1 - smoothstep(1.06, 1.3, lakeDist(x, z));
  const vista = 1 - smoothstep(5, 11, distToPolyline(x, z, VISTA, 12).d);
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

function homeHeight(x, z, rim = true) {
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
  if (rim) h += smoothstep(240, 480, r) * (r - 240) * 0.16;
  // the meadows are gentler
  const mm = meadowMask(x, z);
  if (mm > 0) h = lerp(h, h * 0.6 + (fbm(x * 0.03, z * 0.03, 2) - 0.5) * 1.2, mm * 0.5);
  // slight trench of the trodden path
  const pd = distToPolyline(x, z, PATH, 5).d;
  h -= (1 - smoothstep(0.3, 1.4, pd)) * 0.09;
  // wind-sculpted drifts in the open snow
  h += (fbm(x * 0.09 + 17, z * 0.045 - 3, 3) - 0.5) * 0.55 * m * smoothstep(1.2, 4, pd);
  // the lake: flat ice inside, a gentle bank around it
  const [ld, la] = lakePolar(x, z);
  h = lerp(h, LK.y + 0.02, 1 - smoothstep(0.98, 1.18, ld));
  if (ld < 1) { const ei = iceEdge(la); h = lerp(LK.y - 0.9, h, smoothstep(ei - 0.014, ei - 0.001, ld)); }
  return h;
}

// ==========================================================================
// THE WIDER WORLD
// The border country above is the heart of a much larger land. Inside HOME_R
// the original height field is used untouched; beyond it the world blends
// into regions: the great northern forest climbing to the mountain pass, the
// open plains east of Long Lake, Stillwater and the frozen Ashen river, the
// highlands, the Witches' Wilds hidden to the west and the old ruins in the
// south. Everything is analytic (no stored heightmap), so physics, the
// streamed terrain tiles, the map and the props all agree.
// ==========================================================================
export const WORLD = { x0: -1200, x1: 1200, z0: -1300, z1: 1100 };
export const HOME_R = 250; // untouched within this radius of the centre; blended out to HOME_R + 80

// polyline with a bounding box, for quick distance queries
class Line {
  constructor(pts, w = 0) {
    this.pts = pts; this.w = w;
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9, L = 0;
    this.acc = [0];
    for (let i = 0; i < pts.length; i++) {
      x0 = Math.min(x0, pts[i][0]); x1 = Math.max(x1, pts[i][0]); z0 = Math.min(z0, pts[i][1]); z1 = Math.max(z1, pts[i][1]);
      if (i) { L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); this.acc.push(L); }
    }
    this.L = L; this.box = [x0, x1, z0, z1];
  }
  near(x, z, pad) { const b = this.box; return x > b[0] - pad && x < b[1] + pad && z > b[2] - pad && z < b[3] + pad; }
  // distance and arc length of the closest point (writes into out)
  dist(x, z, out) {
    let best = 1e9, bs = 0;
    const P = this.pts;
    for (let i = 0; i < P.length - 1; i++) {
      const ax = P[i][0], az = P[i][1], dx = P[i + 1][0] - ax, dz = P[i + 1][1] - az;
      const l2 = dx * dx + dz * dz;
      let t = ((x - ax) * dx + (z - az) * dz) / l2;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const qx = ax + dx * t - x, qz = az + dz * t - z, d = qx * qx + qz * qz;
      if (d < best) { best = d; bs = this.acc[i] + Math.sqrt(l2) * t; }
    }
    if (out) { out.d = Math.sqrt(best); out.s = bs; }
    return Math.sqrt(best);
  }
  // point at arc length s
  at(s) {
    const P = this.pts; s = clamp(s, 0, this.L);
    for (let i = 0; i < P.length - 1; i++) if (s <= this.acc[i + 1] || i === P.length - 2) {
      const t = (s - this.acc[i]) / (this.acc[i + 1] - this.acc[i] || 1);
      return [P[i][0] + (P[i + 1][0] - P[i][0]) * t, P[i][1] + (P[i + 1][1] - P[i][1]) * t];
    }
    return P[P.length - 1];
  }
}
const Q = { d: 0, s: 0 };

// ---- roads: the old roads of Eirn, cleared of trees, with cart ruts
export const ROADS = {
  north: new Line([...NORTH_ROAD, [-8, -232], [-20, -300], [-38, -380], [-46, -460], [-30, -545], [4, -640], [22, -740], [14, -840], [2, -930], [0, -1004]]),
  east: new Line([[13, -36], [34, -58], [80, -90], [150, -108], [228, -108], [300, -140], [372, -170], [440, -168], [520, -128], [600, -60], [640, 20], [720, 78], [860, 78], [980, 40]]),
  ferry: new Line([[440, -168], [474, -232], [520, -300], [566, -350], [580, -372]]),
  south: new Line([[-1.5, 24], [-6, 90], [-14, 170], [-10, 236], [-20, 320], [-27, 425], [-38, 520], [-46, 610], [-55, 680]]),
  west: new Line([[-6, -16], [-44, -8], [-96, 6], [-150, 2], [-206, -10], [-262, -22], [-318, -30], [-372, -26], [-420, -32], [-468, -44], [-530, -58], [-600, -66], [-660, -62]]),
};
const ROAD_LIST = Object.values(ROADS);

// ---- frozen water: the Ashen river, two brooks, and lakes
const RIVER_DEF = [
  { name: 'ashenUpper', w: 7, pts: [[770, -1200], [720, -1050], [665, -900], [640, -760], [620, -640]] },
  { name: 'ashen', w: 8, pts: [[470, -446], [430, -380], [392, -320], [352, -258], [322, -196], [304, -140], [284, -92], [262, -58]] },
  { name: 'northBrook', w: 3.2, pts: [[-430, -780], [-330, -660], [-220, -580], [-140, -500], [-88, -430], [-20, -372], [70, -332], [170, -300], [262, -268], [340, -246]] },
  { name: 'southBrook', w: 3.4, pts: [[-560, 360], [-380, 392], [-200, 410], [-90, 420], [-27, 430], [80, 446], [240, 470], [420, 500], [640, 540]] },
];
export const RIVERS = RIVER_DEF.map((r) => Object.assign(new Line(r.pts, r.w), { name: r.name }));
export const LAKES = [
  { name: 'Stillwater', x: 585, z: -520, rx: 150, rz: 92, rot: -0.3, seed: 1.3 },
  { name: 'Blackmere', x: -610, z: -226, rx: 50, rz: 34, rot: 0.4, seed: 2.1 },
  { name: 'Ewe Pond', x: 735, z: 175, rx: 44, rz: 28, rot: 0.2, seed: 3.7 },
  { name: 'Crane Water', x: 925, z: -175, rx: 62, rz: 38, rot: -0.5, seed: 0.6 },
];
const lakeE = (L, x, z) => {
  const dx = x - L.x, dz = z - L.z, c = Math.cos(L.rot), s = Math.sin(L.rot);
  const u = (dx * c - dz * s) / L.rx, v = (dx * s + dz * c) / L.rz;
  const a = Math.atan2(v, u);
  return Math.hypot(u, v) / (1 + 0.06 * Math.sin(4 * a + L.seed) + 0.035 * Math.sin(9 * a + L.seed * 2));
};
export function lakeShorePoint(L, a, e = 1) {
  const r = e * (1 + 0.06 * Math.sin(4 * a + L.seed) + 0.035 * Math.sin(9 * a + L.seed * 2));
  const u = Math.cos(a) * r * L.rx, v = Math.sin(a) * r * L.rz, c = Math.cos(L.rot), s = Math.sin(L.rot);
  return [L.x + u * c + v * s, L.z - u * s + v * c];
}

// ---- places of the wider world (ground is levelled around them)
export const PLACES = [
  { id: 'ferry', name: 'The Ferryman\'s Rest', x: 338, z: -128, r: 9, region: 'lakes' },
  { id: 'greyspire', name: 'Greyspire', x: 455, z: -262, r: 14, region: 'highlands', hill: 26 },
  { id: 'stillwater', name: 'Stillwater Landing', x: 566, z: -402, r: 20, region: 'lakes', shore: 0 },
  { id: 'harrow', name: 'Harrow Farm', x: 660, z: 30, r: 30, region: 'plains' },
  { id: 'caravan', name: 'The Lost Caravan', x: 905, z: 70, r: 18, region: 'plains' },
  { id: 'stones', name: 'The Standing Stones of Ure', x: 840, z: 330, r: 16, region: 'plains' },
  { id: 'eagle', name: 'Eagle Cairn', x: 820, z: -470, r: 10, region: 'highlands', hill: 30 },
  { id: 'woodcutter', name: 'Woodcutter\'s Lodge', x: -150, z: -320, r: 20, region: 'forest' },
  { id: 'shelter', name: 'The Hunters\' Shelter', x: 120, z: -470, r: 10, region: 'forest' },
  { id: 'deadcamp', name: 'A Cold Camp', x: -260, z: -560, r: 12, region: 'forest' },
  { id: 'hand', name: 'The Grey Hand', x: 160, z: -640, r: 14, region: 'forest' },
  { id: 'cave', name: 'Wolfden Cave', x: -20, z: -730, r: 12, region: 'mountains' },
  { id: 'gate', name: 'Odran\'s Gate', x: 2, z: -1000, r: 14, region: 'mountains' },
  { id: 'witch', name: 'The Hag\'s Rest', x: -690, z: -70, r: 18, region: 'wilds' },
  { id: 'circle', name: 'The Ring of Thorns', x: -560, z: -150, r: 15, region: 'wilds' },
  { id: 'shrine', name: 'The Antler Shrine', x: -770, z: 90, r: 10, region: 'wilds' },
  { id: 'carved', name: 'The Watching Trees', x: -480, z: 60, r: 12, region: 'wilds' },
  { id: 'boat', name: 'The Wreck of the Merrow', x: 205, z: 112, r: 8, region: 'lakes', noLevel: true },
  { id: 'fort', name: 'Fort Caern', x: -70, z: 735, r: 34, region: 'ruins', hill: 22 },
  { id: 'bridge', name: 'The Broken Bridge', x: -27, z: 430, r: 9, region: 'ruins', noLevel: true },
  { id: 'crypt', name: 'The Barrow of Kings', x: 120, z: 780, r: 12, region: 'ruins' },
  { id: 'obelisk', name: 'The Pale Stone', x: -40, z: 560, r: 10, region: 'ruins' },
];
export const PLACE = Object.fromEntries(PLACES.map((p) => [p.id, p]));

// ---- regions (soft masks, 0..1)
const ridged = (x, z, o) => { const v = 1 - Math.abs(fbm(x, z, o) * 2 - 1); return v * v; };
export function plainsMask(x, z) { return smoothstep(360, 520, x) * smoothstep(-430, -300, z) * (1 - smoothstep(620, 780, z)); }
export function mountainMask(x, z) {
  const north = smoothstep(-640, -920, z);
  const ne = smoothstep(690, 860, x) * smoothstep(-560, -780, z) * 0.8;
  const edge = smoothstep(980, 1140, Math.abs(x)) + smoothstep(920, 1080, z) + smoothstep(-1150, -1260, z);
  return clamp(Math.max(north, ne) + edge, 0, 1.6);
}
export function wildsMask(x, z) { return smoothstep(-420, -540, x) * (1 - smoothstep(260, 420, Math.abs(z + 40))); }
export function ruinsMask(x, z) { return smoothstep(340, 480, z); }
export function regionAt(x, z) {
  if (Math.hypot(x - LAYOUT.center.x, z - LAYOUT.center.z) < HOME_R + 30) return 'home';
  if (mountainMask(x, z) > 0.5) return 'mountains';
  if (wildsMask(x, z) > 0.5) return 'wilds';
  if (plainsMask(x, z) > 0.5) return 'plains';
  if (ruinsMask(x, z) > 0.5) return 'ruins';
  if (lakeDistWorld(x, z) < 1.6 || x > 250) return 'lakes';
  return 'forest';
}
export const REGION_NAMES = { home: 'The Border Country', forest: 'The Great Northern Forest', plains: 'The White Plains', lakes: 'The Lakelands', mountains: 'The Iron Mountains', wilds: 'The Witches\' Wilds', ruins: 'The Old Kingdom' };

// the land before rivers, lakes and levelled places are cut into it
function naturalHeight(x, z) {
  let h = homeHeight(x, z, false);
  const pm = plainsMask(x, z);
  if (pm > 0) h = lerp(h, 2 + (fbm(x * 0.0038 + 4, z * 0.0038 - 6, 3) - 0.5) * 16 + (fbm(x * 0.02, z * 0.02, 2) - 0.5) * 1.5, pm * 0.85);
  const mm = mountainMask(x, z);
  if (mm > 0) {
    // the pass: a broad valley the north road climbs through
    const pd = ROADS.north.dist(x, z) / 100, pass = Math.exp(-pd * pd * pd * pd);
    const peaks = 55 + ridged(x * 0.0032 + 3, z * 0.0032 - 8, 5) * 170 + fbm(x * 0.012, z * 0.012, 3) * 22;
    h += Math.pow(Math.min(mm, 1.6), 1.35) * peaks * (1 - 0.93 * pass * smoothstep(-1250, -700, z));
  }
  const wm = wildsMask(x, z);
  if (wm > 0) h += wm * ((fbm(x * 0.03 + 2, z * 0.03, 3) - 0.5) * 6 + ridged(x * 0.008, z * 0.008, 3) * 8);
  // the ravine the west trail slips through into the Wilds: high banks either side
  if (ROADS.west.near(x, z, 40)) {
    const d = ROADS.west.dist(x, z, Q);
    const gorge = smoothstep(300, 360, Q.s) * (1 - smoothstep(470, 540, Q.s));
    h += gorge * (smoothstep(5, 12, d) - smoothstep(18, 36, d) * 0.5) * 9;
  }
  const rm = ruinsMask(x, z);
  if (rm > 0) h += rm * ridged(x * 0.006 + 9, z * 0.006, 3) * 12;
  for (const p of PLACES) if (p.hill) { const d2 = (x - p.x) ** 2 + (z - p.z) ** 2; if (d2 < 40000) h += p.hill * Math.exp(-d2 / (2 * 70 * 70)); }
  return h;
}
// levels of the lakes, the rivers (falling downstream) and the places, from the natural land
for (const L of LAKES) {
  let s = 0, n = 0;
  for (let a = 0; a < 6.28; a += 0.4) { const [x, z] = lakeShorePoint(L, a, 1.05); s += naturalHeight(x, z); n++; }
  L.y = s / n - 1.2;
}
for (const R of RIVERS) {
  R.lv = [];
  const n = Math.ceil(R.L / 8);
  let m = 1e9;
  for (let i = 0; i <= n; i++) { const [x, z] = R.at(i / n * R.L); m = Math.min(m, naturalHeight(x, z) - 1.6); R.lv.push(m); }
}
{ // the Ashen runs out of Stillwater and into Long Lake: tie its ends to the lake levels
  const up = RIVERS[0], lo = RIVERS[1], SW = LAKES[0];
  up.lv = up.lv.map((v) => Math.max(v, SW.y));
  const n = lo.lv.length - 1;
  lo.lv = lo.lv.map((v, i) => lerp(SW.y, LK.y, i / n) * 0.5 + Math.min(v, lerp(SW.y, LK.y, i / n)) * 0.5);
  for (let i = 1; i <= n; i++) lo.lv[i] = Math.min(lo.lv[i], lo.lv[i - 1]);
  lo.lv[n] = LK.y;
}
// road beds: the natural height along each road, smoothed so the grade stays gentle
for (const R of ROAD_LIST) {
  const n = Math.ceil(R.L / 6);
  const raw = [];
  for (let i = 0; i <= n; i++) { const [x, z] = R.at(i / n * R.L); raw.push(naturalHeight(x, z)); }
  let prof = raw;
  for (let pass = 0; pass < 3; pass++) prof = prof.map((_, i) => { let a = 0, c = 0; for (let k = -6; k <= 6; k++) { const j = i + k; if (j >= 0 && j <= n) { a += prof[j]; c++; } } return a / c; });
  // cap the grade by cutting into the rises (a cutting through the steepest ground)
  const g = 0.32 * (R.L / n);
  for (let i = 1; i <= n; i++) prof[i] = Math.min(prof[i], prof[i - 1] + g);
  for (let i = n - 1; i >= 0; i--) prof[i] = Math.min(prof[i], prof[i + 1] + g);
  R.prof = prof; R.step = R.L / n;
}
const roadLevel = (R, s) => { const f = s / R.step, i = Math.floor(f), t = f - i, P = R.prof; return lerp(P[Math.min(i, P.length - 1)], P[Math.min(i + 1, P.length - 1)], t); };
export const riverLevel = (R, s) => { const f = s / R.L * (R.lv.length - 1), i = Math.floor(f), t = f - i; return lerp(R.lv[Math.min(i, R.lv.length - 1)], R.lv[Math.min(i + 1, R.lv.length - 1)], t); };
for (const p of PLACES) {
  if (p.noLevel) continue;
  let s = 0, n = 0;
  for (let a = 0; a < 6.28; a += 0.8) for (const rr of [0, p.r * 0.5, p.r]) { s += naturalHeight(p.x + Math.cos(a) * rr, p.z + Math.sin(a) * rr); n++; }
  p.y = s / n;
  if (p.shore !== undefined) p.y = LAKES[p.shore].y + 0.9;
  // a place on a road sits at the road's own level
  for (const R of ROAD_LIST) { const d = R.dist(p.x, p.z, Q); if (d < p.r) { p.y = roadLevel(R, Q.s); break; } }
}

export function lakeDistWorld(x, z) {
  let e = lakePolar(x, z)[0];
  for (const L of LAKES) if (Math.abs(x - L.x) < L.rx * 1.6 && Math.abs(z - L.z) < L.rx * 1.6) e = Math.min(e, lakeE(L, x, z));
  return e;
}
// distance (m) to the nearest frozen river and its ice level, or null
export function riverAt(x, z) {
  for (const R of RIVERS) {
    if (!R.near(x, z, R.w + 30)) continue;
    const d = R.dist(x, z, Q);
    if (d < R.w + 30) return { d, w: R.w, y: riverLevel(R, Q.s), R, s: Q.s };
  }
  return null;
}

function worldHeight(x, z) {
  let h = naturalHeight(x, z);
  // the roads ride on their smoothed beds
  for (const R of ROAD_LIST) {
    if (!R.near(x, z, 70)) continue;
    const d = R.dist(x, z, Q);
    if (d > 70) continue;
    const y = roadLevel(R, Q.s), band = Math.min(70, 16 + Math.abs(h - y) * 1.6);
    if (d < band) h = lerp(h, y + (vnoise(x * 0.4, z * 0.4) - 0.5) * 0.08, 1 - smoothstep(4.5, band, d));
  }
  // frozen lakes: flat ice, a gentle bank
  for (const L of LAKES) {
    if (Math.abs(x - L.x) > L.rx * 1.5 || Math.abs(z - L.z) > L.rx * 1.5) continue;
    const e = lakeE(L, x, z);
    if (e < 1.3) h = lerp(h, L.y, 1 - smoothstep(0.98, 1.28, e));
  }
  // frozen rivers and brooks: a channel with ice at the bottom
  for (const R of RIVERS) {
    if (!R.near(x, z, R.w + 70)) continue;
    const d = R.dist(x, z, Q);
    if (d > R.w + 70) continue;
    const y = riverLevel(R, Q.s);
    // the valley sides lie back further the deeper the channel is cut
    const band = Math.min(64, 18 + Math.max(0, h - y) * 1.9);
    if (d > R.w + 6 + band) continue;
    const bank = y + 0.4 + smoothstep(R.w, R.w + 10, d) * 1.2;
    h = lerp(h, Math.min(h, bank), 1 - smoothstep(R.w + 6, R.w + 6 + band, d));
    if (d < R.w + 1.2) h = lerp(h, y, 1 - smoothstep(R.w - 0.5, R.w + 1.2, d));
  }
  // levelled ground for the places
  for (const p of PLACES) {
    if (p.noLevel) continue;
    const dx = x - p.x, dz = z - p.z, R = p.r + 14;
    if (dx * dx + dz * dz > R * R) continue;
    const d = Math.hypot(dx, dz);
    h = lerp(h, p.y + (vnoise(x * 0.3, z * 0.3) - 0.5) * 0.15, 1 - smoothstep(p.r * 0.75, R, d));
  }
  return h;
}

export function terrainHeight(x, z) {
  const r = Math.hypot(x - LAYOUT.center.x, z - LAYOUT.center.z);
  if (r < HOME_R) {
    return homeHeight(x, z);
  }
  const w = smoothstep(HOME_R, HOME_R + 80, r);
  if (w >= 1) return worldHeight(x, z);
  return lerp(homeHeight(x, z), worldHeight(x, z), w);
}

// ice underfoot anywhere in the world (the shelf of Long Lake is handled above)
export function worldIceAt(x, z) {
  for (const L of LAKES) if (Math.abs(x - L.x) < L.rx * 1.3 && Math.abs(z - L.z) < L.rx * 1.3 && lakeE(L, x, z) < 0.985) return 1;
  for (const R of RIVERS) if (R.near(x, z, R.w) && R.dist(x, z) < R.w - 0.4) return 1;
  return 0;
}

// nothing grows on roads, rivers, lakes or in the places
function worldClear(x, z, pad = 0) {
  for (const R of ROAD_LIST) if (R.near(x, z, 6 + pad) && R.dist(x, z) < 3.6 + pad) return true;
  for (const R of RIVERS) if (R.near(x, z, R.w + 3 + pad) && R.dist(x, z) < R.w + 1.5 + pad) return true;
  for (const L of LAKES) if (Math.abs(x - L.x) < L.rx * 1.4 && Math.abs(z - L.z) < L.rx * 1.4 && lakeE(L, x, z) < 1.06 + pad * 0.01) return true;
  for (const p of PLACES) { const R = p.r + 4 + pad; if (Math.abs(x - p.x) < R && Math.abs(z - p.z) < R && Math.hypot(x - p.x, z - p.z) < R) return true; }
  return false;
}
export function roadDist(x, z) {
  let d = 1e9;
  for (const R of ROAD_LIST) if (R.near(x, z, 8)) d = Math.min(d, R.dist(x, z));
  return d;
}

// how thickly the forest grows here (0..1), by region
export function forestDensity(x, z) {
  const n = fbm(x * 0.006 + 13, z * 0.006 - 7, 3);
  let d = smoothstep(0.32, 0.62, n);
  d *= 1 - plainsMask(x, z) * 0.93;
  const mm = mountainMask(x, z);
  if (mm > 0) { const y = terrainHeightCheap(x, z); d *= 1 - smoothstep(55, 110, y) * 0.95; }
  d = Math.max(d, wildsMask(x, z) * (0.55 + n * 0.5));
  d *= 1 - meadowMask(x, z) * 0.8;
  d *= 1 - ruinsMask(x, z) * 0.35;
  return clamp(d, 0, 1);
}
const terrainHeightCheap = (x, z) => naturalHeight(x, z);

export function terrainNormal(x, z, out = new THREE.Vector3()) {
  const e = 0.35;
  const hx = terrainHeight(x + e, z) - terrainHeight(x - e, z);
  const hz = terrainHeight(x, z + e) - terrainHeight(x, z - e);
  return out.set(-hx, 2 * e, -hz).normalize();
}

// The lattice the ground is built on, and the filler that works out heights, normals and colours
// for a block of it. Pure functions of position: the world-generation worker runs the very same code.
export function latticeOf(nseg) {
  const c = LAYOUT.center, NS = 576, cell = NS / nseg;
  return { cell, GX0: c.x + 40 - NS / 2, GZ0: c.z - NS / 2, TS: 48 };
}
// the canopy shade on the ground out in the world (at home it comes from the trees themselves)
export const worldShade = (x, z) => clamp(forestDensity(x, z) * 0.5 + (vnoise(x * 0.05, z * 0.05) - 0.5) * 0.08, 0, 1);
export function makeFiller(nseg, treeShade) {
  const c = LAYOUT.center;
  const { cell, GX0, GZ0 } = latticeOf(nseg);
  const colorAt = (x, z, out, o) => {
    let cc = 1.0, b = 1.0;
    const pd = distToPolyline(x, z, PATH, 3).d;
    const path = 1 - smoothstep(0.4, 1.6 + vnoise(x * 0.5, z * 0.5) * 0.8, pd);
    const trampled = path * (0.55 + vnoise(x * 3, z * 3) * 0.45);
    cc -= trampled * 0.12; b -= trampled * 0.08;
    // the old roads: two cart ruts and a trodden middle
    const rd = roadDist(x, z);
    if (rd < 4) {
      const rut = (1 - smoothstep(0.25, 0.6, Math.abs(rd - 1.05))) * 0.7 + (1 - smoothstep(1.2, 3.4, rd)) * 0.35;
      cc -= rut * 0.1 * (0.6 + vnoise(x * 2, z * 2) * 0.4); b -= rut * 0.05;
    }
    const hollow = (fbm(x * 0.09, z * 0.09, 3) - 0.5);
    cc -= Math.max(0, -hollow) * 0.2; b -= Math.max(0, -hollow) * 0.06;
    const shade = treeShade ? treeShade(x, z) : 0;
    cc -= shade * 0.3; b -= shade * 0.18;
    cc -= vnoise(x * 0.8 + 9, z * 0.8) > 0.8 ? 0.06 : 0;
    // bare wind-scoured rock high in the mountains
    const r = Math.hypot(x - c.x, z - c.z);
    if (r > HOME_R) {
      const mm = mountainMask(x, z);
      if (mm > 0.2) { const y = terrainHeight(x, z); const rock = smoothstep(90, 160, y + vnoise(x * 0.05, z * 0.05) * 40) * 0.35 * Math.min(1, mm); cc -= rock; b -= rock * 0.8; }
    }
    out[o] = cc * 0.94; out[o + 1] = cc * 0.97; out[o + 2] = Math.min(1, b * 1.02);
  };

  // fill heights / normals / colours for an n x n block of lattice vertices starting at (gi, gj)
  // (st = 2: every other lattice vertex, for the coarse far tiles)
  function* fillBlock(gi, gj, n, P, N, C, st = 1) {
    const A = n + 2, H = new Float32Array(A * A), sc = cell * st;
    for (let j = 0; j < A; j++) {
      for (let i = 0; i < A; i++) H[j * A + i] = terrainHeight(GX0 + gi * cell + (i - 1) * sc, GZ0 + gj * cell + (j - 1) * sc);
      if (j % 10 === 9) yield;
    }
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const k = j * n + i, x = GX0 + gi * cell + i * sc, z = GZ0 + gj * cell + j * sc;
        const y = H[(j + 1) * A + i + 1];
        const hx = H[(j + 1) * A + i + 2] - H[(j + 1) * A + i], hz = H[(j + 2) * A + i + 1] - H[j * A + i + 1];
        const nl = Math.hypot(hx, 2 * sc, hz);
        if (P) { P[k * 3] = x; P[k * 3 + 1] = y; P[k * 3 + 2] = z; }
        N[k * 3] = -hx / nl; N[k * 3 + 1] = 2 * sc / nl; N[k * 3 + 2] = -hz / nl;
        colorAt(x, z, C, k * 3);
        if (!P) N[3 * n * n + k] = y; // window: heights after the normals
      }
      if (j % 6 === 5) yield;
    }
  }
  return { fillBlock, colorAt, cell, GX0, GZ0 };
}
// a whole tile (or coarse tile) at once: positions, normals, colours and uvs
export function tileArrays(F, ti, tj, TS, coarse) {
  const n = coarse ? TS / 2 + 1 : TS + 1, P = new Float32Array(n * n * 3), N = new Float32Array(n * n * 3), C = new Float32Array(n * n * 3);
  const g = F.fillBlock(ti * TS, tj * TS, n, P, N, C, coarse ? 2 : 1);
  while (!g.next().done);
  const UV = new Float32Array(n * n * 2);
  for (let k = 0; k < n * n; k++) { UV[k * 2] = P[k * 3] * 0.5; UV[k * 2 + 1] = P[k * 3 + 2] * 0.5; }
  return { P, N, C, UV };
}

// ---------------------------------------------------------------- streamed terrain
// The ground is a grid of tiles on one global lattice (the same lattice the
// original single patch used, so the border country looks exactly as before).
// Tiles within loadR of the traveller are built a few rows per frame and
// dropped when far; a coarse sheet under the whole world shows the distance
// (it sinks out of sight near the traveller, where the fine tiles are).
// A small window of the lattice (heights, normals, colours) feeds the deep
// snow surface wherever you are.
export function buildTerrain(textures, treeShade, nseg = 400, opts = {}) {
  const group = new THREE.Group();
  const snowMat = addSnowSparkle(new THREE.MeshLambertMaterial({ map: textures.snow, vertexColors: true }));
  // the ground hands over to the coarse world sheet under the fog, so it keeps the plain haze
  snowMat.defines = { ...(snowMat.defines || {}), NO_DRAW_FOG: '' };
  const c = LAYOUT.center;
  const NS = 576, cell = NS / nseg;
  const GX0 = c.x + 40 - NS / 2, GZ0 = c.z - NS / 2;
  const TS = 48, tileM = TS * cell;
  const loadR = opts.loadR || 320;

  const FIL = makeFiller(nseg, treeShade);
  const fillBlock = FIL.fillBlock;
  // one index buffer for every tile (same triangulation as THREE.PlaneGeometry)
  const n1 = TS + 1, idx = [];
  for (let j = 0; j < TS; j++) for (let i = 0; i < TS; i++) {
    const a = j * n1 + i, b = (j + 1) * n1 + i, cc = (j + 1) * n1 + i + 1, d = j * n1 + i + 1;
    idx.push(a, b, d, b, cc, d);
  }
  const INDEX = new THREE.BufferAttribute(new Uint16Array(idx), 1);
  // the same tile at half resolution (every other lattice vertex), for tiles far off in the haze
  const idx2 = [];
  for (let j = 0; j < TS; j += 2) for (let i = 0; i < TS; i += 2) {
    const a = j * n1 + i, b = (j + 2) * n1 + i, cc = (j + 2) * n1 + i + 2, d = j * n1 + i + 2;
    idx2.push(a, b, d, b, cc, d);
  }
  const INDEX2 = new THREE.BufferAttribute(new Uint16Array(idx2), 1);
  // a coarse tile: built from every other lattice vertex only (a quarter of the work)
  const TC = TS / 2, nc = TC + 1, idxc = [];
  for (let j = 0; j < TC; j++) for (let i = 0; i < TC; i++) {
    const a = j * nc + i, b = (j + 1) * nc + i, cc = (j + 1) * nc + i + 1, d = j * nc + i + 1;
    idxc.push(a, b, d, b, cc, d);
  }
  const INDEXC = new THREE.BufferAttribute(new Uint16Array(idxc), 1);
  const LOD_D = 120;

  const tiles = new Map();
  let lastP = { x: c.x, z: c.z };
  function placeTile(key, ti, tj, coarse, P, N, C, UV) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(P, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(N, 3));
    g.setAttribute('color', new THREE.BufferAttribute(C, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(UV, 2));
    g.setIndex(coarse ? INDEXC : tileDist(ti, tj, lastP) > LOD_D ? INDEX2 : INDEX);
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, snowMat);
    m.receiveShadow = true;
    m.matrixAutoUpdate = false;
    m.userData.coarse = !!coarse;
    const old = tiles.get(key);
    if (old) { group.remove(old); old.geometry.dispose(); }
    group.add(m);
    tiles.set(key, m);
  }
  function* tileJob(ti, tj, key, coarse) {
    const n = coarse ? nc : n1, P = new Float32Array(n * n * 3), N = new Float32Array(n * n * 3), C = new Float32Array(n * n * 3);
    yield* fillBlock(ti * TS, tj * TS, n, P, N, C, coarse ? 2 : 1);
    const UV = new Float32Array(n * n * 2);
    for (let k = 0; k < n * n; k++) { UV[k * 2] = P[k * 3] * 0.5; UV[k * 2 + 1] = P[k * 3 + 2] * 0.5; }
    placeTile(key, ti, tj, coarse, P, N, C, UV);
  }
  // tiles out in the wider world (beyond the home forest, whose ground shade comes from the
  // trees themselves) are built by the world-generation workers, off the main thread
  const pool = opts.pool || null;
  const workerTile = (ti, tj) => !!pool && !pool.dead && tileDist(ti, tj, c) > HOME_R + 24;
  const queue = (key, ti, tj, coarse, front) => {
    pending.add(key);
    const j = { key, ti, tj, coarse, gen: null, w: workerTile(ti, tj) };
    if (front) jobs.unshift(j); else jobs.push(j);
  };
  const tileDist = (ti, tj, p) => {
    const x0 = GX0 + ti * tileM, z0 = GZ0 + tj * tileM;
    const dx = Math.max(x0 - p.x, 0, p.x - x0 - tileM), dz = Math.max(z0 - p.z, 0, p.z - z0 - tileM);
    return Math.hypot(dx, dz);
  };
  const jobs = []; // {key, ti, tj, coarse, gen, w}
  const pending = new Set();
  const wanted = (p) => {
    const out = [];
    const i0 = Math.floor((p.x - loadR - GX0) / tileM), i1 = Math.floor((p.x + loadR - GX0) / tileM);
    const j0 = Math.floor((p.z - loadR - GZ0) / tileM), j1 = Math.floor((p.z + loadR - GZ0) / tileM);
    for (let ti = i0; ti <= i1; ti++) for (let tj = j0; tj <= j1; tj++) {
      const x0 = GX0 + ti * tileM, z0 = GZ0 + tj * tileM;
      if (x0 + tileM < WORLD.x0 - 60 || x0 > WORLD.x1 + 60 || z0 + tileM < WORLD.z0 - 60 || z0 > WORLD.z1 + 60) continue;
      const d = tileDist(ti, tj, p);
      if (d < loadR) out.push([ti, tj, d]);
    }
    return out.sort((a, b) => a[2] - b[2]);
  };

  // ---- the deep-snow window
  const WN = 65, win = { N: WN, cell, x0: 0, z0: 0, hn: new Float32Array(WN * WN * 4), cc: new Float32Array(WN * WN * 4), version: 0, cx: 1e9, cz: 1e9 };
  let winJob = null;
  function* windowJob(gi, gj) {
    const Nn = new Float32Array(WN * WN * 4), C = new Float32Array(WN * WN * 3);
    yield* fillBlock(gi, gj, WN, null, Nn, C);
    const hn = new Float32Array(WN * WN * 4), cc = new Float32Array(WN * WN * 4);
    for (let k = 0; k < WN * WN; k++) {
      hn[k * 4] = Nn[3 * WN * WN + k]; hn[k * 4 + 1] = Nn[k * 3]; hn[k * 4 + 2] = Nn[k * 3 + 1]; hn[k * 4 + 3] = Nn[k * 3 + 2];
      cc[k * 4] = C[k * 3]; cc[k * 4 + 1] = C[k * 3 + 1]; cc[k * 4 + 2] = C[k * 3 + 2]; cc[k * 4 + 3] = 1;
    }
    win.hn = hn; win.cc = cc; win.x0 = GX0 + gi * cell; win.z0 = GZ0 + gj * cell;
    win.cx = win.x0 + (WN - 1) * cell / 2; win.cz = win.z0 + (WN - 1) * cell / 2;
    win.version++;
  }
  // window normals buffer holds 3*n*n normals followed by n*n heights at stride 3
  const startWindow = (p) => {
    const gi = Math.round((p.x - GX0) / cell) - (WN - 1) / 2, gj = Math.round((p.z - GZ0) / cell) - (WN - 1) / 2;
    winJob = windowJob(gi, gj);
  };

  const run = (gen) => { let r; do r = gen.next(); while (!r.done); };
  const api = {
    group, material: snowMat, win, cell, loadR,
    get tileCount() { return tiles.size; },
    get busy() { return jobs.length + pending.size + (winJob ? 1 : 0); },
    // build everything needed around p right now (load, teleports)
    prime(p) {
      lastP = { x: p.x, z: p.z };
      for (const [ti, tj, d] of wanted(p)) { const key = ti + ',' + tj; if (!tiles.has(key)) run(tileJob(ti, tj, key, d > LOD_D)); }
      startWindow(p); run(winJob); winJob = null;
      this.update(p, 0);
    },
    update(p, budgetMs = 4) {
      lastP = { x: p.x, z: p.z };
      // the window first: it must always cover the deep snow around you
      const lim = cell * 14;
      if (!winJob && (Math.abs(p.x - win.cx) > lim || Math.abs(p.z - win.cz) > lim)) startWindow(p);
      const t0 = performance.now();
      if (winJob) {
        // far outside the window (teleport): finish it at once
        const urgent = Math.abs(p.x - win.cx) > cell * 28 || Math.abs(p.z - win.cz) > cell * 28;
        while (winJob) { if (winJob.next().done) winJob = null; else if (!urgent && performance.now() - t0 > budgetMs * 0.5) break; }
      }
      // tiles: queue missing ones nearest first, drop far ones
      this.frameN = (this.frameN || 0) + 1;
      if (this.frameN % 15 === 0 || !jobs.length) {
        for (const [ti, tj, d] of wanted(p)) {
          const key = ti + ',' + tj;
          if (tiles.has(key) || pending.has(key)) continue;
          queue(key, ti, tj, d > LOD_D, false);
        }
        for (const [key, m] of tiles) {
          const [ti, tj] = key.split(',').map(Number);
          const d = tileDist(ti, tj, p);
          if (d > loadR + tileM * 1.2) { if (!pending.has(key)) { group.remove(m); m.geometry.dispose(); tiles.delete(key); } continue; }
          // near tiles at full resolution, far ones at half (with a little hysteresis);
          // a coarse tile coming near is rebuilt in full, ahead of everything else
          if (m.userData.coarse) {
            if (d < LOD_D - 10 && !pending.has(key)) queue(key, ti, tj, false, true);
            continue;
          }
          const want = d > LOD_D + (m.geometry.index === INDEX2 ? -10 : 10) ? INDEX2 : INDEX;
          if (m.geometry.index !== want) m.geometry.setIndex(want);
        }
      }
      // hand the nearest worker-built tiles to free workers
      if (pool && !pool.dead) {
        for (let i = 0; i < jobs.length && pool.free; i++) {
          const j = jobs[i];
          if (!j.w || j.gen) continue;
          const ok = pool.run({ type: 'tile', key: j.key, ti: j.ti, tj: j.tj, coarse: j.coarse },
            (r) => { pending.delete(j.key); placeTile(j.key, j.ti, j.tj, j.coarse, r.P, r.N, r.C, r.UV); },
            () => { j.w = false; jobs.push(j); });
          if (ok) { jobs.splice(i, 1); i--; }
        }
      }
      // the rest (home ground, or no workers) a little at a time here
      for (let i = 0; i < jobs.length && performance.now() - t0 < budgetMs;) {
        const j = jobs[i];
        if (j.w && pool && !pool.dead) { i++; continue; }
        if (!j.gen) j.gen = tileJob(j.ti, j.tj, j.key, j.coarse);
        if (j.gen.next().done) { jobs.splice(i, 1); pending.delete(j.key); }
      }
      farU.uSinkR.value = loadR - 60;
    },
  };

  // ---- the coarse sheet under the whole world
  const FC = nseg < 400 ? 20 : 16;
  const fx0 = WORLD.x0 - 300, fz0 = WORLD.z0 - 300, fw = WORLD.x1 - WORLD.x0 + 600, fh = WORLD.z1 - WORLD.z0 + 600;
  const NX = Math.ceil(fw / FC), NZ = Math.ceil(fh / FC);
  const farGeo = new THREE.PlaneGeometry(NX * FC, NZ * FC, NX, NZ);
  farGeo.rotateX(-Math.PI / 2);
  {
    const pos = farGeo.attributes.position, uv = farGeo.attributes.uv, col = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i) + fx0 + NX * FC / 2, z = pos.getZ(i) + fz0 + NZ * FC / 2;
      const y = terrainHeight(x, z) - 1.2;
      pos.setXYZ(i, x, y, z); uv.setXY(i, x * 0.25, z * 0.25);
      const r = Math.hypot(x - c.x, z - c.z);
      let cc = 1 - Math.max(0, -(fbm(x * 0.09, z * 0.09, 2) - 0.5)) * 0.2;
      cc -= (r < HOME_R ? (treeShade ? treeShade(x, z) : 0) : forestDensity(x, z) * 0.5) * 0.3;
      if (r > HOME_R && mountainMask(x, z) > 0.2) cc -= smoothstep(90, 160, y) * 0.3;
      col[i * 3] = cc * 0.94; col[i * 3 + 1] = cc * 0.97; col[i * 3 + 2] = Math.min(1, cc * 1.04);
    }
    farGeo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    farGeo.computeVertexNormals();
  }
  const farMat = addSnowSparkle(new THREE.MeshLambertMaterial({ map: textures.snow, vertexColors: true }));
  const farU = { uSinkR: { value: loadR - 60 } };
  {
    const prev = farMat.onBeforeCompile;
    farMat.onBeforeCompile = (shader, r) => {
      prev && prev(shader, r);
      shader.uniforms.uSinkR = farU.uSinkR; shader.uniforms.uPlayerF = G.uPlayer;
      shader.vertexShader = 'uniform float uSinkR; uniform vec3 uPlayerF; varying float vWY;\n' + shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        { float dP = length(position.xz - uPlayerF.xz); transformed.y -= 60.0 * (1.0 - smoothstep(uSinkR - 30.0, uSinkR, dP)); vWY = position.y; }`);
      // high ground reads through the haze: distant peaks stay as pale silhouettes
      shader.fragmentShader = 'varying float vWY;\n' + shader.fragmentShader.replace('#include <fog_fragment>', `#ifdef USE_FOG
        float fk = mix(1.0, 0.12, smoothstep(25.0, 150.0, vWY));
        float fogFactor = 1.0 - exp( - fogDensity * fogDensity * fk * vFogDepth * vFogDepth );
        gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );
        #endif`);
    };
    farMat.customProgramCacheKey = () => 'farTerrain';
  }
  const far = new THREE.Mesh(farGeo, farMat);
  far.frustumCulled = false;
  group.add(far);
  api.far = far;
  return api;
}
