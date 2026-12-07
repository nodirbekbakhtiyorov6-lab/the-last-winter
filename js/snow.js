// Deformable snow. A trail map (render target over the whole play area)
// records how deep the snow has been pressed: boots stamp their soles into
// it, the staff pokes holes, legs plough furrows between steps. Falling snow
// slowly fills it back (fast in a storm). Around the player a dense snow
// surface follows the camera: its base height, normal and colour come from
// the coarse terrain mesh (sampled triangle-exactly, so the seam is
// invisible) and it is pushed down where the trail says so, with soft berms
// of displaced snow around every print. The coarse terrain is cut away
// beneath it.
import * as THREE from 'three';
import { LAYOUT, PATH } from './terrain.js?v=1796680458';
import { mulberry32 } from './util.js?v=1796680458';
import { addSnowSparkle } from './shaders.js?v=1796680458';

const DEPTH = 0.27; // metres of fresh powder a boot sinks through

export class DeepSnow {
  constructor(renderer, terrain, textures, { low = false } = {}) {
    this.renderer = renderer;
    const near = terrain.near;
    const N = near.N; // vertices per side
    this.grid = { N, x0: near.x0, z0: near.z0, cell: near.cell };

    // ---- terrain samples: height + normal, and colour, per coarse vertex
    const pos = near.mesh.geometry.attributes.position;
    const nor = near.mesh.geometry.attributes.normal;
    const col = near.mesh.geometry.attributes.color;
    const hn = new Float32Array(N * N * 4), cc = new Float32Array(N * N * 4);
    for (let i = 0; i < N * N; i++) {
      hn[i * 4] = pos.getY(i); hn[i * 4 + 1] = nor.getX(i); hn[i * 4 + 2] = nor.getY(i); hn[i * 4 + 3] = nor.getZ(i);
      cc[i * 4] = col.getX(i); cc[i * 4 + 1] = col.getY(i); cc[i * 4 + 2] = col.getZ(i); cc[i * 4 + 3] = 1;
    }
    const dt = (a) => { const t = new THREE.DataTexture(a, N, N, THREE.RGBAFormat, THREE.FloatType); t.needsUpdate = true; return t; };
    this.texHN = dt(hn); this.texC = dt(cc);

    // ---- trail map
    const RES = Math.min(renderer.capabilities.maxTextureSize, low ? 2048 : 4096);
    this.S = 224; // metres covered
    this.O = new THREE.Vector2(LAYOUT.center.x - this.S / 2, LAYOUT.center.z - this.S / 2 - 4);
    this.rt = new THREE.WebGLRenderTarget(RES, RES, { format: THREE.RedFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, generateMipmaps: false });
    this.res = RES;

    // stamp pass: one oriented quad written straight into trail space
    this.stampMat = new THREE.ShaderMaterial({
      uniforms: { uC: { value: new THREE.Vector2() }, uAx: { value: new THREE.Vector2(0, 1) }, uHalf: { value: new THREE.Vector2(0.1, 0.1) },
        uDepth: { value: 1 }, uShape: { value: 0 }, uO: { value: this.O }, uS: { value: this.S }, uSeed: { value: 0 } },
      vertexShader: /* glsl */ `
        uniform vec2 uC, uAx, uHalf, uO; uniform float uS; varying vec2 vL;
        void main(){ vL = position.xy; vec2 side = vec2(uAx.y, -uAx.x);
          vec2 w = uC + uAx * position.y * uHalf.y + side * position.x * uHalf.x;
          gl_Position = vec4((w - uO) / uS * 2.0 - 1.0, 0.0, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform float uDepth, uShape, uSeed; varying vec2 vL;
        float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233)) + uSeed) * 43758.5453); }
        void main(){
          float d;
          if (uShape < 0.5) {
            // boot sole: wide ball, narrow waist, round heel, lug tread
            float y = vL.y;
            float wid = mix(0.78, 1.0, smoothstep(-0.2, 0.35, y)) * (1.0 - 0.18 * (1.0 - smoothstep(-0.15, 0.1, abs(y + 0.05) - 0.05)));
            float r = length(vec2(vL.x / wid, y));
            d = 1.0 - smoothstep(0.72, 1.0, r);
            float lug = step(0.55, fract(y * 4.5 + 0.25)) * smoothstep(0.75, 0.5, r);
            d *= 0.9 + lug * 0.1 + (h(floor(vL * 9.0)) - 0.5) * 0.06;
            d = d * mix(0.92, 1.0, smoothstep(0.9, -0.6, y)); // heel bites deeper
          } else if (uShape < 1.5) {
            d = 1.0 - smoothstep(0.35, 1.0, length(vL));
          } else {
            // furrow: capsule, rounded floor
            float r = abs(vL.x);
            d = (1.0 - smoothstep(0.25, 1.0, r)) * (1.0 - smoothstep(0.82, 1.0, abs(vL.y)));
          }
          gl_FragColor = vec4(d * uDepth, 0.0, 0.0, 1.0);
        }`,
      blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
      depthTest: false, depthWrite: false,
    });
    const quad = new THREE.PlaneGeometry(2, 2);
    this.stampMesh = new THREE.Mesh(quad, this.stampMat);
    this.stampMesh.frustumCulled = false;
    this.stampScene = new THREE.Scene();
    this.stampScene.add(this.stampMesh);
    this.cam = new THREE.Camera();

    // refill pass: subtract a little everywhere
    this.fillMat = new THREE.ShaderMaterial({
      uniforms: { uAmt: { value: 0 } },
      vertexShader: 'void main(){ gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: 'uniform float uAmt; void main(){ gl_FragColor = vec4(uAmt, uAmt, uAmt, 0.0); }',
      blending: THREE.CustomBlending, blendEquation: THREE.ReverseSubtractEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
      depthTest: false, depthWrite: false,
    });
    this.fillMesh = new THREE.Mesh(quad, this.fillMat);
    this.fillMesh.frustumCulled = false;
    this.fillScene = new THREE.Scene();
    this.fillScene.add(this.fillMesh);
    this.fillAcc = 0;
    this.queue = [];
    this.needClear = true;

    // ---- the dense deforming surface
    const SIZE = low ? 18 : 30, SEG = low ? 120 : 216;
    this.size = SIZE; this.step = SIZE / SEG;
    const g = new THREE.PlaneGeometry(SIZE, SIZE, SEG, SEG);
    g.rotateX(-Math.PI / 2);
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
    this.uPatch = { value: new THREE.Vector2(1e5, 1e5) };
    this.uHalf = { value: SIZE / 2 };
    const U = {
      uHN: { value: this.texHN }, uCol: { value: this.texC }, uTrail: { value: this.rt.texture },
      uGrid: { value: new THREE.Vector4(this.grid.x0, this.grid.z0, this.grid.cell, N) },
      uTO: { value: this.O }, uTS: { value: this.S }, uPatch: this.uPatch, uHalf: this.uHalf,
      uDepth: { value: DEPTH }, uTexel: { value: this.S / RES },
    };
    this.U = U;
    // scrolling: when the traveller wanders far, the trail map re-centres on
    // them and the old prints are copied across (shifted by whole texels)
    this.rt2 = null;
    this.copyMat = new THREE.ShaderMaterial({
      uniforms: { tSrc: { value: null }, uShift: { value: new THREE.Vector2() } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `uniform sampler2D tSrc; uniform vec2 uShift; varying vec2 vUv;
        void main(){ vec2 uv = vUv + uShift; float inside = step(0.0, uv.x) * step(0.0, uv.y) * step(uv.x, 1.0) * step(uv.y, 1.0);
          gl_FragColor = vec4(texture2D(tSrc, clamp(uv, 0.0, 1.0)).r * inside, 0.0, 0.0, 1.0); }`,
      depthTest: false, depthWrite: false,
    });
    this.copyScene = new THREE.Scene();
    const cq = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.copyMat);
    cq.frustumCulled = false;
    this.copyScene.add(cq);
    const mat = new THREE.MeshLambertMaterial({ map: textures.snow });
    const sparkle = addSnowSparkle(mat);
    const base = sparkle.onBeforeCompile;
    sparkle.onBeforeCompile = (shader, r) => {
      Object.assign(shader.uniforms, U);
      shader.vertexShader = /* glsl */ `
uniform sampler2D uHN, uCol, uTrail; uniform vec4 uGrid; uniform vec2 uTO, uPatch; uniform float uTS, uHalf, uDepth, uTexel;
varying vec3 vTrailCol; varying float vPress; varying vec3 vBaseN; varying vec3 vWP; varying float vEdge;
vec4 triFetch(sampler2D t, vec2 p){
  vec2 g = (p - uGrid.xy) / uGrid.z; vec2 i = floor(g); vec2 f = g - i; ivec2 ii = ivec2(i);
  vec4 a = texelFetch(t, ii, 0), b = texelFetch(t, ii + ivec2(0, 1), 0), c = texelFetch(t, ii + ivec2(1, 1), 0), d = texelFetch(t, ii + ivec2(1, 0), 0);
  if (f.x + f.y <= 1.0) return a + (d - a) * f.x + (b - a) * f.y;
  return c + (b - c) * (1.0 - f.x) + (d - c) * (1.0 - f.y);
}
float press(vec2 p){ return texture2D(uTrail, (p - uTO) / uTS).r; }
// pressed depth below the surface, with berms of pushed-out snow around prints
float defo(vec2 p){
  float c = press(p);
  float r = 0.16;
  float ring = (press(p + vec2(r, 0.0)) + press(p - vec2(r, 0.0)) + press(p + vec2(0.0, r)) + press(p - vec2(0.0, r))) * 0.25;
  return -c + max(0.0, ring - c) * 0.55;
}
` + shader.vertexShader
        .replace('#include <beginnormal_vertex>', /* glsl */ `
vec2 wxz = position.xz + uPatch;
vec4 hn = triFetch(uHN, wxz);
vec2 q = abs(position.xz) / uHalf;
float edge = 1.0 - smoothstep(0.88, 1.0, max(q.x, q.y));
float e = max(uTexel, 0.06);
float d0 = defo(wxz);
float dx = (defo(wxz + vec2(e, 0.0)) - defo(wxz - vec2(e, 0.0))) / (2.0 * e);
float dz = (defo(wxz + vec2(0.0, e)) - defo(wxz - vec2(0.0, e))) / (2.0 * e);
float wy = hn.x + d0 * uDepth * edge;
vec3 objectNormal = normalize(normalize(hn.yzw) + vec3(-dx, 0.0, -dz) * uDepth * edge * 1.4);
vPress = max(0.0, -d0) * edge; vBaseN = normalize(hn.yzw); vEdge = edge; vWP = vec3(wxz.x, wy, wxz.y);
vTrailCol = triFetch(uCol, wxz).rgb;
#ifdef USE_MAP
vMapUv = ( mapTransform * vec3( wxz * 0.5, 1.0 ) ).xy;
#endif`)
        .replace('#include <begin_vertex>', 'vec3 transformed = vec3( wxz.x, wy, wxz.y );');
      shader.uniforms.uTrail = U.uTrail;
      shader.fragmentShader = /* glsl */ `
uniform sampler2D uTrail; uniform vec2 uTO; uniform float uTS, uTexel, uDepth;
varying vec3 vTrailCol; varying float vPress; varying vec3 vBaseN; varying vec3 vWP; varying float vEdge;
float fpress(vec2 p){ return texture2D(uTrail, (p - uTO) / uTS).r; }
` + shader.fragmentShader
        .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
float pc = fpress(vWP.xz) * vEdge;
float pr = (fpress(vWP.xz + vec2(0.2, 0.0)) + fpress(vWP.xz - vec2(0.2, 0.0)) + fpress(vWP.xz + vec2(0.0, 0.2)) + fpress(vWP.xz - vec2(0.0, 0.2))) * 0.25 * vEdge;
float berm = max(0.0, pr - pc);
// packed, shadowed snow inside a print is bluer and darker; the rims catch light
diffuseColor.rgb *= vTrailCol * mix(vec3(1.0), vec3(0.46, 0.56, 0.8), smoothstep(0.03, 0.75, pc)) * (1.0 + berm * 0.45);`)
        .replace('#include <normal_fragment_begin>', /* glsl */ `#include <normal_fragment_begin>
{
  float e = uTexel * 1.2;
  float gx = (fpress(vWP.xz + vec2(e, 0.0)) - fpress(vWP.xz - vec2(e, 0.0))) / (2.0 * e);
  float gz = (fpress(vWP.xz + vec2(0.0, e)) - fpress(vWP.xz - vec2(0.0, e))) / (2.0 * e);
  // walls of the print face inward (press grows inward -> surface drops)
  vec3 wn = normalize(vBaseN + vec3(gx, 0.0, gz) * uDepth * vEdge * 3.2);
  normal = normalize((viewMatrix * vec4(wn, 0.0)).xyz);
}`);
      base(shader, r);
    };
    sparkle.customProgramCacheKey = () => 'deepSnow';
    this.mesh = new THREE.Mesh(g, sparkle);
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -1;

    // cut the coarse terrain away beneath the dense surface
    const tm = terrain.material;
    const prev = tm.onBeforeCompile;
    tm.onBeforeCompile = (shader, r) => {
      prev(shader, r);
      shader.uniforms.uPatch = this.uPatch; shader.uniforms.uHalf = this.uHalf;
      shader.fragmentShader = 'uniform vec2 uPatch; uniform float uHalf;\n' + shader.fragmentShader.replace('#include <clipping_planes_fragment>', /* glsl */ `
if ( max( abs( vSnowW.x - uPatch.x ), abs( vSnowW.z - uPatch.y ) ) < uHalf - 0.03 ) discard;
#include <clipping_planes_fragment>`);
    };
    tm.customProgramCacheKey = () => 'snowSparkleCut';
    tm.needsUpdate = true;

    this.lastFoot = { L: null, R: null };
    this.staffCD = 0;
    this.prestampPath();
  }

