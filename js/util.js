// Small math / noise helpers shared by every module.

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
export const damp = (a, b, lambda, dt) => lerp(a, b, 1 - Math.exp(-lambda * dt));

export function angleDiff(a, b) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

// Integer hash -> [0,1)
export function hash2(x, y) {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

export function vnoise(x, y) {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy), b = hash2(ix + 1, iy), c = hash2(ix, iy + 1), d = hash2(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

export function fbm(x, y, oct = 4) {
  let s = 0, amp = 0.5, f = 1, n = 0;
  for (let i = 0; i < oct; i++) {
    s += amp * vnoise(x * f + i * 17.3, y * f - i * 9.1);
    n += amp;
    amp *= 0.5;
    f *= 2.03;
  }
  return s / n;
}

// distance from point to polyline, returns {d, t} where t = param along the whole line (0..1).
// Segments, lengths and bounds are worked out once per polyline. With maxD, a point whose distance
// to the line's bounding box is already beyond maxD returns at once (d is then only a lower bound).
const PL = new WeakMap();
function prepPolyline(pts) {
  let c = PL.get(pts);
  if (c) return c;
  const segs = []; let total = 0, x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let i = 0; i < pts.length; i++) { x0 = Math.min(x0, pts[i][0]); x1 = Math.max(x1, pts[i][0]); z0 = Math.min(z0, pts[i][1]); z1 = Math.max(z1, pts[i][1]); }
  for (let i = 0; i < pts.length - 1; i++) {
    const ax = pts[i][0], az = pts[i][1], dx = pts[i + 1][0] - ax, dz = pts[i + 1][1] - az, len2 = dx * dx + dz * dz, len = Math.sqrt(len2);
    segs.push({ ax, az, dx, dz, il2: len2 > 0 ? 1 / len2 : 0, len, acc: total });
    total += len;
  }
  c = { segs, total: total || 1, x0, x1, z0, z1 };
  PL.set(pts, c);
  return c;
}
export function distToPolyline(px, pz, pts, maxD = Infinity) {
  const c = prepPolyline(pts);
  if (maxD !== Infinity) {
    const bx = Math.max(c.x0 - px, 0, px - c.x1), bz = Math.max(c.z0 - pz, 0, pz - c.z1);
    if (bx > maxD || bz > maxD) return { d: Math.max(bx, bz), t: 0 };
  }
  let best2 = Infinity, bestT = 0;
  for (const s of c.segs) {
    let t = ((px - s.ax) * s.dx + (pz - s.az) * s.dz) * s.il2;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const qx = s.ax + s.dx * t - px, qz = s.az + s.dz * t - pz, d2 = qx * qx + qz * qz;
    if (d2 < best2) { best2 = d2; bestT = (s.acc + s.len * t) / c.total; }
  }
  return { d: Math.sqrt(best2), t: bestT };
}

export function samplePolyline(pts, t) {
  let total = 0;
  const lens = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const l = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
    lens.push(l); total += l;
  }
  let target = t * total;
  for (let i = 0; i < lens.length; i++) {
    if (target <= lens[i] || i === lens.length - 1) {
      const k = clamp(target / lens[i], 0, 1);
      const [ax, az] = pts[i], [bx, bz] = pts[i + 1];
      return { x: ax + (bx - ax) * k, z: az + (bz - az) * k, dir: Math.atan2(bx - ax, bz - az) };
    }
    target -= lens[i];
  }
  return { x: pts[0][0], z: pts[0][1], dir: 0 };
}
