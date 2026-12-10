// A living reindeer harnessed to a loaded sled. The deer is a skinned mesh
// on a real skeleton (pelvis, spine, chest, two-piece neck, head, tail and
// four five-bone legs) with shaggy two-tone winter fur, a pale throat mane,
// white socks above big cloven hooves, branching antlers, a Sami-style
// embroidered harness with brass bells. It wanders around the settlement,
// grazes (noses into the snow), watches you when you come close, snorts and
// breathes clouds, and drags the sled behind it, which leaves runner furrows
// and hoof prints in the deep snow.
import * as THREE from 'three';
import { mergeGeometries } from '../lib/BufferGeometryUtils.js';
import { terrainHeight, LAYOUT, openWaterAt, roadDist, WORLD } from './terrain.js?v=1796937818';
import { clamp, lerp, damp, smoothstep, angleDiff, mulberry32 } from './util.js?v=1796937818';

// ---------------------------------------------------------------- skin builder
class Skin {
  constructor(BI) { this.BI = BI; this.pos = []; this.col = []; this.uv = []; this.si = []; this.sw = []; this.idx = []; }
  get count() { return this.pos.length / 3; }
  vert(x, y, z, u, v, w, c) {
    const e = Object.entries(w).map(([b, k]) => [this.BI[b], k]).sort((a, b) => b[1] - a[1]).slice(0, 4);
    const tot = e.reduce((s, a) => s + a[1], 0) || 1;
    this.pos.push(x, y, z); this.uv.push(u, v); this.col.push(c[0], c[1], c[2]);
    for (let i = 0; i < 4; i++) { this.si.push(e[i] ? e[i][0] : 0); this.sw.push(e[i] ? e[i][1] / tot : 0); }
    return this.count - 1;
  }
  // rings: [{ p:[x,y,z], r:[ra,rb], w:{bone:k}, t:[tx,ty,tz] }] (t: tube direction)
  tube(rings, seg, { capStart = false, capEnd = false, cfn = () => [1, 1, 1], jitter = 0, seed = 1, uvs = 3 } = {}) {
    const rnd = mulberry32(seed);
    const base = this.count;
    const T = new THREE.Vector3(), S = new THREE.Vector3(), W2 = new THREE.Vector3();
    let vl = 0;
    rings.forEach((R, j) => {
      T.fromArray(R.t || [0, 1, 0]).normalize();
      S.set(1, 0, 0);
      if (Math.abs(T.x) > 0.9) S.set(0, 0, 1);
      S.addScaledVector(T, -S.dot(T)).normalize();
      W2.crossVectors(S, T);
      if (j > 0) vl += Math.hypot(R.p[0] - rings[j - 1].p[0], R.p[1] - rings[j - 1].p[1], R.p[2] - rings[j - 1].p[2]);
      for (let i = 0; i < seg; i++) {
        const a = (i / seg) * Math.PI * 2;
        const k = 1 + (rnd() - 0.5) * jitter;
        const ca = Math.cos(a) * R.r[0] * k, sa = Math.sin(a) * R.r[1] * k;
        const x = R.p[0] + S.x * ca + W2.x * sa, y = R.p[1] + S.y * ca + W2.y * sa, z = R.p[2] + S.z * ca + W2.z * sa;
        this.vert(x, y, z, (i / seg) * uvs, vl * 2.5, R.w, cfn(x, y, z));
      }
    });
    for (let j = 0; j < rings.length - 1; j++) for (let i = 0; i < seg; i++) {
      const i1 = (i + 1) % seg;
      const a = base + j * seg + i, b = base + j * seg + i1, c = base + (j + 1) * seg + i, d = base + (j + 1) * seg + i1;
      this.idx.push(a, c, b, b, c, d);
    }
    const cap = (j, flip) => {
      const R = rings[j];
      const ci = this.vert(R.p[0], R.p[1], R.p[2], 0.5, 0, R.w, cfn(R.p[0], R.p[1], R.p[2]));
      for (let i = 0; i < seg; i++) {
        const a = base + j * seg + i, b = base + j * seg + (i + 1) % seg;
        if (flip) this.idx.push(ci, a, b); else this.idx.push(ci, b, a);
      }
    };
    if (capStart) cap(0, true);
    if (capEnd) cap(rings.length - 1, false);
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(this.si, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(this.sw, 4));
    g.setIndex(this.idx);
    g.computeVertexNormals();
    return g;
  }
}

// tapered tube along a smooth curve (antler beams and tines, runners)
function taperTube(pts, r0, r1, seg = 10, rad = 6, flat = 1) {
  const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)));
  const g = new THREE.TubeGeometry(curve, seg, 1, rad, false);
  const pos = g.attributes.position, c = new THREE.Vector3(), v = new THREE.Vector3();
  for (let i = 0; i <= seg; i++) {
    curve.getPointAt(i / seg, c);
    const r = lerp(r0, r1, i / seg);
    for (let j = 0; j <= rad; j++) {
      const k = i * (rad + 1) + j;
      v.fromBufferAttribute(pos, k).sub(c);
      v.x *= flat;
      pos.setXYZ(k, c.x + v.x * r, c.y + v.y * r, c.z + v.z * r);
    }
  }
  g.computeVertexNormals();
  return g;
}

// short, dense winter hair: fine light strands over a mid tone
function furTexture() {
  const S = 128, cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const g = cv.getContext('2d');
  g.fillStyle = '#cfcfcf'; g.fillRect(0, 0, S, S);
  const rnd = mulberry32(404);
  for (let i = 0; i < 900; i++) {
    const x = rnd() * S, y = rnd() * S, l = 3 + rnd() * 7, v = 150 + Math.floor(rnd() * 105);
    g.strokeStyle = `rgb(${v},${v},${v})`;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + (rnd() - 0.5) * 2, y + l); g.stroke();
  }
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.NearestFilter;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const mix3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

