// Atmosphere: layered GPU snowfall wrapped around the camera, ground drift
// during gusts, chimney smoke, drifting fog banks, light halos, footprints
// that slowly fill with snow, kicked-up snow and fireplace embers.
import * as THREE from 'three';
import { G } from './shaders.js?v=1796686236';
import { mulberry32, clamp } from './util.js?v=1796686236';
import { terrainHeight, terrainNormal, LAYOUT, PATH, clearingMask } from './terrain.js?v=1796686236';

// ------------------------------------------------------------------ snowfall
function snowLayer({ count, box, sizeMin, sizeMax, speedMin, speedMax, alpha, seed, ground = false }) {
  const rng = mulberry32(seed);
  const pos = new Float32Array(count * 3);
  const rnd = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    pos[i * 3] = rng() * box[0];
    pos[i * 3 + 1] = rng() * box[1];
    pos[i * 3 + 2] = rng() * box[2];
    rnd[i * 4] = sizeMin + Math.pow(rng(), 2.5) * (sizeMax - sizeMin);
    rnd[i * 4 + 1] = speedMin + rng() * (speedMax - speedMin);
    rnd[i * 4 + 2] = rng() * 6.283;
    rnd[i * 4 + 3] = 0.5 + rng() * 0.8; // wind response
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aRnd', new THREE.BufferAttribute(rnd, 4));
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uTime: G.uTime,
      uGust: G.uGust,
      uFall: { value: 0 },
      uWindOff: { value: new THREE.Vector2() },
      uCam: { value: new THREE.Vector3() },
      uBox: { value: new THREE.Vector3(...box) },
      uScale: { value: 300 },
      uAlpha: { value: alpha },
      uLight: { value: new THREE.Color(0.75, 0.82, 0.95) },
      uInA: { value: [new THREE.Vector4(1e5, 1e5, 0, 0), new THREE.Vector4(1e5, 1e5, 0, 0), new THREE.Vector4(1e5, 1e5, 0, 0)] },
      uInB: { value: [new THREE.Vector4(1, 0, 0, 0), new THREE.Vector4(1, 0, 0, 0), new THREE.Vector4(1, 0, 0, 0)] },
      uDensity: { value: 1 },
      uGroundY: { value: 0 },
    },
    vertexShader: /* glsl */ `
      attribute vec4 aRnd;
      uniform float uTime, uFall, uScale, uGust, uGroundY;
      uniform vec2 uWindOff;
      uniform vec3 uCam, uBox;
      uniform vec4 uInA[3], uInB[3];
      uniform float uDensity;
      varying float vA;
      void main(){
        vec3 p = position;
        ${ground ? `
        p.x += uWindOff.x * 3.0 * aRnd.w;
        p.z += uWindOff.y * 3.0 * aRnd.w;
        p.y = uGroundY + fract(position.y / uBox.y + sin(uTime * 0.7 + aRnd.z) * 0.05) * uBox.y;
        ` : `
        p.y -= uFall * aRnd.y;
        p.x += uWindOff.x * aRnd.w + sin(uTime * (0.6 + aRnd.w) + aRnd.z) * 0.45 * aRnd.x;
        p.z += uWindOff.y * aRnd.w + cos(uTime * (0.5 + aRnd.w * 0.7) + aRnd.z * 1.3) * 0.45 * aRnd.x;
        `}
        // wrap into a box centred on the camera
        vec3 hb = uBox * 0.5;
        vec3 rel = mod(p - uCam + hb, uBox) - hb;
        ${ground ? 'rel.y = p.y - uCam.y;' : ''}
        vec3 wp = uCam + rel;
        vec4 mv = viewMatrix * vec4(wp, 1.0);
        gl_Position = projectionMatrix * mv;
        float dist = -mv.z;
        gl_PointSize = max(1.0, aRnd.x * uScale / max(dist, 0.5));
        // fade at the edges of the box and right in front of the lens
        vec3 e = abs(rel) / hb;
        float edge = 1.0 - smoothstep(0.75, 1.0, max(max(e.x, e.y), e.z));
        float nearF = smoothstep(0.4, 1.6, dist);
        float farF = 1.0 - smoothstep(uBox.x * 0.35, uBox.x * 0.5, dist);
        vA = edge * nearF * farF;
        ${ground ? 'vA *= uGust * smoothstep(1.4, 0.0, wp.y - uGroundY);' : ''}
        // no snow inside the cabin
        for (int i = 0; i < 3; i++) {
          vec2 d = wp.xz - uInA[i].xy;
          vec2 l = vec2(d.x * uInB[i].x - d.y * uInB[i].y, d.x * uInB[i].y + d.y * uInB[i].x);
          if (abs(l.x) < uInA[i].z && abs(l.y) < uInA[i].w && wp.y > uInB[i].z && wp.y < uInB[i].w) vA = 0.0;
        }
        // storm density: thin out the flakes by a per-particle threshold
        if (fract(aRnd.z * 7.31) > uDensity) vA = 0.0;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uAlpha; uniform vec3 uLight;
      varying float vA;
      void main(){
        vec2 c = gl_PointCoord - 0.5;
        float d = dot(c, c);
        if (d > 0.25) discard;
        gl_FragColor = vec4(uLight, uAlpha * vA * (1.0 - d * 1.6));
      }`,
  });
  const pts = new THREE.Points(g, mat);
  pts.frustumCulled = false;
  pts.renderOrder = 5;
  return pts;
}

