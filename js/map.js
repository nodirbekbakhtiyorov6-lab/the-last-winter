// The cartographer's map: Elias's own survey of the border country, drawn
// years ago in ink and found again under the cabin floor. It is drawn like an
// engraved survey sheet from the real terrain: hachured slopes and faint
// contours, the lake with its shore lining and ruled open water, massed
// hand-drawn conifers that thin out at the clearings, the old road in double
// line, hand lettering. Paper: foxing, a coffee ring, two fold creases, a
// deckled edge. What Elias finds is added on top in pencil.
import { terrainHeight, lakePolar, lakePoint, iceEdge, meadowMask, clearingMask, PATH, LAYOUT, NORTH_ROAD, WORLD, LAKES, RIVERS, ROADS, PLACES, lakeShorePoint, forestDensity, mountainMask, lakeDistWorld, regionAt } from './terrain.js?v=1796684458';
import { mulberry32, vnoise, fbm } from './util.js?v=1796684458';

// two sheets: Elias's survey of the border country, and the old Crown map of all Eirn
// (this module is loaded twice, once with ?sheet=world)
const WORLDSHEET = new URL(import.meta.url).searchParams.get('sheet') === 'world';
const X0 = WORLDSHEET ? WORLD.x0 : -240, X1 = WORLDSHEET ? WORLD.x1 : 300, Z0 = WORLDSHEET ? WORLD.z0 : -300;
const CW = WORLDSHEET ? 1200 : 1080, CH = WORLDSHEET ? 1200 : 1000;
export const SHEET = { x0: X0, x1: X1, z0: Z0, z1: Z0 + CH * (X1 - X0) / CW };
const S = (X1 - X0) / CW; // metres per pixel
const px = (x) => (x - X0) / S, pz = (z) => (z - Z0) / S;
const SG = WORLDSHEET ? 6 : 4; // sample grid step, px
const GW = Math.ceil(CW / SG) + 2, GH = Math.ceil(CH / SG) + 2;

const INK = '#3b2a1c', SEPIA = '#6b4c30', LEAD = '#4d4f55', PAPER = '#dccfb2';
const FONT = '"Iowan Old Style", "Palatino Linotype", Palatino, "Book Antiqua", Georgia, serif';

export class CartoMap {
  constructor() {
    this.el = document.getElementById('map');
    this.cv = document.getElementById('mapCanvas');
    this.base = null;
    this.world = WORLDSHEET;
    this.miniR = WORLDSHEET ? 150 : 70;
  }

  // ---------------------------------------------------------------- base sheet
  drawBase() {
    if (WORLDSHEET) return this.drawWorldBase();
    const c = document.createElement('canvas'); c.width = CW; c.height = CH;
    const g = c.getContext('2d');
    const rnd = mulberry32(11);
    const jit = (x, y, k = 1) => [(vnoise(x * 0.09, y * 0.09) - 0.5) * 1.6 * k, (vnoise(x * 0.09 + 31, y * 0.09 - 17) - 0.5) * 1.6 * k];

    // ---- sample the world on a coarse grid
    const N = GW * GH;
    const H = new Float32Array(N), E = new Float32Array(N), O = new Float32Array(N), F = new Float32Array(N);
    for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) {
      const x = X0 + i * SG * S, z = Z0 + j * SG * S, k = j * GW + i;
      H[k] = terrainHeight(x, z);
      const [e, a] = lakePolar(x, z);
      E[k] = e; O[k] = e - iceEdge(a);
      F[k] = e < 1.07 ? 0 : (1 - Math.min(1, clearingMask(x, z) * 2.2)) * (1 - Math.min(1, meadowMask(x, z) * 1.6));
    }
    const bil = (A, X, Y) => {
      const gx = Math.max(0, Math.min(GW - 1.001, X / SG)), gy = Math.max(0, Math.min(GH - 1.001, Y / SG));
      const i = gx | 0, j = gy | 0, fx = gx - i, fy = gy - j, k = j * GW + i;
      return (A[k] * (1 - fx) + A[k + 1] * fx) * (1 - fy) + (A[k + GW] * (1 - fx) + A[k + GW + 1] * fx) * fy;
    };

    // ---- paper and watercolour washes, per pixel
    const img = g.createImageData(CW, CH), d = img.data;
    for (let y = 0; y < CH; y++) for (let x = 0; x < CW; x++) {
      const o = (y * CW + x) * 4;
      const edgeN = vnoise(x * 0.06 + y * 0.002, y * 0.06 + x * 0.001) * 7 + vnoise(x * 0.35, y * 0.35) * 2;
      const ex = Math.min(x, CW - 1 - x, y, CH - 1 - y) - edgeN;
      if (ex < 2) { d[o + 3] = 0; continue; }
      const n1 = vnoise(x * 0.004, y * 0.004), n2 = vnoise(x * 0.02 + 5, y * 0.02), n3 = vnoise(x * 0.5, y * 0.5);
      let r = 222, gg = 210, b = 182;
      const tone = (n1 - 0.5) * 22 + (n2 - 0.5) * 8 + (n3 - 0.5) * 6;
      r += tone; gg += tone * 0.95; b += tone * 0.8;
      const age = Math.max(0, 1 - ex / 70);
      r -= age * age * 38; gg -= age * age * 46; b -= age * age * 56;
      if (ex < 5) { r -= 25; gg -= 30; b -= 36; }
      const e = bil(E, x, y);
      if (e < 1.0) {
        const ow = bil(O, x, y);
        const pool = Math.max(0, 1 - (1 - e) / 0.03); // pigment gathers at the shore
        let k = 0.07 + pool * 0.06 + (vnoise(x * 0.03, y * 0.03) - 0.5) * 0.04;
        if (ow < 0) k += 0.15 + Math.max(0, 1 - (-ow) / 0.02) * 0.1;
        r = r * (1 - k) + 92 * k; gg = gg * (1 - k) + 120 * k; b = b * (1 - k) + 140 * k;
      }
      d[o] = r; d[o + 1] = gg; d[o + 2] = b; d[o + 3] = 255;
    }
    g.putImageData(img, 0, 0);

