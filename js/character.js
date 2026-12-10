// The lone traveller: a skinned character (one skeleton, smooth deforming
// body, long coat, trousers, laced fur-cuffed boots, mittens, deep hood)
// with rigid gear hung on the bones (backpack, bedroll, lantern, staff, belt).
// A procedural animator drives the skeleton: a proper gait with pelvis
// bob / sway / twist, spine counter-rotation, heel strike and toe-off,
// arm swing with elbow lag and a stabilised head; plus weather and cold
// layers (leaning into the wind, shielding the face, shivering, hugging,
// warming hands at the fire, staggering in gusts).
import * as THREE from 'three';
import { clamp, lerp, smoothstep, damp } from './util.js?v=1796937818';

// ------------------------------------------------------------ skin builder
// Tubes made of elliptical rings; every ring carries its own bone weights,
// so joints blend smoothly between bones.
class SkinGeo {
  constructor() { this.pos = []; this.uv = []; this.si = []; this.sw = []; this.idx = []; }
  get count() { return this.pos.length / 3; }
  vert(x, y, z, u, v, w) {
    const e = Object.entries(w).map(([b, k]) => [+b, k]).sort((a, b) => b[1] - a[1]).slice(0, 4);
    const tot = e.reduce((s, a) => s + a[1], 0) || 1;
    this.pos.push(x, y, z); this.uv.push(u, v);
    for (let i = 0; i < 4; i++) { this.si.push(e[i] ? e[i][0] : 0); this.sw.push(e[i] ? e[i][1] / tot : 0); }
    return this.count - 1;
  }
  // rings: [{ p:[x,y,z], r:[ra, rb], w:{bone:weight} }]; axis 'y' rings lie in xz, 'z' rings in xy
  tube(rings, seg, { axis = 'y', a0 = 0, a1 = Math.PI * 2, capStart = false, capEnd = false, wfn = null, uvScale = 3 } = {}) {
    const closed = Math.abs(a1 - a0 - Math.PI * 2) < 1e-6;
    const cols = closed ? seg : seg + 1;
    const base = this.count;
    let vlen = 0;
    rings.forEach((R, j) => {
      if (j > 0) vlen += Math.hypot(R.p[0] - rings[j - 1].p[0], R.p[1] - rings[j - 1].p[1], R.p[2] - rings[j - 1].p[2]);
      for (let i = 0; i < cols; i++) {
        const a = a0 + (a1 - a0) * i / seg;
        let x, y, z;
        if (axis === 'y') { x = R.p[0] + Math.cos(a) * R.r[0]; y = R.p[1]; z = R.p[2] + Math.sin(a) * R.r[1]; }
        else { x = R.p[0] + Math.cos(a) * R.r[0]; y = R.p[1] + Math.sin(a) * R.r[1]; z = R.p[2]; }
        const w = wfn ? wfn(x, y, z, R, j) : R.w;
        this.vert(x, y, z, i / seg * uvScale, vlen * 2.2, w);
      }
    });
    for (let j = 0; j < rings.length - 1; j++) for (let i = 0; i < seg; i++) {
      const i1 = closed ? (i + 1) % seg : i + 1;
      const a = base + j * cols + i, b = base + j * cols + i1, c = base + (j + 1) * cols + i, d = base + (j + 1) * cols + i1;
      if (axis === 'y') this.idx.push(a, c, b, b, c, d); else this.idx.push(a, b, c, b, d, c);
    }
    const cap = (j, flip) => {
      const R = rings[j];
      const ci = this.vert(R.p[0], R.p[1], R.p[2], 0.5, 0, R.w);
      for (let i = 0; i < seg; i++) {
        const i1 = closed ? (i + 1) % seg : i + 1;
        const a = base + j * cols + i, b = base + j * cols + i1;
        if (flip) this.idx.push(ci, a, b); else this.idx.push(ci, b, a);
      }
    };
    if (capStart) cap(0, axis === 'y');
    if (capEnd) cap(rings.length - 1, axis !== 'y');
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(this.si, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(this.sw, 4));
    g.setIndex(this.idx);
    g.computeVertexNormals();
    return g;
  }
}