export class Reindeer {
  constructor(T, physics, deep) {
    this.physics = physics; this.deep = deep;
    const root = new THREE.Group();
    root.rotation.order = 'YXZ';
    this.root = root;
    const L = (o) => new THREE.MeshLambertMaterial(o);
    const M = {
      fur: L({ map: furTexture(), vertexColors: true }),
      hoof: L({ color: '#2a2420' }),
      nose: L({ color: '#3a3330' }),
      eye: L({ color: '#0a0909' }),
      antler: L({ color: '#a8927a' }),
      red: L({ map: T.fabric, color: '#b0402c' }),
      blue: L({ map: T.fabric, color: '#34558f' }),
      gold: L({ color: '#d8a640' }),
      brass: L({ color: '#c9973a', emissive: '#3a2408' }),
      leather: L({ map: T.leather, color: '#8a6a52' }),
      wood: L({ map: T.log, color: '#b89a7a' }),
      dark: L({ map: T.log, color: '#6e5a48' }),
      canvas: L({ map: T.fabric, color: '#c2ae90' }),
      blanket: L({ map: T.blanket, color: '#c9c3c0' }),
      pelt: L({ map: T.fur, color: '#a68c74' }),
      metal: L({ color: '#7d858f' }),
      snow: L({ map: T.snow, color: '#eef3f8' }),
      rope: L({ color: '#9c8a6a' }),
      lamp: L({ color: '#ffd08a', emissive: '#ff9a3c', emissiveIntensity: 1.3 }),
    };
    this.M = M;

    // ---------------- skeleton (rest pose: standing, facing +z)
    const bones = [], BI = {}, B = {};
    const W = {};
    const bone = (name, parent, wx, wy, wz) => {
      const b = new THREE.Bone(); b.name = name;
      const pw = parent === root ? [0, 0, 0] : W[parent.name];
      b.position.set(wx - pw[0], wy - pw[1], wz - pw[2]);
      parent.add(b); W[name] = [wx, wy, wz]; BI[name] = bones.length; bones.push(b); B[name] = b;
      return b;
    };
    bone('pelvis', root, 0, 1.0, -0.45);
    bone('spine', B.pelvis, 0, 1.0, 0.0);
    bone('chest', B.spine, 0, 1.03, 0.42);
    bone('neck', B.chest, 0, 1.15, 0.62);
    bone('neck2', B.neck, 0, 1.38, 0.78);
    bone('head', B.neck2, 0, 1.6, 0.9);
    bone('tail', B.pelvis, 0, 1.08, -0.8);
    this.legs = {};
    for (const [side, sx] of [['L', 1], ['R', -1]]) {
      const f = (n) => n + 'F' + side, h = (n) => n + 'H' + side;
      bone(f('shoulder'), B.chest, 0.15 * sx, 1.0, 0.47);
      bone(f('elbow'), B[f('shoulder')], 0.15 * sx, 0.74, 0.41);
      bone(f('knee'), B[f('elbow')], 0.14 * sx, 0.42, 0.46);
      bone(f('fetlock'), B[f('knee')], 0.14 * sx, 0.12, 0.46);
      bone(f('hoof'), B[f('fetlock')], 0.14 * sx, 0.045, 0.5);
      bone(h('hip'), B.pelvis, 0.14 * sx, 1.0, -0.52);
      bone(h('stifle'), B[h('hip')], 0.14 * sx, 0.7, -0.4);
      bone(h('hock'), B[h('stifle')], 0.14 * sx, 0.43, -0.61);
      bone(h('fetlock'), B[h('hock')], 0.14 * sx, 0.11, -0.57);
      bone(h('hoof'), B[h('fetlock')], 0.14 * sx, 0.045, -0.53);
      this.legs['F' + side] = { a: B[f('shoulder')], b: B[f('elbow')], c: B[f('knee')], d: B[f('fetlock')], e: B[f('hoof')], front: true };
      this.legs['H' + side] = { a: B[h('hip')], b: B[h('stifle')], c: B[h('hock')], d: B[h('fetlock')], e: B[h('hoof')], front: false };
    }
    this.B = B;
    root.updateMatrixWorld(true);

    // ---------------- fur colouring (rest-pose world space)
    const BROWN = [0.3, 0.21, 0.15], DARK = [0.1, 0.075, 0.06], CREAM = [0.78, 0.72, 0.6], BELLY = [0.48, 0.4, 0.31];
    const furCol = (x, y, z) => {
      let c = BROWN;
      // darker saddle along the back, lighter flanks
      c = mix3(c, [0.2, 0.14, 0.1], smoothstep(1.12, 1.26, y) * (1 - smoothstep(0.55, 0.7, z)));
      c = mix3(c, BELLY, 1 - smoothstep(0.7, 0.84, y));
      c = mix3(c, CREAM, smoothstep(0.5, 0.72, z) * smoothstep(0.95, 1.15, y)); // pale neck
      c = mix3(c, CREAM, smoothstep(-0.66, -0.8, z) * smoothstep(0.75, 0.95, y)); // white rump
      c = mix3(c, DARK, 1 - smoothstep(0.55, 0.7, y)); // dark legs
      c = mix3(c, CREAM, smoothstep(0.06, 0.1, y) * (1 - smoothstep(0.14, 0.19, y))); // white socks
      if (z > 0.86 && y > 1.35) c = mix3([0.32, 0.24, 0.18], [0.16, 0.13, 0.12], smoothstep(1.05, 1.28, z)); // head, darker muzzle
      const n = 0.92 + 0.16 * Math.sin(x * 61 + y * 47) * Math.sin(z * 53 + x * 13);
      return [c[0] * n, c[1] * n, c[2] * n];
    };
    const sk = new Skin(BI), hoofSk = new Skin(BI);
    const R = (p, r, w, t) => ({ p, r, w, t });
    // body: rump -> chest, rings across the long axis
    const bodyW = (z) => {
      if (z < -0.35) return { pelvis: 1 };
      if (z < 0.05) { const t = (z + 0.35) / 0.4; return { pelvis: 1 - t, spine: t }; }
      if (z < 0.4) { const t = (z - 0.05) / 0.35; return { spine: 1 - t, chest: t }; }
      return { chest: 1 };
    };
    const body = [
      [-0.84, 1.0, 0.06, 0.07], [-0.8, 1.0, 0.15, 0.17], [-0.7, 1.01, 0.21, 0.24], [-0.52, 1.0, 0.235, 0.27],
      [-0.3, 0.98, 0.24, 0.275], [-0.05, 0.97, 0.255, 0.285], [0.2, 0.99, 0.26, 0.3], [0.42, 1.02, 0.245, 0.31],
      [0.58, 1.06, 0.2, 0.27],
    ].map(([z, y, rx, ry]) => R([0, y, z], [rx, ry], bodyW(z), [0, 0, 1]));
    sk.tube(body, 20, { capStart: true, cfn: furCol, jitter: 0.05, seed: 3 });
    // neck rising forward from the chest into the head
    sk.tube([
      R([0, 1.04, 0.5], [0.2, 0.25], { chest: 1 }, [0, 0.45, 0.89]),
      R([0, 1.14, 0.62], [0.17, 0.21], { chest: 0.4, neck: 0.6 }, [0, 0.6, 0.8]),
      R([0, 1.27, 0.7], [0.14, 0.17], { neck: 1 }, [0, 0.75, 0.66]),
      R([0, 1.39, 0.78], [0.12, 0.14], { neck: 0.5, neck2: 0.5 }, [0, 0.8, 0.6]),
      R([0, 1.5, 0.84], [0.105, 0.12], { neck2: 1 }, [0, 0.8, 0.6]),
      R([0, 1.6, 0.89], [0.1, 0.11], { neck2: 0.4, head: 0.6 }, [0, 0.5, 0.86]),
    ], 16, { cfn: furCol, jitter: 0.06, seed: 5 });
    // shaggy pale mane hanging under the throat
    sk.tube([
      R([0, 0.98, 0.62], [0.15, 0.17], { chest: 1 }, [0, 0.4, 0.92]),
      R([0, 1.04, 0.74], [0.16, 0.2], { chest: 0.5, neck: 0.5 }, [0, 0.55, 0.83]),
      R([0, 1.16, 0.83], [0.14, 0.18], { neck: 1 }, [0, 0.7, 0.71]),
      R([0, 1.3, 0.88], [0.11, 0.13], { neck: 0.5, neck2: 0.5 }, [0, 0.8, 0.6]),
      R([0, 1.42, 0.9], [0.07, 0.08], { neck2: 1 }, [0, 0.8, 0.6]),
    ], 18, { cfn: () => [0.82, 0.78, 0.68], jitter: 0.16, seed: 9 });
    // head: skull to the broad, furred muzzle
    sk.tube([
      R([0, 1.66, 0.84], [0.07, 0.07], { head: 1 }, [0, -0.25, 0.97]),
      R([0, 1.68, 0.9], [0.1, 0.105], { head: 1 }, [0, -0.25, 0.97]),
      R([0, 1.665, 0.98], [0.098, 0.1], { head: 1 }, [0, -0.3, 0.95]),
      R([0, 1.63, 1.07], [0.085, 0.085], { head: 1 }, [0, -0.35, 0.94]),
      R([0, 1.59, 1.16], [0.075, 0.075], { head: 1 }, [0, -0.35, 0.94]),
      R([0, 1.56, 1.24], [0.072, 0.07], { head: 1 }, [0, -0.3, 0.95]),
      R([0, 1.54, 1.29], [0.06, 0.055], { head: 1 }, [0, -0.2, 0.98]),
    ], 14, { capStart: true, capEnd: true, cfn: furCol, jitter: 0.03, seed: 11 });
    // legs: rings along each bone chain, blended at the joints
    const legRadii = {
      F: [[0.09, 0.13], [0.062, 0.08], [0.042, 0.048], [0.035, 0.04], [0.04, 0.046]],
      H: [[0.11, 0.17], [0.078, 0.105], [0.036, 0.052], [0.034, 0.04], [0.04, 0.046]],
    };
    const v3 = (a) => new THREE.Vector3(...a);
    for (const side of ['L', 'R']) for (const fh of ['F', 'H']) {
      const names = fh === 'F' ? ['shoulder', 'elbow', 'knee', 'fetlock', 'hoof'] : ['hip', 'stifle', 'hock', 'fetlock', 'hoof'];
      const nm = names.map((n) => n + fh + side);
      const rings = [];
      const rad = legRadii[fh];
      for (let k = 0; k < 4; k++) {
        const A = v3(W[nm[k]]), Bp = v3(W[nm[k + 1]]);
        const t = Bp.clone().sub(A);
        const steps = k === 0 ? [0.25, 0.5, 0.75] : [0, 0.35, 0.7];
        for (const f of steps) {
          const p = A.clone().lerp(Bp, f);
          const w = { [nm[k]]: 1 };
          if (k > 0 && f < 0.2) { w[nm[k - 1]] = 0.6; }
          if (f > 0.65) w[nm[k + 1]] = (f - 0.65) * 1.2;
          const r = [lerp(rad[k][0], rad[k + 1][0], f), lerp(rad[k][1], rad[k + 1][1], f)];
          rings.push(R(p.toArray(), r, w, t.toArray()));
        }
      }
      // top ring buried in the body
      const top = v3(W[nm[0]]);
      rings.unshift(R([top.x * 0.8, top.y + 0.08, top.z], [rad[0][0] * 1.1, rad[0][1] * 1.1], fh === 'F' ? { chest: 0.7, [nm[0]]: 0.3 } : { pelvis: 0.7, [nm[0]]: 0.3 }, [0, -1, 0]));
      const hp = v3(W[nm[4]]);
      rings.push(R([hp.x, hp.y + 0.03, hp.z], [0.04, 0.045], { [nm[3]]: 0.4, [nm[4]]: 0.6 }, [0, -1, 0.3]));
      sk.tube(rings, 10, { cfn: furCol, jitter: 0.04, seed: 17 + rings.length });
      // big cloven hoof
      hoofSk.tube([
        R([hp.x, hp.y + 0.035, hp.z - 0.005], [0.042, 0.048], { [nm[4]]: 1 }, [0, -1, 0.25]),
        R([hp.x, hp.y - 0.005, hp.z + 0.008], [0.055, 0.066], { [nm[4]]: 1 }, [0, -1, 0.25]),
        R([hp.x, hp.y - 0.04, hp.z + 0.018], [0.062, 0.074], { [nm[4]]: 1 }, [0, -1, 0.15]),
      ], 10, { capStart: true, capEnd: true });
    }

    const skeleton = new THREE.Skeleton(bones);
    this.skinned = [];
    for (const [g, mat] of [[sk, M.fur], [hoofSk, M.hoof]]) {
      const m = new THREE.SkinnedMesh(g.build(), mat);
      m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false;
      root.add(m); m.bind(skeleton);
      this.skinned.push(m);
    }

    // ---------------- rigid details on the bones
    const mesh = (geo, mat, parent, x = 0, y = 0, z = 0) => {
      const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z);
      m.castShadow = true; m.receiveShadow = true; parent.add(m); return m;
    };
    const local = (bn, wx, wy, wz) => { const w = W[bn]; return [wx - w[0], wy - w[1], wz - w[2]]; };
    const H = B.head;
    // eyes, nose, nostrils
    for (const s of [1, -1]) {
      mesh(new THREE.SphereGeometry(0.017, 6, 5), M.eye, H, ...local('head', s * 0.082, 1.69, 0.98));
      mesh(new THREE.SphereGeometry(0.012, 5, 4), M.eye, H, ...local('head', s * 0.028, 1.535, 1.33));
    }
    const nose = mesh(new THREE.SphereGeometry(0.045, 8, 6), M.nose, H, ...local('head', 0, 1.55, 1.3));
    nose.scale.set(1.15, 0.8, 0.6);
    // ears on their own pivots (they flick)
    this.ears = [];
    for (const s of [1, -1]) {
      const p = new THREE.Group();
      p.position.set(...local('head', s * 0.07, 1.74, 0.88));
      H.add(p);
      const ear = mesh(new THREE.ConeGeometry(0.045, 0.17, 6), M.fur, p, s * 0.07, 0.03, 0);
      ear.rotation.z = -s * 1.15;
      ear.scale.z = 0.45;
      const g = ear.geometry; const n = g.attributes.position.count;
      g.setAttribute('color', new THREE.Float32BufferAttribute(new Array(n * 3).fill(0.22), 3));
      this.ears.push({ p, s, t: Math.random() * 4 });
    }
    // antlers: two great beams sweeping back and up, curving forward, with tines and a brow shovel
    const antler = [];
    for (const s of [1, -1]) {
      const X = (x) => x * s;
      antler.push(taperTube([[X(0.05), 0, 0], [X(0.18), 0.18, -0.12], [X(0.34), 0.42, -0.18], [X(0.44), 0.68, -0.08], [X(0.42), 0.88, 0.1], [X(0.32), 1.0, 0.24]], 0.042, 0.014, 16, 6));
      antler.push(taperTube([[X(0.08), 0.04, -0.02], [X(0.1), 0.1, 0.12], [X(0.06), 0.06, 0.26], [X(0.03), -0.02, 0.32]], 0.02, 0.008, 8, 5, 0.45)); // brow shovel
      antler.push(taperTube([[X(0.16), 0.16, -0.1], [X(0.2), 0.32, 0.04], [X(0.18), 0.44, 0.16]], 0.017, 0.006, 8, 5)); // bez tine
      antler.push(taperTube([[X(0.36), 0.48, -0.17], [X(0.5), 0.6, -0.26], [X(0.58), 0.7, -0.28]], 0.016, 0.006, 8, 5)); // back tine
      antler.push(taperTube([[X(0.43), 0.75, -0.04], [X(0.56), 0.86, 0.0], [X(0.62), 0.98, 0.04]], 0.013, 0.005, 8, 5));
      antler.push(taperTube([[X(0.41), 0.9, 0.12], [X(0.48), 1.04, 0.14], [X(0.5), 1.14, 0.12]], 0.012, 0.004, 8, 5));
      antler.push(taperTube([[X(0.36), 0.97, 0.2], [X(0.38), 1.1, 0.3], [X(0.34), 1.18, 0.34]], 0.011, 0.004, 8, 5));
    }
    const ant = mesh(mergeGeometries(antler), M.antler, H, ...local('head', 0, 1.74, 0.86));
    ant.rotation.x = -0.15;
    // tail
    mesh(new THREE.ConeGeometry(0.05, 0.14, 6), M.snow, B.tail, 0, -0.03, -0.03).rotation.x = -2.4;
    this.tailMesh = B.tail;