  // the trail the traveller made on the way in, half filled by new snow
  prestampPath() {
    const rnd = mulberry32(77);
    for (let k = 0; k < PATH.length - 1; k++) {
      const [ax, az] = PATH[k], [bx, bz] = PATH[k + 1];
      const L = Math.hypot(bx - ax, bz - az);
      const hx = (bx - ax) / L, hz = (bz - az) / L;
      for (let d = 0; d < L; d += 0.36) {
        const side = (Math.round(d / 0.36) & 1) ? 1 : -1;
        const x = ax + hx * d + hz * side * 0.12 + (rnd() - 0.5) * 0.08, z = az + hz * d - hx * side * 0.12 + (rnd() - 0.5) * 0.08;
        const h = Math.atan2(hx, hz) + (rnd() - 0.5) * 0.25;
        this.stamp(x, z, Math.sin(h), Math.cos(h), 0.075, 0.15, 0.32 + rnd() * 0.1, 0);
      }
    }
  }

  stamp(x, z, ax, az, hw, hl, depth, shape) {
    this.queue.push([x, z, ax, az, hw, hl, depth, shape]);
  }

  // a boot plant: the print, plus the furrow the leg dragged since the last one
  foot(side, p, heading) {
    const ax = Math.sin(heading), az = Math.cos(heading);
    const lf = this.lastFoot[side];
    if (lf) {
      const dx = p.x - lf.x, dz = p.z - lf.z, L = Math.hypot(dx, dz);
      if (L > 0.25 && L < 2.6) this.stamp((p.x + lf.x) / 2, (p.z + lf.z) / 2, dx / L, dz / L, 0.085, L / 2, 0.42, 2);
    }
    this.lastFoot[side] = { x: p.x, z: p.z };
    this.stamp(p.x + ax * 0.04, p.z + az * 0.04, ax, az, 0.075, 0.155, 1.0, 0);
  }
  staff(p) { this.stamp(p.x, p.z, 0, 1, 0.045, 0.045, 0.75, 1); }
  body(p, heading, r = 0.35) { const ax = Math.sin(heading), az = Math.cos(heading); this.stamp(p.x, p.z, ax, az, r, r * 1.3, 0.85, 1); }
  clear() { this.needClear = true; this.lastFoot = { L: null, R: null }; this.queue.length = 0; this.prestampPath(); }