export class Traveler {
  // opts.stranger: the old reindeer herder - broad sheepskin coat to the shins,
  // fur ushanka, big grey beard, red sash, hand lantern; no hood, pack or staff
  constructor(T, opts = {}) {
    const STR = !!opts.stranger;
    const B = STR ? 1.16 : 1; // bulk of the coat
    const L = (o) => new THREE.MeshLambertMaterial(o);
    const M = {
      coat: L({ map: T.fabric, color: '#c4c8d2' }),
      coatIn: L({ map: T.fabric, color: '#8a8f9c', side: THREE.DoubleSide }),
      coatDark: L({ map: T.fabric, color: '#a6acb8' }),
      trousers: L({ map: T.fabric, color: '#7d7f8c' }),
      cloak: L({ map: T.fabric, color: '#d8906c', side: THREE.DoubleSide }),
      leather: L({ map: T.leather, color: '#e0c8b0' }),
      boot: L({ map: T.leather, color: '#b89a80' }),
      sole: L({ color: '#2a201a' }),
      fur: L({ map: T.fur, color: '#d6cec2' }),
      metal: L({ map: T.metal, color: '#9aa2ad' }),
      skin: L({ color: '#2a201c' }),
      canvas: L({ map: T.fabric, color: '#b9a48a' }),
      roll: L({ map: T.blanket, color: '#a8a8b0' }),
      wood: L({ map: T.log }),
      snow: L({ color: '#e8eef5', map: T.snow }),
      face: L({ color: '#9a7462' }),
      frost: L({ color: '#dfe8f2' }),
      eye: L({ color: '#0e0d10' }),
      lamp: L({ color: '#ffd08a', emissive: '#ff9a3c', emissiveIntensity: 1.4 }),
    };
    if (STR) {
      M.coat.color.set('#fff2dc'); M.coatDark.color.set('#f4e4c8'); M.coatDark.side = THREE.DoubleSide;
      M.coatIn.color.set('#f0e4cc');
      M.trousers.color.set('#5a524c'); M.boot.color.set('#d8ccbc'); M.boot.map = T.fur;
      M.fur.color.set('#fffaf0');
      M.skin.color.set('#a87a64');
      M.face.color.set('#b0806a');
      M.leather.color.set('#c89c78');
      M.sash = L({ map: T.fabric, color: '#e0503c' });
      M.beard = L({ color: '#d8d6d2' });
      M.hat = L({ map: T.fur, color: '#7a5a42' });
      M.hatFur = L({ map: T.fur, color: '#a88464' });
    }
    this.M = M;
    const root = new THREE.Group();
    this.root = root;

    // ---------------- skeleton (rest pose: standing, arms hanging)
    const bones = [];
    const BI = {};
    const bone = (name, parent, x, y, z) => {
      const b = new THREE.Bone(); b.name = name; b.position.set(x, y, z);
      parent.add(b); BI[name] = bones.length; bones.push(b); return b;
    };
    const hips = bone('hips', root, 0, 0.95, 0);
    const spine = bone('spine', hips, 0, 0.06, 0);
    const neck = bone('neck', spine, 0, 0.56, 0);
    const head = bone('head', neck, 0, 0.1, 0);
    this.hips = hips; this.spine = spine; this.neck = neck; this.head = head;
    this.legs = {}; this.arms = {};
    for (const side of ['L', 'R']) {
      const sx = side === 'L' ? 1 : -1;
      const thigh = bone('thigh' + side, hips, sx * 0.1, -0.02, 0);
      const knee = bone('knee' + side, thigh, 0, -0.44, 0);
      const ankle = bone('ankle' + side, knee, 0, -0.4, 0);
      const toe = bone('toe' + side, ankle, 0, -0.045, 0.1);
      this.legs[side] = { thigh, knee, ankle, toe };
      const shoulder = bone('shoulder' + side, spine, sx * 0.25, 0.45, 0);
      const elbow = bone('elbow' + side, shoulder, 0, -0.29, 0);
      const hand = bone('hand' + side, elbow, 0, -0.28, 0.01);
      this.arms[side] = { shoulder, elbow, hand };
    }
    root.updateMatrixWorld(true);

    // ---------------- skinned body
    const geos = {};
    const G = (k) => (geos[k] ||= new SkinGeo());
    const w = (o) => { const r = {}; for (const k in o) r[BI[k]] = o[k]; return r; };
    const ring = (x, y, z, ra, rb, wt) => ({ p: [x, y, z], r: [ra, rb], w: w(wt) });

    for (const side of ['L', 'R']) {
      const sx = side === 'L' ? 1 : -1;
      const X = sx * 0.1;
      const th = 'thigh' + side, kn = 'knee' + side, an = 'ankle' + side, to = 'toe' + side;
      // trousers: hip to inside the boot, knee and calf shaped
      G('trousers').tube([
        ring(X * 0.92, 0.99, 0, 0.1, 0.098, { hips: 0.7, [th]: 0.3 }),
        ring(X * 0.98, 0.9, 0.005, 0.095, 0.093, { hips: 0.25, [th]: 0.75 }),
        ring(X, 0.76, 0.008, 0.087, 0.085, { [th]: 1 }),
        ring(X, 0.6, 0.006, 0.074, 0.076, { [th]: 0.85, [kn]: 0.15 }),
        ring(X, 0.51, 0.012, 0.069, 0.074, { [th]: 0.5, [kn]: 0.5 }),
        ring(X, 0.44, 0.004, 0.066, 0.07, { [th]: 0.15, [kn]: 0.85 }),
        ring(X, 0.36, -0.01, 0.068, 0.074, { [kn]: 1 }),
        ring(X, 0.27, -0.004, 0.06, 0.063, { [kn]: 1 }),
      ], 12);
      // boot shaft
      G('boot').tube([
        ring(X, 0.335, -0.004, 0.08, 0.083, { [kn]: 1 }),
        ring(X, 0.26, -0.002, 0.074, 0.077, { [kn]: 1 }),
        ring(X, 0.17, 0.0, 0.068, 0.071, { [kn]: 0.75, [an]: 0.25 }),
        ring(X, 0.11, 0.004, 0.066, 0.074, { [kn]: 0.3, [an]: 0.7 }),
        ring(X, 0.075, 0.01, 0.07, 0.082, { [an]: 1 }),
      ], 12);
      // boot foot: heel to rounded toe
      G('boot').tube([
        { p: [X, 0.06, -0.08], r: [0.045, 0.04], w: w({ [an]: 1 }) },
        { p: [X, 0.064, -0.055], r: [0.062, 0.058], w: w({ [an]: 1 }) },
        { p: [X, 0.058, 0.02], r: [0.068, 0.056], w: w({ [an]: 1 }) },
        { p: [X, 0.048, 0.085], r: [0.067, 0.045], w: w({ [an]: 0.45, [to]: 0.55 }) },
        { p: [X, 0.04, 0.14], r: [0.06, 0.034], w: w({ [to]: 1 }) },
        { p: [X, 0.035, 0.18], r: [0.04, 0.024], w: w({ [to]: 1 }) },
      ], 12, { axis: 'z', capStart: true, capEnd: true });
      // thick sole
      G('sole').tube([
        { p: [X, 0.02, -0.085], r: [0.05, 0.016], w: w({ [an]: 1 }) },
        { p: [X, 0.018, -0.05], r: [0.068, 0.018], w: w({ [an]: 1 }) },
        { p: [X, 0.016, 0.06], r: [0.072, 0.017], w: w({ [an]: 0.6, [to]: 0.4 }) },
        { p: [X, 0.016, 0.15], r: [0.064, 0.016], w: w({ [to]: 1 }) },
        { p: [X, 0.018, 0.19], r: [0.042, 0.014], w: w({ [to]: 1 }) },
      ], 10, { axis: 'z', capStart: true, capEnd: true });
      // fur cuff and two straps around the boot
      G('fur').tube([
        ring(X, 0.38, -0.004, 0.083, 0.086, { [kn]: 1 }),
        ring(X, 0.36, -0.004, 0.094, 0.097, { [kn]: 1 }),
        ring(X, 0.32, -0.004, 0.094, 0.097, { [kn]: 1 }),
        ring(X, 0.3, -0.004, 0.08, 0.083, { [kn]: 1 }),
      ], 12);
      for (const y of [0.2, 0.12]) {
        G('leather').tube([
          ring(X, y + 0.014, 0.0, 0.074, 0.08, { [kn]: y > 0.15 ? 0.7 : 0.3, [an]: y > 0.15 ? 0.3 : 0.7 }),
          ring(X, y - 0.014, 0.0, 0.074, 0.08, { [kn]: y > 0.15 ? 0.7 : 0.3, [an]: y > 0.15 ? 0.3 : 0.7 }),
        ], 12);
      }
      // laces across the instep
      for (let k = 0; k < 3; k++) {
        G('sole').tube([
          { p: [X, 0.1 - k * 0.018, 0.035 + k * 0.022], r: [0.035, 0.006], w: w({ [an]: 1 }) },
          { p: [X, 0.1 - k * 0.018, 0.045 + k * 0.022], r: [0.035, 0.006], w: w({ [an]: 1 }) },
        ], 6, { axis: 'z' });
      }

      // sleeve, cuff, mitten, thumb
      const SX = sx * 0.25;
      const sh = 'shoulder' + side, el = 'elbow' + side, ha = 'hand' + side;
      const sb = STR ? 1.18 : 1;
      G('coat').tube([
        ring(SX * 0.9, 1.52, 0, 0.088 * sb, 0.09 * sb, { spine: 0.75, [sh]: 0.25 }),
        ring(SX, 1.45, 0, 0.08 * sb, 0.083 * sb, { spine: 0.2, [sh]: 0.8 }),
        ring(SX, 1.33, 0, 0.075 * sb, 0.077 * sb, { [sh]: 1 }),
        ring(SX, 1.22, 0.004, 0.067 * sb, 0.07 * sb, { [sh]: 0.7, [el]: 0.3 }),
        ring(SX, 1.165, 0.0, 0.065 * sb, 0.068 * sb, { [sh]: 0.35, [el]: 0.65 }),
        ring(SX, 1.04, 0.006, 0.063 * sb, 0.064 * sb, { [el]: 1 }),
        ring(SX, 0.94, 0.01, 0.068 * sb, 0.068 * sb, { [el]: 1 }),
      ], 12, { capStart: true });
      G('fur').tube([
        ring(SX, 0.985, 0.01, 0.07, 0.07, { [el]: 1 }),
        ring(SX, 0.97, 0.01, 0.079 * sb, 0.079 * sb, { [el]: 1 }),
        ring(SX, 0.925, 0.01, 0.079 * sb, 0.079 * sb, { [el]: 0.6, [ha]: 0.4 }),
        ring(SX, 0.91, 0.01, 0.06, 0.06, { [el]: 0.5, [ha]: 0.5 }),
      ], 12);
      G('leather').tube([
        ring(SX, 0.93, 0.012, 0.045, 0.042, { [el]: 0.5, [ha]: 0.5 }),
        ring(SX, 0.88, 0.014, 0.05, 0.046, { [ha]: 1 }),
        ring(SX, 0.82, 0.016, 0.053, 0.036, { [ha]: 1 }),
        ring(SX, 0.775, 0.016, 0.046, 0.031, { [ha]: 1 }),
        ring(SX, 0.748, 0.016, 0.03, 0.02, { [ha]: 1 }),
      ], 10, { capEnd: true });
      const TX = SX - sx * 0.035;
      G('leather').tube([
        ring(TX, 0.875, 0.04, 0.019, 0.019, { [ha]: 1 }),
        ring(TX - sx * 0.006, 0.84, 0.046, 0.017, 0.017, { [ha]: 1 }),
        ring(TX - sx * 0.008, 0.815, 0.046, 0.011, 0.011, { [ha]: 1 }),
      ], 6, { capEnd: true });
    }

    // torso of the coat: waist to collar
    const bz = STR ? 1.2 : 1; // a herder's belly under the sheepskin
    G('coat').tube([
      ring(0, 0.9, 0, 0.19 * B, 0.15 * B, { hips: 1 }),
      ring(0, 0.98, 0.01 * (B - 1) * 10, 0.198 * B, 0.153 * B * bz, { hips: 0.8, spine: 0.2 }),
      ring(0, 1.06, 0.012 * (B - 1) * 10, 0.205 * B, 0.158 * B * bz, { hips: 0.35, spine: 0.65 }),
      ring(0, 1.2, 0.004 + 0.008 * (B - 1) * 10, 0.22 * B, 0.166 * B * bz, { spine: 1 }),
      ring(0, 1.35, 0.01, 0.236 * B, 0.172 * B, { spine: 1 }),
      ring(0, 1.45, 0.004, 0.232 * B, 0.166 * B, { spine: 1 }),
      ring(0, 1.52, 0, 0.19 * B, 0.142 * B, { spine: 1 }),
      ring(0, 1.565, 0, 0.11, 0.1, { spine: 0.7, neck: 0.3 }),
      ring(0, 1.6, 0, 0.085, 0.08, { spine: 0.3, neck: 0.7 }),
    ], 14);
    // long coat skirt: hangs from the waist, flares, follows the thighs
    const skirtW = (x, y) => {
      const t = clamp((1.0 - y) / 0.62, 0, 1);
      const wt = t * 0.72;
      const lw = clamp(0.5 + x / 0.24 * 0.8, 0, 1);
      return w({ hips: 1 - wt, thighL: wt * lw, thighR: wt * (1 - lw) });
    };
    const hem = STR ? 0.3 : 0.42;
    const skirt = [
      ring(0, 1.0, 0, 0.206 * B, 0.16 * B, {}), ring(0, 0.86, -0.004, 0.218 * B, 0.172 * B, {}), ring(0, 0.7, -0.01, 0.243 * B, 0.192 * B, {}),
      ring(0, 0.55, -0.016, 0.272 * B, 0.213 * B, {}), ring(0, hem, -0.02, 0.298 * B * (STR ? 1.06 : 1), 0.232 * B * (STR ? 1.06 : 1), {}),
    ];
    // open at the front, like a real long coat
    const gap = STR ? 0.07 : 0.22, HB = B * (STR ? 1.06 : 1);
    G(STR ? 'coatDark' : 'coatIn').tube(skirt, 18, { a0: Math.PI / 2 + gap, a1: Math.PI / 2 + Math.PI * 2 - gap, wfn: (x, y) => skirtW(x, y) });
    G('fur').tube([
      ring(0, hem + 0.025, -0.02, 0.3 * HB, 0.234 * HB, {}), ring(0, hem, -0.02, 0.308 * HB + 0.012 * (B - 1) * 6, 0.24 * HB + 0.012 * (B - 1) * 6, {}), ring(0, hem - 0.025, -0.02, 0.3 * HB, 0.234 * HB, {}),
    ], 18, { a0: Math.PI / 2 + gap, a1: Math.PI / 2 + Math.PI * 2 - gap, wfn: (x, y) => skirtW(x, y) });
    if (STR) {
      // sheepskin fleece showing along both front edges of the coat
      for (const sx of [1, -1]) {
        const a = Math.PI / 2 + sx * gap;
        const rows = [1.5, 1.35, 1.2, 1.0, 0.86, 0.7, 0.55, hem].map((y, i) => {
          const rr = [[0.2, 0.15], [0.236, 0.172], [0.22, 0.166], [0.206, 0.16], [0.218, 0.172], [0.243, 0.192], [0.272, 0.213], [0.316, 0.246]][i];
          const x = Math.cos(a) * rr[0] * B, z = Math.sin(a) * rr[1] * B + 0.01;
          const wt = y > 1.0 ? { spine: 1 } : y > 0.9 ? { hips: 0.6, spine: 0.4 } : null;
          return { p: [x, y, z], r: [0.028, 0.02], w: wt ? w(wt) : skirtW(x, y) };
        });
        G('fur').tube(rows, 6);
      }
    }
    // head under the hood
    G('skin').tube([
      ring(0, 1.585, 0.0, 0.05, 0.05, { neck: 1 }),
      ring(0, 1.615, 0.01, 0.078, 0.082, { neck: 0.4, head: 0.6 }),
      ring(0, 1.66, 0.012, 0.095, 0.1, { head: 1 }),
      ring(0, 1.71, 0.01, 0.1, 0.104, { head: 1 }),
      ring(0, 1.76, 0.0, 0.088, 0.09, { head: 1 }),
      ring(0, 1.795, -0.005, 0.055, 0.056, { head: 1 }),
      ring(0, 1.81, -0.008, 0.02, 0.02, { head: 1 }),
    ], 12, { capEnd: true });
    // deep hood, open at the face, drooping to a soft point at the back
    if (!STR) G('coatIn').tube([
      ring(0, 1.55, -0.005, 0.175, 0.165, { spine: 0.8, neck: 0.2 }),
      ring(0, 1.62, -0.02, 0.15, 0.152, { neck: 0.5, head: 0.5 }),
      ring(0, 1.7, -0.03, 0.138, 0.145, { head: 1 }),
      ring(0, 1.78, -0.05, 0.122, 0.125, { head: 1 }),
      ring(0, 1.84, -0.085, 0.088, 0.085, { head: 1 }),
      ring(0, 1.87, -0.13, 0.05, 0.045, { head: 1 }),
      ring(0, 1.86, -0.18, 0.018, 0.016, { head: 1 }),
    ], 16, { a0: Math.PI / 2 + 0.7, a1: Math.PI / 2 + Math.PI * 2 - 0.7, capEnd: true });
    // scarf wound around the neck (the herder: a tall sheepskin collar)
    const cb = STR ? 1.22 : 1;
    G('fur').tube([
      ring(0, 1.615 + (STR ? 0.03 : 0), 0.01, 0.105 * cb, 0.1 * cb, { neck: 1 }),
      ring(0, 1.6, 0.012, 0.13 * cb, 0.128 * cb, { neck: 0.6, spine: 0.4 }),
      ring(0, 1.555, 0.008, 0.145 * cb * B, 0.14 * cb * B, { neck: 0.3, spine: 0.7 }),
      ring(0, 1.53, 0.0, 0.12 * cb * B, 0.115 * cb * B, { spine: 1 }),
    ], 14);

    const skeleton = new THREE.Skeleton(bones);
    const matFor = { coatDark: M.coatDark, trousers: M.trousers, boot: M.boot, sole: M.sole, fur: M.fur, leather: M.leather, coat: M.coat, coatIn: M.coatIn, skin: M.skin };
    this.skinned = [];
    for (const k in geos) {
      const m = new THREE.SkinnedMesh(geos[k].build(), matFor[k]);
      m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false;
      root.add(m);
      m.bind(skeleton);
      this.skinned.push(m);
    }

    // ---------------- rigid gear on the bones
    const mesh = (geo, mat, parent, x = 0, y = 0, z = 0) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.castShadow = true; m.receiveShadow = true;
      parent.add(m);
      return m;
    };
    const pivot = (parent, x, y, z) => { const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g); return g; };
    // belt with buckle, pouches, knife
    const belt = mesh(new THREE.CylinderGeometry(0.207 * B + 0.004, 0.207 * B + 0.004, STR ? 0.1 : 0.065, 14, 1, true), STR ? M.sash : M.leather, spine, 0, 0.0, 0);
    belt.scale.z = 0.78 * (STR ? 1.12 : 1);
    if (STR) {
      // sash knot and hanging ends, a hatchet tucked in at the back
      mesh(new THREE.BoxGeometry(0.08, 0.08, 0.05), M.sash, spine, 0.12, -0.01, 0.2);
      for (const [x, l] of [[0.13, 0.26], [0.1, 0.2]]) mesh(new THREE.BoxGeometry(0.05, l, 0.015), M.sash, spine, x, -0.04 - l / 2, 0.215).rotation.z = 0.08;
      const axe = pivot(spine, -0.12, 0.0, -0.22);
      axe.rotation.z = 0.5;
      mesh(new THREE.CylinderGeometry(0.016, 0.02, 0.5, 6), M.wood, axe, 0, -0.08, 0);
      mesh(new THREE.BoxGeometry(0.03, 0.08, 0.13), M.metal, axe, 0, 0.14, 0.05);
    }
    mesh(new THREE.BoxGeometry(0.07, 0.06, 0.03), M.metal, spine, 0, 0.0, 0.165);
    mesh(new THREE.BoxGeometry(0.1, 0.13, 0.07), M.leather, spine, 0.17 * B, -0.06, 0.07 * B);
    mesh(new THREE.BoxGeometry(0.08, 0.1, 0.06), M.leather, spine, -0.15 * B, -0.07, -0.1 * B);
    const sheath = mesh(new THREE.BoxGeometry(0.045, 0.24, 0.035), M.leather, spine, -0.19 * B, -0.11, 0.08 * B);
    sheath.rotation.z = 0.25;
    mesh(new THREE.BoxGeometry(0.035, 0.09, 0.035), M.wood, spine, -0.215 * B, 0.04, 0.08 * B).rotation.z = 0.25;
    if (!STR) {
      // coat front: seam & toggles, cloak clasp chain
      mesh(new THREE.BoxGeometry(0.022, 0.46, 0.02), M.leather, spine, 0.02, 0.26, 0.168);
      for (const y of [0.16, 0.27, 0.38]) mesh(new THREE.BoxGeometry(0.07, 0.022, 0.03), M.wood, spine, 0.02, y, 0.175);
      mesh(new THREE.BoxGeometry(0.26, 0.025, 0.025), M.metal, spine, 0, 0.5, 0.15);
      for (const s of [1, -1]) mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.02, 7), M.metal, spine, s * 0.14, 0.5, 0.16).rotation.x = Math.PI / 2;
    } else {
      // horn toggles down the wrap-over front
      for (const y of [0.12, 0.26, 0.4]) mesh(new THREE.BoxGeometry(0.025, 0.07, 0.025), M.wood, spine, 0.05, y, 0.2 * B - 0.005);
    }
    // fur mantle across the shoulders
    const mantle = mesh(new THREE.CylinderGeometry(0.15 * B, 0.255 * B, 0.11, 14, 1, true), M.fur, spine, 0, 0.47, 0);
    mantle.scale.z = 0.74;
    // snow gathering on the shoulders and hood
    this.snowCaps = [];
    for (const s of [1, -1]) {
      const c = mesh(new THREE.SphereGeometry(0.12, 9, 4, 0, Math.PI * 2, 0, Math.PI / 2), M.snow, spine, s * 0.19, 0.52, -0.01);
      c.scale.set(1.0, 0.25, 0.95);
      this.snowCaps.push(c);
    }
    const hsnow = mesh(new THREE.SphereGeometry(0.12, 9, 4, 0, Math.PI * 2, 0, Math.PI / 2), M.snow, head, 0, STR ? 0.21 : 0.17, -0.05);
    hsnow.scale.set(1.05, 0.3, 1.1);
    this.snowCaps.push(hsnow);
    // face details: nose, eyes, frosted brows and beard, hood trim
    mesh(new THREE.BoxGeometry(0.12, 0.08, 0.03), M.face, head, 0, 0.02, 0.092);
    mesh(new THREE.BoxGeometry(0.028, 0.04, 0.03), M.face, head, 0, 0.01, 0.112);
    for (const s of [1, -1]) {
      mesh(new THREE.BoxGeometry(0.028, 0.013, 0.01), M.eye, head, s * 0.034, 0.035, 0.108);
      mesh(new THREE.BoxGeometry(0.044, 0.013, 0.014), M.frost, head, s * 0.034, 0.055, 0.105);
    }
    if (!STR) {
      this.beard = mesh(new THREE.BoxGeometry(0.11, 0.07, 0.05), M.frost, head, 0, -0.04, 0.085);
      const trim = mesh(new THREE.TorusGeometry(0.118, 0.032, 6, 16), M.fur, head, 0, 0.03, 0.09);
      trim.scale.set(1, 1.2, 1);
      trim.rotation.x = -0.22;
    } else {
      this.beard = new THREE.Object3D(); head.add(this.beard);
      // full grey beard and moustache, bushy brows
      const bd = mesh(new THREE.SphereGeometry(0.085, 10, 8), M.beard, head, 0, -0.06, 0.075);
      bd.scale.set(1.05, 1.45, 0.62);
      const bt = mesh(new THREE.ConeGeometry(0.06, 0.12, 8), M.beard, head, 0, -0.16, 0.09);
      bt.rotation.x = Math.PI + 0.25;
      for (const sx of [1, -1]) {
        const m = mesh(new THREE.BoxGeometry(0.06, 0.022, 0.03), M.beard, head, sx * 0.03, -0.005, 0.112);
        m.rotation.z = sx * -0.35;
        mesh(new THREE.BoxGeometry(0.05, 0.02, 0.02), M.beard, head, sx * 0.036, 0.058, 0.108).rotation.z = sx * 0.15;
      }
      // fur ushanka: crown, thick brim, the flaps tied up loosely
      const hat = pivot(head, 0, 0.11, -0.005);
      const crown = mesh(new THREE.CylinderGeometry(0.112, 0.122, 0.11, 14), M.hat, hat, 0, 0.03, 0);
      crown.scale.z = 1.08;
      const top = mesh(new THREE.SphereGeometry(0.112, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2), M.hat, hat, 0, 0.083, 0);
      top.scale.set(1, 0.42, 1.08);
      const brim = mesh(new THREE.TorusGeometry(0.122, 0.04, 8, 18), M.hatFur, hat, 0, -0.02, 0);
      brim.rotation.x = Math.PI / 2; brim.scale.set(1, 1.08, 1);
      const front = mesh(new THREE.BoxGeometry(0.2, 0.08, 0.035), M.hatFur, hat, 0, 0.035, 0.125);
      front.rotation.x = -0.15;
      for (const sx of [1, -1]) {
        const flap = pivot(hat, sx * 0.125, -0.02, 0);
        flap.rotation.z = sx * 0.25;
        mesh(new THREE.BoxGeometry(0.035, 0.13, 0.1), M.hatFur, flap, 0, -0.06, 0);
        mesh(new THREE.BoxGeometry(0.008, 0.12, 0.006), M.leather, flap, sx * 0.01, -0.17, 0.02);
      }
    }
    const scarfTail = pivot(neck, 0.07, -0.02, -0.12);
    mesh(new THREE.BoxGeometry(0.08, 0.32, 0.025), M.fur, scarfTail, 0, -0.16, 0);
    this.scarfTail = scarfTail;

    // backpack with bedroll, pot and rope, shoulder straps
    const pack = pivot(spine, 0, 0.28, -0.22);
    pack.visible = !STR;
    this.pack = pack;
    mesh(new THREE.BoxGeometry(0.36, 0.44, 0.2), M.canvas, pack, 0, 0, -0.02);
    mesh(new THREE.BoxGeometry(0.37, 0.16, 0.22), M.leather, pack, 0, 0.16, -0.02);
    mesh(new THREE.BoxGeometry(0.1, 0.2, 0.12), M.leather, pack, 0.22, -0.08, -0.02);
    mesh(new THREE.BoxGeometry(0.1, 0.2, 0.12), M.leather, pack, -0.22, -0.08, -0.02);
    const roll = mesh(new THREE.CylinderGeometry(0.095, 0.095, 0.5, 12), M.roll, pack, 0, 0.3, -0.03);
    roll.rotation.z = Math.PI / 2;
    mesh(new THREE.BoxGeometry(0.42, 0.04, 0.12), M.snow, pack, 0, 0.39, -0.03);
    for (const x of [-0.12, 0.12]) mesh(new THREE.BoxGeometry(0.03, 0.2, 0.2), M.leather, pack, x, 0.3, -0.03);
    mesh(new THREE.CylinderGeometry(0.06, 0.05, 0.1, 9), M.metal, pack, -0.24, -0.25, -0.02);
    const rope = mesh(new THREE.TorusGeometry(0.08, 0.022, 5, 10), M.canvas, pack, -0.24, 0.08, -0.04);
    rope.rotation.y = Math.PI / 2;
    if (!STR) for (const x of [-0.12, 0.12]) {
      const s = mesh(new THREE.BoxGeometry(0.045, 0.4, 0.03), M.leather, spine, x, 0.24, 0.17);
      s.rotation.x = 0.06;
    }
    // lantern hanging off the pack on its own pendulum (the herder carries his)
    const lanHook = STR ? pivot(this.arms.L.hand, 0, -0.08, 0.02) : pivot(pack, 0.24, 0.05, 0.02);
    const lanSwing = pivot(lanHook, 0, 0, 0);
    mesh(new THREE.BoxGeometry(0.012, 0.09, 0.012), M.metal, lanSwing, 0, -0.045, 0);
    mesh(new THREE.BoxGeometry(0.075, 0.1, 0.075), M.lamp, lanSwing, 0, -0.14, 0);
    mesh(new THREE.ConeGeometry(0.06, 0.05, 4), M.metal, lanSwing, 0, -0.07, 0).rotation.y = Math.PI / 4;
    mesh(new THREE.BoxGeometry(0.08, 0.015, 0.08), M.metal, lanSwing, 0, -0.195, 0);
    this.lantern = lanSwing;
    // the same lantern, taken off the pack and held up in the left hand in a fight
    if (!STR) {
      const hl = pivot(this.arms.L.hand, 0, -0.06, 0.03);
      mesh(new THREE.BoxGeometry(0.012, 0.09, 0.012), M.metal, hl, 0, -0.045, 0);
      mesh(new THREE.BoxGeometry(0.075, 0.1, 0.075), M.lamp, hl, 0, -0.14, 0);
      mesh(new THREE.ConeGeometry(0.06, 0.05, 4), M.metal, hl, 0, -0.07, 0).rotation.y = Math.PI / 4;
      mesh(new THREE.BoxGeometry(0.08, 0.015, 0.08), M.metal, hl, 0, -0.195, 0);
      hl.visible = false;
      this.handLan = hl;
      this.handLanGlow = new THREE.Object3D(); this.handLanGlow.position.set(0, -0.14, 0); hl.add(this.handLanGlow);
    }
    this.lanVel = new THREE.Vector2(); this.lanAng = new THREE.Vector2();
    this.prevRootV = new THREE.Vector3(); this.prevRootP = null;

    // staff in the right mitten
    const staff = pivot(this.arms.R.hand, 0, -0.05, 0.02);
    this.staff = staff;
    staff.visible = !STR;
    mesh(new THREE.CylinderGeometry(0.022, 0.028, 1.78, 8), M.wood, staff, 0, -0.2, 0);
    mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.18, 8), M.leather, staff, 0, 0, 0);
    mesh(new THREE.SphereGeometry(0.05, 8, 6), M.wood, staff, 0.01, 0.7, 0);
    mesh(new THREE.ConeGeometry(0.03, 0.08, 6), M.metal, staff, 0, -1.12, 0).rotation.x = Math.PI;
    this.staffTip = new THREE.Object3D();
    this.staffTip.position.set(0, -1.15, 0);
    staff.add(this.staffTip);

    // animation state
    this.phase = 0; this.lastC = 1;
    this.lookT = 0; this.lookTarget = 0; this.look = 0;
    this.land = 0; this.lean = 0; this.turnShuffle = 0; this.wasAir = false;
    this.moveS = 0; this.runS = 0;
  }

  // s: { speed, grounded, vy, turnRate, gust, time, landVy, wind, struggle, cold, snow, warming, stagger }
  update(dt, s) {
    const out = [];
    const speed = s.speed;
    const t = s.time;
    const st = s.struggle || 0, cold = s.cold || 0;
    // smoothed locomotion weights so gait changes never pop
    this.moveS = damp(this.moveS, smoothstep(0.08, 1.2, speed), 8, dt);
    this.runS = damp(this.runS, smoothstep(2.4, 4.4, speed), 5, dt);
    const walkW = this.moveS, runW = this.runS, idleW = 1 - walkW;
    const air = !s.grounded;

    // crouching: knees bent, hips low, back rounded, shorter steps
    const cr = this.crouchS = damp(this.crouchS || 0, s.crouch || 0, 9, dt);
    // stride lengthens with speed so the feet keep pace with the ground (no skating)
    const stepLen = lerp(lerp(0.5, 0.74, smoothstep(0.6, 2.6, speed)), 1.2, runW) * (1 - st * 0.35) * (1 - cr * 0.3);
    let rate = (speed / stepLen) * Math.PI;
    const shuffle = idleW * clamp(Math.abs(s.turnRate) * 0.6, 0, 1);
    this.turnShuffle = damp(this.turnShuffle, shuffle, 8, dt);
    rate += this.turnShuffle * 7;
    if (!air) this.phase += rate * dt;
    const p = this.phase;
    const sn = Math.sin(p), cs = Math.cos(p);
    const moveW = Math.max(walkW, this.turnShuffle * 0.5);

    // ---- legs: swing with knee lift, loading flex, heel strike, toe-off
    const ampT = stepLen / (1 - st * 0.35) * 0.65 * moveW;
    const ampK = lerp(0.85, 1.35, runW) * moveW * (1 + st * 0.25);
    const legPose = (leg, ph) => {
      const fwd = Math.sin(ph), vel = Math.cos(ph); // vel > 0: swinging forward
      const swing = Math.max(0, vel), stance = Math.max(0, -vel);
      const lift = Math.pow(swing, 1.4);
      leg.thigh.rotation.x = -fwd * ampT - lift * (0.22 + runW * 0.3 + st * 0.15) * moveW - 0.04 * walkW - runW * 0.12;
      leg.thigh.rotation.z = 0;
      leg.knee.rotation.x = 0.05 + lift * ampK + Math.max(0, fwd) * stance * 0.22 * moveW + idleW * 0.04;
      const heel = Math.max(0, fwd) * clamp(vel + 0.45, 0, 1) * moveW;
      const toeOff = Math.max(0, -fwd) * clamp(vel * 1.6 + 0.4, 0, 1) * moveW;
      const flat = -(leg.thigh.rotation.x + leg.knee.rotation.x);
      leg.ankle.rotation.x = flat * lerp(0.55, 1, stance + idleW) - heel * 0.32 + toeOff * 0.55;
      leg.toe.rotation.x = -toeOff * 0.7;
    };
    legPose(this.legs.L, p);
    legPose(this.legs.R, p + Math.PI);
    if (cr > 0.002) for (const leg of [this.legs.L, this.legs.R]) { leg.thigh.rotation.x -= 0.62 * cr; leg.knee.rotation.x += 1.05 * cr; leg.ankle.rotation.x -= 0.43 * cr; }
    // idle stance: feet slightly apart and turned out
    for (const [side, k] of [['L', 1], ['R', -1]]) {
      this.legs[side].thigh.rotation.z = k * 0.035 * idleW;
      this.legs[side].thigh.rotation.y = k * 0.08 * idleW;
    }

    // foot plants -> footprints & crunch
    if (!air && moveW > 0.15) {
      if (this.lastC > 0 && cs <= 0) out.push('L');
      if (this.lastC < 0 && cs >= 0) out.push('R');
    }
    this.lastC = cs;

    // ---- pelvis: bob, sway toward the stance leg, twist, drop on the swing side
    const breathe = Math.sin(t * 1.7) * 0.012;
    this.land = damp(this.land, 0, 6, dt);
    const bob = (Math.cos(p * 2) * lerp(0.022, 0.04, runW) - 0.02) * moveW - runW * 0.07;
    this.hips.position.y = 0.95 + bob - this.land * 0.18 + idleW * Math.sin(t * 0.8) * 0.004;
    this.hips.position.z = 0;
    this.hips.position.x = -cs * 0.024 * moveW * (1 - runW * 0.5) + idleW * Math.sin(t * 0.4) * 0.015;
    this.hips.rotation.y = -sn * 0.13 * moveW;
    this.lean = damp(this.lean, clamp(-s.turnRate * speed * 0.035, -0.22, 0.22), 6, dt);
    this.hips.rotation.z = -cs * 0.045 * moveW + this.lean;
    this.hips.rotation.x = runW * 0.08;
    // weight shift: lean into a start, rock back when pulling up
    this.accLean = damp(this.accLean || 0, clamp((s.accel || 0) * 0.04, -0.15, 0.17), 7, dt);
    this.hips.rotation.x += this.accLean * 0.35;
    this.hips.position.y -= cr * 0.15; this.hips.position.z -= cr * 0.06; this.hips.rotation.x += cr * 0.12;

    // ---- spine counter-rotates, leans, breathes
    this.spine.rotation.y = sn * 0.17 * moveW;
    this.spine.rotation.x = 0.04 * walkW + 0.2 * runW + breathe * idleW + this.land * 0.4 + Math.cos(p * 2) * 0.02 * moveW + this.accLean * 0.65;
    this.spine.rotation.z = cs * 0.03 * moveW - this.lean * 0.4;
    this.spine.rotation.x += cr * 0.32;

    // ---- arms: left swings with lag, right carries the staff
    const aL = this.arms.L, aR = this.arms.R;
    const lagged = Math.sin(p - 0.35);
    aL.shoulder.rotation.x = lagged * lerp(0.38, 0.85, runW) * moveW + breathe;
    aL.shoulder.rotation.z = 0.09 + runW * 0.14 + idleW * 0.02;
    aL.shoulder.rotation.y = 0;
    aL.elbow.rotation.x = -0.22 - runW * 0.95 - Math.max(0, -lagged) * 0.38 * moveW;
    aR.shoulder.rotation.x = -lagged * lerp(0.2, 0.55, runW) * moveW - 0.2 - idleW * 0.05;
    aR.shoulder.rotation.z = -0.16;
    aR.shoulder.rotation.y = 0;
    aR.elbow.rotation.x = -0.55 - runW * 0.7;
    aL.hand.rotation.set(0, 0, 0);
    aR.hand.rotation.set(0, 0, 0);

    // ---- head: looks around when idle, stays steady while walking
    this.lookT -= dt;
    if (this.lookT <= 0) {
      this.lookT = 3 + Math.random() * 5;
      this.lookTarget = idleW > 0.5 && !this.fp ? (Math.random() - 0.5) * 1.1 : 0;
    }
    this.look = damp(this.look, this.lookTarget * idleW + s.turnRate * 0.08, 2.5, dt);
    this.neck.rotation.y = this.look - (this.hips.rotation.y + this.spine.rotation.y) * 0.85;
    this.neck.rotation.x = -this.spine.rotation.x * 0.6 - this.hips.rotation.x + idleW * Math.sin(t * 0.33) * 0.05;
    this.neck.rotation.z = -(this.hips.rotation.z + this.spine.rotation.z) * 0.7;
    this.head.rotation.x = -Math.cos(p * 2) * 0.03 * moveW;

    // ---- weather & cold layers
    const wl = s.wind || { x: 0, z: 0 };
    const head = clamp(-wl.z / 12, -1, 1), side = clamp(wl.x / 12, -1, 1);
    this.windF = damp(this.windF || 0, head * st, 3, dt);
    this.windS = damp(this.windS || 0, side * st, 3, dt);
    this.spine.rotation.x += Math.max(0, this.windF) * 0.3 + st * 0.07 + cold * 0.1;
    this.hips.rotation.z += this.windS * 0.16;
    this.spine.rotation.z += this.windS * 0.1;
    this.neck.rotation.x += st * 0.25 + cold * 0.12;
    this.neck.rotation.y += this.windS * 0.35 * st;
    this.hips.position.y -= st * 0.035 * moveW;
    const shield = smoothstep(0.25, 0.7, st) * (1 - runW) * (air ? 0 : 1) * (this.fp ? 0.3 : 1);
    this.shieldW = damp(this.shieldW || 0, shield, 3, dt);
    let w = this.shieldW;
    aL.shoulder.rotation.x = lerp(aL.shoulder.rotation.x, -1.2 + sn * 0.06, w);
    aL.shoulder.rotation.z = lerp(aL.shoulder.rotation.z, -0.42, w);
    aL.elbow.rotation.x = lerp(aL.elbow.rotation.x, -1.75, w);
    const hug = smoothstep(0.3, 0.7, cold) * idleW * (1 - w) * (1 - (s.warming || 0));
    this.hugW = damp(this.hugW || 0, hug, 2.5, dt);
    aL.shoulder.rotation.x = lerp(aL.shoulder.rotation.x, -0.55, this.hugW);
    aL.shoulder.rotation.z = lerp(aL.shoulder.rotation.z, -0.55, this.hugW);
    aL.elbow.rotation.x = lerp(aL.elbow.rotation.x, -1.6, this.hugW);
    aR.shoulder.rotation.z = lerp(aR.shoulder.rotation.z, 0.08, this.hugW);
    const warm = (s.warming || 0) * idleW;
    this.warmW = damp(this.warmW || 0, warm, 2, dt);
    const rub = Math.sin(t * 9) * 0.1 * this.warmW;
    aL.shoulder.rotation.x = lerp(aL.shoulder.rotation.x, -1.0 + rub, this.warmW);
    aL.shoulder.rotation.z = lerp(aL.shoulder.rotation.z, -0.3, this.warmW);
    aL.elbow.rotation.x = lerp(aL.elbow.rotation.x, -0.6, this.warmW);
    aR.shoulder.rotation.x = lerp(aR.shoulder.rotation.x, -0.85 - rub, this.warmW);
    aR.elbow.rotation.x = lerp(aR.elbow.rotation.x, -0.55, this.warmW);
    aL.hand.rotation.x = -0.3 * this.warmW; aR.hand.rotation.x = -0.3 * this.warmW;
    const shiv = smoothstep(0.35, 1.0, cold) * (1 - this.warmW * 0.7);
    const n1 = Math.sin(t * 43) * 0.6 + Math.sin(t * 31 + 1.3) * 0.4;
    const n2 = Math.sin(t * 37 + 2.1) * 0.6 + Math.sin(t * 53) * 0.4;
    this.spine.rotation.z += n1 * 0.014 * shiv;
    this.spine.rotation.x += n2 * 0.01 * shiv;
    this.neck.rotation.z += n2 * 0.02 * shiv;
    aL.shoulder.position.y = 0.45 + shiv * 0.03 + n1 * 0.004 * shiv;
    aR.shoulder.position.y = 0.45 + shiv * 0.03 + n2 * 0.004 * shiv;
    aL.elbow.rotation.x += n2 * 0.03 * shiv;
    if (s.stagger) this.stag = (this.stag || 0) + s.stagger;
    this.stag = damp(this.stag || 0, 0, 3.5, dt);
    this.hips.rotation.z += this.stag * 0.3;
    this.spine.rotation.z -= this.stag * 0.25;
    aL.shoulder.rotation.z += Math.abs(this.stag) * 0.6;
    aR.shoulder.rotation.z -= Math.abs(this.stag) * 0.6;
    // ---- the fight: the lantern held up and out in the left hand
    this.lanW = damp(this.lanW || 0, s.lanternUp ? 1 : 0, 12, dt);
    if (this.handLan) {
      const lw = this.lanW;
      aL.shoulder.rotation.x = lerp(aL.shoulder.rotation.x, -1.5 + Math.sin(t * 2.3) * 0.03, lw);
      aL.shoulder.rotation.z = lerp(aL.shoulder.rotation.z, -0.12, lw);
      aL.elbow.rotation.x = lerp(aL.elbow.rotation.x, -0.3, lw);
      this.handLan.visible = lw > 0.35;
      this.lantern.visible = !this.handLan.visible;
      const lp = aL.shoulder.rotation.x + aL.elbow.rotation.x + this.spine.rotation.x + this.hips.rotation.x;
      this.handLan.rotation.x = -lp + Math.sin(t * 3.1) * 0.08;
    }
    // ...and the staff swung overhead and brought down (s.swing: 0..1 through the blow)
    const sw = s.swing === undefined ? -1 : s.swing;
    let staffTheta = 0.12 - sn * 0.12 * moveW * (1 - runW) + runW * 0.9 - st * 0.15 * moveW;
    if (sw >= 0) {
      const up = smoothstep(0, 0.3, sw), down = smoothstep(0.3, 0.45, sw), rec = smoothstep(0.55, 1, sw);
      const keep = 1 - rec;
      aR.shoulder.rotation.x = lerp(aR.shoulder.rotation.x, lerp(-2.55, -0.75, down), keep * Math.max(up, down));
      aR.shoulder.rotation.z = lerp(aR.shoulder.rotation.z, lerp(-0.05, 0.25, down), keep);
      aR.elbow.rotation.x = lerp(aR.elbow.rotation.x, lerp(-0.7, -0.1, down), keep * Math.max(up, down));
      this.spine.rotation.y += (up * 0.35 - down * 0.75) * keep;
      this.spine.rotation.x += (down * 0.22 - up * 0.08) * keep;
      // overhead, tip back (2.4) -> over the top -> tip forward, a little down (2pi - 1.3)
      const th = lerp(lerp(0.12, 2.4, up), 2 * Math.PI - 1.3, down);
      staffTheta = lerp(staffTheta, th, keep);
    }
    if (s.dodge > 0) { const d = Math.sin(Math.PI * s.dodge); this.hips.position.y -= d * 0.14; this.spine.rotation.x += d * 0.3; }
    // staff stays near vertical and swings forward on the stride
    const armPitch = aR.shoulder.rotation.x + aR.elbow.rotation.x + this.spine.rotation.x + this.hips.rotation.x;
    this.staff.rotation.x = -armPitch + staffTheta;
    this.staff.rotation.z = 0.16 - aR.shoulder.rotation.z * 0.5;

    // in first person the eyes live inside the hood: fold the head away
    // (the head bone's skinned verts and everything parented to it collapse)
    this.head.scale.setScalar(this.fp ? 0.001 : 1);

    // snow on hood and shoulders, frost in the beard
    const sn2 = s.snow || 0;
    for (const c of this.snowCaps) { c.visible = sn2 > 0.04; c.scale.y = 0.08 + sn2 * 0.3; }
    this.beard.scale.set(0.6 + cold * 0.4, 0.5 + cold * 0.6, 1);
    this.scarfTail.rotation.x = 0.2 + speed * 0.12 + s.gust * 0.3 + Math.sin(t * 9) * 0.06 * (s.gust + runW);
    this.pack.position.y = 0.28 - bob * 0.3;

    // lantern pendulum, driven by the body's acceleration and the wind
    const rp = this.root.position;
    if (this.prevRootP && dt > 0) {
      const vx = (rp.x - this.prevRootP.x) / dt, vz = (rp.z - this.prevRootP.z) / dt;
      let ax = (vx - this.prevRootV.x) / dt, az = (vz - this.prevRootV.z) / dt;
      if (Math.hypot(ax, az) > 60) { ax = 0; az = 0; }
      this.prevRootV.set(vx, 0, vz);
      const c = Math.cos(this.root.rotation.y), si = Math.sin(this.root.rotation.y);
      const lf = ax * si + az * c, ls = ax * c - az * si;
      const L2 = this.lanAng, V2 = this.lanVel;
      const fx = -40 * L2.x - 1.8 * V2.x + lf * 3.2 + this.windF * 6 + Math.sin(p * 2) * 1.2 * moveW;
      const fz = -40 * L2.y - 1.8 * V2.y - ls * 3.2 + this.windS * 6;
      V2.x += fx * dt; V2.y += fz * dt;
      L2.x = clamp(L2.x + V2.x * dt, -0.9, 0.9); L2.y = clamp(L2.y + V2.y * dt, -0.9, 0.9);
      this.lantern.rotation.x = L2.x - this.spine.rotation.x;
      this.lantern.rotation.z = L2.y;
    } else this.prevRootP = new THREE.Vector3();
    this.prevRootP.copy(rp);

    // ---- collapse from the cold (s.collapse = seconds since it began)
    // 0-0.9 legs buckle and wobble; 0.9-1.35 drop onto the knees; kneel, slump
    // and sway; 2.9-3.7 topple forward pivoting on the knees, face into the snow
    const ct = s.collapse || 0;
    if (ct > 0) {
      const rp = (a0, a1) => clamp((ct - a0) / (a1 - a0), 0, 1);
      const wob = smoothstep(0, 0.9, ct) * (1 - rp(0.9, 1.35));
      const drop = Math.pow(rp(0.9, 1.35), 2); // gravity: slow then fast
      const knelt = rp(0.9, 1.35) >= 1 ? 1 : drop;
      const bounce = Math.exp(-Math.max(0, ct - 1.35) * 7) * Math.sin(Math.max(0, ct - 1.35) * 22) * 0.03 * (ct > 1.35 ? 1 : 0);
      const fall = Math.pow(rp(2.9, 3.7), 1.8); // tips slowly, then hits
      const thud = ct > 3.7 ? Math.exp(-(ct - 3.7) * 6) * Math.sin((ct - 3.7) * 18) * 0.06 : 0;
      const A = fall * 1.5 + thud; // body angle about the knees
      const slump = smoothstep(1.2, 2.4, ct) * (1 - fall);
      const sway = Math.sin(ct * 2.1) * 0.06 * slump;
      const KH = 0.21, TL = 0.46; // knee height above the root, hip-to-knee length
      // knees down: thigh straight under the hips, shin flat behind
      for (const [side, sg] of [['L', 1], ['R', -1]]) {
        const leg = this.legs[side];
        const wobK = wob * (0.45 + sg * 0.12 + Math.sin(ct * 9 + sg) * 0.15);
        const kneelThigh = -0.05 + sg * 0.04, kneelKnee = Math.PI / 2 - 0.05;
        leg.thigh.rotation.x = lerp(lerp(leg.thigh.rotation.x, -wobK * 0.6, wob), kneelThigh, knelt);
        leg.thigh.rotation.z = lerp(leg.thigh.rotation.z, sg * 0.09, knelt);
        leg.thigh.rotation.y = lerp(leg.thigh.rotation.y, sg * 0.1, knelt);
        leg.knee.rotation.x = lerp(lerp(leg.knee.rotation.x, wobK, wob), kneelKnee - A, knelt);
        leg.ankle.rotation.x = lerp(leg.ankle.rotation.x, 0.95, knelt);
        leg.toe.rotation.x = lerp(leg.toe.rotation.x, 0.3, knelt);
      }
      const standY = this.hips.position.y - wob * 0.12;
      const kneelY = KH + TL * Math.cos(A) + (fall > 0.98 ? 0.03 : 0);
      this.hips.position.y = lerp(standY, kneelY + bounce, knelt);
      this.hips.position.z = TL * Math.sin(A) * knelt;
      this.hips.position.x = lerp(this.hips.position.x, sway * 0.4, knelt);
      this.hips.rotation.x = lerp(this.hips.rotation.x + wob * 0.12, A + slump * 0.08, knelt);
      this.hips.rotation.y = lerp(this.hips.rotation.y, 0, knelt);
      this.hips.rotation.z = lerp(this.hips.rotation.z + Math.sin(ct * 5) * 0.05 * wob, sway, knelt);
      // the back rounds, the head drops; in the fall the back straightens out
      this.spine.rotation.x = lerp(this.spine.rotation.x, 0.42 * slump + 0.1 * wob + 0.08 * fall, Math.max(wob, knelt));
      this.spine.rotation.y = lerp(this.spine.rotation.y, 0, knelt);
      this.spine.rotation.z = lerp(this.spine.rotation.z, -sway * 0.6, knelt);
      this.neck.rotation.x = lerp(this.neck.rotation.x, 0.55 * slump + 0.25 * wob - 0.5 * fall, Math.max(wob, knelt));
      this.neck.rotation.y = lerp(this.neck.rotation.y, 0, knelt) + fall * 1.05; // cheek to the snow
      this.neck.rotation.z = lerp(this.neck.rotation.z, 0, knelt);
      this.head.rotation.x = 0;
      // arms: flail on the buckle, hang limp while kneeling, one goes out to
      // break the fall (too late), the other trails along the side
      const reach = rp(3.0, 3.5);
      aL.shoulder.rotation.x = lerp(lerp(lerp(aL.shoulder.rotation.x, -0.5 + Math.sin(ct * 7) * 0.2, wob), -0.05 + sway, knelt * (1 - reach)), -2.3, reach);
      aL.shoulder.rotation.z = lerp(lerp(aL.shoulder.rotation.z, 0.35, wob), 0.06, knelt) + reach * 0.2;
      aL.elbow.rotation.x = lerp(lerp(aL.elbow.rotation.x, -0.2, knelt), -0.35, reach);
      aR.shoulder.rotation.x = lerp(lerp(aR.shoulder.rotation.x, -0.2, Math.max(wob, knelt)), 0.25, fall);
      aR.shoulder.rotation.z = lerp(lerp(aR.shoulder.rotation.z, -0.35 * wob - 0.06, Math.max(wob, knelt)), -0.18, fall);
      aR.elbow.rotation.x = lerp(aR.elbow.rotation.x, -0.12, knelt);
      aL.hand.rotation.x = -0.3 * knelt; aR.hand.rotation.x = -0.2 * knelt;
      // the staff slips from the hand and falls flat
      const armW = aR.shoulder.rotation.x + aR.elbow.rotation.x + this.spine.rotation.x + this.hips.rotation.x;
      this.staff.rotation.x = lerp(this.staff.rotation.x, Math.PI / 2 - armW, rp(1.0, 1.7));
    }

    // ---- through the ice (s.drown = seconds): thrashing, gasping, going under
    const dw = s.drown || 0;
    if (dw > 0) {
      const tire = smoothstep(1.5, 4.2, dw);
      const thr = (1 - tire * 0.75);
      for (const [side, sg] of [['L', 1], ['R', -1]]) {
        const leg = this.legs[side];
        const k = Math.sin(dw * 6.5 + sg * 1.6);
        leg.thigh.rotation.x = -0.45 + k * 0.45 * thr;
        leg.thigh.rotation.z = sg * 0.15;
        leg.knee.rotation.x = 0.9 + Math.cos(dw * 6.5 + sg * 1.6) * 0.5 * thr;
        leg.ankle.rotation.x = 0.5;
        const arm = this.arms[side];
        // arms beat down on the water, reach for the edge of the ice
        const ph = dw * (5.5 - tire * 2) + (sg > 0 ? 0 : 2.2);
        arm.shoulder.rotation.x = lerp(-2.4 + Math.sin(ph) * 0.9, -2.9, tire * 0.6);
        arm.shoulder.rotation.z = sg * (0.55 + Math.cos(ph) * 0.35 * thr);
        arm.shoulder.rotation.y = 0;
        arm.elbow.rotation.x = -0.4 - Math.max(0, Math.sin(ph + 0.8)) * 0.9 * thr;
        arm.hand.rotation.x = -0.4;
      }
      this.hips.position.set(Math.sin(dw * 3.1) * 0.04, 0.95, 0);
      this.hips.rotation.set(-0.15 + Math.sin(dw * 2.4) * 0.12 * thr, Math.sin(dw * 1.7) * 0.25 * thr, Math.sin(dw * 3.3) * 0.12 * thr);
      this.spine.rotation.set(-0.1 + Math.sin(dw * 4) * 0.1 * thr, Math.sin(dw * 2.3) * 0.2 * thr, 0);
      // head tips back to keep the mouth above the water
      this.neck.rotation.set(-0.45 - tire * 0.3 + Math.sin(dw * 5) * 0.12 * thr, Math.sin(dw * 2.9) * 0.4 * thr, 0);
      this.head.rotation.x = -0.1;
      this.staff.scale.setScalar(0.001); // lost in the water
    } else this.staff.scale.setScalar(1);

    // ---- climbing over a fallen trunk (s.mantle: 0..1 through the climb)
    const mt = s.mantle === undefined ? -1 : s.mantle;
    if (mt >= 0) {
      const w = Math.sin(Math.PI * clamp(mt, 0, 1));
      const a = smoothstep(0, 0.4, mt) * (1 - smoothstep(0.55, 0.9, mt)); // leading leg up and over
      const b = smoothstep(0.35, 0.65, mt) * (1 - smoothstep(0.78, 1, mt)); // the trailing leg follows
      const lead = this.legs.R, trail = this.legs.L;
      lead.thigh.rotation.x = lerp(lead.thigh.rotation.x, -1.35, a); lead.knee.rotation.x = lerp(lead.knee.rotation.x, 1.75, a); lead.ankle.rotation.x = lerp(lead.ankle.rotation.x, -0.2, a);
      trail.thigh.rotation.x = lerp(trail.thigh.rotation.x, -1.0, b); trail.knee.rotation.x = lerp(trail.knee.rotation.x, 1.65, b); trail.thigh.rotation.z = lerp(trail.thigh.rotation.z, 0.35, b);
      // lean onto the trunk with the free hand on the bark
      this.spine.rotation.x += w * 0.5; this.hips.rotation.x += w * 0.12; this.hips.position.y -= w * 0.1;
      aL.shoulder.rotation.x = lerp(aL.shoulder.rotation.x, -1.15, w); aL.shoulder.rotation.z = lerp(aL.shoulder.rotation.z, 0.25, w); aL.elbow.rotation.x = lerp(aL.elbow.rotation.x, -0.25, w);
      this.neck.rotation.x -= w * 0.25;
    }
    // airborne pose
    if (air) {
      for (const leg of [this.legs.L, this.legs.R]) {
        leg.thigh.rotation.x = lerp(leg.thigh.rotation.x, -0.55, 0.5);
        leg.knee.rotation.x = lerp(leg.knee.rotation.x, 1.0, 0.5);
        leg.ankle.rotation.x = lerp(leg.ankle.rotation.x, 0.3, 0.5);
      }
      aL.shoulder.rotation.z = 0.5;
    }
    if (this.wasAir && !air) { this.land = clamp(-s.landVy * 0.06, 0.1, 0.6); out.push('land'); }
    this.wasAir = air;
    return out;
  }

  footWorld(side, out = new THREE.Vector3()) {
    return this.legs[side].ankle.getWorldPosition(out);
  }
  toeWorld(side, out = new THREE.Vector3()) {
    return this.legs[side].toe.getWorldPosition(out);
  }
}