export class Atmosphere {
  constructor(scene, T, quality, settlement) {
    this.scene = scene;
    this.T = T;
    this.q = quality;
    this.windOff = new THREE.Vector2();
    this.fall = 0;
    this.layers = [
      snowLayer({ count: quality.snowNear, box: [22, 16, 22], sizeMin: 0.018, sizeMax: 0.045, speedMin: 0.7, speedMax: 1.5, alpha: 0.95, seed: 1 }),
      snowLayer({ count: quality.snowMid, box: [60, 34, 60], sizeMin: 0.03, sizeMax: 0.075, speedMin: 0.9, speedMax: 1.8, alpha: 0.8, seed: 2 }),
      snowLayer({ count: quality.snowFar, box: [150, 60, 150], sizeMin: 0.09, sizeMax: 0.2, speedMin: 1.2, speedMax: 2.2, alpha: 0.55, seed: 3 }),
    ];
    this.drift = snowLayer({ count: quality.drift, box: [30, 1.6, 30], sizeMin: 0.02, sizeMax: 0.05, speedMin: 0, speedMax: 0, alpha: 0.7, seed: 4, ground: true });
    // the blizzard: a dense close layer only visible while a storm rages
    this.stormLayer = snowLayer({ count: Math.round(quality.snowNear * 1.1), box: [14, 9, 14], sizeMin: 0.014, sizeMax: 0.03, speedMin: 1.0, speedMax: 2.2, alpha: 1.0, seed: 5 });
    this.stormLayer.material.uniforms.uDensity.value = 0;
    this.layers.push(this.stormLayer);
    for (const l of this.layers) scene.add(l);
    scene.add(this.drift);
    if (settlement) {
      for (const l of [...this.layers, this.drift]) {
        settlement.interiors.slice(0, 3).forEach((b, i) => {
          l.material.uniforms.uInA.value[i].set(b.x, b.z, b.hx + 0.1, b.hz + 0.1);
          l.material.uniforms.uInB.value[i].set(b.c, b.s, b.y0, b.y1 + 0.3);
        });
      }
    }

    this.initSmoke(settlement ? settlement.smokeSources : []);
    this.initHalos(settlement ? settlement.halos : []);
    this.initFogBanks();
    this.initFootprints();
    this.initPuffs();
    this.initBreath();
    this.initEmbers(settlement ? settlement.emberPos : null);
  }

