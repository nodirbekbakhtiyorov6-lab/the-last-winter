// World generation that does not need the GPU: pure functions of position, shared by the main
// thread and the world-generation worker (js/worldgen.js), so both grow exactly the same world.
import { mulberry32, lerp } from './util.js?v=1796773551';
import { terrainHeight, forestDensity, keepClear, mountainMask, wildsMask, WORLD, LAYOUT } from './terrain.js?v=1796773551';

export const SECT = 128;          // forest sector size (m)
export const HOME_FOREST_R = 262; // inside this the border country's own forest stands
export const TREE_STRIDE = 8;     // x, z, y, scale, rotation, kind, edge, wilds

// every tree of one 128 m sector, seeded from its coordinates
export function sectorTrees(si, sj, cellO) {
  const cx = LAYOUT.center.x, cz = LAYOUT.center.z;
  const rs = mulberry32(((si * 73856093) ^ (sj * 19349663) ^ 0x5bd1e995) >>> 0);
  const out = [];
  for (let gx = 0; gx < SECT; gx += cellO) {
    for (let gz = 0; gz < SECT; gz += cellO) {
      const x = si * SECT + gx + rs() * cellO, z = sj * SECT + gz + rs() * cellO;
      const a = rs(), b = rs(), kind = Math.floor(rs() * 1e6), rot = rs() * Math.PI * 2;
      const r = Math.hypot(x - cx, z - cz);
      if (r < HOME_FOREST_R || x < WORLD.x0 + 10 || x > WORLD.x1 - 10 || z < WORLD.z0 + 10 || z > WORLD.z1 - 10) continue;
      const dens = forestDensity(x, z);
      if (a > dens * 0.95 || keepClear(x, z, 0.6)) continue;
      if (mountainMask(x, z) > 0.3) { // nothing roots on the cliffs
        const e = 1.5, sl = Math.hypot(terrainHeight(x + e, z) - terrainHeight(x - e, z), terrainHeight(x, z + e) - terrainHeight(x, z - e)) / (2 * e);
        if (sl > 0.9) continue;
      }
      const s = lerp(0.75, 1.3, b) * (dens < 0.3 ? 0.85 : 1);
      const edge = dens < 0.35 ? 0.5 : dens > 0.7 ? 0 : 0.2;
      out.push(x, z, terrainHeight(x, z), s, rot, kind, edge, wildsMask(x, z) > 0.4 ? 1 : 0);
    }
  }
  return new Float32Array(out);
}