    // Sami harness: embroidered collar with bells, back pad, belly girth
    const collar = mesh(new THREE.TorusGeometry(0.205, 0.04, 6, 18), M.red, B.chest, ...local('chest', 0, 1.1, 0.6));
    collar.rotation.x = -0.5; collar.scale.set(1.0, 1.22, 1);
    const trim = mesh(new THREE.TorusGeometry(0.212, 0.014, 4, 18), M.gold, B.chest, ...local('chest', 0, 1.1, 0.6));
    trim.rotation.copy(collar.rotation); trim.scale.copy(collar.scale);
    this.bells = [];
    for (let i = 0; i < 5; i++) {
      const a = (i - 2) * 0.42;
      const bp = new THREE.Group();
      bp.position.set(...local('chest', Math.sin(a) * 0.17, 0.95 + Math.abs(a) * 0.12, 0.74 - Math.abs(a) * 0.06));
      B.chest.add(bp);
      mesh(new THREE.SphereGeometry(0.03, 7, 5), M.brass, bp, 0, -0.04, 0);
      mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.04, 3), M.leather, bp, 0, -0.01, 0);
      this.bells.push(bp);
    }
    const pad = mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.46, 14, 1, true, -1.1, 2.2), M.blue, B.spine, ...local('spine', 0, 0.98, 0.18));
    pad.rotation.set(Math.PI / 2, 0, 0); pad.rotation.order = 'XZY'; pad.rotation.z = Math.PI; pad.scale.set(0.95, 1, 1.05);
    pad.rotation.set(-Math.PI / 2, 0, 0);
    const padT = mesh(new THREE.CylinderGeometry(0.31, 0.31, 0.05, 14, 1, true, -1.1, 2.2), M.red, B.spine, ...local('spine', 0, 0.98, 0.18 - 0.23));
    padT.rotation.copy(pad.rotation);
    const padT2 = mesh(new THREE.CylinderGeometry(0.31, 0.31, 0.05, 14, 1, true, -1.1, 2.2), M.gold, B.spine, ...local('spine', 0, 0.98, 0.18 + 0.23));
    padT2.rotation.copy(pad.rotation);
    const girth = mesh(new THREE.TorusGeometry(0.29, 0.022, 5, 18), M.leather, B.spine, ...local('spine', 0, 0.98, 0.05));
    girth.scale.set(0.95, 1.06, 1);
    this.hitch = {};
    for (const s of [1, -1]) {
      const o = new THREE.Object3D(); o.position.set(...local('spine', s * 0.26, 0.82, 0.05)); B.spine.add(o); this.hitch[s] = o;
    }
    // snow dusting along the back
    const sb = mesh(new THREE.SphereGeometry(1, 10, 4, 0, Math.PI * 2, 0, Math.PI / 2), M.snow, B.pelvis, ...local('pelvis', 0, 1.24, -0.48));
    sb.scale.set(0.15, 0.03, 0.26);
    this.mouth = new THREE.Object3D(); this.mouth.position.set(...local('head', 0, 1.54, 1.34)); H.add(this.mouth);

    // ---------------- sled
    this.sled = this.buildSled(M);
    this.ropes = [1, -1].map(() => {
      const r = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 1, 4), M.leather);
      r.castShadow = true;
      return r;
    });
    this.group = new THREE.Group();
    this.group.add(root, this.sled.root, ...this.ropes);

    // ---------------- behaviour state
    const home = LAYOUT.deer;
    this.home = new THREE.Vector2(home.x, home.z);
    this.home0 = this.home.clone();
    this.pos = new THREE.Vector2(home.x + 1.1, home.z + 1.0);
    this.heading = 2.5;
    this.speed = 0; this.phase = 0;
    this.state = 'graze'; this.stateT = 6;
    this.target = new THREE.Vector2();
    this.grazeW = 1; this.lookW = 0; this.lookYaw = 0; this.breathT = 1.5; this.bellT = 0; this.snortT = 8;
    this.prevContact = {};
    const fwd = new THREE.Vector2(Math.sin(this.heading), Math.cos(this.heading));
    this.sf = this.pos.clone().addScaledVector(fwd, -1.85);
    this.sr = this.sf.clone().addScaledVector(fwd, -2.2);
    this.lastRunner = null;
    this.scripted = null;
    // tethering post by the cabin, and the lead rope to the halter
    const post = new THREE.Group();
    const wood = new THREE.MeshLambertMaterial({ map: T.log, color: '#a08672' });
    const pm = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 1.5, 9), wood);
    pm.position.y = 0.6; pm.castShadow = true; post.add(pm);
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.1, 9, 5, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshLambertMaterial({ color: '#e8eef5' }));
    cap.position.y = 1.35; cap.scale.y = 0.5; post.add(cap);
    const ringM = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.012, 5, 10), new THREE.MeshLambertMaterial({ color: '#5a5a60' }));
    ringM.position.set(0.08, 1.1, 0); ringM.rotation.y = Math.PI / 2; post.add(ringM);
    post.position.set(home.x, terrainHeight(home.x, home.z) - 0.1, home.z);
    this.post = post;
    this.postTop = new THREE.Vector3(home.x + 0.08, post.position.y + 1.1, home.z);
    physics.addCircle(home.x, home.z, 0.14);
    this.lead = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 1, 4), M.leather);
    this.group.add(post, this.lead);
    this.colBody = physics.addDynamicBox(0, 0, 0.32, 0.9, 0, -100, 100);
    this.colSled = physics.addDynamicBox(0, 0, 0.45, 1.15, 0, -100, 100);
    this.interact = { id: 'deer', label: 'Pat the reindeer', pos: new THREE.Vector3(), radius: 2.1 };
    // the sled can be driven: stand on the runners, hold the bow, shake the reins
    this.sledInteract = { id: 'sled', label: 'Stand on the sled and take the reins', pos: new THREE.Vector3(), radius: 1.9 };
    this.driven = false; this.free = false; // free: parked away from the post, no lead rope
    this.drive = { thr: 0, steer: 0, brake: false };
    this.bumpT = 0; this.vel = new THREE.Vector2();
    this.place(0.016);
  }

  buildSled(M) {
    const root = new THREE.Group();
    const mesh = (geo, mat, x = 0, y = 0, z = 0, parent = root) => {
      const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; parent.add(m); return m;
    };
    const box = (w, h, d, mat, x, y, z) => mesh(new THREE.BoxGeometry(w, h, d), mat, x, y, z);
    for (const s of [1, -1]) {
      const X = 0.36 * s;
      // curved runner with an upswept nose
      mesh(taperTube([[X, 0.04, -1.15], [X, 0.025, -0.7], [X, 0.025, 0.4], [X, 0.07, 0.85], [X, 0.26, 1.13], [X, 0.44, 1.1], [X, 0.48, 0.98]], 0.032, 0.026, 26, 5), M.dark);
      // stanchions and the side rail
      for (const z of [-0.88, -0.32, 0.24, 0.72]) box(0.05, 0.32, 0.05, M.wood, X * 0.96, 0.2, z).rotation.z = -s * 0.08;
      box(0.045, 0.045, 1.95, M.wood, 0.42 * s, 0.53, -0.05);
      for (const z of [-0.88, -0.32, 0.24, 0.72]) box(0.035, 0.18, 0.035, M.wood, 0.41 * s, 0.44, z);
    }
    for (const z of [-0.88, -0.32, 0.24, 0.72]) box(0.78, 0.04, 0.06, M.dark, 0, 0.33, z);
    for (let i = 0; i < 10; i++) box(0.8, 0.028, 0.17, M.wood, 0, 0.365, -1.0 + i * 0.2).rotation.z = (i % 3 - 1) * 0.01;
    // footboards on the runner tails, where the driver stands
    for (const s of [1, -1]) { box(0.16, 0.03, 0.42, M.wood, 0.36 * s, 0.07, -1.28); mesh(taperTube([[0.36 * s, 0.04, -1.15], [0.36 * s, 0.05, -1.5]], 0.028, 0.024, 4, 5), M.dark); }
    // driving bow: the bar the driver holds on to
    mesh(taperTube([[-0.38, 0.62, -1.08], [-0.36, 1.05, -1.2], [0, 1.12, -1.22], [0.36, 1.05, -1.2], [0.38, 0.62, -1.08]], 0.02, 0.02, 14, 5), M.dark);
    // bent-wood backrest
    mesh(taperTube([[-0.4, 0.37, -1.02], [-0.36, 0.78, -1.08], [0, 0.92, -1.1], [0.36, 0.78, -1.08], [0.4, 0.37, -1.02]], 0.025, 0.025, 18, 5), M.dark);
    for (const x of [-0.18, 0, 0.18]) box(0.03, 0.42, 0.03, M.wood, x, 0.62, -1.08);
    // cargo: reindeer pelt over a blanket, sacks, a banded chest, firewood, rope
    const pelt = box(0.74, 0.07, 1.0, M.pelt, 0, 0.42, -0.5); pelt.rotation.z = 0.02;
    box(0.66, 0.06, 0.5, M.blanket, 0.02, 0.47, -0.75);
    for (const [x, z, s] of [[-0.16, -0.15, 1], [0.18, -0.05, 0.85]]) {
      const sack = mesh(new THREE.SphereGeometry(0.2, 9, 7), M.canvas, x, 0.55, z);
      sack.scale.set(0.85 * s, 0.8 * s, 1.1 * s);
      mesh(new THREE.CylinderGeometry(0.035, 0.05, 0.08, 6), M.rope, x, 0.55 + 0.17 * s, z);
    }
    box(0.46, 0.3, 0.34, M.wood, 0, 0.53, 0.38);
    for (const z of [0.25, 0.51]) box(0.47, 0.31, 0.025, M.metal, 0, 0.53, z);
    box(0.48, 0.05, 0.36, M.snow, 0, 0.705, 0.38);
    for (let i = 0; i < 5; i++) {
      const lg = mesh(new THREE.CylinderGeometry(0.045, 0.05, 0.62, 6), M.dark, -0.1 + (i % 3) * 0.1, 0.44 + Math.floor(i / 3) * 0.09, 0.82);
      lg.rotation.x = Math.PI / 2;
    }
    const rope = mesh(new THREE.TorusGeometry(0.1, 0.022, 5, 12), M.rope, 0.27, 0.5, -0.4); rope.rotation.y = Math.PI / 2;
    box(0.7, 0.05, 0.4, M.snow, 0, 0.5, -0.55);
    // lantern on a crook at the front
    const pole = box(0.03, 0.9, 0.03, M.dark, -0.4, 0.95, 0.85);
    pole.rotation.x = 0.1;
    box(0.2, 0.025, 0.025, M.dark, -0.4, 1.38, 0.92);
    const lan = new THREE.Group(); lan.position.set(-0.4, 1.36, 1.0); root.add(lan);
    mesh(new THREE.BoxGeometry(0.08, 0.11, 0.08), M.lamp, 0, -0.1, 0, lan);
    mesh(new THREE.ConeGeometry(0.065, 0.06, 4), M.metal, 0, -0.02, 0, lan).rotation.y = Math.PI / 4;
    this.sledLantern = lan;
    const front = [1, -1].map((s) => { const o = new THREE.Object3D(); o.position.set(0.3 * s, 0.38, 1.05); root.add(o); return o; });
    return { root, front };
  }

  // ------------------------------------------------------------- behaviour
  pickTarget() {
    for (let k = 0; k < 12; k++) {
      const a = Math.random() * Math.PI * 2, r = 0.6 + Math.random() * 1.5; // on its tether
      const x = this.home.x + Math.cos(a) * r, z = this.home.y + Math.sin(a) * r;
      const from = new THREE.Vector3(this.pos.x, terrainHeight(this.pos.x, this.pos.y) + 1, this.pos.y);
      const to = new THREE.Vector3(x, terrainHeight(x, z) + 1, z);
      if (this.physics.blocked(x, to.y, z, 1.2, false)) continue;
      this.colBody.enabled = this.colSled.enabled = false;
      const f = this.physics.cast(from, to, 0.6, false);
      this.colBody.enabled = this.colSled.enabled = true;
      if (f < 0.98) continue;
      this.target.set(x, z);
      return true;
    }
    return false;
  }

  // put the deer (and its sled, trailing straight behind) somewhere at once
  teleport(x, z, heading) {
    this.pos.set(x, z); this.heading = heading; this.speed = 0;
    const fwd = new THREE.Vector2(Math.sin(heading), Math.cos(heading));
    this.sf.copy(this.pos).addScaledVector(fwd, -1.85);
    this.sr.copy(this.sf).addScaledVector(fwd, -2.2);
    this.lastRunner = null;
  }
  goHome() {
    this.scripted = null; this.driven = false; this.free = false; this.home.copy(this.home0);
    this.teleport(this.home.x + 1.1, this.home.y + 1.0, 2.5);
    this.state = 'graze'; this.stateT = 6;
  }

  // the rider's spot on the footboards, behind the bow
  riderSpot(out = new THREE.Vector3()) {
    const dir = this.sf.clone().sub(this.sr).normalize();
    const x = this.sr.x - dir.x * 0.18, z = this.sr.y - dir.y * 0.18;
    return out.set(x, terrainHeight(x, z) + 0.2, z);
  }
  sledHeading() { const d = this.sf.clone().sub(this.sr); return Math.atan2(d.x, d.y); }
  // where to step off: beside the sled, clear of anything solid
  dismountSpot() {
    const h = this.sledHeading(), mid = this.sf.clone().add(this.sr).multiplyScalar(0.5);
    this.colBody.enabled = this.colSled.enabled = false;
    let best = null;
    for (const side of [1, -1, 2, -2]) for (const along of [0, -1.2, 1.2, -2.2]) {
      const k = Math.sign(side) * (Math.abs(side) === 1 ? 1.3 : 2.2);
      const x = mid.x - Math.cos(h) * k + Math.sin(h) * along, z = mid.y + Math.sin(h) * k + Math.cos(h) * along;
      if (!this.physics.blocked(x, terrainHeight(x, z) + 0.6, z, 0.4, false) && !openWaterAt(x, z, -1)) { best = [x, z]; break; }
    }
    this.colBody.enabled = this.colSled.enabled = true;
    return best || [mid.x, mid.y];
  }
  park() {
    this.driven = false; this.speed = 0;
    const atHome = this.pos.distanceTo(this.home0) < 14;
    this.free = !atHome;
    this.home.copy(atHome ? this.home0 : this.pos);
    this.state = 'idle'; this.stateT = 3;
  }

  driveStep(dt, audio, atmo) {
    const D = this.drive, maxF = 8.2, maxR = 1.4;
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    const x0 = this.pos.x, z0 = this.pos.y;
    const h0 = terrainHeight(x0, z0), grade = (terrainHeight(x0 + fx * 1.6, z0 + fz * 1.6) - h0) / 1.6;
    let target = D.thr > 0 ? D.thr * maxF : D.thr < 0 ? D.thr * maxR : 0;
    // uphill the deer labours, downhill the sled runs on; the old roads are packed and quick
    target *= target > 0 ? (grade > 0 ? 1 - clamp(grade, 0, 0.75) * 0.9 : 1 + clamp(-grade, 0, 0.4) * 0.25) : 1;
    if (roadDist(x0, z0) < 4) target *= 1.15;
    const rate = D.brake ? 4 : target > this.speed + 0.05 ? 1.1 : target < this.speed - 0.05 && D.thr <= 0 ? 1.0 : 1.6;
    this.speed = damp(this.speed, D.brake ? 0 : target, rate, dt);
    // the faster, the wider the turn
    const sp = Math.abs(this.speed), turn = lerp(1.5, 0.55, clamp(sp / maxF, 0, 1)) * (0.35 + 0.65 * clamp(sp / 1.2, 0, 1));
    this.heading -= D.steer * turn * dt * (this.speed < -0.05 ? -1 : 1);
    const nfx = Math.sin(this.heading), nfz = Math.cos(this.heading);
    const want = new THREE.Vector2(x0 + nfx * this.speed * dt, z0 + nfz * this.speed * dt);
    // collide with the world (but not with ourselves), refuse black water and the edge of the land
    this.colBody.enabled = this.colSled.enabled = false;
    const p3 = new THREE.Vector3(want.x, terrainHeight(want.x, want.y), want.y);
    this.physics.resolve(p3, 0.55, 1.8, 0);
    // the sled must fit too: test its middle where it will be
    const sm = new THREE.Vector3((this.sf.x + this.sr.x) / 2 + (p3.x - x0), 0, (this.sf.y + this.sr.y) / 2 + (p3.z - z0));
    sm.y = terrainHeight(sm.x, sm.z);
    const smx = sm.x, smz = sm.z;
    this.physics.resolve(sm, 0.5, 1.8, 0);
    p3.x += (sm.x - smx) * 0.6; p3.z += (sm.z - smz) * 0.6;
    this.colBody.enabled = this.colSled.enabled = true;
    if (openWaterAt(p3.x, p3.z, -2) || p3.x < WORLD.x0 + 32 || p3.x > WORLD.x1 - 32 || p3.z < WORLD.z0 + 32 || p3.z > WORLD.z1 - 32) { p3.x = x0; p3.z = z0; }
    const moved = Math.hypot(p3.x - x0, p3.z - z0), expect = Math.abs(this.speed) * dt;
    this.bumpT -= dt;
    if (expect > 0.02 && moved < expect * 0.45) {
      // ran into something: stop hard, a thud, the bells jangle
      if (sp > 2.2 && this.bumpT <= 0) { audio.thud?.(clamp(sp / 8, 0.2, 0.8)); audio.bell(0.7); audio.snort(0.5); this.bumpT = 0.8; this.bumped = clamp(sp / 8, 0.2, 1); }
      this.speed *= 0.25;
    }
    this.vel.set((p3.x - x0) / Math.max(dt, 1e-4), (p3.z - z0) / Math.max(dt, 1e-4));
    this.pos.set(p3.x, p3.z);
    this.state = Math.abs(this.speed) > 0.08 ? 'walk' : 'idle';
    this.grazeW = damp(this.grazeW, 0, 4, dt);
    this.lookW = damp(this.lookW, 0, 4, dt);
    this.lookYaw = damp(this.lookYaw, clamp(-D.steer * 0.6, -0.6, 0.6), 4, dt);
    this.phase += Math.abs(this.speed) * dt * (this.speed > 4 ? 1.9 : 2.6) * (this.speed < 0 ? -1 : 1);
    // hooves and runners
    if (this.hoofQueue) { if (sp > 0.3) audio.hoof(clamp(0.12 + sp * 0.04, 0, 0.45)); this.hoofQueue = 0; }
    audio.runner?.(clamp(sp / 7, 0, 1));
    if (sp > 5 && Math.random() < dt * sp * 0.5) atmo.puff?.(new THREE.Vector3(this.sr.x, terrainHeight(this.sr.x, this.sr.y), this.sr.y), 0.6);
  }

  update(dt, t, player, audio, atmo) {
    if (this.driven) {
      this.driveStep(dt, audio, atmo);
      this.place(dt, t);
      this.animate(dt, t);
      this.dragSled(dt);
      this.lead.visible = false;
      this.bellT -= dt * (0.3 + Math.abs(this.speed) * 1.5);
      if (this.bellT <= 0) { this.bellT = 0.25 + Math.random() * 0.5; audio.bell(0.25 + clamp(Math.abs(this.speed) / 8, 0, 0.4)); }
      this.breathT -= dt * (1 + Math.abs(this.speed) * 0.25);
      if (this.breathT <= 0) { this.breathT = 1.6 + Math.random(); const m = this.mouth.getWorldPosition(new THREE.Vector3()); atmo.breath(m, new THREE.Vector3(Math.sin(this.heading), -0.3, Math.cos(this.heading)), 1.2); }
      this.interact.pos.set(this.pos.x, this.root.position.y + 1.0, this.pos.y);
      return;
    }
    audio.runner?.(0);
    const toP = new THREE.Vector2(player.x - this.pos.x, player.z - this.pos.y);
    const pd = this.scripted ? 99 : toP.length();
    this.stateT -= dt;
    // scripted: led on a halter toward a moving target (the rescue)
    if (this.scripted) { this.state = 'walk'; this.stateT = 99; this.target.copy(this.scripted.target); }
    // decisions
    if (this.scripted) { /* led */ } else if (pd < 4.5 && this.state !== 'watch') { this.state = 'watch'; this.stateT = 3 + Math.random() * 3; }
    if (this.stateT <= 0) {
      if (this.state === 'walk' || this.state === 'watch' || Math.random() < 0.4) {
        this.state = Math.random() < 0.6 ? 'graze' : 'idle';
        this.stateT = this.state === 'graze' ? 5 + Math.random() * 8 : 3 + Math.random() * 4;
      } else if (this.pickTarget()) { this.state = 'walk'; this.stateT = 25; }
      else this.stateT = 2;
      if (pd < 4.5) { this.state = 'watch'; this.stateT = 3; }
    }
    // locomotion toward the target
    let want = 0;
    if (this.state === 'walk') {
      const d = this.target.clone().sub(this.pos);
      if (d.length() < 0.6 && !this.scripted) { this.state = 'graze'; this.stateT = 4 + Math.random() * 6; }
      else {
        const h = Math.atan2(d.x, d.y);
        const ad = angleDiff(this.heading, h);
        this.heading += clamp(ad, -1.2 * dt, 1.2 * dt);
        want = Math.abs(ad) > 1.2 ? 0.25 : this.scripted ? this.scripted.speed : 0.95;
      }
    }
    if (this.state === 'watch' && pd > 0.1) {
      // turn the body a little toward the visitor if they are behind
      const ad = angleDiff(this.heading, Math.atan2(toP.x, toP.y));
      if (Math.abs(ad) > 1.6) { this.heading += Math.sign(ad) * 0.6 * dt; want = 0.15; }
    }
    this.speed = damp(this.speed, want, 2.5, dt);
    const fwd = new THREE.Vector2(Math.sin(this.heading), Math.cos(this.heading));
    this.pos.addScaledVector(fwd, this.speed * dt);
    // collide like the player does (without bumping into its own boxes)
    this.colBody.enabled = this.colSled.enabled = false;
    const p3 = new THREE.Vector3(this.pos.x, terrainHeight(this.pos.x, this.pos.y), this.pos.y);
    if (!this.scripted) this.physics.resolve(p3, 0.45, 1.8, 0);
    const pp = new THREE.Vector2(player.x - p3.x, player.z - p3.z);
    if (pp.length() < 0.85) p3.x -= pp.x * (0.85 - pp.length()), p3.z -= pp.y * (0.85 - pp.length());
    this.colBody.enabled = this.colSled.enabled = true;
    if (this.state === 'walk' && this.pos.distanceTo(new THREE.Vector2(p3.x, p3.z)) > this.speed * dt * 0.7 + 0.002) this.stateT = Math.min(this.stateT, 0.4);
    this.pos.set(p3.x, p3.z);
    if (!this.scripted) {
      // the lead rope holds it near the post
      const tx = this.pos.x - this.home.x, tz = this.pos.y - this.home.y, tl = Math.hypot(tx, tz), R = this.free ? 1.2 : 2.3;
      if (tl > R) this.pos.set(this.home.x + tx / tl * R, this.home.y + tz / tl * R);
    }

    this.phase += this.speed * dt * 2.6;
    this.grazeW = damp(this.grazeW, this.state === 'graze' ? 1 : 0, 1.6, dt);
    this.lookW = damp(this.lookW, this.state === 'watch' ? 1 : 0, 3, dt);
    const ly = clamp(angleDiff(this.heading, Math.atan2(toP.x, toP.y)), -1.3, 1.3);
    this.lookYaw = damp(this.lookYaw, ly, 4, dt);
    this.place(dt, t);
    this.animate(dt, t);
    this.dragSled(dt);

    // sounds and breath
    this.bellT -= dt * (0.3 + this.speed * 2.5 + this.grazeW * 0.4);
    if (this.bellT <= 0) { this.bellT = 0.8 + Math.random() * 1.6; if (pd < 30 || this.scripted) audio.bell(this.scripted ? 0.35 : clamp(1 - pd / 30, 0, 1) * (0.3 + this.speed * 0.7)); }
    this.breathT -= dt;
    if (this.breathT <= 0) {
      this.breathT = 2.2 + Math.random() * 1.2;
      const m = this.mouth.getWorldPosition(new THREE.Vector3());
      const dir = new THREE.Vector3(0, -0.4, 1).applyQuaternion(this.B.head.getWorldQuaternion(new THREE.Quaternion())).normalize();
      atmo.breath(m, dir, 1.1);
    }
    this.snortT -= dt;
    if (this.snortT <= 0) { this.snortT = 9 + Math.random() * 14; if (pd < 22) audio.snort(clamp(1 - pd / 22, 0, 1) * 0.6); }

    // the lead rope: post ring to halter, sagging a little
    this.lead.visible = !this.scripted && !this.free;
    if (this.lead.visible) {
      const a = this.postTop, b = this.mouth.getWorldPosition(new THREE.Vector3());
      b.y -= 0.12;
      const dv = b.clone().sub(a);
      this.lead.position.copy(a).add(b).multiplyScalar(0.5);
      this.lead.position.y -= 0.12;
      this.lead.scale.set(1, dv.length(), 1);
      this.lead.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dv.normalize());
    }
    // keep the interaction point on its shoulder
    this.interact.pos.set(this.pos.x, this.root.position.y + 1.0, this.pos.y);
    this.riderSpot(this.sledInteract.pos); this.sledInteract.pos.y += 0.8;
  }

  pat(audio, atmo) {
    this.state = 'watch'; this.stateT = 5;
    audio.snort(0.7);
    audio.bell(0.6);
    this.breathT = 0;
    this.earKick = 1;
  }

  place(dt) {
    const x = this.pos.x, z = this.pos.y, h = this.heading;
    const fx = Math.sin(h), fz = Math.cos(h);
    const yF = terrainHeight(x + fx * 0.5, z + fz * 0.5), yB = terrainHeight(x - fx * 0.5, z - fz * 0.5);
    this.root.position.set(x, (yF + yB) / 2 - 0.1, z);
    this.root.rotation.y = h;
    this.root.rotation.x = damp(this.root.rotation.x, -Math.atan2(yF - yB, 1.0), 6, dt);
    const c = Math.cos(h), s = Math.sin(h);
    Object.assign(this.colBody, { x: x + fx * 0.05, z: z + fz * 0.05, c, s });
  }

  animate(dt, t) {
    const B = this.B, sp = this.speed;
    const walk = smoothstep(0.05, 0.4, sp);
    const ph = this.phase;
    const offs = { HL: 0, FL: 0.25, HR: 0.5, FR: 0.75 };
    const amp = walk;
    for (const k in this.legs) {
      const L = this.legs[k];
      const p = (ph / (Math.PI * 2) + offs[k]) * Math.PI * 2;
      const fwd = Math.sin(p), vel = Math.cos(p);
      const lift = Math.pow(Math.max(0, vel), 1.5) * amp;
      if (L.front) {
        L.a.rotation.x = -fwd * 0.34 * amp - lift * 0.15;
        L.b.rotation.x = -lift * 0.25;
        L.c.rotation.x = lift * 1.3;
        L.d.rotation.x = lift * 0.5 - Math.max(0, -fwd) * 0.25 * amp;
      } else {
        L.a.rotation.x = -fwd * 0.3 * amp - lift * 0.25;
        L.b.rotation.x = -lift * 0.55;
        L.c.rotation.x = lift * 1.05;
        L.d.rotation.x = lift * 0.45 - Math.max(0, -fwd) * 0.2 * amp;
      }
      L.e.rotation.x = -(L.a.rotation.x + L.b.rotation.x + L.c.rotation.x + L.d.rotation.x) * 0.85 - lift * 0.4;
      // hoof plants: prints in the snow, soft crunch
      const contact = vel < 0;
      if (contact && !this.prevContact[k] && amp > 0.3) {
        const w = L.e.getWorldPosition(new THREE.Vector3());
        this.deep.stamp(w.x, w.z, Math.sin(this.heading), Math.cos(this.heading), 0.06, 0.075, 0.95, 1);
        this.hoofQueue = (this.hoofQueue || 0) + 1;
      }
      this.prevContact[k] = contact;
    }
    // idle weight shifts: a hind hoof cocked now and then
    const idle = 1 - walk;
    const cock = idle * smoothstep(0.6, 0.9, Math.sin(t * 0.13 + 1.3));
    this.legs.HR.c.rotation.x += cock * 0.25; this.legs.HR.d.rotation.x += cock * 0.35; this.legs.HR.e.rotation.x -= cock * 0.4;

    const breathe = Math.sin(t * 1.6);
    B.pelvis.position.y = 1.0 + Math.cos(ph * 2) * 0.018 * walk - 0.005 * breathe * idle;
    B.pelvis.rotation.z = Math.sin(ph) * 0.03 * walk;
    B.spine.rotation.z = -Math.sin(ph) * 0.02 * walk;
    B.chest.rotation.x = breathe * 0.008;
    // neck & head: grazing reaches the snow, watching turns toward you
    const g = this.grazeW;
    const chew = g * Math.sin(t * 7) * 0.04;
    B.neck.rotation.x = g * 1.05 - this.lookW * 0.12 + Math.sin(ph * 2) * 0.04 * walk + Math.sin(t * 0.5) * 0.03 * idle;
    B.neck2.rotation.x = g * 0.55 + Math.sin(ph * 2 + 0.6) * 0.03 * walk;
    B.head.rotation.x = g * 0.25 + chew - this.lookW * 0.1;
    B.neck.rotation.y = this.lookYaw * 0.45 * this.lookW + Math.sin(t * 0.37) * 0.15 * idle * (1 - g);
    B.neck2.rotation.y = this.lookYaw * 0.35 * this.lookW;
    B.head.rotation.y = this.lookYaw * 0.2 * this.lookW;
    B.head.rotation.z = Math.sin(t * 0.7) * 0.04 * idle;
    // pawing at the snow while grazing
    const paw = g * smoothstep(0.75, 0.95, Math.sin(t * 0.9));
    if (paw > 0.01) {
      const L = this.legs.FL;
      const s = Math.sin(t * 9);
      L.a.rotation.x -= paw * (0.35 + s * 0.2); L.c.rotation.x += paw * (0.9 + s * 0.4);
      if (s > 0.95 && !this.pawHit) { const w = L.e.getWorldPosition(new THREE.Vector3()); this.deep.stamp(w.x, w.z, 0, 1, 0.12, 0.16, 0.8, 1); }
      this.pawHit = s > 0.95;
    }
    // ears and tail
    this.earKick = Math.max(0, (this.earKick || 0) - dt * 1.5);
    for (const e of this.ears) {
      e.t -= dt;
      if (e.t < 0) { e.t = 1.5 + Math.random() * 5; e.flick = 1; }
      e.flick = Math.max(0, (e.flick || 0) - dt * 4);
      e.p.rotation.z = e.s * (Math.sin(e.flick * Math.PI) * 0.6 + this.earKick * 0.4);
      e.p.rotation.y = e.s * (0.3 * this.lookW);
    }
    B.tail.rotation.x = -0.4 + Math.sin(t * 11) * 0.25 * smoothstep(0.85, 1, Math.sin(t * 0.6));
    for (const b of this.bells) b.rotation.x = Math.sin(t * 9 + b.position.x * 30) * 0.25 * (walk + 0.15);
  }

  dragSled(dt) {
    const fwd = new THREE.Vector2(Math.sin(this.heading), Math.cos(this.heading));
    const hitch = this.pos.clone().addScaledVector(fwd, -0.95);
    const rope = 0.85, Ls = 2.2;
    const d = this.sf.clone().sub(hitch);
    if (d.length() > rope) this.sf.copy(hitch).addScaledVector(d.normalize(), rope);
    else if (d.length() < 0.45) this.sf.copy(hitch).addScaledVector(d.lengthSq() > 1e-6 ? d.normalize() : new THREE.Vector2(-Math.sin(this.heading), -Math.cos(this.heading)), 0.45); // backing up pushes the sled
    const e = this.sr.clone().sub(this.sf);
    this.sr.copy(this.sf).addScaledVector(e.normalize(), Ls);
    const dir = this.sf.clone().sub(this.sr).normalize();
    const h = Math.atan2(dir.x, dir.y);
    const mid = this.sf.clone().add(this.sr).multiplyScalar(0.5);
    const yF = terrainHeight(this.sf.x, this.sf.y), yR = terrainHeight(this.sr.x, this.sr.y);
    const side = new THREE.Vector2(dir.y, -dir.x);
    const yL = terrainHeight(mid.x + side.x * 0.4, mid.y + side.y * 0.4), yRt = terrainHeight(mid.x - side.x * 0.4, mid.y - side.y * 0.4);
    const S = this.sled.root;
    S.rotation.order = 'YXZ';
    S.position.set(mid.x, (yF + yR) / 2 - 0.06, mid.y);
    S.rotation.y = h;
    S.rotation.x = -Math.atan2(yF - yR, Ls);
    S.rotation.z = Math.atan2(yL - yRt, 0.8) * 0.8;
    Object.assign(this.colSled, { x: mid.x, z: mid.y, c: Math.cos(h), s: Math.sin(h) });
    // runner furrows
    if (!this.lastRunner || this.lastRunner.distanceTo(this.sr) > 0.35) {
      if (this.lastRunner) {
        for (const s of [1, -1]) {
          const ax = this.lastRunner.x + side.x * 0.36 * s, az = this.lastRunner.y + side.y * 0.36 * s;
          const bx = this.sr.x + side.x * 0.36 * s, bz = this.sr.y + side.y * 0.36 * s;
          const L = Math.hypot(bx - ax, bz - az);
          this.deep.stamp((ax + bx) / 2, (az + bz) / 2, (bx - ax) / L, (bz - az) / L, 0.05, L / 2 + 0.05, 0.55, 2);
        }
      }
      this.lastRunner = this.sr.clone();
    }
    // traces from the girth to the sled's nose
    this.root.updateMatrixWorld(true);
    S.updateMatrixWorld(true);
    const a = new THREE.Vector3(), b = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    [1, -1].forEach((s, i) => {
      this.hitch[s].getWorldPosition(a);
      this.sled.front[i].getWorldPosition(b);
      const r = this.ropes[i];
      r.position.copy(a).add(b).multiplyScalar(0.5);
      const dv = b.clone().sub(a);
      r.scale.set(1, dv.length(), 1);
      r.quaternion.setFromUnitVectors(up, dv.normalize());
    });
    this.sledLantern.rotation.x = Math.sin(performance.now() * 0.003) * 0.12 * (this.speed + 0.1);
  }
}
