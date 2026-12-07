const clampA = (v, a, b) => Math.max(a, Math.min(b, v));
const damp1 = (a, b, k) => a + (b - a) * Math.min(1, k);
// Fully synthesised soundscape (Web Audio, no files): wind bed with gusts,
// snowfall hiss, creaking trees, distant owl / wolf, crunchy footsteps,
// wooden cabin creaks, crackling fireplace and sparse melancholic music.

export class Soundscape {
  constructor() {
    this.ready = false;
    this.indoor = 0;
    this.timers = { creak: 6, animal: 18, music: 9, cabin: 4, branch: 25 };
    this.musicOn = true;
  }

  init() {
    if (this.ready) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    const sr = ctx.sampleRate;

    this.master = ctx.createGain();
    this.master.gain.value = 0;
    this.master.connect(ctx.destination);
    this.master.gain.linearRampToValueAtTime(0.9, ctx.currentTime + 2.5);

    // reverb from a synthetic impulse response
    this.reverb = ctx.createConvolver();
    const irLen = Math.floor(sr * 3.8);
    const ir = ctx.createBuffer(2, irLen, sr);
    for (let c = 0; c < 2; c++) {
      const d = ir.getChannelData(c);
      for (let i = 0; i < irLen; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / irLen, 3.2);
    }
    this.reverb.buffer = ir;
    this.reverbGain = ctx.createGain();
    this.reverbGain.gain.value = 0.5;
    this.reverb.connect(this.reverbGain).connect(this.master);

    // outdoor bus gets muffled when we go inside
    this.outBus = ctx.createGain();
    this.outFilter = ctx.createBiquadFilter();
    this.outFilter.type = 'lowpass';
    this.outFilter.frequency.value = 16000;
    this.outBus.connect(this.outFilter).connect(this.master);
    this.inBus = ctx.createGain();
    this.inBus.gain.value = 0;
    this.inBus.connect(this.master);

    // noise sources
    const mk = (len, fn) => {
      const b = ctx.createBuffer(1, Math.floor(sr * len), sr);
      const d = b.getChannelData(0);
      fn(d);
      return b;
    };
    this.white = mk(4, (d) => { for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; });
    this.brown = mk(6, (d) => {
      let last = 0;
      for (let i = 0; i < d.length; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; d[i] = last * 3.5; }
    });
    const loop = (buf, rate = 1) => { const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true; s.playbackRate.value = rate; s.start(); return s; };

    // wind: low rumble + mid body + whistling band
    this.windLow = ctx.createGain(); this.windLow.gain.value = 0.25;
    const wl = loop(this.brown); const wlf = ctx.createBiquadFilter(); wlf.type = 'lowpass'; wlf.frequency.value = 320;
    wl.connect(wlf).connect(this.windLow).connect(this.outBus);
    this.windMid = ctx.createGain(); this.windMid.gain.value = 0.06;
    const wm = loop(this.white, 0.7); this.windMidF = ctx.createBiquadFilter(); this.windMidF.type = 'bandpass'; this.windMidF.frequency.value = 500; this.windMidF.Q.value = 0.7;
    wm.connect(this.windMidF).connect(this.windMid).connect(this.outBus);
    this.whistle = ctx.createGain(); this.whistle.gain.value = 0.0;
    const ws = loop(this.white, 1.0); this.whistleF = ctx.createBiquadFilter(); this.whistleF.type = 'bandpass'; this.whistleF.frequency.value = 900; this.whistleF.Q.value = 12;
    ws.connect(this.whistleF).connect(this.whistle).connect(this.outBus);
    // storm: two resonant howling bands + a dense hiss, faded by the storm amount
    this.stormBus = ctx.createGain(); this.stormBus.gain.value = 0;
    this.stormBus.connect(this.outBus);
    this.howlF = [];
    for (const [f, rate] of [[420, 0.9], [610, 1.1]]) {
      const src = loop(this.white, rate);
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = f; bp.Q.value = 9;
      const g = ctx.createGain(); g.gain.value = 0.22;
      src.connect(bp).connect(g).connect(this.stormBus);
      this.howlF.push(bp);
    }
    const sth = loop(this.white, 0.6); const sthf = ctx.createBiquadFilter(); sthf.type = 'bandpass'; sthf.frequency.value = 1800; sthf.Q.value = 0.5;
    const sthg = ctx.createGain(); sthg.gain.value = 0.05;
    sth.connect(sthf).connect(sthg).connect(this.stormBus);
    const stl = loop(this.brown, 0.5); const stlf = ctx.createBiquadFilter(); stlf.type = 'lowpass'; stlf.frequency.value = 180;
    const stlg = ctx.createGain(); stlg.gain.value = 0.6;
    stl.connect(stlf).connect(stlg).connect(this.stormBus);
    // snowfall hiss
    const sh = loop(this.white, 1.3); const shf = ctx.createBiquadFilter(); shf.type = 'highpass'; shf.frequency.value = 5000;
    const shg = ctx.createGain(); shg.gain.value = 0.008;
    sh.connect(shf).connect(shg).connect(this.outBus);

    // fireplace bed (indoor)
    const fb = loop(this.brown, 1.6); const fbf = ctx.createBiquadFilter(); fbf.type = 'lowpass'; fbf.frequency.value = 600;
    this.fireBed = ctx.createGain(); this.fireBed.gain.value = 0;
    fb.connect(fbf).connect(this.fireBed).connect(this.master);
    // the muffled storm heard from inside
    this.inWind = ctx.createGain(); this.inWind.gain.value = 0;
    const iw = loop(this.brown, 0.8); const iwf = ctx.createBiquadFilter(); iwf.type = 'lowpass'; iwf.frequency.value = 220;
    iw.connect(iwf).connect(this.inWind).connect(this.inBus);

    // pre-baked one-shots
    this.crunch = [];
    for (let v = 0; v < 6; v++) this.crunch.push(this.makeCrunch(sr, v));
    this.woodStep = [0, 1, 2].map((v) => this.makeWoodStep(sr, v));
    this.creakBuf = [0, 1, 2].map((v) => this.makeCreak(sr, v, 1));
    this.doorBuf = this.makeCreak(sr, 7, 2.2);
    this.ready = true;
  }

