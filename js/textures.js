// Procedural pixel-art textures. Every texture is painted per pixel from a
// tiny, hand-picked palette so that the result reads as deliberate pixel art.
import * as THREE from 'three';
import { mulberry32, vnoise, clamp } from './util.js?v=1796937818';

const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const pal = (list) => list.map(hex);
const pick = (p, v) => p[clamp(Math.floor(v * p.length), 0, p.length - 1)];

function make(w, h, seed, fn, { alpha = false, mip = true, srgb = true, repeat = true } = {}) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(w, h);
  const rng = mulberry32(seed);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const col = fn(x, y, rng);
      const i = (y * w + x) * 4;
      img.data[i] = col[0]; img.data[i + 1] = col[1]; img.data[i + 2] = col[2];
      img.data[i + 3] = col.length > 3 ? col[3] : 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.magFilter = THREE.NearestFilter;
  t.minFilter = mip ? THREE.NearestMipmapLinearFilter : THREE.NearestFilter;
  t.generateMipmaps = mip;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  else t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 1;
  if (!alpha) t.format = THREE.RGBAFormat;
  return t;
}

// tileable value noise on a w x h grid
function tnoise(x, y, sx, sy, w, h, seed = 0) {
  const fx = (x / w) * sx, fy = (y / h) * sy;
  const ix = Math.floor(fx), iy = Math.floor(fy);
  const tx = fx - ix, ty = fy - iy;
  const ux = tx * tx * (3 - 2 * tx), uy = ty * ty * (3 - 2 * ty);
  const H = (a, b) => vnoise(((a % sx) + sx) % sx + seed * 31, ((b % sy) + sy) % sy - seed * 17);
  const a = H(ix, iy), b = H(ix + 1, iy), c = H(ix, iy + 1), d = H(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => v / 16 - 0.47);
const dith = (x, y) => BAYER[(y & 3) * 4 + (x & 3)];

export function createTextures() {
  const T = {};

  const snowP = pal(['#b7c4d4', '#c8d3e0', '#d6dfea', '#e2e9f1', '#edf2f7', '#f6f9fc']);
  T.snow = make(64, 64, 11, (x, y, r) => {
    let v = tnoise(x, y, 4, 4, 64, 64, 1) * 0.55 + tnoise(x, y, 16, 16, 64, 64, 2) * 0.3 + r() * 0.15;
    v += dith(x, y) * 0.18;
    if (r() < 0.012) return hex('#ffffff');
    if (r() < 0.01) return hex('#a3b3c7');
    return pick(snowP, v);
  });

  const barkP = pal(['#16151a', '#211e24', '#2c272c', '#383136', '#463d3f', '#574b49']);
  T.bark = make(32, 64, 12, (x, y, r) => {
    const ridge = Math.abs(Math.sin((x + tnoise(x, y, 2, 8, 32, 64, 3) * 6) * 0.9));
    let v = ridge * 0.55 + tnoise(x, y, 4, 16, 32, 64, 4) * 0.3 + r() * 0.2 + dith(x, y) * 0.15;
    if (r() < 0.015) return hex('#7d8ea3');
    return pick(barkP, v);
  });

  const needleP = pal(['#6f7579', '#8f9599', '#b0b4b7', '#ced1d3', '#e9ebec', '#ffffff']);
  T.needles = make(32, 32, 13, (x, y, r) => {
    let v = tnoise(x, y, 8, 8, 32, 32, 5) * 0.5 + r() * 0.5;
    return pick(needleP, v * 0.9 + 0.1);
  });

  const logP = pal(['#21170f', '#2f2116', '#3d2b1c', '#4c3523', '#5c412b', '#6b4d34']);
  T.log = make(64, 32, 14, (x, y, r) => {
    const grain = tnoise(x, y, 2, 8, 64, 32, 6);
    let v = grain * 0.5 + Math.abs(Math.sin(y * 0.8 + grain * 5)) * 0.3 + r() * 0.2 + dith(x, y) * 0.12;
    if ((x * 7 + y * 3) % 61 === 0) return logP[0];
    return pick(logP, v);
  });

  const plankP = pal(['#1d1510', '#2a1f17', '#38291e', '#463326', '#55402f', '#634b38']);
  T.planks = make(64, 64, 15, (x, y, r) => {
    const px = x % 11;
    if (px === 0) return hex('#120d0a');
    const board = Math.floor(x / 11);
    const off = (board * 23) % 64;
    if ((y + off) % 64 === 0) return hex('#150f0b');
    let v = tnoise(x, y + off, 4, 3, 64, 64, 7 + board) * 0.45 + Math.abs(Math.sin(px * 1.3 + y * 0.05)) * 0.2 + r() * 0.25 + 0.1 + dith(x, y) * 0.12;
    if (px === 1) v -= 0.25;
    return pick(plankP, v);
  });

  const floorP = pal(['#2a1d14', '#3a291c', '#4a3524', '#5a422e', '#6b5039', '#7a5c42']);
  T.floor = make(64, 64, 16, (x, y, r) => {
    const py = y % 9;
    if (py === 0) return hex('#170f0a');
    const board = Math.floor(y / 9);
    const off = (board * 37) % 64;
    if ((x + off) % 64 === 0) return hex('#1a120c');
    let v = tnoise(x + off, y, 3, 6, 64, 64, 9 + board) * 0.5 + r() * 0.25 + 0.15 + dith(x, y) * 0.12;
    return pick(floorP, v);
  });

  const roofP = pal(['#15110f', '#1e1915', '#28211c', '#322a23', '#3d342b']);
  T.roof = make(64, 64, 17, (x, y, r) => {
    const row = Math.floor(y / 8);
    const sx = (x + row * 5) % 10;
    if (y % 8 === 7 || sx === 0) return hex('#0d0a09');
    let v = tnoise(x, y, 8, 8, 64, 64, 8) * 0.5 + (y % 8) / 14 + r() * 0.2;
    return pick(roofP, v);
  });

  const stoneP = pal(['#23262c', '#30343b', '#3e434b', '#4d535b', '#5d636b', '#6e747b']);
  T.stone = make(64, 64, 18, (x, y, r) => {
    // irregular stone blocks
    const rowH = 10;
    const row = Math.floor(y / rowH);
    const off = (row * 13) % 64;
    const bw = 14 + ((row * 7) % 5);
    const bx = (x + off) % bw;
    const by = y % rowH;
    if (by === 0 || bx === 0) return hex('#16181c');
    const id = Math.floor((x + off) / bw) * 31 + row * 7;
    let v = 0.35 + ((id * 0.618) % 1) * 0.35 + tnoise(x, y, 8, 8, 64, 64, 9) * 0.2 + r() * 0.1 - (by === 1 || bx === 1 ? -0.15 : 0) - (by === rowH - 1 ? 0.15 : 0);
    if (r() < 0.02) return hex('#9aa7b6');
    return pick(stoneP, v);
  });

  const fabricP = pal(['#1a1d23', '#22262d', '#2b3038', '#353a43', '#40464f', '#4c525c']);
  T.fabric = make(32, 32, 19, (x, y, r) => {
    let v = 0.35 + ((x + y) % 2) * 0.08 + tnoise(x, y, 4, 4, 32, 32, 10) * 0.35 + r() * 0.15 + dith(x, y) * 0.1;
    if (y % 16 === 0 && r() < 0.6) v -= 0.3; // seams
    return pick(fabricP, v);
  });

  const leatherP = pal(['#17110d', '#211812', '#2d2018', '#3a2a1f', '#4a3628']);
  T.leather = make(32, 32, 20, (x, y, r) => {
    let v = tnoise(x, y, 4, 4, 32, 32, 11) * 0.6 + r() * 0.3 + dith(x, y) * 0.1;
    if (x % 16 === 1 && y % 3 === 0) return hex('#5c4a3a'); // stitching
    return pick(leatherP, v);
  });

  const furP = pal(['#2a2724', '#3a3530', '#4b443d', '#5d554c', '#71685e']);
  T.fur = make(32, 32, 21, (x, y, r) => {
    let v = Math.abs(Math.sin(x * 1.7 + tnoise(x, y, 4, 4, 32, 32, 12) * 8)) * 0.5 + r() * 0.4;
    return pick(furP, v);
  });

  const grassP = pal(['#2e2722', '#3e352c', '#52463a', '#665848', '#7d6d58', '#94836a']);
  T.grass = make(32, 32, 22, () => [0, 0, 0, 0], { alpha: true, repeat: false, mip: false });
  {
    // paint blades onto the grass texture
    const c = T.grass.image, ctx = c.getContext('2d');
    const img = ctx.getImageData(0, 0, 32, 32);
    const rng = mulberry32(99);
    const set = (x, y, col) => {
      if (x < 0 || y < 0 || x > 31 || y > 31) return;
      const i = (y * 32 + x) * 4;
      img.data[i] = col[0]; img.data[i + 1] = col[1]; img.data[i + 2] = col[2]; img.data[i + 3] = 255;
    };
    for (let b = 0; b < 26; b++) {
      let x = 2 + rng() * 28;
      const hgt = 8 + rng() * 22;
      const lean = (rng() - 0.5) * 0.6;
      const shade = rng();
      for (let k = 0; k < hgt; k++) {
        const y = 31 - k;
        const col = pick(grassP, clamp(shade * 0.6 + (k / hgt) * 0.5, 0, 0.999));
        set(Math.round(x), y, col);
        x += lean + (rng() - 0.5) * 0.3;
      }
    }
    // clumps of snow at the base
    for (let x = 0; x < 32; x++) {
      const hh = Math.floor(2 + vnoise(x * 0.4, 3) * 3);
      for (let k = 0; k < hh; k++) if (rng() < 0.75) set(x, 31 - k, k === hh - 1 ? hex('#e6edf4') : hex('#cfd9e5'));
    }
    ctx.putImageData(img, 0, 0);
    T.grass.needsUpdate = true;
  }

  T.shrub = make(32, 32, 23, () => [0, 0, 0, 0], { alpha: true, repeat: false, mip: false });
  {
    const c = T.shrub.image, ctx = c.getContext('2d');
    const img = ctx.getImageData(0, 0, 32, 32);
    const rng = mulberry32(7);
    const set = (x, y, col) => {
      x = Math.round(x); y = Math.round(y);
      if (x < 0 || y < 0 || x > 31 || y > 31) return;
      const i = (y * 32 + x) * 4;
      img.data[i] = col[0]; img.data[i + 1] = col[1]; img.data[i + 2] = col[2]; img.data[i + 3] = 255;
    };
    const twig = (x, y, ang, len, depth) => {
      for (let k = 0; k < len; k++) {
        set(x, y, depth > 1 ? hex('#1a1517') : hex('#2b2426'));
        // snow sits on the upper side of twigs
        if (rng() < 0.22) set(x, y - 1, rng() < 0.5 ? hex('#dbe4ee') : hex('#b9c7d6'));
        x += Math.sin(ang); y -= Math.cos(ang);
        ang += (rng() - 0.5) * 0.3;
      }
      if (depth < 3) {
        twig(x, y, ang - 0.5 - rng() * 0.4, len * 0.6, depth + 1);
        twig(x, y, ang + 0.5 + rng() * 0.4, len * 0.6, depth + 1);
      }
    };
    for (let i = 0; i < 5; i++) twig(10 + rng() * 12, 31, (rng() - 0.5) * 1.2, 7 + rng() * 6, 0);
    ctx.putImageData(img, 0, 0);
    T.shrub.needsUpdate = true;
  }

  // footprint: pressed boot shape with shaded rim (top-left highlight, bottom-right shadow)
  T.footprint = make(8, 16, 24, (x, y) => {
    const cx = 3.5, cy = 7.5;
    const ry = y < 6 ? 3.2 : 2.6; // wider toe than heel
    const dx = (x - cx) / ry, dy = (y - cy) / 7.6;
    const d = dx * dx + dy * dy;
    if (y === 10 && d < 0.9) return [140, 160, 186, 140];
    if (d < 0.55) return [118, 138, 166, 205];
    if (d < 1.0) {
      if (x < cx && y < cy) return [170, 186, 208, 170];
      return [100, 118, 146, 180];
    }
    if (d < 1.35) return [236, 242, 248, 110];
    return [0, 0, 0, 0];
  }, { alpha: true, repeat: false, mip: false });

  T.paw = make(8, 8, 25, (x, y) => {
    const pads = [[4, 5, 1.8], [2, 2, 0.9], [4, 1.5, 0.9], [6, 2, 0.9]];
    for (const [px, py, r] of pads) if ((x - px) ** 2 + (y - py) ** 2 < r * r) return [104, 124, 152, 200];
    return [0, 0, 0, 0];
  }, { alpha: true, repeat: false, mip: false });

  T.soft = make(32, 32, 26, (x, y) => {
    const d = Math.hypot(x - 15.5, y - 15.5) / 15.5;
    const a = clamp(1 - d, 0, 1);
    return [255, 255, 255, Math.round(a * a * 255)];
  }, { alpha: true, repeat: false, srgb: false });

  T.smoke = make(32, 32, 27, (x, y, r) => {
    const d = Math.hypot(x - 15.5, y - 15.5) / 15.5;
    const n = tnoise(x, y, 4, 4, 32, 32, 13);
    const a = clamp((1 - d) * (0.55 + n * 0.8), 0, 1);
    return [255, 255, 255, Math.round(a * a * 255)];
  }, { alpha: true, repeat: false, srgb: false });

  T.fog = make(128, 64, 28, (x, y) => {
    const n = tnoise(x, y, 6, 3, 128, 64, 14) * 0.6 + tnoise(x, y, 12, 6, 128, 64, 15) * 0.4;
    const ex = Math.sin((x / 127) * Math.PI);
    const ey = Math.pow(Math.sin((y / 63) * Math.PI), 1.4);
    const a = clamp((n - 0.25) * 1.6, 0, 1) * ex * ey;
    return [255, 255, 255, Math.round(a * 255)];
  }, { alpha: true, repeat: false, srgb: false });

  T.glow = make(32, 32, 29, (x, y) => {
    const d = Math.hypot(x - 15.5, y - 15.5) / 15.5;
    const a = Math.pow(clamp(1 - d, 0, 1), 2.2);
    return [255, 255, 255, Math.round(a * 255)];
  }, { alpha: true, repeat: false, srgb: false });

  const rugP = pal(['#2a1310', '#4a1d16', '#6b2a1d', '#8a3e26', '#a8673a', '#c9a066']);
  T.rug = make(32, 48, 30, (x, y, r) => {
    const bx = Math.min(x, 31 - x), by = Math.min(y, 47 - y);
    const b = Math.min(bx, by);
    if (b === 0) return rugP[0];
    if (b === 2) return rugP[5];
    if (b < 4) return rugP[1 + ((x + y) % 2)];
    const cx = Math.abs(x - 15.5), cy = Math.abs(y - 23.5);
    const diamond = (cx + cy * 0.66) % 8;
    if (diamond < 1.2) return rugP[4];
    if (diamond < 2.4) return rugP[3];
    return pick(rugP, 0.25 + r() * 0.15);
  });

  const woolP = pal(['#2c2a2c', '#4a2f2a', '#6e3b2e', '#8b5a3c', '#a99070']);
  T.blanket = make(32, 32, 31, (x, y, r) => {
    const stripe = (Math.floor(x / 4) + Math.floor(y / 4)) % 2;
    const band = y % 16 < 2 ? 4 : stripe ? 2 : 1;
    return pick(woolP, clamp(band / 5 + r() * 0.12, 0, 0.99));
  });

  T.paper = make(16, 16, 32, (x, y, r) => {
    if (y % 3 === 1 && x > 2 && x < 13 && r() < 0.7) return hex('#5c5045');
    const v = 200 + Math.floor(r() * 25);
    return [v, v - 8, v - 26];
  });

  const metalP = pal(['#262a30', '#383d45', '#4f555e', '#686f79', '#868d96']);
  T.metal = make(16, 16, 33, (x, y, r) => pick(metalP, tnoise(x, y, 2, 2, 16, 16, 16) * 0.7 + r() * 0.3));

  // Atlas of 4 hand-shaded spruce "paws" (32x24 each). R = shade value
  // (0 = deep needles, 1 = fresh snow); the shader maps it onto a colour ramp.
  {
    const CW = 32, CH = 24;
    const c = document.createElement('canvas');
    c.width = CW * 4; c.height = CH;
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(CW * 4, CH);
    const rng = mulberry32(4711);
    for (let v = 0; v < 4; v++) {
      const top = [], bot = [];
      const arch = 5 + rng() * 3, sag = 3 + rng() * 3;
      for (let x = 0; x < CW; x++) {
        const u = (x - 15.5) / 16;
        top.push(Math.round(4 + arch * u * u + (rng() - 0.5) * 1.6 + (Math.abs(u) > 0.85 ? 2 : 0)));
        // jagged needle tips along the bottom edge
        const tooth = (x + v) % 3 === 0 ? 2 + Math.floor(rng() * 4) : rng() < 0.3 ? 1 : 0;
        bot.push(Math.round(13 + sag * u * u + tooth + (rng() - 0.5)));
      }
      for (let x = 0; x < CW; x++) {
        const u = Math.abs((x - 15.5) / 16);
        if (u > 0.97 - rng() * 0.05) continue;
        for (let y = top[x]; y <= Math.min(CH - 1, bot[x]); y++) {
          const d = (y - top[x]) / Math.max(1, bot[x] - top[x]);
          let s;
          const n = rng();
          if (d < 0.22) s = 0.86 + n * 0.14;                       // snow cap
          else if (d < 0.42) s = n < 0.55 - (d - 0.22) * 2 ? 0.72 + n * 0.2 : 0.42 + n * 0.12; // snow drips
          else if (d < 0.75) s = ((x + y) % 3 === 0 ? 0.36 : 0.28) + n * 0.1; // needles
          else s = 0.1 + n * 0.12;                                  // shadowed underside
          if (y === top[x]) s = 1.0;                                // bright rim of snow
          if (d > 0.4 && n > 0.93) s = 0.5;                         // needle glints
          const i = (y * CW * 4 + v * CW + x) * 4;
          img.data[i] = Math.round(s * 255); img.data[i + 1] = img.data[i]; img.data[i + 2] = img.data[i];
          img.data[i + 3] = 255;
        }
      }
    }
    ctx.putImageData(img, 0, 0);
    const t = new THREE.CanvasTexture(c);
    t.magFilter = THREE.NearestFilter;
    t.minFilter = THREE.NearestMipmapNearestFilter;
    t.generateMipmaps = true;
    t.colorSpace = THREE.NoColorSpace;
    T.clumps = t;
  }

  return T;
}