  // ------------------------------------------------------------ smoke
  initSmoke(sources) {
    this.smokeSources = sources;
    // room for the chimneys of the wider world too (they borrow the same pool)
    const N = 70 * Math.max(1, sources.length) + 420;
    this.smoke = { N, p: new Float32Array(N * 3), v: new Float32Array(N * 3), age: new Float32Array(N).fill(1e9), life: new Float32Array(N), size: new Float32Array(N), next: 0, acc: sources.map(() => 0) };
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.smoke.p, 3));
    this.smokeAlpha = new Float32Array(N);
    this.smokeSize = new Float32Array(N);
    g.setAttribute('aAlpha', new THREE.BufferAttribute(this.smokeAlpha, 1));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.smokeSize, 1));
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { tMap: { value: this.T.smoke }, uScale: { value: 300 }, fogColor: { value: new THREE.Color() } },
      vertexShader: /* glsl */ `
        attribute float aAlpha; attribute float aSize; uniform float uScale;
        varying float vA; varying float vD;
        void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv;
          gl_PointSize = aSize * uScale / -mv.z; vA = aAlpha; vD = -mv.z; }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D tMap; uniform vec3 fogColor; varying float vA; varying float vD;
        void main(){ float a = texture2D(tMap, gl_PointCoord).a * vA;
          vec3 col = mix(vec3(0.42, 0.45, 0.5), fogColor, 0.35 + 0.4 * smoothstep(10.0, 120.0, vD));
          gl_FragColor = vec4(col, a); }`,
    });
    this.smokeMat = mat;
    this.smokePts = new THREE.Points(g, mat);
    this.smokePts.frustumCulled = false;
    this.smokePts.renderOrder = 4;
    this.scene.add(this.smokePts);
  }

  updateSmoke(dt, wind) {
    const S = this.smoke;
    this.smokeSources.forEach((src, si) => {
      if (src.active === false) return;
      S.acc[si] += dt * 4.5 * src.rate;
      while (S.acc[si] > 1) {
        S.acc[si] -= 1;
        const i = S.next; S.next = (S.next + 1) % S.N;
        S.p[i * 3] = src.pos.x + (Math.random() - 0.5) * 0.2;
        S.p[i * 3 + 1] = src.pos.y;
        S.p[i * 3 + 2] = src.pos.z + (Math.random() - 0.5) * 0.2;
        S.v[i * 3] = (Math.random() - 0.5) * 0.15;
        S.v[i * 3 + 1] = 0.55 + Math.random() * 0.3;
        S.v[i * 3 + 2] = (Math.random() - 0.5) * 0.15;
        S.age[i] = 0; S.life[i] = 9 + Math.random() * 5;
        S.size[i] = 0.5 + Math.random() * 0.4;
      }
    });
    for (let i = 0; i < S.N; i++) {
      S.age[i] += dt;
      const k = S.age[i] / S.life[i];
      if (k >= 1) { this.smokeAlpha[i] = 0; this.smokeSize[i] = 0; continue; }
      const lift = Math.max(0.15, 1 - k);
      S.p[i * 3] += (S.v[i * 3] + wind.x * 0.35 * k * 2) * dt;
      S.p[i * 3 + 1] += S.v[i * 3 + 1] * lift * dt;
      S.p[i * 3 + 2] += (S.v[i * 3 + 2] + wind.y * 0.35 * k * 2) * dt;
      this.smokeSize[i] = S.size[i] + k * 4.5;
      this.smokeAlpha[i] = Math.min(1, S.age[i] * 1.5) * (1 - k) * 0.5;
    }
    const g = this.smokePts.geometry;
    g.attributes.position.needsUpdate = true;
    g.attributes.aAlpha.needsUpdate = true;
    g.attributes.aSize.needsUpdate = true;
  }

  addSmoke(src) { this.smokeSources.push(src); this.smoke.acc.push(0); return src; }
  addHalo(h) {
    const m = new THREE.SpriteMaterial({ map: this.T.glow, color: new THREE.Color(h.color), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: h.strength, fog: false });
    const s = new THREE.Sprite(m);
    s.position.copy(h.pos); s.scale.setScalar(h.size); s.renderOrder = 6;
    this.scene.add(s);
    const e = { sprite: s, base: h.strength, flicker: !!h.flicker, seed: Math.random() * 10 };
    this.halos.push(e);
    return e;
  }
  // ------------------------------------------------------------ halos (fake bloom)
  initHalos(halos) {
    this.halos = halos.map((h) => {
      const m = new THREE.SpriteMaterial({ map: this.T.glow, color: new THREE.Color(h.color), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: h.strength, fog: false });
      const s = new THREE.Sprite(m);
      s.position.copy(h.pos);
      s.scale.setScalar(h.size);
      s.renderOrder = 6;
      this.scene.add(s);
      return { sprite: s, base: h.strength, flicker: !!h.flicker, seed: Math.random() * 10 };
    });
  }

  // ------------------------------------------------------------ fog banks
  initFogBanks() {
    const rng = mulberry32(66);
    this.fogBanks = [];
    const n = this.q.fogBanks;
    for (let i = 0; i < n; i++) {
      const m = new THREE.SpriteMaterial({ map: this.T.fog, color: new THREE.Color('#aebccb'), transparent: true, depthWrite: false, opacity: 0.0, fog: true });
      const s = new THREE.Sprite(m);
      const a = rng() * Math.PI * 2;
      const r = 18 + rng() * 75;
      const x = LAYOUT.center.x + Math.cos(a) * r, z = LAYOUT.center.z + Math.sin(a) * r;
      const w = 18 + rng() * 26;
      s.scale.set(w, w * 0.22, 1);
      s.position.set(x, terrainHeight(x, z) + w * 0.06 + rng() * 2, z);
      s.renderOrder = 3;
      this.scene.add(s);
      this.fogBanks.push({ s, base: 0.13 + rng() * 0.17, drift: new THREE.Vector2((rng() - 0.5) * 0.3, (rng() - 0.5) * 0.3), x, z });
    }
  }

  // ------------------------------------------------------------ footprints
  initFootprints() {
    const N = this.q.footprints;
    this.fpN = N;
    this.fpNext = 0;
    const geo = new THREE.PlaneGeometry(0.17, 0.34);
    geo.rotateX(-Math.PI / 2);
    this.fpFade = new Float32Array(N);
    this.fpAge = new Float32Array(N).fill(1e9);
    this.fpLife = new Float32Array(N).fill(1);
    this.fpBase = new Float32Array(N);
    const mat = new THREE.MeshLambertMaterial({ map: this.T.footprint, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const pawMat = mat.clone();
    pawMat.map = this.T.paw;
    const patch = (m) => {
      m.onBeforeCompile = (sh) => {
        sh.vertexShader = 'attribute float aFade;\nvarying float vFade;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvFade = aFade;');
        sh.fragmentShader = 'varying float vFade;\n' + sh.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.a *= vFade;');
      };
      m.customProgramCacheKey = () => 'fp';
    };
    patch(mat); patch(pawMat);
    this.fp = new THREE.InstancedMesh(geo, mat, N);
    this.fp.geometry = geo.clone();
    this.fp.geometry.setAttribute('aFade', new THREE.InstancedBufferAttribute(this.fpFade, 1));
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < N; i++) this.fp.setMatrixAt(i, zero);
    this.fp.frustumCulled = false;
    this.fp.renderOrder = 1;
    this.fp.receiveShadow = true;
    this.scene.add(this.fp);

    // old, half-filled tracks along the path and an animal trail (static)
    const tracks = [];
    const rng = mulberry32(5);
    for (let k = 0; k < PATH.length - 1; k++) {
      const [ax, az] = PATH[k], [bx, bz] = PATH[k + 1];
      const len = Math.hypot(bx - ax, bz - az);
      const dir = Math.atan2(bx - ax, bz - az);
      for (let d = 0; d < len; d += 0.38) {
        const side = (Math.round(d / 0.38) % 2 ? 1 : -1) * 0.13;
        const x = ax + (bx - ax) * (d / len) + Math.cos(dir) * side + (rng() - 0.5) * 0.08;
        const z = az + (bz - az) * (d / len) - Math.sin(dir) * side + (rng() - 0.5) * 0.08;
        tracks.push([x, z, dir + (rng() - 0.5) * 0.2, 0.25 + rng() * 0.25, 1]);
      }
    }
    // a wolf trail crossing the clearing toward the dark woods
    let x = -26, z = -6, dir = 1.2;
    for (let i = 0; i < 90; i++) {
      dir += (rng() - 0.5) * 0.12;
      x += Math.sin(dir) * 0.55; z += Math.cos(dir) * 0.55;
      const side = (i % 2 ? 1 : -1) * 0.08;
      tracks.push([x + Math.cos(dir) * side, z - Math.sin(dir) * side, dir, 0.55, 0.5, true]);
    }
    const pawGeo = new THREE.PlaneGeometry(0.1, 0.1);
    pawGeo.rotateX(-Math.PI / 2);
    const paws = tracks.filter((t) => t[5]);
    const boots = tracks.filter((t) => !t[5]);
    const build = (list, g, m) => {
      const im = new THREE.InstancedMesh(g, m, list.length);
      const fade = new Float32Array(list.length);
      const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), qa = new THREE.Quaternion(), n = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
      list.forEach(([x, z, d, f], i) => {
        terrainNormal(x, z, n);
        q.setFromUnitVectors(up, n);
        qa.setFromAxisAngle(up, d);
        q.multiply(qa);
        m4.compose(new THREE.Vector3(x, terrainHeight(x, z) + 0.025, z), q, new THREE.Vector3(1, 1, 1));
        im.setMatrixAt(i, m4);
        fade[i] = f;
      });
      im.geometry = g.clone();
      im.geometry.setAttribute('aFade', new THREE.InstancedBufferAttribute(fade, 1));
      im.renderOrder = 1;
      im.receiveShadow = true;
      im.computeBoundingSphere();
      this.scene.add(im);
    };
    build(boots, geo, mat);
    build(paws, pawGeo, pawMat);
  }

  addFootprint(pos, heading, side) {
    const i = this.fpNext;
    this.fpNext = (this.fpNext + 1) % this.fpN;
    const n = terrainNormal(pos.x, pos.z, new THREE.Vector3());
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), n);
    q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), heading + side * 0.08));
    const m4 = new THREE.Matrix4().compose(new THREE.Vector3(pos.x, terrainHeight(pos.x, pos.z) + 0.02, pos.z), q, new THREE.Vector3(side < 0 ? -1 : 1, 1, 1));
    this.fp.setMatrixAt(i, m4);
    this.fp.instanceMatrix.needsUpdate = true;
    this.fpAge[i] = 0;
    this.fpLife[i] = 150;
    this.fpBase[i] = 0.95;
    this.fpFade[i] = 0.95;
    this.fp.geometry.attributes.aFade.needsUpdate = true;
  }

  updateFootprints(dt) {
    let dirty = false;
    for (let i = 0; i < this.fpN; i++) {
      if (this.fpAge[i] > 1e8) continue;
      this.fpAge[i] += dt;
      const f = this.fpBase[i] * Math.max(0, 1 - this.fpAge[i] / this.fpLife[i]);
      if (Math.abs(f - this.fpFade[i]) > 0.01) { this.fpFade[i] = f; dirty = true; }
    }
    if (dirty) this.fp.geometry.attributes.aFade.needsUpdate = true;
  }

  // ------------------------------------------------------------ snow puffs
  initPuffs() {
    const N = 160;
    this.pf = { N, p: new Float32Array(N * 3), v: new Float32Array(N * 3), age: new Float32Array(N).fill(9), next: 0 };
    this.pfA = new Float32Array(N);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pf.p, 3));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(this.pfA, 1));
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { uScale: { value: 300 } },
      vertexShader: `attribute float aAlpha; uniform float uScale; varying float vA;
        void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0); gl_Position = projectionMatrix * mv; gl_PointSize = max(1.0, 0.05 * uScale / -mv.z); vA = aAlpha; }`,
      fragmentShader: `varying float vA; void main(){ gl_FragColor = vec4(0.82, 0.87, 0.95, vA); }`,
    });
    this.pfPts = new THREE.Points(g, mat);
    this.pfPts.frustumCulled = false;
    this.scene.add(this.pfPts);
  }

  // ------------------------------------------------------------ breath vapour
  initBreath() {
    const N = 90;
    this.br = { N, p: new Float32Array(N * 3), v: new Float32Array(N * 3), age: new Float32Array(N).fill(9), life: new Float32Array(N).fill(1), next: 0 };
    this.brA = new Float32Array(N);
    this.brS = new Float32Array(N);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.br.p, 3));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(this.brA, 1));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.brS, 1));
    this.brMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { tMap: { value: this.T.smoke }, uScale: { value: 300 } },
      vertexShader: `attribute float aAlpha; attribute float aSize; uniform float uScale; varying float vA;
        void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0); gl_Position = projectionMatrix * mv; gl_PointSize = aSize * uScale / -mv.z; vA = aAlpha; }`,
      fragmentShader: `uniform sampler2D tMap; varying float vA; void main(){ float a = texture2D(tMap, gl_PointCoord).a * vA; gl_FragColor = vec4(0.86, 0.9, 0.96, a); }`,
    });
    this.brPts = new THREE.Points(g, this.brMat);
    this.brPts.frustumCulled = false;
    this.brPts.renderOrder = 6;
    this.scene.add(this.brPts);
  }

  breath(pos, dir, strength = 1) {
    const B = this.br;
    for (let k = 0; k < 6; k++) {
      const i = B.next; B.next = (B.next + 1) % B.N;
      B.p[i * 3] = pos.x; B.p[i * 3 + 1] = pos.y; B.p[i * 3 + 2] = pos.z;
      const sp = 0.35 + Math.random() * 0.35;
      B.v[i * 3] = dir.x * sp + (Math.random() - 0.5) * 0.12;
      B.v[i * 3 + 1] = 0.05 + Math.random() * 0.12;
      B.v[i * 3 + 2] = dir.z * sp + (Math.random() - 0.5) * 0.12;
      B.age[i] = -k * 0.03;
      B.life[i] = (0.9 + Math.random() * 0.8) * (0.6 + strength * 0.4);
      B.str = strength;
    }
  }

  updateBreath(dt, wind) {
    const B = this.br;
    for (let i = 0; i < B.N; i++) {
      B.age[i] += dt;
      const a = B.age[i] / B.life[i];
      if (a > 1 || B.age[i] < 0) { this.brA[i] = 0; continue; }
      B.v[i * 3] += (wind.x * 0.5 - B.v[i * 3]) * dt * 1.5;
      B.v[i * 3 + 2] += (wind.y * 0.5 - B.v[i * 3 + 2]) * dt * 1.5;
      B.v[i * 3 + 1] += 0.08 * dt;
      B.p[i * 3] += B.v[i * 3] * dt; B.p[i * 3 + 1] += B.v[i * 3 + 1] * dt; B.p[i * 3 + 2] += B.v[i * 3 + 2] * dt;
      this.brA[i] = Math.sin(Math.min(1, a * 4) * Math.PI * 0.5) * (1 - a) * 0.55 * (B.str || 1);
      this.brS[i] = 0.06 + a * 0.3;
    }
    this.brPts.geometry.attributes.position.needsUpdate = true;
    this.brPts.geometry.attributes.aAlpha.needsUpdate = true;
    this.brPts.geometry.attributes.aSize.needsUpdate = true;
  }

  puff(pos, strength = 1) {
    const P = this.pf;
    const n = Math.round(4 + strength * 6);
    for (let k = 0; k < n; k++) {
      const i = P.next; P.next = (P.next + 1) % P.N;
      P.p[i * 3] = pos.x + (Math.random() - 0.5) * 0.15;
      P.p[i * 3 + 1] = pos.y + 0.05;
      P.p[i * 3 + 2] = pos.z + (Math.random() - 0.5) * 0.15;
      P.v[i * 3] = (Math.random() - 0.5) * 0.9 * strength;
      P.v[i * 3 + 1] = (0.6 + Math.random() * 1.2) * strength;
      P.v[i * 3 + 2] = (Math.random() - 0.5) * 0.9 * strength;
      P.age[i] = 0;
    }
  }

  updatePuffs(dt, wind) {
    const P = this.pf;
    for (let i = 0; i < P.N; i++) {
      P.age[i] += dt;
      if (P.age[i] > 1.2) { this.pfA[i] = 0; continue; }
      P.v[i * 3 + 1] -= 5 * dt;
      P.p[i * 3] += (P.v[i * 3] + wind.x * 0.3) * dt;
      P.p[i * 3 + 1] += P.v[i * 3 + 1] * dt;
      P.p[i * 3 + 2] += (P.v[i * 3 + 2] + wind.y * 0.3) * dt;
      this.pfA[i] = (1 - P.age[i] / 1.2) * 0.8;
    }
    this.pfPts.geometry.attributes.position.needsUpdate = true;
    this.pfPts.geometry.attributes.aAlpha.needsUpdate = true;
  }

  // ------------------------------------------------------------ embers
  initEmbers(pos) {
    this.emberSrc = pos;
    if (!pos) return;
    const N = 40 * pos.length;
    this.em = { N, p: new Float32Array(N * 3), v: new Float32Array(N * 3), age: new Float32Array(N), life: new Float32Array(N) };
    for (let i = 0; i < N; i++) { this.em.age[i] = Math.random() * 2; this.em.life[i] = 1 + Math.random() * 1.5; }
    this.emA = new Float32Array(N);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.em.p, 3));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(this.emA, 1));
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: `attribute float aAlpha; varying float vA; void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0); gl_Position = projectionMatrix * mv; gl_PointSize = 1.5; vA = aAlpha; }`,
      fragmentShader: `varying float vA; void main(){ gl_FragColor = vec4(vec3(2.2, 0.9, 0.3) * vA, vA); }`,
    });
    this.emPts = new THREE.Points(g, mat);
    this.emPts.frustumCulled = false;
    this.scene.add(this.emPts);
  }

  updateEmbers(dt) {
    if (!this.em) return;
    const E = this.em, s = this.emberSrc;
    for (let i = 0; i < E.N; i++) {
      E.age[i] += dt;
      if (E.age[i] > E.life[i]) {
        E.age[i] = 0; E.life[i] = 0.8 + Math.random() * 1.6;
        const src = s[i % s.length];
        E.p[i * 3] = src.x + (Math.random() - 0.5) * 0.3; E.p[i * 3 + 1] = src.y; E.p[i * 3 + 2] = src.z + (Math.random() - 0.5) * 0.4;
        E.v[i * 3] = (Math.random() - 0.5) * 0.1; E.v[i * 3 + 1] = 0.4 + Math.random() * 0.5; E.v[i * 3 + 2] = (Math.random() - 0.5) * 0.1;
      }
      E.p[i * 3] += (E.v[i * 3] + Math.sin(E.age[i] * 6 + i) * 0.05) * dt;
      E.p[i * 3 + 1] += E.v[i * 3 + 1] * dt;
      E.p[i * 3 + 2] += E.v[i * 3 + 2] * dt;
      this.emA[i] = Math.max(0, 1 - E.age[i] / E.life[i]) * (Math.random() < 0.1 ? 0.4 : 1);
    }
    this.emPts.geometry.attributes.position.needsUpdate = true;
    this.emPts.geometry.attributes.aAlpha.needsUpdate = true;
  }

  // ------------------------------------------------------------ per frame
  update(dt, t, camera, wind, gust, pxScale, ambient, playerPos, fogColor) {
    this.windOff.x += wind.x * dt;
    this.windOff.y += wind.y * dt;
    this.fall += dt;
    for (const l of this.layers) {
      const u = l.material.uniforms;
      u.uFall.value = this.fall;
      u.uWindOff.value.copy(this.windOff);
      u.uCam.value.copy(camera.position);
      u.uScale.value = pxScale * (this.sizeK || 1);
      u.uLight.value.setRGB(0.72 * ambient, 0.79 * ambient, 0.92 * ambient);
    }
    const du = this.drift.material.uniforms;
    du.uWindOff.value.copy(this.windOff);
    du.uCam.value.copy(playerPos);
    du.uGroundY.value = terrainHeight(playerPos.x, playerPos.z) - 0.1;
    du.uScale.value = pxScale;
    du.uLight.value.setRGB(0.7, 0.77, 0.9);

    this.smokeMat.uniforms.uScale.value = pxScale;
    this.smokeMat.uniforms.fogColor.value.copy(fogColor);
    this.pfPts.material.uniforms.uScale.value = pxScale;
    this.updateSmoke(dt, wind);
    this.updateFootprints(dt);
    this.updatePuffs(dt, wind);
    this.brMat.uniforms.uScale.value = pxScale;
    this.updateBreath(dt, wind);
    this.updateEmbers(dt);

    for (const h of this.halos) {
      const f = h.flicker ? 0.85 + Math.sin(t * 11 + h.seed) * 0.06 + Math.sin(t * 23 + h.seed * 3) * 0.05 : 0.95 + Math.sin(t * 2 + h.seed) * 0.05;
      h.sprite.material.opacity = h.base * f;
    }
    for (const f of this.fogBanks) {
      f.s.position.x = f.x + Math.sin(t * 0.03 + f.base * 10) * 4 + this.windOff.x * 0.05 % 10;
      f.s.position.z = f.z + Math.cos(t * 0.025 + f.base * 7) * 4;
      const d = f.s.position.distanceTo(camera.position);
      f.s.material.opacity = f.base * Math.min(1, Math.max(0, (d - 8) / 14));
    }
  }
}