  resume() { if (this.ctx && this.ctx.state !== 'running') this.ctx.resume(); }
  setPaused(p) {
    if (!this.ctx) return;
    this.master.gain.cancelScheduledValues(this.ctx.currentTime);
    this.master.gain.setTargetAtTime(p ? 0.0 : 0.9, this.ctx.currentTime, 0.3);
  }

  // ---------------------------------------------------------- generated buffers
  makeCrunch(sr, v) {
    const len = Math.floor(sr * 0.26);
    const b = this.ctx.createBuffer(1, len, sr);
    const d = b.getChannelData(0);
    let lp = 0, hp = 0, prev = 0;
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      const env = t < 0.012 ? t / 0.012 : Math.exp(-(t - 0.012) * (14 + v * 2));
      // granular crackle: sparse impulses on top of filtered noise
      const grain = Math.random() < 0.18 * env + 0.02 ? (Math.random() * 2 - 1) * 1.4 : 0;
      const n = (Math.random() * 2 - 1) * 0.5 + grain;
      lp += (n - lp) * 0.35;
      hp = lp - prev; prev = lp;
      d[i] = (lp * 0.5 + hp * 0.9) * env * 0.9;
    }
    return b;
  }
  makeWoodStep(sr, v) {
    const len = Math.floor(sr * 0.2);
    const b = this.ctx.createBuffer(1, len, sr);
    const d = b.getChannelData(0);
    const f = 85 + v * 18;
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      d[i] = (Math.sin(2 * Math.PI * f * t) * Math.exp(-t * 30) * 0.9 + (Math.random() * 2 - 1) * Math.exp(-t * 90) * 0.4 + Math.sin(2 * Math.PI * f * 3.1 * t) * Math.exp(-t * 45) * 0.2);
    }
    return b;
  }
  makeCreak(sr, seed, lenScale) {
    const len = Math.floor(sr * (0.8 + (seed % 3) * 0.4) * lenScale);
    const b = this.ctx.createBuffer(1, len, sr);
    const d = b.getChannelData(0);
    let ph = 0;
    for (let i = 0; i < len; i++) {
      const t = i / sr, k = i / len;
      // stick-slip friction: an irregular pulse train with gliding rate
      const f = 38 + Math.sin(k * Math.PI) * (40 + seed * 6) + Math.sin(t * 13 + seed) * 8 + (Math.random() - 0.5) * 10;
      ph += f / sr;
      const pulse = ph % 1 < 0.08 ? 1 - (ph % 1) / 0.08 : 0;
      const env = Math.sin(k * Math.PI) * (0.6 + 0.4 * Math.sin(t * 5 + seed));
      d[i] = (pulse - 0.1) * env;
    }
    return b;
  }

  // ---------------------------------------------------------- playback helpers
  play(buf, { gain = 0.5, rate = 1, pan = 0, freq = 0, q = 1, type = 'bandpass', bus = this.outBus, reverb = 0, when = 0, dur = 0 } = {}) {
    if (!this.ready) return;
    const ctx = this.ctx;
    const s = ctx.createBufferSource();
    s.buffer = buf;
    s.playbackRate.value = rate;
    let node = s;
    if (freq) { const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q; node.connect(f); node = f; }
    const g = ctx.createGain(); g.gain.value = gain;
    node.connect(g);
    const p = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    if (p) { p.pan.value = pan; g.connect(p); p.connect(bus); } else g.connect(bus);
    if (reverb) { const r = ctx.createGain(); r.gain.value = reverb; g.connect(r).connect(this.reverb); }
    const t0 = ctx.currentTime + when;
    s.start(t0);
    if (dur) {
      g.gain.setValueAtTime(gain, t0);
      g.gain.linearRampToValueAtTime(0, t0 + dur);
      s.stop(t0 + dur + 0.02);
    }
  }

  footstep(kind, strength = 1) {
    if (!this.ready) return;
    if (kind === 'wood') {
      this.play(this.woodStep[Math.floor(Math.random() * 3)], { gain: 0.35 * strength, rate: 0.9 + Math.random() * 0.2, bus: this.master, reverb: 0.15 });
      if (Math.random() < 0.3) this.play(this.creakBuf[Math.floor(Math.random() * 3)], { gain: 0.05, rate: 2.2 + Math.random(), freq: 1400, q: 3, bus: this.master });
      return;
    }
    const b = this.crunch[Math.floor(Math.random() * this.crunch.length)];
    this.play(b, { gain: 0.5 * strength, rate: 0.85 + Math.random() * 0.3, freq: 1600 + Math.random() * 900, q: 0.6, pan: (Math.random() - 0.5) * 0.2, bus: this.master, reverb: 0.05 });
  }

  // little brass bells on the reindeer's harness
  bell(gain = 0.3) {
    if (!this.ready) return;
    const t = this.ctx.currentTime + Math.random() * 0.03, f = 2100 + Math.random() * 600;
    this.tone(f, t, 0.55, gain * 0.16, 'sine', this.master, 0.5);
    this.tone(f * 2.76, t, 0.28, gain * 0.07, 'sine', this.master, 0.4);
    this.tone(f * 5.4, t, 0.12, gain * 0.035, 'sine', this.master, 0.3);
  }
  snort(gain = 0.5) {
    if (!this.ready) return;
    this.play(this.crunch[1], { gain: gain * 0.9, rate: 0.28, freq: 700, q: 0.8, type: 'lowpass', bus: this.master, reverb: 0.15, dur: 0.5 });
    this.play(this.crunch[3], { gain: gain * 0.5, rate: 0.22, freq: 380, q: 1.5, bus: this.master, when: 0.18, dur: 0.6 });
  }
  hoof(gain = 0.3) {
    if (!this.ready) return;
    const b = this.crunch[Math.floor(Math.random() * this.crunch.length)];
    this.play(b, { gain, rate: 0.7 + Math.random() * 0.2, freq: 1100, q: 0.6, bus: this.master, reverb: 0.05 });
  }

  // the hiss of sled runners over packed snow, as long as the sled is moving
  runner(level) {
    if (!this.ready) return;
    if (!this.runnerG) {
      const ctx = this.ctx, s = ctx.createBufferSource();
      s.buffer = this.white; s.loop = true;
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 2600; f.Q.value = 0.7;
      const f2 = ctx.createBiquadFilter(); f2.type = 'lowpass'; f2.frequency.value = 5200;
      this.runnerG = ctx.createGain(); this.runnerG.gain.value = 0;
      s.connect(f).connect(f2).connect(this.runnerG).connect(this.master);
      s.start();
      this.runnerF = f;
    }
    const t = this.ctx.currentTime;
    this.runnerG.gain.setTargetAtTime(clampA(level, 0, 1) * 0.12, t, 0.15);
    this.runnerF.frequency.setTargetAtTime(1800 + clampA(level, 0, 1) * 1600, t, 0.2);
  }
  door() {
    this.play(this.doorBuf, { gain: 0.25, rate: 1.6, freq: 900, q: 4, bus: this.master, reverb: 0.2 });
  }

  tone(freq, start, dur, gain, type = 'sine', dest = this.master, rev = 0.6) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, start);
    g.gain.linearRampToValueAtTime(gain, start + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    o.connect(g).connect(dest);
    if (rev) { const r = ctx.createGain(); r.gain.value = rev; g.connect(r).connect(this.reverb); }
    o.start(start); o.stop(start + dur + 0.05);
    return o;
  }

  // soft, slightly detuned plucked note (felt piano-ish)
  note(midi, when, vel = 1) {
    const ctx = this.ctx;
    const f = 440 * Math.pow(2, (midi - 69) / 12);
    const dest = ctx.createGain(); dest.gain.value = 0.9;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1800;
    dest.connect(lp).connect(this.master);
    const t = ctx.currentTime + when;
    this.tone(f, t, 4.5, 0.028 * vel, 'triangle', dest, 1.0);
    this.tone(f * 2.001, t, 2.2, 0.008 * vel, 'sine', dest, 1.0);
    this.tone(f * 0.5, t, 5.5, 0.012 * vel, 'sine', dest, 0.6);
  }

  pad(midis, when, dur) {
    const ctx = this.ctx;
    const t = ctx.currentTime + when;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.018, t + dur * 0.4);
    g.gain.linearRampToValueAtTime(0, t + dur);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 700;
    g.connect(lp).connect(this.master);
    const r = ctx.createGain(); r.gain.value = 0.8; lp.connect(r).connect(this.reverb);
    for (const m of midis) for (const det of [-6, 5]) {
      const o = ctx.createOscillator(); o.type = 'sawtooth';
      o.frequency.value = 440 * Math.pow(2, (m - 69) / 12); o.detune.value = det;
      const og = ctx.createGain(); og.gain.value = 0.3;
      o.connect(og).connect(g); o.start(t); o.stop(t + dur + 0.1);
    }
  }

  musicPhrase() {
    // D minor / aeolian, sparse and unresolved
    const phrases = [
      [62, 65, 69, 67], [57, 60, 62], [69, 67, 65, 64, 62], [62, 69, 70, 69], [65, 64, 60, 62], [74, 72, 69],
    ];
    const ph = phrases[Math.floor(Math.random() * phrases.length)];
    let t = 0;
    for (const n of ph) { this.note(n, t, 0.7 + Math.random() * 0.4); t += 1.1 + Math.random() * 1.1; }
    if (Math.random() < 0.6) this.pad(Math.random() < 0.5 ? [38, 45, 53] : [41, 48, 57], 0, 14);
  }

  owl() {
    const ctx = this.ctx, pan = (Math.random() - 0.5) * 1.4;
    const out = ctx.createGain(); out.gain.value = 1;
    const p = ctx.createStereoPanner(); p.pan.value = pan;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900;
    out.connect(lp).connect(p).connect(this.outBus);
    const t0 = ctx.currentTime;
    for (const [dt, d] of [[0, 0.45], [0.75, 0.22], [1.05, 0.55]]) {
      const o = ctx.createOscillator(); o.type = 'sine';
      o.frequency.setValueAtTime(390, t0 + dt); o.frequency.linearRampToValueAtTime(350, t0 + dt + d);
      const g = ctx.createGain(); g.gain.setValueAtTime(0, t0 + dt); g.gain.linearRampToValueAtTime(0.03, t0 + dt + 0.08); g.gain.linearRampToValueAtTime(0, t0 + dt + d);
      o.connect(g).connect(out); const r = ctx.createGain(); r.gain.value = 1.2; g.connect(r).connect(this.reverb);
      o.start(t0 + dt); o.stop(t0 + dt + d + 0.05);
    }
  }

  // a raven's "krruk": a hoarse, nasal sawtooth through throat formants,
  // pitch dropping, repeated n times; dist darkens it and adds reverb
  caw({ gain = 1, pan = 0, n = 1, dist = 0.3 } = {}) {
    if (!this.ready) return;
    const ctx = this.ctx, t0 = ctx.currentTime + 0.02;
    const out = ctx.createGain(); out.gain.value = gain * 0.11;
    const p = ctx.createStereoPanner(); p.pan.value = pan;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3400 - dist * 2200;
    out.connect(lp).connect(p).connect(this.outBus);
    const rv = ctx.createGain(); rv.gain.value = 0.4 + dist * 1.2; lp.connect(rv).connect(this.reverb);
    const f0 = 330 + Math.random() * 120;
    for (let k = 0; k < n; k++) {
      const t = t0 + k * (0.38 + Math.random() * 0.08), d = 0.2 + Math.random() * 0.07;
      const o = ctx.createOscillator(); o.type = 'sawtooth';
      o.frequency.setValueAtTime(f0 * 1.08, t); o.frequency.linearRampToValueAtTime(f0 * 0.82, t + d);
      const am = ctx.createOscillator(); am.frequency.value = 62 + Math.random() * 20;
      const amg = ctx.createGain(); amg.gain.value = 0.45; am.connect(amg);
      const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(1, t + 0.025);
      g.gain.setValueAtTime(1, t + d * 0.6); g.gain.linearRampToValueAtTime(0, t + d);
      amg.connect(g.gain);
      for (const [f, q, a] of [[1150, 5, 1], [2300, 7, 0.55], [700, 4, 0.5]]) {
        const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = f; bp.Q.value = q;
        const ga = ctx.createGain(); ga.gain.value = a * 2.2;
        o.connect(bp).connect(ga).connect(g);
      }
      g.connect(out);
      o.start(t); o.stop(t + d + 0.05); am.start(t); am.stop(t + d + 0.05);
    }
  }
  // knuckles on wood: n knocks; muffled = through floorboards (darker, duller)
  knock({ gain = 1, pan = 0, n = 3, muffled = false, gap = 0.34 } = {}) {
    if (!this.ready) return;
    const ctx = this.ctx, t0 = ctx.currentTime + 0.03;
    const out = ctx.createGain(); out.gain.value = gain;
    const p = ctx.createStereoPanner(); p.pan.value = pan;
    out.connect(p).connect(this.master);
    const rv = ctx.createGain(); rv.gain.value = muffled ? 0.15 : 0.35; out.connect(rv).connect(this.reverb);
    for (let k = 0; k < n; k++) {
      const t = t0 + k * gap * (0.92 + Math.random() * 0.16) + (k === n - 1 ? 0.06 : 0);
      const v = (k === 0 ? 1 : 0.85 + Math.random() * 0.2);
      // the thump of the board
      const o = ctx.createOscillator(); o.type = 'sine';
      o.frequency.setValueAtTime(muffled ? 95 : 150, t); o.frequency.exponentialRampToValueAtTime(muffled ? 55 : 85, t + 0.12);
      const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.5 * v, t + 0.004); g.gain.exponentialRampToValueAtTime(0.001, t + (muffled ? 0.22 : 0.16));
      o.connect(g).connect(out); o.start(t); o.stop(t + 0.3);
      // the knuckle click
      const b = this.crunch[Math.floor(Math.random() * this.crunch.length)];
      this.play(b, { gain: (muffled ? 0.35 : 0.9) * v, rate: muffled ? 0.35 : 0.6, freq: muffled ? 380 : 1100, q: 1.2, type: 'lowpass', bus: out, when: t - ctx.currentTime, dur: 0.06 });
    }
  }
  // a nail pulled from old wood
  creakBoard() {
    if (!this.ready) return;
    const ctx = this.ctx, t = ctx.currentTime + 0.02;
    const o = ctx.createOscillator(); o.type = 'sawtooth';
    o.frequency.setValueAtTime(180, t); o.frequency.linearRampToValueAtTime(260, t + 0.35); o.frequency.linearRampToValueAtTime(140, t + 0.6);
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 900; bp.Q.value = 6;
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.05, t + 0.08); g.gain.linearRampToValueAtTime(0.03, t + 0.45); g.gain.linearRampToValueAtTime(0, t + 0.65);
    const am = ctx.createOscillator(); am.frequency.value = 23; const ag = ctx.createGain(); ag.gain.value = 0.03; am.connect(ag).connect(g.gain);
    o.connect(bp).connect(g).connect(this.master);
    o.start(t); o.stop(t + 0.7); am.start(t); am.stop(t + 0.7);
  }
  // a tiny brass bell, the kind sewn onto a child's boot
  tinkle(gain = 0.6) {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    for (let k = 0; k < 3; k++) {
      const f = 3600 + Math.random() * 500;
      this.tone(f, t + k * 0.11, 0.5, gain * 0.07, 'sine', this.master, 0.6);
      this.tone(f * 2.4, t + k * 0.11, 0.25, gain * 0.03, 'sine', this.master, 0.5);
    }
  }
  // a few soft pencil strokes: something written in the journal
  pencil() {
    if (!this.ready) return;
    const ctx = this.ctx, t0 = ctx.currentTime + 0.05;
    const len = Math.floor(ctx.sampleRate * 0.25), buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (0.5 + 0.5 * Math.sin(i / len * Math.PI * 7) ** 2);
    for (let k = 0; k < 3; k++) {
      const src = ctx.createBufferSource(); src.buffer = buf; src.playbackRate.value = 0.8 + Math.random() * 0.4;
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 3200 + Math.random() * 1500; bp.Q.value = 1.2;
      const g = ctx.createGain(); const t = t0 + k * 0.2;
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.05, t + 0.03); g.gain.linearRampToValueAtTime(0, t + 0.18);
      src.connect(bp).connect(g).connect(this.master);
      src.start(t, 0, 0.22);
    }
  }
  // a low, open chord that closes a chapter
  chapterChord() {
    if (!this.ready) return;
    this.pad([38, 45, 50, 57], 0, 12);
    [62, 69, 74].forEach((m, i) => this.note(m, 0.6 + i * 0.9, 0.8));
  }
  // a fox's short sharp bark when it bolts
  foxBark(gain = 0.5) {
    if (!this.ready) return;
    const ctx = this.ctx, t = ctx.currentTime + 0.02;
    const o = ctx.createOscillator(); o.type = 'sawtooth';
    o.frequency.setValueAtTime(820, t); o.frequency.exponentialRampToValueAtTime(480, t + 0.14);
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1500; bp.Q.value = 3;
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain * 0.12, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0005, t + 0.16);
    o.connect(bp).connect(g).connect(this.outBus);
    const r = ctx.createGain(); r.gain.value = 0.8; g.connect(r).connect(this.reverb);
    o.start(t); o.stop(t + 0.2);
  }

  // ---- the fight: a low growl, a yelp, the staff's swish and the knock of it landing
  growl({ gain = 0.6, pan = 0, dur = 0.8 } = {}) {
    if (!this.ready) return;
    const ctx = this.ctx, t = ctx.currentTime + 0.01;
    const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(70 + Math.random() * 12, t);
    o.frequency.linearRampToValueAtTime(92, t + dur * 0.6); o.frequency.linearRampToValueAtTime(78, t + dur);
    const am = ctx.createOscillator(); am.frequency.value = 24 + Math.random() * 6; const amg = ctx.createGain(); amg.gain.value = 0.5;
    const g = ctx.createGain(); g.gain.value = 0;
    am.connect(amg).connect(g.gain);
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 420; bp.Q.value = 1.4;
    const pn = ctx.createStereoPanner(); pn.pan.value = pan;
    const env = ctx.createGain(); env.gain.setValueAtTime(0, t); env.gain.linearRampToValueAtTime(gain * 0.5, t + 0.12); env.gain.setValueAtTime(gain * 0.5, t + dur - 0.15); env.gain.linearRampToValueAtTime(0, t + dur);
    o.connect(bp).connect(g).connect(env).connect(pn).connect(this.outBus);
    const n = ctx.createBufferSource(); n.buffer = this.brown; const nf = ctx.createBiquadFilter(); nf.type = 'bandpass'; nf.frequency.value = 300; nf.Q.value = 2;
    const ng = ctx.createGain(); ng.gain.value = 0.6; n.connect(nf).connect(ng).connect(env);
    const rv = ctx.createGain(); rv.gain.value = 0.25; env.connect(rv).connect(this.reverb);
    o.start(t); am.start(t); n.start(t, Math.random() * 3); o.stop(t + dur + 0.05); am.stop(t + dur + 0.05); n.stop(t + dur + 0.05);
  }
  yelp({ gain = 0.6, pan = 0, n = 2 } = {}) {
    if (!this.ready) return;
    const ctx = this.ctx;
    for (let i = 0; i < n; i++) {
      const t = ctx.currentTime + 0.02 + i * (0.16 + Math.random() * 0.06), f = 1100 + Math.random() * 250 - i * 120;
      const o = ctx.createOscillator(); o.type = 'triangle';
      o.frequency.setValueAtTime(f, t); o.frequency.linearRampToValueAtTime(f * 1.25, t + 0.04); o.frequency.exponentialRampToValueAtTime(f * 0.55, t + 0.15);
      const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain * 0.16, t + 0.015); g.gain.exponentialRampToValueAtTime(0.0005, t + 0.17);
      const pn = ctx.createStereoPanner(); pn.pan.value = pan;
      o.connect(g).connect(pn).connect(this.outBus);
      const rv = ctx.createGain(); rv.gain.value = 0.9; g.connect(rv).connect(this.reverb);
      o.start(t); o.stop(t + 0.2);
    }
  }
  swish(gain = 0.5) { this.play(this.white, { gain: gain * 0.35, rate: 1, freq: 900, q: 1.2, dur: 0.22, bus: this.master }); }
  thud(gain = 0.7) {
    if (!this.ready) return;
    this.play(this.brown, { gain: gain * 1.2, rate: 1.6, freq: 240, q: 0.8, type: 'lowpass', dur: 0.12, bus: this.master, reverb: 0.1 });
    this.play(this.woodStep[0], { gain: gain * 0.4, rate: 0.7, bus: this.master });
  }
  hurt(gain = 0.6) {
    if (!this.ready) return;
    this.play(this.brown, { gain: gain * 0.9, rate: 1.2, freq: 180, type: 'lowpass', dur: 0.18, bus: this.master });
    this.play(this.white, { gain: gain * 0.25, rate: 0.6, freq: 650, q: 2, dur: 0.16, bus: this.master });
  }
  // lantern turned up: a breath of flame
  flare(gain = 0.4) { this.play(this.white, { gain: gain * 0.2, rate: 0.5, freq: 380, q: 0.7, dur: 0.5, bus: this.master }); }

  // a single howl: a breathy sawtooth through vocal formants, rising,
  // holding with vibrato and falling away; distance = darker + more reverb
  wolf({ when = 0, pitch = 1, dist = 0.6, pan = (Math.random() - 0.5) * 1.6, gain = 1, len = 1 } = {}) {
    if (!this.ready) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime + when;
    const L = (3.2 + Math.random() * 1.4) * len;
    const f0 = 330 * pitch, f1 = (560 + Math.random() * 80) * pitch, f2 = (430 + Math.random() * 60) * pitch;
    const out = ctx.createGain(); out.gain.value = 0.0;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2600 - dist * 1900;
    const pn = ctx.createStereoPanner(); pn.pan.value = pan;
    out.connect(lp).connect(pn).connect(this.outBus);
    const rv = ctx.createGain(); rv.gain.value = 0.6 + dist * 2.2; lp.connect(rv).connect(this.reverb);
    const oscs = [];
    for (const [type, mul, g] of [['sawtooth', 1, 0.35], ['sine', 1, 0.9], ['sine', 2, 0.18]]) {
      const o = ctx.createOscillator(); o.type = type;
      o.frequency.setValueAtTime(f0 * mul, t0);
      o.frequency.exponentialRampToValueAtTime(f1 * mul, t0 + L * 0.28);
      o.frequency.setValueAtTime(f1 * mul, t0 + L * 0.55);
      o.frequency.exponentialRampToValueAtTime(f2 * mul, t0 + L * 0.92);
      o.frequency.exponentialRampToValueAtTime(f2 * mul * 0.8, t0 + L);
      const og = ctx.createGain(); og.gain.value = g;
      let node = o;
      if (type === 'sawtooth') {
        const fm = ctx.createBiquadFilter(); fm.type = 'bandpass'; fm.frequency.value = 900 * pitch; fm.Q.value = 2.5;
        node = o.connect(fm);
      }
      node.connect(og).connect(out);
      oscs.push(o);
    }
    const vib = ctx.createOscillator(); vib.frequency.value = 4.5 + Math.random() * 1.5;
    const vg = ctx.createGain(); vg.gain.setValueAtTime(0, t0); vg.gain.linearRampToValueAtTime(9 * pitch, t0 + L * 0.5);
    vib.connect(vg);
    for (const o of oscs) vg.connect(o.frequency);
    const peak = 0.05 * gain * (1 - dist * 0.55);
    out.gain.setValueAtTime(0, t0);
    out.gain.linearRampToValueAtTime(peak, t0 + L * 0.2);
    out.gain.linearRampToValueAtTime(peak * 0.8, t0 + L * 0.75);
    out.gain.linearRampToValueAtTime(0, t0 + L);
    for (const o of oscs) { o.start(t0); o.stop(t0 + L + 0.1); }
    vib.start(t0); vib.stop(t0 + L + 0.1);
  }

  // a pack answering each other across the forest
  wolfChorus(when = 0, n = 4, dist = 0.55) {
    let t = when;
    for (let i = 0; i < n; i++) {
      this.wolf({ when: t, pitch: 0.85 + Math.random() * 0.35, dist: Math.min(1, dist + (Math.random() - 0.5) * 0.3), pan: (i % 2 ? -1 : 1) * (0.3 + Math.random() * 0.6), gain: 1, len: 0.8 + Math.random() * 0.5 });
      t += 0.8 + Math.random() * 1.6;
    }
  }

  // teeth chattering: a quick run of tiny dry clicks, close to the ear
  chatter(cold = 1) {
    if (!this.ready) return;
    const n = 6 + Math.floor(Math.random() * 8);
    for (let i = 0; i < n; i++) {
      this.play(this.white, { gain: 0.035 * cold, rate: 1, freq: 2600 + Math.random() * 1400, q: 9, bus: this.master, when: i * (0.045 + Math.random() * 0.02), dur: 0.012 });
    }
    // a shaky exhale
    this.play(this.brown, { gain: 0.05 * cold, rate: 3.2, freq: 900, q: 1.2, bus: this.master, when: n * 0.05 + 0.05, dur: 0.6 });
  }

  // lake ice giving way: a sharp crack running off, then the plunge
  iceCrack(gain = 1) {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    this.play(this.crunch[0], { gain: 0.7 * gain, rate: 0.55, freq: 1400, q: 0.5, bus: this.master, reverb: 0.6 });
    this.play(this.creakBuf[1], { gain: 0.35 * gain, rate: 4.2, freq: 2600, q: 2, bus: this.master, reverb: 0.7 });
    for (let k = 0; k < 4; k++) this.tone(2400 - k * 380, t + k * 0.07, 0.35, 0.04 * gain, 'triangle', this.master, 0.9);
  }
  splash(gain = 1) {
    if (!this.ready) return;
    this.play(this.white, { gain: 0.45 * gain, rate: 1, freq: 900 + Math.random() * 500, q: 0.6, type: 'lowpass', bus: this.master, reverb: 0.25, dur: 0.35 + Math.random() * 0.3 });
    this.play(this.brown, { gain: 0.3 * gain, rate: 1.5, freq: 300, type: 'lowpass', q: 0.7, bus: this.master, dur: 0.4 });
  }

  branchFall() {
    // a clump of snow sliding off a branch: soft whump
    this.play(this.brown, { gain: 0.18, rate: 2, freq: 400, type: 'lowpass', q: 0.7, pan: (Math.random() - 0.5) * 1.6, reverb: 0.4 });
    this.play(this.crunch[0], { gain: 0.05, rate: 0.5, freq: 900, q: 0.5, reverb: 0.4, when: 0.15 });
  }

  // ---------------------------------------------------------- per frame
  update(dt, { gust, windSpeed, indoor, fireDist, nearCabin, time, storm = 0, region = 'home' }) {
    if (!this.ready) return;
    const ctx = this.ctx, now = ctx.currentTime;
    this.indoor += (indoor - this.indoor) * Math.min(1, dt * 2.5);
    const io = this.indoor;
    this.outFilter.frequency.setTargetAtTime(16000 - io * 15400, now, 0.1);
    this.outBus.gain.setTargetAtTime(1 - io * 0.75, now, 0.1);
    this.inBus.gain.setTargetAtTime(io, now, 0.2);
    this.inWind.gain.setTargetAtTime(0.12 * (0.4 + gust), now, 0.2);

    const exposed = region === 'mountains' ? 1.55 : region === 'plains' ? 1.35 : region === 'lakes' ? 1.15 : region === 'wilds' || region === 'forest' ? 0.85 : 1;
    this.exposed = damp1(this.exposed ?? 1, exposed, dt * 0.4);
    const w = (0.6 + gust * 1.6) * (1 + storm * 0.9) * this.exposed;
    this.stormBus.gain.setTargetAtTime(storm * storm * 0.45 * (0.7 + gust * 0.6), now, 0.4);
    this.howlF[0].frequency.setTargetAtTime(380 + Math.sin(time * 0.31) * 120 + gust * 260, now, 0.5);
    this.howlF[1].frequency.setTargetAtTime(600 + Math.sin(time * 0.23 + 2) * 180 + gust * 320, now, 0.5);
    this.windLow.gain.setTargetAtTime(0.18 * w, now, 0.3);
    this.windMid.gain.setTargetAtTime(0.045 * w * w, now, 0.3);
    this.windMidF.frequency.setTargetAtTime(380 + gust * 600 + Math.sin(time * 0.37) * 120, now, 0.4);
    this.whistle.gain.setTargetAtTime(Math.max(0, gust - 0.25) * 0.05, now, 0.5);
    this.whistleF.frequency.setTargetAtTime(700 + Math.sin(time * 0.8) * 250 + gust * 500, now, 0.3);

    const fire = Math.max(0, 1 - fireDist / 9);
    this.fireBed.gain.setTargetAtTime(fire * 0.09, now, 0.2);
    if (fire > 0.02 && Math.random() < dt * (4 + fire * 14)) {
      this.play(this.white, { gain: (0.05 + Math.random() * 0.12) * fire, rate: 1, freq: 1500 + Math.random() * 3500, q: 3, bus: this.master });
    }

    for (const k in this.timers) this.timers[k] -= dt;
    if (this.timers.creak <= 0) {
      this.timers.creak = 7 + Math.random() * 14 - gust * 4;
      this.play(this.creakBuf[Math.floor(Math.random() * 3)], { gain: 0.07 + gust * 0.08, rate: 0.6 + Math.random() * 0.4, freq: 500 + Math.random() * 400, q: 5, pan: (Math.random() - 0.5) * 1.6, reverb: 0.6 });
    }
    if (this.timers.cabin <= 0) {
      this.timers.cabin = 6 + Math.random() * 10;
      if (io > 0.5 || nearCabin) this.play(this.creakBuf[Math.floor(Math.random() * 3)], { gain: 0.06 + io * 0.06, rate: 1.4 + Math.random() * 0.6, freq: 1100, q: 4, bus: this.master, reverb: 0.2 });
    }
    if (this.timers.animal <= 0) {
      // each country its own voices: owls and wolves in the forest, ravens on the plains,
      // wolves near in the mountains, owls and odd calls in the Wilds
      const wild = region === 'wilds', open = region === 'plains' || region === 'lakes', high = region === 'mountains';
      this.timers.animal = (wild ? 14 : 25) + Math.random() * 40;
      if (io < 0.5) {
        const r = Math.random();
        if (open) r < 0.6 ? this.caw({ gain: 0.6, n: 1 + Math.floor(Math.random() * 3), pan: (Math.random() - 0.5) * 1.6, dist: 0.5 }) : this.wolfChorus(0, 1, 0.85);
        else if (high) r < 0.6 ? this.wolfChorus(0, 2 + Math.floor(Math.random() * 3), 0.6) : this.caw({ gain: 0.4, n: 1, dist: 0.7 });
        else if (wild) r < 0.5 ? this.owl() : r < 0.8 ? this.foxBark(0.4) : this.tinkle(0.25);
        else (r < 0.35 ? this.wolfChorus(0, 1 + Math.floor(Math.random() * 3), 0.75) : this.owl());
      }
    }
    if (this.timers.branch <= 0) {
      this.timers.branch = 15 + Math.random() * 30;
      if (io < 0.5) this.branchFall();
    }
    if (this.timers.music <= 0) {
      this.timers.music = 30 + Math.random() * 40;
      if (this.musicOn) this.musicPhrase();
    }
  }
}
