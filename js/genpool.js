// A small pool of world-generation workers (js/worldgen.js). Each worker takes one job at a time,
// so callers can keep choosing the most urgent job (nearest first) right up to the moment a worker
// frees up. If module workers are not available the pool reports dead and callers fall back to
// generating on the main thread, a little at a time.
export class GenPool {
  constructor(initMsg, n = Math.max(1, Math.min(3, (navigator.hardwareConcurrency || 4) - 2))) {
    this.workers = []; this.dead = false;
    try {
      for (let i = 0; i < n; i++) {
        const w = new Worker(new URL('./worldgen.js?v=1796773551', import.meta.url), { type: 'module' });
        w.job = null;
        w.onmessage = (e) => this.onMsg(w, e.data);
        w.onerror = (e) => { console.warn('world-gen worker failed, generating on the main thread', e.message || e); this.kill(); };
        w.postMessage(initMsg);
        this.workers.push(w);
      }
    } catch (e) { console.warn('no module workers', e); this.kill(); }
    if (!this.workers.length) this.dead = true;
  }
  kill() {
    if (this.dead) return;
    this.dead = true;
    for (const w of this.workers) { try { w.terminate(); } catch (e) { /* ignore */ } if (w.job) { const j = w.job; w.job = null; j.fail(); } }
  }
  get free() { if (this.dead) return 0; let n = 0; for (const w of this.workers) if (!w.job) n++; return n; }
  // run(msg, done(result), fail()) on a free worker; false when none is free
  run(msg, done, fail) {
    if (this.dead) return false;
    const w = this.workers.find((x) => !x.job);
    if (!w) return false;
    w.job = { done, fail };
    w.postMessage(msg);
    return true;
  }
  onMsg(w, m) {
    if (m.type === 'ready') return;
    const j = w.job; w.job = null;
    if (m.type === 'error') { console.warn('world-gen job failed', m.msg); if (j) j.fail(); return; }
    if (j) j.done(m);
  }
}