  recenter(p) {
    const r = this.renderer, texel = this.S / this.res;
    const nx = Math.round((p.x - this.S / 2) / texel) * texel, nz = Math.round((p.z - this.S / 2) / texel) * texel;
    if (!this.rt2) this.rt2 = this.rt.clone();
    this.copyMat.uniforms.tSrc.value = this.rt.texture;
    this.copyMat.uniforms.uShift.value.set((nx - this.O.x) / this.S, (nz - this.O.y) / this.S);
    const prevRT = r.getRenderTarget();
    r.setRenderTarget(this.rt2);
    r.render(this.copyScene, this.cam);
    r.setRenderTarget(prevRT);
    const t = this.rt; this.rt = this.rt2; this.rt2 = t;
    this.U.uTrail.value = this.rt.texture;
    this.O.set(nx, nz);
  }

  update(dt, playerPos, fillRate) {
    const st = this.step;
    const half = this.S / 2, lim = this.S * 0.27;
    if (Math.abs(playerPos.x - (this.O.x + half)) > lim || Math.abs(playerPos.z - (this.O.y + half)) > lim) this.recenter(playerPos);
    this.uPatch.value.set(Math.round(playerPos.x / st) * st, Math.round(playerPos.z / st) * st);
    const r = this.renderer;
    const ac = r.autoClear;
    r.autoClear = false;
    const prevRT = r.getRenderTarget();
    r.setRenderTarget(this.rt);
    if (this.needClear) { r.setClearColor(0x000000, 1); r.clear(true, false, false); this.needClear = false; }
    // refill in quantised steps (8-bit target)
    this.fillAcc += fillRate * dt;
    if (this.fillAcc >= 2 / 255) {
      const q = Math.floor(this.fillAcc * 255) / 255;
      this.fillAcc -= q;
      this.fillMat.uniforms.uAmt.value = q;
      r.render(this.fillScene, this.cam);
    }
    const U = this.stampMat.uniforms;
    for (const s of this.queue) {
      U.uC.value.set(s[0], s[1]); U.uAx.value.set(s[2], s[3]); U.uHalf.value.set(s[4], s[5]);
      U.uDepth.value = s[6]; U.uShape.value = s[7]; U.uSeed.value = Math.random() * 100;
      r.render(this.stampScene, this.cam);
    }
    this.queue.length = 0;
    r.setRenderTarget(prevRT);
    r.autoClear = ac;
  }
}
