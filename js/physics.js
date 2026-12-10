// Lightweight collision world: trunk circles (spatial hash), oriented boxes
// for buildings / furniture, walkable platforms (porch, steps, floors)
// and a sphere-march camera probe.
import { terrainHeight } from './terrain.js?v=1796937818';

const NONE = [];
const LQ = { t: 0, d: 0, y: 0, top: 0, nx: 0, nz: 0 };
export class Physics {
  constructor() {
    this.cell = 6;
    this.grid = new Map();
    this.boxes = [];
    this.platforms = [];
    // boxes and platforms are also filed in a coarse grid, so the world can hold many houses
    this.bcell = 24;
    this.bgrid = new Map();
    this.pgrid = new Map();
    this.dyn = []; // boxes that move (the reindeer and its sled)
    // fallen trunks: capsules along their axis. A low trunk is stepped over (its rounded
    // top is walkable ground); a higher one blocks and can be climbed over
    this.lgrid = new Map();
    this.hitLog = null; // the trunk the last resolve() pushed against, for climbing over it
  }
  addDynamicBox(x, z, hx, hz, rot, y0 = -100, y1 = 100) {
    const b = { x, z, hx, hz, c: Math.cos(rot), s: Math.sin(rot), y0, y1, enabled: true };
    this.boxes.push(b); this.dyn.push(b);
    return b;
  }
  file(grid, o) {
    const m = Math.hypot(o.hx, o.hz) + 2.5, C = this.bcell;
    for (let i = Math.floor((o.x - m) / C); i <= Math.floor((o.x + m) / C); i++) for (let j = Math.floor((o.z - m) / C); j <= Math.floor((o.z + m) / C); j++) {
      const k = this.key(i, j);
      if (!grid.has(k)) grid.set(k, []);
      grid.get(k).push(o);
    }
  }
  boxesNear(x, z) { return this.bgrid.get(this.key(Math.floor(x / this.bcell), Math.floor(z / this.bcell))) || NONE; }
  platformsNear(x, z) { return this.pgrid.get(this.key(Math.floor(x / this.bcell), Math.floor(z / this.bcell))) || NONE; }
  key(i, j) { return i * 73856093 ^ j * 19349663; }
  addCircle(x, z, r) {
    const c = { x, z, r };
    // register in every cell a body of radius up to 0.6 could be in while touching it
    // (a lookup only reads the body's own cell: without the margin a trunk next to a
    // cell edge was missed until you crossed it, and then you popped sideways)
    const m = r + 0.6;
    const i0 = Math.floor((x - m) / this.cell), i1 = Math.floor((x + m) / this.cell);
    const j0 = Math.floor((z - m) / this.cell), j1 = Math.floor((z + m) / this.cell);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const k = this.key(i, j);
      if (!this.grid.has(k)) this.grid.set(k, []);
      this.grid.get(k).push(c);
    }
    return c;
  }
  // oriented box in XZ, with vertical extent
  addBox(x, z, hx, hz, rot, y0 = -100, y1 = 100) {
    const b = { x, z, hx, hz, c: Math.cos(rot), s: Math.sin(rot), y0, y1, enabled: true };
    this.boxes.push(b);
    this.file(this.bgrid, b);
    return b;
  }
  // a fallen trunk from (ax, ay, az) to (bx, by, bz): axis end centres (world y of the
  // axis) and the trunk's radius, snow included
  addLog(ax, ay, az, bx, by, bz, r) {
    const dx = bx - ax, dz = bz - az, len2 = dx * dx + dz * dz || 1e-6, len = Math.sqrt(len2);
    const L = { ax, ay, az, bx, by, bz, r, dx, dz, len2, x: (ax + bx) / 2, z: (az + bz) / 2, hx: len / 2 + r, hz: r };
    this.file(this.lgrid, L);
    return L;
  }
  logsNear(x, z) { return this.lgrid.get(this.key(Math.floor(x / this.bcell), Math.floor(z / this.bcell))) || NONE; }
  // where a point is relative to a trunk: t along the axis (0..1), d off it in XZ, the
  // axis height there, and the unit normal pointing from the axis to the point
  logAt(L, x, z, out = LQ) {
    const t = Math.max(0, Math.min(1, ((x - L.ax) * L.dx + (z - L.az) * L.dz) / L.len2));
    const cx = L.ax + L.dx * t, cz = L.az + L.dz * t, ex = x - cx, ez = z - cz, d = Math.hypot(ex, ez);
    out.t = t; out.d = d; out.y = L.ay + (L.by - L.ay) * t; out.top = out.y + L.r;
    out.nx = d > 1e-5 ? ex / d : -L.dz / Math.sqrt(L.len2); out.nz = d > 1e-5 ? ez / d : L.dx / Math.sqrt(L.len2);
    return out;
  }
  addPlatform(x, z, hx, hz, rot, top) {
    const p = { x, z, hx, hz, c: Math.cos(rot), s: Math.sin(rot), top };
    this.platforms.push(p);
    this.file(this.pgrid, p);
    return p;
  }
  circlesNear(x, z) {
    return this.grid.get(this.key(Math.floor(x / this.cell), Math.floor(z / this.cell))) || [];
  }
  toLocal(b, x, z) {
    const dx = x - b.x, dz = z - b.z;
    // inverse rotation about Y (three.js convention: x' = x c + z s, z' = -x s + z c)
    return [dx * b.c - dz * b.s, dx * b.s + dz * b.c];
  }
  toWorld(b, lx, lz) {
    return [b.x + lx * b.c + lz * b.s, b.z - lx * b.s + lz * b.c];
  }

  groundHeight(x, z, y = 1e9) {
    let h = terrainHeight(x, z);
    for (const p of this.platformsNear(x, z)) {
      const [lx, lz] = this.toLocal(p, x, z);
      if (Math.abs(lx) <= p.hx && Math.abs(lz) <= p.hz && p.top <= y + 0.62 && p.top > h) h = p.top;
    }
    for (const L of this.logsNear(x, z)) {
      const q = this.logAt(L, x, z);
      if (q.d >= L.r) continue;
      const s = q.y + Math.sqrt(L.r * L.r - q.d * q.d); // the rounded top of the trunk
      if (s <= y + 0.62 && s > h) h = s;
    }
    return h;
  }

  // push a vertical capsule (circle in XZ) out of everything. step: how high a trunk
  // this body steps over (0: every trunk blocks, as for the sled)
  resolve(pos, radius, height = 1.8, step = 0.5) {
    this.hitLog = null;
    for (let iter = 0; iter < 2; iter++) {
      for (const L of this.logsNear(pos.x, pos.z)) {
        const q = this.logAt(L, pos.x, pos.z);
        const min = L.r + radius;
        if (q.d >= min || q.top - pos.y <= step || pos.y >= q.top - 0.02 || pos.y + height < q.y - L.r) continue;
        pos.x += q.nx * (min - q.d); pos.z += q.nz * (min - q.d);
        this.hitLog = { L, top: q.top, nx: q.nx, nz: q.nz, t: q.t };
      }
      for (const c of this.circlesNear(pos.x, pos.z)) {
        const dx = pos.x - c.x, dz = pos.z - c.z;
        const d = Math.hypot(dx, dz), min = c.r + radius;
        if (d < min && d > 1e-5) { pos.x = c.x + (dx / d) * min; pos.z = c.z + (dz / d) * min; }
      }
      const near = this.boxesNear(pos.x, pos.z);
      for (let bi = 0, bn = near.length + this.dyn.length; bi < bn; bi++) {
        const b = bi < near.length ? near[bi] : this.dyn[bi - near.length];
        if (!b.enabled) continue;
        if (pos.y + height < b.y0 || pos.y > b.y1) continue;
        const [lx, lz] = this.toLocal(b, pos.x, pos.z);
        const cx = Math.max(-b.hx, Math.min(b.hx, lx)), cz = Math.max(-b.hz, Math.min(b.hz, lz));
        let dx = lx - cx, dz = lz - cz;
        const d = Math.hypot(dx, dz);
        if (d < radius) {
          let nx, nz, push;
          if (d > 1e-5) { nx = dx / d; nz = dz / d; push = radius - d; }
          else {
            // centre inside the box: leave by the nearest face
            const px = b.hx - Math.abs(lx), pz = b.hz - Math.abs(lz);
            if (px < pz) { nx = Math.sign(lx) || 1; nz = 0; push = px + radius; }
            else { nx = 0; nz = Math.sign(lz) || 1; push = pz + radius; }
          }
          const [wx, wz] = this.toWorld(b, lx + nx * push, lz + nz * push);
          pos.x = wx; pos.z = wz;
        }
      }
    }
  }

  // true if point is inside an obstacle (used by camera probe).
  // The camera ignores thin tree trunks (they dissolve near the lens instead)
  // and the terrain (handled by a smooth height clamp), so it never twitches.
  blocked(x, y, z, r, cam = false) {
    if (!cam) {
      if (y < terrainHeight(x, z) + 0.25) return true;
      for (const c of this.circlesNear(x, z)) {
        if (Math.hypot(x - c.x, z - c.z) < c.r + r) return true;
      }
      for (const L of this.logsNear(x, z)) {
        const q = this.logAt(L, x, z);
        if (q.d < L.r + r && y < q.top + r && y > q.y - L.r - r) return true;
      }
    }
    const near = this.boxesNear(x, z);
    for (let bi = 0, bn = near.length + this.dyn.length; bi < bn; bi++) {
      const b = bi < near.length ? near[bi] : this.dyn[bi - near.length];
      if (!b.enabled || y < b.y0 - r || y > b.y1 + r) continue;
      const [lx, lz] = this.toLocal(b, x, z);
      if (Math.abs(lx) < b.hx + r && Math.abs(lz) < b.hz + r) return true;
    }
    return false;
  }

  // march from a toward b, return the free fraction (0..1), refined by bisection
  cast(a, b, r = 0.22, cam = true) {
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
    const len = Math.hypot(dx, dy, dz);
    if (len < 1e-4) return 1;
    const steps = Math.ceil(len / 0.15);
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      if (this.blocked(a.x + dx * t, a.y + dy * t, a.z + dz * t, r, cam)) {
        let lo = (i - 1) / steps, hi = t;
        for (let k = 0; k < 6; k++) {
          const m = (lo + hi) / 2;
          if (this.blocked(a.x + dx * m, a.y + dy * m, a.z + dz * m, r, cam)) hi = m; else lo = m;
        }
        return Math.max(0, lo - 0.04 / len);
      }
    }
    return 1;
  }
}
