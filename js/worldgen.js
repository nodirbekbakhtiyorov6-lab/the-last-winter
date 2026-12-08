// The world-generation worker: grows forest sectors and builds far terrain tiles off the main
// thread, so the frame never waits for the world. Requests come in nearest-first; each answer
// is transferred back as typed arrays.
import { sectorTrees } from './gen.js?v=1796773551';
import { makeFiller, tileArrays, worldShade } from './terrain.js?v=1796773551';

let F = null, TS = 48;
self.onmessage = (e) => {
  const m = e.data;
  try {
    if (m.type === 'init') { F = makeFiller(m.nseg, worldShade); TS = m.TS; self.postMessage({ type: 'ready' }); return; }
    if (m.type === 'sector') {
      const a = sectorTrees(m.si, m.sj, m.cellO);
      self.postMessage({ type: 'sector', si: m.si, sj: m.sj, a }, [a.buffer]);
      return;
    }
    if (m.type === 'tile') {
      const t = tileArrays(F, m.ti, m.tj, TS, m.coarse);
      self.postMessage({ type: 'tile', key: m.key, coarse: m.coarse, ...t }, [t.P.buffer, t.N.buffer, t.C.buffer, t.UV.buffer]);
    }
  } catch (err) { self.postMessage({ type: 'error', req: m, msg: String(err && err.stack || err) }); }
};