    for (let i = 0; i < 80; i++) { // foxing
      const x = 20 + rnd() * (CW - 40), y = 20 + rnd() * (CH - 40), r = 0.6 + rnd() * rnd() * 4;
      g.fillStyle = `rgba(120,80,40,${0.07 + rnd() * 0.14})`; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
    }
    { // a cup was set down on it once
      const cx = CW * 0.8, cy = CH * 0.72, R = 58;
      for (let k = 0; k < 3; k++) {
        g.strokeStyle = `rgba(125,85,45,${0.05 + k * 0.035})`; g.lineWidth = 4 - k;
        g.beginPath();
        for (let a = 0; a <= 4.9; a += 0.05) { const rr = R + (vnoise(a * 2, k) - 0.5) * 5 - k; g.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr * 0.97); }
        g.stroke();
      }
    }

    // ---- line work helpers
    const line = (pts, w, col, a = 1) => {
      g.strokeStyle = col; g.globalAlpha = a; g.lineWidth = w; g.lineCap = 'round'; g.lineJoin = 'round';
      g.beginPath();
      pts.forEach(([x, y], n) => { const [jx, jy] = jit(x, y); n ? g.lineTo(x + jx, y + jy) : g.moveTo(x + jx, y + jy); });
      g.stroke(); g.globalAlpha = 1;
    };
    const SEGS = { 1: [[3, 0]], 2: [[0, 1]], 3: [[3, 1]], 4: [[1, 2]], 5: [[3, 0], [1, 2]], 6: [[0, 2]], 7: [[3, 2]], 8: [[2, 3]], 9: [[2, 0]], 10: [[0, 1], [2, 3]], 11: [[2, 1]], 12: [[1, 3]], 13: [[1, 0]], 14: [[0, 3]] };
    const contour = (A, level, w, col, a, skip) => {
      g.strokeStyle = col; g.globalAlpha = a; g.lineWidth = w; g.lineCap = 'round';
      g.beginPath();
      for (let j = 0; j < GH - 1; j++) for (let i = 0; i < GW - 1; i++) {
        const k = j * GW + i;
        if (skip && skip(k)) continue;
        const v0 = A[k] - level, v1 = A[k + 1] - level, v2 = A[k + GW + 1] - level, v3 = A[k + GW] - level;
        const idx = (v0 > 0 ? 1 : 0) | (v1 > 0 ? 2 : 0) | (v2 > 0 ? 4 : 0) | (v3 > 0 ? 8 : 0);
        if (idx === 0 || idx === 15) continue;
        const X = i * SG, Y = j * SG;
        const ed = [[X + SG * v0 / (v0 - v1), Y], [X + SG, Y + SG * v1 / (v1 - v2)], [X + SG * v3 / (v3 - v2), Y + SG], [X, Y + SG * v0 / (v0 - v3)]];
        for (const [p, q] of SEGS[idx]) {
          const [ax, ay] = ed[p], [bx, by] = ed[q];
          const [jax, jay] = jit(ax, ay), [jbx, jby] = jit(bx, by);
          g.moveTo(ax + jax, ay + jay); g.lineTo(bx + jbx, by + jby);
        }
      }
      g.stroke(); g.globalAlpha = 1;
    };
    const inLake = (k) => E[k] < 1.02 && E[k + GW + 1] < 1.02;

    // ---- relief: faint form lines, hachures down the steeper ground
    for (let h = -5; h < 60; h += 5) contour(H, h + 0.01, h % 25 === 0 ? 0.9 : 0.6, SEPIA, h % 25 === 0 ? 0.4 : 0.18, inLake);
    for (let y = 40; y < CH - 40; y += 6) for (let x = 40 + (y % 12 ? 3 : 0); x < CW - 40; x += 6) {
      const xx = x + (rnd() - 0.5) * 3, yy = y + (rnd() - 0.5) * 3;
      if (bil(E, xx, yy) < 1.05) continue;
      const hx = (bil(H, xx + 4, yy) - bil(H, xx - 4, yy)) / (8 * S), hy = (bil(H, xx, yy + 4) - bil(H, xx, yy - 4)) / (8 * S);
      const sl = Math.hypot(hx, hy);
      if (sl < 0.1) continue;
      const L = Math.min(10, 2.5 + sl * 16), ux = -hx / sl, uy = -hy / sl;
      g.strokeStyle = SEPIA; g.globalAlpha = Math.min(0.7, 0.15 + sl * 1.2); g.lineWidth = Math.min(1.3, 0.5 + sl * 1.5);
      g.beginPath(); g.moveTo(xx, yy); g.lineTo(xx + ux * L, yy + uy * L); g.stroke();
    }
    g.globalAlpha = 1;

    // ---- the lake: water lining, the shore, ruled open water and its edge
    [[0.99, 0.5], [0.978, 0.38], [0.962, 0.28], [0.94, 0.2], [0.91, 0.13], [0.87, 0.08]].forEach(([lv, a]) => contour(E, lv, 0.7, '#4a5a66', a));
    contour(E, 1.0, 1.7, INK, 0.9);
    for (let y = 6; y < CH; y += 5) {
      let run = null;
      for (let x = 0; x <= CW; x += 2) {
        const on = x < CW && bil(O, x, y) < -0.004;
        if (on) (run || (run = [])).push([x, y + Math.sin(x * 0.11 + y) * 0.6]);
        else if (run) { if (run.length > 2) line(run, 0.55, '#3e5260', 0.55); run = null; }
      }
    }
    contour(O, 0, 0.8, '#3e5260', 0.6, (k) => E[k] > 1);

    // ---- room for the words: the trees keep clear of them
    const labels = [];
    const reserve = (x, y, w, h) => labels.push([x - 6, y - 6, w + 12, h + 12]);
    const free = (x, y) => !labels.some(([a, b, w, h]) => x > a && x < a + w && y > b && y < b + h);
    reserve(46, 44, 610, 80);
    reserve(CW - 175, 52, 125, 125);
    reserve(46, CH - 105, 440, 55);
    reserve(CW - 380, CH - 85, 340, 45);
    const cab = LAYOUT.cabin;
    reserve(px(cab.x) - 75, pz(cab.z) - 42, 150, 30);
    reserve(px(-3) - 6, 160, 30, 230);
    { const H = LAYOUT.hollow; reserve(px(H.x) - 45, pz(H.z) - 45, 160, 90); }

    // ---- the forest: massed conifers, back to front
    const trees = [];
    for (let y = 44; y < CH - 34; y += 9) for (let x = 44; x < CW - 34; x += 8) {
      const xx = x + (rnd() - 0.5) * 7, yy = y + (rnd() - 0.5) * 7;
      const f = bil(F, xx, yy);
      if (f < 0.25) continue;
      const clump = fbm(xx * 0.012, yy * 0.012, 3);
      if (rnd() > f * (0.18 + clump * 0.95) || !free(xx, yy)) continue;
      trees.push([xx, yy, 6 + rnd() * 5 + clump * 3]);
    }
    trees.sort((a, b) => a[1] - b[1]);
    for (const [x, y, h] of trees) {
      const w = h * (0.34 + rnd() * 0.08), lean = (rnd() - 0.5) * 0.6;
      g.fillStyle = INK; g.globalAlpha = 0.26 + rnd() * 0.14;
      g.beginPath(); g.moveTo(x + lean, y - h); g.lineTo(x + w, y); g.lineTo(x + 0.3, y); g.closePath(); g.fill();
      g.globalAlpha = 0.72 + rnd() * 0.22; g.strokeStyle = INK; g.lineWidth = 0.75;
      g.beginPath();
      g.moveTo(x - w, y); g.lineTo(x - w * 0.45, y - h * 0.38); g.lineTo(x - w * 0.7, y - h * 0.36);
      g.lineTo(x - w * 0.25, y - h * 0.7); g.lineTo(x - w * 0.42, y - h * 0.68); g.lineTo(x + lean, y - h);
      g.lineTo(x + w * 0.42, y - h * 0.68); g.lineTo(x + w * 0.25, y - h * 0.7); g.lineTo(x + w * 0.7, y - h * 0.36);
      g.lineTo(x + w * 0.45, y - h * 0.38); g.lineTo(x + w, y);
      g.moveTo(x, y); g.lineTo(x, y + h * 0.18);
      g.stroke();
    }
    g.globalAlpha = 1;
    for (let i = 0; i < 1400; i++) { // tufts in the meadows
      const x = 44 + rnd() * (CW - 88), y = 44 + rnd() * (CH - 88);
      if (meadowMask(X0 + x * S, Z0 + y * S) < 0.55 || bil(E, x, y) < 1.05 || !free(x, y)) continue;
      g.strokeStyle = SEPIA; g.globalAlpha = 0.5; g.lineWidth = 0.6; g.beginPath();
      for (const dx of [-2, 0, 2]) { g.moveTo(x + dx * 0.5, y); g.lineTo(x + dx, y - 3 - rnd() * 1.5); }
      g.stroke();
    }
    g.globalAlpha = 1;

    // ---- the roads, in double line; the old north track only dashed
    const road = (pts, a, dashed) => {
      const P = pts.map(([x, z]) => [px(x), pz(z)]);
      const off = (s) => P.map(([x, y], n) => {
        const [x0, y0] = P[Math.max(0, n - 1)], [x1, y1] = P[Math.min(P.length - 1, n + 1)];
        const L = Math.hypot(x1 - x0, y1 - y0) || 1;
        return [x + (-(y1 - y0) / L) * s, y + ((x1 - x0) / L) * s];
      });
      g.fillStyle = PAPER; g.globalAlpha = 0.9;
      g.beginPath(); [...off(-2.6), ...off(2.6).reverse()].forEach(([x, y], n) => n ? g.lineTo(x, y) : g.moveTo(x, y)); g.fill();
      g.globalAlpha = 1;
      if (dashed) g.setLineDash([5, 4]);
      line(off(-2.2), 0.8, INK, a); line(off(2.2), 0.8, INK, a);
      g.setLineDash([]);
    };
    road(PATH, 0.9);
    road([[-1.5, 22], [-6, 90], [-14, 170], [-10, 236]], 0.85);
    road(NORTH_ROAD, 0.85);

    // ---- Hollow: six houses round a square, the bell tower at its head
    {
      const H = LAYOUT.hollow;
      for (const a of [0.85, 1.6, 2.35, 3.95, 4.7, 5.45]) {
        g.save(); g.translate(px(H.x + Math.sin(a) * 16), pz(H.z + Math.cos(a) * 16)); g.rotate(-(a + Math.PI));
        g.fillStyle = PAPER; g.fillRect(-6, -5, 12, 10);
        g.strokeStyle = INK; g.lineWidth = 1; g.strokeRect(-6, -5, 12, 10);
        g.globalAlpha = 0.7; g.beginPath(); for (let k = -4; k < 6; k += 2.2) { g.moveTo(k, 0); g.lineTo(k + 2, -5); } g.stroke(); g.globalAlpha = 1;
        g.restore();
      }
      const tx = px(H.x), ty = pz(H.z - 7.5);
      g.fillStyle = INK; g.fillRect(tx - 3, ty - 3, 6, 6);
      g.strokeStyle = INK; g.lineWidth = 1; g.beginPath(); g.moveTo(tx, ty - 3); g.lineTo(tx, ty - 11); g.moveTo(tx - 3, ty - 8); g.lineTo(tx + 3, ty - 8); g.stroke();
    }

    // ---- houses
    for (const h of [LAYOUT.cabin, LAYOUT.house2, LAYOUT.shed]) {
      const big = h === LAYOUT.cabin;
      g.save(); g.translate(px(h.x), pz(h.z)); g.rotate(-(h.rot || 0));
      const w = big ? 9 : 7, dd = big ? 7 : 5;
      g.fillStyle = PAPER; g.fillRect(-w, -dd, w * 2, dd * 2);
      g.strokeStyle = INK; g.lineWidth = 1; g.strokeRect(-w, -dd, w * 2, dd * 2);
      g.globalAlpha = 0.7; g.beginPath();
      for (let k = -w + 2; k < w; k += 2.2) { g.moveTo(k, 0); g.lineTo(k + 2, -dd); }
      g.stroke(); g.globalAlpha = 1;
      g.beginPath(); g.moveTo(-w, 0); g.lineTo(w, 0); g.stroke();
      g.restore();
    }

    // ---- lettering by hand: every glyph a little off its neighbours
    const letter = (txt, x, y, { size = 14, style = 'italic', spacing = 0, col = INK, align = 'center', halo = true, rot = 0 } = {}) => {
      g.font = `${style} ${size}px ${FONT}`; g.textAlign = 'left';
      const ws = [...txt].map((ch) => g.measureText(ch).width + spacing);
      const W = ws.reduce((s, v) => s + v, 0) - spacing;
      let cx = align === 'center' ? -W / 2 : align === 'right' ? -W : 0;
      g.save(); g.translate(x, y); g.rotate(rot);
      [...txt].forEach((ch, n) => {
        g.save(); g.translate(cx, (rnd() - 0.5) * size * 0.07); g.rotate((rnd() - 0.5) * 0.07);
        if (halo) { g.strokeStyle = 'rgba(220,207,178,0.85)'; g.lineWidth = 3.5; g.lineJoin = 'round'; g.strokeText(ch, 0, 0); }
        g.fillStyle = col; g.globalAlpha = 0.8 + rnd() * 0.18; g.fillText(ch, 0, 0); g.globalAlpha = 1;
        g.restore();
        cx += ws[n];
      });
      g.restore();
    };
    const arcText = (txt, cx, cy, R, a0, size, spacing) => {
      g.font = `${size}px ${FONT}`; g.textAlign = 'center';
      const ws = [...txt].map((ch) => g.measureText(ch).width + spacing);
      let a = a0 - ws.reduce((s, v) => s + v, 0) / R / 2;
      [...txt].forEach((ch, n) => {
        const am = a + ws[n] / R / 2;
        g.save(); g.translate(cx + Math.cos(am) * R, cy + Math.sin(am) * R); g.rotate(am + Math.PI / 2 + (rnd() - 0.5) * 0.05);
        g.fillStyle = '#2b3a46'; g.globalAlpha = 0.85; g.fillText(ch, 0, 0); g.globalAlpha = 1;
        g.restore();
        a += ws[n] / R;
      });
      g.textAlign = 'left';
    };

    letter('THE BORDER COUNTRY', 58, 80, { size: 30, style: 'normal', spacing: 5, align: 'left', halo: false });
    letter('of Eirn', 532, 80, { size: 26, align: 'left', halo: false });
    line([[58, 94], [330, 92], [640, 94]], 1, INK, 0.8);
    g.fillStyle = INK; g.beginPath(); g.moveTo(289, 93); g.lineTo(296, 88); g.lineTo(303, 93); g.lineTo(296, 98); g.closePath(); g.fill();
    letter('surveyed for the Crown, the eleventh winter of King Odran', 58, 116, { size: 13, align: 'left', halo: false, col: SEPIA });

    letter('the Border Cabin', px(cab.x), pz(cab.z) - 20, { size: 16 });
    const [lcx, lcz] = lakePoint(0, 0);
    arcText('L O N G   L A K E', px(lcx), pz(lcz) + 150, 190, -Math.PI / 2, 20, 1);
    const [ox, oz] = lakePoint(0.3, 2.95);
    letter('open water', px(ox), pz(oz), { size: 13, col: '#2b3a46' });
    letter('it does not freeze', px(ox), pz(oz) + 15, { size: 11, col: '#2b3a46' });
    letter('the old north road', px(-3) + 9, 300, { size: 13, rot: -Math.PI / 2 - 0.05 });
    letter('HOLLOW', px(LAYOUT.hollow.x) + 52, pz(LAYOUT.hollow.z) + 4, { size: 17, style: 'normal', spacing: 3, align: 'left' });
    letter('the bell', px(LAYOUT.hollow.x) - 14, pz(LAYOUT.hollow.z - 7.5) - 14, { size: 11, align: 'right' });
    letter('the south road', px(-12) + 12, CH - 175, { size: 13, rot: -Math.PI / 2 });

    { // compass rose
      const cx = CW - 112, cy = 118, R = 46;
      line(Array.from({ length: 41 }, (_, n) => [cx + Math.cos(n / 40 * 6.283) * (R - 14), cy + Math.sin(n / 40 * 6.283) * (R - 14)]), 0.8, INK, 0.8);
      g.strokeStyle = INK; g.lineWidth = 0.8; g.lineJoin = 'miter';
      for (let k = 0; k < 8; k++) {
        const a = k * Math.PI / 4 - Math.PI / 2, L = k % 2 ? R * 0.55 : R, wv = k % 2 ? 4 : 6;
        const tx = cx + Math.cos(a) * L, ty = cy + Math.sin(a) * L;
        const lx = cx + Math.cos(a - Math.PI / 4) * wv, ly = cy + Math.sin(a - Math.PI / 4) * wv;
        const rx = cx + Math.cos(a + Math.PI / 4) * wv, ry = cy + Math.sin(a + Math.PI / 4) * wv;
        g.fillStyle = INK; g.globalAlpha = 0.85;
        g.beginPath(); g.moveTo(cx, cy); g.lineTo(rx, ry); g.lineTo(tx, ty); g.closePath(); g.fill();
        g.globalAlpha = 1; g.beginPath(); g.moveTo(cx, cy); g.lineTo(lx, ly); g.lineTo(tx, ty); g.lineTo(rx, ry); g.closePath(); g.stroke();
      }
      letter('N', cx, cy - R - 7, { size: 18, style: 'normal', halo: false });
    }
    { // scale, fifty yards a segment
      const x0 = 62, y0 = CH - 72, seg = 45.72 / S;
      for (let k = 0; k < 4; k++) { g.fillStyle = k % 2 ? PAPER : INK; g.globalAlpha = 0.85; g.fillRect(x0 + k * seg, y0, seg, 4); }
      g.globalAlpha = 1; g.strokeStyle = INK; g.lineWidth = 0.8; g.strokeRect(x0, y0, seg * 4, 4);
      letter('0', x0, y0 - 6, { size: 11, halo: false });
      letter('100', x0 + seg * 2, y0 - 6, { size: 11, halo: false });
      letter('200', x0 + seg * 4, y0 - 6, { size: 11, halo: false });
      letter('yards', x0 + seg * 4 + 16, y0 + 5, { size: 11, halo: false, align: 'left' });
    }
    letter('E. Aldane, cartographer to the Crown', CW - 60, CH - 56, { size: 15, align: 'right', halo: false, col: SEPIA });

    { // the place someone scratched out, on the north shore: the nib went through
      const [sx, sz] = lakePoint(1.04, -1.75);
      const X = px(sx), Y = pz(sz);
      for (let a = 0; a < 3; a++) {
        const an = a * Math.PI / 3;
        line([[X - Math.cos(an) * 8, Y - Math.sin(an) * 8], [X + Math.cos(an) * 8, Y + Math.sin(an) * 8]], 1, INK, 0.9);
      }
      letter('where M. and I', X, Y - 24, { size: 14 });
      g.strokeStyle = '#21160d'; g.lineWidth = 1.7; g.globalAlpha = 0.9; g.lineJoin = 'round';
      g.beginPath(); g.moveTo(X - 62, Y - 34);
      for (let k = 0; k < 26; k++) g.lineTo(X - 60 + k * 4.8 + (rnd() - 0.5) * 3, Y - 37 + (k % 2) * 14 + (rnd() - 0.5) * 3);
      g.stroke();
      g.fillStyle = '#2a1d12'; g.globalAlpha = 0.85;
      g.beginPath(); for (let a = 0; a < 6.3; a += 0.4) { const r = 3.5 + rnd() * 2.5; g.lineTo(X + 8 + Math.cos(a) * r, Y - 29 + Math.sin(a) * r * 0.7); } g.fill();
      g.globalAlpha = 1;
    }

    // ---- neat line, then the sheet's two folds over everything
    line([[30, 30], [CW - 30, 31], [CW - 31, CH - 30], [31, CH - 31], [30, 30]], 1.4, INK, 0.85);
    line([[36, 36], [CW - 36, 37], [CW - 37, CH - 36], [37, CH - 37], [36, 36]], 0.6, INK, 0.7);
    for (const [ax, ay, bx, by] of [[CW / 2, 4, CW / 2 + 3, CH - 4], [4, CH / 2, CW - 4, CH / 2 - 2]]) {
      g.strokeStyle = 'rgba(245,236,214,0.5)'; g.lineWidth = 3; g.beginPath(); g.moveTo(ax, ay); g.lineTo(bx, by); g.stroke();
      g.strokeStyle = 'rgba(90,64,40,0.18)'; g.lineWidth = 1.2; g.beginPath(); g.moveTo(ax + 2, ay + 2); g.lineTo(bx + 2, by + 2); g.stroke();
    }
    this.base = c;
  }

  // marks: [{ x, z, label, kind: 'x'|'o'|'line', pts, dy }]
  draw(marks, player, heading, cv = this.cv) {
    if (!this.base) this.drawBase();
    if (cv.width !== CW || cv.height !== CH) { cv.width = CW; cv.height = CH; }
    const g = cv.getContext('2d');
    g.clearRect(0, 0, CW, CH);
    g.drawImage(this.base, 0, 0);
    const rnd = mulberry32(5);
    const pen = (pts) => {
      g.beginPath();
      pts.forEach(([x, y], n) => { const jx = (vnoise(x * 0.2, y * 0.2) - 0.5) * 1.4, jy = (vnoise(x * 0.2 + 9, y * 0.2) - 0.5) * 1.4; n ? g.lineTo(x + jx, y + jy) : g.moveTo(x + jx, y + jy); });
      g.stroke();
    };
    const write = (t, x, y) => {
      g.font = `italic 15px ${FONT}`; g.textAlign = 'left';
      let cx = x;
      for (const ch of t) {
        g.save(); g.translate(cx, y + (rnd() - 0.5) * 1.2); g.rotate(-0.05 + (rnd() - 0.5) * 0.08);
        g.strokeStyle = 'rgba(222,210,182,0.8)'; g.lineWidth = 3.5; g.lineJoin = 'round'; g.strokeText(ch, 0, 0);
        g.fillStyle = LEAD; g.globalAlpha = 0.75 + rnd() * 0.2; g.fillText(ch, 0, 0); g.globalAlpha = 1;
        g.restore();
        cx += g.measureText(ch).width;
      }
    };
    // pencil notes find a free spot, with a leader line when they had to move away
    const cab = LAYOUT.cabin;
    const taken = WORLDSHEET ? [] : [[px(cab.x) - 72, pz(cab.z) - 38, 144, 26], [px(LAYOUT.hollow.x) + 46, pz(LAYOUT.hollow.z) - 16, 112, 26]];
    for (const m of marks) if (m.kind !== 'line') taken.push([px(m.x) - 8, pz(m.z) - 8, 16, 16]);
    const hit = (r) => taken.some((t) => r[0] < t[0] + t[2] && r[0] + r[2] > t[0] && r[1] < t[1] + t[3] && r[1] + r[3] > t[1]);
    const note = (t, X, Y, pref) => {
      g.font = `italic 15px ${FONT}`;
      const w = g.measureText(t).width + 4;
      const C = [[12, pref], [-12 - w, pref]];
      for (const dy of [-20, 26, -40, 46, -60, 66, -80]) C.push([22, dy], [-22 - w, dy]);
      let best = C[C.length - 1];
      for (const c of C) if (!hit([X + c[0], Y + c[1] - 13, w, 17])) { best = c; break; }
      taken.push([X + best[0], Y + best[1] - 13, w, 17]);
      if (Math.abs(best[1] - pref) > 10) {
        g.globalAlpha = 0.6; g.lineWidth = 0.8;
        pen([[X + Math.sign(best[0]) * 6, Y + Math.sign(best[1]) * 3], [X + (best[0] > 0 ? best[0] - 2 : best[0] + w + 2), Y + best[1] - 5]]);
        g.globalAlpha = 1; g.lineWidth = 1.3;
      }
      write(t, X + best[0], Y + best[1]);
    };
    g.strokeStyle = LEAD; g.lineWidth = 1.3; g.lineCap = 'round'; g.lineJoin = 'round';
    for (const m of marks) {
      if (m.kind === 'line') {
        const P = m.pts.map(([x, z]) => [px(x), pz(z)]);
        g.setLineDash([5, 5]); g.globalAlpha = 0.85; pen(P); g.setLineDash([]); g.globalAlpha = 1;
        const [ex, ey] = P[P.length - 1], [qx, qy] = P[P.length - 2];
        const a = Math.atan2(ey - qy, ex - qx);
        pen([[ex - Math.cos(a - 0.5) * 9, ey - Math.sin(a - 0.5) * 9], [ex, ey], [ex - Math.cos(a + 0.5) * 9, ey - Math.sin(a + 0.5) * 9]]);
        if (m.label) note(m.label, ex, ey, 4);
        continue;
      }
      const X = px(m.x), Y = pz(m.z);
      if (m.kind === 'p') { // a place found on the journey: ringed in pencil, named in his hand
        if (!WORLDSHEET) continue;
        pen(Array.from({ length: 12 }, (_, n) => [X + Math.cos(n / 10 * 6.6) * 5, Y + Math.sin(n / 10 * 6.6) * 4.5]));
        if (m.label) note(m.label, X, Y, 5);
        continue;
      }
      if (m.kind === 'o') pen(Array.from({ length: 14 }, (_, n) => [X + Math.cos(n / 12 * 6.6) * 7, Y + Math.sin(n / 12 * 6.6) * 6]));
      else { pen([[X - 6, Y - 6], [X + 6, Y + 6]]); pen([[X + 6, Y - 6], [X - 6, Y + 6]]); }
      if (m.label) note(m.label, X, Y, 5);
    }
    if (player) { // where he stands, in red crayon
      const X = px(player.x), Y = pz(player.z);
      g.save(); g.translate(X, Y); g.rotate(Math.PI - heading);
      g.fillStyle = '#9a2b1f'; g.globalAlpha = 0.85;
      g.beginPath(); g.moveTo(0, -13); g.lineTo(8, 9); g.lineTo(0, 4); g.lineTo(-8, 9); g.closePath(); g.fill();
      g.strokeStyle = '#6e1d14'; g.lineWidth = 1; g.stroke();
      g.restore(); g.globalAlpha = 1;
    }
  }
  // ---------------------------------------------------------------- the Crown's map of all Eirn
  drawWorldBase() {
    const c = document.createElement('canvas'); c.width = CW; c.height = CH;
    const g = c.getContext('2d');
    const rnd = mulberry32(23);
    const jit = (x, y, k = 1) => [(vnoise(x * 0.09, y * 0.09) - 0.5) * 1.6 * k, (vnoise(x * 0.09 + 31, y * 0.09 - 17) - 0.5) * 1.6 * k];
    const N = GW * GH;
    const H = new Float32Array(N), E = new Float32Array(N), F = new Float32Array(N), Mm = new Float32Array(N);
    for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) {
      const x = X0 + i * SG * S, z = Z0 + j * SG * S, k = j * GW + i;
      H[k] = terrainHeight(x, z);
      E[k] = lakeDistWorld(x, z);
      F[k] = E[k] < 1.07 ? 0 : forestDensity(x, z);
      Mm[k] = mountainMask(x, z);
    }
    const bil = (A, X, Y) => {
      const gx = Math.max(0, Math.min(GW - 1.001, X / SG)), gy = Math.max(0, Math.min(GH - 1.001, Y / SG));
      const i = gx | 0, j = gy | 0, fx = gx - i, fy = gy - j, k = j * GW + i;
      return (A[k] * (1 - fx) + A[k + 1] * fx) * (1 - fy) + (A[k + GW] * (1 - fx) + A[k + GW + 1] * fx) * fy;
    };
    // paper, with a cold wash on the high ground and the waters
    const img = g.createImageData(CW, CH), d = img.data;
    for (let y = 0; y < CH; y++) for (let x = 0; x < CW; x++) {
      const o = (y * CW + x) * 4;
      const edgeN = vnoise(x * 0.06 + y * 0.002, y * 0.06 + x * 0.001) * 7 + vnoise(x * 0.35, y * 0.35) * 2;
      const ex = Math.min(x, CW - 1 - x, y, CH - 1 - y) - edgeN;
      if (ex < 2) { d[o + 3] = 0; continue; }
      const n1 = vnoise(x * 0.004, y * 0.004), n2 = vnoise(x * 0.02 + 5, y * 0.02), n3 = vnoise(x * 0.5, y * 0.5);
      let r = 220, gg = 208, b = 180;
      const tone = (n1 - 0.5) * 22 + (n2 - 0.5) * 8 + (n3 - 0.5) * 6;
      r += tone; gg += tone * 0.95; b += tone * 0.8;
      const age = Math.max(0, 1 - ex / 70);
      r -= age * age * 40; gg -= age * age * 48; b -= age * age * 58;
      if (ex < 5) { r -= 25; gg -= 30; b -= 36; }
      const hi = Math.min(1, Math.max(0, (bil(H, x, y) - 60) / 140)) * 0.16;
      r = r * (1 - hi) + 150 * hi; gg = gg * (1 - hi) + 150 * hi; b = b * (1 - hi) + 150 * hi;
      const e = bil(E, x, y);
      if (e < 1.0) { const k = 0.12 + Math.max(0, 1 - (1 - e) / 0.06) * 0.08; r = r * (1 - k) + 92 * k; gg = gg * (1 - k) + 120 * k; b = b * (1 - k) + 140 * k; }
      d[o] = r; d[o + 1] = gg; d[o + 2] = b; d[o + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    for (let i = 0; i < 110; i++) { const x = 20 + rnd() * (CW - 40), y = 20 + rnd() * (CH - 40), r = 0.6 + rnd() * rnd() * 4; g.fillStyle = `rgba(120,80,40,${0.07 + rnd() * 0.14})`; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); }
    const line = (pts, w, col, a = 1) => {
      g.strokeStyle = col; g.globalAlpha = a; g.lineWidth = w; g.lineCap = 'round'; g.lineJoin = 'round';
      g.beginPath(); pts.forEach(([x, y], n) => { const [jx, jy] = jit(x, y); n ? g.lineTo(x + jx, y + jy) : g.moveTo(x + jx, y + jy); }); g.stroke(); g.globalAlpha = 1;
    };
    const SEGS = { 1: [[3, 0]], 2: [[0, 1]], 3: [[3, 1]], 4: [[1, 2]], 5: [[3, 0], [1, 2]], 6: [[0, 2]], 7: [[3, 2]], 8: [[2, 3]], 9: [[2, 0]], 10: [[0, 1], [2, 3]], 11: [[2, 1]], 12: [[1, 3]], 13: [[1, 0]], 14: [[0, 3]] };
    const contour = (A, level, w, col, a) => {
      g.strokeStyle = col; g.globalAlpha = a; g.lineWidth = w; g.lineCap = 'round'; g.beginPath();
      for (let j = 0; j < GH - 1; j++) for (let i = 0; i < GW - 1; i++) {
        const k = j * GW + i, v0 = A[k] - level, v1 = A[k + 1] - level, v2 = A[k + GW + 1] - level, v3 = A[k + GW] - level;
        const idx = (v0 > 0 ? 1 : 0) | (v1 > 0 ? 2 : 0) | (v2 > 0 ? 4 : 0) | (v3 > 0 ? 8 : 0);
        if (idx === 0 || idx === 15) continue;
        const X = i * SG, Y = j * SG;
        const ed = [[X + SG * v0 / (v0 - v1), Y], [X + SG, Y + SG * v1 / (v1 - v2)], [X + SG * v3 / (v3 - v2), Y + SG], [X, Y + SG * v0 / (v0 - v3)]];
        for (const [p, q] of SEGS[idx]) { const [ax, ay] = ed[p], [bx, by] = ed[q]; g.moveTo(ax, ay); g.lineTo(bx, by); }
      }
      g.stroke(); g.globalAlpha = 1;
    };
    for (let h = 20; h < 400; h += 20) contour(H, h + 0.01, h % 100 === 0 ? 0.9 : 0.55, SEPIA, h % 100 === 0 ? 0.42 : 0.18);
    // hachures down every steep side
    for (let y = 40; y < CH - 40; y += 5) for (let x = 40 + (y % 10 ? 2.5 : 0); x < CW - 40; x += 5) {
      const xx = x + (rnd() - 0.5) * 2.5, yy = y + (rnd() - 0.5) * 2.5;
      if (bil(E, xx, yy) < 1.05) continue;
      const hx = (bil(H, xx + 4, yy) - bil(H, xx - 4, yy)) / (8 * S), hy = (bil(H, xx, yy + 4) - bil(H, xx, yy - 4)) / (8 * S);
      const sl = Math.hypot(hx, hy);
      if (sl < 0.14) continue;
      const L = Math.min(8, 2 + sl * 7), ux = -hx / sl, uy = -hy / sl;
      g.strokeStyle = SEPIA; g.globalAlpha = Math.min(0.75, 0.12 + sl * 0.6); g.lineWidth = Math.min(1.2, 0.45 + sl * 0.6);
      g.beginPath(); g.moveTo(xx, yy); g.lineTo(xx + ux * L, yy + uy * L); g.stroke();
    }
    g.globalAlpha = 1;
    // the waters: shore lines, lining, rivers in ink
    [[0.99, 0.5], [0.97, 0.32], [0.94, 0.2], [0.9, 0.12]].forEach(([lv, a]) => contour(E, lv, 0.7, '#4a5a66', a));
    contour(E, 1.0, 1.6, INK, 0.9);
    for (const R of RIVERS) {
      const pts = []; for (let s = 0; s <= R.L; s += 12) { const [x, z] = R.at(s); pts.push([px(x), pz(z)]); }
      line(pts, Math.max(1.2, R.w / S * 0.9), '#4a5a66', 0.75); line(pts, 0.6, INK, 0.7);
    }
    // forest: small massed conifers where it is thick; peaks drawn in the old way on the mountains
    const labels = [];
    const free = (x, y) => !labels.some(([a, b, w, h]) => x > a && x < a + w && y > b && y < b + h);
    labels.push([40, 40, 640, 110], [CW - 175, 52, 130, 130], [40, CH - 105, 420, 60], [CW - 420, CH - 90, 380, 50]);
    const REG = [['THE IRON MOUNTAINS', 20, -1120, 17, 6], ['THE GREAT NORTHERN FOREST', -120, -560, 15, 4], ['THE WHITE PLAINS', 760, 220, 16, 5], ['THE LAKELANDS', 700, -300, 15, 4], ['THE WITCHES\' WILDS', -760, -330, 15, 4], ['THE OLD KINGDOM', 120, 950, 16, 5], ['THE BORDER COUNTRY', 40, 120, 12, 3]];
    for (const [t, x, z, sz, sp] of REG) { const w = t.length * (sz * 0.72 + sp); labels.push([px(x) - w / 2 - 6, pz(z) - sz - 6, w + 12, sz + 14]); }
    const trees = [];
    for (let y = 44; y < CH - 34; y += 7) for (let x = 44; x < CW - 34; x += 6) {
      const xx = x + (rnd() - 0.5) * 5, yy = y + (rnd() - 0.5) * 5;
      const f = bil(F, xx, yy), m = bil(Mm, xx, yy);
      if (f < 0.25 || m > 0.55 || !free(xx, yy)) continue;
      if (rnd() > f * 0.55) continue;
      trees.push([xx, yy, 4 + rnd() * 3]);
    }
    trees.sort((a, b) => a[1] - b[1]);
    for (const [x, y, h] of trees) {
      const w = h * 0.36;
      g.fillStyle = INK; g.globalAlpha = 0.22; g.beginPath(); g.moveTo(x, y - h); g.lineTo(x + w, y); g.lineTo(x, y); g.closePath(); g.fill();
      g.globalAlpha = 0.65; g.strokeStyle = INK; g.lineWidth = 0.6;
      g.beginPath(); g.moveTo(x - w, y); g.lineTo(x, y - h); g.lineTo(x + w, y); g.moveTo(x, y); g.lineTo(x, y + h * 0.2); g.stroke();
    }
    g.globalAlpha = 1;
    const peaks = [];
    for (let y = 50; y < CH - 40; y += 22) for (let x = 50; x < CW - 40; x += 20) {
      const xx = x + (rnd() - 0.5) * 14, yy = y + (rnd() - 0.5) * 14;
      if (bil(Mm, xx, yy) < 0.7 || !free(xx, yy) || bil(H, xx, yy) < 90) continue;
      peaks.push([xx, yy, 10 + rnd() * 8 + Math.min(10, bil(H, xx, yy) / 30)]);
    }
    peaks.sort((a, b) => a[1] - b[1]);
    for (const [x, y, h] of peaks) {
      const w = h * 0.7;
      g.fillStyle = PAPER; g.globalAlpha = 0.9; g.beginPath(); g.moveTo(x - w, y); g.lineTo(x - w * 0.1, y - h); g.lineTo(x + w, y); g.closePath(); g.fill();
      g.globalAlpha = 0.8; g.strokeStyle = INK; g.lineWidth = 0.8; g.beginPath(); g.moveTo(x - w, y); g.lineTo(x - w * 0.1, y - h); g.lineTo(x + w, y); g.stroke();
      g.globalAlpha = 0.5; g.lineWidth = 0.6; g.beginPath(); for (let k = 1; k < 6; k++) { const t = k / 6; g.moveTo(x - w * 0.1 + w * 1.1 * t * 0.9, y - h * (1 - t)); g.lineTo(x - w * 0.1 + w * 0.5 * t, y - h * (1 - t) + h * 0.25 * t); } g.stroke();
    }
    g.globalAlpha = 1;
    // roads in double line, the border country's own lanes too
    const road = (pts) => {
      const P = pts.map(([x, z]) => [px(x), pz(z)]);
      const off = (sd) => P.map(([x, y], n) => { const [x0, y0] = P[Math.max(0, n - 1)], [x1, y1] = P[Math.min(P.length - 1, n + 1)]; const Ln = Math.hypot(x1 - x0, y1 - y0) || 1; return [x + (-(y1 - y0) / Ln) * sd, y + ((x1 - x0) / Ln) * sd]; });
      g.fillStyle = PAPER; g.globalAlpha = 0.9; g.beginPath(); [...off(-2.2), ...off(2.2).reverse()].forEach(([x, y], n) => n ? g.lineTo(x, y) : g.moveTo(x, y)); g.fill(); g.globalAlpha = 1;
      line(off(-1.8), 0.7, INK, 0.85); line(off(1.8), 0.7, INK, 0.85);
    };
    for (const R of Object.values(ROADS)) road(R.pts);
    road(PATH);
    // places: small ink marks, unnamed until someone has been there
    for (const p of PLACES) {
      const X = px(p.x), Y = pz(p.z);
      g.strokeStyle = INK; g.fillStyle = INK; g.lineWidth = 0.9; g.globalAlpha = 0.85;
      if (['harrow', 'woodcutter', 'ferry', 'stillwater', 'witch'].includes(p.id)) { g.fillStyle = PAPER; g.fillRect(X - 3.5, Y - 3, 7, 6); g.strokeRect(X - 3.5, Y - 3, 7, 6); }
      else if (['greyspire', 'fort', 'gate'].includes(p.id)) { g.fillRect(X - 2, Y - 6, 4, 8); g.fillRect(X - 3.5, Y - 7, 7, 2); }
      else { g.beginPath(); g.arc(X, Y, 2.2, 0, 7); g.fill(); }
      g.globalAlpha = 1;
    }
    // Hollow and the border cabin
    { const H0 = LAYOUT.hollow; g.fillStyle = INK; for (const a of [0.85, 1.6, 2.35, 3.95, 4.7, 5.45]) g.fillRect(px(H0.x + Math.sin(a) * 16) - 2, pz(H0.z + Math.cos(a) * 16) - 2, 4, 4); }
    g.fillStyle = INK; g.fillRect(px(LAYOUT.cabin.x) - 3, pz(LAYOUT.cabin.z) - 3, 6, 6);
    // lettering
    const letter = (txt, x, y, { size = 14, style = 'italic', spacing = 0, col = INK, align = 'center', halo = true, rot = 0 } = {}) => {
      g.font = `${style} ${size}px ${FONT}`; g.textAlign = 'left';
      const ws = [...txt].map((ch) => g.measureText(ch).width + spacing);
      const W = ws.reduce((sm, v) => sm + v, 0) - spacing;
      let cx = align === 'center' ? -W / 2 : align === 'right' ? -W : 0;
      g.save(); g.translate(x, y); g.rotate(rot);
      [...txt].forEach((ch, n) => {
        g.save(); g.translate(cx, (rnd() - 0.5) * size * 0.07); g.rotate((rnd() - 0.5) * 0.07);
        if (halo) { g.strokeStyle = 'rgba(220,207,178,0.85)'; g.lineWidth = 3.5; g.lineJoin = 'round'; g.strokeText(ch, 0, 0); }
        g.fillStyle = col; g.globalAlpha = 0.8 + rnd() * 0.18; g.fillText(ch, 0, 0); g.globalAlpha = 1;
        g.restore(); cx += ws[n];
      });
      g.restore();
    };
    letter('THE KINGDOM OF EIRN', 58, 82, { size: 30, style: 'normal', spacing: 5, align: 'left', halo: false });
    line([[58, 96], [330, 94], [660, 96]], 1, INK, 0.8);
    letter('as far as the Crown\'s surveyors went, and came back', 58, 118, { size: 13, align: 'left', halo: false, col: SEPIA });
    const R0 = (name, x, z, size = 15, sp = 4) => letter(name, px(x), pz(z), { size, style: 'normal', spacing: sp, col: SEPIA });
    for (const r of REG) R0(...r);
    for (const L of LAKES) letter(L.name, px(L.x), pz(L.z) + 4, { size: 12, col: '#2b3a46' });
    letter('Long Lake', px(LAYOUT.lake.x), pz(LAYOUT.lake.z) + 4, { size: 12, col: '#2b3a46' });
    letter('the Ashen', px(395), pz(-330), { size: 11, col: '#2b3a46', rot: -1.0 });
    letter('Hollow', px(LAYOUT.hollow.x) + 14, pz(LAYOUT.hollow.z) + 4, { size: 12, align: 'left' });
    letter('the north road', px(-40), pz(-420), { size: 11, rot: -Math.PI / 2 + 0.1 });
    letter('the east road', px(700), pz(110), { size: 11 });
    letter('the south road', px(-10), pz(560), { size: 11, rot: -Math.PI / 2 });
    { // compass rose
      const cx = CW - 112, cy = 118, R = 46;
      line(Array.from({ length: 41 }, (_, n) => [cx + Math.cos(n / 40 * 6.283) * (R - 14), cy + Math.sin(n / 40 * 6.283) * (R - 14)]), 0.8, INK, 0.8);
      g.strokeStyle = INK; g.lineWidth = 0.8;
      for (let k = 0; k < 8; k++) {
        const a = k * Math.PI / 4 - Math.PI / 2, L = k % 2 ? R * 0.55 : R, wv = k % 2 ? 4 : 6;
        const tx = cx + Math.cos(a) * L, ty = cy + Math.sin(a) * L;
        const rx = cx + Math.cos(a + Math.PI / 4) * wv, ry = cy + Math.sin(a + Math.PI / 4) * wv, lx = cx + Math.cos(a - Math.PI / 4) * wv, ly = cy + Math.sin(a - Math.PI / 4) * wv;
        g.fillStyle = INK; g.globalAlpha = 0.85; g.beginPath(); g.moveTo(cx, cy); g.lineTo(rx, ry); g.lineTo(tx, ty); g.closePath(); g.fill();
        g.globalAlpha = 1; g.beginPath(); g.moveTo(cx, cy); g.lineTo(lx, ly); g.lineTo(tx, ty); g.lineTo(rx, ry); g.closePath(); g.stroke();
      }
      letter('N', cx, cy - R - 7, { size: 18, style: 'normal', halo: false });
    }
    { // scale: a league in four parts (a league here being some three thousand yards)
      const x0 = 62, y0 = CH - 72, seg = 685 / S;
      for (let k = 0; k < 4; k++) { g.fillStyle = k % 2 ? PAPER : INK; g.globalAlpha = 0.85; g.fillRect(x0 + k * seg / 4, y0, seg / 4, 4); }
      g.globalAlpha = 1; g.strokeStyle = INK; g.lineWidth = 0.8; g.strokeRect(x0, y0, seg, 4);
      letter('0', x0, y0 - 6, { size: 11, halo: false }); letter('one league', x0 + seg + 10, y0 + 5, { size: 11, halo: false, align: 'left' });
    }
    letter('copied from the Crown survey of the ninth winter of Odran', CW - 60, CH - 56, { size: 14, align: 'right', halo: false, col: SEPIA });
    line([[30, 30], [CW - 30, 31], [CW - 31, CH - 30], [31, CH - 31], [30, 30]], 1.4, INK, 0.85);
    line([[36, 36], [CW - 36, 37], [CW - 37, CH - 36], [37, CH - 37], [36, 36]], 0.6, INK, 0.7);
    for (const [ax, ay, bx, by] of [[CW / 2, 4, CW / 2 + 3, CH - 4], [4, CH / 2, CW - 4, CH / 2 - 2]]) {
      g.strokeStyle = 'rgba(245,236,214,0.5)'; g.lineWidth = 3; g.beginPath(); g.moveTo(ax, ay); g.lineTo(bx, by); g.stroke();
      g.strokeStyle = 'rgba(90,64,40,0.18)'; g.lineWidth = 1.2; g.beginPath(); g.moveTo(ax + 2, ay + 2); g.lineTo(bx + 2, by + 2); g.stroke();
    }
    this.base = c;
  }

  // ---- the mini map: a round window on the sheet, north up, centred on him
  mini(el, marks, player, heading, now, target) {
    if (!this.sheet) { this.sheet = document.createElement('canvas'); this.sheet.width = CW; this.sheet.height = CH; }
    // the pencil marks change rarely: redraw the sheet copy every few seconds
    if (!this.sheetT || now - this.sheetT > 3000 || marks.length !== this.sheetN) { this.draw(marks, null, 0, this.sheet); this.sheetT = now; this.sheetN = marks.length; }
    const dpr = Math.min(2, devicePixelRatio || 1), size = Math.round(el.clientWidth * dpr);
    if (el.width !== size || el.height !== size) { el.width = size; el.height = size; }
    const g = el.getContext('2d');
    const R = this.miniR; // metres from centre to rim
    const k = size / (2 * R / S);
    g.save();
    g.clearRect(0, 0, size, size);
    g.beginPath(); g.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2); g.clip();
    g.fillStyle = PAPER; g.fillRect(0, 0, size, size);
    g.translate(size / 2, size / 2); g.scale(k, k); g.translate(-px(player.x), -pz(player.z));
    g.drawImage(this.sheet, 0, 0);
    g.restore();
    // him, in red crayon
    g.save(); g.translate(size / 2, size / 2); g.rotate(Math.PI - heading); g.scale(dpr, dpr);
    g.fillStyle = '#9a2b1f'; g.strokeStyle = '#5a170f'; g.lineWidth = 1;
    g.beginPath(); g.moveTo(0, -9); g.lineTo(6, 7); g.lineTo(0, 3.5); g.lineTo(-6, 7); g.closePath(); g.fill(); g.stroke();
    g.restore();
    // where to go: a red ring when it is in view, a red pointer on the rim when it is not
    if (target) {
      const dx = target.x - player.x, dz = target.z - player.z, dm = Math.hypot(dx, dz);
      const rr = size / 2, inR = dm < R * 0.86;
      const rpx = inR ? dm * k / S : rr - 13 * dpr, ang = Math.atan2(dz, dx);
      const X = rr + Math.cos(ang) * rpx, Y = rr + Math.sin(ang) * rpx;
      const pulse = 1 + 0.18 * Math.sin(now / 180);
      g.save(); g.translate(X, Y); g.scale(dpr, dpr);
      g.strokeStyle = '#b3261a'; g.fillStyle = '#b3261a'; g.lineWidth = 2.2;
      if (inR) { g.beginPath(); g.arc(0, 0, 6 * pulse, 0, Math.PI * 2); g.stroke(); g.beginPath(); g.arc(0, 0, 2, 0, Math.PI * 2); g.fill(); }
      else { g.rotate(ang); g.beginPath(); g.moveTo(9 * pulse, 0); g.lineTo(-4, -6.5); g.lineTo(-1, 0); g.lineTo(-4, 6.5); g.closePath(); g.fill(); }
      g.restore();
    }
    // N tick on the rim
    g.fillStyle = INK; g.font = `${11 * dpr}px ${FONT}`; g.textAlign = 'center'; g.fillText('N', size / 2, 13 * dpr);
  }
  open(marks, player, heading) { this.draw(marks, player, heading); this.el.classList.add('on'); }
  close() { this.el.classList.remove('on'); }
}
