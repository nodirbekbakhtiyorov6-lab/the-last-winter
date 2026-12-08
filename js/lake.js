// The great lake: still, black, mirror-like open water in the middle that
// reflects the forest, the hills and the sky (aurora and stars at night), a
// shelf of real-looking ice along the shores (snow dusted near land, clear
// and blue-green toward its broken edge, with a visible thickness), and
// floes of loose plate ice drifting on the open water.
import * as THREE from 'three';
import { LAYOUT, iceEdge, lakePoint, shoreR, lakeDist } from './terrain.js?v=1796773551';
import { mulberry32, vnoise, smoothstep, lerp } from './util.js?v=1796773551';
import { G } from './shaders.js?v=1796773551';

const LK = LAYOUT.lake;
const WATER_Y = LK.y, ICE_TOP = LK.y + 0.075, ICE_BOT = LK.y - 0.04;

function iceTexture() {
  const S = 512, cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const g = cv.getContext('2d');
  g.fillStyle = '#d4dde4'; g.fillRect(0, 0, S, S);
  const rnd = mulberry32(99);
  // milky bubbles and frozen-in snow
  for (let i = 0; i < 260; i++) {
    const x = rnd() * S, y = rnd() * S, r = 1 + rnd() * 4;
    g.fillStyle = `rgba(255,255,255,${0.2 + rnd() * 0.4})`;
    g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
  }
  // wind-blown snow streaks
  for (let i = 0; i < 60; i++) {
    const x = rnd() * S, y = rnd() * S, w = 40 + rnd() * 140, h = 2 + rnd() * 8;
    g.fillStyle = `rgba(255,255,255,${0.15 + rnd() * 0.35})`;
    g.save(); g.translate(x, y); g.rotate(0.3 + (rnd() - 0.5) * 0.25); g.fillRect(-w / 2, -h / 2, w, h); g.restore();
  }
  // long pressure cracks with short branches
  const crack = (x, y, a, n, w) => {
    g.lineWidth = w;
    g.beginPath(); g.moveTo(x, y);
    for (let k = 0; k < n; k++) {
      a += (rnd() - 0.5) * 0.9; x += Math.cos(a) * 11; y += Math.sin(a) * 11; g.lineTo(x, y);
      if (rnd() < 0.12 && w > 0.6) { g.stroke(); crack(x, y, a + (rnd() < 0.5 ? 1 : -1) * (0.6 + rnd()), 4 + rnd() * 5, w * 0.6); g.lineWidth = w; g.beginPath(); g.moveTo(x, y); }
    }
    g.stroke();
  };
  g.strokeStyle = 'rgba(255,255,255,0.85)';
  for (let i = 0; i < 14; i++) crack(rnd() * S, rnd() * S, rnd() * 6.28, 14 + rnd() * 20, 1.4);
  g.strokeStyle = 'rgba(70,100,120,0.45)';
  for (let i = 0; i < 10; i++) crack(rnd() * S, rnd() * S, rnd() * 6.28, 10 + rnd() * 16, 1);
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class Lake {
  constructor(low, reflScale = 0.75) {
    this.group = new THREE.Group();
    this.low = low; this.reflScale = reflScale || 0.75;
    const rnd = mulberry32(2024);

    // ---------------- shelf ice (polar strip from the broken edge to under the shore)
    // the frozen sheet covers most of the lake: dense near the broken edge,
    // coarser toward the shore; clear black ice in places, blown snow in others
    const NA = 560, NR = 26;
    const MR = Math.min(LK.rx, LK.rz);
    const pos = [], col = [], uv = [], idx = [];
    const edgeE = [];
    for (let i = 0; i <= NA; i++) {
      const a = (i / NA) * Math.PI * 2;
      edgeE.push(iceEdge(a) + (i % NA ? (rnd() - 0.5) * 0.4 / MR : 0));
    }
    edgeE[NA] = edgeE[0];
    const push = (x, y, z, c) => { pos.push(x, y, z); col.push(...c); uv.push(x / 9, z / 9); return pos.length / 3 - 1; };
    // top surface
    const top = [];
    for (let i = 0; i <= NA; i++) {
      const a = (i / NA) * Math.PI * 2;
      const row = [];
      for (let j = 0; j <= NR; j++) {
        const f = Math.pow(j / NR, 1.6);
        const e = edgeE[i] + (1.04 - edgeE[i]) * f;
        const [x, z] = lakePoint(e, a);
        const dm = (e - edgeE[i]) * MR; // metres from the open water
        // drifts of wind-packed snow lying on the ice in long streaks
        const n = vnoise(x * 0.035 + z * 0.012, z * 0.05 - x * 0.01) * 0.7 + vnoise(x * 0.16, z * 0.16) * 0.3;
        let snow = smoothstep(0.52, 0.68, n) + smoothstep(0.9, 1.04, e) * 0.8;
        snow = Math.min(1, snow) * smoothstep(2.5, 9, dm);
        // clear black ice near the water, grey-blue old ice further out
        const clear = 1 - smoothstep(0, 7, dm);
        const ice = [lerp(0.5, 0.3, clear), lerp(0.64, 0.46, clear), lerp(0.72, 0.53, clear)];
        const c = [lerp(ice[0], 0.95, snow), lerp(ice[1], 0.97, snow), lerp(ice[2], 1.0, snow)];
        row.push(push(x, ICE_TOP + snow * 0.02 + f * 0.01, z, c));
      }
      top.push(row);
    }
    for (let i = 0; i < NA; i++) for (let j = 0; j < NR; j++) {
      const a = top[i][j], b = top[i + 1][j], c = top[i][j + 1], d = top[i + 1][j + 1];
      idx.push(a, c, b, b, c, d);
    }
    // the broken edge: a thick, glowing blue-green wall down into the water
    for (let i = 0; i < NA; i++) {
      const a0 = (i / NA) * Math.PI * 2, a1 = ((i + 1) / NA) * Math.PI * 2;
      const [x0, z0] = lakePoint(edgeE[i], a0), [x1, z1] = lakePoint(edgeE[i + 1], a1);
      const cTop = [0.6, 0.85, 0.88], cBot = [0.18, 0.36, 0.42];
      const p = push(x0, ICE_TOP, z0, cTop), q = push(x1, ICE_TOP, z1, cTop);
      const r = push(x0, ICE_BOT, z0, cBot), s = push(x1, ICE_BOT, z1, cBot);
      idx.push(p, q, r, q, s, r);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    const tex = iceTexture();
    this.iceMat = new THREE.MeshPhongMaterial({ map: tex, vertexColors: true, specular: '#9fb8cf', shininess: 70, side: THREE.DoubleSide });
    const shelf = new THREE.Mesh(g, this.iceMat);
    shelf.receiveShadow = true;
    this.group.add(shelf);

    // ---------------- floes: plates of loose ice on the open water
    const fp = [], fc = [], fi = [];
    const placed = [];
    for (let tries = 0; placed.length < 110 && tries < 2000; tries++) {
      const a = rnd() * Math.PI * 2;
      const ei = iceEdge(a);
      if (ei < 0.2) continue;
      const e = ei * (0.97 - Math.pow(rnd(), 1.4) * 0.75);
      if (e < 0.05) continue;
      const [x, z] = lakePoint(e, a);
      const R = 0.6 + Math.pow(rnd(), 2) * 4.2;
      if (placed.some((p) => Math.hypot(p[0] - x, p[1] - z) < p[2] + R + 0.4)) continue;
      placed.push([x, z, R]);
      const n = 6 + Math.floor(rnd() * 5), rot = rnd() * 6.28;
      const ring = [];
      for (let k = 0; k < n; k++) {
        const t = rot + (k / n) * Math.PI * 2 + (rnd() - 0.5) * 0.4;
        const r = R * (0.65 + rnd() * 0.45);
        ring.push([x + Math.cos(t) * r, z + Math.sin(t) * r]);
      }
      const h = WATER_Y + 0.035 + rnd() * 0.02, b = WATER_Y - 0.05;
      const snow = rnd();
      const ct = [0.7 + snow * 0.28, 0.78 + snow * 0.2, 0.84 + snow * 0.14];
      const base = fp.length / 3;
      fp.push(x, h, z); fc.push(...ct);
      for (const [px, pz] of ring) { fp.push(px, h, pz); fc.push(ct[0] * 0.95, ct[1] * 0.97, ct[2]); }
      for (let k = 0; k < n; k++) fi.push(base, base + 1 + ((k + 1) % n), base + 1 + k);
      // sides
      for (let k = 0; k < n; k++) {
        const [ax, az] = ring[k], [bx, bz] = ring[(k + 1) % n];
        const s0 = fp.length / 3;
        fp.push(ax, h, az, bx, h, bz, ax, b, az, bx, b, bz);
        fc.push(0.55, 0.8, 0.84, 0.55, 0.8, 0.84, 0.2, 0.38, 0.44, 0.2, 0.38, 0.44);
        fi.push(s0, s0 + 2, s0 + 1, s0 + 1, s0 + 2, s0 + 3);
      }
    }
    const fg = new THREE.BufferGeometry();
    fg.setAttribute('position', new THREE.Float32BufferAttribute(fp, 3));
    fg.setAttribute('color', new THREE.Float32BufferAttribute(fc, 3));
    fg.setAttribute('uv', new THREE.Float32BufferAttribute(fp.filter((_, i) => i % 3 !== 1).map((v) => v / 9), 2));
    fg.setIndex(fi);
    fg.computeVertexNormals();
    this.floes = new THREE.Mesh(fg, this.iceMat);
    this.floes.receiveShadow = true;
    this.group.add(this.floes);

    // ---------------- water with planar reflection
    const wg = new THREE.BufferGeometry();
    const wp = [], wi = [];
    const NW = 560;
    wp.push(LK.x, WATER_Y, LK.z);
    for (let i = 0; i < NW; i++) {
      const a = (i / NW) * Math.PI * 2;
      const [x, z] = lakePoint(Math.min(1.0, iceEdge(a) + 0.03), a);
      wp.push(x, WATER_Y, z);
      wi.push(0, 1 + ((i + 1) % NW), 1 + i);
    }
    wg.setAttribute('position', new THREE.Float32BufferAttribute(wp, 3));
    wg.setIndex(wi);
    wg.computeBoundingSphere();
    this.rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    this.texMat = new THREE.Matrix4();
    this.waterMat = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
        tRefl: { value: null }, uTexMat: { value: this.texMat }, uTime: G.uTime, uRough: { value: 0.004 },
        uDeep: { value: new THREE.Color('#06121a') }, uSky: { value: new THREE.Color('#4a5f78') }, uHasRefl: { value: low ? 0 : 1 },
      }]),
      fog: true,
      vertexShader: /* glsl */ `
        uniform mat4 uTexMat;
        varying vec4 vRefl; varying vec3 vW;
        #include <fog_pars_vertex>
        void main(){
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vW = wp.xyz;
          vRefl = uTexMat * wp;
          vec4 mvPosition = viewMatrix * wp;
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D tRefl; uniform float uTime, uRough, uHasRefl; uniform vec3 uDeep, uSky;
        varying vec4 vRefl; varying vec3 vW;
        #include <fog_pars_fragment>
        float h21(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
        float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
          return mix(mix(h21(i), h21(i+vec2(1,0)), f.x), mix(h21(i+vec2(0,1)), h21(i+vec2(1,1)), f.x), f.y); }
        void main(){
          // almost perfectly still: faint slow swell and tiny cat's-paw ripples
          vec2 p = vW.xz;
          vec2 n = vec2(vn(p * 0.35 + uTime * 0.05) - 0.5, vn(p * 0.35 - uTime * 0.04 + 7.0) - 0.5)
                 + 0.5 * vec2(vn(p * 1.7 + uTime * 0.3) - 0.5, vn(p * 1.7 - uTime * 0.25 + 3.0) - 0.5);
          vec3 vd = normalize(vW - cameraPosition);
          float fres = 0.55 + 0.45 * pow(1.0 - max(-vd.y, 0.0), 3.0);
          vec3 refl = uSky;
          if (uHasRefl > 0.5) {
            vec4 r = vRefl; r.xy += n * uRough * r.w;
            refl = texture2DProj(tRefl, r).rgb;
          }
          vec3 col = mix(uDeep, refl * 1.04, clamp(fres, 0.0, 1.0));
          gl_FragColor = vec4(col, 1.0);
          #include <fog_fragment>
        }`,
    });
    // UniformsUtils.merge clones values: re-link the live ones
    this.waterMat.uniforms.uTexMat.value = this.texMat;
    this.waterMat.uniforms.uTime = G.uTime;
    this.water = new THREE.Mesh(wg, this.waterMat);
    this.water.renderOrder = -1;
    this.group.add(this.water);
    this.mirrorCam = new THREE.PerspectiveCamera();
    this.box = new THREE.Box3().setFromObject(this.water).expandByScalar(2);
    this.frustum = new THREE.Frustum();
    this._m = new THREE.Matrix4();
  }

  // render the mirrored scene into the reflection target
  update(renderer, scene, camera, w, h, fogColor, storm) {
    const U = this.waterMat.uniforms;
    U.uRough.value = 0.004 + storm * 0.05;
    U.uSky.value.copy(fogColor);
    if (this.low) return;
    // on tablets the mirror pass is drawn every other frame (the water barely moves)
    this.frameN = (this.frameN || 0) + 1;
    if (this.reflScale < 0.6 && this.visibleRefl && this.frameN % 2) return;
    this.frustum.setFromProjectionMatrix(this._m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    // far back in the forest the water is hidden by the trees: skip the extra pass
    const far = lakeDist(camera.position.x, camera.position.z) > 1.9;
    U.uHasRefl.value = far ? 0 : 1;
    if (far || !this.frustum.intersectsBox(this.box) || camera.position.y < WATER_Y) { this.visibleRefl = false; return; }
    this.visibleRefl = true;
    const rw = Math.max(64, Math.floor(w * this.reflScale)), rh = Math.max(36, Math.floor(h * this.reflScale));
    if (this.rt.width !== rw || this.rt.height !== rh) this.rt.setSize(rw, rh);
    // mirror the camera in the water plane
    const mc = this.mirrorCam;
    mc.copy(camera, false); mc.layers.set(0);
    mc.position.copy(camera.position); mc.position.y = 2 * WATER_Y - camera.position.y;
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
    fwd.y = -fwd.y;
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion); up.y = -up.y;
    mc.up.copy(up);
    mc.lookAt(mc.position.clone().add(fwd));
    mc.updateMatrixWorld();
    mc.projectionMatrix.copy(camera.projectionMatrix);
    // oblique near plane = the water surface, so nothing below it leaks in
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -WATER_Y);
    plane.applyMatrix4(mc.matrixWorldInverse);
    const cp = new THREE.Vector4(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
    const pm = mc.projectionMatrix, q = new THREE.Vector4();
    q.x = (Math.sign(cp.x) + pm.elements[8]) / pm.elements[0];
    q.y = (Math.sign(cp.y) + pm.elements[9]) / pm.elements[5];
    q.z = -1; q.w = (1 + pm.elements[10]) / pm.elements[14];
    cp.multiplyScalar(2 / cp.dot(q));
    pm.elements[2] = cp.x; pm.elements[6] = cp.y; pm.elements[10] = cp.z + 1 - 0.003; pm.elements[14] = cp.w;
    mc.projectionMatrixInverse.copy(pm).invert();
    this.texMat.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
    this.texMat.multiply(pm).multiply(mc.matrixWorldInverse);
    this.waterMat.uniforms.tRefl.value = this.rt.texture;
    // draw
    const prevRT = renderer.getRenderTarget(), shadowAuto = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    // the ice sheets sit a hair above the water plane; seen from the mirror camera
    // their undersides would cover the reflection like a dark lid, so skip them
    const hidden = this.group.children.filter((c) => c.visible);
    hidden.forEach((c) => (c.visible = false));
    renderer.setRenderTarget(this.rt);
    renderer.render(scene, mc);
    hidden.forEach((c) => (c.visible = true));
    renderer.setRenderTarget(prevRT);
    renderer.shadowMap.autoUpdate = shadowAuto;
  }
}
